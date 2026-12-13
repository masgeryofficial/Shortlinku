import { Pool } from 'pg';
import {
  EXPECTED_SHORTLINKU_TABLES,
  normalizePostgresConnectionString,
  resolvePostgresSslOptions,
  runPostgresMigrations,
} from './db.ts';
import {
  buildNeonConnectionDiagnostics,
  getNeonConnectionDetails,
  getPrismaPostgresConnectionDetails,
  getSupabaseConnectionDetails,
  isFailoverEnabled,
  isSyncWritesEnabled,
  maskHostname,
  probeAllDirectAndPooledEndpoints,
  validateAllDatabaseSecrets,
  type DirectPooledProbeResult,
  type NeonDiagnosticMatrix,
  type SecretValidationIssue,
} from './databaseRouter.ts';
import {
  probePrismaClientWithUrl,
  type PrismaTargetProbeResult,
} from './prismaClient.ts';
import {
  buildAdvertiserVideoAssetsDiagnosis,
  comparePrismaModelsWithLiveColumns,
  inspectSchemaVersionReadOnly,
  parseAllPrismaModels,
  type AdvertiserVideoAssetsDiagnosis,
  type PrismaTargetCompatibilitySummary,
} from './prismaSchemaAudit.ts';

export type ReplicaTargetName = 'SUPABASE' | 'PRISMA_POSTGRES';

export interface DatabaseSchemaAuditReport {
  provider: 'NEON' | 'SUPABASE' | 'PRISMA_POSTGRES';
  projectName: string;
  envVarUsed: string;
  maskedHost: string;
  configured: boolean;
  connected: boolean;
  error: string | null;
  databaseName: string | null;
  pgVersion: string | null;
  schemaVersion: string | null;
  tableCount: number;
  missingExpectedTables: string[];
  extraTables: string[];
  sequencesCount: number;
  enumsCount: number;
  viewsCount: number;
  functionsCount: number;
  triggersCount: number;
  extensions: string[];
  foreignKeysCount: number;
  indexesCount: number;
  constraintsCount: number;
  totalRows: number;
  rowCounts: Record<string, number>;
  financialIntegrity: {
    usersCount: number;
    sumAvailableBalance: number;
    sumPendingBalance: number;
    sumAdvertiserBalance: number;
    sumPromoCreditBalance: number;
    walletLedgerCount: number;
    adCampaignsCount: number;
    shortLinksCount: number;
    directLinksCount: number;
  } | null;
}

export interface ThreeDbParityRow {
  tableName: string;
  neonRows: number;
  supabaseRows: number;
  prismaRows: number;
  parityStatus: 'MATCHED' | 'DRIFT' | 'TARGET_UNCONFIGURED' | 'SOURCE_UNCONFIGURED';
}

export interface ThreeDbAuditSummary {
  auditedAt: string;
  readOnlyOnNeon: true;
  neon: DatabaseSchemaAuditReport;
  supabase: DatabaseSchemaAuditReport;
  prismaPostgres: DatabaseSchemaAuditReport;
  tableParity: ThreeDbParityRow[];
  financialParityOk: boolean | null;
  blockers: string[];
}

export interface TargetMigrationResult {
  target: ReplicaTargetName;
  dryRun: boolean;
  ok: boolean;
  blockedReason: string | null;
  schemaInitialized: boolean;
  tablesProcessed: number;
  rowsCopied: number;
  sequencesSynced: number;
  durationMs: number;
  tableDetails: Array<{
    tableName: string;
    sourceRows: number;
    copiedRows: number;
    targetRowsAfter: number;
    status: 'COPIED' | 'SKIPPED_EMPTY' | 'DRY_RUN' | 'ERROR';
    error?: string;
  }>;
  financialParityMatched: boolean | null;
}

// Dependency-safe table order (parents first, then children, then logs/analytics)
const PRIORITY_TABLE_ORDER: readonly string[] = [
  'users',
  'websites',
  'short_links',
  'direct_links',
  'ad_campaigns',
  'ad_creatives',
  'ad_campaign_daily_stats',
  'advertiser_video_assets',
  'wallet_ledger',
  'topup_requests',
  'withdrawal_requests',
  'referral_commissions',
  'link_clicks',
  'ad_impressions',
  'ad_clicks',
  'user_sessions',
  'identity_verifications',
  'seo_redirects',
  'platform_state_kv',
];

function createIsolatedPool(rawUrl: string): Pool {
  const normalized = normalizePostgresConnectionString(rawUrl);
  return new Pool({
    connectionString: normalized,
    ssl: resolvePostgresSslOptions(normalized),
    max: 4,
    connectionTimeoutMillis: 12_000,
    idleTimeoutMillis: 8_000,
    allowExitOnIdle: true,
  });
}

function isSameEndpoint(urlA: string, urlB: string): boolean {
  if (!urlA || !urlB) return false;
  if (urlA.trim() === urlB.trim()) return true;
  try {
    const a = new URL(normalizePostgresConnectionString(urlA));
    const b = new URL(normalizePostgresConnectionString(urlB));
    const hostA = a.hostname.toLowerCase().replace(/-pooler(?=\.)/, '');
    const hostB = b.hostname.toLowerCase().replace(/-pooler(?=\.)/, '');
    return hostA === hostB && a.pathname === b.pathname;
  } catch {
    return false;
  }
}

