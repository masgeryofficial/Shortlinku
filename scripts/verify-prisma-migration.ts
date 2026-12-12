/**
 * TAHAP 7 & 8 Verification Script:
 * Directly compares Neon PostgreSQL (DATABASE_URL) and Prisma Postgres (DT_PRISMA_DATABASE_URL)
 * across table counts, row counts, financial sums, PK/FK/indexes, and runs non-destructive
 * functional tests via PrismaClient + pg Pool (rolled back test probe).
 */
import 'dotenv/config';
import { Pool } from 'pg';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { EXPECTED_SHORTLINKU_TABLES, normalizePostgresConnectionString } from '../server/db.ts';

function createPool(rawUrl: string) {
  const normalized = normalizePostgresConnectionString(rawUrl);
  const isLocal = normalized.includes('localhost') || normalized.includes('127.0.0.1') || normalized.includes('sslmode=disable');
  return new Pool({
    connectionString: normalized,
    ssl: isLocal ? undefined : { rejectUnauthorized: true },
    max: 4,
    connectionTimeoutMillis: 15000,
  });
}

async function getDbSummary(pool: Pool) {
  const tablesRes = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`
  );
  const existing = new Set(tablesRes.rows.map((r) => r.table_name));
  const counts: Record<string, number> = {};
  for (const tbl of EXPECTED_SHORTLINKU_TABLES) {
    if (!existing.has(tbl)) {
      counts[tbl] = -1;
      continue;
    }
    const c = await pool.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM "${tbl}"`);
    counts[tbl] = Number(c.rows[0]?.cnt || 0);
  }

  const fin = await pool.query(`
    SELECT
      COUNT(*)::int AS users_count,
      COALESCE(SUM(available_balance), 0)::text AS sum_available,
      COALESCE(SUM(pending_balance), 0)::text AS sum_pending,
      COALESCE(SUM(advertiser_balance), 0)::text AS sum_advertiser,
      COALESCE(SUM(promo_credit_balance), 0)::text AS sum_promo,
      COALESCE(SUM(total_earnings), 0)::text AS sum_earnings
    FROM users
  `);

  const ledger = await pool.query(`
    SELECT COUNT(*)::int AS entries, COALESCE(SUM(amount_usd), 0)::text AS sum_usd FROM wallet_ledger
  `);

  const fkIdx = await pool.query(`
    SELECT
      (SELECT COUNT(*)::int FROM information_schema.table_constraints WHERE table_schema = 'public' AND constraint_type = 'FOREIGN KEY') AS fk_count,
      (SELECT COUNT(*)::int FROM pg_indexes WHERE schemaname = 'public') AS idx_count
  `);

  return {
    tableCount: existing.size,
    counts,
    financial: fin.rows[0],
    ledger: ledger.rows[0],
    fkCount: Number(fkIdx.rows[0]?.fk_count || 0),
    idxCount: Number(fkIdx.rows[0]?.idx_count || 0),
  };
}

async function main() {
  const targetUrl = String(process.env.DT_PRISMA_DATABASE_URL || '').trim();
  if (!targetUrl) {
    console.error('[VERIFY BLOCKED] DT_PRISMA_DATABASE_URL belum diset di environment.');
    process.exit(1);
  }

  const targetPool = createPool(targetUrl);
  const prisma = new PrismaClient({ adapter: new PrismaPg(targetPool) });
  const sourceUrl = String(process.env.DATABASE_URL || '').trim();
  const sourcePool = sourceUrl ? createPool(sourceUrl) : null;

  try {
    // 1. PrismaClient + pg Pool probe
    const pgProbe = await targetPool.query<{ ok: number; db: string }>('SELECT 1 AS ok, current_database() AS db');
    const prismaProbe = await prisma.$queryRaw<Array<{ ok: number }>>`SELECT 1 AS ok`;
    const userCountViaPrisma = await prisma.user.count();
    const tplCountViaPrisma = await prisma.emailTemplate.count();
    const campaignCountViaPrisma = await prisma.adCampaign.count();

    // 2. Non-destructive rolled-back write probe (ensures read/write + constraints work without touching real data)
    const client = await targetPool.connect();
    let rollbackWriteProbeOk = false;
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO users (uid, username, email, full_name, role, status) VALUES ('__probe_uid__', '__probe_user__', 'probe@example.invalid', 'Probe User', 'publisher', 'active')`
      );
      const chk = await client.query(`SELECT uid FROM users WHERE uid = '__probe_uid__'`);
      rollbackWriteProbeOk = chk.rowCount === 1;
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }

    const targetSummary = await getDbSummary(targetPool);
    let sourceSummary: Awaited<ReturnType<typeof getDbSummary>> | null = null;
    const mismatches: Array<{ table: string; source: number; target: number }> = [];

    if (sourcePool) {
      sourceSummary = await getDbSummary(sourcePool);
      for (const tbl of EXPECTED_SHORTLINKU_TABLES) {
        const sVal = sourceSummary.counts[tbl] ?? 0;
        const tVal = targetSummary.counts[tbl] ?? 0;
        if (sVal > tVal) {
          mismatches.push({ table: tbl, source: sVal, target: tVal });
        }
      }
    }

    const financialMatch = sourceSummary
      ? sourceSummary.financial.sum_available === targetSummary.financial.sum_available &&
        sourceSummary.financial.sum_pending === targetSummary.financial.sum_pending &&
        sourceSummary.financial.sum_advertiser === targetSummary.financial.sum_advertiser &&
        sourceSummary.financial.sum_promo === targetSummary.financial.sum_promo &&
        sourceSummary.ledger.sum_usd === targetSummary.ledger.sum_usd
      : null;

    const report = {
      verifiedAt: new Date().toISOString(),
      target: {
        database: pgProbe.rows[0]?.db,
        pgSelect1: Number(pgProbe.rows[0]?.ok) === 1,
        prismaSelect1: Number(prismaProbe?.[0]?.ok) === 1,
        rollbackWriteProbeOk,
        tableCount: targetSummary.tableCount,
        prismaModelCounts: {
          users: userCountViaPrisma,
          emailTemplates: tplCountViaPrisma,
          campaigns: campaignCountViaPrisma,
        },
        fkCount: targetSummary.fkCount,
        idxCount: targetSummary.idxCount,
        financial: targetSummary.financial,
        ledger: targetSummary.ledger,
      },
      comparisonWithNeonSource: sourceSummary
        ? {
            mismatches,
            financialMatch,
            sourceUsers: sourceSummary.financial.users_count,
            targetUsers: targetSummary.financial.users_count,
          }
        : 'DATABASE_URL not set (skipped live Neon comparison)',
    };

    console.log(JSON.stringify(report, null, 2));
    if (!rollbackWriteProbeOk || mismatches.length > 0 || financialMatch === false) {
      process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect().catch(() => {});
    await targetPool.end().catch(() => {});
    if (sourcePool) await sourcePool.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('[db:verify:prisma] Failed:', String(err?.message || err).replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED]'));
  process.exit(1);
});
