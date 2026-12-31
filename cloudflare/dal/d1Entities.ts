// Complete D1 Entity Repository & DTO Mappers (All 66 Core + 10 Analytics Domain Tables)
// Preserves exact JSON DTO contracts expected by the React frontend without PostgreSQL/pg dependencies.

import type { D1DatabaseLike } from "../money";
import { fromD1SafeBigInt, parseDecimalToScaledBigInt, toD1SafeNumber } from "../money";
import type { WorkerEnv } from "../router";

export function safeJsonParse<T = Record<string, unknown>>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === "object") return raw as T;
  try {
    return JSON.parse(String(raw)) as T;
  } catch {
    return fallback;
  }
}

export function microToUsd(raw: unknown): number {
  try {
    const b = fromD1SafeBigInt(raw, { allowNegative: true });
    return Number((Number(b) / 1_000_000).toFixed(6));
  } catch {
    const n = Number(raw || 0);
    return Number.isFinite(n) ? Number((n / 1_000_000).toFixed(6)) : 0;
  }
}

export function usdToMicroNum(raw: unknown): number {
  if (raw === null || raw === undefined || raw === "") return 0;
  try {
    const n = Number(raw);
    if (!Number.isFinite(n)) return 0;
    const micro = parseDecimalToScaledBigInt(n.toFixed(6), 6, { allowNegative: true });
    return toD1SafeNumber(micro, { allowNegative: true });
  } catch {
    return 0;
  }
}

export function msToIso(raw: unknown): string {
  const ms = Number(raw || 0);
  if (!Number.isFinite(ms) || ms <= 0) return "";
  return new Date(ms).toISOString();
}

export async function kvGet<T>(db: D1DatabaseLike, key: string, fallback: T): Promise<T> {
  const row = await db
    .prepare(`SELECT value FROM platform_state_kv WHERE key = ? LIMIT 1`)
    .bind(key)
    .first<{ value: string }>()
    .catch(() => null);
  if (!row?.value) return fallback;
  return safeJsonParse<T>(row.value, fallback);
}

export async function kvSet(db: D1DatabaseLike, key: string, value: unknown): Promise<void> {
  await db
    .prepare(
      `INSERT INTO platform_state_kv (key, value, updated_at_ms)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at_ms = excluded.updated_at_ms`,
    )
    .bind(key, JSON.stringify(value), Date.now())
    .all();
}

export async function kvListPrefix<T>(
  db: D1DatabaseLike,
  prefix: string,
): Promise<Array<{ key: string; value: T; updatedAtMs: number }>> {
  const res = await db
    .prepare(`SELECT key, value, updated_at_ms FROM platform_state_kv WHERE key LIKE ?`)
    .bind(`${prefix}%`)
    .all<{ key: string; value: string; updated_at_ms: number }>()
    .catch(() => ({ results: [] }));
  return (res.results ?? []).map((r) => ({
    key: r.key,
    value: safeJsonParse<T>(r.value, {} as T),
    updatedAtMs: Number(r.updated_at_ms || 0),
  }));
}

export function broadcastRealtime(
  env: WorkerEnv,
  ctx: ExecutionContext | undefined,
  target: string,
  type: string,
  data: Record<string, unknown>,
): void {
  if (!env.REALTIME_HUB || !env.REALTIME_INTERNAL_SECRET) return;
  const hubName =
    env.APP_RUNTIME_ENV === "staging" ? "shortlinku-staging-global" : "shortlinku-global";
  const stub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName(hubName));
  const p = stub
    .fetch("https://realtime.internal/broadcast", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-sl-internal-secret": env.REALTIME_INTERNAL_SECRET,
      },
      body: JSON.stringify({ target, type, data }),
    })
    .catch(() => undefined);
  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(p);
  }
}

