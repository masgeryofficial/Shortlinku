import { DurableObject } from "cloudflare:workers";
import { DalError, processTopupWebhookAtomic } from "../dal/d1CoreRepository";
import { fromD1SafeBigInt, type D1DatabaseLike } from "../money";
import { DoDrainController } from "./drainProtocol";

export interface PaymentOrderDOEnv {
  DB_CORE?: D1DatabaseLike;
}

export class PaymentOrderDO extends DurableObject<PaymentOrderDOEnv> {
  private drain: DoDrainController;

  constructor(ctx: DurableObjectState, env: PaymentOrderDOEnv) {
    super(ctx, env);
    this.drain = new DoDrainController(ctx.storage.sql, "PaymentOrderDO", ctx.id.toString());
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

    if (url.pathname === "/confirm-webhook" && request.method === "POST") {
      try {
        this.drain.assertWritable();
      } catch (err) {
        return Response.json({ error: String(err) }, { status: 503 });
      }
      if (!this.env.DB_CORE) {
        return Response.json({ error: "DB_CORE not bound" }, { status: 503 });
      }

      const body = (await request.json()) as {
        topupId: string;
        idempotencyKey: string;
        userId: string;
        amountMicro: string;
        amountIdrMinor: string;
        referenceCode: string;
      };

      return await this.ctx.blockConcurrencyWhile(async () => {
        this.drain.beginInflight(body.idempotencyKey, body.topupId);
        try {
          const result = await processTopupWebhookAtomic(this.env.DB_CORE!, {
            topupId: body.topupId,
            idempotencyKey: body.idempotencyKey,
            userId: body.userId,
            amountMicro: fromD1SafeBigInt(body.amountMicro),
            amountIdrMinor: fromD1SafeBigInt(body.amountIdrMinor),
            referenceCode: body.referenceCode,
          });
          this.drain.markVerified(body.idempotencyKey);
          this.drain.endInflight();
          return Response.json(result.data, { status: result.httpStatus });
        } catch (err) {
          this.drain.endInflight(body.idempotencyKey, false);
          if (err instanceof DalError) {
            return Response.json({ error: err.code, message: err.message }, { status: err.httpStatus });
          }
          return Response.json({ error: "ERR_PAYMENT_WEBHOOK_FAILED", message: String(err) }, { status: 500 });
        }
      });
    }

    return Response.json({ error: "Not Found" }, { status: 404 });
  }
}
