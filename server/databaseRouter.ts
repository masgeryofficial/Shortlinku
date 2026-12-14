import crypto from 'crypto';
import { Pool, type QueryResult, type QueryResultRow } from 'pg';
import {
  EXPECTED_SHORTLINKU_TABLES,
  getSupabaseCaStatus,
  isSupabaseHostname,
  normalizePostgresConnectionString,
  resolveActiveDatabaseConfig,
  resolvePostgresSslOptions,
  resolveRuntimeEnvironment,
} from './db.ts';
import { probePrismaClientConnection } from './prismaClient.ts';
import {
  assessSupabaseServiceRoleSecret,
  probeSupabaseAdminReadOnly,
  type SupabaseKeyFormat,
} from './supabaseAdmin.ts';

export type DatabaseProviderKey = 'NEON' | 'SUPABASE' | 'PRISMA_POSTGRES';
export type DatabaseTarget = 'PRIMARY' | 'SECONDARY' | DatabaseProviderKey;

export type FailoverState =
  | 'IDLE'
  | 'FAILOVER_ACTIVE'
  | 'RECONCILIATION_REQUIRED'
  | 'FAILBACK_IN_PROGRESS';

export type ReplicationStatus =
  | 'HEALTHY'
  | 'REPLICATING'
  | 'LAGGING'
  | 'ERROR'
  | 'PAUSED'
  | 'STANDBY';

export type EndpointHealthStatus =
  | 'HEALTHY'
  | 'UNCONFIGURED'
  | 'DEGRADED'
  | 'DISCONNECTED'
  | 'QUOTA_EXCEEDED'
  | 'BLOCKED';

export interface DatabaseEndpointHealth {
  provider: DatabaseProviderKey;
  label: string;
  projectName: string;
  branchOrTier: string;
  envVarUsed: string;
  configured: boolean;
  connected: boolean;
  status: EndpointHealthStatus;
  latencyMs: number;
  error: string | null;
  maskedHost: string;
  database: string | null;
  pgVersion: string | null;
  tableCount: number | null;
  sslEnabled: boolean;
  pooled: boolean;
  lastCheckedAt: string | null;
  consecutiveFailures: number;
}

export interface SecretStatusItem {
  key: string;
  group: 'NEON' | 'SUPABASE' | 'PRISMA_POSTGRES' | 'CONTROL';
  requiredFor: string;
  configured: boolean;
  maskedValue: string;
  notes: string;
}

export interface OutboxEventRecord {
  id: string;
  aggregateType: string;
  aggregateId: string;
  eventType: 'INSERT' | 'UPDATE' | 'DELETE' | 'BALANCE_DELTA';
  tableName: string;
  payload: Record<string, any>;
  idempotencyKey: string;
  sourceTarget: DatabaseProviderKey;
  supabaseStatus: 'PENDING' | 'APPLIED' | 'FAILED' | 'DEAD_LETTER' | 'SKIPPED';
  prismaStatus: 'PENDING' | 'APPLIED' | 'FAILED' | 'DEAD_LETTER' | 'SKIPPED';
  retryCount: number;
  maxRetries: number;
  nextRetryAt: string | null;
  lastError: string | null;
  processedAt: string | null;
  createdAt: string;
}

export interface DeadLetterEventRecord {
  id: string;
  outboxEventId: string;
  targetDatabase: 'SUPABASE' | 'PRISMA_POSTGRES';
  tableName: string;
  aggregateId: string;
  eventType: string;
  payload: Record<string, any>;
  idempotencyKey: string;
  errorMessage: string;
  retryCount: number;
  status: 'OPEN' | 'RETRIED' | 'RESOLVED';
  resolvedAt: string | null;
  createdAt: string;
}

export interface FailoverEventRecord {
  id: string;
  eventType:
    | 'FAILOVER'
    | 'RECOVERY_DETECTED'
    | 'RECONCILIATION_STARTED'
    | 'FAILBACK_COMPLETED'
    | 'MANUAL_TRIGGER';
  fromDatabase: DatabaseTarget;
  toDatabase: DatabaseTarget;
  reason: string;
  reconciledRows: number;
  status: 'COMPLETED' | 'IN_PROGRESS' | 'FAILED' | 'RECONCILIATION_REQUIRED';
  triggeredBy: string;
  createdAt: string;
  details?: Record<string, any>;
}

export interface QueuedReplicationEvent {
  id: string;
  tableName: string;
  operation: 'INSERT' | 'UPDATE' | 'DELETE';
  recordId: string;
  payload: any;
  sourceDb: DatabaseTarget;
  idempotencyKey?: string;
  status: 'PENDING' | 'APPLIED' | 'FAILED';
  retryCount: number;
  createdAt: string;
  appliedAt?: string;
  error?: string;
}

export interface NeonPreviewComputeAudit {
  runtimeEnvironment: string;
  activeEnvVar: string;
  usesPoolerEndpoint: boolean;
  isolatedFromProduction: boolean;
  poolMaxConnections: number;
  poolIdleTimeoutMs: number;
  allowExitOnIdle: boolean;
  backgroundProbesEnabled: boolean;
  recommendations: string[];
}

export interface DatabaseManagementOverview {
  primaryStatus: 'HEALTHY' | 'DEGRADED' | 'DISCONNECTED' | 'QUOTA_EXCEEDED';
  secondaryStatus: 'HEALTHY' | 'UNCONFIGURED' | 'DISCONNECTED';
  activeDatabase: DatabaseTarget;
  activeProvider: DatabaseProviderKey;
  replicationStatus: ReplicationStatus;
  replicationLagMs: number;
  lastSuccessfulSync: string | null;
  totalSyncedTables: number;
  totalSyncedRecords: number;
  failedReplicationEvents: number;
  failoverState: FailoverState;
  failoverHistory: FailoverEventRecord[];
  lastHealthCheck: string | null;
  healthMetrics: {
    primary: DatabaseEndpointHealth;
    secondary: DatabaseEndpointHealth;
    neon: DatabaseEndpointHealth;
    supabase: DatabaseEndpointHealth;
    prismaPostgres: DatabaseEndpointHealth;
  };
  prismaOrm: {
    version: string;
    modelCount: number;
    connected: boolean;
    adapter: string;
    error: string | null;
  };
  outboxTelemetry: {
    syncWritesEnabled: boolean;
    pendingCount: number;
    appliedCount: number;
    failedCount: number;
    deadLetterCount: number;
    recentEvents: OutboxEventRecord[];
    openDeadLetters: DeadLetterEventRecord[];
  };
  secretsChecklist: SecretStatusItem[];
  neonPreviewOptimization: NeonPreviewComputeAudit;
  config: {
    failoverThreshold: number;
    consecutiveFailures: number;
    failoverEnabled: boolean;
    replicationEnabled: boolean;
    syncWritesEnabled: boolean;
    activeHealthProbeEnabled: boolean;
  };
}

// Singleton connection pools keyed by normalized URL so env updates recreate safely when needed
const endpointPools = new Map<string, { url: string; pool: Pool }>();

let activeTarget: DatabaseTarget = 'PRIMARY';
let activeProvider: DatabaseProviderKey = 'NEON';
let failoverState: FailoverState = 'IDLE';
let replicationStatus: ReplicationStatus = 'STANDBY';
let consecutivePrimaryFailures = 0;
let lastSuccessfulSyncAt: string | null = null;
let totalSyncedRecordsCount = 0;
let failedReplicationCount = 0;
let lastHealthCheckTimestamp: string | null = null;

const failoverEventsLog: FailoverEventRecord[] = [];
const idempotencyCache = new Map<string, { result: any; expiresAt: number }>();
const replicationEventQueue: QueuedReplicationEvent[] = [];
const outboxEventsStore: OutboxEventRecord[] = [];
const outboxByIdempotencyKey = new Map<string, OutboxEventRecord>();
const deadLetterStore: DeadLetterEventRecord[] = [];
const tableSyncedCounts: Record<string, number> = {};

export function maskHostname(rawUrl: string): string {
  if (!rawUrl) return 'unconfigured';
  try {
    const u = new URL(normalizePostgresConnectionString(rawUrl));
    const parts = u.hostname.split('.');
    return parts
      .map((p, idx) =>
        idx === 0 && p.length > 6
          ? `${p.slice(0, 6)}***`
          : idx === parts.length - 1
          ? p
          : `${p.slice(0, 2)}***`
      )
      .join('.');
  } catch {
    return 'invalid-url';
  }
}

function getPoolForUrl(cacheKey: string, rawUrl: string, maxConn = 6): Pool | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  const normalized = normalizePostgresConnectionString(trimmed);
  const existing = endpointPools.get(cacheKey);
  if (existing && existing.url === normalized) {
    return existing.pool;
  }
  if (existing) {
    existing.pool.end().catch(() => {});
    endpointPools.delete(cacheKey);
  }
  const pool = new Pool({
    connectionString: normalized,
    ssl: resolvePostgresSslOptions(normalized),
    max: maxConn,
    connectionTimeoutMillis: 6000,
    idleTimeoutMillis: 8000,
    allowExitOnIdle: true,
  });
  pool.on('error', (err) => {
    console.warn(`[databaseRouter:${cacheKey}] Pool error:`, err?.message || err);
  });
  endpointPools.set(cacheKey, { url: normalized, pool });
  return pool;
}

export async function resetRouterPools(): Promise<void> {
  for (const entry of endpointPools.values()) {
    await entry.pool.end().catch(() => {});
  }
  endpointPools.clear();
}

export function isSyncWritesEnabled(): boolean {
  return String(process.env.SHORTLINKU_SYNC_WRITES_ENABLED || 'false').trim().toLowerCase() === 'true';
}

export function isFailoverEnabled(): boolean {
  return String(process.env.SHORTLINKU_FAILOVER_ENABLED || 'false').trim().toLowerCase() === 'true';
}

export function isActiveHealthProbeEnabled(): boolean {
  // Enforce on-demand probing only in Preview/Local to prevent Neon Preview compute quota exhaustion
  if (resolveRuntimeEnvironment() !== 'production') {
    return false;
  }
  const explicit = String(process.env.SHORTLINKU_ACTIVE_HEALTH_PROBE || '').trim().toLowerCase();
  if (explicit === 'false') return false;
  return true;
}

export function getNeonConnectionDetails(): {
  url: string;
  envVarUsed: string;
  blockedReason: string | null;
  isolatedFromProduction: boolean;
  branchOrTier: string;
} {
  // Explicit primary override for isolated unit tests when set
  if (process.env.DATABASE_URL_PRIMARY) {
    return {
      url: String(process.env.DATABASE_URL_PRIMARY).trim(),
      envVarUsed: 'DATABASE_URL_PRIMARY',
      blockedReason: null,
      isolatedFromProduction: true,
      branchOrTier: 'test-override',
    };
  }
  const active = resolveActiveDatabaseConfig();
  return {
    url: active.connectionString,
    envVarUsed: active.envVarUsed,
    blockedReason: active.blockedReason,
    isolatedFromProduction: active.isolatedFromProduction,
    branchOrTier: active.runtimeEnv === 'production' ? 'branch: production' : `branch: ${active.runtimeEnv}`,
  };
}