export function rowToUserDto(r: Record<string, unknown>): Record<string, unknown> {
  const extra = safeJsonParse<Record<string, unknown>>(r.extra_data, {});
  const dto: Record<string, unknown> = {
    ...extra,
    uid: String(r.uid || ""),
    username: String(r.username || ""),
    email: String(r.email || ""),
    fullName: String(r.full_name || ""),
    role: String(r.role || "publisher"),
    adminSubRole: r.admin_sub_role ? String(r.admin_sub_role) : undefined,
    activeWorkspace: r.active_workspace ? String(r.active_workspace) : undefined,
    status: String(r.status || "active"),
    accountStatus: String(r.account_status || r.status || "active"),
    deletionStatus: String(r.deletion_status || "none"),
    availableBalance: microToUsd(r.available_balance_micro),
    pendingBalance: microToUsd(r.pending_balance_micro),
    escrowBalance: microToUsd(r.escrow_balance_micro),
    totalPaid: microToUsd(r.total_paid_micro),
    totalEarnings: microToUsd(r.total_earnings_micro),
    advertiserBalance: microToUsd(r.advertiser_balance_micro),
    promoCreditBalance: microToUsd(r.promo_credit_balance_micro),
    referralCode: String(r.referral_code || ""),
    referredBy: r.referred_by ? String(r.referred_by) : undefined,
    country: String(r.country || "Indonesia"),
    phone: String(r.phone || ""),
    avatarUrl: String(r.avatar_url || ""),
    avatarDataUrl: r.avatar_data_url ? String(r.avatar_data_url) : undefined,
    customCpmOverride: microToUsd(r.custom_cpm_override_micro),
    identityVerified: Boolean(r.identity_verified),
    identityVerificationStatus: String(r.identity_verification_status || "unverified"),
    identityVerifiedAt: msToIso(r.identity_verified_at_ms) || undefined,
    identityVerificationId: r.identity_verification_id ? String(r.identity_verification_id) : undefined,
    identityReviewedByType: r.identity_reviewed_by_type ? String(r.identity_reviewed_by_type) : undefined,
    identityRejectionReason: r.identity_rejection_reason ? String(r.identity_rejection_reason) : undefined,
    emailVerified: Boolean(r.email_verified),
    emailVerifiedAt: msToIso(r.email_verified_at_ms) || undefined,
    violationCount: Number(r.violation_count || 0),
    suspendDays: Number(r.suspend_days || 0),
    suspendedUntil: msToIso(r.suspended_until_ms) || undefined,
    banType: String(r.ban_type || ""),
    moderationReason: String(r.moderation_reason || ""),
    sessionEpoch: Number(r.session_epoch || 1),
    lowBalanceThreshold: microToUsd(r.low_balance_threshold_micro || 10_000_000),
    lowBalanceAlertEnabled: Boolean(r.low_balance_alert_enabled),
    premiumPlanId: r.premium_plan_id ? String(r.premium_plan_id) : undefined,
    premiumExpiresAt: msToIso(r.premium_expires_at_ms) || undefined,
    profileCompleted: Boolean(r.profile_completed),
    profileCompletedAt: msToIso(r.profile_completed_at_ms) || undefined,
    authProvider: String(r.auth_provider || ""),
    oauthProvider: String(r.oauth_provider || ""),
    createdAt: msToIso(r.created_at_ms) || new Date().toISOString(),
    updatedAt: msToIso(r.updated_at_ms) || new Date().toISOString(),
  };
  // Strip sensitive password_hash from DTO responses
  delete dto.passwordHash;
  delete dto.password_hash;
  return dto;
}

export function rowToShortLinkDto(r: Record<string, unknown>): Record<string, unknown> {
  const extra = safeJsonParse<Record<string, unknown>>(r.extra_data, {});
  return {
    ...extra,
    id: String(r.id),
    userId: String(r.user_id),
    slug: String(r.slug),
    originalUrl: String(r.original_url),
    title: r.title ? String(r.title) : "",
    redirectMode: String(r.redirect_mode || "timer"),
    status: String(r.status || "active"),
    securityStatus: String(r.security_status || "clean"),
    hasPassword: Boolean(r.has_password),
    totalClicks: Number(r.total_clicks || 0),
    validClicks: Number(r.valid_clicks || 0),
    earnings: microToUsd(r.earnings_micro),
    expiresAt: msToIso(r.expires_at_ms) || undefined,
    countryRules: safeJsonParse(r.country_rules, []),
    deviceRules: safeJsonParse(r.device_rules, []),
    createdAt: msToIso(r.created_at_ms) || new Date().toISOString(),
    updatedAt: msToIso(r.updated_at_ms) || new Date().toISOString(),
  };
}

