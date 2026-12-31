import { Pool, type QueryResultRow } from "pg";

export interface CloudflareDatabaseEnv {
  HYPERDRIVE: {
    connectionString: string;
  };
}

export interface CloudflareUserRow extends QueryResultRow {
  uid: string;
  username: string;
  email: string;
  role: string;
  status: string;
  account_status?: string | null;
  deletion_status?: string | null;
}

let pool: Pool | null = null;
let poolConnectionString = "";

export function getWorkerPool(env: CloudflareDatabaseEnv): Pool {
  const connectionString = env.HYPERDRIVE?.connectionString;

  if (!connectionString) {
    throw new Error("Cloudflare Hyperdrive connection is not configured");
  }

  if (pool && poolConnectionString === connectionString) {
    return pool;
  }

  if (pool) {
    void pool.end().catch(() => undefined);
  }

  pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000,
    allowExitOnIdle: true,
  });

  poolConnectionString = connectionString;
  return pool;
}

export async function databaseQuery<T extends Record<string, unknown>>(
  env: CloudflareDatabaseEnv,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result = await getWorkerPool(env).query<T>(sql, params);
  return result.rows;
}

export async function getUserByUid(
  env: CloudflareDatabaseEnv,
  uid: string,
): Promise<CloudflareUserRow | null> {
  const rows = await databaseQuery<CloudflareUserRow>(
    env,
    `SELECT uid, username, email, role, status,
            account_status, deletion_status
       FROM users
      WHERE uid = $1
      LIMIT 1`,
    [uid],
  );

  return rows[0] || null;
}

export async function getUserByUsername(
  env: CloudflareDatabaseEnv,
  username: string,
): Promise<CloudflareUserRow | null> {
  const rows = await databaseQuery<CloudflareUserRow>(
    env,
    `SELECT uid, username, email, role, status,
            account_status, deletion_status
       FROM users
      WHERE LOWER(username) = LOWER($1)
      LIMIT 1`,
    [username],
  );

  return rows[0] || null;
}

export function isAccountAllowed(user: CloudflareUserRow): boolean {
  const status = String(user.status || "active").toLowerCase();
  const accountStatus = String(user.account_status || "active").toLowerCase();
  const deletionStatus = String(user.deletion_status || "active").toLowerCase();

  const blocked = new Set([
    "suspended",
    "banned",
    "blocked",
    "disabled",
    "deactivated",
    "deleted",
    "deletion_pending",
    "pending_deletion",
    "pending_delete",
  ]);

  return (
    !blocked.has(status) &&
    !blocked.has(accountStatus) &&
    !blocked.has(deletionStatus)
  );
}

export function isAdminRole(role: unknown): boolean {
  const normalized = String(role || "").toLowerCase();
  return normalized === "admin" || normalized === "super_admin";
}
