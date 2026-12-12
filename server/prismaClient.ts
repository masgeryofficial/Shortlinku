import type { PrismaClient } from '@prisma/client';
import prismaPkg from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { getPool, hasDatabaseUrl } from './db.ts';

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
        .slice(0, 200),
    };
  }
}

export async function disconnectPrismaClient(): Promise<void> {
  if (prismaSingleton) {
    await prismaSingleton.$disconnect().catch(() => {});
    prismaSingleton = null;
  }
}
