import { DurableObject } from "cloudflare:workers";
import {
  DalError,
  executeSettlementChunkBatch,
  finalizeBatchAtomically,
} from "../dal/d1CoreRepository";
import type { D1DatabaseLike } from "../money";
import { DoDrainController } from "./drainProtocol";

export interface SettlementCoordinatorDOEnv {
  DB_CORE?: D1DatabaseLike;
}

export class SettlementCoordinatorDO extends DurableObject<SettlementCoordinatorDOEnv> {
  private drain: DoDrainController;

  constructor(ctx: DurableObjectState, env: SettlementCoordinatorDOEnv) {
    super(ctx, env);
    this.drain = new DoDrainController(ctx.storage.sql, "SettlementCoordinatorDO", ctx.id.toString());
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/internal/drain" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as { timeoutMs?: number };
      const report = await this.drain.enterDrainAndReconcile(this.env.DB_CORE, {
        timeoutMs: body.timeoutMs,
      });
      return Response.json(report, {
        status: report.state === "DRAINED_CLEAN" ? 200 : 409,
      });
    }

    if (!this.env.DB_CORE) {
      return Response.json({ error: "DB_CORE not bound" }, { status: 503 });
    }

    if (url.pathname === "/start" && request.method === "POST") {
      try {
        this.drain.assertWritable();
      } catch (err) {
        return Response.json({ error: String(err) }, { status: 503 });
      }
      const body = (await request.json()) as {
        batchId: string;
        batchDate: string;
        cutoffMs?: number;
        actorId?: string;
        triggerSource?: string;
      };
      const nowMs = Date.now();
      const cutoffMs = body.cutoffMs ?? nowMs;
      const ownerRunId = crypto.randomUUID();

      return await this.ctx.blockConcurrencyWhile(async () => {
        const existing = await this.env.DB_CORE!
          .prepare(`SELECT id, status, owner_run_id FROM revenue_settlement_batches WHERE id = ? OR batch_date = ?`)
          .bind(body.batchId, body.batchDate)
          .first<{ id: string; status: string; owner_run_id: string }>();

        if (existing?.status === "completed") {
          return Response.json({ batchId: existing.id, status: "completed", ownerRunId: existing.owner_run_id });
        }

        if (!existing) {
          await this.env.DB_CORE!
            .prepare(
              `INSERT INTO revenue_settlement_batches
               (id, batch_date, trigger_source, actor_id, status, released_count, released_pub_micro, released_adv_micro, rejected_count, rejected_pub_micro, total_advertiser_spend_micro, total_publisher_net_micro, total_platform_fee_micro, reconciliation_diff_micro, reconciliation_status, summary_json, error_message, started_at_ms, created_at_ms, owner_run_id, cutoff_created_at_ms, release_cutoff_ms, reject_cutoff_ms, cursor_created_at_ms, cursor_id, sweep_pass, finalize_attempt_seq)
               VALUES (?, ?, ?, ?, 'running', 0, 0, 0, 0, 0, 0, 0, 0, 0, 'pending', '{}', '', ?, ?, ?, ?, ?, ?, 0, '', 0, 0)`,
            )
            .bind(
              body.batchId,
              body.batchDate,
              body.triggerSource ?? "cron",
              body.actorId ?? "system",
              nowMs,
              nowMs,
              ownerRunId,
              cutoffMs,
              cutoffMs,
              cutoffMs,
            )
            .all();
          return Response.json({ batchId: body.batchId, status: "running", ownerRunId }, { status: 201 });
        }

        return Response.json({
          batchId: existing.id,
          status: existing.status,
          ownerRunId: existing.owner_run_id,
        });
      });
    }

    if (url.pathname === "/step" && request.method === "POST") {
      try {
        this.drain.assertWritable();
      } catch (err) {
        return Response.json({ error: String(err) }, { status: 503 });
      }
      const body = (await request.json()) as { batchId: string; ownerRunId: string; isSweepPass?: boolean };

      return await this.ctx.blockConcurrencyWhile(async () => {
        try {
          const res = await executeSettlementChunkBatch(this.env.DB_CORE!, body);
          return Response.json(res);
        } catch (err) {
          if (err instanceof DalError) {
            return Response.json({ error: err.code, message: err.message }, { status: err.httpStatus });
          }
          return Response.json({ error: "ERR_SETTLEMENT_STEP_FAILED", message: String(err) }, { status: 500 });
        }
      });
    }

    if (url.pathname === "/finalize" && request.method === "POST") {
      try {
        this.drain.assertWritable();
      } catch (err) {
        return Response.json({ error: String(err) }, { status: 503 });
      }
      const body = (await request.json()) as { batchId: string; ownerRunId: string };
      return await this.ctx.blockConcurrencyWhile(async () => {
        try {
          const res = await finalizeBatchAtomically(this.env.DB_CORE!, body);
          return Response.json(res, { status: res.outcome === "committed" || res.outcome === "replayed" ? 200 : 409 });
        } catch (err) {
          if (err instanceof DalError) {
            return Response.json({ error: err.code, message: err.message }, { status: err.httpStatus });
          }
          return Response.json({ error: "ERR_FINALIZE_FAILED", message: String(err) }, { status: 500 });
        }
      });
    }

    return Response.json({ error: "Not Found" }, { status: 404 });
  }
}
