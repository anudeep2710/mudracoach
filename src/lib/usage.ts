import { getAdminEmail } from "@/lib/auth";
import { isNeonConfigured, query } from "@/lib/db";
import type { UserProfile } from "@/lib/types";

/**
 * Strict persistent per-account & global Sarvam AI call caps to protect the 1,100-credit budget.
 * Persists to Neon PostgreSQL (`ai_usage_daily`) when configured, with in-memory fallback for dev.
 */
export const QUOTA_CONFIG = {
  userDailyLimit: 10,
  userLifetimeLimit: 25,
  adminDailyLimit: 150,
  globalNonAdminDailyLimit: 150,
} as const;

export type QuotaDecision =
  | { allowed: true; usedToday: number; limitToday: number }
  | { allowed: false; reason: string };

interface MemoryUsage {
  daily: Map<string, number>; // `${date}:${userId}` -> calls
  lifetime: Map<string, number>; // userId -> calls
  globalNonAdminDaily: Map<string, number>; // date -> calls
}

const g = globalThis as typeof globalThis & { __mudraAiUsage?: MemoryUsage };
function mem(): MemoryUsage {
  if (!g.__mudraAiUsage) {
    g.__mudraAiUsage = {
      daily: new Map(),
      lifetime: new Map(),
      globalNonAdminDaily: new Map(),
    };
  }
  return g.__mudraAiUsage;
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

let tableEnsured = false;
async function ensureUsageTable(): Promise<void> {
  if (tableEnsured || !isNeonConfigured()) return;
  await query(`
    CREATE TABLE IF NOT EXISTS ai_usage_daily (
      usage_date DATE NOT NULL,
      user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      calls      INT NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (usage_date, user_id)
    )
  `);
  tableEnsured = true;
}

export async function consumeAccountQuota(user: UserProfile): Promise<QuotaDecision> {
  const isAdmin = Boolean(user.isAdmin);
  const date = todayUtc();
  const dailyLimit = isAdmin ? QUOTA_CONFIG.adminDailyLimit : QUOTA_CONFIG.userDailyLimit;

  if (!isNeonConfigured()) {
    const store = mem();
    const dayKey = `${date}:${user.id}`;
    const usedToday = store.daily.get(dayKey) ?? 0;
    const usedLifetime = store.lifetime.get(user.id) ?? 0;
    const globalToday = store.globalNonAdminDaily.get(date) ?? 0;

    if (usedToday >= dailyLimit) {
      return {
        allowed: false,
        reason: `Account daily AI limit reached (${dailyLimit} live calls/day). On-device coaching stays available.`,
      };
    }
    if (!isAdmin && usedLifetime >= QUOTA_CONFIG.userLifetimeLimit) {
      return {
        allowed: false,
        reason: `Account trial AI limit reached (${QUOTA_CONFIG.userLifetimeLimit} live calls). On-device coaching stays available.`,
      };
    }
    if (!isAdmin && globalToday >= QUOTA_CONFIG.globalNonAdminDailyLimit) {
      return {
        allowed: false,
        reason: "Daily shared AI budget reached. Showing on-device preview until tomorrow.",
      };
    }

    store.daily.set(dayKey, usedToday + 1);
    store.lifetime.set(user.id, usedLifetime + 1);
    if (!isAdmin) store.globalNonAdminDaily.set(date, globalToday + 1);
    return { allowed: true, usedToday: usedToday + 1, limitToday: dailyLimit };
  }

  try {
    await ensureUsageTable();

    const [todayRow] = await query<{ calls: number }>(
      `SELECT calls FROM ai_usage_daily WHERE usage_date = $1::date AND user_id = $2`,
      [date, user.id]
    );
    const usedToday = Number(todayRow?.calls ?? 0);
    if (usedToday >= dailyLimit) {
      return {
        allowed: false,
        reason: `Account daily AI limit reached (${dailyLimit} live calls/day). On-device coaching stays available.`,
      };
    }

    if (!isAdmin) {
      const [lifeRow] = await query<{ total: string }>(
        `SELECT COALESCE(SUM(calls), 0)::text AS total FROM ai_usage_daily WHERE user_id = $1`,
        [user.id]
      );
      const usedLifetime = Number(lifeRow?.total ?? 0);
      if (usedLifetime >= QUOTA_CONFIG.userLifetimeLimit) {
        return {
          allowed: false,
          reason: `Account trial AI limit reached (${QUOTA_CONFIG.userLifetimeLimit} live calls). On-device coaching stays available.`,
        };
      }

      const [globalRow] = await query<{ total: string }>(
        `SELECT COALESCE(SUM(a.calls), 0)::text AS total
         FROM ai_usage_daily a
         JOIN users u ON u.id = a.user_id
         WHERE a.usage_date = $1::date AND LOWER(COALESCE(u.email, '')) <> $2`,
        [date, getAdminEmail()]
      );
      const globalToday = Number(globalRow?.total ?? 0);
      if (globalToday >= QUOTA_CONFIG.globalNonAdminDailyLimit) {
        return {
          allowed: false,
          reason: "Daily shared AI budget reached. Showing on-device preview until tomorrow.",
        };
      }
    }

    const [updated] = await query<{ calls: number }>(
      `INSERT INTO ai_usage_daily (usage_date, user_id, calls, updated_at)
       VALUES ($1::date, $2, 1, NOW())
       ON CONFLICT (usage_date, user_id)
       DO UPDATE SET calls = ai_usage_daily.calls + 1, updated_at = NOW()
       RETURNING calls`,
      [date, user.id]
    );

    return { allowed: true, usedToday: Number(updated?.calls ?? usedToday + 1), limitToday: dailyLimit };
  } catch (err) {
    console.error("[usage] persistent quota check failed:", err instanceof Error ? err.message : err);
    // Fail closed to protect credits if quota ledger cannot be verified.
    return {
      allowed: false,
      reason: "Could not verify account AI quota right now. Showing on-device preview.",
    };
  }
}

export interface AdminUsageUserRow {
  id: string;
  email: string | null;
  fullName: string;
  isAdmin: boolean;
  callsToday: number;
  callsLifetime: number;
  createdAt: string;
}

export interface AdminUsageSummary {
  dateUtc: string;
  totalUsers: number;
  nonAdminCallsToday: number;
  adminCallsToday: number;
  totalCallsLifetime: number;
  users: AdminUsageUserRow[];
}

export async function getAdminUsageSummary(): Promise<AdminUsageSummary> {
  const date = todayUtc();
  const adminEmail = getAdminEmail();

  if (!isNeonConfigured()) {
    return {
      dateUtc: date,
      totalUsers: 0,
      nonAdminCallsToday: mem().globalNonAdminDaily.get(date) ?? 0,
      adminCallsToday: 0,
      totalCallsLifetime: Array.from(mem().lifetime.values()).reduce((a, b) => a + b, 0),
      users: [],
    };
  }

  await ensureUsageTable();

  const [countRow] = await query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM users`);
  const [lifeRow] = await query<{ total: string }>(`SELECT COALESCE(SUM(calls), 0)::text AS total FROM ai_usage_daily`);
  const rows = await query<{
    id: string;
    email: string | null;
    full_name: string;
    created_at: string;
    calls_today: string;
    calls_lifetime: string;
  }>(
    `SELECT u.id, u.email, u.full_name, u.created_at,
            COALESCE(SUM(CASE WHEN a.usage_date = $1::date THEN a.calls ELSE 0 END), 0)::text AS calls_today,
            COALESCE(SUM(a.calls), 0)::text AS calls_lifetime
     FROM users u
     LEFT JOIN ai_usage_daily a ON a.user_id = u.id
     GROUP BY u.id
     ORDER BY COALESCE(SUM(a.calls), 0) DESC, u.created_at DESC
     LIMIT 50`,
    [date]
  );

  let nonAdminCallsToday = 0;
  let adminCallsToday = 0;
  const users: AdminUsageUserRow[] = rows.map((r) => {
    const admin = Boolean(r.email && r.email.trim().toLowerCase() === adminEmail);
    const today = Number(r.calls_today ?? 0);
    if (admin) adminCallsToday += today;
    else nonAdminCallsToday += today;
    return {
      id: r.id,
      email: r.email,
      fullName: r.full_name,
      isAdmin: admin,
      callsToday: today,
      callsLifetime: Number(r.calls_lifetime ?? 0),
      createdAt: new Date(r.created_at).toISOString(),
    };
  });

  return {
    dateUtc: date,
    totalUsers: Number(countRow?.total ?? users.length),
    nonAdminCallsToday,
    adminCallsToday,
    totalCallsLifetime: Number(lifeRow?.total ?? 0),
    users,
  };
}
