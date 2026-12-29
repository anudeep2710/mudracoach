import { getAdminEmail } from "@/lib/auth";
import { getJudgeEmail, isJudgeEmail, quotaLimits } from "@/lib/judge";
import { isNeonConfigured, query, transaction } from "@/lib/db";
import type { UserProfile, UserQuota } from "@/lib/types";

/**
 * Strict persistent per-account & global Sarvam AI call caps to protect the 1,100-credit budget.
 * Uses a multi-statement ReadCommitted Neon HTTP transaction where advisory locks are acquired
 * BEFORE the check-and-increment statement takes its MVCC snapshot (race-proof under parallel bursts).
 */
export const QUOTA_CONFIG = {
  // Raised on 28 Dec 2026 for the hackathon judging period, so one thorough visit is not refused.
  // The shared daily total below is unchanged, so the most that can be spent in a day is unchanged.
  userDailyLimit: 40,
  userLifetimeLimit: 120,
  adminDailyLimit: 150,
  globalNonAdminDailyLimit: 150,
} as const;

const LIFETIME_USED = "You have used all coach questions on this account. Rep counting and spoken corrections still work.";
const DAY_USED = "You have used today's coach questions. More coach questions tomorrow. Rep counting and spoken corrections still work.";
const SHARED_DAY_USED = "Everyone's shared coach questions for today are used up. More coach questions tomorrow. Rep counting and spoken corrections still work.";

export type QuotaDecision =
  | { allowed: true; usedToday: number; limitToday: number }
  | { allowed: false; reason: string };

