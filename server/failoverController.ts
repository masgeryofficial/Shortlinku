import {
  checkDualDatabaseHealth,
  executeControlledFailback,
  getDatabaseManagementOverview,
  triggerManualFailover,
} from './databaseRouter.ts';

let failoverMonitorTimer: NodeJS.Timeout | null = null;
let lastMonitorCheckAt: string | null = null;

/**
 * Starts the automatic failover background health monitor.
 * Probes primary & secondary database every 5 seconds.
 */
export function startFailoverMonitor(intervalMs = 5000): void {
  if (failoverMonitorTimer) return;

  failoverMonitorTimer = setInterval(async () => {
    try {
      lastMonitorCheckAt = new Date().toISOString();
      await checkDualDatabaseHealth();
    } catch (err: any) {
      console.warn('[failoverController] Health check error:', err?.message || err);
    }
  }, intervalMs);

  console.log(`[failoverController] Automatic Failover Monitor started (probe interval: ${intervalMs}ms, threshold: 3 failures)`);
}

export function stopFailoverMonitor(): void {
  if (failoverMonitorTimer) {
    clearInterval(failoverMonitorTimer);
    failoverMonitorTimer = null;
    console.log('[failoverController] Automatic Failover Monitor stopped');
  }
}

export async function runManualHealthCheckNow() {
  return await checkDualDatabaseHealth();
}

export async function requestManualFailover(reason: string, actor = 'Super Admin') {
  return await triggerManualFailover(reason, actor);
}

export async function requestControlledFailback(actor = 'Super Admin') {
  return await executeControlledFailback(actor);
}
