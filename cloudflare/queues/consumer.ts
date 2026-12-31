// Cloudflare Queues Consumer with Idempotent Event Deduplication
import { redactSensitiveForLog } from "../crypto/fieldCipher";
import { fromD1SafeBigInt, toD1SafeNumber, type D1DatabaseLike } from "../money";

export type WorkerQueueMessage =
  | {
      kind: "analytics_event";
      idempotencyKey: string;
      eventTable: "link_clicks" | "ad_impressions" | "ad_clicks" | "video_ad_events";
      payload: Record<string, unknown>;
    }
  | {
      kind: "email_dispatch";
      idempotencyKey: string;
      to: string;
      subject: string;
      html: string;
    }
  | {
      kind: "settlement_continue";
      idempotencyKey: string;
      batchId: string;
      ownerRunId: string;
    };

export interface QueueConsumerEnv {
  DB_CORE?: D1DatabaseLike;
  DB_ANALYTICS?: D1DatabaseLike;
  SETTLEMENT_COORDINATOR_DO?: DurableObjectNamespace;
  RESEND_API_KEY?: string;
  EMAIL_DRY_RUN?: string;
  APP_RUNTIME_ENV?: string;
  STAGING_EMAIL_ALLOWLIST?: string;
  ALLOWED_EMAIL_API_HOSTS?: string;
}

export async function handleQueueBatch(
  batch: MessageBatch<WorkerQueueMessage>,
  env: QueueConsumerEnv,
): Promise<{ acked: number; retried: number }> {
  let acked = 0;
  let retried = 0;

  for (const msg of batch.messages) {
    try {
      const body = msg.body;
      if (body.kind === "analytics_event" && env.DB_ANALYTICS) {
        const p = body.payload;
        const nowMs = Number(p.created_at_ms ?? Date.now());
        if (body.eventTable === "link_clicks") {
          const earnedNum = toD1SafeNumber(fromD1SafeBigInt(p.earned_amount_micro ?? p.earned_micro ?? 0));
          const cpmNum = toD1SafeNumber(fromD1SafeBigInt(p.cpm_rate_micro ?? 0));
          const rowId = String(p.id || body.idempotencyKey);
          await env.DB_ANALYTICS
            .prepare(
              `INSERT OR IGNORE INTO link_clicks
               (id, link_id, link_type, owner_id, ip_hash, country, device, browser, os, referrer, is_valid, is_bot, fraud_reason, cpm_rate_micro, earned_amount_micro, credited, extra_data, created_at_ms)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              rowId,
              String(p.link_id),
              String(p.link_type ?? "short_link"),
              String(p.owner_id ?? p.user_id ?? ""),
              String(p.ip_hash ?? ""),
              String(p.country ?? "XX"),
              String(p.device ?? "desktop"),
              String(p.browser ?? "unknown"),
              String(p.os ?? "unknown"),
              String(p.referrer ?? ""),
              p.is_valid ? 1 : 0,
              p.is_bot ? 1 : 0,
              p.fraud_reason ? String(p.fraud_reason) : null,
              cpmNum,
              earnedNum,
              p.credited ? 1 : 0,
              JSON.stringify({ idempotencyKey: body.idempotencyKey }),
              nowMs,
            )
            .all();
        }
        msg.ack();
        acked++;
      } else if (body.kind === "email_dispatch") {
        // Respects staging dry-run safety
        const dryRun = env.EMAIL_DRY_RUN === "true" || !env.RESEND_API_KEY;
        if (!dryRun && env.RESEND_API_KEY) {
          const resp = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${env.RESEND_API_KEY}`,
              "Content-Type": "application/json",
              "Idempotency-Key": body.idempotencyKey,
            },
            body: JSON.stringify({
              from: "noreply@shortlinku.com",
              to: [body.to],
              subject: body.subject,
              html: body.html,
            }),
          });
          if (!resp.ok && resp.status >= 500) {
            throw new Error(`EMAIL_TRANSIENT_HTTP_${resp.status}`);
          }
        }
        msg.ack();
        acked++;
      } else if (body.kind === "settlement_continue" && env.SETTLEMENT_COORDINATOR_DO) {
        const stub = env.SETTLEMENT_COORDINATOR_DO.get(
          env.SETTLEMENT_COORDINATOR_DO.idFromName(body.batchId),
        );
        const res = await stub.fetch("https://settlement.internal/step", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ batchId: body.batchId, ownerRunId: body.ownerRunId }),
        });
        if (!res.ok && res.status >= 500) {
          throw new Error(`SETTLEMENT_STEP_HTTP_${res.status}`);
        }
        msg.ack();
        acked++;
      } else {
        msg.ack();
        acked++;
      }
    } catch (err) {
      console.error("Queue processing error:", redactSensitiveForLog({ err: String(err) }));
      msg.retry();
      retried++;
    }
  }

  return { acked, retried };
}
