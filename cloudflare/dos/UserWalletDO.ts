import { DurableObject } from "cloudflare:workers";
import { createWithdrawalAtomic, DalError } from "../dal/d1CoreRepository";
import { fromD1SafeBigInt, type D1DatabaseLike } from "../money";
import { DoDrainController } from "./drainProtocol";

export interface UserWalletDOEnv {
  DB_CORE?: D1DatabaseLike;
}

export class UserWalletDO extends DurableObject<UserWalletDOEnv> {
  private drain: DoDrainController;

  constructor(ctx: DurableObjectState, env: UserWalletDOEnv) {
    super(ctx, env);
    this.drain = new DoDrainController(ctx.storage.sql, "UserWalletDO", ctx.id.toString());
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

    if (url.pathname === "/internal/drain-status" && request.method === "GET") {
      return Response.json({ state: this.drain.getState() });
    }

    if (url.pathname === "/withdraw" && request.method === "POST") {
      try {
        this.drain.assertWritable();
      } catch (err) {
        return Response.json({ error: String(err) }, { status: 503 });
      }

      if (!this.env.DB_CORE) {
        return Response.json({ error: "DB_CORE not bound" }, { status: 503 });
      }

      const body = (await request.json()) as {
        withdrawalId: string;
        idempotencyKey: string;
        userId: string;
        amountMicro: string;
        amountIdrMinor: string;
        method: string;
        accountName: string;
        encryptedAccountNumber: string;
      };

      return await this.ctx.blockConcurrencyWhile(async () => {
        this.drain.beginInflight(body.idempotencyKey, body.withdrawalId);
        try {
          const result = await createWithdrawalAtomic(this.env.DB_CORE!, {
            withdrawalId: body.withdrawalId,
            idempotencyKey: body.idempotencyKey,
            userId: body.userId,
            amountMicro: fromD1SafeBigInt(body.amountMicro),
            amountIdrMinor: fromD1SafeBigInt(body.amountIdrMinor),
            method: body.method,
            accountName: body.accountName,
            encryptedAccountNumber: body.encryptedAccountNumber,
          });
          this.drain.markVerified(body.idempotencyKey);
          this.drain.endInflight();
          return Response.json(result.data, { status: result.httpStatus });
        } catch (err) {
          this.drain.endInflight(body.idempotencyKey, false);
          if (err instanceof DalError) {
            return Response.json({ error: err.code, message: err.message, details: err.details }, { status: err.httpStatus });
          }
          return Response.json({ error: "ERR_WITHDRAWAL_FAILED", message: String(err) }, { status: 500 });
        }
      });
    }

    return Response.json({ error: "Not Found" }, { status: 404 });
  }
}
