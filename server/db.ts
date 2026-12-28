import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Pool, type PoolClient, type QueryResultRow } from 'pg';
import {
  resolveRegistrationValidationPolicy,
  validateRegistrationFields,
  validateUsernameInput,
} from '../src/lib/registrationValidation.ts';
import {
  INITIAL_FIVE_TESTIMONIAL_SLOTS,
  TESTIMONIAL_SLOT_IDS,
  isTestimonialSlotEmpty,
  mergeTestimonialSlotsNonDestructively,
  normalizeAvatarSource,
  normalizeSyncStatus,
  normalizeTestimonialSlot,
  normalizeVerificationStatus,
  resolveSlotIndex,
} from '../src/lib/testimonialsModel.ts';
import type { PublicTestimonial } from '../src/types.ts';

export interface DbHealthInfo {
  connected: boolean;
  database: string;
  now: string;
  sslEnabled: boolean;
}

let pool: Pool | null = null;
let schemaInitialized = false;
let pgAuthFailureInfo: { code: string; message: string; envVarUsed: string } | null = null;

export function isPostgresAuthFailure(err: any): boolean {
  const code = String(err?.code || '').trim();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '28P01' ||
    code === '28000' ||
    msg.includes('password authentication failed')
  );
}

export function getPostgresAuthFailure(): { code: string; message: string; envVarUsed: string } | null {
  return pgAuthFailureInfo;
}

export function recordPostgresAuthFailure(err: any): void {
  if (!isPostgresAuthFailure(err)) return;
  const resolved = resolveActiveDatabaseConfig();
  const rawMsg = String(err?.message || 'password authentication failed')
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED_DB_URL]')
    .slice(0, 240);
  pgAuthFailureInfo = {
    code: String(err?.code || '28P01'),
    message: rawMsg,
    envVarUsed: resolved.envVarUsed,
  };
}

export function isNonVercelPreviewWithFailedAuth(): boolean {
  return Boolean(
    pgAuthFailureInfo &&
      !isVercelRuntime() &&
      resolveRuntimeEnvironment() === 'preview'
  );
}

export type AppRuntimeEnvironment = 'production' | 'preview' | 'local' | 'ambiguous';
export type ShortlinkuDeploymentMode = 'vercel-preview' | 'production' | 'local' | 'auto';

export interface ActiveDbResolution {
  deploymentMode: ShortlinkuDeploymentMode;
  runtimeEnv: AppRuntimeEnvironment;
  envVarUsed:
    | 'DATABASE_URL'
    | 'DATABASE_URL_DEVELOPMENT'
    | 'DATABASE_URL_PREVIEW'
    | 'DEV_DATABASE_URL'
    | 'DATABASE_URL_UNPOOLED'
    | 'POSTGRES_URL'
    | 'POSTGRES_URL_NON_POOLING'
    | 'none';
  connectionString: string;
  isolatedFromProduction: boolean;
  blockedReason: string | null;
}

export function resolveDeploymentMode(): ShortlinkuDeploymentMode {
  const raw = String(process.env.SHORTLINKU_DEPLOYMENT_MODE || '').trim().toLowerCase();
  if (raw === 'vercel-preview' || raw === 'vercel_preview' || raw === 'preview') {
    return 'vercel-preview';
  }
  if (raw === 'production' || raw === 'prod') {
    return 'production';
  }
  if (raw === 'local' || raw === 'development' || raw === 'dev') {
    return 'local';
  }
  return 'auto';
}

function isPreviewHostnameUrl(rawUrl: string): boolean {
  const lower = String(rawUrl || '').trim().toLowerCase();
  if (!lower || lower === 'my_app_url' || lower === 'null' || lower === 'undefined') {
    return false;
  }
  try {
    const parsed = new URL(/^https?:\/\//i.test(lower) ? lower : `https://${lower}`);
    const host = parsed.hostname.toLowerCase();
    if (host.includes('ais-pre-') || host.includes('ais-dev-')) {
      return true;
    }
  } catch {
    // fallback to substring check if URL lacks valid syntax
  }
  return lower.includes('ais-pre-') || lower.includes('ais-dev-');
}

function isPlaceholderUrl(rawUrl: string): boolean {
  const lower = String(rawUrl || '').trim().toLowerCase();
  return lower === 'my_app_url' || lower === 'null' || lower === 'undefined';
}

function normalizeNeonHost(hostname: string): string {
  return String(hostname || '')
    .trim()
    .toLowerCase()
    .replace(/-pooler(?=\.)/, '');
}

function isVercelRuntime(): boolean {
  return (
    process.env.VERCEL === '1' ||
    String(process.env.VERCEL || '').toLowerCase() === 'true' ||
    Boolean(String(process.env.VERCEL_ENV || '').trim())
  );
}

function isServerlessRuntime(): boolean {
  return isVercelRuntime() || Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);
}

export function resolveRuntimeEnvironment(): AppRuntimeEnvironment {
  const deploymentMode = resolveDeploymentMode();
  const explicit = String(process.env.APP_RUNTIME_ENV || '').trim().toLowerCase();
  const nodeEnv = String(process.env.NODE_ENV || '').trim().toLowerCase();
  const vercelEnv = String(process.env.VERCEL_ENV || '').trim().toLowerCase();
  const candidateUrls = [
    process.env.APP_URL || '',
    process.env.PUBLIC_APP_URL || '',
    process.env.VITE_APP_URL || '',
  ];
  const isPreviewUrl = candidateUrls.some((u) => isPreviewHostnameUrl(u));
  const hasPlaceholderAppUrl = isPlaceholderUrl(process.env.APP_URL || '');
  const onVercel = isVercelRuntime();

  // 0. Explicit SHORTLINKU_DEPLOYMENT_MODE=vercel-preview forces isolated preview testing (even when Vercel sets VERCEL_ENV=production on *.vercel.app)
  if (deploymentMode === 'vercel-preview') {
    if (explicit === 'production') {
      return 'ambiguous';
    }
    return 'preview';
  }
  if (deploymentMode === 'local') {
    if (explicit === 'production') {
      return 'ambiguous';
    }
    return 'local';
  }

  // 1. Explicit AI Studio preview URL (ais-pre- / ais-dev-) ALWAYS takes priority over NODE_ENV
  if (isPreviewUrl) {
    if (explicit === 'production') {
      return 'ambiguous';
    }
    return 'preview';
  }

  // 2. Vercel platform environment classification (Production vs Preview vs Development)
  if (vercelEnv === 'preview') {
    if (explicit === 'production') {
      return 'ambiguous';
    }
    return 'preview';
  }
  if (vercelEnv === 'development') {
    if (explicit === 'production') {
      return 'ambiguous';
    }
    return 'local';
  }
  if (vercelEnv === 'production') {
    if ((explicit && explicit !== 'production') || (nodeEnv && nodeEnv !== 'production')) {
      return 'ambiguous';
    }
    return 'production';
  }

  if (explicit === 'preview') {
    return 'preview';
  }
  if (explicit === 'local') {
    return 'local';
  }
  if (explicit === 'production') {
    if ((nodeEnv && nodeEnv !== 'production') || (!onVercel && hasPlaceholderAppUrl)) {
      return 'ambiguous';
    }
    return 'production';
  }
  if (explicit) {
    return 'ambiguous';
  }

  // 3. Fallback classification based on NODE_ENV (never using K_SERVICE alone to mark Preview)
  if (nodeEnv === 'production') {
    if (!onVercel && hasPlaceholderAppUrl) {
      return 'ambiguous';
    }
    return 'production';
  }
  if (nodeEnv === 'development' || nodeEnv === 'test') {
    return 'local';
  }

  // 4. Ambiguous / unmarked runtime (neither APP_RUNTIME_ENV, Vercel env, preview URL, nor standard NODE_ENV)
  return 'ambiguous';
}

export function resolveActiveDatabaseConfig(): ActiveDbResolution {
  const deploymentMode = resolveDeploymentMode();
  const runtimeEnv = resolveRuntimeEnvironment();

  const prodUrl = String(
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.POSTGRES_URL_NON_POOLING ||
    ''
  ).trim();
  const prodVarUsed = process.env.DATABASE_URL
    ? 'DATABASE_URL'
    : process.env.POSTGRES_URL
    ? 'POSTGRES_URL'
    : process.env.DATABASE_URL_UNPOOLED
    ? 'DATABASE_URL_UNPOOLED'
    : process.env.POSTGRES_URL_NON_POOLING
    ? 'POSTGRES_URL_NON_POOLING'
    : 'none';
  const vercelEnv = String(process.env.VERCEL_ENV || '').trim().toLowerCase();

  if (runtimeEnv === 'ambiguous') {
    return {
      deploymentMode,
      runtimeEnv,
      envVarUsed: 'none',
      connectionString: '',
      isolatedFromProduction: true,
      blockedReason:
        'DIBLOKIR OLEH ENVIRONMENT GUARD: Identitas runtime ambigu atau saling bertentangan. Koneksi database diblokir otomatis tanpa fallback ke DATABASE_URL Production.',
    };
  }

  // Strict vercel-preview deployment mode: ONLY DATABASE_URL_PREVIEW is allowed, never fallback to DATABASE_URL Production (Fail-Closed)
  if (deploymentMode === 'vercel-preview') {
    const previewUrl = String(process.env.DATABASE_URL_PREVIEW || '').trim();
    if (!previewUrl) {
      return {
        deploymentMode,
        runtimeEnv,
        envVarUsed: 'none',
        connectionString: '',
        isolatedFromProduction: true,
        blockedReason:
          'DATABASE_URL_PREVIEW belum dikonfigurasi pada Vercel Preview. Akses diblokir secara fail-closed untuk melindungi database Production.',
      };
    }
    let isIsolated = true;
    if (prodUrl) {
      try {
        const uPrev = new URL(previewUrl);
        const uProd = new URL(prodUrl);
        if (
          normalizeNeonHost(uPrev.hostname) === normalizeNeonHost(uProd.hostname) &&
          uPrev.pathname.replace(/^\/+/, '').toLowerCase() === uProd.pathname.replace(/^\/+/, '').toLowerCase()
        ) {
          isIsolated = false;
        }
      } catch {
        if (previewUrl === prodUrl) isIsolated = false;
      }
    }
    return {
      deploymentMode,
      runtimeEnv,
      envVarUsed: 'DATABASE_URL_PREVIEW',
      connectionString: previewUrl,
      isolatedFromProduction: isIsolated,
      blockedReason: isIsolated
        ? null
        : 'DIBLOKIR: DATABASE_URL_PREVIEW identik dengan endpoint/database Production.',
    };
  }

  if (runtimeEnv === 'production') {
    return {
      deploymentMode,
      runtimeEnv,
      envVarUsed: prodUrl ? prodVarUsed : 'none',
      connectionString: prodUrl,
      isolatedFromProduction: true,
      blockedReason: prodUrl ? null : 'DATABASE_URL / DATABASE_URL_UNPOOLED / POSTGRES_URL belum dikonfigurasi pada environment Production.',
    };
  }

  const isPreviewContext = runtimeEnv === 'preview' || vercelEnv === 'preview';
  const devCandidates: Array<{
    key: 'DATABASE_URL_DEVELOPMENT' | 'DATABASE_URL_PREVIEW' | 'DEV_DATABASE_URL';
    val: string;
  }> = isPreviewContext
    ? [
        { key: 'DATABASE_URL_PREVIEW', val: String(process.env.DATABASE_URL_PREVIEW || '').trim() },
      ]
    : [
        { key: 'DATABASE_URL_DEVELOPMENT', val: String(process.env.DATABASE_URL_DEVELOPMENT || '').trim() },
        { key: 'DEV_DATABASE_URL', val: String(process.env.DEV_DATABASE_URL || '').trim() },
      ];
  const chosen = devCandidates.find((c) => Boolean(c.val));

  if (!chosen) {
    return {
      deploymentMode,
      runtimeEnv,
      envVarUsed: 'none',
      connectionString: '',
      isolatedFromProduction: true,
      blockedReason: isPreviewContext
        ? 'DATABASE_URL_PREVIEW belum dikonfigurasi untuk environment Preview. Koneksi ke DATABASE_URL Production maupun DATABASE_URL_DEVELOPMENT diblokir otomatis.'
        : 'DATABASE_URL_DEVELOPMENT belum dikonfigurasi untuk environment Development/Local. Koneksi ke DATABASE_URL_PREVIEW dan DATABASE_URL Production diblokir otomatis.',
    };
  }

  if (prodUrl) {
    let sameTarget = chosen.val === prodUrl;
    if (!sameTarget) {
      try {
        const uDev = new URL(chosen.val);
        const uProd = new URL(prodUrl);
        if (
          normalizeNeonHost(uDev.hostname) === normalizeNeonHost(uProd.hostname) &&
          uDev.pathname.replace(/^\/+/, '').toLowerCase() === uProd.pathname.replace(/^\/+/, '').toLowerCase()
        ) {
          sameTarget = true;
        }
      } catch {
        // ignore URL parse error
      }
    }
    if (sameTarget) {
      return {
        deploymentMode,
        runtimeEnv,
        envVarUsed: 'none',
        connectionString: '',
        isolatedFromProduction: false,
        blockedReason: `DIBLOKIR OLEH ENVIRONMENT GUARD: ${chosen.key} identik dengan endpoint/database Production.`,
      };
    }
  }

  return {
    deploymentMode,
    runtimeEnv,
    envVarUsed: chosen.key,
    connectionString: chosen.val,
    isolatedFromProduction: true,
    blockedReason: null,
  };
}

export function isBackgroundJobsEnabled(): boolean {
  if (isServerlessRuntime()) {
    return false;
  }
  const runtimeEnv = resolveRuntimeEnvironment();
  if (runtimeEnv !== 'production') {
    return false;
  }
  return String(process.env.ENABLE_BACKGROUND_JOBS || 'true').trim().toLowerCase() !== 'false';
}

export function normalizePostgresConnectionString(rawUrl: string): string {
  let connectionString = String(rawUrl || '').trim();
  if (!connectionString) return '';

  // Sanitize unsupported pg query params like channel_binding
  try {
    const u = new URL(connectionString);
    u.searchParams.delete('channel_binding');
    connectionString = u.toString();
  } catch {
    connectionString = connectionString.replace(/[?&]channel_binding=[^&]*/gi, '');
  }

  return connectionString;
}

export function getDatabaseProviderInfo(resolvedInput?: ActiveDbResolution): {
  provider: 'neon-postgres' | 'postgres' | 'none';
  isNeonPostgres: boolean;
  maskedHost: string;
} {
  const resolved = resolvedInput || resolveActiveDatabaseConfig();
  if (!resolved.connectionString) {
    return {
      provider: 'none',
      isNeonPostgres: false,
      maskedHost: 'unconfigured',
    };
  }
  const normalized = normalizePostgresConnectionString(resolved.connectionString);
  let hostname = '';
  try {
    hostname = new URL(normalized).hostname.toLowerCase();
  } catch {
    hostname = '';
  }
  const isNeonTarget = hostname.includes('neon.tech');
  const provider: 'neon-postgres' | 'postgres' = isNeonTarget ? 'neon-postgres' : 'postgres';

  let maskedHost = 'masked';
  if (hostname) {
    const parts = hostname.split('.');
    maskedHost = parts
      .map((p, idx) => (idx === 0 && p.length > 4 ? `${p.slice(0, 4)}***` : idx === parts.length - 1 ? p : `${p.slice(0, 2)}***`))
      .join('.');
  }

  return {
    provider,
    isNeonPostgres: isNeonTarget,
    maskedHost,
  };
}

export function resolvePostgresSslOptions(connectionString: string):
  | undefined
  | { rejectUnauthorized: true } {
  const normalized = String(connectionString || '').trim();
  if (
    !normalized ||
    normalized.includes('localhost') ||
    normalized.includes('127.0.0.1') ||
    normalized.includes('sslmode=disable')
  ) {
    return undefined;
  }

  return { rejectUnauthorized: true };
}

export function buildPoolConfig(overrideConnectionString?: string) {
  const resolved = resolveActiveDatabaseConfig();

  if (!resolved.isolatedFromProduction) {
    throw new Error(
      resolved.blockedReason ||
      'Koneksi database diblokir karena tidak terisolasi dari Production.'
    );
  }

  const rawConn = overrideConnectionString ? String(overrideConnectionString).trim() : resolved.connectionString;
  if (!rawConn) {
    throw new Error(resolved.blockedReason || 'DATABASE_URL belum dikonfigurasi pada environment server.');
  }
  const connectionString = normalizePostgresConnectionString(rawConn);

  const serverless = isServerlessRuntime();
  const runtimeEnv = resolveRuntimeEnvironment();
  const isPreviewOrLocal = runtimeEnv === 'preview' || runtimeEnv === 'local';

  return {
    connectionString,
    ssl: resolvePostgresSslOptions(connectionString),
    max: isPreviewOrLocal ? 5 : serverless ? 10 : 15,
    idleTimeoutMillis: isPreviewOrLocal ? 8_000 : serverless ? 8_000 : 20_000,
    connectionTimeoutMillis: 15_000,
    allowExitOnIdle: serverless || isPreviewOrLocal,
  };
}

export function getPool(): Pool {
  if (!pool) {
    pool = new Pool(buildPoolConfig());
    pool.on('error', (err) => {
      console.error('[pg] Unexpected idle client error:', err?.message || 'unknown');
    });
  }
  return pool;
}

export function hasDatabaseUrl(): boolean {
  if (isNonVercelPreviewWithFailedAuth()) {
    return false;
  }
  return Boolean(resolveActiveDatabaseConfig().connectionString);
}

export async function query<T extends QueryResultRow = any>(
  sql: string,
  params: unknown[] = []
): Promise<{ rows: T[]; rowCount: number }> {
  try {
    const res = await getPool().query<T>(sql, params);
    return { rows: res.rows, rowCount: res.rowCount || 0 };
  } catch (err: any) {
    if (isPostgresAuthFailure(err)) {
      recordPostgresAuthFailure(err);
    }
    throw err;
  }
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>, maxRetries = 4): Promise<T> {
  let attempt = 0;
  while (true) {
    attempt += 1;
    let client: PoolClient | null = null;
    try {
      client = await getPool().connect();
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err: any) {
      if (isPostgresAuthFailure(err)) {
        recordPostgresAuthFailure(err);
      }
      if (client) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore rollback failure
        }
      }
      const code = String(err?.code || '');
      const msg = String(err?.message || '').toLowerCase();
      const isRetryableLock = code === '40P01' || code === '40001';
      const isRetryableConn =
        code === '57P01' ||
        code === '08006' ||
        code === '08003' ||
        code === '08000' ||
        code === 'ECONNRESET' ||
        code === 'ETIMEDOUT' ||
        msg.includes('connection terminated unexpectedly') ||
        msg.includes('timeout expired');
      if ((isRetryableLock || isRetryableConn) && attempt < maxRetries) {
        const delayMs = Math.min(500, 45 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 45));
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw err;
    } finally {
      if (client) {
        client.release();
      }
    }
  }
}

export async function testPostgresConnection(): Promise<DbHealthInfo> {
  const res = await query<{ now: string; current_database: string }>(
    'SELECT NOW()::text AS now, current_database() AS current_database'
  );
  const row = res.rows[0] || { now: new Date().toISOString(), current_database: 'unknown' };
  const connStr = resolveActiveDatabaseConfig().connectionString;
  const sslEnabled = !(connStr.includes('localhost') || connStr.includes('127.0.0.1') || connStr.includes('sslmode=disable'));
  return {
    connected: true,
    database: row.current_database,
    now: row.now,
    sslEnabled,
  };
}

export const EXPECTED_SHORTLINKU_TABLES: readonly string[] = [
  'users',
  'short_links',
  'direct_links',
  'link_clicks',
  'websites',
  'ad_units',
  'ad_campaigns',
  'withdrawals',
  'advertiser_topups',
  'wallet_ledger',
  'identity_verifications',
  'notifications',
  'audit_logs',
  'settings',
  'adsense_integrations',
  'api_keys',
  'country_cpm_rates',
  'support_tickets',
  'support_chat_messages',
  'articles',
  'help_articles',
  'website_themes',
  'guest_links',
  'blocked_ads',
  'ad_reports',
  'fraud_alerts',
  'traffic_appeals',
  'blacklisted_ips',
  'user_sessions',
  'email_activations',
  'email_logs',
  'notification_reads',
  'platform_state_kv',
  'email_templates',
  'email_queue',
  'email_preferences',
  'ad_impressions',
  'ad_clicks',
  'direct_link_sessions',
  'ad_server_logs',
  'account_lifecycle_logs',
  'account_sanctions',
  'account_appeals',
  'account_appeal_history',
  'password_reset_tokens',
  'email_branding_config',
  'email_assets',
  'live_chat_sessions',
  'live_chat_messages',
  'direct_link_ad_slot_settings',
  'seo_redirects',
  'auth_security_logs',
  'payment_webhook_logs',
  'publisher_events',
  'advertiser_video_assets',
  'advertiser_audience_presets',
  'homepage_testimonials',
  'testimonial_assets',
  'testimonial_sync_outbox',
  'fraud_events',
  'traffic_risk_assessments',
  'traffic_validations',
  'impression_validations',
  'click_validations',
  'revenue_validations',
  'publisher_traffic_quality',
  'campaign_traffic_quality',
  'fraud_rules',
  'fraud_blacklist',
  'fraud_investigations',
  'fraud_audit_logs',
  'ad_pageviews',
  'video_ad_events',
  'revenue_settlement_batches',
  'ad_pipeline_logs',
  'postgres_error_logs',
];

export interface ReadOnlyPostgresInspection {
  select1Ok: boolean;
  select1Value: number | null;
  database: string;
  now: string;
  pgVersion: string;
  sslEnabled: boolean;
  sslRejectUnauthorized: boolean;
  sslModeParam: string;
  existingTables: string[];
  missingExpectedTables: string[];
  tableColumnCounts: Record<string, number>;
  keyTableColumns: Record<string, Array<{ column: string; type: string }>>;
}

export async function inspectPostgresReadOnly(): Promise<ReadOnlyPostgresInspection> {
  const connStr = resolveActiveDatabaseConfig().connectionString;
  const isLocalHost =
    connStr.includes('localhost') ||
    connStr.includes('127.0.0.1') ||
    connStr.includes('sslmode=disable');
  let sslModeParam = 'unspecified';
  try {
    const u = new URL(connStr);
    sslModeParam = u.searchParams.get('sslmode') || (isLocalHost ? 'disable' : 'default-tls');
  } catch {
    sslModeParam = isLocalHost ? 'disable' : 'unknown';
  }

  const probeRes = await query<{ select_one: number; now: string; database: string; version: string }>(
    'SELECT 1 AS select_one, NOW()::text AS now, current_database() AS database, version() AS version'
  );
  const probe = probeRes.rows[0];

  const tablesRes = await query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name ASC`
  );
  const existingTables = tablesRes.rows.map((r) => String(r.table_name));
  const existingSet = new Set(existingTables);
  const missingExpectedTables = EXPECTED_SHORTLINKU_TABLES.filter((t) => !existingSet.has(t));

  const colCountRes = await query<{ table_name: string; col_cnt: number }>(
    `SELECT table_name, COUNT(*)::int AS col_cnt FROM information_schema.columns WHERE table_schema = 'public' GROUP BY table_name ORDER BY table_name ASC`
  );
  const tableColumnCounts: Record<string, number> = {};
  for (const r of colCountRes.rows) {
    tableColumnCounts[String(r.table_name)] = Number(r.col_cnt || 0);
  }

  const keyTables = [
    'users',
    'support_tickets',
    'support_chat_messages',
    'notifications',
    'notification_reads',
    'live_chat_sessions',
    'live_chat_messages',
    'email_templates',
    'email_branding_config',
    'email_assets',
    'email_queue',
    'email_logs',
    'password_reset_tokens',
    'platform_state_kv',
  ];
  const keyColsRes = await query<{ table_name: string; column_name: string; data_type: string }>(
    `SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY($1::text[]) ORDER BY table_name ASC, ordinal_position ASC`,
    [keyTables]
  );
  const keyTableColumns: Record<string, Array<{ column: string; type: string }>> = {};
  for (const r of keyColsRes.rows) {
    const tbl = String(r.table_name);
    if (!keyTableColumns[tbl]) keyTableColumns[tbl] = [];
    keyTableColumns[tbl].push({ column: String(r.column_name), type: String(r.data_type) });
  }

  return {
    select1Ok: Number(probe?.select_one) === 1,
    select1Value: probe?.select_one !== undefined ? Number(probe.select_one) : null,
    database: String(probe?.database || 'unknown'),
    now: String(probe?.now || new Date().toISOString()),
    pgVersion: String(probe?.version || '').split(',')[0] || 'PostgreSQL',
    sslEnabled: !isLocalHost,
    sslRejectUnauthorized: !isLocalHost,
    sslModeParam,
    existingTables,
    missingExpectedTables,
    tableColumnCounts,
    keyTableColumns,
  };
}

function toTimestampOrNull(val: unknown): string | null {
  if (val === undefined || val === null || val === '') return null;
  const d = new Date(String(val));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function toNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function toInt(val: unknown, fallback = 0): number {
  const n = Math.trunc(Number(val));
  return Number.isFinite(n) ? n : fallback;
}

function roundMoney(n: number, decimals = 6): number {
  const factor = Math.pow(10, decimals);
  return Math.round((Number(n) || 0) * factor) / factor;
}

function genId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

// --- Idempotent Schema Migration (All 14 Core Tables + Supporting Operational Tables) ---
export const MIGRATION_STATEMENTS: string[] = [
  // 1. users
  `CREATE TABLE IF NOT EXISTS users (
    uid TEXT PRIMARY KEY,
    username TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    full_name TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'publisher',
    admin_sub_role TEXT,
    active_workspace TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    available_balance NUMERIC(18, 6) NOT NULL DEFAULT 0,
    pending_balance NUMERIC(18, 6) NOT NULL DEFAULT 0,
    total_paid NUMERIC(18, 6) NOT NULL DEFAULT 0,
    total_earnings NUMERIC(18, 6) NOT NULL DEFAULT 0,
    advertiser_balance NUMERIC(18, 6) NOT NULL DEFAULT 0,
    promo_credit_balance NUMERIC(18, 6) NOT NULL DEFAULT 0,
    referral_code TEXT NOT NULL DEFAULT '',
    referred_by TEXT,
    country TEXT DEFAULT 'Indonesia',
    phone TEXT DEFAULT '',
    avatar_url TEXT DEFAULT '',
    avatar_data_url TEXT,
    custom_cpm_override NUMERIC(10, 4) DEFAULT 0,
    identity_verified BOOLEAN NOT NULL DEFAULT false,
    identity_verification_status TEXT DEFAULT 'unverified',
    identity_verified_at TIMESTAMPTZ,
    identity_verification_id TEXT,
    identity_reviewed_by_type TEXT,
    identity_rejection_reason TEXT,
    email_verified BOOLEAN NOT NULL DEFAULT false,
    deletion_status TEXT DEFAULT 'none',
    violation_count INTEGER NOT NULL DEFAULT 0,
    suspend_days INTEGER NOT NULL DEFAULT 0,
    suspended_until_ms BIGINT NOT NULL DEFAULT 0,
    ban_type TEXT DEFAULT '',
    moderation_reason TEXT DEFAULT '',
    session_epoch INTEGER NOT NULL DEFAULT 1,
    low_balance_threshold NUMERIC(18, 2) DEFAULT 10,
    low_balance_alert_enabled BOOLEAN DEFAULT false,
    premium_plan_id TEXT,
    premium_expires_at TIMESTAMPTZ,
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email)) WHERE email <> ''`,
  `CREATE INDEX IF NOT EXISTS idx_users_role ON users (role)`,
  `CREATE INDEX IF NOT EXISTS idx_users_status ON users (status)`,
  `CREATE INDEX IF NOT EXISTS idx_users_referral_code ON users (referral_code) WHERE referral_code <> ''`,

  // 2. short_links
  `CREATE TABLE IF NOT EXISTS short_links (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    slug TEXT NOT NULL UNIQUE,
    original_url TEXT NOT NULL,
    title TEXT DEFAULT '',
    redirect_mode TEXT NOT NULL DEFAULT 'monetized',
    status TEXT NOT NULL DEFAULT 'active',
    security_status TEXT NOT NULL DEFAULT 'safe',
    has_password BOOLEAN NOT NULL DEFAULT false,
    password_hash TEXT,
    total_clicks INTEGER NOT NULL DEFAULT 0,
    valid_clicks INTEGER NOT NULL DEFAULT 0,
    unique_visitors INTEGER NOT NULL DEFAULT 0,
    earnings NUMERIC(18, 6) NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ,
    country_rules TEXT,
    device_rules TEXT,
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_short_links_user_id ON short_links (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_short_links_status ON short_links (status)`,
  `CREATE INDEX IF NOT EXISTS idx_short_links_created_at ON short_links (created_at DESC)`,

  // 3. direct_links
  `CREATE TABLE IF NOT EXISTS direct_links (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    code TEXT NOT NULL UNIQUE,
    website_id TEXT,
    website_name TEXT DEFAULT '',
    destination_url TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'monetized',
    status TEXT NOT NULL DEFAULT 'active',
    total_clicks INTEGER NOT NULL DEFAULT 0,
    valid_clicks INTEGER NOT NULL DEFAULT 0,
    earnings NUMERIC(18, 6) NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ,
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_direct_links_user_id ON direct_links (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_direct_links_website_id ON direct_links (website_id)`,
  `CREATE INDEX IF NOT EXISTS idx_direct_links_status ON direct_links (status)`,

  // 4. link_clicks (link_id is polymorphic across short_links/direct_links/guest/ad_unit and retains deleted link/owner history)
  `CREATE TABLE IF NOT EXISTS link_clicks (
    id TEXT PRIMARY KEY,
    link_id TEXT NOT NULL,
    link_type TEXT NOT NULL DEFAULT 'short',
    owner_id TEXT NOT NULL,
    ip_hash TEXT DEFAULT '',
    country TEXT NOT NULL DEFAULT 'ID',
    device TEXT NOT NULL DEFAULT 'desktop',
    browser TEXT DEFAULT 'Other',
    os TEXT DEFAULT 'Other',
    referrer TEXT DEFAULT 'Direct',
    is_valid BOOLEAN NOT NULL DEFAULT true,
    is_bot BOOLEAN NOT NULL DEFAULT false,
    fraud_reason TEXT DEFAULT '',
    cpm_rate NUMERIC(12, 6) NOT NULL DEFAULT 0,
    earned_amount NUMERIC(18, 6) NOT NULL DEFAULT 0,
    credited BOOLEAN NOT NULL DEFAULT false,
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_link_clicks_link_id ON link_clicks (link_id)`,
  `CREATE INDEX IF NOT EXISTS idx_link_clicks_owner_id ON link_clicks (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_link_clicks_valid_country ON link_clicks (is_valid, is_bot, country)`,
  `CREATE INDEX IF NOT EXISTS idx_link_clicks_credited ON link_clicks (owner_id, credited) WHERE is_valid = true`,
  `CREATE INDEX IF NOT EXISTS idx_link_clicks_created_at ON link_clicks (created_at DESC)`,

  // 5. websites
  `CREATE TABLE IF NOT EXISTS websites (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    name TEXT NOT NULL DEFAULT '',
    domain TEXT NOT NULL,
    url TEXT NOT NULL,
    category TEXT DEFAULT '',
    verification_method TEXT NOT NULL DEFAULT 'meta',
    verification_token TEXT DEFAULT '',
    verification_status TEXT NOT NULL DEFAULT 'pending',
    rejection_reason TEXT DEFAULT '',
    tracking_enabled BOOLEAN NOT NULL DEFAULT true,
    webhook_url TEXT DEFAULT '',
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_websites_user_id ON websites (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_websites_domain ON websites (LOWER(domain))`,
  `CREATE INDEX IF NOT EXISTS idx_websites_status ON websites (verification_status)`,

  // 6. ad_units
  `CREATE TABLE IF NOT EXISTS ad_units (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    website_id TEXT REFERENCES websites(id) ON DELETE SET NULL,
    website_name TEXT DEFAULT '',
    website_domain TEXT DEFAULT '',
    name TEXT NOT NULL,
    format TEXT NOT NULL DEFAULT 'display_banner',
    size TEXT NOT NULL DEFAULT 'responsive',
    category TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    embed_token TEXT UNIQUE,
    code_version INTEGER NOT NULL DEFAULT 1,
    impressions BIGINT NOT NULL DEFAULT 0,
    valid_impressions BIGINT NOT NULL DEFAULT 0,
    invalid_impressions BIGINT NOT NULL DEFAULT 0,
    clicks BIGINT NOT NULL DEFAULT 0,
    valid_clicks BIGINT NOT NULL DEFAULT 0,
    invalid_clicks BIGINT NOT NULL DEFAULT 0,
    fill_rate_pct NUMERIC(6, 2) NOT NULL DEFAULT 100,
    earnings_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ad_units_user_id ON ad_units (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_ad_units_website_id ON ad_units (website_id)`,
  `CREATE INDEX IF NOT EXISTS idx_ad_units_status ON ad_units (status)`,

  // 7. ad_campaigns
  `CREATE TABLE IF NOT EXISTS ad_campaigns (
    id TEXT PRIMARY KEY,
    advertiser_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    name TEXT NOT NULL,
    campaign_objective TEXT DEFAULT 'traffic',
    ad_type TEXT NOT NULL DEFAULT 'banner',
    banner_size TEXT DEFAULT 'responsive',
    pricing_model TEXT NOT NULL DEFAULT 'cpm',
    title TEXT NOT NULL DEFAULT '',
    description TEXT DEFAULT '',
    call_to_action TEXT DEFAULT '',
    destination_url TEXT NOT NULL DEFAULT '',
    image_url TEXT DEFAULT '',
    video_url TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending_review',
    rejection_reason TEXT DEFAULT '',
    bid_rate NUMERIC(18, 6) NOT NULL DEFAULT 1,
    max_bid_cap NUMERIC(18, 6),
    daily_budget NUMERIC(18, 6) NOT NULL DEFAULT 0,
    total_budget NUMERIC(18, 6) NOT NULL DEFAULT 0,
    spent_budget NUMERIC(18, 6) NOT NULL DEFAULT 0,
    impressions BIGINT NOT NULL DEFAULT 0,
    valid_clicks BIGINT NOT NULL DEFAULT 0,
    invalid_impressions BIGINT NOT NULL DEFAULT 0,
    invalid_clicks BIGINT NOT NULL DEFAULT 0,
    conversions BIGINT NOT NULL DEFAULT 0,
    priority_weight NUMERIC(10, 2) NOT NULL DEFAULT 1,
    quality_score NUMERIC(10, 2) NOT NULL DEFAULT 80,
    geo_targeting_mode TEXT DEFAULT 'all',
    geo_target_countries JSONB NOT NULL DEFAULT '[]'::jsonb,
    start_date TEXT,
    end_date TEXT,
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ad_campaigns_advertiser_id ON ad_campaigns (advertiser_id)`,
  `CREATE INDEX IF NOT EXISTS idx_ad_campaigns_status ON ad_campaigns (status)`,
  `CREATE INDEX IF NOT EXISTS idx_ad_campaigns_ad_type ON ad_campaigns (ad_type)`,
  `CREATE INDEX IF NOT EXISTS idx_ad_campaigns_created_at ON ad_campaigns (created_at DESC)`,

  // 8. withdrawals
  `CREATE TABLE IF NOT EXISTS withdrawals (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    amount NUMERIC(18, 6) NOT NULL CHECK (amount > 0),
    amount_idr NUMERIC(18, 2) NOT NULL DEFAULT 0,
    method TEXT NOT NULL,
    account_name TEXT NOT NULL,
    account_number TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    balance_returned BOOLEAN NOT NULL DEFAULT false,
    receipt_url TEXT DEFAULT '',
    admin_note TEXT DEFAULT '',
    processed_by TEXT DEFAULT '',
    kyc_verification_id TEXT,
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_withdrawals_user_id ON withdrawals (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON withdrawals (status)`,
  `CREATE INDEX IF NOT EXISTS idx_withdrawals_created_at ON withdrawals (created_at DESC)`,

  // 9. advertiser_topups
  `CREATE TABLE IF NOT EXISTS advertiser_topups (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    amount_idr NUMERIC(18, 2) NOT NULL CHECK (amount_idr > 0),
    amount_usd NUMERIC(18, 6) NOT NULL CHECK (amount_usd > 0),
    method TEXT NOT NULL,
    channel TEXT NOT NULL,
    payment_code TEXT DEFAULT '',
    reference_code TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    admin_note TEXT DEFAULT '',
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_advertiser_topups_user_id ON advertiser_topups (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_advertiser_topups_status ON advertiser_topups (status)`,
  `CREATE INDEX IF NOT EXISTS idx_advertiser_topups_created_at ON advertiser_topups (created_at DESC)`,

  // 10. wallet_ledger (retains immutable financial history across account deletions)
  `CREATE TABLE IF NOT EXISTS wallet_ledger (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    role_context TEXT NOT NULL DEFAULT 'publisher',
    type TEXT NOT NULL,
    amount_usd NUMERIC(18, 6) NOT NULL,
    platform_fee_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    balance_after_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    reference_id TEXT DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'completed',
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_wallet_ledger_user_id ON wallet_ledger (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_wallet_ledger_role_type ON wallet_ledger (role_context, type)`,
  `CREATE INDEX IF NOT EXISTS idx_wallet_ledger_reference_id ON wallet_ledger (reference_id) WHERE reference_id <> ''`,
  `CREATE INDEX IF NOT EXISTS idx_wallet_ledger_created_at ON wallet_ledger (created_at DESC)`,

  // 11. identity_verifications
  `CREATE TABLE IF NOT EXISTS identity_verifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    username TEXT DEFAULT '',
    email TEXT DEFAULT '',
    nik TEXT NOT NULL DEFAULT '',
    full_name TEXT NOT NULL DEFAULT '',
    birth_date TEXT DEFAULT '',
    address TEXT DEFAULT '',
    ktp_image_url TEXT DEFAULT '',
    selfie_image_url TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    reviewed_by_type TEXT DEFAULT 'system',
    reviewed_by_id TEXT DEFAULT '',
    review_note TEXT DEFAULT '',
    system_score NUMERIC(6, 2),
    system_detected_summary TEXT DEFAULT '',
    face_matched BOOLEAN DEFAULT false,
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_identity_verifications_user_id ON identity_verifications (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_identity_verifications_status ON identity_verifications (status)`,
  `CREATE INDEX IF NOT EXISTS idx_identity_verifications_created_at ON identity_verifications (created_at DESC)`,

  // 12. notifications
  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL DEFAULT 'all',
    type TEXT NOT NULL DEFAULT 'system',
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    role_context TEXT DEFAULT 'both',
    category TEXT DEFAULT 'system',
    target_tab TEXT DEFAULT '',
    related_id TEXT DEFAULT '',
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications (created_at DESC)`,

  // 13. audit_logs
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL,
    actor_role TEXT NOT NULL DEFAULT 'admin',
    action TEXT NOT NULL,
    target_type TEXT NOT NULL DEFAULT '',
    target_id TEXT NOT NULL DEFAULT '',
    details TEXT DEFAULT '',
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON audit_logs (actor_id)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs (action)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC)`,

  // 14. settings
  `CREATE TABLE IF NOT EXISTS settings (
    id TEXT PRIMARY KEY,
    site_name TEXT NOT NULL DEFAULT 'SHORTLINKU',
    maintenance_mode BOOLEAN NOT NULL DEFAULT false,
    publisher_revenue_share_pct NUMERIC(6, 2) NOT NULL DEFAULT 70,
    min_withdrawal_idr NUMERIC(18, 2) NOT NULL DEFAULT 50000,
    usd_to_idr_rate NUMERIC(14, 2) NOT NULL DEFAULT 16000,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  // --- Supporting Operational Tables (Zero JSON/Firestore dependencies) ---
  `CREATE TABLE IF NOT EXISTS adsense_integrations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    website_id TEXT DEFAULT '',
    website_url TEXT DEFAULT '',
    publisher_id TEXT NOT NULL DEFAULT '',
    client_id TEXT DEFAULT '',
    ad_unit_name TEXT NOT NULL DEFAULT '',
    ad_slot_id TEXT DEFAULT '',
    ad_placement TEXT DEFAULT 'display',
    status TEXT NOT NULL DEFAULT 'active',
    auto_ads BOOLEAN NOT NULL DEFAULT false,
    ad_code TEXT DEFAULT '',
    ads_txt_content TEXT DEFAULT '',
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_adsense_user_id ON adsense_integrations (user_id)`,

  `CREATE TABLE IF NOT EXISTS api_keys (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    name TEXT NOT NULL,
    key_prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL,
    secret_hash TEXT NOT NULL,
    rate_limit_per_min INTEGER NOT NULL DEFAULT 60,
    requests_count BIGINT NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON api_keys (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_api_keys_status ON api_keys (status)`,

  `CREATE TABLE IF NOT EXISTS country_cpm_rates (
    country_code TEXT PRIMARY KEY,
    country_name TEXT NOT NULL,
    cpm_rate NUMERIC(12, 4) NOT NULL DEFAULT 0.5,
    cpc_rate NUMERIC(12, 4) NOT NULL DEFAULT 0.01,
    mobile_multiplier NUMERIC(8, 4) NOT NULL DEFAULT 1,
    desktop_multiplier NUMERIC(8, 4) NOT NULL DEFAULT 1.05,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS support_tickets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    subject TEXT NOT NULL DEFAULT '',
    category TEXT DEFAULT 'general',
    priority TEXT DEFAULT 'medium',
    status TEXT NOT NULL DEFAULT 'open',
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_support_tickets_user_id ON support_tickets (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets (status)`,

  `CREATE TABLE IF NOT EXISTS support_chat_messages (
    id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    sender_id TEXT NOT NULL,
    sender_name TEXT DEFAULT '',
    sender_role TEXT NOT NULL DEFAULT 'user',
    message TEXT NOT NULL DEFAULT '',
    is_internal_note BOOLEAN NOT NULL DEFAULT false,
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_support_chat_ticket_id ON support_chat_messages (ticket_id, created_at ASC)`,

  `CREATE TABLE IF NOT EXISTS articles (
    id TEXT PRIMARY KEY,
    slug TEXT DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    category TEXT DEFAULT 'Berita',
    status TEXT NOT NULL DEFAULT 'published',
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_articles_status ON articles (status)`,

  `CREATE TABLE IF NOT EXISTS help_articles (
    id TEXT PRIMARY KEY,
    slug TEXT DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    category TEXT DEFAULT 'Tutorial',
    status TEXT NOT NULL DEFAULT 'published',
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_help_articles_status ON help_articles (status)`,

  `CREATE TABLE IF NOT EXISTS website_themes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    category TEXT DEFAULT 'Minimalist',
    is_default BOOLEAN NOT NULL DEFAULT false,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS guest_links (
    slug TEXT PRIMARY KEY,
    original_url TEXT NOT NULL,
    redirect_mode TEXT NOT NULL DEFAULT 'direct',
    clicks INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS blocked_ads (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    campaign_id TEXT NOT NULL,
    advertiser_id TEXT DEFAULT '',
    reason TEXT DEFAULT '',
    source_path TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_blocked_ads_user_id ON blocked_ads (user_id)`,

  `CREATE TABLE IF NOT EXISTS ad_reports (
    id TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL,
    reporter_user_id TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ad_reports_status ON ad_reports (status)`,

  `CREATE TABLE IF NOT EXISTS fraud_alerts (
    id TEXT PRIMARY KEY,
    target_user_id TEXT DEFAULT '',
    ad_unit_id TEXT DEFAULT '',
    campaign_id TEXT DEFAULT '',
    severity TEXT DEFAULT 'medium',
    status TEXT NOT NULL DEFAULT 'open',
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_fraud_alerts_target_user ON fraud_alerts (target_user_id)`,

  `CREATE TABLE IF NOT EXISTS traffic_appeals (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_traffic_appeals_user_id ON traffic_appeals (user_id)`,

  `CREATE TABLE IF NOT EXISTS blacklisted_ips (
    id TEXT PRIMARY KEY,
    ip TEXT DEFAULT '',
    ip_hash TEXT DEFAULT '',
    active BOOLEAN NOT NULL DEFAULT true,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS user_sessions (
    session_id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    revoked BOOLEAN NOT NULL DEFAULT false,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_sessions_uid ON user_sessions (uid)`,

  `CREATE TABLE IF NOT EXISTS email_activations (
    uid TEXT PRIMARY KEY,
    email TEXT DEFAULT '',
    token_hash TEXT DEFAULT '',
    expires_at_ms BIGINT NOT NULL DEFAULT 0,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS email_logs (
    id TEXT PRIMARY KEY,
    template_type TEXT DEFAULT 'system',
    recipient TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'success',
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_email_logs_timestamp ON email_logs (timestamp DESC)`,

  `CREATE TABLE IF NOT EXISTS notification_reads (
    user_id TEXT NOT NULL,
    notification_id TEXT NOT NULL,
    role_context TEXT NOT NULL DEFAULT 'both',
    read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, notification_id, role_context)
  )`,

  `CREATE TABLE IF NOT EXISTS platform_state_kv (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS email_templates (
    template_key TEXT PRIMARY KEY,
    role_group TEXT NOT NULL DEFAULT 'publisher',
    category TEXT NOT NULL DEFAULT 'announcement',
    subject TEXT NOT NULL,
    html TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT true,
    design_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    version INTEGER NOT NULL DEFAULT 2,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_email_templates_role_group ON email_templates (role_group)`,

  `CREATE TABLE IF NOT EXISTS email_queue (
    id TEXT PRIMARY KEY,
    template_key TEXT NOT NULL DEFAULT 'system',
    recipient TEXT NOT NULL,
    subject TEXT NOT NULL,
    html TEXT NOT NULL,
    text_body TEXT NOT NULL DEFAULT '',
    dedup_key TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    last_error TEXT DEFAULT '',
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at TIMESTAMPTZ
  )`,
  `CREATE INDEX IF NOT EXISTS idx_email_queue_status_next ON email_queue (status, next_attempt_at ASC)`,
  `CREATE INDEX IF NOT EXISTS idx_email_queue_dedup ON email_queue (dedup_key, created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS email_preferences (
    email TEXT PRIMARY KEY,
    user_id TEXT DEFAULT '',
    promo_opt_out BOOLEAN NOT NULL DEFAULT false,
    weekly_digest_opt_out BOOLEAN NOT NULL DEFAULT false,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_email_preferences_user_id ON email_preferences (user_id)`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ`,
  `ALTER TABLE email_activations ADD COLUMN IF NOT EXISTS used_at TIMESTAMPTZ`,
  `ALTER TABLE ad_units ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'approved'`,

  // 15. ad_impressions (Immutable viewability-verified impression ledger with idempotency_key)
  `CREATE TABLE IF NOT EXISTS ad_impressions (
    id TEXT PRIMARY KEY,
    idempotency_key TEXT NOT NULL UNIQUE,
    source_type TEXT NOT NULL DEFAULT 'publisher_slot',
    slot_position TEXT DEFAULT '',
    unit_id TEXT DEFAULT '',
    website_id TEXT DEFAULT '',
    website_domain TEXT DEFAULT '',
    publisher_id TEXT DEFAULT '',
    campaign_id TEXT NOT NULL,
    advertiser_id TEXT DEFAULT '',
    session_id TEXT DEFAULT '',
    ip_hash TEXT DEFAULT '',
    country TEXT NOT NULL DEFAULT 'ID',
    device TEXT NOT NULL DEFAULT 'desktop',
    view_ms INTEGER NOT NULL DEFAULT 0,
    is_valid BOOLEAN NOT NULL DEFAULT true,
    fraud_reason TEXT DEFAULT '',
    pricing_model TEXT NOT NULL DEFAULT 'cpm',
    advertiser_cost NUMERIC(18, 6) NOT NULL DEFAULT 0,
    pub_share NUMERIC(18, 6) NOT NULL DEFAULT 0,
    platform_profit NUMERIC(18, 6) NOT NULL DEFAULT 0,
    hourly_dedup_key TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE ad_impressions ADD COLUMN IF NOT EXISTS hourly_dedup_key TEXT`,
  `CREATE INDEX IF NOT EXISTS idx_ad_impressions_campaign_id ON ad_impressions (campaign_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ad_impressions_advertiser_id ON ad_impressions (advertiser_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ad_impressions_publisher_id ON ad_impressions (publisher_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ad_impressions_website_domain ON ad_impressions (LOWER(website_domain))`,
  `CREATE INDEX IF NOT EXISTS idx_ad_impressions_unit_id ON ad_impressions (unit_id, created_at DESC)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_ad_impressions_hourly_dedup ON ad_impressions (hourly_dedup_key) WHERE hourly_dedup_key IS NOT NULL AND hourly_dedup_key <> ''`,

  // 16. ad_clicks (Immutable verified click ledger with idempotency_key)
  `CREATE TABLE IF NOT EXISTS ad_clicks (
    id TEXT PRIMARY KEY,
    idempotency_key TEXT NOT NULL UNIQUE,
    source_type TEXT NOT NULL DEFAULT 'publisher_slot',
    slot_position TEXT DEFAULT '',
    unit_id TEXT DEFAULT '',
    website_id TEXT DEFAULT '',
    website_domain TEXT DEFAULT '',
    publisher_id TEXT DEFAULT '',
    campaign_id TEXT NOT NULL,
    advertiser_id TEXT DEFAULT '',
    session_id TEXT DEFAULT '',
    ip_hash TEXT DEFAULT '',
    country TEXT NOT NULL DEFAULT 'ID',
    device TEXT NOT NULL DEFAULT 'desktop',
    is_valid BOOLEAN NOT NULL DEFAULT true,
    fraud_reason TEXT DEFAULT '',
    pricing_model TEXT NOT NULL DEFAULT 'cpc',
    advertiser_cost NUMERIC(18, 6) NOT NULL DEFAULT 0,
    pub_share NUMERIC(18, 6) NOT NULL DEFAULT 0,
    platform_profit NUMERIC(18, 6) NOT NULL DEFAULT 0,
    hourly_dedup_key TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE ad_clicks ADD COLUMN IF NOT EXISTS hourly_dedup_key TEXT`,
  `CREATE INDEX IF NOT EXISTS idx_ad_clicks_campaign_id ON ad_clicks (campaign_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ad_clicks_advertiser_id ON ad_clicks (advertiser_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ad_clicks_publisher_id ON ad_clicks (publisher_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ad_clicks_website_domain ON ad_clicks (LOWER(website_domain))`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_ad_clicks_hourly_dedup ON ad_clicks (hourly_dedup_key) WHERE hourly_dedup_key IS NOT NULL AND hourly_dedup_key <> ''`,

  // 17. direct_link_sessions (Cryptographic gate sessions binding resolve -> ad events -> complete redirect)
  `CREATE TABLE IF NOT EXISTS direct_link_sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    link_type TEXT NOT NULL DEFAULT 'short',
    link_id TEXT NOT NULL DEFAULT '',
    slug_or_code TEXT NOT NULL DEFAULT '',
    owner_id TEXT NOT NULL DEFAULT '',
    ip_hash TEXT DEFAULT '',
    country TEXT NOT NULL DEFAULT 'ID',
    device TEXT NOT NULL DEFAULT 'desktop',
    status TEXT NOT NULL DEFAULT 'opened',
    completed_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_direct_link_sessions_slug ON direct_link_sessions (slug_or_code, created_at DESC)`,

  // 18. ad_server_logs (Centralized ad decision & diagnostic log)
  `CREATE TABLE IF NOT EXISTS ad_server_logs (
    id TEXT PRIMARY KEY,
    source_type TEXT NOT NULL DEFAULT 'publisher_slot',
    unit_id TEXT DEFAULT '',
    website_id TEXT DEFAULT '',
    website_domain TEXT DEFAULT '',
    campaign_id TEXT DEFAULT '',
    decision TEXT NOT NULL DEFAULT 'filled',
    reason TEXT DEFAULT '',
    diagnostics_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ad_server_logs_created_at ON ad_server_logs (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ad_server_logs_unit_id ON ad_server_logs (unit_id, created_at DESC)`,

  // 29. Account lifecycle columns on users table (idempotent)
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS account_status TEXT NOT NULL DEFAULT 'active'`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMPTZ`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS deletion_scheduled_at TIMESTAMPTZ`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS reactivated_at TIMESTAMPTZ`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS deletion_cancelled_at TIMESTAMPTZ`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
  `CREATE INDEX IF NOT EXISTS idx_users_account_status ON users (account_status)`,
  `UPDATE users SET account_status = CASE
      WHEN deletion_status = 'deleted' THEN 'deleted'
      WHEN deletion_status = 'pending_deletion' THEN 'deletion_pending'
      ELSE account_status
    END
    WHERE account_status = 'active' AND deletion_status IN ('pending_deletion', 'deleted')`,

  // 30. account_lifecycle_logs (immutable audit log of account deactivation/reactivation/deletion)
  `CREATE TABLE IF NOT EXISTS account_lifecycle_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    from_status TEXT NOT NULL DEFAULT 'active',
    to_status TEXT NOT NULL,
    reason TEXT DEFAULT '',
    actor_id TEXT NOT NULL DEFAULT '',
    actor_role TEXT NOT NULL DEFAULT 'user',
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_account_lifecycle_user ON account_lifecycle_logs (user_id, created_at DESC)`,

  // 31. account_sanctions (Suspend Sementara, Banned Sementara, Banned Permanen)
  `CREATE TABLE IF NOT EXISTS account_sanctions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    sanction_type TEXT NOT NULL,
    sanction_status TEXT NOT NULL DEFAULT 'active',
    duration_days INTEGER NOT NULL DEFAULT 0,
    reason TEXT NOT NULL DEFAULT '',
    violation_category TEXT DEFAULT '',
    evidence TEXT DEFAULT '',
    issued_by TEXT NOT NULL DEFAULT 'system',
    issued_source TEXT NOT NULL DEFAULT 'admin',
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_account_sanctions_user_status ON account_sanctions (user_id, sanction_status, created_at DESC)`,

  // 32. account_appeals (Banding Suspend & Banned Publisher)
  `CREATE TABLE IF NOT EXISTS account_appeals (
    id TEXT PRIMARY KEY,
    ticket_number TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    sanction_id TEXT NOT NULL REFERENCES account_sanctions(id) ON DELETE CASCADE,
    subject TEXT NOT NULL,
    appeal_reason TEXT NOT NULL,
    evidence_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
    appeal_status TEXT NOT NULL DEFAULT 'pending',
    needs_more_info BOOLEAN NOT NULL DEFAULT false,
    info_request_message TEXT DEFAULT '',
    publisher_reply TEXT DEFAULT '',
    publisher_reply_at TIMESTAMPTZ,
    admin_notes TEXT DEFAULT '',
    reviewed_by TEXT DEFAULT '',
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_account_appeals_user ON account_appeals (user_id, submitted_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_account_appeals_status ON account_appeals (appeal_status, submitted_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_account_appeals_sanction ON account_appeals (sanction_id, appeal_status)`,

  // 33. account_appeal_history (immutable history of appeal status & Admin/Publisher actions)
  `CREATE TABLE IF NOT EXISTS account_appeal_history (
    id TEXT PRIMARY KEY,
    appeal_id TEXT NOT NULL REFERENCES account_appeals(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    from_status TEXT DEFAULT '',
    to_status TEXT DEFAULT '',
    note TEXT DEFAULT '',
    actor_id TEXT NOT NULL DEFAULT '',
    actor_role TEXT NOT NULL DEFAULT 'system',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_account_appeal_history_appeal ON account_appeal_history (appeal_id, created_at ASC)`,

  // 34. Password reset credentials & single-use tokens
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT DEFAULT ''`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS local_password_override BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS password_updated_at TIMESTAMPTZ`,
  `CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    uid TEXT NOT NULL,
    email TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_ip TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_email ON password_reset_tokens (LOWER(email), created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_uid ON password_reset_tokens (uid, created_at DESC)`,

  // 35. Email branding config & persistent uploaded email assets (Neon PG single source of truth)
  `CREATE TABLE IF NOT EXISTS email_branding_config (
    id TEXT PRIMARY KEY,
    logo_url TEXT NOT NULL DEFAULT '',
    banner_url TEXT NOT NULL DEFAULT '',
    primary_color TEXT NOT NULL DEFAULT '#2563eb',
    header_bg_color TEXT NOT NULL DEFAULT '#eff6ff',
    footer_text TEXT NOT NULL DEFAULT '',
    apply_globally BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS email_assets (
    filename TEXT PRIMARY KEY,
    mime_type TEXT NOT NULL DEFAULT 'image/png',
    data_base64 TEXT NOT NULL,
    asset_type TEXT NOT NULL DEFAULT 'logo',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  // 36. Support Tickets enhancements + separated Live Chat tables
  `ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS ticket_code TEXT DEFAULT ''`,
  `ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS user_role TEXT DEFAULT 'user'`,
  `ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS user_name TEXT DEFAULT ''`,
  `ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS user_email TEXT DEFAULT ''`,
  `ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS assigned_to TEXT DEFAULT ''`,
  `ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS assigned_admin_name TEXT DEFAULT ''`,
  `ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS attachments_json JSONB NOT NULL DEFAULT '[]'::jsonb`,
  `ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ`,
  `ALTER TABLE support_chat_messages ADD COLUMN IF NOT EXISTS attachments_json JSONB NOT NULL DEFAULT '[]'::jsonb`,

  `CREATE TABLE IF NOT EXISTS live_chat_sessions (
    id TEXT PRIMARY KEY,
    session_code TEXT NOT NULL DEFAULT '',
    user_id TEXT NOT NULL,
    user_name TEXT NOT NULL DEFAULT '',
    user_email TEXT NOT NULL DEFAULT '',
    user_role TEXT NOT NULL DEFAULT 'user',
    status TEXT NOT NULL DEFAULT 'waiting',
    assigned_admin_id TEXT DEFAULT '',
    assigned_admin_name TEXT DEFAULT '',
    user_presence TEXT NOT NULL DEFAULT 'offline',
    admin_presence TEXT NOT NULL DEFAULT 'offline',
    unread_for_admin INTEGER NOT NULL DEFAULT 0,
    unread_for_user INTEGER NOT NULL DEFAULT 0,
    last_message TEXT DEFAULT '',
    last_sender_role TEXT DEFAULT 'user',
    last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ,
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_live_chat_sessions_user ON live_chat_sessions (user_id, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_live_chat_sessions_status ON live_chat_sessions (status, updated_at DESC)`,

  `CREATE TABLE IF NOT EXISTS live_chat_messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES live_chat_sessions(id) ON DELETE CASCADE,
    sender_id TEXT NOT NULL,
    sender_name TEXT NOT NULL DEFAULT '',
    sender_role TEXT NOT NULL DEFAULT 'user',
    message TEXT NOT NULL DEFAULT '',
    attachments_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    read_by_admin BOOLEAN NOT NULL DEFAULT false,
    read_by_user BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_live_chat_messages_session ON live_chat_messages (session_id, created_at ASC)`,

  // 37. Direct Link Monetization 7 Ad Formats & Slots Manager settings
  `CREATE TABLE IF NOT EXISTS direct_link_ad_slot_settings (
    id TEXT PRIMARY KEY,
    config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_support_tickets_updated_at ON support_tickets (updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expires ON password_reset_tokens (expires_at)`,

  // 38. Profile completion enforcement & OAuth provider identity linkage
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_completed BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_completed_at TIMESTAMPTZ`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider TEXT DEFAULT ''`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS oauth_provider TEXT DEFAULT ''`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS oauth_subject_id TEXT DEFAULT ''`,
  `CREATE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username)) WHERE username <> ''`,
  `CREATE INDEX IF NOT EXISTS idx_users_oauth_identity ON users (oauth_provider, oauth_subject_id) WHERE oauth_subject_id <> ''`,
  `UPDATE users
   SET profile_completed = true,
       profile_completed_at = COALESCE(profile_completed_at, updated_at, NOW())
   WHERE profile_completed = false
     AND (
       role IN ('admin', 'super_admin')
       OR (
         LENGTH(TRIM(full_name)) >= 2
         AND LENGTH(TRIM(username)) >= 3
         AND LENGTH(REGEXP_REPLACE(COALESCE(phone, ''), '\\D', '', 'g')) >= 8
       )
     )`,

  // 39. SEO Redirect Manager rules
  `CREATE TABLE IF NOT EXISTS seo_redirects (
    id TEXT PRIMARY KEY,
    source_path TEXT NOT NULL,
    target_url TEXT NOT NULL,
    status_code INTEGER NOT NULL DEFAULT 301,
    is_active BOOLEAN NOT NULL DEFAULT true,
    preserve_query BOOLEAN NOT NULL DEFAULT true,
    notes TEXT NOT NULL DEFAULT '',
    hit_count INTEGER NOT NULL DEFAULT 0,
    last_hit_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_seo_redirects_source_lower ON seo_redirects (LOWER(source_path))`,
  `CREATE INDEX IF NOT EXISTS idx_seo_redirects_active ON seo_redirects (is_active, updated_at DESC)`,

  // 40. Auth & Security audit event logs
  `CREATE TABLE IF NOT EXISTS auth_security_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL DEFAULT '',
    username TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL,
    method TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'success',
    ip_masked TEXT NOT NULL DEFAULT '',
    device_info TEXT NOT NULL DEFAULT '',
    details TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_auth_security_logs_created ON auth_security_logs (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_auth_security_logs_email ON auth_security_logs (LOWER(email), created_at DESC)`,

  // 41. Payment Gateway Webhook & Signature logs
  `CREATE TABLE IF NOT EXISTS payment_webhook_logs (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    order_id TEXT NOT NULL DEFAULT '',
    transaction_id TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL DEFAULT '',
    http_status INTEGER NOT NULL DEFAULT 200,
    signature_valid BOOLEAN NOT NULL DEFAULT false,
    process_status TEXT NOT NULL DEFAULT 'received',
    error_message TEXT NOT NULL DEFAULT '',
    payload_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
    retry_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_payment_webhook_logs_created ON payment_webhook_logs (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_payment_webhook_logs_order ON payment_webhook_logs (order_id, created_at DESC)`,

  // 42. Publisher Events (Admin-managed events synced to Publisher Ringkasan & Events pages)
  `CREATE TABLE IF NOT EXISTS publisher_events (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    banner_url TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL DEFAULT 'general',
    reward_summary TEXT NOT NULL DEFAULT '',
    cpm_booster_value TEXT NOT NULL DEFAULT '',
    cpm_booster_rules TEXT NOT NULL DEFAULT '',
    rank_prizes JSONB NOT NULL DEFAULT '[]'::jsonb,
    start_at TIMESTAMPTZ NOT NULL,
    end_at TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    target_type TEXT NOT NULL DEFAULT 'all',
    target_uids JSONB NOT NULL DEFAULT '[]'::jsonb,
    terms TEXT NOT NULL DEFAULT '',
    additional_info TEXT NOT NULL DEFAULT '',
    notification_sent BOOLEAN NOT NULL DEFAULT false,
    notification_id TEXT NOT NULL DEFAULT '',
    notification_sent_at TIMESTAMPTZ NULL,
    created_by TEXT NOT NULL DEFAULT 'admin',
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_publisher_events_status ON publisher_events (status, start_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_publisher_events_dates ON publisher_events (start_at, end_at)`,

  // 55. advertiser_video_assets (Vercel Blob video metadata per Advertiser)
  `CREATE TABLE IF NOT EXISTS advertiser_video_assets (
    id TEXT PRIMARY KEY,
    advertiser_uid TEXT NOT NULL,
    campaign_id TEXT NOT NULL DEFAULT '',
    blob_url TEXT NOT NULL,
    pathname TEXT NOT NULL DEFAULT '',
    original_filename TEXT NOT NULL DEFAULT '',
    content_type TEXT NOT NULL DEFAULT 'video/mp4',
    size_bytes BIGINT NOT NULL DEFAULT 0,
    storage_provider TEXT NOT NULL DEFAULT 'vercel_blob',
    status TEXT NOT NULL DEFAULT 'ready',
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_advertiser_video_assets_blob_url ON advertiser_video_assets (blob_url)`,
  `CREATE INDEX IF NOT EXISTS idx_advertiser_video_assets_uid ON advertiser_video_assets (advertiser_uid, created_at DESC)`,

  // 56. homepage_testimonials (Canonical 5-slot homepage testimonials with verification, approval & sync state)
  `CREATE TABLE IF NOT EXISTS homepage_testimonials (
    id TEXT PRIMARY KEY,
    slot_index INTEGER NOT NULL UNIQUE CHECK (slot_index >= 1 AND slot_index <= 5),
    name TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT '',
    media TEXT NOT NULL DEFAULT '',
    company TEXT NOT NULL DEFAULT '',
    quote TEXT NOT NULL DEFAULT '',
    avatar_url TEXT NOT NULL DEFAULT '',
    avatar_source TEXT NOT NULL DEFAULT 'ai_generated_asset',
    rating INTEGER NOT NULL DEFAULT 5 CHECK (rating = 5),
    enabled BOOLEAN NOT NULL DEFAULT true,
    verification_status TEXT NOT NULL DEFAULT 'ai_sample',
    publication_approved BOOLEAN NOT NULL DEFAULT true,
    is_sample_illustration BOOLEAN NOT NULL DEFAULT true,
    version BIGINT NOT NULL DEFAULT 1,
    sync_status TEXT NOT NULL DEFAULT 'pending_firebase',
    last_synced_neon_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_synced_firebase_at TIMESTAMPTZ NULL,
    sync_error TEXT NOT NULL DEFAULT '',
    updated_by TEXT NOT NULL DEFAULT 'system',
    extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_homepage_testimonials_slot_idx ON homepage_testimonials (slot_index ASC)`,

  // 57. testimonial_assets (Permanent uploaded profile photo vault per testimonial slot)
  `CREATE TABLE IF NOT EXISTS testimonial_assets (
    id TEXT PRIMARY KEY,
    slot_id TEXT NOT NULL,
    mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
    byte_size INTEGER NOT NULL DEFAULT 0,
    sha256 TEXT NOT NULL DEFAULT '',
    data_base64 TEXT NOT NULL,
    created_by TEXT NOT NULL DEFAULT 'admin',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_testimonial_assets_slot ON testimonial_assets (slot_id, created_at DESC)`,

  // 58. testimonial_sync_outbox (Transactional outbox + idempotency for Neon <-> Firebase sync)
  `CREATE TABLE IF NOT EXISTS testimonial_sync_outbox (
    id TEXT PRIMARY KEY,
    slot_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    target TEXT NOT NULL DEFAULT 'firebase',
    operation TEXT NOT NULL DEFAULT 'upsert',
    version BIGINT NOT NULL DEFAULT 1,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT NOT NULL DEFAULT '',
    next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_testimonial_sync_outbox_status ON testimonial_sync_outbox (status, next_retry_at ASC)`,

  // 59. Publisher escrow balance for held suspicious traffic revenue (kept separate from withdrawal pending_balance)
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS escrow_balance NUMERIC(18, 6) NOT NULL DEFAULT 0`,

  // 60. fraud_rules (Configurable anti-fraud detection rules, weights, thresholds & priorities)
  `CREATE TABLE IF NOT EXISTS fraud_rules (
    id TEXT PRIMARY KEY,
    rule_key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'behavioral',
    description TEXT NOT NULL DEFAULT '',
    enabled BOOLEAN NOT NULL DEFAULT true,
    weight INTEGER NOT NULL DEFAULT 15,
    threshold NUMERIC(14, 4) NOT NULL DEFAULT 1,
    rate_limit_window_sec INTEGER NOT NULL DEFAULT 60,
    rate_limit_max INTEGER NOT NULL DEFAULT 20,
    sensitivity TEXT NOT NULL DEFAULT 'balanced',
    priority INTEGER NOT NULL DEFAULT 100,
    action_on_match TEXT NOT NULL DEFAULT 'score',
    config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by TEXT NOT NULL DEFAULT 'system',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_fraud_rules_enabled_priority ON fraud_rules (enabled, priority ASC)`,

  // 61. fraud_blacklist (IP hashes, session tokens, malicious traffic sources & rule-based blocks with optional expiry)
  `CREATE TABLE IF NOT EXISTS fraud_blacklist (
    id TEXT PRIMARY KEY,
    entry_type TEXT NOT NULL DEFAULT 'ip_hash',
    value TEXT NOT NULL,
    normalized_value TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    severity TEXT NOT NULL DEFAULT 'high',
    rule_pattern TEXT NOT NULL DEFAULT '',
    active BOOLEAN NOT NULL DEFAULT true,
    expires_at TIMESTAMPTZ NULL,
    created_by TEXT NOT NULL DEFAULT 'system',
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_fraud_blacklist_type_val ON fraud_blacklist (entry_type, normalized_value)`,
  `CREATE INDEX IF NOT EXISTS idx_fraud_blacklist_active_exp ON fraud_blacklist (active, expires_at)`,

  // 62. traffic_validations (Top-level request validation & replay-protection log, 90-day retention)
  `CREATE TABLE IF NOT EXISTS traffic_validations (
    id TEXT PRIMARY KEY,
    nonce TEXT NOT NULL UNIQUE,
    idempotency_key TEXT NOT NULL UNIQUE,
    event_scope TEXT NOT NULL DEFAULT 'ad_serve',
    traffic_source TEXT NOT NULL DEFAULT 'ad_unit',
    publisher_id TEXT NOT NULL DEFAULT '',
    website_id TEXT NOT NULL DEFAULT '',
    ad_unit_id TEXT NOT NULL DEFAULT '',
    campaign_id TEXT NOT NULL DEFAULT '',
    advertiser_id TEXT NOT NULL DEFAULT '',
    link_id TEXT NOT NULL DEFAULT '',
    session_id TEXT NOT NULL DEFAULT '',
    ip_hash TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT 'ID',
    device TEXT NOT NULL DEFAULT 'desktop',
    referrer_domain TEXT NOT NULL DEFAULT '',
    signature_valid BOOLEAN NOT NULL DEFAULT true,
    replay_blocked BOOLEAN NOT NULL DEFAULT false,
    risk_score INTEGER NOT NULL DEFAULT 0,
    risk_category TEXT NOT NULL DEFAULT 'valid',
    validation_status TEXT NOT NULL DEFAULT 'validated',
    decision TEXT NOT NULL DEFAULT 'allow',
    detection_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '90 days'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_traffic_validations_created ON traffic_validations (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_traffic_validations_pub_status ON traffic_validations (publisher_id, validation_status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_traffic_validations_cmp ON traffic_validations (campaign_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_traffic_validations_expires ON traffic_validations (expires_at)`,

  // 63. traffic_risk_assessments (Per-event 0-100 risk breakdown with matched rule signals, 90-day retention)
  `CREATE TABLE IF NOT EXISTS traffic_risk_assessments (
    id TEXT PRIMARY KEY,
    validation_id TEXT NOT NULL REFERENCES traffic_validations(id) ON DELETE CASCADE,
    risk_score INTEGER NOT NULL DEFAULT 0,
    risk_category TEXT NOT NULL DEFAULT 'valid',
    primary_reason TEXT NOT NULL DEFAULT '',
    matched_signals JSONB NOT NULL DEFAULT '[]'::jsonb,
    corroborated_signals INTEGER NOT NULL DEFAULT 0,
    vpn_or_proxy_flag BOOLEAN NOT NULL DEFAULT false,
    datacenter_flag BOOLEAN NOT NULL DEFAULT false,
    headless_flag BOOLEAN NOT NULL DEFAULT false,
    bot_flag BOOLEAN NOT NULL DEFAULT false,
    throttled_unit BOOLEAN NOT NULL DEFAULT false,
    session_id TEXT NOT NULL DEFAULT '',
    ip_hash TEXT NOT NULL DEFAULT '',
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '90 days'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_traffic_risk_assessments_val ON traffic_risk_assessments (validation_id)`,
  `CREATE INDEX IF NOT EXISTS idx_traffic_risk_assessments_cat ON traffic_risk_assessments (risk_category, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_traffic_risk_assessments_expires ON traffic_risk_assessments (expires_at)`,

  // 64. fraud_events (Individual flagged/suspicious fraud detections with evidence, 90-day retention)
  `CREATE TABLE IF NOT EXISTS fraud_events (
    id TEXT PRIMARY KEY,
    validation_id TEXT NULL REFERENCES traffic_validations(id) ON DELETE SET NULL,
    signal_type TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'medium',
    risk_score INTEGER NOT NULL DEFAULT 0,
    publisher_id TEXT NOT NULL DEFAULT '',
    website_id TEXT NOT NULL DEFAULT '',
    ad_unit_id TEXT NOT NULL DEFAULT '',
    campaign_id TEXT NOT NULL DEFAULT '',
    advertiser_id TEXT NOT NULL DEFAULT '',
    traffic_source TEXT NOT NULL DEFAULT 'ad_unit',
    session_id TEXT NOT NULL DEFAULT '',
    ip_hash TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT 'ID',
    action_taken TEXT NOT NULL DEFAULT 'flagged',
    reason TEXT NOT NULL DEFAULT '',
    evidence_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    review_status TEXT NOT NULL DEFAULT 'open',
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '90 days'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_fraud_events_created ON fraud_events (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_fraud_events_pub ON fraud_events (publisher_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_fraud_events_cmp ON fraud_events (campaign_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_fraud_events_signal ON fraud_events (signal_type, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_fraud_events_expires ON fraud_events (expires_at)`,

  // 65. impression_validations (Ad impression delivery & viewability fraud check records, 90-day retention)
  `CREATE TABLE IF NOT EXISTS impression_validations (
    id TEXT PRIMARY KEY,
    validation_id TEXT NULL REFERENCES traffic_validations(id) ON DELETE SET NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    publisher_id TEXT NOT NULL DEFAULT '',
    website_id TEXT NOT NULL DEFAULT '',
    ad_unit_id TEXT NOT NULL DEFAULT '',
    campaign_id TEXT NOT NULL DEFAULT '',
    advertiser_id TEXT NOT NULL DEFAULT '',
    ad_format TEXT NOT NULL DEFAULT 'display_banner',
    session_id TEXT NOT NULL DEFAULT '',
    ip_hash TEXT NOT NULL DEFAULT '',
    view_ms INTEGER NOT NULL DEFAULT 0,
    viewport_visible BOOLEAN NOT NULL DEFAULT true,
    risk_score INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'validated',
    fraud_reason TEXT NOT NULL DEFAULT '',
    advertiser_cost_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    publisher_share_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    is_fallback_ad BOOLEAN NOT NULL DEFAULT false,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '90 days'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_imp_validations_pub ON impression_validations (publisher_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_imp_validations_cmp ON impression_validations (campaign_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_imp_validations_expires ON impression_validations (expires_at)`,

  // 66. click_validations (Ad click & short/direct link click validation records, 90-day retention)
  `CREATE TABLE IF NOT EXISTS click_validations (
    id TEXT PRIMARY KEY,
    validation_id TEXT NULL REFERENCES traffic_validations(id) ON DELETE SET NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    click_scope TEXT NOT NULL DEFAULT 'ad_unit',
    publisher_id TEXT NOT NULL DEFAULT '',
    website_id TEXT NOT NULL DEFAULT '',
    ad_unit_id TEXT NOT NULL DEFAULT '',
    link_id TEXT NOT NULL DEFAULT '',
    campaign_id TEXT NOT NULL DEFAULT '',
    advertiser_id TEXT NOT NULL DEFAULT '',
    session_id TEXT NOT NULL DEFAULT '',
    ip_hash TEXT NOT NULL DEFAULT '',
    click_delay_ms INTEGER NOT NULL DEFAULT 0,
    risk_score INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'validated',
    fraud_reason TEXT NOT NULL DEFAULT '',
    advertiser_cost_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    publisher_share_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '90 days'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_clk_validations_pub ON click_validations (publisher_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_clk_validations_cmp ON click_validations (campaign_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_clk_validations_expires ON click_validations (expires_at)`,

  // 67. revenue_validations (5-state Publisher & Advertiser financial validation escrow ledger)
  `CREATE TABLE IF NOT EXISTS revenue_validations (
    id TEXT PRIMARY KEY,
    validation_id TEXT NULL REFERENCES traffic_validations(id) ON DELETE SET NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    publisher_id TEXT NOT NULL DEFAULT '',
    advertiser_id TEXT NOT NULL DEFAULT '',
    campaign_id TEXT NOT NULL DEFAULT '',
    ad_unit_id TEXT NOT NULL DEFAULT '',
    link_id TEXT NOT NULL DEFAULT '',
    source_type TEXT NOT NULL DEFAULT 'ad_impression',
    gross_advertiser_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    publisher_amount_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    platform_fee_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    risk_score INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending_validation',
    reason TEXT NOT NULL DEFAULT '',
    reviewed_by TEXT NOT NULL DEFAULT '',
    review_note TEXT NOT NULL DEFAULT '',
    released_at TIMESTAMPTZ NULL,
    reversed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_revenue_validations_pub_status ON revenue_validations (publisher_id, status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_revenue_validations_adv_cmp ON revenue_validations (advertiser_id, campaign_id, status, created_at DESC)`,

  // 68. publisher_traffic_quality (Aggregated quality metrics & throttle safeguard state per Publisher)
  `CREATE TABLE IF NOT EXISTS publisher_traffic_quality (
    publisher_id TEXT PRIMARY KEY,
    total_events INTEGER NOT NULL DEFAULT 0,
    valid_events INTEGER NOT NULL DEFAULT 0,
    suspicious_events INTEGER NOT NULL DEFAULT 0,
    invalid_events INTEGER NOT NULL DEFAULT 0,
    valid_impressions INTEGER NOT NULL DEFAULT 0,
    invalid_impressions INTEGER NOT NULL DEFAULT 0,
    valid_clicks INTEGER NOT NULL DEFAULT 0,
    invalid_clicks INTEGER NOT NULL DEFAULT 0,
    quality_score NUMERIC(6, 2) NOT NULL DEFAULT 100,
    avg_risk_score NUMERIC(6, 2) NOT NULL DEFAULT 0,
    pending_revenue_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    validated_revenue_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    rejected_revenue_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    throttled BOOLEAN NOT NULL DEFAULT false,
    throttle_reason TEXT NOT NULL DEFAULT '',
    throttled_until TIMESTAMPTZ NULL,
    last_event_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  // 69. campaign_traffic_quality (Aggregated protection, invalid savings & quality score per Advertiser campaign)
  `CREATE TABLE IF NOT EXISTS campaign_traffic_quality (
    campaign_id TEXT PRIMARY KEY,
    advertiser_id TEXT NOT NULL DEFAULT '',
    total_events INTEGER NOT NULL DEFAULT 0,
    valid_impressions INTEGER NOT NULL DEFAULT 0,
    invalid_impressions INTEGER NOT NULL DEFAULT 0,
    valid_clicks INTEGER NOT NULL DEFAULT 0,
    invalid_clicks INTEGER NOT NULL DEFAULT 0,
    suspicious_events INTEGER NOT NULL DEFAULT 0,
    quality_score NUMERIC(6, 2) NOT NULL DEFAULT 100,
    protected_savings_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    adjusted_refund_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    last_event_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_campaign_tq_adv ON campaign_traffic_quality (advertiser_id, updated_at DESC)`,

  // 70. fraud_investigations (Manual review cases, publisher risk investigations & resolutions)
  `CREATE TABLE IF NOT EXISTS fraud_investigations (
    id TEXT PRIMARY KEY,
    target_type TEXT NOT NULL DEFAULT 'publisher',
    target_id TEXT NOT NULL,
    publisher_id TEXT NOT NULL DEFAULT '',
    campaign_id TEXT NOT NULL DEFAULT '',
    validation_id TEXT NOT NULL DEFAULT '',
    severity TEXT NOT NULL DEFAULT 'medium',
    status TEXT NOT NULL DEFAULT 'open',
    title TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    evidence_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    resolution_action TEXT NOT NULL DEFAULT '',
    resolution_reason TEXT NOT NULL DEFAULT '',
    assigned_admin_id TEXT NOT NULL DEFAULT '',
    resolved_by TEXT NOT NULL DEFAULT '',
    resolved_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_fraud_investigations_status ON fraud_investigations (status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_fraud_investigations_pub ON fraud_investigations (publisher_id, created_at DESC)`,

  // 71. fraud_audit_logs (Immutable log of admin manual decisions, automated throttles & revenue adjustments)
  `CREATE TABLE IF NOT EXISTS fraud_audit_logs (
    id TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL DEFAULT 'system',
    actor_role TEXT NOT NULL DEFAULT 'system',
    action TEXT NOT NULL,
    target_type TEXT NOT NULL DEFAULT 'traffic',
    target_id TEXT NOT NULL DEFAULT '',
    publisher_id TEXT NOT NULL DEFAULT '',
    advertiser_id TEXT NOT NULL DEFAULT '',
    campaign_id TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL DEFAULT '',
    amount_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_fraud_audit_logs_created ON fraud_audit_logs (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_fraud_audit_logs_target ON fraud_audit_logs (target_type, target_id)`,

  // 72. Additive AdSense-style funnel, video metrics & reconciliation columns (safe on live production DBs)
  `ALTER TABLE ad_impressions ADD COLUMN IF NOT EXISTS validation_status TEXT NOT NULL DEFAULT 'validated'`,
  `ALTER TABLE ad_impressions ADD COLUMN IF NOT EXISTS revenue_validation_id TEXT DEFAULT ''`,
  `ALTER TABLE ad_impressions ADD COLUMN IF NOT EXISTS reconciliation_id TEXT DEFAULT ''`,
  `ALTER TABLE ad_impressions ADD COLUMN IF NOT EXISTS reconciliation_batch_id TEXT DEFAULT ''`,
  `ALTER TABLE ad_impressions ADD COLUMN IF NOT EXISTS render_stage TEXT NOT NULL DEFAULT 'viewable_impression'`,
  `ALTER TABLE ad_impressions ADD COLUMN IF NOT EXISTS risk_score INTEGER NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS idx_ad_impressions_pub_valid_created ON ad_impressions (publisher_id, is_valid, created_at DESC)`,

  `ALTER TABLE ad_clicks ADD COLUMN IF NOT EXISTS validation_status TEXT NOT NULL DEFAULT 'validated'`,
  `ALTER TABLE ad_clicks ADD COLUMN IF NOT EXISTS revenue_validation_id TEXT DEFAULT ''`,
  `ALTER TABLE ad_clicks ADD COLUMN IF NOT EXISTS reconciliation_id TEXT DEFAULT ''`,
  `ALTER TABLE ad_clicks ADD COLUMN IF NOT EXISTS reconciliation_batch_id TEXT DEFAULT ''`,
  `ALTER TABLE ad_clicks ADD COLUMN IF NOT EXISTS render_stage TEXT NOT NULL DEFAULT 'click'`,
  `ALTER TABLE ad_clicks ADD COLUMN IF NOT EXISTS risk_score INTEGER NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS idx_ad_clicks_pub_valid_created ON ad_clicks (publisher_id, is_valid, created_at DESC)`,

  `ALTER TABLE ad_units ADD COLUMN IF NOT EXISTS requests_count BIGINT NOT NULL DEFAULT 0`,
  `ALTER TABLE ad_units ADD COLUMN IF NOT EXISTS served_count BIGINT NOT NULL DEFAULT 0`,
  `ALTER TABLE ad_units ADD COLUMN IF NOT EXISTS rendered_count BIGINT NOT NULL DEFAULT 0`,
  `ALTER TABLE ad_units ADD COLUMN IF NOT EXISTS viewable_impressions BIGINT NOT NULL DEFAULT 0`,
  `ALTER TABLE ad_units ADD COLUMN IF NOT EXISTS pageviews_count BIGINT NOT NULL DEFAULT 0`,
  `ALTER TABLE ad_units ADD COLUMN IF NOT EXISTS video_starts BIGINT NOT NULL DEFAULT 0`,
  `ALTER TABLE ad_units ADD COLUMN IF NOT EXISTS video_completions BIGINT NOT NULL DEFAULT 0`,
  `ALTER TABLE ad_units ADD COLUMN IF NOT EXISTS video_skips BIGINT NOT NULL DEFAULT 0`,
  `ALTER TABLE ad_units ADD COLUMN IF NOT EXISTS interstitial_closes BIGINT NOT NULL DEFAULT 0`,
  `ALTER TABLE ad_units ADD COLUMN IF NOT EXISTS native_engagements BIGINT NOT NULL DEFAULT 0`,

  `ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS video_orientation TEXT NOT NULL DEFAULT 'auto'`,
  `ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS video_width INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS video_height INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS video_duration_sec NUMERIC(10, 2) NOT NULL DEFAULT 0`,
  `ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS skip_after_seconds INTEGER NOT NULL DEFAULT 5`,
  `ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS close_after_seconds INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS allow_close_button BOOLEAN NOT NULL DEFAULT true`,

  `ALTER TABLE wallet_ledger ADD COLUMN IF NOT EXISTS reconciliation_id TEXT DEFAULT ''`,
  `ALTER TABLE wallet_ledger ADD COLUMN IF NOT EXISTS revenue_validation_id TEXT DEFAULT ''`,
  `ALTER TABLE wallet_ledger ADD COLUMN IF NOT EXISTS settlement_batch_id TEXT DEFAULT ''`,
  `CREATE INDEX IF NOT EXISTS idx_wallet_ledger_reconciliation ON wallet_ledger (reconciliation_id) WHERE reconciliation_id <> ''`,

  `ALTER TABLE revenue_validations ADD COLUMN IF NOT EXISTS reconciliation_id TEXT DEFAULT ''`,
  `ALTER TABLE revenue_validations ADD COLUMN IF NOT EXISTS settlement_batch_id TEXT DEFAULT ''`,
  `ALTER TABLE revenue_validations ADD COLUMN IF NOT EXISTS hourly_dedup_key TEXT DEFAULT ''`,
  `CREATE INDEX IF NOT EXISTS idx_revenue_validations_reconciliation ON revenue_validations (reconciliation_id) WHERE reconciliation_id <> ''`,
  `CREATE INDEX IF NOT EXISTS idx_revenue_validations_batch ON revenue_validations (settlement_batch_id) WHERE settlement_batch_id <> ''`,

  // 73. ad_pageviews (Pageviews for Page RPM calculation & publisher funnel diagnostics)
  `CREATE TABLE IF NOT EXISTS ad_pageviews (
    id TEXT PRIMARY KEY,
    idempotency_key TEXT NOT NULL UNIQUE,
    publisher_id TEXT NOT NULL DEFAULT '',
    website_id TEXT NOT NULL DEFAULT '',
    website_domain TEXT NOT NULL DEFAULT '',
    ad_unit_id TEXT NOT NULL DEFAULT '',
    page_url TEXT NOT NULL DEFAULT '',
    session_id TEXT NOT NULL DEFAULT '',
    ip_hash TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT 'ID',
    device TEXT NOT NULL DEFAULT 'desktop',
    is_valid BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ad_pageviews_pub_created ON ad_pageviews (publisher_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ad_pageviews_unit_created ON ad_pageviews (ad_unit_id, created_at DESC)`,

  // 74. video_ad_events (Granular YouTube-style interstitial video telemetry)
  `CREATE TABLE IF NOT EXISTS video_ad_events (
    id TEXT PRIMARY KEY,
    idempotency_key TEXT NOT NULL UNIQUE,
    publisher_id TEXT NOT NULL DEFAULT '',
    website_id TEXT NOT NULL DEFAULT '',
    website_domain TEXT NOT NULL DEFAULT '',
    ad_unit_id TEXT NOT NULL DEFAULT '',
    campaign_id TEXT NOT NULL DEFAULT '',
    advertiser_id TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL,
    video_orientation TEXT NOT NULL DEFAULT 'portrait',
    playback_sec NUMERIC(10, 2) NOT NULL DEFAULT 0,
    duration_sec NUMERIC(10, 2) NOT NULL DEFAULT 0,
    muted BOOLEAN NOT NULL DEFAULT false,
    session_id TEXT NOT NULL DEFAULT '',
    ip_hash TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT 'ID',
    device TEXT NOT NULL DEFAULT 'desktop',
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_video_ad_events_cmp_created ON video_ad_events (campaign_id, event_type, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_video_ad_events_pub_created ON video_ad_events (publisher_id, event_type, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_video_ad_events_unit_created ON video_ad_events (ad_unit_id, created_at DESC)`,

  // 75. revenue_settlement_batches (Automated daily settlement & ledger reconciliation runs)
  `CREATE TABLE IF NOT EXISTS revenue_settlement_batches (
    id TEXT PRIMARY KEY,
    batch_date TEXT NOT NULL UNIQUE,
    trigger_source TEXT NOT NULL DEFAULT 'auto',
    actor_id TEXT NOT NULL DEFAULT 'system',
    status TEXT NOT NULL DEFAULT 'completed',
    released_count INTEGER NOT NULL DEFAULT 0,
    released_pub_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    released_adv_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    rejected_count INTEGER NOT NULL DEFAULT 0,
    rejected_pub_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    total_advertiser_spend_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    total_publisher_net_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    total_platform_fee_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    reconciliation_diff_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    reconciliation_status TEXT NOT NULL DEFAULT 'matched',
    summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_message TEXT NOT NULL DEFAULT '',
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rev_batches_created ON revenue_settlement_batches (created_at DESC)`,

  // 76. ad_pipeline_logs (Structured end-to-end Ad Serving -> Anti-Fraud -> Revenue Ledger trace)
  `CREATE TABLE IF NOT EXISTS ad_pipeline_logs (
    id TEXT PRIMARY KEY,
    stage TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ok',
    event_type TEXT NOT NULL DEFAULT '',
    unit_id TEXT NOT NULL DEFAULT '',
    publisher_id TEXT NOT NULL DEFAULT '',
    website_id TEXT NOT NULL DEFAULT '',
    website_domain TEXT NOT NULL DEFAULT '',
    campaign_id TEXT NOT NULL DEFAULT '',
    advertiser_id TEXT NOT NULL DEFAULT '',
    request_id TEXT NOT NULL DEFAULT '',
    idempotency_key TEXT NOT NULL DEFAULT '',
    risk_score INTEGER NOT NULL DEFAULT 0,
    amount_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
    message TEXT NOT NULL DEFAULT '',
    payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ad_pipeline_logs_created ON ad_pipeline_logs (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ad_pipeline_logs_pub ON ad_pipeline_logs (publisher_id, stage, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ad_pipeline_logs_unit ON ad_pipeline_logs (unit_id, created_at DESC)`,

  // 77. postgres_error_logs (Structured Neon PostgreSQL & 42P01 auto-heal diagnostics)
  `CREATE TABLE IF NOT EXISTS postgres_error_logs (
    id TEXT PRIMARY KEY,
    pg_code TEXT NOT NULL DEFAULT '',
    operation TEXT NOT NULL DEFAULT '',
    table_name TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '',
    context_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    auto_healed BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_pg_error_logs_created ON postgres_error_logs (created_at DESC)`,

  // 78. Additive appeal & refund idempotency hardening (preserves all historical rows)
  `ALTER TABLE traffic_appeals ADD COLUMN IF NOT EXISTS fraud_alert_id TEXT DEFAULT ''`,
  `ALTER TABLE traffic_appeals ADD COLUMN IF NOT EXISTS idempotency_key TEXT DEFAULT ''`,
  `CREATE INDEX IF NOT EXISTS idx_traffic_appeals_alert_id ON traffic_appeals (fraud_alert_id) WHERE fraud_alert_id <> ''`,
  `ALTER TABLE wallet_ledger ADD COLUMN IF NOT EXISTS idempotency_key TEXT DEFAULT ''`,

  // 79. Additive Advertiser Center Media Library metadata & orphan retry tracking
  `ALTER TABLE advertiser_video_assets ADD COLUMN IF NOT EXISTS duration_sec DOUBLE PRECISION NOT NULL DEFAULT 0`,
  `ALTER TABLE advertiser_video_assets ADD COLUMN IF NOT EXISTS width INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE advertiser_video_assets ADD COLUMN IF NOT EXISTS height INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE advertiser_video_assets ADD COLUMN IF NOT EXISTS aspect_ratio TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE advertiser_video_assets ADD COLUMN IF NOT EXISTS thumbnail_url TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE advertiser_video_assets ADD COLUMN IF NOT EXISTS asset_kind TEXT NOT NULL DEFAULT 'video'`,
  `ALTER TABLE advertiser_video_assets ADD COLUMN IF NOT EXISTS upload_status TEXT NOT NULL DEFAULT 'completed'`,
  `ALTER TABLE advertiser_video_assets ADD COLUMN IF NOT EXISTS processing_status TEXT NOT NULL DEFAULT 'ready'`,
  `ALTER TABLE advertiser_video_assets ADD COLUMN IF NOT EXISTS storage_provider TEXT NOT NULL DEFAULT 'vercel_blob'`,
  `ALTER TABLE advertiser_video_assets ADD COLUMN IF NOT EXISTS blob_delete_status TEXT NOT NULL DEFAULT 'active'`,
  `ALTER TABLE advertiser_video_assets ADD COLUMN IF NOT EXISTS blob_delete_error TEXT NOT NULL DEFAULT ''`,

  // 80. Advertiser saved audience targeting presets (only ad-server supported attributes)
  `CREATE TABLE IF NOT EXISTS advertiser_audience_presets (
    id TEXT PRIMARY KEY,
    advertiser_uid TEXT NOT NULL,
    name TEXT NOT NULL,
    countries JSONB NOT NULL DEFAULT '[]'::jsonb,
    regions JSONB NOT NULL DEFAULT '[]'::jsonb,
    devices JSONB NOT NULL DEFAULT '[]'::jsonb,
    operating_systems JSONB NOT NULL DEFAULT '[]'::jsonb,
    browsers JSONB NOT NULL DEFAULT '[]'::jsonb,
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_advertiser_audience_presets_uid ON advertiser_audience_presets (advertiser_uid, updated_at DESC)`,

  // 81. Additive Appeal Recovery, Held Funds Reconciliation & Monetization-Source Quality Columns
  `ALTER TABLE publisher_traffic_quality ADD COLUMN IF NOT EXISTS shortlink_score NUMERIC(6, 2) NOT NULL DEFAULT 100`,
  `ALTER TABLE publisher_traffic_quality ADD COLUMN IF NOT EXISTS website_score NUMERIC(6, 2) NOT NULL DEFAULT 100`,
  `ALTER TABLE publisher_traffic_quality ADD COLUMN IF NOT EXISTS combined_score NUMERIC(6, 2) NOT NULL DEFAULT 100`,
  `ALTER TABLE publisher_traffic_quality ADD COLUMN IF NOT EXISTS restored_points INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE publisher_traffic_quality ADD COLUMN IF NOT EXISTS last_score_before NUMERIC(6, 2) NULL`,
  `ALTER TABLE publisher_traffic_quality ADD COLUMN IF NOT EXISTS last_score_after NUMERIC(6, 2) NULL`,
  `ALTER TABLE publisher_traffic_quality ADD COLUMN IF NOT EXISTS last_recovery_reason TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE publisher_traffic_quality ADD COLUMN IF NOT EXISTS last_recovery_admin TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE publisher_traffic_quality ADD COLUMN IF NOT EXISTS last_recovery_at TIMESTAMPTZ NULL`,
  `ALTER TABLE publisher_traffic_quality ADD COLUMN IF NOT EXISTS recovery_history_json JSONB NOT NULL DEFAULT '[]'::jsonb`,

  `ALTER TABLE fraud_alerts ADD COLUMN IF NOT EXISTS monetization_source TEXT NOT NULL DEFAULT 'website'`,
  `ALTER TABLE fraud_alerts ADD COLUMN IF NOT EXISTS revenue_validation_id TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE fraud_alerts ADD COLUMN IF NOT EXISTS held_amount_usd NUMERIC(18, 6) NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS idx_fraud_alerts_rev_id ON fraud_alerts (revenue_validation_id) WHERE revenue_validation_id <> ''`,

  `ALTER TABLE traffic_appeals ADD COLUMN IF NOT EXISTS monetization_source TEXT NOT NULL DEFAULT 'website'`,
  `ALTER TABLE traffic_appeals ADD COLUMN IF NOT EXISTS revenue_validation_id TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE traffic_appeals ADD COLUMN IF NOT EXISTS refunded_usd NUMERIC(18, 6) NOT NULL DEFAULT 0`,
  `ALTER TABLE traffic_appeals ADD COLUMN IF NOT EXISTS score_before NUMERIC(6, 2) NULL`,
  `ALTER TABLE traffic_appeals ADD COLUMN IF NOT EXISTS score_after NUMERIC(6, 2) NULL`,
  `ALTER TABLE traffic_appeals ADD COLUMN IF NOT EXISTS score_delta NUMERIC(6, 2) NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS idx_traffic_appeals_source ON traffic_appeals (user_id, monetization_source, status, created_at DESC)`,
];

export const POSTGRES_SCHEMA_VERSION = '2026_12_19_appeal_recovery_v6';

export function assertAdditiveStatementsOnly(statements: string[]): void {
  const forbidden = /\b(DROP\s+TABLE|DROP\s+COLUMN|DROP\s+DATABASE|DROP\s+SCHEMA|TRUNCATE\s+TABLE|TRUNCATE\s+|DELETE\s+FROM)\b/i;
  for (const stmt of statements) {
    if (forbidden.test(stmt)) {
      throw new Error(`Migration safety guard blocked non-additive statement: ${stmt.slice(0, 120)}`);
    }
  }
}

export async function pgLogPostgresError(params: {
  pgCode?: string;
  operation: string;
  tableName?: string;
  message: string;
  detail?: string;
  context?: Record<string, any>;
  autoHealed?: boolean;
}): Promise<void> {
  const msg = String(params.message || 'unknown postgres error').slice(0, 1000);
  console.error(`[pg-error] op=${params.operation} code=${params.pgCode || 'ERR'} table=${params.tableName || '-'} msg=${msg}`);
  if (!hasDatabaseUrl()) return;
  try {
    await getPool().query(
      `INSERT INTO postgres_error_logs (id, pg_code, operation, table_name, message, detail, context_json, auto_healed, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,NOW())`,
      [
        genId('pgerr'),
        String(params.pgCode || '').slice(0, 32),
        String(params.operation || 'unknown').slice(0, 120),
        String(params.tableName || '').slice(0, 120),
        msg,
        String(params.detail || '').slice(0, 1000),
        JSON.stringify(params.context || {}),
        Boolean(params.autoHealed),
      ]
    );
  } catch {
    // Ignore logging recursion if DB or error table is unavailable
  }
}

export async function runPostgresMigrations(targetPool?: Pool): Promise<void> {
  const activePool = targetPool || getPool();
  if (!targetPool && !hasDatabaseUrl()) {
    throw new Error('DATABASE_URL tidak ditemukan. Tidak dapat menjalankan migrasi PostgreSQL.');
  }

  // Strictly block any accidental DROP / TRUNCATE / DELETE inside schema migrations
  assertAdditiveStatementsOnly(MIGRATION_STATEMENTS);

  // Fast-path: ONLY skip DDL when ALL expected tables (including revenue_validations) AND current schema version match
  try {
    const fastCheck = await activePool.query<{ table_cnt: number; schema_ver: string | null }>(
      `SELECT
         (SELECT COUNT(*)::int FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name = ANY($1::text[])) AS table_cnt,
         (SELECT value->>'version' FROM platform_state_kv WHERE key = 'pg_schema_version' LIMIT 1) AS schema_ver`,
      [[...EXPECTED_SHORTLINKU_TABLES]]
    );
    const row = fastCheck.rows[0];
    if (
      Number(row?.table_cnt || 0) >= EXPECTED_SHORTLINKU_TABLES.length &&
      String(row?.schema_ver || '') === POSTGRES_SCHEMA_VERSION
    ) {
      if (!targetPool) schemaInitialized = true;
      return;
    }
  } catch (fastErr: any) {
    if (!targetPool && isPostgresAuthFailure(fastErr)) {
      recordPostgresAuthFailure(fastErr);
      throw fastErr;
    }
    // Missing table(s) or platform_state_kv — proceed with full idempotent additive migration
  }

  const MIGRATION_LOCK_KEY = 8842101;
  let client: PoolClient;
  try {
    client = await activePool.connect();
  } catch (err: any) {
    if (!targetPool && isPostgresAuthFailure(err)) {
      recordPostgresAuthFailure(err);
    }
    throw err;
  }
  let lockAcquired = false;
  try {
    try {
      await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
      lockAcquired = true;
    } catch {
      // Proceed even if advisory locks are restricted
    }
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        try {
          await client.query(MIGRATION_STATEMENTS.join(';\n'));
        } catch {
          for (const stmt of MIGRATION_STATEMENTS) {
            await client.query(stmt);
          }
        }
        break;
      } catch (err: any) {
        const code = String(err?.code || '');
        if ((code === '40P01' || code === '40001') && attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, 100 * attempt));
          continue;
        }
        throw err;
      }
    }

    // Safely enforce partial unique indexes when legacy data has no duplicates
    try {
      const dupUsernameRes = await client.query<{ cnt: number }>(`
        SELECT COUNT(*)::int AS cnt FROM (
          SELECT LOWER(username)
          FROM users
          WHERE COALESCE(username, '') <> ''
            AND COALESCE(account_status, 'active') <> 'deleted'
            AND COALESCE(deletion_status, 'none') <> 'deleted'
          GROUP BY LOWER(username)
          HAVING COUNT(*) > 1
        ) d
      `);
      if (Number(dupUsernameRes.rows[0]?.cnt || 0) === 0) {
        await client.query(`
          CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_unique_lower
          ON users (LOWER(username))
          WHERE COALESCE(username, '') <> ''
            AND COALESCE(account_status, 'active') <> 'deleted'
            AND COALESCE(deletion_status, 'none') <> 'deleted'
        `);
      } else {
        console.warn('[pg] Skipping unique username index creation due to legacy duplicate usernames.');
      }

      const dupOauthRes = await client.query<{ cnt: number }>(`
        SELECT COUNT(*)::int AS cnt FROM (
          SELECT oauth_provider, oauth_subject_id
          FROM users
          WHERE COALESCE(oauth_provider, '') <> ''
            AND COALESCE(oauth_subject_id, '') <> ''
            AND COALESCE(account_status, 'active') <> 'deleted'
            AND COALESCE(deletion_status, 'none') <> 'deleted'
          GROUP BY oauth_provider, oauth_subject_id
          HAVING COUNT(*) > 1
        ) d
      `);
      if (Number(dupOauthRes.rows[0]?.cnt || 0) === 0) {
        await client.query(`
          CREATE UNIQUE INDEX IF NOT EXISTS idx_users_oauth_subject_unique
          ON users (oauth_provider, oauth_subject_id)
          WHERE COALESCE(oauth_provider, '') <> ''
            AND COALESCE(oauth_subject_id, '') <> ''
            AND COALESCE(account_status, 'active') <> 'deleted'
            AND COALESCE(deletion_status, 'none') <> 'deleted'
        `);
      } else {
        console.warn('[pg] Skipping unique oauth_subject_id index creation due to legacy duplicates.');
      }
    } catch (idxErr: any) {
      console.warn('[pg] Non-fatal partial unique index check warning:', idxErr?.message || idxErr);
    }

    // Safely backfill any historical revenue_validations rows missing a parent traffic_validations link
    try {
      await pgBackfillMissingRevenueValidationParents(client);
    } catch (bkfErr: any) {
      console.warn('[pg] Non-fatal revenue_validations parent backfill warning:', bkfErr?.message || bkfErr);
    }

    // Safely add partial unique indexes for appeal deduplication & double-refund prevention
    try {
      const dupAppeals = await client.query<{ cnt: number }>(`
        SELECT COUNT(*)::int AS cnt FROM (
          SELECT fraud_alert_id FROM traffic_appeals
          WHERE COALESCE(fraud_alert_id, '') <> '' AND status IN ('pending', 'approved')
          GROUP BY fraud_alert_id HAVING COUNT(*) > 1
        ) d
      `);
      if (Number(dupAppeals.rows[0]?.cnt || 0) === 0) {
        await client.query(`
          CREATE UNIQUE INDEX IF NOT EXISTS idx_traffic_appeals_active_alert
          ON traffic_appeals (fraud_alert_id)
          WHERE COALESCE(fraud_alert_id, '') <> '' AND status IN ('pending', 'approved')
        `);
      }

      const dupLedgerIdem = await client.query<{ cnt: number }>(`
        SELECT COUNT(*)::int AS cnt FROM (
          SELECT idempotency_key FROM wallet_ledger
          WHERE COALESCE(idempotency_key, '') <> ''
          GROUP BY idempotency_key HAVING COUNT(*) > 1
        ) d
      `);
      if (Number(dupLedgerIdem.rows[0]?.cnt || 0) === 0) {
        await client.query(`
          CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_ledger_idempotency_key
          ON wallet_ledger (idempotency_key)
          WHERE COALESCE(idempotency_key, '') <> ''
        `);
      }
    } catch (aplIdxErr: any) {
      console.warn('[pg] Non-fatal appeal/ledger unique index warning:', aplIdxErr?.message || aplIdxErr);
    }

    try {
      await client.query(
        `INSERT INTO platform_state_kv (key, value, updated_at)
         VALUES ('pg_schema_version', jsonb_build_object('version', $1::text, 'updatedAt', NOW()::text), NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
        [POSTGRES_SCHEMA_VERSION]
      );
    } catch {
      // Non-fatal if KV marker write fails
    }

    if (!targetPool) schemaInitialized = true;
    console.log(`[pg] Safe idempotent migrations verified (${EXPECTED_SHORTLINKU_TABLES.length} tables, version=${POSTGRES_SCHEMA_VERSION}).`);
  } finally {
    if (lockAcquired) {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => {});
    }
    client.release();
  }
}

export function isSchemaReady(): boolean {
  return schemaInitialized;
}

let inFlightSchemaReadyPromise: Promise<void> | null = null;
export async function ensurePostgresSchemaReady(opts?: { forceCheck?: boolean }): Promise<boolean> {
  if (!hasDatabaseUrl()) return false;
  if (schemaInitialized && !opts?.forceCheck) return true;
  if (opts?.forceCheck) {
    schemaInitialized = false;
  }

  // Verify ALL expected tables (including revenue_validations) AND current schema version exist before marking ready
  try {
    const res = await query<{ table_cnt: number; schema_ver: string | null }>(
      `SELECT
         (SELECT COUNT(*)::int FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name = ANY($1::text[])) AS table_cnt,
         (SELECT value->>'version' FROM platform_state_kv WHERE key = 'pg_schema_version' LIMIT 1) AS schema_ver`,
      [[...EXPECTED_SHORTLINKU_TABLES]]
    );
    const row = res.rows[0];
    if (
      Number(row?.table_cnt || 0) >= EXPECTED_SHORTLINKU_TABLES.length &&
      String(row?.schema_ver || '') === POSTGRES_SCHEMA_VERSION
    ) {
      schemaInitialized = true;
      return true;
    }
    console.warn(
      `[pg] Schema drift detected (tables=${Number(row?.table_cnt || 0)}/${EXPECTED_SHORTLINKU_TABLES.length}, version=${row?.schema_ver || 'none'} -> ${POSTGRES_SCHEMA_VERSION}). Running safe additive migrations...`
    );
  } catch {
    // Missing platform_state_kv or missing tables — proceed to additive migrations
  }

  const disableAutoMigration =
    String(process.env.DISABLE_AUTO_SCHEMA_MIGRATION || 'false').trim().toLowerCase() === 'true';
  if (disableAutoMigration) {
    return false;
  }

  if (!inFlightSchemaReadyPromise) {
    inFlightSchemaReadyPromise = runPostgresMigrations().finally(() => {
      inFlightSchemaReadyPromise = null;
    });
  }
  try {
    await inFlightSchemaReadyPromise;
  } catch (err: any) {
    if (isPostgresAuthFailure(err)) {
      recordPostgresAuthFailure(err);
      if (isNonVercelPreviewWithFailedAuth()) {
        return false;
      }
    }
    void pgLogPostgresError({
      pgCode: String(err?.code || ''),
      operation: 'ensurePostgresSchemaReady',
      message: err?.message || String(err),
      detail: err?.detail || '',
      autoHealed: false,
    });
    throw err;
  }
  return schemaInitialized;
}

export async function runWithSchemaAutoHeal<T>(operation: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err: any) {
    if (String(err?.code || '') === '42P01') {
      console.warn(`[pg] Caught 42P01 during "${operation}". Triggering additive schema auto-heal...`);
      await ensurePostgresSchemaReady({ forceCheck: true });
      const res = await fn();
      void pgLogPostgresError({
        pgCode: '42P01',
        operation,
        message: err?.message || 'undefined_table auto-healed',
        detail: err?.detail || '',
        autoHealed: true,
      });
      return res;
    }
    throw err;
  }
}

export async function getUsersSyncSchemaStatus(): Promise<{
  ok: boolean;
  missingColumns: string[];
  indexes: string[];
}> {
  if (!hasDatabaseUrl()) {
    return { ok: false, missingColumns: ['DATABASE_URL'], indexes: [] };
  }
  const requiredCols = [
    'uid',
    'username',
    'email',
    'full_name',
    'role',
    'status',
    'account_status',
    'email_verified',
    'email_verified_at',
    'profile_completed',
    'profile_completed_at',
    'auth_provider',
    'oauth_provider',
    'oauth_subject_id',
    'extra_data',
  ];
  const [colRes, idxRes] = await Promise.all([
    query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users'`
    ),
    query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'users' ORDER BY indexname ASC`
    ),
  ]);
  const colSet = new Set(colRes.rows.map((r) => String(r.column_name)));
  const missingColumns = requiredCols.filter((c) => !colSet.has(c));
  const indexes = idxRes.rows.map((r) => String(r.indexname));
  return {
    ok: missingColumns.length === 0,
    missingColumns,
    indexes,
  };
}

// --- Entity Row Mappers (SQL <-> App Objects) ---
function mergeExtra(row: QueryResultRow, mapped: Record<string, any>): Record<string, any> {
  const extra = row?.extra_data && typeof row.extra_data === 'object' ? row.extra_data : {};
  const merged = { ...extra, ...mapped };
  for (const k of Object.keys(merged)) {
    if (merged[k] === undefined) delete merged[k];
  }
  return merged;
}

export function mapUserRow(row: QueryResultRow): Record<string, any> {
  const extra = row?.extra_data && typeof row.extra_data === 'object' ? row.extra_data : {};
  const fbVerified = Boolean(row.email_verified || extra.emailVerified);
  const smtpVerified = Boolean(extra.smtpEmailVerified);
  const legacyTimestampOnlyVerified = Boolean(
    row.email_verified_at && !fbVerified && !smtpVerified
  );
  const verifiedAt = row.email_verified_at
    ? new Date(row.email_verified_at).toISOString()
    : extra.emailVerifiedAt
    ? String(extra.emailVerifiedAt)
    : undefined;
  return mergeExtra(row, {
    uid: String(row.uid),
    username: String(row.username || ''),
    email: String(row.email || ''),
    fullName: String(row.full_name || ''),
    role: String(row.role || 'publisher'),
    ...(row.admin_sub_role ? { adminSubRole: String(row.admin_sub_role) } : {}),
    ...(row.active_workspace ? { activeWorkspace: String(row.active_workspace) } : {}),
    status: String(row.status || 'active'),
    availableBalance: toNum(row.available_balance, 0),
    pendingBalance: toNum(row.pending_balance, 0),
    escrowBalance: toNum(row.escrow_balance, 0),
    totalPaid: toNum(row.total_paid, 0),
    totalEarnings: toNum(row.total_earnings, 0),
    advertiserBalance: toNum(row.advertiser_balance, 0),
    promoCreditBalance: toNum(row.promo_credit_balance, 0),
    referralCode: String(row.referral_code || ''),
    ...(row.referred_by ? { referredBy: String(row.referred_by) } : {}),
    country: String(row.country || 'Indonesia'),
    phone: String(row.phone || ''),
    avatarUrl: String(row.avatar_url || ''),
    ...(row.avatar_data_url ? { avatarDataUrl: String(row.avatar_data_url) } : {}),
    customCpmOverride: toNum(row.custom_cpm_override, 0),
    identityVerified: Boolean(row.identity_verified),
    identityVerificationStatus: String(row.identity_verification_status || 'unverified'),
    ...(row.identity_verified_at ? { identityVerifiedAt: new Date(row.identity_verified_at).toISOString() } : {}),
    ...(row.identity_verification_id ? { identityVerificationId: String(row.identity_verification_id) } : {}),
    ...(row.identity_reviewed_by_type ? { identityReviewedByType: String(row.identity_reviewed_by_type) } : {}),
    ...(row.identity_rejection_reason ? { identityRejectionReason: String(row.identity_rejection_reason) } : {}),
    emailVerified: fbVerified || legacyTimestampOnlyVerified,
    smtpEmailVerified: smtpVerified,
    ...(verifiedAt ? { emailVerifiedAt: verifiedAt } : {}),
    deletionStatus: String(
      row.account_status === 'deleted' || row.deletion_status === 'deleted'
        ? 'deleted'
        : row.account_status === 'deletion_pending' || row.deletion_status === 'pending_deletion'
        ? 'pending_deletion'
        : 'none'
    ),
    accountStatus: String(
      row.account_status ||
        (row.deletion_status === 'deleted'
          ? 'deleted'
          : row.deletion_status === 'pending_deletion'
          ? 'deletion_pending'
          : 'active')
    ),
    ...(row.deletion_requested_at ? { deletionRequestedAt: new Date(row.deletion_requested_at).toISOString() } : {}),
    ...(row.deletion_scheduled_at
      ? {
          deletionScheduledAt: new Date(row.deletion_scheduled_at).toISOString(),
          scheduledDeletionAt: new Date(row.deletion_scheduled_at).toISOString(),
          scheduledDeletionMs: new Date(row.deletion_scheduled_at).getTime(),
        }
      : {}),
    ...(row.deactivated_at ? { deactivatedAt: new Date(row.deactivated_at).toISOString() } : {}),
    ...(row.reactivated_at ? { reactivatedAt: new Date(row.reactivated_at).toISOString() } : {}),
    ...(row.deletion_cancelled_at ? { deletionCancelledAt: new Date(row.deletion_cancelled_at).toISOString() } : {}),
    ...(row.deleted_at ? { deletedAt: new Date(row.deleted_at).toISOString() } : {}),
    violationCount: toInt(row.violation_count, 0),
    suspendDays: toInt(row.suspend_days, 0),
    suspendedUntilMs: Number(row.suspended_until_ms || 0),
    banType: String(row.ban_type || ''),
    moderationReason: String(row.moderation_reason || ''),
    sessionEpoch: toInt(row.session_epoch, 1),
    lowBalanceThreshold: toNum(row.low_balance_threshold, 10),
    lowBalanceAlertEnabled: Boolean(row.low_balance_alert_enabled),
    ...(row.premium_plan_id ? { premiumPlanId: String(row.premium_plan_id) } : {}),
    ...(row.premium_expires_at ? { premiumExpiresAt: new Date(row.premium_expires_at).toISOString() } : {}),
    profileCompleted: Boolean(
      row.profile_completed ||
        extra.profileCompleted ||
        String(row.role || '') === 'super_admin' ||
        String(row.role || '') === 'admin'
    ),
    ...(row.profile_completed_at
      ? { profileCompletedAt: new Date(row.profile_completed_at).toISOString() }
      : extra.profileCompletedAt
      ? { profileCompletedAt: String(extra.profileCompletedAt) }
      : {}),
    ...(row.auth_provider || extra.authProvider
      ? { authProvider: String(row.auth_provider || extra.authProvider) }
      : {}),
    ...(row.oauth_provider || extra.oauthProvider
      ? { oauthProvider: String(row.oauth_provider || extra.oauthProvider) }
      : {}),
    ...(row.oauth_subject_id || extra.oauthSubjectId
      ? { oauthSubjectId: String(row.oauth_subject_id || extra.oauthSubjectId) }
      : {}),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  });
}

export function mapShortLinkRow(row: QueryResultRow): Record<string, any> {
  return mergeExtra(row, {
    id: String(row.id),
    userId: String(row.user_id),
    slug: String(row.slug),
    originalUrl: String(row.original_url),
    title: String(row.title || ''),
    redirectMode: String(row.redirect_mode || 'monetized'),
    status: String(row.status || 'active'),
    securityStatus: String(row.security_status || 'safe'),
    hasPassword: Boolean(row.has_password),
    ...(row.password_hash ? { passwordHash: String(row.password_hash) } : {}),
    totalClicks: toInt(row.total_clicks, 0),
    validClicks: toInt(row.valid_clicks, 0),
    uniqueVisitors: toInt(row.unique_visitors, 0),
    earnings: toNum(row.earnings, 0),
    ...(row.expires_at ? { expiresAt: new Date(row.expires_at).toISOString() } : {}),
    ...(row.country_rules ? { countryRules: String(row.country_rules) } : {}),
    ...(row.device_rules ? { deviceRules: String(row.device_rules) } : {}),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  });
}

export function mapDirectLinkRow(row: QueryResultRow): Record<string, any> {
  return mergeExtra(row, {
    id: String(row.id),
    userId: String(row.user_id),
    code: String(row.code),
    ...(row.website_id ? { websiteId: String(row.website_id) } : {}),
    websiteName: String(row.website_name || ''),
    destinationUrl: String(row.destination_url),
    mode: String(row.mode || 'monetized'),
    status: String(row.status || 'active'),
    totalClicks: toInt(row.total_clicks, 0),
    validClicks: toInt(row.valid_clicks, 0),
    earnings: toNum(row.earnings, 0),
    ...(row.expires_at ? { expiresAt: new Date(row.expires_at).toISOString() } : {}),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  });
}

export function mapClickRow(row: QueryResultRow): Record<string, any> {
  return mergeExtra(row, {
    id: String(row.id),
    linkId: String(row.link_id),
    linkType: String(row.link_type || 'short'),
    ownerId: String(row.owner_id),
    ipHash: String(row.ip_hash || ''),
    country: String(row.country || 'ID'),
    device: String(row.device || 'desktop'),
    browser: String(row.browser || 'Other'),
    os: String(row.os || 'Other'),
    referrer: String(row.referrer || 'Direct'),
    isValid: Boolean(row.is_valid),
    isBot: Boolean(row.is_bot),
    fraudReason: String(row.fraud_reason || ''),
    cpmRate: toNum(row.cpm_rate, 0),
    earnedAmount: toNum(row.earned_amount, 0),
    credited: Boolean(row.credited),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
  });
}

export function mapWebsiteRow(row: QueryResultRow): Record<string, any> {
  return mergeExtra(row, {
    id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name || ''),
    domain: String(row.domain),
    url: String(row.url),
    category: String(row.category || ''),
    verificationMethod: String(row.verification_method || 'meta'),
    verificationToken: String(row.verification_token || ''),
    verificationStatus: String(row.verification_status || 'pending'),
    rejectionReason: String(row.rejection_reason || ''),
    trackingEnabled: Boolean(row.tracking_enabled),
    ...(row.webhook_url ? { webhookUrl: String(row.webhook_url) } : {}),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  });
}

export function mapAdUnitRow(row: QueryResultRow): Record<string, any> {
  return mergeExtra(row, {
    id: String(row.id),
    userId: String(row.user_id),
    websiteId: String(row.website_id || ''),
    websiteName: String(row.website_name || ''),
    websiteDomain: String(row.website_domain || ''),
    name: String(row.name || ''),
    format: String(row.format || 'display_banner'),
    size: String(row.size || 'responsive'),
    category: String(row.category || ''),
    status: String(row.status || 'active'),
    approvalStatus: String(row.approval_status || (row.extra_data?.approvalStatus ?? 'approved')),
    embedToken: String(row.embed_token || ''),
    codeVersion: toInt(row.code_version, 1),
    impressions: toInt(row.impressions, 0),
    validImpressions: toInt(row.valid_impressions, 0),
    invalidImpressions: toInt(row.invalid_impressions, 0),
    clicks: toInt(row.clicks, 0),
    validClicks: toInt(row.valid_clicks, 0),
    invalidClicks: toInt(row.invalid_clicks, 0),
    requestsCount: toInt(row.requests_count, 0),
    servedCount: toInt(row.served_count, 0),
    renderedCount: toInt(row.rendered_count, 0),
    viewableImpressions: toInt(row.viewable_impressions, 0),
    pageviewsCount: toInt(row.pageviews_count, 0),
    videoStarts: toInt(row.video_starts, 0),
    videoCompletions: toInt(row.video_completions, 0),
    videoSkips: toInt(row.video_skips, 0),
    interstitialCloses: toInt(row.interstitial_closes, 0),
    nativeEngagements: toInt(row.native_engagements, 0),
    fillRatePct: toNum(row.fill_rate_pct, 100),
    earningsUsd: toNum(row.earnings_usd, 0),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  });
}

export function mapCampaignRow(row: QueryResultRow): Record<string, any> {
  const extra = row?.extra_data && typeof row.extra_data === 'object' ? row.extra_data : {};
  const cpcCandidates = [
    row.cpc_last_updated_at,
    row.cpc_updated_at,
    row.bid_updated_at,
    row.last_bid_change_at,
    extra.cpcLastUpdatedAt,
    extra.bidUpdatedAt,
    extra.lastBidChangeAt,
  ]
    .map((raw) => toTimestampOrNull(raw))
    .filter((iso): iso is string => Boolean(iso))
    .sort((a, b) => Date.parse(b) - Date.parse(a));
  const resolvedCpcIso: string | undefined = cpcCandidates[0];

  const mapped = mergeExtra(row, {
    id: String(row.id),
    advertiserId: String(row.advertiser_id),
    name: String(row.name || ''),
    campaignObjective: String(row.campaign_objective || 'traffic'),
    adType: String(row.ad_type || 'banner'),
    bannerSize: String(row.banner_size || 'responsive'),
    pricingModel: String(row.pricing_model || 'cpm'),
    title: String(row.title || ''),
    description: String(row.description || ''),
    callToAction: String(row.call_to_action || ''),
    destinationUrl: String(row.destination_url || ''),
    imageUrl: String(row.image_url || ''),
    videoUrl: String(row.video_url || ''),
    videoOrientation: String(row.video_orientation || extra.videoOrientation || 'auto'),
    videoWidth: toInt(row.video_width ?? extra.videoWidth, 0),
    videoHeight: toInt(row.video_height ?? extra.videoHeight, 0),
    videoDurationSec: toNum(row.video_duration_sec ?? extra.videoDurationSec, 0),
    skipAfterSeconds: toInt(row.skip_after_seconds ?? extra.skipAfterSeconds, 5),
    closeAfterSeconds: toInt(row.close_after_seconds ?? extra.closeAfterSeconds, 0),
    allowCloseButton: row.allow_close_button !== undefined ? Boolean(row.allow_close_button) : (extra.allowCloseButton !== false),
    status: String(row.status || 'pending_review'),
    rejectionReason: String(row.rejection_reason || ''),
    bidRate: toNum(row.bid_rate, 1),
    ...(row.max_bid_cap !== null && row.max_bid_cap !== undefined ? { maxBidCap: toNum(row.max_bid_cap) } : {}),
    dailyBudget: toNum(row.daily_budget, 0),
    totalBudget: toNum(row.total_budget, 0),
    spentBudget: toNum(row.spent_budget, 0),
    impressions: toInt(row.impressions, 0),
    validClicks: toInt(row.valid_clicks, 0),
    invalidImpressions: toInt(row.invalid_impressions, 0),
    invalidClicks: toInt(row.invalid_clicks, 0),
    conversions: toInt(row.conversions, 0),
    priorityWeight: toNum(row.priority_weight, 1),
    qualityScore: toNum(row.quality_score, 80),
    geoTargetingMode: String(row.geo_targeting_mode || 'all'),
    geoTargetCountries: Array.isArray(row.geo_target_countries) ? row.geo_target_countries : [],
    ...(row.start_date ? { startDate: String(row.start_date) } : {}),
    ...(row.end_date ? { endDate: String(row.end_date) } : {}),
    ...(resolvedCpcIso ? { cpcLastUpdatedAt: resolvedCpcIso } : {}),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  });
  if (row.max_bid_cap === null && 'maxBidCap' in mapped) {
    delete mapped.maxBidCap;
  }
  return mapped;
}

export function mapWithdrawalRow(row: QueryResultRow): Record<string, any> {
  return mergeExtra(row, {
    id: String(row.id),
    userId: String(row.user_id),
    amount: toNum(row.amount, 0),
    amountIdr: toNum(row.amount_idr, 0),
    method: String(row.method || ''),
    accountName: String(row.account_name || ''),
    accountNumber: String(row.account_number || ''),
    status: String(row.status || 'pending'),
    balanceReturned: Boolean(row.balance_returned),
    receiptUrl: String(row.receipt_url || ''),
    adminNote: String(row.admin_note || ''),
    processedBy: String(row.processed_by || ''),
    ...(row.kyc_verification_id ? { kycVerificationId: String(row.kyc_verification_id) } : {}),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  });
}

export function mapTopupRow(row: QueryResultRow): Record<string, any> {
  return mergeExtra(row, {
    id: String(row.id),
    userId: String(row.user_id),
    amountIdr: toNum(row.amount_idr, 0),
    amountUsd: toNum(row.amount_usd, 0),
    method: String(row.method || 'bank_transfer'),
    channel: String(row.channel || ''),
    paymentCode: String(row.payment_code || ''),
    referenceCode: String(row.reference_code || ''),
    status: String(row.status || 'pending'),
    adminNote: String(row.admin_note || ''),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  });
}

export function mapLedgerRow(row: QueryResultRow): Record<string, any> {
  return mergeExtra(row, {
    id: String(row.id),
    userId: String(row.user_id),
    roleContext: String(row.role_context || 'publisher'),
    type: String(row.type),
    amountUsd: toNum(row.amount_usd, 0),
    platformFeeUsd: toNum(row.platform_fee_usd, 0),
    balanceAfterUsd: toNum(row.balance_after_usd, 0),
    referenceId: String(row.reference_id || ''),
    description: String(row.description || ''),
    status: String(row.status || 'completed'),
    ...(row.reconciliation_id ? { reconciliationId: String(row.reconciliation_id) } : {}),
    ...(row.revenue_validation_id ? { revenueValidationId: String(row.revenue_validation_id) } : {}),
    ...(row.settlement_batch_id ? { settlementBatchId: String(row.settlement_batch_id) } : {}),
    ...(row.idempotency_key ? { idempotencyKey: String(row.idempotency_key) } : {}),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
  });
}

export function mapKycRow(row: QueryResultRow): Record<string, any> {
  return mergeExtra(row, {
    id: String(row.id),
    userId: String(row.user_id),
    username: String(row.username || ''),
    email: String(row.email || ''),
    nik: String(row.nik || ''),
    fullName: String(row.full_name || ''),
    birthDate: String(row.birth_date || ''),
    address: String(row.address || ''),
    ktpImageUrl: String(row.ktp_image_url || ''),
    selfieImageUrl: String(row.selfie_image_url || ''),
    status: String(row.status || 'pending'),
    reviewedByType: String(row.reviewed_by_type || 'system'),
    reviewedById: String(row.reviewed_by_id || ''),
    reviewNote: String(row.review_note || ''),
    ...(row.system_score !== null && row.system_score !== undefined ? { systemScore: toNum(row.system_score) } : {}),
    systemDetectedSummary: String(row.system_detected_summary || ''),
    faceMatched: Boolean(row.face_matched),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  });
}

export function mapNotificationRow(row: QueryResultRow): Record<string, any> {
  return mergeExtra(row, {
    id: String(row.id),
    userId: String(row.user_id || 'all'),
    type: String(row.type || 'system'),
    title: String(row.title || ''),
    message: String(row.message || ''),
    roleContext: String(row.role_context || 'both'),
    category: String(row.category || 'system'),
    targetTab: String(row.target_tab || ''),
    relatedId: String(row.related_id || ''),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
  });
}

export function mapPublisherEventRow(row: QueryResultRow): Record<string, any> {
  const rankPrizesRaw = Array.isArray(row.rank_prizes) ? row.rank_prizes : [];
  const targetUidsRaw = Array.isArray(row.target_uids) ? row.target_uids : [];
  return mergeExtra(row, {
    id: String(row.id),
    title: String(row.title || ''),
    description: String(row.description || ''),
    bannerUrl: String(row.banner_url || ''),
    eventType: String(row.event_type || 'general'),
    rewardSummary: String(row.reward_summary || ''),
    cpmBoosterValue: String(row.cpm_booster_value || ''),
    cpmBoosterRules: String(row.cpm_booster_rules || ''),
    rankPrizes: rankPrizesRaw,
    startAt: row.start_at ? new Date(row.start_at).toISOString() : new Date().toISOString(),
    endAt: row.end_at ? new Date(row.end_at).toISOString() : new Date().toISOString(),
    status: String(row.status || 'draft'),
    targetType: String(row.target_type || 'all'),
    targetUids: targetUidsRaw.map((u: any) => String(u)).filter(Boolean),
    terms: String(row.terms || ''),
    additionalInfo: String(row.additional_info || ''),
    notificationSent: Boolean(row.notification_sent),
    notificationId: String(row.notification_id || ''),
    ...(row.notification_sent_at ? { notificationSentAt: new Date(row.notification_sent_at).toISOString() } : {}),
    createdBy: String(row.created_by || 'admin'),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  });
}

export function mapAuditLogRow(row: QueryResultRow): Record<string, any> {
  return mergeExtra(row, {
    id: String(row.id),
    actorId: String(row.actor_id || 'admin'),
    actorRole: String(row.actor_role || 'admin'),
    action: String(row.action || ''),
    targetType: String(row.target_type || ''),
    targetId: String(row.target_id || ''),
    details: String(row.details || ''),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
  });
}

// --- Upsert Helpers (Accept optional PoolClient for transactions) ---
type SqlRunner = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount: number | null }> };

function extractExtra(obj: Record<string, any>, excludedKeys: string[]): Record<string, any> {
  const skip = new Set(excludedKeys);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (!skip.has(k) && v !== undefined) out[k] = v;
  }
  return out;
}

export async function pgUpsertUser(u: Record<string, any>, runner?: SqlRunner): Promise<void> {
  if (!u?.uid) return;
  if (!runner && !hasDatabaseUrl()) return;
  const sqlRunner = runner || getPool();
  const uid = String(u.uid);
  const createdAt = toTimestampOrNull(u.createdAt) || new Date().toISOString();
  const updatedAt = toTimestampOrNull(u.updatedAt) || new Date().toISOString();
  const fbVerified = Boolean(u.emailVerified);
  const smtpVerified = Boolean(u.smtpEmailVerified);
  const anyVerified = Boolean(fbVerified || smtpVerified || u.emailVerifiedAt);
  const emailVerifiedAt = anyVerified
    ? toTimestampOrNull(u.emailVerifiedAt) || updatedAt
    : null;
  const normalizedUser = {
    ...u,
    emailVerified: fbVerified,
    smtpEmailVerified: smtpVerified,
    ...(emailVerifiedAt ? { emailVerifiedAt } : {}),
  };
  const extra = extractExtra(normalizedUser, [
    'uid', 'username', 'email', 'fullName', 'role', 'adminSubRole', 'activeWorkspace', 'status',
    'accountStatus', 'availableBalance', 'pendingBalance', 'totalPaid', 'totalEarnings', 'advertiserBalance',
    'promoCreditBalance', 'referralCode', 'referredBy', 'country', 'phone', 'avatarUrl', 'avatarDataUrl',
    'customCpmOverride', 'identityVerified', 'identityVerificationStatus', 'identityVerifiedAt',
    'identityVerificationId', 'identityReviewedByType', 'identityRejectionReason', 'emailVerified',
    'emailVerifiedAt', 'deletionStatus', 'deletionRequestedAt', 'deletionScheduledAt', 'scheduledDeletionAt',
    'deactivatedAt', 'reactivatedAt', 'deletionCancelledAt', 'deletedAt',
    'violationCount', 'suspendDays', 'suspendedUntilMs', 'banType',
    'moderationReason', 'sessionEpoch', 'lowBalanceThreshold', 'lowBalanceAlertEnabled',
    'premiumPlanId', 'premiumExpiresAt', 'profileCompleted', 'profileCompletedAt', 'authProvider',
    'oauthProvider', 'oauthSubjectId',
    'createdAt', 'updatedAt',
  ]);
  const profileCompleted = Boolean(
    u.profileCompleted ||
      String(u.role || '') === 'super_admin' ||
      String(u.role || '') === 'admin'
  );
  const profileCompletedAt = profileCompleted
    ? toTimestampOrNull(u.profileCompletedAt) || updatedAt
    : null;
  const authProvider = String(u.authProvider || '').trim().slice(0, 32);
  const oauthProvider = String(u.oauthProvider || '').trim().slice(0, 32);
  const oauthSubjectId = String(u.oauthSubjectId || '').trim().slice(0, 128);
  if (smtpVerified) {
    extra.smtpEmailVerified = true;
  } else {
    delete extra.smtpEmailVerified;
  }
  if (emailVerifiedAt) {
    extra.emailVerifiedAt = emailVerifiedAt;
  } else {
    delete extra.emailVerifiedAt;
  }
  const deletionStatus = String(u.deletionStatus || 'none');
  const accountStatus = String(
    u.accountStatus ||
      (deletionStatus === 'deleted'
        ? 'deleted'
        : deletionStatus === 'pending_deletion'
          ? 'deletion_pending'
          : 'active')
  );
  const deletionRequestedAt = toTimestampOrNull(u.deletionRequestedAt);
  const deletionScheduledAt = toTimestampOrNull(u.deletionScheduledAt || u.scheduledDeletionAt);
  const deactivatedAt = toTimestampOrNull(u.deactivatedAt);
  const reactivatedAt = toTimestampOrNull(u.reactivatedAt);
  const deletionCancelledAt = toTimestampOrNull(u.deletionCancelledAt);
  const deletedAt = toTimestampOrNull(u.deletedAt);

  await sqlRunner.query(
    `INSERT INTO users (
      uid, username, email, full_name, role, admin_sub_role, active_workspace, status, account_status,
      available_balance, pending_balance, total_paid, total_earnings, advertiser_balance, promo_credit_balance,
      referral_code, referred_by, country, phone, avatar_url, avatar_data_url, custom_cpm_override,
      identity_verified, identity_verification_status, identity_verified_at, identity_verification_id,
      identity_reviewed_by_type, identity_rejection_reason, email_verified, email_verified_at, deletion_status,
      deletion_requested_at, deletion_scheduled_at, deactivated_at, reactivated_at, deletion_cancelled_at, deleted_at,
      violation_count, suspend_days, suspended_until_ms, ban_type, moderation_reason, session_epoch,
      low_balance_threshold, low_balance_alert_enabled, premium_plan_id, premium_expires_at,
      profile_completed, profile_completed_at, auth_provider, oauth_provider, oauth_subject_id,
      extra_data, created_at, updated_at
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,
      $10,$11,$12,$13,$14,$15,
      $16,$17,$18,$19,$20,$21,$22,
      $23,$24,$25,$26,
      $27,$28,$29,$30,$31,
      $32,$33,$34,$35,$36,$37,
      $38,$39,$40,$41,$42,$43,
      $44,$45,$46,$47,
      $48,$49,$50,$51,$52,
      $53::jsonb,$54,$55
    )
    ON CONFLICT (uid) DO UPDATE SET
      username = EXCLUDED.username,
      email = CASE WHEN EXCLUDED.email <> '' THEN EXCLUDED.email ELSE users.email END,
      full_name = EXCLUDED.full_name,
      role = EXCLUDED.role,
      admin_sub_role = EXCLUDED.admin_sub_role,
      active_workspace = EXCLUDED.active_workspace,
      status = EXCLUDED.status,
      account_status = EXCLUDED.account_status,
      available_balance = EXCLUDED.available_balance,
      pending_balance = EXCLUDED.pending_balance,
      total_paid = EXCLUDED.total_paid,
      total_earnings = EXCLUDED.total_earnings,
      advertiser_balance = EXCLUDED.advertiser_balance,
      promo_credit_balance = EXCLUDED.promo_credit_balance,
      referral_code = CASE WHEN EXCLUDED.referral_code <> '' THEN EXCLUDED.referral_code ELSE users.referral_code END,
      referred_by = COALESCE(EXCLUDED.referred_by, users.referred_by),
      country = EXCLUDED.country,
      phone = EXCLUDED.phone,
      avatar_url = EXCLUDED.avatar_url,
      avatar_data_url = COALESCE(EXCLUDED.avatar_data_url, users.avatar_data_url),
      custom_cpm_override = EXCLUDED.custom_cpm_override,
      identity_verified = EXCLUDED.identity_verified,
      identity_verification_status = EXCLUDED.identity_verification_status,
      identity_verified_at = EXCLUDED.identity_verified_at,
      identity_verification_id = EXCLUDED.identity_verification_id,
      identity_reviewed_by_type = EXCLUDED.identity_reviewed_by_type,
      identity_rejection_reason = EXCLUDED.identity_rejection_reason,
      email_verified = (users.email_verified OR EXCLUDED.email_verified),
      email_verified_at = COALESCE(users.email_verified_at, EXCLUDED.email_verified_at),
      deletion_status = EXCLUDED.deletion_status,
      deletion_requested_at = EXCLUDED.deletion_requested_at,
      deletion_scheduled_at = EXCLUDED.deletion_scheduled_at,
      deactivated_at = EXCLUDED.deactivated_at,
      reactivated_at = EXCLUDED.reactivated_at,
      deletion_cancelled_at = EXCLUDED.deletion_cancelled_at,
      deleted_at = EXCLUDED.deleted_at,
      violation_count = EXCLUDED.violation_count,
      suspend_days = EXCLUDED.suspend_days,
      suspended_until_ms = EXCLUDED.suspended_until_ms,
      ban_type = EXCLUDED.ban_type,
      moderation_reason = EXCLUDED.moderation_reason,
      session_epoch = EXCLUDED.session_epoch,
      low_balance_threshold = EXCLUDED.low_balance_threshold,
      low_balance_alert_enabled = EXCLUDED.low_balance_alert_enabled,
      premium_plan_id = EXCLUDED.premium_plan_id,
      premium_expires_at = EXCLUDED.premium_expires_at,
      profile_completed = (users.profile_completed OR EXCLUDED.profile_completed),
      profile_completed_at = COALESCE(users.profile_completed_at, EXCLUDED.profile_completed_at),
      auth_provider = CASE WHEN EXCLUDED.auth_provider <> '' THEN EXCLUDED.auth_provider ELSE users.auth_provider END,
      oauth_provider = CASE WHEN COALESCE(EXCLUDED.oauth_provider, '') <> '' THEN EXCLUDED.oauth_provider ELSE users.oauth_provider END,
      oauth_subject_id = CASE WHEN COALESCE(EXCLUDED.oauth_subject_id, '') <> '' THEN EXCLUDED.oauth_subject_id ELSE users.oauth_subject_id END,
      extra_data = (COALESCE(users.extra_data, '{}'::jsonb) || EXCLUDED.extra_data) || CASE
        WHEN (
          users.extra_data->'smtpEmailVerified' = 'true'::jsonb
          OR EXCLUDED.extra_data->'smtpEmailVerified' = 'true'::jsonb
        )
        THEN jsonb_build_object(
          'smtpEmailVerified', true,
          'emailVerifiedAt', COALESCE(
            users.email_verified_at::text,
            EXCLUDED.email_verified_at::text,
            users.extra_data->>'emailVerifiedAt',
            EXCLUDED.extra_data->>'emailVerifiedAt'
          )
        )
        WHEN (users.email_verified OR EXCLUDED.email_verified)
        THEN jsonb_build_object(
          'emailVerifiedAt', COALESCE(
            users.email_verified_at::text,
            EXCLUDED.email_verified_at::text,
            users.extra_data->>'emailVerifiedAt',
            EXCLUDED.extra_data->>'emailVerifiedAt'
          )
        )
        ELSE '{}'::jsonb
      END,
      updated_at = EXCLUDED.updated_at`,
    [
      uid,
      String(u.username || ''),
      String(u.email || ''),
      String(u.fullName || ''),
      String(u.role || 'publisher'),
      u.adminSubRole ? String(u.adminSubRole) : null,
      u.activeWorkspace ? String(u.activeWorkspace) : null,
      String(u.status || 'active'),
      accountStatus,
      roundMoney(toNum(u.availableBalance, 0)),
      roundMoney(toNum(u.pendingBalance, 0)),
      roundMoney(toNum(u.totalPaid, 0)),
      roundMoney(toNum(u.totalEarnings, 0)),
      roundMoney(toNum(u.advertiserBalance, 0)),
      roundMoney(toNum(u.promoCreditBalance, 0)),
      String(u.referralCode || ''),
      u.referredBy ? String(u.referredBy) : null,
      String(u.country || 'Indonesia'),
      String(u.phone || ''),
      String(u.avatarUrl || ''),
      u.avatarDataUrl ? String(u.avatarDataUrl) : null,
      toNum(u.customCpmOverride, 0),
      Boolean(u.identityVerified),
      String(u.identityVerificationStatus || 'unverified'),
      toTimestampOrNull(u.identityVerifiedAt),
      u.identityVerificationId ? String(u.identityVerificationId) : null,
      u.identityReviewedByType ? String(u.identityReviewedByType) : null,
      u.identityRejectionReason ? String(u.identityRejectionReason) : null,
      fbVerified,
      emailVerifiedAt,
      deletionStatus,
      deletionRequestedAt,
      deletionScheduledAt,
      deactivatedAt,
      reactivatedAt,
      deletionCancelledAt,
      deletedAt,
      toInt(u.violationCount, 0),
      toInt(u.suspendDays, 0),
      toInt(u.suspendedUntilMs, 0),
      String(u.banType || ''),
      String(u.moderationReason || ''),
      toInt(u.sessionEpoch, 1),
      roundMoney(toNum(u.lowBalanceThreshold, 10), 2),
      Boolean(u.lowBalanceAlertEnabled),
      u.premiumPlanId ? String(u.premiumPlanId) : null,
      toTimestampOrNull(u.premiumExpiresAt),
      profileCompleted,
      profileCompletedAt,
      authProvider,
      oauthProvider,
      oauthSubjectId,
      JSON.stringify(extra),
      createdAt,
      updatedAt,
    ]
  );
}

/**
 * Updates only non-financial profile/preference fields for an authenticated user.
 * Never overwrites server-authoritative balances, roles, badges, verification latches, or moderation states!
 */
export async function pgUpsertUserProfileSafe(
  uid: string,
  profilePatch: Record<string, any>,
  opts: { email?: string; emailVerified?: boolean; smtpEmailVerified?: boolean; defaultRole?: string } = {}
): Promise<Record<string, any>> {
  return withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT * FROM users
       WHERE uid = $1
          OR (COALESCE(extra_data->'linkedUids', '[]'::jsonb) @> $2::jsonb)
       ORDER BY (CASE WHEN uid = $1 THEN 0 ELSE 1 END), created_at ASC
       LIMIT 1
       FOR UPDATE`,
      [uid, JSON.stringify([uid])]
    );
    const now = new Date().toISOString();
    const matchedAuthoritativeUid = existingRes.rows.length > 0 ? String(existingRes.rows[0].uid) : uid;
    const actRes = await client.query(
      `SELECT used_at FROM email_activations WHERE uid IN ($1, $2) AND used_at IS NOT NULL ORDER BY used_at ASC LIMIT 1`,
      [matchedAuthoritativeUid, uid]
    ).catch(() => ({ rows: [] as any[] }));
    const actUsedAt = actRes.rows[0]?.used_at ? new Date(actRes.rows[0].used_at).toISOString() : undefined;

    if (existingRes.rows.length === 0) {
      const requestedRole = String(profilePatch.role || opts.defaultRole || 'publisher').toLowerCase();
      const safeInitialRole = ['publisher', 'advertiser', 'both'].includes(requestedRole) ? requestedRole : 'publisher';
      // NEVER trust untrusted client booleans (profilePatch.emailVerified / smtpEmailVerified)
      const initFbVerified = Boolean(opts.emailVerified);
      const initSmtpVerified = Boolean(opts.smtpEmailVerified || actUsedAt);
      const preserveEmptyUsername = profilePatch.profileCompleted === false && profilePatch.username !== undefined;
      const initialUsername = preserveEmptyUsername
        ? String(profilePatch.username || '').trim()
        : String(profilePatch.username || `user_${uid.slice(0, 6)}`).trim();
      const newUser: Record<string, any> = {
        uid,
        username: initialUsername,
        email: String(opts.email || profilePatch.email || ''),
        fullName: String(profilePatch.fullName || 'Pengguna Shortlinku'),
        avatarUrl: String(profilePatch.avatarUrl || ''),
        role: safeInitialRole,
        status: String(profilePatch.status === 'pending' ? 'pending' : 'active'),
        referralCode: String(profilePatch.referralCode || uid.slice(0, 8).toUpperCase()),
        referredBy: profilePatch.referredBy ? String(profilePatch.referredBy) : undefined,
        availableBalance: 0,
        pendingBalance: 0,
        totalPaid: 0,
        totalEarnings: 0,
        advertiserBalance: 0,
        promoCreditBalance: 0,
        country: String(profilePatch.country || 'Indonesia'),
        phone: String(profilePatch.phone || ''),
        emailVerified: initFbVerified,
        smtpEmailVerified: initSmtpVerified,
        ...(initFbVerified || initSmtpVerified ? { emailVerifiedAt: actUsedAt || now } : {}),
        identityVerified: false,
        identityVerificationStatus: 'unverified',
        profileCompleted: Boolean(profilePatch.profileCompleted),
        ...(profilePatch.profileCompleted
          ? { profileCompletedAt: String(profilePatch.profileCompletedAt || now) }
          : {}),
        ...(profilePatch.authProvider ? { authProvider: String(profilePatch.authProvider) } : {}),
        ...(profilePatch.oauthProvider ? { oauthProvider: String(profilePatch.oauthProvider) } : {}),
        ...(profilePatch.oauthSubjectId ? { oauthSubjectId: String(profilePatch.oauthSubjectId) } : {}),
        sessionEpoch: 1,
        createdAt: now,
        updatedAt: now,
      };
      for (const k of [
        'language', 'timezone', 'preferredDateFormat', 'preferredTimeFormat',
        'preferredCurrency', 'taxId', 'taxCountry', 'autoPayoutEnabled',
        'autoPayoutMethod', 'autoPayoutAccountName', 'autoPayoutAccountNumber',
        'notificationPrefs', 'activeWorkspace', 'lowBalanceThreshold', 'lowBalanceAlertEnabled',
        'emailNotifications', 'privacyPublicProfile', 'twoFactorEnabled',
      ]) {
        if (profilePatch[k] !== undefined) newUser[k] = profilePatch[k];
      }
      try {
        await pgUpsertUser(newUser, client);
      } catch (err: any) {
        if (err?.code === '23505') {
          const detail = String(err?.detail || err?.message || '').toLowerCase();
          if (detail.includes('username')) {
            const dupErr: any = new Error('Username sudah digunakan oleh pengguna lain. Silakan pilih username lain.');
            dupErr.code = 'USERNAME_TAKEN';
            dupErr.statusCode = 409;
            throw dupErr;
          }
        }
        throw err;
      }
      const fresh = await client.query('SELECT * FROM users WHERE uid = $1', [uid]);
      return mapUserRow(fresh.rows[0]);
    }

    const existing = mapUserRow(existingRes.rows[0]);
    const authoritativeUid = String(existing.uid);
    const allowedKeys = [
      'username', 'fullName', 'avatarUrl', 'phone', 'country', 'language',
      'timezone', 'preferredDateFormat', 'preferredTimeFormat', 'preferredCurrency',
      'taxId', 'taxCountry', 'autoPayoutEnabled', 'autoPayoutMethod',
      'autoPayoutAccountName', 'autoPayoutAccountNumber', 'notificationPrefs',
      'activeWorkspace', 'lowBalanceThreshold', 'lowBalanceAlertEnabled',
      'emailNotifications', 'privacyPublicProfile', 'twoFactorEnabled',
    ];
    const next: Record<string, any> = { ...existing, updatedAt: now };
    for (const k of allowedKeys) {
      if (profilePatch[k] !== undefined) {
        if ((k === 'username' || k === 'fullName' || k === 'avatarUrl' || k === 'phone' || k === 'country') &&
            String(profilePatch[k] || '').trim() === '' &&
            String(existing[k] || '').trim() !== '') {
          continue;
        }
        next[k] = profilePatch[k];
      }
    }
    if (next.username && String(next.username).toLowerCase() !== String(existing.username || '').toLowerCase()) {
      const dupUsername = await client.query(
        `SELECT uid FROM users
         WHERE LOWER(username) = LOWER($1)
           AND uid <> $2
           AND COALESCE(account_status, 'active') <> 'deleted'
           AND COALESCE(deletion_status, 'none') <> 'deleted'
         LIMIT 1`,
        [String(next.username).trim(), authoritativeUid]
      );
      if (dupUsername.rows.length > 0) {
        const dupErr: any = new Error('Username sudah digunakan oleh pengguna lain. Silakan pilih username lain.');
        dupErr.code = 'USERNAME_TAKEN';
        dupErr.statusCode = 409;
        throw dupErr;
      }
    }
    if (opts.email && !existing.email) next.email = opts.email;
    const nextFbVerified = Boolean(existing.emailVerified || opts.emailVerified);
    const nextSmtpVerified = Boolean(existing.smtpEmailVerified || opts.smtpEmailVerified || actUsedAt);
    next.emailVerified = nextFbVerified;
    next.smtpEmailVerified = nextSmtpVerified;
    if ((nextFbVerified || nextSmtpVerified) && !next.emailVerifiedAt) {
      next.emailVerifiedAt = String(actUsedAt || now);
    }
    await pgUpsertUser(next, client);
    const fresh = await client.query('SELECT * FROM users WHERE uid = $1', [authoritativeUid]);
    return mapUserRow(fresh.rows[0]);
  });
}

export async function pgCheckUsernameAvailability(username: string, excludeUid?: string): Promise<boolean> {
  const clean = String(username || '').trim();
  if (clean.length < 3 || !/^[a-zA-Z0-9_.-]{3,32}$/.test(clean)) return false;
  if (!hasDatabaseUrl()) return true;
  const res = excludeUid
    ? await getPool().query(
        `SELECT uid FROM users
         WHERE LOWER(username) = LOWER($1)
           AND uid <> $2
           AND NOT (COALESCE(extra_data->'linkedUids', '[]'::jsonb) @> $3::jsonb)
           AND COALESCE(account_status, 'active') <> 'deleted'
           AND COALESCE(deletion_status, 'none') <> 'deleted'
         LIMIT 1`,
        [clean, excludeUid, JSON.stringify([excludeUid])]
      )
    : await getPool().query(
        `SELECT uid FROM users
         WHERE LOWER(username) = LOWER($1)
           AND COALESCE(account_status, 'active') <> 'deleted'
           AND COALESCE(deletion_status, 'none') <> 'deleted'
         LIMIT 1`,
        [clean]
      );
  return res.rows.length === 0;
}

export async function pgResolveEmailByUsername(username: string): Promise<string | null> {
  const clean = String(username || '').trim();
  if (clean.length < 2 || !hasDatabaseUrl()) return null;
  const res = await getPool().query(
    `SELECT email FROM users
     WHERE LOWER(username) = LOWER($1)
       AND email IS NOT NULL
       AND email <> ''
       AND COALESCE(account_status, 'active') <> 'deleted'
       AND COALESCE(deletion_status, 'none') <> 'deleted'
     LIMIT 1`,
    [clean]
  );
  if (res.rows.length === 0) return null;
  return String(res.rows[0].email || '').trim() || null;
}

export async function pgCheckRegisterPrecheck(input: {
  email: string;
  username: string;
  settings?: Record<string, any> | null;
}): Promise<{ ok: true } | { ok: false; code: 'EMAIL_EXISTS' | 'USERNAME_TAKEN'; error: string }> {
  const cleanEmail = String(input.email || '').trim().toLowerCase();
  const cleanUsername = String(input.username || '').trim();
  const policy = resolveRegistrationValidationPolicy(input.settings);
  if (!hasDatabaseUrl()) return { ok: true };

  if (cleanUsername) {
    const uRes = await query(
      `SELECT uid FROM users
       WHERE LOWER(username) = LOWER($1)
         AND COALESCE(account_status, 'active') <> 'deleted'
         AND COALESCE(deletion_status, 'none') <> 'deleted'
       LIMIT 1`,
      [cleanUsername]
    );
    if (uRes.rows.length > 0) {
      return {
        ok: false,
        code: 'USERNAME_TAKEN',
        error: policy.errUsernameTaken,
      };
    }
  }

  if (cleanEmail) {
    const eRes = await query(
      `SELECT uid FROM users
       WHERE LOWER(email) = LOWER($1)
         AND COALESCE(account_status, 'active') <> 'deleted'
         AND COALESCE(deletion_status, 'none') <> 'deleted'
       LIMIT 1`,
      [cleanEmail]
    );
    if (eRes.rows.length > 0) {
      return {
        ok: false,
        code: 'EMAIL_EXISTS',
        error: 'Email ini sudah terdaftar di Shortlinku. Silakan masuk menggunakan email tersebut atau klik Lupa Kata Sandi.',
      };
    }
  }

  return { ok: true };
}

export type ProfileSyncStatusCode =
  | 'PROFILE_CREATED'
  | 'PROFILE_SYNCED'
  | 'PROFILE_COMPLETION_REQUIRED'
  | 'PROFILE_COMPLETED';

export interface PgSyncAuthenticatedUserInput {
  tokenUid: string;
  email: string;
  emailVerified: boolean;
  signInProvider: string;
  oauthProvider?: string;
  oauthSubjectId?: string;
  displayName?: string;
  avatarUrl?: string;
  authMode?: string;
  isSuperAdmin?: boolean;
  settings?: Record<string, any> | null;
  opts?: {
    fullName?: string;
    username?: string;
    phone?: string;
    country?: string;
    role?: string;
    referredBy?: string;
  };
  evaluateAuthGate: (params: {
    isNewUser: boolean;
    hasActiveSession: boolean;
  }) => { allowed: true } | { allowed: false; code: string; error: string };
}

export interface PgSyncAuthenticatedUserResult {
  profile: Record<string, any>;
  isNew: boolean;
  linkedFromDifferentUid: boolean;
  syncStatus: ProfileSyncStatusCode;
  actUsedAt?: string;
}

export async function pgSyncAuthenticatedUser(
  input: PgSyncAuthenticatedUserInput
): Promise<PgSyncAuthenticatedUserResult> {
  return withTransaction(async (client) => {
    const tokenUid = String(input.tokenUid || '').trim();
    const cleanEmail = String(input.email || '').trim().toLowerCase();
    const signInProvider = String(input.signInProvider || 'password').toLowerCase();
    const isGoogleProvider = signInProvider === 'google.com' || signInProvider === 'google';
    const oauthProvider = isGoogleProvider ? 'google' : String(input.oauthProvider || '').trim().toLowerCase();
    const oauthSubjectId = String(input.oauthSubjectId || '').trim();
    const now = new Date().toISOString();
    const opts = input.opts || {};
    const authMode = String(input.authMode || '').trim().toLowerCase();

    let matchedRow: QueryResultRow | null = null;

    // 1. Lookup by verified OAuth provider + subject ID first
    if (oauthProvider && oauthSubjectId) {
      const oauthRes = await client.query(
        `SELECT * FROM users
         WHERE oauth_provider = $1 AND oauth_subject_id = $2
           AND COALESCE(account_status, 'active') <> 'deleted'
           AND COALESCE(deletion_status, 'none') <> 'deleted'
         ORDER BY created_at ASC
         LIMIT 1
         FOR UPDATE`,
        [oauthProvider, oauthSubjectId]
      );
      if (oauthRes.rows.length > 0) {
        matchedRow = oauthRes.rows[0];
      }
    }

    // 2. Lookup by primary uid or previously linked Firebase/Auth UIDs
    if (!matchedRow) {
      const uidRes = await client.query(
        `SELECT * FROM users
         WHERE uid = $1
            OR (COALESCE(extra_data->'linkedUids', '[]'::jsonb) @> $2::jsonb)
         ORDER BY (CASE WHEN uid = $1 THEN 0 ELSE 1 END), created_at ASC
         LIMIT 1
         FOR UPDATE`,
        [tokenUid, JSON.stringify([tokenUid])]
      );
      if (uidRes.rows.length > 0) {
        matchedRow = uidRes.rows[0];
      }
    }

    // 3. Verified email conflict / safe auto-linking lookup
    let linkedFromDifferentUid = false;
    if (!matchedRow && cleanEmail) {
      const emailRes = await client.query(
        `SELECT * FROM users
         WHERE LOWER(email) = LOWER($1)
           AND COALESCE(account_status, 'active') <> 'deleted'
           AND COALESCE(deletion_status, 'none') <> 'deleted'
         ORDER BY created_at ASC
         LIMIT 1
         FOR UPDATE`,
        [cleanEmail]
      );
      if (emailRes.rows.length > 0) {
        const candidate = emailRes.rows[0];
        const candidateExtra = candidate.extra_data && typeof candidate.extra_data === 'object' ? candidate.extra_data : {};
        const candidateEmailVerified = Boolean(
          candidate.email_verified ||
            candidate.email_verified_at ||
            candidateExtra.smtpEmailVerified ||
            candidateExtra.emailVerified
        );

        if (!input.emailVerified || !candidateEmailVerified) {
          const err: any = new Error(
            'Email ini sudah terdaftar menggunakan metode masuk lain. Silakan masuk dengan metode awal Anda atau verifikasi email terlebih dahulu.'
          );
          err.code = 'EMAIL_ACCOUNT_CONFLICT';
          err.statusCode = 409;
          throw err;
        }

        const existingSub = String(candidate.oauth_subject_id || '').trim();
        const existingOauthProv = String(candidate.oauth_provider || '').trim().toLowerCase();
        if (oauthProvider && oauthSubjectId && existingOauthProv === oauthProvider && existingSub && existingSub !== oauthSubjectId) {
          const err: any = new Error(
            'Identitas akun Google untuk email ini tidak cocok dengan profil yang tertaut sebelumnya.'
          );
          err.code = 'OAUTH_IDENTITY_MISMATCH';
          err.statusCode = 409;
          throw err;
        }

        matchedRow = candidate;
        linkedFromDifferentUid = String(candidate.uid) !== tokenUid;
      }
    }

    const authoritativeUid = matchedRow ? String(matchedRow.uid) : tokenUid;

    // 4. Check persistent user_sessions in PostgreSQL for accurate auth gate check
    const sessRes = await client.query(
      `SELECT 1 FROM user_sessions
       WHERE uid IN ($1, $2) AND revoked = false
       LIMIT 1`,
      [authoritativeUid, tokenUid]
    );
    const hasActiveSession = sessRes.rows.length > 0;

    // 5. Evaluate admin login/register ON/OFF gates
    const gate = input.evaluateAuthGate({
      isNewUser: !matchedRow,
      hasActiveSession,
    });
    if (!gate.allowed) {
      const err: any = new Error(gate.error);
      err.code = gate.code;
      err.statusCode = 403;
      throw err;
    }

    // Check email activation table for verification latch
    const actRes = await client.query(
      `SELECT used_at FROM email_activations WHERE uid IN ($1, $2) AND used_at IS NOT NULL ORDER BY used_at ASC LIMIT 1`,
      [authoritativeUid, tokenUid]
    );
    const actUsedAt = actRes.rows[0]?.used_at ? new Date(actRes.rows[0].used_at).toISOString() : undefined;

    if (matchedRow) {
      const cur = mapUserRow(matchedRow);
      const nextFbVerified = Boolean(
        input.isSuperAdmin ||
          input.emailVerified ||
          cur.emailVerified
      );
      const nextSmtpVerified = Boolean(
        input.isSuperAdmin ||
          cur.smtpEmailVerified ||
          actUsedAt
      );

      const curLinkedUids: string[] = Array.isArray(cur.linkedUids)
        ? cur.linkedUids.map((x: any) => String(x)).filter(Boolean)
        : [];
      const nextLinkedUids =
        tokenUid !== authoritativeUid && !curLinkedUids.includes(tokenUid)
          ? [...curLinkedUids, tokenUid]
          : curLinkedUids;

      const curAuthProvider = String(cur.authProvider || '').trim();
      let nextAuthProvider = curAuthProvider;
      if (!curAuthProvider) {
        nextAuthProvider = isGoogleProvider ? 'google' : 'password';
      } else if (isGoogleProvider && curAuthProvider === 'password') {
        nextAuthProvider = 'password,google';
      } else if (!isGoogleProvider && curAuthProvider === 'google') {
        nextAuthProvider = 'google,password';
      }

      let dirty = false;
      const updatedUser: Record<string, any> = { ...cur };

      if (nextAuthProvider !== curAuthProvider) {
        updatedUser.authProvider = nextAuthProvider;
        dirty = true;
      }
      if (oauthProvider && oauthSubjectId && (!cur.oauthSubjectId || !cur.oauthProvider)) {
        updatedUser.oauthProvider = oauthProvider;
        updatedUser.oauthSubjectId = oauthSubjectId;
        dirty = true;
      }
      if (nextLinkedUids.length !== curLinkedUids.length) {
        updatedUser.linkedUids = nextLinkedUids;
        dirty = true;
      }
      if (!cur.avatarUrl && input.avatarUrl) {
        updatedUser.avatarUrl = String(input.avatarUrl).slice(0, 500);
        dirty = true;
      }
      if (!cur.email && cleanEmail) {
        updatedUser.email = cleanEmail;
        dirty = true;
      }
      if (input.isSuperAdmin && (cur.role !== 'super_admin' || cur.status !== 'active' || !cur.profileCompleted)) {
        updatedUser.role = 'super_admin';
        updatedUser.status = 'active';
        updatedUser.smtpEmailVerified = true;
        updatedUser.emailVerified = true;
        updatedUser.emailVerifiedAt = cur.emailVerifiedAt || now;
        updatedUser.profileCompleted = true;
        updatedUser.profileCompletedAt = cur.profileCompletedAt || now;
        updatedUser.updatedAt = now;
        dirty = true;
      } else if (
        nextFbVerified !== Boolean(cur.emailVerified) ||
        nextSmtpVerified !== Boolean(cur.smtpEmailVerified) ||
        ((nextFbVerified || nextSmtpVerified) && !cur.emailVerifiedAt)
      ) {
        updatedUser.emailVerified = nextFbVerified;
        updatedUser.smtpEmailVerified = nextSmtpVerified;
        if (nextFbVerified || nextSmtpVerified) {
          updatedUser.emailVerifiedAt = String(cur.emailVerifiedAt || actUsedAt || now);
        }
        updatedUser.updatedAt = now;
        dirty = true;
      }

      if (dirty) {
        updatedUser.updatedAt = now;
        await pgUpsertUser(updatedUser, client);
      }

      const freshRes = await client.query('SELECT * FROM users WHERE uid = $1 LIMIT 1', [authoritativeUid]);
      const finalUser = mapUserRow(freshRes.rows[0]);
      const isComplete = Boolean(
        finalUser.profileCompleted ||
          finalUser.role === 'super_admin' ||
          finalUser.role === 'admin'
      );
      return {
        profile: finalUser,
        isNew: false,
        linkedFromDifferentUid,
        syncStatus: isComplete ? 'PROFILE_SYNCED' : 'PROFILE_COMPLETION_REQUIRED',
        actUsedAt,
      };
    }

    // 6. New user creation (atomic & idempotent)
    // Verification policy OFF allows access WITHOUT falsely flipping verified booleans to true.
    const liveSettings = input.settings || {};
    const initialStatus = !input.isSuperAdmin && liveSettings?.requireRegistrationApproval ? 'pending' : 'active';
    const firebaseEmailVerified = Boolean(input.isSuperAdmin || input.emailVerified);
    const smtpEmailVerified = Boolean(input.isSuperAdmin || actUsedAt);
    const allowedRolesList =
      Array.isArray(liveSettings?.allowedRegistrationRoles) && liveSettings.allowedRegistrationRoles.length > 0
        ? liveSettings.allowedRegistrationRoles
        : ['publisher', 'advertiser', 'both'];
    const defaultAllowedRole = allowedRolesList.includes('publisher') ? 'publisher' : allowedRolesList[0] || 'publisher';
    const candidateRole =
      opts.role === 'advertiser' ? 'advertiser' : opts.role === 'both' ? 'both' : 'publisher';
    if (!input.isSuperAdmin && !isGoogleProvider && opts.role && !allowedRolesList.includes(candidateRole)) {
      const err: any = new Error('Tipe akun yang dipilih saat ini dinonaktifkan oleh administrator.');
      err.code = 'ROLE_REGISTRATION_DISABLED';
      err.statusCode = 403;
      throw err;
    }
    const requestedRole = input.isSuperAdmin
      ? 'super_admin'
      : allowedRolesList.includes(candidateRole)
      ? candidateRole
      : defaultAllowedRole;

    const regPolicy = resolveRegistrationValidationPolicy(liveSettings);
    const cleanProvidedUsername = String(opts.username || '').trim();
    const cleanFullName = String(opts.fullName || input.displayName || cleanEmail.split('@')[0] || 'Pengguna Shortlinku')
      .trim()
      .slice(0, 200);
    const cleanPhone = String(opts.phone || '').trim().slice(0, 40);
    const cleanCountry = String(opts.country || 'Indonesia').trim().slice(0, 80);

    let resolvedUsername = '';
    if (!isGoogleProvider && cleanProvidedUsername) {
      const usernameCheck = validateUsernameInput(cleanProvidedUsername, regPolicy);
      if (!usernameCheck.valid) {
        const err: any = new Error(usernameCheck.error || regPolicy.errUsernameInvalid);
        err.code = 'INVALID_USERNAME';
        err.statusCode = 400;
        throw err;
      }
      const dupUsername = await client.query(
        `SELECT uid FROM users
         WHERE LOWER(username) = LOWER($1)
           AND COALESCE(account_status, 'active') <> 'deleted'
           AND COALESCE(deletion_status, 'none') <> 'deleted'
         LIMIT 1`,
        [cleanProvidedUsername]
      );
      if (dupUsername.rows.length > 0) {
        const err: any = new Error(regPolicy.errUsernameTaken);
        err.code = 'USERNAME_TAKEN';
        err.statusCode = 409;
        throw err;
      }
      resolvedUsername = cleanProvidedUsername;
    } else if (input.isSuperAdmin) {
      resolvedUsername = 'superadmin';
    }

    const regFieldsCheck = validateRegistrationFields(
      {
        fullName: cleanFullName,
        username: resolvedUsername,
        email: cleanEmail,
        phone: cleanPhone,
        checkEmail: false,
      },
      liveSettings
    );
    const hasFullRegistrationFields = Boolean(!isGoogleProvider && regFieldsCheck.ok);
    const profileCompleted = Boolean(input.isSuperAdmin || hasFullRegistrationFields);

    const newUser: Record<string, any> = {
      uid: tokenUid,
      username: resolvedUsername,
      email: cleanEmail || `${tokenUid.slice(0, 12)}@users.shortlinku`,
      fullName: cleanFullName,
      avatarUrl: String(input.avatarUrl || '').slice(0, 500),
      role: requestedRole,
      activeWorkspace: requestedRole === 'advertiser' ? 'advertiser' : 'publisher',
      status: initialStatus,
      accountStatus: 'active',
      deletionStatus: 'none',
      referralCode: tokenUid.slice(0, 8).toUpperCase(),
      ...(opts.referredBy ? { referredBy: String(opts.referredBy).trim().slice(0, 32) } : {}),
      availableBalance: 0,
      pendingBalance: 0,
      totalPaid: 0,
      totalEarnings: 0,
      advertiserBalance: 0,
      promoCreditBalance: 0,
      country: cleanCountry,
      phone: cleanPhone,
      emailVerified: firebaseEmailVerified,
      smtpEmailVerified,
      ...(firebaseEmailVerified || smtpEmailVerified ? { emailVerifiedAt: actUsedAt || now } : {}),
      identityVerified: false,
      identityVerificationStatus: 'unverified',
      profileCompleted,
      ...(profileCompleted ? { profileCompletedAt: now } : {}),
      authProvider: isGoogleProvider ? 'google' : authMode === 'register' ? 'password' : signInProvider || 'password',
      ...(oauthProvider ? { oauthProvider } : {}),
      ...(oauthSubjectId ? { oauthSubjectId } : {}),
      sessionEpoch: 1,
      createdAt: now,
      updatedAt: now,
    };

    try {
      await pgUpsertUser(newUser, client);
    } catch (err: any) {
      if (err?.code === '23505') {
        const detail = String(err?.detail || err?.message || '').toLowerCase();
        if (detail.includes('username')) {
          const dupErr: any = new Error(regPolicy.errUsernameTaken);
          dupErr.code = 'USERNAME_TAKEN';
          dupErr.statusCode = 409;
          throw dupErr;
        }
        if (detail.includes('oauth')) {
          const oauthErr: any = new Error('Akun Google ini sudah terhubung dengan profil lain.');
          oauthErr.code = 'OAUTH_IDENTITY_CONFLICT';
          oauthErr.statusCode = 409;
          throw oauthErr;
        }
      }
      throw err;
    }

    const freshRes = await client.query('SELECT * FROM users WHERE uid = $1 LIMIT 1', [tokenUid]);
    const finalUser = mapUserRow(freshRes.rows[0]);
    return {
      profile: finalUser,
      isNew: true,
      linkedFromDifferentUid: false,
      syncStatus: profileCompleted ? 'PROFILE_CREATED' : 'PROFILE_COMPLETION_REQUIRED',
      actUsedAt,
    };
  });
}

export async function pgCompleteUserProfile(
  uid: string,
  input: {
    fullName: string;
    username: string;
    phone: string;
    country: string;
    role: 'publisher' | 'advertiser' | 'both';
    referredBy?: string;
    email?: string;
    emailVerified?: boolean;
    authProvider?: string;
    oauthProvider?: string;
    oauthSubjectId?: string;
    settings?: Record<string, any> | null;
  }
): Promise<Record<string, any>> {
  return withTransaction(async (client) => {
    const regPolicy = resolveRegistrationValidationPolicy(input.settings);
    const cleanUsername = String(input.username || '').trim();
    const cleanFullName = String(input.fullName || '').trim().slice(0, 200);
    const cleanPhone = String(input.phone || '').trim().slice(0, 40);
    const cleanCountry = String(input.country || 'Indonesia').trim().slice(0, 80);

    const existingRes = await client.query(
      `SELECT * FROM users
       WHERE uid = $1
          OR (COALESCE(extra_data->'linkedUids', '[]'::jsonb) @> $2::jsonb)
       ORDER BY (CASE WHEN uid = $1 THEN 0 ELSE 1 END), created_at ASC
       LIMIT 1
       FOR UPDATE`,
      [uid, JSON.stringify([uid])]
    );
    const now = new Date().toISOString();
    const existing = existingRes.rows.length > 0 ? mapUserRow(existingRes.rows[0]) : null;
    const authoritativeUid = existing ? String(existing.uid) : uid;

    const dupRes = await client.query(
      `SELECT uid FROM users
       WHERE LOWER(username) = LOWER($1)
         AND uid <> $2
         AND COALESCE(account_status, 'active') <> 'deleted'
         AND COALESCE(deletion_status, 'none') <> 'deleted'
       LIMIT 1`,
      [cleanUsername, authoritativeUid]
    );
    if (dupRes.rows.length > 0) {
      const err: any = new Error(regPolicy.errUsernameTaken);
      err.code = 'USERNAME_TAKEN';
      err.statusCode = 409;
      throw err;
    }

    const isAdminAccount = existing?.role === 'super_admin' || existing?.role === 'admin';
    const nextRole = isAdminAccount
      ? existing.role
      : ['publisher', 'advertiser', 'both'].includes(input.role)
      ? input.role
      : 'publisher';

    const cleanReferral =
      input.referredBy &&
      String(input.referredBy).trim() &&
      String(input.referredBy).trim().toUpperCase() !== String(existing?.referralCode || '').toUpperCase()
        ? String(input.referredBy).trim().slice(0, 32)
        : existing?.referredBy;

    const isVerified = Boolean(
      existing?.emailVerified ||
        existing?.smtpEmailVerified ||
        existing?.emailVerifiedAt ||
        input.emailVerified
    );

    const nextUser: Record<string, any> = {
      ...(existing || {
        uid: authoritativeUid,
        status: 'active',
        referralCode: authoritativeUid.slice(0, 8).toUpperCase(),
        availableBalance: 0,
        pendingBalance: 0,
        totalPaid: 0,
        totalEarnings: 0,
        advertiserBalance: 0,
        promoCreditBalance: 0,
        identityVerified: false,
        identityVerificationStatus: 'unverified',
        sessionEpoch: 1,
        createdAt: now,
      }),
      uid: authoritativeUid,
      email: existing?.email || input.email || '',
      fullName: cleanFullName,
      username: cleanUsername,
      phone: cleanPhone,
      country: cleanCountry,
      role: nextRole,
      activeWorkspace: nextRole === 'advertiser' ? 'advertiser' : 'publisher',
      ...(cleanReferral ? { referredBy: cleanReferral } : {}),
      emailVerified: isVerified,
      smtpEmailVerified: isVerified,
      ...(isVerified ? { emailVerifiedAt: existing?.emailVerifiedAt || now } : {}),
      profileCompleted: true,
      profileCompletedAt: existing?.profileCompletedAt || now,
      authProvider: String(existing?.authProvider || input.authProvider || 'google'),
      ...(input.oauthProvider && !existing?.oauthProvider ? { oauthProvider: input.oauthProvider } : {}),
      ...(input.oauthSubjectId && !existing?.oauthSubjectId ? { oauthSubjectId: input.oauthSubjectId } : {}),
      termsAgreedAt: existing?.termsAgreedAt || now,
      updatedAt: now,
    };

    try {
      await pgUpsertUser(nextUser, client);
    } catch (err: any) {
      if (err?.code === '23505' && String(err?.detail || err?.message || '').toLowerCase().includes('username')) {
        const dupErr: any = new Error(regPolicy.errUsernameTaken);
        dupErr.code = 'USERNAME_TAKEN';
        dupErr.statusCode = 409;
        throw dupErr;
      }
      throw err;
    }
    const fresh = await client.query('SELECT * FROM users WHERE uid = $1 LIMIT 1', [authoritativeUid]);
    return mapUserRow(fresh.rows[0]);
  });
}

export async function pgUpsertShortLink(item: Record<string, any>, runner?: SqlRunner): Promise<void> {
  if (!item?.id || !item?.userId || !item?.slug) return;
  if (!runner && !hasDatabaseUrl()) return;
  const sqlRunner = runner || getPool();
  const extra = extractExtra(item, [
    'id', 'userId', 'slug', 'originalUrl', 'title', 'redirectMode', 'status', 'securityStatus',
    'hasPassword', 'passwordHash', 'totalClicks', 'validClicks', 'uniqueVisitors', 'earnings',
    'expiresAt', 'countryRules', 'deviceRules', 'createdAt', 'updatedAt',
  ]);
  await sqlRunner.query(
    `INSERT INTO short_links (
      id, user_id, slug, original_url, title, redirect_mode, status, security_status,
      has_password, password_hash, total_clicks, valid_clicks, unique_visitors, earnings,
      expires_at, country_rules, device_rules, extra_data, created_at, updated_at
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19,$20
    )
    ON CONFLICT (id) DO UPDATE SET
      slug = EXCLUDED.slug,
      original_url = EXCLUDED.original_url,
      title = EXCLUDED.title,
      redirect_mode = EXCLUDED.redirect_mode,
      status = EXCLUDED.status,
      security_status = EXCLUDED.security_status,
      has_password = EXCLUDED.has_password,
      password_hash = COALESCE(EXCLUDED.password_hash, short_links.password_hash),
      expires_at = EXCLUDED.expires_at,
      country_rules = EXCLUDED.country_rules,
      device_rules = EXCLUDED.device_rules,
      extra_data = short_links.extra_data || EXCLUDED.extra_data,
      updated_at = EXCLUDED.updated_at`,
    [
      String(item.id),
      String(item.userId),
      String(item.slug),
      String(item.originalUrl || ''),
      String(item.title || ''),
      String(item.redirectMode || 'monetized'),
      String(item.status || 'active'),
      String(item.securityStatus || 'safe'),
      Boolean(item.hasPassword),
      item.passwordHash ? String(item.passwordHash) : null,
      toInt(item.totalClicks, 0),
      toInt(item.validClicks, 0),
      toInt(item.uniqueVisitors, 0),
      roundMoney(toNum(item.earnings, 0)),
      toTimestampOrNull(item.expiresAt),
      item.countryRules ? String(item.countryRules) : null,
      item.deviceRules ? String(item.deviceRules) : null,
      JSON.stringify(extra),
      toTimestampOrNull(item.createdAt) || new Date().toISOString(),
      toTimestampOrNull(item.updatedAt) || new Date().toISOString(),
    ]
  );
}

export async function pgUpsertDirectLink(item: Record<string, any>, runner?: SqlRunner): Promise<void> {
  if (!item?.id || !item?.userId || !item?.code) return;
  if (!runner && !hasDatabaseUrl()) return;
  const sqlRunner = runner || getPool();
  const extra = extractExtra(item, [
    'id', 'userId', 'code', 'websiteId', 'websiteName', 'destinationUrl', 'mode', 'status',
    'totalClicks', 'validClicks', 'earnings', 'expiresAt', 'createdAt', 'updatedAt',
  ]);
  await sqlRunner.query(
    `INSERT INTO direct_links (
      id, user_id, code, website_id, website_name, destination_url, mode, status,
      total_clicks, valid_clicks, earnings, expires_at, extra_data, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15)
    ON CONFLICT (id) DO UPDATE SET
      code = EXCLUDED.code,
      website_id = EXCLUDED.website_id,
      website_name = EXCLUDED.website_name,
      destination_url = EXCLUDED.destination_url,
      mode = EXCLUDED.mode,
      status = EXCLUDED.status,
      expires_at = EXCLUDED.expires_at,
      extra_data = direct_links.extra_data || EXCLUDED.extra_data,
      updated_at = EXCLUDED.updated_at`,
    [
      String(item.id),
      String(item.userId),
      String(item.code),
      item.websiteId ? String(item.websiteId) : null,
      String(item.websiteName || ''),
      String(item.destinationUrl || ''),
      String(item.mode || 'monetized'),
      String(item.status || 'active'),
      toInt(item.totalClicks, 0),
      toInt(item.validClicks, 0),
      roundMoney(toNum(item.earnings, 0)),
      toTimestampOrNull(item.expiresAt),
      JSON.stringify(extra),
      toTimestampOrNull(item.createdAt) || new Date().toISOString(),
      toTimestampOrNull(item.updatedAt) || new Date().toISOString(),
    ]
  );
}

export async function pgUpsertWebsite(item: Record<string, any>, runner?: SqlRunner): Promise<void> {
  if (!item?.id || !item?.userId) return;
  if (!runner && !hasDatabaseUrl()) return;
  const sqlRunner = runner || getPool();
  const extra = extractExtra(item, [
    'id', 'userId', 'name', 'domain', 'url', 'category', 'verificationMethod',
    'verificationToken', 'verificationStatus', 'rejectionReason', 'trackingEnabled',
    'webhookUrl', 'createdAt', 'updatedAt',
  ]);
  await sqlRunner.query(
    `INSERT INTO websites (
      id, user_id, name, domain, url, category, verification_method, verification_token,
      verification_status, rejection_reason, tracking_enabled, webhook_url, extra_data, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15)
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      domain = EXCLUDED.domain,
      url = EXCLUDED.url,
      category = EXCLUDED.category,
      verification_method = EXCLUDED.verification_method,
      verification_token = EXCLUDED.verification_token,
      verification_status = EXCLUDED.verification_status,
      rejection_reason = EXCLUDED.rejection_reason,
      tracking_enabled = EXCLUDED.tracking_enabled,
      webhook_url = EXCLUDED.webhook_url,
      extra_data = websites.extra_data || EXCLUDED.extra_data,
      updated_at = EXCLUDED.updated_at`,
    [
      String(item.id),
      String(item.userId),
      String(item.name || item.domain || ''),
      String(item.domain || ''),
      String(item.url || ''),
      String(item.category || ''),
      String(item.verificationMethod || 'meta'),
      String(item.verificationToken || ''),
      String(item.verificationStatus || 'pending'),
      String(item.rejectionReason || ''),
      item.trackingEnabled !== false,
      String(item.webhookUrl || ''),
      JSON.stringify(extra),
      toTimestampOrNull(item.createdAt) || new Date().toISOString(),
      toTimestampOrNull(item.updatedAt) || new Date().toISOString(),
    ]
  );
}

export async function pgUpsertAdUnit(item: Record<string, any>, runner?: SqlRunner): Promise<void> {
  if (!item?.id || !item?.userId) return;
  if (!runner && !hasDatabaseUrl()) return;
  const sqlRunner = runner || getPool();
  const extra = extractExtra(item, [
    'id', 'userId', 'websiteId', 'websiteName', 'websiteDomain', 'name', 'format', 'size',
    'category', 'status', 'approvalStatus', 'embedToken', 'codeVersion', 'impressions', 'validImpressions',
    'invalidImpressions', 'clicks', 'validClicks', 'invalidClicks', 'requestsCount', 'servedCount',
    'renderedCount', 'viewableImpressions', 'pageviewsCount', 'videoStarts', 'videoCompletions',
    'videoSkips', 'interstitialCloses', 'nativeEngagements', 'fillRatePct', 'earningsUsd',
    'createdAt', 'updatedAt',
  ]);
  let websiteIdParam: string | null = item.websiteId ? String(item.websiteId) : null;
  if (websiteIdParam) {
    const wCheck = await sqlRunner.query('SELECT id FROM websites WHERE id = $1', [websiteIdParam]);
    if (wCheck.rows.length === 0) websiteIdParam = null;
  }
  await sqlRunner.query(
    `INSERT INTO ad_units (
      id, user_id, website_id, website_name, website_domain, name, format, size,
      category, status, approval_status, embed_token, code_version, impressions, valid_impressions,
      invalid_impressions, clicks, valid_clicks, invalid_clicks, requests_count, served_count,
      rendered_count, viewable_impressions, pageviews_count, video_starts, video_completions,
      video_skips, interstitial_closes, native_engagements, fill_rate_pct, earnings_usd,
      extra_data, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32::jsonb,$33,$34)
    ON CONFLICT (id) DO UPDATE SET
      website_id = COALESCE(EXCLUDED.website_id, ad_units.website_id),
      website_name = EXCLUDED.website_name,
      website_domain = EXCLUDED.website_domain,
      name = EXCLUDED.name,
      format = EXCLUDED.format,
      size = EXCLUDED.size,
      category = EXCLUDED.category,
      status = EXCLUDED.status,
      approval_status = EXCLUDED.approval_status,
      embed_token = COALESCE(EXCLUDED.embed_token, ad_units.embed_token),
      code_version = EXCLUDED.code_version,
      extra_data = ad_units.extra_data || EXCLUDED.extra_data,
      updated_at = EXCLUDED.updated_at`,
    [
      String(item.id),
      String(item.userId),
      websiteIdParam,
      String(item.websiteName || ''),
      String(item.websiteDomain || ''),
      String(item.name || 'Ad Unit'),
      String(item.format || 'display_banner'),
      String(item.size || 'responsive'),
      String(item.category || ''),
      String(item.status || 'active'),
      String(item.approvalStatus || 'approved'),
      item.embedToken ? String(item.embedToken) : null,
      toInt(item.codeVersion, 1),
      toInt(item.impressions, 0),
      toInt(item.validImpressions, 0),
      toInt(item.invalidImpressions, 0),
      toInt(item.clicks, 0),
      toInt(item.validClicks, 0),
      toInt(item.invalidClicks, 0),
      toInt(item.requestsCount, 0),
      toInt(item.servedCount, 0),
      toInt(item.renderedCount, 0),
      toInt(item.viewableImpressions, 0),
      toInt(item.pageviewsCount, 0),
      toInt(item.videoStarts, 0),
      toInt(item.videoCompletions, 0),
      toInt(item.videoSkips, 0),
      toInt(item.interstitialCloses, 0),
      toInt(item.nativeEngagements, 0),
      toNum(item.fillRatePct, 100),
      roundMoney(toNum(item.earningsUsd, 0)),
      JSON.stringify(extra),
      toTimestampOrNull(item.createdAt) || new Date().toISOString(),
      toTimestampOrNull(item.updatedAt) || new Date().toISOString(),
    ]
  );
}

export async function pgUpsertCampaign(item: Record<string, any>, runner?: SqlRunner): Promise<void> {
  if (!item?.id || !item?.advertiserId) return;
  if (!runner && !hasDatabaseUrl()) return;
  const sqlRunner = runner || getPool();
  const extra = extractExtra(item, [
    'id', 'advertiserId', 'name', 'campaignObjective', 'adType', 'bannerSize', 'pricingModel',
    'title', 'description', 'callToAction', 'destinationUrl', 'imageUrl', 'videoUrl',
    'videoOrientation', 'videoWidth', 'videoHeight', 'videoDurationSec', 'skipAfterSeconds',
    'closeAfterSeconds', 'allowCloseButton',
    'status', 'rejectionReason', 'bidRate', 'maxBidCap', 'dailyBudget', 'totalBudget', 'spentBudget',
    'impressions', 'validClicks', 'invalidImpressions', 'invalidClicks', 'conversions',
    'priorityWeight', 'qualityScore', 'geoTargetingMode', 'geoTargetCountries', 'startDate', 'endDate',
    'createdAt', 'updatedAt',
  ]);
  await sqlRunner.query(
    `INSERT INTO ad_campaigns (
      id, advertiser_id, name, campaign_objective, ad_type, banner_size, pricing_model,
      title, description, call_to_action, destination_url, image_url, video_url,
      video_orientation, video_width, video_height, video_duration_sec, skip_after_seconds, close_after_seconds, allow_close_button,
      status, rejection_reason, bid_rate, max_bid_cap, daily_budget, total_budget, spent_budget,
      impressions, valid_clicks, invalid_impressions, invalid_clicks, conversions,
      priority_weight, quality_score, geo_targeting_mode, geo_target_countries, start_date, end_date,
      extra_data, created_at, updated_at
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,
      $8,$9,$10,$11,$12,$13,
      $14,$15,$16,$17,$18,$19,$20,
      $21,$22,$23,$24,$25,$26,$27,
      $28,$29,$30,$31,$32,
      $33,$34,$35,$36::jsonb,$37,$38,
      $39::jsonb,$40,$41
    )
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      campaign_objective = EXCLUDED.campaign_objective,
      ad_type = EXCLUDED.ad_type,
      banner_size = EXCLUDED.banner_size,
      pricing_model = EXCLUDED.pricing_model,
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      call_to_action = EXCLUDED.call_to_action,
      destination_url = EXCLUDED.destination_url,
      image_url = EXCLUDED.image_url,
      video_url = EXCLUDED.video_url,
      video_orientation = EXCLUDED.video_orientation,
      video_width = EXCLUDED.video_width,
      video_height = EXCLUDED.video_height,
      video_duration_sec = EXCLUDED.video_duration_sec,
      skip_after_seconds = EXCLUDED.skip_after_seconds,
      close_after_seconds = EXCLUDED.close_after_seconds,
      allow_close_button = EXCLUDED.allow_close_button,
      status = EXCLUDED.status,
      rejection_reason = EXCLUDED.rejection_reason,
      bid_rate = EXCLUDED.bid_rate,
      max_bid_cap = EXCLUDED.max_bid_cap,
      daily_budget = EXCLUDED.daily_budget,
      total_budget = EXCLUDED.total_budget,
      priority_weight = EXCLUDED.priority_weight,
      quality_score = EXCLUDED.quality_score,
      geo_targeting_mode = EXCLUDED.geo_targeting_mode,
      geo_target_countries = EXCLUDED.geo_target_countries,
      start_date = EXCLUDED.start_date,
      end_date = EXCLUDED.end_date,
      extra_data = (COALESCE(ad_campaigns.extra_data, '{}'::jsonb) - 'maxBidCap') || EXCLUDED.extra_data,
      updated_at = EXCLUDED.updated_at`,
    [
      String(item.id),
      String(item.advertiserId),
      String(item.name || item.title || 'Campaign'),
      String(item.campaignObjective || 'traffic'),
      String(item.adType || 'banner'),
      String(item.bannerSize || 'responsive'),
      String(item.pricingModel || 'cpm'),
      String(item.title || item.name || ''),
      String(item.description || ''),
      String(item.callToAction || ''),
      String(item.destinationUrl || ''),
      String(item.imageUrl || ''),
      String(item.videoUrl || ''),
      String(item.videoOrientation || 'auto'),
      toInt(item.videoWidth, 0),
      toInt(item.videoHeight, 0),
      toNum(item.videoDurationSec, 0),
      toInt(item.skipAfterSeconds, 5),
      toInt(item.closeAfterSeconds, 0),
      item.allowCloseButton !== false,
      String(item.status || 'pending_review'),
      String(item.rejectionReason || ''),
      roundMoney(toNum(item.bidRate, 1)),
      item.maxBidCap !== undefined && item.maxBidCap !== null ? roundMoney(toNum(item.maxBidCap)) : null,
      roundMoney(toNum(item.dailyBudget, 0)),
      roundMoney(toNum(item.totalBudget, 0)),
      roundMoney(toNum(item.spentBudget, 0)),
      toInt(item.impressions, 0),
      toInt(item.validClicks, 0),
      toInt(item.invalidImpressions, 0),
      toInt(item.invalidClicks, 0),
      toInt(item.conversions, 0),
      toNum(item.priorityWeight, 1),
      toNum(item.qualityScore, 80),
      String(item.geoTargetingMode || 'all'),
      JSON.stringify(Array.isArray(item.geoTargetCountries) ? item.geoTargetCountries : []),
      item.startDate ? String(item.startDate) : null,
      item.endDate ? String(item.endDate) : null,
      JSON.stringify(extra),
      toTimestampOrNull(item.createdAt) || new Date().toISOString(),
      toTimestampOrNull(item.updatedAt) || new Date().toISOString(),
    ]
  );
}

export async function pgInsertLedger(entry: Record<string, any>, runner?: SqlRunner): Promise<Record<string, any>> {
  const id = String(entry.id || genId('tx'));
  const createdAt = toTimestampOrNull(entry.createdAt) || new Date().toISOString();
  if (!runner && !hasDatabaseUrl()) return { ...entry, id, createdAt };
  const sqlRunner = runner || getPool();
  const extra = extractExtra(entry, [
    'id', 'userId', 'roleContext', 'type', 'amountUsd', 'platformFeeUsd',
    'balanceAfterUsd', 'referenceId', 'description', 'status', 'reconciliationId',
    'revenueValidationId', 'settlementBatchId', 'idempotencyKey', 'createdAt',
  ]);
  await sqlRunner.query(
    `INSERT INTO wallet_ledger (
      id, user_id, role_context, type, amount_usd, platform_fee_usd,
      balance_after_usd, reference_id, description, status,
      reconciliation_id, revenue_validation_id, settlement_batch_id, idempotency_key, extra_data, created_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16)
    ON CONFLICT (id) DO NOTHING`,
    [
      id,
      String(entry.userId),
      String(entry.roleContext || 'publisher'),
      String(entry.type),
      roundMoney(toNum(entry.amountUsd, 0)),
      roundMoney(toNum(entry.platformFeeUsd, 0)),
      roundMoney(toNum(entry.balanceAfterUsd, 0)),
      String(entry.referenceId || ''),
      String(entry.description || ''),
      String(entry.status || 'completed'),
      String(entry.reconciliationId || ''),
      String(entry.revenueValidationId || ''),
      String(entry.settlementBatchId || ''),
      String(entry.idempotencyKey || ''),
      JSON.stringify(extra),
      createdAt,
    ]
  );
  return { ...entry, id, createdAt };
}

export async function pgUpsertNotification(item: Record<string, any>, runner?: SqlRunner): Promise<void> {
  if (!item?.id || !item?.title) return;
  if (!runner && !hasDatabaseUrl()) return;
  const sqlRunner = runner || getPool();
  const extra = extractExtra(item, [
    'id', 'userId', 'type', 'title', 'message', 'roleContext', 'category', 'targetTab', 'relatedId', 'createdAt',
  ]);
  await sqlRunner.query(
    `INSERT INTO notifications (
      id, user_id, type, title, message, role_context, category, target_tab, related_id, extra_data, created_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11)
    ON CONFLICT (id) DO UPDATE SET
      user_id = EXCLUDED.user_id,
      title = EXCLUDED.title,
      message = EXCLUDED.message,
      type = EXCLUDED.type,
      role_context = EXCLUDED.role_context,
      category = EXCLUDED.category,
      target_tab = EXCLUDED.target_tab,
      related_id = EXCLUDED.related_id,
      extra_data = COALESCE(notifications.extra_data, '{}'::jsonb) || EXCLUDED.extra_data`,
    [
      String(item.id),
      String(item.userId || 'all'),
      String(item.type || 'system'),
      String(item.title),
      String(item.message || ''),
      String(item.roleContext || 'both'),
      String(item.category || 'system'),
      String(item.targetTab || ''),
      String(item.relatedId || ''),
      JSON.stringify(extra),
      toTimestampOrNull(item.createdAt) || new Date().toISOString(),
    ]
  );
}

export function evaluateCampaignCpcHealth(
  campaign: Record<string, any>,
  nowMs = Date.now(),
  thresholdDays = 7
): {
  campaignId: string;
  status: string;
  cpcLastUpdatedAt: string | null;
  baselineIso: string | null;
  baselineSource: 'cpc_last_updated_at' | 'created_at' | 'none';
  daysSince: number;
  isStale: boolean;
} {
  const campaignId = String(campaign?.id || '');
  const status = String(campaign?.status || '');
  const cpcIso = toTimestampOrNull(campaign?.cpcLastUpdatedAt);
  const createdIso = toTimestampOrNull(campaign?.createdAt);
  const baselineIso = cpcIso || createdIso || null;
  const baselineSource: 'cpc_last_updated_at' | 'created_at' | 'none' = cpcIso
    ? 'cpc_last_updated_at'
    : createdIso
    ? 'created_at'
    : 'none';
  const refMs = baselineIso ? Date.parse(baselineIso) : NaN;
  const daysSince = Number.isFinite(refMs)
    ? Math.max(0, Math.floor((nowMs - refMs) / 86400000))
    : 0;
  const isStale = status === 'active' && Number.isFinite(refMs) && daysSince > thresholdDays;
  return {
    campaignId,
    status,
    cpcLastUpdatedAt: cpcIso,
    baselineIso,
    baselineSource,
    daysSince,
    isStale,
  };
}

export async function pgResolveCampaignHealthNotifications(
  userId: string,
  campaignIds: string[],
  resolvedAt: string,
  runner?: SqlRunner
): Promise<string[]> {
  const cleanIds = Array.from(new Set(campaignIds.map((x) => String(x || '').trim()).filter(Boolean)));
  if (!userId || cleanIds.length === 0) return [];
  if (!runner && !hasDatabaseUrl()) return [];
  const sqlRunner = runner || getPool();
  const safeIso = toTimestampOrNull(resolvedAt) || new Date().toISOString();
  const res = await sqlRunner.query(
    `UPDATE notifications
     SET extra_data = COALESCE(extra_data, '{}'::jsonb) || jsonb_build_object(
       'isRead', true,
       'readAt', $3::text,
       'resolvedAt', $3::text,
       'status', 'archived'
     )
     WHERE user_id = $1
       AND related_id = ANY($2::text[])
       AND (id LIKE 'hlt_%' OR title ILIKE 'Campaign Health Alert:%')
     RETURNING id`,
    [String(userId), cleanIds, safeIso]
  );
  const resolvedIds = res.rows.map((r: any) => String(r.id)).filter(Boolean);
  for (const nid of resolvedIds) {
    await sqlRunner.query(
      `INSERT INTO notification_reads (user_id, notification_id, role_context, read_at)
       VALUES ($1, $2, 'advertiser', $3), ($1, $2, 'both', $3)
       ON CONFLICT (user_id, notification_id, role_context) DO NOTHING`,
      [String(userId), nid, safeIso]
    );
  }
  return resolvedIds;
}

export async function pgInsertAuditLog(entry: Record<string, any>, runner?: SqlRunner): Promise<void> {
  if (!entry?.id || !entry?.action) return;
  if (!runner && !hasDatabaseUrl()) return;
  const sqlRunner = runner || getPool();
  const extra = extractExtra(entry, ['id', 'actorId', 'actorRole', 'action', 'targetType', 'targetId', 'details', 'createdAt']);
  await sqlRunner.query(
    `INSERT INTO audit_logs (
      id, actor_id, actor_role, action, target_type, target_id, details, extra_data, created_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)
    ON CONFLICT (id) DO NOTHING`,
    [
      String(entry.id),
      String(entry.actorId || 'system'),
      String(entry.actorRole || 'admin'),
      String(entry.action),
      String(entry.targetType || ''),
      String(entry.targetId || ''),
      String(entry.details || ''),
      JSON.stringify(extra),
      toTimestampOrNull(entry.createdAt) || new Date().toISOString(),
    ]
  );
}

export async function pgUpsertIdentityVerification(rec: Record<string, any>, runner?: SqlRunner): Promise<void> {
  if (!rec?.id || !rec?.userId) return;
  if (!runner && !hasDatabaseUrl()) return;
  const sqlRunner = runner || getPool();
  const extra = extractExtra(rec, [
    'id', 'userId', 'username', 'email', 'nik', 'fullName', 'birthDate', 'address',
    'ktpImageUrl', 'selfieImageUrl', 'status', 'reviewedByType', 'reviewedById',
    'reviewNote', 'systemScore', 'systemDetectedSummary', 'faceMatched', 'createdAt', 'updatedAt',
  ]);
  await sqlRunner.query(
    `INSERT INTO identity_verifications (
      id, user_id, username, email, nik, full_name, birth_date, address,
      ktp_image_url, selfie_image_url, status, reviewed_by_type, reviewed_by_id,
      review_note, system_score, system_detected_summary, face_matched, extra_data, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19,$20)
    ON CONFLICT (id) DO UPDATE SET
      status = EXCLUDED.status,
      reviewed_by_type = EXCLUDED.reviewed_by_type,
      reviewed_by_id = EXCLUDED.reviewed_by_id,
      review_note = EXCLUDED.review_note,
      system_score = COALESCE(EXCLUDED.system_score, identity_verifications.system_score),
      system_detected_summary = CASE WHEN EXCLUDED.system_detected_summary <> '' THEN EXCLUDED.system_detected_summary ELSE identity_verifications.system_detected_summary END,
      face_matched = EXCLUDED.face_matched,
      ktp_image_url = CASE WHEN EXCLUDED.ktp_image_url <> '' THEN EXCLUDED.ktp_image_url ELSE identity_verifications.ktp_image_url END,
      selfie_image_url = CASE WHEN EXCLUDED.selfie_image_url <> '' THEN EXCLUDED.selfie_image_url ELSE identity_verifications.selfie_image_url END,
      extra_data = identity_verifications.extra_data || EXCLUDED.extra_data,
      updated_at = EXCLUDED.updated_at`,
    [
      String(rec.id),
      String(rec.userId),
      String(rec.username || ''),
      String(rec.email || ''),
      String(rec.nik || ''),
      String(rec.fullName || ''),
      String(rec.birthDate || ''),
      String(rec.address || ''),
      String(rec.ktpImageUrl || ''),
      String(rec.selfieImageUrl || ''),
      String(rec.status || 'pending'),
      String(rec.reviewedByType || 'system'),
      String(rec.reviewedById || ''),
      String(rec.reviewNote || ''),
      rec.systemScore !== undefined && rec.systemScore !== null ? toNum(rec.systemScore) : null,
      String(rec.systemDetectedSummary || ''),
      Boolean(rec.faceMatched),
      JSON.stringify(extra),
      toTimestampOrNull(rec.createdAt) || new Date().toISOString(),
      toTimestampOrNull(rec.updatedAt) || new Date().toISOString(),
    ]
  );
}

export async function pgUpsertSettings(settingsObj: Record<string, any>, runner?: SqlRunner): Promise<void> {
  if (!settingsObj || typeof settingsObj !== 'object') return;
  if (!runner && !hasDatabaseUrl()) return;
  const sqlRunner = runner || getPool();
  const updatedAt = toTimestampOrNull(settingsObj.updatedAt) || new Date().toISOString();
  await sqlRunner.query(
    `INSERT INTO settings (id, site_name, maintenance_mode, publisher_revenue_share_pct, min_withdrawal_idr, usd_to_idr_rate, data, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
     ON CONFLICT (id) DO UPDATE SET
       site_name = EXCLUDED.site_name,
       maintenance_mode = EXCLUDED.maintenance_mode,
       publisher_revenue_share_pct = EXCLUDED.publisher_revenue_share_pct,
       min_withdrawal_idr = EXCLUDED.min_withdrawal_idr,
       usd_to_idr_rate = EXCLUDED.usd_to_idr_rate,
       data = EXCLUDED.data,
       updated_at = EXCLUDED.updated_at`,
    [
      'public',
      String(settingsObj.siteName || 'SHORTLINKU'),
      Boolean(settingsObj.maintenanceMode),
      toNum(settingsObj.publisherRevenueSharePct, 70),
      toNum(settingsObj.minWithdrawalIdr, 50000),
      toNum(settingsObj.usdToIdrRate, 16000),
      JSON.stringify({ ...settingsObj, id: 'public', updatedAt }),
      updatedAt,
    ]
  );
}

export interface NeonTestimonialItem {
  id: string;
  name: string;
  role: string;
  company: string;
  quote: string;
  avatarUrl: string;
  rating: number;
  enabled: boolean;
  slotOrder?: number;
  updatedAt: string;
}

export function hasPopulatedTestimonials(rawList: unknown): boolean {
  if (!Array.isArray(rawList) || rawList.length === 0) return false;
  return rawList.some(
    (item: any) =>
      item &&
      typeof item === 'object' &&
      (String(item.name || '').trim().length > 0 || String(item.quote || '').trim().length > 0)
  );
}

export function mapDedicatedTestimonialRow(
  row: Record<string, any>,
  idx = 0
): NeonTestimonialItem & { slotOrder: number } {
  const extra = row?.extra_data && typeof row.extra_data === 'object' ? row.extra_data : {};
  const src = { ...extra, ...row };

  const pickFirstStr = (keys: string[]): string => {
    for (const k of keys) {
      if (src[k] !== undefined && src[k] !== null && String(src[k]).trim() !== '') {
        return String(src[k]).trim();
      }
    }
    return '';
  };

  const pickBool = (keys: string[], fallback = true): boolean => {
    for (const k of keys) {
      if (src[k] !== undefined && src[k] !== null) {
        const v = src[k];
        if (typeof v === 'boolean') return v;
        const s = String(v).trim().toLowerCase();
        if (s === 'false' || s === '0' || s === 'no' || s === 'inactive' || s === 'draft') return false;
        if (s === 'true' || s === '1' || s === 'yes' || s === 'active' || s === 'published') return true;
      }
    }
    return fallback;
  };

  const id = pickFirstStr(['id', 'testimonial_id', 'testimonialId']) || `tst_slot_${idx + 1}`;
  const name = pickFirstStr([
    'name',
    'fullName',
    'full_name',
    'authorName',
    'author_name',
    'author',
    'userName',
    'user_name',
    'displayName',
    'display_name',
  ]);
  const role = pickFirstStr([
    'role',
    'userRole',
    'user_role',
    'title',
    'jobTitle',
    'job_title',
    'positionLabel',
    'position_label',
    'subtitle',
  ]);
  const company = pickFirstStr([
    'company',
    'organization',
    'media',
    'brand',
    'institution',
    'affiliation',
  ]);
  const quote = pickFirstStr([
    'quote',
    'content',
    'message',
    'testimonial',
    'text',
    'comment',
    'review',
    'description',
    'body',
  ]);
  const avatarUrl = pickFirstStr([
    'avatarUrl',
    'avatar_url',
    'photoUrl',
    'photo_url',
    'photo',
    'imageUrl',
    'image_url',
    'image',
    'avatar',
    'profilePhoto',
    'profile_photo',
    'profileImage',
    'profile_image',
    'picture',
  ]);

  const rawRating = Number(src.rating ?? src.stars ?? src.score ?? 5);
  const rating = Number.isFinite(rawRating) ? Math.min(5, Math.max(1, Math.round(rawRating))) : 5;
  const enabled = pickBool(
    ['enabled', 'isActive', 'is_active', 'isPublished', 'is_published', 'published', 'active', 'visible'],
    true
  );

  let slotOrder = idx + 1;
  for (const ok of ['slot', 'slot_index', 'slotIndex', 'sort_order', 'sortOrder', 'order_index', 'orderIndex', 'order', 'position']) {
    if (src[ok] !== undefined && src[ok] !== null && Number.isFinite(Number(src[ok]))) {
      slotOrder = Number(src[ok]);
      break;
    }
  }

  const updatedAt =
    toTimestampOrNull(src.updatedAt ?? src.updated_at ?? src.createdAt ?? src.created_at) ||
    new Date().toISOString();

  return {
    id: id.slice(0, 64),
    name: name.slice(0, 120),
    role: role.slice(0, 120),
    company: company.slice(0, 120),
    quote: quote.slice(0, 1000),
    avatarUrl: avatarUrl.slice(0, 120000),
    rating,
    enabled,
    slotOrder,
    updatedAt,
  };
}

interface DiscoveredColumnMeta {
  columnName: string;
  dataType: string;
  isNullable: boolean;
  hasDefault: boolean;
}

export async function pgDiscoverTestimonialTable(runner?: SqlRunner): Promise<{
  tableName: string | null;
  columns: DiscoveredColumnMeta[];
}> {
  if (!runner && !hasDatabaseUrl()) return { tableName: null, columns: [] };
  const sqlRunner = runner || getPool();
  const tRes = await sqlRunner.query(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = 'public'
       AND LOWER(table_name) IN ('testimonial', 'testimonials', 'public_testimonial', 'public_testimonials')`
  );
  const names = tRes.rows
    .map((r: any) => String(r.table_name || '').trim())
    .filter((t: string) => /^[a-zA-Z0-9_]+$/.test(t));

  if (names.length === 0) return { tableName: null, columns: [] };

  const priority = ['Testimonial', 'testimonial', 'testimonials', 'public_testimonial', 'public_testimonials'];
  names.sort((a: string, b: string) => {
    const ia = priority.indexOf(a);
    const ib = priority.indexOf(b);
    const pa = ia >= 0 ? ia : priority.findIndex((p) => p.toLowerCase() === a.toLowerCase());
    const pb = ib >= 0 ? ib : priority.findIndex((p) => p.toLowerCase() === b.toLowerCase());
    return (pa >= 0 ? pa : 99) - (pb >= 0 ? pb : 99);
  });

  const chosen = names[0];
  const cRes = await sqlRunner.query(
    `SELECT column_name, data_type, is_nullable, column_default
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1
     ORDER BY ordinal_position ASC`,
    [chosen]
  );

  const columns: DiscoveredColumnMeta[] = cRes.rows
    .map((r: any) => ({
      columnName: String(r.column_name || '').trim(),
      dataType: String(r.data_type || '').toLowerCase(),
      isNullable: String(r.is_nullable || '').toUpperCase() === 'YES',
      hasDefault: r.column_default !== null && r.column_default !== undefined,
    }))
    .filter((c: DiscoveredColumnMeta) => /^[a-zA-Z0-9_]+$/.test(c.columnName));

  return { tableName: chosen, columns };
}

export async function pgLoadTestimonialsFromDedicatedTable(runner?: SqlRunner): Promise<{
  tableName: string | null;
  items: NeonTestimonialItem[];
}> {
  if (!runner && !hasDatabaseUrl()) return { tableName: null, items: [] };
  const sqlRunner = runner || getPool();
  try {
    const { tableName, columns } = await pgDiscoverTestimonialTable(sqlRunner);
    if (!tableName) return { tableName: null, items: [] };

    const colNames = columns.map((c) => c.columnName);
    const orderCandidates = [
      'slot',
      'slot_index',
      'slotIndex',
      'sort_order',
      'sortOrder',
      'order_index',
      'orderIndex',
      'order',
      'position',
      'created_at',
      'createdAt',
      'id',
    ];
    const orderCol = orderCandidates.find((cand) => colNames.includes(cand));
    const orderClause = orderCol ? `ORDER BY "${orderCol}" ASC NULLS LAST` : '';

    const dataRes = await sqlRunner.query(
      `SELECT * FROM "${tableName}" ${orderClause} LIMIT 25`
    );

    const mapped = dataRes.rows
      .map((row: Record<string, any>, idx: number) => mapDedicatedTestimonialRow(row, idx))
      .filter((item) => item.name.length > 0 || item.quote.length > 0 || item.avatarUrl.length > 0)
      .sort((a, b) => a.slotOrder - b.slotOrder)
      .slice(0, 5)
      .map(({ slotOrder: _slotOrder, ...rest }) => rest);

    return { tableName, items: mapped };
  } catch (err: any) {
    console.warn('[pg] Non-fatal pgLoadTestimonialsFromDedicatedTable warning:', err?.message || err);
    return { tableName: null, items: [] };
  }
}

export async function hydrateSettingsWithNeonTestimonials(
  rawSettings: Record<string, any> | null | undefined,
  runner?: SqlRunner
): Promise<Record<string, any>> {
  const base = rawSettings && typeof rawSettings === 'object' ? { ...rawSettings } : {};
  if (!runner && !hasDatabaseUrl()) return base;

  const existingList: any[] = Array.isArray(base.testimonials) ? base.testimonials : [];
  const hasSettingsPopulated = hasPopulatedTestimonials(existingList);
  const allFiveComplete =
    existingList.length === 5 &&
    existingList.every(
      (t) =>
        t &&
        String(t.name || '').trim().length > 0 &&
        String(t.quote || '').trim().length > 0 &&
        String(t.avatarUrl || '').trim().length > 0 &&
        Number(t.rating) === 5 &&
        Boolean(t.verificationStatus)
    );

  if (allFiveComplete) {
    return base;
  }

  // First try canonical homepage_testimonials table (non-destructive 5-slot guarantee)
  try {
    const canonicalSlots = await pgEnsureFiveTestimonialSlots(runner);
    if (Array.isArray(canonicalSlots) && canonicalSlots.length === 5 && hasPopulatedTestimonials(canonicalSlots)) {
      return {
        ...base,
        testimonials: canonicalSlots,
        testimonialsSourceTable: 'homepage_testimonials',
      };
    }
  } catch {
    // Fallback below if homepage_testimonials table isn't available yet (e.g. minimal mock runner)
  }

  const hasMissingAvatar =
    hasSettingsPopulated &&
    existingList.some(
      (t) => t && (String(t.name || '').trim() || String(t.quote || '').trim()) && !String(t.avatarUrl || '').trim()
    );

  if (hasSettingsPopulated && !hasMissingAvatar) {
    return {
      ...base,
      testimonials: mergeTestimonialSlotsNonDestructively(existingList),
    };
  }

  const { tableName, items } = await pgLoadTestimonialsFromDedicatedTable(runner);
  if (items.length === 0) {
    return hasSettingsPopulated
      ? base
      : {
          ...base,
          testimonials: mergeTestimonialSlotsNonDestructively([]),
        };
  }

  if (!hasSettingsPopulated) {
    return {
      ...base,
      testimonials: mergeTestimonialSlotsNonDestructively(items.slice(0, 5)),
      ...(tableName ? { testimonialsSourceTable: tableName } : {}),
    };
  }

  // Enrich any missing avatarUrl in existing settings slots using matching Neon Testimonial rows
  const byId = new Map(items.map((it) => [it.id, it]));
  const byName = new Map(
    items.filter((it) => it.name).map((it) => [it.name.trim().toLowerCase(), it])
  );
  const enriched = existingList.slice(0, 5).map((slot: any) => {
    if (!slot || typeof slot !== 'object') return slot;
    if (String(slot.avatarUrl || '').trim()) return slot;
    const match =
      byId.get(String(slot.id || '')) ||
      byName.get(String(slot.name || '').trim().toLowerCase());
    if (match && match.avatarUrl) {
      return { ...slot, avatarUrl: match.avatarUrl };
    }
    return slot;
  });

  return {
    ...base,
    testimonials: mergeTestimonialSlotsNonDestructively(enriched),
  };
}

export async function pgSyncTestimonialsToDedicatedTable(
  testimonials: Record<string, any>[],
  runner?: SqlRunner
): Promise<{ synced: boolean; tableName: string | null; count: number }> {
  if (!Array.isArray(testimonials)) return { synced: false, tableName: null, count: 0 };
  if (!runner && !hasDatabaseUrl()) return { synced: false, tableName: null, count: 0 };
  const sqlRunner = runner || getPool();

  try {
    const { tableName, columns } = await pgDiscoverTestimonialTable(sqlRunner);
    if (!tableName || columns.length === 0) {
      return { synced: false, tableName: null, count: 0 };
    }

    const colMap = new Map(columns.map((c) => [c.columnName.toLowerCase(), c]));
    const findCol = (candidates: string[]): DiscoveredColumnMeta | undefined => {
      for (const c of candidates) {
        const exact = columns.find((col) => col.columnName === c);
        if (exact) return exact;
      }
      for (const c of candidates) {
        const lower = colMap.get(c.toLowerCase());
        if (lower) return lower;
      }
      return undefined;
    };

    const idCol = findCol(['id', 'testimonial_id', 'testimonialId']);
    if (!idCol) {
      return { synced: false, tableName, count: 0 };
    }

    const nameCol = findCol(['name', 'fullName', 'full_name', 'authorName', 'author_name', 'author', 'userName', 'user_name']);
    const roleCol = findCol(['role', 'userRole', 'user_role', 'title', 'jobTitle', 'job_title', 'positionLabel', 'position_label']);
    const companyCol = findCol(['company', 'organization', 'media', 'brand', 'institution']);
    const quoteCol = findCol(['quote', 'content', 'message', 'testimonial', 'text', 'comment', 'review', 'description']);
    const avatarCol = findCol(['avatarUrl', 'avatar_url', 'photoUrl', 'photo_url', 'photo', 'imageUrl', 'image_url', 'image', 'avatar', 'profilePhoto', 'profile_photo']);
    const ratingCol = findCol(['rating', 'stars', 'score']);
    const enabledCol = findCol(['enabled', 'isActive', 'is_active', 'isPublished', 'is_published', 'published', 'active', 'visible']);
    const orderCol = findCol(['slot', 'slot_index', 'slotIndex', 'sort_order', 'sortOrder', 'order_index', 'orderIndex', 'order', 'position']);
    const updatedAtCol = findCol(['updatedAt', 'updated_at']);
    const createdAtCol = findCol(['createdAt', 'created_at']);

    let syncedCount = 0;
    const nowIso = new Date().toISOString();

    for (let idx = 0; idx < Math.min(5, testimonials.length); idx += 1) {
      const slot = testimonials[idx] || {};
      const slotId = String(slot.id || `tst_slot_${idx + 1}`).trim();
      const hasContent =
        String(slot.name || '').trim().length > 0 ||
        String(slot.quote || '').trim().length > 0;
      if (!slotId) continue;

      const assignCols: Array<{ col: DiscoveredColumnMeta; val: any }> = [];
      if (nameCol) assignCols.push({ col: nameCol, val: String(slot.name || '').trim() });
      if (roleCol) assignCols.push({ col: roleCol, val: String(slot.role || '').trim() });
      if (companyCol) assignCols.push({ col: companyCol, val: String(slot.company || '').trim() });
      if (quoteCol) assignCols.push({ col: quoteCol, val: String(slot.quote || '').trim() });
      if (avatarCol) assignCols.push({ col: avatarCol, val: String(slot.avatarUrl || '').trim() });
      if (ratingCol) assignCols.push({ col: ratingCol, val: Math.min(5, Math.max(1, Math.round(Number(slot.rating) || 5))) });
      if (enabledCol) assignCols.push({ col: enabledCol, val: slot.enabled !== false && hasContent });
      if (orderCol) assignCols.push({ col: orderCol, val: idx + 1 });
      if (updatedAtCol) assignCols.push({ col: updatedAtCol, val: String(slot.updatedAt || nowIso) });

      if (assignCols.length === 0) continue;

      const setClause = assignCols
        .map((entry, i) => `"${entry.col.columnName}" = $${i + 2}`)
        .join(', ');
      const updateVals = [slotId, ...assignCols.map((e) => e.val)];

      const updRes = await sqlRunner.query(
        `UPDATE "${tableName}" SET ${setClause} WHERE "${idCol.columnName}"::text = $1`,
        updateVals
      );

      if ((updRes.rowCount || 0) > 0) {
        syncedCount += 1;
        continue;
      }

      if (!hasContent) continue;

      // Only insert if all required NOT NULL columns without default are covered
      const insertEntries: Array<{ colName: string; val: any }> = [
        ...(idCol.hasDefault ? [] : [{ colName: idCol.columnName, val: slotId }]),
        ...assignCols.map((e) => ({ colName: e.col.columnName, val: e.val })),
        ...(createdAtCol && !createdAtCol.hasDefault
          ? [{ colName: createdAtCol.columnName, val: nowIso }]
          : []),
      ];
      if (!idCol.hasDefault || idCol.dataType.includes('text') || idCol.dataType.includes('char')) {
        if (!insertEntries.some((e) => e.colName === idCol.columnName)) {
          insertEntries.unshift({ colName: idCol.columnName, val: slotId });
        }
      }

      const covered = new Set(insertEntries.map((e) => e.colName));
      const missingRequired = columns.some(
        (c) => !c.isNullable && !c.hasDefault && !covered.has(c.columnName)
      );
      if (missingRequired) continue;

      const colSql = insertEntries.map((e) => `"${e.colName}"`).join(', ');
      const placeholders = insertEntries.map((_, i) => `$${i + 1}`).join(', ');
      await sqlRunner.query(
        `INSERT INTO "${tableName}" (${colSql}) VALUES (${placeholders})`,
        insertEntries.map((e) => e.val)
      );
      syncedCount += 1;
    }

    return { synced: true, tableName, count: syncedCount };
  } catch (err: any) {
    console.warn('[pg] Non-fatal pgSyncTestimonialsToDedicatedTable warning:', err?.message || err);
    return { synced: false, tableName: null, count: 0 };
  }
}

export function mapHomepageTestimonialRow(row: Record<string, any>): PublicTestimonial {
  const slotIndex = Math.min(5, Math.max(1, toInt(row.slot_index, resolveSlotIndex(String(row.id || ''), 0))));
  const media = String(row.media || row.company || '').trim();
  const avatarUrl = String(row.avatar_url || '').trim();
  const verificationStatus = normalizeVerificationStatus(row.verification_status, 'ai_sample');
  return {
    id: `tst_slot_${slotIndex}`,
    slotIndex,
    name: String(row.name || '').trim(),
    role: String(row.role || '').trim(),
    media,
    company: String(row.company || media).trim(),
    quote: String(row.quote || '').trim(),
    avatarUrl,
    avatarSource: normalizeAvatarSource(row.avatar_source, avatarUrl),
    rating: 5,
    enabled: row.enabled !== false,
    verificationStatus,
    publicationApproved: row.publication_approved !== false,
    isSampleIllustration:
      typeof row.is_sample_illustration === 'boolean'
        ? row.is_sample_illustration
        : verificationStatus === 'ai_sample',
    version: Math.max(1, toInt(row.version, 1)),
    syncStatus: normalizeSyncStatus(row.sync_status, 'pending_firebase'),
    ...(row.last_synced_neon_at ? { lastSyncedNeonAt: new Date(row.last_synced_neon_at).toISOString() } : {}),
    ...(row.last_synced_firebase_at
      ? { lastSyncedFirebaseAt: new Date(row.last_synced_firebase_at).toISOString() }
      : {}),
    ...(row.sync_error ? { syncError: String(row.sync_error) } : {}),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

async function pgSyncSettingsTestimonialsJsonb(
  slots: PublicTestimonial[],
  sqlRunner: SqlRunner
): Promise<void> {
  const nowIso = new Date().toISOString();
  const compact = slots.slice(0, 5).map((s, idx) => normalizeTestimonialSlot(s, idx, nowIso));
  const res = await sqlRunner.query(`SELECT data FROM settings WHERE id = 'public' LIMIT 1`);
  if (res.rows.length > 0 && res.rows[0]?.data && typeof res.rows[0].data === 'object') {
    const nextData = {
      ...res.rows[0].data,
      testimonials: compact,
      updatedAt: nowIso,
    };
    await sqlRunner.query(
      `UPDATE settings SET data = $1::jsonb, updated_at = $2 WHERE id = 'public'`,
      [JSON.stringify(nextData), nowIso]
    );
  }
}

export async function pgEnsureFiveTestimonialSlots(runner?: SqlRunner): Promise<PublicTestimonial[]> {
  if (!runner && !hasDatabaseUrl()) {
    return INITIAL_FIVE_TESTIMONIAL_SLOTS.map((s) => ({ ...s, updatedAt: new Date().toISOString() }));
  }
  const sqlRunner = runner || getPool();

  const existingRes = await sqlRunner.query(
    `SELECT * FROM homepage_testimonials ORDER BY slot_index ASC`
  );
  const bySlot = new Map<number, PublicTestimonial>();
  for (const r of existingRes.rows) {
    const mapped = mapHomepageTestimonialRow(r);
    if (mapped.slotIndex && mapped.slotIndex >= 1 && mapped.slotIndex <= 5) {
      bySlot.set(mapped.slotIndex, mapped);
    }
  }

  // Check if all 5 slots already exist and are populated cleanly — fast return, zero auto-reset!
  if (
    bySlot.size === 5 &&
    [1, 2, 3, 4, 5].every((idx) => !isTestimonialSlotEmpty(bySlot.get(idx)))
  ) {
    return [1, 2, 3, 4, 5].map((idx) => bySlot.get(idx)!);
  }

  // Harvest any pre-existing data from legacy "Testimonial" table and settings.testimonials JSONB
  let legacyItems: any[] = [];
  if (bySlot.size < 5) {
    const legacy = await pgLoadTestimonialsFromDedicatedTable(sqlRunner).catch(() => ({
      tableName: null,
      items: [],
    }));
    if (Array.isArray(legacy.items)) legacyItems = legacy.items;
  }
  let settingsItems: any[] = [];
  try {
    const sRes = await sqlRunner.query(`SELECT data->'testimonials' AS t FROM settings WHERE id = 'public' LIMIT 1`);
    if (Array.isArray(sRes.rows[0]?.t)) settingsItems = sRes.rows[0].t;
  } catch {
    // ignore
  }

  const nowIso = new Date().toISOString();
  const candidates: PublicTestimonial[] = [1, 2, 3, 4, 5].map((slotIdx, zeroIdx) => {
    const fromTable = bySlot.get(slotIdx);
    if (fromTable && !isTestimonialSlotEmpty(fromTable)) {
      return fromTable;
    }
    const fromLegacy = legacyItems[zeroIdx];
    const fromSettings = settingsItems[zeroIdx];
    const picked =
      fromLegacy && !isTestimonialSlotEmpty(fromLegacy)
        ? fromLegacy
        : fromSettings && !isTestimonialSlotEmpty(fromSettings)
        ? fromSettings
        : null;
    if (picked) {
      const normalized = normalizeTestimonialSlot(
        {
          ...picked,
          id: `tst_slot_${slotIdx}`,
          slotIndex: slotIdx,
          rating: 5,
        },
        zeroIdx,
        nowIso
      );
      if (!normalized.avatarUrl) {
        normalized.avatarUrl = INITIAL_FIVE_TESTIMONIAL_SLOTS[zeroIdx].avatarUrl;
        normalized.avatarSource = 'ai_generated_asset';
      }
      return normalized;
    }
    return {
      ...INITIAL_FIVE_TESTIMONIAL_SLOTS[zeroIdx],
      updatedAt: nowIso,
    };
  });

  const finalSlots = mergeTestimonialSlotsNonDestructively(candidates, nowIso);

  // Persist ONLY missing or empty slots without ever overwriting populated edited slots
  for (const slot of finalSlots) {
    const slotNum = slot.slotIndex || resolveSlotIndex(slot.id, 0);
    const existingRow = bySlot.get(slotNum);
    if (existingRow && !isTestimonialSlotEmpty(existingRow)) {
      continue;
    }
    await sqlRunner.query(
      `INSERT INTO homepage_testimonials (
         id, slot_index, name, role, media, company, quote, avatar_url, avatar_source,
         rating, enabled, verification_status, publication_approved, is_sample_illustration,
         version, sync_status, last_synced_neon_at, updated_by, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,5,$10,$11,$12,$13,$14,$15,$16,'auto_seed_once',$16,$16)
       ON CONFLICT (id) DO UPDATE SET
         name = CASE WHEN TRIM(homepage_testimonials.name) = '' AND TRIM(homepage_testimonials.quote) = '' THEN EXCLUDED.name ELSE homepage_testimonials.name END,
         role = CASE WHEN TRIM(homepage_testimonials.name) = '' AND TRIM(homepage_testimonials.quote) = '' THEN EXCLUDED.role ELSE homepage_testimonials.role END,
         media = CASE WHEN TRIM(homepage_testimonials.name) = '' AND TRIM(homepage_testimonials.quote) = '' THEN EXCLUDED.media ELSE homepage_testimonials.media END,
         company = CASE WHEN TRIM(homepage_testimonials.name) = '' AND TRIM(homepage_testimonials.quote) = '' THEN EXCLUDED.company ELSE homepage_testimonials.company END,
         quote = CASE WHEN TRIM(homepage_testimonials.name) = '' AND TRIM(homepage_testimonials.quote) = '' THEN EXCLUDED.quote ELSE homepage_testimonials.quote END,
         avatar_url = CASE WHEN TRIM(homepage_testimonials.avatar_url) = '' THEN EXCLUDED.avatar_url ELSE homepage_testimonials.avatar_url END,
         avatar_source = CASE WHEN TRIM(homepage_testimonials.avatar_url) = '' THEN EXCLUDED.avatar_source ELSE homepage_testimonials.avatar_source END,
         rating = 5,
         updated_at = EXCLUDED.updated_at`,
      [
        slot.id,
        slotNum,
        slot.name,
        slot.role,
        slot.media || slot.company || '',
        slot.company || slot.media || '',
        slot.quote,
        slot.avatarUrl || '',
        slot.avatarSource || 'ai_generated_asset',
        slot.enabled !== false,
        slot.verificationStatus || 'ai_sample',
        slot.publicationApproved !== false,
        slot.isSampleIllustration !== false,
        slot.version || 1,
        slot.syncStatus || 'pending_firebase',
        nowIso,
      ]
    );
  }

  const refreshed = await sqlRunner.query(`SELECT * FROM homepage_testimonials ORDER BY slot_index ASC`);
  const mappedAll = refreshed.rows.map(mapHomepageTestimonialRow);
  await pgSyncSettingsTestimonialsJsonb(mappedAll, sqlRunner).catch(() => {});
  await pgSyncTestimonialsToDedicatedTable(mappedAll, sqlRunner).catch(() => {});
  return mappedAll;
}

export async function pgGetSingleTestimonialSlot(
  slotId: string,
  runner?: SqlRunner
): Promise<PublicTestimonial | null> {
  if (!/^tst_slot_[1-5]$/.test(String(slotId || '').trim())) return null;
  if (!runner && !hasDatabaseUrl()) {
    return INITIAL_FIVE_TESTIMONIAL_SLOTS.find((s) => s.id === slotId) || null;
  }
  const sqlRunner = runner || getPool();
  await pgEnsureFiveTestimonialSlots(sqlRunner);
  const res = await sqlRunner.query(
    `SELECT * FROM homepage_testimonials WHERE id = $1 LIMIT 1`,
    [slotId]
  );
  return res.rows.length > 0 ? mapHomepageTestimonialRow(res.rows[0]) : null;
}

export async function pgSaveSingleTestimonialSlot(
  slotId: string,
  patch: Partial<PublicTestimonial>,
  opts: {
    actorId?: string;
    idempotencyKey?: string;
  } = {}
): Promise<{
  slot: PublicTestimonial;
  slots: PublicTestimonial[];
  outboxId: string;
  idempotentReplay: boolean;
}> {
  if (!/^tst_slot_[1-5]$/.test(String(slotId || '').trim())) {
    throw new Error('ID slot testimoni tidak valid (harus tst_slot_1 s.d. tst_slot_5).');
  }
  const slotNum = resolveSlotIndex(slotId, 0);
  const actorId = String(opts.actorId || 'admin').slice(0, 128);
  const idemKey = String(opts.idempotencyKey || `${slotId}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`).slice(0, 128);

  return withTransaction(async (client) => {
    // Check idempotency key first so retries never duplicate mutations
    const existingOutbox = await client.query(
      `SELECT id, slot_id, payload FROM testimonial_sync_outbox WHERE idempotency_key = $1 LIMIT 1`,
      [idemKey]
    );
    if (existingOutbox.rows.length > 0) {
      const all = await pgEnsureFiveTestimonialSlots(client);
      const found = all.find((s) => s.id === slotId) || all[slotNum - 1];
      return {
        slot: found,
        slots: all,
        outboxId: String(existingOutbox.rows[0].id),
        idempotentReplay: true,
      };
    }

    await pgEnsureFiveTestimonialSlots(client);
    const curRes = await client.query(
      `SELECT * FROM homepage_testimonials WHERE id = $1 FOR UPDATE`,
      [slotId]
    );
    const current = curRes.rows.length > 0
      ? mapHomepageTestimonialRow(curRes.rows[0])
      : INITIAL_FIVE_TESTIMONIAL_SLOTS[slotNum - 1];

    const nowIso = new Date().toISOString();
    const nextMedia =
      patch.media !== undefined
        ? String(patch.media || '').trim().slice(0, 120)
        : patch.company !== undefined
        ? String(patch.company || '').trim().slice(0, 120)
        : current.media || current.company || '';
    const nextAvatar =
      patch.avatarUrl !== undefined
        ? String(patch.avatarUrl || '').trim().slice(0, 250000)
        : current.avatarUrl || '';
    const nextVerification =
      patch.verificationStatus !== undefined
        ? normalizeVerificationStatus(patch.verificationStatus, current.verificationStatus || 'ai_sample')
        : current.verificationStatus || 'ai_sample';
    const nextIsSample =
      typeof patch.isSampleIllustration === 'boolean'
        ? patch.isSampleIllustration
        : nextVerification === 'ai_sample';
    const nextVersion = Math.max(1, Number(current.version || 1) + 1);

    const nextSlot: PublicTestimonial = {
      id: slotId,
      slotIndex: slotNum,
      name: patch.name !== undefined ? String(patch.name || '').trim().slice(0, 120) : current.name,
      role: patch.role !== undefined ? String(patch.role || '').trim().slice(0, 120) : current.role,
      media: nextMedia,
      company: nextMedia,
      quote: patch.quote !== undefined ? String(patch.quote || '').trim().slice(0, 1000) : current.quote,
      avatarUrl: nextAvatar,
      avatarSource: normalizeAvatarSource(patch.avatarSource ?? current.avatarSource, nextAvatar),
      rating: 5, // Wajib selalu 5 bintang penuh
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled !== false,
      verificationStatus: nextVerification,
      publicationApproved:
        patch.publicationApproved !== undefined
          ? Boolean(patch.publicationApproved)
          : current.publicationApproved !== false,
      isSampleIllustration: nextIsSample,
      version: nextVersion,
      syncStatus: 'pending_firebase',
      lastSyncedNeonAt: nowIso,
      ...(current.lastSyncedFirebaseAt ? { lastSyncedFirebaseAt: current.lastSyncedFirebaseAt } : {}),
      syncError: '',
      updatedAt: nowIso,
    };

    if (!nextSlot.name || !nextSlot.role || !nextSlot.media || !nextSlot.quote) {
      throw new Error('Nama lengkap, peran, media, dan isi testimoni tidak boleh kosong.');
    }

    await client.query(
      `UPDATE homepage_testimonials
       SET name = $2,
           role = $3,
           media = $4,
           company = $5,
           quote = $6,
           avatar_url = $7,
           avatar_source = $8,
           rating = 5,
           enabled = $9,
           verification_status = $10,
           publication_approved = $11,
           is_sample_illustration = $12,
           version = $13,
           sync_status = 'pending_firebase',
           last_synced_neon_at = $14,
           sync_error = '',
           updated_by = $15,
           updated_at = $14
       WHERE id = $1`,
      [
        slotId,
        nextSlot.name,
        nextSlot.role,
        nextSlot.media,
        nextSlot.company,
        nextSlot.quote,
        nextSlot.avatarUrl || '',
        nextSlot.avatarSource || 'external_url',
        nextSlot.enabled !== false,
        nextSlot.verificationStatus,
        nextSlot.publicationApproved !== false,
        nextSlot.isSampleIllustration !== false,
        nextVersion,
        nowIso,
        actorId,
      ]
    );

    const outboxId = genId('tso');
    await client.query(
      `INSERT INTO testimonial_sync_outbox (
         id, slot_id, idempotency_key, target, operation, version, payload, status, created_at, updated_at
       ) VALUES ($1,$2,$3,'firebase','upsert',$4,$5::jsonb,'pending',$6,$6)`,
      [outboxId, slotId, idemKey, nextVersion, JSON.stringify(nextSlot), nowIso]
    );

    const allRes = await client.query(`SELECT * FROM homepage_testimonials ORDER BY slot_index ASC`);
    const allSlots = allRes.rows.map(mapHomepageTestimonialRow);
    await pgSyncSettingsTestimonialsJsonb(allSlots, client);
    await pgSyncTestimonialsToDedicatedTable(allSlots, client).catch(() => {});

    const updatedSlot = allSlots.find((s) => s.id === slotId) || nextSlot;
    return {
      slot: updatedSlot,
      slots: allSlots,
      outboxId,
      idempotentReplay: false,
    };
  });
}

export async function pgSaveTestimonialAvatarAsset(params: {
  slotId: string;
  mimeType: string;
  dataBase64: string;
  actorId?: string;
}): Promise<{ assetId: string; avatarUrl: string; slot: PublicTestimonial; slots: PublicTestimonial[]; outboxId: string }> {
  const { slotId, mimeType, dataBase64, actorId = 'admin' } = params;
  if (!/^tst_slot_[1-5]$/.test(slotId)) {
    throw new Error('ID slot testimoni tidak valid.');
  }
  const cleanBase64 = String(dataBase64 || '').replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
  const buf = Buffer.from(cleanBase64, 'base64');
  if (!buf.length || buf.length > 2 * 1024 * 1024) {
    throw new Error('Ukuran foto profil harus antara 1 byte hingga 2 MB.');
  }
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const assetId = `ta_${slotId}_${Date.now().toString(36)}_${sha256.slice(0, 8)}`;
  const nowIso = new Date().toISOString();

  await getPool().query(
    `INSERT INTO testimonial_assets (id, slot_id, mime_type, byte_size, sha256, data_base64, created_by, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8)`,
    [assetId, slotId, mimeType, buf.length, sha256, cleanBase64, actorId, nowIso]
  );

  const avatarUrl = `/api/public/testimonials/assets/${assetId}`;
  const saved = await pgSaveSingleTestimonialSlot(
    slotId,
    { avatarUrl, avatarSource: 'uploaded_vault' },
    { actorId, idempotencyKey: `avatar_${assetId}` }
  );

  return {
    assetId,
    avatarUrl,
    slot: saved.slot,
    slots: saved.slots,
    outboxId: saved.outboxId,
  };
}

export async function pgGetTestimonialAvatarAsset(
  assetId: string,
  runner?: SqlRunner
): Promise<{ id: string; mimeType: string; buffer: Buffer } | null> {
  if (!/^[a-zA-Z0-9_.-]{4,128}$/.test(String(assetId || ''))) return null;
  if (!runner && !hasDatabaseUrl()) return null;
  const sqlRunner = runner || getPool();
  const res = await sqlRunner.query(
    `SELECT id, mime_type, data_base64 FROM testimonial_assets WHERE id = $1 LIMIT 1`,
    [assetId]
  );
  if (res.rows.length === 0) return null;
  const row = res.rows[0];
  return {
    id: String(row.id),
    mimeType: String(row.mime_type || 'image/jpeg'),
    buffer: Buffer.from(String(row.data_base64 || ''), 'base64'),
  };
}

export async function pgAckTestimonialFirebaseSync(
  results: Array<{
    slotId: string;
    version?: number;
    ok: boolean;
    error?: string;
    syncedAt?: string;
  }>,
  runner?: SqlRunner
): Promise<PublicTestimonial[]> {
  if (!runner && !hasDatabaseUrl()) return [];
  const sqlRunner = runner || getPool();
  const nowIso = new Date().toISOString();

  for (const item of results) {
    if (!/^tst_slot_[1-5]$/.test(String(item.slotId || ''))) continue;
    const syncedAt = toTimestampOrNull(item.syncedAt) || nowIso;
    if (item.ok) {
      await sqlRunner.query(
        `UPDATE homepage_testimonials
         SET sync_status = 'synced',
             last_synced_firebase_at = $2,
             sync_error = '',
             updated_at = GREATEST(updated_at, $2::timestamptz)
         WHERE id = $1`,
        [item.slotId, syncedAt]
      );
      await sqlRunner.query(
        `UPDATE testimonial_sync_outbox
         SET status = 'completed',
             last_error = '',
             completed_at = $2,
             updated_at = $2
         WHERE slot_id = $1 AND status IN ('pending', 'failed')
           AND ($3::bigint IS NULL OR version <= $3::bigint)`,
        [item.slotId, syncedAt, item.version ? Math.trunc(item.version) : null]
      );
    } else {
      const errMsg = String(item.error || 'Gagal menyinkronkan ke Firebase Firestore.').slice(0, 500);
      await sqlRunner.query(
        `UPDATE homepage_testimonials
         SET sync_status = 'sync_error',
             sync_error = $2
         WHERE id = $1`,
        [item.slotId, errMsg]
      );
      await sqlRunner.query(
        `UPDATE testimonial_sync_outbox
         SET status = 'failed',
             attempts = attempts + 1,
             last_error = $2,
             next_retry_at = NOW() + INTERVAL '30 seconds',
             updated_at = $3
         WHERE slot_id = $1 AND status IN ('pending', 'failed')`,
        [item.slotId, errMsg, nowIso]
      );
    }
  }

  const all = await sqlRunner.query(`SELECT * FROM homepage_testimonials ORDER BY slot_index ASC`);
  return all.rows.map(mapHomepageTestimonialRow);
}

export async function pgGetTestimonialStorageHealth(runner?: SqlRunner): Promise<{
  neonConnected: boolean;
  slotCount: number;
  syncedSlots: number;
  pendingOutboxCount: number;
  failedOutboxCount: number;
  slots: PublicTestimonial[];
  legacyTableName: string | null;
}> {
  if (!runner && !hasDatabaseUrl()) {
    return {
      neonConnected: false,
      slotCount: 0,
      syncedSlots: 0,
      pendingOutboxCount: 0,
      failedOutboxCount: 0,
      slots: [],
      legacyTableName: null,
    };
  }
  const sqlRunner = runner || getPool();
  const slots = await pgEnsureFiveTestimonialSlots(sqlRunner);
  const outboxRes = await sqlRunner.query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_cnt,
       COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_cnt
     FROM testimonial_sync_outbox`
  );
  const legacy = await pgDiscoverTestimonialTable(sqlRunner).catch(() => ({
    tableName: null,
    columns: [],
  }));
  return {
    neonConnected: true,
    slotCount: slots.length,
    syncedSlots: slots.filter((s) => s.syncStatus === 'synced').length,
    pendingOutboxCount: toInt(outboxRes.rows[0]?.pending_cnt, 0),
    failedOutboxCount: toInt(outboxRes.rows[0]?.failed_cnt, 0),
    slots,
    legacyTableName: legacy.tableName,
  };
}

export async function pgRecoverTestimonialsFromFirebaseSnapshot(
  firebaseSlots: Record<string, any>[],
  actorId = 'admin',
  runner?: SqlRunner
): Promise<{ recoveredSlots: string[]; slots: PublicTestimonial[] }> {
  if (!Array.isArray(firebaseSlots) || firebaseSlots.length === 0) {
    const slots = await pgEnsureFiveTestimonialSlots(runner);
    return { recoveredSlots: [], slots };
  }
  const sqlRunner = runner || getPool();
  const currentSlots = await pgEnsureFiveTestimonialSlots(sqlRunner);
  const byId = new Map(currentSlots.map((s) => [s.id, s]));
  const recoveredSlots: string[] = [];
  const nowIso = new Date().toISOString();

  for (let i = 0; i < firebaseSlots.length; i += 1) {
    const raw = firebaseSlots[i];
    if (!raw || typeof raw !== 'object') continue;
    const norm = normalizeTestimonialSlot(raw, i, nowIso);
    const cur = byId.get(norm.id);
    const fbVer = Number(norm.version || 1);
    const curVer = Number(cur?.version || 1);
    const fbTs = Date.parse(String(norm.updatedAt || '')) || 0;
    const curTs = Date.parse(String(cur?.updatedAt || '')) || 0;

    if (!cur || isTestimonialSlotEmpty(cur) || fbVer > curVer || (fbVer === curVer && fbTs > curTs)) {
      const slotNum = resolveSlotIndex(norm.id, i);
      await sqlRunner.query(
        `INSERT INTO homepage_testimonials (
           id, slot_index, name, role, media, company, quote, avatar_url, avatar_source,
           rating, enabled, verification_status, publication_approved, is_sample_illustration,
           version, sync_status, last_synced_neon_at, last_synced_firebase_at, sync_error, updated_by, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,5,$10,$11,$12,$13,$14,'synced',$15,$15,'',$16,$15,$15)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           role = EXCLUDED.role,
           media = EXCLUDED.media,
           company = EXCLUDED.company,
           quote = EXCLUDED.quote,
           avatar_url = EXCLUDED.avatar_url,
           avatar_source = EXCLUDED.avatar_source,
           rating = 5,
           enabled = EXCLUDED.enabled,
           verification_status = EXCLUDED.verification_status,
           publication_approved = EXCLUDED.publication_approved,
           is_sample_illustration = EXCLUDED.is_sample_illustration,
           version = GREATEST(homepage_testimonials.version, EXCLUDED.version),
           sync_status = 'synced',
           last_synced_neon_at = $15,
           last_synced_firebase_at = $15,
           sync_error = '',
           updated_by = $16,
           updated_at = $15`,
        [
          norm.id,
          slotNum,
          norm.name,
          norm.role,
          norm.media || norm.company || '',
          norm.company || norm.media || '',
          norm.quote,
          norm.avatarUrl || INITIAL_FIVE_TESTIMONIAL_SLOTS[slotNum - 1].avatarUrl || '',
          norm.avatarSource || 'ai_generated_asset',
          norm.enabled !== false,
          norm.verificationStatus || 'ai_sample',
          norm.publicationApproved !== false,
          norm.isSampleIllustration !== false,
          Math.max(1, fbVer),
          nowIso,
          actorId,
        ]
      );
      recoveredSlots.push(norm.id);
    }
  }

  const finalRes = await sqlRunner.query(`SELECT * FROM homepage_testimonials ORDER BY slot_index ASC`);
  const finalSlots = finalRes.rows.map(mapHomepageTestimonialRow);
  if (recoveredSlots.length > 0) {
    await pgSyncSettingsTestimonialsJsonb(finalSlots, sqlRunner).catch(() => {});
    await pgSyncTestimonialsToDedicatedTable(finalSlots, sqlRunner).catch(() => {});
  }
  return { recoveredSlots, slots: finalSlots };
}

export async function pgUpsertKv(key: string, value: unknown, runner?: SqlRunner): Promise<void> {
  if (!runner && !hasDatabaseUrl()) return;
  const sqlRunner = runner || getPool();
  await sqlRunner.query(
    `INSERT INTO platform_state_kv (key, value, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET
       value = EXCLUDED.value,
       updated_at = NOW()`,
    [key, JSON.stringify(value ?? null)]
  );
}

export async function pgGetKv<T = any>(key: string): Promise<T | null> {
  if (!hasDatabaseUrl()) return null;
  const res = await query<{ value: T }>('SELECT value FROM platform_state_kv WHERE key = $1', [key]);
  return res.rows.length > 0 ? res.rows[0].value : null;
}

export interface TrafficValidationParentInput {
  id: string;
  nonce: string;
  idempotencyKey: string;
  eventScope: string;
  trafficSource: string;
  publisherId?: string;
  websiteId?: string;
  adUnitId?: string;
  campaignId?: string;
  advertiserId?: string;
  linkId?: string;
  sessionId?: string;
  ipHash?: string;
  country?: string;
  device?: string;
  referrerDomain?: string;
  signatureValid?: boolean;
  replayBlocked?: boolean;
  riskScore?: number;
  riskCategory?: string;
  validationStatus?: string;
  decision?: string;
  detectionReasons?: unknown[];
  metadata?: Record<string, any>;
  expiresAt?: string;
  createdAt?: string;
}

export async function txInsertTrafficValidationParent(
  runner: SqlRunner,
  input: TrafficValidationParentInput
): Promise<{ inserted: boolean; validationId: string | null }> {
  const id = String(input.id || '').trim();
  const nonce = String(input.nonce || '').trim();
  const idempotencyKey = String(input.idempotencyKey || '').trim();
  if (!id || !nonce || !idempotencyKey) {
    throw new Error('Invalid parent traffic_validations payload: id, nonce, and idempotencyKey are required');
  }
  const nowIso = new Date().toISOString();
  const createdAt = input.createdAt ? String(input.createdAt) : nowIso;
  const expiresAt = input.expiresAt ? String(input.expiresAt) : new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString();

  const res = await runner.query(
    `INSERT INTO traffic_validations (
      id, nonce, idempotency_key, event_scope, traffic_source, publisher_id, website_id, ad_unit_id,
      campaign_id, advertiser_id, link_id, session_id, ip_hash, country, device, referrer_domain,
      signature_valid, replay_blocked, risk_score, risk_category, validation_status, decision,
      detection_reasons, metadata, expires_at, created_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23::jsonb,$24::jsonb,$25,$26)
    ON CONFLICT DO NOTHING
    RETURNING id`,
    [
      id,
      nonce,
      idempotencyKey,
      String(input.eventScope || 'ad_serve'),
      String(input.trafficSource || 'ad_unit'),
      String(input.publisherId || ''),
      String(input.websiteId || ''),
      String(input.adUnitId || ''),
      String(input.campaignId || ''),
      String(input.advertiserId || ''),
      String(input.linkId || ''),
      String(input.sessionId || ''),
      String(input.ipHash || ''),
      String(input.country || 'ID'),
      String(input.device || 'desktop'),
      String(input.referrerDomain || ''),
      input.signatureValid !== false,
      Boolean(input.replayBlocked),
      toInt(input.riskScore, 0),
      String(input.riskCategory || 'valid'),
      String(input.validationStatus || 'validated'),
      String(input.decision || 'allow'),
      JSON.stringify(Array.isArray(input.detectionReasons) ? input.detectionReasons : []),
      JSON.stringify(input.metadata && typeof input.metadata === 'object' ? input.metadata : {}),
      expiresAt,
      createdAt,
    ]
  );

  if (res.rows.length > 0 && res.rows[0]?.id) {
    return { inserted: true, validationId: String(res.rows[0].id) };
  }
  return { inserted: false, validationId: null };
}

export async function pgBackfillMissingRevenueValidationParents(
  runner?: SqlRunner
): Promise<{ checked: number; backfilled: number }> {
  if (!runner && !hasDatabaseUrl()) return { checked: 0, backfilled: 0 };
  const exec = async (qRunner: SqlRunner) => {
    const orphans = await qRunner.query(
      `SELECT rv.id, rv.validation_id, rv.idempotency_key, rv.publisher_id, rv.advertiser_id, rv.campaign_id,
              rv.ad_unit_id, rv.link_id, rv.source_type, rv.risk_score, rv.status, rv.reason, rv.created_at
       FROM revenue_validations rv
       LEFT JOIN traffic_validations tv ON tv.id = rv.validation_id
       WHERE rv.validation_id IS NULL OR tv.id IS NULL
       ORDER BY rv.created_at ASC
       LIMIT 5000`
    );
    let backfilled = 0;
    for (const rv of orphans.rows) {
      const rvId = String(rv.id || '');
      if (!rvId) continue;
      const candidateId = rv.validation_id ? String(rv.validation_id) : `tv_bkf_${rvId}`;
      const bkfNonce = `bkf_${candidateId}`;
      const bkfIdem = `bkf_${String(rv.idempotency_key || rvId)}`;
      const srcType = String(rv.source_type || 'ad_impression');
      const scope = srcType === 'ad_click' ? 'ad_click' : srcType === 'link_click' ? 'short_link' : 'ad_impression';
      const trafficSrc = srcType === 'link_click' ? 'short_link' : 'ad_unit';
      const status = String(rv.status || 'validated');
      const riskScore = toInt(rv.risk_score, 0);
      const riskCat = status === 'rejected' || status === 'reversed' ? 'invalid' : status === 'pending_validation' ? 'suspicious' : 'valid';
      const decision = status === 'rejected' || status === 'reversed' ? 'block' : status === 'pending_validation' ? 'escrow_hold' : 'allow';
      const createdAt = rv.created_at ? new Date(rv.created_at).toISOString() : new Date().toISOString();

      const ins = await qRunner.query(
        `INSERT INTO traffic_validations (
          id, nonce, idempotency_key, event_scope, traffic_source, publisher_id, website_id, ad_unit_id,
          campaign_id, advertiser_id, link_id, session_id, ip_hash, country, device, referrer_domain,
          signature_valid, replay_blocked, risk_score, risk_category, validation_status, decision,
          detection_reasons, metadata, expires_at, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,'',$7,$8,$9,$10,'','','ID','desktop','',true,false,$11,$12,$13,$14,'[]'::jsonb,$15::jsonb,NOW() + INTERVAL '90 days',$16)
        ON CONFLICT DO NOTHING
        RETURNING id`,
        [
          candidateId,
          bkfNonce,
          bkfIdem,
          scope,
          trafficSrc,
          String(rv.publisher_id || ''),
          String(rv.ad_unit_id || ''),
          String(rv.campaign_id || ''),
          String(rv.advertiser_id || ''),
          String(rv.link_id || ''),
          riskScore,
          riskCat,
          status,
          decision,
          JSON.stringify({ backfilledForRevenueId: rvId, primaryReason: String(rv.reason || 'legacy_backfill') }),
          createdAt,
        ]
      );
      let resolvedId = ins.rows[0]?.id ? String(ins.rows[0].id) : '';
      if (!resolvedId) {
        const existing = await qRunner.query(
          `SELECT id FROM traffic_validations WHERE id = $1 OR idempotency_key = $2 LIMIT 1`,
          [candidateId, bkfIdem]
        );
        resolvedId = existing.rows[0]?.id ? String(existing.rows[0].id) : '';
      }
      if (resolvedId) {
        await qRunner.query(
          `UPDATE revenue_validations SET validation_id = $2 WHERE id = $1 AND (validation_id IS NULL OR validation_id <> $2)`,
          [rvId, resolvedId]
        );
        backfilled += 1;
      }
    }
    return { checked: orphans.rows.length, backfilled };
  };
  if (runner) return exec(runner);
  return withTransaction((client) => exec(client));
}

// --- Atomic SQL Financial & Operational Transactions ---
export async function txRecordClickAndCredit(params: {
  linkId: string;
  linkType: 'short' | 'direct';
  ownerId: string;
  visitor: {
    ipHash: string;
    country: string;
    device: string;
    browser: string;
    os: string;
    referrer: string;
    isValid: boolean;
    isBot: boolean;
    fraudReason: string;
  };
  cpmRate: number;
  earnedAmount: number;
  linkTitleOrCode?: string;
  escrowHold?: boolean;
  riskScore?: number;
  validationId?: string;
  idempotencyKey?: string;
  parentValidation?: TrafficValidationParentInput;
}): Promise<{
  clickRecord: Record<string, any>;
  updatedOwner?: Record<string, any>;
  deduplicated?: boolean;
  persistedValidationId?: string;
  revenueValidationId?: string;
}> {
  return runWithSchemaAutoHeal('txRecordClickAndCredit', () =>
    withTransaction(async (client) => {
    const now = new Date().toISOString();
    const clickId = genId('clk');
    const revId = genId('rev');
    const reconId = genId('recon');
    const isRealOwner = Boolean(params.ownerId && params.ownerId !== 'guest');
    const isEscrow = Boolean(params.escrowHold);
    const earned = params.visitor.isValid && isRealOwner ? roundMoney(toNum(params.earnedAmount, 0)) : 0;
    const revIdemKey = params.idempotencyKey
      ? params.idempotencyKey.startsWith('rev_')
        ? params.idempotencyKey
        : `rev_${params.idempotencyKey}`
      : `rev_clk_${clickId}`;
    let credited = false;
    let updatedOwner: Record<string, any> | undefined;

    // 1. Persist parent traffic_validations record FIRST inside this atomic transaction
    let persistedValidationId: string | null = null;
    if (params.parentValidation) {
      const tvRes = await txInsertTrafficValidationParent(client, params.parentValidation);
      if (!tvRes.inserted || !tvRes.validationId) {
        return {
          clickRecord: {
            id: clickId,
            linkId: params.linkId,
            linkType: params.linkType,
            ownerId: params.ownerId,
            ipHash: params.visitor.ipHash,
            country: params.visitor.country,
            device: params.visitor.device,
            browser: params.visitor.browser,
            os: params.visitor.os,
            referrer: params.visitor.referrer,
            isValid: false,
            isBot: params.visitor.isBot,
            fraudReason: 'duplicate_event_ignored',
            cpmRate: toNum(params.cpmRate, 0),
            earnedAmount: 0,
            credited: false,
            createdAt: now,
          },
          deduplicated: true,
        };
      }
      persistedValidationId = tvRes.validationId;
    } else if (params.validationId) {
      const tvCheck = await client.query<{ id: string }>('SELECT id FROM traffic_validations WHERE id = $1 LIMIT 1', [
        params.validationId,
      ]);
      if (tvCheck.rows.length === 0) {
        throw new Error(`Parent traffic_validations row missing for validation_id=${params.validationId}`);
      }
      persistedValidationId = String(tvCheck.rows[0].id);
    }

    // 2. Enforce duplicate payout guard on revenue_validations BEFORE mutating any balance or link counter
    if (params.visitor.isValid && isRealOwner && earned > 0) {
      if (!persistedValidationId) {
        throw new Error('Cannot insert revenue_validations without a persisted parent traffic_validations record');
      }
      const existingRev = await client.query<{ id: string }>(
        'SELECT id FROM revenue_validations WHERE idempotency_key = $1 LIMIT 1',
        [revIdemKey]
      );
      if (existingRev.rows.length > 0) {
        return {
          clickRecord: {
            id: clickId,
            linkId: params.linkId,
            linkType: params.linkType,
            ownerId: params.ownerId,
            ipHash: params.visitor.ipHash,
            country: params.visitor.country,
            device: params.visitor.device,
            browser: params.visitor.browser,
            os: params.visitor.os,
            referrer: params.visitor.referrer,
            isValid: false,
            isBot: params.visitor.isBot,
            fraudReason: 'duplicate_event_ignored',
            cpmRate: toNum(params.cpmRate, 0),
            earnedAmount: 0,
            credited: false,
            createdAt: now,
          },
          deduplicated: true,
          persistedValidationId,
        };
      }
    }

    if (params.linkType === 'short') {
      await client.query(
        `UPDATE short_links SET
           total_clicks = total_clicks + 1,
           valid_clicks = valid_clicks + $2,
           earnings = ROUND((earnings + $3)::numeric, 6),
           updated_at = $4
         WHERE id = $1`,
        [params.linkId, params.visitor.isValid && !isEscrow ? 1 : 0, isEscrow ? 0 : earned, now]
      );
    } else if (params.linkType === 'direct') {
      await client.query(
        `UPDATE direct_links SET
           total_clicks = total_clicks + 1,
           valid_clicks = valid_clicks + $2,
           earnings = ROUND((earnings + $3)::numeric, 6),
           updated_at = $4
         WHERE id = $1`,
        [params.linkId, params.visitor.isValid && !isEscrow ? 1 : 0, isEscrow ? 0 : earned, now]
      );
    }

    if (params.visitor.isValid && isRealOwner && earned > 0 && persistedValidationId) {
      const userRes = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [params.ownerId]);
      if (userRes.rows.length > 0) {
        if (isEscrow) {
          const revRes = await client.query<{ id: string }>(
            `INSERT INTO revenue_validations (
              id, validation_id, idempotency_key, publisher_id, advertiser_id, campaign_id, ad_unit_id, link_id,
              source_type, gross_advertiser_usd, publisher_amount_usd, platform_fee_usd, risk_score, status, reason, reconciliation_id, created_at, updated_at
            ) VALUES ($1,$2,$3,$4,'','','',$5,'link_click',0,$6,0,$7,'pending_validation',$8,$9,$10,$10)
            ON CONFLICT (idempotency_key) DO NOTHING
            RETURNING id`,
            [
              revId,
              persistedValidationId,
              revIdemKey,
              params.ownerId,
              params.linkId,
              earned,
              toInt(params.riskScore, 40),
              params.visitor.fraudReason || 'suspicious_traffic_escrow',
              reconId,
              now,
            ]
          );
          if (revRes.rows.length === 0) {
            throw new Error(`Duplicate revenue_validations idempotency_key blocked (${revIdemKey})`);
          }

          const uRes = await client.query(
            `UPDATE users SET
               escrow_balance = ROUND((escrow_balance + $2)::numeric, 6),
               updated_at = $3
             WHERE uid = $1
             RETURNING *`,
            [params.ownerId, earned, now]
          );
          updatedOwner = mapUserRow(uRes.rows[0]);
          credited = false;

          await pgInsertLedger(
            {
              id: genId('tx'),
              userId: params.ownerId,
              roleContext: 'publisher',
              type: 'publisher_earning',
              amountUsd: earned,
              platformFeeUsd: 0,
              balanceAfterUsd: updatedOwner.availableBalance,
              referenceId: params.linkId,
              reconciliationId: reconId,
              revenueValidationId: revId,
              description: `Pendapatan ditahan (Escrow Validasi) ${params.linkType === 'direct' ? 'Direct Link' : 'Shortlink'} (${params.visitor.country}/${params.visitor.device})`,
              status: 'pending',
              createdAt: now,
            },
            client
          );
        } else {
          const revRes = await client.query<{ id: string }>(
            `INSERT INTO revenue_validations (
              id, validation_id, idempotency_key, publisher_id, advertiser_id, campaign_id, ad_unit_id, link_id,
              source_type, gross_advertiser_usd, publisher_amount_usd, platform_fee_usd, risk_score, status, reason, reconciliation_id, released_at, created_at, updated_at
            ) VALUES ($1,$2,$3,$4,'','','',$5,'link_click',0,$6,0,$7,'validated','valid_traffic',$8,$9,$9,$9)
            ON CONFLICT (idempotency_key) DO NOTHING
            RETURNING id`,
            [
              revId,
              persistedValidationId,
              revIdemKey,
              params.ownerId,
              params.linkId,
              earned,
              toInt(params.riskScore, 0),
              reconId,
              now,
            ]
          );
          if (revRes.rows.length === 0) {
            throw new Error(`Duplicate revenue_validations idempotency_key blocked (${revIdemKey})`);
          }

          const uRes = await client.query(
            `UPDATE users SET
               available_balance = ROUND((available_balance + $2)::numeric, 6),
               total_earnings = ROUND((total_earnings + $2)::numeric, 6),
               updated_at = $3
             WHERE uid = $1
             RETURNING *`,
            [params.ownerId, earned, now]
          );
          updatedOwner = mapUserRow(uRes.rows[0]);
          credited = true;

          await pgInsertLedger(
            {
              id: genId('tx'),
              userId: params.ownerId,
              roleContext: 'publisher',
              type: 'publisher_earning',
              amountUsd: earned,
              platformFeeUsd: 0,
              balanceAfterUsd: updatedOwner.availableBalance,
              referenceId: params.linkId,
              reconciliationId: reconId,
              revenueValidationId: revId,
              description: `Klik valid ${params.linkType === 'direct' ? 'Direct Link' : 'Shortlink'} (${params.visitor.country}/${params.visitor.device})`,
              status: 'completed',
              createdAt: now,
            },
            client
          );
        }
      }
    }

    const clickRecord = {
      id: clickId,
      linkId: params.linkId,
      linkType: params.linkType,
      ownerId: params.ownerId,
      ipHash: params.visitor.ipHash,
      country: params.visitor.country,
      device: params.visitor.device,
      browser: params.visitor.browser,
      os: params.visitor.os,
      referrer: params.visitor.referrer,
      isValid: params.visitor.isValid,
      isBot: params.visitor.isBot,
      fraudReason: params.visitor.fraudReason,
      cpmRate: toNum(params.cpmRate, 0),
      earnedAmount: earned,
      credited,
      createdAt: now,
    };

    await client.query(
      `INSERT INTO link_clicks (
        id, link_id, link_type, owner_id, ip_hash, country, device, browser, os,
        referrer, is_valid, is_bot, fraud_reason, cpm_rate, earned_amount, credited, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [
        clickRecord.id,
        clickRecord.linkId,
        clickRecord.linkType,
        clickRecord.ownerId,
        clickRecord.ipHash,
        clickRecord.country,
        clickRecord.device,
        clickRecord.browser,
        clickRecord.os,
        clickRecord.referrer,
        clickRecord.isValid,
        clickRecord.isBot,
        clickRecord.fraudReason,
        clickRecord.cpmRate,
        clickRecord.earnedAmount,
        clickRecord.credited,
        clickRecord.createdAt,
      ]
    );

    const createdRevId = params.visitor.isValid && isRealOwner && earned > 0 && persistedValidationId ? revId : undefined;
    return {
      clickRecord,
      updatedOwner,
      ...(persistedValidationId ? { persistedValidationId } : {}),
      ...(createdRevId ? { revenueValidationId: createdRevId } : {}),
    };
  })
  );
}

export async function txReconcileUncreditedClicks(uid: string): Promise<{ creditedCount: number; creditedUsd: number; user?: Record<string, any> }> {
  return withTransaction(async (client) => {
    const pendingRes = await client.query(
      `SELECT id, earned_amount
       FROM link_clicks
       WHERE owner_id = $1 AND is_valid = true AND credited = false AND earned_amount > 0
       FOR UPDATE SKIP LOCKED`,
      [uid]
    );
    if (pendingRes.rows.length === 0) {
      return { creditedCount: 0, creditedUsd: 0 };
    }
    const ids = pendingRes.rows.map((r) => String(r.id));
    const totalToCredit = roundMoney(pendingRes.rows.reduce((sum, r) => sum + toNum(r.earned_amount, 0), 0));
    const now = new Date().toISOString();

    const userRes = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [uid]);
    if (userRes.rows.length === 0 || totalToCredit <= 0) {
      return { creditedCount: 0, creditedUsd: 0 };
    }

    const updatedUserRes = await client.query(
      `UPDATE users SET
         available_balance = ROUND((available_balance + $2)::numeric, 6),
         total_earnings = ROUND((total_earnings + $2)::numeric, 6),
         updated_at = $3
       WHERE uid = $1
       RETURNING *`,
      [uid, totalToCredit, now]
    );
    await client.query(`UPDATE link_clicks SET credited = true WHERE id = ANY($1::text[])`, [ids]);

    const updatedUser = mapUserRow(updatedUserRes.rows[0]);
    await pgInsertLedger(
      {
        id: genId('tx'),
        userId: uid,
        roleContext: 'publisher',
        type: 'publisher_earning',
        amountUsd: totalToCredit,
        platformFeeUsd: 0,
        balanceAfterUsd: updatedUser.availableBalance,
        referenceId: ids[0],
        description: `Rekonsiliasi ${ids.length} klik valid`,
        status: 'completed',
        createdAt: now,
      },
      client
    );

    return { creditedCount: ids.length, creditedUsd: totalToCredit, user: updatedUser };
  });
}

export async function txCreateWithdrawal(
  uid: string,
  payload: {
    id?: string;
    amount: number;
    amountIdr: number;
    method: string;
    accountName: string;
    accountNumber: string;
    kycVerificationId?: string;
    requireKyc?: boolean;
  }
): Promise<{ withdrawal: Record<string, any>; user: Record<string, any>; notification: Record<string, any> }> {
  return withTransaction(async (client) => {
    const now = new Date().toISOString();
    const userRes = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [uid]);
    if (userRes.rows.length === 0) {
      throw new Error('Akun pengguna tidak ditemukan.');
    }
    const user = mapUserRow(userRes.rows[0]);
    if (user.status === 'banned' || user.status === 'suspended' || user.deletionStatus === 'deleted') {
      throw new Error('Akun Anda sedang dibatasi dan tidak dapat mengajukan penarikan dana.');
    }
    if (payload.requireKyc && !user.identityVerified && user.role !== 'admin' && user.role !== 'super_admin') {
      throw new Error('Verifikasi identitas (KTP) harus disetujui terlebih dahulu sebelum mengajukan penarikan dana.');
    }
    const amount = roundMoney(toNum(payload.amount, 0));
    if (amount <= 0) {
      throw new Error('Nominal penarikan harus lebih besar dari 0.');
    }
    if (user.availableBalance + 1e-9 < amount) {
      throw new Error('Saldo tersedia tidak mencukupi untuk penarikan ini.');
    }

    const recentDupRes = await client.query(
      `SELECT id FROM withdrawals
       WHERE user_id = $1 AND amount = $2 AND account_number = $3 AND status = 'pending'
         AND created_at >= NOW() - INTERVAL '15 seconds'
       LIMIT 1`,
      [uid, amount, String(payload.accountNumber)]
    );
    if (recentDupRes.rows.length > 0) {
      throw new Error('Permintaan penarikan identik baru saja dikirim. Harap tunggu beberapa detik.');
    }

    const wdId = String(payload.id || genId('wd'));
    const nextAvail = roundMoney(Math.max(0, user.availableBalance - amount));
    const nextPending = roundMoney(user.pendingBalance + amount);
    const updatedUserRes = await client.query(
      `UPDATE users SET
         available_balance = $2,
         pending_balance = $3,
         updated_at = $4
       WHERE uid = $1
       RETURNING *`,
      [uid, nextAvail, nextPending, now]
    );
    const updatedUser = mapUserRow(updatedUserRes.rows[0]);

    const amountIdr = Math.round(toNum(payload.amountIdr, 0));
    const wdRes = await client.query(
      `INSERT INTO withdrawals (
        id, user_id, amount, amount_idr, method, account_name, account_number,
        status, balance_returned, kyc_verification_id, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',false,$8,$9,$9)
      RETURNING *`,
      [
        wdId,
        uid,
        amount,
        amountIdr,
        String(payload.method),
        String(payload.accountName),
        String(payload.accountNumber),
        payload.kycVerificationId ? String(payload.kycVerificationId) : null,
        now,
      ]
    );
    const withdrawal = mapWithdrawalRow(wdRes.rows[0]);

    await pgInsertLedger(
      {
        id: genId('tx'),
        userId: uid,
        roleContext: 'publisher',
        type: 'payout',
        amountUsd: -amount,
        platformFeeUsd: 0,
        balanceAfterUsd: updatedUser.availableBalance,
        referenceId: wdId,
        description: `Pengajuan penarikan dana via ${payload.method} ($${amount.toFixed(2)})`,
        status: 'pending',
        createdAt: now,
      },
      client
    );

    const notif = {
      id: `ntf_wd_${wdId}_pending`,
      userId: uid,
      type: 'withdrawal',
      title: `Pengajuan Penarikan Dana ($${amount.toFixed(2)})`,
      message: `Permintaan penarikan dana sebesar $${amount.toFixed(2)} via ${payload.method} sedang menunggu verifikasi Admin.`,
      roleContext: 'publisher',
      category: 'withdrawal',
      targetTab: 'withdrawals',
      relatedId: wdId,
      createdAt: now,
    };
    await pgUpsertNotification(notif, client);

    return { withdrawal, user: updatedUser, notification: notif };
  });
}

export async function txUpdateWithdrawalStatus(params: {
  withdrawalId: string;
  nextStatus: 'pending' | 'approved' | 'paid' | 'rejected' | 'refunded';
  balanceReturned?: boolean;
  receiptUrl?: string;
  adminNote?: string;
  processedBy?: string;
  actorId: string;
  actorRole: string;
  adjustUserBalance?: boolean;
}): Promise<{ withdrawal: Record<string, any>; updatedUser?: Record<string, any>; notification?: Record<string, any>; auditLog: Record<string, any> }> {
  return withTransaction(async (client) => {
    const now = new Date().toISOString();
    const wdRes = await client.query('SELECT * FROM withdrawals WHERE id = $1 FOR UPDATE', [params.withdrawalId]);
    if (wdRes.rows.length === 0) {
      throw new Error('Data penarikan dana tidak ditemukan.');
    }
    const existingWd = mapWithdrawalRow(wdRes.rows[0]);
    const prevStatus = String(existingWd.status || 'pending');
    if (
      (prevStatus === 'paid' || prevStatus === 'rejected' || prevStatus === 'refunded') &&
      params.nextStatus !== prevStatus
    ) {
      throw new Error(`Status penarikan sudah final (${prevStatus}) dan tidak dapat diubah ke ${params.nextStatus}.`);
    }
    const balanceReturned = params.nextStatus === 'refunded' ? true : Boolean(params.balanceReturned);
    const wdAmount = roundMoney(toNum(existingWd.amount, 0));

    let updatedUser: Record<string, any> | undefined;
    const targetUid = String(existingWd.userId || '');
    if (targetUid && params.adjustUserBalance !== false) {
      const uRes = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [targetUid]);
      if (uRes.rows.length > 0 && prevStatus !== 'paid' && prevStatus !== 'rejected' && prevStatus !== 'refunded') {
        const u = mapUserRow(uRes.rows[0]);
        let nextPending = u.pendingBalance;
        let nextAvail = u.availableBalance;
        let nextPaid = u.totalPaid;
        let ledgerType: string | null = null;
        let ledgerAmt = 0;

        if (params.nextStatus === 'paid') {
          nextPending = roundMoney(Math.max(0, nextPending - wdAmount));
          nextPaid = roundMoney(nextPaid + wdAmount);
          ledgerType = 'payout';
          ledgerAmt = 0;
        } else if (params.nextStatus === 'refunded' || (params.nextStatus === 'rejected' && balanceReturned)) {
          nextPending = roundMoney(Math.max(0, nextPending - wdAmount));
          nextAvail = roundMoney(nextAvail + wdAmount);
          ledgerType = 'refund';
          ledgerAmt = wdAmount;
        } else if (params.nextStatus === 'rejected') {
          nextPending = roundMoney(Math.max(0, nextPending - wdAmount));
        }

        const updatedRes = await client.query(
          `UPDATE users SET
             pending_balance = $2,
             available_balance = $3,
             total_paid = $4,
             updated_at = $5
           WHERE uid = $1
           RETURNING *`,
          [targetUid, nextPending, nextAvail, nextPaid, now]
        );
        updatedUser = mapUserRow(updatedRes.rows[0]);

        if (ledgerType) {
          await pgInsertLedger(
            {
              id: genId('tx'),
              userId: targetUid,
              roleContext: 'publisher',
              type: ledgerType,
              amountUsd: ledgerAmt,
              platformFeeUsd: 0,
              balanceAfterUsd: updatedUser.availableBalance,
              referenceId: params.withdrawalId,
              description:
                params.nextStatus === 'paid'
                  ? `Payout disetujui & dibayarkan ($${wdAmount.toFixed(2)})`
                  : `Dana penarikan dikembalikan ke saldo tersedia ($${wdAmount.toFixed(2)})`,
              status: 'completed',
              createdAt: now,
            },
            client
          );
        }
      }
    }

    const nextReceipt = params.receiptUrl !== undefined ? String(params.receiptUrl).trim().slice(0, 1024) : existingWd.receiptUrl;
    const nextNote = params.adminNote !== undefined ? String(params.adminNote).trim().slice(0, 500) : existingWd.adminNote;
    const nextProcessedBy = params.processedBy || params.actorRole;

    const updatedWdRes = await client.query(
      `UPDATE withdrawals SET
         status = $2,
         balance_returned = $3,
         receipt_url = $4,
         admin_note = $5,
         processed_by = $6,
         updated_at = $7
       WHERE id = $1
       RETURNING *`,
      [params.withdrawalId, params.nextStatus, balanceReturned, nextReceipt, nextNote, nextProcessedBy, now]
    );
    const withdrawal = mapWithdrawalRow(updatedWdRes.rows[0]);

    let notification: Record<string, any> | undefined;
    if (targetUid) {
      const amtLabel = `$${wdAmount.toFixed(2)}`;
      notification = {
        id: `ntf_wd_${params.withdrawalId}_${params.nextStatus}`,
        userId: targetUid,
        type: params.nextStatus === 'rejected' ? 'warning' : 'withdrawal',
        title:
          params.nextStatus === 'paid'
            ? `Penarikan Dana Dibayarkan (${amtLabel})`
            : params.nextStatus === 'approved'
            ? `Penarikan Dana Disetujui (${amtLabel})`
            : params.nextStatus === 'refunded'
            ? `Dana Penarikan Dikembalikan ke Saldo (${amtLabel})`
            : params.nextStatus === 'rejected'
            ? `Penarikan Dana Ditolak (${amtLabel})`
            : `Status Penarikan Diperbarui (${amtLabel})`,
        message:
          params.nextStatus === 'paid'
            ? `Penarikan dana via ${withdrawal.method || 'Rekening'} sebesar ${amtLabel} telah dibayarkan.${nextNote ? ` Catatan: ${nextNote}` : ''}`
            : params.nextStatus === 'refunded'
            ? `Dana sebesar ${amtLabel} dikembalikan ke Saldo Tersedia Anda.${nextNote ? ` Catatan: ${nextNote}` : ''}`
            : nextNote || `Status penarikan dana ${amtLabel} (${withdrawal.method || '-'}) kini ${params.nextStatus.toUpperCase()}.`,
        roleContext: 'publisher',
        category: 'withdrawal',
        targetTab: 'withdrawals',
        relatedId: params.withdrawalId,
        createdAt: now,
      };
      await pgUpsertNotification(notification, client);
    }

    const auditLog = {
      id: genId('aud'),
      actorId: params.actorId,
      actorRole: params.actorRole,
      action: 'WITHDRAWAL_STATUS',
      targetType: 'withdrawal',
      targetId: params.withdrawalId,
      details: `status=${params.nextStatus}${balanceReturned ? ' (saldo_dikembalikan)' : ''} amount=$${wdAmount.toFixed(2)}`,
      createdAt: now,
    };
    await pgInsertAuditLog(auditLog, client);

    return { withdrawal, updatedUser, notification, auditLog };
  });
}

export async function txCreateTopup(
  uid: string,
  payload: {
    id?: string;
    amountIdr: number;
    amountUsd: number;
    method: string;
    channel: string;
    paymentCode?: string;
  }
): Promise<Record<string, any>> {
  return withTransaction(async (client) => {
    const now = new Date().toISOString();
    const uRes = await client.query('SELECT uid FROM users WHERE uid = $1', [uid]);
    if (uRes.rows.length === 0) throw new Error('Akun advertiser tidak ditemukan.');
    const topupId = String(payload.id || genId('top'));
    const dupRes = await client.query('SELECT * FROM advertiser_topups WHERE id = $1 LIMIT 1', [topupId]);
    if (dupRes.rows.length > 0) {
      const existingTopup = mapTopupRow(dupRes.rows[0]);
      if (String(existingTopup.userId) !== uid) {
        throw new Error('ID invoice top-up sudah digunakan.');
      }
      return existingTopup;
    }
    const res = await client.query(
      `INSERT INTO advertiser_topups (
        id, user_id, amount_idr, amount_usd, method, channel, payment_code, status, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8,$8)
      RETURNING *`,
      [
        topupId,
        uid,
        Math.round(toNum(payload.amountIdr, 0)),
        roundMoney(toNum(payload.amountUsd, 0)),
        String(payload.method),
        String(payload.channel),
        String(payload.paymentCode || ''),
        now,
      ]
    );
    return mapTopupRow(res.rows[0]);
  });
}

export async function txConfirmTopupPayment(
  uid: string,
  topupId: string,
  referenceCode: string
): Promise<Record<string, any>> {
  return withTransaction(async (client) => {
    const now = new Date().toISOString();
    const res = await client.query('SELECT * FROM advertiser_topups WHERE id = $1 AND user_id = $2 FOR UPDATE', [topupId, uid]);
    if (res.rows.length === 0) throw new Error('Invoice top-up tidak ditemukan.');
    const existing = mapTopupRow(res.rows[0]);
    if (existing.status === 'paid') return existing;
    const upd = await client.query(
      `UPDATE advertiser_topups SET
         reference_code = $2,
         status = 'awaiting_verification',
         updated_at = $3
       WHERE id = $1
       RETURNING *`,
      [topupId, String(referenceCode || '').trim(), now]
    );
    return mapTopupRow(upd.rows[0]);
  });
}

export async function txUpdateTopupStatus(params: {
  topupId: string;
  nextStatus: 'pending' | 'awaiting_verification' | 'paid' | 'rejected';
  adminNote?: string;
  actorId: string;
  actorRole: string;
  adjustUserBalance?: boolean;
}): Promise<{ topup: Record<string, any>; updatedUser?: Record<string, any>; notification?: Record<string, any>; auditLog: Record<string, any>; resumedCampaigns: Record<string, any>[] }> {
  return withTransaction(async (client) => {
    const now = new Date().toISOString();
    const tpRes = await client.query('SELECT * FROM advertiser_topups WHERE id = $1 FOR UPDATE', [params.topupId]);
    if (tpRes.rows.length === 0) throw new Error('Data top-up advertiser tidak ditemukan.');
    const existingTp = mapTopupRow(tpRes.rows[0]);
    const prevStatus = String(existingTp.status || 'pending');
    if ((prevStatus === 'paid' || prevStatus === 'rejected') && params.nextStatus !== prevStatus) {
      throw new Error(`Status top-up sudah final (${prevStatus}) dan tidak dapat diubah ke ${params.nextStatus}.`);
    }
    const amountUsd = roundMoney(toNum(existingTp.amountUsd, 0));

    let updatedUser: Record<string, any> | undefined;
    const resumedCampaigns: Record<string, any>[] = [];
    const targetUid = String(existingTp.userId || '');
    if (targetUid && prevStatus !== 'paid' && params.nextStatus === 'paid' && params.adjustUserBalance !== false) {
      const uRes = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [targetUid]);
      if (uRes.rows.length > 0) {
        const updatedRes = await client.query(
          `UPDATE users SET
             advertiser_balance = ROUND((advertiser_balance + $2)::numeric, 6),
             updated_at = $3
           WHERE uid = $1
           RETURNING *`,
          [targetUid, amountUsd, now]
        );
        updatedUser = mapUserRow(updatedRes.rows[0]);

        await pgInsertLedger(
          {
            id: genId('tx'),
            userId: targetUid,
            roleContext: 'advertiser',
            type: 'deposit',
            amountUsd: amountUsd,
            platformFeeUsd: 0,
            balanceAfterUsd: updatedUser.advertiserBalance,
            referenceId: params.topupId,
            description: `Top-up saldo advertiser (${String(existingTp.method || '').toUpperCase()})`,
            status: 'completed',
            createdAt: now,
          },
          client
        );
      }
    }

    if (targetUid && updatedUser && prevStatus !== 'paid' && params.nextStatus === 'paid') {
      const resumedRes = await client.query(
        `UPDATE ad_campaigns c
            SET status = 'active',
                extra_data = COALESCE(c.extra_data, '{}'::jsonb) - 'pauseReason',
                updated_at = $2
          WHERE c.advertiser_id = $1
            AND c.status = 'paused'
            AND c.extra_data->>'pauseReason' = 'insufficient_advertiser_balance'
            AND (NULLIF(c.start_date, '') IS NULL OR NULLIF(c.start_date, '')::date <= $2::date)
            AND (NULLIF(c.end_date, '') IS NULL OR NULLIF(c.end_date, '')::date >= $2::date)
            AND (COALESCE(c.total_budget, 0) <= 0 OR COALESCE(c.spent_budget, 0) < c.total_budget)
            AND EXISTS (
              SELECT 1
                FROM users u
               WHERE u.uid = $1
                 AND COALESCE(u.account_status, 'active') = 'active'
                 AND COALESCE(u.deletion_status, 'none') = 'none'
                 AND u.deleted_at IS NULL
                 AND COALESCE(u.status, 'active') NOT IN ('banned', 'suspended')
                 AND NOT EXISTS (
                   SELECT 1
                     FROM account_sanctions s
                    WHERE s.user_id = u.uid
                      AND s.sanction_status = 'active'
                      AND (s.expires_at IS NULL OR s.expires_at > $2::timestamptz)
                 )
            )
          RETURNING c.*`,
        [targetUid, now]
      );
      resumedCampaigns.push(...resumedRes.rows.map((row: any) => mapCampaignRow(row)));
    }

    const nextNote = params.adminNote !== undefined ? String(params.adminNote).trim().slice(0, 500) : existingTp.adminNote;
    const updTp = await client.query(
      `UPDATE advertiser_topups SET status = $2, admin_note = $3, updated_at = $4 WHERE id = $1 RETURNING *`,
      [params.topupId, params.nextStatus, nextNote, now]
    );
    const topup = mapTopupRow(updTp.rows[0]);

    let notification: Record<string, any> | undefined;
    if (targetUid) {
      const usdAmt = amountUsd.toFixed(2);
      notification = {
        id: `ntf_topup_${params.topupId}_${params.nextStatus}`,
        userId: targetUid,
        type: params.nextStatus === 'rejected' ? 'warning' : 'payment',
        title:
          params.nextStatus === 'paid'
            ? `Top-Up Saldo Disetujui (+$${usdAmt})`
            : params.nextStatus === 'rejected'
            ? `Top-Up Saldo Ditolak ($${usdAmt})`
            : `Status Top-Up Diperbarui ($${usdAmt})`,
        message:
          params.nextStatus === 'paid'
            ? `Pembayaran top-up ${String(topup.method || '').toUpperCase()} senilai $${usdAmt} terverifikasi dan telah ditambahkan ke Saldo Iklan Anda.`
            : nextNote || `Status top-up $${usdAmt} diperbarui menjadi ${params.nextStatus.toUpperCase()}.`,
        roleContext: 'advertiser',
        category: 'payment',
        targetTab: 'billing',
        relatedId: params.topupId,
        createdAt: now,
      };
      await pgUpsertNotification(notification, client);
    }

    const auditLog = {
      id: genId('aud'),
      actorId: params.actorId,
      actorRole: params.actorRole,
      action: 'TOPUP_STATUS',
      targetType: 'advertiser_topup',
      targetId: params.topupId,
      details: `status=${params.nextStatus} amountUsd=$${amountUsd.toFixed(2)}`,
      createdAt: now,
    };
    await pgInsertAuditLog(auditLog, client);

    return { topup, updatedUser, notification, auditLog, resumedCampaigns };
  });
}

export async function txProcessAdExchangeSettlement(params: {
  unitId: string;
  campaignId: string;
  eventType: 'impression' | 'click';
  isValid: boolean;
  advertiserCost: number;
  pubShare: number;
  platformProfit: number;
  idempotencyKey?: string;
  hourlyDedupKey?: string;
  websiteId?: string;
  websiteDomain?: string;
  sourceDomain?: string;
  sessionId?: string;
  ipHash?: string;
  country?: string;
  device?: string;
  viewMs?: number;
  viewDurationMs?: number;
  fraudReason?: string;
  escrowHold?: boolean;
  riskScore?: number;
  validationId?: string;
  reconciliationId?: string;
  parentValidation?: TrafficValidationParentInput;
}): Promise<{
  campaign?: Record<string, any>;
  unit?: Record<string, any>;
  advUser?: Record<string, any>;
  pubUser?: Record<string, any>;
  ledgerEntries: Record<string, any>[];
  deduplicated?: boolean;
  blockedReason?: string;
  escrowHeld?: boolean;
  reconciliationId?: string;
  revenueValidationId?: string;
  persistedValidationId?: string;
}> {
  return runWithSchemaAutoHeal('txProcessAdExchangeSettlement', () =>
    withTransaction(async (client) => {
    const now = new Date().toISOString();
    const uRes = await client.query('SELECT * FROM ad_units WHERE id = $1 FOR UPDATE', [params.unitId]);
    const cRes = await client.query('SELECT * FROM ad_campaigns WHERE id = $1 FOR UPDATE', [params.campaignId]);
    if (uRes.rows.length === 0 || cRes.rows.length === 0) {
      return { ledgerEntries: [] };
    }
    const unit = mapAdUnitRow(uRes.rows[0]);
    const campaign = mapCampaignRow(cRes.rows[0]);
    if (String(campaign.status || '').toLowerCase() !== 'active') {
      return { unit, campaign, ledgerEntries: [], blockedReason: 'campaign_not_active' };
    }
    const pubUid = String(unit.userId);
    const advUid = String(campaign.advertiserId);
    const ledgerEntries: Record<string, any>[] = [];
    const targetTable = params.eventType === 'impression' ? 'ad_impressions' : 'ad_clicks';
    const idemKey = String(params.idempotencyKey || `${params.eventType}:${params.unitId}:${params.campaignId}:${genId('ev')}`);
    const revIdemKey = `rev_${idemKey}`;
    const hourlyKey = params.isValid && !params.escrowHold && params.hourlyDedupKey ? String(params.hourlyDedupKey).trim().slice(0, 200) : null;
    const revId = genId('rev');
    const reconId = String(params.reconciliationId || genId('recon'));
    const resolvedDomain = String(params.websiteDomain || params.sourceDomain || unit.websiteDomain || '');
    const effectiveViewMs = toInt(params.viewMs ?? params.viewDurationMs, 0);

    // Idempotency & persistent hourly visitor deduplication guard BEFORE any balance/counter mutation
    const existingEvt = hourlyKey
      ? await client.query(
          `SELECT id FROM ${targetTable} WHERE idempotency_key = $1 OR hourly_dedup_key = $2 LIMIT 1`,
          [idemKey, hourlyKey]
        )
      : await client.query(
          `SELECT id FROM ${targetTable} WHERE idempotency_key = $1 LIMIT 1`,
          [idemKey]
        );
    if (existingEvt.rows.length > 0) {
      return { unit, campaign, ledgerEntries: [], deduplicated: true };
    }

    const existingRev = await client.query<{ id: string }>(
      'SELECT id FROM revenue_validations WHERE idempotency_key = $1 LIMIT 1',
      [revIdemKey]
    );
    if (existingRev.rows.length > 0) {
      return { unit, campaign, ledgerEntries: [], deduplicated: true };
    }

    // Persist parent traffic_validations record FIRST inside this atomic transaction
    let persistedValidationId: string | null = null;
    if (params.parentValidation) {
      const tvRes = await txInsertTrafficValidationParent(client, params.parentValidation);
      if (!tvRes.inserted || !tvRes.validationId) {
        return { unit, campaign, ledgerEntries: [], deduplicated: true };
      }
      persistedValidationId = tvRes.validationId;
    } else if (params.validationId) {
      const tvCheck = await client.query<{ id: string }>('SELECT id FROM traffic_validations WHERE id = $1 LIMIT 1', [
        params.validationId,
      ]);
      if (tvCheck.rows.length === 0) {
        throw new Error(`Parent traffic_validations row missing for validation_id=${params.validationId}`);
      }
      persistedValidationId = String(tvCheck.rows[0].id);
    }

    const recordAuditEvent = async (
      validFlag: boolean,
      costUsd: number,
      shareUsd: number,
      profitUsd: number,
      reasonText: string,
      dedupKeyOrNull: string | null = null,
      valStatus = validFlag ? 'validated' : 'invalid',
      linkedRevId = '',
      linkedReconId = ''
    ): Promise<boolean> => {
      const renderStage =
        params.eventType === 'click'
          ? validFlag
            ? 'billable_click'
            : 'invalid_click'
          : validFlag
          ? 'billable_impression'
          : 'viewable_impression';
      const insRes = await client.query(
        `INSERT INTO ${targetTable} (
          id, idempotency_key, source_type, slot_position, unit_id, website_id, website_domain,
          publisher_id, campaign_id, advertiser_id, session_id, ip_hash, country, device,
          view_ms, is_valid, fraud_reason, pricing_model, advertiser_cost, pub_share, platform_profit, hourly_dedup_key,
          validation_status, revenue_validation_id, reconciliation_id, render_stage, risk_score, created_at
        ) VALUES ($1,$2,'publisher_slot',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27)
        ON CONFLICT DO NOTHING
        RETURNING id`,
        [
          genId(params.eventType === 'impression' ? 'aimp' : 'aclk'),
          idemKey,
          String(unit.format || 'display_banner'),
          unit.id,
          String(params.websiteId || unit.websiteId || ''),
          resolvedDomain,
          pubUid,
          campaign.id,
          advUid,
          String(params.sessionId || ''),
          String(params.ipHash || ''),
          String(params.country || 'ID'),
          String(params.device || 'desktop'),
          effectiveViewMs,
          validFlag,
          String(reasonText || ''),
          String(campaign.pricingModel || 'cpm'),
          roundMoney(costUsd),
          roundMoney(shareUsd),
          roundMoney(profitUsd),
          dedupKeyOrNull,
          valStatus,
          linkedRevId,
          linkedReconId,
          renderStage,
          toInt(params.riskScore, 0),
          now,
        ]
      );
      return insRes.rows.length > 0;
    };

    if (!params.isValid) {
      const inserted = await recordAuditEvent(false, 0, 0, 0, params.fraudReason || 'invalid_traffic', null, 'invalid', '', '');
      if (!inserted) {
        return { unit, campaign, ledgerEntries: [], deduplicated: true };
      }
      const updUnitRes = await client.query(
        `UPDATE ad_units SET
           impressions = impressions + $2,
           invalid_impressions = invalid_impressions + $2,
           invalid_clicks = invalid_clicks + $3,
           updated_at = $4
         WHERE id = $1 RETURNING *`,
        [params.unitId, params.eventType === 'impression' ? 1 : 0, params.eventType === 'click' ? 1 : 0, now]
      );
      const updCmpRes = await client.query(
        `UPDATE ad_campaigns SET
           invalid_impressions = invalid_impressions + $2,
           invalid_clicks = invalid_clicks + $3,
           updated_at = $4
         WHERE id = $1 RETURNING *`,
        [params.campaignId, params.eventType === 'impression' ? 1 : 0, params.eventType === 'click' ? 1 : 0, now]
      );
      return {
        unit: mapAdUnitRow(updUnitRes.rows[0]),
        campaign: mapCampaignRow(updCmpRes.rows[0]),
        ledgerEntries,
        ...(persistedValidationId ? { persistedValidationId } : {}),
      };
    }

    // Enforce CPM/vCPM impression bid floor before escrow or settlement.
    const settlementModel = String(campaign.pricingModel || 'cpm').toLowerCase();
    const settlementBidRate = toNum(campaign.bidRate, 1);

    if (
      params.eventType === 'impression' &&
      (settlementModel === 'cpm' || settlementModel === 'vcpm') &&
      settlementBidRate + 1e-9 < 1.43
    ) {
      const pausedRes = await client.query(
        `UPDATE ad_campaigns SET status = 'paused', updated_at = $2 WHERE id = $1 RETURNING *`,
        [params.campaignId, now]
      );
      await recordAuditEvent(false, 0, 0, 0, 'impression_bid_below_minimum', null, 'blocked');
      return {
        unit,
        campaign: mapCampaignRow(pausedRes.rows[0]),
        ledgerEntries,
        blockedReason: 'impression_bid_below_minimum',
      };
    }

    // Prevent the next valid event from exceeding the campaign total budget.
    const totalBudgetBeforeSettlement = toNum(campaign.totalBudget, 0);
    const currentSpentBeforeSettlement = toNum(campaign.spentBudget, 0);
    const pendingAdvertiserCost = roundMoney(Math.max(0, params.advertiserCost));

    if (
      params.isValid &&
      totalBudgetBeforeSettlement > 0 &&
      currentSpentBeforeSettlement + pendingAdvertiserCost > totalBudgetBeforeSettlement + 1e-6
    ) {
      const completedRes = await client.query(
        `UPDATE ad_campaigns SET status = 'completed', updated_at = $2 WHERE id = $1 RETURNING *`,
        [params.campaignId, now]
      );
      await recordAuditEvent(false, 0, 0, 0, 'total_budget_exhausted', null, 'blocked');
      return {
        unit,
        campaign: mapCampaignRow(completedRes.rows[0]),
        ledgerEntries,
        blockedReason: 'total_budget_exhausted',
      };
    }

    // Suspicious traffic (Risk 30-69): hold Publisher potential share in escrow without deducting Advertiser balance yet
    if (params.escrowHold) {
      const insertedEscrow = await recordAuditEvent(
        false,
        0,
        0,
        0,
        params.fraudReason || 'suspicious_traffic_escrow',
        null,
        'pending_validation',
        revId,
        reconId
      );
      if (!insertedEscrow) {
        return { unit, campaign, ledgerEntries: [], deduplicated: true };
      }
      const advCostPotential = roundMoney(Math.max(0, params.advertiserCost));
      const pubSharePotential = roundMoney(Math.max(0, params.pubShare));
      const profitPotential = roundMoney(Math.max(0, params.platformProfit));
      let nextPub: Record<string, any> | undefined;

      if (pubUid && pubSharePotential > 0) {
        const pLock = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [pubUid]);
        if (pLock.rows.length > 0) {
          const pUpd = await client.query(
            `UPDATE users SET
               escrow_balance = ROUND((escrow_balance + $2)::numeric, 6),
               updated_at = $3
             WHERE uid = $1 RETURNING *`,
            [pubUid, pubSharePotential, now]
          );
          nextPub = mapUserRow(pUpd.rows[0]);
          ledgerEntries.push(
            await pgInsertLedger(
              {
                id: genId('tx'),
                userId: pubUid,
                roleContext: 'publisher',
                type: 'publisher_earning',
                amountUsd: pubSharePotential,
                platformFeeUsd: profitPotential,
                balanceAfterUsd: nextPub.availableBalance,
                referenceId: unit.id,
                reconciliationId: reconId,
                revenueValidationId: revId,
                description: `Escrow validasi (${params.eventType === 'impression' ? 'Tayangan' : 'Klik'} mencurigakan) unit "${unit.name}"`,
                status: 'pending',
                createdAt: now,
              },
              client
            )
          );
        }
      }

      if (!persistedValidationId) {
        throw new Error('Cannot insert escrow revenue_validations without a persisted parent traffic_validations record');
      }
      const escRevRes = await client.query<{ id: string }>(
        `INSERT INTO revenue_validations (
          id, validation_id, idempotency_key, publisher_id, advertiser_id, campaign_id, ad_unit_id, link_id,
          source_type, gross_advertiser_usd, publisher_amount_usd, platform_fee_usd, risk_score, status, reason, reconciliation_id, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,'',$8,$9,$10,$11,$12,'pending_validation',$13,$14,$15,$15)
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING id`,
        [
          revId,
          persistedValidationId,
          revIdemKey,
          pubUid,
          advUid,
          campaign.id,
          unit.id,
          params.eventType === 'impression' ? 'ad_impression' : 'ad_click',
          advCostPotential,
          pubSharePotential,
          profitPotential,
          toInt(params.riskScore, 45),
          params.fraudReason || 'suspicious_traffic_escrow',
          reconId,
          now,
        ]
      );
      if (escRevRes.rows.length === 0) {
        throw new Error(`Duplicate escrow revenue_validations idempotency_key blocked (${revIdemKey})`);
      }

      return {
        unit,
        campaign,
        pubUser: nextPub,
        ledgerEntries,
        escrowHeld: true,
        reconciliationId: reconId,
        revenueValidationId: revId,
        persistedValidationId,
      };
    }

    // Lock user rows in consistent deterministic UID order to eliminate deadlock risk
    const uidsToLock = Array.from(new Set([pubUid, advUid].filter(Boolean))).sort();
    const lockedUsers = new Map<string, Record<string, any>>();
    for (const id of uidsToLock) {
      const ur = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [id]);
      if (ur.rows.length > 0) lockedUsers.set(id, mapUserRow(ur.rows[0]));
    }

    const advCost = roundMoney(Math.max(0, params.advertiserCost));
    const pubShare = roundMoney(Math.max(0, params.pubShare));
    const platformProfit = roundMoney(Math.max(0, params.platformProfit));

    let nextUnit = unit;
    let nextCmp = campaign;
    let nextAdv = advUid ? lockedUsers.get(advUid) : undefined;
    let nextPub = pubUid ? lockedUsers.get(pubUid) : undefined;

    // Enforce total budget & daily budget caps BEFORE billing
    const totalBudget = toNum(campaign.totalBudget, 0);
    const currentSpent = toNum(campaign.spentBudget, 0);
    if (totalBudget > 0 && currentSpent + advCost > totalBudget + 1e-6) {
      const completedRes = await client.query(
        `UPDATE ad_campaigns SET status = 'completed', updated_at = $2 WHERE id = $1 RETURNING *`,
        [params.campaignId, now]
      );
      await recordAuditEvent(false, 0, 0, 0, 'total_budget_exhausted', null, 'blocked');
      return { unit: nextUnit, campaign: mapCampaignRow(completedRes.rows[0]), advUser: nextAdv, pubUser: nextPub, ledgerEntries, blockedReason: 'total_budget_exhausted' };
    }

    const dailyBudget = toNum(campaign.dailyBudget, 0);
    if (advCost > 0 && dailyBudget > 0) {
      const todaySpendRes = await client.query(
        `SELECT (
           COALESCE((SELECT SUM(advertiser_cost) FROM ad_impressions WHERE campaign_id = $1 AND is_valid = true AND created_at >= date_trunc('day', NOW())), 0) +
           COALESCE((SELECT SUM(advertiser_cost) FROM ad_clicks WHERE campaign_id = $1 AND is_valid = true AND created_at >= date_trunc('day', NOW())), 0)
         ) AS spent_today`,
        [params.campaignId]
      );
      const spentToday = toNum(todaySpendRes.rows[0]?.spent_today, 0);
      if (spentToday + advCost > dailyBudget + 1e-6) {
        await recordAuditEvent(false, 0, 0, 0, 'daily_budget_reached', null, 'blocked');
        return { unit: nextUnit, campaign: nextCmp, advUser: nextAdv, pubUser: nextPub, ledgerEntries, blockedReason: 'daily_budget_reached' };
      }
    }

    if (advCost > 0) {
      const totalAdvFunds = nextAdv
        ? roundMoney(toNum(nextAdv.promoCreditBalance, 0) + toNum(nextAdv.advertiserBalance, 0))
        : 0;
      if (!nextAdv || totalAdvFunds + 1e-9 < advCost) {
        await recordAuditEvent(false, 0, 0, 0, 'insufficient_advertiser_balance', null, 'blocked');
        const pausedRes = await client.query(
          `UPDATE ad_campaigns SET status = 'paused', extra_data = COALESCE(extra_data, '{}'::jsonb) || jsonb_build_object('pauseReason', 'insufficient_advertiser_balance'), updated_at = $2 WHERE advertiser_id = $1 AND status = 'active' RETURNING *`,
          [advUid, now]
        );
        return {
          unit: nextUnit,
          campaign: mapCampaignRow(pausedRes.rows[0]),
          advUser: nextAdv,
          pubUser: nextPub,
          ledgerEntries,
          blockedReason: 'insufficient_advertiser_balance',
        };
      }
    }

    const insertedValid = await recordAuditEvent(
      true,
      advCost,
      pubShare,
      platformProfit,
      '',
      hourlyKey,
      'validated',
      revId,
      reconId
    );
    if (!insertedValid) {
      return { unit: nextUnit, campaign: nextCmp, advUser: nextAdv, pubUser: nextPub, ledgerEntries: [], deduplicated: true };
    }

    const uUpd = await client.query(
      `UPDATE ad_units SET
         impressions = impressions + $2,
         valid_impressions = valid_impressions + $2,
         viewable_impressions = viewable_impressions + $2,
         clicks = clicks + $3,
         valid_clicks = valid_clicks + $3,
         earnings_usd = ROUND((earnings_usd + $4)::numeric, 6),
         updated_at = $5
       WHERE id = $1 RETURNING *`,
      [params.unitId, params.eventType === 'impression' ? 1 : 0, params.eventType === 'click' ? 1 : 0, pubShare, now]
    );
    nextUnit = mapAdUnitRow(uUpd.rows[0]);

    const nextSpent = roundMoney(currentSpent + advCost);
    const nextStatus = totalBudget > 0 && nextSpent >= totalBudget ? 'completed' : campaign.status;
    const cUpd = await client.query(
      `UPDATE ad_campaigns SET
         impressions = impressions + $2,
         valid_clicks = valid_clicks + $3,
         spent_budget = $4,
         status = $5,
         updated_at = $6
       WHERE id = $1 RETURNING *`,
      [params.campaignId, params.eventType === 'impression' ? 1 : 0, params.eventType === 'click' ? 1 : 0, nextSpent, nextStatus, now]
    );
    nextCmp = mapCampaignRow(cUpd.rows[0]);

    if (advCost > 0 && nextAdv) {
      let rem = advCost;
      let nextPromo = toNum(nextAdv.promoCreditBalance, 0);
      if (nextPromo > 0) {
        const used = Math.min(nextPromo, rem);
        nextPromo = roundMoney(nextPromo - used);
        rem = roundMoney(rem - used);
      }
      const nextAdvBal = roundMoney(Math.max(0, toNum(nextAdv.advertiserBalance, 0) - rem));
      const aUpd = await client.query(
        `UPDATE users SET advertiser_balance = $2, promo_credit_balance = $3, updated_at = $4 WHERE uid = $1 RETURNING *`,
        [advUid, nextAdvBal, nextPromo, now]
      );
      nextAdv = mapUserRow(aUpd.rows[0]);
      // Pause after a successful charge exhausts all advertiser funds.
      if (
        roundMoney(toNum(nextAdv.promoCreditBalance, 0) + toNum(nextAdv.advertiserBalance, 0)) <= 1e-9 &&
        nextCmp.status !== 'completed'
      ) {
        const exhaustedCmp = await client.query(
          `UPDATE ad_campaigns
             SET status = 'paused',
                 extra_data = COALESCE(extra_data, '{}'::jsonb) || jsonb_build_object('pauseReason', 'insufficient_advertiser_balance'),
                 updated_at = $2
           WHERE id = $1 AND status = 'active'
           RETURNING *`,
          [params.campaignId, now]
        );
        const currentPaused = exhaustedCmp.rows.find((row: any) => String(row.id) === String(params.campaignId));
        if (currentPaused) nextCmp = mapCampaignRow(currentPaused);
      }
      ledgerEntries.push(
        await pgInsertLedger(
          {
            id: genId('tx'),
            userId: advUid,
            roleContext: 'advertiser',
            type: 'ad_spend',
            amountUsd: -advCost,
            platformFeeUsd: platformProfit,
            balanceAfterUsd: nextAdv.advertiserBalance,
            referenceId: campaign.id,
            reconciliationId: reconId,
            revenueValidationId: revId,
            description: `${params.eventType === 'impression' ? 'Tayangan' : 'Klik'} valid iklan "${campaign.name}" (${resolvedDomain || unit.name})`,
            status: 'completed',
            createdAt: now,
          },
          client
        )
      );
    }

    if (pubShare > 0 && nextPub) {
      const pUpd = await client.query(
        `UPDATE users SET
           available_balance = ROUND((available_balance + $2)::numeric, 6),
           total_earnings = ROUND((total_earnings + $2)::numeric, 6),
           updated_at = $3
         WHERE uid = $1 RETURNING *`,
        [pubUid, pubShare, now]
      );
      nextPub = mapUserRow(pUpd.rows[0]);
      ledgerEntries.push(
        await pgInsertLedger(
          {
            id: genId('tx'),
            userId: pubUid,
            roleContext: 'publisher',
            type: 'publisher_earning',
            amountUsd: pubShare,
            platformFeeUsd: platformProfit,
            balanceAfterUsd: nextPub.availableBalance,
            referenceId: unit.id,
            reconciliationId: reconId,
            revenueValidationId: revId,
            description: `${params.eventType === 'impression' ? 'Tayangan' : 'Klik'} valid pada unit "${unit.name}"`,
            status: 'completed',
            createdAt: now,
          },
          client
        )
      );
    }

    if (pubShare > 0 || advCost > 0) {
      if (!persistedValidationId) {
        throw new Error('Cannot insert validated revenue_validations without a persisted parent traffic_validations record');
      }
      const valRevRes = await client.query<{ id: string }>(
        `INSERT INTO revenue_validations (
          id, validation_id, idempotency_key, publisher_id, advertiser_id, campaign_id, ad_unit_id, link_id,
          source_type, gross_advertiser_usd, publisher_amount_usd, platform_fee_usd, risk_score, status, reason, reconciliation_id, hourly_dedup_key, released_at, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,'',$8,$9,$10,$11,$12,'validated','valid_traffic',$13,$14,$15,$15,$15)
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING id`,
        [
          revId,
          persistedValidationId,
          revIdemKey,
          pubUid,
          advUid,
          campaign.id,
          unit.id,
          params.eventType === 'impression' ? 'ad_impression' : 'ad_click',
          advCost,
          pubShare,
          platformProfit,
          toInt(params.riskScore, 0),
          reconId,
          hourlyKey || '',
          now,
        ]
      );
      if (valRevRes.rows.length === 0) {
        throw new Error(`Duplicate validated revenue_validations idempotency_key blocked (${revIdemKey})`);
      }
    }

    return {
      unit: nextUnit,
      campaign: nextCmp,
      advUser: nextAdv,
      pubUser: nextPub,
      ledgerEntries,
      reconciliationId: reconId,
      revenueValidationId: revId,
      ...(persistedValidationId ? { persistedValidationId } : {}),
    };
  })
  );
}

export async function txProcessMonetizedGateSpend(params: {
  campaignId: string;
  eventType: 'impression' | 'click';
  isValid: boolean;
  advertiserCost: number;
  sourceLabel?: string;
  idempotencyKey?: string;
  slotPosition?: string;
  sessionId?: string;
  ipHash?: string;
  country?: string;
  device?: string;
  viewMs?: number;
  fraudReason?: string;
}): Promise<{ campaign?: Record<string, any>; advUser?: Record<string, any>; ledgerEntry?: Record<string, any>; deduplicated?: boolean; blockedReason?: string }> {
  return withTransaction(async (client) => {
    const now = new Date().toISOString();
    const cRes = await client.query('SELECT * FROM ad_campaigns WHERE id = $1 FOR UPDATE', [params.campaignId]);
    if (cRes.rows.length === 0) return {};
    const cmp = mapCampaignRow(cRes.rows[0]);
    if (String(cmp.status || '').toLowerCase() !== 'active') {
      return { campaign: cmp, blockedReason: 'campaign_not_active' };
    }
    const cost = params.isValid ? roundMoney(Math.max(0, params.advertiserCost)) : 0;
    const advId = String(cmp.advertiserId || '');
    const targetTable = params.eventType === 'impression' ? 'ad_impressions' : 'ad_clicks';
    const idemKey = String(params.idempotencyKey || `gate:${params.eventType}:${params.campaignId}:${genId('ev')}`);

    const existingEvt = await client.query(
      `SELECT id FROM ${targetTable} WHERE idempotency_key = $1 LIMIT 1`,
      [idemKey]
    );
    if (existingEvt.rows.length > 0) {
      return { campaign: cmp, deduplicated: true };
    }

    const recordGateAudit = async (validFlag: boolean, finalCost: number, reasonText: string) => {
      await client.query(
        `INSERT INTO ${targetTable} (
          id, idempotency_key, source_type, slot_position, unit_id, website_id, website_domain,
          publisher_id, campaign_id, advertiser_id, session_id, ip_hash, country, device,
          view_ms, is_valid, fraud_reason, pricing_model, advertiser_cost, pub_share, platform_profit, created_at
        ) VALUES ($1,$2,'direct_link_gate',$3,'','','direct-link-gate','',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,0,$14,$15)
        ON CONFLICT (idempotency_key) DO NOTHING`,
        [
          genId(params.eventType === 'impression' ? 'gimp' : 'gclk'),
          idemKey,
          String(params.slotPosition || 'gate_slot'),
          params.campaignId,
          advId,
          String(params.sessionId || ''),
          String(params.ipHash || ''),
          String(params.country || 'ID'),
          String(params.device || 'desktop'),
          toInt(params.viewMs, 0),
          validFlag,
          String(reasonText || ''),
          String(cmp.pricingModel || 'cpm'),
          roundMoney(finalCost),
          now,
        ]
      );
    };

    const totalBudget = toNum(cmp.totalBudget, 0);
    const currentSpent = toNum(cmp.spentBudget, 0);
    if (params.isValid && totalBudget > 0 && currentSpent >= totalBudget) {
      await recordGateAudit(false, 0, 'total_budget_exhausted');
      const completedCmp = await client.query(
        `UPDATE ad_campaigns SET status = 'completed', updated_at = $2 WHERE id = $1 RETURNING *`,
        [params.campaignId, now]
      );
      return { campaign: mapCampaignRow(completedCmp.rows[0]), blockedReason: 'total_budget_exhausted' };
    }

    const dailyBudget = toNum(cmp.dailyBudget, 0);
    if (cost > 0 && dailyBudget > 0) {
      const todaySpendRes = await client.query(
        `SELECT (
           COALESCE((SELECT SUM(advertiser_cost) FROM ad_impressions WHERE campaign_id = $1 AND is_valid = true AND created_at >= date_trunc('day', NOW())), 0) +
           COALESCE((SELECT SUM(advertiser_cost) FROM ad_clicks WHERE campaign_id = $1 AND is_valid = true AND created_at >= date_trunc('day', NOW())), 0)
         ) AS spent_today`,
        [params.campaignId]
      );
      const spentToday = toNum(todaySpendRes.rows[0]?.spent_today, 0);
      if (spentToday + cost > dailyBudget + 1e-6) {
        await recordGateAudit(false, 0, 'daily_budget_reached');
        return { campaign: cmp, blockedReason: 'daily_budget_reached' };
      }
    }

    let advUser: Record<string, any> | undefined;
    if (cost > 0 && advId) {
      const uPreRes = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [advId]);
      if (uPreRes.rows.length > 0) {
        advUser = mapUserRow(uPreRes.rows[0]);
        const totalAdvFunds = roundMoney(toNum(advUser.promoCreditBalance, 0) + toNum(advUser.advertiserBalance, 0));
        if (totalAdvFunds + 1e-9 < cost) {
          await recordGateAudit(false, 0, 'insufficient_advertiser_balance');
          const pausedCmp = await client.query(
            `UPDATE ad_campaigns SET status = 'paused', extra_data = COALESCE(extra_data, '{}'::jsonb) || jsonb_build_object('pauseReason', 'insufficient_advertiser_balance'), updated_at = $2 WHERE advertiser_id = $1 AND status = 'active' RETURNING *`,
            [advId, now]
          );
          return { campaign: mapCampaignRow(pausedCmp.rows[0]), advUser, blockedReason: 'insufficient_advertiser_balance' };
        }
      }
    }

    await recordGateAudit(params.isValid, cost, params.isValid ? '' : (params.fraudReason || 'invalid_traffic'));

    const nextSpent = roundMoney(currentSpent + cost);
    const nextStatus = totalBudget > 0 && nextSpent >= totalBudget ? 'completed' : cmp.status;

    const updCmp = await client.query(
      `UPDATE ad_campaigns SET
         impressions = impressions + $2,
         valid_clicks = valid_clicks + $3,
         invalid_impressions = invalid_impressions + $4,
         invalid_clicks = invalid_clicks + $5,
         spent_budget = $6,
         status = $7,
         updated_at = $8
       WHERE id = $1 RETURNING *`,
      [
        params.campaignId,
        params.eventType === 'impression' && params.isValid ? 1 : 0,
        params.eventType === 'click' && params.isValid ? 1 : 0,
        params.eventType === 'impression' && !params.isValid ? 1 : 0,
        params.eventType === 'click' && !params.isValid ? 1 : 0,
        nextSpent,
        nextStatus,
        now,
      ]
    );
    const nextCampaign = mapCampaignRow(updCmp.rows[0]);

    let ledgerEntry: Record<string, any> | undefined;
    if (cost > 0 && advId && advUser) {
      let rem = cost;
      let nextPromo = toNum(advUser.promoCreditBalance, 0);
      if (nextPromo > 0) {
        const used = Math.min(nextPromo, rem);
        nextPromo = roundMoney(nextPromo - used);
        rem = roundMoney(rem - used);
      }
      const nextBal = roundMoney(Math.max(0, toNum(advUser.advertiserBalance, 0) - rem));
      const uUpd = await client.query(
        `UPDATE users SET advertiser_balance = $2, promo_credit_balance = $3, updated_at = $4 WHERE uid = $1 RETURNING *`,
        [advId, nextBal, nextPromo, now]
      );
      advUser = mapUserRow(uUpd.rows[0]);
      // Pause after a successful charge exhausts all advertiser funds.
      if (
        roundMoney(toNum(advUser.promoCreditBalance, 0) + toNum(advUser.advertiserBalance, 0)) <= 1e-9 &&
        nextCampaign.status !== 'completed'
      ) {
        const exhaustedCmp = await client.query(
          `UPDATE ad_campaigns
             SET status = 'paused',
                 extra_data = COALESCE(extra_data, '{}'::jsonb) || jsonb_build_object('pauseReason', 'insufficient_advertiser_balance'),
                 updated_at = $2
           WHERE id = $1 AND status = 'active'
           RETURNING *`,
          [params.campaignId, now]
        );
        const currentPaused = exhaustedCmp.rows.find((row: any) => String(row.id) === String(params.campaignId));
        if (currentPaused) {
          Object.assign(nextCampaign, mapCampaignRow(currentPaused));
        }
      }
      ledgerEntry = await pgInsertLedger(
        {
          id: genId('tx'),
          userId: advId,
          roleContext: 'advertiser',
          type: 'ad_spend',
          amountUsd: -cost,
          platformFeeUsd: cost,
          balanceAfterUsd: advUser.advertiserBalance,
          referenceId: params.campaignId,
          description: `${params.eventType === 'impression' ? 'Tayangan' : 'Klik'} iklan "${nextCampaign.title || nextCampaign.name}" (${params.sourceLabel || 'direct-link-gate'})`,
          status: 'completed',
          createdAt: now,
        },
        client
      );
    }
    return { campaign: nextCampaign, advUser, ledgerEntry };
  });
}

// --- Canonical Public Stats computed directly from PostgreSQL ---
const COUNTRY_NAME_TO_ISO_DB: Record<string, string> = {
  indonesia: 'ID', 'united states': 'US', usa: 'US', 'united kingdom': 'GB', uk: 'GB',
  singapore: 'SG', singapura: 'SG', malaysia: 'MY', australia: 'AU', india: 'IN',
  japan: 'JP', jepang: 'JP', germany: 'DE', jerman: 'DE', france: 'FR', prancis: 'FR',
  netherlands: 'NL', belanda: 'NL', canada: 'CA', kanada: 'CA', brazil: 'BR', brasil: 'BR',
  philippines: 'PH', filipina: 'PH', thailand: 'TH', vietnam: 'VN', 'south korea': 'KR',
  'korea selatan': 'KR', taiwan: 'TW', 'hong kong': 'HK',
};

function normIsoCountry(raw: unknown): string | null {
  const val = String(raw || '').trim();
  if (!val) return null;
  const lower = val.toLowerCase();
  if (['other', 'global', 'unknown', 'n/a', '-', 'none', 'null', 'undefined'].includes(lower)) return null;
  if (COUNTRY_NAME_TO_ISO_DB[lower]) return COUNTRY_NAME_TO_ISO_DB[lower];
  const upper = val.toUpperCase();
  return /^[A-Z]{2}$/.test(upper) ? upper : null;
}

export async function queryCanonicalPublicStats(): Promise<{
  totalClicks: number;
  totalAdImpressions: number;
  totalUsers: number;
  totalCountries: number;
  totalEarningsUsd: number;
}> {
  const [usersRes, shortRes, directRes, adUnitsRes, clicksRes] = await Promise.all([
    query(`SELECT uid, email, role, country, extra_data->>'taxCountry' AS tax_country, total_earnings, deletion_status, updated_at FROM users WHERE deletion_status IS DISTINCT FROM 'deleted'`),
    query(`SELECT id, user_id, valid_clicks, earnings FROM short_links`),
    query(`SELECT id, user_id, valid_clicks, earnings FROM direct_links`),
    query(`SELECT id, user_id, impressions, clicks, valid_clicks, earnings_usd FROM ad_units`),
    query(`SELECT link_id, owner_id, country, earned_amount, credited FROM link_clicks WHERE is_valid = true AND is_bot = false`),
  ]);

  const dedupUsersByKey = new Map<string, QueryResultRow>();
  for (const u of usersRes.rows) {
    const emailKey = String(u.email || '').trim().toLowerCase();
    const dedupKey = emailKey ? `email:${emailKey}` : `uid:${String(u.uid)}`;
    const prev = dedupUsersByKey.get(dedupKey);
    if (!prev || String(u.updated_at || '') > String(prev.updated_at || '')) {
      dedupUsersByKey.set(dedupKey, u);
    }
  }
  const activeUsers = Array.from(dedupUsersByKey.values());
  const totalUsers = activeUsers.filter((u) => ['publisher', 'advertiser', 'both'].includes(String(u.role || '').toLowerCase())).length;

  const countrySet = new Set<string>();
  for (const u of activeUsers) {
    const c = normIsoCountry(u.country || u.tax_country);
    if (c) countrySet.add(c);
  }

  const validClicksByLinkId = new Map<string, number>();
  const validClickEarningsByOwner = new Map<string, number>();
  const uncreditedValidEarningsByOwner = new Map<string, number>();
  for (const c of clicksRes.rows) {
    const lId = String(c.link_id || '').trim();
    if (lId) validClicksByLinkId.set(lId, (validClicksByLinkId.get(lId) || 0) + 1);
    const oid = String(c.owner_id || '').trim();
    const earned = toNum(c.earned_amount, 0);
    if (oid && oid !== 'guest' && earned > 0) {
      validClickEarningsByOwner.set(oid, (validClickEarningsByOwner.get(oid) || 0) + earned);
      if (!c.credited) {
        uncreditedValidEarningsByOwner.set(oid, (uncreditedValidEarningsByOwner.get(oid) || 0) + earned);
      }
    }
    const cc = normIsoCountry(c.country);
    if (cc) countrySet.add(cc);
  }

  const accountedLinkIds = new Set<string>();
  let totalValidClicks = 0;
  for (const s of shortRes.rows) {
    const id = String(s.id);
    accountedLinkIds.add(id);
    totalValidClicks += Math.max(toInt(s.valid_clicks, 0), validClicksByLinkId.get(id) || 0);
  }
  for (const d of directRes.rows) {
    const id = String(d.id);
    accountedLinkIds.add(id);
    totalValidClicks += Math.max(toInt(d.valid_clicks, 0), validClicksByLinkId.get(id) || 0);
  }
  for (const [lId, cnt] of validClicksByLinkId.entries()) {
    if (!accountedLinkIds.has(lId)) totalValidClicks += cnt;
  }
  for (const au of adUnitsRes.rows) {
    totalValidClicks += Math.max(0, toInt(au.valid_clicks ?? au.clicks, 0));
  }
  const totalAdImpressions = adUnitsRes.rows.reduce((sum, u) => sum + toInt(u.impressions, 0), 0);

  const linkEarningsByOwner = new Map<string, number>();
  for (const s of shortRes.rows) {
    const oid = String(s.user_id || '');
    if (oid) linkEarningsByOwner.set(oid, (linkEarningsByOwner.get(oid) || 0) + toNum(s.earnings, 0));
  }
  for (const d of directRes.rows) {
    const oid = String(d.user_id || '');
    if (oid) linkEarningsByOwner.set(oid, (linkEarningsByOwner.get(oid) || 0) + toNum(d.earnings, 0));
  }
  for (const au of adUnitsRes.rows) {
    const oid = String(au.user_id || '');
    if (oid) linkEarningsByOwner.set(oid, (linkEarningsByOwner.get(oid) || 0) + toNum(au.earnings_usd, 0));
  }

  const allEarningOwners = new Set<string>();
  for (const u of activeUsers) allEarningOwners.add(String(u.uid));
  for (const oid of validClickEarningsByOwner.keys()) allEarningOwners.add(oid);
  for (const oid of linkEarningsByOwner.keys()) allEarningOwners.add(oid);

  let totalEarningsUsd = 0;
  for (const oid of allEarningOwners) {
    const u = activeUsers.find((rec) => String(rec.uid) === oid);
    const userRecorded = toNum(u?.total_earnings, 0);
    const uncredited = uncreditedValidEarningsByOwner.get(oid) || 0;
    const fromClicks = validClickEarningsByOwner.get(oid) || 0;
    const fromLinks = linkEarningsByOwner.get(oid) || 0;
    totalEarningsUsd += Math.max(userRecorded + uncredited, fromClicks, fromLinks);
  }

  return {
    totalClicks: totalValidClicks,
    totalAdImpressions,
    totalUsers,
    totalCountries: countrySet.size,
    totalEarningsUsd: Number(totalEarningsUsd.toFixed(4)),
  };
}

// --- Hydrate In-Memory Runtime Store from Neon PostgreSQL ---
export async function hydratePlatformStoreFromPostgres(targetStore: Record<string, any>): Promise<void> {
  const [
    usersRes, shortRes, directRes, clicksRes, websitesRes, adUnitsRes, campaignsRes,
    withdrawalsRes, topupsRes, ledgerRes, kycRes, notifsRes, auditRes, settingsRes,
    adsenseRes, cpmRes, ticketsRes, chatRes, articlesRes, helpArticlesRes, themesRes,
    guestRes, blockedAdsRes, adReportsRes, fraudAlertsRes, appealsRes, blacklistRes,
    sessionsRes, emailActRes, emailLogsRes, notifReadsRes, kvRes, eventsRes,
  ] = await Promise.all([
    query('SELECT * FROM users'),
    query('SELECT * FROM short_links'),
    query('SELECT * FROM direct_links'),
    query('SELECT * FROM link_clicks ORDER BY created_at DESC LIMIT 10000'),
    query('SELECT * FROM websites'),
    query('SELECT * FROM ad_units'),
    query('SELECT * FROM ad_campaigns'),
    query('SELECT * FROM withdrawals'),
    query('SELECT * FROM advertiser_topups'),
    query('SELECT * FROM wallet_ledger ORDER BY created_at DESC LIMIT 5000'),
    query('SELECT * FROM identity_verifications'),
    query('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 2000'),
    query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 3000'),
    query(`SELECT * FROM settings WHERE id = 'public'`),
    query('SELECT * FROM adsense_integrations'),
    query('SELECT * FROM country_cpm_rates'),
    query('SELECT * FROM support_tickets'),
    query('SELECT * FROM support_chat_messages ORDER BY created_at ASC'),
    query('SELECT * FROM articles'),
    query('SELECT * FROM help_articles'),
    query('SELECT * FROM website_themes'),
    query('SELECT * FROM guest_links'),
    query('SELECT * FROM blocked_ads'),
    query('SELECT * FROM ad_reports'),
    query('SELECT * FROM fraud_alerts ORDER BY created_at DESC'),
    query('SELECT * FROM traffic_appeals ORDER BY created_at DESC'),
    query('SELECT * FROM blacklisted_ips'),
    query('SELECT * FROM user_sessions'),
    query('SELECT * FROM email_activations'),
    query('SELECT * FROM email_logs ORDER BY timestamp DESC LIMIT 1000'),
    query('SELECT * FROM notification_reads'),
    query('SELECT key, value FROM platform_state_kv'),
    query('SELECT * FROM publisher_events ORDER BY start_at DESC, created_at DESC').catch(() => ({ rows: [] })),
  ]);

  targetStore.users = {};
  for (const r of usersRes.rows) { const u = mapUserRow(r); targetStore.users[u.uid] = u; }

  targetStore.shortLinks = {};
  for (const r of shortRes.rows) { const s = mapShortLinkRow(r); targetStore.shortLinks[s.id] = s; }

  targetStore.directLinks = {};
  for (const r of directRes.rows) { const d = mapDirectLinkRow(r); targetStore.directLinks[d.id] = d; }

  targetStore.clicks = {};
  for (const r of clicksRes.rows) { const c = mapClickRow(r); targetStore.clicks[c.id] = c; }

  targetStore.websites = {};
  for (const r of websitesRes.rows) { const w = mapWebsiteRow(r); targetStore.websites[w.id] = w; }

  targetStore.publisherAdUnits = {};
  for (const r of adUnitsRes.rows) { const au = mapAdUnitRow(r); targetStore.publisherAdUnits[au.id] = au; }

  targetStore.campaigns = {};
  for (const r of campaignsRes.rows) { const c = mapCampaignRow(r); targetStore.campaigns[c.id] = c; }

  targetStore.withdrawals = {};
  for (const r of withdrawalsRes.rows) { const w = mapWithdrawalRow(r); targetStore.withdrawals[w.id] = w; }

  targetStore.topups = {};
  for (const r of topupsRes.rows) { const t = mapTopupRow(r); targetStore.topups[t.id] = t; }

  targetStore.walletTransactions = ledgerRes.rows.map(mapLedgerRow);

  targetStore.identityVerifications = {};
  for (const r of kycRes.rows) { const k = mapKycRow(r); targetStore.identityVerifications[k.id] = k; }

  targetStore.notifications = {};
  for (const r of notifsRes.rows) { const n = mapNotificationRow(r); targetStore.notifications[n.id] = n; }

  targetStore.publisherEvents = {};
  for (const r of (eventsRes?.rows || [])) {
    const ev = mapPublisherEventRow(r);
    targetStore.publisherEvents[ev.id] = ev;
  }

  targetStore.auditLogs = {};
  for (const r of auditRes.rows) { const a = mapAuditLogRow(r); targetStore.auditLogs[a.id] = a; }

  if (settingsRes.rows.length > 0 && settingsRes.rows[0].data) {
    targetStore.settings = settingsRes.rows[0].data;
  }

  targetStore.adsenseConfigs = {};
  for (const r of adsenseRes.rows) {
    const extra = r.extra_data && typeof r.extra_data === 'object' ? r.extra_data : {};
    targetStore.adsenseConfigs[r.id] = {
      ...extra,
      id: r.id,
      userId: r.user_id,
      websiteId: r.website_id || '',
      websiteUrl: r.website_url || '',
      publisherId: r.publisher_id || '',
      clientId: r.client_id || '',
      adUnitName: r.ad_unit_name || '',
      adSlotId: r.ad_slot_id || '',
      adPlacement: r.ad_placement || 'display',
      status: r.status || 'active',
      autoAds: Boolean(r.auto_ads),
      adCode: r.ad_code || '',
      adsTxtContent: r.ads_txt_content || '',
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
    };
  }

  targetStore.cpmRates = {};
  for (const r of cpmRes.rows) {
    targetStore.cpmRates[r.country_code] = {
      countryCode: r.country_code,
      countryName: r.country_name,
      cpmRate: toNum(r.cpm_rate, 0.5),
      cpcRate: toNum(r.cpc_rate, 0.01),
      mobileMultiplier: toNum(r.mobile_multiplier, 1),
      desktopMultiplier: toNum(r.desktop_multiplier, 1.05),
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
    };
  }

  targetStore.tickets = {};
  for (const r of ticketsRes.rows) {
    const extra = r.extra_data && typeof r.extra_data === 'object' ? r.extra_data : {};
    targetStore.tickets[r.id] = {
      ...extra,
      id: r.id,
      userId: r.user_id,
      subject: r.subject,
      category: r.category,
      priority: r.priority,
      status: r.status,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
    };
  }

  targetStore.liveChatMessages = {};
  for (const r of chatRes.rows) {
    const tid = String(r.ticket_id);
    if (!targetStore.liveChatMessages[tid]) targetStore.liveChatMessages[tid] = [];
    const extra = r.extra_data && typeof r.extra_data === 'object' ? r.extra_data : {};
    targetStore.liveChatMessages[tid].push({
      ...extra,
      id: r.id,
      ticketId: tid,
      senderId: r.sender_id,
      senderName: r.sender_name,
      senderRole: r.sender_role,
      message: r.message,
      isInternalNote: Boolean(r.is_internal_note),
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    });
  }

  targetStore.articles = {};
  for (const r of articlesRes.rows) {
    if (r.data) targetStore.articles[r.id] = r.data;
  }

  targetStore.helpArticles = {};
  for (const r of helpArticlesRes.rows) {
    if (r.data) targetStore.helpArticles[r.id] = r.data;
  }

  if (themesRes.rows.length > 0) {
    targetStore.themeState = targetStore.themeState || {};
    targetStore.themeState.themes = targetStore.themeState.themes || {};
    for (const r of themesRes.rows) {
      if (r.data) targetStore.themeState.themes[r.id] = r.data;
    }
  }

  targetStore.guestLinks = {};
  for (const r of guestRes.rows) {
    targetStore.guestLinks[r.slug] = {
      slug: r.slug,
      originalUrl: r.original_url,
      redirectMode: r.redirect_mode,
      clicks: toInt(r.clicks, 0),
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    };
  }

  targetStore.blockedAds = {};
  for (const r of blockedAdsRes.rows) {
    targetStore.blockedAds[r.id] = {
      id: r.id,
      userId: r.user_id,
      campaignId: r.campaign_id,
      advertiserId: r.advertiser_id,
      reason: r.reason,
      sourcePath: r.source_path,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    };
  }

  targetStore.adReports = {};
  for (const r of adReportsRes.rows) {
    if (r.data) targetStore.adReports[r.id] = r.data;
  }

  targetStore.fraudAlerts = fraudAlertsRes.rows.map((r) => r.data).filter(Boolean);
  targetStore.trafficAppeals = appealsRes.rows.map((r) => r.data).filter(Boolean);

  targetStore.blacklistedIps = {};
  for (const r of blacklistRes.rows) {
    if (r.data) targetStore.blacklistedIps[r.id] = r.data;
  }

  targetStore.userSessions = {};
  for (const r of sessionsRes.rows) {
    if (r.data) targetStore.userSessions[r.session_id] = r.data;
  }

  targetStore.emailActivations = {};
  for (const r of emailActRes.rows) {
    if (r.data) {
      targetStore.emailActivations[r.uid] = {
        ...r.data,
        uid: String(r.uid),
        email: String(r.email || r.data.email || ''),
        tokenHash: String(r.token_hash || r.data.tokenHash || ''),
        expiresAtMs: Number(r.expires_at_ms || r.data.expiresAtMs || 0),
        ...(r.used_at ? { usedAt: new Date(r.used_at).toISOString() } : r.data.usedAt ? { usedAt: r.data.usedAt } : {}),
      };
    }
  }

  targetStore.emailLogs = emailLogsRes.rows.map((r) => r.data).filter(Boolean);

  targetStore.userNotificationReads = {};
  targetStore.userNotificationReadAt = {};
  targetStore.userNotificationReadRoles = {};
  for (const r of notifReadsRes.rows) {
    const uid = String(r.user_id);
    const nid = String(r.notification_id);
    const roleCtx = String(r.role_context || 'both');
    const ts = r.read_at ? new Date(r.read_at).toISOString() : new Date().toISOString();
    if (roleCtx === 'publisher' || roleCtx === 'advertiser') {
      targetStore.userNotificationReadRoles[uid] = targetStore.userNotificationReadRoles[uid] || {};
      targetStore.userNotificationReadRoles[uid][roleCtx] = targetStore.userNotificationReadRoles[uid][roleCtx] || {};
      targetStore.userNotificationReadRoles[uid][roleCtx][nid] = ts;
    } else {
      targetStore.userNotificationReads[uid] = targetStore.userNotificationReads[uid] || {};
      targetStore.userNotificationReads[uid][nid] = true;
      targetStore.userNotificationReadAt[uid] = targetStore.userNotificationReadAt[uid] || {};
      targetStore.userNotificationReadAt[uid][nid] = ts;
    }
  }

  const kvMap = new Map<string, any>();
  for (const r of kvRes.rows) kvMap.set(r.key, r.value);

  const assignKv = (kvKey: string, storeKey: string) => {
    if (kvMap.has(kvKey) && kvMap.get(kvKey) !== null) {
      targetStore[storeKey] = kvMap.get(kvKey);
    }
  };
  assignKv('admin_profile', 'adminProfile');
  assignKv('admin_login_logs', 'adminLoginLogs');
  assignKv('user_two_factor', 'userTwoFactor');
  assignKv('advertiser_balance_alerts', 'advertiserBalanceAlerts');
  assignKv('advertiser_activity_logs', 'advertiserActivityLogs');
  assignKv('advertiser_campaign_alerts', 'advertiserCampaignAlerts');
  assignKv('ad_conversion_pixels', 'adConversionPixels');
  assignKv('ad_conversion_events', 'adConversionEvents');
  assignKv('auto_smtp', 'autoSmtp');
  assignKv('integrations', 'integrations');
  assignKv('login_history', 'loginHistory');
  assignKv('public_advertisers', 'publicAdvertisers');
  assignKv('advertiser_webhooks', 'advertiserWebhooks');
  assignKv('monetized_ad_events', 'monetizedAdEvents');
  assignKv('admin_roles', 'adminRoles');
  assignKv('premium_plans', 'premiumPlans');
  assignKv('premium_subscriptions', 'premiumSubscriptions');
  assignKv('webhook_logs', 'webhookLogs');
  assignKv('contact_messages', 'contactMessages');
  assignKv('sdk_request_logs', 'sdkRequestLogs');
  assignKv('sdk_error_logs', 'sdkErrorLogs');
  assignKv('sdk_diagnostic_pings', 'sdkDiagnosticPings');
  assignKv('processed_public_ad_event_ids', 'processedPublicAdEventIds');
  assignKv('deleted_accounts', 'deletedAccounts');
  assignKv('deleted_email_hashes', 'deletedEmailHashes');
  if (kvMap.has('theme_meta') && kvMap.get('theme_meta')) {
    const tm = kvMap.get('theme_meta');
    targetStore.themeState = {
      ...(targetStore.themeState || {}),
      activeThemeId: tm.activeThemeId,
      defaultThemeId: tm.defaultThemeId,
      customOverrides: tm.customOverrides,
      updatedBy: tm.updatedBy,
      updatedAt: tm.updatedAt,
    };
  }
}

// --- Flush Store Changes to PostgreSQL (Non-destructive sync; never overwrites transactional balances!) ---
let flushInFlight = false;
let flushQueued = false;

export async function flushStoreMetadataToPostgres(store: Record<string, any>): Promise<void> {
  if (!hasDatabaseUrl() || !schemaInitialized) return;
  if (flushInFlight) {
    flushQueued = true;
    return;
  }
  flushInFlight = true;
  const client = getPool();
  const runStep = async (fn: () => Promise<unknown>) => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await fn();
        return;
      } catch (err: any) {
        const code = String(err?.code || '');
        if ((code === '40P01' || code === '40001') && attempt < 3) {
          await new Promise((r) => setTimeout(r, 40 * attempt + Math.floor(Math.random() * 30)));
          continue;
        }
        throw err;
      }
    }
  };
  try {
    if (store.settings) await runStep(() => pgUpsertSettings(store.settings, client));

    const cpmRates = (Object.values(store.cpmRates || {}) as any[])
      .filter((r) => Boolean(r?.countryCode))
      .sort((a, b) => String(a.countryCode).localeCompare(String(b.countryCode)));
    for (const r of cpmRates) {
      await runStep(() =>
        client.query(
          `INSERT INTO country_cpm_rates (country_code, country_name, cpm_rate, cpc_rate, mobile_multiplier, desktop_multiplier, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (country_code) DO UPDATE SET
             country_name = EXCLUDED.country_name,
             cpm_rate = EXCLUDED.cpm_rate,
             cpc_rate = EXCLUDED.cpc_rate,
             mobile_multiplier = EXCLUDED.mobile_multiplier,
             desktop_multiplier = EXCLUDED.desktop_multiplier,
             updated_at = EXCLUDED.updated_at`,
          [
            String(r.countryCode).toUpperCase(),
            String(r.countryName || r.countryCode),
            toNum(r.cpmRate, 0.5),
            toNum(r.cpcRate, 0.01),
            toNum(r.mobileMultiplier, 1),
            toNum(r.desktopMultiplier, 1.05),
            toTimestampOrNull(r.updatedAt) || new Date().toISOString(),
          ]
        )
      );
    }

    const auditItems = (Object.values(store.auditLogs || {}) as any[])
      .filter((a) => Boolean(a?.id))
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    for (const a of auditItems) {
      await runStep(() => pgInsertAuditLog(a, client));
    }

    const notifItems = (Object.values(store.notifications || {}) as any[])
      .filter((n) => Boolean(n?.id))
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    for (const n of notifItems) {
      await runStep(() => pgUpsertNotification(n, client));
    }

    // Sync notification reads (sorted deterministically to prevent lock inversion)
    for (const uid of Object.keys(store.userNotificationReads || {}).sort()) {
      const map = store.userNotificationReads[uid] || {};
      for (const nid of Object.keys(map).sort()) {
        if (!map[nid]) continue;
        const ts = toTimestampOrNull(store.userNotificationReadAt?.[uid]?.[nid]) || new Date().toISOString();
        await runStep(() =>
          client.query(
            `INSERT INTO notification_reads (user_id, notification_id, role_context, read_at)
             VALUES ($1,$2,'both',$3) ON CONFLICT (user_id, notification_id, role_context) DO NOTHING`,
            [uid, nid, ts]
          )
        );
      }
    }
    for (const uid of Object.keys(store.userNotificationReadRoles || {}).sort()) {
      const roleObj = store.userNotificationReadRoles[uid] || {};
      for (const roleCtx of ['publisher', 'advertiser'] as const) {
        const roleMap = roleObj?.[roleCtx] || {};
        for (const nid of Object.keys(roleMap).sort()) {
          const ts = toTimestampOrNull(roleMap[nid]) || new Date().toISOString();
          await runStep(() =>
            client.query(
              `INSERT INTO notification_reads (user_id, notification_id, role_context, read_at)
               VALUES ($1,$2,$3,$4) ON CONFLICT (user_id, notification_id, role_context) DO NOTHING`,
              [uid, nid, roleCtx, ts]
            )
          );
        }
      }
    }

    const articleItems = (Object.values(store.articles || {}) as any[])
      .filter((art) => Boolean(art?.id))
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    for (const art of articleItems) {
      await runStep(() =>
        client.query(
          `INSERT INTO articles (id, slug, title, category, status, data, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)
           ON CONFLICT (id) DO UPDATE SET
             slug = EXCLUDED.slug, title = EXCLUDED.title, category = EXCLUDED.category,
             status = EXCLUDED.status, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
          [
            String(art.id), String(art.slug || ''), String(art.title || ''), String(art.category || 'Berita'),
            String(art.status || 'published'), JSON.stringify(art),
            toTimestampOrNull(art.createdAt) || new Date().toISOString(),
            toTimestampOrNull(art.updatedAt) || new Date().toISOString(),
          ]
        )
      );
    }

    const helpItems = (Object.values(store.helpArticles || {}) as any[])
      .filter((hArt) => Boolean(hArt?.id))
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    for (const hArt of helpItems) {
      await runStep(() =>
        client.query(
          `INSERT INTO help_articles (id, slug, title, category, status, data, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)
           ON CONFLICT (id) DO UPDATE SET
             slug = EXCLUDED.slug, title = EXCLUDED.title, category = EXCLUDED.category,
             status = EXCLUDED.status, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
          [
            String(hArt.id), String(hArt.slug || ''), String(hArt.title || ''), String(hArt.category || 'Tutorial'),
            String(hArt.status || 'published'), JSON.stringify(hArt),
            toTimestampOrNull(hArt.createdAt) || new Date().toISOString(),
            toTimestampOrNull(hArt.updatedAt) || new Date().toISOString(),
          ]
        )
      );
    }

    if (store.themeState?.themes && typeof store.themeState.themes === 'object') {
      const themes = (Object.values(store.themeState.themes) as any[])
        .filter((t) => Boolean(t?.id))
        .sort((a, b) => String(a.id).localeCompare(String(b.id)));
      for (const t of themes) {
        await runStep(() =>
          client.query(
            `INSERT INTO website_themes (id, name, category, is_default, data, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7)
             ON CONFLICT (id) DO UPDATE SET
               name = EXCLUDED.name, category = EXCLUDED.category, is_default = EXCLUDED.is_default,
               data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
            [
              String(t.id), String(t.name || t.id), String(t.category || 'Minimalist'),
              Boolean(t.isDefault), JSON.stringify(t),
              toTimestampOrNull(t.createdAt) || new Date().toISOString(),
              toTimestampOrNull(t.updatedAt) || new Date().toISOString(),
            ]
          )
        );
      }
      await runStep(() =>
        pgUpsertKv(
          'theme_meta',
          {
            activeThemeId: store.themeState.activeThemeId,
            defaultThemeId: store.themeState.defaultThemeId,
            customOverrides: store.themeState.customOverrides || null,
            updatedBy: store.themeState.updatedBy || 'system',
            updatedAt: store.themeState.updatedAt || new Date().toISOString(),
          },
          client
        )
      );
    }

    const guestList = (Object.values(store.guestLinks || {}) as any[])
      .filter((gl) => Boolean(gl?.slug))
      .sort((a, b) => String(a.slug).localeCompare(String(b.slug)));
    for (const gl of guestList) {
      await runStep(() =>
        client.query(
          `INSERT INTO guest_links (slug, original_url, redirect_mode, clicks, created_at)
           VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (slug) DO UPDATE SET clicks = GREATEST(guest_links.clicks, EXCLUDED.clicks)`,
          [String(gl.slug), String(gl.originalUrl), String(gl.redirectMode || 'direct'), toInt(gl.clicks, 0), toTimestampOrNull(gl.createdAt) || new Date().toISOString()]
        )
      );
    }

    const blockedList = (Object.values(store.blockedAds || {}) as any[])
      .filter((b) => Boolean(b?.id))
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    for (const b of blockedList) {
      await runStep(() =>
        client.query(
          `INSERT INTO blocked_ads (id, user_id, campaign_id, advertiser_id, reason, source_path, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
          [String(b.id), String(b.userId || ''), String(b.campaignId || ''), String(b.advertiserId || ''), String(b.reason || ''), String(b.sourcePath || ''), toTimestampOrNull(b.createdAt) || new Date().toISOString()]
        )
      );
    }

    const adReportList = (Object.values(store.adReports || {}) as any[])
      .filter((rpt) => Boolean(rpt?.id))
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    for (const rpt of adReportList) {
      await runStep(() =>
        client.query(
          `INSERT INTO ad_reports (id, campaign_id, reporter_user_id, status, data, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7)
           ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
          [String(rpt.id), String(rpt.campaignId || ''), String(rpt.reporterUserId || ''), String(rpt.status || 'open'), JSON.stringify(rpt), toTimestampOrNull(rpt.createdAt) || new Date().toISOString(), toTimestampOrNull(rpt.updatedAt) || new Date().toISOString()]
        )
      );
    }

    const fraudList = (Array.isArray(store.fraudAlerts) ? store.fraudAlerts : [])
      .filter((fa: any) => Boolean(fa?.id))
      .sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)));
    for (const fa of fraudList) {
      await runStep(() =>
        client.query(
          `INSERT INTO fraud_alerts (id, target_user_id, ad_unit_id, campaign_id, severity, status, data, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)
           ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
          [String(fa.id), String(fa.targetUserId || ''), String(fa.adUnitId || ''), String(fa.campaignId || ''), String(fa.severity || 'medium'), String(fa.status || 'open'), JSON.stringify(fa), toTimestampOrNull(fa.createdAt) || new Date().toISOString(), toTimestampOrNull(fa.updatedAt) || new Date().toISOString()]
        )
      );
    }

    const appealList = (Array.isArray(store.trafficAppeals) ? store.trafficAppeals : [])
      .filter((ap: any) => Boolean(ap?.id))
      .sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)));
    for (const ap of appealList) {
      await runStep(() =>
        client.query(
          `INSERT INTO traffic_appeals (id, user_id, status, data, created_at, updated_at)
           VALUES ($1,$2,$3,$4::jsonb,$5,$6)
           ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
          [String(ap.id), String(ap.userId || ''), String(ap.status || 'pending'), JSON.stringify(ap), toTimestampOrNull(ap.createdAt) || new Date().toISOString(), toTimestampOrNull(ap.updatedAt) || new Date().toISOString()]
        )
      );
    }

    const ipList = (Object.values(store.blacklistedIps || {}) as any[])
      .filter((ipItem) => Boolean(ipItem?.id))
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    for (const ipItem of ipList) {
      await runStep(() =>
        client.query(
          `INSERT INTO blacklisted_ips (id, ip, ip_hash, active, data, created_at)
           VALUES ($1,$2,$3,$4,$5::jsonb,$6)
           ON CONFLICT (id) DO UPDATE SET active = EXCLUDED.active, data = EXCLUDED.data`,
          [String(ipItem.id), String(ipItem.ip || ''), String(ipItem.ipHash || ''), ipItem.active !== false, JSON.stringify(ipItem), toTimestampOrNull(ipItem.createdAt) || new Date().toISOString()]
        )
      );
    }

    const sessList = (Object.values(store.userSessions || {}) as any[])
      .filter((sess) => Boolean(sess?.sessionId))
      .sort((a, b) => String(a.sessionId).localeCompare(String(b.sessionId)));
    for (const sess of sessList) {
      await runStep(() =>
        client.query(
          `INSERT INTO user_sessions (session_id, uid, revoked, data, created_at, last_active_at)
           VALUES ($1,$2,$3,$4::jsonb,$5,$6)
           ON CONFLICT (session_id) DO UPDATE SET revoked = EXCLUDED.revoked, data = EXCLUDED.data, last_active_at = EXCLUDED.last_active_at`,
          [String(sess.sessionId), String(sess.uid || ''), Boolean(sess.revoked), JSON.stringify(sess), toTimestampOrNull(sess.createdAt) || new Date().toISOString(), toTimestampOrNull(sess.lastActiveAt) || new Date().toISOString()]
        )
      );
    }

    const actList = (Object.values(store.emailActivations || {}) as any[])
      .filter((ea) => Boolean(ea?.uid))
      .sort((a, b) => String(a.uid).localeCompare(String(b.uid)));
    for (const ea of actList) {
      await runStep(() =>
        client.query(
          `INSERT INTO email_activations (uid, email, token_hash, expires_at_ms, used_at, data, created_at)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)
           ON CONFLICT (uid) DO UPDATE SET
             token_hash = EXCLUDED.token_hash,
             expires_at_ms = EXCLUDED.expires_at_ms,
             used_at = COALESCE(email_activations.used_at, EXCLUDED.used_at),
             data = EXCLUDED.data`,
          [
            String(ea.uid),
            String(ea.email || ''),
            String(ea.tokenHash || ''),
            toInt(ea.expiresAtMs, 0),
            toTimestampOrNull(ea.usedAt),
            JSON.stringify(ea),
            toTimestampOrNull(ea.createdAt) || new Date().toISOString(),
          ]
        )
      );
    }

    const emailLogList = (Array.isArray(store.emailLogs) ? store.emailLogs.slice(0, 300) : [])
      .filter((el: any) => Boolean(el?.id))
      .sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)));
    for (const el of emailLogList) {
      await runStep(() =>
        client.query(
          `INSERT INTO email_logs (id, template_type, recipient, subject, status, data, timestamp)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7) ON CONFLICT (id) DO NOTHING`,
          [String(el.id), String(el.templateType || 'system'), String(el.recipient || ''), String(el.subject || ''), String(el.status || 'success'), JSON.stringify(el), toTimestampOrNull(el.timestamp) || new Date().toISOString()]
        )
      );
    }

    const ticketList = (Object.values(store.tickets || {}) as any[])
      .filter((t) => Boolean(t?.id))
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    for (const t of ticketList) {
      await runStep(() =>
        client.query(
          `INSERT INTO support_tickets (id, user_id, subject, category, priority, status, extra_data, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)
           ON CONFLICT (id) DO UPDATE SET
             subject = EXCLUDED.subject, category = EXCLUDED.category, priority = EXCLUDED.priority,
             status = EXCLUDED.status, extra_data = EXCLUDED.extra_data, updated_at = EXCLUDED.updated_at`,
          [String(t.id), String(t.userId || ''), String(t.subject || ''), String(t.category || 'general'), String(t.priority || 'medium'), String(t.status || 'open'), JSON.stringify(t), toTimestampOrNull(t.createdAt) || new Date().toISOString(), toTimestampOrNull(t.updatedAt) || new Date().toISOString()]
        )
      );
    }

    for (const tid of Object.keys(store.liveChatMessages || {}).sort()) {
      if (!store.tickets?.[tid]) continue;
      const msgs = (Array.isArray(store.liveChatMessages[tid]) ? store.liveChatMessages[tid] : [])
        .filter((m: any) => Boolean(m?.id))
        .sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)));
      for (const m of msgs) {
        await runStep(() =>
          client.query(
            `INSERT INTO support_chat_messages (id, ticket_id, sender_id, sender_name, sender_role, message, is_internal_note, extra_data, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9) ON CONFLICT (id) DO NOTHING`,
            [String(m.id), tid, String(m.senderId || ''), String(m.senderName || ''), String(m.senderRole || 'user'), String(m.message || ''), Boolean(m.isInternalNote), JSON.stringify(m), toTimestampOrNull(m.createdAt) || new Date().toISOString()]
          )
        );
      }
    }

    // Sync operational KV buckets in deterministic alphabetical order
    const kvPairs: Array<[string, unknown]> = (
      [
        ['admin_profile', store.adminProfile || null],
        ['admin_login_logs', Array.isArray(store.adminLoginLogs) ? store.adminLoginLogs.slice(0, 500) : []],
        ['user_two_factor', store.userTwoFactor || {}],
        ['advertiser_balance_alerts', store.advertiserBalanceAlerts || {}],
        ['advertiser_activity_logs', store.advertiserActivityLogs || {}],
        ['advertiser_campaign_alerts', store.advertiserCampaignAlerts || {}],
        ['ad_conversion_pixels', store.adConversionPixels || {}],
        ['ad_conversion_events', Array.isArray(store.adConversionEvents) ? store.adConversionEvents.slice(0, 500) : []],
        ['auto_smtp', store.autoSmtp || null],
        ['integrations', store.integrations || null],
        ['login_history', store.loginHistory || {}],
        ['public_advertisers', store.publicAdvertisers || {}],
        ['advertiser_webhooks', store.advertiserWebhooks || {}],
        ['monetized_ad_events', Array.isArray(store.monetizedAdEvents) ? store.monetizedAdEvents.slice(0, 1000) : []],
        ['admin_roles', store.adminRoles || {}],
        ['premium_plans', store.premiumPlans || {}],
        ['premium_subscriptions', Array.isArray(store.premiumSubscriptions) ? store.premiumSubscriptions : []],
        ['webhook_logs', Array.isArray(store.webhookLogs) ? store.webhookLogs.slice(0, 300) : []],
        ['contact_messages', Array.isArray(store.contactMessages) ? store.contactMessages.slice(0, 200) : []],
        ['sdk_request_logs', Array.isArray(store.sdkRequestLogs) ? store.sdkRequestLogs.slice(0, 300) : []],
        ['sdk_error_logs', Array.isArray(store.sdkErrorLogs) ? store.sdkErrorLogs.slice(0, 300) : []],
        ['sdk_diagnostic_pings', Array.isArray(store.sdkDiagnosticPings) ? store.sdkDiagnosticPings.slice(0, 200) : []],
        ['processed_public_ad_event_ids', Array.isArray(store.processedPublicAdEventIds) ? store.processedPublicAdEventIds.slice(-1000) : []],
        ['deleted_accounts', store.deletedAccounts || {}],
        ['deleted_email_hashes', store.deletedEmailHashes || {}],
      ] as Array<[string, unknown]>
    ).sort((a, b) => a[0].localeCompare(b[0]));
    for (const [k, v] of kvPairs) {
      if (v !== undefined) await runStep(() => pgUpsertKv(k, v, client));
    }
  } finally {
    flushInFlight = false;
    if (flushQueued) {
      flushQueued = false;
      void flushStoreMetadataToPostgres(store).catch((err) => {
        console.error('[pg] Queued store metadata flush error:', err?.message || err);
      });
    }
  }
}

// --- Legacy JSON -> Neon PostgreSQL Migration (One-Time Idempotent Import; Preserves JSON File Intact) ---
export interface MigrationReport {
  executedAt: string;
  alreadyMigrated: boolean;
  sourceFile: string;
  beforeJsonCounts: Record<string, number>;
  afterPgCounts: Record<string, number>;
  skippedOrOrphanNotes: string[];
}

export async function importLegacyJsonToPostgresOnce(jsonPath: string, force = false): Promise<MigrationReport> {
  if (!schemaInitialized) await runPostgresMigrations();

  const existingFlag = await pgGetKv<any>('legacy_json_migrated_v1');
  if (existingFlag?.completed && !force) {
    const existingReport = await pgGetKv<MigrationReport>('legacy_json_migration_report');
    const afterPgCounts = await getPostgresTableCounts();
    return {
      executedAt: existingReport?.executedAt || existingFlag.completedAt || new Date().toISOString(),
      alreadyMigrated: true,
      sourceFile: jsonPath,
      beforeJsonCounts: existingReport?.beforeJsonCounts || {},
      afterPgCounts,
      skippedOrOrphanNotes: existingReport?.skippedOrOrphanNotes || [],
    };
  }

  if (!fs.existsSync(jsonPath)) {
    const afterPgCounts = await getPostgresTableCounts();
    return {
      executedAt: new Date().toISOString(),
      alreadyMigrated: false,
      sourceFile: jsonPath,
      beforeJsonCounts: {},
      afterPgCounts,
      skippedOrOrphanNotes: ['File JSON lama tidak ditemukan; menggunakan database PostgreSQL langsung.'],
    };
  }

  const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const objCount = (v: unknown) => (Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : 0);

  const beforeJsonCounts: Record<string, number> = {
    users: objCount(parsed.users),
    short_links: objCount(parsed.shortLinks),
    direct_links: objCount(parsed.directLinks),
    link_clicks: objCount(parsed.clicks),
    websites: objCount(parsed.websites),
    ad_units: objCount(parsed.publisherAdUnits),
    ad_campaigns: objCount(parsed.campaigns),
    withdrawals: objCount(parsed.withdrawals),
    advertiser_topups: objCount(parsed.topups),
    wallet_ledger: objCount(parsed.walletTransactions),
    identity_verifications: objCount(parsed.identityVerifications),
    notifications: objCount(parsed.notifications),
    audit_logs: objCount(parsed.auditLogs),
    settings: parsed.settings ? 1 : 0,
    adsense_integrations: objCount(parsed.adsenseConfigs),
    country_cpm_rates: objCount(parsed.cpmRates),
    blocked_ads: objCount(parsed.blockedAds),
    email_logs: objCount(parsed.emailLogs),
    user_sessions: objCount(parsed.userSessions),
  };

  const skippedOrOrphanNotes: string[] = [];
  const validUserIds = new Set<string>(Object.keys(parsed.users || {}));

  await withTransaction(async (client) => {
    // 1. users
    for (const u of Object.values(parsed.users || {}) as any[]) {
      if (!u?.uid) continue;
      await client.query(
        `INSERT INTO users (
          uid, username, email, full_name, role, admin_sub_role, active_workspace, status,
          available_balance, pending_balance, total_paid, total_earnings, advertiser_balance, promo_credit_balance,
          referral_code, referred_by, country, phone, avatar_url, avatar_data_url, custom_cpm_override,
          identity_verified, identity_verification_status, identity_verified_at, identity_verification_id,
          identity_reviewed_by_type, identity_rejection_reason, email_verified, deletion_status,
          violation_count, suspend_days, suspended_until_ms, ban_type, moderation_reason, session_epoch,
          low_balance_threshold, low_balance_alert_enabled, premium_plan_id, premium_expires_at,
          extra_data, created_at, updated_at
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,
          $9,$10,$11,$12,$13,$14,
          $15,$16,$17,$18,$19,$20,$21,
          $22,$23,$24,$25,
          $26,$27,$28,$29,
          $30,$31,$32,$33,$34,$35,
          $36,$37,$38,$39,
          $40::jsonb,$41,$42
        ) ON CONFLICT (uid) DO NOTHING`,
        [
          String(u.uid), String(u.username || ''), String(u.email || ''), String(u.fullName || ''),
          String(u.role || 'publisher'), u.adminSubRole || null, u.activeWorkspace || null, String(u.status || 'active'),
          roundMoney(toNum(u.availableBalance, 0)), roundMoney(toNum(u.pendingBalance, 0)),
          roundMoney(toNum(u.totalPaid, 0)), roundMoney(toNum(u.totalEarnings, 0)),
          roundMoney(toNum(u.advertiserBalance, 0)), roundMoney(toNum(u.promoCreditBalance, 0)),
          String(u.referralCode || ''), u.referredBy || null, String(u.country || 'Indonesia'),
          String(u.phone || ''), String(u.avatarUrl || ''), u.avatarDataUrl || null, toNum(u.customCpmOverride, 0),
          Boolean(u.identityVerified), String(u.identityVerificationStatus || 'unverified'),
          toTimestampOrNull(u.identityVerifiedAt), u.identityVerificationId || null,
          u.identityReviewedByType || null, u.identityRejectionReason || null,
          Boolean(u.emailVerified), String(u.deletionStatus || 'none'),
          toInt(u.violationCount, 0), toInt(u.suspendDays, 0), toInt(u.suspendedUntilMs, 0),
          String(u.banType || ''), String(u.moderationReason || ''), toInt(u.sessionEpoch, 1),
          roundMoney(toNum(u.lowBalanceThreshold, 10), 2), Boolean(u.lowBalanceAlertEnabled),
          u.premiumPlanId || null, toTimestampOrNull(u.premiumExpiresAt),
          JSON.stringify(extractExtra(u, ['uid', 'username', 'email', 'fullName', 'role', 'status', 'availableBalance', 'pendingBalance', 'totalPaid', 'totalEarnings', 'advertiserBalance', 'promoCreditBalance', 'referralCode', 'createdAt', 'updatedAt'])),
          toTimestampOrNull(u.createdAt) || new Date().toISOString(),
          toTimestampOrNull(u.updatedAt) || new Date().toISOString(),
        ]
      );
    }

    // 2. websites
    for (const w of Object.values(parsed.websites || {}) as any[]) {
      if (!w?.id || !validUserIds.has(String(w.userId))) {
        if (w?.id) skippedOrOrphanNotes.push(`website:${w.id} dilewati karena userId tidak ada.`);
        continue;
      }
      await client.query(
        `INSERT INTO websites (id, user_id, name, domain, url, category, verification_method, verification_token, verification_status, rejection_reason, tracking_enabled, webhook_url, extra_data, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15) ON CONFLICT (id) DO NOTHING`,
        [
          String(w.id), String(w.userId), String(w.name || w.domain || ''), String(w.domain || ''),
          String(w.url || ''), String(w.category || ''), String(w.verificationMethod || 'meta'),
          String(w.verificationToken || ''), String(w.verificationStatus || 'pending'), String(w.rejectionReason || ''),
          w.trackingEnabled !== false, String(w.webhookUrl || ''), JSON.stringify(w),
          toTimestampOrNull(w.createdAt) || new Date().toISOString(),
          toTimestampOrNull(w.updatedAt) || new Date().toISOString(),
        ]
      );
    }

    // 3. short_links
    for (const s of Object.values(parsed.shortLinks || {}) as any[]) {
      if (!s?.id || !validUserIds.has(String(s.userId))) {
        if (s?.id) skippedOrOrphanNotes.push(`short_link:${s.id} dilewati karena userId tidak ada.`);
        continue;
      }
      await client.query(
        `INSERT INTO short_links (id, user_id, slug, original_url, title, redirect_mode, status, security_status, has_password, password_hash, total_clicks, valid_clicks, unique_visitors, earnings, expires_at, country_rules, device_rules, extra_data, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19,$20) ON CONFLICT (id) DO NOTHING`,
        [
          String(s.id), String(s.userId), String(s.slug), String(s.originalUrl || ''), String(s.title || ''),
          String(s.redirectMode || 'monetized'), String(s.status || 'active'), String(s.securityStatus || 'safe'),
          Boolean(s.hasPassword), s.passwordHash || null, toInt(s.totalClicks, 0), toInt(s.validClicks, 0),
          toInt(s.uniqueVisitors, 0), roundMoney(toNum(s.earnings, 0)), toTimestampOrNull(s.expiresAt),
          s.countryRules || null, s.deviceRules || null, JSON.stringify(s),
          toTimestampOrNull(s.createdAt) || new Date().toISOString(),
          toTimestampOrNull(s.updatedAt) || new Date().toISOString(),
        ]
      );
    }

    // 4. direct_links
    for (const d of Object.values(parsed.directLinks || {}) as any[]) {
      if (!d?.id || !validUserIds.has(String(d.userId))) continue;
      await client.query(
        `INSERT INTO direct_links (id, user_id, code, website_id, website_name, destination_url, mode, status, total_clicks, valid_clicks, earnings, expires_at, extra_data, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15) ON CONFLICT (id) DO NOTHING`,
        [
          String(d.id), String(d.userId), String(d.code), d.websiteId || null, String(d.websiteName || ''),
          String(d.destinationUrl || ''), String(d.mode || 'monetized'), String(d.status || 'active'),
          toInt(d.totalClicks, 0), toInt(d.validClicks, 0), roundMoney(toNum(d.earnings, 0)),
          toTimestampOrNull(d.expiresAt), JSON.stringify(d),
          toTimestampOrNull(d.createdAt) || new Date().toISOString(),
          toTimestampOrNull(d.updatedAt) || new Date().toISOString(),
        ]
      );
    }

    // 5. link_clicks (preserves deleted shortlink click logs cleanly)
    for (const c of Object.values(parsed.clicks || {}) as any[]) {
      if (!c?.id) continue;
      await client.query(
        `INSERT INTO link_clicks (id, link_id, link_type, owner_id, ip_hash, country, device, browser, os, referrer, is_valid, is_bot, fraud_reason, cpm_rate, earned_amount, credited, extra_data, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18) ON CONFLICT (id) DO NOTHING`,
        [
          String(c.id), String(c.linkId || ''), String(c.linkType || 'short'), String(c.ownerId || 'guest'),
          String(c.ipHash || ''), String(c.country || 'ID'), String(c.device || 'desktop'),
          String(c.browser || 'Other'), String(c.os || 'Other'), String(c.referrer || 'Direct'),
          Boolean(c.isValid), Boolean(c.isBot), String(c.fraudReason || ''),
          toNum(c.cpmRate, 0), roundMoney(toNum(c.earnedAmount, 0)), Boolean(c.credited),
          JSON.stringify(c), toTimestampOrNull(c.createdAt) || new Date().toISOString(),
        ]
      );
    }

    // 6. ad_units
    for (const au of Object.values(parsed.publisherAdUnits || {}) as any[]) {
      if (!au?.id || !validUserIds.has(String(au.userId))) continue;
      await pgUpsertAdUnit(au, client);
    }

    // 7. ad_campaigns
    for (const cmp of Object.values(parsed.campaigns || {}) as any[]) {
      if (!cmp?.id || !validUserIds.has(String(cmp.advertiserId))) {
        if (cmp?.id) skippedOrOrphanNotes.push(`campaign:${cmp.id} dilewati karena advertiserId tidak ada.`);
        continue;
      }
      await client.query(
        `INSERT INTO ad_campaigns (
          id, advertiser_id, name, campaign_objective, ad_type, banner_size, pricing_model,
          title, description, call_to_action, destination_url, image_url, video_url,
          status, rejection_reason, bid_rate, max_bid_cap, daily_budget, total_budget, spent_budget,
          impressions, valid_clicks, invalid_impressions, invalid_clicks, conversions,
          priority_weight, quality_score, geo_targeting_mode, geo_target_countries, start_date, end_date,
          extra_data, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29::jsonb,$30,$31,$32::jsonb,$33,$34)
        ON CONFLICT (id) DO NOTHING`,
        [
          String(cmp.id), String(cmp.advertiserId), String(cmp.name || cmp.title || 'Campaign'),
          String(cmp.campaignObjective || 'traffic'), String(cmp.adType || 'banner'), String(cmp.bannerSize || 'responsive'),
          String(cmp.pricingModel || 'cpm'), String(cmp.title || cmp.name || ''), String(cmp.description || ''),
          String(cmp.callToAction || ''), String(cmp.destinationUrl || ''), String(cmp.imageUrl || ''),
          String(cmp.videoUrl || ''), String(cmp.status || 'pending_review'), String(cmp.rejectionReason || ''),
          roundMoney(toNum(cmp.bidRate, 1)), cmp.maxBidCap !== undefined && cmp.maxBidCap !== null ? roundMoney(toNum(cmp.maxBidCap)) : null,
          roundMoney(toNum(cmp.dailyBudget, 0)), roundMoney(toNum(cmp.totalBudget, 0)), roundMoney(toNum(cmp.spentBudget, 0)),
          toInt(cmp.impressions, 0), toInt(cmp.validClicks, 0), toInt(cmp.invalidImpressions, 0),
          toInt(cmp.invalidClicks, 0), toInt(cmp.conversions, 0), toNum(cmp.priorityWeight, 1), toNum(cmp.qualityScore, 80),
          String(cmp.geoTargetingMode || 'all'), JSON.stringify(Array.isArray(cmp.geoTargetCountries) ? cmp.geoTargetCountries : []),
          cmp.startDate ? String(cmp.startDate) : null, cmp.endDate ? String(cmp.endDate) : null,
          JSON.stringify(cmp),
          toTimestampOrNull(cmp.createdAt) || new Date().toISOString(),
          toTimestampOrNull(cmp.updatedAt) || new Date().toISOString(),
        ]
      );
    }

    // 8. withdrawals
    for (const w of Object.values(parsed.withdrawals || {}) as any[]) {
      if (!w?.id || !validUserIds.has(String(w.userId))) continue;
      await client.query(
        `INSERT INTO withdrawals (id, user_id, amount, amount_idr, method, account_name, account_number, status, balance_returned, receipt_url, admin_note, processed_by, kyc_verification_id, extra_data, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16) ON CONFLICT (id) DO NOTHING`,
        [
          String(w.id), String(w.userId), roundMoney(toNum(w.amount, 0)), toNum(w.amountIdr, 0),
          String(w.method || ''), String(w.accountName || ''), String(w.accountNumber || ''),
          String(w.status || 'pending'), Boolean(w.balanceReturned), String(w.receiptUrl || ''),
          String(w.adminNote || ''), String(w.processedBy || ''), w.kycVerificationId || null,
          JSON.stringify(w), toTimestampOrNull(w.createdAt) || new Date().toISOString(),
          toTimestampOrNull(w.updatedAt) || new Date().toISOString(),
        ]
      );
    }

    // 9. advertiser_topups
    for (const t of Object.values(parsed.topups || {}) as any[]) {
      if (!t?.id || !validUserIds.has(String(t.userId))) continue;
      await client.query(
        `INSERT INTO advertiser_topups (id, user_id, amount_idr, amount_usd, method, channel, payment_code, reference_code, status, admin_note, extra_data, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13) ON CONFLICT (id) DO NOTHING`,
        [
          String(t.id), String(t.userId), toNum(t.amountIdr, 0), roundMoney(toNum(t.amountUsd, 0)),
          String(t.method || 'bank_transfer'), String(t.channel || ''), String(t.paymentCode || ''),
          String(t.referenceCode || ''), String(t.status || 'pending'), String(t.adminNote || ''),
          JSON.stringify(t), toTimestampOrNull(t.createdAt) || new Date().toISOString(),
          toTimestampOrNull(t.updatedAt) || new Date().toISOString(),
        ]
      );
    }

    // 10. wallet_ledger
    for (const tx of Array.isArray(parsed.walletTransactions) ? parsed.walletTransactions : []) {
      if (!tx?.id) continue;
      await pgInsertLedger(tx, client);
    }

    // 11. identity_verifications
    for (const k of Object.values(parsed.identityVerifications || {}) as any[]) {
      if (!k?.id || !validUserIds.has(String(k.userId))) continue;
      await pgUpsertIdentityVerification(k, client);
    }

    // 12. notifications
    for (const n of Object.values(parsed.notifications || {}) as any[]) {
      if (n?.id) await pgUpsertNotification(n, client);
    }

    // 13. audit_logs
    for (const a of Object.values(parsed.auditLogs || {}) as any[]) {
      if (a?.id) await pgInsertAuditLog(a, client);
    }

    // 14. settings
    if (parsed.settings && typeof parsed.settings === 'object') {
      await pgUpsertSettings(parsed.settings, client);
    }

    // Supporting tables
    for (const ads of Object.values(parsed.adsenseConfigs || {}) as any[]) {
      if (!ads?.id || !validUserIds.has(String(ads.userId))) continue;
      await client.query(
        `INSERT INTO adsense_integrations (id, user_id, website_id, website_url, publisher_id, client_id, ad_unit_name, ad_slot_id, ad_placement, status, auto_ads, ad_code, ads_txt_content, extra_data, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16) ON CONFLICT (id) DO NOTHING`,
        [
          String(ads.id), String(ads.userId), String(ads.websiteId || ''), String(ads.websiteUrl || ''),
          String(ads.publisherId || ''), String(ads.clientId || ''), String(ads.adUnitName || ''),
          String(ads.adSlotId || ''), String(ads.adPlacement || 'display'), String(ads.status || 'active'),
          Boolean(ads.autoAds), String(ads.adCode || ''), String(ads.adsTxtContent || ''), JSON.stringify(ads),
          toTimestampOrNull(ads.createdAt) || new Date().toISOString(),
          toTimestampOrNull(ads.updatedAt) || new Date().toISOString(),
        ]
      );
    }

    for (const r of Object.values(parsed.cpmRates || {}) as any[]) {
      if (!r?.countryCode) continue;
      await client.query(
        `INSERT INTO country_cpm_rates (country_code, country_name, cpm_rate, cpc_rate, mobile_multiplier, desktop_multiplier, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (country_code) DO NOTHING`,
        [String(r.countryCode).toUpperCase(), String(r.countryName || r.countryCode), toNum(r.cpmRate, 0.5), toNum(r.cpcRate, 0.01), toNum(r.mobileMultiplier, 1), toNum(r.desktopMultiplier, 1.05), toTimestampOrNull(r.updatedAt) || new Date().toISOString()]
      );
    }

    for (const b of Object.values(parsed.blockedAds || {}) as any[]) {
      if (!b?.id) continue;
      await client.query(
        `INSERT INTO blocked_ads (id, user_id, campaign_id, advertiser_id, reason, source_path, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
        [String(b.id), String(b.userId || ''), String(b.campaignId || ''), String(b.advertiserId || ''), String(b.reason || ''), String(b.sourcePath || ''), toTimestampOrNull(b.createdAt) || new Date().toISOString()]
      );
    }

    for (const sess of Object.values(parsed.userSessions || {}) as any[]) {
      if (!sess?.sessionId) continue;
      await client.query(
        `INSERT INTO user_sessions (session_id, uid, revoked, data, created_at, last_active_at)
         VALUES ($1,$2,$3,$4::jsonb,$5,$6) ON CONFLICT (session_id) DO NOTHING`,
        [String(sess.sessionId), String(sess.uid || ''), Boolean(sess.revoked), JSON.stringify(sess), toTimestampOrNull(sess.createdAt) || new Date().toISOString(), toTimestampOrNull(sess.lastActiveAt) || new Date().toISOString()]
      );
    }

    for (const el of Array.isArray(parsed.emailLogs) ? parsed.emailLogs : []) {
      if (!el?.id) continue;
      await client.query(
        `INSERT INTO email_logs (id, template_type, recipient, subject, status, data, timestamp)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7) ON CONFLICT (id) DO NOTHING`,
        [String(el.id), String(el.templateType || 'system'), String(el.recipient || ''), String(el.subject || ''), String(el.status || 'success'), JSON.stringify(el), toTimestampOrNull(el.timestamp) || new Date().toISOString()]
      );
    }

    if (parsed.themeState?.themes) {
      for (const t of Object.values(parsed.themeState.themes) as any[]) {
        if (!t?.id) continue;
        await client.query(
          `INSERT INTO website_themes (id, name, category, is_default, data, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7) ON CONFLICT (id) DO NOTHING`,
          [String(t.id), String(t.name || t.id), String(t.category || 'Minimalist'), Boolean(t.isDefault), JSON.stringify(t), toTimestampOrNull(t.createdAt) || new Date().toISOString(), toTimestampOrNull(t.updatedAt) || new Date().toISOString()]
        );
      }
      await pgUpsertKv('theme_meta', {
        activeThemeId: parsed.themeState.activeThemeId,
        defaultThemeId: parsed.themeState.defaultThemeId,
        customOverrides: parsed.themeState.customOverrides || null,
        updatedBy: parsed.themeState.updatedBy || 'migration',
        updatedAt: parsed.themeState.updatedAt || new Date().toISOString(),
      }, client);
    }

    const kvMigrationMap: Array<[string, unknown]> = [
      ['admin_profile', parsed.adminProfile],
      ['admin_login_logs', parsed.adminLoginLogs],
      ['user_two_factor', parsed.userTwoFactor],
      ['advertiser_balance_alerts', parsed.advertiserBalanceAlerts],
      ['advertiser_activity_logs', parsed.advertiserActivityLogs],
      ['advertiser_campaign_alerts', parsed.advertiserCampaignAlerts],
      ['ad_conversion_pixels', parsed.adConversionPixels],
      ['ad_conversion_events', parsed.adConversionEvents],
      ['auto_smtp', parsed.autoSmtp],
      ['integrations', parsed.integrations],
      ['login_history', parsed.loginHistory],
      ['public_advertisers', parsed.publicAdvertisers],
      ['advertiser_webhooks', parsed.advertiserWebhooks],
      ['monetized_ad_events', parsed.monetizedAdEvents],
      ['admin_roles', parsed.adminRoles],
      ['premium_plans', parsed.premiumPlans],
      ['premium_subscriptions', parsed.premiumSubscriptions],
      ['webhook_logs', parsed.webhookLogs],
      ['contact_messages', parsed.contactMessages],
      ['deleted_accounts', parsed.deletedAccounts],
      ['deleted_email_hashes', parsed.deletedEmailHashes],
    ];
    for (const [k, v] of kvMigrationMap) {
      if (v !== undefined && v !== null) {
        await client.query(
          `INSERT INTO platform_state_kv (key, value, updated_at) VALUES ($1, $2::jsonb, NOW()) ON CONFLICT (key) DO NOTHING`,
          [k, JSON.stringify(v)]
        );
      }
    }

    await pgUpsertKv('legacy_json_migrated_v1', { completed: true, completedAt: new Date().toISOString() }, client);
  });

  const afterPgCounts = await getPostgresTableCounts();
  const report: MigrationReport = {
    executedAt: new Date().toISOString(),
    alreadyMigrated: false,
    sourceFile: jsonPath,
    beforeJsonCounts,
    afterPgCounts,
    skippedOrOrphanNotes,
  };
  await pgUpsertKv('legacy_json_migration_report', report);
  return report;
}

export async function getPostgresTableCounts(): Promise<Record<string, number>> {
  const existingRes = await query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
  );
  const existingSet = new Set(existingRes.rows.map((r) => String(r.table_name)));
  const targets = EXPECTED_SHORTLINKU_TABLES.filter((tbl) => existingSet.has(tbl));
  const counts: Record<string, number> = {};
  const chunkSize = 10;
  for (let i = 0; i < targets.length; i += chunkSize) {
    const chunk = targets.slice(i, i + chunkSize);
    const results = await Promise.all(
      chunk.map(async (tbl) => {
        const res = await query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM "${tbl}"`);
        return [tbl, parseInt(res.rows[0]?.cnt || '0', 10) || 0] as const;
      })
    );
    for (const [tbl, cnt] of results) {
      counts[tbl] = cnt;
    }
  }
  return counts;
}

// --- Email Templates, Retry Queue & Opt-Out Preferences (Neon PostgreSQL) ---
export async function pgGetAllEmailTemplates(): Promise<
  Array<{
    templateKey: string;
    roleGroup: string;
    category: string;
    subject: string;
    html: string;
    enabled: boolean;
    designConfig: Record<string, any>;
    version: number;
    updatedAt: string;
  }>
> {
  if (!hasDatabaseUrl()) return [];
  const res = await query(
    `SELECT template_key, role_group, category, subject, html, enabled, design_config, version, updated_at FROM email_templates ORDER BY template_key ASC`
  );
  return res.rows.map((r: any) => ({
    templateKey: String(r.template_key),
    roleGroup: String(r.role_group || 'publisher'),
    category: String(r.category || 'announcement'),
    subject: String(r.subject || ''),
    html: String(r.html || ''),
    enabled: r.enabled !== false,
    designConfig: r.design_config && typeof r.design_config === 'object' ? r.design_config : {},
    version: Number(r.version || 2),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  }));
}

export async function pgUpsertEmailTemplate(input: {
  templateKey: string;
  roleGroup: string;
  category: string;
  subject: string;
  html: string;
  enabled?: boolean;
  designConfig?: Record<string, any>;
  version?: number;
  updatedAt?: string;
}): Promise<void> {
  if (!hasDatabaseUrl()) return;
  await query(
    `INSERT INTO email_templates (template_key, role_group, category, subject, html, enabled, design_config, version, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
     ON CONFLICT (template_key) DO UPDATE SET
       role_group = EXCLUDED.role_group,
       category = EXCLUDED.category,
       subject = EXCLUDED.subject,
       html = EXCLUDED.html,
       enabled = EXCLUDED.enabled,
       design_config = EXCLUDED.design_config,
       version = EXCLUDED.version,
       updated_at = EXCLUDED.updated_at`,
    [
      String(input.templateKey),
      String(input.roleGroup || 'publisher'),
      String(input.category || 'announcement'),
      String(input.subject || ''),
      String(input.html || ''),
      input.enabled !== false,
      JSON.stringify(input.designConfig || {}),
      Number(input.version || 2),
      toTimestampOrNull(input.updatedAt) || new Date().toISOString(),
    ]
  );
}

export async function pgEnqueueEmail(input: {
  id: string;
  templateKey: string;
  recipient: string;
  subject: string;
  html: string;
  textBody: string;
  dedupKey?: string;
  status?: 'pending' | 'sent' | 'failed';
  attempts?: number;
  maxAttempts?: number;
  lastError?: string;
  nextAttemptAt?: string;
  sentAt?: string | null;
}): Promise<void> {
  if (!hasDatabaseUrl()) return;
  await query(
    `INSERT INTO email_queue (
       id, template_key, recipient, subject, html, text_body, dedup_key, status,
       attempts, max_attempts, last_error, next_attempt_at, created_at, sent_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW(),$13)
     ON CONFLICT (id) DO NOTHING`,
    [
      String(input.id),
      String(input.templateKey || 'system'),
      String(input.recipient || ''),
      String(input.subject || ''),
      String(input.html || ''),
      String(input.textBody || ''),
      String(input.dedupKey || ''),
      String(input.status || 'pending'),
      toInt(input.attempts, 0),
      toInt(input.maxAttempts, 3),
      String(input.lastError || '').slice(0, 1000),
      toTimestampOrNull(input.nextAttemptAt) || new Date().toISOString(),
      input.sentAt ? toTimestampOrNull(input.sentAt) : null,
    ]
  );
}

export async function pgUpdateEmailQueue(input: {
  id: string;
  status: 'pending' | 'sent' | 'failed';
  attempts: number;
  lastError?: string;
  nextAttemptAt?: string;
  sentAt?: string | null;
}): Promise<void> {
  if (!hasDatabaseUrl()) return;
  await query(
    `UPDATE email_queue
     SET status = $2,
         attempts = $3,
         last_error = $4,
         next_attempt_at = $5,
         sent_at = $6
     WHERE id = $1`,
    [
      String(input.id),
      String(input.status),
      toInt(input.attempts, 0),
      String(input.lastError || '').slice(0, 1000),
      toTimestampOrNull(input.nextAttemptAt) || new Date().toISOString(),
      input.sentAt ? toTimestampOrNull(input.sentAt) : null,
    ]
  );
}

export async function pgGetDueEmailQueue(limit = 20): Promise<
  Array<{
    id: string;
    templateKey: string;
    recipient: string;
    subject: string;
    html: string;
    textBody: string;
    attempts: number;
    maxAttempts: number;
  }>
> {
  if (!hasDatabaseUrl()) return [];
  const res = await query(
    `SELECT id, template_key, recipient, subject, html, text_body, attempts, max_attempts
     FROM email_queue
     WHERE status = 'pending' AND attempts < max_attempts AND next_attempt_at <= NOW()
     ORDER BY next_attempt_at ASC
     LIMIT $1`,
    [Math.max(1, Math.min(100, limit))]
  );
  return res.rows.map((r: any) => ({
    id: String(r.id),
    templateKey: String(r.template_key || 'system'),
    recipient: String(r.recipient || ''),
    subject: String(r.subject || ''),
    html: String(r.html || ''),
    textBody: String(r.text_body || ''),
    attempts: toInt(r.attempts, 0),
    maxAttempts: toInt(r.max_attempts, 3),
  }));
}

export async function pgHasRecentDedupEmail(dedupKey: string, withinMinutes = 30): Promise<boolean> {
  if (!dedupKey || !hasDatabaseUrl()) return false;
  const res = await query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM email_queue
     WHERE dedup_key = $1 AND status IN ('pending', 'sent')
       AND created_at >= NOW() - ($2 || ' minutes')::interval`,
    [dedupKey, String(Math.max(1, Math.min(10080, Math.round(withinMinutes))))]
  );
  return (parseInt(res.rows[0]?.cnt || '0', 10) || 0) > 0;
}

export async function pgGetEmailPreference(email: string): Promise<{
  email: string;
  userId: string;
  promoOptOut: boolean;
  weeklyDigestOptOut: boolean;
  updatedAt: string;
} | null> {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean || !hasDatabaseUrl()) return null;
  const res = await query(`SELECT * FROM email_preferences WHERE email = $1 LIMIT 1`, [clean]);
  if (res.rows.length === 0) return null;
  const r = res.rows[0];
  return {
    email: String(r.email),
    userId: String(r.user_id || ''),
    promoOptOut: Boolean(r.promo_opt_out),
    weeklyDigestOptOut: Boolean(r.weekly_digest_opt_out),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function pgUpsertEmailPreference(input: {
  email: string;
  userId?: string;
  promoOptOut?: boolean;
  weeklyDigestOptOut?: boolean;
}): Promise<{
  email: string;
  userId: string;
  promoOptOut: boolean;
  weeklyDigestOptOut: boolean;
  updatedAt: string;
}> {
  const clean = String(input.email || '').trim().toLowerCase();
  const now = new Date().toISOString();
  if (!hasDatabaseUrl()) {
    return {
      email: clean,
      userId: String(input.userId || ''),
      promoOptOut: Boolean(input.promoOptOut),
      weeklyDigestOptOut: Boolean(input.weeklyDigestOptOut),
      updatedAt: now,
    };
  }
  const res = await query(
    `INSERT INTO email_preferences (email, user_id, promo_opt_out, weekly_digest_opt_out, updated_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (email) DO UPDATE SET
       user_id = COALESCE(NULLIF(EXCLUDED.user_id, ''), email_preferences.user_id),
       promo_opt_out = EXCLUDED.promo_opt_out,
       weekly_digest_opt_out = EXCLUDED.weekly_digest_opt_out,
       updated_at = EXCLUDED.updated_at
     RETURNING *`,
    [
      clean,
      String(input.userId || ''),
      Boolean(input.promoOptOut),
      Boolean(input.weeklyDigestOptOut),
      now,
    ]
  );
  const r = res.rows[0];
  return {
    email: String(r.email),
    userId: String(r.user_id || ''),
    promoOptOut: Boolean(r.promo_opt_out),
    weeklyDigestOptOut: Boolean(r.weekly_digest_opt_out),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : now,
  };
}

// --- Authoritative Email Verification & Activation Persistence (Neon PostgreSQL) ---
export async function pgGetUserByUid(uid: string): Promise<Record<string, any> | null> {
  if (!uid || !hasDatabaseUrl()) return null;
  const res = await query(
    `SELECT * FROM users
     WHERE uid = $1
        OR (COALESCE(extra_data->'linkedUids', '[]'::jsonb) @> $2::jsonb)
     ORDER BY (CASE WHEN uid = $1 THEN 0 ELSE 1 END), created_at ASC
     LIMIT 1`,
    [uid, JSON.stringify([uid])]
  );
  if (res.rows.length === 0) return null;
  return mapUserRow(res.rows[0]);
}

export async function pgResolveAuthoritativeUserIdentity(params: {
  tokenUid: string;
  oauthProvider?: string;
  oauthSubjectId?: string;
}): Promise<Record<string, any> | null> {
  if (!params?.tokenUid || !hasDatabaseUrl()) return null;
  if (params.oauthProvider && params.oauthSubjectId) {
    const byOauth = await query(
      `SELECT * FROM users
       WHERE oauth_provider = $1 AND oauth_subject_id = $2
         AND COALESCE(account_status, 'active') <> 'deleted'
         AND COALESCE(deletion_status, 'none') <> 'deleted'
       ORDER BY created_at ASC
       LIMIT 1`,
      [String(params.oauthProvider), String(params.oauthSubjectId)]
    );
    if (byOauth.rows.length > 0) return mapUserRow(byOauth.rows[0]);
  }
  return pgGetUserByUid(params.tokenUid);
}

export async function pgGetEmailActivation(uid: string): Promise<Record<string, any> | null> {
  if (!uid || !hasDatabaseUrl()) return null;
  const res = await query('SELECT * FROM email_activations WHERE uid = $1 LIMIT 1', [uid]);
  if (res.rows.length === 0) return null;
  const r = res.rows[0];
  const data = r.data && typeof r.data === 'object' ? r.data : {};
  return {
    ...data,
    uid: String(r.uid),
    email: String(r.email || data.email || ''),
    tokenHash: String(r.token_hash || data.tokenHash || ''),
    expiresAtMs: Number(r.expires_at_ms || data.expiresAtMs || 0),
    ...(r.used_at ? { usedAt: new Date(r.used_at).toISOString() } : data.usedAt ? { usedAt: String(data.usedAt) } : {}),
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : data.createdAt || new Date().toISOString(),
  };
}

export async function pgUpsertEmailActivation(rec: Record<string, any>): Promise<void> {
  if (!rec?.uid || !hasDatabaseUrl()) return;
  await query(
    `INSERT INTO email_activations (uid, email, token_hash, expires_at_ms, used_at, data, created_at)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)
     ON CONFLICT (uid) DO UPDATE SET
       email = EXCLUDED.email,
       token_hash = EXCLUDED.token_hash,
       expires_at_ms = EXCLUDED.expires_at_ms,
       used_at = COALESCE(EXCLUDED.used_at, email_activations.used_at),
       data = EXCLUDED.data`,
    [
      String(rec.uid),
      String(rec.email || ''),
      String(rec.tokenHash || ''),
      toInt(rec.expiresAtMs, 0),
      toTimestampOrNull(rec.usedAt),
      JSON.stringify(rec),
      toTimestampOrNull(rec.createdAt) || new Date().toISOString(),
    ]
  );
}

export async function pgMarkEmailActivationVerifiedAndActivateUser(input: {
  uid: string;
  activationRecord: Record<string, any>;
  nextStatus: string;
  verifiedAt?: string;
}): Promise<{ user: Record<string, any>; activation: Record<string, any> }> {
  const now = input.verifiedAt || new Date().toISOString();
  const uid = String(input.uid);
  const rec = input.activationRecord;

  return withTransaction(async (client) => {
    const existingActRes = await client.query('SELECT * FROM email_activations WHERE uid = $1 FOR UPDATE', [uid]);
    const existingUserRes = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [uid]);

    const existingAct = existingActRes.rows[0];
    const existingActData = existingAct?.data && typeof existingAct.data === 'object' ? existingAct.data : {};
    const finalUsedAt = existingAct?.used_at
      ? new Date(existingAct.used_at).toISOString()
      : existingActData.usedAt
      ? String(existingActData.usedAt)
      : now;

    const updatedAct = {
      ...existingActData,
      ...rec,
      uid,
      usedAt: finalUsedAt,
    };

    await client.query(
      `INSERT INTO email_activations (uid, email, token_hash, expires_at_ms, used_at, data, created_at)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)
       ON CONFLICT (uid) DO UPDATE SET
         email = EXCLUDED.email,
         used_at = COALESCE(email_activations.used_at, EXCLUDED.used_at),
         data = email_activations.data || EXCLUDED.data`,
      [
        uid,
        String(updatedAct.email || ''),
        String(updatedAct.tokenHash || existingAct?.token_hash || ''),
        toInt(updatedAct.expiresAtMs ?? existingAct?.expires_at_ms, 0),
        finalUsedAt,
        JSON.stringify(updatedAct),
        toTimestampOrNull(updatedAct.createdAt) || now,
      ]
    );

    const existingUser = existingUserRes.rows.length > 0 ? mapUserRow(existingUserRes.rows[0]) : null;
    const preservedStatus =
      existingUser?.status === 'banned' || existingUser?.status === 'suspended'
        ? existingUser.status
        : existingUser?.status === 'active'
        ? 'active'
        : input.nextStatus || 'active';

    const verifiedUser: Record<string, any> = {
      ...(existingUser || {}),
      uid,
      username: existingUser?.username || rec.username || `user_${uid.slice(0, 6)}`,
      fullName: existingUser?.fullName || rec.fullName || 'Pengguna Shortlinku',
      email: existingUser?.email || rec.email || '',
      phone: existingUser?.phone || rec.phone || '',
      country: existingUser?.country || rec.country || 'Indonesia',
      role: existingUser?.role || rec.role || 'publisher',
      status: preservedStatus,
      smtpEmailVerified: true,
      emailVerified: Boolean(existingUser?.emailVerified),
      emailVerifiedAt: existingUser?.emailVerifiedAt || finalUsedAt,
      deletionStatus: existingUser?.deletionStatus || 'none',
      referralCode: existingUser?.referralCode || uid.slice(0, 8).toUpperCase(),
      availableBalance: Number(existingUser?.availableBalance || 0),
      pendingBalance: Number(existingUser?.pendingBalance || 0),
      totalPaid: Number(existingUser?.totalPaid || 0),
      totalEarnings: Number(existingUser?.totalEarnings || 0),
      advertiserBalance: Number(existingUser?.advertiserBalance || 0),
      sessionEpoch: Number(existingUser?.sessionEpoch || 1),
      createdAt: existingUser?.createdAt || now,
      updatedAt: now,
    };

    await pgUpsertUser(verifiedUser, client);
    const freshUserRes = await client.query('SELECT * FROM users WHERE uid = $1', [uid]);
    return {
      user: freshUserRes.rows.length > 0 ? mapUserRow(freshUserRes.rows[0]) : verifiedUser,
      activation: updatedAct,
    };
  });
}

// --- Direct Link Sessions & Ad Server Audit Helpers ---
export async function pgCreateDirectLinkSession(input: {
  id: string;
  tokenHash: string;
  linkType: 'short' | 'direct' | 'guest';
  linkId: string;
  slugOrCode: string;
  ownerId: string;
  ipHash: string;
  country: string;
  device: string;
  expiresAt: string;
}): Promise<void> {
  if (!hasDatabaseUrl()) return;
  await query(
    `INSERT INTO direct_link_sessions (
      id, token_hash, link_type, link_id, slug_or_code, owner_id, ip_hash, country, device, status, expires_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'opened',$10)
    ON CONFLICT (token_hash) DO NOTHING`,
    [
      input.id,
      input.tokenHash,
      input.linkType,
      input.linkId,
      input.slugOrCode,
      input.ownerId,
      input.ipHash,
      input.country,
      input.device,
      input.expiresAt,
    ]
  ).catch(() => {});
}

export async function pgCompleteDirectLinkSession(tokenHash: string): Promise<{
  found: boolean;
  expired: boolean;
  alreadyCompleted: boolean;
  session?: Record<string, any>;
}> {
  if (!tokenHash || !hasDatabaseUrl()) return { found: false, expired: false, alreadyCompleted: false };
  const res = await query(`SELECT * FROM direct_link_sessions WHERE token_hash = $1 LIMIT 1`, [tokenHash]).catch(() => ({ rows: [] }));
  if (res.rows.length === 0) return { found: false, expired: false, alreadyCompleted: false };
  const row = res.rows[0];
  const expMs = row.expires_at ? new Date(row.expires_at).getTime() : 0;
  if (expMs > 0 && expMs < Date.now()) {
    return { found: true, expired: true, alreadyCompleted: false };
  }
  const alreadyCompleted = row.status === 'completed';
  if (!alreadyCompleted) {
    await query(
      `UPDATE direct_link_sessions SET status = 'completed', completed_at = NOW() WHERE token_hash = $1`,
      [tokenHash]
    ).catch(() => {});
  }
  return {
    found: true,
    expired: false,
    alreadyCompleted,
    session: {
      id: String(row.id),
      linkType: String(row.link_type),
      linkId: String(row.link_id),
      slugOrCode: String(row.slug_or_code),
      ownerId: String(row.owner_id),
      status: 'completed',
    },
  };
}

export async function pgLogAdServerDecision(input: {
  sourceType: 'publisher_slot' | 'direct_link_gate';
  unitId?: string;
  websiteId?: string;
  websiteDomain?: string;
  campaignId?: string;
  decision: 'filled' | 'unfilled' | 'blocked';
  reason?: string;
  diagnostics?: Record<string, any>;
}): Promise<void> {
  if (!hasDatabaseUrl()) return;
  await query(
    `INSERT INTO ad_server_logs (
      id, source_type, unit_id, website_id, website_domain, campaign_id, decision, reason, diagnostics_json
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
    [
      genId('adlog'),
      input.sourceType,
      String(input.unitId || ''),
      String(input.websiteId || ''),
      String(input.websiteDomain || ''),
      String(input.campaignId || ''),
      input.decision,
      String(input.reason || ''),
      JSON.stringify(input.diagnostics || {}),
    ]
  ).catch(() => {});
}

export async function pgGetCampaignTodaySpendMap(campaignIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!hasDatabaseUrl() || campaignIds.length === 0) return out;
  const res = await query(
    `SELECT campaign_id, SUM(cost) AS spent_today FROM (
       SELECT campaign_id, advertiser_cost AS cost FROM ad_impressions WHERE campaign_id = ANY($1::text[]) AND is_valid = true AND created_at >= date_trunc('day', NOW())
       UNION ALL
       SELECT campaign_id, advertiser_cost AS cost FROM ad_clicks WHERE campaign_id = ANY($1::text[]) AND is_valid = true AND created_at >= date_trunc('day', NOW())
     ) t GROUP BY campaign_id`,
    [campaignIds]
  ).catch(() => ({ rows: [] }));
  for (const r of res.rows) {
    out.set(String(r.campaign_id), roundMoney(toNum(r.spent_today, 0)));
  }
  return out;
}

export async function pgGetAdvertiserDeliveryBreakdown(advertiserId: string): Promise<{
  websites: Array<{
    websiteDomain: string;
    sourceType: string;
    validImpressions: number;
    invalidImpressions: number;
    validClicks: number;
    invalidClicks: number;
    spentUsd: number;
    lastServedAt: string;
  }>;
  recentEvents: Array<{
    id: string;
    eventType: 'impression' | 'click';
    campaignId: string;
    websiteDomain: string;
    sourceType: string;
    country: string;
    device: string;
    isValid: boolean;
    costUsd: number;
    createdAt: string;
  }>;
}> {
  if (!hasDatabaseUrl() || !advertiserId) return { websites: [], recentEvents: [] };
  const [siteRes, recentRes] = await Promise.all([
    query(
      `SELECT website_domain, source_type,
              SUM(imp_valid)::bigint AS valid_impressions,
              SUM(imp_invalid)::bigint AS invalid_impressions,
              SUM(clk_valid)::bigint AS valid_clicks,
              SUM(clk_invalid)::bigint AS invalid_clicks,
              ROUND(SUM(cost)::numeric, 6) AS spent_usd,
              MAX(created_at) AS last_served_at
       FROM (
         SELECT COALESCE(NULLIF(website_domain, ''), CASE WHEN source_type = 'direct_link_gate' THEN 'direct-link-gate' ELSE 'unknown' END) AS website_domain,
                source_type,
                CASE WHEN is_valid THEN 1 ELSE 0 END AS imp_valid,
                CASE WHEN NOT is_valid THEN 1 ELSE 0 END AS imp_invalid,
                0 AS clk_valid,
                0 AS clk_invalid,
                advertiser_cost AS cost,
                created_at
         FROM ad_impressions WHERE advertiser_id = $1
         UNION ALL
         SELECT COALESCE(NULLIF(website_domain, ''), CASE WHEN source_type = 'direct_link_gate' THEN 'direct-link-gate' ELSE 'unknown' END) AS website_domain,
                source_type,
                0 AS imp_valid,
                0 AS imp_invalid,
                CASE WHEN is_valid THEN 1 ELSE 0 END AS clk_valid,
                CASE WHEN NOT is_valid THEN 1 ELSE 0 END AS clk_invalid,
                advertiser_cost AS cost,
                created_at
         FROM ad_clicks WHERE advertiser_id = $1
       ) agg
       GROUP BY website_domain, source_type
       ORDER BY valid_impressions DESC, valid_clicks DESC
       LIMIT 100`,
      [advertiserId]
    ).catch(() => ({ rows: [] })),
    query(
      `SELECT id, 'impression' AS event_type, campaign_id, website_domain, source_type, country, device, is_valid, advertiser_cost AS cost_usd, created_at
       FROM ad_impressions WHERE advertiser_id = $1
       UNION ALL
       SELECT id, 'click' AS event_type, campaign_id, website_domain, source_type, country, device, is_valid, advertiser_cost AS cost_usd, created_at
       FROM ad_clicks WHERE advertiser_id = $1
       ORDER BY created_at DESC LIMIT 60`,
      [advertiserId]
    ).catch(() => ({ rows: [] })),
  ]);

  return {
    websites: siteRes.rows.map((r) => ({
      websiteDomain: String(r.website_domain || 'unknown'),
      sourceType: String(r.source_type || 'publisher_slot'),
      validImpressions: toInt(r.valid_impressions, 0),
      invalidImpressions: toInt(r.invalid_impressions, 0),
      validClicks: toInt(r.valid_clicks, 0),
      invalidClicks: toInt(r.invalid_clicks, 0),
      spentUsd: roundMoney(toNum(r.spent_usd, 0)),
      lastServedAt: r.last_served_at ? new Date(r.last_served_at).toISOString() : '',
    })),
    recentEvents: recentRes.rows.map((r) => ({
      id: String(r.id),
      eventType: (r.event_type === 'click' ? 'click' : 'impression') as 'impression' | 'click',
      campaignId: String(r.campaign_id),
      websiteDomain: String(r.website_domain || 'direct-link-gate'),
      sourceType: String(r.source_type || 'publisher_slot'),
      country: String(r.country || 'ID'),
      device: String(r.device || 'desktop'),
      isValid: Boolean(r.is_valid),
      costUsd: roundMoney(toNum(r.cost_usd, 0)),
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : '',
    })),
  };
}

export async function pgGetPublisherDeliveryBreakdown(publisherId: string): Promise<{
  slots: Array<{
    unitId: string;
    websiteDomain: string;
    campaignId: string;
    validImpressions: number;
    validClicks: number;
    earningsUsd: number;
    lastServedAt: string;
  }>;
}> {
  if (!hasDatabaseUrl() || !publisherId) return { slots: [] };
  const res = await query(
    `SELECT unit_id, website_domain, campaign_id,
            SUM(imp_valid)::bigint AS valid_impressions,
            SUM(clk_valid)::bigint AS valid_clicks,
            ROUND(SUM(pub_share)::numeric, 6) AS earnings_usd,
            MAX(created_at) AS last_served_at
     FROM (
       SELECT unit_id, website_domain, campaign_id,
              CASE WHEN is_valid THEN 1 ELSE 0 END AS imp_valid,
              0 AS clk_valid,
              pub_share,
              created_at
       FROM ad_impressions WHERE publisher_id = $1 AND is_valid = true
       UNION ALL
       SELECT unit_id, website_domain, campaign_id,
              0 AS imp_valid,
              CASE WHEN is_valid THEN 1 ELSE 0 END AS clk_valid,
              pub_share,
              created_at
       FROM ad_clicks WHERE publisher_id = $1 AND is_valid = true
     ) agg
     GROUP BY unit_id, website_domain, campaign_id
     ORDER BY valid_impressions DESC, valid_clicks DESC
     LIMIT 100`,
    [publisherId]
  ).catch(() => ({ rows: [] }));

  return {
    slots: res.rows.map((r) => ({
      unitId: String(r.unit_id || ''),
      websiteDomain: String(r.website_domain || ''),
      campaignId: String(r.campaign_id || ''),
      validImpressions: toInt(r.valid_impressions, 0),
      validClicks: toInt(r.valid_clicks, 0),
      earningsUsd: roundMoney(toNum(r.earnings_usd, 0)),
      lastServedAt: r.last_served_at ? new Date(r.last_served_at).toISOString() : '',
    })),
  };
}

export async function pgGetAdminAdServerOverview(): Promise<{
  pgConnected: boolean;
  totalAdvertisers: number;
  totalPublishers: number;
  activeCampaigns: number;
  approvedWebsites: number;
  activeSlots: number;
  totalValidImpressions: number;
  totalValidClicks: number;
  totalInvalidEvents: number;
  recentLogs: Array<Record<string, any>>;
}> {
  if (!hasDatabaseUrl()) {
    return {
      pgConnected: false,
      totalAdvertisers: 0,
      totalPublishers: 0,
      activeCampaigns: 0,
      approvedWebsites: 0,
      activeSlots: 0,
      totalValidImpressions: 0,
      totalValidClicks: 0,
      totalInvalidEvents: 0,
      recentLogs: [],
    };
  }
  const [countsRes, impRes, clkRes, logsRes] = await Promise.all([
    query(`
      SELECT
        (SELECT COUNT(*) FROM users WHERE deletion_status IS DISTINCT FROM 'deleted' AND role IN ('advertiser','both')) AS total_advertisers,
        (SELECT COUNT(*) FROM users WHERE deletion_status IS DISTINCT FROM 'deleted' AND role IN ('publisher','both')) AS total_publishers,
        (SELECT COUNT(*) FROM ad_campaigns WHERE status = 'active') AS active_campaigns,
        (SELECT COUNT(*) FROM websites WHERE verification_status IN ('verified','approved')) AS approved_websites,
        (SELECT COUNT(*) FROM ad_units WHERE status = 'active' AND approval_status = 'approved') AS active_slots
    `),
    query(`SELECT COUNT(*) FILTER (WHERE is_valid) AS valid_imp, COUNT(*) FILTER (WHERE NOT is_valid) AS invalid_imp FROM ad_impressions`).catch(() => ({ rows: [{ valid_imp: 0, invalid_imp: 0 }] })),
    query(`SELECT COUNT(*) FILTER (WHERE is_valid) AS valid_clk, COUNT(*) FILTER (WHERE NOT is_valid) AS invalid_clk FROM ad_clicks`).catch(() => ({ rows: [{ valid_clk: 0, invalid_clk: 0 }] })),
    query(`SELECT * FROM ad_server_logs ORDER BY created_at DESC LIMIT 40`).catch(() => ({ rows: [] })),
  ]);

  const c = countsRes.rows[0] || {};
  const i = impRes.rows[0] || {};
  const k = clkRes.rows[0] || {};
  return {
    pgConnected: true,
    totalAdvertisers: toInt(c.total_advertisers, 0),
    totalPublishers: toInt(c.total_publishers, 0),
    activeCampaigns: toInt(c.active_campaigns, 0),
    approvedWebsites: toInt(c.approved_websites, 0),
    activeSlots: toInt(c.active_slots, 0),
    totalValidImpressions: toInt(i.valid_imp, 0),
    totalValidClicks: toInt(k.valid_clk, 0),
    totalInvalidEvents: toInt(i.invalid_imp, 0) + toInt(k.invalid_clk, 0),
    recentLogs: logsRes.rows.map((r) => ({
      id: String(r.id),
      sourceType: String(r.source_type),
      unitId: String(r.unit_id || ''),
      websiteId: String(r.website_id || ''),
      websiteDomain: String(r.website_domain || ''),
      campaignId: String(r.campaign_id || ''),
      decision: String(r.decision || ''),
      reason: String(r.reason || ''),
      diagnostics: r.diagnostics_json || {},
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : '',
    })),
  };
}

// ============================================================================
// Account Lifecycle Transactions (Deactivate, Reactivate, Request Deletion,
// Cancel Deletion, Scheduled Permanent Deletion Sweep)
// ============================================================================

export async function txDeactivateUserAccount(
  uid: string,
  reason = 'Penonaktifan sementara oleh pemilik akun.'
): Promise<Record<string, any> | null> {
  if (!hasDatabaseUrl()) return null;
  return withTransaction(async (client) => {
    const res = await client.query(`SELECT * FROM users WHERE uid = $1 FOR UPDATE`, [uid]);
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    const currentAccountStatus = String(row.account_status || 'active');
    if (currentAccountStatus === 'deleted' || row.deletion_status === 'deleted') {
      throw new Error('Akun sudah dihapus permanen.');
    }
    if (String(row.role || '') === 'super_admin') {
      throw new Error('Akun super_admin tidak dapat dinonaktifkan.');
    }
    const upd = await client.query(
      `UPDATE users
       SET account_status = 'deactivated',
           deactivated_at = NOW(),
           session_epoch = session_epoch + 1,
           extra_data = jsonb_set(COALESCE(extra_data, '{}'::jsonb), '{deactivationReason}', to_jsonb($2::text), true),
           updated_at = NOW()
       WHERE uid = $1
       RETURNING *`,
      [uid, reason.slice(0, 500)]
    );
    await client.query(
      `INSERT INTO account_lifecycle_logs (id, user_id, event_type, from_status, to_status, reason, actor_id, actor_role)
       VALUES ($1, $2, 'deactivated', $3, 'deactivated', $4, $2, $5)`,
      [genId('lfc'), uid, currentAccountStatus, reason.slice(0, 500), String(row.role || 'publisher')]
    );
    return mapUserRow(upd.rows[0]);
  });
}

export async function txReactivateDeactivatedAccount(uid: string): Promise<Record<string, any> | null> {
  if (!hasDatabaseUrl()) return null;
  return withTransaction(async (client) => {
    const res = await client.query(`SELECT * FROM users WHERE uid = $1 FOR UPDATE`, [uid]);
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    const currentAccountStatus = String(row.account_status || 'active');
    if (currentAccountStatus === 'deleted' || row.deletion_status === 'deleted') {
      throw new Error('Akun telah dihapus permanen dan tidak dapat diaktifkan kembali.');
    }
    if (currentAccountStatus !== 'deactivated') {
      return mapUserRow(row);
    }
    const upd = await client.query(
      `UPDATE users
       SET account_status = 'active',
           reactivated_at = NOW(),
           extra_data = COALESCE(extra_data, '{}'::jsonb) - 'deactivationReason',
           updated_at = NOW()
       WHERE uid = $1
       RETURNING *`,
      [uid]
    );
    await client.query(
      `INSERT INTO account_lifecycle_logs (id, user_id, event_type, from_status, to_status, reason, actor_id, actor_role)
       VALUES ($1, $2, 'reactivated', $3, 'active', 'Akun diaktifkan kembali oleh pemilik akun.', $2, $4)`,
      [genId('lfc'), uid, currentAccountStatus, String(row.role || 'publisher')]
    );
    return mapUserRow(upd.rows[0]);
  });
}

export async function txRequestAccountDeletion(
  uid: string,
  reason = 'Permintaan penghapusan akun permanen oleh Publisher',
  graceDays = 30
): Promise<Record<string, any> | null> {
  if (!hasDatabaseUrl()) return null;
  return withTransaction(async (client) => {
    const res = await client.query(`SELECT * FROM users WHERE uid = $1 FOR UPDATE`, [uid]);
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    const currentAccountStatus = String(row.account_status || 'active');
    if (currentAccountStatus === 'deleted' || row.deletion_status === 'deleted') {
      throw new Error('Akun sudah dihapus secara permanen.');
    }
    if (String(row.role || '') === 'super_admin') {
      throw new Error('Akun super_admin tidak dapat dihapus melalui permintaan mandiri.');
    }
    const cleanReason = reason.slice(0, 500);
    const upd = await client.query(
      `UPDATE users
       SET account_status = 'deletion_pending',
           deletion_status = 'pending_deletion',
           deletion_requested_at = NOW(),
           deletion_scheduled_at = NOW() + ($2::int * INTERVAL '1 day'),
           deletion_cancelled_at = NULL,
           extra_data = COALESCE(extra_data, '{}'::jsonb) || jsonb_build_object(
             'deletionReason', $3::text,
             'deletionRequestedAt', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
             'scheduledDeletionAt', to_char((NOW() + ($2::int * INTERVAL '1 day')) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
             'scheduledDeletionMs', (EXTRACT(EPOCH FROM (NOW() + ($2::int * INTERVAL '1 day'))) * 1000)::bigint
           ),
           updated_at = NOW()
       WHERE uid = $1
       RETURNING *`,
      [uid, Math.max(1, Math.trunc(graceDays)), cleanReason]
    );
    await client.query(
      `INSERT INTO account_lifecycle_logs (id, user_id, event_type, from_status, to_status, reason, actor_id, actor_role)
       VALUES ($1, $2, 'deletion_requested', $3, 'deletion_pending', $4, $2, $5)`,
      [genId('lfc'), uid, currentAccountStatus, cleanReason, String(row.role || 'publisher')]
    );
    return mapUserRow(upd.rows[0]);
  });
}

export async function txCancelAccountDeletion(uid: string): Promise<Record<string, any> | null> {
  if (!hasDatabaseUrl()) return null;
  return withTransaction(async (client) => {
    const res = await client.query(`SELECT * FROM users WHERE uid = $1 FOR UPDATE`, [uid]);
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    const currentAccountStatus = String(row.account_status || 'active');
    if (currentAccountStatus === 'deleted' || row.deletion_status === 'deleted') {
      throw new Error('Akun ini telah dihapus permanen dan tidak dapat dipulihkan.');
    }
    if (
      currentAccountStatus === 'deletion_pending' &&
      row.deletion_scheduled_at &&
      new Date(row.deletion_scheduled_at).getTime() <= Date.now()
    ) {
      throw new Error('Masa tenggang 30 hari telah berakhir. Akun segera diproses untuk penghapusan permanen.');
    }
    const upd = await client.query(
      `UPDATE users
       SET account_status = 'active',
           deletion_status = 'none',
           deletion_requested_at = NULL,
           deletion_scheduled_at = NULL,
           deletion_cancelled_at = NOW(),
           reactivated_at = NOW(),
           extra_data = (COALESCE(extra_data, '{}'::jsonb) - 'deletionReason' - 'deletionRequestedAt' - 'scheduledDeletionAt' - 'scheduledDeletionMs'),
           updated_at = NOW()
       WHERE uid = $1
       RETURNING *`,
      [uid]
    );
    await client.query(
      `INSERT INTO account_lifecycle_logs (id, user_id, event_type, from_status, to_status, reason, actor_id, actor_role)
       VALUES ($1, $2, 'deletion_cancelled', $3, 'active', 'Pembatalan penghapusan akun dalam masa tenggang 30 hari.', $2, $4)`,
      [genId('lfc'), uid, currentAccountStatus, String(row.role || 'publisher')]
    );
    return mapUserRow(upd.rows[0]);
  });
}

export async function pgGetDueDeletionAccountIds(limit = 25): Promise<Array<{ uid: string; email: string; reason: string }>> {
  if (!hasDatabaseUrl()) return [];
  const res = await query(
    `SELECT uid, email, COALESCE(extra_data->>'deletionReason', '') AS reason
     FROM users
     WHERE account_status = 'deletion_pending'
       AND deletion_scheduled_at IS NOT NULL
       AND deletion_scheduled_at <= NOW()
       AND role <> 'super_admin'
     ORDER BY deletion_scheduled_at ASC
     LIMIT $1`,
    [Math.max(1, Math.min(100, limit))]
  );
  return res.rows.map((r) => ({
    uid: String(r.uid),
    email: String(r.email || ''),
    reason: String(r.reason || ''),
  }));
}

export async function txFinalizePermanentAccountDeletion(
  uid: string,
  reasonHint?: string
): Promise<{ executed: boolean; user?: Record<string, any> }> {
  if (!hasDatabaseUrl()) return { executed: false };
  return withTransaction(async (client) => {
    const res = await client.query(`SELECT * FROM users WHERE uid = $1 FOR UPDATE`, [uid]);
    if (res.rows.length === 0) return { executed: false };
    const row = res.rows[0];
    if (row.account_status === 'deleted' || row.deletion_status === 'deleted') {
      return { executed: false, user: mapUserRow(row) };
    }
    if (String(row.role || '') === 'super_admin') {
      return { executed: false };
    }

    const availBal = toNum(row.available_balance, 0);
    const pendBal = toNum(row.pending_balance, 0);
    const advBal = toNum(row.advertiser_balance, 0);
    const finalReason = String(reasonHint || row.extra_data?.deletionReason || 'Masa tunggu penghapusan 30 hari selesai').slice(0, 500);

    // Record final financial closure entry in immutable wallet_ledger BEFORE clearing active wallet balances.
    // Note: Financial tables (wallet_ledger, withdrawals, advertiser_topups) are retained for legal accounting audit.
    if (availBal > 0 || pendBal > 0 || advBal > 0) {
      await pgInsertLedger(
        {
          id: genId('ldg'),
          userId: uid,
          roleContext: 'account_closure',
          type: 'account_permanent_deletion_closure',
          amountUsd: -roundMoney(availBal + pendBal + advBal),
          platformFeeUsd: 0,
          balanceAfterUsd: 0,
          referenceId: uid,
          description: `Penutupan saldo permanen saat penghapusan akun (avail=${availBal.toFixed(6)}, pending=${pendBal.toFixed(6)}, adv=${advBal.toFixed(6)})`,
          status: 'completed',
        },
        client
      );
    }

    // Delete Publisher operational & PII assets atomically
    await client.query(`DELETE FROM short_links WHERE user_id = $1`, [uid]);
    await client.query(`DELETE FROM direct_links WHERE user_id = $1`, [uid]);
    await client.query(`DELETE FROM websites WHERE user_id = $1`, [uid]);
    await client.query(`DELETE FROM adsense_integrations WHERE user_id = $1`, [uid]);
    await client.query(`DELETE FROM api_keys WHERE user_id = $1`, [uid]);
    await client.query(`DELETE FROM ad_units WHERE user_id = $1`, [uid]);
    await client.query(`DELETE FROM identity_verifications WHERE user_id = $1`, [uid]);
    await client.query(`DELETE FROM blocked_ads WHERE user_id = $1`, [uid]);
    await client.query(`DELETE FROM support_tickets WHERE user_id = $1`, [uid]);
    await client.query(`DELETE FROM user_sessions WHERE uid = $1`, [uid]);
    await client.query(`DELETE FROM notifications WHERE user_id = $1`, [uid]);

    const upd = await client.query(
      `UPDATE users
       SET account_status = 'deleted',
           deletion_status = 'deleted',
           deleted_at = NOW(),
           available_balance = 0,
           pending_balance = 0,
           advertiser_balance = 0,
           promo_credit_balance = 0,
           custom_cpm_override = 0,
           avatar_url = '',
           avatar_data_url = NULL,
           phone = '',
           session_epoch = session_epoch + 1,
           extra_data = jsonb_build_object('deletionReason', $2::text, 'permanentlyDeletedAt', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
           updated_at = NOW()
       WHERE uid = $1
       RETURNING *`,
      [uid, finalReason]
    );

    await client.query(
      `INSERT INTO account_lifecycle_logs (id, user_id, event_type, from_status, to_status, reason, actor_id, actor_role)
       VALUES ($1, $2, 'permanently_deleted', $3, 'deleted', $4, 'account_deletion_worker', 'system')`,
      [genId('lfc'), uid, String(row.account_status || 'deletion_pending'), finalReason]
    );

    return { executed: true, user: mapUserRow(upd.rows[0]) };
  });
}

// ============================================================================
// Account Sanctions & Appeals (Neon PostgreSQL)
// ============================================================================

function mapAccountSanctionRow(row: QueryResultRow) {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    sanctionType: String(row.sanction_type) as 'suspend_temporary' | 'ban_temporary' | 'ban_permanent',
    sanctionStatus: String(row.sanction_status) as 'active' | 'expired' | 'revoked' | 'appealed_approved',
    durationDays: toInt(row.duration_days, 0),
    reason: String(row.reason || ''),
    violationCategory: String(row.violation_category || ''),
    evidence: String(row.evidence || ''),
    issuedBy: String(row.issued_by || 'system'),
    issuedSource: (String(row.issued_source || 'admin') === 'auto_system' ? 'auto_system' : 'admin') as 'admin' | 'auto_system',
    startedAt: row.started_at ? new Date(row.started_at).toISOString() : new Date().toISOString(),
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : undefined,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function pgInsertAccountSanction(input: {
  id?: string;
  userId: string;
  sanctionType: 'suspend_temporary' | 'ban_temporary' | 'ban_permanent';
  durationDays: number;
  reason: string;
  violationCategory?: string;
  evidence?: string;
  issuedBy: string;
  issuedSource: 'admin' | 'auto_system';
  startedAt: string;
  expiresAt?: string;
}): Promise<ReturnType<typeof mapAccountSanctionRow> | null> {
  if (!hasDatabaseUrl()) return null;
  const sanctionId = input.id || genId('snc');
  return withTransaction(async (client) => {
    // Ensure user exists in PostgreSQL before FK insert
    await client.query(
      `UPDATE account_sanctions SET sanction_status = 'revoked', updated_at = NOW()
       WHERE user_id = $1 AND sanction_status = 'active'`,
      [input.userId]
    );
    const ins = await client.query(
      `INSERT INTO account_sanctions (
        id, user_id, sanction_type, sanction_status, duration_days,
        reason, violation_category, evidence, issued_by, issued_source,
        started_at, expires_at, created_at, updated_at
      ) VALUES (
        $1, $2, $3, 'active', $4,
        $5, $6, $7, $8, $9,
        $10, $11, NOW(), NOW()
      ) RETURNING *`,
      [
        sanctionId,
        input.userId,
        input.sanctionType,
        Math.max(0, Math.trunc(input.durationDays || 0)),
        input.reason.slice(0, 1000),
        String(input.violationCategory || '').slice(0, 150),
        String(input.evidence || '').slice(0, 1000),
        input.issuedBy.slice(0, 120),
        input.issuedSource,
        toTimestampOrNull(input.startedAt) || new Date().toISOString(),
        toTimestampOrNull(input.expiresAt),
      ]
    );
    return mapAccountSanctionRow(ins.rows[0]);
  });
}

export async function pgRevokeActiveSanctionsForUser(
  userId: string,
  newStatus: 'revoked' | 'expired' | 'appealed_approved' = 'revoked'
): Promise<void> {
  if (!hasDatabaseUrl()) return;
  await query(
    `UPDATE account_sanctions SET sanction_status = $2, updated_at = NOW()
     WHERE user_id = $1 AND sanction_status = 'active'`,
    [userId, newStatus]
  );
}

export async function pgGetActiveSanctionForUser(userId: string) {
  if (!hasDatabaseUrl()) return null;
  const res = await query(
    `SELECT * FROM account_sanctions
     WHERE user_id = $1 AND sanction_status = 'active'
     ORDER BY started_at DESC
     LIMIT 1`,
    [userId]
  );
  return res.rows.length > 0 ? mapAccountSanctionRow(res.rows[0]) : null;
}

export async function pgGetUserSanctions(userId: string) {
  if (!hasDatabaseUrl()) return [];
  const res = await query(
    `SELECT * FROM account_sanctions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [userId]
  );
  return res.rows.map(mapAccountSanctionRow);
}

function mapAppealHistoryRow(row: QueryResultRow) {
  return {
    id: String(row.id),
    appealId: String(row.appeal_id),
    action: String(row.action),
    fromStatus: row.from_status ? String(row.from_status) : undefined,
    toStatus: row.to_status ? String(row.to_status) : undefined,
    note: row.note ? String(row.note) : undefined,
    actorId: String(row.actor_id || ''),
    actorRole: String(row.actor_role || 'system'),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
  };
}

function mapAccountAppealRow(row: QueryResultRow) {
  return {
    id: String(row.id),
    ticketNumber: String(row.ticket_number),
    userId: String(row.user_id),
    sanctionId: String(row.sanction_id),
    publisherName: row.publisher_name ? String(row.publisher_name) : undefined,
    publisherEmail: row.publisher_email ? String(row.publisher_email) : undefined,
    sanctionType: row.sanction_type ? (String(row.sanction_type) as any) : undefined,
    sanctionDurationDays: row.duration_days !== undefined ? toInt(row.duration_days, 0) : undefined,
    sanctionReason: row.sanction_reason ? String(row.sanction_reason) : undefined,
    sanctionStartedAt: row.sanction_started_at ? new Date(row.sanction_started_at).toISOString() : undefined,
    sanctionExpiresAt: row.sanction_expires_at ? new Date(row.sanction_expires_at).toISOString() : undefined,
    sanctionIssuedSource: row.sanction_issued_source ? String(row.sanction_issued_source) : undefined,
    subject: String(row.subject || ''),
    appealReason: String(row.appeal_reason || ''),
    evidenceUrls: Array.isArray(row.evidence_urls) ? row.evidence_urls : [],
    appealStatus: String(row.appeal_status || 'pending') as 'pending' | 'under_review' | 'approved' | 'rejected' | 'closed',
    needsMoreInfo: Boolean(row.needs_more_info),
    infoRequestMessage: String(row.info_request_message || ''),
    publisherReply: String(row.publisher_reply || ''),
    publisherReplyAt: row.publisher_reply_at ? new Date(row.publisher_reply_at).toISOString() : undefined,
    adminNotes: String(row.admin_notes || ''),
    reviewedBy: String(row.reviewed_by || ''),
    submittedAt: row.submitted_at ? new Date(row.submitted_at).toISOString() : new Date().toISOString(),
    reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : undefined,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function pgCreateAccountAppeal(input: {
  userId: string;
  sanctionId: string;
  subject: string;
  appealReason: string;
  evidenceUrls: Array<{ url: string; name: string; mimeType: string; sizeBytes: number }>;
}) {
  if (!hasDatabaseUrl()) throw new Error('Database Neon PostgreSQL tidak aktif.');
  return withTransaction(async (client) => {
    const dupCheck = await client.query(
      `SELECT id, ticket_number FROM account_appeals
       WHERE sanction_id = $1 AND appeal_status IN ('pending', 'under_review')
       LIMIT 1`,
      [input.sanctionId]
    );
    if (dupCheck.rows.length > 0) {
      throw new Error(
        `Pengajuan banding aktif sudah ada untuk sanksi ini (Tiket: ${dupCheck.rows[0].ticket_number}). Tunggu keputusan Admin sebelum mengajukan ulang.`
      );
    }

    const id = genId('apl');
    const ticketNumber = `BND-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
      .randomBytes(3)
      .toString('hex')
      .toUpperCase()}`;

    const ins = await client.query(
      `INSERT INTO account_appeals (
        id, ticket_number, user_id, sanction_id, subject, appeal_reason,
        evidence_urls, appeal_status, submitted_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'pending', NOW(), NOW())
      RETURNING *`,
      [
        id,
        ticketNumber,
        input.userId,
        input.sanctionId,
        input.subject.slice(0, 200),
        input.appealReason.slice(0, 4000),
        JSON.stringify(input.evidenceUrls || []),
      ]
    );

    await client.query(
      `INSERT INTO account_appeal_history (id, appeal_id, action, from_status, to_status, note, actor_id, actor_role)
       VALUES ($1, $2, 'APPEAL_SUBMITTED', '', 'pending', $3, $4, 'publisher')`,
      [genId('aph'), id, input.subject.slice(0, 300), input.userId]
    );

    return mapAccountAppealRow(ins.rows[0]);
  });
}

export async function pgGetUserAppeals(userId: string) {
  if (!hasDatabaseUrl()) return [];
  const res = await query(
    `SELECT a.*,
            u.full_name AS publisher_name,
            u.email AS publisher_email,
            s.sanction_type, s.duration_days, s.reason AS sanction_reason,
            s.started_at AS sanction_started_at, s.expires_at AS sanction_expires_at, s.issued_source AS sanction_issued_source
     FROM account_appeals a
     JOIN users u ON u.uid = a.user_id
     JOIN account_sanctions s ON s.id = a.sanction_id
     WHERE a.user_id = $1
     ORDER BY a.submitted_at DESC
     LIMIT 30`,
    [userId]
  );
  const appeals = res.rows.map(mapAccountAppealRow);
  if (appeals.length === 0) return [];
  const histRes = await query(
    `SELECT * FROM account_appeal_history
     WHERE appeal_id = ANY($1::text[])
     ORDER BY created_at ASC`,
    [appeals.map((a) => a.id)]
  );
  const histByAppeal: Record<string, any[]> = {};
  for (const hr of histRes.rows) {
    const item = mapAppealHistoryRow(hr);
    histByAppeal[item.appealId] = histByAppeal[item.appealId] || [];
    histByAppeal[item.appealId].push(item);
  }
  return appeals.map((a) => ({ ...a, history: histByAppeal[a.id] || [] }));
}

export async function pgListAccountAppealsAdmin(statusFilter?: string) {
  if (!hasDatabaseUrl()) return [];
  const cleanFilter = String(statusFilter || '').trim();
  const hasFilter = ['pending', 'under_review', 'approved', 'rejected', 'closed'].includes(cleanFilter);
  const res = await query(
    `SELECT a.*,
            u.full_name AS publisher_name,
            u.email AS publisher_email,
            s.sanction_type, s.duration_days, s.reason AS sanction_reason,
            s.started_at AS sanction_started_at, s.expires_at AS sanction_expires_at, s.issued_source AS sanction_issued_source
     FROM account_appeals a
     JOIN users u ON u.uid = a.user_id
     JOIN account_sanctions s ON s.id = a.sanction_id
     ${hasFilter ? 'WHERE a.appeal_status = $1' : ''}
     ORDER BY
       CASE a.appeal_status WHEN 'pending' THEN 0 WHEN 'under_review' THEN 1 ELSE 2 END,
       a.submitted_at DESC
     LIMIT 200`,
    hasFilter ? [cleanFilter] : []
  );
  const appeals = res.rows.map(mapAccountAppealRow);
  if (appeals.length === 0) return [];
  const histRes = await query(
    `SELECT * FROM account_appeal_history
     WHERE appeal_id = ANY($1::text[])
     ORDER BY created_at ASC`,
    [appeals.map((a) => a.id)]
  );
  const histByAppeal: Record<string, any[]> = {};
  for (const hr of histRes.rows) {
    const item = mapAppealHistoryRow(hr);
    histByAppeal[item.appealId] = histByAppeal[item.appealId] || [];
    histByAppeal[item.appealId].push(item);
  }
  return appeals.map((a) => ({ ...a, history: histByAppeal[a.id] || [] }));
}

export async function pgGetAccountAppealById(appealId: string) {
  if (!hasDatabaseUrl()) return null;
  const res = await query(
    `SELECT a.*,
            u.full_name AS publisher_name,
            u.email AS publisher_email,
            s.sanction_type, s.duration_days, s.reason AS sanction_reason,
            s.started_at AS sanction_started_at, s.expires_at AS sanction_expires_at, s.issued_source AS sanction_issued_source
     FROM account_appeals a
     JOIN users u ON u.uid = a.user_id
     JOIN account_sanctions s ON s.id = a.sanction_id
     WHERE a.id = $1
     LIMIT 1`,
    [appealId]
  );
  if (res.rows.length === 0) return null;
  const appeal = mapAccountAppealRow(res.rows[0]);
  const histRes = await query(
    `SELECT * FROM account_appeal_history WHERE appeal_id = $1 ORDER BY created_at ASC`,
    [appealId]
  );
  return { ...appeal, history: histRes.rows.map(mapAppealHistoryRow) };
}

export async function txSubmitPublisherAppealReply(input: {
  appealId: string;
  userId: string;
  replyText: string;
  extraEvidence?: Array<{ url: string; name: string; mimeType: string; sizeBytes: number }>;
}) {
  if (!hasDatabaseUrl()) throw new Error('Database Neon PostgreSQL tidak aktif.');
  return withTransaction(async (client) => {
    const curRes = await client.query(`SELECT * FROM account_appeals WHERE id = $1 FOR UPDATE`, [input.appealId]);
    if (curRes.rows.length === 0) throw new Error('Pengajuan banding tidak ditemukan.');
    const cur = curRes.rows[0];
    if (String(cur.user_id) !== input.userId) {
      throw new Error('Anda tidak memiliki izin mengubah pengajuan banding ini.');
    }
    if (!['pending', 'under_review'].includes(String(cur.appeal_status))) {
      throw new Error('Pengajuan banding ini telah selesai dan tidak dapat menerima tanggapan baru.');
    }
    const existingEvidence = Array.isArray(cur.evidence_urls) ? cur.evidence_urls : [];
    const mergedEvidence = [...existingEvidence, ...(input.extraEvidence || [])].slice(0, 6);
    const upd = await client.query(
      `UPDATE account_appeals
       SET publisher_reply = $2,
           publisher_reply_at = NOW(),
           needs_more_info = false,
           evidence_urls = $3::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.appealId, input.replyText.slice(0, 3000), JSON.stringify(mergedEvidence)]
    );
    await client.query(
      `INSERT INTO account_appeal_history (id, appeal_id, action, from_status, to_status, note, actor_id, actor_role)
       VALUES ($1, $2, 'PUBLISHER_INFO_SUBMITTED', $3, $3, $4, $5, 'publisher')`,
      [genId('aph'), input.appealId, String(cur.appeal_status), input.replyText.slice(0, 400), input.userId]
    );
    return mapAccountAppealRow(upd.rows[0]);
  });
}

export async function txAdminProcessAccountAppeal(input: {
  appealId: string;
  action: 'start_review' | 'approve' | 'reject' | 'request_info' | 'add_note' | 'close';
  adminNotes: string;
  infoRequestMessage?: string;
  actorId: string;
  actorRole: string;
}): Promise<{
  appeal: ReturnType<typeof mapAccountAppealRow>;
  updatedUser?: Record<string, any> | null;
  accountRestored: boolean;
}> {
  if (!hasDatabaseUrl()) throw new Error('Database Neon PostgreSQL tidak aktif.');
  return withTransaction(async (client) => {
    const apRes = await client.query(`SELECT * FROM account_appeals WHERE id = $1 FOR UPDATE`, [input.appealId]);
    if (apRes.rows.length === 0) throw new Error('Pengajuan banding tidak ditemukan.');
    const cur = apRes.rows[0];
    const fromStatus = String(cur.appeal_status || 'pending');
    const userId = String(cur.user_id);
    const sanctionId = String(cur.sanction_id);
    const cleanNote = String(input.adminNotes || '').trim().slice(0, 2000);

    let toStatus = fromStatus;
    let needsMoreInfo = Boolean(cur.needs_more_info);
    let infoMsg = String(cur.info_request_message || '');
    let setReviewed = false;
    let accountRestored = false;
    let updatedUser: Record<string, any> | null = null;
    let historyAction = 'ADMIN_NOTE_ADDED';

    if (input.action === 'start_review') {
      if (['approved', 'rejected', 'closed'].includes(fromStatus)) {
        throw new Error('Pengajuan banding sudah memiliki keputusan final.');
      }
      toStatus = 'under_review';
      historyAction = 'REVIEW_STARTED';
    } else if (input.action === 'request_info') {
      if (['approved', 'rejected', 'closed'].includes(fromStatus)) {
        throw new Error('Pengajuan banding sudah selesai.');
      }
      const msg = String(input.infoRequestMessage || cleanNote || '').trim();
      if (!msg) throw new Error('Pesan permintaan informasi tambahan wajib diisi.');
      toStatus = 'under_review';
      needsMoreInfo = true;
      infoMsg = msg.slice(0, 1000);
      historyAction = 'INFO_REQUESTED';
    } else if (input.action === 'approve') {
      if (['approved', 'rejected', 'closed'].includes(fromStatus)) {
        throw new Error('Pengajuan banding ini sudah diputuskan sebelumnya.');
      }
      if (!cleanNote) throw new Error('Catatan atau alasan penerimaan banding wajib diisi oleh Admin.');
      toStatus = 'approved';
      needsMoreInfo = false;
      setReviewed = true;
      historyAction = 'APPEAL_APPROVED';

      await client.query(
        `UPDATE account_sanctions
         SET sanction_status = 'appealed_approved', updated_at = NOW()
         WHERE id = $1`,
        [sanctionId]
      );

      const otherActiveRes = await client.query(
        `SELECT * FROM account_sanctions
         WHERE user_id = $1 AND id <> $2 AND sanction_status = 'active'
           AND (expires_at IS NULL OR expires_at > NOW())
         ORDER BY created_at DESC LIMIT 1`,
        [userId, sanctionId]
      );

      if (otherActiveRes.rows.length === 0) {
        const uRes = await client.query(
          `UPDATE users
           SET status = 'active',
               suspend_days = 0,
               suspended_until_ms = 0,
               ban_type = '',
               moderation_reason = '',
               extra_data = COALESCE(extra_data, '{}'::jsonb) || jsonb_build_object(
                 'suspendedAt', '',
                 'suspendedUntil', '',
                 'bannedAt', '',
                 'bannedUntil', '',
                 'bannedUntilMs', 0,
                 'moderationSource', ''
               ),
               updated_at = NOW()
           WHERE uid = $1 AND account_status <> 'deleted' AND deletion_status <> 'deleted'
           RETURNING *`,
          [userId]
        );
        if (uRes.rows.length > 0) {
          updatedUser = mapUserRow(uRes.rows[0]);
          accountRestored = true;
        }
      }
    } else if (input.action === 'reject') {
      if (['approved', 'rejected', 'closed'].includes(fromStatus)) {
        throw new Error('Pengajuan banding ini sudah diputuskan sebelumnya.');
      }
      if (!cleanNote) throw new Error('Alasan penolakan banding wajib diisi oleh Admin.');
      toStatus = 'rejected';
      needsMoreInfo = false;
      setReviewed = true;
      historyAction = 'APPEAL_REJECTED';
      // Deliberately DO NOT touch or extend sanction duration on rejection!
    } else if (input.action === 'close') {
      toStatus = 'closed';
      needsMoreInfo = false;
      setReviewed = true;
      historyAction = 'APPEAL_CLOSED';
    } else if (input.action === 'add_note') {
      if (!cleanNote) throw new Error('Catatan Admin tidak boleh kosong.');
      historyAction = 'ADMIN_NOTE_ADDED';
    }

    const updAp = await client.query(
      `UPDATE account_appeals
       SET appeal_status = $2,
           needs_more_info = $3,
           info_request_message = $4,
           admin_notes = CASE WHEN $5 <> '' THEN $5 ELSE admin_notes END,
           reviewed_by = CASE WHEN $6 THEN $7 ELSE reviewed_by END,
           reviewed_at = CASE WHEN $6 THEN NOW() ELSE reviewed_at END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.appealId, toStatus, needsMoreInfo, infoMsg, cleanNote, setReviewed, input.actorId]
    );

    await client.query(
      `INSERT INTO account_appeal_history (id, appeal_id, action, from_status, to_status, note, actor_id, actor_role)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        genId('aph'),
        input.appealId,
        historyAction,
        fromStatus,
        toStatus,
        cleanNote || infoMsg || `Aksi Admin: ${input.action}`,
        input.actorId,
        input.actorRole,
      ]
    );

    return {
      appeal: mapAccountAppealRow(updAp.rows[0]),
      updatedUser,
      accountRestored,
    };
  });
}

// =========================================================================
// WORKSTREAM 4: Password Reset Tokens & Hybrid Credential Persistence
// =========================================================================
export async function pgGetUserCredentialByEmail(email: string): Promise<{
  uid: string;
  email: string;
  fullName: string;
  username: string;
  role: string;
  status: string;
  accountStatus: string;
  passwordHash: string;
  localPasswordOverride: boolean;
} | null> {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !hasDatabaseUrl()) return null;
  const res = await query(
    `SELECT uid, email, full_name, username, role, status, account_status, password_hash, local_password_override
     FROM users
     WHERE LOWER(email) = $1
       AND COALESCE(account_status, 'active') <> 'deleted'
       AND COALESCE(deletion_status, 'none') <> 'deleted'
     ORDER BY created_at ASC
     LIMIT 1`,
    [cleanEmail]
  );
  if (res.rows.length === 0) return null;
  const r = res.rows[0];
  return {
    uid: String(r.uid),
    email: String(r.email || ''),
    fullName: String(r.full_name || ''),
    username: String(r.username || ''),
    role: String(r.role || 'publisher'),
    status: String(r.status || 'active'),
    accountStatus: String(r.account_status || 'active'),
    passwordHash: String(r.password_hash || ''),
    localPasswordOverride: Boolean(r.local_password_override),
  };
}

export async function pgGetUserCredentialByUsername(username: string): Promise<{
  uid: string;
  email: string;
  fullName: string;
  username: string;
  role: string;
  status: string;
  accountStatus: string;
  passwordHash: string;
  localPasswordOverride: boolean;
} | null> {
  const cleanUsername = String(username || '').trim().toLowerCase();
  if (!cleanUsername || !hasDatabaseUrl()) return null;
  const res = await query(
    `SELECT uid, email, full_name, username, role, status, account_status, password_hash, local_password_override
     FROM users
     WHERE LOWER(username) = $1
       AND COALESCE(account_status, 'active') <> 'deleted'
       AND COALESCE(deletion_status, 'none') <> 'deleted'
     ORDER BY created_at ASC
     LIMIT 1`,
    [cleanUsername]
  );
  if (res.rows.length === 0) return null;
  const r = res.rows[0];
  return {
    uid: String(r.uid),
    email: String(r.email || ''),
    fullName: String(r.full_name || ''),
    username: String(r.username || ''),
    role: String(r.role || 'publisher'),
    status: String(r.status || 'active'),
    accountStatus: String(r.account_status || 'active'),
    passwordHash: String(r.password_hash || ''),
    localPasswordOverride: Boolean(r.local_password_override),
  };
}

export async function pgUpdateUserPasswordCredentials(input: {
  uid: string;
  passwordHash: string;
  localPasswordOverride?: boolean;
}): Promise<boolean> {
  if (!input?.uid || !hasDatabaseUrl()) return false;
  const cleanUid = String(input.uid);
  const res = await query(
    `UPDATE users
     SET password_hash = $2,
         local_password_override = $3,
         password_updated_at = NOW(),
         updated_at = NOW()
     WHERE uid = $1
        OR (COALESCE(extra_data->'linkedUids', '[]'::jsonb) @> $4::jsonb)`,
    [cleanUid, String(input.passwordHash), Boolean(input.localPasswordOverride), JSON.stringify([cleanUid])]
  );
  return res.rowCount > 0;
}

export async function pgCreatePasswordResetToken(input: {
  tokenHash: string;
  uid: string;
  email: string;
  expiresAt: string;
  createdIp?: string;
}): Promise<void> {
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE password_reset_tokens
       SET used_at = NOW()
       WHERE uid = $1 AND used_at IS NULL`,
      [String(input.uid)]
    );
    await client.query(
      `INSERT INTO password_reset_tokens (id, token_hash, uid, email, expires_at, created_ip)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        genId('prt'),
        String(input.tokenHash),
        String(input.uid),
        String(input.email).trim().toLowerCase(),
        String(input.expiresAt),
        String(input.createdIp || ''),
      ]
    );
  });
}

export async function pgVerifyPasswordResetToken(tokenHash: string): Promise<{
  id: string;
  uid: string;
  email: string;
  expiresAt: string;
  usedAt: string | null;
} | null> {
  if (!tokenHash || !hasDatabaseUrl()) return null;
  const res = await query(
    `SELECT id, uid, email, expires_at, used_at
     FROM password_reset_tokens
     WHERE token_hash = $1
     LIMIT 1`,
    [String(tokenHash)]
  );
  if (res.rows.length === 0) return null;
  const r = res.rows[0];
  return {
    id: String(r.id),
    uid: String(r.uid),
    email: String(r.email),
    expiresAt: new Date(r.expires_at).toISOString(),
    usedAt: r.used_at ? new Date(r.used_at).toISOString() : null,
  };
}

export async function pgConsumePasswordResetTokenAndUpdatePassword(input: {
  tokenHash: string;
  passwordHash: string;
  localPasswordOverride: boolean;
}): Promise<{ uid: string; email: string }> {
  return withTransaction(async (client) => {
    const res = await client.query(
      `SELECT id, uid, email, expires_at, used_at
       FROM password_reset_tokens
       WHERE token_hash = $1
       FOR UPDATE`,
      [String(input.tokenHash)]
    );
    if (res.rows.length === 0) {
      throw new Error('Token reset kata sandi tidak ditemukan atau tidak valid.');
    }
    const row = res.rows[0];
    if (row.used_at) {
      throw new Error('Tautan reset kata sandi ini sudah pernah digunakan.');
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      throw new Error('Tautan reset kata sandi sudah kedaluwarsa. Silakan minta tautan baru.');
    }
    const markRes = await client.query(
      `UPDATE password_reset_tokens
       SET used_at = NOW()
       WHERE id = $1 AND used_at IS NULL
       RETURNING uid, email`,
      [row.id]
    );
    if (markRes.rows.length === 0) {
      throw new Error('Tautan reset kata sandi sudah digunakan.');
    }
    await client.query(
      `UPDATE users
       SET password_hash = $2,
           local_password_override = $3,
           password_updated_at = NOW(),
           session_epoch = COALESCE(session_epoch, 1) + 1,
           updated_at = NOW()
       WHERE uid = $1`,
      [String(row.uid), String(input.passwordHash), Boolean(input.localPasswordOverride)]
    );
    return { uid: String(row.uid), email: String(row.email) };
  });
}

// =========================================================================
// WORKSTREAM 2: Email Branding & Persistent Assets (Neon PostgreSQL SSOT)
// =========================================================================
export async function pgGetEmailBrandingConfig(): Promise<{
  id: string;
  logoUrl: string;
  bannerUrl: string;
  primaryColor: string;
  headerBgColor: string;
  footerText: string;
  applyGlobally: boolean;
  updatedAt: string;
} | null> {
  if (!hasDatabaseUrl()) return null;
  const res = await query(
    `SELECT id, logo_url, banner_url, primary_color, header_bg_color, footer_text, apply_globally, updated_at
     FROM email_branding_config
     WHERE id = 'global'
     LIMIT 1`
  );
  if (res.rows.length === 0) return null;
  const r = res.rows[0];
  return {
    id: String(r.id),
    logoUrl: String(r.logo_url || ''),
    bannerUrl: String(r.banner_url || ''),
    primaryColor: String(r.primary_color || '#2563eb'),
    headerBgColor: String(r.header_bg_color || '#eff6ff'),
    footerText: String(r.footer_text || ''),
    applyGlobally: r.apply_globally !== false,
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function pgUpsertEmailBrandingConfig(input: {
  logoUrl: string;
  bannerUrl: string;
  primaryColor?: string;
  headerBgColor?: string;
  footerText?: string;
  applyGlobally?: boolean;
}): Promise<{
  id: string;
  logoUrl: string;
  bannerUrl: string;
  primaryColor: string;
  headerBgColor: string;
  footerText: string;
  applyGlobally: boolean;
  updatedAt: string;
}> {
  const nowIso = new Date().toISOString();
  if (!hasDatabaseUrl()) {
    return {
      id: 'global',
      logoUrl: String(input.logoUrl || ''),
      bannerUrl: String(input.bannerUrl || ''),
      primaryColor: String(input.primaryColor || '#2563eb'),
      headerBgColor: String(input.headerBgColor || '#eff6ff'),
      footerText: String(input.footerText || ''),
      applyGlobally: input.applyGlobally !== false,
      updatedAt: nowIso,
    };
  }
  const res = await query(
    `INSERT INTO email_branding_config (id, logo_url, banner_url, primary_color, header_bg_color, footer_text, apply_globally, updated_at)
     VALUES ('global', $1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (id) DO UPDATE SET
       logo_url = EXCLUDED.logo_url,
       banner_url = EXCLUDED.banner_url,
       primary_color = EXCLUDED.primary_color,
       header_bg_color = EXCLUDED.header_bg_color,
       footer_text = EXCLUDED.footer_text,
       apply_globally = EXCLUDED.apply_globally,
       updated_at = EXCLUDED.updated_at
     RETURNING *`,
    [
      String(input.logoUrl || ''),
      String(input.bannerUrl || ''),
      String(input.primaryColor || '#2563eb'),
      String(input.headerBgColor || '#eff6ff'),
      String(input.footerText || ''),
      input.applyGlobally !== false,
      nowIso,
    ]
  );
  const r = res.rows[0];
  return {
    id: String(r.id),
    logoUrl: String(r.logo_url || ''),
    bannerUrl: String(r.banner_url || ''),
    primaryColor: String(r.primary_color || '#2563eb'),
    headerBgColor: String(r.header_bg_color || '#eff6ff'),
    footerText: String(r.footer_text || ''),
    applyGlobally: r.apply_globally !== false,
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export async function pgUpsertEmailAsset(input: {
  filename: string;
  mimeType: string;
  dataBase64: string;
  assetType: string;
}): Promise<void> {
  if (!hasDatabaseUrl()) return;
  await query(
    `INSERT INTO email_assets (filename, mime_type, data_base64, asset_type, created_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (filename) DO UPDATE SET
       mime_type = EXCLUDED.mime_type,
       data_base64 = EXCLUDED.data_base64,
       asset_type = EXCLUDED.asset_type`,
    [String(input.filename), String(input.mimeType), String(input.dataBase64), String(input.assetType || 'logo')]
  );
}

export async function pgGetEmailAsset(filename: string): Promise<{
  filename: string;
  mimeType: string;
  buffer: Buffer;
} | null> {
  if (!hasDatabaseUrl()) return null;
  const res = await query(
    `SELECT filename, mime_type, data_base64 FROM email_assets WHERE filename = $1 LIMIT 1`,
    [String(filename)]
  );
  if (res.rows.length === 0) return null;
  const r = res.rows[0];
  return {
    filename: String(r.filename),
    mimeType: String(r.mime_type || 'image/png'),
    buffer: Buffer.from(String(r.data_base64 || ''), 'base64'),
  };
}

// =========================================================================
// WORKSTREAM 1: Direct Link Ad Slots Manager Persistence
// =========================================================================
export async function pgGetDirectLinkAdSlotsConfig(): Promise<Record<string, any> | null> {
  if (!hasDatabaseUrl()) return null;
  const res = await query(
    `SELECT config_json, updated_at FROM direct_link_ad_slot_settings WHERE id = 'global' LIMIT 1`
  );
  if (res.rows.length === 0) return null;
  const cfg = res.rows[0].config_json && typeof res.rows[0].config_json === 'object' ? res.rows[0].config_json : {};
  return {
    ...cfg,
    updatedAt: res.rows[0].updated_at ? new Date(res.rows[0].updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function pgUpsertDirectLinkAdSlotsConfig(config: Record<string, any>): Promise<Record<string, any>> {
  const nowIso = new Date().toISOString();
  const payload = { ...config, updatedAt: nowIso };
  if (!hasDatabaseUrl()) return payload;
  await query(
    `INSERT INTO direct_link_ad_slot_settings (id, config_json, updated_at)
     VALUES ('global', $1::jsonb, $2)
     ON CONFLICT (id) DO UPDATE SET
       config_json = EXCLUDED.config_json,
       updated_at = EXCLUDED.updated_at`,
    [JSON.stringify(payload), nowIso]
  );
  return payload;
}

// =========================================================================
// WORKSTREAM 3: Separated Live Chat Sessions & Messages
// =========================================================================
function mapLiveChatSessionRow(r: QueryResultRow) {
  return {
    id: String(r.id),
    sessionCode: String(r.session_code || ''),
    userId: String(r.user_id || ''),
    userName: String(r.user_name || ''),
    userEmail: String(r.user_email || ''),
    userRole: String(r.user_role || 'user'),
    status: String(r.status || 'waiting'),
    assignedAdminId: String(r.assigned_admin_id || ''),
    assignedAdminName: String(r.assigned_admin_name || ''),
    userPresence: String(r.user_presence || 'offline'),
    adminPresence: String(r.admin_presence || 'offline'),
    unreadForAdmin: toInt(r.unread_for_admin, 0),
    unreadForUser: toInt(r.unread_for_user, 0),
    lastMessage: String(r.last_message || ''),
    lastSenderRole: String(r.last_sender_role || 'user'),
    lastMessageAt: r.last_message_at ? new Date(r.last_message_at).toISOString() : new Date().toISOString(),
    startedAt: r.started_at ? new Date(r.started_at).toISOString() : new Date().toISOString(),
    endedAt: r.ended_at ? new Date(r.ended_at).toISOString() : undefined,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

function mapLiveChatMessageRow(r: QueryResultRow) {
  return {
    id: String(r.id),
    sessionId: String(r.session_id),
    senderId: String(r.sender_id),
    senderName: String(r.sender_name || ''),
    senderRole: String(r.sender_role || 'user'),
    message: String(r.message || ''),
    attachments: Array.isArray(r.attachments_json) ? r.attachments_json : [],
    readByAdmin: Boolean(r.read_by_admin),
    readByUser: Boolean(r.read_by_user),
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
  };
}

export async function pgListLiveChatSessions(options?: {
  userId?: string;
  status?: string;
  limit?: number;
}): Promise<any[]> {
  if (!hasDatabaseUrl()) return [];
  const conditions: string[] = [];
  const params: any[] = [];
  if (options?.userId) {
    params.push(String(options.userId));
    conditions.push(`user_id = $${params.length}`);
  }
  if (options?.status && options.status !== 'all') {
    params.push(String(options.status));
    conditions.push(`status = $${params.length}`);
  }
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(Math.max(Number(options?.limit || 100), 1), 300);
  params.push(limit);
  const res = await query(
    `SELECT * FROM live_chat_sessions ${whereClause} ORDER BY last_message_at DESC, updated_at DESC LIMIT $${params.length}`,
    params
  );
  return res.rows.map(mapLiveChatSessionRow);
}

export async function pgGetLiveChatSession(sessionId: string): Promise<any | null> {
  if (!sessionId || !hasDatabaseUrl()) return null;
  const res = await query(`SELECT * FROM live_chat_sessions WHERE id = $1 LIMIT 1`, [String(sessionId)]);
  return res.rows.length > 0 ? mapLiveChatSessionRow(res.rows[0]) : null;
}

export async function pgCreateLiveChatSession(input: {
  id?: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: string;
  initialMessage?: string;
  attachments?: any[];
}): Promise<{ session: any; initialMsg?: any }> {
  return withTransaction(async (client) => {
    const id = input.id || genId('lcs');
    const sessionCode = `LC-${Date.now().toString(36).toUpperCase().slice(-4)}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const nowIso = new Date().toISOString();
    const initialMsgText = String(input.initialMessage || '').trim();
    const res = await client.query(
      `INSERT INTO live_chat_sessions (
        id, session_code, user_id, user_name, user_email, user_role, status,
        user_presence, unread_for_admin, unread_for_user, last_message, last_sender_role,
        last_message_at, started_at, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,'waiting','online',$7,0,$8,'user',$9,$9,$9,$9)
      RETURNING *`,
      [
        id,
        sessionCode,
        String(input.userId),
        String(input.userName || 'Pengguna'),
        String(input.userEmail || ''),
        String(input.userRole || 'user'),
        initialMsgText || (input.attachments && input.attachments.length > 0) ? 1 : 0,
        initialMsgText || (input.attachments && input.attachments.length > 0 ? '[Lampiran]' : ''),
        nowIso,
      ]
    );
    let initialMsg: any = undefined;
    if (initialMsgText || (input.attachments && input.attachments.length > 0)) {
      const msgRes = await client.query(
        `INSERT INTO live_chat_messages (
          id, session_id, sender_id, sender_name, sender_role, message, attachments_json, read_by_admin, read_by_user, created_at
        ) VALUES ($1,$2,$3,$4,'user',$5,$6::jsonb,false,true,$7)
        RETURNING *`,
        [
          genId('lcm'),
          id,
          String(input.userId),
          String(input.userName || 'Pengguna'),
          initialMsgText,
          JSON.stringify(input.attachments || []),
          nowIso,
        ]
      );
      initialMsg = mapLiveChatMessageRow(msgRes.rows[0]);
    }
    return { session: mapLiveChatSessionRow(res.rows[0]), initialMsg };
  });
}

export async function pgGetLiveChatMessages(sessionId: string): Promise<any[]> {
  if (!sessionId || !hasDatabaseUrl()) return [];
  const res = await query(
    `SELECT * FROM live_chat_messages WHERE session_id = $1 ORDER BY created_at ASC`,
    [String(sessionId)]
  );
  return res.rows.map(mapLiveChatMessageRow);
}

export async function pgAddLiveChatMessage(input: {
  sessionId: string;
  senderId: string;
  senderName: string;
  senderRole: 'user' | 'admin' | 'system';
  message: string;
  attachments?: any[];
}): Promise<{ session: any; message: any }> {
  return withTransaction(async (client) => {
    const sessRes = await client.query(`SELECT * FROM live_chat_sessions WHERE id = $1 FOR UPDATE`, [String(input.sessionId)]);
    if (sessRes.rows.length === 0) throw new Error('Sesi Live Chat tidak ditemukan.');
    const cur = sessRes.rows[0];
    const nowIso = new Date().toISOString();
    const msgId = genId('lcm');
    const cleanText = String(input.message || '').trim();
    const attachments = Array.isArray(input.attachments) ? input.attachments : [];

    const msgRes = await client.query(
      `INSERT INTO live_chat_messages (
        id, session_id, sender_id, sender_name, sender_role, message, attachments_json, read_by_admin, read_by_user, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10)
      RETURNING *`,
      [
        msgId,
        String(input.sessionId),
        String(input.senderId),
        String(input.senderName || 'Pengguna'),
        String(input.senderRole),
        cleanText,
        JSON.stringify(attachments),
        input.senderRole === 'admin',
        input.senderRole === 'user',
        nowIso,
      ]
    );

    const nextStatus =
      cur.status === 'closed'
        ? input.senderRole === 'user'
          ? 'waiting'
          : 'active'
        : input.senderRole === 'admin' && cur.status === 'waiting'
        ? 'active'
        : cur.status;
    const preview = cleanText || (attachments.length > 0 ? `[Lampiran: ${attachments[0]?.name || 'file'}]` : '');
    const updSess = await client.query(
      `UPDATE live_chat_sessions
       SET status = $2,
           assigned_admin_id = CASE WHEN $3 = 'admin' AND assigned_admin_id = '' THEN $4 ELSE assigned_admin_id END,
           assigned_admin_name = CASE WHEN $3 = 'admin' AND assigned_admin_name = '' THEN $5 ELSE assigned_admin_name END,
           unread_for_admin = CASE WHEN $3 = 'user' THEN unread_for_admin + 1 ELSE 0 END,
           unread_for_user = CASE WHEN $3 = 'admin' THEN unread_for_user + 1 ELSE 0 END,
           user_presence = CASE WHEN $3 = 'user' THEN 'online' ELSE user_presence END,
           admin_presence = CASE WHEN $3 = 'admin' THEN 'online' ELSE admin_presence END,
           last_message = $6,
           last_sender_role = $3,
           last_message_at = $7,
           ended_at = CASE WHEN $2 = 'closed' THEN ended_at ELSE NULL END,
           updated_at = $7
       WHERE id = $1
       RETURNING *`,
      [String(input.sessionId), nextStatus, String(input.senderRole), String(input.senderId), String(input.senderName), preview, nowIso]
    );
    return {
      session: mapLiveChatSessionRow(updSess.rows[0]),
      message: mapLiveChatMessageRow(msgRes.rows[0]),
    };
  });
}

export async function pgUpdateLiveChatSession(input: {
  sessionId: string;
  status?: 'waiting' | 'active' | 'closed';
  assignedAdminId?: string;
  assignedAdminName?: string;
  userPresence?: 'online' | 'offline' | 'away';
  adminPresence?: 'online' | 'offline' | 'away';
  markReadBy?: 'admin' | 'user';
}): Promise<any | null> {
  return withTransaction(async (client) => {
    const res = await client.query(`SELECT * FROM live_chat_sessions WHERE id = $1 FOR UPDATE`, [String(input.sessionId)]);
    if (res.rows.length === 0) return null;
    const cur = res.rows[0];
    const nextStatus = input.status || String(cur.status || 'waiting');
    const endedAt =
      nextStatus === 'closed' ? (cur.ended_at ? new Date(cur.ended_at).toISOString() : new Date().toISOString()) : null;

    if (input.markReadBy === 'admin') {
      await client.query(`UPDATE live_chat_messages SET read_by_admin = true WHERE session_id = $1`, [String(input.sessionId)]);
    } else if (input.markReadBy === 'user') {
      await client.query(`UPDATE live_chat_messages SET read_by_user = true WHERE session_id = $1`, [String(input.sessionId)]);
    }

    const upd = await client.query(
      `UPDATE live_chat_sessions
       SET status = $2,
           assigned_admin_id = COALESCE(NULLIF($3, ''), assigned_admin_id),
           assigned_admin_name = COALESCE(NULLIF($4, ''), assigned_admin_name),
           user_presence = COALESCE(NULLIF($5, ''), user_presence),
           admin_presence = COALESCE(NULLIF($6, ''), admin_presence),
           unread_for_admin = CASE WHEN $7 = 'admin' THEN 0 ELSE unread_for_admin END,
           unread_for_user = CASE WHEN $7 = 'user' THEN 0 ELSE unread_for_user END,
           ended_at = $8,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        String(input.sessionId),
        nextStatus,
        String(input.assignedAdminId || ''),
        String(input.assignedAdminName || ''),
        String(input.userPresence || ''),
        String(input.adminPresence || ''),
        String(input.markReadBy || ''),
        endedAt,
      ]
    );
    return mapLiveChatSessionRow(upd.rows[0]);
  });
}

// ============================================================
// 11-Category Admin Settings Extension Helpers (Cat 1, 2, 4, 11)
// ============================================================

function mapSeoRedirectRow(row: QueryResultRow) {
  return {
    id: String(row.id),
    sourcePath: String(row.source_path || '/'),
    targetUrl: String(row.target_url || '/'),
    statusCode: ([301, 302, 307, 308].includes(Number(row.status_code)) ? Number(row.status_code) : 301) as 301 | 302 | 307 | 308,
    isActive: Boolean(row.is_active),
    preserveQuery: Boolean(row.preserve_query),
    notes: String(row.notes || ''),
    hitCount: toInt(row.hit_count, 0),
    lastHitAt: row.last_hit_at ? new Date(row.last_hit_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function pgListSeoRedirects(): Promise<ReturnType<typeof mapSeoRedirectRow>[]> {
  if (!hasDatabaseUrl()) return [];
  const res = await query(`SELECT * FROM seo_redirects ORDER BY updated_at DESC, created_at DESC LIMIT 500`);
  return res.rows.map(mapSeoRedirectRow);
}

export async function pgFindActiveSeoRedirectByPath(sourcePath: string): Promise<ReturnType<typeof mapSeoRedirectRow> | null> {
  if (!hasDatabaseUrl() || !sourcePath) return null;
  const res = await query(
    `SELECT * FROM seo_redirects WHERE LOWER(source_path) = LOWER($1) AND is_active = true LIMIT 1`,
    [sourcePath]
  );
  return res.rows.length > 0 ? mapSeoRedirectRow(res.rows[0]) : null;
}

export async function pgUpsertSeoRedirect(input: {
  id?: string;
  sourcePath: string;
  targetUrl: string;
  statusCode: number;
  isActive: boolean;
  preserveQuery: boolean;
  notes?: string;
}): Promise<ReturnType<typeof mapSeoRedirectRow>> {
  const id = input.id && input.id.trim() ? input.id.trim() : genId('redir');
  const code = [301, 302, 307, 308].includes(Number(input.statusCode)) ? Number(input.statusCode) : 301;
  const res = await query(
    `INSERT INTO seo_redirects (id, source_path, target_url, status_code, is_active, preserve_query, notes, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
     ON CONFLICT (id) DO UPDATE SET
       source_path = EXCLUDED.source_path,
       target_url = EXCLUDED.target_url,
       status_code = EXCLUDED.status_code,
       is_active = EXCLUDED.is_active,
       preserve_query = EXCLUDED.preserve_query,
       notes = EXCLUDED.notes,
       updated_at = NOW()
     RETURNING *`,
    [id, input.sourcePath, input.targetUrl, code, Boolean(input.isActive), Boolean(input.preserveQuery), String(input.notes || '').slice(0, 300)]
  );
  return mapSeoRedirectRow(res.rows[0]);
}

export async function pgDeleteSeoRedirect(id: string): Promise<boolean> {
  if (!hasDatabaseUrl() || !id) return false;
  const res = await query(`DELETE FROM seo_redirects WHERE id = $1`, [String(id)]);
  return (res.rowCount || 0) > 0;
}

export async function pgRecordSeoRedirectHit(id: string): Promise<void> {
  if (!hasDatabaseUrl() || !id) return;
  await query(
    `UPDATE seo_redirects SET hit_count = hit_count + 1, last_hit_at = NOW() WHERE id = $1`,
    [String(id)]
  ).catch(() => {});
}

export async function pgInsertAuthSecurityLog(input: {
  userId?: string;
  username?: string;
  email?: string;
  role?: string;
  eventType: string;
  method?: string;
  status?: string;
  ipMasked?: string;
  deviceInfo?: string;
  details?: string;
}): Promise<void> {
  if (!hasDatabaseUrl()) return;
  const id = genId('authlog');
  await query(
    `INSERT INTO auth_security_logs (id, user_id, username, email, role, event_type, method, status, ip_masked, device_info, details, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW())`,
    [
      id,
      String(input.userId || '').slice(0, 128),
      String(input.username || '').slice(0, 128),
      String(input.email || '').slice(0, 200),
      String(input.role || '').slice(0, 48),
      String(input.eventType || 'auth_event').slice(0, 80),
      String(input.method || '').slice(0, 48),
      String(input.status || 'success').slice(0, 32),
      String(input.ipMasked || '').slice(0, 80),
      String(input.deviceInfo || '').slice(0, 180),
      String(input.details || '').slice(0, 500),
    ]
  ).catch((err) => {
    console.warn('[auth_security_logs] insert skipped:', err?.message || err);
  });
}

export async function pgListAuthSecurityLogs(limit = 120): Promise<any[]> {
  if (!hasDatabaseUrl()) return [];
  const safeLimit = Math.max(10, Math.min(300, Number(limit) || 120));
  const res = await query(
    `SELECT * FROM auth_security_logs ORDER BY created_at DESC LIMIT $1`,
    [safeLimit]
  );
  return res.rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id || ''),
    username: String(r.username || ''),
    email: String(r.email || ''),
    role: String(r.role || ''),
    eventType: String(r.event_type || ''),
    method: String(r.method || ''),
    status: String(r.status || ''),
    ipMasked: String(r.ip_masked || ''),
    deviceInfo: String(r.device_info || ''),
    details: String(r.details || ''),
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
  }));
}

export async function pgUpsertPaymentWebhookLog(input: {
  id?: string;
  provider: string;
  orderId?: string;
  transactionId?: string;
  eventType?: string;
  httpStatus?: number;
  signatureValid?: boolean;
  processStatus?: string;
  errorMessage?: string;
  payloadSummary?: Record<string, any>;
  incrementRetry?: boolean;
}): Promise<any> {
  if (!hasDatabaseUrl()) return null;
  const id = input.id && input.id.trim() ? input.id.trim() : genId('pwh');
  const safeSummary = input.payloadSummary && typeof input.payloadSummary === 'object' ? input.payloadSummary : {};
  const res = await query(
    `INSERT INTO payment_webhook_logs (
      id, provider, order_id, transaction_id, event_type, http_status, signature_valid,
      process_status, error_message, payload_summary, retry_count, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,0,NOW(),NOW())
    ON CONFLICT (id) DO UPDATE SET
      http_status = EXCLUDED.http_status,
      signature_valid = EXCLUDED.signature_valid,
      process_status = EXCLUDED.process_status,
      error_message = EXCLUDED.error_message,
      retry_count = CASE WHEN $11 THEN payment_webhook_logs.retry_count + 1 ELSE payment_webhook_logs.retry_count END,
      updated_at = NOW()
    RETURNING *`,
    [
      id,
      String(input.provider || 'unknown').slice(0, 48),
      String(input.orderId || '').slice(0, 128),
      String(input.transactionId || '').slice(0, 128),
      String(input.eventType || '').slice(0, 80),
      Number.isFinite(Number(input.httpStatus)) ? Number(input.httpStatus) : 200,
      Boolean(input.signatureValid),
      String(input.processStatus || 'received').slice(0, 48),
      String(input.errorMessage || '').slice(0, 500),
      JSON.stringify(safeSummary),
      Boolean(input.incrementRetry),
    ]
  );
  const r = res.rows[0];
  return r
    ? {
        id: String(r.id),
        provider: String(r.provider),
        orderId: String(r.order_id || ''),
        transactionId: String(r.transaction_id || ''),
        eventType: String(r.event_type || ''),
        httpStatus: toInt(r.http_status, 200),
        signatureValid: Boolean(r.signature_valid),
        processStatus: String(r.process_status || ''),
        errorMessage: String(r.error_message || ''),
        payloadSummary: r.payload_summary || {},
        retryCount: toInt(r.retry_count, 0),
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
      }
    : null;
}

export async function pgListPaymentWebhookLogs(limit = 100): Promise<any[]> {
  if (!hasDatabaseUrl()) return [];
  const safeLimit = Math.max(10, Math.min(300, Number(limit) || 100));
  const res = await query(
    `SELECT * FROM payment_webhook_logs ORDER BY created_at DESC LIMIT $1`,
    [safeLimit]
  );
  return res.rows.map((r) => ({
    id: String(r.id),
    provider: String(r.provider),
    orderId: String(r.order_id || ''),
    transactionId: String(r.transaction_id || ''),
    eventType: String(r.event_type || ''),
    httpStatus: toInt(r.http_status, 200),
    signatureValid: Boolean(r.signature_valid),
    processStatus: String(r.process_status || ''),
    errorMessage: String(r.error_message || ''),
    payloadSummary: r.payload_summary || {},
    retryCount: toInt(r.retry_count, 0),
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  }));
}

export async function pgGetPaymentWebhookLogById(id: string): Promise<any | null> {
  if (!hasDatabaseUrl() || !id) return null;
  const res = await query(`SELECT * FROM payment_webhook_logs WHERE id = $1 LIMIT 1`, [String(id)]);
  if (res.rows.length === 0) return null;
  const r = res.rows[0];
  return {
    id: String(r.id),
    provider: String(r.provider),
    orderId: String(r.order_id || ''),
    transactionId: String(r.transaction_id || ''),
    eventType: String(r.event_type || ''),
    httpStatus: toInt(r.http_status, 200),
    signatureValid: Boolean(r.signature_valid),
    processStatus: String(r.process_status || ''),
    errorMessage: String(r.error_message || ''),
    payloadSummary: r.payload_summary || {},
    retryCount: toInt(r.retry_count, 0),
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function pgPurgeExpiredKycRecords(retentionDays: number): Promise<{
  purgedCount: number;
  removedImageFilenames: string[];
}> {
  if (!hasDatabaseUrl()) return { purgedCount: 0, removedImageFilenames: [] };
  const safeDays = Math.max(7, Math.min(3650, Number(retentionDays) || 90));
  return withTransaction(async (client) => {
    const expiredRes = await client.query<{
      id: string;
      ktp_image_url: string;
      selfie_image_url: string;
      extra_data: any;
    }>(
      `SELECT id, ktp_image_url, selfie_image_url, extra_data
       FROM identity_verifications
       WHERE status IN ('approved', 'rejected')
         AND COALESCE(updated_at, created_at) < NOW() - ($1::text || ' days')::interval
         AND (COALESCE(ktp_image_url, '') <> '' OR COALESCE(selfie_image_url, '') <> '')`,
      [String(safeDays)]
    );
    const filenames: string[] = [];
    const ids: string[] = [];
    for (const row of expiredRes.rows) {
      ids.push(String(row.id));
      for (const rawUrl of [row.ktp_image_url, row.selfie_image_url]) {
        const s = String(rawUrl || '');
        const match = s.match(/\/api\/kyc\/image\/([^?#\s]+)/i);
        if (match && match[1]) filenames.push(decodeURIComponent(match[1]));
      }
    }
    if (ids.length > 0) {
      await client.query(
        `UPDATE identity_verifications
         SET ktp_image_url = '',
             selfie_image_url = '',
             extra_data = COALESCE(extra_data, '{}'::jsonb) || jsonb_build_object('imagesPurgedAt', NOW()::text, 'retentionPurged', true),
             updated_at = NOW()
         WHERE id = ANY($1::text[])`,
        [ids]
      );
    }
    return {
      purgedCount: ids.length,
      removedImageFilenames: Array.from(new Set(filenames)),
    };
  });
}

// --- Publisher Events & Admin Notification Management Helpers ---

export async function pgListPublisherEvents(): Promise<Record<string, any>[]> {
  if (!hasDatabaseUrl()) return [];
  const res = await query(
    `SELECT * FROM publisher_events ORDER BY start_at DESC, created_at DESC LIMIT 300`
  );
  return res.rows.map(mapPublisherEventRow);
}

export async function pgGetPublisherEventById(id: string): Promise<Record<string, any> | null> {
  if (!hasDatabaseUrl() || !id) return null;
  const res = await query(`SELECT * FROM publisher_events WHERE id = $1 LIMIT 1`, [id]);
  if (res.rows.length === 0) return null;
  return mapPublisherEventRow(res.rows[0]);
}

export async function pgUpsertPublisherEvent(ev: Record<string, any>, runner?: SqlRunner): Promise<Record<string, any>> {
  const sqlRunner = runner || (hasDatabaseUrl() ? getPool() : null);
  const now = new Date().toISOString();
  const normalized = {
    id: String(ev.id),
    title: String(ev.title || '').trim(),
    description: String(ev.description || '').trim(),
    bannerUrl: String(ev.bannerUrl || '').trim(),
    eventType: String(ev.eventType || 'general'),
    rewardSummary: String(ev.rewardSummary || '').trim(),
    cpmBoosterValue: String(ev.cpmBoosterValue || '').trim(),
    cpmBoosterRules: String(ev.cpmBoosterRules || '').trim(),
    rankPrizes: Array.isArray(ev.rankPrizes) ? ev.rankPrizes : [],
    startAt: toTimestampOrNull(ev.startAt) || now,
    endAt: toTimestampOrNull(ev.endAt) || now,
    status: String(ev.status || 'draft'),
    targetType: String(ev.targetType || 'all'),
    targetUids: Array.isArray(ev.targetUids) ? ev.targetUids.map((u: any) => String(u).trim()).filter(Boolean) : [],
    terms: String(ev.terms || '').trim(),
    additionalInfo: String(ev.additionalInfo || '').trim(),
    notificationSent: Boolean(ev.notificationSent),
    notificationId: String(ev.notificationId || ''),
    notificationSentAt: toTimestampOrNull(ev.notificationSentAt),
    createdBy: String(ev.createdBy || 'admin'),
    createdAt: toTimestampOrNull(ev.createdAt) || now,
    updatedAt: toTimestampOrNull(ev.updatedAt) || now,
  };
  if (!sqlRunner) {
    return normalized;
  }
  const extra = extractExtra(ev, [
    'id', 'title', 'description', 'bannerUrl', 'eventType', 'rewardSummary',
    'cpmBoosterValue', 'cpmBoosterRules', 'rankPrizes', 'startAt', 'endAt',
    'status', 'targetType', 'targetUids', 'terms', 'additionalInfo',
    'notificationSent', 'notificationId', 'notificationSentAt', 'createdBy',
    'createdAt', 'updatedAt', 'effectiveStatus',
  ]);
  const res = await sqlRunner.query(
    `INSERT INTO publisher_events (
      id, title, description, banner_url, event_type, reward_summary,
      cpm_booster_value, cpm_booster_rules, rank_prizes, start_at, end_at,
      status, target_type, target_uids, terms, additional_info,
      notification_sent, notification_id, notification_sent_at, created_by,
      extra_data, created_at, updated_at
    ) VALUES (
      $1,$2,$3,$4,$5,$6,
      $7,$8,$9::jsonb,$10,$11,
      $12,$13,$14::jsonb,$15,$16,
      $17,$18,$19,$20,
      $21::jsonb,$22,$23
    )
    ON CONFLICT (id) DO UPDATE SET
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      banner_url = EXCLUDED.banner_url,
      event_type = EXCLUDED.event_type,
      reward_summary = EXCLUDED.reward_summary,
      cpm_booster_value = EXCLUDED.cpm_booster_value,
      cpm_booster_rules = EXCLUDED.cpm_booster_rules,
      rank_prizes = EXCLUDED.rank_prizes,
      start_at = EXCLUDED.start_at,
      end_at = EXCLUDED.end_at,
      status = EXCLUDED.status,
      target_type = EXCLUDED.target_type,
      target_uids = EXCLUDED.target_uids,
      terms = EXCLUDED.terms,
      additional_info = EXCLUDED.additional_info,
      notification_sent = EXCLUDED.notification_sent,
      notification_id = EXCLUDED.notification_id,
      notification_sent_at = COALESCE(EXCLUDED.notification_sent_at, publisher_events.notification_sent_at),
      extra_data = COALESCE(publisher_events.extra_data, '{}'::jsonb) || EXCLUDED.extra_data,
      updated_at = EXCLUDED.updated_at
    RETURNING *`,
    [
      normalized.id,
      normalized.title,
      normalized.description,
      normalized.bannerUrl,
      normalized.eventType,
      normalized.rewardSummary,
      normalized.cpmBoosterValue,
      normalized.cpmBoosterRules,
      JSON.stringify(normalized.rankPrizes),
      normalized.startAt,
      normalized.endAt,
      normalized.status,
      normalized.targetType,
      JSON.stringify(normalized.targetUids),
      normalized.terms,
      normalized.additionalInfo,
      normalized.notificationSent,
      normalized.notificationId,
      normalized.notificationSentAt,
      normalized.createdBy,
      JSON.stringify(extra),
      normalized.createdAt,
      normalized.updatedAt,
    ]
  );
  return res.rows.length > 0 ? mapPublisherEventRow(res.rows[0]) : normalized;
}

export async function pgDeletePublisherEvent(id: string): Promise<boolean> {
  if (!hasDatabaseUrl() || !id) return false;
  const res = await query(`DELETE FROM publisher_events WHERE id = $1`, [id]);
  return Number(res.rowCount || 0) > 0;
}

export async function pgListAdminNotifications(limit = 250): Promise<Record<string, any>[]> {
  if (!hasDatabaseUrl()) return [];
  const safeLimit = Math.max(10, Math.min(500, Number(limit) || 250));
  const res = await query(
    `SELECT * FROM notifications ORDER BY created_at DESC LIMIT $1`,
    [safeLimit]
  );
  return res.rows.map(mapNotificationRow);
}

export async function pgGetNotificationReadCounts(notificationIds: string[]): Promise<Record<string, number>> {
  if (!hasDatabaseUrl() || notificationIds.length === 0) return {};
  const res = await query<{ notification_id: string; cnt: string }>(
    `SELECT notification_id, COUNT(DISTINCT user_id)::text AS cnt
     FROM notification_reads
     WHERE notification_id = ANY($1::text[])
     GROUP BY notification_id`,
    [notificationIds]
  );
  const out: Record<string, number> = {};
  for (const row of res.rows) {
    out[String(row.notification_id)] = Number(row.cnt || 0);
  }
  return out;
}

export async function pgDeleteNotification(id: string): Promise<boolean> {
  if (!hasDatabaseUrl() || !id) return false;
  return withTransaction(async (client) => {
    await client.query(`DELETE FROM notification_reads WHERE notification_id = $1`, [id]);
    const res = await client.query(`DELETE FROM notifications WHERE id = $1`, [id]);
    return Number(res.rowCount || 0) > 0;
  });
}

export interface AdvertiserVideoAssetRecord {
  id: string;
  advertiserUid: string;
  campaignId: string;
  blobUrl: string;
  pathname: string;
  originalFilename: string;
  contentType: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  aspectRatio: string;
  thumbnailUrl: string;
  assetKind: 'video' | 'image' | 'thumbnail';
  uploadStatus: string;
  processingStatus: string;
  blobDeleteStatus: string;
  blobDeleteError: string;
  storageProvider: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export function mapAdvertiserVideoAssetRow(row: any): AdvertiserVideoAssetRecord {
  const extra = row?.extra_data && typeof row.extra_data === 'object' ? row.extra_data : {};
  const rawKind = String(row.asset_kind || extra.assetKind || (String(row.content_type || '').startsWith('image/') ? 'image' : 'video'));
  const assetKind: 'video' | 'image' | 'thumbnail' =
    rawKind === 'thumbnail' ? 'thumbnail' : rawKind === 'image' ? 'image' : 'video';
  return {
    id: String(row.id || ''),
    advertiserUid: String(row.advertiser_uid || ''),
    campaignId: String(row.campaign_id || ''),
    blobUrl: String(row.blob_url || ''),
    pathname: String(row.pathname || ''),
    originalFilename: String(row.original_filename || ''),
    contentType: String(row.content_type || 'video/mp4'),
    sizeBytes: Number(row.size_bytes || 0),
    durationSec: Number(row.duration_sec ?? extra.durationSec ?? 0),
    width: Number(row.width ?? extra.width ?? 0),
    height: Number(row.height ?? extra.height ?? 0),
    aspectRatio: String(row.aspect_ratio || extra.aspectRatio || ''),
    thumbnailUrl: String(row.thumbnail_url || extra.thumbnailUrl || ''),
    assetKind,
    uploadStatus: String(row.upload_status || extra.uploadStatus || 'completed'),
    processingStatus: String(row.processing_status || extra.processingStatus || 'ready'),
    blobDeleteStatus: String(row.blob_delete_status || extra.blobDeleteStatus || 'active'),
    blobDeleteError: String(row.blob_delete_error || extra.blobDeleteError || ''),
    storageProvider: String(row.storage_provider || 'vercel_blob'),
    status: String(row.status || 'ready'),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function pgUpsertAdvertiserVideoAsset(input: {
  id?: string;
  advertiserUid: string;
  campaignId?: string;
  blobUrl: string;
  pathname?: string;
  originalFilename?: string;
  contentType?: string;
  sizeBytes?: number;
  durationSec?: number;
  width?: number;
  height?: number;
  aspectRatio?: string;
  thumbnailUrl?: string;
  assetKind?: 'video' | 'image' | 'thumbnail';
  uploadStatus?: string;
  processingStatus?: string;
  storageProvider?: string;
  status?: string;
  extraData?: Record<string, any>;
}): Promise<AdvertiserVideoAssetRecord | null> {
  if (!hasDatabaseUrl()) return null;
  const uid = String(input.advertiserUid || '').trim();
  const blobUrl = String(input.blobUrl || '').trim();
  if (!uid || !blobUrl) return null;
  const id =
    String(input.id || '').trim() ||
    `vid_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const now = new Date().toISOString();
  const res = await query(
    `INSERT INTO advertiser_video_assets (
      id, advertiser_uid, campaign_id, blob_url, pathname,
      original_filename, content_type, size_bytes,
      duration_sec, width, height, aspect_ratio, thumbnail_url,
      asset_kind, upload_status, processing_status,
      storage_provider, status, extra_data, created_at, updated_at
    ) VALUES (
      $1,$2,$3,$4,$5,
      $6,$7,$8,
      $9,$10,$11,$12,$13,
      $14,$15,$16,
      $17,$18,$19::jsonb,$20,$21
    )
    ON CONFLICT (blob_url) DO UPDATE SET
      campaign_id = CASE
        WHEN EXCLUDED.campaign_id <> '' THEN EXCLUDED.campaign_id
        ELSE advertiser_video_assets.campaign_id
      END,
      pathname = CASE
        WHEN EXCLUDED.pathname <> '' THEN EXCLUDED.pathname
        ELSE advertiser_video_assets.pathname
      END,
      original_filename = CASE
        WHEN EXCLUDED.original_filename <> '' THEN EXCLUDED.original_filename
        ELSE advertiser_video_assets.original_filename
      END,
      content_type = CASE
        WHEN EXCLUDED.content_type <> '' THEN EXCLUDED.content_type
        ELSE advertiser_video_assets.content_type
      END,
      size_bytes = CASE
        WHEN EXCLUDED.size_bytes > 0 THEN EXCLUDED.size_bytes
        ELSE advertiser_video_assets.size_bytes
      END,
      duration_sec = CASE
        WHEN EXCLUDED.duration_sec > 0 THEN EXCLUDED.duration_sec
        ELSE advertiser_video_assets.duration_sec
      END,
      width = CASE
        WHEN EXCLUDED.width > 0 THEN EXCLUDED.width
        ELSE advertiser_video_assets.width
      END,
      height = CASE
        WHEN EXCLUDED.height > 0 THEN EXCLUDED.height
        ELSE advertiser_video_assets.height
      END,
      aspect_ratio = CASE
        WHEN EXCLUDED.aspect_ratio <> '' THEN EXCLUDED.aspect_ratio
        ELSE advertiser_video_assets.aspect_ratio
      END,
      thumbnail_url = CASE
        WHEN EXCLUDED.thumbnail_url <> '' THEN EXCLUDED.thumbnail_url
        ELSE advertiser_video_assets.thumbnail_url
      END,
      asset_kind = COALESCE(NULLIF(EXCLUDED.asset_kind, ''), advertiser_video_assets.asset_kind),
      upload_status = COALESCE(NULLIF(EXCLUDED.upload_status, ''), advertiser_video_assets.upload_status),
      processing_status = COALESCE(NULLIF(EXCLUDED.processing_status, ''), advertiser_video_assets.processing_status),
      storage_provider = COALESCE(NULLIF(EXCLUDED.storage_provider, ''), advertiser_video_assets.storage_provider),
      status = EXCLUDED.status,
      extra_data = COALESCE(advertiser_video_assets.extra_data, '{}'::jsonb) || EXCLUDED.extra_data,
      updated_at = EXCLUDED.updated_at
    RETURNING *`,
    [
      id,
      uid,
      String(input.campaignId || '').trim(),
      blobUrl,
      String(input.pathname || '').trim(),
      String(input.originalFilename || '').trim(),
      String(input.contentType || 'video/mp4').trim() || 'video/mp4',
      Math.max(0, Math.round(Number(input.sizeBytes || 0) || 0)),
      Math.max(0, Number(input.durationSec || 0) || 0),
      Math.max(0, Math.round(Number(input.width || 0) || 0)),
      Math.max(0, Math.round(Number(input.height || 0) || 0)),
      String(input.aspectRatio || '').trim(),
      String(input.thumbnailUrl || '').trim(),
      input.assetKind || (String(input.contentType || '').startsWith('image/') ? 'image' : 'video'),
      String(input.uploadStatus || 'completed').trim(),
      String(input.processingStatus || 'ready').trim(),
      String(input.storageProvider || 'vercel_blob').trim() || 'vercel_blob',
      String(input.status || 'ready').trim() || 'ready',
      JSON.stringify(input.extraData || {}),
      now,
      now,
    ]
  );
  return res.rows.length > 0 ? mapAdvertiserVideoAssetRow(res.rows[0]) : null;
}

export async function pgGetAdvertiserVideoAssetById(
  advertiserUid: string,
  assetId: string
): Promise<AdvertiserVideoAssetRecord | null> {
  if (!hasDatabaseUrl() || !advertiserUid || !assetId) return null;
  const res = await query(
    `SELECT * FROM advertiser_video_assets
     WHERE id = $1 AND advertiser_uid = $2
     LIMIT 1`,
    [String(assetId).trim(), String(advertiserUid).trim()]
  );
  return res.rows.length > 0 ? mapAdvertiserVideoAssetRow(res.rows[0]) : null;
}

export async function pgUpdateAdvertiserVideoAssetMeta(
  advertiserUid: string,
  assetId: string,
  patch: {
    originalFilename?: string;
    campaignId?: string;
    thumbnailUrl?: string;
    durationSec?: number;
    width?: number;
    height?: number;
    aspectRatio?: string;
    processingStatus?: string;
  }
): Promise<AdvertiserVideoAssetRecord | null> {
  if (!hasDatabaseUrl() || !advertiserUid || !assetId) return null;
  const fields: string[] = ['updated_at = NOW()'];
  const values: any[] = [String(assetId).trim(), String(advertiserUid).trim()];
  let idx = 3;
  if (patch.originalFilename !== undefined) {
    fields.push(`original_filename = $${idx++}`);
    values.push(String(patch.originalFilename).trim().slice(0, 240));
  }
  if (patch.campaignId !== undefined) {
    fields.push(`campaign_id = $${idx++}`);
    values.push(String(patch.campaignId).trim());
  }
  if (patch.thumbnailUrl !== undefined) {
    fields.push(`thumbnail_url = $${idx++}`);
    values.push(String(patch.thumbnailUrl).trim());
  }
  if (patch.durationSec !== undefined) {
    fields.push(`duration_sec = $${idx++}`);
    values.push(Math.max(0, Number(patch.durationSec) || 0));
  }
  if (patch.width !== undefined) {
    fields.push(`width = $${idx++}`);
    values.push(Math.max(0, Math.round(Number(patch.width) || 0)));
  }
  if (patch.height !== undefined) {
    fields.push(`height = $${idx++}`);
    values.push(Math.max(0, Math.round(Number(patch.height) || 0)));
  }
  if (patch.aspectRatio !== undefined) {
    fields.push(`aspect_ratio = $${idx++}`);
    values.push(String(patch.aspectRatio).trim().slice(0, 24));
  }
  if (patch.processingStatus !== undefined) {
    fields.push(`processing_status = $${idx++}`);
    values.push(String(patch.processingStatus).trim().slice(0, 40));
  }
  const res = await query(
    `UPDATE advertiser_video_assets
     SET ${fields.join(', ')}
     WHERE id = $1 AND advertiser_uid = $2
     RETURNING *`,
    values
  );
  return res.rows.length > 0 ? mapAdvertiserVideoAssetRow(res.rows[0]) : null;
}

export async function pgMarkAdvertiserVideoAssetDeleteState(
  advertiserUid: string,
  assetId: string,
  state: 'deleted' | 'delete_failed' | 'delete_in_progress' | 'active',
  errorMessage = ''
): Promise<void> {
  if (!hasDatabaseUrl() || !advertiserUid || !assetId) return;
  await query(
    `UPDATE advertiser_video_assets
     SET status = CASE WHEN $3 = 'deleted' THEN 'deleted' ELSE status END,
         blob_delete_status = $3,
         blob_delete_error = $4,
         updated_at = NOW()
     WHERE id = $1 AND advertiser_uid = $2`,
    [String(assetId).trim(), String(advertiserUid).trim(), state, String(errorMessage || '').slice(0, 500)]
  );
}

export type AcquireMediaDeleteLockResult =
  | { ok: true; asset: AdvertiserVideoAssetRecord }
  | { ok: false; status: 404 | 409; code: 'NOT_FOUND' | 'ALREADY_DELETED' | 'DELETE_IN_PROGRESS' | 'IN_USE'; error: string; linkedCampaigns?: { id: string; name: string; status: string }[] };

export async function pgAcquireAdvertiserMediaDeleteLock(
  advertiserUid: string,
  assetId: string
): Promise<AcquireMediaDeleteLockResult> {
  const uid = String(advertiserUid || '').trim();
  const cleanId = String(assetId || '').trim();
  if (!hasDatabaseUrl() || !uid || !cleanId) {
    return {
      ok: false,
      status: 404,
      code: 'NOT_FOUND',
      error: 'Media tidak ditemukan atau bukan milik akun Anda.',
    };
  }
  return withTransaction(async (client) => {
    const assetRes = await client.query(
      `SELECT * FROM advertiser_video_assets
       WHERE id = $1 AND advertiser_uid = $2
       FOR UPDATE`,
      [cleanId, uid]
    );
    if (assetRes.rows.length === 0) {
      return {
        ok: false,
        status: 404,
        code: 'NOT_FOUND',
        error: 'Media tidak ditemukan atau bukan milik akun Anda.',
      };
    }
    const asset = mapAdvertiserVideoAssetRow(assetRes.rows[0]);
    if (asset.status === 'deleted' || asset.blobDeleteStatus === 'deleted') {
      return {
        ok: false,
        status: 404,
        code: 'ALREADY_DELETED',
        error: 'Media sudah dihapus sebelumnya.',
      };
    }
    if (asset.blobDeleteStatus === 'delete_in_progress') {
      return {
        ok: false,
        status: 409,
        code: 'DELETE_IN_PROGRESS',
        error: 'Penghapusan media sedang diproses oleh permintaan lain. Mohon tunggu sebentar.',
      };
    }
    const refRes = await client.query(
      `SELECT id, name, status FROM ad_campaigns
       WHERE advertiser_id = $1
         AND (video_url = $2 OR image_url = $2)
         AND LOWER(COALESCE(status, 'draft')) IN ('active', 'pending', 'pending_review')
       LIMIT 5
       FOR SHARE`,
      [uid, asset.blobUrl]
    );
    if (refRes.rows.length > 0) {
      const linkedCampaigns = refRes.rows.map((r: any) => ({
        id: String(r.id || ''),
        name: String(r.name || r.id || ''),
        status: String(r.status || 'active'),
      }));
      return {
        ok: false,
        status: 409,
        code: 'IN_USE',
        error: `Media masih digunakan oleh campaign aktif/pending (${linkedCampaigns.map((c) => c.name).join(', ')}). Ganti media pada campaign terlebih dahulu sebelum menghapus.`,
        linkedCampaigns,
      };
    }
    await client.query(
      `UPDATE advertiser_video_assets
       SET blob_delete_status = 'delete_in_progress',
           blob_delete_error = '',
           updated_at = NOW()
       WHERE id = $1 AND advertiser_uid = $2`,
      [cleanId, uid]
    );
    return {
      ok: true,
      asset: {
        ...asset,
        blobDeleteStatus: 'delete_in_progress',
        blobDeleteError: '',
      },
    };
  });
}

export interface AdvertiserAudiencePresetRecord {
  id: string;
  advertiserUid: string;
  name: string;
  countries: string[];
  regions: string[];
  devices: string[];
  operatingSystems: string[];
  browsers: string[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

function mapAudiencePresetRow(row: any): AdvertiserAudiencePresetRecord {
  const arr = (v: any): string[] =>
    Array.isArray(v) ? v.map((x) => String(x || '').trim()).filter(Boolean) : [];
  return {
    id: String(row.id || ''),
    advertiserUid: String(row.advertiser_uid || ''),
    name: String(row.name || ''),
    countries: arr(row.countries),
    regions: arr(row.regions),
    devices: arr(row.devices),
    operatingSystems: arr(row.operating_systems),
    browsers: arr(row.browsers),
    notes: String(row.notes || ''),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function pgListAdvertiserAudiencePresets(advertiserUid: string): Promise<AdvertiserAudiencePresetRecord[]> {
  if (!hasDatabaseUrl() || !advertiserUid) return [];
  const res = await query(
    `SELECT * FROM advertiser_audience_presets
     WHERE advertiser_uid = $1
     ORDER BY updated_at DESC
     LIMIT 100`,
    [String(advertiserUid).trim()]
  );
  return res.rows.map(mapAudiencePresetRow);
}

export async function pgUpsertAdvertiserAudiencePreset(input: {
  id?: string;
  advertiserUid: string;
  name: string;
  countries?: string[];
  regions?: string[];
  devices?: string[];
  operatingSystems?: string[];
  browsers?: string[];
  notes?: string;
}): Promise<AdvertiserAudiencePresetRecord | null> {
  if (!hasDatabaseUrl() || !input.advertiserUid || !input.name) return null;
  const id =
    String(input.id || '').trim() ||
    `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const sanitizeList = (v?: string[]) =>
    JSON.stringify(
      Array.from(
        new Set(
          (Array.isArray(v) ? v : []).map((x) => String(x || '').trim().slice(0, 64)).filter(Boolean)
        )
      ).slice(0, 60)
    );
  const res = await query(
    `INSERT INTO advertiser_audience_presets (
      id, advertiser_uid, name, countries, regions, devices, operating_systems, browsers, notes, created_at, updated_at
    ) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb,$8::jsonb,$9,NOW(),NOW())
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      countries = EXCLUDED.countries,
      regions = EXCLUDED.regions,
      devices = EXCLUDED.devices,
      operating_systems = EXCLUDED.operating_systems,
      browsers = EXCLUDED.browsers,
      notes = EXCLUDED.notes,
      updated_at = NOW()
    WHERE advertiser_audience_presets.advertiser_uid = EXCLUDED.advertiser_uid
    RETURNING *`,
    [
      id,
      String(input.advertiserUid).trim(),
      String(input.name).trim().slice(0, 120),
      sanitizeList(input.countries),
      sanitizeList(input.regions),
      sanitizeList(input.devices),
      sanitizeList(input.operatingSystems),
      sanitizeList(input.browsers),
      String(input.notes || '').trim().slice(0, 400),
    ]
  );
  return res.rows.length > 0 ? mapAudiencePresetRow(res.rows[0]) : null;
}

export async function pgDeleteAdvertiserAudiencePreset(advertiserUid: string, presetId: string): Promise<boolean> {
  if (!hasDatabaseUrl() || !advertiserUid || !presetId) return false;
  const res = await query(
    `DELETE FROM advertiser_audience_presets WHERE id = $1 AND advertiser_uid = $2`,
    [String(presetId).trim(), String(advertiserUid).trim()]
  );
  return Number(res.rowCount || 0) > 0;
}

export async function pgListAdvertiserVideoAssets(advertiserUid: string, limit = 30): Promise<AdvertiserVideoAssetRecord[]> {
  if (!hasDatabaseUrl() || !advertiserUid) return [];
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 30));
  const res = await query(
    `SELECT * FROM advertiser_video_assets
     WHERE advertiser_uid = $1 AND COALESCE(status, 'ready') <> 'deleted'
     ORDER BY created_at DESC
     LIMIT $2`,
    [String(advertiserUid).trim(), safeLimit]
  );
  return res.rows.map(mapAdvertiserVideoAssetRow);
}

export async function pgLinkAdvertiserVideoAssetToCampaign(
  advertiserUid: string,
  blobUrl: string,
  campaignId: string
): Promise<void> {
  if (!hasDatabaseUrl() || !advertiserUid || !blobUrl || !campaignId) return;
  await query(
    `UPDATE advertiser_video_assets
     SET campaign_id = $3, updated_at = NOW()
     WHERE advertiser_uid = $1 AND blob_url = $2`,
    [String(advertiserUid).trim(), String(blobUrl).trim(), String(campaignId).trim()]
  );
}

export async function pgDeleteAdvertiserVideoAssetByUrl(advertiserUid: string, blobUrl: string): Promise<boolean> {
  if (!hasDatabaseUrl() || !advertiserUid || !blobUrl) return false;
  const res = await query(
    `DELETE FROM advertiser_video_assets
     WHERE advertiser_uid = $1 AND blob_url = $2`,
    [String(advertiserUid).trim(), String(blobUrl).trim()]
  );
  return Number(res.rowCount || 0) > 0;
}

export async function pgCountCampaignsUsingVideoUrl(
  advertiserUid: string,
  videoUrl: string,
  excludeCampaignId?: string
): Promise<number> {
  if (!hasDatabaseUrl() || !videoUrl) return 0;
  const cleanUrl = String(videoUrl).trim();
  if (!cleanUrl) return 0;
  const res = await query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt
     FROM ad_campaigns
     WHERE advertiser_id = $1
       AND video_url = $2
       AND ($3 = '' OR id <> $3)`,
    [String(advertiserUid).trim(), cleanUrl, String(excludeCampaignId || '').trim()]
  );
  return Number(res.rows[0]?.cnt || 0);
}

// --- Anti-Fraud & Revenue Validation Escrow SQL Helpers ---
export async function txResolveRevenueValidation(params: {
  revenueId: string;
  action: 'release' | 'reject' | 'mark_under_review' | 'reverse';
  actorId: string;
  actorRole: string;
  reason: string;
}): Promise<{
  revenueValidation: Record<string, any>;
  pubUser?: Record<string, any>;
  advUser?: Record<string, any>;
  ledgerEntries: Record<string, any>[];
}> {
  return runWithSchemaAutoHeal('txResolveRevenueValidation', () =>
    withTransaction(async (client) => {
    const now = new Date().toISOString();
    const rRes = await client.query('SELECT * FROM revenue_validations WHERE id = $1 FOR UPDATE', [params.revenueId]);
    if (rRes.rows.length === 0) {
      throw new Error('Data validasi revenue tidak ditemukan.');
    }
    const row = rRes.rows[0];
    const prevStatus = String(row.status || 'pending_validation');
    const pubUid = String(row.publisher_id || '');
    const advUid = String(row.advertiser_id || '');
    const cmpId = String(row.campaign_id || '');
    const unitId = String(row.ad_unit_id || '');
    const pubAmt = roundMoney(toNum(row.publisher_amount_usd, 0));
    const advGross = roundMoney(toNum(row.gross_advertiser_usd, 0));
    const platFee = roundMoney(toNum(row.platform_fee_usd, 0));
    const ledgerEntries: Record<string, any>[] = [];
    let pubUser: Record<string, any> | undefined;
    let advUser: Record<string, any> | undefined;

    if (params.action === 'mark_under_review') {
      const upd = await client.query(
        `UPDATE revenue_validations SET status = 'under_review', review_note = $2, reviewed_by = $3, updated_at = $4 WHERE id = $1 RETURNING *`,
        [params.revenueId, params.reason, params.actorId, now]
      );
      await client.query(
        `INSERT INTO fraud_audit_logs (id, actor_id, actor_role, action, target_type, target_id, publisher_id, advertiser_id, campaign_id, reason, amount_usd, created_at)
         VALUES ($1,$2,$3,'REVENUE_UNDER_REVIEW','revenue_validation',$4,$5,$6,$7,$8,$9,$10)`,
        [genId('faud'), params.actorId, params.actorRole, params.revenueId, pubUid, advUid, cmpId, params.reason, pubAmt, now]
      );
      return { revenueValidation: upd.rows[0], ledgerEntries };
    }

    if (params.action === 'release') {
      if (prevStatus === 'validated') {
        throw new Error('Pendapatan ini sudah berstatus Validated.');
      }
      if (prevStatus === 'rejected' || prevStatus === 'reversed') {
        throw new Error(`Pendapatan berstatus final (${prevStatus}) tidak dapat dirilis ulang.`);
      }
      const uidsToLock = Array.from(new Set([pubUid, advUid].filter(Boolean))).sort();
      const locked = new Map<string, Record<string, any>>();
      for (const uid of uidsToLock) {
        const u = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [uid]);
        if (u.rows.length > 0) locked.set(uid, mapUserRow(u.rows[0]));
      }
      if (advUid && advGross > 0 && locked.has(advUid)) {
        const a = locked.get(advUid)!;
        const availAdv = roundMoney(toNum(a.promoCreditBalance, 0) + toNum(a.advertiserBalance, 0));
        if (availAdv + 1e-9 >= advGross) {
          let rem = advGross;
          let nextPromo = toNum(a.promoCreditBalance, 0);
          if (nextPromo > 0) {
            const used = Math.min(nextPromo, rem);
            nextPromo = roundMoney(nextPromo - used);
            rem = roundMoney(rem - used);
          }
          const nextAdvBal = roundMoney(Math.max(0, toNum(a.advertiserBalance, 0) - rem));
          const aUpd = await client.query(
            `UPDATE users SET advertiser_balance = $2, promo_credit_balance = $3, updated_at = $4 WHERE uid = $1 RETURNING *`,
            [advUid, nextAdvBal, nextPromo, now]
          );
          advUser = mapUserRow(aUpd.rows[0]);
          ledgerEntries.push(
            await pgInsertLedger(
              {
                id: genId('tx'),
                userId: advUid,
                roleContext: 'advertiser',
                type: 'ad_spend',
                amountUsd: -advGross,
                platformFeeUsd: platFee,
                balanceAfterUsd: advUser.advertiserBalance,
                referenceId: cmpId || params.revenueId,
                description: `Tagihan iklan tervalidasi Admin (${params.reason})`,
                status: 'completed',
                createdAt: now,
              },
              client
            )
          );
        }
      }
      if (pubUid && locked.has(pubUid)) {
        const p = locked.get(pubUid)!;
        const nextEscrow = roundMoney(Math.max(0, toNum(p.escrowBalance, 0) - pubAmt));
        const pUpd = await client.query(
          `UPDATE users SET
             escrow_balance = $2,
             available_balance = ROUND((available_balance + $3)::numeric, 6),
             total_earnings = ROUND((total_earnings + $3)::numeric, 6),
             updated_at = $4
           WHERE uid = $1 RETURNING *`,
          [pubUid, nextEscrow, pubAmt, now]
        );
        pubUser = mapUserRow(pUpd.rows[0]);
        if (pubAmt > 0) {
          ledgerEntries.push(
            await pgInsertLedger(
              {
                id: genId('tx'),
                userId: pubUid,
                roleContext: 'publisher',
                type: 'publisher_earning',
                amountUsd: pubAmt,
                platformFeeUsd: platFee,
                balanceAfterUsd: pubUser.availableBalance,
                referenceId: unitId || params.revenueId,
                description: `Pelepasan pendapatan escrow tervalidasi Admin (${params.reason})`,
                status: 'completed',
                createdAt: now,
              },
              client
            )
          );
        }
      }
      const upd = await client.query(
        `UPDATE revenue_validations SET status = 'validated', review_note = $2, reviewed_by = $3, released_at = $4, updated_at = $4 WHERE id = $1 RETURNING *`,
        [params.revenueId, params.reason, params.actorId, now]
      );
      await client.query(
        `INSERT INTO fraud_audit_logs (id, actor_id, actor_role, action, target_type, target_id, publisher_id, advertiser_id, campaign_id, reason, amount_usd, created_at)
         VALUES ($1,$2,$3,'REVENUE_RELEASED','revenue_validation',$4,$5,$6,$7,$8,$9,$10)`,
        [genId('faud'), params.actorId, params.actorRole, params.revenueId, pubUid, advUid, cmpId, params.reason, pubAmt, now]
      );
      return { revenueValidation: upd.rows[0], pubUser, advUser, ledgerEntries };
    }

    // reject or reverse
    const targetStatus = params.action === 'reverse' ? 'reversed' : 'rejected';
    if (prevStatus === 'rejected' || prevStatus === 'reversed') {
      throw new Error(`Pendapatan sudah berstatus ${prevStatus}.`);
    }
    const uidsToLock = Array.from(new Set([pubUid, advUid].filter(Boolean))).sort();
    const locked = new Map<string, Record<string, any>>();
    for (const uid of uidsToLock) {
      const u = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [uid]);
      if (u.rows.length > 0) locked.set(uid, mapUserRow(u.rows[0]));
    }
    if (pubUid && locked.has(pubUid) && pubAmt > 0) {
      const p = locked.get(pubUid)!;
      if (prevStatus === 'pending_validation' || prevStatus === 'under_review') {
        const nextEscrow = roundMoney(Math.max(0, toNum(p.escrowBalance, 0) - pubAmt));
        const pUpd = await client.query(
          `UPDATE users SET escrow_balance = $2, updated_at = $3 WHERE uid = $1 RETURNING *`,
          [pubUid, nextEscrow, now]
        );
        pubUser = mapUserRow(pUpd.rows[0]);
      } else if (prevStatus === 'validated' && params.action === 'reverse') {
        const nextAvail = roundMoney(Math.max(0, toNum(p.availableBalance, 0) - pubAmt));
        const nextTotal = roundMoney(Math.max(0, toNum(p.totalEarnings, 0) - pubAmt));
        const pUpd = await client.query(
          `UPDATE users SET available_balance = $2, total_earnings = $3, updated_at = $4 WHERE uid = $1 RETURNING *`,
          [pubUid, nextAvail, nextTotal, now]
        );
        pubUser = mapUserRow(pUpd.rows[0]);
        ledgerEntries.push(
          await pgInsertLedger(
            {
              id: genId('tx'),
              userId: pubUid,
              roleContext: 'publisher',
              type: 'adjustment',
              amountUsd: -pubAmt,
              platformFeeUsd: 0,
              balanceAfterUsd: pubUser.availableBalance,
              referenceId: params.revenueId,
              description: `Reversal pendapatan fraud terkonfirmasi Admin (${params.reason})`,
              status: 'completed',
              createdAt: now,
            },
            client
          )
        );
      }
    }
    if (prevStatus === 'validated' && params.action === 'reverse' && advUid && advGross > 0 && locked.has(advUid)) {
      const a = locked.get(advUid)!;
      const nextAdvBal = roundMoney(toNum(a.advertiserBalance, 0) + advGross);
      const aUpd = await client.query(
        `UPDATE users SET advertiser_balance = $2, updated_at = $3 WHERE uid = $1 RETURNING *`,
        [advUid, nextAdvBal, now]
      );
      advUser = mapUserRow(aUpd.rows[0]);
      ledgerEntries.push(
        await pgInsertLedger(
          {
            id: genId('tx'),
            userId: advUid,
            roleContext: 'advertiser',
            type: 'refund',
            amountUsd: advGross,
            platformFeeUsd: 0,
            balanceAfterUsd: advUser.advertiserBalance,
            referenceId: cmpId || params.revenueId,
            description: `Fraud refund adjustment ke saldo Advertiser (${params.reason})`,
            status: 'completed',
            createdAt: now,
          },
          client
        )
      );
    }
    const upd = await client.query(
      `UPDATE revenue_validations SET status = $2, review_note = $3, reviewed_by = $4, reversed_at = $5, updated_at = $5 WHERE id = $1 RETURNING *`,
      [params.revenueId, targetStatus, params.reason, params.actorId, now]
    );
    await client.query(
      `INSERT INTO fraud_audit_logs (id, actor_id, actor_role, action, target_type, target_id, publisher_id, advertiser_id, campaign_id, reason, amount_usd, created_at)
       VALUES ($1,$2,$3,$4,'revenue_validation',$5,$6,$7,$8,$9,$10,$11)`,
      [
        genId('faud'),
        params.actorId,
        params.actorRole,
        params.action === 'reverse' ? 'REVENUE_REVERSED' : 'REVENUE_REJECTED',
        params.revenueId,
        pubUid,
        advUid,
        cmpId,
        params.reason,
        pubAmt,
        now,
      ]
    );
    return { revenueValidation: upd.rows[0], pubUser, advUser, ledgerEntries };
    })
  );
}

export async function pgSyncPublisherTrafficQualityTx(
  client: any,
  params: {
    publisherId: string;
    shortlinkScore: number;
    websiteScore: number;
    combinedScore: number;
    pendingRevenueUsd?: number;
    validatedRevenueDeltaUsd?: number;
    restoredPointsDelta?: number;
    scoreBefore?: number;
    scoreAfter?: number;
    recoveryReason?: string;
    recoveryAdmin?: string;
    recoveryEntry?: Record<string, any>;
    nowIso?: string;
  }
): Promise<void> {
  const pubId = String(params.publisherId || '').trim();
  if (!pubId || !client) return;
  const now = params.nowIso || new Date().toISOString();
  const sScore = Math.max(0, Math.min(100, Number(params.shortlinkScore ?? 100)));
  const wScore = Math.max(0, Math.min(100, Number(params.websiteScore ?? 100)));
  const cScore = Math.max(0, Math.min(100, Number(params.combinedScore ?? 100)));
  const valDelta = roundMoney(Math.max(0, toNum(params.validatedRevenueDeltaUsd, 0)));
  const restoredDelta = Math.max(0, toInt(params.restoredPointsDelta, 0));

  const curRes = await client.query(
    `SELECT pending_revenue_usd, validated_revenue_usd, restored_points, recovery_history_json
     FROM publisher_traffic_quality
     WHERE publisher_id = $1
     FOR UPDATE`,
    [pubId]
  );
  const existing = curRes.rows[0] || null;
  const prevHistory = Array.isArray(existing?.recovery_history_json) ? existing.recovery_history_json : [];
  const entryAppealId = params.recoveryEntry?.appealId ? String(params.recoveryEntry.appealId) : '';
  const alreadyRecorded = entryAppealId
    ? prevHistory.some((item: any) => String(item?.appealId || '') === entryAppealId)
    : false;
  const nextHistory =
    params.recoveryEntry && !alreadyRecorded
      ? [params.recoveryEntry, ...prevHistory].slice(0, 50)
      : prevHistory;

  const nextPending =
    params.pendingRevenueUsd !== undefined
      ? roundMoney(Math.max(0, toNum(params.pendingRevenueUsd, 0)))
      : roundMoney(Math.max(0, toNum(existing?.pending_revenue_usd, 0) - valDelta));
  const nextValidated = roundMoney(Math.max(0, toNum(existing?.validated_revenue_usd, 0) + valDelta));
  const nextRestoredPoints = toInt(existing?.restored_points, 0) + restoredDelta;

  await client.query(
    `INSERT INTO publisher_traffic_quality (
      publisher_id, quality_score, shortlink_score, website_score, combined_score,
      pending_revenue_usd, validated_revenue_usd, restored_points,
      last_score_before, last_score_after, last_recovery_reason, last_recovery_admin,
      last_recovery_at, recovery_history_json, last_event_at, updated_at
    ) VALUES (
      $1, $2, $3, $4, $5,
      $6, $7, $8,
      $9, $10, $11, $12,
      $13, $14::jsonb, $15, $15
    )
    ON CONFLICT (publisher_id) DO UPDATE SET
      quality_score = EXCLUDED.quality_score,
      shortlink_score = EXCLUDED.shortlink_score,
      website_score = EXCLUDED.website_score,
      combined_score = EXCLUDED.combined_score,
      pending_revenue_usd = EXCLUDED.pending_revenue_usd,
      validated_revenue_usd = EXCLUDED.validated_revenue_usd,
      restored_points = EXCLUDED.restored_points,
      last_score_before = COALESCE(EXCLUDED.last_score_before, publisher_traffic_quality.last_score_before),
      last_score_after = COALESCE(EXCLUDED.last_score_after, publisher_traffic_quality.last_score_after),
      last_recovery_reason = CASE WHEN EXCLUDED.last_recovery_reason <> '' THEN EXCLUDED.last_recovery_reason ELSE publisher_traffic_quality.last_recovery_reason END,
      last_recovery_admin = CASE WHEN EXCLUDED.last_recovery_admin <> '' THEN EXCLUDED.last_recovery_admin ELSE publisher_traffic_quality.last_recovery_admin END,
      last_recovery_at = COALESCE(EXCLUDED.last_recovery_at, publisher_traffic_quality.last_recovery_at),
      recovery_history_json = EXCLUDED.recovery_history_json,
      updated_at = EXCLUDED.updated_at`,
    [
      pubId,
      cScore,
      sScore,
      wScore,
      cScore,
      nextPending,
      nextValidated,
      nextRestoredPoints,
      params.scoreBefore ?? null,
      params.scoreAfter ?? null,
      String(params.recoveryReason || '').slice(0, 400),
      String(params.recoveryAdmin || '').slice(0, 120),
      params.recoveryEntry ? now : null,
      JSON.stringify(nextHistory),
      now,
    ]
  );
}

export async function pgPruneExpiredAntiFraudLogs(): Promise<{ deletedCount: number }> {
  if (!hasDatabaseUrl()) return { deletedCount: 0 };
  let deletedCount = 0;
  const tables = ['fraud_events', 'impression_validations', 'click_validations', 'traffic_risk_assessments', 'traffic_validations'];
  for (const tbl of tables) {
    const res = await query(`DELETE FROM ${tbl} WHERE expires_at < NOW()`).catch(() => ({ rowCount: 0 }));
    deletedCount += Number(res.rowCount || 0);
  }
  return { deletedCount };
}

// --- AdSense-Style Monetization, Pageviews, Video Telemetry, Pipeline Logs & Automated Settlement ---
export async function pgIncrementAdUnitStage(
  unitId: string,
  stage: 'request' | 'served' | 'rendered' | 'pageview' | 'viewable'
): Promise<void> {
  if (!unitId || !hasDatabaseUrl()) return;
  const colMap: Record<string, string> = {
    request: 'requests_count',
    served: 'served_count',
    rendered: 'rendered_count',
    pageview: 'pageviews_count',
    viewable: 'viewable_impressions',
  };
  const col = colMap[stage];
  if (!col) return;
  await runWithSchemaAutoHeal(`pgIncrementAdUnitStage:${stage}`, () =>
    query(`UPDATE ad_units SET ${col} = ${col} + 1, updated_at = NOW() WHERE id = $1`, [String(unitId)])
  ).catch((err) => {
    void pgLogPostgresError({
      pgCode: String(err?.code || ''),
      operation: `pgIncrementAdUnitStage:${stage}`,
      tableName: 'ad_units',
      message: err?.message || String(err),
    });
  });
}

export async function pgRecordAdPageview(params: {
  idempotencyKey: string;
  publisherId: string;
  websiteId?: string;
  websiteDomain?: string;
  adUnitId?: string;
  pageUrl?: string;
  sessionId?: string;
  ipHash?: string;
  country?: string;
  device?: string;
  isValid?: boolean;
}): Promise<{ recorded: boolean }> {
  if (!hasDatabaseUrl() || !params.idempotencyKey) return { recorded: false };
  return runWithSchemaAutoHeal('pgRecordAdPageview', async () => {
    const ins = await query<{ id: string }>(
      `INSERT INTO ad_pageviews (
        id, idempotency_key, publisher_id, website_id, website_domain, ad_unit_id, page_url, session_id, ip_hash, country, device, is_valid, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())
      ON CONFLICT (idempotency_key) DO NOTHING
      RETURNING id`,
      [
        genId('pv'),
        String(params.idempotencyKey).slice(0, 200),
        String(params.publisherId || ''),
        String(params.websiteId || ''),
        String(params.websiteDomain || ''),
        String(params.adUnitId || ''),
        String(params.pageUrl || '').slice(0, 500),
        String(params.sessionId || ''),
        String(params.ipHash || ''),
        String(params.country || 'ID'),
        String(params.device || 'desktop'),
        params.isValid !== false,
      ]
    );
    const recorded = ins.rows.length > 0;
    if (recorded && params.adUnitId) {
      await query(
        `UPDATE ad_units SET pageviews_count = pageviews_count + 1, updated_at = NOW() WHERE id = $1`,
        [String(params.adUnitId)]
      ).catch(() => {});
    }
    return { recorded };
  });
}

export async function pgRecordVideoAdEvent(params: {
  idempotencyKey: string;
  publisherId?: string;
  websiteId?: string;
  websiteDomain?: string;
  adUnitId?: string;
  campaignId?: string;
  advertiserId?: string;
  eventType: string;
  videoOrientation?: string;
  playbackSec?: number;
  durationSec?: number;
  muted?: boolean;
  sessionId?: string;
  ipHash?: string;
  country?: string;
  device?: string;
  metadata?: Record<string, any>;
}): Promise<{ recorded: boolean }> {
  if (!hasDatabaseUrl() || !params.idempotencyKey) return { recorded: false };
  return runWithSchemaAutoHeal('pgRecordVideoAdEvent', async () => {
    const ins = await query<{ id: string }>(
      `INSERT INTO video_ad_events (
        id, idempotency_key, publisher_id, website_id, website_domain, ad_unit_id, campaign_id, advertiser_id,
        event_type, video_orientation, playback_sec, duration_sec, muted, session_id, ip_hash, country, device, metadata_json, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,NOW())
      ON CONFLICT (idempotency_key) DO NOTHING
      RETURNING id`,
      [
        genId('vidv'),
        String(params.idempotencyKey).slice(0, 200),
        String(params.publisherId || ''),
        String(params.websiteId || ''),
        String(params.websiteDomain || ''),
        String(params.adUnitId || ''),
        String(params.campaignId || ''),
        String(params.advertiserId || ''),
        String(params.eventType || 'video_start'),
        String(params.videoOrientation || 'portrait'),
        roundMoney(toNum(params.playbackSec, 0), 2),
        roundMoney(toNum(params.durationSec, 0), 2),
        Boolean(params.muted),
        String(params.sessionId || ''),
        String(params.ipHash || ''),
        String(params.country || 'ID'),
        String(params.device || 'desktop'),
        JSON.stringify(params.metadata || {}),
      ]
    );
    return { recorded: ins.rows.length > 0 };
  });
}

export async function pgLogAdPipelineStage(params: {
  stage: string;
  status?: 'ok' | 'blocked' | 'error' | 'escrow';
  eventType?: string;
  unitId?: string;
  publisherId?: string;
  websiteId?: string;
  websiteDomain?: string;
  campaignId?: string;
  advertiserId?: string;
  requestId?: string;
  idempotencyKey?: string;
  riskScore?: number;
  amountUsd?: number;
  message?: string;
  payload?: Record<string, any>;
}): Promise<void> {
  if (!hasDatabaseUrl()) return;
  await runWithSchemaAutoHeal('pgLogAdPipelineStage', () =>
    query(
      `INSERT INTO ad_pipeline_logs (
        id, stage, status, event_type, unit_id, publisher_id, website_id, website_domain,
        campaign_id, advertiser_id, request_id, idempotency_key, risk_score, amount_usd, message, payload_json, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,NOW())`,
      [
        genId('plog'),
        String(params.stage || 'UNKNOWN').slice(0, 64),
        String(params.status || 'ok').slice(0, 24),
        String(params.eventType || '').slice(0, 40),
        String(params.unitId || ''),
        String(params.publisherId || ''),
        String(params.websiteId || ''),
        String(params.websiteDomain || ''),
        String(params.campaignId || ''),
        String(params.advertiserId || ''),
        String(params.requestId || ''),
        String(params.idempotencyKey || ''),
        toInt(params.riskScore, 0),
        roundMoney(toNum(params.amountUsd, 0)),
        String(params.message || '').slice(0, 500),
        JSON.stringify(params.payload || {}),
      ]
    )
  ).catch(() => {});
}

export async function pgGetPublisherMonetizationSummary(uid: string, days = 30): Promise<Record<string, any>> {
  const safeDays = Math.max(7, Math.min(90, Math.trunc(days || 30)));
  return runWithSchemaAutoHeal('pgGetPublisherMonetizationSummary', async () => {
    const [
      userRes,
      ledgerAggRes,
      revAggRes,
      wdAggRes,
      unitsRes,
      impAggRes,
      clkAggRes,
      linkClkAggRes,
      pvAggRes,
      vidAggRes,
      dailyLedgerRes,
      dailyAdRes,
      dailyLinkRes,
      dailyPvRes,
      recentRevRes,
    ] = await Promise.all([
      query(`SELECT * FROM users WHERE uid = $1 LIMIT 1`, [uid]),
      query(
        `SELECT
           COALESCE(SUM(CASE WHEN (type = 'publisher_earning' AND status = 'completed') OR type = 'adjustment' THEN amount_usd ELSE 0 END) FILTER (WHERE created_at >= date_trunc('day', NOW())), 0) AS finalized_today,
           COALESCE(SUM(CASE WHEN (type = 'publisher_earning' AND status = 'completed') OR type = 'adjustment' THEN amount_usd ELSE 0 END) FILTER (WHERE created_at >= date_trunc('day', NOW() - INTERVAL '1 day') AND created_at < date_trunc('day', NOW())), 0) AS finalized_yesterday,
           COALESCE(SUM(CASE WHEN (type = 'publisher_earning' AND status = 'completed') OR type = 'adjustment' THEN amount_usd ELSE 0 END) FILTER (WHERE created_at >= date_trunc('month', NOW())), 0) AS finalized_month,
           COALESCE(SUM(CASE WHEN (type = 'publisher_earning' AND status = 'completed') OR type = 'adjustment' THEN amount_usd ELSE 0 END), 0) AS finalized_all
         FROM wallet_ledger
         WHERE user_id = $1 AND role_context = 'publisher'`,
        [uid]
      ),
      query(
        `SELECT
           COALESCE(SUM(publisher_amount_usd) FILTER (WHERE status IN ('pending_validation','under_review')), 0) AS pending_validation,
           COALESCE(SUM(publisher_amount_usd) FILTER (WHERE status IN ('pending_validation','under_review') AND created_at >= date_trunc('day', NOW())), 0) AS pending_today,
           COALESCE(SUM(publisher_amount_usd) FILTER (WHERE status IN ('pending_validation','under_review') AND created_at >= date_trunc('day', NOW() - INTERVAL '1 day') AND created_at < date_trunc('day', NOW())), 0) AS pending_yesterday,
           COALESCE(SUM(publisher_amount_usd) FILTER (WHERE status IN ('pending_validation','under_review') AND created_at >= date_trunc('month', NOW())), 0) AS pending_month,
           COALESCE(SUM(publisher_amount_usd) FILTER (WHERE status IN ('rejected','reversed')), 0) AS invalid_adjustments,
           COALESCE(SUM(publisher_amount_usd) FILTER (WHERE status = 'validated'), 0) AS validated_rev_total,
           COALESCE(SUM(publisher_amount_usd) FILTER (WHERE status = 'validated' AND source_type IN ('ad_impression','ad_click')), 0) AS ad_unit_rev_validated,
           COUNT(*) FILTER (WHERE status IN ('pending_validation','under_review'))::int AS pending_count,
           COUNT(*) FILTER (WHERE status IN ('rejected','reversed'))::int AS rejected_count
         FROM revenue_validations
         WHERE publisher_id = $1`,
        [uid]
      ),
      query(
        `SELECT
           COALESCE(SUM(amount) FILTER (WHERE status = 'pending'), 0) AS pending_wd,
           COALESCE(SUM(amount) FILTER (WHERE status IN ('paid','approved')), 0) AS paid_wd
         FROM withdrawals
         WHERE user_id = $1`,
        [uid]
      ),
      query(`SELECT * FROM ad_units WHERE user_id = $1 ORDER BY created_at DESC`, [uid]),
      query(
        `SELECT
           COUNT(*)::int AS total_impressions,
           COUNT(*) FILTER (WHERE is_valid = true)::int AS valid_impressions,
           COUNT(*) FILTER (WHERE is_valid = false)::int AS invalid_impressions,
           COUNT(*) FILTER (WHERE is_valid = true AND created_at >= date_trunc('day', NOW()))::int AS valid_imp_today,
           COALESCE(SUM(pub_share) FILTER (WHERE is_valid = true), 0) AS imp_earnings_total,
           COALESCE(SUM(pub_share) FILTER (WHERE is_valid = true AND created_at >= date_trunc('day', NOW())), 0) AS imp_earnings_today
         FROM ad_impressions
         WHERE publisher_id = $1`,
        [uid]
      ),
      query(
        `SELECT
           COUNT(*)::int AS total_clicks,
           COUNT(*) FILTER (WHERE is_valid = true)::int AS valid_clicks,
           COUNT(*) FILTER (WHERE is_valid = false)::int AS invalid_clicks,
           COUNT(*) FILTER (WHERE is_valid = true AND created_at >= date_trunc('day', NOW()))::int AS valid_clk_today,
           COALESCE(SUM(pub_share) FILTER (WHERE is_valid = true), 0) AS clk_earnings_total,
           COALESCE(SUM(pub_share) FILTER (WHERE is_valid = true AND created_at >= date_trunc('day', NOW())), 0) AS clk_earnings_today
         FROM ad_clicks
         WHERE publisher_id = $1`,
        [uid]
      ),
      query(
        `SELECT
           COUNT(*)::int AS total_link_clicks,
           COUNT(*) FILTER (WHERE is_valid = true AND credited = true)::int AS valid_link_clicks,
           COUNT(*) FILTER (WHERE is_valid = false)::int AS invalid_link_clicks,
           COALESCE(SUM(earned_amount) FILTER (WHERE is_valid = true AND credited = true), 0) AS link_earnings_total
         FROM link_clicks
         WHERE owner_id = $1`,
        [uid]
      ),
      query(
        `SELECT
           COUNT(*)::int AS total_pageviews,
           COUNT(*) FILTER (WHERE created_at >= date_trunc('day', NOW()))::int AS pageviews_today
         FROM ad_pageviews
         WHERE publisher_id = $1 AND is_valid = true`,
        [uid]
      ),
      query(
        `SELECT
           COUNT(*) FILTER (WHERE event_type = 'video_start')::int AS video_starts,
           COUNT(*) FILTER (WHERE event_type = 'quartile_25')::int AS quartile_25,
           COUNT(*) FILTER (WHERE event_type = 'quartile_50')::int AS quartile_50,
           COUNT(*) FILTER (WHERE event_type = 'quartile_75')::int AS quartile_75,
           COUNT(*) FILTER (WHERE event_type = 'video_complete')::int AS video_completes,
           COUNT(*) FILTER (WHERE event_type = 'video_skip')::int AS video_skips,
           COUNT(*) FILTER (WHERE event_type = 'video_close')::int AS video_closes
         FROM video_ad_events
         WHERE publisher_id = $1`,
        [uid]
      ),
      query(
        `SELECT
           to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
           COALESCE(SUM(CASE WHEN (type = 'publisher_earning' AND status = 'completed') OR type = 'adjustment' THEN amount_usd ELSE 0 END), 0) AS finalized_usd,
           COALESCE(SUM(CASE WHEN type = 'publisher_earning' AND status = 'pending' THEN amount_usd ELSE 0 END), 0) AS escrow_usd
         FROM wallet_ledger
         WHERE user_id = $1 AND role_context = 'publisher' AND created_at >= NOW() - ($2::text || ' days')::interval
         GROUP BY 1
         ORDER BY 1 ASC`,
        [uid, safeDays]
      ),
      query(
        `SELECT
           to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
           COUNT(*) FILTER (WHERE is_valid = true)::int AS valid_imp,
           COUNT(*) FILTER (WHERE is_valid = false)::int AS invalid_imp,
           COALESCE(SUM(pub_share) FILTER (WHERE is_valid = true), 0) AS ad_imp_usd
         FROM ad_impressions
         WHERE publisher_id = $1 AND created_at >= NOW() - ($2::text || ' days')::interval
         GROUP BY 1
         ORDER BY 1 ASC`,
        [uid, safeDays]
      ),
      query(
        `SELECT
           to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
           COUNT(*) FILTER (WHERE is_valid = true)::int AS valid_clk,
           COUNT(*) FILTER (WHERE is_valid = false)::int AS invalid_clk,
           COALESCE(SUM(earned_amount) FILTER (WHERE is_valid = true AND credited = true), 0) AS link_usd
         FROM link_clicks
         WHERE owner_id = $1 AND created_at >= NOW() - ($2::text || ' days')::interval
         GROUP BY 1
         ORDER BY 1 ASC`,
        [uid, safeDays]
      ),
      query(
        `SELECT
           to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
           COUNT(*)::int AS pv
         FROM ad_pageviews
         WHERE publisher_id = $1 AND is_valid = true AND created_at >= NOW() - ($2::text || ' days')::interval
         GROUP BY 1
         ORDER BY 1 ASC`,
        [uid, safeDays]
      ),
      query(
        `SELECT id, source_type, ad_unit_id, campaign_id, link_id, gross_advertiser_usd, publisher_amount_usd, platform_fee_usd, risk_score, status, reason, reconciliation_id, created_at, released_at, reversed_at
         FROM revenue_validations
         WHERE publisher_id = $1
         ORDER BY created_at DESC
         LIMIT 60`,
        [uid]
      ),
    ]);

    const userRow = userRes.rows[0] ? mapUserRow(userRes.rows[0]) : null;
    const units = unitsRes.rows.map(mapAdUnitRow);
    const ledgerAgg = ledgerAggRes.rows[0] || {};
    const revAgg = revAggRes.rows[0] || {};
    const wdAgg = wdAggRes.rows[0] || {};
    const impAgg = impAggRes.rows[0] || {};
    const clkAgg = clkAggRes.rows[0] || {};
    const lClkAgg = linkClkAggRes.rows[0] || {};
    const pvAgg = pvAggRes.rows[0] || {};
    const vidAgg = vidAggRes.rows[0] || {};

    const adRequests = units.reduce((s, u) => s + toInt(u.requestsCount, 0), 0);
    const adServed = units.reduce((s, u) => s + toInt(u.servedCount, 0), 0);
    const adRendered = units.reduce((s, u) => s + toInt(u.renderedCount, 0), 0);
    const unitViewable = units.reduce((s, u) => s + toInt(u.viewableImpressions, 0), 0);
    const unitPageviews = units.reduce((s, u) => s + toInt(u.pageviewsCount, 0), 0);

    const validImpRows = toInt(impAgg.valid_impressions, 0);
    const invalidImpRows = toInt(impAgg.invalid_impressions, 0);
    const validClkRows = toInt(clkAgg.valid_clicks, 0);
    const invalidClkRows = toInt(clkAgg.invalid_clicks, 0);

    const unitValidImp = units.reduce((s, u) => s + toInt(u.validImpressions, 0), 0);
    const unitInvalidImp = units.reduce((s, u) => s + toInt(u.invalidImpressions, 0), 0);
    const unitValidClk = units.reduce((s, u) => s + toInt(u.validClicks, 0), 0);
    const unitInvalidClk = units.reduce((s, u) => s + toInt(u.invalidClicks, 0), 0);

    const billableImpressions = Math.max(validImpRows, unitValidImp);
    const invalidImpressions = Math.max(invalidImpRows, unitInvalidImp);
    const totalImpressions = Math.max(toInt(impAgg.total_impressions, 0), billableImpressions + invalidImpressions);
    const viewableImpressions = Math.max(unitViewable, billableImpressions);

    const validAdClicks = Math.max(validClkRows, unitValidClk);
    const invalidAdClicks = Math.max(invalidClkRows, unitInvalidClk);
    const validLinkClicks = toInt(lClkAgg.valid_link_clicks, 0);
    const invalidLinkClicks = toInt(lClkAgg.invalid_link_clicks, 0);
    const totalLinkClicks = toInt(lClkAgg.total_link_clicks, 0);

    const pageviews = Math.max(toInt(pvAgg.total_pageviews, 0), unitPageviews) + totalLinkClicks;
    const finalizedToday = roundMoney(toNum(ledgerAgg.finalized_today, 0));
    const finalizedYesterday = roundMoney(toNum(ledgerAgg.finalized_yesterday, 0));
    const finalizedThisMonth = roundMoney(toNum(ledgerAgg.finalized_month, 0));
    const finalizedAll = roundMoney(Math.max(toNum(ledgerAgg.finalized_all, 0), toNum(userRow?.totalEarnings, 0)));

    const pendingValidationUsd = roundMoney(Math.max(toNum(revAgg.pending_validation, 0), toNum(userRow?.escrowBalance, 0)));
    const pendingToday = roundMoney(toNum(revAgg.pending_today, 0));
    const pendingYesterday = roundMoney(toNum(revAgg.pending_yesterday, 0));
    const pendingMonth = roundMoney(toNum(revAgg.pending_month, 0));

    const estimatedToday = roundMoney(Math.max(0, finalizedToday + pendingToday));
    const estimatedYesterday = roundMoney(Math.max(0, finalizedYesterday + pendingYesterday));
    const estimatedThisMonth = roundMoney(Math.max(0, finalizedThisMonth + pendingMonth));

    const invalidTrafficAdjustmentsUsd = roundMoney(toNum(revAgg.invalid_adjustments, 0));
    const availableBalanceUsd = roundMoney(toNum(userRow?.availableBalance, 0));
    const pendingWithdrawalUsd = roundMoney(Math.max(toNum(wdAgg.pending_wd, 0), toNum(userRow?.pendingBalance, 0)));
    const paidEarningsUsd = roundMoney(Math.max(toNum(wdAgg.paid_wd, 0), toNum(userRow?.totalPaid, 0)));

    const adUnitEarningsTotal = roundMoney(
      Math.max(
        toNum(impAgg.imp_earnings_total, 0) + toNum(clkAgg.clk_earnings_total, 0),
        units.reduce((s, u) => s + toNum(u.earningsUsd, 0), 0),
        toNum(revAgg.ad_unit_rev_validated, 0)
      )
    );
    const linkEarningsTotal = roundMoney(toNum(lClkAgg.link_earnings_total, 0));
    const totalEstimatedRevenue = roundMoney(finalizedAll + pendingValidationUsd);

    const ctrPct = billableImpressions > 0 ? Number(((validAdClicks / billableImpressions) * 100).toFixed(2)) : 0;
    const effectiveCpm = billableImpressions > 0 ? roundMoney((adUnitEarningsTotal / billableImpressions) * 1000, 4) : 0;
    const overallEcpm = billableImpressions + validLinkClicks > 0
      ? roundMoney((totalEstimatedRevenue / (billableImpressions + validLinkClicks)) * 1000, 4)
      : 0;
    const pageRPM = pageviews > 0 ? roundMoney((totalEstimatedRevenue / pageviews) * 1000, 4) : 0;
    const impressionRPM = totalImpressions > 0 ? roundMoney((adUnitEarningsTotal / totalImpressions) * 1000, 4) : 0;

    // Build continuous UTC daily series for last `safeDays`
    const ledgerByDay = new Map<string, { finalized: number; escrow: number }>();
    for (const r of dailyLedgerRes.rows) {
      ledgerByDay.set(String(r.day), { finalized: toNum(r.finalized_usd, 0), escrow: toNum(r.escrow_usd, 0) });
    }
    const adByDay = new Map<string, { validImp: number; invalidImp: number; adUsd: number }>();
    for (const r of dailyAdRes.rows) {
      adByDay.set(String(r.day), { validImp: toInt(r.valid_imp, 0), invalidImp: toInt(r.invalid_imp, 0), adUsd: toNum(r.ad_imp_usd, 0) });
    }
    const linkByDay = new Map<string, { validClk: number; invalidClk: number; linkUsd: number }>();
    for (const r of dailyLinkRes.rows) {
      linkByDay.set(String(r.day), { validClk: toInt(r.valid_clk, 0), invalidClk: toInt(r.invalid_clk, 0), linkUsd: toNum(r.link_usd, 0) });
    }
    const pvByDay = new Map<string, number>();
    for (const r of dailyPvRes.rows) {
      pvByDay.set(String(r.day), toInt(r.pv, 0));
    }

    const dailySeries: Array<Record<string, any>> = [];
    const todayDate = new Date();
    for (let i = safeDays - 1; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(todayDate.getUTCFullYear(), todayDate.getUTCMonth(), todayDate.getUTCDate() - i));
      const key = d.toISOString().slice(0, 10);
      const l = ledgerByDay.get(key) || { finalized: 0, escrow: 0 };
      const a = adByDay.get(key) || { validImp: 0, invalidImp: 0, adUsd: 0 };
      const lk = linkByDay.get(key) || { validClk: 0, invalidClk: 0, linkUsd: 0 };
      const pv = (pvByDay.get(key) || 0) + lk.validClk + lk.invalidClk;
      const totalDayEarn = roundMoney(Math.max(l.finalized, a.adUsd + lk.linkUsd));
      dailySeries.push({
        date: key,
        adImpressions: a.validImp,
        invalidImpressions: a.invalidImp,
        linkClicks: lk.validClk,
        invalidLinkClicks: lk.invalidClk,
        pageviews: pv,
        adEarningsUsd: roundMoney(a.adUsd),
        linkEarningsUsd: roundMoney(lk.linkUsd),
        finalizedEarningsUsd: roundMoney(l.finalized),
        escrowEarningsUsd: roundMoney(l.escrow),
        totalEarningsUsd: totalDayEarn,
        rpmUsd: pv > 0 ? roundMoney((totalDayEarn / pv) * 1000, 4) : 0,
        eCpmUsd: a.validImp > 0 ? roundMoney((a.adUsd / a.validImp) * 1000, 4) : 0,
      });
    }

    return {
      user: userRow,
      financials: {
        estimatedToday,
        estimatedYesterday,
        estimatedThisMonth,
        finalizedEarningsUsd: finalizedAll,
        pendingValidationUsd,
        invalidTrafficAdjustmentsUsd,
        availableBalanceUsd,
        pendingWithdrawalUsd,
        paidEarningsUsd,
        adUnitEarningsUsd: adUnitEarningsTotal,
        linkEarningsUsd: linkEarningsTotal,
        pendingValidationCount: toInt(revAgg.pending_count, 0),
        rejectedValidationCount: toInt(revAgg.rejected_count, 0),
      },
      funnel: {
        pageviews,
        pageviewsToday: toInt(pvAgg.pageviews_today, 0),
        adRequests: Math.max(adRequests, adServed, totalImpressions),
        adServed: Math.max(adServed, totalImpressions),
        adRendered: Math.max(adRendered, totalImpressions),
        viewableImpressions,
        billableImpressions,
        totalImpressions,
        invalidImpressions,
        validAdClicks,
        invalidAdClicks,
        validLinkClicks,
        invalidLinkClicks,
        totalClicks: validAdClicks + validLinkClicks,
        ctrPct,
        eCPM: effectiveCpm,
        overallEcpm,
        pageRPM,
        impressionRPM,
      },
      videoMetrics: {
        starts: Math.max(toInt(vidAgg.video_starts, 0), units.reduce((s, u) => s + toInt(u.videoStarts, 0), 0)),
        quartile25: toInt(vidAgg.quartile_25, 0),
        quartile50: toInt(vidAgg.quartile_50, 0),
        quartile75: toInt(vidAgg.quartile_75, 0),
        completes: Math.max(toInt(vidAgg.video_completes, 0), units.reduce((s, u) => s + toInt(u.videoCompletions, 0), 0)),
        skips: Math.max(toInt(vidAgg.video_skips, 0), units.reduce((s, u) => s + toInt(u.videoSkips, 0), 0)),
        closes: Math.max(toInt(vidAgg.video_closes, 0), units.reduce((s, u) => s + toInt(u.interstitialCloses, 0), 0)),
      },
      unitPerformance: units.map((u) => {
        const uImp = toInt(u.validImpressions, 0);
        const uClk = toInt(u.validClicks, 0);
        const uEarn = toNum(u.earningsUsd, 0);
        const uPv = toInt(u.pageviewsCount, 0);
        return {
          id: u.id,
          name: u.name,
          format: u.format,
          size: u.size,
          websiteDomain: u.websiteDomain,
          status: u.status,
          requestsCount: Math.max(toInt(u.requestsCount, 0), toInt(u.impressions, 0)),
          servedCount: Math.max(toInt(u.servedCount, 0), toInt(u.impressions, 0)),
          renderedCount: Math.max(toInt(u.renderedCount, 0), toInt(u.impressions, 0)),
          viewableImpressions: Math.max(toInt(u.viewableImpressions, 0), uImp),
          validImpressions: uImp,
          invalidImpressions: toInt(u.invalidImpressions, 0),
          validClicks: uClk,
          invalidClicks: toInt(u.invalidClicks, 0),
          ctrPct: uImp > 0 ? Number(((uClk / uImp) * 100).toFixed(2)) : 0,
          eCPM: uImp > 0 ? roundMoney((uEarn / uImp) * 1000, 4) : 0,
          pageRPM: uPv > 0 ? roundMoney((uEarn / uPv) * 1000, 4) : 0,
          earningsUsd: roundMoney(uEarn),
        };
      }),
      dailySeries,
      revenueValidations: recentRevRes.rows.map((r: any) => ({
        id: String(r.id),
        sourceType: String(r.source_type || 'ad_impression'),
        adUnitId: String(r.ad_unit_id || ''),
        campaignId: String(r.campaign_id || ''),
        linkId: String(r.link_id || ''),
        grossAdvertiserUsd: toNum(r.gross_advertiser_usd, 0),
        publisherAmountUsd: toNum(r.publisher_amount_usd, 0),
        platformFeeUsd: toNum(r.platform_fee_usd, 0),
        riskScore: toInt(r.risk_score, 0),
        status: String(r.status || 'validated'),
        reason: String(r.reason || ''),
        reconciliationId: String(r.reconciliation_id || ''),
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : '',
        releasedAt: r.released_at ? new Date(r.released_at).toISOString() : undefined,
        reversedAt: r.reversed_at ? new Date(r.reversed_at).toISOString() : undefined,
      })),
    };
  });
}

export async function txRunDailyRevenueSettlement(params: {
  batchDate?: string;
  triggerSource?: 'auto' | 'cron' | 'manual';
  actorId?: string;
  forceRun?: boolean;
}): Promise<Record<string, any>> {
  const batchDate = String(params.batchDate || new Date().toISOString().slice(0, 10)).slice(0, 32);
  const triggerSource = params.triggerSource || 'auto';
  const actorId = String(params.actorId || 'system');

  return runWithSchemaAutoHeal('txRunDailyRevenueSettlement', () =>
    withTransaction(async (client) => {
      const existingBatch = await client.query(
        `SELECT * FROM revenue_settlement_batches WHERE batch_date = $1 FOR UPDATE`,
        [batchDate]
      );
      if (existingBatch.rows.length > 0 && !params.forceRun) {
        return {
          alreadySettled: true,
          batch: existingBatch.rows[0],
        };
      }

      const now = new Date().toISOString();
      const batchId = existingBatch.rows[0]?.id ? String(existingBatch.rows[0].id) : genId('batch');
      let releasedCount = 0;
      let releasedPubUsd = 0;
      let releasedAdvUsd = 0;
      let rejectedCount = 0;
      let rejectedPubUsd = 0;

      // 1. Auto-release aged low/moderate-risk escrow rows (>= 2 hours old with risk_score < 50)
      const releaseCandidates = await client.query(
        `SELECT * FROM revenue_validations
         WHERE status = 'pending_validation'
           AND risk_score < 50
           AND created_at <= NOW() - INTERVAL '2 hours'
         ORDER BY created_at ASC
         LIMIT 250
         FOR UPDATE SKIP LOCKED`
      );

      for (const row of releaseCandidates.rows) {
        const revId = String(row.id);
        const pubUid = String(row.publisher_id || '');
        const advUid = String(row.advertiser_id || '');
        const cmpId = String(row.campaign_id || '');
        const unitId = String(row.ad_unit_id || '');
        const pubAmt = roundMoney(toNum(row.publisher_amount_usd, 0));
        const advGross = roundMoney(toNum(row.gross_advertiser_usd, 0));
        const platFee = roundMoney(toNum(row.platform_fee_usd, 0));
        const reconId = String(row.reconciliation_id || genId('recon'));

        const uidsToLock = Array.from(new Set([pubUid, advUid].filter(Boolean))).sort();
        const locked = new Map<string, Record<string, any>>();
        for (const u of uidsToLock) {
          const uRes = await client.query(`SELECT * FROM users WHERE uid = $1 FOR UPDATE`, [u]);
          if (uRes.rows.length > 0) locked.set(u, mapUserRow(uRes.rows[0]));
        }

        if (advUid && advGross > 0 && locked.has(advUid)) {
          const a = locked.get(advUid)!;
          const availAdv = roundMoney(toNum(a.promoCreditBalance, 0) + toNum(a.advertiserBalance, 0));
          if (availAdv + 1e-9 < advGross) {
            // Insufficient advertiser budget: reject escrow item cleanly without leaving phantom balance
            if (pubUid && locked.has(pubUid) && pubAmt > 0) {
              const p = locked.get(pubUid)!;
              const nextEscrow = roundMoney(Math.max(0, toNum(p.escrowBalance, 0) - pubAmt));
              await client.query(`UPDATE users SET escrow_balance = $2, updated_at = $3 WHERE uid = $1`, [pubUid, nextEscrow, now]);
            }
            await client.query(
              `UPDATE revenue_validations SET status = 'rejected', review_note = 'Auto-settled: insufficient advertiser balance', reviewed_by = $2, settlement_batch_id = $3, reversed_at = $4, updated_at = $4 WHERE id = $1`,
              [revId, actorId, batchId, now]
            );
            rejectedCount += 1;
            rejectedPubUsd = roundMoney(rejectedPubUsd + pubAmt);
            continue;
          }

          let rem = advGross;
          let nextPromo = toNum(a.promoCreditBalance, 0);
          if (nextPromo > 0) {
            const used = Math.min(nextPromo, rem);
            nextPromo = roundMoney(nextPromo - used);
            rem = roundMoney(rem - used);
          }
          const nextAdvBal = roundMoney(Math.max(0, toNum(a.advertiserBalance, 0) - rem));
          await client.query(`UPDATE users SET advertiser_balance = $2, promo_credit_balance = $3, updated_at = $4 WHERE uid = $1`, [advUid, nextAdvBal, nextPromo, now]);
          await pgInsertLedger(
            {
              id: genId('tx'),
              userId: advUid,
              roleContext: 'advertiser',
              type: 'ad_spend',
              amountUsd: -advGross,
              platformFeeUsd: platFee,
              balanceAfterUsd: nextAdvBal,
              referenceId: cmpId || revId,
              reconciliationId: reconId,
              revenueValidationId: revId,
              settlementBatchId: batchId,
              description: `Daily settlement otomatis iklan (${batchDate})`,
              status: 'completed',
              createdAt: now,
            },
            client
          );
          if (cmpId) {
            await client.query(
              `UPDATE ad_campaigns SET spent_budget = ROUND((spent_budget + $2)::numeric, 6), updated_at = $3 WHERE id = $1`,
              [cmpId, advGross, now]
            ).catch(() => {});
          }
        }

        if (pubUid && locked.has(pubUid)) {
          const p = locked.get(pubUid)!;
          const nextEscrow = roundMoney(Math.max(0, toNum(p.escrowBalance, 0) - pubAmt));
          const pUpd = await client.query(
            `UPDATE users SET
               escrow_balance = $2,
               available_balance = ROUND((available_balance + $3)::numeric, 6),
               total_earnings = ROUND((total_earnings + $3)::numeric, 6),
               updated_at = $4
             WHERE uid = $1 RETURNING *`,
            [pubUid, nextEscrow, pubAmt, now]
          );
          const nextPub = mapUserRow(pUpd.rows[0]);
          if (pubAmt > 0) {
            await pgInsertLedger(
              {
                id: genId('tx'),
                userId: pubUid,
                roleContext: 'publisher',
                type: 'publisher_earning',
                amountUsd: pubAmt,
                platformFeeUsd: platFee,
                balanceAfterUsd: nextPub.availableBalance,
                referenceId: unitId || revId,
                reconciliationId: reconId,
                revenueValidationId: revId,
                settlementBatchId: batchId,
                description: `Daily settlement otomatis escrow valid (${batchDate})`,
                status: 'completed',
                createdAt: now,
              },
              client
            );
          }
        }

        await client.query(
          `UPDATE revenue_validations SET status = 'validated', review_note = 'Auto-settled clean after hold window', reviewed_by = $2, settlement_batch_id = $3, reconciliation_id = $4, released_at = $5, updated_at = $5 WHERE id = $1`,
          [revId, actorId, batchId, reconId, now]
        );
        releasedCount += 1;
        releasedPubUsd = roundMoney(releasedPubUsd + pubAmt);
        releasedAdvUsd = roundMoney(releasedAdvUsd + advGross);
      }

      // 2. Reject confirmed high-risk escrow holds >= 24h old
      const rejectCandidates = await client.query(
        `SELECT * FROM revenue_validations
         WHERE status = 'pending_validation'
           AND risk_score >= 70
           AND created_at <= NOW() - INTERVAL '24 hours'
         ORDER BY created_at ASC
         LIMIT 250
         FOR UPDATE SKIP LOCKED`
      );
      for (const row of rejectCandidates.rows) {
        const revId = String(row.id);
        const pubUid = String(row.publisher_id || '');
        const pubAmt = roundMoney(toNum(row.publisher_amount_usd, 0));
        if (pubUid && pubAmt > 0) {
          await client.query(
            `UPDATE users SET escrow_balance = ROUND(GREATEST(0, escrow_balance - $2)::numeric, 6), updated_at = $3 WHERE uid = $1`,
            [pubUid, pubAmt, now]
          );
        }
        await client.query(
          `UPDATE revenue_validations SET status = 'rejected', review_note = 'Auto-rejected high risk invalid traffic', reviewed_by = $2, settlement_batch_id = $3, reversed_at = $4, updated_at = $4 WHERE id = $1`,
          [revId, actorId, batchId, now]
        );
        rejectedCount += 1;
        rejectedPubUsd = roundMoney(rejectedPubUsd + pubAmt);
      }

      // 3. Audit Advertiser-Publisher ledger parity across validated ad exchange rows
      const parityRes = await client.query(
        `SELECT
           COALESCE(SUM(gross_advertiser_usd), 0) AS total_adv,
           COALESCE(SUM(publisher_amount_usd), 0) AS total_pub,
           COALESCE(SUM(platform_fee_usd), 0) AS total_fee
         FROM revenue_validations
         WHERE status = 'validated' AND advertiser_id <> ''`
      );
      const totalAdv = roundMoney(toNum(parityRes.rows[0]?.total_adv, 0));
      const totalPub = roundMoney(toNum(parityRes.rows[0]?.total_pub, 0));
      const totalFee = roundMoney(toNum(parityRes.rows[0]?.total_fee, 0));
      const reconDiff = roundMoney(totalAdv - (totalPub + totalFee));
      const reconStatus = Math.abs(reconDiff) <= 0.01 ? 'matched' : 'discrepancy_detected';

      const batchInsert = await client.query(
        `INSERT INTO revenue_settlement_batches (
          id, batch_date, trigger_source, actor_id, status,
          released_count, released_pub_usd, released_adv_usd, rejected_count, rejected_pub_usd,
          total_advertiser_spend_usd, total_publisher_net_usd, total_platform_fee_usd, reconciliation_diff_usd, reconciliation_status,
          summary_json, started_at, completed_at, created_at
        ) VALUES ($1,$2,$3,$4,'completed',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,$16,$16)
        ON CONFLICT (batch_date) DO UPDATE SET
          trigger_source = EXCLUDED.trigger_source,
          actor_id = EXCLUDED.actor_id,
          released_count = revenue_settlement_batches.released_count + EXCLUDED.released_count,
          released_pub_usd = ROUND((revenue_settlement_batches.released_pub_usd + EXCLUDED.released_pub_usd)::numeric, 6),
          released_adv_usd = ROUND((revenue_settlement_batches.released_adv_usd + EXCLUDED.released_adv_usd)::numeric, 6),
          rejected_count = revenue_settlement_batches.rejected_count + EXCLUDED.rejected_count,
          rejected_pub_usd = ROUND((revenue_settlement_batches.rejected_pub_usd + EXCLUDED.rejected_pub_usd)::numeric, 6),
          total_advertiser_spend_usd = EXCLUDED.total_advertiser_spend_usd,
          total_publisher_net_usd = EXCLUDED.total_publisher_net_usd,
          total_platform_fee_usd = EXCLUDED.total_platform_fee_usd,
          reconciliation_diff_usd = EXCLUDED.reconciliation_diff_usd,
          reconciliation_status = EXCLUDED.reconciliation_status,
          summary_json = EXCLUDED.summary_json,
          completed_at = EXCLUDED.completed_at
        RETURNING *`,
        [
          batchId,
          batchDate,
          triggerSource,
          actorId,
          releasedCount,
          releasedPubUsd,
          releasedAdvUsd,
          rejectedCount,
          rejectedPubUsd,
          totalAdv,
          totalPub,
          totalFee,
          reconDiff,
          reconStatus,
          JSON.stringify({ releasedCount, releasedPubUsd, releasedAdvUsd, rejectedCount, rejectedPubUsd, totalAdv, totalPub, totalFee, reconDiff, reconStatus }),
          now,
        ]
      );

      return {
        alreadySettled: false,
        batch: batchInsert.rows[0],
        releasedCount,
        releasedPubUsd,
        releasedAdvUsd,
        rejectedCount,
        rejectedPubUsd,
        reconciliation: {
          totalAdvertiserSpendUsd: totalAdv,
          totalPublisherNetUsd: totalPub,
          totalPlatformFeeUsd: totalFee,
          reconciliationDiffUsd: reconDiff,
          status: reconStatus,
        },
      };
    })
  );
}

export async function pgGetRevenueReconciliationReport(limit = 30): Promise<Record<string, any>> {
  const safeLimit = Math.max(5, Math.min(100, Math.trunc(limit || 30)));
  return runWithSchemaAutoHeal('pgGetRevenueReconciliationReport', async () => {
    const [batchesRes, parityRes, escrowRes, unlinkedRes, pipelineErrRes] = await Promise.all([
      query(`SELECT * FROM revenue_settlement_batches ORDER BY created_at DESC LIMIT $1`, [safeLimit]),
      query(
        `SELECT
           COALESCE(SUM(gross_advertiser_usd) FILTER (WHERE status = 'validated' AND advertiser_id <> ''), 0) AS adv_spend,
           COALESCE(SUM(publisher_amount_usd) FILTER (WHERE status = 'validated' AND advertiser_id <> ''), 0) AS pub_net,
           COALESCE(SUM(platform_fee_usd) FILTER (WHERE status = 'validated' AND advertiser_id <> ''), 0) AS platform_fee,
           COALESCE(SUM(publisher_amount_usd) FILTER (WHERE status IN ('pending_validation','under_review')), 0) AS escrow_held,
           COALESCE(SUM(publisher_amount_usd) FILTER (WHERE status IN ('rejected','reversed')), 0) AS invalid_deducted,
           COUNT(*) FILTER (WHERE status = 'validated')::int AS validated_count,
           COUNT(*) FILTER (WHERE status IN ('pending_validation','under_review'))::int AS pending_count,
           COUNT(*) FILTER (WHERE status IN ('rejected','reversed'))::int AS rejected_count
         FROM revenue_validations`
      ),
      query(
        `SELECT rv.*, u.username AS publisher_username, c.name AS campaign_name
         FROM revenue_validations rv
         LEFT JOIN users u ON u.uid = rv.publisher_id
         LEFT JOIN ad_campaigns c ON c.id = rv.campaign_id
         WHERE rv.status IN ('pending_validation', 'under_review')
         ORDER BY rv.created_at DESC
         LIMIT 50`
      ),
      query(
        `SELECT COUNT(*)::int AS cnt FROM ad_impressions WHERE is_valid = true AND COALESCE(reconciliation_id, '') = ''`
      ),
      query(
        `SELECT COUNT(*)::int AS err_cnt FROM postgres_error_logs WHERE created_at >= NOW() - INTERVAL '24 hours'`
      ),
    ]);

    const p = parityRes.rows[0] || {};
    const advSpend = roundMoney(toNum(p.adv_spend, 0));
    const pubNet = roundMoney(toNum(p.pub_net, 0));
    const platFee = roundMoney(toNum(p.platform_fee, 0));
    const diffUsd = roundMoney(advSpend - (pubNet + platFee));

    return {
      parity: {
        totalAdvertiserSpendUsd: advSpend,
        totalPublisherNetUsd: pubNet,
        totalPlatformFeeUsd: platFee,
        reconciliationDiffUsd: diffUsd,
        status: Math.abs(diffUsd) <= 0.01 ? 'matched' : 'discrepancy_detected',
        escrowHeldUsd: roundMoney(toNum(p.escrow_held, 0)),
        invalidDeductedUsd: roundMoney(toNum(p.invalid_deducted, 0)),
        validatedCount: toInt(p.validated_count, 0),
        pendingCount: toInt(p.pending_count, 0),
        rejectedCount: toInt(p.rejected_count, 0),
        legacyUnlinkedImpressions: toInt(unlinkedRes.rows[0]?.cnt, 0),
        postgresErrors24h: toInt(pipelineErrRes.rows[0]?.err_cnt, 0),
      },
      batches: batchesRes.rows,
      pendingEscrowItems: escrowRes.rows.map((r: any) => ({
        id: String(r.id),
        publisherId: String(r.publisher_id || ''),
        publisherUsername: String(r.publisher_username || ''),
        advertiserId: String(r.advertiser_id || ''),
        campaignId: String(r.campaign_id || ''),
        campaignName: String(r.campaign_name || ''),
        adUnitId: String(r.ad_unit_id || ''),
        sourceType: String(r.source_type || ''),
        grossAdvertiserUsd: toNum(r.gross_advertiser_usd, 0),
        publisherAmountUsd: toNum(r.publisher_amount_usd, 0),
        platformFeeUsd: toNum(r.platform_fee_usd, 0),
        riskScore: toInt(r.risk_score, 0),
        status: String(r.status || 'pending_validation'),
        reason: String(r.reason || ''),
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : '',
      })),
    };
  });
}