async function auditSingleEndpoint(params: {
  provider: 'NEON' | 'SUPABASE' | 'PRISMA_POSTGRES';
  projectName: string;
  envVarUsed: string;
  rawUrl: string;
  blockedReason?: string | null;
}): Promise<DatabaseSchemaAuditReport> {
  const rawUrl = String(params.rawUrl || '').trim();
  if (!rawUrl) {
    return {
      provider: params.provider,
      projectName: params.projectName,
      envVarUsed: params.envVarUsed,
      maskedHost: 'unconfigured',
      configured: false,
      connected: false,
      error: params.blockedReason || 'Connection secret belum terpasang.',
      databaseName: null,
      pgVersion: null,
      schemaVersion: null,
      tableCount: 0,
      missingExpectedTables: [...EXPECTED_SHORTLINKU_TABLES],
      extraTables: [],
      sequencesCount: 0,
      enumsCount: 0,
      viewsCount: 0,
      functionsCount: 0,
      triggersCount: 0,
      extensions: [],
      foreignKeysCount: 0,
      indexesCount: 0,
      constraintsCount: 0,
      totalRows: 0,
      rowCounts: {},
      financialIntegrity: null,
    };
  }

  if (rawUrl.startsWith('prisma+postgres://')) {
    const prismaRes = await probePrismaClientWithUrl(params.envVarUsed, rawUrl);
    return {
      provider: params.provider,
      projectName: params.projectName,
      envVarUsed: params.envVarUsed,
      maskedHost: maskHostname(rawUrl),
      configured: true,
      connected: prismaRes.connected,
      error: prismaRes.connected
        ? 'Terhubung via prisma+postgres:// (Accelerate). Tambahkan PRISMA_DIRECT_URL (postgresql://...) untuk audit DDL & pg.Pool penuh.'
        : prismaRes.error,
      databaseName: prismaRes.database,
      pgVersion: prismaRes.pgVersion,
      schemaVersion: null,
      tableCount: 0,
      missingExpectedTables: [...EXPECTED_SHORTLINKU_TABLES],
      extraTables: [],
      sequencesCount: 0,
      enumsCount: 0,
      viewsCount: 0,
      functionsCount: 0,
      triggersCount: 0,
      extensions: [],
      foreignKeysCount: 0,
      indexesCount: 0,
      constraintsCount: 0,
      totalRows: 0,
      rowCounts: {},
      financialIntegrity: null,
    };
  }

  const pool = createIsolatedPool(rawUrl);
  try {
    const info = await pool.query<{ db: string; ver: string }>(
      `SELECT current_database() AS db, split_part(version(), ',', 1) AS ver`
    );
    const tablesRes = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name ASC`
    );
    const seqRes = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM information_schema.sequences WHERE sequence_schema = 'public'`
    );
    const enumRes = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE t.typtype = 'e' AND n.nspname = 'public'`
    );
    const viewRes = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM information_schema.views WHERE table_schema = 'public'`
    );
    const funcRes = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'`
    );
    const trigRes = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM information_schema.triggers WHERE trigger_schema = 'public'`
    );
    const extRes = await pool.query<{ extname: string }>(
      `SELECT extname FROM pg_extension ORDER BY extname ASC`
    );
    const fkRes = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM information_schema.table_constraints WHERE table_schema = 'public' AND constraint_type = 'FOREIGN KEY'`
    );
    const idxRes = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM pg_indexes WHERE schemaname = 'public'`
    );
    const consRes = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM information_schema.table_constraints WHERE table_schema = 'public'`
    );

    const existingTables = tablesRes.rows.map((r) => r.table_name);
    const existingSet = new Set(existingTables);
    const expectedSet = new Set(EXPECTED_SHORTLINKU_TABLES);

    const schemaVersion = existingSet.has('platform_state_kv')
      ? await inspectSchemaVersionReadOnly(pool)
      : null;

    const rowCounts: Record<string, number> = {};
    for (const tbl of existingTables) {
      const cnt = await pool
        .query<{ c: number }>(`SELECT COUNT(*)::int AS c FROM "${tbl}"`)
        .catch(() => ({ rows: [{ c: -1 }] }));
      rowCounts[tbl] = Number(cnt.rows[0]?.c ?? -1);
    }

    let financialIntegrity: DatabaseSchemaAuditReport['financialIntegrity'] = null;
    if (existingSet.has('users')) {
      const fin = await pool
        .query<{
          users_count: number;
          sum_avail: number;
          sum_pending: number;
          sum_adv: number;
          sum_promo: number;
        }>(
          `SELECT
            COUNT(*)::int AS users_count,
            COALESCE(SUM(available_balance), 0)::float8 AS sum_avail,
            COALESCE(SUM(pending_balance), 0)::float8 AS sum_pending,
            COALESCE(SUM(advertiser_balance), 0)::float8 AS sum_adv,
            COALESCE(SUM(promo_credit_balance), 0)::float8 AS sum_promo
          FROM users`
        )
        .catch(() => null);
      if (fin?.rows?.[0]) {
        financialIntegrity = {
          usersCount: Number(fin.rows[0].users_count || 0),
          sumAvailableBalance: Number(fin.rows[0].sum_avail || 0),
          sumPendingBalance: Number(fin.rows[0].sum_pending || 0),
          sumAdvertiserBalance: Number(fin.rows[0].sum_adv || 0),
          sumPromoCreditBalance: Number(fin.rows[0].sum_promo || 0),
          walletLedgerCount: rowCounts['wallet_ledger'] ?? 0,
          adCampaignsCount: rowCounts['ad_campaigns'] ?? 0,
          shortLinksCount: rowCounts['short_links'] ?? 0,
          directLinksCount: rowCounts['direct_links'] ?? 0,
        };
      }
    }

    return {
      provider: params.provider,
      projectName: params.projectName,
      envVarUsed: params.envVarUsed,
      maskedHost: maskHostname(rawUrl),
      configured: true,
      connected: true,
      error: null,
      databaseName: info.rows[0]?.db || null,
      pgVersion: info.rows[0]?.ver || null,
      schemaVersion,
      tableCount: existingTables.length,
      missingExpectedTables: EXPECTED_SHORTLINKU_TABLES.filter((t) => !existingSet.has(t)),
      extraTables: existingTables.filter((t) => !expectedSet.has(t)),
      sequencesCount: Number(seqRes.rows[0]?.cnt || 0),
      enumsCount: Number(enumRes.rows[0]?.cnt || 0),
      viewsCount: Number(viewRes.rows[0]?.cnt || 0),
      functionsCount: Number(funcRes.rows[0]?.cnt || 0),
      triggersCount: Number(trigRes.rows[0]?.cnt || 0),
      extensions: extRes.rows.map((r) => r.extname),
      foreignKeysCount: Number(fkRes.rows[0]?.cnt || 0),
      indexesCount: Number(idxRes.rows[0]?.cnt || 0),
      constraintsCount: Number(consRes.rows[0]?.cnt || 0),
      totalRows: Object.values(rowCounts).reduce((a, b) => a + (b > 0 ? b : 0), 0),
      rowCounts,
      financialIntegrity,
    };
  } catch (err: any) {
    return {
      provider: params.provider,
      projectName: params.projectName,
      envVarUsed: params.envVarUsed,
      maskedHost: maskHostname(rawUrl),
      configured: true,
      connected: false,
      error: String(err?.message || err).replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED_DB_URL]'),
      databaseName: null,
      pgVersion: null,
      schemaVersion: null,
      tableCount: 0,
      missingExpectedTables: [...EXPECTED_SHORTLINKU_TABLES],
      extraTables: [],
      sequencesCount: 0,
      enumsCount: 0,
      viewsCount: 0,
      functionsCount: 0,
      triggersCount: 0,
      extensions: [],
      foreignKeysCount: 0,
      indexesCount: 0,
      constraintsCount: 0,
      totalRows: 0,
      rowCounts: {},
      financialIntegrity: null,
    };
  } finally {
    await pool.end().catch(() => {});
  }
}

