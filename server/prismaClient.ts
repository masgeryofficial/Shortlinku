import type { PrismaClient } from '@prisma/client';
import prismaPkg from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import {
  getPool,
  hasDatabaseUrl,
  normalizePostgresConnectionString,
  resolvePostgresSslOptions,
} from './db.ts';

const PrismaClientConstructor =
  (prismaPkg as any)?.PrismaClient ||
  (prismaPkg as any)?.default?.PrismaClient ||
  (prismaPkg as any);

let prismaSingleton: PrismaClient | null = null;

export function getPrismaClient(): PrismaClient | null {
  if (!hasDatabaseUrl()) {
    return null;
  }
  if (!prismaSingleton && typeof PrismaClientConstructor === 'function') {
    try {
      const adapter = new PrismaPg(getPool());
      prismaSingleton = new PrismaClientConstructor({ adapter });
    } catch (err) {
      console.warn('[prisma] Failed to initialize Prisma client:', (err as any)?.message || err);
      return null;
    }
  }
  return prismaSingleton;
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
      error: 'Database URL not configured or Prisma client unavailable',
    };
  }
  try {
    const rows = await client.$queryRaw<Array<{ ok: number }>>`SELECT 1 AS ok`;
    const ok = Number(rows?.[0]?.ok) === 1;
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
 * Strictly READ-ONLY Prisma ORM 7 probe against any specific PostgreSQL / Prisma Postgres URL.
 * Supports both standard postgresql:// URLs (via @prisma/adapter-pg) and prisma+postgres:// URLs.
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
  let tempClient: PrismaClient | null = null;

  try {
    if (trimmed.startsWith('prisma+postgres://')) {
      tempClient = new PrismaClientConstructor({ accelerateUrl: trimmed });
    } else {
      const normalized = normalizePostgresConnectionString(trimmed);
      tempPool = new Pool({
        connectionString: normalized,
        ssl: resolvePostgresSslOptions(normalized),
        max: 2,
        connectionTimeoutMillis: 9000,
        idleTimeoutMillis: 3000,
        allowExitOnIdle: true,
      });
      const adapter = new PrismaPg(tempPool);
      tempClient = new PrismaClientConstructor({ adapter });
    }

    if (!tempClient) {
      throw new Error('PrismaClient constructor unavailable');
    }

    const rows = await Promise.race([
      tempClient.$queryRaw<Array<{ ok: number; db: string; pg_ver: string }>>`
        SELECT 1 AS ok, current_database() AS db, split_part(version(), ',', 1) AS pg_ver
      `,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Prisma ORM SELECT 1 probe timeout (10000ms)')), 10000)
      ),
    ]);

    const row = rows?.[0];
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
    if (tempClient) {
      await tempClient.$disconnect().catch(() => {});
    }
    if (tempPool) {
      await tempPool.end().catch(() => {});
    }
  }
}

export async function disconnectPrismaClient(): Promise<void> {
  if (prismaSingleton) {
    await prismaSingleton.$disconnect().catch(() => {});
    prismaSingleton = null;
  }
}
