import {
  checkDualDatabaseHealth,
  executeControlledFailback,
  isActiveHealthProbeEnabled,
  triggerManualFailover,
  type DatabaseProviderKey,
} from './databaseRouter.ts';

let failoverMonitorTimer: NodeJS.Timeout | null = null;
let lastMonitorCheckAt: string | null = null;

/**
 * Starts the automatic failover background health monitor.
 * In Preview/Local, stays paused unless SHORTLINKU_ACTIVE_HEALTH_PROBE=true to allow Neon auto-suspend.
 */
export function startFailoverMonitor(intervalMs = 10_000): void {
  if (failoverMonitorTimer) return;
  if (!isActiveHealthProbeEnabled()) {
    console.log(
      '[failoverController] Background probe paused in non-production to conserve Neon Preview compute.'
    );
    return;
  }

  failoverMonitorTimer = setInterval(async () => {
    try {
      lastMonitorCheckAt = new Date().toISOString();
      await checkDualDatabaseHealth();
    } catch (err: any) {
      console.warn('[failoverController] Health check error:', err?.message || err);
    }
  }, intervalMs);

  failoverMonitorTimer.unref?.();
  console.log(
    `[failoverController] Automatic Failover Monitor started (probe interval: ${intervalMs}ms, threshold: 3 failures)`
  );
}

export function stopFailoverMonitor(): void {
  if (failoverMonitorTimer) {
    clearInterval(failoverMonitorTimer);
    failoverMonitorTimer = null;
    console.log('[failoverController] Automatic Failover Monitor stopped');
  }
}

export function getFailoverControllerStatus() {
  return {
    monitorActive: Boolean(failoverMonitorTimer),
    activeProbeEnabled: isActiveHealthProbeEnabled(),
    lastMonitorCheckAt,
  };
}

export async function runManualHealthCheckNow() {
  return await checkDualDatabaseHealth();
}

export async function requestManualFailover(
  reason: string,
  actor = 'Super Admin',
  targetProvider?: DatabaseProviderKey
) {
  return await triggerManualFailover(reason, actor, targetProvider);
}

export async function requestControlledFailback(actor = 'Super Admin') {
  return await executeControlledFailback(actor);
}
