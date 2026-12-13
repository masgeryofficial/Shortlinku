import { EXPECTED_SHORTLINKU_TABLES } from './db.ts';
import {
  flushOutboxToReplicas,
  getPrimaryPool,
  getPrismaPostgresPool,
  getSupabasePool,
  isSyncWritesEnabled,
  processReplicationQueue,
} from './databaseRouter.ts';

export interface TableSyncCheckpoint {
  tableName: string;
  rowCountPrimary: number;
  rowCountSecondary: number;
  rowCountSupabase: number;
  rowCountPrisma: number;
  checksumPrimary: string | null;
  checksumSecondary: string | null;
  synced: boolean;
  status: 'SYNCED' | 'OUT_OF_SYNC' | 'PENDING' | 'ERROR';
  lastSyncedAt: string;
}

export interface ContinuousReplicationOverview {
  workerActive: boolean;
  syncWritesEnabled: boolean;
  intervalMs: number;
  totalTables: number;
  syncedTables: number;
  tableCheckpoints: TableSyncCheckpoint[];
  lastReplicationRunAt: string | null;
  lastReconciliationAt: string | null;
  errorLog: Array<{ tableName: string; error: string; timestamp: string }>;
}

let replicationWorkerTimer: NodeJS.Timeout | null = null;
let lastWorkerRunAt: string | null = null;
let lastReconciliationRunAt: string | null = null;
const replicationErrorsHistory: Array<{ tableName: string; error: string; timestamp: string }> = [];

export function startContinuousReplicationWorker(intervalMs = 10_000): void {
  if (replicationWorkerTimer) return;

  replicationWorkerTimer = setInterval(async () => {
    try {
      lastWorkerRunAt = new Date().toISOString();
      await processReplicationQueue();
      if (isSyncWritesEnabled()) {
        await flushOutboxToReplicas({ limit: 50 });
      }
    } catch (err: any) {
      replicationErrorsHistory.unshift({
        tableName: 'all',
        error: String(err?.message || err).slice(0, 200),
        timestamp: new Date().toISOString(),
      });
      if (replicationErrorsHistory.length > 50) replicationErrorsHistory.pop();
    }
  }, intervalMs);

  replicationWorkerTimer.unref?.();
  console.log(
    `[continuousReplication] 3-DB Continuous replication worker started (interval: ${intervalMs}ms, syncWrites: ${isSyncWritesEnabled()})`
  );
}

export function stopContinuousReplicationWorker(): void {
  if (replicationWorkerTimer) {
    clearInterval(replicationWorkerTimer);
    replicationWorkerTimer = null;
    console.log('[continuousReplication] Continuous replication worker stopped');
  }
}

/**
 * Run a non-destructive, READ-ONLY audit comparing table row counts across Neon, Supabase, and Prisma Postgres.
 */
export async function auditTableReplicationStatus(): Promise<TableSyncCheckpoint[]> {
  const neonPool = getPrimaryPool();
  const supabasePool = getSupabasePool();
  const prismaPool = getPrismaPostgresPool();

  const checkpoints: TableSyncCheckpoint[] = [];
  const nowIso = new Date().toISOString();

  for (const tableName of EXPECTED_SHORTLINKU_TABLES) {
    let rowCountPrimary = -1;
    let rowCountSupabase = -1;
    let rowCountPrisma = -1;

    if (neonPool) {
      const r = await neonPool
        .query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM "${tableName}"`)
        .catch(() => null);
      if (r?.rows?.[0]) rowCountPrimary = Number(r.rows[0].count || 0);
    }

    if (supabasePool) {
      const r = await supabasePool
        .query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM "${tableName}"`)
        .catch(() => null);
      if (r?.rows?.[0]) rowCountSupabase = Number(r.rows[0].count || 0);
    }

    if (prismaPool) {
      const r = await prismaPool
        .query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM "${tableName}"`)
        .catch(() => null);
      if (r?.rows?.[0]) rowCountPrisma = Number(r.rows[0].count || 0);
    }

    const rowCountSecondary =
      rowCountPrisma >= 0 ? rowCountPrisma : rowCountSupabase >= 0 ? rowCountSupabase : -1;

    let status: TableSyncCheckpoint['status'] = 'PENDING';
    if (rowCountPrimary >= 0 && rowCountSupabase >= 0 && rowCountPrisma >= 0) {
      status =
        rowCountPrimary === rowCountSupabase && rowCountPrimary === rowCountPrisma
          ? 'SYNCED'
          : 'OUT_OF_SYNC';
    } else if (rowCountPrimary >= 0 && rowCountSecondary >= 0) {
      status = rowCountPrimary === rowCountSecondary ? 'SYNCED' : 'OUT_OF_SYNC';
    } else if (rowCountPrimary === -1 && rowCountSupabase === -1 && rowCountPrisma === -1) {
      status = 'ERROR';
    } else {
      status = 'PENDING';
    }

    checkpoints.push({
      tableName,
      rowCountPrimary: rowCountPrimary >= 0 ? rowCountPrimary : 0,
      rowCountSecondary: rowCountSecondary >= 0 ? rowCountSecondary : 0,
      rowCountSupabase: rowCountSupabase >= 0 ? rowCountSupabase : -1,
      rowCountPrisma: rowCountPrisma >= 0 ? rowCountPrisma : -1,
      checksumPrimary: null,
      checksumSecondary: null,
      synced: status === 'SYNCED',
      status,
      lastSyncedAt: nowIso,
    });
  }

  return checkpoints;
}

export async function runScheduledReconciliation(): Promise<{
  reconciledAt: string;
  outboxFlushed: { appliedSupabase: number; appliedPrisma: number; pending: number };
  totalTables: number;
  syncedTables: number;
  driftedTables: string[];
}> {
  lastReconciliationRunAt = new Date().toISOString();
  const flush = await flushOutboxToReplicas({ limit: 100 });
  const checkpoints = await auditTableReplicationStatus();
  const syncedTables = checkpoints.filter((c) => c.synced).length;
  const driftedTables = checkpoints
    .filter((c) => c.status === 'OUT_OF_SYNC')
    .map((c) => c.tableName);

  return {
    reconciledAt: lastReconciliationRunAt,
    outboxFlushed: {
      appliedSupabase: flush.appliedSupabase,
      appliedPrisma: flush.appliedPrisma,
      pending: flush.pending,
    },
    totalTables: checkpoints.length,
    syncedTables,
    driftedTables,
  };
}

export async function getContinuousReplicationOverview(): Promise<ContinuousReplicationOverview> {
  const checkpoints = await auditTableReplicationStatus().catch(() => []);
  const syncedCount = checkpoints.filter((c) => c.synced).length;

  return {
    workerActive: Boolean(replicationWorkerTimer),
    syncWritesEnabled: isSyncWritesEnabled(),
    intervalMs: 10_000,
    totalTables: EXPECTED_SHORTLINKU_TABLES.length,
    syncedTables: syncedCount,
    tableCheckpoints: checkpoints,
    lastReplicationRunAt: lastWorkerRunAt,
    lastReconciliationAt: lastReconciliationRunAt,
    errorLog: [...replicationErrorsHistory],
  };
}