export async function auditThreeDatabases(options?: {
  allowDirectProdNeonRead?: boolean;
}): Promise<ThreeDbAuditSummary> {
  const neonCfg = getNeonConnectionDetails();
  const neonUrl =
    !neonCfg.url && options?.allowDirectProdNeonRead && process.env.DATABASE_URL
      ? String(process.env.DATABASE_URL).trim()
      : neonCfg.url;
  const neonEnvVar =
    !neonCfg.url && options?.allowDirectProdNeonRead && process.env.DATABASE_URL
      ? 'DATABASE_URL'
      : neonCfg.envVarUsed;

  const supaCfg = getSupabaseConnectionDetails();
  const prismaCfg = getPrismaPostgresConnectionDetails();

  const [neon, supabase, prismaPostgres] = await Promise.all([
    auditSingleEndpoint({
      provider: 'NEON',
      projectName: 'shortlinku_production',
      envVarUsed: neonEnvVar,
      rawUrl: neonUrl,
      blockedReason: neonCfg.blockedReason,
    }),
    auditSingleEndpoint({
      provider: 'SUPABASE',
      projectName: 'shortlinku-production',
      envVarUsed: supaCfg.envVarUsed,
      rawUrl: supaCfg.url,
    }),
    auditSingleEndpoint({
      provider: 'PRISMA_POSTGRES',
      projectName: 'prisma-postgres-emerald-compass',
      envVarUsed: prismaCfg.envVarUsed,
      rawUrl: prismaCfg.url,
    }),
  ]);

  const allTableNames = Array.from(
    new Set([
      ...EXPECTED_SHORTLINKU_TABLES,
      ...Object.keys(neon.rowCounts),
      ...Object.keys(supabase.rowCounts),
      ...Object.keys(prismaPostgres.rowCounts),
    ])
  ).sort();

  const tableParity: ThreeDbParityRow[] = allTableNames.map((tableName) => {
    const neonRows = neon.connected ? neon.rowCounts[tableName] ?? 0 : -1;
    const supabaseRows = supabase.connected ? supabase.rowCounts[tableName] ?? 0 : -1;
    const prismaRows = prismaPostgres.connected ? prismaPostgres.rowCounts[tableName] ?? 0 : -1;

    let parityStatus: ThreeDbParityRow['parityStatus'] = 'MATCHED';
    if (!neon.connected) {
      parityStatus = 'SOURCE_UNCONFIGURED';
    } else if (!supabase.connected || !prismaPostgres.connected) {
      parityStatus = 'TARGET_UNCONFIGURED';
    } else if (neonRows !== supabaseRows || neonRows !== prismaRows) {
      parityStatus = 'DRIFT';
    }

    return { tableName, neonRows, supabaseRows, prismaRows, parityStatus };
  });

  const blockers: string[] = [];
  if (!neon.connected) blockers.push(`Neon (${neon.envVarUsed}): ${neon.error || 'tidak terhubung'}`);
  if (!supabase.connected) blockers.push(`Supabase (${supabase.envVarUsed}): ${supabase.error || 'tidak terhubung'}`);
  if (!prismaPostgres.connected) {
    blockers.push(`Prisma Postgres (${prismaPostgres.envVarUsed}): ${prismaPostgres.error || 'tidak terhubung'}`);
  }

  let financialParityOk: boolean | null = null;
  if (neon.financialIntegrity && supabase.financialIntegrity && prismaPostgres.financialIntegrity) {
    const n = neon.financialIntegrity;
    const s = supabase.financialIntegrity;
    const p = prismaPostgres.financialIntegrity;
    financialParityOk =
      n.usersCount === s.usersCount &&
      n.usersCount === p.usersCount &&
      Math.abs(n.sumAvailableBalance - s.sumAvailableBalance) < 0.0001 &&
      Math.abs(n.sumAvailableBalance - p.sumAvailableBalance) < 0.0001 &&
      Math.abs(n.sumAdvertiserBalance - s.sumAdvertiserBalance) < 0.0001 &&
      Math.abs(n.sumAdvertiserBalance - p.sumAdvertiserBalance) < 0.0001;
  }

  return {
    auditedAt: new Date().toISOString(),
    readOnlyOnNeon: true,
    neon,
    supabase,
    prismaPostgres,
    tableParity,
    financialParityOk,
    blockers,
  };
}