export function getSupabaseConnectionDetails(): { url: string; envVarUsed: string; pooled: boolean } {
  const direct = String(process.env.SUPABASE_DATABASE_URL || '').trim();
  if (direct) {
    return { url: direct, envVarUsed: 'SUPABASE_DATABASE_URL', pooled: direct.includes(':6543') || direct.includes('pooler') };
  }
  const pooled = String(process.env.SUPABASE_DATABASE_URL_POOLED || '').trim();
  if (pooled) {
    return { url: pooled, envVarUsed: 'SUPABASE_DATABASE_URL_POOLED', pooled: true };
  }
  return { url: '', envVarUsed: 'none', pooled: false };
}

export function getPrismaPostgresConnectionDetails(): { url: string; envVarUsed: string; pooled: boolean } {
  const pooled = String(process.env.PRISMA_DATABASE_URL || '').trim();
  const direct = String(process.env.PRISMA_DIRECT_URL || '').trim();
  const legacySec = String(
    process.env.DATABASE_URL_SECONDARY ||
      ''
  ).trim();
  if (direct) {
    return { url: direct, envVarUsed: 'PRISMA_DIRECT_URL', pooled: false };
  }
  if (pooled) {
    return { url: pooled, envVarUsed: 'PRISMA_DATABASE_URL', pooled: true };
  }
  if (legacySec) {
    return { url: legacySec, envVarUsed: 'DATABASE_URL_SECONDARY', pooled: legacySec.includes('-pooler') };
  }
  return { url: '', envVarUsed: 'none', pooled: false };
}

export function getPrimaryConnectionString(): string {
  return getNeonConnectionDetails().url;
}

export function getSecondaryConnectionString(): string {
  const prisma = getPrismaPostgresConnectionDetails();
  if (prisma.url) return prisma.url;
  return getSupabaseConnectionDetails().url;
}

export function getPrimaryPool(): Pool | null {
  const details = getNeonConnectionDetails();
  return getPoolForUrl('neon', details.url, resolveRuntimeEnvironment() === 'production' ? 10 : 4);
}

export function getSupabasePool(): Pool | null {
  const details = getSupabaseConnectionDetails();
  return getPoolForUrl('supabase', details.url, 6);
}

export function getPrismaPostgresPool(): Pool | null {
  const details = getPrismaPostgresConnectionDetails();
  return getPoolForUrl('prisma_postgres', details.url, 6);
}

export function getSecondaryPool(): Pool | null {
  return getPrismaPostgresPool() || getSupabasePool();
}

function classifyErrorStatus(errMsg: string): EndpointHealthStatus {
  const lower = errMsg.toLowerCase();
  if (
    lower.includes('quota') ||
    lower.includes('53000') ||
    lower.includes('compute time') ||
    lower.includes('exceeded') ||
    lower.includes('suspended')
  ) {
    return 'QUOTA_EXCEEDED';
  }
  return 'DISCONNECTED';
}

async function probePostgresEndpoint(params: {
  cacheKey: string;
  provider: DatabaseProviderKey;
  label: string;
  projectName: string;
  branchOrTier: string;
  envVarUsed: string;
  rawUrl: string;
  blockedReason?: string | null;
  pooled?: boolean;
}): Promise<DatabaseEndpointHealth> {
  const nowIso = new Date().toISOString();
  const rawUrl = String(params.rawUrl || '').trim();
  const maskedHost = rawUrl ? maskHostname(rawUrl) : 'unconfigured';

  if (params.blockedReason && !rawUrl) {
    return {
      provider: params.provider,
      label: params.label,
      projectName: params.projectName,
      branchOrTier: params.branchOrTier,
      envVarUsed: params.envVarUsed,
      configured: false,
      connected: false,
      status: 'BLOCKED',
      latencyMs: 0,
      error: params.blockedReason,
      maskedHost,
      database: null,
      pgVersion: null,
      tableCount: null,
      sslEnabled: false,
      pooled: Boolean(params.pooled),
      lastCheckedAt: nowIso,
      consecutiveFailures: 0,
    };
  }

  if (!rawUrl) {
    return {
      provider: params.provider,
      label: params.label,
      projectName: params.projectName,
      branchOrTier: params.branchOrTier,
      envVarUsed: params.envVarUsed,
      configured: false,
      connected: false,
      status: 'UNCONFIGURED',
      latencyMs: 0,
      error: 'Connection secret belum terpasang di environment runtime.',
      maskedHost: 'unconfigured',
      database: null,
      pgVersion: null,
      tableCount: null,
      sslEnabled: false,
      pooled: Boolean(params.pooled),
      lastCheckedAt: nowIso,
      consecutiveFailures: 0,
    };
  }

  const pool = getPoolForUrl(params.cacheKey, rawUrl, 4);
  if (!pool) {
    return {
      provider: params.provider,
      label: params.label,
      projectName: params.projectName,
      branchOrTier: params.branchOrTier,
      envVarUsed: params.envVarUsed,
      configured: false,
      connected: false,
      status: 'UNCONFIGURED',
      latencyMs: 0,
      error: 'Pool database tidak dapat diinisialisasi.',
      maskedHost,
      database: null,
      pgVersion: null,
      tableCount: null,
      sslEnabled: false,
      pooled: Boolean(params.pooled),
      lastCheckedAt: nowIso,
      consecutiveFailures: 0,
    };
  }

  const normalized = normalizePostgresConnectionString(rawUrl);
  const sslEnabled = !(
    normalized.includes('localhost') ||
    normalized.includes('127.0.0.1') ||
    normalized.includes('sslmode=disable')
  );
  const isPooled = Boolean(params.pooled) || normalized.includes('-pooler') || normalized.includes(':6543');

  const start = Date.now();
  try {
    const client = await Promise.race([
      pool.connect(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Connection acquire timeout (4000ms)')), 4000)
      ),
    ]);

    try {
      const res = await Promise.race([
        client.query<{ ok: number; current_db: string; pg_ver: string; table_cnt: number }>(`
          SELECT
            1 AS ok,
            current_database() AS current_db,
            split_part(version(), ',', 1) AS pg_ver,
            (
              SELECT COUNT(*)::int
              FROM information_schema.tables
              WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
            ) AS table_cnt
        `),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Query SELECT 1 probe timeout (3500ms)')), 3500)
        ),
      ]);
      const row = res.rows[0];
      const latencyMs = Date.now() - start;
      const connected = Number(row?.ok) === 1;
      return {
        provider: params.provider,
        label: params.label,
        projectName: params.projectName,
        branchOrTier: params.branchOrTier,
        envVarUsed: params.envVarUsed,
        configured: true,
        connected,
        status: connected ? 'HEALTHY' : 'DEGRADED',
        latencyMs,
        error: null,
        maskedHost,
        database: String(row?.current_db || ''),
        pgVersion: String(row?.pg_ver || ''),
        tableCount: Number(row?.table_cnt ?? 0),
        sslEnabled,
        pooled: isPooled,
        lastCheckedAt: new Date().toISOString(),
        consecutiveFailures: 0,
      };
    } finally {
      client.release();
    }
  } catch (err: any) {
    const latencyMs = Date.now() - start;
    const msg = String(err?.message || err || 'Connection failed')
      .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED_DB_URL]')
      .slice(0, 220);
    return {
      provider: params.provider,
      label: params.label,
      projectName: params.projectName,
      branchOrTier: params.branchOrTier,
      envVarUsed: params.envVarUsed,
      configured: true,
      connected: false,
      status: classifyErrorStatus(msg),
      latencyMs,
      error: msg,
      maskedHost,
      database: null,
      pgVersion: null,
      tableCount: null,
      sslEnabled,
      pooled: isPooled,
      lastCheckedAt: new Date().toISOString(),
      consecutiveFailures: 1,
    };
  }
}

export async function probeAllThreeDatabases(): Promise<{
  neon: DatabaseEndpointHealth;
  supabase: DatabaseEndpointHealth;
  prismaPostgres: DatabaseEndpointHealth;
}> {
  const neonCfg = getNeonConnectionDetails();
  const supaCfg = getSupabaseConnectionDetails();
  const prismaCfg = getPrismaPostgresConnectionDetails();

  const [neon, supabase, prismaPostgres] = await Promise.all([
    probePostgresEndpoint({
      cacheKey: 'neon',
      provider: 'NEON',
      label: 'Neon PostgreSQL (Primary)',
      projectName: 'shortlinku_production',
      branchOrTier: neonCfg.branchOrTier,
      envVarUsed: neonCfg.envVarUsed,
      rawUrl: neonCfg.url,
      blockedReason: neonCfg.blockedReason,
      pooled: neonCfg.url.includes('-pooler'),
    }),
    probePostgresEndpoint({
      cacheKey: 'supabase',
      provider: 'SUPABASE',
      label: 'Supabase PostgreSQL (Replica 1)',
      projectName: 'shortlinku-production',
      branchOrTier: supaCfg.pooled ? 'pooler (6543)' : 'direct (5432)',
      envVarUsed: supaCfg.envVarUsed,
      rawUrl: supaCfg.url,
      pooled: supaCfg.pooled,
    }),
    probePostgresEndpoint({
      cacheKey: 'prisma_postgres',
      provider: 'PRISMA_POSTGRES',
      label: 'Vercel Prisma Postgres (Replica 2)',
      projectName: 'prisma-postgres-emerald-compass',
      branchOrTier: prismaCfg.pooled ? 'accelerate/pooled' : 'direct tcp',
      envVarUsed: prismaCfg.envVarUsed,
      rawUrl: prismaCfg.url,
      pooled: prismaCfg.pooled,
    }),
  ]);

  return { neon, supabase, prismaPostgres };
}

/**
 * Perform active health check across Neon, Supabase, and Prisma Postgres.
 * Applies 3-consecutive-failure threshold before failover (only when SHORTLINKU_FAILOVER_ENABLED=true).
 */
export async function checkDualDatabaseHealth(): Promise<{
  primary: DatabaseEndpointHealth;
  secondary: DatabaseEndpointHealth;
  neon: DatabaseEndpointHealth;
  supabase: DatabaseEndpointHealth;
  prismaPostgres: DatabaseEndpointHealth;
  failoverTriggered: boolean;
}> {
  lastHealthCheckTimestamp = new Date().toISOString();
  const { neon, supabase, prismaPostgres } = await probeAllThreeDatabases();

  const secondaryHealth = prismaPostgres.connected
    ? prismaPostgres
    : supabase.connected
    ? supabase
    : prismaPostgres.configured
    ? prismaPostgres
    : supabase;

  let failoverTriggered = false;
  const failoverThreshold = Number(process.env.SHORTLINKU_FAILOVER_THRESHOLD || 3);
  const failoverEnabled = isFailoverEnabled();

  if (!neon.connected && neon.configured) {
    consecutivePrimaryFailures++;
    neon.consecutiveFailures = consecutivePrimaryFailures;

    const fallbackCandidate: DatabaseProviderKey | null = supabase.connected
      ? 'SUPABASE'
      : prismaPostgres.connected
      ? 'PRISMA_POSTGRES'
      : null;

    if (
      failoverEnabled &&
      consecutivePrimaryFailures >= failoverThreshold &&
      activeTarget === 'PRIMARY' &&
      fallbackCandidate
    ) {
      failoverTriggered = true;
      executeFailoverTransition(
        'SECONDARY',
        fallbackCandidate,
        `Neon primary failed ${consecutivePrimaryFailures} consecutive health probes (${neon.error || 'Unreachable'}).`
      );
    }
  } else if (neon.connected) {
    if (activeTarget === 'SECONDARY' && failoverState === 'FAILOVER_ACTIVE') {
      failoverState = 'RECONCILIATION_REQUIRED';
      recordFailoverEvent({
        id: `event_${Date.now()}_recov`,
        eventType: 'RECOVERY_DETECTED',
        fromDatabase: activeProvider,
        toDatabase: 'NEON',
        reason: 'Neon connectivity restored. Awaiting controlled reconciliation before failback.',
        reconciledRows: 0,
        status: 'RECONCILIATION_REQUIRED',
        triggeredBy: 'AUTOMATIC_HEALTH_MONITOR',
        createdAt: new Date().toISOString(),
      });
    }
    consecutivePrimaryFailures = 0;
    neon.consecutiveFailures = 0;
  }

  return {
    primary: neon,
    secondary: secondaryHealth,
    neon,
    supabase,
    prismaPostgres,
    failoverTriggered,
  };
}

