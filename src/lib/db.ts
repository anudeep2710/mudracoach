import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

export const REQUIRED_TABLES = [
  "users",
  "auth_sessions",
  "workout_sessions",
  "prism_events",
  "document_scans",
  "voice_logs",
  "ai_usage_daily",
  "audit_logs",
] as const;

// Lazy client: nothing here runs at import/build time, so a missing DATABASE_URL never breaks `next build`.
let client: NeonQueryFunction<false, false> | null = null;
let clientUrl: string | null = null;

function databaseUrl(): string | null {
  const url = process.env.DATABASE_URL?.trim();
  return url ? url : null;
}

export function isNeonConfigured(): boolean {
  return databaseUrl() !== null;
}

function getSql(): NeonQueryFunction<false, false> {
  const url = databaseUrl();
  if (!url) throw new Error("DATABASE_URL is not configured");
  if (!client || clientUrl !== url) {
    client = neon(url);
    clientUrl = url;
  }
  return client;
}

function isTransientDnsError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const src = (err as { sourceError?: { cause?: { code?: string } } }).sourceError;
  const code = src?.cause?.code ?? (err as { cause?: { code?: string } }).cause?.code;
  return code === "ENOTFOUND" || code === "EAI_AGAIN";
}

/** Run one parameterized statement ($1, $2, ...) over Neon HTTP. Never interpolate user input into `text`. */
export async function query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  // A failed address lookup means the statement never left this machine, so trying again cannot run it twice.
  // Some home routers fail the lookup several times in a row, so one retry is not enough.
  for (let attempt = 0; ; attempt++) {
    try {
      const rows = await getSql().query(text, params);
      return rows as unknown as T[];
    } catch (err) {
      if (!isTransientDnsError(err) || attempt >= DNS_RETRY_DELAYS_MS.length) throw err;
      await new Promise((r) => setTimeout(r, DNS_RETRY_DELAYS_MS[attempt]));
    }
  }
}

/**
 * Run multiple parameterized statements in a single ReadCommitted Neon HTTP transaction.
 * Each statement takes a fresh MVCC snapshot after earlier statements (including advisory locks) finish.
 */
export async function transaction(
  statements: { text: string; params?: unknown[] }[]
): Promise<Record<string, unknown>[][]> {
  for (let attempt = 0; ; attempt++) {
    try {
      const results = await getSql().transaction(
        (tx) => statements.map((s) => tx.query(s.text, s.params ?? [])),
        { isolationLevel: "ReadCommitted" }
      );
      return results as unknown as Record<string, unknown>[][];
    } catch (err) {
      if (!isTransientDnsError(err) || attempt >= DNS_RETRY_DELAYS_MS.length) throw err;
      await new Promise((r) => setTimeout(r, DNS_RETRY_DELAYS_MS[attempt]));
    }
  }
}

const DNS_RETRY_DELAYS_MS = [250, 500, 1000, 1500];

// ---------------------------------------------------------------------------
// Upgrades for a database made from an earlier db/schema.sql. They only add columns and a table.
// ---------------------------------------------------------------------------

const ADDED_COLUMNS: [table: string, column: string, definition: string][] = [
  ["auth_sessions", "user_agent", "TEXT"],
  ["auth_sessions", "ip_hint", "TEXT"],
  ["auth_sessions", "last_seen_at", "TIMESTAMPTZ DEFAULT NOW()"],
  ["auth_sessions", "stepup_hash", "TEXT"],
  ["auth_sessions", "stepup_expires_at", "TIMESTAMPTZ"],
  ["users", "daily_target_sets", "INT"],
  ["users", "daily_target_reps", "INT"],
  ["workout_sessions", "source", "TEXT NOT NULL DEFAULT 'camera'"],
];

const AUDIT_TABLE = `CREATE TABLE IF NOT EXISTS audit_logs (
  id            UUID PRIMARY KEY,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  event_type    TEXT NOT NULL,
  ip_hint       TEXT,
  detail        TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`;

const SCHEMA_RETRY_MS = 30_000;
let schemaReady = false;
let schemaCheck: Promise<boolean> | null = null;
let schemaFailedAt = 0;

/** What is still missing. Reading the catalogue takes no lock, unlike ALTER TABLE, which does even when it has nothing to add. */
async function missingSchema(): Promise<{ columns: typeof ADDED_COLUMNS; audit: boolean }> {
  const rows = await query<{ table_name: string; column_name: string }>(
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name IN ('auth_sessions', 'users', 'workout_sessions', 'audit_logs')`
  );
  const have = new Set(rows.map((r) => `${r.table_name}.${r.column_name}`));
  return { columns: ADDED_COLUMNS.filter(([table, column]) => !have.has(`${table}.${column}`)), audit: !have.has("audit_logs.id") };
}

async function upgradeSchema(): Promise<void> {
  const missing = await missingSchema();
  if (missing.columns.length === 0 && !missing.audit) return;
  await transaction([
    // Another server upgrading at the same moment waits its turn; a busy table makes this give up, not hang.
    { text: `SET LOCAL lock_timeout = '3000ms'` },
    { text: `SELECT pg_advisory_xact_lock(hashtext('mudra_schema'))` },
    ...missing.columns.map(([table, column, definition]) => ({
      text: `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${definition}`, // constants only, not user input
    })),
    { text: AUDIT_TABLE },
    { text: `CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC)` },
  ]);
}

/**
 * True once the newer columns and the audit table exist. Runs once per server instance and never throws.
 * On false, callers must use only the original columns, so a failed upgrade can never lock anyone out.
 */
export async function ensureSchema(): Promise<boolean> {
  if (schemaReady) return true;
  if (!isNeonConfigured() || Date.now() - schemaFailedAt < SCHEMA_RETRY_MS) return false;
  if (!schemaCheck) {
    schemaCheck = upgradeSchema()
      .then(() => {
        schemaReady = true;
        return true;
      })
      .catch((err) => {
        schemaFailedAt = Date.now();
        console.error("[db] schema upgrade failed, using the original columns:", err instanceof Error ? err.message : err);
        return false;
      })
      .finally(() => {
        schemaCheck = null;
      });
  }
  return schemaCheck;
}

export interface DbHealth {
  storage: "neon" | "memory";
  connected: boolean;
  tablesReady: boolean;
  missingTables: string[];
}

export async function checkDbHealth(): Promise<DbHealth> {
  if (!isNeonConfigured()) {
    // In-memory fallback: there is no database, so no tables exist.
    return { storage: "memory", connected: false, tablesReady: false, missingTables: [...REQUIRED_TABLES] };
  }
  try {
    await ensureSchema();
    const inList = REQUIRED_TABLES.map((t) => `'${t}'`).join(", "); // constants only, not user input
    const rows = await query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = current_schema() AND table_name IN (${inList})`
    );
    const present = new Set(rows.map((r) => r.table_name));
    const missingTables = REQUIRED_TABLES.filter((t) => !present.has(t));
    return { storage: "neon", connected: true, tablesReady: missingTables.length === 0, missingTables };
  } catch (err) {
    console.error("[db] health check failed:", err instanceof Error ? err.message : err);
    return { storage: "neon", connected: false, tablesReady: false, missingTables: [...REQUIRED_TABLES] };
  }
}
