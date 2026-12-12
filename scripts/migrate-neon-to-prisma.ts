/**
 * Idempotent, Non-Destructive Neon -> Prisma Postgres (DT_PRISMA_DATABASE_URL) Migration Script
 * - Strictly validates DT_PRISMA_DATABASE_URL before touching any schema/data.
 * - Requires a valid Neon source connection (DATABASE_URL) or verified Neon backup directory.
 * - Creates/verifies 55 tables on Prisma Postgres without dropping or truncating data.
 * - Migrates all tables in topological FK dependency order, preserving original IDs, UIDs,
 *   timestamps, financial balances, statuses, and custom overrides.
 * - Reconciles unique non-conflicting records from optional NEON_BRANCH_1_URL..NEON_BRANCH_5_URL.
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Pool, type PoolClient } from 'pg';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  EXPECTED_SHORTLINKU_TABLES,
  normalizePostgresConnectionString,
  runPostgresMigrations,
} from '../server/db.ts';
import { createDefaultEmailTemplates } from '../server/emailService.ts';
import { EMAIL_TEMPLATE_META_MAP } from '../server/emailTemplatesCatalog.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const TOPOLOGICAL_ORDER: string[] = [
  'users',
  'settings',
  'platform_state_kv',
  'country_cpm_rates',
  'email_branding_config',
  'email_assets',
  'email_templates',
  'email_preferences',
  'direct_link_ad_slot_settings',
  'website_themes',
  'articles',
  'help_articles',
  'seo_redirects',
  'websites',
  'support_tickets',
  'account_sanctions',
  'live_chat_sessions',
  'short_links',
  'direct_links',
  'ad_units',
  'ad_campaigns',
  'withdrawals',
  'advertiser_topups',
  'identity_verifications',
  'adsense_integrations',
  'api_keys',
  'support_chat_messages',
  'account_lifecycle_logs',
  'account_appeals',
  'account_appeal_history',
  'live_chat_messages',
  'wallet_ledger',
  'link_clicks',
  'ad_impressions',
  'ad_clicks',
  'direct_link_sessions',
  'ad_server_logs',
  'notifications',
  'notification_reads',
  'audit_logs',
  'guest_links',
  'blocked_ads',
  'ad_reports',
  'fraud_alerts',
  'traffic_appeals',
  'blacklisted_ips',
  'user_sessions',
  'email_activations',
  'email_logs',
  'email_queue',
  'password_reset_tokens',
  'auth_security_logs',
  'payment_webhook_logs',
  'publisher_events',
  'advertiser_video_assets',
];

function createPoolFromUrl(rawUrl: string): Pool {
  const normalized = normalizePostgresConnectionString(rawUrl);
  const isLocal = normalized.includes('localhost') || normalized.includes('127.0.0.1') || normalized.includes('sslmode=disable');
  return new Pool({
    connectionString: normalized,
    ssl: isLocal ? undefined : { rejectUnauthorized: true },
    max: 5,
    connectionTimeoutMillis: 15000,
  });
}

async function getTargetColumnTypes(client: PoolClient, tableName: string): Promise<Map<string, string>> {
  const res = await client.query<{ column_name: string; data_type: string; udt_name: string }>(
    `SELECT column_name, data_type, udt_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
    [tableName]
  );
  const map = new Map<string, string>();
  for (const r of res.rows) {
    map.set(r.column_name, `${r.data_type}:${r.udt_name}`);
  }
  return map;
}

function serializeValue(val: unknown, colType: string): unknown {
  if (val === undefined) return null;
  if (val === null) return null;
  if (colType.includes('jsonb') || colType.startsWith('json:')) {
    return typeof val === 'string' ? val : JSON.stringify(val);
  }
  return val;
}

async function copyTableRows(
  targetPool: Pool,
  tableName: string,
  rows: Record<string, any>[],
  batchSize = 200
): Promise<{ attempted: number; inserted: number }> {
  if (rows.length === 0) return { attempted: 0, inserted: 0 };

  const client = await targetPool.connect();
  let inserted = 0;
  try {
    const colTypes = await getTargetColumnTypes(client, tableName);
    const targetCols = Array.from(colTypes.keys());
    if (targetCols.length === 0) return { attempted: rows.length, inserted: 0 };

    const sampleKeys = Object.keys(rows[0]);
    const copyCols = sampleKeys.filter((k) => colTypes.has(k));
    if (copyCols.length === 0) return { attempted: rows.length, inserted: 0 };

    const colListSql = copyCols.map((c) => `"${c}"`).join(', ');

    for (let i = 0; i < rows.length; i += batchSize) {
      const chunk = rows.slice(i, i + batchSize);
      await client.query('BEGIN');
      try {
        for (const row of chunk) {
          const params: unknown[] = [];
          const placeholders: string[] = [];
          copyCols.forEach((col, idx) => {
            const cType = colTypes.get(col) || '';
            const rawVal = serializeValue(row[col], cType);
            params.push(rawVal);
            placeholders.push(cType.includes('jsonb') ? `$${idx + 1}::jsonb` : `$${idx + 1}`);
          });
          const sql = `INSERT INTO "${tableName}" (${colListSql}) VALUES (${placeholders.join(', ')}) ON CONFLICT DO NOTHING`;
          const res = await client.query(sql, params);
          inserted += res.rowCount || 0;
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }
  } finally {
    client.release();
  }

  return { attempted: rows.length, inserted };
}

async function main() {
  const targetUrl = String(process.env.DT_PRISMA_DATABASE_URL || '').trim();
  if (!targetUrl) {
    console.error('[MIGRATION BLOCKED] Environment Variable DT_PRISMA_DATABASE_URL belum diset.');
    console.error('Silakan tambahkan Secret DT_PRISMA_DATABASE_URL (Prisma Postgres prisma-postgres-fuchsia-lighthouse) di AI Studio Secrets.');
    process.exit(1);
  }

  const primarySourceUrl = String(process.env.DATABASE_URL || '').trim();
  const backupDirArg = process.argv.find((a) => a.startsWith('--from-backup='));
  const backupBranchDir = backupDirArg ? backupDirArg.split('=')[1] : '';

  if (!primarySourceUrl && !backupBranchDir) {
    console.error('[MIGRATION BLOCKED] Sumber Neon (DATABASE_URL) atau flag --from-backup=<path> belum tersedia.');
    console.error('Tambahkan DATABASE_URL Neon ke AI Studio Secrets atau jalankan npm run db:backup terlebih dahulu.');
    process.exit(1);
  }

  // 1. Validate Target Prisma Postgres via pg + PrismaClient
  const targetPool = createPoolFromUrl(targetUrl);
  const prisma = new PrismaClient({ adapter: new PrismaPg(targetPool) });
  try {
    const probe = await targetPool.query<{ ok: number; db: string }>('SELECT 1 AS ok, current_database() AS db');
    const prismaProbe = await prisma.$queryRaw<Array<{ ok: number }>>`SELECT 1 AS ok`;
    if (Number(probe.rows[0]?.ok) !== 1 || Number(prismaProbe?.[0]?.ok) !== 1) {
      throw new Error('Target Prisma Postgres SELECT 1 failed');
    }
    console.log(`[db:migrate:prisma] Target Prisma Postgres connected: db="${probe.rows[0]?.db}" (pg + PrismaClient verified)`);

    // 2. Ensure all 55 schema tables & indexes exist on target Prisma Postgres (idempotent, non-destructive)
    process.env.ENABLE_POSTGRES_SCHEMA_MIGRATION = 'true';
    process.env.SHORTLINKU_DEPLOYMENT_MODE = 'production';
    await runPostgresMigrations();
    console.log(`[db:migrate:prisma] Target schema aligned (${EXPECTED_SHORTLINKU_TABLES.length} tables verified).`);

    // 3. Collect ordered source pools (primary first, then branch_1..branch_5 for non-conflicting unique delta merge)
    const sourcePools: Array<{ label: string; pool: Pool }> = [];
    if (primarySourceUrl) {
      sourcePools.push({ label: 'primary', pool: createPoolFromUrl(primarySourceUrl) });
    }
    for (let i = 1; i <= 5; i++) {
      const bUrl = String(process.env[`NEON_BRANCH_${i}_URL`] || '').trim();
      if (bUrl) sourcePools.push({ label: `branch_${i}`, pool: createPoolFromUrl(bUrl) });
    }

    const migrationStats: Record<string, Record<string, { attempted: number; inserted: number }>> = {};

    if (backupBranchDir && fs.existsSync(backupBranchDir)) {
      console.log(`[db:migrate:prisma] Importing from verified Neon backup directory: ${backupBranchDir}`);
      migrationStats.backup = {};
      for (const tbl of TOPOLOGICAL_ORDER) {
        const file = path.join(backupBranchDir, `${tbl}.json`);
        if (!fs.existsSync(file)) continue;
        const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
        const res = await copyTableRows(targetPool, tbl, Array.isArray(rows) ? rows : []);
        migrationStats.backup[tbl] = res;
      }
    }

    for (const src of sourcePools) {
      migrationStats[src.label] = {};
      const srcProbe = await src.pool.query('SELECT 1 AS ok');
      if (Number(srcProbe.rows[0]?.ok) !== 1) {
        throw new Error(`Source ${src.label} SELECT 1 failed`);
      }
      const tblsRes = await src.pool.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
      );
      const srcTables = new Set(tblsRes.rows.map((r) => r.table_name));
      const extraTables = Array.from(srcTables).filter((t) => !TOPOLOGICAL_ORDER.includes(t));
      const orderedTables = [...TOPOLOGICAL_ORDER, ...extraTables];

      for (const tbl of orderedTables) {
        if (!srcTables.has(tbl)) continue;
        const dataRes = await src.pool.query(`SELECT * FROM "${tbl}"`);
        const copyRes = await copyTableRows(targetPool, tbl, dataRes.rows);
        migrationStats[src.label][tbl] = copyRes;
        if (copyRes.attempted > 0) {
          console.log(`[db:migrate:prisma] [${src.label}] ${tbl}: ${copyRes.inserted}/${copyRes.attempted} rows migrated`);
        }
      }
      await src.pool.end().catch(() => {});
    }

    // 4. Ensure all 65 SMTP email templates exist without overwriting custom Neon overrides
    const defaultTemplates = createDefaultEmailTemplates();
    const tplClient = await targetPool.connect();
    try {
      for (const [key, tpl] of Object.entries(defaultTemplates)) {
        const meta = EMAIL_TEMPLATE_META_MAP[key as keyof typeof EMAIL_TEMPLATE_META_MAP];
        await tplClient.query(
          `INSERT INTO email_templates (template_key, role_group, category, subject, html, enabled, design_config, version, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, NOW())
           ON CONFLICT (template_key) DO NOTHING`,
          [
            key,
            meta?.roleGroup || 'publisher',
            meta?.category || 'announcement',
            tpl.subject,
            tpl.html,
            tpl.enabled !== false,
            JSON.stringify(tpl.designConfig || {}),
            2,
          ]
        );
      }
    } finally {
      tplClient.release();
    }

    const reportPath = path.join(ROOT_DIR, 'data', 'backups', `migration_report_${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, JSON.stringify({ migratedAt: new Date().toISOString(), stats: migrationStats }, null, 2), 'utf8');
    console.log(`[db:migrate:prisma] Migration completed cleanly. Report saved to ${path.relative(ROOT_DIR, reportPath)}`);
  } finally {
    await prisma.$disconnect().catch(() => {});
    await targetPool.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('[db:migrate:prisma] Error:', String(err?.message || err).replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED]'));
  process.exit(1);
});