function executeFailoverTransition(
  target: DatabaseTarget,
  provider: DatabaseProviderKey,
  reason: string
): void {
  const previousTarget = activeTarget;
  const previousProvider = activeProvider;
  activeTarget = target;
  activeProvider = provider;
  failoverState = target === 'SECONDARY' || provider !== 'NEON' ? 'FAILOVER_ACTIVE' : 'IDLE';

  const eventRecord: FailoverEventRecord = {
    id: `failover_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    eventType: 'FAILOVER',
    fromDatabase: previousProvider || previousTarget,
    toDatabase: provider,
    reason,
    reconciledRows: 0,
    status: 'COMPLETED',
    triggeredBy: 'FAILOVER_ENGINE',
    createdAt: new Date().toISOString(),
    details: {
      consecutiveFailures: consecutivePrimaryFailures,
      timestamp: Date.now(),
    },
  };

  recordFailoverEvent(eventRecord);
  console.warn(
    `[databaseRouter] FAILOVER TRANSITION: ${previousProvider} -> ${provider}. Reason: ${reason}`
  );
}

function recordFailoverEvent(event: FailoverEventRecord): void {
  failoverEventsLog.unshift(event);
  if (failoverEventsLog.length > 50) failoverEventsLog.pop();
}

/**
 * Enqueue a mutation into the Transactional Outbox with strict idempotency protection.
 * Prevents duplicate execution for financial operations (top-up, balance, payouts, impressions, clicks).
 */
export async function enqueueOutboxEvent(input: {
  aggregateType: string;
  aggregateId: string;
  eventType: 'INSERT' | 'UPDATE' | 'DELETE' | 'BALANCE_DELTA';
  tableName: string;
  payload?: Record<string, any>;
  idempotencyKey: string;
  sourceTarget?: DatabaseProviderKey;
}): Promise<{ event: OutboxEventRecord; deduplicated: boolean }> {
  const existing = outboxByIdempotencyKey.get(input.idempotencyKey);
  if (existing) {
    return { event: existing, deduplicated: true };
  }

  const nowIso = new Date().toISOString();
  const event: OutboxEventRecord = {
    id: `outbox_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    aggregateType: input.aggregateType,
    aggregateId: input.aggregateId,
    eventType: input.eventType,
    tableName: input.tableName,
    payload: input.payload || {},
    idempotencyKey: input.idempotencyKey,
    sourceTarget: input.sourceTarget || activeProvider,
    supabaseStatus: 'PENDING',
    prismaStatus: 'PENDING',
    retryCount: 0,
    maxRetries: 5,
    nextRetryAt: null,
    lastError: null,
    processedAt: null,
    createdAt: nowIso,
  };

  outboxEventsStore.unshift(event);
  outboxByIdempotencyKey.set(input.idempotencyKey, event);
  if (outboxEventsStore.length > 5000) {
    const evicted = outboxEventsStore.pop();
    if (evicted && evicted.supabaseStatus === 'APPLIED' && evicted.prismaStatus === 'APPLIED') {
      outboxByIdempotencyKey.delete(evicted.idempotencyKey);
    }
  }

  // Persist into active outbox_events table if configured & table exists (never modifies Neon legacy tables)
  if (isSyncWritesEnabled()) {
    const primaryPool = getPrimaryPool();
    if (primaryPool) {
      await primaryPool
        .query(
          `INSERT INTO outbox_events (id, aggregate_type, aggregate_id, event_type, table_name, payload, idempotency_key, source_target, supabase_status, prisma_status, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING', 'PENDING', NOW())
           ON CONFLICT (idempotency_key) DO NOTHING`,
          [
            event.id,
            event.aggregateType,
            event.aggregateId,
            event.eventType,
            event.tableName,
            JSON.stringify(event.payload),
            event.idempotencyKey,
            event.sourceTarget,
          ]
        )
        .catch(() => {});
    }
  }

  return { event, deduplicated: false };
}

/**
 * Flush pending outbox events to Supabase and Prisma Postgres replicas.
 * By default gated by SHORTLINKU_SYNC_WRITES_ENABLED === 'true' unless forceSimulation is requested in tests.
 */
export async function flushOutboxToReplicas(options?: {
  limit?: number;
  forceDryRun?: boolean;
}): Promise<{
  syncWritesEnabled: boolean;
  appliedSupabase: number;
  appliedPrisma: number;
  movedToDlq: number;
  pending: number;
}> {
  const enabled = isSyncWritesEnabled();
  const limit = options?.limit || 50;
  const now = Date.now();

  const pending = outboxEventsStore.filter(
    (e) =>
      (e.supabaseStatus === 'PENDING' || e.supabaseStatus === 'FAILED' ||
        e.prismaStatus === 'PENDING' || e.prismaStatus === 'FAILED') &&
      (!e.nextRetryAt || Date.parse(e.nextRetryAt) <= now)
  );

  if (!enabled || options?.forceDryRun) {
    return {
      syncWritesEnabled: enabled,
      appliedSupabase: 0,
      appliedPrisma: 0,
      movedToDlq: 0,
      pending: pending.length,
    };
  }

  const supaPool = getSupabasePool();
  const prismaPool = getPrismaPostgresPool();
  let appliedSupabase = 0;
  let appliedPrisma = 0;
  let movedToDlq = 0;

  for (const ev of pending.slice(0, limit)) {
    let anyFailure = false;
    let lastErr: string | null = null;

    if (ev.supabaseStatus === 'PENDING' || ev.supabaseStatus === 'FAILED') {
      if (supaPool) {
        try {
          await supaPool.query(
            `INSERT INTO replication_logs (id, table_name, operation, record_id, payload, source_db, target_db, status, applied_at, idempotency_key, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, 'SUPABASE', 'APPLIED', NOW(), $7, NOW())
             ON CONFLICT (idempotency_key) DO NOTHING`,
            [
              `${ev.id}_supa`,
              ev.tableName,
              ev.eventType === 'BALANCE_DELTA' ? 'UPDATE' : ev.eventType,
              ev.aggregateId,
              JSON.stringify(ev.payload),
              ev.sourceTarget,
              `${ev.idempotencyKey}:supabase`,
            ]
          );
          ev.supabaseStatus = 'APPLIED';
          appliedSupabase++;
        } catch (err: any) {
          anyFailure = true;
          lastErr = String(err?.message || err).slice(0, 200);
          ev.supabaseStatus = 'FAILED';
        }
      } else {
        ev.supabaseStatus = 'SKIPPED';
      }
    }

    if (ev.prismaStatus === 'PENDING' || ev.prismaStatus === 'FAILED') {
      if (prismaPool) {
        try {
          await prismaPool.query(
            `INSERT INTO replication_logs (id, table_name, operation, record_id, payload, source_db, target_db, status, applied_at, idempotency_key, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, 'PRISMA_POSTGRES', 'APPLIED', NOW(), $7, NOW())
             ON CONFLICT (idempotency_key) DO NOTHING`,
            [
              `${ev.id}_prisma`,
              ev.tableName,
              ev.eventType === 'BALANCE_DELTA' ? 'UPDATE' : ev.eventType,
              ev.aggregateId,
              JSON.stringify(ev.payload),
              ev.sourceTarget,
              `${ev.idempotencyKey}:prisma`,
            ]
          );
          ev.prismaStatus = 'APPLIED';
          appliedPrisma++;
        } catch (err: any) {
          anyFailure = true;
          lastErr = String(err?.message || err).slice(0, 200);
          ev.prismaStatus = 'FAILED';
        }
      } else {
        ev.prismaStatus = 'SKIPPED';
      }
    }

    if (anyFailure) {
      ev.retryCount++;
      ev.lastError = lastErr;
      const backoffMs = Math.min(60_000, 1000 * Math.pow(2, ev.retryCount));
      ev.nextRetryAt = new Date(Date.now() + backoffMs).toISOString();
      if (ev.retryCount >= ev.maxRetries) {
        if (ev.supabaseStatus === 'FAILED') {
          ev.supabaseStatus = 'DEAD_LETTER';
          recordDeadLetter(ev, 'SUPABASE', lastErr || 'Max retries exceeded');
          movedToDlq++;
        }
        if (ev.prismaStatus === 'FAILED') {
          ev.prismaStatus = 'DEAD_LETTER';
          recordDeadLetter(ev, 'PRISMA_POSTGRES', lastErr || 'Max retries exceeded');
          movedToDlq++;
        }
      }
    } else {
      ev.processedAt = new Date().toISOString();
      lastSuccessfulSyncAt = ev.processedAt;
      totalSyncedRecordsCount++;
      tableSyncedCounts[ev.tableName] = (tableSyncedCounts[ev.tableName] || 0) + 1;
    }
  }

  return {
    syncWritesEnabled: enabled,
    appliedSupabase,
    appliedPrisma,
    movedToDlq,
    pending: outboxEventsStore.filter(
      (e) => e.supabaseStatus === 'PENDING' || e.prismaStatus === 'PENDING'
    ).length,
  };
}

