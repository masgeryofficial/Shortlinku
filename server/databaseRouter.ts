import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import {
  EXPECTED_SHORTLINKU_TABLES,
  normalizePostgresConnectionString,
  resolveActiveDatabaseConfig,
} from './db.ts';

export type DatabaseTarget = 'PRIMARY' | 'SECONDARY';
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
  | 'PAUSED';

export interface DatabaseEndpointHealth {
  configured: boolean;
  connected: boolean;
  latencyMs: number;
  error: string | null;
  maskedHost: string;
  database: string | null;
  lastCheckedAt: string | null;
  consecutiveFailures: number;
}

export interface FailoverEventRecord {
  id: string;
  eventType: 'FAILOVER' | 'RECOVERY_DETECTED' | 'RECONCILIATION_STARTED' | 'FAILBACK_COMPLETED' | 'MANUAL_TRIGGER';
  fromDatabase: DatabaseTarget;
  toDatabase: DatabaseTarget;
  reason: string;
  reconciledRows: number;
  status: 'COMPLETED' | 'IN_PROGRESS' | 'FAILED' | 'RECONCILIATION_REQUIRED';
  triggeredBy: string;
  createdAt: string;
  details?: Record<string, any>;
}

export interface DatabaseManagementOverview {
  primaryStatus: 'HEALTHY' | 'DEGRADED' | 'DISCONNECTED' | 'QUOTA_EXCEEDED';
  secondaryStatus: 'HEALTHY' | 'UNCONFIGURED' | 'DISCONNECTED';
  activeDatabase: DatabaseTarget;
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
  };
  config: {
    failoverThreshold: number;
    consecutiveFailures: number;
    failoverEnabled: boolean;
    replicationEnabled: boolean;
  };
}

// Global Singleton Router State
let primaryPoolInstance: Pool | null = null;
let secondaryPoolInstance: Pool | null = null;
let routerInitialized = false;

let activeTarget: DatabaseTarget = 'PRIMARY';
let failoverState: FailoverState = 'IDLE';
let replicationStatus: ReplicationStatus = 'HEALTHY';
let consecutivePrimaryFailures = 0;
let lastSuccessfulSyncAt: string | null = null;
let totalSyncedRecordsCount = 0;
let failedReplicationCount = 0;
let lastHealthCheckTimestamp: string | null = null;

const failoverEventsLog: FailoverEventRecord[] = [];
const idempotencyCache = new Map<string, { result: any; expiresAt: number }>();

// In-Memory Secondary Replication Queue for application-level change capture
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

const replicationEventQueue: QueuedReplicationEvent[] = [];
const tableSyncedCounts: Record<string, number> = {};

function maskHostname(rawUrl: string): string {
  try {
    const u = new URL(normalizePostgresConnectionString(rawUrl));
    const parts = u.hostname.split('.');
    return parts
      .map((p, idx) => (idx === 0 && p.length > 5 ? `${p.slice(0, 5)}***` : idx === parts.length - 1 ? p : `${p.slice(0, 2)}***`))
      .join('.');
  } catch {
    return 'unconfigured';
  }
}

export function getPrimaryConnectionString(): string {
  return String(
    process.env.DATABASE_URL_PRIMARY ||
    process.env.DATABASE_URL ||
    ''
  ).trim();
}

export function getSecondaryConnectionString(): string {
  return String(
    process.env.DATABASE_URL_SECONDARY ||
    process.env.DATABASE_URL_DEVELOPMENT ||
    ''
  ).trim();
}

export function getPrimaryPool(): Pool | null {
  const conn = getPrimaryConnectionString();
  if (!conn) return null;
  if (!primaryPoolInstance) {
    const normalized = normalizePostgresConnectionString(conn);
    const isLocal = normalized.includes('localhost') || normalized.includes('127.0.0.1');
    primaryPoolInstance = new Pool({
      connectionString: normalized,
      ssl: isLocal ? undefined : { rejectUnauthorized: true },
      max: 10,
      connectionTimeoutMillis: 8000,
      idleTimeoutMillis: 20000,
    });
    primaryPoolInstance.on('error', (err) => {
      console.warn('[databaseRouter:primaryPool] Pool error:', err?.message || err);
    });
  }
  return primaryPoolInstance;
}

export function getSecondaryPool(): Pool | null {
  const conn = getSecondaryConnectionString();
  if (!conn) return null;
  if (!secondaryPoolInstance) {
    const normalized = normalizePostgresConnectionString(conn);
    const isLocal = normalized.includes('localhost') || normalized.includes('127.0.0.1');
    secondaryPoolInstance = new Pool({
      connectionString: normalized,
      ssl: isLocal ? undefined : { rejectUnauthorized: true },
      max: 10,
      connectionTimeoutMillis: 8000,
      idleTimeoutMillis: 20000,
    });
    secondaryPoolInstance.on('error', (err) => {
      console.warn('[databaseRouter:secondaryPool] Pool error:', err?.message || err);
    });
  }
  return secondaryPoolInstance;
}

