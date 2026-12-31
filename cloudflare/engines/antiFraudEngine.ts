// Workers-Native Anti-Fraud Engine (Zero node:crypto, Zero Express types)
// Preserves rule weights, bot/headless/click-velocity/impression-viewability heuristics,
// D1 persistence (traffic_validations, click_validations, impression_validations,
// traffic_risk_assessments, fraud_events, publisher_traffic_quality, campaign_traffic_quality),
// and re-exports pure scoring & reconciliation helpers from server/appealScoreEngine.ts.

export {
  buildScoreRecoveryHistoryFallback,
  computeUnifiedHeldFunds,
  computeUnifiedTrafficScores,
  findMatchingAppealsForAlert,
  getAlertBasePenaltyWeight,
  getAlertRemainingPenaltyWeight,
  isAlertFullyApprovedByLegacyAppeal,
  matchRevenueSourceTypes,
  reconcileAlertReadView,
  resolveMonetizationSource,
  roundUsd6,
  type MonetizationSource,
  type UnifiedTrafficScoreSummary,
} from "../../server/appealScoreEngine";

import type { D1DatabaseLike } from "../money";
import { toD1SafeNumber, parseDecimalToScaledBigInt } from "../money";
import type { WorkerEnv } from "../router";
import { sha256Hex, idGen } from "../security/guard";
import { broadcastRealtime, insertNotification } from "../dal/d1Entities";

export type RiskCategory = "valid" | "suspicious" | "high_risk";
export type ValidationStatus =
  | "pending_validation"
  | "validated"
  | "rejected"
  | "under_review"
  | "reversed";
export type FraudDecision = "allow" | "escrow_hold" | "fallback_non_billable" | "reject";
export type FraudSensitivity = "low" | "balanced" | "strict";

export interface FraudRuleConfig {
  id: string;
  ruleKey: string;
  name: string;
  category: string;
  description: string;
  enabled: boolean;
  weight: number;
  threshold: number;
  rateLimitWindowSec: number;
  rateLimitMax: number;
  sensitivity: FraudSensitivity;
  priority: number;
  actionOnMatch: "score" | "hold" | "fallback" | "reject";
  updatedBy?: string;
  updatedAt: string;
}

export interface MatchedSignalDetail {
  ruleKey: string;
  ruleName: string;
  category: string;
  weightApplied: number;
  severity: "low" | "medium" | "high" | "critical";
  reason: string;
  evidence?: Record<string, unknown>;
}

export interface TrafficEvaluationInput {
  request?: Request;
  eventScope:
    | "ad_serve"
    | "ad_impression"
    | "ad_click"
    | "ad_event"
    | "short_link"
    | "direct_link"
    | "gate_event";
  trafficSource: "ad_unit" | "short_link" | "direct_link" | "monetized_gate";
  publisherId?: string;
  websiteId?: string;
  adUnitId?: string;
  campaignId?: string;
  advertiserId?: string;
  linkId?: string;
  adFormat?: string;
  country?: string;
  device?: string;
  ip?: string;
  ipHash?: string;
  userAgent?: string;
  referrer?: string;
  pageUrl?: string;
  siteOrigin?: string;
  registeredDomain?: string;
  sessionId?: string;
  nonce?: string;
  idempotencyKey?: string;
  timestampMs?: number;
  signatureValid?: boolean;
  tokenMissing?: boolean;
  viewMs?: number;
  clickDelayMs?: number;
  viewportVisible?: boolean;
  visibilityState?: string;
  webdriverDetected?: boolean;
  headlessHints?: boolean;
  jsChallengeOk?: boolean;
  cookiesEnabled?: boolean;
  screenWidth?: number;
  screenHeight?: number;
  vpnOrProxyHint?: boolean;
  datacenterHint?: boolean;
  extraFlags?: Record<string, unknown>;
}