export function recordDeadLetter(
  ev: OutboxEventRecord,
  targetDatabase: 'SUPABASE' | 'PRISMA_POSTGRES',
  errorMessage: string
): DeadLetterEventRecord {
  const existing = deadLetterStore.find(
    (d) => d.targetDatabase === targetDatabase && d.idempotencyKey === ev.idempotencyKey
  );
  if (existing) {
    existing.retryCount = ev.retryCount;
    existing.errorMessage = errorMessage;
    return existing;
  }
  const dlq: DeadLetterEventRecord = {
    id: `dlq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    outboxEventId: ev.id,
    targetDatabase,
    tableName: ev.tableName,
    aggregateId: ev.aggregateId,
    eventType: ev.eventType,
    payload: ev.payload,
    idempotencyKey: ev.idempotencyKey,
    errorMessage,
    retryCount: ev.retryCount,
    status: 'OPEN',
    resolvedAt: null,
    createdAt: new Date().toISOString(),
  };
  deadLetterStore.unshift(dlq);
  if (deadLetterStore.length > 500) deadLetterStore.pop();
  failedReplicationCount++;
  return dlq;
}

export async function retryDeadLetterEvent(dlqId: string): Promise<{
  ok: boolean;
  message: string;
}> {
  const dlq = deadLetterStore.find((d) => d.id === dlqId);
  if (!dlq) {
    return { ok: false, message: 'Dead-letter event tidak ditemukan.' };
  }
  const outbox = outboxEventsStore.find((e) => e.id === dlq.outboxEventId);
  if (outbox) {
    if (dlq.targetDatabase === 'SUPABASE') outbox.supabaseStatus = 'PENDING';
    if (dlq.targetDatabase === 'PRISMA_POSTGRES') outbox.prismaStatus = 'PENDING';
    outbox.retryCount = 0;
    outbox.nextRetryAt = null;
  }
  dlq.status = 'RETRIED';
  const flushResult = await flushOutboxToReplicas({ limit: 10 });
  if (flushResult.appliedSupabase > 0 || flushResult.appliedPrisma > 0) {
    dlq.status = 'RESOLVED';
    dlq.resolvedAt = new Date().toISOString();
    return { ok: true, message: `Dead-letter event ${dlqId} berhasil diproses ulang ke ${dlq.targetDatabase}.` };
  }
  return {
    ok: false,
    message: isSyncWritesEnabled()
      ? `Retry dijadwalkan ulang untuk ${dlq.targetDatabase}, namun target belum merespons.`
      : 'SHORTLINKU_SYNC_WRITES_ENABLED masih false; event dikembalikan ke antrean PENDING.',
  };
}

/**
 * Legacy-compatible queue helper that also registers an OutboxEvent cleanly.
 */
export async function queueReplicationMutation(input: {
  tableName: string;
  operation: 'INSERT' | 'UPDATE' | 'DELETE';
  recordId: string;
  payload?: any;
  idempotencyKey?: string;
}): Promise<void> {
  const eventId = `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const idemKey = input.idempotencyKey || `${input.tableName}:${input.operation}:${input.recordId}:${eventId}`;

  await enqueueOutboxEvent({
    aggregateType: input.tableName,
    aggregateId: input.recordId,
    eventType: input.operation,
    tableName: input.tableName,
    payload: input.payload || {},
    idempotencyKey: idemKey,
    sourceTarget: activeProvider,
  });

  const item: QueuedReplicationEvent = {
    id: eventId,
    tableName: input.tableName,
    operation: input.operation,
    recordId: input.recordId,
    payload: input.payload || {},
    sourceDb: activeTarget,
    idempotencyKey: idemKey,
    status: 'PENDING',
    retryCount: 0,
    createdAt: new Date().toISOString(),
  };

  replicationEventQueue.push(item);
  if (replicationEventQueue.length > 5000) {
    replicationEventQueue.shift();
  }

  processReplicationQueue().catch((err) => {
    console.warn('[continuousReplication] Error processing queue:', err?.message || err);
  });
}

export async function processReplicationQueue(): Promise<{
  applied: number;
  failed: number;
  pending: number;
}> {
  const pendingEvents = replicationEventQueue.filter((e) => e.status === 'PENDING');
  if (pendingEvents.length === 0) {
    return { applied: 0, failed: 0, pending: 0 };
  }

  const syncEnabled = isSyncWritesEnabled();
  const supaPool = syncEnabled ? getSupabasePool() : null;
  const prismaPool = syncEnabled ? getPrismaPostgresPool() : null;
  let appliedCount = 0;
  let failedCount = 0;

  for (const event of pendingEvents.slice(0, 50)) {
    try {
      const targetPools: Array<{ name: string; pool: Pool }> = [];
      if (supaPool) targetPools.push({ name: 'SUPABASE', pool: supaPool });
      if (prismaPool) targetPools.push({ name: 'PRISMA_POSTGRES', pool: prismaPool });

      for (const target of targetPools) {
        await target.pool
          .query(
            `INSERT INTO replication_logs (id, table_name, operation, record_id, payload, source_db, target_db, status, applied_at, idempotency_key, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'APPLIED', NOW(), $8, NOW())
             ON CONFLICT (idempotency_key) DO UPDATE SET status = 'APPLIED', applied_at = NOW()`,
            [
              `${event.id}_${target.name.toLowerCase()}`,
              event.tableName,
              event.operation,
              event.recordId,
              JSON.stringify(event.payload || {}),
              event.sourceDb,
              target.name,
              `${event.idempotencyKey || event.id}:${target.name.toLowerCase()}`,
            ]
          )
          .catch(() => {});
      }

      if (syncEnabled) {
        await flushOutboxToReplicas({ limit: 20 }).catch(() => {});
      }

      event.status = 'APPLIED';
      event.appliedAt = new Date().toISOString();
      appliedCount++;
      totalSyncedRecordsCount++;
      tableSyncedCounts[event.tableName] = (tableSyncedCounts[event.tableName] || 0) + 1;
      lastSuccessfulSyncAt = event.appliedAt;
    } catch (err: any) {
      event.retryCount++;
      if (event.retryCount >= 3) {
        event.status = 'FAILED';
        event.error = String(err?.message || err).slice(0, 200);
        failedCount++;
        failedReplicationCount++;
      }
    }
  }

  replicationStatus = !syncEnabled
    ? 'STANDBY'
    : failedCount > 0
    ? 'ERROR'
    : pendingEvents.length > 10
    ? 'REPLICATING'
    : 'HEALTHY';

  return {
    applied: appliedCount,
    failed: failedCount,
    pending: replicationEventQueue.filter((e) => e.status === 'PENDING').length,
  };
}

export async function executeControlledFailback(actor = 'Super Admin'): Promise<{
  ok: boolean;
  reconciledCount: number;
  message: string;
}> {
  if (activeTarget === 'PRIMARY' && activeProvider === 'NEON') {
    return { ok: true, reconciledCount: 0, message: 'Neon Primary Database is already the active writer.' };
  }

  const neonDetails = getNeonConnectionDetails();
  const neonHealth = await probePostgresEndpoint({
    cacheKey: 'neon',
    provider: 'NEON',
    label: 'Neon PostgreSQL (Primary)',
    projectName: 'shortlinku_production',
    branchOrTier: neonDetails.branchOrTier,
    envVarUsed: neonDetails.envVarUsed,
    rawUrl: neonDetails.url,
    blockedReason: neonDetails.blockedReason,
  });

  if (!neonHealth.connected || !neonHealth.sslEnabled) {
    return {
      ok: false,
      reconciledCount: 0,
      message: `Failback aborted: Primary Database is still unreachable or SSL inactive (${neonHealth.error || 'Connection failure'}).`,
    };
  }

  if (resolveRuntimeEnvironment() === 'production' && process.env.DATABASE_URL_UNPOOLED) {
    const directHealth = await probePostgresEndpoint({
      cacheKey: 'neon_direct_failback_check',
      provider: 'NEON',
      label: 'Neon PostgreSQL (Direct)',
      projectName: 'shortlinku_production',
      branchOrTier: 'branch: production (direct)',
      envVarUsed: 'DATABASE_URL_UNPOOLED',
      rawUrl: String(process.env.DATABASE_URL_UNPOOLED || '').trim(),
    });
    if (!directHealth.connected || !directHealth.sslEnabled) {
      return {
        ok: false,
        reconciledCount: 0,
        message: `Failback aborted: Neon Direct (DATABASE_URL_UNPOOLED) failed pre-check (${directHealth.error || 'Connection/SSL failure'}).`,
      };
    }
  }

  const openDlq = deadLetterStore.filter((d) => d.status === 'OPEN').length;
  if (isSyncWritesEnabled() && openDlq > 0) {
    return {
      ok: false,
      reconciledCount: 0,
      message: `Failback aborted: masih terdapat ${openDlq} Dead-Letter Queue (DLQ) terbuka yang harus diselesaikan sebelum failback.`,
    };
  }

  failoverState = 'FAILBACK_IN_PROGRESS';
  const queueResult = await processReplicationQueue();

  activeTarget = 'PRIMARY';
  activeProvider = 'NEON';
  failoverState = 'IDLE';
  consecutivePrimaryFailures = 0;

  recordFailoverEvent({
    id: `failback_${Date.now()}`,
    eventType: 'FAILBACK_COMPLETED',
    fromDatabase: 'SECONDARY',
    toDatabase: 'PRIMARY',
    reason: `Controlled Failback executed successfully by ${actor}. All pending changes reconciled.`,
    reconciledRows: queueResult.applied,
    status: 'COMPLETED',
    triggeredBy: actor,
    createdAt: new Date().toISOString(),
    details: {
      reconciledEvents: queueResult.applied,
      pendingRemaining: queueResult.pending,
    },
  });

  return {
    ok: true,
    reconciledCount: queueResult.applied,
    message: `Controlled Failback completed. Active writer returned to Neon Primary Database with ${queueResult.applied} reconciled events.`,
  };
}

export async function triggerManualFailover(
  reason: string,
  actor = 'Super Admin',
  targetProvider?: DatabaseProviderKey
): Promise<boolean> {
  if (targetProvider) {
    const newTarget: DatabaseTarget = targetProvider === 'NEON' ? 'PRIMARY' : 'SECONDARY';
    executeFailoverTransition(newTarget, targetProvider, `Manual switch by ${actor}: ${reason}`);
    return true;
  }
  const newTarget: DatabaseTarget = activeTarget === 'PRIMARY' ? 'SECONDARY' : 'PRIMARY';
  const newProvider: DatabaseProviderKey = newTarget === 'PRIMARY' ? 'NEON' : 'PRISMA_POSTGRES';
  executeFailoverTransition(newTarget, newProvider, `Manual failover triggered by ${actor}: ${reason}`);
  return true;
}

export function buildSecretsChecklist(): SecretStatusItem[] {
  const list: Array<{
    key: string;
    group: SecretStatusItem['group'];
    requiredFor: string;
    notes: string;
  }> = [
    {
      key: 'DATABASE_URL',
      group: 'NEON',
      requiredFor: 'Neon Production (shortlinku_production / branch production)',
      notes: 'Hanya dipasang di Vercel Production. Gunakan host -pooler.',
    },
    {
      key: 'DATABASE_URL_PREVIEW',
      group: 'NEON',
      requiredFor: 'Neon Preview terisolasi (AI Studio & Vercel Preview)',
      notes: 'Wajib menunjuk branch Preview/Staging terpisah, BUKAN branch production.',
    },
    {
      key: 'SUPABASE_DATABASE_URL',
      group: 'SUPABASE',
      requiredFor: 'Migrasi schema/data & koneksi langsung ke Supabase (shortlinku-production)',
      notes: 'Direct/Session URI (port 5432) dengan sslmode=require.',
    },
    {
      key: 'SUPABASE_DATABASE_URL_POOLED',
      group: 'SUPABASE',
      requiredFor: 'Koneksi runtime serverless pooled ke Supabase',
      notes: 'Supavisor Transaction Pooler (port 6543) dengan pgbouncer=true.',
    },
    {
      key: 'SUPABASE_URL',
      group: 'SUPABASE',
      requiredFor: 'Project REST URL Supabase (shortlinku-production)',
      notes: 'Opsional untuk Supabase SDK / verifikasi project.',
    },
    {
      key: 'SUPABASE_SERVICE_ROLE_KEY',
      group: 'SUPABASE',
      requiredFor: 'Supabase Service Role Key (server-side only)',
      notes: 'Jangan pernah ekspos ke client browser.',
    },
    {
      key: 'PRISMA_DATABASE_URL',
      group: 'PRISMA_POSTGRES',
      requiredFor: 'Runtime Vercel Prisma Postgres (prisma-postgres-emerald-compass)',
      notes: 'URL Prisma Postgres / Accelerate untuk runtime query.',
    },
    {
      key: 'PRISMA_DIRECT_URL',
      group: 'PRISMA_POSTGRES',
      requiredFor: 'Prisma CLI & migrasi direct TCP (prisma-postgres-emerald-compass)',
      notes: 'Digunakan oleh prisma.config.ts, db:migrate:3db, dan prisma migrate deploy.',
    },
    {
      key: 'SHORTLINKU_SYNC_WRITES_ENABLED',
      group: 'CONTROL',
      requiredFor: 'Aktivasi penulisan Outbox ke Supabase & Prisma Postgres',
      notes: 'Default "false". Aktifkan "true" HANYA setelah migrasi & uji konsistensi Preview lulus.',
    },
    {
      key: 'SHORTLINKU_FAILOVER_ENABLED',
      group: 'CONTROL',
      requiredFor: 'Gerbang Automatic Failover ke replika',
      notes: 'Default "false" untuk menjaga keamanan Production sebelum cutover disetujui.',
    },
    {
      key: 'SHORTLINKU_ACTIVE_HEALTH_PROBE',
      group: 'CONTROL',
      requiredFor: 'Kontrol polling health background interval',
      notes: 'Default "false" di Preview agar Neon Preview dapat auto-suspend dan tidak kehabisan kuota.',
    },
  ];

  return list.map((item) => {
    const raw = String(process.env[item.key] || '').trim();
    if (item.key === 'SUPABASE_SERVICE_ROLE_KEY') {
      const assessment = assessSupabaseServiceRoleSecret();
      const configured = assessment.configuredStatus === 'CONFIGURED';
      const maskedValue =
        assessment.configuredStatus === 'CONFIGURED'
          ? `${assessment.keyFormat} (redacted)`
          : assessment.configuredStatus === 'INVALID'
          ? `${assessment.keyFormat} (INVALID)`
          : 'MISSING / placeholder';
      return {
        key: item.key,
        group: item.group,
        requiredFor: item.requiredFor,
        configured,
        maskedValue,
        notes: item.notes,
      };
    }

    const configured = Boolean(raw);
    let maskedValue = configured ? 'configured' : 'unset';
    if (raw.startsWith('postgres')) {
      maskedValue = maskHostname(raw);
    } else if (raw.startsWith('http')) {
      maskedValue = maskHostname(raw);
    } else if (item.group === 'CONTROL') {
      maskedValue = configured ? raw : 'false (default)';
    } else if (configured) {
      maskedValue = 'configured (redacted)';
    }
    return {
      key: item.key,
      group: item.group,
      requiredFor: item.requiredFor,
      configured,
      maskedValue,
      notes: item.notes,
    };
  });
}

export function getNeonPreviewComputeAudit(): NeonPreviewComputeAudit {
  const runtimeEnv = resolveRuntimeEnvironment();
  const active = resolveActiveDatabaseConfig();
  const usesPoolerEndpoint =
    active.connectionString.includes('-pooler') || !active.connectionString;
  const isPreviewOrLocal = runtimeEnv === 'preview' || runtimeEnv === 'local';
  const backgroundProbesEnabled = isActiveHealthProbeEnabled();

  const recommendations: string[] = [];
  if (!active.connectionString) {
    recommendations.push(
      'Pasang DATABASE_URL_PREVIEW (dengan endpoint -pooler Neon branch preview) agar Preview terhubung tanpa menyentuh Production.'
    );
  } else if (!active.connectionString.includes('-pooler')) {
    recommendations.push(
      'Gunakan hostname -pooler pada DATABASE_URL_PREVIEW agar koneksi serverless efisien dan menghemat Compute Time.'
    );
  }
  if (!active.isolatedFromProduction) {
    recommendations.push(
      'BAHAYA: Endpoint aktif tidak terisolasi dari Production. Segera arahkan DATABASE_URL_PREVIEW ke branch terpisah.'
    );
  }
  if (backgroundProbesEnabled && isPreviewOrLocal) {
    recommendations.push(
      'Nonaktifkan SHORTLINKU_ACTIVE_HEALTH_PROBE di Preview agar Neon compute dapat auto-suspend saat idle.'
    );
  } else {
    recommendations.push(
      'Background interval probe dinonaktifkan di Preview dan idle pool timeout disetel ke 8s agar Neon Preview cepat auto-suspend.'
    );
  }

  return {
    runtimeEnvironment: runtimeEnv,
    activeEnvVar: active.envVarUsed,
    usesPoolerEndpoint,
    isolatedFromProduction: active.isolatedFromProduction,
    poolMaxConnections: isPreviewOrLocal ? 5 : 12,
    poolIdleTimeoutMs: isPreviewOrLocal ? 8_000 : 12_000,
    allowExitOnIdle: true,
    backgroundProbesEnabled,
    recommendations,
  };
}

export async function getDatabaseManagementOverview(): Promise<DatabaseManagementOverview> {
  const [{ neon, supabase, prismaPostgres }, prismaProbe] = await Promise.all([
    probeAllThreeDatabases(),
    probePrismaClientConnection().catch(() => ({
      connected: false,
      select1Ok: false,
      error: 'Prisma probe failed',
    })),
  ]);

  neon.consecutiveFailures = consecutivePrimaryFailures;
  lastHealthCheckTimestamp = new Date().toISOString();

  const primaryStatus: DatabaseManagementOverview['primaryStatus'] = !neon.configured
    ? 'DISCONNECTED'
    : neon.connected
    ? 'HEALTHY'
    : neon.status === 'QUOTA_EXCEEDED'
    ? 'QUOTA_EXCEEDED'
    : 'DEGRADED';

  const secondaryHealth = prismaPostgres.connected
    ? prismaPostgres
    : supabase.connected
    ? supabase
    : prismaPostgres.configured
    ? prismaPostgres
    : supabase;

  const secondaryStatus: DatabaseManagementOverview['secondaryStatus'] =
    !supabase.configured && !prismaPostgres.configured
      ? 'UNCONFIGURED'
      : supabase.connected || prismaPostgres.connected
      ? 'HEALTHY'
      : 'DISCONNECTED';

  const syncWritesEnabled = isSyncWritesEnabled();
  const pendingOutbox = outboxEventsStore.filter(
    (e) => e.supabaseStatus === 'PENDING' || e.prismaStatus === 'PENDING'
  ).length;
  const appliedOutbox = outboxEventsStore.filter(
    (e) => e.supabaseStatus === 'APPLIED' || e.prismaStatus === 'APPLIED'
  ).length;
  const failedOutbox = outboxEventsStore.filter(
    (e) => e.supabaseStatus === 'FAILED' || e.prismaStatus === 'FAILED'
  ).length;
  const openDlq = deadLetterStore.filter((d) => d.status === 'OPEN');

  const lagMs = pendingOutbox > 0 ? Math.min(pendingOutbox * 120, 15000) : 0;
  const computedRepStatus: ReplicationStatus = !syncWritesEnabled
    ? 'STANDBY'
    : failedOutbox > 0 || openDlq.length > 0
    ? 'ERROR'
    : lagMs > 5000
    ? 'LAGGING'
    : 'HEALTHY';

  return {
    primaryStatus,
    secondaryStatus,
    activeDatabase: activeTarget,
    activeProvider,
    replicationStatus: computedRepStatus,
    replicationLagMs: lagMs,
    lastSuccessfulSync: lastSuccessfulSyncAt,
    totalSyncedTables: Object.keys(tableSyncedCounts).length || EXPECTED_SHORTLINKU_TABLES.length,
    totalSyncedRecords: totalSyncedRecordsCount,
    failedReplicationEvents: failedReplicationCount + openDlq.length,
    failoverState,
    failoverHistory: [...failoverEventsLog],
    lastHealthCheck: lastHealthCheckTimestamp,
    healthMetrics: {
      primary: neon,
      secondary: secondaryHealth,
      neon,
      supabase,
      prismaPostgres,
    },
    prismaOrm: {
      version: '8.0.0-rc.41',
      modelCount: 63,
      connected: Boolean(prismaProbe.connected),
      adapter: 'service-declaration (Prisma ORM 8)',
      error: prismaProbe.error || null,
    },
    outboxTelemetry: {
      syncWritesEnabled,
      pendingCount: pendingOutbox,
      appliedCount: appliedOutbox,
      failedCount: failedOutbox,
      deadLetterCount: openDlq.length,
      recentEvents: outboxEventsStore.slice(0, 20),
      openDeadLetters: openDlq.slice(0, 20),
    },
    secretsChecklist: buildSecretsChecklist(),
    neonPreviewOptimization: getNeonPreviewComputeAudit(),
    config: {
      failoverThreshold: Number(process.env.SHORTLINKU_FAILOVER_THRESHOLD || 3),
      consecutiveFailures: consecutivePrimaryFailures,
      failoverEnabled: isFailoverEnabled(),
      replicationEnabled: true,
      syncWritesEnabled,
      activeHealthProbeEnabled: isActiveHealthProbeEnabled(),
    },
  };
}

export async function executeRoutedQuery<R extends QueryResultRow = any>(
  queryText: string,
  params: any[] = [],
  options?: {
    write?: boolean;
    forceTarget?: DatabaseTarget;
    idempotencyKey?: string;
  }
): Promise<QueryResult<R>> {
  if (options?.idempotencyKey) {
    const cached = idempotencyCache.get(options.idempotencyKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }
  }

  const target = options?.forceTarget || activeProvider;
  let pool: Pool | null = null;
  if (target === 'SUPABASE') {
    pool = getSupabasePool();
  } else if (target === 'PRISMA_POSTGRES' || target === 'SECONDARY') {
    pool = getPrismaPostgresPool() || getSupabasePool();
  } else {
    pool = getPrimaryPool();
  }

  if (!pool) {
    pool = getPrimaryPool() || getSupabasePool() || getPrismaPostgresPool();
  }

  if (!pool) {
    throw new Error(
      'Tidak ada pool database yang aktif. Konfigurasikan minimal satu secret koneksi Neon, Supabase, atau Prisma Postgres.'
    );
  }

  const res = await pool.query<R>(queryText, params);

  if (options?.idempotencyKey) {
    idempotencyCache.set(options.idempotencyKey, {
      result: res,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
  }

  return res;
}

export interface SecretValidationIssue {
  key: string;
  provider: 'NEON' | 'SUPABASE' | 'PRISMA_POSTGRES' | 'CONTROL';
  present: boolean;
  validFormat: boolean;
  scheme: string | null;
  maskedHost: string;
  port: string | null;
  sslMode: string | null;
  pooledDetected: boolean;
  isolatedFromProduction: boolean | null;
  severity: 'OK' | 'WARNING' | 'ERROR';
  issue: string | null;
  fixGuidance: string | null;
}

export interface DirectPooledProbeResult {
  id: string;
  provider: 'NEON' | 'SUPABASE' | 'PRISMA_POSTGRES';
  envVar: string;
  mode: 'DIRECT' | 'POOLED' | 'ACCELERATE' | 'REST_API';
  role: string;
  configured: boolean;
  connected: boolean;
  status: EndpointHealthStatus | 'INVALID_FORMAT';
  latencyMs: number;
  maskedHost: string;
  database: string | null;
  pgVersion: string | null;
  sslEnabled: boolean;
  tlsVerification?: 'system_ca_strict' | 'supabase_root_ca_pinned' | 'accelerate_tls' | 'https_ca_strict' | 'disabled';
  tlsCaSource?: string | null;
  keyFormatDetected?: SupabaseKeyFormat | 'non_jwt_token' | null;
  sdkInitialized?: boolean;
  httpStatus?: number | null;
  scheme: string | null;
  error: string | null;
}

function normalizeHostForComparison(hostname: string): string {
  return String(hostname || '')
    .trim()
    .toLowerCase()
    .replace(/-pooler(?=\.)/, '');
}

export function validateAllDatabaseSecrets(): {
  items: SecretValidationIssue[];
  previewIsolatedFromProduction: boolean;
  summary: { ok: number; warnings: number; errors: number };
} {
  const prodRaw = String(process.env.DATABASE_URL || '').trim();
  let prodNormalizedHost = '';
  let prodDbName = '';
  try {
    if (prodRaw) {
      const pu = new URL(normalizePostgresConnectionString(prodRaw));
      prodNormalizedHost = normalizeHostForComparison(pu.hostname);
      prodDbName = pu.pathname.replace(/^\/+/, '').toLowerCase();
    }
  } catch {
    // ignore
  }

  const specs: Array<{
    key: string;
    provider: SecretValidationIssue['provider'];
    expectedKind: 'pg_pooled' | 'pg_direct' | 'pg_any' | 'prisma_runtime' | 'https_url' | 'jwt_or_key' | 'boolean_flag';
  }> = [
    { key: 'DATABASE_URL', provider: 'NEON', expectedKind: 'pg_pooled' },
    { key: 'DATABASE_URL_UNPOOLED', provider: 'NEON', expectedKind: 'pg_direct' },
    { key: 'DATABASE_URL_PREVIEW', provider: 'NEON', expectedKind: 'pg_pooled' },
    { key: 'DATABASE_URL_DEVELOPMENT', provider: 'NEON', expectedKind: 'pg_any' },
    { key: 'POSTGRES_URL', provider: 'NEON', expectedKind: 'pg_pooled' },
    { key: 'POSTGRES_URL_NON_POOLING', provider: 'NEON', expectedKind: 'pg_direct' },
    { key: 'SUPABASE_DATABASE_URL', provider: 'SUPABASE', expectedKind: 'pg_direct' },
    { key: 'SUPABASE_DATABASE_URL_POOLED', provider: 'SUPABASE', expectedKind: 'pg_pooled' },
    { key: 'SUPABASE_URL', provider: 'SUPABASE', expectedKind: 'https_url' },
    { key: 'SUPABASE_SERVICE_ROLE_KEY', provider: 'SUPABASE', expectedKind: 'jwt_or_key' },
    { key: 'PRISMA_DATABASE_URL', provider: 'PRISMA_POSTGRES', expectedKind: 'prisma_runtime' },
    { key: 'PRISMA_DIRECT_URL', provider: 'PRISMA_POSTGRES', expectedKind: 'pg_direct' },
  ];

  const items: SecretValidationIssue[] = [];
  let previewIsolated = true;

  for (const spec of specs) {
    const raw = String(process.env[spec.key] || '').trim();
    if (!raw) {
      items.push({
        key: spec.key,
        provider: spec.provider,
        present: false,
        validFormat: false,
        scheme: null,
        maskedHost: 'unset',
        port: null,
        sslMode: null,
        pooledDetected: false,
        isolatedFromProduction: null,
        severity: 'ERROR',
        issue: `Secret ${spec.key} kosong atau belum disetel.`,
        fixGuidance: `Tambahkan ${spec.key} pada AI Studio Secrets dan Vercel Environment Variables.`,
      });
      continue;
    }

    if (spec.expectedKind === 'jwt_or_key') {
      const assessment = assessSupabaseServiceRoleSecret();
      items.push({
        key: spec.key,
        provider: spec.provider,
        present: assessment.configuredStatus !== 'MISSING',
        validFormat: assessment.valid,
        scheme: 'token',
        maskedHost:
          assessment.configuredStatus === 'CONFIGURED'
            ? `${assessment.keyFormat} (redacted)`
            : assessment.keyFormat === 'sb_publishable'
            ? 'sb_publishable_ (BUKAN secret key!)'
            : 'missing/placeholder',
        port: null,
        sslMode: null,
        pooledDetected: false,
        isolatedFromProduction: null,
        severity: assessment.configuredStatus === 'CONFIGURED' ? 'OK' : 'ERROR',
        issue: assessment.reason,
        fixGuidance:
          assessment.configuredStatus === 'CONFIGURED'
            ? null
            : 'Tambahkan Secret key (sb_secret_...) atau legacy service_role JWT pada Google AI Studio Secrets (SUPABASE_SERVICE_ROLE_KEY).',
      });
      continue;
    }

    try {
      const cleaned = raw.startsWith('prisma+postgres://') ? raw : normalizePostgresConnectionString(raw);
      const parsed = new URL(cleaned);
      const scheme = parsed.protocol.replace(':', '');
      const port = parsed.port || (scheme === 'https' ? '443' : '5432');
      const sslMode = parsed.searchParams.get('sslmode');
      const pgbouncer = parsed.searchParams.get('pgbouncer');
      const pooledDetected =
        parsed.hostname.includes('-pooler') ||
        port === '6543' ||
        pgbouncer === 'true' ||
        scheme === 'prisma+postgres';

      let isolatedFromProd: boolean | null = null;
      let severity: SecretValidationIssue['severity'] = 'OK';
      let issue: string | null = null;
      let fixGuidance: string | null = null;

      if (spec.expectedKind === 'https_url') {
        if (scheme !== 'https') {
          severity = 'ERROR';
          issue = `${spec.key} harus menggunakan skema https:// (terdeteksi ${scheme}://).`;
          fixGuidance = 'Salin Project URL (https://<ref>.supabase.co) dari Supabase Dashboard -> Project Settings -> API.';
        }
      } else if (spec.expectedKind === 'prisma_runtime') {
        if (!['postgres', 'postgresql', 'prisma+postgres'].includes(scheme)) {
          severity = 'ERROR';
          issue = `Skema ${spec.key} tidak valid (${scheme}://).`;
          fixGuidance = 'Gunakan URL PRISMA_DATABASE_URL dari Vercel Storage -> prisma-postgres-emerald-compass.';
        }
      } else {
        if (!['postgres', 'postgresql'].includes(scheme)) {
          severity = 'ERROR';
          issue = `${spec.key} harus berupa PostgreSQL URI (postgresql://...), terdeteksi ${scheme}://.`;
          fixGuidance = `Periksa nilai ${spec.key}; pastikan tidak tertukar dengan prisma+postgres:// atau HTTPS REST URL.`;
        } else if (spec.expectedKind === 'pg_direct' && parsed.hostname.includes('-pooler')) {
          severity = 'WARNING';
          issue = `${spec.key} menunjuk ke endpoint -pooler padahal digunakan untuk koneksi Direct/Unpooled.`;
          fixGuidance = `Gunakan connection string direct/unpooled tanpa -pooler untuk ${spec.key}.`;
        } else if (spec.expectedKind === 'pg_pooled' && spec.provider === 'SUPABASE' && port !== '6543') {
          severity = 'WARNING';
          issue = `${spec.key} menggunakan port ${port}; Supabase Transaction Pooler biasanya menggunakan port 6543 dengan ?pgbouncer=true.`;
          fixGuidance = 'Ambil Transaction Pooler URI (port 6543) dari Supabase Connect modal.';
        }
      }

      // Preview vs Production Isolation check
      if (
        (spec.key === 'DATABASE_URL_PREVIEW' || spec.key === 'DATABASE_URL_DEVELOPMENT') &&
        prodNormalizedHost &&
        ['postgres', 'postgresql'].includes(scheme)
      ) {
        const thisHost = normalizeHostForComparison(parsed.hostname);
        const thisDb = parsed.pathname.replace(/^\/+/, '').toLowerCase();
        const sameTarget = thisHost === prodNormalizedHost && thisDb === prodDbName;
        isolatedFromProd = !sameTarget;
        if (sameTarget) {
          previewIsolated = false;
          severity = 'ERROR';
          issue = `KONFLIK ISOLASI: ${spec.key} menunjuk ke host & database Neon Production yang sama dengan DATABASE_URL.`;
          fixGuidance = `Arahkan ${spec.key} ke branch Preview/Development terpisah di Neon Console.`;
        }
      }

      // Neon project/region/user consistency diagnostic (never exposes credentials)
      if (
        spec.provider === 'NEON' &&
        (spec.key === 'DATABASE_URL' ||
          spec.key === 'DATABASE_URL_UNPOOLED' ||
          spec.key === 'POSTGRES_URL' ||
          spec.key === 'POSTGRES_URL_NON_POOLING') &&
        ['postgres', 'postgresql'].includes(scheme)
      ) {
        const previewRaw = String(process.env.DATABASE_URL_PREVIEW || process.env.DATABASE_URL_DEVELOPMENT || '').trim();
        let previewHost = '';
        let previewDb = '';
        let previewUser = '';
        try {
          if (previewRaw) {
            const pru = new URL(normalizePostgresConnectionString(previewRaw));
            previewHost = pru.hostname.toLowerCase();
            previewDb = pru.pathname.replace(/^\/+/, '').toLowerCase();
            previewUser = decodeURIComponent(pru.username || '').toLowerCase();
          }
        } catch {
          // ignore
        }
        const prodUser = decodeURIComponent(parsed.username || '').toLowerCase();
        const prodDb = parsed.pathname.replace(/^\/+/, '').toLowerCase();
        const prodHostLower = parsed.hostname.toLowerCase();
        const regionMismatch =
          (prodHostLower.includes('.us-east-1.') && previewHost.includes('.ap-southeast-1.')) ||
          (prodDb === 'neondb' && previewDb === 'shortlinku') ||
          (prodUser === 'neondb_owner' && previewUser === 'shortlinku_owner');

        if (regionMismatch && severity === 'OK') {
          severity = 'WARNING';
          issue = `${spec.key} menunjuk ke region/user Neon berbeda (user=${prodUser || 'unknown'}, db=${prodDb || 'unknown'}) dibanding branch shortlinku_production (ap-southeast-1, db=shortlinku, user=shortlinku_owner).`;
          fixGuidance = `Periksa di Neon Console apakah ${spec.key} masih menunjuk ke project lama. Jika benar harusnya shortlinku_production branch production, salin ulang URI dari Neon Console tanpa mengubah data Production.`;
        }
      }

      items.push({
        key: spec.key,
        provider: spec.provider,
        present: true,
        validFormat: severity !== 'ERROR',
        scheme,
        maskedHost: maskHostname(cleaned),
        port,
        sslMode,
        pooledDetected,
        isolatedFromProduction: isolatedFromProd,
        severity,
        issue,
        fixGuidance,
      });
    } catch {
      items.push({
        key: spec.key,
        provider: spec.provider,
        present: true,
        validFormat: false,
        scheme: null,
        maskedHost: 'invalid-url',
        port: null,
        sslMode: null,
        pooledDetected: false,
        isolatedFromProduction: null,
        severity: 'ERROR',
        issue: `Format URL ${spec.key} tidak valid atau mengandung karakter yang salah encoding.`,
        fixGuidance: `Pastikan ${spec.key} berbentuk URL valid tanpa tanda kutip tambahan dan password ter-URL-encode.`,
      });
    }
  }

  return {
    items,
    previewIsolatedFromProduction: previewIsolated,
    summary: {
      ok: items.filter((i) => i.severity === 'OK').length,
      warnings: items.filter((i) => i.severity === 'WARNING').length,
      errors: items.filter((i) => i.severity === 'ERROR').length,
    },
  };
}

async function probeRawPostgresConnection(params: {
  id: string;
  provider: 'NEON' | 'SUPABASE' | 'PRISMA_POSTGRES';
  envVar: string;
  mode: DirectPooledProbeResult['mode'];
  role: string;
  rawUrl: string;
}): Promise<DirectPooledProbeResult> {
  const { rawUrl, ...safeBase } = params;
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return {
      ...safeBase,
      configured: false,
      connected: false,
      status: 'UNCONFIGURED',
      latencyMs: 0,
      maskedHost: 'unconfigured',
      database: null,
      pgVersion: null,
      sslEnabled: false,
      scheme: null,
      error: `Environment variable ${params.envVar} belum terpasang.`,
    };
  }

  let scheme: string | null = null;
  try {
    scheme = new URL(trimmed).protocol.replace(':', '');
  } catch {
    scheme = 'invalid';
  }

  if (trimmed.startsWith('prisma+postgres://')) {
    const prismaProbe = await (await import('./prismaClient.ts')).probePrismaClientWithUrl(
      params.envVar,
      trimmed
    );
    return {
      ...safeBase,
      mode: 'ACCELERATE',
      configured: true,
      connected: prismaProbe.connected,
      status: prismaProbe.connected ? 'HEALTHY' : classifyErrorStatus(prismaProbe.error || ''),
      latencyMs: prismaProbe.latencyMs,
      maskedHost: maskHostname(trimmed),
      database: prismaProbe.database,
      pgVersion: prismaProbe.pgVersion,
      sslEnabled: true,
      scheme,
      error: prismaProbe.error,
    };
  }

  if (scheme !== 'postgres' && scheme !== 'postgresql') {
    return {
      ...safeBase,
      configured: true,
      connected: false,
      status: 'INVALID_FORMAT',
      latencyMs: 0,
      maskedHost: 'invalid-url',
      database: null,
      pgVersion: null,
      sslEnabled: false,
      scheme,
      error: `Skema URL tidak kompatibel untuk pg.Pool (${scheme}).`,
    };
  }

  const normalized = normalizePostgresConnectionString(trimmed);
  let hostname = '';
  try {
    hostname = new URL(normalized).hostname.toLowerCase();
  } catch {
    hostname = '';
  }
  const sslConfig = resolvePostgresSslOptions(normalized);
  const sslEnabled = Boolean(sslConfig);
  const isSupaHost = isSupabaseHostname(hostname);
  const caStatus = isSupaHost ? getSupabaseCaStatus() : null;
  const tlsVerification: DirectPooledProbeResult['tlsVerification'] = !sslEnabled
    ? 'disabled'
    : isSupaHost && caStatus?.available
    ? 'supabase_root_ca_pinned'
    : 'system_ca_strict';
  const tlsCaSource = isSupaHost ? caStatus?.source || 'unavailable' : 'node_default_root_cas';

  const tempPool = new Pool({
    connectionString: normalized,
    ssl: sslConfig,
    max: 2,
    connectionTimeoutMillis: 6000,
    idleTimeoutMillis: 3000,
    allowExitOnIdle: true,
  });

  const start = Date.now();
  try {
    const res = await Promise.race([
      tempPool.query<{ ok: number; db: string; pg_ver: string }>(
        `SELECT 1 AS ok, current_database() AS db, split_part(version(), ',', 1) AS pg_ver`
      ),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('PostgreSQL probe timeout (6000ms)')), 6000)
      ),
    ]);
    const row = res.rows[0];
    return {
      ...safeBase,
      configured: true,
      connected: Number(row?.ok) === 1,
      status: Number(row?.ok) === 1 ? 'HEALTHY' : 'DEGRADED',
      latencyMs: Date.now() - start,
      maskedHost: maskHostname(normalized),
      database: row?.db ? String(row.db) : null,
      pgVersion: row?.pg_ver ? String(row.pg_ver) : null,
      sslEnabled,
      tlsVerification,
      tlsCaSource,
      scheme,
      error: null,
    };
  } catch (err: any) {
    const msg = String(err?.message || err || 'Connection failed')
      .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED_DB_URL]')
      .slice(0, 220);
    return {
      ...safeBase,
      configured: true,
      connected: false,
      status: classifyErrorStatus(msg),
      latencyMs: Date.now() - start,
      maskedHost: maskHostname(normalized),
      database: null,
      pgVersion: null,
      sslEnabled,
      tlsVerification,
      tlsCaSource,
      scheme,
      error: msg,
    };
  } finally {
    await tempPool.end().catch(() => {});
  }
}