function getOrderedMigrationTables(sourceTables: string[]): string[] {
  const sourceSet = new Set(sourceTables);
  const ordered: string[] = [];
  for (const t of PRIORITY_TABLE_ORDER) {
    if (sourceSet.has(t)) {
      ordered.push(t);
      sourceSet.delete(t);
    }
  }
  for (const t of EXPECTED_SHORTLINKU_TABLES) {
    if (sourceSet.has(t)) {
      ordered.push(t);
      sourceSet.delete(t);
    }
  }
  for (const remaining of Array.from(sourceSet).sort()) {
    ordered.push(remaining);
  }
  return ordered;
}

/**
 * Safely migrate schema + data from Neon (strictly READ-ONLY) to Supabase or Prisma Postgres.
 * Uses idempotent ON CONFLICT DO NOTHING batch inserts, preserving IDs, timestamps, FKs, and balances.
 */
export async function migrateNeonToTarget(options: {
  target: ReplicaTargetName;
  sourceUrlOverride?: string;
  dryRun?: boolean;
  batchSize?: number;
}): Promise<TargetMigrationResult> {
  const startedAt = Date.now();
  const dryRun = Boolean(options.dryRun);
  const batchSize = Math.max(50, Math.min(options.batchSize || 400, 1000));

  const neonCfg = getNeonConnectionDetails();
  const sourceUrl = String(
    options.sourceUrlOverride || neonCfg.url || process.env.DATABASE_URL || ''
  ).trim();

  const targetCfg =
    options.target === 'SUPABASE'
      ? getSupabaseConnectionDetails()
      : getPrismaPostgresConnectionDetails();
  const targetUrl = targetCfg.url;

  if (!sourceUrl) {
    return {
      target: options.target,
      dryRun,
      ok: false,
      blockedReason: 'Sumber Neon PostgreSQL belum terpasang (DATABASE_URL / DATABASE_URL_PREVIEW kosong).',
      schemaInitialized: false,
      tablesProcessed: 0,
      rowsCopied: 0,
      sequencesSynced: 0,
      durationMs: Date.now() - startedAt,
      tableDetails: [],
      financialParityMatched: null,
    };
  }

  if (!targetUrl) {
    return {
      target: options.target,
      dryRun,
      ok: false,
      blockedReason:
        options.target === 'SUPABASE'
          ? 'SUPABASE_DATABASE_URL / SUPABASE_DATABASE_URL_POOLED belum dikonfigurasi.'
          : 'PRISMA_DIRECT_URL / PRISMA_DATABASE_URL belum dikonfigurasi.',
      schemaInitialized: false,
      tablesProcessed: 0,
      rowsCopied: 0,
      sequencesSynced: 0,
      durationMs: Date.now() - startedAt,
      tableDetails: [],
      financialParityMatched: null,
    };
  }

  // Absolute protection: NEVER allow target to match Neon Production or source
  const prodUrl = String(process.env.DATABASE_URL || '').trim();
  if (isSameEndpoint(targetUrl, sourceUrl) || (prodUrl && isSameEndpoint(targetUrl, prodUrl))) {
    return {
      target: options.target,
      dryRun,
      ok: false,
      blockedReason:
        'DIBLOKIR OLEH PROTECTION GUARD: Target migrasi menunjuk ke endpoint/database Neon Production yang sama.',
      schemaInitialized: false,
      tablesProcessed: 0,
      rowsCopied: 0,
      sequencesSynced: 0,
      durationMs: Date.now() - startedAt,
      tableDetails: [],
      financialParityMatched: null,
    };
  }

  const sourcePool = createIsolatedPool(sourceUrl);
  const targetPool = createIsolatedPool(targetUrl);
  const tableDetails: TargetMigrationResult['tableDetails'] = [];
  let totalCopied = 0;
  let sequencesSynced = 0;
  let schemaInitialized = false;

  try {
    // 1. Initialize additive schema ONLY on target database (never on Neon!)
    if (!dryRun) {
      await runPostgresMigrations(targetPool);
      schemaInitialized = true;
    }

    // 2. Discover tables on Neon (READ-ONLY)
    const tablesRes = await sourcePool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name ASC`
    );
    const orderedTables = getOrderedMigrationTables(tablesRes.rows.map((r) => r.table_name));

    for (const tableName of orderedTables) {
      try {
        const cntRes = await sourcePool.query<{ c: number }>(`SELECT COUNT(*)::int AS c FROM "${tableName}"`);
        const sourceRows = Number(cntRes.rows[0]?.c || 0);

        if (sourceRows === 0) {
          tableDetails.push({
            tableName,
            sourceRows: 0,
            copiedRows: 0,
            targetRowsAfter: 0,
            status: 'SKIPPED_EMPTY',
          });
          continue;
        }

        if (dryRun) {
          tableDetails.push({
            tableName,
            sourceRows,
            copiedRows: 0,
            targetRowsAfter: 0,
            status: 'DRY_RUN',
          });
          continue;
        }

        // Inspect columns & PKs to support idempotent ordering + ON CONFLICT DO NOTHING
        const colRes = await sourcePool.query<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position ASC`,
          [tableName]
        );
        const columns = colRes.rows.map((r) => r.column_name);
        if (columns.length === 0) continue;

        const targetColRes = await targetPool.query<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
          [tableName]
        );
        const targetColSet = new Set(targetColRes.rows.map((r) => r.column_name));
        const commonColumns = columns.filter((c) => targetColSet.has(c));
        if (commonColumns.length === 0) continue;

        const orderCol = commonColumns.includes('id')
          ? '"id"'
          : commonColumns.includes('created_at')
          ? '"created_at"'
          : `"${commonColumns[0]}"`;

        let tableCopied = 0;
        for (let offset = 0; offset < sourceRows; offset += batchSize) {
          const selectColsSql = commonColumns.map((c) => `"${c}"`).join(', ');
          const batchRes = await sourcePool.query(
            `SELECT ${selectColsSql} FROM "${tableName}" ORDER BY ${orderCol} ASC LIMIT $1 OFFSET $2`,
            [batchSize, offset]
          );
          if (batchRes.rows.length === 0) break;

          const placeholders: string[] = [];
          const values: any[] = [];
          let paramIdx = 1;

          for (const row of batchRes.rows) {
            const rowPlaceholders: string[] = [];
            for (const col of commonColumns) {
              rowPlaceholders.push(`$${paramIdx++}`);
              const val = row[col];
              values.push(val === undefined ? null : val);
            }
            placeholders.push(`(${rowPlaceholders.join(', ')})`);
          }

          const insertSql = `INSERT INTO "${tableName}" (${selectColsSql}) VALUES ${placeholders.join(', ')} ON CONFLICT DO NOTHING`;
          const ins = await targetPool.query(insertSql, values);
          tableCopied += Number(ins.rowCount || 0);
        }

        const targetCountRes = await targetPool.query<{ c: number }>(
          `SELECT COUNT(*)::int AS c FROM "${tableName}"`
        );
        totalCopied += tableCopied;
        tableDetails.push({
          tableName,
          sourceRows,
          copiedRows: tableCopied,
          targetRowsAfter: Number(targetCountRes.rows[0]?.c || 0),
          status: 'COPIED',
        });
      } catch (tblErr: any) {
        tableDetails.push({
          tableName,
          sourceRows: -1,
          copiedRows: 0,
          targetRowsAfter: -1,
          status: 'ERROR',
          error: String(tblErr?.message || tblErr).slice(0, 200),
        });
      }
    }

    // 3. Synchronize sequences on target so future serial inserts never collide
    if (!dryRun) {
      const serialCols = await targetPool
        .query<{ table_name: string; column_name: string; seq_name: string }>(
          `SELECT table_name, column_name, pg_get_serial_sequence(format('%I.%I', table_schema, table_name), column_name) AS seq_name
           FROM information_schema.columns
           WHERE table_schema = 'public'
             AND pg_get_serial_sequence(format('%I.%I', table_schema, table_name), column_name) IS NOT NULL`
        )
        .catch(() => ({ rows: [] as Array<{ table_name: string; column_name: string; seq_name: string }> }));

      for (const s of serialCols.rows) {
        if (!s.seq_name) continue;
        await targetPool
          .query(
            `SELECT setval($1, GREATEST(COALESCE((SELECT MAX("${s.column_name}") FROM "${s.table_name}"), 1), 1), true)`,
            [s.seq_name]
          )
          .then(() => {
            sequencesSynced++;
          })
          .catch(() => {});
      }
    }

    return {
      target: options.target,
      dryRun,
      ok: tableDetails.every((d) => d.status !== 'ERROR'),
      blockedReason: null,
      schemaInitialized,
      tablesProcessed: tableDetails.length,
      rowsCopied: totalCopied,
      sequencesSynced,
      durationMs: Date.now() - startedAt,
      tableDetails,
      financialParityMatched: null,
    };
  } catch (err: any) {
    return {
      target: options.target,
      dryRun,
      ok: false,
      blockedReason: String(err?.message || err).replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED_DB_URL]'),
      schemaInitialized,
      tablesProcessed: tableDetails.length,
      rowsCopied: totalCopied,
      sequencesSynced,
      durationMs: Date.now() - startedAt,
      tableDetails,
      financialParityMatched: null,
    };
  } finally {
    await sourcePool.end().catch(() => {});
    await targetPool.end().catch(() => {});
  }
}

