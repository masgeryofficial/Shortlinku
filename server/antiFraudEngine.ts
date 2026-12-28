import crypto from 'node:crypto';
import type { Request } from 'express';

export type RiskCategory = 'valid' | 'suspicious' | 'high_risk';
export type ValidationStatus =
  | 'pending_validation'
  | 'validated'
  | 'rejected'
  | 'under_review'
  | 'reversed';
export type FraudDecision = 'allow' | 'escrow_hold' | 'fallback_non_billable' | 'reject';
export type FraudSensitivity = 'low' | 'balanced' | 'strict';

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
  actionOnMatch: 'score' | 'hold' | 'fallback' | 'reject';
  updatedBy?: string;
  updatedAt: string;
}

export interface FraudBlacklistEntry {
  id: string;
  entryType: 'ip_hash' | 'session' | 'source_domain' | 'rule';
  value: string;
  normalizedValue: string;
  reason: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  rulePattern?: string;
  active: boolean;
  expiresAt?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface MatchedSignalDetail {
  ruleKey: string;
  ruleName: string;
  category: string;
  weightApplied: number;
  severity: 'low' | 'medium' | 'high' | 'critical';
  reason: string;
  evidence?: Record<string, any>;
}

export interface TrafficEvaluationInput {
  req?: Request;
  eventScope: 'ad_serve' | 'ad_impression' | 'ad_click' | 'ad_event' | 'short_link' | 'direct_link' | 'gate_event';
  trafficSource: 'ad_unit' | 'short_link' | 'direct_link' | 'monetized_gate';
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
  clickTimestampOffsetMs?: number;
  extraFlags?: Record<string, any>;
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

const RETENTION_DAYS = 90;

export const DEFAULT_FRAUD_RULES: Omit<FraudRuleConfig, 'updatedAt'>[] = [
  {
    id: 'fr_automated_bot_traffic',
    ruleKey: 'automated_bot_traffic',
    name: 'Automated Bot & Crawler Detection',
    category: 'bot_detection',
    description: 'Mendeteksi User-Agent crawler, scraper, CLI HTTP client, atau UA kosong.',
    enabled: true,
    weight: 60,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 20,
    sensitivity: 'balanced',
    priority: 10,
    actionOnMatch: 'fallback',
  },
  {
    id: 'fr_headless_browser',
    ruleKey: 'headless_browser',
    name: 'Headless Browser & Automation Framework',
    category: 'bot_detection',
    description: 'Mendeteksi navigator.webdriver, Playwright, Puppeteer, Selenium, atau viewport 0x0.',
    enabled: true,
    weight: 55,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 20,
    sensitivity: 'balanced',
    priority: 20,
    actionOnMatch: 'fallback',
  },
  {
    id: 'fr_automated_clicking',
    ruleKey: 'automated_clicking',
    name: 'Automated / Sub-Human Click Velocity',
    category: 'click_fraud',
    description: 'Mendeteksi klik terlalu cepat (<180ms setelah render) yang mengindikasikan skrip klik otomatis.',
    enabled: true,
    weight: 55,
    threshold: 180,
    rateLimitWindowSec: 60,
    rateLimitMax: 10,
    sensitivity: 'balanced',
    priority: 30,
    actionOnMatch: 'reject',
  },
  {
    id: 'fr_fake_impressions',
    ruleKey: 'fake_impressions',
    name: 'Fake & Non-Viewable Impressions',
    category: 'impression_fraud',
    description: 'Mendeteksi tayangan dengan dwell viewability <950ms, tab hidden, atau slot di luar viewport.',
    enabled: true,
    weight: 50,
    threshold: 950,
    rateLimitWindowSec: 60,
    rateLimitMax: 30,
    sensitivity: 'balanced',
    priority: 40,
    actionOnMatch: 'reject',
  },
  {
    id: 'fr_click_injection',
    ruleKey: 'click_injection',
    name: 'Click Injection & Token Forgery',
    category: 'click_fraud',
    description: 'Mendeteksi percobaan klik tanpa token sesi sah atau token iklan kadaluarsa/palsu.',
    enabled: true,
    weight: 65,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 10,
    sensitivity: 'strict',
    priority: 50,
    actionOnMatch: 'reject',
  },
  {
    id: 'fr_click_flooding',
    ruleKey: 'click_flooding',
    name: 'Click Flooding Burst Limiter',
    category: 'click_fraud',
    description: 'Membatasi ledakan klik berulang dari IP/sesi pseudonim yang sama dalam jendela waktu singkat.',
    enabled: true,
    weight: 55,
    threshold: 6,
    rateLimitWindowSec: 60,
    rateLimitMax: 6,
    sensitivity: 'balanced',
    priority: 60,
    actionOnMatch: 'reject',
  },
  {
    id: 'fr_repeated_artificial_visits',
    ruleKey: 'repeated_artificial_visits',
    name: 'Repeated Artificial Visits',
    category: 'behavioral',
    description: 'Mendeteksi pengulangan kunjungan artifisial pada unit/link yang sama dari identitas pseudonim yang sama.',
    enabled: true,
    weight: 42,
    threshold: 4,
    rateLimitWindowSec: 300,
    rateLimitMax: 4,
    sensitivity: 'balanced',
    priority: 70,
    actionOnMatch: 'hold',
  },
  {
    id: 'fr_traffic_exchange_manipulation',
    ruleKey: 'traffic_exchange_manipulation',
    name: 'Traffic Exchange / Auto-Surf Source',
    category: 'source_integrity',
    description: 'Mendeteksi referrer atau parameter kampanye dari layanan auto-surf / PTC / traffic exchange.',
    enabled: true,
    weight: 52,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 20,
    sensitivity: 'balanced',
    priority: 80,
    actionOnMatch: 'hold',
  },
  {
    id: 'fr_datacenter_traffic',
    ruleKey: 'datacenter_traffic',
    name: 'Datacenter / Cloud Hosting IP Signal',
    category: 'ip_intelligence',
    description: 'Sinyal IP dari infrastruktur cloud/hosting. Tidak memblokir sendirian tanpa anomali pendukung.',
    enabled: true,
    weight: 22,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 40,
    sensitivity: 'low',
    priority: 90,
    actionOnMatch: 'score',
  },
  {
    id: 'fr_proxy_vpn_risk',
    ruleKey: 'proxy_vpn_risk',
    name: 'Proxy / VPN Risk Signal (Non-Blocking Solo)',
    category: 'ip_intelligence',
    description: 'Sinyal proxy/VPN hanya menambah skor ringan agar pengunjung VPN sah tidak terkena false positive.',
    enabled: true,
    weight: 18,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 40,
    sensitivity: 'low',
    priority: 100,
    actionOnMatch: 'score',
  },
  {
    id: 'fr_suspicious_referrer',
    ruleKey: 'suspicious_referrer',
    name: 'Suspicious Referrer Scheme / Pattern',
    category: 'source_integrity',
    description: 'Mendeteksi skema referrer berbahaya atau pola sumber trafik mencurigakan.',
    enabled: true,
    weight: 30,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 30,
    sensitivity: 'balanced',
    priority: 110,
    actionOnMatch: 'score',
  },
  {
    id: 'fr_referrer_spoofing',
    ruleKey: 'referrer_spoofing',
    name: 'Referrer & Domain Origin Spoofing',
    category: 'source_integrity',
    description: 'Mendeteksi ketidakcocokan antara domain situs terdaftar dan origin/referrer permintaan.',
    enabled: true,
    weight: 45,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 20,
    sensitivity: 'balanced',
    priority: 120,
    actionOnMatch: 'hold',
  },
  {
    id: 'fr_session_manipulation',
    ruleKey: 'session_manipulation',
    name: 'Session Manipulation & Churn',
    category: 'behavioral',
    description: 'Mendeteksi perubahan token sesi beruntun yang abnormal dari IP hash yang sama.',
    enabled: true,
    weight: 46,
    threshold: 5,
    rateLimitWindowSec: 120,
    rateLimitMax: 5,
    sensitivity: 'balanced',
    priority: 130,
    actionOnMatch: 'hold',
  },
  {
    id: 'fr_cookie_manipulation',
    ruleKey: 'cookie_manipulation',
    name: 'Cookie / Storage Evasion Pattern',
    category: 'behavioral',
    description: 'Mendeteksi sesi tanpa cookie disertai rotasi kunjungan berulang untuk menghindari frequency cap.',
    enabled: true,
    weight: 34,
    threshold: 3,
    rateLimitWindowSec: 180,
    rateLimitMax: 3,
    sensitivity: 'balanced',
    priority: 140,
    actionOnMatch: 'score',
  },
  {
    id: 'fr_suspicious_js_execution',
    ruleKey: 'suspicious_js_execution',
    name: 'Suspicious JS Execution Challenge',
    category: 'sdk_integrity',
    description: 'Memvalidasi bahwa SDK/halaman menjalankan challenge eksekusi JS non-invasif dengan benar.',
    enabled: true,
    weight: 42,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 30,
    sensitivity: 'balanced',
    priority: 150,
    actionOnMatch: 'hold',
  },
  {
    id: 'fr_abnormal_traffic_spikes',
    ruleKey: 'abnormal_traffic_spikes',
    name: 'Abnormal Publisher Unit Spike Safeguard',
    category: 'spike_protection',
    description: 'Memicu throttle sementara pada ad unit ketika lonjakan trafik mencurigakan melampaui batas aman.',
    enabled: true,
    weight: 35,
    threshold: 45,
    rateLimitWindowSec: 60,
    rateLimitMax: 45,
    sensitivity: 'balanced',
    priority: 160,
    actionOnMatch: 'hold',
  },
  {
    id: 'fr_repeated_clicks_suspicious_session',
    ruleKey: 'repeated_clicks_suspicious_session',
    name: 'Repeated Clicks from Suspicious Session',
    category: 'click_fraud',
    description: 'Menangkap klik berulang dari sesi yang sebelumnya sudah memiliki skor risiko mencurigakan.',
    enabled: true,
    weight: 50,
    threshold: 2,
    rateLimitWindowSec: 300,
    rateLimitMax: 2,
    sensitivity: 'strict',
    priority: 170,
    actionOnMatch: 'reject',
  },
  {
    id: 'fr_invalid_advertising_requests',
    ruleKey: 'invalid_advertising_requests',
    name: 'Invalid Advertising Request Integrity',
    category: 'sdk_integrity',
    description: 'Memastikan permintaan iklan memiliki parameter unit/domain valid dan status aktif.',
    enabled: true,
    weight: 60,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 30,
    sensitivity: 'strict',
    priority: 180,
    actionOnMatch: 'fallback',
  },
  {
    id: 'fr_script_injection',
    ruleKey: 'script_injection',
    name: 'XSS / Script / Payload Injection Guard',
    category: 'security',
    description: 'Memblokir muatan berbahaya (<script, javascript:, onerror=, SQLi) pada telemetry dan parameter iklan.',
    enabled: true,
    weight: 80,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 5,
    sensitivity: 'strict',
    priority: 5,
    actionOnMatch: 'reject',
  },
  {
    id: 'fr_sdk_tracking_manipulation',
    ruleKey: 'sdk_tracking_manipulation',
    name: 'SDK Event, Nonce Replay & Signature Manipulation',
    category: 'sdk_integrity',
    description: 'Mendeteksi replay nonce, signature HMAC tidak valid, atau manipulasi timestamp di luar batas toleransi.',
    enabled: true,
    weight: 75,
    threshold: 1,
    rateLimitWindowSec: 60,
    rateLimitMax: 10,
    sensitivity: 'strict',
    priority: 8,
    actionOnMatch: 'reject',
  },
];

// In-memory fast caches for sliding windows, nonce replay, and unit spike throttles
const seenNonces = new Map<string, number>();
const slidingWindows = new Map<string, number[]>();
const sessionIpChurn = new Map<string, Map<string, number>>();
const suspiciousSessionMemory = new Map<string, { score: number; count: number; updatedAt: number }>();
const unitThrottleState = new Map<string, { throttledUntilMs: number; reason: string; triggeredAt: string }>();

function getPrivacySalt(): string {
  return (
    process.env.ANTI_FRAUD_HASH_SALT ||
    process.env.JWT_SECRET ||
    process.env.ADMIN_TOKEN_SECRET ||
    'shortlinku-pseudonym-salt-v1'
  );
}

export function hashPseudonym(rawValue: string, namespace = 'ip'): string {
  const clean = String(rawValue || '0.0.0.0').trim();
  return crypto
    .createHmac('sha256', getPrivacySalt())
    .update(`${namespace}:${clean}`)
    .digest('hex')
    .slice(0, 32);
}

export function signPayloadHmac(secret: string, payload: Record<string, any>): string {
  const raw = JSON.stringify(payload);
  const b64 = Buffer.from(raw, 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(b64).digest('base64url');
  return `${b64}.${sig}`;
}

export function verifyPayloadHmac(secret: string, signed: string): Record<string, any> | null {
  try {
    const parts = String(signed || '').split('.');
    if (parts.length !== 2) return null;
    const [b64, sig] = parts;
    const expected = crypto.createHmac('sha256', secret).update(b64).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
    if (parsed?.exp && Number(parsed.exp) < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function consumeNonceOnce(nonce: string, ttlMs = 2 * 60 * 60 * 1000): boolean {
  const clean = String(nonce || '').trim();
  if (!clean) return false;
  const now = Date.now();
  const existingExp = seenNonces.get(clean);
  if (existingExp && existingExp > now) {
    return false; // Replay detected
  }
  seenNonces.set(clean, now + ttlMs);
  if (seenNonces.size > 50000) {
    for (const [k, exp] of seenNonces.entries()) {
      if (exp < now) seenNonces.delete(k);
      if (seenNonces.size <= 35000) break;
    }
  }
  return true;
}

export function checkAndRecordRateWindow(key: string, windowSec: number, maxCount: number): { count: number; exceeded: boolean } {
  const now = Date.now();
  const cutoff = now - Math.max(1, windowSec) * 1000;
  const list = (slidingWindows.get(key) || []).filter((ts) => ts > cutoff);
  list.push(now);
  slidingWindows.set(key, list);
  if (slidingWindows.size > 25000) {
    const firstKey = slidingWindows.keys().next().value;
    if (firstKey) slidingWindows.delete(firstKey);
  }
  return { count: list.length, exceeded: list.length > maxCount };
}

export function clearAntiFraudEngineCachesForTest(): void {
  seenNonces.clear();
  slidingWindows.clear();
  sessionIpChurn.clear();
  suspiciousSessionMemory.clear();
  unitThrottleState.clear();
}

export function sanitizeTelemetryText(val: unknown, maxLen = 400): string {
  return String(val ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function hasInjectionPayload(val: unknown): boolean {
  const raw = String(val ?? '');
  if (!raw) return false;
  const patterns = [
    /<\s*script/i,
    /javascript\s*:/i,
    /on(error|load|click|mouseover)\s*=/i,
    /\b(eval|document\.cookie|window\.location|innerHTML)\b/i,
    /(\bunion\s+select\b|\bdrop\s+table\b|;\s*delete\s+from\b)/i,
  ];
  return patterns.some((re) => re.test(raw));
}

function normalizeHost(raw: string): string {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  try {
    const u = new URL(s.startsWith('http') ? s : `https://${s}`);
    return u.hostname.replace(/^www\./, '');
  } catch {
    return s.split('/')[0].split(':')[0].replace(/^www\./, '');
  }
}

export function computeRiskCategory(score: number): RiskCategory {
  if (score >= 70) return 'high_risk';
  if (score >= 30) return 'suspicious';
  return 'valid';
}

export function isUnitTemporarilyThrottled(unitId: string): { throttled: boolean; reason: string; throttledUntil?: string } {
  const st = unitThrottleState.get(unitId);
  if (!st) return { throttled: false, reason: '' };
  if (st.throttledUntilMs <= Date.now()) {
    unitThrottleState.delete(unitId);
    return { throttled: false, reason: '' };
  }
  return {
    throttled: true,
    reason: st.reason,
    throttledUntil: new Date(st.throttledUntilMs).toISOString(),
  };
}

export function clearUnitThrottle(unitId: string, platformStore?: Record<string, any>): void {
  unitThrottleState.delete(unitId);
  const units = platformStore?.publisherAdUnits || {};
  const u = units[unitId];
  if (u?.userId && platformStore?.publisherTrafficQuality?.[u.userId]) {
    platformStore.publisherTrafficQuality[u.userId].throttled = false;
    platformStore.publisherTrafficQuality[u.userId].throttleReason = '';
    platformStore.publisherTrafficQuality[u.userId].updatedAt = new Date().toISOString();
  }
}

export function ensureAntiFraudStoreState(platformStore: Record<string, any>): void {
  const now = new Date().toISOString();
  if (!platformStore.fraudRules || typeof platformStore.fraudRules !== 'object') {
    platformStore.fraudRules = {};
  }
  for (const def of DEFAULT_FRAUD_RULES) {
    if (!platformStore.fraudRules[def.ruleKey]) {
      platformStore.fraudRules[def.ruleKey] = {
        ...def,
        updatedBy: 'system',
        updatedAt: now,
      };
    }
  }
  if (!Array.isArray(platformStore.fraudBlacklist)) platformStore.fraudBlacklist = [];
  if (!Array.isArray(platformStore.trafficValidations)) platformStore.trafficValidations = [];
  if (!Array.isArray(platformStore.trafficRiskAssessments)) platformStore.trafficRiskAssessments = [];
  if (!Array.isArray(platformStore.fraudEvents)) platformStore.fraudEvents = [];
  if (!Array.isArray(platformStore.impressionValidations)) platformStore.impressionValidations = [];
  if (!Array.isArray(platformStore.clickValidations)) platformStore.clickValidations = [];
  if (!Array.isArray(platformStore.revenueValidations)) platformStore.revenueValidations = [];
  if (!platformStore.publisherTrafficQuality || typeof platformStore.publisherTrafficQuality !== 'object') {
    platformStore.publisherTrafficQuality = {};
  }
  if (!platformStore.campaignTrafficQuality || typeof platformStore.campaignTrafficQuality !== 'object') {
    platformStore.campaignTrafficQuality = {};
  }
  if (!Array.isArray(platformStore.fraudInvestigations)) platformStore.fraudInvestigations = [];
  if (!Array.isArray(platformStore.fraudAuditLogs)) platformStore.fraudAuditLogs = [];
}

function getEffectiveRules(platformStore?: Record<string, any>): Map<string, FraudRuleConfig> {
  const now = new Date().toISOString();
  const map = new Map<string, FraudRuleConfig>();
  for (const def of DEFAULT_FRAUD_RULES) {
    map.set(def.ruleKey, { ...def, updatedAt: now });
  }
  if (platformStore?.fraudRules && typeof platformStore.fraudRules === 'object') {
    for (const [k, raw] of Object.entries(platformStore.fraudRules as Record<string, any>)) {
      if (raw && typeof raw === 'object') {
        const base = map.get(k) || map.get(String(raw.ruleKey || k));
        map.set(String(raw.ruleKey || k), {
          ...(base || {
            id: String(raw.id || `fr_${k}`),
            ruleKey: String(raw.ruleKey || k),
            name: String(raw.name || k),
            category: String(raw.category || 'custom'),
            description: String(raw.description || ''),
            enabled: true,
            weight: 25,
            threshold: 1,
            rateLimitWindowSec: 60,
            rateLimitMax: 20,
            sensitivity: 'balanced',
            priority: 200,
            actionOnMatch: 'score',
            updatedAt: now,
          }),
          ...raw,
          weight: Number(raw.weight ?? base?.weight ?? 25),
          threshold: Number(raw.threshold ?? base?.threshold ?? 1),
          rateLimitWindowSec: Number(raw.rateLimitWindowSec ?? base?.rateLimitWindowSec ?? 60),
          rateLimitMax: Number(raw.rateLimitMax ?? base?.rateLimitMax ?? 20),
          priority: Number(raw.priority ?? base?.priority ?? 200),
          enabled: raw.enabled !== false,
        });
      }
    }
  }
  return map;
}

export function checkBlacklistMatch(
  params: {
    ipHash: string;
    rawIp?: string;
    sessionId?: string;
    referrerDomain?: string;
    userAgent?: string;
  },
  platformStore?: Record<string, any>
): FraudBlacklistEntry | null {
  const nowMs = Date.now();
  const entries = (platformStore?.fraudBlacklist || []) as FraudBlacklistEntry[];
  for (const entry of entries) {
    if (!entry || entry.active === false) continue;
    if (entry.expiresAt && new Date(entry.expiresAt).getTime() <= nowMs) continue;
    const normVal = String(entry.normalizedValue || entry.value || '').trim().toLowerCase();
    if (!normVal) continue;
    if (entry.entryType === 'ip_hash') {
      if (params.ipHash.toLowerCase() === normVal || (params.rawIp && hashPseudonym(params.rawIp).toLowerCase() === normVal) || (params.rawIp && params.rawIp.toLowerCase() === normVal)) {
        return entry;
      }
    } else if (entry.entryType === 'session' && params.sessionId && params.sessionId.toLowerCase() === normVal) {
      return entry;
    } else if (entry.entryType === 'source_domain' && params.referrerDomain) {
      const dom = params.referrerDomain.toLowerCase();
      if (dom === normVal || dom.endsWith(`.${normVal}`)) return entry;
    } else if (entry.entryType === 'rule' && entry.rulePattern) {
      const hay = `${params.userAgent || ''} ${params.referrerDomain || ''} ${params.sessionId || ''}`.toLowerCase();
      if (hay.includes(entry.rulePattern.toLowerCase())) return entry;
    }
  }
  // Also honor legacy blacklistedIps entries without duplicating storage
  const legacyIps = Object.values(platformStore?.blacklistedIps || {}) as any[];
  for (const b of legacyIps) {
    if (!b || b.active === false) continue;
    const bVal = String(b.ipHash || b.ip || b.ipOrHash || '').trim().toLowerCase();
    if (!bVal) continue;
    if (bVal === params.ipHash.toLowerCase() || (params.rawIp && bVal === params.rawIp.toLowerCase())) {
      return {
        id: String(b.id || 'legacy_ip'),
        entryType: 'ip_hash',
        value: params.ipHash,
        normalizedValue: params.ipHash,
        reason: String(b.reason || 'ip_blacklisted_admin'),
        severity: 'high',
        active: true,
        createdBy: 'admin',
        createdAt: String(b.createdAt || new Date().toISOString()),
        updatedAt: String(b.createdAt || new Date().toISOString()),
      };
    }
  }
  return null;
}

export function evaluateTrafficRisk(
  input: TrafficEvaluationInput,
  platformStore?: Record<string, any>
): TrafficEvaluationResult {
  const nowMs = Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();

  const req = input.req;
  const rawIp =
    input.ip ||
    (req
      ? String(
          req.headers['cf-connecting-ip'] ||
            req.headers['x-forwarded-for']?.toString().split(',')[0] ||
            req.ip ||
            '0.0.0.0'
        )
      : '0.0.0.0');
  const ipHash = input.ipHash || hashPseudonym(rawIp, 'ip');
  const ua = String(input.userAgent ?? req?.headers['user-agent'] ?? '');
  const refRaw = String(input.referrer ?? req?.headers['referer'] ?? req?.headers['origin'] ?? '');
  const refDomain = normalizeHost(refRaw);
  const originHost = normalizeHost(String(input.siteOrigin ?? req?.headers['origin'] ?? ''));
  const regDomain = normalizeHost(String(input.registeredDomain || ''));
  const sessionId = sanitizeTelemetryText(input.sessionId || `${ipHash.slice(0, 12)}_${input.adUnitId || input.linkId || 'ses'}`, 96);
  const sessionHash = hashPseudonym(sessionId, 'session');
  const nonce = sanitizeTelemetryText(
    input.nonce || `${input.eventScope}_${crypto.randomBytes(8).toString('hex')}`,
    120
  );
  const idempotencyKey = sanitizeTelemetryText(
    input.idempotencyKey || `${input.eventScope}:${nonce}`,
    180
  );

  const rules = getEffectiveRules(platformStore);
  const sortedRules = Array.from(rules.values())
    .filter((r) => r.enabled)
    .sort((a, b) => a.priority - b.priority);

  const matchedSignals: MatchedSignalDetail[] = [];
  let replayBlocked = false;
  let signatureValid = input.signatureValid !== false;
  let botFlag = false;
  let headlessFlag = false;
  let vpnOrProxyFlag = false;
  let datacenterFlag = false;
  let throttledUnit = false;

  const pushSignal = (ruleKey: string, severity: MatchedSignalDetail['severity'], reason: string, evidence?: Record<string, any>) => {
    const rule = rules.get(ruleKey);
    if (rule && !rule.enabled) return;
    const sensMult = rule?.sensitivity === 'strict' ? 1.15 : rule?.sensitivity === 'low' ? 0.75 : 1.0;
    const baseWeight = Number(rule?.weight ?? 25);
    const weightApplied = Math.max(1, Math.min(100, Math.round(baseWeight * sensMult)));
    matchedSignals.push({
      ruleKey,
      ruleName: rule?.name || ruleKey,
      category: rule?.category || 'behavioral',
      weightApplied,
      severity,
      reason,
      evidence,
    });
  };

  // Blacklist match check first
  const blacklisted = checkBlacklistMatch(
    {
      ipHash,
      rawIp,
      sessionId,
      referrerDomain: refDomain,
      userAgent: ua,
    },
    platformStore
  );
  if (blacklisted) {
    matchedSignals.push({
      ruleKey: `blacklist_${blacklisted.entryType}`,
      ruleName: 'Blacklist Match',
      category: 'blacklist',
      weightApplied: 95,
      severity: blacklisted.severity || 'critical',
      reason: blacklisted.reason || `Blacklisted ${blacklisted.entryType}`,
      evidence: { entryId: blacklisted.id, entryType: blacklisted.entryType },
    });
  }

  // Evaluate all configured rules cleanly
  for (const rule of sortedRules) {
    switch (rule.ruleKey) {
      case 'script_injection': {
        const suspectStrings = [refRaw, input.pageUrl, input.siteOrigin, ua, sessionId];
        if (suspectStrings.some((v) => hasInjectionPayload(v))) {
          pushSignal('script_injection', 'critical', 'Terdeteksi pola script/XSS/SQL injection pada payload request');
        }
        break;
      }
      case 'sdk_tracking_manipulation': {
        const tsNow = nowMs;
        const tsSkewViolated =
          typeof input.timestampMs === 'number' &&
          Number.isFinite(input.timestampMs) &&
          (tsNow - input.timestampMs > 15 * 60 * 1000 || input.timestampMs - tsNow > 2 * 60 * 1000);
        const explicitReplay = Boolean(input.nonce && !consumeNonceOnce(input.nonce));
        if (explicitReplay) replayBlocked = true;
        if (!signatureValid || explicitReplay || tsSkewViolated) {
          pushSignal(
            'sdk_tracking_manipulation',
            'critical',
            explicitReplay
              ? 'Nonce replay attack terdeteksi'
              : !signatureValid
              ? 'Signature HMAC permintaan tidak valid'
              : 'Timestamp permintaan di luar jendela toleransi waktu',
            { explicitReplay, signatureValid, tsSkewViolated }
          );
        }
        break;
      }
      case 'automated_bot_traffic': {
        const botRe = /bot|crawler|spider|curl|wget|python|httpclient|scrapy|slurp|bingpreview|postmanruntime|axios|node-fetch|go-http-client/i;
        if (!ua || botRe.test(ua)) {
          botFlag = true;
          pushSignal('automated_bot_traffic', 'high', !ua ? 'User-Agent kosong' : 'User-Agent bot/crawler/automated client terdeteksi', {
            uaSample: ua.slice(0, 80),
          });
        }
        break;
      }
      case 'headless_browser': {
        const headlessUaRe = /headlesschrome|puppeteer|playwright|phantomjs|selenium|webdriver/i;
        const zeroViewport =
          (typeof input.screenWidth === 'number' && input.screenWidth <= 0) ||
          (typeof input.screenHeight === 'number' && input.screenHeight <= 0);
        if (input.webdriverDetected || input.headlessHints || headlessUaRe.test(ua) || zeroViewport) {
          headlessFlag = true;
          botFlag = true;
          pushSignal('headless_browser', 'high', 'Indikasi headless browser / WebDriver automation terdeteksi', {
            webdriverDetected: Boolean(input.webdriverDetected),
            zeroViewport,
          });
        }
        break;
      }
      case 'automated_clicking': {
        const minHumanMs = Math.max(80, Number(rule.threshold || 180));
        if (
          (input.eventScope === 'ad_click' || input.eventScope === 'short_link' || input.eventScope === 'direct_link') &&
          typeof input.clickDelayMs === 'number' &&
          input.clickDelayMs >= 0 &&
          input.clickDelayMs < minHumanMs
        ) {
          pushSignal('automated_clicking', 'high', `Klik terjadi terlalu cepat (${input.clickDelayMs}ms < ${minHumanMs}ms)`, {
            clickDelayMs: input.clickDelayMs,
          });
        }
        break;
      }
      case 'fake_impressions': {
        const minViewMs = Math.max(500, Number(rule.threshold || 950));
        if (
          input.eventScope === 'ad_impression' &&
          ((typeof input.viewMs === 'number' && input.viewMs > 0 && input.viewMs < minViewMs) ||
            input.viewportVisible === false ||
            input.visibilityState === 'hidden')
        ) {
          pushSignal('fake_impressions', 'high', 'Tayangan tidak memenuhi standar viewability (>=950ms & terlihat di layar)', {
            viewMs: input.viewMs,
            viewportVisible: input.viewportVisible,
            visibilityState: input.visibilityState,
          });
        }
        break;
      }
      case 'click_injection': {
        if (input.tokenMissing || (typeof input.clickTimestampOffsetMs === 'number' && input.clickTimestampOffsetMs < 0)) {
          pushSignal('click_injection', 'critical', 'Potensi click injection (token sesi hilang atau klik sebelum iklan dirender)', {
            tokenMissing: Boolean(input.tokenMissing),
            clickTimestampOffsetMs: input.clickTimestampOffsetMs,
          });
        }
        break;
      }
      case 'click_flooding': {
        if (input.eventScope === 'ad_click' || input.eventScope === 'short_link' || input.eventScope === 'direct_link' || input.eventScope === 'gate_event') {
          const targetKey = `cf:${sessionHash}:${input.adUnitId || input.linkId || 'global'}`;
          const { count, exceeded } = checkAndRecordRateWindow(targetKey, rule.rateLimitWindowSec || 60, rule.rateLimitMax || 6);
          if (exceeded) {
            pushSignal('click_flooding', 'high', `Click flooding terdeteksi (${count} klik dalam ${rule.rateLimitWindowSec}s)`, {
              count,
              windowSec: rule.rateLimitWindowSec,
            });
          }
        }
        break;
      }
      case 'repeated_artificial_visits': {
        const key = `rav:${sessionHash}:${input.adUnitId || input.linkId || 'site'}`;
        const { count, exceeded } = checkAndRecordRateWindow(key, rule.rateLimitWindowSec || 300, rule.rateLimitMax || 4);
        if (exceeded) {
          pushSignal('repeated_artificial_visits', 'medium', `Kunjungan berulang artifisial (${count}x dalam ${rule.rateLimitWindowSec}s)`, { count });
        }
        break;
      }
      case 'traffic_exchange_manipulation': {
        const teRe = /hitleap|otohits|10khits|autosurf|trafficexchange|traffic-exchange|fastvisits|earnclicks|ptcwall|faucethub/i;
        if (teRe.test(refRaw) || teRe.test(String(input.pageUrl || ''))) {
          pushSignal('traffic_exchange_manipulation', 'high', 'Sumber trafik berasal dari jaringan traffic exchange / auto-surf', {
            referrerDomain: refDomain,
          });
        }
        break;
      }
      case 'datacenter_traffic': {
        const dcHdr = Boolean(input.datacenterHint || req?.headers['x-datacenter-asn'] === '1');
        const dcUa = /aws|digitalocean|hetzner|ovh|linode|vultr/i.test(String(req?.headers['via'] || '') + String(req?.headers['x-isp'] || ''));
        if (dcHdr || dcUa) {
          datacenterFlag = true;
          pushSignal('datacenter_traffic', 'low', 'IP berasal dari jaringan cloud/datacenter (butuh sinyal pendukung sebelum ditolak)');
        }
        break;
      }
      case 'proxy_vpn_risk': {
        const xff = String(req?.headers['x-forwarded-for'] || '');
        const multiHop = xff.split(',').filter(Boolean).length >= 3;
        if (input.vpnOrProxyHint || Boolean(req?.headers['via']) || multiHop) {
          vpnOrProxyFlag = true;
          pushSignal('proxy_vpn_risk', 'low', 'Indikasi koneksi proxy/VPN terdeteksi (tidak diblokir tanpa bukti fraud)');
        }
        break;
      }
      case 'suspicious_referrer': {
        const badRefRe = /^(about:blank|data:|file:|blob:)/i;
        if (refRaw && badRefRe.test(refRaw)) {
          pushSignal('suspicious_referrer', 'medium', `Referrer menggunakan skema mencurigakan (${refRaw.slice(0, 40)})`);
        }
        break;
      }
      case 'referrer_spoofing': {
        if (regDomain && originHost && originHost !== regDomain && !originHost.endsWith(`.${regDomain}`) && originHost !== 'localhost' && originHost !== '127.0.0.1') {
          pushSignal('referrer_spoofing', 'high', `Origin request (${originHost}) tidak cocok dengan domain terdaftar (${regDomain})`, {
            originHost,
            regDomain,
          });
        }
        break;
      }
      case 'session_manipulation': {
        const sessionIps = sessionIpChurn.get(sessionHash) || new Map<string, number>();
        const churnWindowSec = Math.max(30, Number(rule.rateLimitWindowSec || 120));
        const churnCutoff = nowMs - churnWindowSec * 1000;
        for (const [seenIp, seenAt] of sessionIps.entries()) {
          if (seenAt <= churnCutoff) sessionIps.delete(seenIp);
        }
        sessionIps.set(ipHash, nowMs);
        sessionIpChurn.set(sessionHash, sessionIps);
        if (sessionIpChurn.size > 20000) {
          const first = sessionIpChurn.keys().next().value;
          if (first) sessionIpChurn.delete(first);
        }
        if (sessionIps.size > (rule.rateLimitMax || 5)) {
          pushSignal('session_manipulation', 'medium', `Perpindahan IP abnormal dalam satu sesi (${sessionIps.size} IP berbeda dalam ${churnWindowSec}s)`, {
            ipCount: sessionIps.size,
            windowSec: churnWindowSec,
          });
        }
        break;
      }
      case 'cookie_manipulation': {
        if (input.cookiesEnabled === false && (sessionIpChurn.get(sessionHash)?.size || 0) >= (rule.threshold || 3)) {
          pushSignal('cookie_manipulation', 'medium', 'Cookie dinonaktifkan disertai perpindahan IP berulang dalam satu sesi');
        }
        break;
      }
      case 'suspicious_js_execution': {
        if (input.jsChallengeOk === false) {
          pushSignal('suspicious_js_execution', 'medium', 'Challenge eksekusi JavaScript SDK gagal atau dilewati');
        }
        break;
      }
      case 'abnormal_traffic_spikes': {
        const unitKey = input.adUnitId || input.linkId || '';
        if (unitKey) {
          const { count, exceeded } = checkAndRecordRateWindow(
            `spike:${unitKey}`,
            rule.rateLimitWindowSec || 60,
            rule.rateLimitMax || 45
          );
          if (exceeded) {
            throttledUnit = true;
            unitThrottleState.set(unitKey, {
              throttledUntilMs: nowMs + 10 * 60 * 1000,
              reason: `Lonjakan trafik unit (${count} req/${rule.rateLimitWindowSec || 60}s)`,
              triggeredAt: createdAt,
            });
            pushSignal('abnormal_traffic_spikes', 'medium', `Lonjakan trafik abnormal pada unit (${count} req/${rule.rateLimitWindowSec}s)`);
          }
        }
        break;
      }
      case 'repeated_clicks_suspicious_session': {
        if (input.eventScope === 'ad_click' && sessionId) {
          const prev = suspiciousSessionMemory.get(sessionId);
          if (prev && nowMs - prev.updatedAt < 15 * 60 * 1000 && prev.score >= 30) {
            pushSignal('repeated_clicks_suspicious_session', 'high', 'Klik berulang berasal dari sesi yang sudah ditandai mencurigakan');
          }
        }
        break;
      }
      case 'invalid_advertising_requests': {
        if (input.extraFlags?.invalidAdRequest) {
          pushSignal('invalid_advertising_requests', 'high', String(input.extraFlags.invalidReason || 'Permintaan iklan tidak valid'));
        }
        break;
      }
      default:
        break;
    }
  }

  // Corroboration & False-Positive Protection:
  // If ONLY network hints (proxy_vpn_risk / datacenter_traffic) fired with NO behavioral/bot/integrity signals,
  // cap score at <= 28 so legitimate VPN users are NEVER blocked or unfairly penalized.
  const nonNetworkSignals = matchedSignals.filter(
    (s) => s.ruleKey !== 'proxy_vpn_risk' && s.ruleKey !== 'datacenter_traffic'
  );
  let rawScore = matchedSignals.reduce((acc, s) => acc + s.weightApplied, 0);
  if (nonNetworkSignals.length === 0 && matchedSignals.length > 0) {
    rawScore = Math.min(28, rawScore);
  }
  const riskScore = Math.max(0, Math.min(100, rawScore));
  const riskCategory = computeRiskCategory(riskScore);

  if (riskScore >= 30 && sessionId) {
    const prev = suspiciousSessionMemory.get(sessionId);
    suspiciousSessionMemory.set(sessionId, {
      score: Math.max(riskScore, prev?.score || 0),
      count: (prev?.count || 0) + 1,
      updatedAt: nowMs,
    });
  }

  const isValid = riskCategory === 'valid';
  const isSuspicious = riskCategory === 'suspicious';
  const isHighRisk = riskCategory === 'high_risk';

  let validationStatus: ValidationStatus = 'validated';
  let decision: FraudDecision = 'allow';
  if (isHighRisk) {
    validationStatus = 'rejected';
    decision = input.eventScope === 'ad_serve' ? 'fallback_non_billable' : 'reject';
  } else if (isSuspicious) {
    validationStatus = 'pending_validation';
    decision = 'escrow_hold';
  }

  const detectionReasons = matchedSignals.map((s) => s.ruleKey);
  const primaryReason = matchedSignals[0]?.reason || (isValid ? 'valid_traffic' : 'risk_threshold_exceeded');

  return {
    validationId: `val_${nowMs.toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    assessmentId: `asm_${nowMs.toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    nonce,
    idempotencyKey,
    ipHash,
    sessionId,
    riskScore,
    riskCategory,
    validationStatus,
    decision,
    isValid,
    isSuspicious,
    isHighRisk,
    isBot: botFlag || headlessFlag,
    shouldServeFallback: isHighRisk && input.eventScope === 'ad_serve',
    escrowHold: isSuspicious,
    throttledUnit,
    replayBlocked,
    signatureValid,
    primaryReason,
    detectionReasons,
    matchedSignals,
    vpnOrProxyFlag,
    datacenterFlag,
    headlessFlag,
    corroboratedSignals: nonNetworkSignals.length,
    expiresAt,
    createdAt,
  };
}

export function buildTrafficValidationParentInput(
  evalResult: TrafficEvaluationResult,
  input: TrafficEvaluationInput
) {
  return {
    id: evalResult.validationId,
    nonce: evalResult.nonce,
    idempotencyKey: evalResult.idempotencyKey,
    eventScope: input.eventScope,
    trafficSource: input.trafficSource,
    publisherId: String(input.publisherId || ''),
    websiteId: String(input.websiteId || ''),
    adUnitId: String(input.adUnitId || ''),
    campaignId: String(input.campaignId || ''),
    advertiserId: String(input.advertiserId || ''),
    linkId: String(input.linkId || ''),
    sessionId: evalResult.sessionId,
    ipHash: evalResult.ipHash,
    country: String(input.country || 'ID'),
    device: String(input.device || 'desktop'),
    referrerDomain: normalizeHost(String(input.referrer || '')),
    signatureValid: evalResult.signatureValid,
    replayBlocked: evalResult.replayBlocked,
    riskScore: evalResult.riskScore,
    riskCategory: evalResult.riskCategory,
    validationStatus: evalResult.validationStatus,
    decision: evalResult.decision,
    detectionReasons: evalResult.detectionReasons,
    metadata: { primaryReason: evalResult.primaryReason },
    expiresAt: evalResult.expiresAt,
    createdAt: evalResult.createdAt,
  };
}

export async function recordAntiFraudEvaluation(params: {
  evalResult: TrafficEvaluationResult;
  input: TrafficEvaluationInput;
  platformStore: Record<string, any>;
  pgDb?: { query: (text: string, params?: any[]) => Promise<any> };
  hasDatabaseUrl?: boolean;
  advertiserCostUsd?: number;
  publisherShareUsd?: number;
  isFallbackAd?: boolean;
  prePersistedValidationId?: string;
  onNotify?: (event: {
    triggerType:
      | 'publisher_spike'
      | 'campaign_invalid_traffic'
      | 'investigation_opened'
      | 'fraud_confirmed'
      | 'revenue_held'
      | 'revenue_released'
      | 'blacklist_updated';
    publisherId?: string;
    advertiserId?: string;
    campaignId?: string;
    adUnitId?: string;
    amountUsd?: number;
    reason?: string;
  }) => void;
}): Promise<void> {
  const { evalResult, input, platformStore, pgDb, hasDatabaseUrl, onNotify } = params;
  ensureAntiFraudStoreState(platformStore);
  const pubId = String(input.publisherId || '');
  const cmpId = String(input.campaignId || '');
  const advId = String(input.advertiserId || '');
  const unitId = String(input.adUnitId || '');
  const advCost = Number(Number(params.advertiserCostUsd || 0).toFixed(6));
  const pubShare = Number(Number(params.publisherShareUsd || 0).toFixed(6));

  const valRec = {
    id: params.prePersistedValidationId || evalResult.validationId,
    nonce: evalResult.nonce,
    idempotencyKey: evalResult.idempotencyKey,
    eventScope: input.eventScope,
    trafficSource: input.trafficSource,
    publisherId: pubId,
    websiteId: String(input.websiteId || ''),
    adUnitId: unitId,
    campaignId: cmpId,
    advertiserId: advId,
    linkId: String(input.linkId || ''),
    sessionId: evalResult.sessionId,
    ipHash: evalResult.ipHash,
    country: String(input.country || 'ID'),
    device: String(input.device || 'desktop'),
    referrerDomain: normalizeHost(String(input.referrer || '')),
    signatureValid: evalResult.signatureValid,
    replayBlocked: evalResult.replayBlocked,
    riskScore: evalResult.riskScore,
    riskCategory: evalResult.riskCategory,
    validationStatus: evalResult.validationStatus,
    decision: evalResult.decision,
    detectionReasons: evalResult.detectionReasons,
    expiresAt: evalResult.expiresAt,
    createdAt: evalResult.createdAt,
  };
  platformStore.trafficValidations.unshift(valRec);
  if (platformStore.trafficValidations.length > 2000) platformStore.trafficValidations.length = 2000;

  const asmRec = {
    id: evalResult.assessmentId,
    validationId: evalResult.validationId,
    riskScore: evalResult.riskScore,
    riskCategory: evalResult.riskCategory,
    primaryReason: evalResult.primaryReason,
    matchedSignals: evalResult.matchedSignals,
    corroboratedSignals: evalResult.corroboratedSignals,
    vpnOrProxyFlag: evalResult.vpnOrProxyFlag,
    datacenterFlag: evalResult.datacenterFlag,
    headlessFlag: evalResult.headlessFlag,
    botFlag: evalResult.isBot,
    throttledUnit: evalResult.throttledUnit,
    sessionId: evalResult.sessionId,
    ipHash: evalResult.ipHash,
    expiresAt: evalResult.expiresAt,
    createdAt: evalResult.createdAt,
  };
  platformStore.trafficRiskAssessments.unshift(asmRec);
  if (platformStore.trafficRiskAssessments.length > 2000) platformStore.trafficRiskAssessments.length = 2000;

  const pendingFraudEvents: Array<Record<string, any>> = [];
  if (evalResult.matchedSignals.length > 0 && evalResult.riskScore >= 30) {
    for (const sig of evalResult.matchedSignals.slice(0, 3)) {
      const fe = {
        id: `fev_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
        validationId: valRec.id,
        signalType: sig.ruleKey,
        severity: sig.severity,
        riskScore: evalResult.riskScore,
        publisherId: pubId,
        websiteId: String(input.websiteId || ''),
        adUnitId: unitId,
        campaignId: cmpId,
        advertiserId: advId,
        trafficSource: input.trafficSource,
        sessionId: evalResult.sessionId,
        ipHash: evalResult.ipHash,
        country: String(input.country || 'ID'),
        actionTaken: evalResult.decision,
        reason: sig.reason,
        evidence: sig.evidence || {},
        reviewStatus: 'open',
        expiresAt: evalResult.expiresAt,
        createdAt: evalResult.createdAt,
      };
      platformStore.fraudEvents.unshift(fe);
      if (platformStore.fraudEvents.length > 2000) platformStore.fraudEvents.length = 2000;
      pendingFraudEvents.push(fe);
    }
  }

  let pendingImpValidation: Record<string, any> | null = null;
  let pendingClickValidation: Record<string, any> | null = null;
  if (input.eventScope === 'ad_impression') {
    const iv = {
      id: `impv_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      validationId: valRec.id,
      idempotencyKey: evalResult.idempotencyKey,
      publisherId: pubId,
      websiteId: String(input.websiteId || ''),
      adUnitId: unitId,
      campaignId: cmpId,
      advertiserId: advId,
      adFormat: String(input.adFormat || 'display_banner'),
      sessionId: evalResult.sessionId,
      ipHash: evalResult.ipHash,
      viewMs: Number(input.viewMs || 0),
      viewportVisible: input.viewportVisible !== false,
      riskScore: evalResult.riskScore,
      status: evalResult.validationStatus,
      fraudReason: evalResult.primaryReason,
      advertiserCostUsd: evalResult.isValid ? advCost : 0,
      publisherShareUsd: evalResult.isValid ? pubShare : 0,
      isFallbackAd: Boolean(params.isFallbackAd),
      expiresAt: evalResult.expiresAt,
      createdAt: evalResult.createdAt,
    };
    platformStore.impressionValidations.unshift(iv);
    if (platformStore.impressionValidations.length > 1500) platformStore.impressionValidations.length = 1500;
    pendingImpValidation = iv;
  } else if (input.eventScope === 'ad_click' || input.eventScope === 'short_link' || input.eventScope === 'direct_link') {
    const cv = {
      id: `clkv_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      validationId: valRec.id,
      idempotencyKey: evalResult.idempotencyKey,
      clickScope: input.eventScope,
      publisherId: pubId,
      websiteId: String(input.websiteId || ''),
      adUnitId: unitId,
      linkId: String(input.linkId || ''),
      campaignId: cmpId,
      advertiserId: advId,
      sessionId: evalResult.sessionId,
      ipHash: evalResult.ipHash,
      clickDelayMs: Number(input.clickDelayMs || 0),
      riskScore: evalResult.riskScore,
      status: evalResult.validationStatus,
      fraudReason: evalResult.primaryReason,
      advertiserCostUsd: evalResult.isValid ? advCost : 0,
      publisherShareUsd: evalResult.isValid ? pubShare : 0,
      expiresAt: evalResult.expiresAt,
      createdAt: evalResult.createdAt,
    };
    platformStore.clickValidations.unshift(cv);
    if (platformStore.clickValidations.length > 1500) platformStore.clickValidations.length = 1500;
    pendingClickValidation = cv;
  }

  // Update Publisher & Campaign quality projections
  if (pubId) {
    const pq = platformStore.publisherTrafficQuality[pubId] || {
      publisherId: pubId,
      totalEvents: 0,
      validEvents: 0,
      suspiciousEvents: 0,
      invalidEvents: 0,
      validImpressions: 0,
      invalidImpressions: 0,
      validClicks: 0,
      invalidClicks: 0,
      qualityScore: 100,
      avgRiskScore: 0,
      pendingRevenueUsd: 0,
      validatedRevenueUsd: 0,
      rejectedRevenueUsd: 0,
      throttled: false,
      throttleReason: '',
      lastEventAt: evalResult.createdAt,
      updatedAt: evalResult.createdAt,
    };
    pq.totalEvents += 1;
    if (evalResult.isValid) pq.validEvents += 1;
    else if (evalResult.isSuspicious) pq.suspiciousEvents += 1;
    else pq.invalidEvents += 1;
    if (input.eventScope === 'ad_impression') {
      if (evalResult.isValid) pq.validImpressions += 1;
      else pq.invalidImpressions += 1;
    } else if (input.eventScope === 'ad_click' || input.eventScope === 'short_link' || input.eventScope === 'direct_link') {
      if (evalResult.isValid) pq.validClicks += 1;
      else pq.invalidClicks += 1;
    }
    if (evalResult.escrowHold && pubShare > 0) {
      pq.pendingRevenueUsd = Number((Number(pq.pendingRevenueUsd || 0) + pubShare).toFixed(6));
    } else if (evalResult.isValid && pubShare > 0) {
      pq.validatedRevenueUsd = Number((Number(pq.validatedRevenueUsd || 0) + pubShare).toFixed(6));
    } else if (evalResult.isHighRisk && pubShare > 0) {
      pq.rejectedRevenueUsd = Number((Number(pq.rejectedRevenueUsd || 0) + pubShare).toFixed(6));
    }
    pq.avgRiskScore = Number(
      ((Number(pq.avgRiskScore || 0) * Math.max(0, pq.totalEvents - 1) + evalResult.riskScore) / pq.totalEvents).toFixed(2)
    );
    pq.qualityScore = Number(Math.max(0, Math.min(100, (pq.validEvents / Math.max(1, pq.totalEvents)) * 100)).toFixed(2));
    if (evalResult.throttledUnit) {
      pq.throttled = true;
      pq.throttleReason = evalResult.primaryReason;
    }
    pq.lastEventAt = evalResult.createdAt;
    pq.updatedAt = evalResult.createdAt;
    platformStore.publisherTrafficQuality[pubId] = pq;
  }

  if (cmpId) {
    const cq = platformStore.campaignTrafficQuality[cmpId] || {
      campaignId: cmpId,
      advertiserId: advId,
      totalEvents: 0,
      validImpressions: 0,
      invalidImpressions: 0,
      validClicks: 0,
      invalidClicks: 0,
      suspiciousEvents: 0,
      qualityScore: 100,
      protectedSavingsUsd: 0,
      adjustedRefundUsd: 0,
      lastEventAt: evalResult.createdAt,
      updatedAt: evalResult.createdAt,
    };
    cq.totalEvents += 1;
    if (input.eventScope === 'ad_impression') {
      if (evalResult.isValid) cq.validImpressions += 1;
      else cq.invalidImpressions += 1;
    } else if (input.eventScope === 'ad_click') {
      if (evalResult.isValid) cq.validClicks += 1;
      else cq.invalidClicks += 1;
    }
    if (evalResult.isSuspicious) cq.suspiciousEvents += 1;
    if (!evalResult.isValid && advCost > 0) {
      cq.protectedSavingsUsd = Number((Number(cq.protectedSavingsUsd || 0) + advCost).toFixed(6));
    }
    const validTotal = cq.validImpressions + cq.validClicks;
    const allBillingEvents = validTotal + cq.invalidImpressions + cq.invalidClicks;
    cq.qualityScore = Number(
      Math.max(0, Math.min(100, allBillingEvents > 0 ? (validTotal / allBillingEvents) * 100 : 100)).toFixed(2)
    );
    cq.lastEventAt = evalResult.createdAt;
    cq.updatedAt = evalResult.createdAt;
    platformStore.campaignTrafficQuality[cmpId] = cq;
  }

  if (hasDatabaseUrl && pgDb) {
    try {
      let persistedParentId = String(params.prePersistedValidationId || '').trim();
      if (!persistedParentId) {
        const tvIns = await pgDb.query(
          `INSERT INTO traffic_validations (
            id, nonce, idempotency_key, event_scope, traffic_source, publisher_id, website_id, ad_unit_id,
            campaign_id, advertiser_id, link_id, session_id, ip_hash, country, device, referrer_domain,
            signature_valid, replay_blocked, risk_score, risk_category, validation_status, decision,
            detection_reasons, metadata, expires_at, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23::jsonb,$24::jsonb,$25,$26)
          ON CONFLICT DO NOTHING
          RETURNING id`,
          [
            valRec.id, valRec.nonce, valRec.idempotencyKey, valRec.eventScope, valRec.trafficSource,
            valRec.publisherId, valRec.websiteId, valRec.adUnitId, valRec.campaignId, valRec.advertiserId,
            valRec.linkId, valRec.sessionId, valRec.ipHash, valRec.country, valRec.device, valRec.referrerDomain,
            valRec.signatureValid, valRec.replayBlocked, valRec.riskScore, valRec.riskCategory,
            valRec.validationStatus, valRec.decision, JSON.stringify(valRec.detectionReasons),
            JSON.stringify({ primaryReason: evalResult.primaryReason }), valRec.expiresAt, valRec.createdAt,
          ]
        );
        if (tvIns?.rows?.length > 0 && tvIns.rows[0]?.id) {
          persistedParentId = String(tvIns.rows[0].id);
        } else {
          const tvExisting = await pgDb.query(
            `SELECT id FROM traffic_validations WHERE id = $1 OR idempotency_key = $2 LIMIT 1`,
            [valRec.id, valRec.idempotencyKey]
          );
          if (tvExisting?.rows?.length > 0 && tvExisting.rows[0]?.id) {
            persistedParentId = String(tvExisting.rows[0].id);
          }
        }
      }

      if (persistedParentId) {
        await pgDb.query(
          `INSERT INTO traffic_risk_assessments (
            id, validation_id, risk_score, risk_category, primary_reason, matched_signals, corroborated_signals,
            vpn_or_proxy_flag, datacenter_flag, headless_flag, bot_flag, throttled_unit, session_id, ip_hash, expires_at, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
          ON CONFLICT (id) DO NOTHING`,
          [
            asmRec.id, persistedParentId, asmRec.riskScore, asmRec.riskCategory, asmRec.primaryReason,
            JSON.stringify(asmRec.matchedSignals), asmRec.corroboratedSignals, asmRec.vpnOrProxyFlag,
            asmRec.datacenterFlag, asmRec.headlessFlag, asmRec.botFlag, asmRec.throttledUnit,
            asmRec.sessionId, asmRec.ipHash, asmRec.expiresAt, asmRec.createdAt,
          ]
        );

        for (const fe of pendingFraudEvents) {
          await pgDb.query(
            `INSERT INTO fraud_events (
              id, validation_id, signal_type, severity, risk_score, publisher_id, website_id, ad_unit_id,
              campaign_id, advertiser_id, traffic_source, session_id, ip_hash, country, action_taken,
              reason, evidence_json, review_status, expires_at, created_at
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18,$19,$20)
            ON CONFLICT (id) DO NOTHING`,
            [
              fe.id, persistedParentId, fe.signalType, fe.severity, fe.riskScore, fe.publisherId, fe.websiteId,
              fe.adUnitId, fe.campaignId, fe.advertiserId, fe.trafficSource, fe.sessionId, fe.ipHash,
              fe.country, fe.actionTaken, fe.reason, JSON.stringify(fe.evidence), fe.reviewStatus,
              fe.expiresAt, fe.createdAt,
            ]
          );
        }

        if (pendingImpValidation) {
          const iv = pendingImpValidation;
          await pgDb.query(
            `INSERT INTO impression_validations (
              id, validation_id, idempotency_key, publisher_id, website_id, ad_unit_id, campaign_id, advertiser_id,
              ad_format, session_id, ip_hash, view_ms, viewport_visible, risk_score, status, fraud_reason,
              advertiser_cost_usd, publisher_share_usd, is_fallback_ad, expires_at, created_at
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
            ON CONFLICT (idempotency_key) DO NOTHING`,
            [
              iv.id, persistedParentId, iv.idempotencyKey, iv.publisherId, iv.websiteId, iv.adUnitId, iv.campaignId, iv.advertiserId,
              iv.adFormat, iv.sessionId, iv.ipHash, iv.viewMs, iv.viewportVisible, iv.riskScore, iv.status, iv.fraudReason,
              iv.advertiserCostUsd, iv.publisherShareUsd, iv.isFallbackAd, iv.expiresAt, iv.createdAt,
            ]
          );
        }

        if (pendingClickValidation) {
          const cv = pendingClickValidation;
          await pgDb.query(
            `INSERT INTO click_validations (
              id, validation_id, idempotency_key, click_scope, publisher_id, website_id, ad_unit_id, link_id,
              campaign_id, advertiser_id, session_id, ip_hash, click_delay_ms, risk_score, status, fraud_reason,
              advertiser_cost_usd, publisher_share_usd, expires_at, created_at
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
            ON CONFLICT (idempotency_key) DO NOTHING`,
            [
              cv.id, persistedParentId, cv.idempotencyKey, cv.clickScope, cv.publisherId, cv.websiteId, cv.adUnitId, cv.linkId,
              cv.campaignId, cv.advertiserId, cv.sessionId, cv.ipHash, cv.clickDelayMs, cv.riskScore, cv.status, cv.fraudReason,
              cv.advertiserCostUsd, cv.publisherShareUsd, cv.expiresAt, cv.createdAt,
            ]
          );
        }
      }
    } catch (afDbErr: any) {
      console.error('[af-db] Failed to persist anti-fraud validation sequence:', afDbErr?.message || afDbErr);
    }
  }

  // Trigger automated safeguard notifications
  if (evalResult.throttledUnit && pubId) {
    onNotify?.({
      triggerType: 'publisher_spike',
      publisherId: pubId,
      adUnitId: unitId,
      reason: evalResult.primaryReason,
    });
  }
  if (evalResult.escrowHold && pubId && pubShare > 0) {
    onNotify?.({
      triggerType: 'revenue_held',
      publisherId: pubId,
      adUnitId: unitId,
      amountUsd: pubShare,
      reason: evalResult.primaryReason,
    });
  }
  if (evalResult.isHighRisk && advId && cmpId) {
    onNotify?.({
      triggerType: 'campaign_invalid_traffic',
      advertiserId: advId,
      campaignId: cmpId,
      amountUsd: advCost,
      reason: evalResult.primaryReason,
    });
  }
}

const notifCooldownCache = new Map<string, number>();

export function dispatchAntiFraudNotification(params: {
  triggerType:
    | 'publisher_spike'
    | 'campaign_invalid_traffic'
    | 'investigation_opened'
    | 'fraud_confirmed'
    | 'revenue_held'
    | 'revenue_released'
    | 'blacklist_updated';
  platformStore: Record<string, any>;
  publisherId?: string;
  advertiserId?: string;
  campaignId?: string;
  adUnitId?: string;
  amountUsd?: number;
  reason?: string;
  pgUpsertNotification?: (item: Record<string, any>) => Promise<void>;
  broadcastRealtime?: (target: 'all' | 'admin' | `user:${string}`, type: string, data: any) => void;
  dedupWindowMs?: number;
}): Record<string, any>[] {
  const { triggerType, platformStore, pgUpsertNotification, broadcastRealtime } = params;
  const now = new Date().toISOString();
  const dedupMs = params.dedupWindowMs ?? (
    triggerType === 'publisher_spike' || triggerType === 'revenue_held' || triggerType === 'campaign_invalid_traffic'
      ? 5 * 60 * 1000
      : 0
  );
  const dedupKey = `${triggerType}:${params.publisherId || ''}:${params.advertiserId || ''}:${params.campaignId || ''}:${params.adUnitId || ''}`;
  if (dedupMs > 0) {
    const prev = notifCooldownCache.get(dedupKey);
    if (prev && Date.now() - prev < dedupMs) return [];
    notifCooldownCache.set(dedupKey, Date.now());
  }

  platformStore.notifications = platformStore.notifications || {};
  const created: Record<string, any>[] = [];
  const amtText = params.amountUsd && params.amountUsd > 0 ? `$${Number(params.amountUsd).toFixed(4)}` : '';
  const reasonText = sanitizeTelemetryText(params.reason || '', 240);

  const pushNotif = (opts: {
    userId: string;
    roleContext: 'publisher' | 'advertiser' | 'admin';
    type: string;
    title: string;
    message: string;
    targetTab: string;
    relatedId?: string;
  }) => {
    const nid = `ntf_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const rec = {
      id: nid,
      userId: opts.userId,
      roleContext: opts.roleContext,
      type: opts.type,
      category: 'anti_fraud',
      title: opts.title,
      message: opts.message,
      targetTab: opts.targetTab,
      relatedId: opts.relatedId || '',
      isRead: false,
      createdAt: now,
    };
    platformStore.notifications[nid] = rec;
    created.push(rec);
    if (pgUpsertNotification) {
      void pgUpsertNotification(rec).catch(() => {});
    }
    if (broadcastRealtime) {
      const channel: 'admin' | `user:${string}` = opts.userId === 'admin' ? 'admin' : `user:${opts.userId}`;
      broadcastRealtime(channel, 'notification:created', rec);
    }
  };

  if (triggerType === 'publisher_spike') {
    if (params.publisherId) {
      pushNotif({
        userId: params.publisherId,
        roleContext: 'publisher',
        type: 'warning',
        title: 'Lonjakan Trafik Mencurigakan Terdeteksi',
        message: `Ad Unit ${params.adUnitId || '-'} mengalami throttle sementara untuk melindungi kualitas trafik Anda (${reasonText || 'spike'}).`,
        targetTab: 'traffic_quality',
        relatedId: params.adUnitId,
      });
    }
    pushNotif({
      userId: 'admin',
      roleContext: 'admin',
      type: 'warning',
      title: 'Alert: Spike Trafik Publisher',
      message: `Publisher ${params.publisherId || '-'} · Unit ${params.adUnitId || '-'} di-throttle sementara (${reasonText || 'abnormal_traffic_spikes'}).`,
      targetTab: 'anti_fraud_center',
      relatedId: params.adUnitId,
    });
  } else if (triggerType === 'campaign_invalid_traffic') {
    if (params.advertiserId) {
      pushNotif({
        userId: params.advertiserId,
        roleContext: 'advertiser',
        type: 'info',
        title: 'Proteksi Kampanye: Aktivitas Invalid Diblokir',
        message: `Sistem anti-fraud memblokir trafik berisiko tinggi pada kampanye ${params.campaignId || '-'}${amtText ? ` dan menghemat ${amtText}` : ''}.`,
        targetTab: 'traffic_quality',
        relatedId: params.campaignId,
      });
    }
  } else if (triggerType === 'investigation_opened') {
    if (params.publisherId) {
      pushNotif({
        userId: params.publisherId,
        roleContext: 'publisher',
        type: 'warning',
        title: 'Investigasi Kualitas Trafik Dibuka',
        message: `Tim Compliance sedang meninjau pola trafik pada akun/unit Anda: ${reasonText || 'Peninjauan kualitas trafik'}.`,
        targetTab: 'traffic_quality',
        relatedId: params.adUnitId || params.publisherId,
      });
    }
    pushNotif({
      userId: 'admin',
      roleContext: 'admin',
      type: 'info',
      title: 'Investigasi Fraud Baru Dibuka',
      message: `Kasus investigasi dibuka untuk ${params.publisherId || params.campaignId || 'target'} (${reasonText || '-'}).`,
      targetTab: 'anti_fraud_center',
      relatedId: params.publisherId || params.campaignId,
    });
  } else if (triggerType === 'fraud_confirmed') {
    if (params.publisherId) {
      pushNotif({
        userId: params.publisherId,
        roleContext: 'publisher',
        type: 'error',
        title: 'Konfirmasi Aktivitas Tidak Valid',
        message: `Pendapatan tertahan${amtText ? ` (${amtText})` : ''} ditolak setelah tinjauan manual (${reasonText || 'invalid_traffic'}).`,
        targetTab: 'traffic_quality',
        relatedId: params.adUnitId,
      });
    }
    if (params.advertiserId) {
      pushNotif({
        userId: params.advertiserId,
        roleContext: 'advertiser',
        type: 'success',
        title: 'Perlindungan Dana Kampanye: Penyesuaian Diterapkan',
        message: `Trafik tidak valid dikonfirmasi tidak ditagihkan${amtText ? ` (penyesuaian ${amtText})` : ''} untuk kampanye ${params.campaignId || '-'}.`,
        targetTab: 'traffic_quality',
        relatedId: params.campaignId,
      });
    }
  } else if (triggerType === 'revenue_held') {
    if (params.publisherId) {
      pushNotif({
        userId: params.publisherId,
        roleContext: 'publisher',
        type: 'warning',
        title: 'Pendapatan Ditahan Sementara (Escrow Validasi)',
        message: `Sebesar ${amtText || 'pendapatan'} sedang diverifikasi di saldo escrow karena sinyal trafik mencurigakan (${reasonText || 'validasi otomatis'}).`,
        targetTab: 'traffic_quality',
        relatedId: params.adUnitId,
      });
    }
  } else if (triggerType === 'revenue_released') {
    if (params.publisherId) {
      pushNotif({
        userId: params.publisherId,
        roleContext: 'publisher',
        type: 'success',
        title: 'Pendapatan Escrow Dirilis ke Saldo Tersedia',
        message: `Sebesar ${amtText || 'pendapatan'} telah lolos validasi dan masuk ke Available Balance Anda (${reasonText || 'disetujui admin'}).`,
        targetTab: 'traffic_quality',
        relatedId: params.adUnitId,
      });
    }
  } else if (triggerType === 'blacklist_updated') {
    pushNotif({
      userId: 'admin',
      roleContext: 'admin',
      type: 'info',
      title: 'Daftar Blacklist Anti-Fraud Diperbarui',
      message: `Perubahan aturan blacklist diterapkan: ${reasonText || 'entri diperbarui'}.`,
      targetTab: 'anti_fraud_center',
    });
  }

  return created;
}

export function pruneExpiredAntiFraudStoreRecords(platformStore: Record<string, any>): number {
  const nowMs = Date.now();
  let removed = 0;
  const arrayKeys = [
    'trafficValidations',
    'trafficRiskAssessments',
    'fraudEvents',
    'impressionValidations',
    'clickValidations',
  ] as const;

  for (const key of arrayKeys) {
    const arr = platformStore[key];
    if (!Array.isArray(arr)) continue;
    const before = arr.length;
    platformStore[key] = arr.filter((item: any) => {
      if (!item?.expiresAt) return true;
      const exp = new Date(item.expiresAt).getTime();
      return Number.isNaN(exp) || exp > nowMs;
    });
    removed += before - platformStore[key].length;
  }
  return removed;
}
