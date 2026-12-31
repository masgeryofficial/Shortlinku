// Cloudflare D1 Core Transactional Repository
// Implements atomic D1.batch() preconditions, Triad-Lock batch finalization,
// 6-path escrow journal enforcement, and explicit FK-ordered deletes (ON DELETE RESTRICT).

import {
  aggregateMutableTableBigIntSafely,
  computeCanonicalSha256,
  fromD1SafeBigInt,
  toD1SafeNumber,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
} from "../money";

export const SETTLEMENT_CHUNK_SIZE = 5;

export class DalError extends Error {
  constructor(
    public readonly code: string,
    public readonly httpStatus: number,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "DalError";
  }
}

export interface IdempotentResult<T = Record<string, unknown>> {
  replayed: boolean;
  httpStatus: number;
  data: T;
}

async function checkIdempotencyReplay<T>(
  db: D1DatabaseLike,
  idempotencyKey: string,
  expectedType: string,
  actorUid: string,
  amountMicro: bigint,
  amountIdrMinor: bigint,
  referenceId: string,
  payloadSha256: string,
): Promise<IdempotentResult<T> | null> {
  const existing = await db
    .prepare(
      `SELECT r.idempotency_key, r.tx_type, r.actor_uid, r.amount_micro, r.amount_idr_minor, r.reference_id, r.payload_sha256, r.status,
              p.http_status, p.response_json, p.expires_at_ms
       FROM tx_idempotency_registry r
       LEFT JOIN tx_idempotency_payloads p ON p.idempotency_key = r.idempotency_key
       WHERE r.idempotency_key = ?`,
    )
    .bind(idempotencyKey)
    .first<Record<string, unknown>>();

  if (!existing) return null;

  const sameParams =
    existing.tx_type === expectedType &&
    existing.actor_uid === actorUid &&
    fromD1SafeBigInt(existing.amount_micro, { allowNegative: true }) === amountMicro &&
    fromD1SafeBigInt(existing.amount_idr_minor, { allowNegative: true }) === amountIdrMinor &&
    existing.reference_id === referenceId &&
    existing.payload_sha256 === payloadSha256;

  if (!sameParams) {
    throw new DalError(
      "ERR_IDEMPOTENCY_CONFLICT",
      409,
      "Idempotency key already committed with different parameters or transaction type",
      { idempotencyKey, expectedType, actualType: existing.tx_type },
    );
  }

  if (existing.response_json) {
    return {
      replayed: true,
      httpStatus: Number(existing.http_status || 200),
      data: JSON.parse(String(existing.response_json)) as T,
    };
  }

  return {
    replayed: true,
    httpStatus: 200,
    data: {
      ok: true,
      replayed: true,
      idempotencyKey,
      referenceId,
      status: existing.status,
      payloadExpiredAfter180d: true,
    } as unknown as T,
  };
}

export async function getWriterFenceMode(
  db: D1DatabaseLike,
): Promise<{ mode: string; fenceEpoch: number; fencedBy: string; fencedAtMs: number }> {
  const row = await db
    .prepare(`SELECT mode, fence_epoch, fenced_by, fenced_at_ms FROM db_writer_fence WHERE id = 1`)
    .first<Record<string, unknown>>();
  return {
    mode: String(row?.mode ?? "d1_read_only_drain"),
    fenceEpoch: Number(row?.fence_epoch ?? 0),
    fencedBy: String(row?.fenced_by ?? "unknown"),
    fencedAtMs: Number(row?.fenced_at_ms ?? 0),
  };
}

export async function setWriterFenceMode(
  db: D1DatabaseLike,
  mode: "d1_active" | "d1_read_only_drain" | "neon_restored",
  actor: string,
  nowMs = Date.now(),
): Promise<{ mode: string; fenceEpoch: number }> {
  await db
    .prepare(
      `UPDATE db_writer_fence SET mode = ?, fence_epoch = fence_epoch + 1, fenced_by = ?, fenced_at_ms = ? WHERE id = 1`,
    )
    .bind(mode, actor, nowMs)
    .all();
  const state = await getWriterFenceMode(db);
  return { mode: state.mode, fenceEpoch: state.fenceEpoch };
}