export function rowToDirectLinkDto(r: Record<string, unknown>): Record<string, unknown> {
  const extra = safeJsonParse<Record<string, unknown>>(r.extra_data, {});
  return {
    ...extra,
    id: String(r.id),
    userId: String(r.user_id),
    code: String(r.code),
    websiteId: String(r.website_id || ""),
    websiteName: String(r.website_name || ""),
    destinationUrl: String(r.destination_url),
    mode: String(r.mode || "interstitial"),
    status: String(r.status || "active"),
    totalClicks: Number(r.total_clicks || 0),
    validClicks: Number(r.valid_clicks || 0),
    earnings: microToUsd(r.earnings_micro),
    expiresAt: msToIso(r.expires_at_ms) || undefined,
    createdAt: msToIso(r.created_at_ms) || new Date().toISOString(),
    updatedAt: msToIso(r.updated_at_ms) || new Date().toISOString(),
  };
}

export function rowToWebsiteDto(r: Record<string, unknown>): Record<string, unknown> {
  const extra = safeJsonParse<Record<string, unknown>>(r.extra_data, {});
  return {
    ...extra,
    id: String(r.id),
    userId: String(r.user_id),
    name: String(r.name || ""),
    domain: String(r.domain || ""),
    url: String(r.url || ""),
    category: String(r.category || "General"),
    verificationMethod: String(r.verification_method || "meta"),
    verificationToken: String(r.verification_token || ""),
    verificationStatus: String(r.verification_status || "pending"),
    rejectionReason: String(r.rejection_reason || ""),
    trackingEnabled: Boolean(r.tracking_enabled ?? true),
    webhookUrl: String(r.webhook_url || ""),
    createdAt: msToIso(r.created_at_ms) || new Date().toISOString(),
    updatedAt: msToIso(r.updated_at_ms) || new Date().toISOString(),
  };
}

export function rowToAdUnitDto(r: Record<string, unknown>): Record<string, unknown> {
  const extra = safeJsonParse<Record<string, unknown>>(r.extra_data, {});
  return {
    ...extra,
    id: String(r.id),
    userId: String(r.user_id),
    websiteId: String(r.website_id || ""),
    websiteName: String(r.website_name || ""),
    websiteDomain: String(r.website_domain || ""),
    name: String(r.name || ""),
    format: String(r.format || "banner"),
    size: String(r.size || "300x250"),
    category: String(r.category || "General"),
    status: String(r.status || "active"),
    approvalStatus: String(r.approval_status || "approved"),
    embedToken: String(r.embed_token || ""),
    codeVersion: Number(r.code_version || 1),
    impressions: Number(r.impressions || 0),
    validImpressions: Number(r.valid_impressions || 0),
    invalidImpressions: Number(r.invalid_impressions || 0),
    clicks: Number(r.clicks || 0),
    validClicks: Number(r.valid_clicks || 0),
    invalidClicks: Number(r.invalid_clicks || 0),
    fillRatePct: Number(r.fill_rate_pct || 0),
    earnings: microToUsd(r.earnings_micro),
    requestsCount: Number(r.requests_count || 0),
    servedCount: Number(r.served_count || 0),
    renderedCount: Number(r.rendered_count || 0),
    viewableImpressions: Number(r.viewable_impressions || 0),
    pageviewsCount: Number(r.pageviews_count || 0),
    videoStarts: Number(r.video_starts || 0),
    videoCompletions: Number(r.video_completions || 0),
    videoSkips: Number(r.video_skips || 0),
    interstitialCloses: Number(r.interstitial_closes || 0),
    nativeEngagements: Number(r.native_engagements || 0),
    createdAt: msToIso(r.created_at_ms) || new Date().toISOString(),
    updatedAt: msToIso(r.updated_at_ms) || new Date().toISOString(),
  };
}

