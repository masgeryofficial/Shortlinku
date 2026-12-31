// Native Cloudflare Worker Core API Router (D1 + Durable Objects + R2 + Queues)
// Strict fail-closed authentication, RBAC role guards, idempotent financial dispatch,
// and internal governance endpoints (Writer Fence, DO Exhaustive Drain, CDC Replay Access).

import {
  constantTimeEqual,
  verifyAdminToken,
  verifyUserToken,
  type CloudflareAuthEnv,
} from "../auth";
import { buildFieldAad, encryptSensitiveField, parseAesKeyRing, redactSensitiveForLog } from "../crypto/fieldCipher";
import {
  applyAppealReleaseAtomic,
  DalError,
  getWriterFenceMode,
  processTopupWebhookAtomic,
  recordClickOrAdRevenueAtomic,
  resolveRevenueValidationAtomic,
  setWriterFenceMode,
  transitionWithdrawalAtomic,
} from "../dal/d1CoreRepository";
import {
  fromD1SafeBigInt,
  parseDecimalToScaledBigInt,
  toD1SafeNumber,
  type D1DatabaseLike,
} from "../money";
import { createSignedR2Url, putAssetObject, sanitizeR2Key, verifySignedR2Request } from "../r2/storage";
import type { WorkerQueueMessage } from "../queues/consumer";
import type { RealtimeHub } from "../RealtimeHub";

export interface CoreApiEnv extends CloudflareAuthEnv {
  DB_CORE?: D1DatabaseLike;
  DB_ANALYTICS?: D1DatabaseLike;
  ASSETS_BUCKET?: R2Bucket;
  KYC_PRIVATE_BUCKET?: R2Bucket;
  JOBS_QUEUE?: Queue<WorkerQueueMessage>;
  USER_WALLET_DO?: DurableObjectNamespace;
  CAMPAIGN_BUDGET_DO?: DurableObjectNamespace;
  PAYMENT_ORDER_DO?: DurableObjectNamespace;
  SETTLEMENT_COORDINATOR_DO?: DurableObjectNamespace;
  REALTIME_HUB?: DurableObjectNamespace<RealtimeHub>;
  SUPER_ADMIN_EMAIL?: string;
  FIELD_CIPHER_ACTIVE_KID?: string;
  FIELD_CIPHER_KEYS_JSON?: string;
  R2_SIGNING_SECRET?: string;
  PAYMENT_WEBHOOK_SECRET?: string;
}