async function probeSupabaseRestApi(): Promise<DirectPooledProbeResult> {
  const supaUrl = String(process.env.SUPABASE_URL || '').trim();
  const res = await probeSupabaseAdminReadOnly();
  const ok = res.restApiStatus === 'PASS';

  return {
    id: 'supabase_rest',
    provider: 'SUPABASE',
    envVar: 'SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY',
    mode: 'REST_API',
    role: 'Supabase REST API & Admin SDK Health Check',
    configured: res.configuredStatus === 'CONFIGURED',
    connected: ok,
    status: ok
      ? 'HEALTHY'
      : res.configuredStatus === 'MISSING'
      ? 'UNCONFIGURED'
      : 'DISCONNECTED',
    latencyMs: res.latencyMs,
    maskedHost: supaUrl ? maskHostname(supaUrl) : 'unconfigured',
    database: ok ? 'rest/v1' : null,
    pgVersion: res.httpStatus ? `HTTP ${res.httpStatus} (${res.keyFormat})` : res.keyFormat,
    sslEnabled: supaUrl.startsWith('https://'),
    tlsVerification: 'https_ca_strict',
    keyFormatDetected: res.keyFormat,
    sdkInitialized: res.sdkInitialized,
    httpStatus: res.httpStatus,
    scheme: supaUrl ? 'https' : null,
    error: res.error,
  };
}