export interface SchemaCompatibilityDiff {
  tableName: string;
  neonColumnCount: number;
  supabaseColumnCount: number;
  prismaColumnCount: number;
  missingInSupabase: string[];
  missingInPrisma: string[];
  typeMismatches: string[];
}

export interface ComprehensiveThreeDbAuditReport {
  auditedAt: string;
  readOnlyOnNeon: true;
  cutoverActive: false;
  syncWritesEnabled: boolean;
  failoverEnabled: boolean;
  secretValidation: {
    previewIsolatedFromProduction: boolean;
    summary: { ok: number; warnings: number; errors: number };
    items: SecretValidationIssue[];
  };
  neonDiagnostics: NeonDiagnosticMatrix;
  directAndPooledProbes: DirectPooledProbeResult[];
  prismaOrmAudit: {
    prismaVersion: string;
    modelCount: number;
    coreModelCount: number;
    replicationModelCount: number;
    adapter: string;
    targets: PrismaTargetProbeResult[];
    modelCompatibility: PrismaTargetCompatibilitySummary[];
  };
  advertiserVideoAssetsDiagnosis: AdvertiserVideoAssetsDiagnosis;
  schemaComparison: {
    neonProduction: DatabaseSchemaAuditReport;
    neonPreview: DatabaseSchemaAuditReport;
    neonDevelopment: DatabaseSchemaAuditReport;
    supabase: DatabaseSchemaAuditReport;
    prismaPostgres: DatabaseSchemaAuditReport;
    columnCompatibilityIssues: SchemaCompatibilityDiff[];
    pgVersionCompatibility: {
      neonProd: string | null;
      neonDev: string | null;
      supabase: string | null;
      prismaPostgres: string | null;
      compatible: boolean;
    };
  };
  tableParity: ThreeDbParityRow[];
  financialParityOk: boolean | null;
  previewMigrationReadiness: {
    readyForPreviewDryRun: boolean;
    readyForPreviewExecute: boolean;
    blockers: string[];
    warnings: string[];
    remediationSteps: Array<{ secretKey: string; issue: string; fixAction: string }>;
  };
}