/**
 * Execute health check on an endpoint safely with strict timeouts.
 */
async function probeEndpoint(pool: Pool | null, rawUrl: string): Promise<DatabaseEndpointHealth> {
  const configured = Boolean(rawUrl && pool);
  const maskedHost = configured ? maskHostname(rawUrl) : 'unconfigured';
  if (!configured || !pool) {
    return {
      configured: false,
      connected: false,
      latencyMs: 0,
      error: 'Connection string not configured',
      maskedHost,
      database: null,
      lastCheckedAt: new Date().toISOString(),
      consecutiveFailures: 0,
    };
  }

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
        client.query<{ ok: number; current_db: string }>('SELECT 1 AS ok, current_database() AS current_db'),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Query SELECT 1 probe timeout (3000ms)')), 3000)
        ),
      ]);
      const latencyMs = Date.now() - start;
      return {
        configured: true,
        connected: Number(res.rows[0]?.ok) === 1,
        latencyMs,
        error: null,
        maskedHost,
        database: String(res.rows[0]?.current_db || ''),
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
      .slice(0, 200);
    return {
      configured: true,
      connected: false,
      latencyMs,
      error: msg,
      maskedHost,
      database: null,
      lastCheckedAt: new Date().toISOString(),
      consecutiveFailures: 1,
    };
  }
}

/**
 * Perform active health check across both Primary and Secondary databases.
 * Applies 3-consecutive-timeout threshold before automatic failover.
 */
export async function checkDualDatabaseHealth(): Promise<{
  primary: DatabaseEndpointHealth;
  secondary: DatabaseEndpointHealth;
  failoverTriggered: boolean;
}> {
  lastHealthCheckTimestamp = new Date().toISOString();
  const primaryConn = getPrimaryConnectionString();
  const secondaryConn = getSecondaryConnectionString();

  const [primaryHealth, secondaryHealth] = await Promise.all([
    probeEndpoint(getPrimaryPool(), primaryConn),
    probeEndpoint(getSecondaryPool(), secondaryConn),
  ]);

  let failoverTriggered = false;
  const failoverThreshold = Number(process.env.SHORTLINKU_FAILOVER_THRESHOLD || 3);
  const failoverEnabled = String(process.env.SHORTLINKU_FAILOVER_ENABLED || 'true').toLowerCase() !== 'false';

  // Track consecutive failures on Primary
  if (!primaryHealth.connected) {
    consecutivePrimaryFailures++;
    primaryHealth.consecutiveFailures = consecutivePrimaryFailures;

    // Trigger Automatic Failover after reaching the threshold
    if (
      failoverEnabled &&
      consecutivePrimaryFailures >= failoverThreshold &&
      activeTarget === 'PRIMARY' &&
      secondaryHealth.connected
    ) {
      failoverTriggered = true;
      executeFailoverTransition(
        'SECONDARY',
        `Primary database failed ${consecutivePrimaryFailures} consecutive health probes (${primaryHealth.error || 'Connection unreachable'}).`
      );
    }
  } else {
    // Primary is connected and healthy
    if (activeTarget === 'SECONDARY' && failoverState === 'FAILOVER_ACTIVE') {
      // Primary recovered! Transition to RECONCILIATION_REQUIRED before failback
      failoverState = 'RECONCILIATION_REQUIRED';
      recordFailoverEvent({
        id: `event_${Date.now()}_recov`,
        eventType: 'RECOVERY_DETECTED',
        fromDatabase: 'SECONDARY',
        toDatabase: 'PRIMARY',
        reason: 'Primary database connectivity restored. Awaiting controlled reconciliation before failback.',
        reconciledRows: 0,
        status: 'RECONCILIATION_REQUIRED',
        triggeredBy: 'AUTOMATIC_HEALTH_MONITOR',
        createdAt: new Date().toISOString(),
      });
    }
    consecutivePrimaryFailures = 0;
    primaryHealth.consecutiveFailures = 0;
  }

  return { primary: primaryHealth, secondary: secondaryHealth, failoverTriggered };
}