export interface TrafficEvaluationResult {
  validationId: string;
  assessmentId: string;
  nonce: string;
  idempotencyKey: string;
  ipHash: string;
  sessionId: string;
  riskScore: number;
  riskCategory: RiskCategory;
  validationStatus: ValidationStatus;
  decision: FraudDecision;
  isValid: boolean;
  isSuspicious: boolean;
  isHighRisk: boolean;
  isBot: boolean;
  shouldServeFallback: boolean;
  escrowHold: boolean;
  throttledUnit: boolean;
  replayBlocked: boolean;
  signatureValid: boolean;
  primaryReason: string;
  detectionReasons: string[];
  matchedSignals: MatchedSignalDetail[];
  vpnOrProxyFlag: boolean;
  datacenterFlag: boolean;
  headlessFlag: boolean;
  corroboratedSignals: number;
  expiresAt: string;
  createdAt: string;
}

export const DEFAULT_FRAUD_RULES: Array<Omit<FraudRuleConfig, "updatedAt">> = [
  {
    id: "fr_automated_bot_traffic",
    ruleKey: "automated_bot_traffic",
    name: "Automated Bot & Crawler Detection",
    category: "bot_detection",
    description: "Mendeteksi User-Agent crawler, scraper, CLI HTTP client, atau UA kosong.",
    enabled: true,
    weight: 60,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 20,
    sensitivity: "balanced",
    priority: 10,
    actionOnMatch: "fallback",
  },
  {
    id: "fr_headless_browser",
    ruleKey: "headless_browser",
    name: "Headless Browser & Automation Framework",
    category: "bot_detection",
    description: "Mendeteksi navigator.webdriver, Playwright, Puppeteer, Selenium, atau viewport 0x0.",
    enabled: true,
    weight: 55,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 20,
    sensitivity: "balanced",
    priority: 20,
    actionOnMatch: "fallback",
  },
  {
    id: "fr_automated_clicking",
    ruleKey: "automated_clicking",
    name: "Automated / Sub-Human Click Velocity",
    category: "click_fraud",
    description: "Mendeteksi klik terlalu cepat (<180ms setelah render).",
    enabled: true,
    weight: 55,
    threshold: 180,
    rateLimitWindowSec: 60,
    rateLimitMax: 10,
    sensitivity: "balanced",
    priority: 30,
    actionOnMatch: "reject",
  },
  {
    id: "fr_fake_impressions",
    ruleKey: "fake_impressions",
    name: "Fake & Non-Viewable Impressions",
    category: "impression_fraud",
    description: "Mendeteksi tayangan dengan dwell viewability <950ms atau tab hidden.",
    enabled: true,
    weight: 50,
    threshold: 950,
    rateLimitWindowSec: 60,
    rateLimitMax: 30,
    sensitivity: "balanced",
    priority: 40,
    actionOnMatch: "reject",
  },
  {
    id: "fr_click_injection",
    ruleKey: "click_injection",
    name: "Click Injection & Token Forgery",
    category: "click_fraud",
    description: "Mendeteksi percobaan klik tanpa token sesi sah atau token kadaluarsa.",
    enabled: true,
    weight: 65,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 10,
    sensitivity: "strict",
    priority: 50,
    actionOnMatch: "reject",
  },
  {
    id: "fr_repeated_artificial_visits",
    ruleKey: "repeated_artificial_visits",
    name: "Repeated Artificial Visits",
    category: "behavioral",
    description: "Mendeteksi pengulangan kunjungan artifisial pada unit/link yang sama.",
    enabled: true,
    weight: 42,
    threshold: 4,
    rateLimitWindowSec: 300,
    rateLimitMax: 4,
    sensitivity: "balanced",
    priority: 70,
    actionOnMatch: "hold",
  },
  {
    id: "fr_traffic_exchange_manipulation",
    ruleKey: "traffic_exchange_manipulation",
    name: "Traffic Exchange / Auto-Surf Source",
    category: "source_integrity",
    description: "Mendeteksi referrer layanan auto-surf / PTC / traffic exchange.",
    enabled: true,
    weight: 52,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 20,
    sensitivity: "balanced",
    priority: 80,
    actionOnMatch: "hold",
  },
  {
    id: "fr_vpn_proxy_risk",
    ruleKey: "vpn_proxy_risk",
    name: "VPN / Proxy / Datacenter Hint",
    category: "network",
    description: "Menambah skor risiko untuk trafik terindikasi VPN, Proxy, atau Datacenter.",
    enabled: true,
    weight: 30,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 20,
    sensitivity: "balanced",
    priority: 90,
    actionOnMatch: "hold",
  },
];