export async function createWithdrawalAtomic(
  db: D1DatabaseLike,
  input: {
    withdrawalId: string;
    idempotencyKey: string;
    userId: string;
    amountMicro: bigint;
    amountIdrMinor: bigint;
    method: string;
    accountName: string;
    encryptedAccountNumber: string;
    nowMs?: number;
  },
): Promise<IdempotentResult<{ withdrawalId: string; status: string; amountMicro: string }>> {
  const nowMs = input.nowMs ?? Date.now();
  if (input.amountMicro <= 0n || input.amountIdrMinor <= 0n) {
    throw new DalError("ERR_INVALID_WITHDRAWAL_AMOUNT", 400, "Withdrawal amount must be positive");
  }
  const amountNum = toD1SafeNumber(input.amountMicro, { label: "withdrawal.amountMicro" });
  const idrNum = toD1SafeNumber(input.amountIdrMinor, { label: "withdrawal.amountIdrMinor" });
  const sha = await computeCanonicalSha256({
    txType: "withdrawal_create",
    userId: input.userId,
    withdrawalId: input.withdrawalId,
    amountMicro: input.amountMicro.toString(),
    amountIdrMinor: input.amountIdrMinor.toString(),
    method: input.method,
    accountName: input.accountName,
    encryptedAccountNumber: input.encryptedAccountNumber,
  });

  const replay = await checkIdempotencyReplay<{ withdrawalId: string; status: string; amountMicro: string }>(
    db,
    input.idempotencyKey,
    "withdrawal_create",
    input.userId,
    input.amountMicro,
    input.amountIdrMinor,
    input.withdrawalId,
    sha,
  );
  if (replay) return replay;

  const responseObj = {
    withdrawalId: input.withdrawalId,
    status: "pending",
    amountMicro: input.amountMicro.toString(),
  };
  const expiresAtMs = nowMs + 180 * 86_400_000;

  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO tx_idempotency_registry
           (idempotency_key, tx_type, actor_uid, amount_micro, amount_idr_minor, reference_id, payload_sha256, status, precondition_ok, created_at_ms)
           SELECT ?, 'withdrawal_create', ?, ?, ?, ?, ?, 'committed',
             CASE WHEN EXISTS (
               SELECT 1 FROM users u
               WHERE u.uid = ?
                 AND u.account_status = 'active'
                 AND u.status IN ('active', 'approved')
                 AND u.identity_verified = 1
                 AND u.available_balance_micro >= ?
                 AND (u.pending_balance_micro + ?) <= 1000000000000000
             ) THEN 1 ELSE 0 END,
             ?`,
        )
        .bind(
          input.idempotencyKey,
          input.userId,
          amountNum,
          idrNum,
          input.withdrawalId,
          sha,
          input.userId,
          amountNum,
          amountNum,
          nowMs,
        ),
      db
        .prepare(
          `UPDATE users
           SET available_balance_micro = available_balance_micro - ?,
               pending_balance_micro = pending_balance_micro + ?,
               updated_at_ms = ?
           WHERE uid = ? AND available_balance_micro >= ?`,
        )
        .bind(amountNum, amountNum, nowMs, input.userId, amountNum),
      db
        .prepare(
          `INSERT INTO withdrawals
           (id, user_id, amount_micro, amount_idr_minor, method, account_name, account_number, status, balance_returned, extra_data, created_at_ms, updated_at_ms, idempotency_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, '{}', ?, ?, ?)`,
        )
        .bind(
          input.withdrawalId,
          input.userId,
          amountNum,
          idrNum,
          input.method,
          input.accountName,
          input.encryptedAccountNumber,
          nowMs,
          nowMs,
          input.idempotencyKey,
        ),
      db
        .prepare(
          `INSERT INTO wallet_ledger
           (id, user_id, role_context, type, amount_micro, platform_fee_micro, balance_after_micro, reference_id, description, status, extra_data, created_at_ms, idempotency_key)
           VALUES (?, ?, 'publisher', 'withdrawal_hold', ?, 0, COALESCE((SELECT available_balance_micro FROM users WHERE uid = ?), 0), ?, 'Withdrawal balance reservation', 'pending', '{}', ?, ?)`,
        )
        .bind(
          `led_${input.withdrawalId}`,
          input.userId,
          -amountNum,
          input.userId,
          input.withdrawalId,
          nowMs,
          input.idempotencyKey,
        ),
      db
        .prepare(
          `INSERT INTO tx_idempotency_payloads (idempotency_key, http_status, response_json, expires_at_ms)
           VALUES (?, 201, ?, ?)`,
        )
        .bind(input.idempotencyKey, JSON.stringify(responseObj), expiresAtMs),
    ]);
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err);
    if (msg.includes("ERR_D1_READ_ONLY_FENCED")) {
      throw new DalError("ERR_D1_READ_ONLY_FENCED", 503, "Database is currently fenced read-only");
    }
    if (msg.includes("precondition_ok") || msg.includes("CHECK constraint failed")) {
      throw new DalError("ERR_WITHDRAWAL_PRECONDITION_FAILED", 400, "Insufficient balance or ineligible account");
    }
    if (msg.includes("UNIQUE") || msg.includes("SQLITE_CONSTRAINT")) {
      const retryReplay = await checkIdempotencyReplay<{ withdrawalId: string; status: string; amountMicro: string }>(
        db,
        input.idempotencyKey,
        "withdrawal_create",
        input.userId,
        input.amountMicro,
        input.amountIdrMinor,
        input.withdrawalId,
        sha,
      );
      if (retryReplay) return retryReplay;
    }
    throw err;
  }

  return { replayed: false, httpStatus: 201, data: responseObj };
}

export async function transitionWithdrawalAtomic(
  db: D1DatabaseLike,
  input: {
    withdrawalId: string;
    idempotencyKey: string;
    adminId: string;
    action: "paid" | "rejected";
    adminNote?: string;
    receiptUrl?: string;
    nowMs?: number;
  },
): Promise<IdempotentResult<{ withdrawalId: string; status: string }>> {
  const nowMs = input.nowMs ?? Date.now();
  const wd = await db
    .prepare(`SELECT id, user_id, amount_micro, amount_idr_minor, status, balance_returned FROM withdrawals WHERE id = ?`)
    .bind(input.withdrawalId)
    .first<Record<string, unknown>>();
  if (!wd) {
    throw new DalError("ERR_WITHDRAWAL_NOT_FOUND", 404, "Withdrawal not found");
  }
  const amountMicro = fromD1SafeBigInt(wd.amount_micro);
  const idrMinor = fromD1SafeBigInt(wd.amount_idr_minor);
  const sha = await computeCanonicalSha256({
    txType: `withdrawal_${input.action}`,
    withdrawalId: input.withdrawalId,
    adminId: input.adminId,
    action: input.action,
  });

  const replay = await checkIdempotencyReplay<{ withdrawalId: string; status: string }>(
    db,
    input.idempotencyKey,
    `withdrawal_${input.action}`,
    input.adminId,
    amountMicro,
    idrMinor,
    input.withdrawalId,
    sha,
  );
  if (replay) return replay;

  const userId = String(wd.user_id);
  const amtNum = toD1SafeNumber(amountMicro);
  const idrNum = toD1SafeNumber(idrMinor);
  const responseObj = { withdrawalId: input.withdrawalId, status: input.action };
  const expiresAtMs = nowMs + 180 * 86_400_000;

  const userUpdateStmt =
    input.action === "paid"
      ? db
          .prepare(
            `UPDATE users
             SET pending_balance_micro = pending_balance_micro - ?,
                 total_paid_micro = total_paid_micro + ?,
                 updated_at_ms = ?
             WHERE uid = ? AND pending_balance_micro >= ?`,
          )
          .bind(amtNum, amtNum, nowMs, userId, amtNum)
      : db
          .prepare(
            `UPDATE users
             SET pending_balance_micro = pending_balance_micro - ?,
                 available_balance_micro = available_balance_micro + ?,
                 updated_at_ms = ?
             WHERE uid = ? AND pending_balance_micro >= ?`,
          )
          .bind(amtNum, amtNum, nowMs, userId, amtNum);

  const ledgerDesc = input.action === "paid" ? "Withdrawal payout completed" : "Withdrawal rejected & refunded";
  const ledgerAmt = input.action === "paid" ? 0 : amtNum;

  await db.batch([
    db
      .prepare(
        `INSERT INTO tx_idempotency_registry
         (idempotency_key, tx_type, actor_uid, amount_micro, amount_idr_minor, reference_id, payload_sha256, status, precondition_ok, created_at_ms)
         SELECT ?, ?, ?, ?, ?, ?, ?, 'committed',
           CASE WHEN EXISTS (
             SELECT 1 FROM withdrawals w
             JOIN users u ON u.uid = w.user_id
             WHERE w.id = ? AND w.status IN ('pending', 'approved') AND w.balance_returned = 0
               AND u.pending_balance_micro >= w.amount_micro
           ) THEN 1 ELSE 0 END,
           ?`,
      )
      .bind(
        input.idempotencyKey,
        `withdrawal_${input.action}`,
        input.adminId,
        amtNum,
        idrNum,
        input.withdrawalId,
        sha,
        input.withdrawalId,
        nowMs,
      ),
    userUpdateStmt,
    db
      .prepare(
        `UPDATE withdrawals
         SET status = ?, balance_returned = ?, processed_by = ?, admin_note = COALESCE(?, admin_note), receipt_url = COALESCE(?, receipt_url), updated_at_ms = ?
         WHERE id = ? AND status IN ('pending', 'approved') AND balance_returned = 0`,
      )
      .bind(
        input.action,
        input.action === "rejected" ? 1 : 0,
        input.adminId,
        input.adminNote ?? null,
        input.receiptUrl ?? null,
        nowMs,
        input.withdrawalId,
      ),
    db
      .prepare(
        `INSERT INTO wallet_ledger
         (id, user_id, role_context, type, amount_micro, platform_fee_micro, balance_after_micro, reference_id, description, status, extra_data, created_at_ms, idempotency_key)
         VALUES (?, ?, 'publisher', ?, ?, 0, COALESCE((SELECT available_balance_micro FROM users WHERE uid = ?), 0), ?, ?, ?, '{}', ?, ?)`,
      )
      .bind(
        `led_${input.withdrawalId}_${input.action}`,
        userId,
        input.action === "paid" ? "withdrawal_paid" : "withdrawal_refund",
        ledgerAmt,
        userId,
        input.withdrawalId,
        ledgerDesc,
        input.action,
        nowMs,
        input.idempotencyKey,
      ),
    db
      .prepare(
        `INSERT INTO tx_idempotency_payloads (idempotency_key, http_status, response_json, expires_at_ms)
         VALUES (?, 200, ?, ?)`,
      )
      .bind(input.idempotencyKey, JSON.stringify(responseObj), expiresAtMs),
  ]);

  return { replayed: false, httpStatus: 200, data: responseObj };
}

export async function processTopupWebhookAtomic(
  db: D1DatabaseLike,
  input: {
    topupId: string;
    idempotencyKey: string;
    userId: string;
    amountMicro: bigint;
    amountIdrMinor: bigint;
    referenceCode: string;
    nowMs?: number;
  },
): Promise<IdempotentResult<{ topupId: string; status: string; creditedMicro: string }>> {
  const nowMs = input.nowMs ?? Date.now();
  if (input.amountMicro <= 0n) {
    throw new DalError("ERR_INVALID_TOPUP_AMOUNT", 400, "Topup amount must be positive");
  }
  const amtNum = toD1SafeNumber(input.amountMicro, { label: "topup.amountMicro" });
  const idrNum = toD1SafeNumber(input.amountIdrMinor, { label: "topup.amountIdrMinor" });
  const sha = await computeCanonicalSha256({
    txType: "advertiser_topup_credit",
    topupId: input.topupId,
    userId: input.userId,
    amountMicro: input.amountMicro.toString(),
    amountIdrMinor: input.amountIdrMinor.toString(),
    referenceCode: input.referenceCode,
  });

  const replay = await checkIdempotencyReplay<{ topupId: string; status: string; creditedMicro: string }>(
    db,
    input.idempotencyKey,
    "advertiser_topup_credit",
    input.userId,
    input.amountMicro,
    input.amountIdrMinor,
    input.topupId,
    sha,
  );
  if (replay) return replay;

  const responseObj = {
    topupId: input.topupId,
    status: "paid",
    creditedMicro: input.amountMicro.toString(),
  };
  const expiresAtMs = nowMs + 180 * 86_400_000;

  await db.batch([
    db
      .prepare(
        `INSERT INTO tx_idempotency_registry
         (idempotency_key, tx_type, actor_uid, amount_micro, amount_idr_minor, reference_id, payload_sha256, status, precondition_ok, created_at_ms)
         SELECT ?, 'advertiser_topup_credit', ?, ?, ?, ?, ?, 'committed',
           CASE WHEN EXISTS (
             SELECT 1 FROM advertiser_topups t
             JOIN users u ON u.uid = t.user_id
             WHERE t.id = ? AND t.user_id = ? AND t.status IN ('pending', 'awaiting_payment')
               AND (u.advertiser_balance_micro + ?) <= 1000000000000000
           ) THEN 1 ELSE 0 END,
           ?`,
      )
      .bind(
        input.idempotencyKey,
        input.userId,
        amtNum,
        idrNum,
        input.topupId,
        sha,
        input.topupId,
        input.userId,
        amtNum,
        nowMs,
      ),
    db
      .prepare(
        `UPDATE users SET advertiser_balance_micro = advertiser_balance_micro + ?, updated_at_ms = ? WHERE uid = ?`,
      )
      .bind(amtNum, nowMs, input.userId),
    db
      .prepare(
        `UPDATE advertiser_topups SET status = 'paid', reference_code = COALESCE(?, reference_code), updated_at_ms = ? WHERE id = ? AND status IN ('pending', 'awaiting_payment')`,
      )
      .bind(input.referenceCode, nowMs, input.topupId),
    db
      .prepare(
        `INSERT INTO wallet_ledger
         (id, user_id, role_context, type, amount_micro, platform_fee_micro, balance_after_micro, reference_id, description, status, extra_data, created_at_ms, idempotency_key)
         VALUES (?, ?, 'advertiser', 'topup', ?, 0, COALESCE((SELECT advertiser_balance_micro FROM users WHERE uid = ?), 0), ?, 'Advertiser topup confirmed', 'completed', '{}', ?, ?)`,
      )
      .bind(
        `led_topup_${input.topupId}`,
        input.userId,
        amtNum,
        input.userId,
        input.topupId,
        nowMs,
        input.idempotencyKey,
      ),
    db
      .prepare(
        `INSERT INTO tx_idempotency_payloads (idempotency_key, http_status, response_json, expires_at_ms)
         VALUES (?, 200, ?, ?)`,
      )
      .bind(input.idempotencyKey, JSON.stringify(responseObj), expiresAtMs),
  ]);

  return { replayed: false, httpStatus: 200, data: responseObj };
}

export async function recordClickOrAdRevenueAtomic(
  db: D1DatabaseLike,
  input: {
    validationId: string;
    revenueValidationId: string;
    idempotencyKey: string;
    nonce: string;
    publisherId: string;
    advertiserId: string;
    campaignId: string;
    adUnitId: string;
    linkId: string;
    websiteId: string;
    sourceType: "link_click" | "ad_impression" | "ad_click" | "video_ad_event" | "direct_ad";
    grossMicro: bigint;
    publisherAmountMicro: bigint;
    platformFeeMicro: bigint;
    riskScore: number;
    country: string;
    device: string;
    ipHash: string;
    holdInEscrow?: boolean;
    nowMs?: number;
  },
): Promise<{ rvId: string; status: string }> {
  const nowMs = input.nowMs ?? Date.now();
  if (input.grossMicro <= 0n || input.grossMicro !== input.publisherAmountMicro + input.platformFeeMicro) {
    throw new DalError("ERR_INVALID_REVENUE_SPLIT", 400, "grossMicro must equal publisherAmountMicro + platformFeeMicro and be > 0");
  }
  const grossNum = toD1SafeNumber(input.grossMicro);
  const pubNum = toD1SafeNumber(input.publisherAmountMicro);
  const feeNum = toD1SafeNumber(input.platformFeeMicro);
  const sha = await computeCanonicalSha256({
    txType: "revenue_hold",
    rvId: input.revenueValidationId,
    publisherId: input.publisherId,
    grossMicro: input.grossMicro.toString(),
  });

  const stmts: D1PreparedStatementLike[] = [
    db
      .prepare(
        `INSERT INTO tx_idempotency_registry
         (idempotency_key, tx_type, actor_uid, amount_micro, amount_idr_minor, reference_id, payload_sha256, status, precondition_ok, created_at_ms)
         SELECT ?, 'revenue_hold', ?, ?, 0, ?, ?, 'committed',
           CASE WHEN EXISTS (SELECT 1 FROM users u WHERE u.uid = ?) THEN 1 ELSE 0 END,
           ?`,
      )
      .bind(input.idempotencyKey, input.publisherId, pubNum, input.revenueValidationId, sha, input.publisherId, nowMs),
    db
      .prepare(
        `INSERT INTO traffic_validations
         (id, nonce, idempotency_key, event_scope, traffic_source, publisher_id, website_id, ad_unit_id, campaign_id, advertiser_id, link_id, session_id, ip_hash, country, device, referrer_domain, signature_valid, replay_blocked, risk_score, risk_category, validation_status, decision, detection_reasons, metadata, expires_at_ms, created_at_ms)
         VALUES (?, ?, ?, 'revenue', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 1, 0, ?, ?, 'validated', ?, '[]', '{}', ?, ?)`,
      )
      .bind(
        input.validationId,
        input.nonce,
        `${input.idempotencyKey}:tv`,
        input.sourceType,
        input.publisherId,
        input.websiteId,
        input.adUnitId,
        input.campaignId,
        input.advertiserId,
        input.linkId,
        input.nonce,
        input.ipHash,
        input.country,
        input.device,
        input.riskScore,
        input.riskScore >= 70 ? "high" : "low",
        input.riskScore >= 70 ? "hold_review" : "allow",
        nowMs + 30 * 86_400_000,
        nowMs,
      ),
    db
      .prepare(
        `INSERT INTO revenue_validations
         (id, validation_id, idempotency_key, publisher_id, advertiser_id, campaign_id, ad_unit_id, link_id, source_type, gross_advertiser_micro, publisher_amount_micro, platform_fee_micro, risk_score, status, reason, reviewed_by, review_note, created_at_ms, updated_at_ms, version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', '', '', ?, ?, 1)`,
      )
      .bind(
        input.revenueValidationId,
        input.validationId,
        input.idempotencyKey,
        input.publisherId,
        input.advertiserId,
        input.campaignId,
        input.adUnitId,
        input.linkId,
        input.sourceType,
        grossNum,
        pubNum,
        feeNum,
        input.riskScore,
        nowMs,
        nowMs,
      ),
  ];

  if (input.holdInEscrow) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO escrow_journal
           (id, idempotency_key, user_id, source_bucket, delta_micro, escrow_after_micro, revenue_validation_id, reference_id, created_at_ms)
           VALUES (?, ?, ?, 'rv_hold', ?, COALESCE((SELECT escrow_balance_micro FROM users WHERE uid = ?), 0) + ?, ?, ?, ?)`,
        )
        .bind(
          `ej_${input.revenueValidationId}`,
          `${input.idempotencyKey}:ej`,
          input.publisherId,
          pubNum,
          input.publisherId,
          pubNum,
          input.revenueValidationId,
          input.revenueValidationId,
          nowMs,
        ),
      db
        .prepare(
          `UPDATE users
           SET escrow_balance_micro = escrow_balance_micro + ?, updated_at_ms = ?
           WHERE uid = ?`,
        )
        .bind(pubNum, nowMs, input.publisherId),
    );
  }

  await db.batch(stmts);
  return { rvId: input.revenueValidationId, status: "pending" };
}

export async function executeSettlementChunkBatch(
  db: D1DatabaseLike,
  input: {
    batchId: string;
    ownerRunId: string;
    isSweepPass?: boolean;
    nowMs?: number;
  },
): Promise<{
  processedCount: number;
  releasedCount: number;
  rejectedCount: number;
  done: boolean;
}> {
  const nowMs = input.nowMs ?? Date.now();
  const batch = await db
    .prepare(
      `SELECT id, status, owner_run_id, cutoff_created_at_ms, cursor_created_at_ms, cursor_id, sweep_pass, finalize_attempt_seq
       FROM revenue_settlement_batches WHERE id = ?`,
    )
    .bind(input.batchId)
    .first<Record<string, unknown>>();

  if (!batch || batch.status !== "running" || batch.owner_run_id !== input.ownerRunId) {
    throw new DalError("ERR_SETTLEMENT_OWNERSHIP_LOST", 409, "Settlement batch not running or owned by another coordinator");
  }

  const cutoffMs = Number(batch.cutoff_created_at_ms);
  const cursorMs = input.isSweepPass ? 0 : Number(batch.cursor_created_at_ms);
  const cursorId = input.isSweepPass ? "" : String(batch.cursor_id || "");

  const candidatesRes = await db
    .prepare(
      `SELECT id, publisher_id, advertiser_id, campaign_id, source_type, gross_advertiser_micro, publisher_amount_micro, platform_fee_micro, risk_score, created_at_ms, version
       FROM revenue_validations
       WHERE status = 'pending'
         AND created_at_ms <= ?
         AND (created_at_ms > ? OR (created_at_ms = ? AND id > ?))
       ORDER BY created_at_ms ASC, id ASC
       LIMIT ?`,
    )
    .bind(cutoffMs, cursorMs, cursorMs, cursorId, SETTLEMENT_CHUNK_SIZE)
    .all<Record<string, unknown>>();

  const rows = candidatesRes.results ?? [];
  if (rows.length === 0) {
    return { processedCount: 0, releasedCount: 0, rejectedCount: 0, done: true };
  }

  const stmts: D1PreparedStatementLike[] = [];
  const runningPubDelta = new Map<string, bigint>();
  const runningAdvDelta = new Map<string, bigint>();
  const runningCampaignDelta = new Map<string, bigint>();
  let chunkReleasedCount = 0;
  let chunkReleasedPub = 0n;
  let chunkReleasedAdv = 0n;
  let chunkRejectedCount = 0;
  let chunkRejectedPub = 0n;
  let chunkFee = 0n;

  for (const r of rows) {
    const rvId = String(r.id);
    const publisherId = String(r.publisher_id);
    const advertiserId = String(r.advertiser_id);
    const campaignId = String(r.campaign_id);
    const sourceType = String(r.source_type);
    const gross = fromD1SafeBigInt(r.gross_advertiser_micro);
    const pubAmt = fromD1SafeBigInt(r.publisher_amount_micro);
    const feeAmt = fromD1SafeBigInt(r.platform_fee_micro);
    const riskScore = Number(r.risk_score ?? 0);
    const rvVersion = Number(r.version ?? 1);

    const pub = await db
      .prepare(`SELECT uid, status, account_status, available_balance_micro, escrow_balance_micro FROM users WHERE uid = ?`)
      .bind(publisherId)
      .first<Record<string, unknown>>();
    const pubEscrowBefore = fromD1SafeBigInt(pub?.escrow_balance_micro ?? 0);
    const hasEscrow = pubEscrowBefore >= pubAmt && pubAmt > 0n;

    const isAdvertiserFunded = sourceType !== "link_click";
    let releaseValid = false;
    let rejectReason = "";

    if (riskScore >= 70) {
      rejectReason = "high_risk_score";
    } else if (gross <= 0n || gross !== pubAmt + feeAmt) {
      rejectReason = "invalid_amount_split";
    } else if (!pub || pub.account_status !== "active") {
      rejectReason = "publisher_inactive";
    } else if (isAdvertiserFunded) {
      const adv = await db
        .prepare(`SELECT uid, status, account_status, advertiser_balance_micro, promo_credit_balance_micro FROM users WHERE uid = ?`)
        .bind(advertiserId)
        .first<Record<string, unknown>>();
      const camp = await db
        .prepare(`SELECT id, advertiser_id, status, total_budget_micro, spent_budget_micro FROM ad_campaigns WHERE id = ?`)
        .bind(campaignId)
        .first<Record<string, unknown>>();

      const alreadySpentAdv = runningAdvDelta.get(advertiserId) ?? 0n;
      const alreadySpentCamp = runningCampaignDelta.get(campaignId) ?? 0n;
      const advFunds =
        fromD1SafeBigInt(adv?.advertiser_balance_micro ?? 0) +
        fromD1SafeBigInt(adv?.promo_credit_balance_micro ?? 0) -
        alreadySpentAdv;
      const campSpent = fromD1SafeBigInt(camp?.spent_budget_micro ?? 0) + alreadySpentCamp;
      const campBudget = fromD1SafeBigInt(camp?.total_budget_micro ?? 0);

      if (!adv || adv.account_status !== "active") {
        rejectReason = "advertiser_missing_or_inactive";
      } else if (!camp || camp.advertiser_id !== advertiserId || camp.status !== "active") {
        rejectReason = "campaign_missing_or_inactive";
      } else if (campSpent + gross > campBudget) {
        rejectReason = "campaign_budget_exceeded";
      } else if (advFunds < gross) {
        rejectReason = "insufficient_advertiser_balance";
      } else {
        releaseValid = true;
      }
    } else {
      releaseValid = true;
    }

    const grossNum = toD1SafeNumber(gross);
    const pubNum = toD1SafeNumber(pubAmt);

    if (releaseValid) {
      chunkReleasedCount++;
      chunkReleasedPub += pubAmt;
      chunkReleasedAdv += isAdvertiserFunded ? gross : 0n;
      chunkFee += feeAmt;

      const prevPubAvail = fromD1SafeBigInt(pub?.available_balance_micro ?? 0) + (runningPubDelta.get(publisherId) ?? 0n);
      runningPubDelta.set(publisherId, (runningPubDelta.get(publisherId) ?? 0n) + pubAmt);
      const nextPubAvailNum = toD1SafeNumber(prevPubAvail + pubAmt);

      stmts.push(
        db
          .prepare(
            `UPDATE revenue_validations
             SET status = 'released', settlement_batch_id = ?, released_at_ms = ?, updated_at_ms = ?, version = version + 1
             WHERE id = ? AND status = 'pending' AND version = ?`,
          )
          .bind(input.batchId, nowMs, nowMs, rvId, rvVersion),
      );

      if (hasEscrow) {
        stmts.push(
          db
            .prepare(
              `INSERT INTO escrow_journal
               (id, idempotency_key, user_id, source_bucket, delta_micro, escrow_after_micro, revenue_validation_id, reference_id, created_at_ms)
               VALUES (?, ?, ?, 'rv_release', ?, (SELECT escrow_balance_micro - ? FROM users WHERE uid = ?), ?, ?, ?)`,
            )
            .bind(`ej_rel_${rvId}`, `settle:${input.batchId}:ej:${rvId}`, publisherId, -pubNum, pubNum, publisherId, rvId, input.batchId, nowMs),
          db
            .prepare(
              `UPDATE users
               SET available_balance_micro = available_balance_micro + ?,
                   escrow_balance_micro = escrow_balance_micro - ?,
                   total_earnings_micro = total_earnings_micro + ?,
                   updated_at_ms = ?
               WHERE uid = ? AND escrow_balance_micro >= ?`,
            )
            .bind(pubNum, pubNum, pubNum, nowMs, publisherId, pubNum),
        );
      } else {
        stmts.push(
          db
            .prepare(
              `UPDATE users
               SET available_balance_micro = available_balance_micro + ?,
                   total_earnings_micro = total_earnings_micro + ?,
                   updated_at_ms = ?
               WHERE uid = ?`,
            )
            .bind(pubNum, pubNum, nowMs, publisherId),
        );
      }

      if (isAdvertiserFunded) {
        runningAdvDelta.set(advertiserId, (runningAdvDelta.get(advertiserId) ?? 0n) + gross);
        runningCampaignDelta.set(campaignId, (runningCampaignDelta.get(campaignId) ?? 0n) + gross);

        stmts.push(
          db
            .prepare(
              `UPDATE users
               SET advertiser_balance_micro = CASE
                     WHEN advertiser_balance_micro >= ? THEN advertiser_balance_micro - ?
                     ELSE 0
                   END,
                   promo_credit_balance_micro = CASE
                     WHEN advertiser_balance_micro >= ? THEN promo_credit_balance_micro
                     ELSE promo_credit_balance_micro - (? - advertiser_balance_micro)
                   END,
                   updated_at_ms = ?
               WHERE uid = ? AND (advertiser_balance_micro + promo_credit_balance_micro) >= ?`,
            )
            .bind(grossNum, grossNum, grossNum, grossNum, nowMs, advertiserId, grossNum),
          db
            .prepare(
              `UPDATE ad_campaigns
               SET spent_budget_micro = spent_budget_micro + ?, updated_at_ms = ?
               WHERE id = ? AND advertiser_id = ? AND (spent_budget_micro + ?) <= total_budget_micro`,
            )
            .bind(grossNum, nowMs, campaignId, advertiserId, grossNum),
          db
            .prepare(
              `INSERT INTO batch_campaign_deltas (batch_id, campaign_id, delta_spent_micro)
               VALUES (?, ?, ?)
               ON CONFLICT(batch_id, campaign_id) DO UPDATE SET delta_spent_micro = delta_spent_micro + excluded.delta_spent_micro`,
            )
            .bind(input.batchId, campaignId, grossNum),
        );
      }

      stmts.push(
        db
          .prepare(
            `INSERT INTO wallet_ledger
             (id, user_id, role_context, type, amount_micro, platform_fee_micro, balance_after_micro, reference_id, description, status, extra_data, created_at_ms, revenue_validation_id, settlement_batch_id, idempotency_key)
             VALUES (?, ?, 'publisher', 'settlement_release', ?, ?, ?, ?, 'Daily settlement release', 'completed', '{}', ?, ?, ?, ?)`,
          )
          .bind(
            `led_rel_${rvId}`,
            publisherId,
            pubNum,
            toD1SafeNumber(feeAmt),
            nextPubAvailNum,
            rvId,
            nowMs,
            rvId,
            input.batchId,
            `settle:${input.batchId}:led:${rvId}`,
          ),
      );
    } else {
      chunkRejectedCount++;
      chunkRejectedPub += pubAmt;
      const reasonBucket = rejectReason === "high_risk_score" ? "rv_fraud_reject" : "rv_reject";

      stmts.push(
        db
          .prepare(
            `UPDATE revenue_validations
             SET status = 'rejected', reason = ?, settlement_batch_id = ?, reversed_at_ms = ?, updated_at_ms = ?, version = version + 1
             WHERE id = ? AND status = 'pending' AND version = ?`,
          )
          .bind(rejectReason, input.batchId, nowMs, nowMs, rvId, rvVersion),
      );

      if (hasEscrow) {
        stmts.push(
          db
            .prepare(
              `INSERT INTO escrow_journal
               (id, idempotency_key, user_id, source_bucket, delta_micro, escrow_after_micro, revenue_validation_id, reference_id, created_at_ms)
               VALUES (?, ?, ?, ?, ?, (SELECT escrow_balance_micro - ? FROM users WHERE uid = ?), ?, ?, ?)`,
            )
            .bind(`ej_rej_${rvId}`, `settle:${input.batchId}:ej:${rvId}`, publisherId, reasonBucket, -pubNum, pubNum, publisherId, rvId, input.batchId, nowMs),
          db
            .prepare(
              `UPDATE users
               SET escrow_balance_micro = escrow_balance_micro - ?, updated_at_ms = ?
               WHERE uid = ? AND escrow_balance_micro >= ?`,
            )
            .bind(pubNum, nowMs, publisherId, pubNum),
        );
      }
    }
  }

  const lastRow = rows[rows.length - 1];
  const nextCursorMs = Number(lastRow.created_at_ms);
  const nextCursorId = String(lastRow.id);

  stmts.push(
    db
      .prepare(
        `UPDATE revenue_settlement_batches
         SET cursor_created_at_ms = CASE WHEN ? = 1 THEN cursor_created_at_ms ELSE ? END,
             cursor_id = CASE WHEN ? = 1 THEN cursor_id ELSE ? END,
             released_count = released_count + ?,
             released_pub_micro = released_pub_micro + ?,
             released_adv_micro = released_adv_micro + ?,
             rejected_count = rejected_count + ?,
             rejected_pub_micro = rejected_pub_micro + ?,
             total_advertiser_spend_micro = total_advertiser_spend_micro + ?,
             total_publisher_net_micro = total_publisher_net_micro + ?,
             total_platform_fee_micro = total_platform_fee_micro + ?,
             finalize_attempt_seq = CASE WHEN ? = 1 THEN finalize_attempt_seq + 1 ELSE finalize_attempt_seq END
         WHERE id = ? AND status = 'running' AND owner_run_id = ?`,
      )
      .bind(
        input.isSweepPass ? 1 : 0,
        nextCursorMs,
        input.isSweepPass ? 1 : 0,
        nextCursorId,
        chunkReleasedCount,
        toD1SafeNumber(chunkReleasedPub),
        toD1SafeNumber(chunkReleasedAdv),
        chunkRejectedCount,
        toD1SafeNumber(chunkRejectedPub),
        toD1SafeNumber(chunkReleasedAdv),
        toD1SafeNumber(chunkReleasedPub),
        toD1SafeNumber(chunkFee),
        input.isSweepPass ? 1 : 0,
        input.batchId,
        input.ownerRunId,
      ),
  );

  await db.batch(stmts);
  return {
    processedCount: rows.length,
    releasedCount: chunkReleasedCount,
    rejectedCount: chunkRejectedCount,
    done: rows.length < SETTLEMENT_CHUNK_SIZE,
  };
}

export async function finalizeBatchAtomically(
  db: D1DatabaseLike,
  input: { batchId: string; ownerRunId: string; nowMs?: number },
): Promise<{
  outcome: "committed" | "replayed" | "late_row_sweep_required" | "discrepancy" | "ownership_lost" | "fence_blocked";
  finalizeKey?: string;
  attemptSeq?: number;
  discrepancies?: string[];
}> {
  const nowMs = input.nowMs ?? Date.now();
  const batch = await db
    .prepare(
      `SELECT id, status, owner_run_id, cutoff_created_at_ms, finalize_attempt_seq, finalize_idempotency_key,
              released_pub_micro, released_adv_micro, rejected_pub_micro, total_advertiser_spend_micro, total_publisher_net_micro, total_platform_fee_micro
       FROM revenue_settlement_batches WHERE id = ?`,
    )
    .bind(input.batchId)
    .first<Record<string, unknown>>();

  if (!batch) {
    throw new DalError("ERR_BATCH_NOT_FOUND", 404, "Settlement batch not found");
  }

  const seq = Number(batch.finalize_attempt_seq ?? 0);
  const stableKey = `batch_close:${input.batchId}:v${seq}`;

  if (batch.status === "completed") {
    return {
      outcome: "replayed",
      finalizeKey: String(batch.finalize_idempotency_key || stableKey),
      attemptSeq: seq,
    };
  }
  if (batch.status !== "running" || batch.owner_run_id !== input.ownerRunId) {
    return { outcome: "ownership_lost" };
  }

  const cutoffMs = Number(batch.cutoff_created_at_ms);
  const remaining = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM revenue_validations WHERE status = 'pending' AND created_at_ms <= ?`)
    .bind(cutoffMs)
    .first<{ cnt: number }>();

  if (Number(remaining?.cnt ?? 0) > 0) {
    return { outcome: "late_row_sweep_required", attemptSeq: seq };
  }

  // Per-component parity audit (non-cancelling!)
  const rvRelAgg = await aggregateMutableTableBigIntSafely(db, {
    table: "revenue_validations",
    pkCol: "id",
    sumCols: ["publisher_amount_micro", "gross_advertiser_micro", "platform_fee_micro"],
    whereSql: "settlement_batch_id = ? AND status = 'released'",
    whereParams: [input.batchId],
  });
  const campDeltaAgg = await aggregateMutableTableBigIntSafely(db, {
    table: "batch_campaign_deltas",
    pkCol: "campaign_id",
    sumCols: ["delta_spent_micro"],
    whereSql: "batch_id = ?",
    whereParams: [input.batchId],
  });

  const relPubBatch = fromD1SafeBigInt(batch.released_pub_micro);
  const relAdvBatch = fromD1SafeBigInt(batch.released_adv_micro);
  const feeBatch = fromD1SafeBigInt(batch.total_platform_fee_micro);
  const discrepancies: string[] = [];

  if (rvRelAgg.sums.publisher_amount_micro !== relPubBatch) {
    discrepancies.push(`pub_mismatch:${rvRelAgg.sums.publisher_amount_micro}!=${relPubBatch}`);
  }
  if (rvRelAgg.sums.platform_fee_micro !== feeBatch) {
    discrepancies.push(`fee_mismatch:${rvRelAgg.sums.platform_fee_micro}!=${feeBatch}`);
  }
  if (campDeltaAgg.sums.delta_spent_micro !== relAdvBatch) {
    discrepancies.push(`adv_campaign_mismatch:${campDeltaAgg.sums.delta_spent_micro}!=${relAdvBatch}`);
  }

  if (discrepancies.length > 0) {
    await db
      .prepare(
        `UPDATE revenue_settlement_batches
         SET reconciliation_status = 'discrepancy', discrepancy_details_json = ?
         WHERE id = ? AND status = 'running' AND owner_run_id = ?`,
      )
      .bind(JSON.stringify(discrepancies), input.batchId, input.ownerRunId)
      .all();
    return { outcome: "discrepancy", discrepancies, attemptSeq: seq };
  }

  const sha = await computeCanonicalSha256({
    txType: "settlement_close",
    batchId: input.batchId,
    ownerRunId: input.ownerRunId,
    attemptSeq: seq,
  });
  const responseObj = {
    batchId: input.batchId,
    status: "completed",
    finalizeKey: stableKey,
    releasedPubMicro: relPubBatch.toString(),
    releasedAdvMicro: relAdvBatch.toString(),
  };

  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO tx_idempotency_registry
           (idempotency_key, tx_type, actor_uid, amount_micro, amount_idr_minor, reference_id, payload_sha256, status, precondition_ok, created_at_ms)
           SELECT ?, 'settlement_close', ?, ?, 0, ?, ?, 'committed',
             CASE WHEN EXISTS (
               SELECT 1 FROM revenue_settlement_batches b
               WHERE b.id = ? AND b.status = 'running' AND b.owner_run_id = ? AND b.finalize_attempt_seq = ?
             ) AND NOT EXISTS (
               SELECT 1 FROM revenue_validations rv
               WHERE rv.status = 'pending' AND rv.created_at_ms <= ?
             ) THEN 1 ELSE 0 END,
             ?`,
        )
        .bind(
          stableKey,
          input.ownerRunId,
          toD1SafeNumber(relPubBatch),
          input.batchId,
          sha,
          input.batchId,
          input.ownerRunId,
          seq,
          cutoffMs,
          nowMs,
        ),
      db
        .prepare(
          `UPDATE revenue_settlement_batches
           SET status = 'completed',
               reconciliation_status = 'matched',
               reconciliation_diff_micro = 0,
               finalize_idempotency_key = ?,
               completed_at_ms = ?
           WHERE id = ? AND status = 'running' AND owner_run_id = ? AND finalize_attempt_seq = ?`,
        )
        .bind(stableKey, nowMs, input.batchId, input.ownerRunId, seq),
      db
        .prepare(
          `INSERT INTO tx_idempotency_payloads (idempotency_key, http_status, response_json, expires_at_ms)
           VALUES (?, 200, ?, ?)`,
        )
        .bind(stableKey, JSON.stringify(responseObj), nowMs + 180 * 86_400_000),
    ]);

    return { outcome: "committed", finalizeKey: stableKey, attemptSeq: seq };
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err);
    if (msg.includes("ERR_D1_READ_ONLY_FENCED")) return { outcome: "fence_blocked" };
    if (msg.includes("ERR_SETTLEMENT_PAYLOAD_WITHOUT_COMPLETED_BATCH") || msg.includes("ERR_BATCH_NOT_RUNNING_OR_REOPENED")) {
      return { outcome: "ownership_lost" };
    }
    if (msg.includes("UNIQUE") || msg.includes("SQLITE_CONSTRAINT")) {
      const checkAfter = await db
        .prepare(`SELECT status, finalize_idempotency_key FROM revenue_settlement_batches WHERE id = ?`)
        .bind(input.batchId)
        .first<Record<string, unknown>>();
      if (checkAfter?.status === "completed") {
        return { outcome: "replayed", finalizeKey: String(checkAfter.finalize_idempotency_key || stableKey), attemptSeq: seq };
      }
    }
    throw err;
  }
}

export async function resolveRevenueValidationAtomic(
  db: D1DatabaseLike,
  input: {
    rvId: string;
    idempotencyKey: string;
    adminId: string;
    decision: "release" | "reject";
    nowMs?: number;
  },
): Promise<{ rvId: string; status: string }> {
  const nowMs = input.nowMs ?? Date.now();
  const rv = await db
    .prepare(`SELECT id, publisher_id, publisher_amount_micro, status, version FROM revenue_validations WHERE id = ?`)
    .bind(input.rvId)
    .first<Record<string, unknown>>();
  if (!rv) throw new DalError("ERR_RV_NOT_FOUND", 404, "Revenue validation not found");

  const pubAmtNum = toD1SafeNumber(fromD1SafeBigInt(rv.publisher_amount_micro));
  const publisherId = String(rv.publisher_id);
  const rvVersion = Number(rv.version ?? 1);
  const bucket = input.decision === "release" ? "rv_admin_release" : "rv_fraud_reject";

  const stmts: D1PreparedStatementLike[] = [
    db
      .prepare(
        `UPDATE revenue_validations
         SET status = ?, reviewed_by = ?, updated_at_ms = ?, version = version + 1
         WHERE id = ? AND status = 'pending' AND version = ?`,
      )
      .bind(input.decision === "release" ? "released" : "rejected", input.adminId, nowMs, input.rvId, rvVersion),
    db
      .prepare(
        `INSERT INTO escrow_journal
         (id, idempotency_key, user_id, source_bucket, delta_micro, escrow_after_micro, revenue_validation_id, reference_id, created_at_ms)
         VALUES (?, ?, ?, ?, ?, (SELECT escrow_balance_micro - ? FROM users WHERE uid = ?), ?, ?, ?)`,
      )
      .bind(`ej_res_${input.rvId}`, `${input.idempotencyKey}:ej`, publisherId, bucket, -pubAmtNum, pubAmtNum, publisherId, input.rvId, input.rvId, nowMs),
    db
      .prepare(
        input.decision === "release"
          ? `UPDATE users SET escrow_balance_micro = escrow_balance_micro - ?, available_balance_micro = available_balance_micro + ?, updated_at_ms = ? WHERE uid = ? AND escrow_balance_micro >= ?`
          : `UPDATE users SET escrow_balance_micro = escrow_balance_micro - ?, updated_at_ms = ? WHERE uid = ? AND escrow_balance_micro >= ?`,
      )
      .bind(...(input.decision === "release" ? [pubAmtNum, pubAmtNum, nowMs, publisherId, pubAmtNum] : [pubAmtNum, nowMs, publisherId, pubAmtNum])),
  ];

  await db.batch(stmts);
  return { rvId: input.rvId, status: input.decision === "release" ? "released" : "rejected" };
}

export async function applyAppealReleaseAtomic(
  db: D1DatabaseLike,
  input: {
    appealId: string;
    idempotencyKey: string;
    userId: string;
    adminId: string;
    releaseMicro: bigint;
    revenueValidationId?: string | null;
    nowMs?: number;
  },
): Promise<{ appealId: string; releasedMicro: string }> {
  const nowMs = input.nowMs ?? Date.now();
  const relNum = toD1SafeNumber(input.releaseMicro, { label: "appeal.releaseMicro" });
  const bucket = input.revenueValidationId ? "rv_appeal_release" : "appeal_unlinked_release";

  await db.batch([
    db
      .prepare(
        `INSERT INTO escrow_journal
         (id, idempotency_key, user_id, source_bucket, delta_micro, escrow_after_micro, revenue_validation_id, reference_id, created_at_ms)
         VALUES (?, ?, ?, ?, ?, (SELECT escrow_balance_micro - ? FROM users WHERE uid = ?), ?, ?, ?)`,
      )
      .bind(
        `ej_app_${input.appealId}`,
        input.idempotencyKey,
        input.userId,
        bucket,
        -relNum,
        relNum,
        input.userId,
        input.revenueValidationId ?? null,
        input.appealId,
        nowMs,
      ),
    db
      .prepare(
        `UPDATE users
         SET escrow_balance_micro = escrow_balance_micro - ?,
             available_balance_micro = available_balance_micro + ?,
             updated_at_ms = ?
         WHERE uid = ? AND escrow_balance_micro >= ?`,
      )
      .bind(relNum, relNum, nowMs, input.userId, relNum),
    db
      .prepare(`UPDATE account_appeals SET appeal_status = 'approved', reviewed_by = ?, reviewed_at_ms = ?, updated_at_ms = ? WHERE id = ?`)
      .bind(input.adminId, nowMs, nowMs, input.appealId),
  ]);

  return { appealId: input.appealId, releasedMicro: input.releaseMicro.toString() };
}

export async function explicitDeleteCampaignAtomic(
  db: D1DatabaseLike,
  campaignId: string,
): Promise<void> {
  // Respects ON DELETE RESTRICT while firing CDC DELETE triggers on every child row
  await db.batch([
    db.prepare(`DELETE FROM batch_campaign_deltas WHERE campaign_id = ?`).bind(campaignId),
    db.prepare(`DELETE FROM ad_campaigns WHERE id = ?`).bind(campaignId),
  ]);
}