async function fetchColumnMap(rawUrl: string): Promise<Map<string, Map<string, string>>> {
  const result = new Map<string, Map<string, string>>();
  if (!rawUrl || rawUrl.startsWith('prisma+postgres://')) return result;
  const pool = createIsolatedPool(rawUrl);
  try {
    const res = await pool.query<{ table_name: string; column_name: string; data_type: string }>(
      `SELECT table_name, column_name, data_type
       FROM information_schema.columns
       WHERE table_schema = 'public'
       ORDER BY table_name, ordinal_position`
    );
    for (const r of res.rows) {
      let tbl = result.get(r.table_name);
      if (!tbl) {
        tbl = new Map<string, string>();
        result.set(r.table_name, tbl);
      }
      tbl.set(r.column_name, r.data_type);
    }
  } catch {
    // ignore unreachable endpoint
  } finally {
    await pool.end().catch(() => {});
  }
  return result;
}

export async function runComprehensiveThreeDbAudit(): Promise<ComprehensiveThreeDbAuditReport> {
  const secretValidation = validateAllDatabaseSecrets();
  const neonDiagnostics = buildNeonConnectionDiagnostics();
  const prodUrl = String(process.env.DATABASE_URL || '').trim();
  const previewUrl = String(process.env.DATABASE_URL_PREVIEW || '').trim();
  const devUrl = String(process.env.DATABASE_URL_DEVELOPMENT || '').trim();
  const supaCfg = getSupabaseConnectionDetails();
  const prismaCfg = getPrismaPostgresConnectionDetails();

  const [directAndPooledProbes, prismaProbes, schemaReports, colMaps] = await Promise.all([
    probeAllDirectAndPooledEndpoints(),
    Promise.all([
      probePrismaClientWithUrl('neon_production (DATABASE_URL)', prodUrl),
      probePrismaClientWithUrl('neon_preview (DATABASE_URL_PREVIEW)', previewUrl),
      probePrismaClientWithUrl('neon_development (DATABASE_URL_DEVELOPMENT)', devUrl),
      probePrismaClientWithUrl(`supabase (${supaCfg.envVarUsed})`, supaCfg.url),
      probePrismaClientWithUrl('prisma_postgres_runtime (PRISMA_DATABASE_URL)', String(process.env.PRISMA_DATABASE_URL || '').trim()),
      probePrismaClientWithUrl('prisma_postgres_direct (PRISMA_DIRECT_URL)', String(process.env.PRISMA_DIRECT_URL || '').trim()),
    ]),
    Promise.all([
      auditSingleEndpoint({
        provider: 'NEON',
        projectName: 'shortlinku_production (branch: production)',
        envVarUsed: 'DATABASE_URL',
        rawUrl: prodUrl,
      }),
      auditSingleEndpoint({
        provider: 'NEON',
        projectName: 'shortlinku_production (branch: preview)',
        envVarUsed: 'DATABASE_URL_PREVIEW',
        rawUrl: previewUrl,
      }),
      auditSingleEndpoint({
        provider: 'NEON',
        projectName: 'shortlinku_production (branch: development)',
        envVarUsed: 'DATABASE_URL_DEVELOPMENT',
        rawUrl: devUrl,
      }),
      auditSingleEndpoint({
        provider: 'SUPABASE',
        projectName: 'shortlinku-production',
        envVarUsed: supaCfg.envVarUsed,
        rawUrl: supaCfg.url,
      }),
      auditSingleEndpoint({
        provider: 'PRISMA_POSTGRES',
        projectName: 'prisma-postgres-emerald-compass',
        envVarUsed: prismaCfg.envVarUsed,
        rawUrl: prismaCfg.url,
      }),
    ]),
    Promise.all([
      fetchColumnMap(prodUrl),
      fetchColumnMap(devUrl),
      fetchColumnMap(supaCfg.url),
      fetchColumnMap(prismaCfg.url),
    ]),
  ]);

  const [neonProduction, neonPreview, neonDevelopment, supabase, prismaPostgres] = schemaReports;
  const [neonCols, neonDevCols, supaCols, prismaCols] = colMaps;

  const parsedModels = parseAllPrismaModels();
  const coreModelCount = parsedModels.filter((m) => m.category === 'CORE_55').length;
  const replicationModelCount = parsedModels.filter((m) => m.category === 'REPLICATION_OUTBOX_8').length;

  const modelCompatibility: PrismaTargetCompatibilitySummary[] = [
    comparePrismaModelsWithLiveColumns({
      targetKey: 'neon_production',
      label: 'Neon Production (DATABASE_URL)',
      connected: neonProduction.connected,
      pgVersion: neonProduction.pgVersion,
      liveColumnsByTable: neonCols,
    }),
    comparePrismaModelsWithLiveColumns({
      targetKey: 'neon_development',
      label: 'Neon Development (DATABASE_URL_DEVELOPMENT)',
      connected: neonDevelopment.connected,
      pgVersion: neonDevelopment.pgVersion,
      liveColumnsByTable: neonDevCols,
    }),
    comparePrismaModelsWithLiveColumns({
      targetKey: 'supabase',
      label: `Supabase (${supaCfg.envVarUsed})`,
      connected: supabase.connected,
      pgVersion: supabase.pgVersion,
      liveColumnsByTable: supaCols,
    }),
    comparePrismaModelsWithLiveColumns({
      targetKey: 'prisma_postgres',
      label: `Vercel Prisma Postgres (${prismaCfg.envVarUsed})`,
      connected: prismaPostgres.connected,
      pgVersion: prismaPostgres.pgVersion,
      liveColumnsByTable: prismaCols,
    }),
  ];

  const advertiserVideoAssetsDiagnosis = buildAdvertiserVideoAssetsDiagnosis({
    neonDevConnected: neonDevelopment.connected,
    neonDevTableCount: neonDevelopment.tableCount,
    neonDevSchemaVersion: neonDevelopment.schemaVersion,
    neonDevHasTable: !neonDevelopment.missingExpectedTables.includes('advertiser_video_assets'),
  });

  const columnCompatibilityIssues: SchemaCompatibilityDiff[] = [];
  if (neonCols.size > 0) {
    for (const tableName of EXPECTED_SHORTLINKU_TABLES) {
      const nMap = neonCols.get(tableName);
      if (!nMap) continue;
      const sMap = supaCols.get(tableName);
      const pMap = prismaCols.get(tableName);
      const missingInSupabase: string[] = [];
      const missingInPrisma: string[] = [];
      const typeMismatches: string[] = [];

      for (const [col, dtype] of nMap.entries()) {
        if (supaCols.size > 0) {
          if (!sMap || !sMap.has(col)) missingInSupabase.push(col);
          else if (sMap.get(col) !== dtype) typeMismatches.push(`supabase.${col}: ${sMap.get(col)} != ${dtype}`);
        }
        if (prismaCols.size > 0) {
          if (!pMap || !pMap.has(col)) missingInPrisma.push(col);
          else if (pMap.get(col) !== dtype) typeMismatches.push(`prisma.${col}: ${pMap.get(col)} != ${dtype}`);
        }
      }

      if (missingInSupabase.length || missingInPrisma.length || typeMismatches.length) {
        columnCompatibilityIssues.push({
          tableName,
          neonColumnCount: nMap.size,
          supabaseColumnCount: sMap?.size || 0,
          prismaColumnCount: pMap?.size || 0,
          missingInSupabase,
          missingInPrisma,
          typeMismatches,
        });
      }
    }
  }

  const allTableNames = Array.from(
    new Set([
      ...EXPECTED_SHORTLINKU_TABLES,
      ...Object.keys(neonProduction.rowCounts),
      ...Object.keys(supabase.rowCounts),
      ...Object.keys(prismaPostgres.rowCounts),
    ])
  ).sort();

  const tableParity: ThreeDbParityRow[] = allTableNames.map((tableName) => {
    const neonRows = neonProduction.connected ? neonProduction.rowCounts[tableName] ?? 0 : -1;
    const supabaseRows = supabase.connected ? supabase.rowCounts[tableName] ?? 0 : -1;
    const prismaRows = prismaPostgres.connected ? prismaPostgres.rowCounts[tableName] ?? 0 : -1;

    let parityStatus: ThreeDbParityRow['parityStatus'] = 'MATCHED';
    if (!neonProduction.connected) parityStatus = 'SOURCE_UNCONFIGURED';
    else if (!supabase.connected || !prismaPostgres.connected) parityStatus = 'TARGET_UNCONFIGURED';
    else if (neonRows !== supabaseRows || neonRows !== prismaRows) parityStatus = 'DRIFT';

    return { tableName, neonRows, supabaseRows, prismaRows, parityStatus };
  });

  let financialParityOk: boolean | null = null;
  if (neonProduction.financialIntegrity && supabase.financialIntegrity && prismaPostgres.financialIntegrity) {
    const n = neonProduction.financialIntegrity;
    const s = supabase.financialIntegrity;
    const p = prismaPostgres.financialIntegrity;
    financialParityOk =
      n.usersCount === s.usersCount &&
      n.usersCount === p.usersCount &&
      Math.abs(n.sumAvailableBalance - s.sumAvailableBalance) < 0.0001 &&
      Math.abs(n.sumAvailableBalance - p.sumAvailableBalance) < 0.0001 &&
      Math.abs(n.sumAdvertiserBalance - s.sumAdvertiserBalance) < 0.0001 &&
      Math.abs(n.sumAdvertiserBalance - p.sumAdvertiserBalance) < 0.0001;
  }

  const blockers: string[] = [];
  const warnings: string[] = [];
  const remediationSteps: Array<{ secretKey: string; issue: string; fixAction: string }> = [];

  for (const s of secretValidation.items) {
    if (s.severity === 'ERROR') {
      blockers.push(`${s.key}: ${s.issue}`);
      if (s.issue && s.fixGuidance) {
        remediationSteps.push({ secretKey: s.key, issue: s.issue, fixAction: s.fixGuidance });
      }
    } else if (s.severity === 'WARNING') {
      warnings.push(`${s.key}: ${s.issue}`);
      if (s.issue && s.fixGuidance) {
        remediationSteps.push({ secretKey: s.key, issue: s.issue, fixAction: s.fixGuidance });
      }
    }
  }

  for (const p of directAndPooledProbes) {
    if (p.configured && !p.connected) {
      const line = `${p.envVar} (${p.mode}): ${p.error}`;
      if (p.envVar === 'DATABASE_URL_PREVIEW' || p.envVar === 'DATABASE_URL_DEVELOPMENT') {
        blockers.push(line);
        remediationSteps.push({
          secretKey: p.envVar,
          issue: p.error || 'Koneksi gagal',
          fixAction:
            (p.error || '').includes('28P01')
              ? `Reset atau salin ulang password user/branch pada Neon Console untuk ${p.envVar}, lalu simpan ulang Secret di Google AI Studio & Vercel Preview.`
              : `Periksa host, port, dan sslmode=require untuk ${p.envVar}.`,
        });
      } else {
        blockers.push(line);
        remediationSteps.push({
          secretKey: p.envVar,
          issue: p.error || 'Koneksi gagal',
          fixAction: `Verifikasi connection string ${p.envVar} langsung dari dashboard ${p.provider}.`,
        });
      }
    }
  }

  const probeById = new Map(directAndPooledProbes.map((p) => [p.id, p]));
  const neonProdPooledOk = Boolean(probeById.get('neon_prod_pooled')?.connected);
  const neonProdDirectOk = Boolean(probeById.get('neon_prod_direct')?.connected);
  const neonPreviewOk = Boolean(probeById.get('neon_preview')?.connected);
  const supaDirectOk = Boolean(probeById.get('supabase_direct')?.connected);
  const supaPooledOk = Boolean(probeById.get('supabase_pooled')?.connected);
  const supaRestOk = Boolean(probeById.get('supabase_rest')?.connected);
  const prismaRuntimeOk = Boolean(probeById.get('prisma_runtime')?.connected);
  const prismaDirectOk = Boolean(probeById.get('prisma_direct')?.connected);
  const prismaOrmRequiredOk = prismaProbes
    .filter((t) =>
      t.target.startsWith('neon_production') ||
      t.target.startsWith('neon_preview') ||
      t.target.startsWith('supabase') ||
      t.target.startsWith('prisma_postgres')
    )
    .every((t) => t.connected && t.select1Ok);

  const allMandatoryPass =
    neonProduction.connected &&
    neonProdPooledOk &&
    neonProdDirectOk &&
    neonPreviewOk &&
    supaDirectOk &&
    supaPooledOk &&
    supaRestOk &&
    prismaRuntimeOk &&
    prismaDirectOk &&
    prismaOrmRequiredOk &&
    secretValidation.previewIsolatedFromProduction &&
    neonDiagnostics.previewIsolatedFromProduction;

  return {
    auditedAt: new Date().toISOString(),
    readOnlyOnNeon: true,
    cutoverActive: false,
    syncWritesEnabled: isSyncWritesEnabled(),
    failoverEnabled: isFailoverEnabled(),
    secretValidation,
    neonDiagnostics,
    directAndPooledProbes,
    prismaOrmAudit: {
      prismaVersion: '8.0.0-rc.41',
      modelCount: parsedModels.length || 63,
      coreModelCount,
      replicationModelCount,
      adapter: 'service-declaration (Prisma ORM 8)',
      targets: prismaProbes,
      modelCompatibility,
    },
    advertiserVideoAssetsDiagnosis,
    schemaComparison: {
      neonProduction,
      neonPreview,
      neonDevelopment,
      supabase,
      prismaPostgres,
      columnCompatibilityIssues,
      pgVersionCompatibility: {
        neonProd: neonProduction.pgVersion,
        neonDev: neonDevelopment.pgVersion,
        supabase: supabase.pgVersion,
        prismaPostgres: prismaPostgres.pgVersion,
        compatible: Boolean(
          (neonProduction.pgVersion || neonDevelopment.pgVersion) && (supabase.pgVersion || prismaPostgres.pgVersion)
        ),
      },
    },
    tableParity,
    financialParityOk,
    previewMigrationReadiness: {
      readyForPreviewDryRun: allMandatoryPass,
      readyForPreviewExecute: allMandatoryPass && neonDiagnostics.previewIsolatedFromDevelopment,
      blockers,
      warnings,
      remediationSteps,
    },
  };
}

