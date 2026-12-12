import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { Pool, type PoolClient } from 'pg';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  EXPECTED_SHORTLINKU_TABLES,
  normalizePostgresConnectionString,
  runPostgresMigrations,
} from './db.ts';
import { createDefaultEmailTemplates } from './emailService.ts';
import { EMAIL_TEMPLATE_META_MAP } from './emailTemplatesCatalog.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export const TOPOLOGICAL_TABLE_ORDER: string[] = [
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

function sha256(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function redactError(err: any): string {
  return String(err?.message || err || 'unknown error')
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED_URL]')
    .replace(/prisma\+postgres:\/\/[^\s'"]+/gi, '[REDACTED_PRISMA_URL]')
    .slice(0, 300);
}

export function maskEndpointIdentity(rawUrl: string): {
  protocol: string;
  maskedHost: string;
  endpointPrefix: string;
  database: string;
  isNeon: boolean;
  isPrisma: boolean;
  sslMode: string;
} {
  try {
    const rawProto = (String(rawUrl).match(/^([a-z0-9+.-]+):\/\//i)?.[1] || 'unknown').toLowerCase();
    const normalized = normalizePostgresConnectionString(rawUrl);
    const u = new URL(normalized);
    const hostParts = u.hostname.split('.');
    const maskedHost = hostParts
      .map((p, idx) => (idx === 0 && p.length > 8 ? `${p.slice(0, 8)}***` : idx === hostParts.length - 1 ? p : `${p.slice(0, 2)}***`))
      .join('.');
    const isNeon = u.hostname.toLowerCase().includes('neon.tech');
    const isPrisma =
      rawProto.includes('prisma') ||
      u.hostname.toLowerCase().includes('prisma') ||
      u.hostname.toLowerCase().includes('db.prisma.io') ||
      u.hostname.toLowerCase().includes('prisma-data.net');
    return {
      protocol: rawProto,
      maskedHost,
      endpointPrefix: hostParts[0] ? `${hostParts[0].slice(0, 14)}***` : 'unknown',
      database: u.pathname.replace(/^\/+/, '') || 'postgres',
      isNeon,
      isPrisma,
      sslMode: u.searchParams.get('sslmode') || 'default',
    };
  } catch {
    return {
      protocol: 'invalid',
      maskedHost: 'invalid',
      endpointPrefix: 'invalid',
      database: 'unknown',
      isNeon: false,
      isPrisma: false,
      sslMode: 'unknown',
    };
  }
}

function createTempPool(rawUrl: string): Pool {
  const normalized = normalizePostgresConnectionString(rawUrl);
  const isLocal = normalized.includes('localhost') || normalized.includes('127.0.0.1') || normalized.includes('sslmode=disable');
  return new Pool({
    connectionString: normalized,
    ssl: isLocal ? undefined : { rejectUnauthorized: true },
    max: 4,
    connectionTimeoutMillis: 12000,
  });
}

export interface AuditedDbTarget {
  label: string;
  envVar: string;
  identity: ReturnType<typeof maskEndpointIdentity>;
  connected: boolean;
  select1Ok: boolean;
  database: string;
  pgVersion: string;
  sslEnabled: boolean;
  tableCount: number;
  missingExpectedCount: number;
  totalRows: number;
  rowCounts: Record<string, number>;
  foreignKeysCount: number;
  indexesCount: number;
  sequencesCount: number;
  financialSummary: Record<string, any> | null;
  walletLedgerSummary: Record<string, any> | null;
  latestTimestamps: Record<string, string | null>;
  error?: string;
}

export async function runReadOnlyConnectionsAudit(): Promise<{
  auditedAt: string;
  deploymentModeEnv: string;
  discoveredDbEnvKeys: string[];
  targets: AuditedDbTarget[];
  uniquePhysicalEndpoints: Array<{
    maskedHost: string;
    database: string;
    envVars: string[];
    connected: boolean;
    totalRows: number;
    tableCount: number;
  }>;
  jsonBaseline: Record<string, number> | null;
}> {
  const candidates: Array<{ label: string; envVar: string; url: string }> = [];
  const seenVarNames = new Set<string>();
  const add = (label: string, envVar: string, val?: string) => {
    const v = String(val || '').trim();
    if (!v) return;
    seenVarNames.add(envVar);
    candidates.push({ label, envVar, url: v });
  };

  add('neon-database-url', 'DATABASE_URL', process.env.DATABASE_URL);
  add('neon-database-url-unpooled', 'DATABASE_URL_UNPOOLED', process.env.DATABASE_URL_UNPOOLED);
  add('postgres-url', 'POSTGRES_URL', process.env.POSTGRES_URL);
  add('postgres-prisma-url', 'POSTGRES_PRISMA_URL', process.env.POSTGRES_PRISMA_URL);
  add('postgres-url-non-pooling', 'POSTGRES_URL_NON_POOLING', process.env.POSTGRES_URL_NON_POOLING);
  add('dt-prisma-database-url', 'DT_PRISMA_DATABASE_URL', process.env.DT_PRISMA_DATABASE_URL);
  add('database-url-preview', 'DATABASE_URL_PREVIEW', process.env.DATABASE_URL_PREVIEW);
  add('database-url-development', 'DATABASE_URL_DEVELOPMENT', process.env.DATABASE_URL_DEVELOPMENT);
  for (let i = 1; i <= 5; i++) {
    add(`neon-branch-${i}`, `NEON_BRANCH_${i}_URL`, process.env[`NEON_BRANCH_${i}_URL`]);
  }
  const csv = String(process.env.NEON_BRANCH_URLS || '').trim();
  if (csv) {
    seenVarNames.add('NEON_BRANCH_URLS');
    csv.split(',').forEach((entry, idx) => add(`neon-branch-list-${idx + 1}`, 'NEON_BRANCH_URLS', entry));
  }

  // Dynamically discover any other DB/Neon/Prisma/Postgres env vars in process.env without exposing values
  const discoveredDbEnvKeys: string[] = [];
  for (const [key, rawVal] of Object.entries(process.env)) {
    const val = String(rawVal || '').trim();
    if (!val) continue;
    const isDbKey = /DB|DATABASE|POSTGRES|PRISMA|NEON|PG_/i.test(key);
    const isPgUrl = /^(?:postgres(?:ql)?|prisma\+postgres):\/\//i.test(val);
    if (isDbKey || isPgUrl) {
      discoveredDbEnvKeys.push(key);
    }
    if (isPgUrl && !seenVarNames.has(key)) {
      add(`discovered-${key.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, key, val);
    }
  }
  discoveredDbEnvKeys.sort();

  const targets: AuditedDbTarget[] = [];
  const dedupMap = new Map<string, AuditedDbTarget>();

  for (const cand of candidates) {
    const identity = maskEndpointIdentity(cand.url);
    const dedupKey = `${normalizePostgresConnectionString(cand.url)}`;
    if (dedupMap.has(dedupKey)) {
      const prev = dedupMap.get(dedupKey)!;
      targets.push({ ...prev, label: cand.label, envVar: cand.envVar, identity });
      continue;
    }

    const pool = createTempPool(cand.url);
    try {
      const probe = await pool.query<{ ok: number; db: string; ver: string }>(
        'SELECT 1 AS ok, current_database() AS db, version() AS ver'
      );
      const tbls = await pool.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name ASC`
      );
      const existingTables = tbls.rows.map((r) => r.table_name);
      const [fkRes, idxRes, seqRes] = await Promise.all([
        pool.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM information_schema.table_constraints WHERE table_schema = 'public' AND constraint_type = 'FOREIGN KEY'`),
        pool.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM pg_indexes WHERE schemaname = 'public'`),
        pool.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM information_schema.sequences WHERE sequence_schema = 'public'`),
      ]);

      const rowCounts: Record<string, number> = {};
      for (const tbl of existingTables) {
        const c = await pool.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM "${tbl}"`).catch(() => ({ rows: [{ cnt: -1 }] }));
        rowCounts[tbl] = Number(c.rows[0]?.cnt ?? -1);
      }

      let financialSummary: Record<string, any> | null = null;
      if (existingTables.includes('users')) {
        const f = await pool.query(`
          SELECT
            COUNT(*)::int AS users_count,
            COALESCE(SUM(available_balance), 0)::text AS sum_available,
            COALESCE(SUM(pending_balance), 0)::text AS sum_pending,
            COALESCE(SUM(advertiser_balance), 0)::text AS sum_advertiser,
            COALESCE(SUM(promo_credit_balance), 0)::text AS sum_promo,
            COALESCE(SUM(total_earnings), 0)::text AS sum_earnings,
            MAX(updated_at)::text AS latest_user_update
          FROM users
        `).catch(() => null);
        if (f?.rows?.[0]) financialSummary = f.rows[0];
      }

      let walletLedgerSummary: Record<string, any> | null = null;
      if (existingTables.includes('wallet_ledger')) {
        const l = await pool.query(`
          SELECT COUNT(*)::int AS entries, COALESCE(SUM(amount_usd), 0)::text AS sum_amount_usd, MAX(created_at)::text AS latest_entry
          FROM wallet_ledger
        `).catch(() => null);
        if (l?.rows?.[0]) walletLedgerSummary = l.rows[0];
      }

      const latestTimestamps: Record<string, string | null> = {};
      for (const tbl of ['ad_campaigns', 'short_links', 'direct_links', 'link_clicks', 'withdrawals', 'advertiser_topups']) {
        if (existingTables.includes(tbl)) {
          const ts = await pool.query<{ m: string | null }>(`SELECT MAX(created_at)::text AS m FROM "${tbl}"`).catch(() => null);
          latestTimestamps[tbl] = ts?.rows?.[0]?.m || null;
        }
      }

      const result: AuditedDbTarget = {
        label: cand.label,
        envVar: cand.envVar,
        identity,
        connected: Number(probe.rows[0]?.ok) === 1,
        select1Ok: Number(probe.rows[0]?.ok) === 1,
        database: probe.rows[0]?.db || identity.database,
        pgVersion: String(probe.rows[0]?.ver || '').split(',')[0],
        sslEnabled: !identity.maskedHost.includes('localhost'),
        tableCount: existingTables.length,
        missingExpectedCount: EXPECTED_SHORTLINKU_TABLES.filter((t) => !existingTables.includes(t)).length,
        totalRows: Object.values(rowCounts).reduce((a, b) => a + (b > 0 ? b : 0), 0),
        rowCounts,
        foreignKeysCount: Number(fkRes.rows[0]?.cnt || 0),
        indexesCount: Number(idxRes.rows[0]?.cnt || 0),
        sequencesCount: Number(seqRes.rows[0]?.cnt || 0),
        financialSummary,
        walletLedgerSummary,
        latestTimestamps,
      };
      dedupMap.set(dedupKey, result);
      targets.push(result);
    } catch (err: any) {
      const failResult: AuditedDbTarget = {
        label: cand.label,
        envVar: cand.envVar,
        identity,
        connected: false,
        select1Ok: false,
        database: identity.database,
        pgVersion: '',
        sslEnabled: false,
        tableCount: 0,
        missingExpectedCount: EXPECTED_SHORTLINKU_TABLES.length,
        totalRows: 0,
        rowCounts: {},
        foreignKeysCount: 0,
        indexesCount: 0,
        sequencesCount: 0,
        financialSummary: null,
        walletLedgerSummary: null,
        latestTimestamps: {},
        error: redactError(err),
      };
      dedupMap.set(dedupKey, failResult);
      targets.push(failResult);
    } finally {
      await pool.end().catch(() => {});
    }
  }

  const endpointMap = new Map<string, { maskedHost: string; database: string; envVars: string[]; connected: boolean; totalRows: number; tableCount: number }>();
  for (const t of targets) {
    const key = `${t.identity.maskedHost}/${t.database}`;
    const existing = endpointMap.get(key);
    if (existing) {
      existing.envVars.push(t.envVar);
    } else {
      endpointMap.set(key, {
        maskedHost: t.identity.maskedHost,
        database: t.database,
        envVars: [t.envVar],
        connected: t.connected,
        totalRows: t.totalRows,
        tableCount: t.tableCount,
      });
    }
  }

  let jsonBaseline: Record<string, number> | null = null;
  const jsonPath = path.join(ROOT_DIR, 'data', 'platform_store.json');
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

  return {
    auditedAt: new Date().toISOString(),
    deploymentModeEnv: String(process.env.SHORTLINKU_DEPLOYMENT_MODE || 'unset'),
    discoveredDbEnvKeys,
    targets,
    uniquePhysicalEndpoints: Array.from(endpointMap.values()),
    jsonBaseline,
  };
}

export async function runFullNeonBackup(): Promise<{
  ok: boolean;
  backupDir: string;
  manifestPath: string;
  branches: Array<{
    label: string;
    envVar: string;
    tableCount: number;
    totalRows: number;
    tableCounts: Record<string, number>;
    financialTotals: Record<string, any>;
    checksumCount: number;
  }>;
}> {
  const rawSources: Array<{ label: string; envVar: string; url: string }> = [];
  const seenUrls = new Set<string>();
  const addSource = (label: string, envVar: string, val?: string) => {
    const raw = String(val || '').trim();
    if (!raw) return;
    const norm = normalizePostgresConnectionString(raw);
    if (seenUrls.has(norm)) return;
    // Never back up Prisma target as a Neon source
    const id = maskEndpointIdentity(raw);
    if (id.isPrisma) return;
    seenUrls.add(norm);
    rawSources.push({ label, envVar, url: raw });
  };

  addSource('primary', 'DATABASE_URL', process.env.DATABASE_URL);
  addSource('unpooled', 'DATABASE_URL_UNPOOLED', process.env.DATABASE_URL_UNPOOLED);
  addSource('preview', 'DATABASE_URL_PREVIEW', process.env.DATABASE_URL_PREVIEW);
  addSource('development', 'DATABASE_URL_DEVELOPMENT', process.env.DATABASE_URL_DEVELOPMENT);
  for (let i = 1; i <= 5; i++) {
    addSource(`branch_${i}`, `NEON_BRANCH_${i}_URL`, process.env[`NEON_BRANCH_${i}_URL`]);
  }
  const csv = String(process.env.NEON_BRANCH_URLS || '').trim();
  if (csv) {
    csv.split(',').forEach((entry, idx) => addSource(`branch_list_${idx + 1}`, 'NEON_BRANCH_URLS', entry));
  }
  for (const [key, rawVal] of Object.entries(process.env)) {
    const val = String(rawVal || '').trim();
    if (/^(?:postgres(?:ql)?|prisma\+postgres):\/\//i.test(val)) {
      addSource(`env_${key.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`, key, val);
    }
  }

  if (rawSources.length === 0) {
    throw new Error('Tidak ada koneksi Neon sumber yang ditemukan.');
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupRoot = path.join(ROOT_DIR, 'data', 'backups', `neon_backup_${stamp}`);
  fs.mkdirSync(backupRoot, { recursive: true });

  const manifestBranches: any[] = [];

  for (const src of rawSources) {
    const pool = createTempPool(src.url);
    const branchDir = path.join(backupRoot, src.label);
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

      const tables = tablesRes.rows.map((r) => r.table_name);
      const schemaMeta = {
        database: probe.rows[0]?.db || 'unknown',
        tables,
        columns: colsRes.rows,
        primaryKeys: pkRes.rows,
        foreignKeys: fkRes.rows,
        indexes: idxRes.rows,
        sequences: seqRes.rows,
      };
      const schemaJson = JSON.stringify(schemaMeta, null, 2);
      fs.writeFileSync(path.join(branchDir, '_schema_metadata.json'), schemaJson, 'utf8');

      const tableCounts: Record<string, number> = {};
      const checksums: Record<string, string> = { '_schema_metadata.json': sha256(schemaJson) };

      for (const tbl of tables) {
        const res = await pool.query(`SELECT * FROM "${tbl}"`);
        const payload = JSON.stringify(res.rows);
        const fileName = `${tbl}.json`;
        fs.writeFileSync(path.join(branchDir, fileName), payload, 'utf8');
        tableCounts[tbl] = res.rows.length;
        checksums[fileName] = sha256(payload);
      }

      const financialTotals: Record<string, any> = {};
      if (tables.includes('users')) {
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
      if (tables.includes('wallet_ledger')) {
        const l = await pool.query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(amount_usd), 0)::text AS sum_amount_usd FROM wallet_ledger`);
        financialTotals.wallet_ledger = l.rows[0];
      }

      manifestBranches.push({
        label: src.label,
        envVar: src.envVar,
        database: schemaMeta.database,
        tableCount: tables.length,
        totalRows: Object.values(tableCounts).reduce((a, b) => a + b, 0),
        tableCounts,
        financialTotals,
        checksums,
      });
    } finally {
      await pool.end().catch(() => {});
    }
  }

  const manifest = {
    createdAt: new Date().toISOString(),
    backupDir: path.relative(ROOT_DIR, backupRoot),
    branches: manifestBranches,
  };
  const manifestPath = path.join(backupRoot, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

  // Verify every checksum immediately on disk
  for (const br of manifestBranches) {
    const branchDir = path.join(backupRoot, br.label);
    for (const [fileName, expectedHash] of Object.entries(br.checksums as Record<string, string>)) {
      const content = fs.readFileSync(path.join(branchDir, fileName), 'utf8');
      if (sha256(content) !== expectedHash) {
        throw new Error(`Backup checksum mismatch for ${br.label}/${fileName}`);
      }
    }
  }

  return {
    ok: true,
    backupDir: path.relative(ROOT_DIR, backupRoot),
    manifestPath: path.relative(ROOT_DIR, manifestPath),
    branches: manifestBranches.map((b) => ({
      label: b.label,
      envVar: b.envVar,
      tableCount: b.tableCount,
      totalRows: b.totalRows,
      tableCounts: b.tableCounts,
      financialTotals: b.financialTotals,
      checksumCount: Object.keys(b.checksums).length,
    })),
  };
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
  if (val === undefined || val === null) return null;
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
    if (colTypes.size === 0) return { attempted: rows.length, inserted: 0 };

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

export async function runNeonToPrismaMigration(opts?: {
  backupDir?: string;
  includeExtraBranches?: boolean;
}): Promise<{
  ok: boolean;
  targetDatabase: string;
  schemaTablesExpected: number;
  migratedAt: string;
  reportPath: string;
  stats: Record<string, Record<string, { attempted: number; inserted: number }>>;
}> {
  const targetUrl = String(process.env.DT_PRISMA_DATABASE_URL || '').trim();
  if (!targetUrl) {
    throw new Error('DT_PRISMA_DATABASE_URL belum diset.');
  }

  const targetPool = createTempPool(targetUrl);
  const prisma = new PrismaClient({ adapter: new PrismaPg(targetPool) });

  try {
    const probe = await targetPool.query<{ ok: number; db: string }>('SELECT 1 AS ok, current_database() AS db');
    const prismaProbe = await prisma.$queryRaw<Array<{ ok: number }>>`SELECT 1 AS ok`;
    if (Number(probe.rows[0]?.ok) !== 1 || Number(prismaProbe?.[0]?.ok) !== 1) {
      throw new Error('Target Prisma Postgres SELECT 1 gagal.');
    }

    // Create/verify all 55 tables on DT_PRISMA_DATABASE_URL safely using isolated targetPool
    await runPostgresMigrations(targetPool);

    const stats: Record<string, Record<string, { attempted: number; inserted: number }>> = {};

    // Primary Neon source (DATABASE_URL) or verified backup
    const sourceUrl = String(process.env.DATABASE_URL || '').trim();
    if (opts?.backupDir) {
      const resolvedBackup = path.isAbsolute(opts.backupDir) ? opts.backupDir : path.join(ROOT_DIR, opts.backupDir);
      const primaryDir = fs.existsSync(path.join(resolvedBackup, 'primary'))
        ? path.join(resolvedBackup, 'primary')
        : resolvedBackup;
      stats.backupPrimary = {};
      for (const tbl of TOPOLOGICAL_TABLE_ORDER) {
        const f = path.join(primaryDir, `${tbl}.json`);
        if (!fs.existsSync(f)) continue;
        const rows = JSON.parse(fs.readFileSync(f, 'utf8'));
        stats.backupPrimary[tbl] = await copyTableRows(targetPool, tbl, Array.isArray(rows) ? rows : []);
      }
    } else if (sourceUrl) {
      const srcPool = createTempPool(sourceUrl);
      stats.primary = {};
      try {
        const tblsRes = await srcPool.query<{ table_name: string }>(
          `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
        );
        const srcTables = new Set(tblsRes.rows.map((r) => r.table_name));
        const extraTables = Array.from(srcTables).filter((t) => !TOPOLOGICAL_TABLE_ORDER.includes(t));
        for (const tbl of [...TOPOLOGICAL_TABLE_ORDER, ...extraTables]) {
          if (!srcTables.has(tbl)) continue;
          const res = await srcPool.query(`SELECT * FROM "${tbl}"`);
          stats.primary[tbl] = await copyTableRows(targetPool, tbl, res.rows);
        }
      } finally {
        await srcPool.end().catch(() => {});
      }
    } else {
      throw new Error('Tidak ada sumber Neon (DATABASE_URL) atau backupDir yang diberikan.');
    }

    // Optional: merge only non-conflicting unique deltas from extra Neon branches
    if (opts?.includeExtraBranches) {
      const seenExtraUrls = new Set<string>();
      if (sourceUrl) seenExtraUrls.add(normalizePostgresConnectionString(sourceUrl));
      const extraCandidates: Array<{ label: string; envVar: string; url: string }> = [];
      const addExtra = (label: string, envVar: string, val?: string) => {
        const v = String(val || '').trim();
        if (!v) return;
        const id = maskEndpointIdentity(v);
        if (id.isPrisma) return;
        const norm = normalizePostgresConnectionString(v);
        if (seenExtraUrls.has(norm)) return;
        seenExtraUrls.add(norm);
        extraCandidates.push({ label, envVar, url: v });
      };
      addExtra('preview', 'DATABASE_URL_PREVIEW', process.env.DATABASE_URL_PREVIEW);
      addExtra('development', 'DATABASE_URL_DEVELOPMENT', process.env.DATABASE_URL_DEVELOPMENT);
      for (let i = 1; i <= 5; i++) {
        addExtra(`branch_${i}`, `NEON_BRANCH_${i}_URL`, process.env[`NEON_BRANCH_${i}_URL`]);
      }

      for (const extra of extraCandidates) {
        const extraPool = createTempPool(extra.url);
        stats[`delta_${extra.label}`] = {};
        try {
          // Conflict audit on users financial fields before inserting unique deltas
          const extraUsers = await extraPool
            .query<{ uid: string; email: string; available_balance: any; pending_balance: any; advertiser_balance: any; promo_credit_balance: any }>(
              `SELECT uid, email, available_balance, pending_balance, advertiser_balance, promo_credit_balance FROM users`
            )
            .catch(() => ({ rows: [] as any[] }));
          const targetUsersRes = await targetPool.query<{ uid: string; email: string; available_balance: any; pending_balance: any; advertiser_balance: any; promo_credit_balance: any }>(
            `SELECT uid, email, available_balance, pending_balance, advertiser_balance, promo_credit_balance FROM users`
          );
          const targetByUid = new Map(targetUsersRes.rows.map((u) => [u.uid, u]));
          const conflicts: string[] = [];
          for (const eu of extraUsers.rows) {
            const tu = targetByUid.get(eu.uid);
            if (tu) {
              const diff =
                Number(tu.available_balance) !== Number(eu.available_balance) ||
                Number(tu.pending_balance) !== Number(eu.pending_balance) ||
                Number(tu.advertiser_balance) !== Number(eu.advertiser_balance) ||
                Number(tu.promo_credit_balance) !== Number(eu.promo_credit_balance);
              if (diff) conflicts.push(eu.uid);
            }
          }
          if (conflicts.length > 0) {
            throw new Error(`Konflik saldo terdeteksi pada branch ${extra.label} (${extra.envVar}) untuk ${conflicts.length} user. Merge dibatalkan demi keamanan.`);
          }

          const tblsRes = await extraPool.query<{ table_name: string }>(
            `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
          );
          const extraTableSet = new Set(tblsRes.rows.map((r) => r.table_name));
          for (const tbl of TOPOLOGICAL_TABLE_ORDER) {
            if (!extraTableSet.has(tbl)) continue;
            const res = await extraPool.query(`SELECT * FROM "${tbl}"`);
            stats[`delta_${extra.label}`][tbl] = await copyTableRows(targetPool, tbl, res.rows);
          }
        } finally {
          await extraPool.end().catch(() => {});
        }
      }
    }

    // Ensure all 65 SMTP email templates exist without overwriting custom Neon overrides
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
    const migratedAt = new Date().toISOString();
    fs.writeFileSync(reportPath, JSON.stringify({ migratedAt, targetDatabase: probe.rows[0]?.db, stats }, null, 2), 'utf8');

    return {
      ok: true,
      targetDatabase: probe.rows[0]?.db || 'postgres',
      schemaTablesExpected: EXPECTED_SHORTLINKU_TABLES.length,
      migratedAt,
      reportPath: path.relative(ROOT_DIR, reportPath),
      stats,
    };
  } finally {
    await prisma.$disconnect().catch(() => {});
    await targetPool.end().catch(() => {});
  }
}

export async function runPrismaMigrationVerification() {
  const targetUrl = String(process.env.DT_PRISMA_DATABASE_URL || '').trim();
  if (!targetUrl) throw new Error('DT_PRISMA_DATABASE_URL belum diset.');

  const targetPool = createTempPool(targetUrl);
  const prisma = new PrismaClient({ adapter: new PrismaPg(targetPool) });
  const sourceUrl = String(process.env.DATABASE_URL || '').trim();
  const sourcePool = sourceUrl ? createTempPool(sourceUrl) : null;

  const collectSummary = async (pool: Pool) => {
    const tbls = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`
    );
    const existing = new Set(tbls.rows.map((r) => r.table_name));
    const counts: Record<string, number> = {};
    for (const t of EXPECTED_SHORTLINKU_TABLES) {
      if (!existing.has(t)) {
        counts[t] = -1;
        continue;
      }
      const c = await pool.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM "${t}"`);
      counts[t] = Number(c.rows[0]?.cnt || 0);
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
  };

  try {
    const pgProbe = await targetPool.query<{ ok: number; db: string }>('SELECT 1 AS ok, current_database() AS db');
    const prismaProbe = await prisma.$queryRaw<Array<{ ok: number }>>`SELECT 1 AS ok`;
    const prismaModels = {
      users: await prisma.user.count(),
      emailTemplates: await prisma.emailTemplate.count(),
      campaigns: await prisma.adCampaign.count(),
      shortLinks: await prisma.shortLink.count(),
      websites: await prisma.website.count(),
      walletLedger: await prisma.walletLedger.count(),
    };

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

    const targetSummary = await collectSummary(targetPool);
    let sourceSummary: Awaited<ReturnType<typeof collectSummary>> | null = null;
    const mismatches: Array<{ table: string; source: number; target: number }> = [];

    if (sourcePool) {
      sourceSummary = await collectSummary(sourcePool);
      for (const tbl of EXPECTED_SHORTLINKU_TABLES) {
        const sVal = sourceSummary.counts[tbl] ?? 0;
        const tVal = targetSummary.counts[tbl] ?? 0;
        if (sVal !== tVal) {
          mismatches.push({ table: tbl, source: sVal, target: tVal });
        }
      }
    }

    const financialMatch = sourceSummary
      ? Number(sourceSummary.financial.sum_available) === Number(targetSummary.financial.sum_available) &&
        Number(sourceSummary.financial.sum_pending) === Number(targetSummary.financial.sum_pending) &&
        Number(sourceSummary.financial.sum_advertiser) === Number(targetSummary.financial.sum_advertiser) &&
        Number(sourceSummary.financial.sum_promo) === Number(targetSummary.financial.sum_promo) &&
        Number(sourceSummary.ledger.sum_usd) === Number(targetSummary.ledger.sum_usd)
      : null;

    return {
      verifiedAt: new Date().toISOString(),
      target: {
        database: pgProbe.rows[0]?.db,
        pgSelect1: Number(pgProbe.rows[0]?.ok) === 1,
        prismaSelect1: Number(prismaProbe?.[0]?.ok) === 1,
        rollbackWriteProbeOk,
        tableCount: targetSummary.tableCount,
        counts: targetSummary.counts,
        prismaModels,
        fkCount: targetSummary.fkCount,
        idxCount: targetSummary.idxCount,
        financial: targetSummary.financial,
        ledger: targetSummary.ledger,
      },
      source: sourceSummary
        ? {
            tableCount: sourceSummary.tableCount,
            financial: sourceSummary.financial,
            ledger: sourceSummary.ledger,
            fkCount: sourceSummary.fkCount,
            idxCount: sourceSummary.idxCount,
          }
        : null,
      mismatches,
      financialMatch,
    };
  } finally {
    await prisma.$disconnect().catch(() => {});
    await targetPool.end().catch(() => {});
    if (sourcePool) await sourcePool.end().catch(() => {});
  }
}

export interface NeonNewStatusEndpointRow {
  envVar: string;
  roleLabel: string;
  configured: boolean;
  maskedHost: string;
  database: string;
  connected: boolean;
  select1Ok: boolean;
  pgVersion: string;
  sslEnabled: boolean;
  sslMode: string;
  tableCount: number;
  totalRows: number;
  isEmptyClean: boolean;
  error?: string;
}

async function probeSingleEndpointReadOnly(envVar: string, roleLabel: string): Promise<NeonNewStatusEndpointRow> {
  const rawUrl = String(process.env[envVar] || '').trim();
  if (!rawUrl) {
    return {
      envVar,
      roleLabel,
      configured: false,
      maskedHost: 'NOT CONFIGURED',
      database: 'unknown',
      connected: false,
      select1Ok: false,
      pgVersion: '',
      sslEnabled: false,
      sslMode: 'unknown',
      tableCount: 0,
      totalRows: 0,
      isEmptyClean: false,
      error: `Environment variable ${envVar} belum terpasang.`,
    };
  }

  const identity = maskEndpointIdentity(rawUrl);
  const pool = createTempPool(rawUrl);
  try {
    const probe = await pool.query<{ ok: number; db: string; ver: string; ssl_on: boolean }>(
      `SELECT 1 AS ok, current_database() AS db, version() AS ver, COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid() LIMIT 1), false) AS ssl_on`
    );
    const tblRes = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name ASC`
    );
    const tables = tblRes.rows.map((r) => r.table_name);
    let totalRows = 0;
    for (const tbl of tables) {
      const cnt = await pool.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM "${tbl}"`).catch(() => ({ rows: [{ cnt: 0 }] }));
      totalRows += Number(cnt.rows[0]?.cnt || 0);
    }
    const select1Ok = Number(probe.rows[0]?.ok) === 1;
    return {
      envVar,
      roleLabel,
      configured: true,
      maskedHost: identity.maskedHost,
      database: probe.rows[0]?.db || identity.database,
      connected: select1Ok,
      select1Ok,
      pgVersion: String(probe.rows[0]?.ver || '').split(',')[0],
      sslEnabled: Boolean(probe.rows[0]?.ssl_on) || !identity.maskedHost.includes('localhost'),
      sslMode: identity.sslMode,
      tableCount: tables.length,
      totalRows,
      isEmptyClean: select1Ok && tables.length === 0 && totalRows === 0,
    };
  } catch (err: any) {
    return {
      envVar,
      roleLabel,
      configured: true,
      maskedHost: identity.maskedHost,
      database: identity.database,
      connected: false,
      select1Ok: false,
      pgVersion: '',
      sslEnabled: false,
      sslMode: identity.sslMode,
      tableCount: 0,
      totalRows: 0,
      isEmptyClean: false,
      error: redactError(err),
    };
  } finally {
    await pool.end().catch(() => {});
  }
}

export async function runNeonNewReadOnlyStatus(): Promise<{
  checkedAt: string;
  readOnly: true;
  neonNew: NeonNewStatusEndpointRow;
  relatedEndpoints: NeonNewStatusEndpointRow[];
}> {
  const [neonNew, prismaTarget, legacyProd, legacyPreview, legacyDev] = await Promise.all([
    probeSingleEndpointReadOnly('DATABASE_URL_NEON_NEW', 'Target Neon Baru (shortlinku-migration / neondb)'),
    probeSingleEndpointReadOnly('DT_PRISMA_DATABASE_URL', 'Prisma Postgres (fuchsia-lighthouse)'),
    probeSingleEndpointReadOnly('DATABASE_URL', 'Neon Lama Primary (55-table PG)'),
    probeSingleEndpointReadOnly('DATABASE_URL_PREVIEW', 'Neon Lama Preview'),
    probeSingleEndpointReadOnly('DATABASE_URL_DEVELOPMENT', 'Neon Lama Development'),
  ]);

  return {
    checkedAt: new Date().toISOString(),
    readOnly: true,
    neonNew,
    relatedEndpoints: [prismaTarget, legacyProd, legacyPreview, legacyDev],
  };
}