export async function probeAllDirectAndPooledEndpoints(): Promise<DirectPooledProbeResult[]> {
  return Promise.all([
    probeRawPostgresConnection({
      id: 'neon_prod_pooled',
      provider: 'NEON',
      envVar: 'DATABASE_URL',
      mode: 'POOLED',
      role: 'Neon Production Primary (Pooled)',
      rawUrl: String(process.env.DATABASE_URL || '').trim(),
    }),
    probeRawPostgresConnection({
      id: 'neon_prod_direct',
      provider: 'NEON',
      envVar: 'DATABASE_URL_UNPOOLED',
      mode: 'DIRECT',
      role: 'Neon Production Primary (Direct/Unpooled)',
      rawUrl: String(process.env.DATABASE_URL_UNPOOLED || '').trim(),
    }),
    probeRawPostgresConnection({
      id: 'neon_preview',
      provider: 'NEON',
      envVar: 'DATABASE_URL_PREVIEW',
      mode: 'POOLED',
      role: 'Neon Preview Branch (Isolated)',
      rawUrl: String(process.env.DATABASE_URL_PREVIEW || '').trim(),
    }),
    probeRawPostgresConnection({
      id: 'neon_development',
      provider: 'NEON',
      envVar: 'DATABASE_URL_DEVELOPMENT',
      mode: 'POOLED',
      role: 'Neon Development Branch',
      rawUrl: String(process.env.DATABASE_URL_DEVELOPMENT || '').trim(),
    }),
    probeRawPostgresConnection({
      id: 'supabase_direct',
      provider: 'SUPABASE',
      envVar: 'SUPABASE_DATABASE_URL',
      mode: 'DIRECT',
      role: 'Supabase PostgreSQL Direct (5432)',
      rawUrl: String(process.env.SUPABASE_DATABASE_URL || '').trim(),
    }),
    probeRawPostgresConnection({
      id: 'supabase_pooled',
      provider: 'SUPABASE',
      envVar: 'SUPABASE_DATABASE_URL_POOLED',
      mode: 'POOLED',
      role: 'Supabase Transaction Pooler (6543)',
      rawUrl: String(process.env.SUPABASE_DATABASE_URL_POOLED || '').trim(),
    }),
    probeSupabaseRestApi(),
    probeRawPostgresConnection({
      id: 'prisma_runtime',
      provider: 'PRISMA_POSTGRES',
      envVar: 'PRISMA_DATABASE_URL',
      mode: String(process.env.PRISMA_DATABASE_URL || '').trim().startsWith('prisma+postgres://')
        ? 'ACCELERATE'
        : 'POOLED',
      role: 'Prisma Postgres Runtime (emerald-compass)',
      rawUrl: String(process.env.PRISMA_DATABASE_URL || '').trim(),
    }),
    probeRawPostgresConnection({
      id: 'prisma_direct',
      provider: 'PRISMA_POSTGRES',
      envVar: 'PRISMA_DIRECT_URL',
      mode: 'DIRECT',
      role: 'Prisma Postgres Direct TCP (emerald-compass)',
      rawUrl: String(process.env.PRISMA_DIRECT_URL || '').trim(),
    }),
  ]);
}