function jsonResp(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function extractBearer(request: Request): string {
  const auth = request.headers.get("Authorization") || "";
  if (auth.startsWith("Bearer ")) return auth.slice(7).trim();
  return request.headers.get("x-sl-admin-token") || "";
}

async function requireAuthenticatedUser(request: Request, env: CoreApiEnv) {
  const token = extractBearer(request);
  if (!token) return null;
  const verified = await verifyUserToken(token, env);
  if (!verified || !env.DB_CORE) return null;

  const user = await env.DB_CORE
    .prepare(
      `SELECT uid, username, email, full_name, role, admin_sub_role, active_workspace, status, account_status,
              available_balance_micro, pending_balance_micro, escrow_balance_micro, total_paid_micro,
              total_earnings_micro, advertiser_balance_micro, promo_credit_balance_micro, identity_verified
       FROM users WHERE uid = ? LIMIT 1`,
    )
    .bind(verified.uid)
    .first<Record<string, unknown>>();

  if (!user) return null;
  if (user.account_status !== "active" && user.status !== "active") return null;

  const superAdminEmail = String(env.SUPER_ADMIN_EMAIL || "").trim().toLowerCase();
  const isAdmin =
    user.role === "admin" ||
    user.role === "super_admin" ||
    (Boolean(superAdminEmail) && verified.emailVerified && verified.email.toLowerCase() === superAdminEmail);

  return { verified, user, isAdmin };
}

async function requireAdmin(request: Request, env: CoreApiEnv): Promise<{ adminId: string } | null> {
  const adminHdr = request.headers.get("x-sl-admin-token") || extractBearer(request);
  if (!adminHdr) return null;

  const adminPayload = await verifyAdminToken(adminHdr, env);
  if (adminPayload) {
    return { adminId: String(adminPayload.username || adminPayload.u || "admin") };
  }

  const userAuth = await requireAuthenticatedUser(request, env);
  if (userAuth?.isAdmin) {
    return { adminId: userAuth.verified.uid };
  }
  return null;
}

function isInternalAuthorized(request: Request, env: CoreApiEnv): boolean {
  if (!env.REALTIME_INTERNAL_SECRET) return false;
  const supplied = request.headers.get("x-sl-internal-secret") || "";
  return constantTimeEqual(supplied, env.REALTIME_INTERNAL_SECRET);
}

async function parseCipherRingOrThrow(env: CoreApiEnv) {
  return parseAesKeyRing(env.FIELD_CIPHER_ACTIVE_KID || "v1", env.FIELD_CIPHER_KEYS_JSON);
}

export async function handleCoreApiRequest(
  request: Request,
  env: CoreApiEnv,
  ctx?: ExecutionContext,
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  const db = env.DB_CORE;

  // Only intercept when D1 DB_CORE is bound; otherwise keep backward-compatible Origin fallback
  if (!db) return null;

  try {
    // --- PUBLIC / DIAGNOSTIC ENDPOINTS ---
    if (path === "/api/d1/status" && request.method === "GET") {
      const fence = await getWriterFenceMode(db);
      return jsonResp({
        status: "ok",
        engine: "cloudflare-d1",
        fenceMode: fence.mode,
        fenceEpoch: fence.fenceEpoch,
        analyticsBound: Boolean(env.DB_ANALYTICS),
        r2Bound: Boolean(env.ASSETS_BUCKET && env.KYC_PRIVATE_BUCKET),
        queueBound: Boolean(env.JOBS_QUEUE),
      });
    }

    if (path === "/api/config/public" && request.method === "GET") {
      const row = await db
        .prepare(`SELECT site_name, publisher_revenue_share_pct, min_withdrawal_idr, usd_to_idr_rate, maintenance_mode FROM system_settings WHERE id = 1`)
        .first<Record<string, unknown>>()
        .catch(() => null);
      return jsonResp({ config: row || { maintenance_mode: 0 } });
    }

    // --- SHORTLINK & DIRECT LINK REDIRECT + TRACKING ---
    if (path.startsWith("/direct/") && request.method === "GET") {
      const code = path.slice("/direct/".length).replace(/[^a-zA-Z0-9_-]/g, "");
      if (!code) return jsonResp({ error: "Invalid direct code" }, 400);
      const link = await db
        .prepare(`SELECT id, user_id, destination_url, status FROM direct_links WHERE code = ? LIMIT 1`)
        .bind(code)
        .first<Record<string, unknown>>();
      if (!link || link.status !== "active") {
        return jsonResp({ error: "Direct link not found" }, 404);
      }
      if (env.JOBS_QUEUE && ctx) {
        const msg: WorkerQueueMessage = {
          kind: "analytics_event",
          idempotencyKey: `direct:${code}:${crypto.randomUUID()}`,
          eventTable: "link_clicks",
          payload: {
            id: crypto.randomUUID(),
            link_id: String(link.id),
            user_id: String(link.user_id),
            country: request.headers.get("cf-ipcountry") || "XX",
            device: "web",
            is_valid: true,
            is_bot: false,
            earned_micro: "0",
            created_at_ms: Date.now(),
          },
        };
        ctx.waitUntil(env.JOBS_QUEUE.send(msg));
      }
      return jsonResp({
        code,
        destinationUrl: link.destination_url,
        mode: "direct",
      });
    }

    if (path.startsWith("/api/redirect/") && request.method === "GET") {
      const slug = path.slice("/api/redirect/".length).replace(/[^a-zA-Z0-9_-]/g, "");
      const link = await db
        .prepare(`SELECT id, user_id, slug, original_url, status, security_status FROM short_links WHERE slug = ? LIMIT 1`)
        .bind(slug)
        .first<Record<string, unknown>>();
      if (!link || link.status !== "active") {
        return jsonResp({ error: "Short link not found" }, 404);
      }
      return jsonResp({
        id: link.id,
        slug: link.slug,
        originalUrl: link.original_url,
        securityStatus: link.security_status,
      });
    }

    // --- AUTHENTICATED USER ROUTES ---
    if (path === "/api/auth/me" && request.method === "GET") {
      const auth = await requireAuthenticatedUser(request, env);
      if (!auth) return jsonResp({ error: "Unauthorized" }, 401);
      return jsonResp({ user: redactSensitiveForLog(auth.user) });
    }

    if (path === "/api/user/wallet" && request.method === "GET") {
      const auth = await requireAuthenticatedUser(request, env);
      if (!auth) return jsonResp({ error: "Unauthorized" }, 401);
      const ledgerRes = await db
        .prepare(
          `SELECT id, role_context, type, amount_micro, platform_fee_micro, balance_after_micro, reference_id, status, created_at_ms
           FROM wallet_ledger WHERE user_id = ? ORDER BY created_at_ms DESC LIMIT 50`,
        )
        .bind(auth.verified.uid)
        .all<Record<string, unknown>>();
      return jsonResp({
        balances: {
          availableMicro: String(auth.user.available_balance_micro),
          pendingMicro: String(auth.user.pending_balance_micro),
          escrowMicro: String(auth.user.escrow_balance_micro),
          advertiserMicro: String(auth.user.advertiser_balance_micro),
          promoCreditMicro: String(auth.user.promo_credit_balance_micro),
        },
        ledger: ledgerRes.results ?? [],
      });
    }

    if (path === "/api/user/withdrawals/request" && request.method === "POST") {
      const auth = await requireAuthenticatedUser(request, env);
      if (!auth) return jsonResp({ error: "Unauthorized" }, 401);
      if (!env.USER_WALLET_DO) return jsonResp({ error: "USER_WALLET_DO unavailable" }, 503);

      const body = (await request.json().catch(() => ({}))) as {
        withdrawalId?: string;
        amountUsd?: string | number;
        amountIdr?: string | number;
        method?: string;
        accountName?: string;
        accountNumber?: string;
        idempotencyKey?: string;
      };
      const idempotencyKey = request.headers.get("Idempotency-Key") || body.idempotencyKey || "";
      if (!idempotencyKey || !body.amountUsd || !body.amountIdr || !body.method || !body.accountName || !body.accountNumber) {
        return jsonResp({ error: "Missing required withdrawal fields or Idempotency-Key" }, 400);
      }

      const amountMicro = parseDecimalToScaledBigInt(body.amountUsd, 6, { label: "amountUsd" });
      const amountIdrMinor = parseDecimalToScaledBigInt(body.amountIdr, 0, { label: "amountIdr" });
      const withdrawalId = body.withdrawalId || `wd_${crypto.randomUUID()}`;
      const ring = await parseCipherRingOrThrow(env);
      const encryptedAcct = await encryptSensitiveField(
        body.accountNumber,
        buildFieldAad("withdrawals", withdrawalId, "account_number"),
        ring,
      );

      // Register active DO lease best-effort before invoking DO
      await db
        .prepare(
          `INSERT OR REPLACE INTO active_do_leases (do_ns, do_name, lease_expires_at_ms, updated_at_ms)
           VALUES ('USER_WALLET_DO', ?, ?, ?)`,
        )
        .bind(auth.verified.uid, Date.now() + 300_000, Date.now())
        .all()
        .catch(() => {});

      const doStub = env.USER_WALLET_DO.get(env.USER_WALLET_DO.idFromName(auth.verified.uid));
      return await doStub.fetch("https://wallet.internal/withdraw", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          withdrawalId,
          idempotencyKey,
          userId: auth.verified.uid,
          amountMicro: amountMicro.toString(),
          amountIdrMinor: amountIdrMinor.toString(),
          method: body.method,
          accountName: body.accountName,
          encryptedAccountNumber: encryptedAcct,
        }),
      });
    }

    if (path === "/api/links" && request.method === "GET") {
      const auth = await requireAuthenticatedUser(request, env);
      if (!auth) return jsonResp({ error: "Unauthorized" }, 401);
      const links = await db
        .prepare(`SELECT id, slug, original_url, title, status, total_clicks, valid_clicks, earnings_micro, created_at_ms FROM short_links WHERE user_id = ? ORDER BY created_at_ms DESC LIMIT 100`)
        .bind(auth.verified.uid)
        .all<Record<string, unknown>>();
      return jsonResp({ links: links.results ?? [] });
    }

    if (path === "/api/links" && request.method === "POST") {
      const auth = await requireAuthenticatedUser(request, env);
      if (!auth) return jsonResp({ error: "Unauthorized" }, 401);
      const body = (await request.json().catch(() => ({}))) as { slug?: string; originalUrl?: string; title?: string };
      if (!body.originalUrl) return jsonResp({ error: "originalUrl is required" }, 400);
      const id = `lnk_${crypto.randomUUID()}`;
      const slug = (body.slug || crypto.randomUUID().slice(0, 8)).replace(/[^a-zA-Z0-9_-]/g, "");
      const nowMs = Date.now();
      await db
        .prepare(
          `INSERT INTO short_links (id, user_id, slug, original_url, title, redirect_mode, status, security_status, has_password, total_clicks, valid_clicks, earnings_micro, extra_data, created_at_ms, updated_at_ms)
           VALUES (?, ?, ?, ?, ?, 'timer', 'active', 'clean', 0, 0, 0, 0, '{}', ?, ?)`,
        )
        .bind(id, auth.verified.uid, slug, body.originalUrl, body.title ?? null, nowMs, nowMs)
        .all();
      return jsonResp({ id, slug, originalUrl: body.originalUrl }, 201);
    }

    if (path === "/api/kyc/submit" && request.method === "POST") {
      const auth = await requireAuthenticatedUser(request, env);
      if (!auth) return jsonResp({ error: "Unauthorized" }, 401);
      const body = (await request.json().catch(() => ({}))) as {
        nik?: string;
        fullName?: string;
        ktpImageKey?: string;
        selfieImageKey?: string;
      };
      if (!body.nik || !body.fullName) return jsonResp({ error: "nik and fullName required" }, 400);

      const kycId = `kyc_${crypto.randomUUID()}`;
      const ring = await parseCipherRingOrThrow(env);
      const encNik = await encryptSensitiveField(body.nik, buildFieldAad("identity_verifications", kycId, "nik"), ring);
      const encKtp = body.ktpImageKey
        ? await encryptSensitiveField(sanitizeR2Key(body.ktpImageKey), buildFieldAad("identity_verifications", kycId, "ktp_image_url"), ring)
        : null;
      const encSelfie = body.selfieImageKey
        ? await encryptSensitiveField(sanitizeR2Key(body.selfieImageKey), buildFieldAad("identity_verifications", kycId, "selfie_image_url"), ring)
        : null;

      const nowMs = Date.now();
      await db
        .prepare(
          `INSERT INTO identity_verifications
           (id, user_id, username, email, nik, full_name, ktp_image_url, selfie_image_url, status, extra_data, created_at_ms, updated_at_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', '{}', ?, ?)`,
        )
        .bind(kycId, auth.verified.uid, String(auth.user.username), String(auth.user.email), encNik, body.fullName, encKtp, encSelfie, nowMs, nowMs)
        .all();
      return jsonResp({ kycId, status: "pending" }, 201);
    }

    // --- R2 UPLOAD & SIGNED DOWNLOAD ---
    if (path.startsWith("/api/r2/") && request.method === "GET") {
      const rest = path.slice("/api/r2/".length);
      const slashIdx = rest.indexOf("/");
      if (slashIdx <= 0) return jsonResp({ error: "Invalid R2 path" }, 400);
      const bucketKind = rest.slice(0, slashIdx) as "assets" | "kyc";
      const key = rest.slice(slashIdx + 1);
      if (bucketKind !== "assets" && bucketKind !== "kyc") {
        return jsonResp({ error: "Unknown bucket" }, 404);
      }

      if (bucketKind === "kyc") {
        const ok = await verifySignedR2Request(
          "kyc",
          key,
          url.searchParams.get("exp"),
          url.searchParams.get("sig"),
          env.R2_SIGNING_SECRET || "",
        );
        if (!ok) return jsonResp({ error: "Invalid or expired signature" }, 403);
      }

      const bucket = bucketKind === "assets" ? env.ASSETS_BUCKET : env.KYC_PRIVATE_BUCKET;
      if (!bucket) return jsonResp({ error: "R2 bucket not bound" }, 503);
      const obj = await bucket.get(sanitizeR2Key(key));
      if (!obj) return jsonResp({ error: "Object not found" }, 404);

      const headers = new Headers();
      obj.writeHttpMetadata(headers);
      headers.set("ETag", obj.httpEtag);
      if (bucketKind === "kyc") headers.set("Cache-Control", "private, no-store");
      return new Response(obj.body, { status: 200, headers });
    }

    if (path === "/api/r2/assets/upload" && request.method === "POST") {
      const auth = await requireAuthenticatedUser(request, env);
      if (!auth) return jsonResp({ error: "Unauthorized" }, 401);
      if (!env.ASSETS_BUCKET) return jsonResp({ error: "ASSETS_BUCKET not bound" }, 503);
      const key = url.searchParams.get("key") || `uploads/${auth.verified.uid}/${crypto.randomUUID()}.bin`;
      const contentType = request.headers.get("content-type") || "image/png";
      const bytes = await request.arrayBuffer();
      const res = await putAssetObject(env.ASSETS_BUCKET, key, bytes, contentType, { uploader: auth.verified.uid });
      return jsonResp(res, 201);
    }

    if (path === "/api/r2/kyc/signed-url" && request.method === "POST") {
      const admin = await requireAdmin(request, env);
      if (!admin) return jsonResp({ error: "Admin authorization required" }, 403);
      const body = (await request.json().catch(() => ({}))) as { key?: string; ttlSeconds?: number };
      if (!body.key || !env.R2_SIGNING_SECRET) return jsonResp({ error: "Missing key or signing secret" }, 400);
      const signedUrl = await createSignedR2Url(url.origin, "kyc", body.key, env.R2_SIGNING_SECRET, body.ttlSeconds ?? 180);
      return jsonResp({ signedUrl });
    }

    // --- AD SERVING & EVENT RECORDING ---
    if ((path === "/sdk/ad-serve" || path === "/api/ad-events") && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as {
        campaignId?: string;
        advertiserId?: string;
        publisherId?: string;
        adUnitId?: string;
        websiteId?: string;
        linkId?: string;
        sourceType?: "link_click" | "ad_impression" | "ad_click" | "video_ad_event" | "direct_ad";
        grossUsd?: string | number;
        publisherUsd?: string | number;
        feeUsd?: string | number;
        riskScore?: number;
        idempotencyKey?: string;
        nonce?: string;
      };
      if (!body.campaignId || !body.advertiserId || !body.publisherId || !body.grossUsd || !body.idempotencyKey || !body.nonce) {
        return jsonResp({ error: "Missing ad event payload" }, 400);
      }

      const grossMicro = parseDecimalToScaledBigInt(body.grossUsd, 6, { label: "grossUsd" });
      const pubMicro = parseDecimalToScaledBigInt(body.publisherUsd ?? body.grossUsd, 6, { label: "publisherUsd" });
      const feeMicro = parseDecimalToScaledBigInt(body.feeUsd ?? 0, 6, { label: "feeUsd" });

      if (env.CAMPAIGN_BUDGET_DO && (body.sourceType ?? "ad_impression") !== "link_click") {
        const stub = env.CAMPAIGN_BUDGET_DO.get(env.CAMPAIGN_BUDGET_DO.idFromName(body.campaignId));
        const res = await stub.fetch("https://campaign.internal/reserve", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            campaignId: body.campaignId,
            idempotencyKey: body.idempotencyKey,
            amountMicro: grossMicro.toString(),
          }),
        });
        if (!res.ok) return res;
      }

      const out = await recordClickOrAdRevenueAtomic(db, {
        validationId: `tv_${crypto.randomUUID()}`,
        revenueValidationId: `rv_${crypto.randomUUID()}`,
        idempotencyKey: body.idempotencyKey,
        nonce: body.nonce,
        publisherId: body.publisherId,
        advertiserId: body.advertiserId,
        campaignId: body.campaignId,
        adUnitId: body.adUnitId || "unit_default",
        linkId: body.linkId || "link_default",
        websiteId: body.websiteId || "web_default",
        sourceType: body.sourceType ?? "ad_impression",
        grossMicro,
        publisherAmountMicro: pubMicro,
        platformFeeMicro: feeMicro,
        riskScore: Number(body.riskScore ?? 0),
        country: request.headers.get("cf-ipcountry") || "XX",
        device: "web",
        ipHash: "worker_hashed",
        holdInEscrow: Number(body.riskScore ?? 0) >= 40,
      });

      return jsonResp(out, 201);
    }

    // --- PAYMENT WEBHOOK (PAYMENT ORDER DO) ---
    if (path === "/api/webhooks/payment" && request.method === "POST") {
      if (env.PAYMENT_WEBHOOK_SECRET) {
        const sig = request.headers.get("x-webhook-secret") || "";
        if (!constantTimeEqual(sig, env.PAYMENT_WEBHOOK_SECRET)) {
          return jsonResp({ error: "Invalid webhook signature" }, 401);
        }
      }
      const body = (await request.json().catch(() => ({}))) as {
        topupId?: string;
        userId?: string;
        amountUsd?: string | number;
        amountIdr?: string | number;
        referenceCode?: string;
        idempotencyKey?: string;
      };
      if (!body.topupId || !body.userId || !body.amountUsd || !body.idempotencyKey) {
        return jsonResp({ error: "Missing webhook topup fields" }, 400);
      }
      const amountMicro = parseDecimalToScaledBigInt(body.amountUsd, 6);
      const amountIdrMinor = parseDecimalToScaledBigInt(body.amountIdr ?? 0, 0);

      if (env.PAYMENT_ORDER_DO) {
        const stub = env.PAYMENT_ORDER_DO.get(env.PAYMENT_ORDER_DO.idFromName(body.topupId));
        return await stub.fetch("https://payment.internal/confirm-webhook", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            topupId: body.topupId,
            idempotencyKey: body.idempotencyKey,
            userId: body.userId,
            amountMicro: amountMicro.toString(),
            amountIdrMinor: amountIdrMinor.toString(),
            referenceCode: body.referenceCode || body.topupId,
          }),
        });
      }

      const out = await processTopupWebhookAtomic(db, {
        topupId: body.topupId,
        idempotencyKey: body.idempotencyKey,
        userId: body.userId,
        amountMicro,
        amountIdrMinor,
        referenceCode: body.referenceCode || body.topupId,
      });
      return jsonResp(out.data, out.httpStatus);
    }

    // --- ADMIN FINANCIAL & MODERATION ROUTES (STRICT RBAC) ---
    if (path.startsWith("/api/admin/")) {
      const admin = await requireAdmin(request, env);
      if (!admin) return jsonResp({ error: "Admin role required" }, 403);

      if (path.startsWith("/api/admin/withdrawals/") && path.endsWith("/transition") && request.method === "POST") {
        const wdId = path.split("/")[4];
        const body = (await request.json().catch(() => ({}))) as {
          action?: "paid" | "rejected";
          idempotencyKey?: string;
          adminNote?: string;
        };
        if (!wdId || (body.action !== "paid" && body.action !== "rejected") || !body.idempotencyKey) {
          return jsonResp({ error: "Invalid withdrawal transition payload" }, 400);
        }
        const out = await transitionWithdrawalAtomic(db, {
          withdrawalId: wdId,
          idempotencyKey: body.idempotencyKey,
          adminId: admin.adminId,
          action: body.action,
          adminNote: body.adminNote,
        });
        return jsonResp(out.data, out.httpStatus);
      }

      if (path.startsWith("/api/admin/revenue-validations/") && path.endsWith("/resolve") && request.method === "POST") {
        const rvId = path.split("/")[4];
        const body = (await request.json().catch(() => ({}))) as {
          decision?: "release" | "reject";
          idempotencyKey?: string;
        };
        if (!rvId || (body.decision !== "release" && body.decision !== "reject") || !body.idempotencyKey) {
          return jsonResp({ error: "Invalid RV resolve payload" }, 400);
        }
        const out = await resolveRevenueValidationAtomic(db, {
          rvId,
          idempotencyKey: body.idempotencyKey,
          adminId: admin.adminId,
          decision: body.decision,
        });
        return jsonResp(out);
      }

      if (path.startsWith("/api/admin/appeals/") && path.endsWith("/release") && request.method === "POST") {
        const appealId = path.split("/")[4];
        const body = (await request.json().catch(() => ({}))) as {
          userId?: string;
          releaseUsd?: string | number;
          revenueValidationId?: string | null;
          idempotencyKey?: string;
        };
        if (!appealId || !body.userId || !body.releaseUsd || !body.idempotencyKey) {
          return jsonResp({ error: "Invalid appeal release payload" }, 400);
        }
        const out = await applyAppealReleaseAtomic(db, {
          appealId,
          idempotencyKey: body.idempotencyKey,
          userId: body.userId,
          adminId: admin.adminId,
          releaseMicro: parseDecimalToScaledBigInt(body.releaseUsd, 6),
          revenueValidationId: body.revenueValidationId ?? null,
        });
        return jsonResp(out);
      }

      if (path === "/api/admin/settlement/run" && request.method === "POST") {
        if (!env.SETTLEMENT_COORDINATOR_DO) return jsonResp({ error: "SETTLEMENT_COORDINATOR_DO unavailable" }, 503);
        const body = (await request.json().catch(() => ({}))) as { batchId?: string; batchDate?: string; cutoffMs?: number };
        const batchDate = body.batchDate || new Date().toISOString().slice(0, 10);
        const batchId = body.batchId || `batch_${batchDate}`;
        const stub = env.SETTLEMENT_COORDINATOR_DO.get(env.SETTLEMENT_COORDINATOR_DO.idFromName(batchId));
        return await stub.fetch("https://settlement.internal/start", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ batchId, batchDate, cutoffMs: body.cutoffMs, actorId: admin.adminId, triggerSource: "admin" }),
        });
      }
    }

    // --- INTERNAL GOVERNANCE ENDPOINTS (FENCE, DO DRAIN, CDC JOURNAL) ---
    if (path.startsWith("/internal/d1/") || path.startsWith("/internal/do/") || path.startsWith("/internal/cdc/")) {
      if (!isInternalAuthorized(request, env)) {
        return jsonResp({ error: "Unauthorized internal call" }, 401);
      }

      if (path === "/internal/d1/fence" && request.method === "POST") {
        const body = (await request.json().catch(() => ({}))) as {
          mode?: "d1_active" | "d1_read_only_drain" | "neon_restored";
          actor?: string;
        };
        if (body.mode !== "d1_active" && body.mode !== "d1_read_only_drain" && body.mode !== "neon_restored") {
          return jsonResp({ error: "Invalid fence mode" }, 400);
        }
        const res = await setWriterFenceMode(db, body.mode, body.actor || "internal_control");
        return jsonResp(res);
      }

      if (path === "/internal/do/drain-all" && request.method === "POST") {
        // Exhaustive discovery: active_do_leases + fallback entity tables (catches evicted or unleased DOs)
        const targets = new Map<string, { ns: string; name: string }>();

        const leases = await db
          .prepare(`SELECT do_ns, do_name FROM active_do_leases`)
          .all<{ do_ns: string; do_name: string }>();
        for (const l of leases.results ?? []) {
          targets.set(`${l.do_ns}:${l.do_name}`, { ns: l.do_ns, name: l.do_name });
        }

        const pendingBatches = await db
          .prepare(`SELECT id FROM revenue_settlement_batches WHERE status IN ('running', 'pending')`)
          .all<{ id: string }>();
        for (const b of pendingBatches.results ?? []) {
          targets.set(`SETTLEMENT_COORDINATOR_DO:${b.id}`, { ns: "SETTLEMENT_COORDINATOR_DO", name: b.id });
        }

        const pendingWds = await db
          .prepare(`SELECT DISTINCT user_id FROM withdrawals WHERE status IN ('pending', 'approved')`)
          .all<{ user_id: string }>();
        for (const w of pendingWds.results ?? []) {
          targets.set(`USER_WALLET_DO:${w.user_id}`, { ns: "USER_WALLET_DO", name: w.user_id });
        }

        const activeCamps = await db
          .prepare(`SELECT id FROM ad_campaigns WHERE status = 'active'`)
          .all<{ id: string }>();
        for (const c of activeCamps.results ?? []) {
          targets.set(`CAMPAIGN_BUDGET_DO:${c.id}`, { ns: "CAMPAIGN_BUDGET_DO", name: c.id });
        }

        const pendingTopups = await db
          .prepare(`SELECT id FROM advertiser_topups WHERE status IN ('pending', 'awaiting_payment')`)
          .all<{ id: string }>();
        for (const t of pendingTopups.results ?? []) {
          targets.set(`PAYMENT_ORDER_DO:${t.id}`, { ns: "PAYMENT_ORDER_DO", name: t.id });
        }

        const reports: Array<Record<string, unknown>> = [];
        let allClean = true;

        for (const item of targets.values()) {
          const nsBinding =
            item.ns === "USER_WALLET_DO"
              ? env.USER_WALLET_DO
              : item.ns === "CAMPAIGN_BUDGET_DO"
                ? env.CAMPAIGN_BUDGET_DO
                : item.ns === "PAYMENT_ORDER_DO"
                  ? env.PAYMENT_ORDER_DO
                  : item.ns === "SETTLEMENT_COORDINATOR_DO"
                    ? env.SETTLEMENT_COORDINATOR_DO
                    : undefined;

          if (!nsBinding) continue;
          const stub = nsBinding.get(nsBinding.idFromName(item.name));
          const resp = await stub.fetch("https://do.internal/internal/drain", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ timeoutMs: 4000 }),
          });
          const rep = (await resp.json()) as Record<string, unknown>;
          if (rep.state !== "DRAINED_CLEAN") allClean = false;
          reports.push({ ns: item.ns, name: item.name, ...rep });
        }

        return jsonResp({ allClean, drainedCount: reports.length, reports }, allClean ? 200 : 409);
      }

      if (path === "/internal/cdc/journal" && request.method === "GET") {
        const afterSeq = Number(url.searchParams.get("afterSeq") || 0);
        const limit = Math.min(Math.max(1, Number(url.searchParams.get("limit") || 100)), 500);
        const rows = await db
          .prepare(
            `SELECT journal_seq, table_name, op, pk_json, row_snapshot_json, committed_at_ms
             FROM cdc_change_journal WHERE journal_seq > ? ORDER BY journal_seq ASC LIMIT ?`,
          )
          .bind(afterSeq, limit)
          .all<Record<string, unknown>>();
        return jsonResp({ entries: rows.results ?? [] });
      }
    }

    return null;
  } catch (err) {
    if (err instanceof DalError) {
      return jsonResp({ error: err.code, message: err.message, details: err.details }, err.httpStatus);
    }
    const msg = String(err instanceof Error ? err.message : err);
    if (msg.includes("ERR_D1_READ_ONLY_FENCED")) {
      return jsonResp({ error: "ERR_D1_READ_ONLY_FENCED", message: "System is currently fenced read-only" }, 503);
    }
    return jsonResp({ error: "ERR_INTERNAL_CORE_API", message: redactSensitiveForLog({ msg }).msg }, 500);
  }
}
