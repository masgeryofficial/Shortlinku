// Workers-Native Ad Serving Engine, Billing Invariants, and SDK Script Payloads
// Preserves exact business invariants:
// - Publisher revenue share 70% default, up to 92% cap (premium boost +5%)
// - Minimum CPM/vCPM bid floor: $1.43 (1,430,000 micro-USD) -> pauses/non-billable below floor
// - Promo credit spent BEFORE cash advertiserBalance; exhaustion pauses campaign ('insufficient_advertiser_balance')
// - Website monetization approval gate enforcement

import type { D1DatabaseLike } from "../money";
import { toD1SafeNumber, parseDecimalToScaledBigInt } from "../money";
import type { RouteContext, WorkerEnv } from "../router";
import {
  getLiveSettings,
  microToUsd,
  rowToCampaignDto,
  rowToAdUnitDto,
  broadcastRealtime,
  insertNotification,
  kvGet,
  kvSet,
} from "../dal/d1Entities";
import { signHmacToken, verifyHmacToken, idGen } from "../security/guard";
import { evaluateTrafficRiskD1, persistAntiFraudEvaluationD1 } from "./antiFraudEngine";

export const MIN_CPM_BID_FLOOR_USD = 1.43;

export interface AdTokenPayload {
  typ: "imp" | "clk" | "gate_session";
  unitId?: string;
  campaignId?: string;
  ipHash?: string;
  dom?: string;
  sid?: string;
  code?: string;
  jti?: string;
  iat?: number;
  exp: number;
}

export function getAdSigningSecret(env: WorkerEnv): string {
  return String(
    env.ADMIN_SESSION_SECRET || env.USER_SESSION_SECRET || env.REALTIME_INTERNAL_SECRET || "shortlinku-ad-exchange-key",
  );
}

export async function signAdToken(payload: AdTokenPayload, env: WorkerEnv): Promise<string> {
  return signHmacToken(payload as unknown as Record<string, unknown>, getAdSigningSecret(env));
}

export async function verifyAdToken(token: string, env: WorkerEnv): Promise<AdTokenPayload | null> {
  const parsed = await verifyHmacToken<AdTokenPayload>(token, getAdSigningSecret(env));
  if (!parsed || !parsed.exp || Number(parsed.exp) <= Date.now()) return null;
  return parsed;
}

export function normalizeHostname(raw: string): string {
  try {
    const cleaned = String(raw || "").trim().toLowerCase();
    if (!cleaned) return "";
    if (/^https?:\/\//i.test(cleaned)) {
      return new URL(cleaned).hostname.toLowerCase().replace(/^www\./, "");
    }
    return cleaned.split("/")[0].split(":")[0].replace(/^www\./, "");
  } catch {
    return "";
  }
}

export async function selectMatchingCampaign(
  db: D1DatabaseLike,
  opts: {
    country: string;
    device: string;
    adFormat?: string;
    adSize?: string;
    blockedCampaignIds?: Set<string>;
    requireVideo?: boolean;
  },
): Promise<{
  campaign: Record<string, unknown> | null;
  advertiser: Record<string, unknown> | null;
  reason?: string;
}> {
  const res = await db
    .prepare(
      `SELECT c.*, u.advertiser_balance_micro, u.promo_credit_balance_micro, u.status AS adv_status, u.account_status AS adv_acc_status, u.username AS adv_username, u.full_name AS adv_fullname, u.country AS adv_country, u.identity_verified AS adv_verified
       FROM ad_campaigns c
       JOIN users u ON u.uid = c.advertiser_id
       WHERE c.status = 'active'
         AND u.account_status = 'active'
         AND (u.advertiser_balance_micro + u.promo_credit_balance_micro) > 0
       ORDER BY c.bid_rate_micro DESC, c.priority_weight DESC`,
    )
    .all<Record<string, unknown>>()
    .catch(() => ({ results: [] }));

  const candidates = res.results ?? [];
  const today = new Date().toISOString().slice(0, 10);

  for (const r of candidates) {
    const cmp = rowToCampaignDto(r);
    const id = String(cmp.id);
    if (opts.blockedCampaignIds?.has(id)) continue;

    // Schedule check
    if (cmp.startDate && String(cmp.startDate) > today) continue;
    if (cmp.endDate && String(cmp.endDate) < today) continue;

    // Budget exhaustion check
    const totalBudget = Number(cmp.totalBudget || 0);
    const spentBudget = Number(cmp.spentBudget || 0);
    if (totalBudget > 0 && spentBudget >= totalBudget) continue;

    // Bid floor check on CPM/vCPM
    const model = String(cmp.pricingModel || "cpm").toLowerCase();
    const bidRate = Number(cmp.bidRate || 0);
    if ((model === "cpm" || model === "vcpm") && bidRate + 1e-9 < MIN_CPM_BID_FLOOR_USD) {
      continue;
    }

    // Video inventory check
    if (opts.requireVideo) {
      const vUrl = String(cmp.videoUrl || "").trim();
      if (!vUrl || cmp.adType !== "video") continue;
    }

    // Geo targeting check
    if (cmp.geoTargetingMode === "include" && Array.isArray(cmp.geoTargetCountries) && cmp.geoTargetCountries.length > 0) {
      const countries = cmp.geoTargetCountries.map((c: unknown) => String(c).toUpperCase());
      if (!countries.includes(opts.country.toUpperCase()) && !countries.includes("ALL")) continue;
    }

    return { campaign: cmp, advertiser: r };
  }

  return {
    campaign: null,
    advertiser: null,
    reason: opts.requireVideo ? "no_video_inventory" : "no_matching_campaign",
  };
}

