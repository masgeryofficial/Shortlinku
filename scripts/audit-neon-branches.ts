/**
 * READ-ONLY Audit Script for Neon PostgreSQL (shortlinku-production + up to 5 branches)
 * and Target Prisma Postgres (DT_PRISMA_DATABASE_URL).
 * Never runs DDL, INSERT, UPDATE, DELETE, DROP, or TRUNCATE. Never prints credentials.
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Pool } from 'pg';
import { EXPECTED_SHORTLINKU_TABLES, normalizePostgresConnectionString } from '../server/db.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

interface SourceTarget {
  label: string;
  envVar: string;
  url: string;
}

function maskHost(rawUrl: string): string {
  try {
    const u = new URL(normalizePostgresConnectionString(rawUrl));
    const parts = u.hostname.split('.');
    return parts
      .map((p, idx) => (idx === 0 && p.length > 6 ? `${p.slice(0, 6)}***` : idx === parts.length - 1 ? p : `${p.slice(0, 2)}***`))
      .join('.');
  } catch {
    return 'invalid-url';
  }
}

function collectSources(): SourceTarget[] {
  const list: SourceTarget[] = [];
  const add = (label: string, envVar: string, val?: string) => {
    const trimmed = String(val || '').trim();
    if (trimmed) list.push({ label, envVar, url: trimmed });
  };

  add('neon-primary', 'DATABASE_URL', process.env.DATABASE_URL);
  add('neon-unpooled', 'DATABASE_URL_UNPOOLED', process.env.DATABASE_URL_UNPOOLED);
  add('neon-preview', 'DATABASE_URL_PREVIEW', process.env.DATABASE_URL_PREVIEW);
  add('neon-dev', 'DATABASE_URL_DEVELOPMENT', process.env.DATABASE_URL_DEVELOPMENT);
  for (let i = 1; i <= 5; i++) {
    add(`neon-branch-${i}`, `NEON_BRANCH_${i}_URL`, process.env[`NEON_BRANCH_${i}_URL`]);
  }
  const csv = String(process.env.NEON_BRANCH_URLS || '').trim();
  if (csv) {
    csv.split(',').forEach((entry, idx) => {
      add(`neon-branch-list-${idx + 1}`, 'NEON_BRANCH_URLS', entry);
    });
  }
  add('supabase-direct', 'SUPABASE_DATABASE_URL', process.env.SUPABASE_DATABASE_URL);
  add('supabase-pooled', 'SUPABASE_DATABASE_URL_POOLED', process.env.SUPABASE_DATABASE_URL_POOLED);
  add('prisma-postgres-direct', 'PRISMA_DIRECT_URL', process.env.PRISMA_DIRECT_URL);
  add('prisma-postgres-runtime', 'PRISMA_DATABASE_URL', process.env.PRISMA_DATABASE_URL);
  return list;
}

async function auditEndpoint(target: SourceTarget) {
  const normalized = normalizePostgresConnectionString(target.url);
  const isLocal = normalized.includes('localhost') || normalized.includes('127.0.0.1') || normalized.includes('sslmode=disable');
  const pool = new Pool({
    connectionString: normalized,
    ssl: isLocal ? undefined : { rejectUnauthorized: true },
    max: 3,
    connectionTimeoutMillis: 12000,
  });

  try {
    const probe = await pool.query<{ ok: number; db: string; ver: string }>(
      'SELECT 1 AS ok, current_database() AS db, version() AS ver'
    );
    const tablesRes = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name ASC`
    );
    const seqRes = await pool.query<{ sequence_name: string }>(
      `SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema = 'public' ORDER BY sequence_name ASC`
    );
    const viewRes = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.views WHERE table_schema = 'public' ORDER BY table_name ASC`
    );
    const trigRes = await pool.query<{ trigger_name: string }>(
      `SELECT trigger_name FROM information_schema.triggers WHERE trigger_schema = 'public' ORDER BY trigger_name ASC`
    );
    const enumRes = await pool.query<{ typname: string }>(
      `SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE t.typtype = 'e' AND n.nspname = 'public' ORDER BY t.typname ASC`
    );
    const fkRes = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM information_schema.table_constraints WHERE table_schema = 'public' AND constraint_type = 'FOREIGN KEY'`
    );
    const idxRes = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM pg_indexes WHERE schemaname = 'public'`
    );

    const existingTables = tablesRes.rows.map((r) => r.table_name);
    const rowCounts: Record<string, number> = {};
    for (const tbl of existingTables) {
      const cnt = await pool.query<{ c: number }>(`SELECT COUNT(*)::int AS c FROM "${tbl}"`).catch(() => ({ rows: [{ c: -1 }] }));
      rowCounts[tbl] = Number(cnt.rows[0]?.c ?? -1);
    }

    let financialSummary: Record<string, any> | null = null;
    if (existingTables.includes('users')) {
      const u = await pool.query(`
        SELECT
          COUNT(*)::int AS users_count,
          COALESCE(SUM(available_balance), 0)::float8 AS sum_available,
          COALESCE(SUM(pending_balance), 0)::float8 AS sum_pending,
          COALESCE(SUM(advertiser_balance), 0)::float8 AS sum_advertiser,
          COALESCE(SUM(promo_credit_balance), 0)::float8 AS sum_promo,
          MAX(updated_at)::text AS latest_user_update
        FROM users
      `).catch(() => null);
      if (u?.rows?.[0]) financialSummary = u.rows[0];
    }

    let latestActivity: Record<string, string | null> = {};
    for (const checkTbl of ['link_clicks', 'wallet_ledger', 'ad_campaigns', 'ad_impressions', 'ad_clicks']) {
      if (existingTables.includes(checkTbl)) {
        const mx = await pool.query<{ latest: string | null }>(`SELECT MAX(created_at)::text AS latest FROM "${checkTbl}"`).catch(() => null);
        latestActivity[checkTbl] = mx?.rows?.[0]?.latest || null;
      }
    }

    const expectedSet = new Set(EXPECTED_SHORTLINKU_TABLES);
    const missingExpected = EXPECTED_SHORTLINKU_TABLES.filter((t) => !existingTables.includes(t));
    const extraTables = existingTables.filter((t) => !expectedSet.has(t));

    return {
      label: target.label,
      envVar: target.envVar,
      maskedHost: maskHost(target.url),
      connected: Number(probe.rows[0]?.ok) === 1,
      database: probe.rows[0]?.db || 'unknown',
      pgVersion: String(probe.rows[0]?.ver || '').split(',')[0],
      sslEnabled: !isLocal,
      tableCount: existingTables.length,
      missingExpectedCount: missingExpected.length,
      missingExpected,
      extraTables,
      sequences: seqRes.rows.map((r) => r.sequence_name),
      views: viewRes.rows.map((r) => r.table_name),
      triggers: trigRes.rows.map((r) => r.trigger_name),
      enums: enumRes.rows.map((r) => r.typname),
      foreignKeysCount: Number(fkRes.rows[0]?.cnt || 0),
      indexesCount: Number(idxRes.rows[0]?.cnt || 0),
      totalRows: Object.values(rowCounts).reduce((a, b) => a + (b > 0 ? b : 0), 0),
      rowCounts,
      financialSummary,
      latestActivity,
    };
  } catch (err: any) {
    return {
      label: target.label,
      envVar: target.envVar,
      maskedHost: maskHost(target.url),
      connected: false,
      error: String(err?.message || err).replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED]'),
    };
  } finally {
    await pool.end().catch(() => {});
  }
}

async function main() {
  console.log('=== SHORTLINKU READ-ONLY NEON BRANCHES & PRISMA POSTGRES AUDIT ===');
  const sources = collectSources();
  if (sources.length === 0) {
    console.error('[AUDIT BLOCKED] Tidak ada variabel koneksi database ditemukan di environment.');
    console.error('Silakan konfigurasi Secrets berikut di AI Studio sebelum menjalankan audit nyata:');
    console.error('  - DATABASE_URL (Neon primary branch shortlinku_production)');
    console.error('  - DATABASE_URL_PREVIEW (Neon preview branch terisolasi)');
    console.error('  - SUPABASE_DATABASE_URL (Supabase shortlinku-production)');
    console.error('  - PRISMA_DIRECT_URL / PRISMA_DATABASE_URL (Vercel Prisma Postgres prisma-postgres-emerald-compass)');
    process.exitCode = 1;
    return;
  }

  const results = [];
  for (const s of sources) {
    const res = await auditEndpoint(s);
    results.push(res);
  }

  const jsonPath = path.join(ROOT_DIR, 'data', 'platform_store.json');
  let jsonBaseline: Record<string, any> | null = null;
  if (fs.existsSync(jsonPath)) {
    const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    jsonBaseline = {
      users: Object.keys(raw.users || {}).length,
      shortLinks: Object.keys(raw.shortLinks || {}).length,
      directLinks: Object.keys(raw.directLinks || {}).length,
      campaigns: Object.keys(raw.campaigns || {}).length,
      websites: Object.keys(raw.websites || {}).length,
      clicks: Object.keys(raw.clicks || {}).length,
      withdrawals: Object.keys(raw.withdrawals || {}).length,
      topups: Object.keys(raw.topups || {}).length,
      walletLedger: Object.keys(raw.walletLedger || {}).length,
    };
  }

  console.log(JSON.stringify({ auditedAt: new Date().toISOString(), jsonBaseline, endpoints: results }, null, 2));
}

main().catch((err) => {
  console.error('Audit failed:', err?.message || err);
  process.exit(1);
});