interface MemoryUsage {
  daily: Map<string, number>;
  lifetime: Map<string, number>;
  globalNonAdminDaily: Map<string, number>;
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

/** Indian Standard Time calendar date (YYYY-MM-DD) so daily resets match midnight IST. */
export function todayIst(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

let ensureUsagePromise: Promise<void> | null = null;
async function ensureUsageTable(): Promise<void> {
  if (!isNeonConfigured()) return;
  if (!ensureUsagePromise) {
    ensureUsagePromise = query(`
      CREATE TABLE IF NOT EXISTS ai_usage_daily (
        usage_date DATE NOT NULL,
        user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        calls      INT NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (usage_date, user_id)
      )
    `)
      .then(() => undefined)
      .catch((err) => {
        ensureUsagePromise = null;
        throw err;
      });
  }
  await ensureUsagePromise;
}

/** Read-only quota summary for the signed-in user (never increments; safe for /api/auth/me). Returns null on DB failure. */
export async function getUserQuota(user: UserProfile): Promise<UserQuota | null> {
  const limits = quotaLimits({ isAdmin: Boolean(user.isAdmin), isJudge: isJudgeEmail(user.email) }, QUOTA_CONFIG);
  const date = todayIst();
  const limitToday = limits.daily;
  const limitLifetime = limits.lifetime;

  if (!isNeonConfigured()) {
    const store = mem();
    return {
      usedToday: store.daily.get(`${date}:${user.id}`) ?? 0,
      limitToday,
      usedLifetime: store.lifetime.get(user.id) ?? 0,
      limitLifetime,
      resetsAt: "00:00 IST",
    };
  }

  try {
    await ensureUsageTable();
    const [row] = await query<{ u_today: number; u_life: number }>(
      `SELECT
         COALESCE((SELECT calls FROM ai_usage_daily WHERE usage_date = $1::date AND user_id = $2), 0)::int AS u_today,
         COALESCE((SELECT SUM(calls) FROM ai_usage_daily WHERE user_id = $2), 0)::int AS u_life`,
      [date, user.id]
    );
    return {
      usedToday: Number(row?.u_today ?? 0),
      limitToday,
      usedLifetime: Number(row?.u_life ?? 0),
      limitLifetime,
      resetsAt: "00:00 IST",
    };
  } catch (err) {
    console.error("[usage] getUserQuota failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

export async function consumeAccountQuota(user: UserProfile): Promise<QuotaDecision> {
  // "Exempt" below means the admin or the judges' account: no lifetime limit, outside the shared daily total.
  const limits = quotaLimits({ isAdmin: Boolean(user.isAdmin), isJudge: isJudgeEmail(user.email) }, QUOTA_CONFIG);
  const isAdmin = limits.exempt;
  const date = todayIst();
  const dailyLimit = limits.daily;

  if (!isNeonConfigured()) {
    const store = mem();
    const dayKey = `${date}:${user.id}`;
    const usedToday = store.daily.get(dayKey) ?? 0;
    const usedLifetime = store.lifetime.get(user.id) ?? 0;
    const globalToday = store.globalNonAdminDaily.get(date) ?? 0;

    // The lifetime limit comes first: someone at both limits must not be told to come back tomorrow.
    if (!isAdmin && usedLifetime >= QUOTA_CONFIG.userLifetimeLimit) {
      return {
        allowed: false,
        reason: LIFETIME_USED,
      };
    }
    if (usedToday >= dailyLimit) {
      return {
        allowed: false,
        reason: DAY_USED,
      };
    }
    if (!isAdmin && globalToday >= QUOTA_CONFIG.globalNonAdminDailyLimit) {
      return {
        allowed: false,
        reason: SHARED_DAY_USED,
      };
    }

    store.daily.set(dayKey, usedToday + 1);
    store.lifetime.set(user.id, usedLifetime + 1);
    if (!isAdmin) store.globalNonAdminDaily.set(date, globalToday + 1);
    return { allowed: true, usedToday: usedToday + 1, limitToday: dailyLimit };
  }

  try {
    await ensureUsageTable();

    // Multi-statement ReadCommitted transaction:
    // 1. Set a 3 s lock timeout so stalled peers fail fast.
    // 2. Lock shared daily key + user lifetime key in fixed order (prevents deadlocks & IST-midnight races).
    // 3. Statement 4 takes a FRESH ReadCommitted snapshot AFTER both locks are acquired, then checks & upserts.
    const results = await transaction([
      { text: `SET LOCAL lock_timeout = '3000ms'` },
      { text: `SELECT pg_advisory_xact_lock(hashtext('mudra_quota_day:' || $1::text))`, params: [date] },
      { text: `SELECT pg_advisory_xact_lock(hashtext('mudra_quota_user:' || $1::text))`, params: [user.id] },
      {
        text: `WITH stats AS (
           SELECT
             COALESCE((SELECT calls FROM ai_usage_daily WHERE usage_date = $1::date AND user_id = $2), 0) AS u_today,
             COALESCE((SELECT SUM(calls)::int FROM ai_usage_daily WHERE user_id = $2), 0) AS u_life,
             COALESCE((
               SELECT SUM(a.calls)::int
               FROM ai_usage_daily a
               JOIN users u ON u.id = a.user_id
               WHERE a.usage_date = $1::date AND LOWER(COALESCE(u.email, '')) <> $3 AND LOWER(COALESCE(u.email, '')) <> $8
             ), 0) AS g_today
         ),
         gate AS (
           SELECT
             u_today,
             CASE
               WHEN NOT $5::boolean AND u_life >= $6 THEN 'lifetime'
               WHEN u_today >= $4 THEN 'daily'
               WHEN NOT $5::boolean AND g_today >= $7 THEN 'global'
               ELSE 'ok'
             END AS code
           FROM stats
         ),
         upserted AS (
           INSERT INTO ai_usage_daily (usage_date, user_id, calls, updated_at)
           SELECT $1::date, $2, 1, NOW() FROM gate WHERE code = 'ok'
           ON CONFLICT (usage_date, user_id)
           DO UPDATE SET calls = ai_usage_daily.calls + 1, updated_at = NOW()
           RETURNING calls
         )
         SELECT
           (gate.code = 'ok') AS allowed,
           gate.code AS reason_code,
           COALESCE((SELECT calls FROM upserted), gate.u_today) AS used_today
         FROM gate`,
        params: [
          date,
          user.id,
          getAdminEmail(),
          dailyLimit,
          isAdmin,
          QUOTA_CONFIG.userLifetimeLimit,
          QUOTA_CONFIG.globalNonAdminDailyLimit,
          // Never an empty string here: accounts with no email must stay inside the shared total.
          getJudgeEmail() || "judge-exemption-off",
        ],
      },
    ]);

    const row = results[3]?.[0] as { allowed?: boolean; reason_code?: string; used_today?: number } | undefined;
    if (!row || !row.allowed) {
      const code = row?.reason_code ?? "daily";
      if (code === "lifetime") {
        return {
          allowed: false,
          reason: LIFETIME_USED,
        };
      }
      if (code === "global") {
        return {
          allowed: false,
          reason: SHARED_DAY_USED,
        };
      }
      return {
        allowed: false,
        reason: DAY_USED,
      };
    }

    return { allowed: true, usedToday: Number(row.used_today), limitToday: dailyLimit };
  } catch (err) {
    console.error("[usage] persistent quota check failed:", err instanceof Error ? err.message : err);
    return {
      allowed: false,
      reason: "We could not check your AI calls just now, so this one ran on your device. Try again in a moment.",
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
  dateIst: string;
  totalUsers: number;
  nonAdminCallsToday: number;
  adminCallsToday: number;
  totalCallsLifetime: number;
  users: AdminUsageUserRow[];
}

export async function getAdminUsageSummary(): Promise<AdminUsageSummary> {
  const date = todayIst();
  const adminEmail = getAdminEmail();

  if (!isNeonConfigured()) {
    return {
      dateIst: date,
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
  const [todayAgg] = await query<{ non_admin: string; admin: string }>(
    `SELECT
       COALESCE(SUM(CASE WHEN LOWER(COALESCE(u.email, '')) <> $2 THEN a.calls ELSE 0 END), 0)::text AS non_admin,
       COALESCE(SUM(CASE WHEN LOWER(COALESCE(u.email, '')) = $2 THEN a.calls ELSE 0 END), 0)::text AS admin
     FROM ai_usage_daily a
     JOIN users u ON u.id = a.user_id
     WHERE a.usage_date = $1::date`,
    [date, adminEmail]
  );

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

  const users: AdminUsageUserRow[] = rows.map((r) => ({
    id: r.id,
    email: r.email,
    fullName: r.full_name,
    isAdmin: Boolean(r.email && r.email.trim().toLowerCase() === adminEmail),
    callsToday: Number(r.calls_today ?? 0),
    callsLifetime: Number(r.calls_lifetime ?? 0),
    createdAt: new Date(r.created_at).toISOString(),
  }));

  return {
    dateIst: date,
    totalUsers: Number(countRow?.total ?? users.length),
    nonAdminCallsToday: Number(todayAgg?.non_admin ?? 0),
    adminCallsToday: Number(todayAgg?.admin ?? 0),
    totalCallsLifetime: Number(lifeRow?.total ?? 0),
    users,
  };
}