export function rowToCampaignDto(r: Record<string, unknown>): Record<string, unknown> {
  const extra = safeJsonParse<Record<string, unknown>>(r.extra_data, {});
  return {
    ...extra,
    id: String(r.id),
    advertiserId: String(r.advertiser_id),
    name: String(r.name || ""),
    campaignObjective: String(r.campaign_objective || "traffic"),
    adType: String(r.ad_type || "banner"),
    bannerSize: String(r.banner_size || "300x250"),
    pricingModel: String(r.pricing_model || "cpm"),
    title: String(r.title || ""),
    description: String(r.description || ""),
    callToAction: String(r.call_to_action || "Pelajari Selengkapnya"),
    destinationUrl: String(r.destination_url || ""),
    imageUrl: String(r.image_url || ""),
    videoUrl: String(r.video_url || ""),
    videoOrientation: String(r.video_orientation || "landscape"),
    videoWidth: Number(r.video_width || 0),
    videoHeight: Number(r.video_height || 0),
    videoDurationSec: Number(r.video_duration_sec || 0),
    skipAfterSeconds: Number(r.skip_after_seconds || 5),
    closeAfterSeconds: Number(r.close_after_seconds || 0),
    allowCloseButton: Boolean(r.allow_close_button ?? true),
    status: String(r.status || "pending_review"),
    rejectionReason: String(r.rejection_reason || ""),
    bidRate: microToUsd(r.bid_rate_micro),
    maxBidCap: microToUsd(r.max_bid_cap_micro),
    dailyBudget: microToUsd(r.daily_budget_micro),
    totalBudget: microToUsd(r.total_budget_micro),
    spentBudget: microToUsd(r.spent_budget_micro),
    impressions: Number(r.impressions || 0),
    validClicks: Number(r.valid_clicks || 0),
    invalidImpressions: Number(r.invalid_impressions || 0),
    invalidClicks: Number(r.invalid_clicks || 0),
    conversions: Number(r.conversions || 0),
    priorityWeight: Number(r.priority_weight || 1),
    qualityScore: Number(r.quality_score || 100),
    geoTargetingMode: String(r.geo_targeting_mode || "all"),
    geoTargetCountries: safeJsonParse<string[]>(r.geo_target_countries, []),
    startDate: String(r.start_date || ""),
    endDate: String(r.end_date || ""),
    createdAt: msToIso(r.created_at_ms) || new Date().toISOString(),
    updatedAt: msToIso(r.updated_at_ms) || new Date().toISOString(),
  };
}

export function rowToWithdrawalDto(r: Record<string, unknown>): Record<string, unknown> {
  const extra = safeJsonParse<Record<string, unknown>>(r.extra_data, {});
  const acct = String(r.account_number || "");
  return {
    ...extra,
    id: String(r.id),
    userId: String(r.user_id),
    amountUsd: microToUsd(r.amount_micro),
    amountIdr: Number(r.amount_idr_minor || 0),
    method: String(r.method || ""),
    accountName: String(r.account_name || ""),
    accountNumber: acct.startsWith("enc:") ? "[TERENKRIPSI]" : acct,
    status: String(r.status || "pending"),
    balanceReturned: Boolean(r.balance_returned),
    receiptUrl: String(r.receipt_url || ""),
    adminNote: String(r.admin_note || ""),
    processedBy: String(r.processed_by || ""),
    kycVerificationId: String(r.kyc_verification_id || ""),
    createdAt: msToIso(r.created_at_ms) || new Date().toISOString(),
    updatedAt: msToIso(r.updated_at_ms) || new Date().toISOString(),
  };
}

export function rowToTopupDto(r: Record<string, unknown>): Record<string, unknown> {
  const extra = safeJsonParse<Record<string, unknown>>(r.extra_data, {});
  return {
    ...extra,
    id: String(r.id),
    userId: String(r.user_id),
    amountIdr: Number(r.amount_idr_minor || 0),
    amountUsd: microToUsd(r.amount_micro),
    method: String(r.method || ""),
    channel: String(r.channel || ""),
    paymentCode: String(r.payment_code || ""),
    referenceCode: String(r.reference_code || ""),
    status: String(r.status || "pending"),
    adminNote: String(r.admin_note || ""),
    createdAt: msToIso(r.created_at_ms) || new Date().toISOString(),
    updatedAt: msToIso(r.updated_at_ms) || new Date().toISOString(),
  };
}