/**
 * Strips any per-table row breakdown or financial balances so /api/healthz?audit3db=1
 * remains safe for diagnostic reading without exposing user/financial records.
 */
export function buildSanitizedHealthAuditReport(full: ComprehensiveThreeDbAuditReport) {
  const summarizeSchema = (s: DatabaseSchemaAuditReport) => ({
    provider: s.provider,
    projectName: s.projectName,
    envVarUsed: s.envVarUsed,
    maskedHost: s.maskedHost,
    configured: s.configured,
    connected: s.connected,
    error: s.error,
    databaseName: s.databaseName,
    pgVersion: s.pgVersion,
    schemaVersion: s.schemaVersion,
    tableCount: s.tableCount,
    missingExpectedTablesCount: s.missingExpectedTables.length,
    missingExpectedTables: s.missingExpectedTables.slice(0, 15),
    extraTablesCount: s.extraTables.length,
    sequencesCount: s.sequencesCount,
    enumsCount: s.enumsCount,
    viewsCount: s.viewsCount,
    functionsCount: s.functionsCount,
    triggersCount: s.triggersCount,
    extensions: s.extensions,
    foreignKeysCount: s.foreignKeysCount,
    indexesCount: s.indexesCount,
    constraintsCount: s.constraintsCount,
  });

  return {
    auditedAt: full.auditedAt,
    readOnlyOnNeon: full.readOnlyOnNeon,
    cutoverActive: full.cutoverActive,
    syncWritesEnabled: full.syncWritesEnabled,
    failoverEnabled: full.failoverEnabled,
    secretValidation: full.secretValidation,
    neonDiagnostics: full.neonDiagnostics,
    directAndPooledProbes: full.directAndPooledProbes,
    prismaOrmAudit: full.prismaOrmAudit,
    advertiserVideoAssetsDiagnosis: full.advertiserVideoAssetsDiagnosis,
    schemaComparison: {
      neonProduction: summarizeSchema(full.schemaComparison.neonProduction),
      neonPreview: summarizeSchema(full.schemaComparison.neonPreview),
      neonDevelopment: summarizeSchema(full.schemaComparison.neonDevelopment),
      supabase: summarizeSchema(full.schemaComparison.supabase),
      prismaPostgres: summarizeSchema(full.schemaComparison.prismaPostgres),
      columnCompatibilityIssuesCount: full.schemaComparison.columnCompatibilityIssues.length,
      columnCompatibilityIssues: full.schemaComparison.columnCompatibilityIssues.slice(0, 20),
      pgVersionCompatibility: full.schemaComparison.pgVersionCompatibility,
    },
    previewMigrationReadiness: full.previewMigrationReadiness,
  };
}