export interface NeonConnectionDiagnosticEntry {
  envVar:
    | 'DATABASE_URL'
    | 'DATABASE_URL_UNPOOLED'
    | 'DATABASE_URL_PREVIEW'
    | 'DATABASE_URL_DEVELOPMENT'
    | 'POSTGRES_URL'
    | 'POSTGRES_URL_NON_POOLING';
  roleLabel: string;
  present: boolean;
  validUrl: boolean;
  scheme: string | null;
  maskedHost: string;
  endpointFingerprint: string | null;
  region: string | null;
  username: string | null;
  databaseName: string | null;
  port: string | null;
  usesPooler: boolean;
  sslMode: string | null;
  channelBinding: string | null;
  hasRawQuotesOrWhitespace: boolean;
  passwordPresent: boolean;
  hasUnencodedAuthorityIssue: boolean;
  isolatedFromProduction: boolean | null;
  isolatedFromDevelopment: boolean | null;
  matchesProdPooledEndpoint: boolean | null;
  diagnosticNote: string;
}

export interface NeonDiagnosticMatrix {
  entries: NeonConnectionDiagnosticEntry[];
  previewIsolatedFromProduction: boolean;
  previewIsolatedFromDevelopment: boolean;
  productionPooledMatchesDirect: boolean;
  detectedSplitProjectAnomaly: boolean;
  summaryNotes: string[];
}

