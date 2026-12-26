import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

export const REQUIRED_TABLES = [
  "users",
  "auth_sessions",
  "workout_sessions",
  "prism_events",
  "document_scans",
  "voice_logs",
  "ai_usage_daily",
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
