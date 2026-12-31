// Cloudflare Cron Triggers Handler
// Handles: 180-day tx_idempotency_payloads expiry purge (NEVER deleting permanent tx_idempotency_registry),
// safe CDC journal watermark purge when rollback_window_closed = 1, and daily settlement kickoff.

import type { D1DatabaseLike } from "../money";

export interface CronSchedulerEnv {
  DB_CORE?: D1DatabaseLike;
  DB_ANALYTICS?: D1DatabaseLike;
  SETTLEMENT_COORDINATOR_DO?: DurableObjectNamespace;
}

export async function runScheduledMaintenance(
  cronExpr: string,
  env: CronSchedulerEnv,
  nowMs = Date.now(),
): Promise<{
  cron: string;
  expiredPayloadsPurged: number;
  cdcPurgedCore: number;
  settlementTriggered: boolean;
}> {
  let expiredPayloadsPurged = 0;
  let cdcPurgedCore = 0;
  let settlementTriggered = false;

  if (env.DB_CORE) {
    // Only purge expired payload cache rows; tx_idempotency_registry stays permanent!
    const countRow = await env.DB_CORE
      .prepare(`SELECT COUNT(*) AS cnt FROM tx_idempotency_payloads WHERE expires_at_ms <= ?`)
      .bind(nowMs)
      .first<{ cnt: number }>();
    expiredPayloadsPurged = Number(countRow?.cnt ?? 0);
    if (expiredPayloadsPurged > 0) {
      await env.DB_CORE
        .prepare(`DELETE FROM tx_idempotency_payloads WHERE expires_at_ms <= ?`)
        .bind(nowMs)
        .all();
    }

    // Only purge CDC rows <= safe_purge_watermark AND only if rollback_window_closed = 1
    const retState = await env.DB_CORE
      .prepare(`SELECT safe_purge_watermark, rollback_window_closed FROM cdc_retention_state WHERE id = 1`)
      .first<{ safe_purge_watermark: number; rollback_window_closed: number }>();
    if (retState && retState.rollback_window_closed === 1 && retState.safe_purge_watermark > 0) {
      const cdcCntRow = await env.DB_CORE
        .prepare(`SELECT COUNT(*) AS cnt FROM cdc_change_journal WHERE journal_seq <= ?`)
        .bind(retState.safe_purge_watermark)
        .first<{ cnt: number }>();
      cdcPurgedCore = Number(cdcCntRow?.cnt ?? 0);
      if (cdcPurgedCore > 0) {
        await env.DB_CORE
          .prepare(`DELETE FROM cdc_change_journal WHERE journal_seq <= ?`)
          .bind(retState.safe_purge_watermark)
          .all();
      }
    }
  }

  // Daily 00:05 UTC settlement trigger
  if ((cronExpr === "5 0 * * *" || cronExpr === "manual-settlement") && env.SETTLEMENT_COORDINATOR_DO) {
    const batchDate = new Date(nowMs).toISOString().slice(0, 10);
    const stub = env.SETTLEMENT_COORDINATOR_DO.get(
      env.SETTLEMENT_COORDINATOR_DO.idFromName(`batch_${batchDate}`),
    );
    await stub.fetch("https://settlement.internal/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ batchId: `batch_${batchDate}`, batchDate, cutoffMs: nowMs }),
    });
    settlementTriggered = true;
  }

  return { cron: cronExpr, expiredPayloadsPurged, cdcPurgedCore, settlementTriggered };
}
