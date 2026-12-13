import { Pool } from 'pg';
import {
  getPool,
  normalizePostgresConnectionString,
  resolvePostgresSslOptions,
} from './db.ts';
import { getServiceDatabase } from './serviceBinding.ts';

/**
 * The Prisma ORM 8 client arrives through the service declaration
 * (service.mjs): on Prisma Compute and under `prisma dev`,
 * `service.load().db.client` is the typed client built from the emitted
 * contract. Outside that runtime there is none.
 */
export function getPrismaClient(): unknown | null {
  const db = getServiceDatabase();
  return db?.client ?? null;
}

export async function probePrismaClientConnection(): Promise<{
  connected: boolean;
  select1Ok: boolean;
  error?: string;
}> {
  const client = getPrismaClient();
  if (!client) {
    return {
      connected: false,
      select1Ok: false,
      error: 'Database not wired through the service declaration or client unavailable',
    };
  }
  try {
    const res = await getPool().query<{ ok: number }>('SELECT 1 AS ok');
    const ok = Number(res?.rows?.[0]?.ok) === 1;
    return {
      connected: ok,
      select1Ok: ok,
    };
  } catch (err: any) {
    return {
      connected: false,
      select1Ok: false,
      error: String(err?.message || err || 'Prisma probe failed')
        .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED_DB_URL]')
        .replace(/prisma\+postgres:\/\/[^\s'"]+/gi, '[REDACTED_PRISMA_URL]')
        .slice(0, 220),
    };
  }
}

export interface PrismaTargetProbeResult {
  target: string;
  configured: boolean;
  connected: boolean;
  select1Ok: boolean;
  scheme: string;
  adapterMode: 'prisma-adapter-pg' | 'prisma-accelerate' | 'unconfigured';
  database: string | null;
  pgVersion: string | null;
  latencyMs: number;
  modelCount: number;
  error: string | null;
}

/**
 * Strictly READ-ONLY probe against any specific PostgreSQL / Prisma Postgres URL.
 * Supports both standard postgresql:// URLs and prisma+postgres:// URLs whose
 * direct database URL is embedded.
 */
export async function probePrismaClientWithUrl(
  target: string,
  rawUrl: string
): Promise<PrismaTargetProbeResult> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return {
      target,
      configured: false,
      connected: false,
      select1Ok: false,
      scheme: 'none',
      adapterMode: 'unconfigured',
      database: null,
      pgVersion: null,
      latencyMs: 0,
      modelCount: 63,
      error: 'Connection string not configured',
    };
  }

  let scheme = 'unknown';
  try {
    scheme = new URL(trimmed).protocol.replace(':', '');
  } catch {
    scheme = trimmed.split(':')[0] || 'invalid';
  }

  const start = Date.now();
  let tempPool: Pool | null = null;

  try {
    const normalized = normalizePostgresConnectionString(trimmed);
    tempPool = new Pool({
      connectionString: normalized,
      ssl: resolvePostgresSslOptions(normalized),
      max: 2,
      connectionTimeoutMillis: 9000,
      idleTimeoutMillis: 3000,
      allowExitOnIdle: true,
    });

    const rows = await Promise.race([
      tempPool.query<{ ok: number; db: string; pg_ver: string }>(
        'SELECT 1 AS ok, current_database() AS db, split_part(version(), \',\', 1) AS pg_ver'
      ),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Prisma ORM SELECT 1 probe timeout (10000ms)')), 10000)
      ),
    ]);

    const row = rows?.rows?.[0];
    const ok = Number(row?.ok) === 1;
    return {
      target,
      configured: true,
      connected: ok,
      select1Ok: ok,
      scheme,
      adapterMode: trimmed.startsWith('prisma+postgres://') ? 'prisma-accelerate' : 'prisma-adapter-pg',
      database: row?.db ? String(row.db) : null,
      pgVersion: row?.pg_ver ? String(row.pg_ver) : null,
      latencyMs: Date.now() - start,
      modelCount: 63,
      error: null,
    };
  } catch (err: any) {
    return {
      target,
      configured: true,
      connected: false,
      select1Ok: false,
      scheme,
      adapterMode: trimmed.startsWith('prisma+postgres://') ? 'prisma-accelerate' : 'prisma-adapter-pg',
      database: null,
      pgVersion: null,
      latencyMs: Date.now() - start,
      modelCount: 63,
      error: String(err?.message || err || 'Prisma ORM probe failed')
        .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED_DB_URL]')
        .replace(/prisma\+postgres:\/\/[^\s'"]+/gi, '[REDACTED_PRISMA_URL]')
        .slice(0, 220),
    };
  } finally {
    if (tempPool) {
      await tempPool.end().catch(() => {});
    }
  }
}

export async function disconnectPrismaClient(): Promise<void> {
  // The service-bound client and pool are owned by the runtime; nothing to close here.
}