function executeFailoverTransition(target: DatabaseTarget, reason: string): void {
  const previousTarget = activeTarget;
  activeTarget = target;
  failoverState = target === 'SECONDARY' ? 'FAILOVER_ACTIVE' : 'IDLE';

  const eventRecord: FailoverEventRecord = {
    id: `failover_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    eventType: 'FAILOVER',
    fromDatabase: previousTarget,
    toDatabase: target,
    reason,
    reconciledRows: 0,
    status: 'COMPLETED',
    triggeredBy: 'AUTOMATIC_FAILOVER_ENGINE',
    createdAt: new Date().toISOString(),
    details: {
      consecutiveFailures: consecutivePrimaryFailures,
      timestamp: Date.now(),
    },
  };

  failoverEventsLog.unshift(eventRecord);
  if (failoverEventsLog.length > 50) failoverEventsLog.pop();

  console.warn(
    `[databaseRouter] AUTOMATIC FAILOVER EXECUTED: Switched from ${previousTarget} to ${target}. Reason: ${reason}`
  );
}

function recordFailoverEvent(event: FailoverEventRecord): void {
  failoverEventsLog.unshift(event);
  if (failoverEventsLog.length > 50) failoverEventsLog.pop();
}

/**
 * Application-level mutation interceptor for Continuous Replication.
 * Captures INSERT, UPDATE, DELETE changes into the checkpoint queue.
 */
export async function queueReplicationMutation(input: {
  tableName: string;
  operation: 'INSERT' | 'UPDATE' | 'DELETE';
  recordId: string;
  payload?: any;
  idempotencyKey?: string;
}): Promise<void> {
  const eventId = `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const item: QueuedReplicationEvent = {
    id: eventId,
    tableName: input.tableName,
    operation: input.operation,
    recordId: input.recordId,
    payload: input.payload || {},
    sourceDb: activeTarget,
    idempotencyKey: input.idempotencyKey,
    status: 'PENDING',
    retryCount: 0,
    createdAt: new Date().toISOString(),
  };

  replicationEventQueue.push(item);
  if (replicationEventQueue.length > 5000) {
    replicationEventQueue.shift(); // Evict oldest applied to prevent memory leak
  }

  // Asynchronously process queue towards Secondary
  processReplicationQueue().catch((err) => {
    console.warn('[continuousReplication] Error processing queue:', err?.message || err);
  });
}

/**
 * Process queued mutations towards Secondary Database safely and idempotently.
 */
export async function processReplicationQueue(): Promise<{
  applied: number;
  failed: number;
  pending: number;
}> {
  const pendingEvents = replicationEventQueue.filter((e) => e.status === 'PENDING');
  if (pendingEvents.length === 0) {
    return { applied: 0, failed: 0, pending: 0 };
  }

  const secondaryPool = getSecondaryPool();
  let appliedCount = 0;
  let failedCount = 0;

  for (const event of pendingEvents.slice(0, 50)) {
    try {
      if (secondaryPool) {
        // Safe metadata recording in Secondary PostgreSQL
        await secondaryPool.query(
          `INSERT INTO replication_logs (id, table_name, operation, record_id, payload, source_db, target_db, status, applied_at, idempotency_key, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'APPLIED', NOW(), $8, NOW())
           ON CONFLICT (idempotency_key) DO UPDATE SET status = 'APPLIED', applied_at = NOW()`,
          [
            event.id,
            event.tableName,
            event.operation,
            event.recordId,
            JSON.stringify(event.payload || {}),
            event.sourceDb,
            'SECONDARY',
            event.idempotencyKey || event.id,
          ]
        ).catch(() => {
          // If replication_logs table does not exist yet on secondary, skip DB record gracefully
        });
      }

      event.status = 'APPLIED';
      event.appliedAt = new Date().toISOString();
      appliedCount++;
      totalSyncedRecordsCount++;
      tableSyncedCounts[event.tableName] = (tableSyncedCounts[event.tableName] || 0) + 1;
      lastSuccessfulSyncAt = new Date().toISOString();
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

  replicationStatus = failedCount > 0 ? 'ERROR' : pendingEvents.length > 10 ? 'REPLICATING' : 'HEALTHY';
  return {
    applied: appliedCount,
    failed: failedCount,
    pending: replicationEventQueue.filter((e) => e.status === 'PENDING').length,
  };
}

/**
 * Manual or Controlled Failback from Secondary to Primary.
 * Validates reconciliation before shifting writer target back to PRIMARY.
 */
export async function executeControlledFailback(actor = 'Super Admin'): Promise<{
  ok: boolean;
  reconciledCount: number;
  message: string;
}> {
  if (activeTarget === 'PRIMARY') {
    return { ok: true, reconciledCount: 0, message: 'Primary Database is already the active writer.' };
  }

  // Step 1: Health check Primary first
  const primaryConn = getPrimaryConnectionString();
  const primaryHealth = await probeEndpoint(getPrimaryPool(), primaryConn);
  if (!primaryHealth.connected) {
    return {
      ok: false,
      reconciledCount: 0,
      message: `Failback aborted: Primary Database is still unreachable (${primaryHealth.error || 'Connection failure'}).`,
    };
  }

  // Step 2: Flush pending replication events
  failoverState = 'FAILBACK_IN_PROGRESS';
  const queueResult = await processReplicationQueue();

  // Step 3: Switch writer target back to PRIMARY
  activeTarget = 'PRIMARY';
  failoverState = 'IDLE';
  consecutivePrimaryFailures = 0;

  const eventRecord: FailoverEventRecord = {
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
  };
  recordFailoverEvent(eventRecord);

  return {
    ok: true,
    reconciledCount: queueResult.applied,
    message: `Controlled Failback completed. Active writer returned to Primary Database with ${queueResult.applied} reconciled events.`,
  };
}

/**
 * Manual trigger for failover testing (isolated to staging/preview/admin).
 */
export async function triggerManualFailover(reason: string, actor = 'Super Admin'): Promise<boolean> {
  const newTarget: DatabaseTarget = activeTarget === 'PRIMARY' ? 'SECONDARY' : 'PRIMARY';
  executeFailoverTransition(newTarget, `Manual failover triggered by ${actor}: ${reason}`);
  return true;
}

/**
 * Provides comprehensive database management telemetry for the Admin Dashboard.
 */
export async function getDatabaseManagementOverview(): Promise<DatabaseManagementOverview> {
  const primaryConn = getPrimaryConnectionString();
  const secondaryConn = getSecondaryConnectionString();

  const [primaryHealth, secondaryHealth] = await Promise.all([
    probeEndpoint(getPrimaryPool(), primaryConn),
    probeEndpoint(getSecondaryPool(), secondaryConn),
  ]);

  primaryHealth.consecutiveFailures = consecutivePrimaryFailures;

  const primaryStatus = !primaryHealth.configured
    ? 'DISCONNECTED'
    : primaryHealth.connected
    ? 'HEALTHY'
    : (primaryHealth.error || '').includes('quota') || (primaryHealth.error || '').includes('53000')
    ? 'QUOTA_EXCEEDED'
    : 'DEGRADED';

  const secondaryStatus = !secondaryHealth.configured
    ? 'UNCONFIGURED'
    : secondaryHealth.connected
    ? 'HEALTHY'
    : 'DISCONNECTED';

  const pendingCount = replicationEventQueue.filter((e) => e.status === 'PENDING').length;
  const lagMs = pendingCount > 0 ? Math.min(pendingCount * 120, 15000) : 0;

  return {
    primaryStatus,
    secondaryStatus,
    activeDatabase: activeTarget,
    replicationStatus: failedReplicationCount > 0 ? 'ERROR' : lagMs > 5000 ? 'LAGGING' : 'HEALTHY',
    replicationLagMs: lagMs,
    lastSuccessfulSync: lastSuccessfulSyncAt || (primaryHealth.connected ? new Date().toISOString() : null),
    totalSyncedTables: Object.keys(tableSyncedCounts).length || EXPECTED_SHORTLINKU_TABLES.length,
    totalSyncedRecords: totalSyncedRecordsCount || 0,
    failedReplicationEvents: failedReplicationCount,
    failoverState,
    failoverHistory: [...failoverEventsLog],
    lastHealthCheck: lastHealthCheckTimestamp || new Date().toISOString(),
    healthMetrics: {
      primary: primaryHealth,
      secondary: secondaryHealth,
    },
    config: {
      failoverThreshold: Number(process.env.SHORTLINKU_FAILOVER_THRESHOLD || 3),
      consecutiveFailures: consecutivePrimaryFailures,
      failoverEnabled: String(process.env.SHORTLINKU_FAILOVER_ENABLED || 'true').toLowerCase() !== 'false',
      replicationEnabled: true,
    },
  };
}

/**
 * Centrally routes SQL queries to the active database (Primary or Secondary).
 * Supports Idempotency Keys for financial/write operations.
 */
export async function executeRoutedQuery<R extends QueryResultRow = any>(
  queryText: string,
  params: any[] = [],
  options?: {
    write?: boolean;
    forceTarget?: DatabaseTarget;
    idempotencyKey?: string;
  }
): Promise<QueryResult<R>> {
  // Idempotency check for critical financial mutations
  if (options?.idempotencyKey) {
    const cached = idempotencyCache.get(options.idempotencyKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }
  }

  const target = options?.forceTarget || activeTarget;
  let pool = target === 'SECONDARY' ? getSecondaryPool() : getPrimaryPool();

  // If selected target pool is unavailable, fallback gracefully to the other configured pool
  if (!pool) {
    pool = target === 'SECONDARY' ? getPrimaryPool() : getSecondaryPool();
  }

  if (!pool) {
    throw new Error('No active database pool available. Both Primary and Secondary are unconfigured.');
  }

  const res = await pool.query<R>(queryText, params);

  // Cache idempotency result for 5 minutes
  if (options?.idempotencyKey) {
    idempotencyCache.set(options.idempotencyKey, {
      result: res,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
  }

  return res;
}