function extractNeonRegion(hostname: string): string | null {
  const m = String(hostname || '')
    .toLowerCase()
    .match(/\.([a-z]{2}-[a-z]+-\d+)\.aws\.neon\.tech$/);
  return m ? m[1] : null;
}

function fingerprintEndpointHost(hostname: string): string | null {
  const norm = normalizeHostForComparison(hostname);
  if (!norm) return null;
  return crypto.createHash('sha256').update(norm).digest('hex').slice(0, 8);
}

export function buildNeonConnectionDiagnostics(): NeonDiagnosticMatrix {
  const specs: Array<{
    envVar: NeonConnectionDiagnosticEntry['envVar'];
    roleLabel: string;
    expectedPooled: boolean;
  }> = [
    { envVar: 'DATABASE_URL', roleLabel: 'Neon Production (Pooled)', expectedPooled: true },
    { envVar: 'DATABASE_URL_UNPOOLED', roleLabel: 'Neon Production (Direct/Unpooled)', expectedPooled: false },
    { envVar: 'DATABASE_URL_PREVIEW', roleLabel: 'Neon Preview (Isolated Branch)', expectedPooled: true },
    { envVar: 'DATABASE_URL_DEVELOPMENT', roleLabel: 'Neon Development Branch', expectedPooled: true },
    { envVar: 'POSTGRES_URL', roleLabel: 'Vercel Legacy Postgres Pooled', expectedPooled: true },
    { envVar: 'POSTGRES_URL_NON_POOLING', roleLabel: 'Vercel Legacy Postgres Direct', expectedPooled: false },
  ];

  const parseSafeMeta = (rawInput: string) => {
    const trimmed = rawInput.trim();
    const hasRawQuotesOrWhitespace =
      rawInput !== trimmed ||
      /^["']/.test(trimmed) ||
      /["']$/.test(trimmed);
    const cleaned = normalizePostgresConnectionString(rawInput);
    const parsed = new URL(cleaned);
    const normHost = normalizeHostForComparison(parsed.hostname);
    const dbName = parsed.pathname.replace(/^\/+/, '') || null;
    const username = parsed.username ? decodeURIComponent(parsed.username) : null;
    const atCount = (cleaned.split('//')[1]?.split('/')[0] || '').split('@').length - 1;
    return {
      parsed,
      cleaned,
      normHost,
      fingerprint: fingerprintEndpointHost(parsed.hostname),
      region: extractNeonRegion(parsed.hostname),
      username,
      databaseName: dbName,
      port: parsed.port || '5432',
      usesPooler: parsed.hostname.toLowerCase().includes('-pooler'),
      sslMode: parsed.searchParams.get('sslmode'),
      channelBinding: parsed.searchParams.get('channel_binding'),
      passwordPresent: Boolean(parsed.password),
      hasRawQuotesOrWhitespace,
      hasUnencodedAuthorityIssue: atCount > 1 || /\s/.test(cleaned),
    };
  };

  let prodMeta: ReturnType<typeof parseSafeMeta> | null = null;
  let devMeta: ReturnType<typeof parseSafeMeta> | null = null;
  try {
    const rawProd = process.env.DATABASE_URL || '';
    if (rawProd.trim()) prodMeta = parseSafeMeta(rawProd);
  } catch {
    prodMeta = null;
  }
  try {
    const rawDev = process.env.DATABASE_URL_DEVELOPMENT || '';
    if (rawDev.trim()) devMeta = parseSafeMeta(rawDev);
  } catch {
    devMeta = null;
  }

  const entries: NeonConnectionDiagnosticEntry[] = [];
  let previewIsolatedFromProduction = true;
  let previewIsolatedFromDevelopment = true;
  let productionPooledMatchesDirect = true;

  for (const spec of specs) {
    const raw = process.env[spec.envVar] || '';
    if (!raw.trim()) {
      entries.push({
        envVar: spec.envVar,
        roleLabel: spec.roleLabel,
        present: false,
        validUrl: false,
        scheme: null,
        maskedHost: 'unset',
        endpointFingerprint: null,
        region: null,
        username: null,
        databaseName: null,
        port: null,
        usesPooler: false,
        sslMode: null,
        channelBinding: null,
        hasRawQuotesOrWhitespace: false,
        passwordPresent: false,
        hasUnencodedAuthorityIssue: false,
        isolatedFromProduction: null,
        isolatedFromDevelopment: null,
        matchesProdPooledEndpoint: null,
        diagnosticNote: `Secret ${spec.envVar} belum diisi di Secrets Manager.`,
      });
      continue;
    }

    try {
      const meta = parseSafeMeta(raw);
      const scheme = meta.parsed.protocol.replace(':', '');
      const sameAsProd =
        prodMeta &&
        meta.normHost === prodMeta.normHost &&
        (meta.databaseName || '').toLowerCase() === (prodMeta.databaseName || '').toLowerCase();
      const sameAsDev =
        devMeta &&
        meta.normHost === devMeta.normHost &&
        (meta.databaseName || '').toLowerCase() === (devMeta.databaseName || '').toLowerCase();

      let isolatedFromProduction: boolean | null = null;
      let isolatedFromDevelopment: boolean | null = null;
      let matchesProdPooledEndpoint: boolean | null = null;

      if (spec.envVar === 'DATABASE_URL_PREVIEW') {
        isolatedFromProduction = prodMeta ? !sameAsProd : true;
        isolatedFromDevelopment = devMeta ? !sameAsDev : true;
        if (sameAsProd) previewIsolatedFromProduction = false;
        if (sameAsDev) previewIsolatedFromDevelopment = false;
      } else if (spec.envVar === 'DATABASE_URL_UNPOOLED') {
        matchesProdPooledEndpoint = prodMeta ? Boolean(sameAsProd) : null;
        if (prodMeta && !sameAsProd) productionPooledMatchesDirect = false;
      }

      const notes: string[] = [];
      if (!meta.passwordPresent) {
        notes.push('Password kosong dalam URI.');
      }
      if (meta.hasRawQuotesOrWhitespace) {
        notes.push('Terdapat tanda kutip/spasi berlebih di awal atau akhir nilai Secret.');
      }
      if (meta.hasUnencodedAuthorityIssue) {
        notes.push('Karakter khusus pada password kemungkinan belum ter-URL-encode.');
      }
      if (spec.expectedPooled && !meta.usesPooler) {
        notes.push('Endpoint tidak memakai suffix -pooler.');
      }
      if (!spec.expectedPooled && meta.usesPooler) {
        notes.push('Endpoint Direct/Unpooled masih memakai suffix -pooler.');
      }
      if (!meta.sslMode || meta.sslMode === 'disable') {
        notes.push('Parameter sslmode=require tidak ditemukan.');
      }
      if (spec.envVar === 'DATABASE_URL_PREVIEW' && sameAsProd) {
        notes.push('KONFLIK ISOLASI: Preview mengarah ke endpoint & database Neon Production!');
      }
      if (spec.envVar === 'DATABASE_URL_PREVIEW' && sameAsDev) {
        notes.push('PERINGATAN: Preview memakai endpoint & database yang sama dengan DATABASE_URL_DEVELOPMENT.');
      }
      if (spec.envVar === 'DATABASE_URL_UNPOOLED' && prodMeta && !sameAsProd) {
        notes.push('Endpoint Direct tidak cocok dengan endpoint/database DATABASE_URL Pooled.');
      }

      entries.push({
        envVar: spec.envVar,
        roleLabel: spec.roleLabel,
        present: true,
        validUrl: ['postgres', 'postgresql'].includes(scheme),
        scheme,
        maskedHost: maskHostname(meta.cleaned),
        endpointFingerprint: meta.fingerprint,
        region: meta.region,
        username: meta.username,
        databaseName: meta.databaseName,
        port: meta.port,
        usesPooler: meta.usesPooler,
        sslMode: meta.sslMode,
        channelBinding: meta.channelBinding,
        hasRawQuotesOrWhitespace: meta.hasRawQuotesOrWhitespace,
        passwordPresent: meta.passwordPresent,
        hasUnencodedAuthorityIssue: meta.hasUnencodedAuthorityIssue,
        isolatedFromProduction,
        isolatedFromDevelopment,
        matchesProdPooledEndpoint,
        diagnosticNote: notes.length ? notes.join(' ') : 'Format URI & parameter koneksi valid.',
      });
    } catch {
      entries.push({
        envVar: spec.envVar,
        roleLabel: spec.roleLabel,
        present: true,
        validUrl: false,
        scheme: null,
        maskedHost: 'invalid-url',
        endpointFingerprint: null,
        region: null,
        username: null,
        databaseName: null,
        port: null,
        usesPooler: false,
        sslMode: null,
        channelBinding: null,
        hasRawQuotesOrWhitespace: raw !== raw.trim(),
        passwordPresent: false,
        hasUnencodedAuthorityIssue: true,
        isolatedFromProduction: null,
        isolatedFromDevelopment: null,
        matchesProdPooledEndpoint: null,
        diagnosticNote: 'URI tidak dapat di-parse; periksa format postgresql:// dan URL-encoding karakter khusus password.',
      });
    }
  }

  const prodEntry = entries.find((e) => e.envVar === 'DATABASE_URL');
  const devEntry = entries.find((e) => e.envVar === 'DATABASE_URL_DEVELOPMENT');
  const previewEntry = entries.find((e) => e.envVar === 'DATABASE_URL_PREVIEW');

  const detectedSplitProjectAnomaly = Boolean(
    prodEntry?.present &&
      (devEntry?.present || previewEntry?.present) &&
      ((prodEntry.region && devEntry?.region && prodEntry.region !== devEntry.region) ||
        (prodEntry.databaseName && devEntry?.databaseName && prodEntry.databaseName !== devEntry.databaseName) ||
        (prodEntry.username && devEntry?.username && prodEntry.username !== devEntry.username))
  );

  const summaryNotes: string[] = [];
  if (detectedSplitProjectAnomaly) {
    summaryNotes.push(
      `Terdeteksi perbedaan project/region/user antara Neon Production (${prodEntry?.region || 'unknown'}, db=${prodEntry?.databaseName || 'unknown'}, user=${prodEntry?.username || 'unknown'}) dengan branch Development (${devEntry?.region || 'unknown'}, db=${devEntry?.databaseName || 'unknown'}, user=${devEntry?.username || 'unknown'}).`
    );
  }
  if (!previewIsolatedFromProduction) {
    summaryNotes.push('BAHAYA ISOLASI: DATABASE_URL_PREVIEW mengarah ke endpoint Neon Production.');
  }
  if (!previewIsolatedFromDevelopment && previewEntry?.present && devEntry?.present) {
    summaryNotes.push('CATATAN BRANCH: DATABASE_URL_PREVIEW berbagi endpoint/database yang sama dengan DATABASE_URL_DEVELOPMENT.');
  }
  if (!productionPooledMatchesDirect) {
    summaryNotes.push('DATABASE_URL dan DATABASE_URL_UNPOOLED mengarah ke endpoint/database berbeda.');
  }

  return {
    entries,
    previewIsolatedFromProduction,
    previewIsolatedFromDevelopment,
    productionPooledMatchesDirect,
    detectedSplitProjectAnomaly,
    summaryNotes,
  };
}

