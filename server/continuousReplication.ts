import crypto from 'crypto';
import { Pool } from 'pg';
import {
  EXPECTED_SHORTLINKU_TABLES,
  normalizePostgresConnectionString,
} from './db.ts';
import {
  getPrimaryPool,
  getSecondaryPool,
  processReplicationQueue,
  queueReplicationMutation,
} from './databaseRouter.ts';

export interface TableSyncCheckpoint {
  tableName: string;
  rowCountPrimary: number;
  rowCountSecondary: number;
  checksumPrimary: string | null;
  checksumSecondary: string | null;
  synced: boolean;
  status: 'SYNCED' | 'OUT_OF_SYNC' | 'PENDING' | 'ERROR';
  lastSyncedAt: string;
}

export interface ContinuousReplicationOverview {
  workerActive: boolean;
  intervalMs: number;
  totalTables: number;
  syncedTables: number;
  tableCheckpoints: TableSyncCheckpoint[];
  lastReplicationRunAt: string | null;
  errorLog: Array<{ tableName: string; error: string; timestamp: string }>;
}

let replicationWorkerTimer: NodeJS.Timeout | null = null;
let lastWorkerRunAt: string | null = null;
const replicationErrorsHistory: Array<{ tableName: string; error: string; timestamp: string }> = [];

/**
 * Initializes and starts the continuous replication worker engine.
 */
export function startContinuousReplicationWorker(intervalMs = 8000): void {
  if (replicationWorkerTimer) return;

  replicationWorkerTimer = setInterval(async () => {
    try {
      lastWorkerRunAt = new Date().toISOString();
      await processReplicationQueue();
    } catch (err: any) {
      replicationErrorsHistory.unshift({
        tableName: 'all',
        error: String(err?.message || err).slice(0, 200),
        timestamp: new Date().toISOString(),
      });
      if (replicationErrorsHistory.length > 50) replicationErrorsHistory.pop();
    }
  }, intervalMs);

  console.log(`[continuousReplication] Continuous replication worker started (interval: ${intervalMs}ms)`);
}

export function stopContinuousReplicationWorker(): void {
  if (replicationWorkerTimer) {
    clearInterval(replicationWorkerTimer);
    replicationWorkerTimer = null;
    console.log('[continuousReplication] Continuous replication worker stopped');
  }
}

/**
 * Run a non-destructive, READ-ONLY audit comparing table row counts between Primary and Secondary.
 */
export async function auditTableReplicationStatus(): Promise<TableSyncCheckpoint[]> {
  const primaryPool = getPrimaryPool();
  const secondaryPool = getSecondaryPool();

  const checkpoints: TableSyncCheckpoint[] = [];

  for (const tableName of EXPECTED_SHORTLINKU_TABLES) {
    let rowCountPrimary = 0;
    let rowCountSecondary = 0;
    let status: 'SYNCED' | 'OUT_OF_SYNC' | 'PENDING' | 'ERROR' = 'PENDING';

    try {
      if (primaryPool) {
        const primRes = await primaryPool.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM "${tableName}"`
        ).catch(() => ({ rows: [{ count: '-1' }] }));
        rowCountPrimary = Number(primRes.rows[0]?.count || 0);
      }
    } catch {
      rowCountPrimary = -1;
    }

    try {
      if (secondaryPool) {
        const secRes = await secondaryPool.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM "${tableName}"`
        ).catch(() => ({ rows: [{ count: '-1' }] }));
        rowCountSecondary = Number(secRes.rows[0]?.count || 0);
      }
    } catch {
      rowCountSecondary = -1;
    }

    if (rowCountPrimary >= 0 && rowCountSecondary >= 0) {
      status = rowCountPrimary === rowCountSecondary ? 'SYNCED' : 'OUT_OF_SYNC';
    } else if (rowCountPrimary === -1 && rowCountSecondary === -1) {
      status = 'ERROR';
    } else {
      status = 'PENDING';
    }

    checkpoints.push({
      tableName,
      rowCountPrimary,
      rowCountSecondary,
      checksumPrimary: null,
      checksumSecondary: null,
      synced: status === 'SYNCED',
      status,
      lastSyncedAt: new Date().toISOString(),
    });
  }

  return checkpoints;
}

/**
 * Provides comprehensive replication overview for the Admin Panel.
 */
export async function getContinuousReplicationOverview(): Promise<ContinuousReplicationOverview> {
  const checkpoints = await auditTableReplicationStatus().catch(() => []);
  const syncedCount = checkpoints.filter((c) => c.synced).length;

  return {
    workerActive: Boolean(replicationWorkerTimer),
    intervalMs: 8000,
    totalTables: EXPECTED_SHORTLINKU_TABLES.length,
    syncedTables: syncedCount,
    tableCheckpoints: checkpoints,
    lastReplicationRunAt: lastWorkerRunAt,
    errorLog: [...replicationErrorsHistory],
  };
}