export function rowToKycDto(r: Record<string, unknown>, includeSensitive = false): Record<string, unknown> {
  const extra = safeJsonParse<Record<string, unknown>>(r.extra_data, {});
  const rawNik = String(r.nik || "");
  const maskedNik = rawNik.startsWith("enc:")
    ? "****************"
    : rawNik.length >= 6
      ? `${rawNik.slice(0, 4)}********${rawNik.slice(-4)}`
      : rawNik;
  const createdMs = Number(r.created_at_ms || Date.now());
  const retentionExpiresMs = createdMs + 90 * 86_400_000;
  return {
    ...extra,
    id: String(r.id),
    userId: String(r.user_id),
    username: String(r.username || ""),
    email: String(r.email || ""),
    nik: includeSensitive && !rawNik.startsWith("enc:") ? rawNik : maskedNik,
    nikMasked: maskedNik,
    fullName: String(r.full_name || ""),
    birthDate: String(r.birth_date || ""),
    address: String(r.address || ""),
    ktpImageUrl: String(r.ktp_image_url || ""),
    selfieImageUrl: String(r.selfie_image_url || ""),
    status: String(r.status || "pending"),
    reviewedByType: String(r.reviewed_by_type || ""),
    reviewedById: String(r.reviewed_by_id || ""),
    reviewNote: String(r.review_note || ""),
    systemScore: Number(r.system_score || 0),
    systemDetectedSummary: String(r.system_detected_summary || ""),
    faceMatched: Boolean(r.face_matched),
    retentionExpiresAt: new Date(retentionExpiresMs).toISOString(),
    createdAt: msToIso(r.created_at_ms) || new Date().toISOString(),
    updatedAt: msToIso(r.updated_at_ms) || new Date().toISOString(),
  };
}

export const DEFAULT_PLATFORM_SETTINGS: Record<string, unknown> = {
  siteName: "Shortlinku",
  siteDescription: "Platform monetisasi tautan, direct link, dan jaringan iklan publisher-advertiser terpercaya.",
  maintenanceMode: false,
  maintenanceMessage: "Platform sedang menjalani pemeliharaan terjadwal. Silakan kembali beberapa saat lagi.",
  publisherRevenueSharePct: 70,
  minWithdrawalIdr: 50000,
  minWithdrawalUsd: 3.2,
  usdToIdrRate: 15800,
  minTopupIdr: 50000,
  maxTopupIdr: 100000000,
  midtransEnabled: true,
  xenditEnabled: true,
  paypalEnabled: true,
  bankTransferEnabled: true,
  autoModerationEnabled: true,
  autoSuspendEnabled: true,
  autoSuspendDays: 7,
  autoSuspendViolationThreshold: 5,
  autoBanEnabled: true,
  autoBanMode: "temporary",
  autoBanViolationThreshold: 12,
  authGoogleLoginEnabled: true,
  authGoogleRegisterEnabled: true,
  authEmailLoginEnabled: true,
  authEmailRegisterEnabled: true,
  authRequireEmailVerification: true,
  websiteMonetizationApprovedRequired: true,
  adSourcePriority: "shortlinku_first",
  kycProvider: "gemini_vision",
  kycMinFaceMatchScore: 60,
  kycMinOcrConfidence: 70,
  kycRequireFaceDetection: true,
  kycRequireConsistencyCheck: true,
  kycRequireTamperingCheck: true,
  kycRequireLivenessCheck: false,
  kycAllowManualResubmit: true,
  blockedDomains: "",
};

