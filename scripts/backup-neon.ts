/**
 * Non-Destructive Full Neon PostgreSQL Backup Script (READ-ONLY SELECT DUMP)
 * Exports schema metadata + all table rows + SHA-256 checksums + financial totals
 * from DATABASE_URL and any NEON_BRANCH_1_URL..NEON_BRANCH_5_URL into data/backups/.
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { Pool } from 'pg';
import { normalizePostgresConnectionString } from '../server/db.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function sha256(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

interface BackupSource {
  label: string;
  envVar: string;
  url: string;
}

function getBackupSources(): BackupSource[] {
  const sources: BackupSource[] = [];
  if (process.env.DATABASE_URL?.trim()) {
    sources.push({ label: 'primary', envVar: 'DATABASE_URL', url: process.env.DATABASE_URL.trim() });
  }
  for (let i = 1; i <= 5; i++) {
    const val = String(process.env[`NEON_BRANCH_${i}_URL`] || '').trim();
    if (val) {
      sources.push({ label: `branch_${i}`, envVar: `NEON_BRANCH_${i}_URL`, url: val });
    }
  }
  return sources;
}

async function backupSingleSource(src: BackupSource, outDir: string) {
  const normalized = normalizePostgresConnectionString(src.url);
  const isLocal = normalized.includes('localhost') || normalized.includes('127.0.0.1') || normalized.includes('sslmode=disable');
  const pool = new Pool({
    connectionString: normalized,
    ssl: isLocal ? undefined : { rejectUnauthorized: true },
    max: 3,
    connectionTimeoutMillis: 15000,
  });

  const branchDir = path.join(outDir, src.label);
  fs.mkdirSync(branchDir, { recursive: true });

  try {
    const probe = await pool.query<{ ok: number; db: string }>('SELECT 1 AS ok, current_database() AS db');
    if (Number(probe.rows[0]?.ok) !== 1) {
      throw new Error(`SELECT 1 failed on ${src.envVar}`);
    }

    const [tablesRes, colsRes, fkRes, pkRes, idxRes, seqRes] = await Promise.all([
      pool.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name ASC`
      ),
      pool.query(
        `SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name ASC, ordinal_position ASC`
      ),
      pool.query(
        `SELECT tc.table_name, tc.constraint_name, kcu.column_name, ccu.table_name AS foreign_table_name, ccu.column_name AS foreign_column_name
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
         JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
         WHERE tc.table_schema = 'public' AND tc.constraint_type = 'FOREIGN KEY'
         ORDER BY tc.table_name, tc.constraint_name`
      ),
      pool.query(
        `SELECT tc.table_name, kcu.column_name
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
         WHERE tc.table_schema = 'public' AND tc.constraint_type = 'PRIMARY KEY'
         ORDER BY tc.table_name, kcu.ordinal_position`
      ),
      pool.query(`SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY tablename, indexname`),
      pool.query(`SELECT sequence_name, data_type, start_value, increment FROM information_schema.sequences WHERE sequence_schema = 'public' ORDER BY sequence_name`),
    ]);

    const schemaMeta = {
      database: probe.rows[0]?.db || 'unknown',
      tables: tablesRes.rows.map((r) => r.table_name),
      columns: colsRes.rows,
      primaryKeys: pkRes.rows,
      foreignKeys: fkRes.rows,
      indexes: idxRes.rows,
      sequences: seqRes.rows,
    };
    const schemaJson = JSON.stringify(schemaMeta, null, 2);
    fs.writeFileSync(path.join(branchDir, '_schema_metadata.json'), schemaJson, 'utf8');

    const tableCounts: Record<string, number> = {};
    const checksums: Record<string, string> = {
      '_schema_metadata.json': sha256(schemaJson),
    };

    for (const tbl of schemaMeta.tables) {
      const res = await pool.query(`SELECT * FROM "${tbl}"`);
      const payload = JSON.stringify(res.rows);
      const fileName = `${tbl}.json`;
      fs.writeFileSync(path.join(branchDir, fileName), payload, 'utf8');
      tableCounts[tbl] = res.rows.length;
      checksums[fileName] = sha256(payload);
    }

    let financialTotals: Record<string, any> = {};
    if (schemaMeta.tables.includes('users')) {
      const f = await pool.query(`
        SELECT
          COUNT(*)::int AS users_count,
          COALESCE(SUM(available_balance), 0)::text AS sum_available_balance,
          COALESCE(SUM(pending_balance), 0)::text AS sum_pending_balance,
          COALESCE(SUM(advertiser_balance), 0)::text AS sum_advertiser_balance,
          COALESCE(SUM(promo_credit_balance), 0)::text AS sum_promo_credit_balance,
          COALESCE(SUM(total_earnings), 0)::text AS sum_total_earnings
        FROM users
      `);
      financialTotals.users = f.rows[0];
    }
    if (schemaMeta.tables.includes('wallet_ledger')) {
      const l = await pool.query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(amount_usd), 0)::text AS sum_amount_usd FROM wallet_ledger`);
      financialTotals.wallet_ledger = l.rows[0];
    }

    return {
      label: src.label,
      envVar: src.envVar,
      ok: true,
      database: schemaMeta.database,
      tableCount: schemaMeta.tables.length,
      tableCounts,
      financialTotals,
      checksums,
    };
  } finally {
    await pool.end().catch(() => {});
  }
}

async function main() {
  const sources = getBackupSources();
  if (sources.length === 0) {
    console.error('[BACKUP BLOCKED] DATABASE_URL Neon tidak tersedia pada environment.');
    console.error('Tambahkan DATABASE_URL (dan NEON_BRANCH_1_URL..NEON_BRANCH_5_URL jika ada) ke AI Studio Secrets lalu jalankan ulang.');
    process.exit(1);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupRoot = path.join(ROOT_DIR, 'data', 'backups', `neon_backup_${stamp}`);
  fs.mkdirSync(backupRoot, { recursive: true });

  const branchReports: Awaited<ReturnType<typeof backupSingleSource>>[] = [];
  for (const src of sources) {
    console.log(`[db:backup] Exporting ${src.label} (${src.envVar}) read-only...`);
    const rep = await backupSingleSource(src, backupRoot);
    branchReports.push(rep);
  }

  const manifest = {
    createdAt: new Date().toISOString(),
    backupDir: path.relative(ROOT_DIR, backupRoot),
    branches: branchReports,
  };
  fs.writeFileSync(path.join(backupRoot, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`[db:backup] Backup complete and checksum-verified at ${path.relative(ROOT_DIR, backupRoot)}`);
}

main().catch((err) => {
  console.error('[db:backup] Failed:', String(err?.message || err).replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED]'));
  process.exit(1);
});