export async function settleAdUnitEventD1(
  ctx: RouteContext,
  params: {
    eventType: "impression" | "click";
    tokenStr: string;
    viewMs?: number;
    clickDelayMs?: number;
    viewportVisible?: boolean;
    visibilityState?: string;
    webdriverDetected?: boolean;
    headlessHints?: boolean;
  },
): Promise<Record<string, unknown>> {
  const db = ctx.env.DB_CORE;
  if (!db) return { ok: false, reason: "database_unavailable" };

  const parsedToken = await verifyAdToken(params.tokenStr, ctx.env);
  const expectedTyp = params.eventType === "impression" ? "imp" : "clk";
  const tokenValid = Boolean(parsedToken && parsedToken.typ === expectedTyp);

  const unitId = String(parsedToken?.unitId || "");
  const campaignId = String(parsedToken?.campaignId || "");

  const unitRow = unitId
    ? await db.prepare(`SELECT * FROM ad_units WHERE id = ? LIMIT 1`).bind(unitId).first<Record<string, unknown>>()
    : null;
  const cmpRow = campaignId
    ? await db.prepare(`SELECT * FROM ad_campaigns WHERE id = ? LIMIT 1`).bind(campaignId).first<Record<string, unknown>>()
    : null;

  const evalResult = await evaluateTrafficRiskD1(
    {
      request: ctx.request,
      eventScope: params.eventType === "impression" ? "ad_impression" : "ad_click",
      trafficSource: "ad_unit",
      publisherId: unitRow ? String(unitRow.user_id) : "",
      websiteId: unitRow ? String(unitRow.website_id) : "",
      adUnitId: unitId,
      campaignId,
      advertiserId: cmpRow ? String(cmpRow.advertiser_id) : "",
      country: ctx.request.headers.get("cf-ipcountry") || "ID",
      viewMs: params.viewMs,
      clickDelayMs: params.clickDelayMs,
      viewportVisible: params.viewportVisible,
      visibilityState: params.visibilityState,
      webdriverDetected: params.webdriverDetected,
      headlessHints: params.headlessHints,
      signatureValid: tokenValid,
      tokenMissing: !params.tokenStr,
    },
    db,
  );

  if (!tokenValid) {
    await persistAntiFraudEvaluationD1({ evalResult, input: { eventScope: params.eventType === "impression" ? "ad_impression" : "ad_click", trafficSource: "ad_unit", publisherId: unitRow ? String(unitRow.user_id) : "", adUnitId: unitId, campaignId }, db, env: ctx.env, ctx: ctx.ctx });
    return { ok: false, valid: false, reason: "invalid_or_expired_token", riskScore: evalResult.riskScore };
  }

  if (params.eventType === "impression" && params.viewMs !== undefined && Number(params.viewMs) < 950) {
    await persistAntiFraudEvaluationD1({ evalResult, input: { eventScope: "ad_impression", trafficSource: "ad_unit", publisherId: unitRow ? String(unitRow.user_id) : "", adUnitId: unitId, campaignId }, db, env: ctx.env, ctx: ctx.ctx });
    return { ok: false, valid: false, reason: "insufficient_viewability_dwell", riskScore: evalResult.riskScore };
  }

  const idempKey = `adunit:${expectedTyp}:${parsedToken?.jti || evalResult.nonce}`;
  const seen = await kvGet<number>(db, `seen:${idempKey}`, 0);
  if (seen > 0) {
    return { ok: true, valid: false, deduplicated: true, reason: "duplicate_event_ignored" };
  }
  await kvSet(db, `seen:${idempKey}`, Date.now());

  if (!unitRow || !cmpRow) {
    return { ok: false, valid: false, reason: "missing_unit_or_campaign" };
  }

  const unit = rowToAdUnitDto(unitRow);
  const campaign = rowToCampaignDto(cmpRow);
  if (campaign.status !== "active") {
    return { ok: false, valid: false, reason: "campaign_not_active" };
  }

  const settings = await getLiveSettings(db);
  const pubUid = String(unit.userId);
  const advUid = String(campaign.advertiserId);
  const pubRow = await db.prepare(`SELECT * FROM users WHERE uid = ? LIMIT 1`).bind(pubUid).first<Record<string, unknown>>();
  const advRow = await db.prepare(`SELECT * FROM users WHERE uid = ? LIMIT 1`).bind(advUid).first<Record<string, unknown>>();

  const baseRevShare = Number(settings.publisherRevenueSharePct || 70);
  const pubPremiumExp = Number(pubRow?.premium_expires_at_ms || 0);
  const revSharePct = Math.min(92, baseRevShare + (pubPremiumExp > Date.now() ? 5 : 0));

  const isEventValid = evalResult.isValid || evalResult.escrowHold;
  const bidRate = Number(campaign.bidRate || 1.0);
  const model = String(campaign.pricingModel || "cpm").toLowerCase();

  let potentialAdvCost = 0;
  if (params.eventType === "impression" && (model === "cpm" || model === "vcpm")) {
    potentialAdvCost = Number((bidRate / 1000).toFixed(6));
  } else if (params.eventType === "click" && (model === "cpc" || model === "cpa" || model === "fixed")) {
    potentialAdvCost = Number(bidRate.toFixed(6));
  }

  const belowFloor =
    params.eventType === "impression" &&
    (model === "cpm" || model === "vcpm") &&
    bidRate + 1e-9 < MIN_CPM_BID_FLOOR_USD;

  if (belowFloor) {
    await db
      .prepare(`UPDATE ad_campaigns SET status = 'paused', updated_at_ms = ? WHERE id = ?`)
      .bind(Date.now(), String(campaign.id))
      .all()
      .catch(() => {});
    return { ok: false, valid: false, reason: "impression_bid_below_minimum" };
  }

  const advCostUsd = isEventValid ? potentialAdvCost : 0;
  const pubShareUsd = isEventValid ? Number((advCostUsd * (revSharePct / 100)).toFixed(6)) : 0;
  const platformFeeUsd = isEventValid ? Number(Math.max(0, advCostUsd - pubShareUsd).toFixed(6)) : 0;

  const advCostMicro = toD1SafeNumber(parseDecimalToScaledBigInt(advCostUsd.toFixed(6), 6));
  const pubShareMicro = toD1SafeNumber(parseDecimalToScaledBigInt(pubShareUsd.toFixed(6), 6));
  const feeMicro = toD1SafeNumber(parseDecimalToScaledBigInt(platformFeeUsd.toFixed(6), 6));
  const nowMs = Date.now();

  if (!isEventValid) {
    await db.batch([
      db
        .prepare(
          params.eventType === "impression"
            ? `UPDATE ad_units SET impressions = impressions + 1, invalid_impressions = invalid_impressions + 1, updated_at_ms = ? WHERE id = ?`
            : `UPDATE ad_units SET clicks = clicks + 1, invalid_clicks = invalid_clicks + 1, updated_at_ms = ? WHERE id = ?`,
        )
        .bind(nowMs, String(unit.id)),
      db
        .prepare(
          params.eventType === "impression"
            ? `UPDATE ad_campaigns SET invalid_impressions = invalid_impressions + 1, updated_at_ms = ? WHERE id = ?`
            : `UPDATE ad_campaigns SET invalid_clicks = invalid_clicks + 1, updated_at_ms = ? WHERE id = ?`,
        )
        .bind(nowMs, String(campaign.id)),
    ]);
    await persistAntiFraudEvaluationD1({ evalResult, input: { eventScope: params.eventType === "impression" ? "ad_impression" : "ad_click", trafficSource: "ad_unit", publisherId: pubUid, adUnitId: String(unit.id), campaignId: String(campaign.id), advertiserId: advUid }, db, env: ctx.env, ctx: ctx.ctx });
    return { ok: true, valid: false, reason: evalResult.primaryReason, riskScore: evalResult.riskScore };
  }

  // Check budget & advertiser funds
  const advAvailMicro = Number(advRow?.advertiser_balance_micro || 0) + Number(advRow?.promo_credit_balance_micro || 0);
  if (advCostMicro > 0 && advAvailMicro < advCostMicro) {
    await db
      .prepare(`UPDATE ad_campaigns SET status = 'paused', rejection_reason = 'insufficient_advertiser_balance', updated_at_ms = ? WHERE id = ?`)
      .bind(nowMs, String(campaign.id))
      .all()
      .catch(() => {});
    await insertNotification(db, {
      userId: advUid,
      type: "warning",
      title: "Kampanye Dijeda — Saldo Habis",
      message: `Kampanye "${campaign.name}" dijeda otomatis karena saldo pengiklan tidak mencukupi.`,
      roleContext: "advertiser",
      category: "billing",
    });
    return { ok: false, valid: false, reason: "insufficient_advertiser_balance" };
  }

  const totalBudgetMicro = Number(cmpRow.total_budget_micro || 0);
  const spentBudgetMicro = Number(cmpRow.spent_budget_micro || 0);
  if (totalBudgetMicro > 0 && spentBudgetMicro + advCostMicro > totalBudgetMicro) {
    await db
      .prepare(`UPDATE ad_campaigns SET status = 'completed', updated_at_ms = ? WHERE id = ?`)
      .bind(nowMs, String(campaign.id))
      .all()
      .catch(() => {});
    return { ok: false, valid: false, reason: "total_budget_exhausted" };
  }

  const rvId = idGen("rv", 6);
  const stmts = [
    db
      .prepare(
        params.eventType === "impression"
          ? `UPDATE ad_units SET impressions = impressions + 1, valid_impressions = valid_impressions + 1, viewable_impressions = viewable_impressions + 1, earnings_micro = earnings_micro + ?, updated_at_ms = ? WHERE id = ?`
          : `UPDATE ad_units SET clicks = clicks + 1, valid_clicks = valid_clicks + 1, earnings_micro = earnings_micro + ?, updated_at_ms = ? WHERE id = ?`,
      )
      .bind(evalResult.escrowHold ? 0 : pubShareMicro, nowMs, String(unit.id)),
    db
      .prepare(
        params.eventType === "impression"
          ? `UPDATE ad_campaigns SET impressions = impressions + 1, spent_budget_micro = spent_budget_micro + ?, updated_at_ms = ? WHERE id = ?`
          : `UPDATE ad_campaigns SET valid_clicks = valid_clicks + 1, spent_budget_micro = spent_budget_micro + ?, updated_at_ms = ? WHERE id = ?`,
      )
      .bind(evalResult.escrowHold ? 0 : advCostMicro, nowMs, String(campaign.id)),
  ];

  if (evalResult.escrowHold) {
    stmts.push(
      db
        .prepare(`UPDATE users SET escrow_balance_micro = escrow_balance_micro + ?, updated_at_ms = ? WHERE uid = ?`)
        .bind(pubShareMicro, nowMs, pubUid),
      db
        .prepare(
          `INSERT INTO revenue_validations
           (id, validation_id, idempotency_key, publisher_id, advertiser_id, campaign_id, ad_unit_id, link_id, source_type, gross_advertiser_micro, publisher_amount_micro, platform_fee_micro, risk_score, status, reason, created_at_ms, updated_at_ms, version)
           VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, 'pending', ?, ?, ?, 1)`,
        )
        .bind(
          rvId,
          evalResult.validationId,
          `rv_${idempKey}`,
          pubUid,
          advUid,
          String(campaign.id),
          String(unit.id),
          params.eventType === "impression" ? "ad_impression" : "ad_click",
          advCostMicro,
          pubShareMicro,
          feeMicro,
          evalResult.riskScore,
          evalResult.primaryReason,
          nowMs,
          nowMs,
        ),
    );
  } else {
    // Immediate credit to publisher + deduct promoCredit first, then cash advertiserBalance
    if (advCostMicro > 0) {
      stmts.push(
        db
          .prepare(
            `UPDATE users
             SET promo_credit_balance_micro = CASE
                   WHEN promo_credit_balance_micro >= ? THEN promo_credit_balance_micro - ?
                   ELSE 0
                 END,
                 advertiser_balance_micro = CASE
                   WHEN promo_credit_balance_micro >= ? THEN advertiser_balance_micro
                   ELSE MAX(0, advertiser_balance_micro - (? - promo_credit_balance_micro))
                 END,
                 updated_at_ms = ?
             WHERE uid = ?`,
          )
          .bind(advCostMicro, advCostMicro, advCostMicro, advCostMicro, nowMs, advUid),
      );
    }
    if (pubShareMicro > 0) {
      stmts.push(
        db
          .prepare(
            `UPDATE users
             SET available_balance_micro = available_balance_micro + ?,
                 total_earnings_micro = total_earnings_micro + ?,
                 updated_at_ms = ?
             WHERE uid = ?`,
          )
          .bind(pubShareMicro, pubShareMicro, nowMs, pubUid),
        db
          .prepare(
            `INSERT INTO wallet_ledger
             (id, user_id, role_context, type, amount_micro, platform_fee_micro, balance_after_micro, reference_id, description, status, extra_data, created_at_ms, idempotency_key)
             VALUES (?, ?, 'publisher', 'publisher_earning', ?, ?, COALESCE((SELECT available_balance_micro FROM users WHERE uid = ?), 0), ?, ?, 'completed', '{}', ?, ?)`,
          )
          .bind(
            idGen("led", 5),
            pubUid,
            pubShareMicro,
            feeMicro,
            pubUid,
            String(unit.id),
            `Pendapatan iklan (${params.eventType}) unit "${unit.name}"`,
            nowMs,
            idempKey,
          ),
      );
    }
  }

  await db.batch(stmts);
  await persistAntiFraudEvaluationD1({ evalResult, input: { eventScope: params.eventType === "impression" ? "ad_impression" : "ad_click", trafficSource: "ad_unit", publisherId: pubUid, adUnitId: String(unit.id), campaignId: String(campaign.id), advertiserId: advUid }, db, env: ctx.env, ctx: ctx.ctx, publisherShareUsd: pubShareUsd });

  if (ctx.env.DB_ANALYTICS) {
    const tbl = params.eventType === "impression" ? "ad_impressions" : "ad_clicks";
    await ctx.env.DB_ANALYTICS
      .prepare(
        tbl === "ad_impressions"
          ? `INSERT OR IGNORE INTO ad_impressions (id, idempotency_key, source_type, unit_id, website_id, publisher_id, campaign_id, advertiser_id, session_id, ip_hash, country, device, view_ms, is_valid, pricing_model, advertiser_cost_micro, pub_share_micro, platform_profit_micro, created_at_ms, validation_status, risk_score)
             VALUES (?, ?, 'ad_unit', ?, ?, ?, ?, ?, ?, ?, ?, 'desktop', ?, 1, ?, ?, ?, ?, ?, ?, ?)`
          : `INSERT OR IGNORE INTO ad_clicks (id, idempotency_key, source_type, unit_id, website_id, publisher_id, campaign_id, advertiser_id, session_id, ip_hash, country, device, is_valid, pricing_model, advertiser_cost_micro, pub_share_micro, platform_profit_micro, created_at_ms, validation_status, risk_score)
             VALUES (?, ?, 'ad_unit', ?, ?, ?, ?, ?, ?, ?, ?, 'desktop', 1, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        ...(tbl === "ad_impressions"
          ? [
              idGen("imp", 5),
              idempKey,
              String(unit.id),
              String(unit.websiteId || ""),
              pubUid,
              String(campaign.id),
              advUid,
              evalResult.sessionId,
              evalResult.ipHash,
              ctx.request.headers.get("cf-ipcountry") || "ID",
              Number(params.viewMs || 1000),
              model,
              advCostMicro,
              pubShareMicro,
              feeMicro,
              nowMs,
              evalResult.validationStatus,
              evalResult.riskScore,
            ]
          : [
              idGen("clk", 5),
              idempKey,
              String(unit.id),
              String(unit.websiteId || ""),
              pubUid,
              String(campaign.id),
              advUid,
              evalResult.sessionId,
              evalResult.ipHash,
              ctx.request.headers.get("cf-ipcountry") || "ID",
              model,
              advCostMicro,
              pubShareMicro,
              feeMicro,
              nowMs,
              evalResult.validationStatus,
              evalResult.riskScore,
            ]),
      )
      .all()
      .catch(() => {});
  }

  broadcastRealtime(ctx.env, ctx.ctx, `user:${pubUid}`, "wallet:updated", {
    source: "ad_unit",
    unitId: unit.id,
    earnedUsd: pubShareUsd,
  });

  return {
    ok: true,
    valid: true,
    escrowHold: evalResult.escrowHold,
    advertiserCostUsd: advCostUsd,
    publisherShareUsd: pubShareUsd,
    platformFeeUsd,
    revSharePct,
    destinationUrl: campaign.destinationUrl,
  };
}

export function buildAdNetworkSdkScript(origin: string): string {
  const safeOrigin = JSON.stringify(origin);
  return `(function(w,d){
  if (w.__shortlinkuSdkLoaded) return;
  w.__shortlinkuSdkLoaded = true;
  var ORIGIN = ${safeOrigin};
  function initSlots(){
    var els = d.querySelectorAll('[data-shortlinku-unit]');
    els.forEach(function(el){
      if (el.dataset.slInit) return;
      el.dataset.slInit = '1';
      var unitId = el.getAttribute('data-shortlinku-unit');
      var preview = el.getAttribute('data-preview') === '1' ? '&preview=1' : '';
      fetch(ORIGIN + '/api/ad-unit/serve/' + encodeURIComponent(unitId) + '?ref=' + encodeURIComponent(w.location.href) + preview)
        .then(function(r){ return r.json(); })
        .then(function(res){
          if (!res || !res.filled || !res.ad) return;
          var a = d.createElement('a');
          a.href = res.ad.clickUrl || res.ad.destinationUrl || '#';
          a.target = '_blank';
          a.rel = 'noopener noreferrer sponsored';
          a.style.cssText = 'display:block;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-decoration:none;color:inherit;background:#fff;';
          a.innerHTML = '<div style="font-size:11px;color:#64748b;margin-bottom:4px;">Ads by Shortlinku</div><div style="font-weight:700;font-size:14px;">' + String(res.ad.title||'').replace(/</g,'&lt;') + '</div><div style="font-size:12px;color:#475569;margin-top:4px;">' + String(res.ad.description||'').replace(/</g,'&lt;') + '</div>';
          el.innerHTML = '';
          el.appendChild(a);
          if (res.impressionToken && res.impressionToken !== 'test_mode_no_charge') {
            setTimeout(function(){
              fetch(ORIGIN + '/api/ad-unit/impression', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ impressionToken: res.impressionToken, viewMs: 1200, viewportVisible: true }) }).catch(function(){});
            }, 1200);
          }
        }).catch(function(){});
    });
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', initSlots);
  else initSlots();
  w.ShortlinkuAds = { refresh: initSlots };
})(window, document);`;
}

export function buildShortlinkuClientSdkScript(origin: string): string {
  const safeOrigin = JSON.stringify(origin);
  return `(function(w){
  var ORIGIN = ${safeOrigin};
  w.Shortlinku = {
    version: '2.0.0-cf',
    shorten: function(url, apiKey){
      return fetch(ORIGIN + '/api/v1/shorten', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey || '' },
        body: JSON.stringify({ url: url })
      }).then(function(r){ return r.json(); });
    }
  };
})(window);`;
}