export const DEFAULT_COUNTRY_CPM_RATES = [
  { countryCode: "US", countryName: "United States", cpmRate: 4.5, cpcRate: 0.08, mobileMultiplier: 1.0, desktopMultiplier: 1.15 },
  { countryCode: "GB", countryName: "United Kingdom", cpmRate: 3.8, cpcRate: 0.07, mobileMultiplier: 1.0, desktopMultiplier: 1.1 },
  { countryCode: "AU", countryName: "Australia", cpmRate: 3.6, cpcRate: 0.065, mobileMultiplier: 1.0, desktopMultiplier: 1.1 },
  { countryCode: "SG", countryName: "Singapore", cpmRate: 2.9, cpcRate: 0.05, mobileMultiplier: 1.05, desktopMultiplier: 1.1 },
  { countryCode: "ID", countryName: "Indonesia", cpmRate: 1.65, cpcRate: 0.025, mobileMultiplier: 1.0, desktopMultiplier: 1.05 },
  { countryCode: "MY", countryName: "Malaysia", cpmRate: 1.85, cpcRate: 0.03, mobileMultiplier: 1.0, desktopMultiplier: 1.05 },
  { countryCode: "DEFAULT", countryName: "Worldwide / Other", cpmRate: 1.45, cpcRate: 0.02, mobileMultiplier: 1.0, desktopMultiplier: 1.05 },
];

export async function getLiveSettings(db: D1DatabaseLike): Promise<Record<string, unknown>> {
  const row = await db
    .prepare(`SELECT site_name, maintenance_mode, publisher_revenue_share_pct, min_withdrawal_idr, usd_to_idr_rate, data, updated_at_ms FROM settings WHERE id = '1' OR id = 'default' LIMIT 1`)
    .first<Record<string, unknown>>()
    .catch(() => null);
  if (!row) {
    const fallbackRow = await db
      .prepare(`SELECT site_name, maintenance_mode, publisher_revenue_share_pct, min_withdrawal_idr, usd_to_idr_rate, data, updated_at_ms FROM settings LIMIT 1`)
      .first<Record<string, unknown>>()
      .catch(() => null);
    if (!fallbackRow) return { ...DEFAULT_PLATFORM_SETTINGS };
    const extra = safeJsonParse<Record<string, unknown>>(fallbackRow.data, {});
    return {
      ...DEFAULT_PLATFORM_SETTINGS,
      ...extra,
      siteName: String(fallbackRow.site_name || extra.siteName || DEFAULT_PLATFORM_SETTINGS.siteName),
      maintenanceMode: Boolean(fallbackRow.maintenance_mode),
      publisherRevenueSharePct: Number(fallbackRow.publisher_revenue_share_pct ?? DEFAULT_PLATFORM_SETTINGS.publisherRevenueSharePct),
      minWithdrawalIdr: Number(fallbackRow.min_withdrawal_idr ?? DEFAULT_PLATFORM_SETTINGS.minWithdrawalIdr),
      usdToIdrRate: Number(fallbackRow.usd_to_idr_rate ?? DEFAULT_PLATFORM_SETTINGS.usdToIdrRate),
    };
  }
  const extra = safeJsonParse<Record<string, unknown>>(row.data, {});
  return {
    ...DEFAULT_PLATFORM_SETTINGS,
    ...extra,
    siteName: String(row.site_name || extra.siteName || DEFAULT_PLATFORM_SETTINGS.siteName),
    maintenanceMode: Boolean(row.maintenance_mode),
    publisherRevenueSharePct: Number(row.publisher_revenue_share_pct ?? DEFAULT_PLATFORM_SETTINGS.publisherRevenueSharePct),
    minWithdrawalIdr: Number(row.min_withdrawal_idr ?? DEFAULT_PLATFORM_SETTINGS.minWithdrawalIdr),
    usdToIdrRate: Number(row.usd_to_idr_rate ?? DEFAULT_PLATFORM_SETTINGS.usdToIdrRate),
  };
}