const BOT_UA_RE =
  /(bot|crawl|spider|slurp|curl|wget|python-requests|httpclient|axios\/|node-fetch|postman|insomnia|phantomjs|headlesschrome|puppeteer|playwright|selenium|scrapy|apachebench|go-http-client)/i;
const TRAFFIC_EXCHANGE_RE =
  /(hitleap|otohits|10khits|trafficg|easyhits4u|autosurf|trafficswarm|bux\.|ptc\.|clickexchange|linkcollider)/i;

export async function loadFraudRules(db?: D1DatabaseLike): Promise<FraudRuleConfig[]> {
  const nowIso = new Date().toISOString();
  const baseMap = new Map<string, FraudRuleConfig>(
    DEFAULT_FRAUD_RULES.map((r) => [r.ruleKey, { ...r, updatedAt: nowIso }]),
  );
  if (!db) return Array.from(baseMap.values());

  const rows = await db
    .prepare(`SELECT * FROM fraud_rules ORDER BY priority ASC`)
    .all<Record<string, unknown>>()
    .catch(() => ({ results: [] }));

  for (const r of rows.results ?? []) {
    const key = String(r.rule_key || "");
    if (!key) continue;
    const base = baseMap.get(key);
    baseMap.set(key, {
      id: String(r.id || base?.id || `fr_${key}`),
      ruleKey: key,
      name: String(r.name || base?.name || key),
      category: String(r.category || base?.category || "custom"),
      description: String(r.description || base?.description || ""),
      enabled: Boolean(r.enabled ?? 1),
      weight: Number(r.weight ?? base?.weight ?? 30),
      threshold: Number(r.threshold ?? base?.threshold ?? 1),
      rateLimitWindowSec: Number(r.rate_limit_window_sec ?? base?.rateLimitWindowSec ?? 60),
      rateLimitMax: Number(r.rate_limit_max ?? base?.rateLimitMax ?? 20),
      sensitivity: (String(r.sensitivity || base?.sensitivity || "balanced") as FraudSensitivity),
      priority: Number(r.priority ?? base?.priority ?? 100),
      actionOnMatch: (String(r.action_on_match || base?.actionOnMatch || "hold") as FraudRuleConfig["actionOnMatch"]),
      updatedBy: r.updated_by ? String(r.updated_by) : undefined,
      updatedAt: r.updated_at_ms ? new Date(Number(r.updated_at_ms)).toISOString() : nowIso,
    });
  }
  return Array.from(baseMap.values()).sort((a, b) => a.priority - b.priority);
}

