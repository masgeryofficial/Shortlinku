import { DurableObject } from "cloudflare:workers";
import { fromD1SafeBigInt, toD1SafeNumber, type D1DatabaseLike } from "../money";
import { DoDrainController } from "./drainProtocol";

export interface CampaignBudgetDOEnv {
  DB_CORE?: D1DatabaseLike;
}

export class CampaignBudgetDO extends DurableObject<CampaignBudgetDOEnv> {
  private drain: DoDrainController;

  constructor(ctx: DurableObjectState, env: CampaignBudgetDOEnv) {
    super(ctx, env);
    this.drain = new DoDrainController(ctx.storage.sql, "CampaignBudgetDO", ctx.id.toString());
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS _camp_reservations (
        idempotency_key TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL,
        reserved_micro INTEGER NOT NULL,
        created_at_ms INTEGER NOT NULL
      );
    `);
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

    if (url.pathname === "/reserve" && request.method === "POST") {
      try {
        this.drain.assertWritable();
      } catch (err) {
        return Response.json({ error: String(err) }, { status: 503 });
      }
      if (!this.env.DB_CORE) {
        return Response.json({ error: "DB_CORE not bound" }, { status: 503 });
      }

      const body = (await request.json()) as {
        campaignId: string;
        idempotencyKey: string;
        amountMicro: string;
      };
      const amount = fromD1SafeBigInt(body.amountMicro);

      return await this.ctx.blockConcurrencyWhile(async () => {
        const existing = [...this.ctx.storage.sql.exec(
          `SELECT reserved_micro FROM _camp_reservations WHERE idempotency_key = ?`,
          body.idempotencyKey,
        )][0] as { reserved_micro?: number } | undefined;
        if (existing) {
          return Response.json({ ok: true, replayed: true, reservedMicro: String(existing.reserved_micro) });
        }

        const camp = await this.env.DB_CORE!
          .prepare(`SELECT id, status, total_budget_micro, spent_budget_micro FROM ad_campaigns WHERE id = ?`)
          .bind(body.campaignId)
          .first<Record<string, unknown>>();
        if (!camp || camp.status !== "active") {
          return Response.json({ ok: false, error: "ERR_CAMPAIGN_INACTIVE" }, { status: 409 });
        }

        const localReservedRow = [...this.ctx.storage.sql.exec(
          `SELECT COALESCE(SUM(reserved_micro), 0) AS rsum FROM _camp_reservations WHERE campaign_id = ?`,
          body.campaignId,
        )][0] as { rsum?: number } | undefined;
        const total = fromD1SafeBigInt(camp.total_budget_micro);
        const spent = fromD1SafeBigInt(camp.spent_budget_micro);
        const localReserved = fromD1SafeBigInt(localReservedRow?.rsum ?? 0);

        if (spent + localReserved + amount > total) {
          return Response.json({ ok: false, error: "ERR_CAMPAIGN_BUDGET_EXHAUSTED" }, { status: 409 });
        }

        this.ctx.storage.sql.exec(
          `INSERT INTO _camp_reservations (idempotency_key, campaign_id, reserved_micro, created_at_ms) VALUES (?, ?, ?, ?)`,
          body.idempotencyKey,
          body.campaignId,
          toD1SafeNumber(amount),
          Date.now(),
        );
        return Response.json({ ok: true, replayed: false, reservedMicro: amount.toString() });
      });
    }

    return Response.json({ error: "Not Found" }, { status: 404 });
  }
}