export async function saveLiveSettings(
  db: D1DatabaseLike,
  patch: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const current = await getLiveSettings(db);
  const merged = { ...current, ...patch, updatedAt: new Date().toISOString() };
  const existing = await db
    .prepare(`SELECT id FROM settings LIMIT 1`)
    .first<{ id: string }>()
    .catch(() => null);
  const rowId = existing?.id || "1";
  await db
    .prepare(
      `INSERT INTO settings (id, site_name, maintenance_mode, publisher_revenue_share_pct, min_withdrawal_idr, usd_to_idr_rate, data, updated_at_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         site_name = excluded.site_name,
         maintenance_mode = excluded.maintenance_mode,
         publisher_revenue_share_pct = excluded.publisher_revenue_share_pct,
         min_withdrawal_idr = excluded.min_withdrawal_idr,
         usd_to_idr_rate = excluded.usd_to_idr_rate,
         data = excluded.data,
         updated_at_ms = excluded.updated_at_ms`,
    )
    .bind(
      rowId,
      String((merged as Record<string, unknown>).siteName || "Shortlinku"),
      Boolean((merged as Record<string, unknown>).maintenanceMode) ? 1 : 0,
      Math.max(10, Math.min(92, Number((merged as Record<string, unknown>).publisherRevenueSharePct || 70))),
      Math.max(1000, Number((merged as Record<string, unknown>).minWithdrawalIdr || 50000)),
      Math.max(1000, Number((merged as Record<string, unknown>).usdToIdrRate || 15800)),
      JSON.stringify(merged),
      Date.now(),
    )
    .all();
  return merged;
}

export async function getCountryCpmRates(db: D1DatabaseLike) {
  const res = await db
    .prepare(`SELECT * FROM country_cpm_rates ORDER BY cpm_rate_micro DESC`)
    .all<Record<string, unknown>>()
    .catch(() => ({ results: [] }));
  const rows = res.results ?? [];
  if (rows.length === 0) return DEFAULT_COUNTRY_CPM_RATES;
  return rows.map((r) => ({
    countryCode: String(r.country_code),
    countryName: String(r.country_name || r.country_code),
    cpmRate: microToUsd(r.cpm_rate_micro),
    cpcRate: Number(r.cpc_rate || 0.02),
    mobileMultiplier: Number(r.mobile_multiplier_bps || 10000) / 10000,
    desktopMultiplier: Number(r.desktop_multiplier_bps || 10500) / 10000,
  }));
}

export async function insertAuditLog(
  db: D1DatabaseLike,
  entry: {
    actorId: string;
    actorRole: string;
    action: string;
    targetType?: string;
    targetId?: string;
    details?: string;
    extraData?: Record<string, unknown>;
  },
): Promise<void> {
  const id = `aud_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 6)}`;
  await db
    .prepare(
      `INSERT INTO audit_logs (id, actor_id, actor_role, action, target_type, target_id, details, extra_data, created_at_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      entry.actorId,
      entry.actorRole,
      entry.action,
      entry.targetType || "",
      entry.targetId || "",
      (entry.details || "").slice(0, 1000),
      JSON.stringify(entry.extraData || {}),
      Date.now(),
    )
    .all()
    .catch(() => {});
}

export async function insertNotification(
  db: D1DatabaseLike,
  notif: {
    id?: string;
    userId: string;
    type?: string;
    title: string;
    message: string;
    roleContext?: string;
    category?: string;
    targetTab?: string;
    relatedId?: string;
    extraData?: Record<string, unknown>;
  },
): Promise<Record<string, unknown>> {
  const id = notif.id || `ntf_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 6)}`;
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO notifications (id, user_id, type, title, message, role_context, category, target_tab, related_id, extra_data, created_at_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      notif.userId,
      notif.type || "info",
      notif.title,
      notif.message,
      notif.roleContext || "all",
      notif.category || "system",
      notif.targetTab || "",
      notif.relatedId || "",
      JSON.stringify(notif.extraData || {}),
      now,
    )
    .all()
    .catch(() => {});
  return {
    id,
    userId: notif.userId,
    type: notif.type || "info",
    title: notif.title,
    message: notif.message,
    roleContext: notif.roleContext || "all",
    category: notif.category || "system",
    targetTab: notif.targetTab || "",
    relatedId: notif.relatedId || "",
    createdAt: new Date(now).toISOString(),
  };
}
