import { Client, type QueryResultRow } from "pg";
import type { D1DatabaseLike } from "./money";

export interface CloudflareDatabaseEnv {
  DB_CORE?: D1DatabaseLike;
  HYPERDRIVE?: {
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

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

export interface DatabaseClientOptions {
  connectionString: string;
  connectionTimeoutMillis: number;
  query_timeout: number;
  statement_timeout: number;
}

export interface DatabaseClientLike {
  connect(): Promise<unknown>;
  query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: T[] }>;
  end(): Promise<unknown>;
}

export const DB_CONNECTION_TIMEOUT_MS = 10_000;
export const DB_QUERY_TIMEOUT_MS = 8_000;
export const DB_STATEMENT_TIMEOUT_MS = 8_000;

/**
 * Executes a callback with a request-scoped pg.Client backed by Cloudflare Hyperdrive.
 * Avoids reusing a module-level pg.Pool across request contexts (which triggers
 * "Cannot perform I/O on behalf of a different request" inside Workers isolates).
 */
export async function withDatabaseClient<T>(
  env: CloudflareDatabaseEnv,
  fn: (client: DatabaseClientLike) => Promise<T>,
  ctx?: ExecutionContextLike,
  clientFactory?: (options: DatabaseClientOptions) => DatabaseClientLike,
): Promise<T> {
  const connectionString = env.HYPERDRIVE?.connectionString;
  if (!connectionString) {
    throw new Error("Cloudflare Hyperdrive connection is not configured");
  }

  const options: DatabaseClientOptions = {
    connectionString,
    connectionTimeoutMillis: DB_CONNECTION_TIMEOUT_MS,
    query_timeout: DB_QUERY_TIMEOUT_MS,
    statement_timeout: DB_STATEMENT_TIMEOUT_MS,
  };

  const client: DatabaseClientLike = clientFactory
    ? clientFactory(options)
    : new Client(options);

  try {
    await client.connect();
    return await fn(client);
  } finally {
    const endPromise = client.end().catch(() => undefined);
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(endPromise);
    } else {
      await endPromise;
    }
  }
}

export async function databaseQuery<T extends QueryResultRow>(
  env: CloudflareDatabaseEnv,
  sql: string,
  params: unknown[] = [],
  ctx?: ExecutionContextLike,
): Promise<T[]> {
  return withDatabaseClient(
    env,
    async (client) => {
      const result = await client.query<T>(sql, params);
      return result.rows;
    },
    ctx,
  );
}

export async function getUserByUid(
  env: CloudflareDatabaseEnv,
  uid: string,
  ctx?: ExecutionContextLike,
): Promise<CloudflareUserRow | null> {
  if (env.DB_CORE) {
    const row = await env.DB_CORE
      .prepare(
        `SELECT uid, username, email, role, status, account_status, deletion_status
           FROM users
          WHERE uid = ?
          LIMIT 1`,
      )
      .bind(uid)
      .first<CloudflareUserRow>();
    return row ?? null;
  }

  const rows = await databaseQuery<CloudflareUserRow>(
    env,
    `SELECT uid, username, email, role, status,
            account_status, deletion_status
       FROM users
      WHERE uid = $1
      LIMIT 1`,
    [uid],
    ctx,
  );

  return rows[0] || null;
}

export async function getUserByUsername(
  env: CloudflareDatabaseEnv,
  username: string,
  ctx?: ExecutionContextLike,
): Promise<CloudflareUserRow | null> {
  if (env.DB_CORE) {
    const row = await env.DB_CORE
      .prepare(
        `SELECT uid, username, email, role, status, account_status, deletion_status
           FROM users
          WHERE LOWER(username) = LOWER(?)
          LIMIT 1`,
      )
      .bind(username)
      .first<CloudflareUserRow>();
    return row ?? null;
  }

  const rows = await databaseQuery<CloudflareUserRow>(
    env,
    `SELECT uid, username, email, role, status,
            account_status, deletion_status
       FROM users
      WHERE LOWER(username) = LOWER($1)
      LIMIT 1`,
    [username],
    ctx,
  );

  return rows[0] || null;
}

export function isAccountAllowed(user: CloudflareUserRow): boolean {
  const status = String(user.status || "active").toLowerCase();
  const accountStatus = String(user.account_status || "active").toLowerCase();
  const deletionStatus = String(user.deletion_status || "none").toLowerCase();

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