export async function evaluateTrafficRiskD1(
  input: TrafficEvaluationInput,
  db?: D1DatabaseLike,
): Promise<TrafficEvaluationResult> {
  const nowMs = input.timestampMs || Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + 90 * 86_400_000).toISOString();

  const rawIp =
    input.ip ||
    input.request?.headers.get("cf-connecting-ip") ||
    (input.request?.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "127.0.0.1";

  const ipHash = input.ipHash || (await sha256Hex(`slu_ip:${rawIp}`));
  const ua = String(input.userAgent ?? input.request?.headers.get("user-agent") ?? "").trim();
  const ref = String(input.referrer ?? input.request?.headers.get("referer") ?? "").trim();
  const nonce = input.nonce || idGen("nonce", 6);
  const validationId = idGen("tv", 6);
  const assessmentId = idGen("tra", 6);
  const idempotencyKey = input.idempotencyKey || `${input.eventScope}:${nonce}`;
  const sessionId = input.sessionId || ipHash.slice(0, 24);

  const rules = await loadFraudRules(db);
  const ruleMap = new Map(rules.map((r) => [r.ruleKey, r]));

  const matchedSignals: MatchedSignalDetail[] = [];
  let riskScore = 0;
  let isBot = false;
  let headlessFlag = Boolean(input.headlessHints || input.webdriverDetected);
  const vpnOrProxyFlag = Boolean(input.vpnOrProxyHint);
  const datacenterFlag = Boolean(input.datacenterHint);
  let forceReject = false;
  let forceFallback = false;

  const pushSignal = (ruleKey: string, severity: MatchedSignalDetail["severity"], reason: string, evidence?: Record<string, unknown>) => {
    const r = ruleMap.get(ruleKey);
    if (r && !r.enabled) return;
    const weight = r?.weight ?? 40;
    riskScore += weight;
    matchedSignals.push({
      ruleKey,
      ruleName: r?.name || ruleKey,
      category: r?.category || "fraud",
      weightApplied: weight,
      severity,
      reason,
      evidence,
    });
    if (r?.actionOnMatch === "reject") forceReject = true;
    if (r?.actionOnMatch === "fallback") forceFallback = true;
  };

  // Blacklist check in D1
  let blacklistedHit = false;
  if (db) {
    const bl = await db
      .prepare(
        `SELECT id, reason, severity FROM fraud_blacklist
         WHERE active = 1 AND (expires_at_ms IS NULL OR expires_at_ms > ?)
           AND (normalized_value = ? OR normalized_value = ?)
         LIMIT 1`,
      )
      .bind(nowMs, ipHash, sessionId)
      .first<{ id: string; reason: string; severity: string }>()
      .catch(() => null);
    if (bl) {
      blacklistedHit = true;
      riskScore += 95;
      forceReject = true;
      matchedSignals.push({
        ruleKey: "blacklist_match",
        ruleName: "Fraud Blacklist Match",
        category: "blacklist",
        weightApplied: 95,
        severity: "critical",
        reason: bl.reason || "blacklisted_ip_or_session",
      });
    }
  }

  // Bot & UA check
  if (!ua || BOT_UA_RE.test(ua)) {
    isBot = true;
    pushSignal("automated_bot_traffic", "high", "bot_user_agent", { ua: ua.slice(0, 120) });
  }

  // Headless browser check
  if (
    input.webdriverDetected ||
    input.headlessHints ||
    (input.screenWidth === 0 && input.screenHeight === 0) ||
    input.jsChallengeOk === false
  ) {
    headlessFlag = true;
    isBot = true;
    pushSignal("headless_browser", "high", "headless_or_webdriver_detected");
  }

  // Sub-human click velocity
  if (
    (input.eventScope === "ad_click" || input.eventScope === "short_link" || input.eventScope === "direct_link") &&
    input.clickDelayMs !== undefined &&
    Number(input.clickDelayMs) >= 0 &&
    Number(input.clickDelayMs) < 180
  ) {
    pushSignal("automated_clicking", "high", "click_too_fast", { clickDelayMs: input.clickDelayMs });
  }

  // Impression viewability dwell
  if (
    input.eventScope === "ad_impression" &&
    ((input.viewMs !== undefined && Number(input.viewMs) < 950) ||
      input.viewportVisible === false ||
      input.visibilityState === "hidden")
  ) {
    pushSignal("fake_impressions", "medium", "insufficient_viewability", {
      viewMs: input.viewMs,
      viewportVisible: input.viewportVisible,
    });
  }

  // Token forgery / missing signature
  if (input.tokenMissing || input.signatureValid === false) {
    pushSignal("click_injection", "critical", "invalid_or_missing_signature");
  }

  // Traffic exchange referrer
  if (ref && TRAFFIC_EXCHANGE_RE.test(ref)) {
    pushSignal("traffic_exchange_manipulation", "high", "traffic_exchange_referrer", { ref: ref.slice(0, 150) });
  }

  // Network risk hints
  if (vpnOrProxyFlag || datacenterFlag) {
    pushSignal("vpn_proxy_risk", "medium", vpnOrProxyFlag ? "vpn_or_proxy_hint" : "datacenter_ip_hint");
  }

  riskScore = Math.max(0, Math.min(100, riskScore));
  const corroboratedSignals = matchedSignals.length;

  let riskCategory: RiskCategory = "valid";
  let decision: FraudDecision = "allow";
  let validationStatus: ValidationStatus = "validated";

  if (blacklistedHit || riskScore >= 70 || (forceReject && riskScore >= 55)) {
    riskCategory = "high_risk";
    decision = forceFallback && !forceReject ? "fallback_non_billable" : "reject";
    validationStatus = "rejected";
  } else if (riskScore >= 40) {
    riskCategory = "suspicious";
    decision = "escrow_hold";
    validationStatus = "pending_validation";
  }

  return {
    validationId,
    assessmentId,
    nonce,
    idempotencyKey,
    ipHash,
    sessionId,
    riskScore,
    riskCategory,
    validationStatus,
    decision,
    isValid: riskCategory === "valid",
    isSuspicious: riskCategory === "suspicious",
    isHighRisk: riskCategory === "high_risk",
    isBot,
    shouldServeFallback: forceFallback || decision === "fallback_non_billable",
    escrowHold: decision === "escrow_hold",
    throttledUnit: false,
    replayBlocked: false,
    signatureValid: input.signatureValid !== false,
    primaryReason: matchedSignals[0]?.reason || (riskCategory === "valid" ? "clean" : "risk_threshold"),
    detectionReasons: matchedSignals.map((s) => s.reason),
    matchedSignals,
    vpnOrProxyFlag,
    datacenterFlag,
    headlessFlag,
    corroboratedSignals,
    expiresAt,
    createdAt,
  };
}

export async function persistAntiFraudEvaluationD1(params: {
  evalResult: TrafficEvaluationResult;
  input: TrafficEvaluationInput;
  db: D1DatabaseLike;
  env?: WorkerEnv;
  ctx?: ExecutionContext;
  publisherShareUsd?: number;
}): Promise<void> {
  const { evalResult, input, db } = params;
  const nowMs = Date.now();
  const expiresMs = nowMs + 90 * 86_400_000;
  const pubShareMicro = toD1SafeNumber(
    parseDecimalToScaledBigInt(Number(params.publisherShareUsd || 0).toFixed(6), 6),
  );

  // Persist traffic_risk_assessments & fraud_events if riskScore >= 40
  const stmts = [
    db
      .prepare(
        `INSERT OR IGNORE INTO traffic_validations
         (id, nonce, idempotency_key, event_scope, traffic_source, publisher_id, website_id, ad_unit_id, campaign_id, advertiser_id, link_id, session_id, ip_hash, country, device, referrer_domain, signature_valid, replay_blocked, risk_score, risk_category, validation_status, decision, detection_reasons, metadata, expires_at_ms, created_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        evalResult.validationId,
        evalResult.nonce,
        evalResult.idempotencyKey,
        input.eventScope,
        input.trafficSource,
        input.publisherId || "",
        input.websiteId || "",
        input.adUnitId || "",
        input.campaignId || "",
        input.advertiserId || "",
        input.linkId || "",
        evalResult.sessionId,
        evalResult.ipHash,
        input.country || "ID",
        input.device || "desktop",
        (input.referrer || "").slice(0, 120),
        evalResult.signatureValid ? 1 : 0,
        evalResult.replayBlocked ? 1 : 0,
        evalResult.riskScore,
        evalResult.riskCategory,
        evalResult.validationStatus,
        evalResult.decision,
        JSON.stringify(evalResult.detectionReasons),
        JSON.stringify(input.extraFlags || {}),
        expiresMs,
        nowMs,
      ),
    db
      .prepare(
        `INSERT OR IGNORE INTO traffic_risk_assessments
         (id, validation_id, risk_score, risk_category, matched_signals, corroborated_signals, vpn_or_proxy_flag, datacenter_flag, headless_flag, bot_flag, throttled_unit, session_id, ip_hash, expires_at_ms, created_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        evalResult.assessmentId,
        evalResult.validationId,
        evalResult.riskScore,
        evalResult.riskCategory,
        JSON.stringify(evalResult.matchedSignals),
        evalResult.corroboratedSignals,
        evalResult.vpnOrProxyFlag ? 1 : 0,
        evalResult.datacenterFlag ? 1 : 0,
        evalResult.headlessFlag ? 1 : 0,
        evalResult.isBot ? 1 : 0,
        evalResult.throttledUnit ? 1 : 0,
        evalResult.sessionId,
        evalResult.ipHash,
        expiresMs,
        nowMs,
      ),
  ];

  if (evalResult.riskScore >= 40) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO fraud_events
           (id, validation_id, signal_type, severity, risk_score, publisher_id, website_id, ad_unit_id, campaign_id, advertiser_id, traffic_source, session_id, ip_hash, country, action_taken, reason, evidence_json, review_status, expires_at_ms, created_at_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
        )
        .bind(
          idGen("fev", 5),
          evalResult.validationId,
          evalResult.matchedSignals[0]?.ruleKey || "risk_score_flag",
          evalResult.isHighRisk ? "high" : "medium",
          evalResult.riskScore,
          input.publisherId || "",
          input.websiteId || "",
          input.adUnitId || "",
          input.campaignId || "",
          input.advertiserId || "",
          input.trafficSource,
          evalResult.sessionId,
          evalResult.ipHash,
          input.country || "ID",
          evalResult.decision,
          evalResult.primaryReason,
          JSON.stringify(evalResult.matchedSignals),
          expiresMs,
          nowMs,
        ),
    );
  }

  if (input.publisherId) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO publisher_traffic_quality
           (publisher_id, total_events, valid_events, suspicious_events, invalid_events, valid_impressions, invalid_impressions, valid_clicks, invalid_clicks, quality_score, avg_risk_score, pending_revenue_micro, last_event_at_ms, updated_at_ms)
           VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(publisher_id) DO UPDATE SET
             total_events = total_events + 1,
             valid_events = valid_events + excluded.valid_events,
             suspicious_events = suspicious_events + excluded.suspicious_events,
             invalid_events = invalid_events + excluded.invalid_events,
             pending_revenue_micro = pending_revenue_micro + excluded.pending_revenue_micro,
             last_event_at_ms = excluded.last_event_at_ms,
             updated_at_ms = excluded.updated_at_ms`,
        )
        .bind(
          input.publisherId,
          evalResult.isValid ? 1 : 0,
          evalResult.isSuspicious ? 1 : 0,
          evalResult.isHighRisk ? 1 : 0,
          input.eventScope === "ad_impression" && evalResult.isValid ? 1 : 0,
          input.eventScope === "ad_impression" && evalResult.isHighRisk ? 1 : 0,
          input.eventScope !== "ad_impression" && evalResult.isValid ? 1 : 0,
          input.eventScope !== "ad_impression" && evalResult.isHighRisk ? 1 : 0,
          Math.max(0, 100 - evalResult.riskScore),
          evalResult.riskScore,
          evalResult.escrowHold ? pubShareMicro : 0,
          nowMs,
          nowMs,
        ),
    );
  }

  await db.batch(stmts).catch(() => {});

  if (evalResult.isHighRisk && input.publisherId && params.env) {
    await insertNotification(db, {
      userId: input.publisherId,
      type: "warning",
      title: "Trafik Terindikasi Fraud",
      message: `Aktivitas trafik berisiko tinggi (${evalResult.primaryReason}) ditandai pada ${input.trafficSource}.`,
      roleContext: "publisher",
      category: "anti_fraud",
      targetTab: "traffic-quality",
      relatedId: evalResult.validationId,
    });
    broadcastRealtime(params.env, params.ctx, `user:${input.publisherId}`, "fraud:alert", {
      validationId: evalResult.validationId,
      riskScore: evalResult.riskScore,
      reason: evalResult.primaryReason,
    });
  }
}
