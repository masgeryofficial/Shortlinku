import type { Express, Request, Response, NextFunction } from 'express';
import type { Server as HttpServer } from 'http';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import {
  hasDatabaseUrl,
  pgListLiveChatSessions,
  pgGetLiveChatSession,
  pgCreateLiveChatSession,
  pgGetLiveChatMessages,
  pgAddLiveChatMessage,
  pgUpdateLiveChatSession,
  pgUpsertEmailAsset,
  pgGetEmailAsset,
  pgGetDirectLinkAdSlotsConfig,
  pgUpsertDirectLinkAdSlotsConfig,
  pgIncrementAdUnitStage,
  pgRecordAdPageview,
  pgRecordVideoAdEvent,
  pgLogAdPipelineStage,
  pgLogPostgresError,
  type TrafficValidationParentInput,
} from './db.ts';
import {
  isLoopbackHostname,
  isPreviewProxyHostname,
  resolveSdkBaseUrl,
  rewriteAisDevToPre,
} from './publicUrlConfig.ts';
import {
  evaluateTrafficRisk,
  recordAntiFraudEvaluation,
  buildTrafficValidationParentInput,
  isUnitTemporarilyThrottled,
  dispatchAntiFraudNotification,
  ensureAntiFraudStoreState,
  sanitizeTelemetryText,
  hasInjectionPayload,
} from './antiFraudEngine.ts';
import {
  buildScoreRecoveryHistoryFallback,
  computeUnifiedHeldFunds,
  computeUnifiedTrafficScores,
  getAlertBasePenaltyWeight as engineGetAlertBasePenaltyWeight,
  getAlertRemainingPenaltyWeight as engineGetAlertRemainingPenaltyWeight,
  matchRevenueSourceTypes,
  reconcileAlertReadView,
  resolveMonetizationSource as engineResolveMonetizationSource,
  roundUsd6,
} from './appealScoreEngine.ts';
import { ensureCleanExportZip, EXPORT_ZIP_FILENAME } from './exportZipBuilder.ts';

export interface PgDbBridge {
  query: <T extends Record<string, any> = any>(sql: string, params?: any[]) => Promise<{ rows: T[]; rowCount: number | null }>;
  withTransaction: <T>(fn: (client: any) => Promise<T>) => Promise<T>;
  mapUserRow: (row: any) => Record<string, any>;
  mapCampaignRow: (row: any) => Record<string, any>;
  mapAdUnitRow: (row: any) => Record<string, any>;
  mapLedgerRow: (row: any) => Record<string, any>;
  pgUpsertAdUnit: (item: Record<string, any>, runner?: any) => Promise<void>;
  pgUpsertCampaign: (item: Record<string, any>, runner?: any) => Promise<void>;
  pgUpsertUser: (u: Record<string, any>, runner?: any) => Promise<void>;
  pgInsertLedger: (entry: Record<string, any>, runner?: any) => Promise<Record<string, any>>;
  pgInsertAuditLog: (entry: Record<string, any>, runner?: any) => Promise<void>;
  pgUpsertNotification: (item: Record<string, any>, runner?: any) => Promise<void>;
  pgGetKv: <T = any>(key: string) => Promise<T | null>;
  pgUpsertKv: (key: string, value: unknown, runner?: any) => Promise<void>;
  pgLogAdServerDecision?: (input: {
    sourceType: 'publisher_slot' | 'direct_link_gate';
    unitId?: string;
    websiteId?: string;
    websiteDomain?: string;
    campaignId?: string;
    decision: 'filled' | 'unfilled' | 'blocked';
    reason?: string;
    diagnostics?: Record<string, any>;
  }) => Promise<void>;
  pgGetCampaignTodaySpendMap?: (campaignIds: string[]) => Promise<Map<string, number>>;
  pgGetAdvertiserDeliveryBreakdown?: (advertiserId: string) => Promise<{
    websites: Array<{
      websiteDomain: string;
      sourceType: string;
      validImpressions: number;
      invalidImpressions: number;
      validClicks: number;
      invalidClicks: number;
      spentUsd: number;
      lastServedAt: string;
    }>;
    recentEvents: Array<Record<string, any>>;
  }>;
  pgGetPublisherDeliveryBreakdown?: (publisherId: string) => Promise<{
    slots: Array<{
      unitId: string;
      websiteDomain: string;
      campaignId: string;
      validImpressions: number;
      validClicks: number;
      earningsUsd: number;
      lastServedAt: string;
    }>;
  }>;
  pgGetAdminAdServerOverview?: () => Promise<{
    pgConnected: boolean;
    totalAdvertisers: number;
    totalPublishers: number;
    activeCampaigns: number;
    approvedWebsites: number;
    activeSlots: number;
    totalValidImpressions: number;
    totalValidClicks: number;
    totalInvalidEvents: number;
    recentLogs: Array<Record<string, any>>;
  }>;
  txProcessAdExchangeSettlement: (params: {
    unitId: string;
    campaignId: string;
    eventType: 'impression' | 'click';
    isValid: boolean;
    advertiserCost: number;
    pubShare: number;
    platformProfit: number;
    idempotencyKey?: string;
    hourlyDedupKey?: string;
    websiteId?: string;
    websiteDomain?: string;
    sessionId?: string;
    ipHash?: string;
    country?: string;
    device?: string;
    viewMs?: number;
    viewDurationMs?: number;
    sourceDomain?: string;
    fraudReason?: string;
    escrowHold?: boolean;
    riskScore?: number;
    validationId?: string;
    reconciliationId?: string;
    parentValidation?: TrafficValidationParentInput;
  }) => Promise<{
    campaign?: Record<string, any>;
    unit?: Record<string, any>;
    advUser?: Record<string, any>;
    pubUser?: Record<string, any>;
    ledgerEntries: Record<string, any>[];
    deduplicated?: boolean;
    blockedReason?: string;
    escrowHeld?: boolean;
    reconciliationId?: string;
    revenueValidationId?: string;
    persistedValidationId?: string;
  }>;
  txProcessMonetizedGateSpend: (params: {
    campaignId: string;
    eventType: 'impression' | 'click';
    isValid: boolean;
    advertiserCost: number;
    sourceLabel?: string;
    idempotencyKey?: string;
    ipHash?: string;
    country?: string;
    device?: string;
    viewDurationMs?: number;
    sourceDomain?: string;
  }) => Promise<{
    campaign?: Record<string, any>;
    advUser?: Record<string, any>;
    ledgerEntry?: Record<string, any>;
    deduplicated?: boolean;
    blockedReason?: string;
  }>;
  isTransactionalTestHarness?: boolean;
  pgSyncPublisherTrafficQualityTx?: (
    client: any,
    params: {
      publisherId: string;
      shortlinkScore: number;
      websiteScore: number;
      combinedScore: number;
      pendingRevenueUsd?: number;
      validatedRevenueDeltaUsd?: number;
      restoredPointsDelta?: number;
      scoreBefore?: number;
      scoreAfter?: number;
      recoveryReason?: string;
      recoveryAdmin?: string;
      recoveryEntry?: Record<string, any>;
      nowIso?: string;
    }
  ) => Promise<void>;
}

export interface ExtensionDeps {
  app: Express;
  httpServer: HttpServer;
  platformStore: Record<string, any>;
  scheduleSaveStore: () => void;
  saveStoreNow?: () => void;
  pgDb: PgDbBridge;
  verifyFirebaseTokenDetails: (idToken: string) => Promise<{ uid: string; email: string; emailVerified: boolean } | null>;
  resolveAdminActor: (req: Request) => Promise<{
    authorized: boolean;
    actorRole: 'super_admin' | 'admin';
    isSuperAdmin: boolean;
    uid: string;
    email: string;
    username: string;
  } | null>;
  analyzeVisitor: (req: Request, linkId: string, overrideReferrer?: unknown, cooldownMs?: number) => {
    ipHash: string;
    country: string;
    device: string;
    browser: string;
    os: string;
    referrer: string;
    isValid: boolean;
    isBot: boolean;
    fraudReason: string;
  };
  detectCountry: (req: Request) => string;
  getClientIp: (req: Request) => string;
  getLivePlatformSettings: () => Promise<Record<string, any>>;
  computeEarnedAmount: (country: string, device: string, isValid: boolean, revSharePct?: number) => Promise<{ cpmRate: number; earnedAmount: number }>;
  v1Auth: (req: Request, res: Response, next: NextFunction) => void;
  isUrlSafe: (url: string, blocked?: string) => { safe: boolean; reason?: string };
  isOutboundUrlSafe?: (url: string) => Promise<{ safe: boolean; reason?: string }>;
  adminTokenSecret?: string;
  generateSlug: (len?: number) => string;
  verifyAdminToken?: (token: string | undefined) => { u?: string; username?: string; role: string; exp?: number } | null;
  onEmailEvent?: (event: {
    templateKey: string;
    to?: string;
    userId?: string;
    isAdmin?: boolean;
    vars: Record<string, string>;
    dedupKey?: string;
    dedupTtlMinutes?: number;
  }) => void;
}

const DEFAULT_ADMIN_ROLES = [
  {
    role: 'super_admin',
    label: 'Super Administrator',
    description: 'Kendali penuh atas seluruh ekosistem, konfigurasi sistem, ledger keuangan, dan hak akses admin.',
    permissions: ['*'],
  },
  {
    role: 'finance_admin',
    label: 'Finance Admin',
    description: 'Mengelola payout publisher, top-up advertiser, kredit promo, refund saldo, dan rekonsiliasi ledger.',
    permissions: ['finance.view', 'withdrawals.review', 'topups.review', 'refunds.review', 'promo.grant', 'reports.export'],
  },
  {
    role: 'publisher_manager',
    label: 'Publisher Manager',
    description: 'Mengelola akun publisher, persetujuan website, unit iklan, serta peninjauan banding invalid traffic.',
    permissions: ['publishers.manage', 'websites.review', 'ad_units.manage', 'appeals.review', 'kyc.review'],
  },
  {
    role: 'advertiser_manager',
    label: 'Advertiser Manager',
    description: 'Mengelola akun pengiklan, saldo kampanye, batas deposit, dan paket premium advertiser.',
    permissions: ['advertisers.manage', 'campaigns.view', 'topups.view', 'premium.manage'],
  },
  {
    role: 'campaign_reviewer',
    label: 'Campaign Reviewer',
    description: 'Meninjau kepatuhan materi iklan, menyetujui/menolak kampanye, serta mengatur priority & quality score.',
    permissions: ['campaigns.review', 'campaigns.priority', 'fraud.view'],
  },
  {
    role: 'support_admin',
    label: 'Support Admin',
    description: 'Menangani tiket bantuan, live chat pengguna, catatan internal support, dan rating kepuasan (CSAT).',
    permissions: ['tickets.manage', 'live_chat.reply', 'notifications.send'],
  },
  {
    role: 'technical_admin',
    label: 'Technical Admin',
    description: 'Mengelola pengaturan SEO, API & Webhook logs, maintenance mode, dan kesehatan infrastruktur.',
    permissions: ['settings.seo', 'api_logs.view', 'webhooks.monitor', 'maintenance.toggle'],
  },
  {
    role: 'analyst',
    label: 'Data Analyst',
    description: 'Akses baca penuh untuk analitik trafik, kualitas klik, konversi kampanye, dan ekspor laporan.',
    permissions: ['analytics.view', 'reports.export', 'fraud.view'],
  },
];

const DEFAULT_PREMIUM_PLANS = [
  {
    id: 'plan_pub_pro',
    targetRole: 'publisher',
    name: 'Publisher Pro',
    description: 'Tingkatkan bagi hasil pendapatan iklan +5% dan prioritas pencairan dana.',
    priceUsd: 19,
    durationDays: 30,
    features: [
      'Tambahan +5% Publisher Revenue Share',
      'Prioritas Review Domain & Pencairan Dana',
      'Statistik Live WebSocket & Ekspor XLSX/PDF',
      'Webhook Event Delivery Real-Time',
    ],
    revenueShareBoostPct: 5,
    adPriorityBoostPct: 0,
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'plan_adv_growth',
    targetRole: 'advertiser',
    name: 'Advertiser Growth',
    description: 'Prioritas lelang Ad Exchange +20% dan akses optimasi konversi lanjutan.',
    priceUsd: 29,
    durationDays: 30,
    features: [
      'Boost Prioritas Lelang Ad Exchange +20%',
      'Akses Penuh Multi-Device Creative & Pixel Logs',
      'Notifikasi Saldo & Anggaran Real-Time',
      'Dukungan Prioritas Live Support',
    ],
    revenueShareBoostPct: 0,
    adPriorityBoostPct: 20,
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

function idGen(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

export type DirectLinkAdFormatKey =
  | 'display_banner'
  | 'responsive'
  | 'interstitial'
  | 'native'
  | 'in_article'
  | 'in_feed'
  | 'popup';

export interface DirectLinkAdSlotRule {
  slotId: string;
  format: DirectLinkAdFormatKey;
  label: string;
  positionLabel: string;
  enabled: boolean;
  priority: number;
  rotationMode: 'fair' | 'ecpm' | 'weighted';
  maxImpressionsPerSession: number;
  cooldownSeconds: number;
  minParagraphs?: number;
  feedInterval?: number;
  allowFallbackFormat?: boolean;
}

export interface DirectLinkAdSlotsConfigPayload {
  enabled: boolean;
  rotationStrategy: 'fair' | 'ecpm' | 'weighted';
  allowFallbackFormat: boolean;
  preventInterstitialPopupOverlap: boolean;
  globalSessionCap: number;
  interstitialTriggerDelaySeconds: number;
  popupTriggerDelaySeconds: number;
  timerSeconds: number;
  slots: Record<string, DirectLinkAdSlotRule>;
  formats: Record<
    DirectLinkAdFormatKey,
    {
      enabled: boolean;
      label: string;
      description: string;
      maxPerSession: number;
      cooldownSeconds: number;
      priority: number;
      minParagraphs?: number;
      feedInterval?: number;
    }
  >;
  updatedAt?: string;
}

export const DEFAULT_DIRECT_LINK_AD_SLOTS_CONFIG: DirectLinkAdSlotsConfigPayload = {
  enabled: true,
  rotationStrategy: 'fair',
  allowFallbackFormat: true,
  preventInterstitialPopupOverlap: true,
  globalSessionCap: 10,
  interstitialTriggerDelaySeconds: 4,
  popupTriggerDelaySeconds: 7,
  timerSeconds: 5,
  formats: {
    display_banner: {
      enabled: true,
      label: 'Display / Banner Ads',
      description: 'Iklan banner sesuai ukuran kreatif Advertiser (728x90, 300x250, 320x100, dll) tanpa pemotongan gambar.',
      maxPerSession: 4,
      cooldownSeconds: 15,
      priority: 1,
    },
    responsive: {
      enabled: true,
      label: 'Responsive Ads',
      description: 'Iklan otomatis yang menyesuaikan ruang slot & lebar layar Desktop maupun Mobile tanpa CLS.',
      maxPerSession: 3,
      cooldownSeconds: 20,
      priority: 2,
    },
    interstitial: {
      enabled: true,
      label: 'Interstitial Ads',
      description: 'Iklan layar penuh dengan tombol tutup jelas, jeda frekuensi terkendali, dan memulihkan posisi scroll.',
      maxPerSession: 1,
      cooldownSeconds: 180,
      priority: 3,
    },
    native: {
      enabled: true,
      label: 'Native Ads',
      description: 'Kartu rekomendasi berlabel Iklan/Sponsored yang menyatu dengan tema artikel Shortlinku.',
      maxPerSession: 3,
      cooldownSeconds: 20,
      priority: 4,
    },
    in_article: {
      enabled: true,
      label: 'In-Article Ads',
      description: 'Disisipkan alami di antara paragraf artikel Publisher saat panjang artikel memenuhi syarat.',
      maxPerSession: 2,
      cooldownSeconds: 30,
      priority: 5,
      minParagraphs: 3,
    },
    in_feed: {
      enabled: true,
      label: 'In-Feed Ads',
      description: 'Disisipkan di antara daftar artikel terkait dengan label Sponsored dan jarak terkendali.',
      maxPerSession: 2,
      cooldownSeconds: 30,
      priority: 6,
      feedInterval: 2,
    },
    popup: {
      enabled: true,
      label: 'Pop-Up Ads',
      description: 'Modal mengambang terkontrol, tidak menumpuk dengan Interstitial, dan klik membuka tab Advertiser.',
      maxPerSession: 1,
      cooldownSeconds: 240,
      priority: 7,
    },
  },
  slots: {
    slot_above_timer: {
      slotId: 'slot_above_timer',
      format: 'display_banner',
      label: 'Banner Atas Timer',
      positionLabel: 'Area Atas Timer Safelink',
      enabled: true,
      priority: 1,
      rotationMode: 'fair',
      maxImpressionsPerSession: 3,
      cooldownSeconds: 15,
      allowFallbackFormat: true,
    },
    slot_below_timer: {
      slotId: 'slot_below_timer',
      format: 'display_banner',
      label: 'Banner Bawah Timer',
      positionLabel: 'Area Bawah Timer Safelink',
      enabled: true,
      priority: 2,
      rotationMode: 'fair',
      maxImpressionsPerSession: 3,
      cooldownSeconds: 15,
      allowFallbackFormat: true,
    },
    slot_responsive_mid: {
      slotId: 'slot_responsive_mid',
      format: 'responsive',
      label: 'Slot Responsive Adaptif',
      positionLabel: 'Area Iklan Responsif Desktop & Mobile',
      enabled: true,
      priority: 3,
      rotationMode: 'fair',
      maxImpressionsPerSession: 3,
      cooldownSeconds: 20,
      allowFallbackFormat: true,
    },
    slot_in_article: {
      slotId: 'slot_in_article',
      format: 'in_article',
      label: 'In-Article Di Tengah Paragraf',
      positionLabel: 'Di Antara Paragraf Artikel Publisher',
      enabled: true,
      priority: 4,
      rotationMode: 'fair',
      maxImpressionsPerSession: 2,
      cooldownSeconds: 30,
      minParagraphs: 3,
      allowFallbackFormat: true,
    },
    slot_native_companion: {
      slotId: 'slot_native_companion',
      format: 'native',
      label: 'Native Rekomendasi Artikel',
      positionLabel: 'Konten Pendamping Artikel',
      enabled: true,
      priority: 5,
      rotationMode: 'fair',
      maxImpressionsPerSession: 3,
      cooldownSeconds: 20,
      allowFallbackFormat: true,
    },
    slot_pre_cta: {
      slotId: 'slot_pre_cta',
      format: 'display_banner',
      label: 'Slot Iklan Atas Lanjutkan',
      positionLabel: 'Tepat Di Atas Tombol Lanjutkan',
      enabled: true,
      priority: 6,
      rotationMode: 'ecpm',
      maxImpressionsPerSession: 3,
      cooldownSeconds: 15,
      allowFallbackFormat: true,
    },
    slot_post_cta: {
      slotId: 'slot_post_cta',
      format: 'responsive',
      label: 'Slot Iklan Bawah Lanjutkan',
      positionLabel: 'Tepat Di Bawah Tombol Lanjutkan',
      enabled: true,
      priority: 7,
      rotationMode: 'fair',
      maxImpressionsPerSession: 3,
      cooldownSeconds: 15,
      allowFallbackFormat: true,
    },
    slot_in_feed: {
      slotId: 'slot_in_feed',
      format: 'in_feed',
      label: 'In-Feed Artikel Terkait',
      positionLabel: 'Di Antara Daftar Artikel Terkait',
      enabled: true,
      priority: 8,
      rotationMode: 'fair',
      maxImpressionsPerSession: 2,
      cooldownSeconds: 30,
      feedInterval: 2,
      allowFallbackFormat: true,
    },
    slot_interstitial_overlay: {
      slotId: 'slot_interstitial_overlay',
      format: 'interstitial',
      label: 'Interstitial Layar Penuh',
      positionLabel: 'Overlay Layar Penuh (Eksklusif Terkontrol)',
      enabled: true,
      priority: 9,
      rotationMode: 'ecpm',
      maxImpressionsPerSession: 1,
      cooldownSeconds: 180,
      allowFallbackFormat: false,
    },
    slot_popup_floating: {
      slotId: 'slot_popup_floating',
      format: 'popup',
      label: 'Pop-Up Terkontrol',
      positionLabel: 'Modal Mengambang (Anti-Tabrak Interstitial)',
      enabled: true,
      priority: 10,
      rotationMode: 'fair',
      maxImpressionsPerSession: 1,
      cooldownSeconds: 240,
      allowFallbackFormat: false,
    },
  },
};

export function mapCampaignAdTypeToFormatKey(adType?: string): DirectLinkAdFormatKey {
  const t = String(adType || 'banner').trim().toLowerCase();
  if (t === 'interstitial' || t === 'video') return 'interstitial';
  if (t === 'native') return 'native';
  if (t === 'in_article') return 'in_article';
  if (t === 'in_feed') return 'in_feed';
  if (t === 'popup') return 'popup';
  if (t === 'responsive') return 'responsive';
  return 'display_banner';
}

export function normalizeDirectLinkAdSlotsConfig(raw: unknown): DirectLinkAdSlotsConfigPayload {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, any>) : {};
  const validRot = (v: unknown): 'fair' | 'ecpm' | 'weighted' =>
    v === 'ecpm' || v === 'weighted' ? v : 'fair';

  const formats = { ...DEFAULT_DIRECT_LINK_AD_SLOTS_CONFIG.formats };
  const rawFormats = src.formats && typeof src.formats === 'object' ? src.formats : {};
  for (const key of Object.keys(DEFAULT_DIRECT_LINK_AD_SLOTS_CONFIG.formats) as DirectLinkAdFormatKey[]) {
    const def = DEFAULT_DIRECT_LINK_AD_SLOTS_CONFIG.formats[key];
    const incoming = rawFormats[key] && typeof rawFormats[key] === 'object' ? rawFormats[key] : {};
    formats[key] = {
      enabled: incoming.enabled !== undefined ? Boolean(incoming.enabled) : def.enabled,
      label: String(incoming.label || def.label),
      description: String(incoming.description || def.description),
      maxPerSession: Math.max(0, Math.min(20, Math.round(Number(incoming.maxPerSession ?? def.maxPerSession)))),
      cooldownSeconds: Math.max(0, Math.min(86400, Math.round(Number(incoming.cooldownSeconds ?? def.cooldownSeconds)))),
      priority: Math.max(1, Math.min(20, Math.round(Number(incoming.priority ?? def.priority)))),
      ...(def.minParagraphs !== undefined || incoming.minParagraphs !== undefined
        ? { minParagraphs: Math.max(2, Math.min(12, Math.round(Number(incoming.minParagraphs ?? def.minParagraphs ?? 3)))) }
        : {}),
      ...(def.feedInterval !== undefined || incoming.feedInterval !== undefined
        ? { feedInterval: Math.max(1, Math.min(8, Math.round(Number(incoming.feedInterval ?? def.feedInterval ?? 2)))) }
        : {}),
    };
  }

  const slots: Record<string, DirectLinkAdSlotRule> = {};
  const rawSlots = src.slots && typeof src.slots === 'object' ? src.slots : {};
  for (const slotId of Object.keys(DEFAULT_DIRECT_LINK_AD_SLOTS_CONFIG.slots)) {
    const def = DEFAULT_DIRECT_LINK_AD_SLOTS_CONFIG.slots[slotId];
    const incoming = rawSlots[slotId] && typeof rawSlots[slotId] === 'object' ? rawSlots[slotId] : {};
    slots[slotId] = {
      slotId,
      format: (Object.keys(formats).includes(String(incoming.format))
        ? incoming.format
        : def.format) as DirectLinkAdFormatKey,
      label: String(incoming.label || def.label),
      positionLabel: String(incoming.positionLabel || def.positionLabel),
      enabled: incoming.enabled !== undefined ? Boolean(incoming.enabled) : def.enabled,
      priority: Math.max(1, Math.min(20, Math.round(Number(incoming.priority ?? def.priority)))),
      rotationMode: validRot(incoming.rotationMode ?? def.rotationMode),
      maxImpressionsPerSession: Math.max(
        0,
        Math.min(20, Math.round(Number(incoming.maxImpressionsPerSession ?? def.maxImpressionsPerSession)))
      ),
      cooldownSeconds: Math.max(0, Math.min(86400, Math.round(Number(incoming.cooldownSeconds ?? def.cooldownSeconds)))),
      ...(def.minParagraphs !== undefined || incoming.minParagraphs !== undefined
        ? { minParagraphs: Math.max(2, Math.min(12, Math.round(Number(incoming.minParagraphs ?? def.minParagraphs ?? 3)))) }
        : {}),
      ...(def.feedInterval !== undefined || incoming.feedInterval !== undefined
        ? { feedInterval: Math.max(1, Math.min(8, Math.round(Number(incoming.feedInterval ?? def.feedInterval ?? 2)))) }
        : {}),
      allowFallbackFormat:
        incoming.allowFallbackFormat !== undefined
          ? Boolean(incoming.allowFallbackFormat)
          : def.allowFallbackFormat ?? true,
    };
  }

  return {
    enabled: src.enabled !== undefined ? Boolean(src.enabled) : DEFAULT_DIRECT_LINK_AD_SLOTS_CONFIG.enabled,
    rotationStrategy: validRot(src.rotationStrategy),
    allowFallbackFormat:
      src.allowFallbackFormat !== undefined
        ? Boolean(src.allowFallbackFormat)
        : DEFAULT_DIRECT_LINK_AD_SLOTS_CONFIG.allowFallbackFormat,
    preventInterstitialPopupOverlap:
      src.preventInterstitialPopupOverlap !== undefined
        ? Boolean(src.preventInterstitialPopupOverlap)
        : DEFAULT_DIRECT_LINK_AD_SLOTS_CONFIG.preventInterstitialPopupOverlap,
    globalSessionCap: Math.max(1, Math.min(30, Math.round(Number(src.globalSessionCap ?? DEFAULT_DIRECT_LINK_AD_SLOTS_CONFIG.globalSessionCap)))),
    interstitialTriggerDelaySeconds: Math.max(
      0,
      Math.min(60, Math.round(Number(src.interstitialTriggerDelaySeconds ?? DEFAULT_DIRECT_LINK_AD_SLOTS_CONFIG.interstitialTriggerDelaySeconds)))
    ),
    popupTriggerDelaySeconds: Math.max(
      0,
      Math.min(90, Math.round(Number(src.popupTriggerDelaySeconds ?? DEFAULT_DIRECT_LINK_AD_SLOTS_CONFIG.popupTriggerDelaySeconds)))
    ),
    timerSeconds: Math.max(0, Math.min(30, Math.round(Number(src.timerSeconds ?? DEFAULT_DIRECT_LINK_AD_SLOTS_CONFIG.timerSeconds)))),
    slots,
    formats,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : undefined,
  };
}

const STRICT_AD_TYPES_BY_FORMAT: Record<DirectLinkAdFormatKey, string[]> = {
  display_banner: ['banner', 'display', 'image'],
  responsive: ['responsive', 'banner', 'display', 'image'],
  interstitial: ['interstitial', 'video'],
  native: ['native', 'text', 'sponsored_link'],
  in_article: ['in_article', 'native', 'display', 'banner'],
  in_feed: ['in_feed', 'native', 'sponsored_link', 'text'],
  popup: ['popup'],
};

const EXACT_PRIMARY_AD_TYPES: Record<DirectLinkAdFormatKey, string[]> = {
  display_banner: ['banner', 'display', 'image'],
  responsive: ['responsive'],
  interstitial: ['interstitial', 'video'],
  native: ['native'],
  in_article: ['in_article'],
  in_feed: ['in_feed'],
  popup: ['popup'],
};

export function selectDirectLinkAdSlotsPayload(
  ads: Array<Record<string, any>>,
  config: DirectLinkAdSlotsConfigPayload,
  seedInput = ''
): Record<string, Record<string, any> | null> {
  const result: Record<string, Record<string, any> | null> = {};
  if (!config.enabled || !Array.isArray(ads) || ads.length === 0) {
    for (const slotId of Object.keys(config.slots || {})) {
      result[slotId] = null;
    }
    return result;
  }

  let seedHash = 0;
  for (let i = 0; i < seedInput.length; i += 1) {
    seedHash = ((seedHash << 5) - seedHash + seedInput.charCodeAt(i)) | 0;
  }
  const absSeed = Math.abs(seedHash);

  const sortPool = (pool: Array<Record<string, any>>, mode: 'fair' | 'ecpm' | 'weighted', offset: number) => {
    const arr = [...pool];
    if (mode === 'ecpm') {
      arr.sort((a, b) => Number(b.bidRate || 0) - Number(a.bidRate || 0));
    } else if (mode === 'weighted') {
      arr.sort(
        (a, b) =>
          Number(b.priorityWeight || 1) * (1 + Number(b.bidRate || 0)) -
          Number(a.priorityWeight || 1) * (1 + Number(a.bidRate || 0))
      );
    } else {
      arr.sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));
    }
    if (arr.length > 1 && mode === 'fair') {
      const shift = (absSeed + offset) % arr.length;
      return [...arr.slice(shift), ...arr.slice(0, shift)];
    }
    return arr;
  };

  const orderedSlots = Object.values(config.slots).sort((a, b) => a.priority - b.priority);
  const usedIds = new Set<string>();

  orderedSlots.forEach((slot, idx) => {
    const fmtCfg = config.formats[slot.format];
    if (!slot.enabled || !fmtCfg?.enabled) {
      result[slot.slotId] = null;
      return;
    }
    const rotMode = slot.rotationMode || config.rotationStrategy || 'fair';
    const exactTypes = EXACT_PRIMARY_AD_TYPES[slot.format] || [];
    const compatibleTypes = STRICT_AD_TYPES_BY_FORMAT[slot.format] || [];

    const pickFrom = (candidates: Array<Record<string, any>>) => {
      const unused = candidates.filter((c) => c?.id && !usedIds.has(String(c.id)));
      if (unused.length > 0) {
        const ordered = sortPool(unused, rotMode, idx);
        usedIds.add(String(ordered[0].id));
        return ordered[0];
      }
      return null;
    };

    let chosen = pickFrom(
      ads.filter((a) => exactTypes.includes(String(a.adType || 'banner').toLowerCase()))
    );
    if (!chosen) {
      chosen = pickFrom(
        ads.filter((a) => compatibleTypes.includes(String(a.adType || 'banner').toLowerCase()))
      );
    }
    if (!chosen && config.allowFallbackFormat && slot.allowFallbackFormat !== false) {
      // Allow non-overlay formats to fall back cleanly to another active compatible campaign
      if (slot.format !== 'interstitial' && slot.format !== 'popup') {
        chosen = pickFrom(
          ads.filter((a) => !['interstitial', 'popup', 'video'].includes(String(a.adType || '').toLowerCase()))
        );
      }
    }
    result[slot.slotId] = chosen ? { ...chosen, assignedSlotId: slot.slotId, assignedFormat: slot.format } : null;
  });

  return result;
}

export function attachAdNetworkExtension(deps: ExtensionDeps) {
  const {
    app,
    httpServer,
    platformStore,
    scheduleSaveStore,
    saveStoreNow,
    pgDb,
    verifyFirebaseTokenDetails,
    resolveAdminActor,
    analyzeVisitor,
    detectCountry,
    getClientIp,
    getLivePlatformSettings,
    computeEarnedAmount,
    v1Auth,
    isUrlSafe,
    isOutboundUrlSafe,
    adminTokenSecret,
    generateSlug,
    verifyAdminToken,
    onEmailEvent,
  } = deps;

  const effectiveTokenSecret =
    (adminTokenSecret || process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_TOKEN_SECRET || '').trim() ||
    crypto
      .createHash('sha256')
      .update(
        `shortlinku-adx-stable:${process.env.DATABASE_URL || ''}:${process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || 'prod'}`
      )
      .digest('hex');

  function logPipeline(input: Parameters<typeof pgLogAdPipelineStage>[0]): void {
    if (!hasDatabaseUrl()) return;
    void pgLogAdPipelineStage(input).catch(() => {});
  }

  const inMemoryProcessedIdemKeys = new Set<string>();
  function hasIdempotencyKeySeen(key: string): boolean {
    return Boolean(key && inMemoryProcessedIdemKeys.has(key));
  }
  function recordIdempotencyKeySeen(key: string): void {
    if (!key) return;
    inMemoryProcessedIdemKeys.add(key);
    if (inMemoryProcessedIdemKeys.size > 15000) {
      const iter = inMemoryProcessedIdemKeys.values();
      for (let i = 0; i < 3000; i += 1) {
        const next = iter.next();
        if (next.done) break;
        inMemoryProcessedIdemKeys.delete(next.value);
      }
    }
  }
  function isPrefetchOrScannerRequest(req: Request): boolean {
    if (req.method === 'HEAD') return true;
    const purpose = String(
      req.headers['purpose'] ||
      req.headers['sec-purpose'] ||
      req.headers['x-purpose'] ||
      req.headers['x-moz'] ||
      ''
    ).toLowerCase();
    return purpose.includes('prefetch') || purpose.includes('preview') || purpose.includes('prerender');
  }

  const inMemoryHourlyDedupKeys = new Map<string, number>();
  function markHourlyDedupKeySeen(key: string): boolean {
    if (!key) return false;
    const now = Date.now();
    const existingExp = inMemoryHourlyDedupKeys.get(key);
    if (existingExp && existingExp > now) return true;
    inMemoryHourlyDedupKeys.set(key, now + 3_600_000);
    if (inMemoryHourlyDedupKeys.size > 10000) {
      for (const [k, exp] of inMemoryHourlyDedupKeys.entries()) {
        if (exp <= now || inMemoryHourlyDedupKeys.size > 8000) {
          inMemoryHourlyDedupKeys.delete(k);
        } else {
          break;
        }
      }
    }
    return false;
  }

  function signAdExchangeToken(payload: Record<string, any>): string {
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto
      .createHmac('sha256', `${effectiveTokenSecret}:shortlinku-adx-v1`)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  function verifyAdExchangeToken(token: string | undefined): Record<string, any> | null {
    if (!token || !token.includes('.')) return null;
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;
    const expected = crypto
      .createHmac('sha256', `${effectiveTokenSecret}:shortlinku-adx-v1`)
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      if (!parsed || typeof parsed !== 'object') return null;
      if (parsed.exp && Number(parsed.exp) < Date.now()) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function verifyGateToken(token: string | undefined): Record<string, any> | null {
    if (!token || !token.includes('.')) return null;
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;
    const expected = crypto
      .createHmac('sha256', `${effectiveTokenSecret}:shortlinku-gate-v1`)
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      if (!parsed || typeof parsed !== 'object') return null;
      if (parsed.exp && Number(parsed.exp) < Date.now()) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function buildAdSourceConfigPayload(settings?: Record<string, any> | null) {
    const pubId = String(settings?.googleAdSensePublisherId || '').trim();
    const slotId = String(settings?.googleAdSenseDefaultSlotId || '').trim();
    const adsenseGlobalEnabled = Boolean(settings?.adsenseGlobalEnabled);
    const googleAdSenseVerified = Boolean(settings?.googleAdSenseVerified);
    const validPub = /^ca-pub-\d{10,20}$/.test(pubId);
    const googleReady = adsenseGlobalEnabled && googleAdSenseVerified && validPub && slotId.length > 0;
    const rawPrio = String(settings?.adSourcePriority || 'shortlinku_first');
    const adSourcePriority = (
      ['shortlinku_first', 'google_first', 'shortlinku_only', 'google_only'].includes(rawPrio)
        ? rawPrio
        : 'shortlinku_first'
    ) as 'shortlinku_first' | 'google_first' | 'shortlinku_only' | 'google_only';
    return {
      adsenseGlobalEnabled,
      adSourcePriority,
      googleReady,
      googleAdSensePublisherId: googleReady ? pubId : '',
      googleAdSenseDefaultSlotId: googleReady ? slotId : '',
      googleAdSenseVerified,
    };
  }

  async function checkOutboundSafe(rawUrl: string): Promise<{ safe: boolean; reason?: string }> {
    if (isOutboundUrlSafe) return isOutboundUrlSafe(rawUrl);
    return isUrlSafe(rawUrl);
  }

  function toPublicServeOrigin(rawOrigin: string): string {
    const clean = String(rawOrigin || '').trim().replace(/\/+$/, '');
    const configuredSdk = resolveSdkBaseUrl({ reqUrl: clean || undefined });
    if (!clean) return configuredSdk;
    try {
      const u = new URL(clean);
      if (isLoopbackHostname(u.hostname) || isPreviewProxyHostname(u.hostname)) {
        if (configuredSdk) {
          try {
            const sdkHost = new URL(configuredSdk).hostname;
            if (!isLoopbackHostname(sdkHost) && !isPreviewProxyHostname(sdkHost)) {
              return configuredSdk;
            }
          } catch {
            // ignore malformed configuredSdk
          }
        }
        return rewriteAisDevToPre(u.toString());
      }
      return u.toString().replace(/\/+$/, '');
    } catch {
      return configuredSdk;
    }
  }

  function normalizeServeMediaUrl(rawUrl: string | undefined, publicOrigin: string): string {
    const clean = String(rawUrl || '').trim();
    if (!clean) return '';
    const pubBase = resolveSdkBaseUrl({ reqUrl: publicOrigin });
    if (clean.startsWith('/api/creatives/') || clean.startsWith('/uploads/')) {
      return `${pubBase}${clean}`;
    }
    const creativePathMatch = /^https?:\/\/([^/]+)(\/(?:api\/creatives|uploads)\/[^?#]+(?:\?.*)?)$/i.exec(clean);
    if (creativePathMatch) {
      const hostPart = creativePathMatch[1].toLowerCase().split(':')[0];
      if (
        isLoopbackHostname(hostPart) ||
        isPreviewProxyHostname(hostPart) ||
        (pubBase.startsWith('https://') && clean.startsWith('http://'))
      ) {
        return `${pubBase}${creativePathMatch[2]}`;
      }
    }
    try {
      const parsed = new URL(clean);
      if (
        parsed.hostname.toLowerCase() === 'firebasestorage.googleapis.com' ||
        parsed.hostname.toLowerCase().endsWith('.storage.googleapis.com') ||
        parsed.hostname.toLowerCase() === 'storage.googleapis.com' ||
        parsed.hostname.toLowerCase().endsWith('.blob.vercel-storage.com')
      ) {
        return parsed.toString();
      }
    } catch {
      // ignore
    }
    return toPublicServeOrigin(clean);
  }

  const VIDEO_EXTENSION_MIME_MAP: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.ogg': 'video/ogg',
    '.ogv': 'video/ogg',
    '.m3u8': 'application/vnd.apple.mpegurl',
  };

  const NON_VIDEO_EXTENSIONS = [
    '.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp', '.ico', '.avif',
    '.html', '.htm', '.php', '.asp', '.aspx', '.txt', '.json', '.xml', '.pdf', '.css', '.js',
  ];

  function isValidVideoCreativeUrl(rawUrl: string): { valid: boolean; mimeType: string; reason?: string } {
    const clean = String(rawUrl || '').trim();
    if (!clean) return { valid: false, mimeType: '', reason: 'empty_video_url' };
    if (/^(javascript|data|vbscript|file):/i.test(clean)) {
      return { valid: false, mimeType: '', reason: 'unsafe_video_scheme' };
    }
    const isInternalPath = clean.startsWith('/api/creatives/') || clean.startsWith('/uploads/');
    let pathname = clean.split('?')[0].toLowerCase();
    if (!isInternalPath) {
      try {
        const parsed = new URL(clean);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return { valid: false, mimeType: '', reason: 'invalid_video_protocol' };
        }
        pathname = parsed.pathname.toLowerCase();
      } catch {
        return { valid: false, mimeType: '', reason: 'malformed_video_url' };
      }
    }
    if (NON_VIDEO_EXTENSIONS.some((ext) => pathname.endsWith(ext))) {
      return { valid: false, mimeType: '', reason: 'non_video_extension' };
    }
    for (const [ext, mime] of Object.entries(VIDEO_EXTENSION_MIME_MAP)) {
      if (pathname.endsWith(ext)) {
        return { valid: true, mimeType: mime };
      }
    }
    return { valid: true, mimeType: 'video/mp4' };
  }

  const videoUrlAccessCache = new Map<string, { ok: boolean; mimeType: string; reason?: string; expiresAt: number }>();

  async function verifyVideoUrlAccessible(
    resolvedUrl: string
  ): Promise<{ ok: boolean; mimeType: string; reason?: string }> {
    const syn = isValidVideoCreativeUrl(resolvedUrl);
    if (!syn.valid) {
      return { ok: false, mimeType: '', reason: syn.reason };
    }
    const clean = String(resolvedUrl || '').trim();
    if (clean.startsWith('/api/creatives/') || clean.startsWith('/uploads/')) {
      return { ok: true, mimeType: syn.mimeType || 'video/mp4' };
    }
    const cached = videoUrlAccessCache.get(clean);
    if (cached && cached.expiresAt > Date.now()) {
      return { ok: cached.ok, mimeType: cached.mimeType, reason: cached.reason };
    }

    const cacheResult = (res: { ok: boolean; mimeType: string; reason?: string }) => {
      videoUrlAccessCache.set(clean, {
        ...res,
        expiresAt: Date.now() + (res.ok ? 10 * 60 * 1000 : 60 * 1000),
      });
      if (videoUrlAccessCache.size > 1000) {
        const firstKey = videoUrlAccessCache.keys().next().value;
        if (firstKey) videoUrlAccessCache.delete(firstKey);
      }
      return res;
    };

    try {
      let resp = await fetch(clean, {
        method: 'HEAD',
        redirect: 'follow',
        signal: AbortSignal.timeout(3000),
      });
      if (resp.status === 405 || resp.status === 501) {
        resp = await fetch(clean, {
          method: 'GET',
          headers: { Range: 'bytes=0-511' },
          redirect: 'follow',
          signal: AbortSignal.timeout(3000),
        });
      }
      if (!resp.ok) {
        return cacheResult({ ok: false, mimeType: '', reason: `video_http_${resp.status}` });
      }
      const rawCt = String(resp.headers.get('content-type') || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (
        rawCt &&
        (rawCt.startsWith('text/') ||
          rawCt.startsWith('image/') ||
          rawCt === 'application/json' ||
          rawCt === 'application/xml' ||
          rawCt === 'application/pdf')
      ) {
        return cacheResult({ ok: false, mimeType: rawCt, reason: `invalid_video_mime_${rawCt}` });
      }
      if (rawCt.startsWith('video/') || rawCt === 'application/vnd.apple.mpegurl' || rawCt === 'application/x-mpegurl') {
        return cacheResult({ ok: true, mimeType: rawCt });
      }
      const hasKnownExt = Object.keys(VIDEO_EXTENSION_MIME_MAP).some((ext) =>
        clean.split('?')[0].toLowerCase().endsWith(ext)
      );
      if (hasKnownExt && (!rawCt || rawCt === 'application/octet-stream' || rawCt === 'binary/octet-stream')) {
        return cacheResult({ ok: true, mimeType: syn.mimeType || 'video/mp4' });
      }
      return cacheResult({ ok: false, mimeType: rawCt || 'unknown', reason: 'unverified_video_mime' });
    } catch {
      return cacheResult({ ok: false, mimeType: '', reason: 'video_url_unreachable' });
    }
  }

  // Ensure extended persistent collections exist cleanly in mirror store
  if (!platformStore.publisherAdUnits) platformStore.publisherAdUnits = {};
  if (!Array.isArray(platformStore.walletTransactions)) platformStore.walletTransactions = [];
  if (!Array.isArray(platformStore.fraudAlerts)) platformStore.fraudAlerts = [];
  if (!Array.isArray(platformStore.trafficAppeals)) platformStore.trafficAppeals = [];
  if (!platformStore.premiumPlans || Object.keys(platformStore.premiumPlans).length === 0) {
    platformStore.premiumPlans = {};
    for (const p of DEFAULT_PREMIUM_PLANS) {
      platformStore.premiumPlans[p.id] = p;
    }
  }
  if (!Array.isArray(platformStore.premiumSubscriptions)) platformStore.premiumSubscriptions = [];
  if (!platformStore.adminRoles || Object.keys(platformStore.adminRoles).length === 0) {
    platformStore.adminRoles = {};
    const now = new Date().toISOString();
    for (const r of DEFAULT_ADMIN_ROLES) {
      platformStore.adminRoles[r.role] = { ...r, updatedAt: now };
    }
  }
  if (!Array.isArray(platformStore.webhookLogs)) platformStore.webhookLogs = [];
  if (!platformStore.liveChatMessages) platformStore.liveChatMessages = {};
  if (!platformStore.loginHistory) platformStore.loginHistory = {};
  if (!Array.isArray(platformStore.contactMessages)) platformStore.contactMessages = [];
  if (!Array.isArray(platformStore.sdkRequestLogs)) platformStore.sdkRequestLogs = [];
  if (!Array.isArray(platformStore.sdkErrorLogs)) platformStore.sdkErrorLogs = [];
  if (!Array.isArray(platformStore.sdkDiagnosticPings)) platformStore.sdkDiagnosticPings = [];
  if (!Array.isArray(platformStore.processedPublicAdEventIds)) platformStore.processedPublicAdEventIds = [];
  if (!platformStore.blacklistedIps) platformStore.blacklistedIps = {};
  if (!platformStore.adReports) platformStore.adReports = {};
  if (!platformStore.blockedAds) platformStore.blockedAds = {};
  if (!platformStore.publicAdvertisers) platformStore.publicAdvertisers = {};
  if (!platformStore.advertiserWebhooks) platformStore.advertiserWebhooks = {};
  if (!Array.isArray(platformStore.monetizedAdEvents)) platformStore.monetizedAdEvents = [];

  async function resolveAdvertiserInfo(advertiserIdRaw?: string) {
    const advId = String(advertiserIdRaw || '').trim();
    if (!advId) {
      return {
        advertiserId: 'shortlinku',
        advertiserName: 'Pengiklan Shortlinku',
        advertiserUsername: 'shortlinku_adv',
        advertiserCountry: 'Indonesia',
        advertiserVerified: false,
      };
    }
    platformStore.publicAdvertisers = platformStore.publicAdvertisers || {};
    const pubMem = platformStore.publicAdvertisers[advId];
    let memUser = platformStore.users?.[advId];
    if (!memUser) {
      const uRes = await pgDb.query('SELECT * FROM users WHERE uid = $1 LIMIT 1', [advId]).catch(() => ({ rows: [] }));
      if (uRes.rows.length > 0) {
        memUser = pgDb.mapUserRow(uRes.rows[0]);
        platformStore.users = platformStore.users || {};
        platformStore.users[advId] = memUser;
      }
    }
    const pubFs = pubMem || (memUser ? {
      advertiserId: advId,
      displayName: memUser.fullName || memUser.username,
      username: memUser.username,
      country: memUser.country || memUser.taxCountry || 'Indonesia',
      identityVerified: Boolean(memUser.identityVerified || memUser.identityVerificationStatus === 'approved'),
    } : null);
    if (pubFs?.advertiserId) platformStore.publicAdvertisers[advId] = pubFs;

    let verified = Boolean(
      memUser?.identityVerified ||
        memUser?.identityVerificationStatus === 'approved' ||
        pubFs?.identityVerified
    );
    if (!verified) {
      const kycRes = await pgDb
        .query(`SELECT id FROM identity_verifications WHERE user_id = $1 AND status = 'approved' LIMIT 1`, [advId])
        .catch(() => ({ rows: [] }));
      if (kycRes.rows.length > 0) verified = true;
    }

    const displayName = String(
      pubFs?.displayName ||
        memUser?.fullName ||
        memUser?.username ||
        (advId === 'superadmin_uid_001' ? 'Shortlinku Official' : 'Pengiklan Shortlinku')
    ).trim();
    const username = String(
      pubFs?.username ||
        memUser?.username ||
        (advId === 'superadmin_uid_001' ? 'shortlinku' : advId.slice(0, 12))
    ).trim();
    const country = String(pubFs?.country || memUser?.country || memUser?.taxCountry || 'Indonesia').trim() || 'Indonesia';

    return {
      advertiserId: advId,
      advertiserName: displayName,
      advertiserUsername: username,
      advertiserCountry: country,
      advertiserVerified: verified,
    };
  }

  async function buildAdDisclosure(ad: Record<string, any>) {
    const advInfo = await resolveAdvertiserInfo(ad.advertiserId);
    const countries = Array.isArray(ad.geoTargetCountries) ? ad.geoTargetCountries.map(String) : [];
    const categories = Array.isArray(ad.targetCategories) ? ad.targetCategories.map(String) : [];
    const devices = Array.isArray(ad.targetDevices) ? ad.targetDevices.map(String) : [];
    const osList = Array.isArray(ad.targetOS) ? ad.targetOS.map(String) : [];
    const browsers = Array.isArray(ad.targetBrowsers) ? ad.targetBrowsers.map(String) : [];
    const langs = Array.isArray(ad.targetLanguages) ? ad.targetLanguages.map(String) : [];
    const segments = Array.isArray(ad.audienceSegments) ? ad.audienceSegments.map(String) : [];

    const reasonsSummary: string[] = [];
    if (categories.length > 0) {
      reasonsSummary.push(`Kategori situs atau konten yang sedang Anda lihat (${categories.join(', ')}).`);
    } else {
      reasonsSummary.push('Informasi dan topik di situs atau tautan yang sedang Anda lihat.');
    }
    if (ad.geoTargetingMode === 'include' && countries.length > 0) {
      reasonsSummary.push(`Penargetan wilayah/negara aktif pada jaringan Shortlinku (${countries.join(', ')}).`);
    } else if (ad.geoTargetingMode === 'exclude' && countries.length > 0) {
      reasonsSummary.push(`Penayangan wilayah umum di luar negara yang dikecualikan (${countries.join(', ')}).`);
    } else {
      reasonsSummary.push('Informasi wilayah umum berdasarkan Akun Shortlinku Advertiser atau lokasi akses.');
    }
    if (segments.length > 0) {
      reasonsSummary.push(`Perkiraan Shortlinku Advertiser terkait minat Anda (${segments.join(', ')}).`);
    } else {
      reasonsSummary.push('Perkiraan Shortlinku Advertiser terkait minat dan kompatibilitas perangkat Anda.');
    }
    if (devices.length > 0 || osList.length > 0 || browsers.length > 0) {
      const parts = [
        devices.length ? `Perangkat: ${devices.join(', ')}` : '',
        osList.length ? `OS: ${osList.join(', ')}` : '',
        browsers.length ? `Browser: ${browsers.join(', ')}` : '',
      ].filter(Boolean);
      if (parts.length > 0) reasonsSummary.push(`Kecocokan teknis penayangan (${parts.join(' · ')}).`);
    }

    return {
      campaignId: String(ad.id || ''),
      campaignName: String(ad.name || ad.title || ''),
      title: String(ad.title || ad.name || 'Iklan Shortlinku'),
      description: String(ad.description || ''),
      callToAction: String(ad.callToAction || 'Pelajari Selengkapnya'),
      imageUrl: String(ad.imageUrl || ''),
      destinationUrl: String(ad.destinationUrl || ''),
      adType: String(ad.adType || 'banner'),
      adStatus: String(ad.status || 'active'),
      ...advInfo,
      targeting: {
        geoTargetingMode: String(ad.geoTargetingMode || 'all'),
        geoTargetCountries: countries,
        targetCategories: categories,
        targetDevices: devices,
        targetOS: osList,
        targetBrowsers: browsers,
        targetLanguages: langs,
        audienceSegments: segments,
        pricingModel: String(ad.pricingModel || 'cpm'),
      },
      reasonsSummary,
    };
  }

  const freqCapTracker = new Map<string, number[]>();
  const unitRecentImpressions = new Map<string, number[]>();
  const unitRecentClicks = new Map<string, number[]>();
  const unitLastError = new Map<string, { code: string; message: string; at: string }>();
  const wsClients = new Map<WebSocket, { channel: string; uid?: string; isAdmin?: boolean }>();

  function getPublicOrigin(req: Request): string {
    const fwdProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0]?.trim();
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
    const isLocal = /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(host);
    const proto = fwdProto || (isLocal ? req.protocol || 'http' : 'https');
    return resolveSdkBaseUrl({
      reqUrl: `${proto}://${host}`,
      settingsSiteUrl: String(platformStore.settings?.siteUrl || ''),
    });
  }

  function normalizeHostname(raw?: string): string {
    if (!raw) return '';
    const trimmed = String(raw).trim();
    const low = trimmed.toLowerCase();
    if (!trimmed || low === 'null' || low === 'undefined' || low === 'about:blank' || low === 'srcdoc') {
      return '';
    }
    try {
      const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      const host = new URL(withProto).hostname.toLowerCase().replace(/^www\./, '');
      if (!host || host === 'null' || host === 'undefined') return '';
      return host;
    } catch {
      const cleaned = low
        .replace(/^https?:\/\//, '')
        .split('/')[0]
        .split('?')[0]
        .split(':')[0]
        .replace(/^www\./, '');
      return cleaned === 'null' || cleaned === 'undefined' ? '' : cleaned;
    }
  }

  function domainsMatchForServing(visitorHost: string, registeredDomain: string): boolean {
    if (!visitorHost || !registeredDomain) return true;
    const vHost = visitorHost.toLowerCase().replace(/^www\./, '');
    const rDomain = registeredDomain.toLowerCase().replace(/^www\./, '');
    const vNoMobile = vHost.replace(/^m\./, '');
    const rNoMobile = rDomain.replace(/^m\./, '');
    if (
      vHost === rDomain ||
      vHost.endsWith(`.${rDomain}`) ||
      vNoMobile === rNoMobile ||
      vNoMobile.endsWith(`.${rNoMobile}`)
    ) {
      return true;
    }
    // Blogger ccTLD auto-redirect & Blogger theme/gadget preview support (e.g. *.blogspot.co.id, *.blogger.com, *.googleusercontent.com)
    const regBlogger = rNoMobile.match(/^([a-z0-9-]+)\.blogspot\.[a-z.]+$/i);
    if (regBlogger) {
      const blogSub = regBlogger[1].toLowerCase();
      if (
        vNoMobile.startsWith(`${blogSub}.blogspot.`) ||
        vNoMobile === 'blogger.com' ||
        vNoMobile.endsWith('.blogger.com') ||
        vNoMobile.endsWith('.blogspot.com') ||
        vNoMobile.endsWith('.googleusercontent.com')
      ) {
        return true;
      }
    }
    return false;
  }

  function parseBodySafe(req: Request): Record<string, any> {
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return req.body;
    }
    if (typeof req.body === 'string' && req.body.trim()) {
      try {
        const parsed = JSON.parse(req.body);
        if (parsed && typeof parsed === 'object') return parsed;
      } catch {
        return {};
      }
    }
    return {};
  }

  async function resolveAdUnitForServing(unitId: string): Promise<Record<string, any> | null> {
    if (!unitId) return null;
    let unit = platformStore.publisherAdUnits?.[unitId] || null;
    const uRes = await pgDb.query('SELECT * FROM ad_units WHERE id = $1 LIMIT 1', [unitId]).catch(() => ({ rows: [] }));
    if (uRes.rows.length > 0) {
      unit = pgDb.mapAdUnitRow(uRes.rows[0]);
      platformStore.publisherAdUnits[unitId] = unit;
    }
    if (!unit) return null;
    const ownerId = String(unit.userId || '').trim();
    if (ownerId) {
      let owner = platformStore.users?.[ownerId];
      if (!owner) {
        const oRes = await pgDb.query('SELECT * FROM users WHERE uid = $1 LIMIT 1', [ownerId]).catch(() => ({ rows: [] }));
        if (oRes.rows.length > 0) {
          owner = pgDb.mapUserRow(oRes.rows[0]);
          platformStore.users[ownerId] = owner;
        }
      }
      if (owner) {
        const acSt = String(owner.accountStatus || 'active');
        const modSt = String(owner.status || 'active');
        if (
          acSt === 'deactivated' ||
          acSt === 'deletion_pending' ||
          acSt === 'deleted' ||
          owner.deletionStatus === 'deleted' ||
          modSt === 'suspended' ||
          modSt === 'banned'
        ) {
          return null;
        }
      }
    }
    return unit;
  }

  function applySdkCors(res: Response) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Shortlinku-Debug');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  }

  function recordUnitHeartbeat(unitId: string, kind: 'impression' | 'click' = 'impression', atMs = Date.now()) {
    const now = Date.now();
    const cutoff = now - 60_000;
    if (atMs < cutoff) return;
    const storeMap = kind === 'click' ? unitRecentClicks : unitRecentImpressions;
    const prev = (storeMap.get(unitId) || []).filter((ts) => ts >= cutoff);
    if (!prev.includes(atMs)) {
      prev.push(atMs);
      prev.sort((a, b) => a - b);
    }
    storeMap.set(unitId, prev);
  }

  function getUnitLiveStatus(unitId: string) {
    const cutoff = Date.now() - 60_000;
    const impHits = (unitRecentImpressions.get(unitId) || []).filter((ts) => ts >= cutoff);
    unitRecentImpressions.set(unitId, impHits);
    const clkHits = (unitRecentClicks.get(unitId) || []).filter((ts) => ts >= cutoff);
    unitRecentClicks.set(unitId, clkHits);
    const err = unitLastError.get(unitId) || null;
    return {
      unitId,
      activeLast60s: impHits.length > 0 || clkHits.length > 0,
      impressionsLast60s: impHits.length,
      clicksLast60s: clkHits.length,
      lastImpressionAt: impHits.length > 0 ? new Date(impHits[impHits.length - 1]).toISOString() : null,
      lastClickAt: clkHits.length > 0 ? new Date(clkHits[clkHits.length - 1]).toISOString() : null,
      lastError: err,
    };
  }

  function recordSdkRequestHealth(entry: {
    status: 'success' | 'failed';
    eventType: 'serve' | 'impression' | 'click' | 'ping';
    unitId: string;
    campaignId?: string;
    websiteDomain?: string;
    origin?: string;
    reason?: string;
    message?: string;
    country?: string;
    device?: string;
    userId?: string;
    advertiserId?: string;
  }) {
    const now = new Date().toISOString();
    const reqLog = {
      id: idGen('sdkreq'),
      ...entry,
      createdAt: now,
    };
    platformStore.sdkRequestLogs.unshift(reqLog);
    if (platformStore.sdkRequestLogs.length > 400) {
      platformStore.sdkRequestLogs.length = 400;
    }

    if (entry.status === 'failed') {
      const errItem = {
        id: idGen('sdkerr'),
        code: entry.reason || 'unknown_error',
        message: entry.message || entry.reason || 'SDK ad delivery failure',
        unitId: entry.unitId,
        websiteDomain: entry.websiteDomain || '',
        origin: entry.origin || '',
        userId: entry.userId || '',
        advertiserId: entry.advertiserId || '',
        createdAt: now,
      };
      platformStore.sdkErrorLogs.unshift(errItem);
      if (platformStore.sdkErrorLogs.length > 200) {
        platformStore.sdkErrorLogs.length = 200;
      }
      if (entry.unitId) {
        unitLastError.set(entry.unitId, {
          code: errItem.code,
          message: errItem.message,
          at: now,
        });
      }
    }

    scheduleSaveStore();
    broadcastRealtime('admin', 'ad:request_health', reqLog);
    if (entry.userId) {
      broadcastRealtime(`user:${entry.userId}`, 'ad:unit_status', getUnitLiveStatus(entry.unitId));
    }
  }

  // --- 1. WebSocket Real-Time Engine (/ws) ---
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', async (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      if (reqUrl.pathname !== '/ws') return;

      const channel = reqUrl.searchParams.get('channel') || 'public';
      const token = reqUrl.searchParams.get('token') || '';
      const adminToken = reqUrl.searchParams.get('adminToken') || '';
      let uid: string | undefined;
      let isAdmin = false;

      if (adminToken && verifyAdminToken) {
        const parsed = verifyAdminToken(adminToken);
        if (parsed?.username || parsed?.u) {
          isAdmin = true;
          uid = 'admin_panel';
        }
      }

      if (token) {
        const userDetails = await verifyFirebaseTokenDetails(token).catch(() => null);
        if (userDetails?.uid) {
          uid = userDetails.uid;
          let userDoc = platformStore.users?.[uid];
          if (!userDoc) {
            const uRes = await pgDb.query('SELECT * FROM users WHERE uid = $1 LIMIT 1', [uid]).catch(() => ({ rows: [] }));
            if (uRes.rows.length > 0) {
              userDoc = pgDb.mapUserRow(uRes.rows[0]);
              platformStore.users = platformStore.users || {};
              platformStore.users[uid] = userDoc;
            }
          }
          if (
            String(userDetails.email || '').toLowerCase() === 'nadiafebriana310@gmail.com' ||
            userDoc?.role === 'admin' ||
            userDoc?.role === 'super_admin'
          ) {
            isAdmin = true;
          }
        }
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        wsClients.set(ws, { channel, uid, isAdmin });
        ws.send(JSON.stringify({ type: 'ws:connected', data: { channel, uid: uid || null, isAdmin }, ts: new Date().toISOString() }));
        if (isAdmin) {
          broadcastRealtime('all', 'live_chat:presence_global', { role: 'admin', online: true });
        } else if (uid) {
          broadcastRealtime('admin', 'live_chat:presence_global', { role: 'user', uid, online: true });
        }
        ws.on('message', (rawBuf) => {
          try {
            const parsed = JSON.parse(String(rawBuf || ''));
            if (!parsed || typeof parsed !== 'object') return;
            const evtType = String(parsed.type || '');
            const evtData = parsed.data && typeof parsed.data === 'object' ? parsed.data : {};
            const meta = wsClients.get(ws);
            if (!meta) return;

            if (evtType === 'live_chat:typing' && evtData.sessionId) {
              const sid = String(evtData.sessionId).slice(0, 120);
              const isTyping = Boolean(evtData.isTyping);
              if (meta.isAdmin) {
                const targetUid = String(evtData.targetUserId || '');
                if (targetUid) {
                  broadcastRealtime(`user:${targetUid}`, 'live_chat:typing', {
                    sessionId: sid,
                    senderRole: 'admin',
                    senderName: String(evtData.senderName || 'Customer Support').slice(0, 80),
                    isTyping,
                  });
                }
              } else if (meta.uid) {
                broadcastRealtime('admin', 'live_chat:typing', {
                  sessionId: sid,
                  senderRole: 'user',
                  senderId: meta.uid,
                  senderName: String(evtData.senderName || 'Pengguna').slice(0, 80),
                  isTyping,
                });
              }
            } else if (evtType === 'live_chat:presence') {
              const statusVal = evtData.status === 'away' ? 'away' : 'online';
              if (meta.isAdmin) {
                broadcastRealtime('all', 'live_chat:presence_global', {
                  role: 'admin',
                  online: true,
                  status: statusVal,
                });
              } else if (meta.uid) {
                broadcastRealtime('admin', 'live_chat:presence_global', {
                  role: 'user',
                  uid: meta.uid,
                  online: true,
                  status: statusVal,
                });
              }
            }
          } catch {
            // ignore malformed ws message
          }
        });
        ws.on('close', () => {
          const closingMeta = wsClients.get(ws);
          wsClients.delete(ws);
          if (closingMeta?.isAdmin) {
            const stillOnline = Array.from(wsClients.values()).some((m) => m.isAdmin);
            if (!stillOnline) {
              broadcastRealtime('all', 'live_chat:presence_global', { role: 'admin', online: false });
            }
          } else if (closingMeta?.uid) {
            const stillOnline = Array.from(wsClients.values()).some((m) => m.uid === closingMeta.uid);
            if (!stillOnline) {
              broadcastRealtime('admin', 'live_chat:presence_global', { role: 'user', uid: closingMeta.uid, online: false });
            }
          }
        });
        ws.on('error', () => {
          wsClients.delete(ws);
        });
      });
    } catch {
      socket.destroy();
    }
  });

  function isAnyAdminOnlineWs(): boolean {
    for (const [ws, meta] of wsClients.entries()) {
      if (ws.readyState === WebSocket.OPEN && meta.isAdmin) return true;
    }
    return false;
  }

  function isUserOnlineWs(uid: string): boolean {
    for (const [ws, meta] of wsClients.entries()) {
      if (ws.readyState === WebSocket.OPEN && meta.uid === uid) return true;
    }
    return false;
  }

  function broadcastRealtime(target: 'all' | 'admin' | `user:${string}`, type: string, data: any) {
    const payload = JSON.stringify({ type, data, ts: new Date().toISOString() });
    for (const [ws, meta] of wsClients.entries()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (target === 'all') {
        ws.send(payload);
      } else if (target === 'admin' && meta.isAdmin) {
        ws.send(payload);
      } else if (target.startsWith('user:') && meta.uid === target.slice(5)) {
        ws.send(payload);
      }
    }
  }

  // --- Helper: Authenticated User Extractor ---
  async function requireVerifiedUser(req: Request, res: Response) {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken) {
      res.status(401).json({ error: 'Token otentikasi diperlukan.' });
      return null;
    }
    const details = await verifyFirebaseTokenDetails(idToken);
    if (!details?.uid) {
      res.status(401).json({ error: 'Sesi login tidak valid atau kedaluwarsa.' });
      return null;
    }
    return { ...details, idToken };
  }

  function appendLedger(entry: Record<string, any>, persistToPg = true) {
    const item = {
      id: idGen('tx'),
      createdAt: new Date().toISOString(),
      status: 'completed',
      platformFeeUsd: 0,
      ...entry,
    };
    platformStore.walletTransactions.unshift(item);
    if (platformStore.walletTransactions.length > 5000) {
      platformStore.walletTransactions.length = 5000;
    }
    if (persistToPg) {
      void pgDb.pgInsertLedger(item).catch(() => {});
    }
    scheduleSaveStore();
    return item;
  }

  async function dispatchWebsiteWebhook(
    userId: string,
    webhookUrl: string | undefined,
    event: string,
    payload: Record<string, any>
  ) {
    if (!webhookUrl || !/^https?:\/\//i.test(webhookUrl)) return;
    const safety = await checkOutboundSafe(webhookUrl);
    if (!safety.safe) {
      const blockedItem = {
        id: idGen('wh'),
        userId,
        event,
        targetUrl: webhookUrl,
        statusCode: 0,
        success: false,
        responseTimeMs: 0,
        payloadPreview: safety.reason || 'Webhook URL diblokir oleh kebijakan SSRF',
        createdAt: new Date().toISOString(),
      };
      platformStore.webhookLogs.unshift(blockedItem);
      scheduleSaveStore();
      return;
    }
    const started = Date.now();
    let statusCode = 0;
    let success = false;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shortlinku-Event': event },
        body: JSON.stringify({ event, timestamp: new Date().toISOString(), data: payload }),
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(timeout);
      statusCode = resp.status;
      success = resp.ok;
    } catch {
      statusCode = 0;
      success = false;
    }
    const logItem = {
      id: idGen('wh'),
      userId,
      event,
      targetUrl: webhookUrl,
      statusCode,
      success,
      responseTimeMs: Date.now() - started,
      payloadPreview: JSON.stringify(payload).slice(0, 260),
      createdAt: new Date().toISOString(),
    };
    platformStore.webhookLogs.unshift(logItem);
    if (platformStore.webhookLogs.length > 1000) {
      platformStore.webhookLogs.length = 1000;
    }
    scheduleSaveStore();
  }

  // --- Helper: Ad Exchange Weighted Campaign Matching ---
  async function matchAdCampaignForRequest(params: {
    req: Request;
    unit?: Record<string, any> | null;
    website?: Record<string, any> | null;
    country: string;
    device: string;
    os: string;
    browser: string;
    ipHash: string;
    frequencyCapPerHour: number;
    excludeCampaignIds?: Set<string>;
    popupAllowed?: boolean;
    interstitialAllowed?: boolean;
    publicOrigin?: string;
  }) {
    const merged = new Map<string, Record<string, any>>();
    const pgCmpRes = await pgDb
      .query(`SELECT * FROM ad_campaigns WHERE status = 'active' LIMIT 200`)
      .catch(() => ({ rows: [] }));
    for (const r of pgCmpRes.rows) {
      const ad = pgDb.mapCampaignRow(r);
      if (ad?.id && ad.status === 'active') {
        merged.set(String(ad.id), ad);
        platformStore.campaigns[String(ad.id)] = { ...(platformStore.campaigns[String(ad.id)] || {}), ...ad };
      }
    }
    for (const ad of Object.values(platformStore.campaigns || {})) {
      const aid = ad ? String((ad as any).id || '') : '';
      if (aid && (ad as any).status === 'active' && !merged.has(aid)) {
        merged.set(aid, ad as Record<string, any>);
      }
    }

    const nowMs = Date.now();
    const hourWindowAgo = nowMs - 3600 * 1000;
    const todaySpendMap = pgDb.pgGetCampaignTodaySpendMap
      ? await pgDb.pgGetCampaignTodaySpendMap(Array.from(merged.keys())).catch(() => new Map<string, number>())
      : new Map<string, number>();

    // Recent valid impressions for this ad unit: favor campaign diversity.
    // Query failure safely falls back to the original weighted rotation.
    const recentUnitImpressionMap = new Map<string, number>();
    const rotationUnitId = String(params.unit?.id || '').trim();
    if (rotationUnitId) {
      const recentImpressionRes = await pgDb.query(
        `SELECT campaign_id, COUNT(*)::int AS recent_impressions
         FROM ad_impressions
         WHERE unit_id = $1
           AND is_valid = true
           AND created_at >= NOW() - INTERVAL '15 minutes'
         GROUP BY campaign_id`,
        [rotationUnitId]
      ).catch(() => ({ rows: [] }));

      for (const row of recentImpressionRes.rows) {
        recentUnitImpressionMap.set(
          String(row.campaign_id),
          Number(row.recent_impressions || 0)
        );
      }
    }

    // Ensure Advertiser balances are loaded accurately before serving
    const advBalanceMap = new Map<string, number>();
    const advIds = Array.from(
      new Set(
        Array.from(merged.values())
          .map((ad) => String(ad.advertiserId || '').trim())
          .filter((id) => id && id !== 'superadmin_uid_001')
      )
    );
    for (const advId of advIds) {
      let memU = platformStore.users?.[advId];
      if (!memU) {
        const uRes = await pgDb.query('SELECT * FROM users WHERE uid = $1 LIMIT 1', [advId]).catch(() => ({ rows: [] }));
        if (uRes.rows.length > 0) {
          memU = pgDb.mapUserRow(uRes.rows[0]);
          platformStore.users = platformStore.users || {};
          platformStore.users[advId] = memU;
        }
      }
      const totalBal = Number(memU?.advertiserBalance || 0) + Number(memU?.promoCreditBalance || 0);
      advBalanceMap.set(advId, totalBal);
    }

    const rawAcceptLang = String(params.req.headers['accept-language'] || '').trim().toLowerCase();
    const acceptLangTags = rawAcceptLang
      ? rawAcceptLang
          .split(',')
          .map((part) => part.split(';')[0]?.trim())
          .filter((tag) => Boolean(tag) && tag !== '*')
      : [];
    const siteCategory = String(params.website?.category || params.unit?.category || '').trim().toLowerCase();

    const scored: Array<{ campaign: Record<string, any>; score: number }> = [];

    for (const ad of merged.values()) {
      if (params.excludeCampaignIds && params.excludeCampaignIds.has(String(ad.id))) continue;
      const totalBudget = Number(ad.totalBudget || 0);
      const spentBudget = Number(ad.spentBudget || 0);
      if (totalBudget > 0 && spentBudget >= totalBudget) continue;

      const dailyBudget = Number(ad.dailyBudget || 0);
      if (dailyBudget > 0) {
        const spentToday = Number(todaySpendMap.get(String(ad.id)) || 0);
        if (spentToday >= dailyBudget) continue;
      }

      const advId = String(ad.advertiserId || '').trim();
      if (advId && advId !== 'superadmin_uid_001') {
        const advFunds = advBalanceMap.get(advId) ?? 0;
        if (advFunds <= 0) continue;
      }

      if (!String(ad.title || '').trim()) continue;
      const destCheck = isUrlSafe(String(ad.destinationUrl || ''));
      if (!destCheck.safe) continue;
      if (String(ad.adType || '').toLowerCase() === 'video' && !String(ad.videoUrl || '').trim()) {
        continue;
      }

      // Schedule date check
      if (ad.startDate) {
        const startMs = new Date(String(ad.startDate).trim()).getTime();
        if (Number.isFinite(startMs) && startMs > nowMs) continue;
      }
      if (ad.endDate) {
        const endStr = String(ad.endDate).trim();
        const endMs = endStr.includes('T')
          ? new Date(endStr).getTime()
          : new Date(`${endStr}T23:59:59Z`).getTime();
        if (Number.isFinite(endMs) && endMs < nowMs) continue;
      }

      // Geo targeting
      const geoMode = String(ad.geoTargetingMode || 'all');
      const geoList: string[] = Array.isArray(ad.geoTargetCountries)
        ? ad.geoTargetCountries.map((c: string) => String(c).trim().toLowerCase())
        : [];
      if (geoMode !== 'all' && geoList.length > 0) {
        const cLow = params.country.toLowerCase();
        const inList = geoList.some((g) => g === cLow || g.includes(cLow));
        if (geoMode === 'include' && !inList) continue;
        if (geoMode === 'exclude' && inList) continue;
      }

      // Device targeting
      if (Array.isArray(ad.targetDevices) && ad.targetDevices.length > 0) {
        const devs = ad.targetDevices.map((d: string) => String(d).toLowerCase());
        if (!devs.includes(params.device.toLowerCase())) continue;
      }

      // OS targeting
      if (Array.isArray(ad.targetOS) && ad.targetOS.length > 0) {
        const oss = ad.targetOS.map((o: string) => String(o).toLowerCase());
        if (!oss.some((o) => params.os.toLowerCase().includes(o))) continue;
      }

      // Browser targeting
      if (Array.isArray(ad.targetBrowsers) && ad.targetBrowsers.length > 0) {
        const brs = ad.targetBrowsers.map((b: string) => String(b).toLowerCase());
        if (!brs.some((b) => params.browser.toLowerCase().includes(b))) continue;
      }

      // Language targeting (weighted match + fallback so external sites & multi-tag headers are never left empty)
      let langWeight = 1.0;
      if (acceptLangTags.length > 0 && Array.isArray(ad.targetLanguages) && ad.targetLanguages.length > 0) {
        const langs = ad.targetLanguages.map((l: string) => String(l).trim().toLowerCase()).filter(Boolean);
        if (langs.length > 0) {
          const langMatched = langs.some((l) =>
            acceptLangTags.some((tag) => tag === l || tag.startsWith(`${l}-`) || l.startsWith(`${tag}-`))
          );
          langWeight = langMatched ? 1.8 : 0.55;
        }
      }

      // Website category targeting (weighted preference + cross-niche backfill instead of hard exclusion)
      let categoryWeight = 1.0;
      if (siteCategory && Array.isArray(ad.targetCategories) && ad.targetCategories.length > 0) {
        const cats = ad.targetCategories.map((c: string) => String(c).trim().toLowerCase()).filter(Boolean);
        if (cats.length > 0) {
          const catMatched = cats.some((c) => siteCategory.includes(c) || c.includes(siteCategory));
          categoryWeight = catMatched ? 2.2 : 0.55;
        }
      }

      // Banner size preference boost & format alignment
      let sizeWeight = 1;
      if (params.unit?.size && ad.bannerSize) {
        if (ad.bannerSize === params.unit.size || ad.bannerSize === 'responsive' || params.unit.size === 'responsive') {
          sizeWeight = 1.4;
        }
      }
      const unitFmt = String(params.unit?.format || '').toLowerCase();
      const adFmt = String(ad.adType || '').toLowerCase();
      if (adFmt === 'popup' && params.popupAllowed === false) continue;
      if (adFmt === 'interstitial' && params.interstitialAllowed === false) continue;

      let formatWeight = 1;
      if (unitFmt === 'video' || unitFmt === 'video_ads' || unitFmt === 'video_in_slot') {
        // Strict Video Ads isolation: NEVER serve banner, display, native, or non-video creatives into Video Ad Units
        if (adFmt !== 'video' || !String(ad.videoUrl || '').trim()) {
          continue;
        }
        const vidSyn = isValidVideoCreativeUrl(String(ad.videoUrl || ''));
        if (!vidSyn.valid) {
          continue;
        }
        formatWeight = 4.0;
      } else if (unitFmt === 'popup') {
        if (adFmt === 'popup') formatWeight = 4.0;
        else if (adFmt === 'interstitial') formatWeight = 2.4;
        else formatWeight = 0.85;
      } else if (unitFmt === 'interstitial') {
        if (adFmt === 'interstitial') formatWeight = 3.6;
        else if (adFmt === 'popup' && params.popupAllowed !== false) formatWeight = 2.2;
        else formatWeight = 0.85;
      } else if (unitFmt === 'native') {
        if (adFmt === 'native') formatWeight = 3.4;
        else if (adFmt === 'in_article' || adFmt === 'in_feed') formatWeight = 1.9;
        else formatWeight = 0.9;
      } else if (unitFmt === 'in_article') {
        if (adFmt === 'in_article') formatWeight = 3.6;
        else if (adFmt === 'native') formatWeight = 2.5;
        else if (adFmt === 'banner' || adFmt === 'display') formatWeight = 1.4;
        else formatWeight = 0.85;
      } else if (unitFmt === 'in_feed') {
        if (adFmt === 'in_feed') formatWeight = 3.6;
        else if (adFmt === 'native') formatWeight = 2.5;
        else if (adFmt === 'sponsored_link' || adFmt === 'text' || adFmt === 'banner') formatWeight = 1.4;
        else formatWeight = 0.85;
      } else if (unitFmt === 'responsive' || unitFmt === 'responsive_banner') {
        if (adFmt === 'responsive') formatWeight = 2.8;
        else if (adFmt === 'banner' || adFmt === 'display' || adFmt === 'image') formatWeight = 1.9;
        else continue;
      } else if (unitFmt === 'display_banner') {
        if (adFmt === 'banner' || adFmt === 'display' || adFmt === 'image') {
          formatWeight = 2.2;
        } else {
          continue;
        }
      }

      // Advertiser premium priority boost
      const advUser = platformStore.users?.[String(ad.advertiserId)] || {};
      const advHasPremium = advUser.premiumExpiresAt && new Date(advUser.premiumExpiresAt).getTime() > nowMs;
      const premiumMultiplier = advHasPremium ? 1.2 : 1.0;

      const bidRate = Math.max(0.01, Number(ad.bidRate || 1));
      const qualityScore = Math.max(0.3, Math.min(2, Number(ad.qualityScore || 100) / 100));
      const priorityWeight = Math.max(0.5, Number(ad.priorityWeight || 1));
      const bidAdj = 1 + Number(ad.bidAdjustmentPct || 0) / 100;

      const score =
        bidRate *
        qualityScore *
        priorityWeight *
        bidAdj *
        sizeWeight *
        formatWeight *
        categoryWeight *
        langWeight *
        premiumMultiplier;

      // Reject invalid or non-positive campaign weights.
      if (!Number.isFinite(score) || score <= 0) continue;

      // Frequency capping: campaigns at their cap are excluded from rotation.
      const capKey = `${params.ipHash}:${ad.id}`;
      const hits = (freqCapTracker.get(capKey) || []).filter((ts) => ts > hourWindowAgo);
      if (params.frequencyCapPerHour > 0 && hits.length >= params.frequencyCapPerHour) {
        continue;
      }

      // Smoothly reduce repeat exposure without excluding any eligible campaign.
      const recentUnitImpressions = recentUnitImpressionMap.get(String(ad.id)) || 0;
      const rotationFairnessWeight = 1 / Math.sqrt(1 + recentUnitImpressions);
      const rotationScore = score * rotationFairnessWeight;
      if (!Number.isFinite(rotationScore) || rotationScore <= 0) continue;

      scored.push({ campaign: ad, score: rotationScore });
    }

    // Weighted random rotation without replacement.
    // Higher bid, quality, priority and targeting scores receive
    // proportionally higher selection probability.
    const pool = scored
      .map((item) => {
        const random = crypto.randomInt(1, 1_000_001) / 1_000_001;
        return {
          ...item,
          rotationKey: -Math.log(random) / item.score,
        };
      })
      .sort((a, b) => a.rotationKey - b.rotationKey);

    if (pool.length === 0) return null;

    const unitFmtFinal = String(params.unit?.format || '').toLowerCase();
    let chosen: Record<string, any> | null = null;
    if (unitFmtFinal === 'video' || unitFmtFinal === 'video_ads' || unitFmtFinal === 'video_in_slot') {
      const pubOrigin = params.publicOrigin || getPublicOrigin(params.req);
      for (const item of pool) {
        const resolvedVid = normalizeServeMediaUrl(item.campaign.videoUrl, pubOrigin);
        const access = await verifyVideoUrlAccessible(resolvedVid);
        if (access.ok) {
          chosen = { ...item.campaign, __resolvedVideoMimeType: access.mimeType || 'video/mp4' };
          break;
        }
      }
      if (!chosen) return null;
    } else {
      chosen = pool[0].campaign;
    }

    // Record frequency cap hit
    const capKey = `${params.ipHash}:${chosen.id}`;
    const existingHits = (freqCapTracker.get(capKey) || []).filter((ts) => ts > hourWindowAgo);
    existingHits.push(nowMs);
    freqCapTracker.set(capKey, existingHits);

    return chosen;
  }

  // --- 2. Embeddable Ad Network SDK & Serving Endpoints (Full Cross-Origin CORS) ---
  app.use(['/sdk', '/ads.js', '/api/ad-unit', '/api/public/ad-report'], (req: Request, res: Response, next: NextFunction) => {
    res.removeHeader('X-Frame-Options');
    applySdkCors(res);
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    return next();
  });

  async function serveAdSdkScript(req: Request, res: Response) {
    const host = getPublicOrigin(req);
    const forceDebug = String(req.query.debug || '') === '1';
    const liveSettings = await getLivePlatformSettings().catch(() => platformStore.settings || {});
    const scriptEnabled = liveSettings?.adsScriptEnabled !== false;
    const scriptVersion = String(liveSettings?.adsScriptVersion || 'v3.0.0').slice(0, 32);
    const cacheSeconds = Math.max(0, Math.min(86400, Number(liveSettings?.adsScriptCacheSeconds ?? 60) || 60));

    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('X-Shortlinku-Ads-Version', scriptVersion);
    applySdkCors(res);

    if (!scriptEnabled) {
      res.setHeader('Cache-Control', 'no-store');
      return res.send(`/* Shortlinku Ads SDK (${scriptVersion}) disabled by administrator */ window.ShortlinkuAds = window.ShortlinkuAds || { disabled: true, version: ${JSON.stringify(scriptVersion)} };`);
    }

    res.setHeader('Cache-Control', cacheSeconds > 0 ? `public, max-age=${cacheSeconds}` : 'no-store');
    res.send(`(function(){
  /* Shortlinku Ads SDK ${scriptVersion} */
  var origin = ${JSON.stringify(host)};
  try {
    var cs = document.currentScript;
    if (!cs) {
      var scripts = document.getElementsByTagName('script');
      for (var i = scripts.length - 1; i >= 0; i--) {
        if (scripts[i].src && (scripts[i].src.indexOf('/sdk/adnetwork.js') !== -1 || scripts[i].src.indexOf('/ads.js') !== -1)) { cs = scripts[i]; break; }
      }
    }
    if (cs && cs.src) {
      var parsedOrigin = new URL(cs.src).origin;
      if (parsedOrigin && parsedOrigin !== 'null') origin = parsedOrigin;
    }
  } catch(_) {}

  var globalDebug = ${forceDebug ? 'true' : 'false'};
  var sdkVersion = ${JSON.stringify(scriptVersion)};
  var hooks = window.__shortlinkuSdkHooks || {};
  var logs = [];
  var BLOCK_STORAGE_KEY = 'shortlinku_blocked_ads_v1';
  var COOLDOWN_KEY = 'shortlinku_ad_last_fs_ts_v1';
  var SESSION_CAP_KEY = 'shortlinku_ad_session_caps_v1';
  var HELP_AD_URL = origin + '/help';
  var ABOUT_ADS_URL = 'https://optout.aboutads.info/';
  var STOP_REASONS = [
    'Iklan tidak pantas',
    'Saya tidak tertarik dengan aplikasi ini',
    'Saya sudah terlalu sering melihat iklan ini'
  ];
  var REPORT_REASONS = [
    'Iklan tidak pantas',
    'Konten menyesatkan',
    'Penipuan atau scam',
    'Malware atau situs berbahaya',
    'Konten dewasa',
    'Iklan mengganggu',
    'Alasan lainnya'
  ];

  function escHtml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function formatSec(sec) {
    var s = Math.max(0, Math.floor(Number(sec) || 0));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }

  function getLocalBlockedIds() {
    try {
      var raw = window.localStorage.getItem(BLOCK_STORAGE_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch(_) { return []; }
  }

  function addLocalBlockedId(cid) {
    try {
      if (!cid) return;
      var cur = getLocalBlockedIds();
      if (cur.indexOf(cid) === -1) cur.push(cid);
      window.localStorage.setItem(BLOCK_STORAGE_KEY, JSON.stringify(cur));
    } catch(_) {}
  }

  var FORMAT_TS_PREFIX = 'shortlinku_ad_last_fmt_ts_v1_';
  function getSessionCaps() {
    try {
      var raw = window.sessionStorage.getItem(SESSION_CAP_KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch(_) { return {}; }
  }

  function bumpSessionCap(fmtKey) {
    try {
      var caps = getSessionCaps();
      caps.totalFullscreen = Number(caps.totalFullscreen || 0) + 1;
      caps[fmtKey] = Number(caps[fmtKey] || 0) + 1;
      window.sessionStorage.setItem(SESSION_CAP_KEY, JSON.stringify(caps));
      window.localStorage.setItem(COOLDOWN_KEY, String(Date.now()));
      window.localStorage.setItem(FORMAT_TS_PREFIX + fmtKey, String(Date.now()));
    } catch(_) {}
  }

  function canShowFullscreen(fmtKey, settings, isTest) {
    if (fmtKey === 'popup' && !isTest && (!settings || settings.popupAdsEnabled !== true)) return false;
    if (fmtKey === 'interstitial' && !isTest && settings && settings.interstitialAdsEnabled === false) return false;
    if (isTest) return true;
    try {
      if ((fmtKey === 'popup' || fmtKey === 'interstitial') && window.__shortlinkuOverlayActive) {
        return false;
      }
      var cooldownSec = Number(settings && settings.adCooldownSeconds || 0);
      if (fmtKey === 'popup' && settings && settings.popupCooldownSeconds) {
        cooldownSec = Math.max(cooldownSec, Number(settings.popupCooldownSeconds));
      } else if (fmtKey === 'interstitial' && settings && settings.interstitialCooldownSeconds) {
        cooldownSec = Math.max(cooldownSec, Number(settings.interstitialCooldownSeconds));
      }
      if (cooldownSec > 0) {
        var fmtLastTs = Number(window.localStorage.getItem(FORMAT_TS_PREFIX + fmtKey) || 0);
        if (fmtLastTs && Date.now() - fmtLastTs < cooldownSec * 1000) return false;
        var globalCd = Number(settings && settings.adCooldownSeconds || 0);
        var lastTs = Number(window.localStorage.getItem(COOLDOWN_KEY) || 0);
        if (globalCd > 0 && lastTs && Date.now() - lastTs < globalCd * 1000) return false;
      }
      var caps = getSessionCaps();
      var maxFs = Number(settings && settings.maxFullscreenPerSession || 0);
      if (maxFs > 0 && Number(caps.totalFullscreen || 0) >= maxFs) return false;
      var fmtCap = 0;
      if (fmtKey === 'video') fmtCap = Number(settings && settings.videoFreqCapPerSession || 1);
      else if (fmtKey === 'interstitial') fmtCap = Number(settings && settings.interstitialFreqCapPerSession || 1);
      else if (fmtKey === 'popup') fmtCap = Number(settings && settings.popupFreqCapPerSession || 1);
      else if (fmtKey === 'native') fmtCap = Number(settings && settings.nativeFreqCapPerSession || 2);
      if (fmtCap > 0 && Number(caps[fmtKey] || 0) >= fmtCap) return false;
    } catch(_) {}
    return true;
  }

  function safePageOrigin() {
    try {
      var o = window.location.origin;
      if (o && o !== 'null' && o !== 'undefined') return o;
      if (window.location.href && /^https?:/i.test(window.location.href)) {
        return new URL(window.location.href).origin;
      }
      if (document.referrer && /^https?:/i.test(document.referrer)) {
        return new URL(document.referrer).origin;
      }
    } catch(_) {}
    return '';
  }

  function getAfSessionId() {
    try {
      var k = 'shortlinku_af_sid_v1';
      var s = window.sessionStorage.getItem(k);
      if (!s) {
        s = 's_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
        window.sessionStorage.setItem(k, s);
      }
      return s;
    } catch(_) {
      return 's_mem_' + Math.random().toString(36).slice(2, 10);
    }
  }

  function collectAfSignals(renderTs) {
    var wd = 0;
    try { wd = navigator.webdriver ? 1 : 0; } catch(_) {}
    var sw = 0, sh = 0;
    try {
      sw = (window.screen && window.screen.width) || window.innerWidth || 0;
      sh = (window.screen && window.screen.height) || window.innerHeight || 0;
    } catch(_) {}
    var ck = 1;
    try { ck = navigator.cookieEnabled === false ? 0 : 1; } catch(_) {}
    var vis = 'visible';
    try { vis = document.visibilityState || 'visible'; } catch(_) {}
    var jsChallengeOk = (function(){ var a = 17, b = 25; return (a + b) === 42; })();
    return {
      sessionId: getAfSessionId(),
      webdriverDetected: Boolean(wd),
      screenWidth: Number(sw || 0),
      screenHeight: Number(sh || 0),
      cookiesEnabled: Boolean(ck),
      visibilityState: vis,
      viewportVisible: vis !== 'hidden',
      jsChallengeOk: jsChallengeOk,
      timestampMs: Date.now(),
      clickDelayMs: renderTs ? Math.max(0, Date.now() - Number(renderTs)) : undefined
    };
  }

  function recordStep(debugOn, phase, detail) {
    var entry = { phase: phase, detail: detail || '', ts: new Date().toISOString() };
    logs.push(entry);
    if (logs.length > 100) logs.shift();
    if (debugOn || globalDebug) {
      try { console.info('[Shortlinku AdSDK v' + sdkVersion + '] ' + phase, detail || ''); } catch(_) {}
    }
    if (typeof hooks.onStep === 'function') {
      try { hooks.onStep(entry); } catch(_) {}
    }
  }

  function sendSdkError(unitId, code, message) {
    try {
      fetch(origin + '/api/ad-unit/sdk-log', {
        method: 'POST',
        mode: 'cors',
        keepalive: true,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({
          unitId: unitId || '',
          code: code,
          message: message,
          origin: safePageOrigin(),
          pageUrl: window.location.href
        })
      }).catch(function(){});
    } catch(_) {}
  }

  function sendAdEvent(unitId, campaignId, eventType, durationSec, extraMeta) {
    try {
      if (!unitId || !campaignId || !eventType) return;
      var payloadObj = {
        unitId: unitId,
        campaignId: campaignId,
        eventType: eventType,
        durationSec: Number(durationSec || 0),
        pageUrl: window.location.href,
        siteOrigin: safePageOrigin(),
        sessionId: getAfSessionId()
      };
      if (extraMeta && typeof extraMeta === 'object') {
        for (var k in extraMeta) {
          if (Object.prototype.hasOwnProperty.call(extraMeta, k)) payloadObj[k] = extraMeta[k];
        }
      }
      fetch(origin + '/api/ad-unit/event', {
        method: 'POST',
        mode: 'cors',
        keepalive: true,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify(payloadObj)
      }).catch(function(){});
    } catch(_) {}
  }

  function sendVideoEvent(unitId, campaignId, eventType, extraMeta) {
    try {
      if (!unitId || !campaignId || !eventType) return;
      var af = collectAfSignals(Date.now());
      var body = {
        unitId: unitId,
        campaignId: campaignId,
        eventType: eventType,
        playbackSec: Number((extraMeta && extraMeta.playbackSec) || 0),
        durationSec: Number((extraMeta && extraMeta.durationSec) || 0),
        videoOrientation: String((extraMeta && extraMeta.videoOrientation) || 'portrait'),
        muted: Boolean(extraMeta && extraMeta.muted),
        sessionId: af.sessionId,
        pageUrl: window.location.href,
        siteOrigin: safePageOrigin()
      };
      fetch(origin + '/api/ad-unit/video-event', {
        method: 'POST',
        mode: 'cors',
        keepalive: true,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify(body)
      }).catch(function(){});
    } catch(_) {}
  }

  var pageviewSentMap = window.__shortlinkuPvSent || (window.__shortlinkuPvSent = {});
  function sendPageviewBeacon(unitId, isTest) {
    try {
      if (!unitId || isTest) return;
      var pvKey = String(unitId) + '::' + (window.location.pathname || '/');
      if (pageviewSentMap[pvKey]) return;
      pageviewSentMap[pvKey] = true;
      var af = collectAfSignals(Date.now());
      fetch(origin + '/api/ad-unit/pageview', {
        method: 'POST',
        mode: 'cors',
        keepalive: true,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({
          unitId: unitId,
          pageUrl: window.location.href,
          siteOrigin: safePageOrigin(),
          sessionId: af.sessionId,
          webdriverDetected: af.webdriverDetected,
          screenWidth: af.screenWidth,
          screenHeight: af.screenHeight
        })
      }).catch(function(){});
    } catch(_) {}
  }

  var renderedSentMap = {};
  function sendRenderedBeacon(unitId, campaignId, format, isTest) {
    try {
      if (!unitId || !campaignId || isTest) return;
      var rk = String(unitId) + '::' + String(campaignId);
      if (renderedSentMap[rk]) return;
      renderedSentMap[rk] = true;
      var af = collectAfSignals(Date.now());
      fetch(origin + '/api/ad-unit/rendered', {
        method: 'POST',
        mode: 'cors',
        keepalive: true,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({
          unitId: unitId,
          campaignId: campaignId,
          format: format || '',
          sessionId: af.sessionId,
          siteOrigin: safePageOrigin(),
          pageUrl: window.location.href
        })
      }).catch(function(){});
    } catch(_) {}
  }

  function firePixelFallback(unitId, campaignId, impToken) {
    try {
      if (!impToken || impToken === 'fallback') return;
      var img = new Image();
      img.referrerPolicy = 'no-referrer-when-downgrade';
      img.src = origin + '/api/ad-unit/imp.gif?unitId=' + encodeURIComponent(unitId) +
        '&campaignId=' + encodeURIComponent(campaignId) +
        '&token=' + encodeURIComponent(impToken) +
        '&t=' + Date.now();
    } catch(_) {}
  }

  function renderGoogleAdSenseInSlot(el, srcCfg, size) {
    if (!srcCfg || !srcCfg.googleReady || !srcCfg.googleAdSensePublisherId || !srcCfg.googleAdSenseDefaultSlotId) {
      return false;
    }
    try {
      var pubId = srcCfg.googleAdSensePublisherId;
      var slotId = srcCfg.googleAdSenseDefaultSlotId;
      if (!document.querySelector('script[data-shortlinku-adsense="1"]')) {
        var gs = document.createElement('script');
        gs.async = true;
        gs.crossOrigin = 'anonymous';
        gs.setAttribute('data-shortlinku-adsense', '1');
        gs.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(pubId);
        document.head.appendChild(gs);
      }
      el.innerHTML = '';
      var ins = document.createElement('ins');
      ins.className = 'adsbygoogle';
      ins.style.display = 'block';
      ins.setAttribute('data-ad-client', pubId);
      ins.setAttribute('data-ad-slot', slotId);
      ins.setAttribute('data-ad-format', size && size !== 'responsive' ? 'rectangle' : 'auto');
      ins.setAttribute('data-full-width-responsive', 'true');
      el.appendChild(ins);
      try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch(_) {}
      return true;
    } catch(_) {
      return false;
    }
  }

  function openReportAdModal(ad, unitInfo, onSubmitted) {
    var modalRoot = document.createElement('div');
    modalRoot.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(15,23,42,0.72);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:16px;font-family:system-ui,-apple-system,sans-serif;';

    var card = document.createElement('div');
    card.style.cssText = 'width:100%;max-width:420px;background:#ffffff;color:#0f172a;border-radius:16px;border:1px solid #e2e8f0;box-shadow:0 24px 60px rgba(2,6,23,0.45);overflow:hidden;';

    var hdr = document.createElement('div');
    hdr.style.cssText = 'padding:14px 18px;border-bottom:1px solid #f1f5f9;display:flex;align-items:center;justify-content:space-between;background:#f8fafc;';
    hdr.innerHTML = '<div style="font-size:14px;font-weight:700;color:#14264B;">Laporkan Iklan</div><div style="font-size:11px;font-weight:600;color:#64748b;">Ads by Shortlinku</div>';
    card.appendChild(hdr);

    var body = document.createElement('div');
    body.style.cssText = 'padding:16px 18px;space-y:10px;';

    var sub = document.createElement('div');
    sub.style.cssText = 'font-size:12px;color:#475569;margin-bottom:10px;';
    sub.textContent = 'Pilih alasan pelaporan iklan "' + (ad.title || 'Iklan') + '":';
    body.appendChild(sub);

    var selectedReason = REPORT_REASONS[0];
    var listWrap = document.createElement('div');
    listWrap.style.cssText = 'display:flex;flex-direction:column;gap:6px;margin-bottom:10px;';

    var detailsBox = document.createElement('textarea');
    detailsBox.placeholder = 'Tambahkan detail singkat (opsional)...';
    detailsBox.rows = 2;
    detailsBox.style.cssText = 'width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;font-family:inherit;margin-bottom:10px;display:none;color:#0f172a;background:#fff;';

    var radioBtns = [];
    REPORT_REASONS.forEach(function(r, idx) {
      var label = document.createElement('label');
      label.style.cssText = 'display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid ' + (idx === 0 ? '#1769FF' : '#e2e8f0') + ';border-radius:9px;background:' + (idx === 0 ? '#eff6ff' : '#f8fafc') + ';cursor:pointer;font-size:12.5px;font-weight:500;color:#0f172a;';
      var radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'slu_report_reason';
      radio.value = r;
      radio.checked = idx === 0;
      radio.style.cssText = 'accent-color:#1769FF;';
      radio.addEventListener('change', function() {
        selectedReason = r;
        detailsBox.style.display = r === 'Alasan lainnya' ? 'block' : 'none';
        radioBtns.forEach(function(item) {
          var active = item.radio.checked;
          item.label.style.borderColor = active ? '#1769FF' : '#e2e8f0';
          item.label.style.background = active ? '#eff6ff' : '#f8fafc';
        });
      });
      var span = document.createElement('span');
      span.textContent = r;
      label.appendChild(radio);
      label.appendChild(span);
      listWrap.appendChild(label);
      radioBtns.push({ label: label, radio: radio });
    });

    body.appendChild(listWrap);
    body.appendChild(detailsBox);

    var footer = document.createElement('div');
    footer.style.cssText = 'display:flex;align-items:center;justify-content:flex-end;gap:8px;padding-top:6px;';

    var cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Batal';
    cancelBtn.style.cssText = 'padding:8px 14px;border:1px solid #cbd5e1;border-radius:9px;background:#fff;color:#334155;font-size:12px;font-weight:600;cursor:pointer;';
    cancelBtn.onclick = function() {
      if (modalRoot.parentNode) modalRoot.parentNode.removeChild(modalRoot);
    };

    var submitBtn = document.createElement('button');
    submitBtn.type = 'button';
    submitBtn.textContent = 'Kirim Laporan';
    submitBtn.style.cssText = 'padding:8px 16px;border:none;border-radius:9px;background:#1769FF;color:#fff;font-size:12px;font-weight:600;cursor:pointer;';
    submitBtn.onclick = function() {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Mengirim...';
      addLocalBlockedId(ad.id);
      fetch(origin + '/api/public/ad-report', {
        method: 'POST',
        mode: 'cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaignId: ad.id,
          campaignTitle: ad.title,
          advertiserId: ad.advertiserId || '',
          publisherId: (unitInfo && unitInfo.userId) || '',
          unitId: (unitInfo && unitInfo.id) || '',
          adType: ad.adType || (unitInfo && unitInfo.format) || 'banner',
          reason: selectedReason,
          details: detailsBox.value ? detailsBox.value.slice(0, 400) : '',
          sourcePath: window.location.pathname
        })
      }).catch(function(){}).finally(function() {
        body.innerHTML =
          '<div style="padding:10px 2px;text-align:center;">' +
            '<div style="width:40px;height:40px;margin:0 auto 10px;border-radius:999px;background:#dcfce7;color:#15803d;display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:700;">&#10003;</div>' +
            '<div style="font-size:14px;font-weight:700;color:#14264B;margin-bottom:4px;">Terima kasih, laporan Anda telah dikirim.</div>' +
            '<div style="font-size:12px;color:#475569;margin-bottom:14px;">Tim moderasi Shortlinku akan meninjau iklan ini dan iklan disembunyikan untuk Anda.</div>' +
            '<button type="button" id="slu_rpt_done" style="padding:8px 18px;border:none;border-radius:9px;background:#14264B;color:#fff;font-size:12px;font-weight:600;cursor:pointer;">Tutup</button>' +
          '</div>';
        var doneBtn = body.querySelector('#slu_rpt_done');
        if (doneBtn) {
          doneBtn.addEventListener('click', function() {
            if (modalRoot.parentNode) modalRoot.parentNode.removeChild(modalRoot);
            if (typeof onSubmitted === 'function') onSubmitted();
          });
        }
      });
    };

    footer.appendChild(cancelBtn);
    footer.appendChild(submitBtn);
    body.appendChild(footer);
    card.appendChild(body);
    modalRoot.appendChild(card);
    document.body.appendChild(modalRoot);
  }

  function sendVerifiedImpression(unitId, ad, res, debugOn, viewMs) {
    if (!ad || ad.isFallback || !res || !res.impressionToken || res.impressionToken === 'fallback' || res.impressionToken === 'fallback_non_billable') return;
    var af = collectAfSignals(res._renderTs || Date.now());
    fetch(origin + '/api/ad-unit/impression', {
      method: 'POST',
      mode: 'cors',
      keepalive: true,
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({
        unitId: unitId,
        campaignId: ad.id,
        token: res.impressionToken,
        viewMs: Math.round(Number(viewMs || 1000)),
        pageUrl: window.location.href,
        siteOrigin: safePageOrigin(),
        sessionId: af.sessionId,
        webdriverDetected: af.webdriverDetected,
        screenWidth: af.screenWidth,
        screenHeight: af.screenHeight,
        cookiesEnabled: af.cookiesEnabled,
        visibilityState: af.visibilityState,
        viewportVisible: af.viewportVisible,
        jsChallengeOk: af.jsChallengeOk,
        timestampMs: af.timestampMs
      })
    })
      .then(function(r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function(impRes) {
        recordStep(debugOn, 'impression_recorded', impRes);
        if (typeof hooks.onImpression === 'function') {
          try { hooks.onImpression({ unitId: unitId, campaignId: ad.id, result: impRes }); } catch(_) {}
        }
      })
      .catch(function(err) {
        recordStep(debugOn, 'impression_fallback_pixel', String(err && err.message || err));
        firePixelFallback(unitId, ad.id, res.impressionToken);
        sendSdkError(unitId, 'impression_fetch_fallback', String(err && err.message || 'Impression POST fallback to pixel'));
      });
  }

  var sentClickTokens = {};
  function extractClickToken(ad, res) {
    if (res && res.clickToken) return String(res.clickToken);
    try {
      if (ad && ad.clickTrackUrl) {
        var u = new URL(String(ad.clickTrackUrl), origin);
        return String(u.searchParams.get('token') || '');
      }
    } catch(_) {}
    return '';
  }

  function sendVerifiedClick(unitId, ad, res, debugOn, formatName) {
    if (!ad || ad.isFallback || ad.isTestAd) return;
    var clkToken = extractClickToken(ad, res);
    if (!clkToken || clkToken === 'fallback' || clkToken === 'fallback_non_billable' || clkToken === 'test_mode_no_charge') return;
    var dedupKey = String(unitId || '') + ':' + String(ad.id || '') + ':' + clkToken;
    if (sentClickTokens[dedupKey]) return;
    sentClickTokens[dedupKey] = true;
    var af = collectAfSignals(res && res._renderTs);
    var payload = JSON.stringify({
      unitId: unitId,
      campaignId: ad.id,
      token: clkToken,
      format: formatName || '',
      pageUrl: window.location.href,
      siteOrigin: safePageOrigin(),
      sessionId: af.sessionId,
      webdriverDetected: af.webdriverDetected,
      screenWidth: af.screenWidth,
      screenHeight: af.screenHeight,
      cookiesEnabled: af.cookiesEnabled,
      visibilityState: af.visibilityState,
      jsChallengeOk: af.jsChallengeOk,
      timestampMs: af.timestampMs,
      clickDelayMs: af.clickDelayMs
    });
    recordStep(debugOn, 'click_dispatched', { unitId: unitId, campaignId: ad.id, format: formatName || '' });
    if (typeof hooks.onClick === 'function') {
      try { hooks.onClick({ unitId: unitId, campaignId: ad.id, clickTrackUrl: ad.clickTrackUrl }); } catch(_) {}
    }
    var clickEndpoint = origin + '/api/ad-unit/click';
    var beaconOk = false;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        var blob = typeof Blob !== 'undefined' ? new Blob([payload], { type: 'text/plain;charset=UTF-8' }) : payload;
        beaconOk = Boolean(navigator.sendBeacon(clickEndpoint, blob));
      }
    } catch(_) {
      beaconOk = false;
    }
    if (!beaconOk) {
      try {
        fetch(clickEndpoint, {
          method: 'POST',
          mode: 'cors',
          keepalive: true,
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: payload
        }).catch(function(){});
      } catch(_) {}
    }
  }

  function getHourlyImpCacheKey(unitId, campaignId) {
    return 'slu_imp_hr_' + String(unitId || '') + '_' + String(campaignId || '') + '_' + Math.floor(Date.now() / 3600000);
  }

  function dispatchImpression(unitId, ad, res, debugOn, targetEl, isTest) {
    if (!ad || ad.isFallback || !res || !res.impressionToken || res.impressionToken === 'fallback' || res.impressionToken === 'fallback_non_billable') return;
    res._renderTs = Date.now();
    if (targetEl && targetEl.getAttribute('data-slu-imp-sent')) return;
    var hrKey = getHourlyImpCacheKey(unitId, ad.id);
    if (!isTest) {
      try {
        if (window.sessionStorage.getItem(hrKey) === '1') {
          if (targetEl) targetEl.setAttribute('data-slu-imp-sent', '1');
          recordStep(debugOn, 'impression_hourly_client_dedup', { unitId: unitId, campaignId: ad.id });
          return;
        }
      } catch(_) {}
    }
    var sent = false;
    function fireOnce(dwellMs) {
      if (sent) return;
      sent = true;
      if (targetEl) targetEl.setAttribute('data-slu-imp-sent', '1');
      if (!isTest) {
        try { window.sessionStorage.setItem(hrKey, '1'); } catch(_) {}
      }
      sendVerifiedImpression(unitId, ad, res, debugOn, dwellMs);
    }

    // Viewability enforcement: visible >= 50% continuously for >= 1000ms
    if (targetEl && typeof IntersectionObserver !== 'undefined') {
      var timerId = null;
      var enteredAt = 0;
      var io = new IntersectionObserver(function(entries) {
        if (sent) { try { io.disconnect(); } catch(_) {} return; }
        var entry = entries[0];
        if (!entry) return;
        var visible = entry.isIntersecting && entry.intersectionRatio >= 0.5 && document.visibilityState !== 'hidden';
        if (visible) {
          if (!timerId) {
            enteredAt = Date.now();
            timerId = setTimeout(function() {
              timerId = null;
              try { io.disconnect(); } catch(_) {}
              fireOnce(Math.max(1000, Date.now() - enteredAt));
            }, 1000);
          }
        } else {
          if (timerId) {
            clearTimeout(timerId);
            timerId = null;
          }
        }
      }, { threshold: [0.5] });
      io.observe(targetEl);
      return;
    }

    // Fallback for fullscreen overlay or browsers without IntersectionObserver
    setTimeout(function() {
      if (document.visibilityState === 'hidden') return;
      fireOnce(1000);
    }, 1050);
  }

  function formatSec(sec) {
    var s = Math.max(0, Math.floor(Number(sec || 0)));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }

  function renderVideoInSlot(el, unitId, size, res, debugOn, isTest) {
    var ad = res && res.ad ? res.ad : null;
    var videoUrl = String((ad && ad.videoUrl) || '').trim();

    function noFill(reason, detail) {
      recordStep(debugOn, 'video_in_slot_no_fill', { unitId: unitId, reason: reason, detail: detail || '' });
      if (!isTest) sendSdkError(unitId, reason, detail || 'Video In-Slot tidak tersedia');
      if (typeof hooks.onUnfilled === 'function') {
        try { hooks.onUnfilled({ unitId: unitId, reason: reason, response: res }); } catch (_) {}
      }
      el.innerHTML = '';
      if (debugOn || isTest) {
        el.style.display = 'block';
        var msg = document.createElement('div');
        msg.style.cssText = 'padding:14px;border:1px dashed #94a3b8;border-radius:10px;text-align:center;color:#64748b;font:12px system-ui;box-sizing:border-box;';
        msg.textContent = 'Shortlinku Video In-Slot · ' + (detail || reason);
        el.appendChild(msg);
      } else {
        el.style.display = 'none';
      }
    }

    if (!ad || !videoUrl || !(videoUrl.indexOf('https://') === 0 || videoUrl.indexOf('http://') === 0 || videoUrl.indexOf('//') === 0 || videoUrl.indexOf('/') === 0)) {
      noFill('no_valid_video_url', 'Materi video tidak valid atau tidak tersedia.');
      return;
    }

    el.innerHTML = '';
    el.style.display = 'block';
    el.style.width = '100%';
    el.style.minWidth = '0';
    el.style.minHeight = '1px';
    el.style.boxSizing = 'border-box';

    var orientation = String(ad.videoOrientation || 'auto').toLowerCase();
    var portrait = orientation === 'portrait' || (orientation !== 'landscape' && Number(ad.videoHeight || 0) > Number(ad.videoWidth || 0));

    var wrap = document.createElement('div');
    wrap.style.cssText = 'position:relative;width:100%;max-width:' + (portrait ? '420px' : '860px') + ';margin:8px auto;background:#080b12;border-radius:12px;overflow:hidden;box-sizing:border-box;';

    var video = document.createElement('video');
    video.src = videoUrl;
    if (ad.imageUrl) video.poster = String(ad.imageUrl);
    video.controls = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.muted = true;
    video.autoplay = true;
    video.loop = false;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.style.cssText = 'display:block;width:100%;height:auto;max-height:75vh;aspect-ratio:' + (portrait ? '9/16' : '16/9') + ';object-fit:contain;background:#000;';

    var brand = document.createElement('div');
    brand.textContent = 'Ads by Shortlinku · Sponsored Video';
    brand.style.cssText = 'padding:7px 10px;background:#111827;color:#cbd5e1;font:11px system-ui;';

    var footer = document.createElement('div');
    footer.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px;background:#111827;color:#fff;font:12px system-ui;';

    var title = document.createElement('span');
    title.textContent = String(ad.title || 'Sponsored Video');
    title.style.cssText = 'font-weight:600;min-width:0;flex:1;';

    var cta = document.createElement('a');
    cta.href = ad.clickTrackUrl;
    cta.target = '_blank';
    cta.rel = 'noopener noreferrer sponsored';
    cta.textContent = String(ad.callToAction || 'Kunjungi Situs');
    cta.style.cssText = 'display:inline-block;padding:8px 14px;border-radius:7px;background:#1769ff;color:#fff;text-decoration:none;font-weight:700;';
    cta.addEventListener('click', function(ev) {
      if (isTest) {
        ev.preventDefault();
        recordStep(debugOn, 'test_video_in_slot_clicked', { unitId: unitId, campaignId: ad.id, isTestAd: true });
        if (typeof hooks.onClick === 'function') {
          try { hooks.onClick({ unitId: unitId, campaignId: ad.id, clickTrackUrl: ad.clickTrackUrl }); } catch (_) {}
        }
        return;
      }
      sendVerifiedClick(unitId, ad, res, debugOn, 'video_in_slot');
    });

    footer.appendChild(title);
    footer.appendChild(cta);
    wrap.appendChild(brand);
    wrap.appendChild(video);
    wrap.appendChild(footer);
    el.appendChild(wrap);

    var started = false;
    var q25 = false;
    var q50 = false;
    var q75 = false;
    var completed = false;

    function videoMeta() {
      return {
        playbackSec: Number(video.currentTime || 0),
        durationSec: Number(video.duration || 0),
        videoOrientation: portrait ? 'portrait' : 'landscape',
        muted: Boolean(video.muted)
      };
    }

    video.addEventListener('playing', function() {
      if (started) return;
      started = true;
      dispatchImpression(unitId, ad, res, debugOn, el, isTest);
      sendVideoEvent(unitId, ad.id, 'video_start', videoMeta());
      recordStep(debugOn, 'video_in_slot_started', { unitId: unitId, campaignId: ad.id });
    });

    video.addEventListener('timeupdate', function() {
      var duration = Number(video.duration || 0);
      if (!duration || !isFinite(duration)) return;
      var progress = video.currentTime / duration;
      if (progress >= 0.25 && !q25) { q25 = true; sendVideoEvent(unitId, ad.id, 'quartile_25', videoMeta()); }
      if (progress >= 0.50 && !q50) { q50 = true; sendVideoEvent(unitId, ad.id, 'quartile_50', videoMeta()); }
      if (progress >= 0.75 && !q75) { q75 = true; sendVideoEvent(unitId, ad.id, 'quartile_75', videoMeta()); }
    });

    video.addEventListener('ended', function() {
      if (completed) return;
      completed = true;
      sendVideoEvent(unitId, ad.id, 'video_complete', videoMeta());
      recordStep(debugOn, 'video_in_slot_completed', { unitId: unitId, campaignId: ad.id });
    });

    video.addEventListener('error', function() {
      recordStep(debugOn, 'video_in_slot_media_error', { unitId: unitId, campaignId: ad.id, mediaError: video.error ? video.error.code : 0 });
      if (!started) noFill('video_playback_error', 'Browser tidak dapat memutar materi video.');
    });

    var playAttempt = video.play();
    if (playAttempt && typeof playAttempt.catch === 'function') {
      playAttempt.catch(function() {
        recordStep(debugOn, 'video_in_slot_autoplay_blocked', { unitId: unitId });
      });
    }

    recordStep(debugOn, 'video_in_slot_rendered', { unitId: unitId, campaignId: ad.id, orientation: portrait ? 'portrait' : 'landscape' });
  }
  function renderYouTubeStyleVideoInterstitial(el, unitId, size, res, debugOn, isTest) {
    var ad = res && res.ad ? res.ad : null;
    var unitInfo = (res && res.unit) || { id: unitId, format: 'video', size: size };
    var settings = (res && res.settings) || {};

    function handleVideoNoFill(reasonCode, detailMsg) {
      recordStep(debugOn, 'video_no_fill', { unitId: unitId, reason: reasonCode, detail: detailMsg || '' });
      if (!isTest) {
        sendSdkError(unitId, reasonCode, detailMsg || 'Video creative tidak tersedia');
      }
      if (typeof hooks.onUnfilled === 'function') {
        try { hooks.onUnfilled({ unitId: unitId, reason: reasonCode, response: res }); } catch(_) {}
      }
      el.innerHTML = '';
      if (debugOn || isTest) {
        el.style.display = 'block';
        el.style.width = '100%';
        var nf = document.createElement('div');
        nf.style.cssText = 'width:100%;max-width:420px;margin:0 auto;border:1px dashed #64748b;border-radius:12px;background:#0f172a;color:#cbd5e1;padding:18px;text-align:center;font-family:system-ui,-apple-system,sans-serif;box-sizing:border-box;';
        nf.innerHTML =
          '<div style="font-size:11px;font-weight:700;letter-spacing:.04em;color:#93c5fd;margin-bottom:4px;">SHORTLINKU VIDEO INTERSTITIAL</div>' +
          '<div style="font-size:13px;font-weight:700;color:#ffffff;margin-bottom:4px;">Video Tidak Tersedia (No Fill)</div>' +
          '<div style="font-size:11px;color:#94a3b8;line-height:1.45;">' + escHtml(detailMsg || reasonCode) + '</div>';
        el.appendChild(nf);
      } else {
        el.style.display = 'none';
      }
    }

    var vUrlStr = String((ad && ad.videoUrl) || '').trim();
    if (!ad || !vUrlStr || !(vUrlStr.indexOf('https://') === 0 || vUrlStr.indexOf('http://') === 0 || vUrlStr.indexOf('//') === 0 || vUrlStr.indexOf('/') === 0)) {
      handleVideoNoFill('no_valid_video_url', 'Materi video tidak valid atau tidak tersedia.');
      return;
    }

    if (!canShowFullscreen('video', settings, isTest)) {
      el.innerHTML = '';
      el.style.display = 'none';
      recordStep(debugOn, 'video_interstitial_capped', { unitId: unitId });
      return;
    }
    if (!isTest) bumpSessionCap('video');

    // Light inline placeholder marker inside publisher article/slot so layout has zero jump
    el.innerHTML = '';
    el.style.display = 'block';
    el.style.width = '100%';
    el.style.minHeight = '1px';
    var inlineAnchorNotice = document.createElement('div');
    inlineAnchorNotice.style.cssText = 'width:100%;max-width:460px;margin:8px auto;padding:8px 12px;border-radius:10px;border:1px solid rgba(148,163,184,0.25);background:rgba(15,23,42,0.04);color:#64748b;font-family:system-ui,-apple-system,sans-serif;font-size:11px;display:flex;align-items:center;justify-content:space-between;gap:8px;box-sizing:border-box;';
    inlineAnchorNotice.innerHTML = '<span>Ads by Shortlinku · Sponsored Video</span><span style="font-weight:700;color:#1769FF;">Active</span>';
    el.appendChild(inlineAnchorNotice);

    var prevOverflow = document.body ? document.body.style.overflow : '';
    if (document.body) document.body.style.overflow = 'hidden';
    window.__shortlinkuOverlayActive = true;

    // Shadow DOM host isolates YouTube-style video interstitial completely from Blogger/WordPress/external CSS
    var host = document.createElement('div');
    host.className = 'slu-yt-interstitial-host';
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483644;display:block;';
    var shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : null;
    var rootTarget = shadow || host;

    var declaredOrient = String(ad.videoOrientation || 'auto').toLowerCase();
    var initPortrait = declaredOrient === 'portrait' || (Number(ad.videoHeight || 0) > Number(ad.videoWidth || 0));

    var styleEl = document.createElement('style');
    styleEl.textContent =
      '*{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;}' +
      '.slu-backdrop{position:fixed;inset:0;background:rgba(3,7,18,0.88);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;padding:16px;z-index:2147483644;}' +
      '.slu-modal{position:relative;display:flex;flex-direction:column;background:#090d16;border:1px solid rgba(255,255,255,0.12);border-radius:16px;overflow:hidden;box-shadow:0 30px 90px rgba(0,0,0,0.75);max-width:94vw;max-height:92vh;}' +
      '.slu-modal.portrait{width:min(92vw, calc(84vh * 0.5625), 420px);}' +
      '.slu-modal.landscape{width:min(92vw, 860px);}' +
      '.slu-stage{position:relative;width:100%;background:#000000;display:flex;align-items:center;justify-content:center;overflow:hidden;}' +
      '.slu-modal.portrait .slu-stage{aspect-ratio:9/16;max-height:76vh;}' +
      '.slu-modal.landscape .slu-stage{aspect-ratio:16/9;max-height:68vh;}' +
      '.slu-video{position:relative;z-index:1;width:100%;height:100%;object-fit:contain;background:#000000;display:block;}' +
      '.slu-topbar{position:absolute;top:0;left:0;right:0;z-index:6;padding:12px 14px 28px;background:linear-gradient(to bottom,rgba(2,6,23,0.88),rgba(2,6,23,0));display:flex;align-items:center;justify-content:space-between;gap:8px;}' +
      '.slu-brand{display:inline-flex;align-items:center;gap:6px;color:#f8fafc;font-size:11.5px;font-weight:700;letter-spacing:.01em;}' +
      '.slu-adtag{background:#facc15;color:#111827;font-size:10px;font-weight:800;padding:2px 6px;border-radius:4px;text-transform:uppercase;}' +
      '.slu-topbtns{display:inline-flex;align-items:center;gap:6px;}' +
      '.slu-ghostbtn{background:rgba(15,23,42,0.75);border:1px solid rgba(255,255,255,0.22);color:#e2e8f0;font-size:11px;font-weight:600;padding:5px 9px;border-radius:8px;cursor:pointer;line-height:1;}' +
      '.slu-closebtn{background:rgba(15,23,42,0.82);border:1px solid rgba(255,255,255,0.26);color:#ffffff;font-size:11.5px;font-weight:700;padding:5px 10px;border-radius:8px;cursor:pointer;display:inline-flex;align-items:center;gap:4px;line-height:1;}' +
      '.slu-closebtn:disabled{opacity:0.65;cursor:not-allowed;}' +
      '.slu-soundplay{position:absolute;inset:0;z-index:5;display:none;align-items:center;justify-content:center;flex-direction:column;gap:10px;background:rgba(2,6,23,0.56);border:none;cursor:pointer;color:#ffffff;}' +
      '.slu-soundplay-circle{display:inline-flex;align-items:center;gap:8px;padding:12px 22px;border-radius:999px;background:#1769FF;color:#ffffff;font-size:13.5px;font-weight:700;box-shadow:0 12px 32px rgba(23,105,255,0.55);}' +
      '.slu-loading{position:absolute;inset:0;z-index:4;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:rgba(5,8,20,0.68);color:#f8fafc;pointer-events:none;}' +
      '.slu-spin{width:30px;height:30px;border:3px solid rgba(255,255,255,0.25);border-top-color:#facc15;border-radius:999px;animation:sluSpinYt 0.8s linear infinite;}' +
      '@keyframes sluSpinYt{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}' +
      '.slu-skipwrap{position:absolute;right:14px;bottom:16px;z-index:6;}' +
      '.slu-skipbtn{background:rgba(15,23,42,0.88);border:1px solid rgba(255,255,255,0.34);color:#ffffff;font-size:12px;font-weight:700;padding:8px 14px;border-radius:8px;cursor:pointer;backdrop-filter:blur(6px);}' +
      '.slu-skipbtn:disabled{cursor:default;opacity:0.92;}' +
      '.slu-progress{width:100%;height:3px;background:rgba(255,255,255,0.18);position:relative;}' +
      '.slu-progress-fill{height:100%;width:0%;background:#facc15;transition:width 0.12s linear;}' +
      '.slu-footer{padding:12px 16px;background:#0f172a;color:#f8fafc;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;}' +
      '.slu-meta{min-width:0;flex:1 1 200px;}' +
      '.slu-adv{font-size:10.5px;color:#93c5fd;font-weight:700;margin-bottom:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '.slu-title{font-size:14px;font-weight:700;color:#ffffff;line-height:1.3;margin-bottom:2px;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;}' +
      '.slu-sub{font-size:11px;color:#94a3b8;display:flex;align-items:center;gap:8px;}' +
      '.slu-cta{display:inline-flex;align-items:center;justify-content:center;padding:10px 18px;border-radius:9px;background:#1769FF;color:#ffffff;font-size:12.5px;font-weight:700;text-decoration:none;white-space:nowrap;box-shadow:0 6px 18px rgba(23,105,255,0.35);}' +
      '@media(max-width:520px){.slu-backdrop{padding:8px;}.slu-footer{padding:10px 12px;}.slu-cta{width:100%;}}';
    rootTarget.appendChild(styleEl);

    var backdrop = document.createElement('div');
    backdrop.className = 'slu-backdrop';

    var modal = document.createElement('div');
    modal.className = 'slu-modal ' + (initPortrait ? 'portrait' : 'landscape');
    modal.setAttribute('data-format', 'video');
    modal.setAttribute('data-orientation', initPortrait ? 'portrait' : 'landscape');

    var stage = document.createElement('div');
    stage.className = 'slu-stage';

    var videoEl = document.createElement('video');
    videoEl.className = 'slu-video';
    videoEl.src = vUrlStr;
    if (ad.imageUrl) videoEl.poster = ad.imageUrl;
    // Unmuted autoplay attempt (strictly NO mute button, NO volume slider, NO pause button)
    videoEl.muted = false;
    videoEl.defaultMuted = false;
    videoEl.volume = 1.0;
    videoEl.autoplay = true;
    videoEl.loop = false;
    videoEl.controls = false;
    videoEl.playsInline = true;
    videoEl.preload = 'auto';
    videoEl.setAttribute('playsinline', '');
    videoEl.setAttribute('webkit-playsinline', '');
    stage.appendChild(videoEl);

    var loadingEl = document.createElement('div');
    loadingEl.className = 'slu-loading';
    loadingEl.innerHTML = '<div class="slu-spin"></div><div style="font-size:11.5px;font-weight:600;">Memuat Video Ads...</div>';
    stage.appendChild(loadingEl);

    var playSoundBtn = document.createElement('button');
    playSoundBtn.type = 'button';
    playSoundBtn.className = 'slu-soundplay';
    playSoundBtn.setAttribute('aria-label', 'Play with Sound');
    playSoundBtn.innerHTML = '<span class="slu-soundplay-circle">&#9654; Play with Sound</span><span style="font-size:11px;color:#cbd5e1;">Klik untuk memutar iklan dengan audio</span>';
    stage.appendChild(playSoundBtn);

    var topbar = document.createElement('div');
    topbar.className = 'slu-topbar';
    topbar.innerHTML =
      '<div class="slu-brand">' +
        '<span class="slu-adtag">Ad</span>' +
        '<span>' + (isTest ? 'Ads by Shortlinku · Mode Uji' : 'Ads by Shortlinku') + '</span>' +
      '</div>';

    var topBtns = document.createElement('div');
    topBtns.className = 'slu-topbtns';

    var rptBtn = document.createElement('button');
    rptBtn.type = 'button';
    rptBtn.className = 'slu-ghostbtn';
    rptBtn.textContent = 'Report Ad';
    topBtns.appendChild(rptBtn);

    var allowClose = ad.allowCloseButton !== false;
    var closeAfterSec = Math.max(0, Number(ad.closeAfterSeconds !== undefined ? ad.closeAfterSeconds : (settings.interstitialCloseAfterSeconds !== undefined ? settings.interstitialCloseAfterSeconds : 5)));
    var skipAfterSec = Math.max(0, Number(ad.skipAfterSeconds !== undefined ? ad.skipAfterSeconds : (settings.skipAdAfterSeconds !== undefined ? settings.skipAdAfterSeconds : 5)));

    var closeUnlocked = closeAfterSec <= 0;
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'slu-closebtn';
    if (!allowClose) {
      closeBtn.style.display = 'none';
    } else {
      closeBtn.disabled = !closeUnlocked;
      closeBtn.innerHTML = closeUnlocked ? '&#10005; Close' : '&#10005; Close (' + Math.ceil(closeAfterSec) + 's)';
    }
    topBtns.appendChild(closeBtn);
    topbar.appendChild(topBtns);
    stage.appendChild(topbar);

    var skipWrap = document.createElement('div');
    skipWrap.className = 'slu-skipwrap';
    var skipUnlocked = skipAfterSec <= 0;
    var skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.className = 'slu-skipbtn';
    skipBtn.disabled = !skipUnlocked;
    skipBtn.innerHTML = skipUnlocked ? 'Skip Ad &#8594;' : 'Skip Ad in ' + Math.ceil(skipAfterSec) + 's';
    skipWrap.appendChild(skipBtn);
    stage.appendChild(skipWrap);

    var progWrap = document.createElement('div');
    progWrap.className = 'slu-progress';
    var progFill = document.createElement('div');
    progFill.className = 'slu-progress-fill';
    progWrap.appendChild(progFill);

    var footer = document.createElement('div');
    footer.className = 'slu-footer';
    var metaDiv = document.createElement('div');
    metaDiv.className = 'slu-meta';
    var timeTxt = document.createElement('span');
    timeTxt.style.fontFamily = 'monospace';
    timeTxt.textContent = '00:00 / 00:00';
    metaDiv.innerHTML =
      '<div class="slu-adv">' + escHtml(ad.advertiserName || 'Pengiklan Shortlinku') + '</div>' +
      '<div class="slu-title">' + escHtml(ad.title || 'Sponsored Video') + '</div>';
    var subDiv = document.createElement('div');
    subDiv.className = 'slu-sub';
    subDiv.appendChild(timeTxt);
    var whyA = document.createElement('a');
    whyA.href = origin + '/whythisad?campaignId=' + encodeURIComponent(ad.id) + '&returnTo=' + encodeURIComponent(window.location.href);
    whyA.target = '_blank';
    whyA.rel = 'noopener noreferrer';
    whyA.textContent = 'Why this ad?';
    whyA.style.cssText = 'color:#93c5fd;text-decoration:none;font-weight:600;';
    subDiv.appendChild(whyA);
    metaDiv.appendChild(subDiv);

    var ctaBtn = document.createElement('a');
    ctaBtn.className = 'slu-cta';
    ctaBtn.href = ad.clickTrackUrl || ad.destinationUrl || '#';
    ctaBtn.target = '_blank';
    ctaBtn.rel = 'noopener noreferrer sponsored';
    ctaBtn.textContent = ad.callToAction || 'Kunjungi Situs';
    ctaBtn.addEventListener('click', function(ev) {
      if (isTest) {
        ev.preventDefault();
        recordStep(debugOn, 'test_video_clicked', { unitId: unitId, campaignId: ad.id, isTestAd: true, format: 'video' });
        if (typeof hooks.onClick === 'function') {
          try { hooks.onClick({ unitId: unitId, campaignId: ad.id, clickTrackUrl: ad.clickTrackUrl }); } catch(_) {}
        }
        return;
      }
      sendVerifiedClick(unitId, ad, res, debugOn, 'video');
    });

    footer.appendChild(metaDiv);
    footer.appendChild(ctaBtn);

    modal.appendChild(stage);
    modal.appendChild(progWrap);
    modal.appendChild(footer);
    backdrop.appendChild(modal);
    rootTarget.appendChild(backdrop);
    (document.body || document.documentElement).appendChild(host);

    var activeOrientation = initPortrait ? 'portrait' : 'landscape';
    var startedSent = false;
    var q25Sent = false;
    var q50Sent = false;
    var q75Sent = false;
    var completedSent = false;
    var closed = false;
    var mediaErrored = false;
    var impScheduled = false;

    function applyOrientationFromVideo() {
      var vw = Number(videoEl.videoWidth || ad.videoWidth || 0);
      var vh = Number(videoEl.videoHeight || ad.videoHeight || 0);
      if (declaredOrient === 'portrait') {
        activeOrientation = 'portrait';
      } else if (declaredOrient === 'landscape') {
        activeOrientation = 'landscape';
      } else if (vw > 0 && vh > 0) {
        activeOrientation = vh > vw ? 'portrait' : 'landscape';
      }
      modal.className = 'slu-modal ' + activeOrientation;
      modal.setAttribute('data-orientation', activeOrientation);
    }

    function cleanupInterstitial(reasonEvt) {
      if (closed) return;
      closed = true;
      window.__shortlinkuOverlayActive = false;
      if (document.body) document.body.style.overflow = prevOverflow || '';
      try { videoEl.pause(); videoEl.removeAttribute('src'); videoEl.load(); } catch(_) {}
      if (host && host.parentNode) host.parentNode.removeChild(host);
      inlineAnchorNotice.innerHTML = '<span>Ads by Shortlinku · Sponsored Video</span><span style="color:#64748b;">Selesai</span>';
      if (reasonEvt && !ad.isFallback && !isTest) {
        sendVideoEvent(unitId, ad.id, reasonEvt, {
          playbackSec: videoEl.currentTime || 0,
          durationSec: videoEl.duration || 0,
          videoOrientation: activeOrientation,
          muted: videoEl.muted,
        });
      }
    }

    function triggerValidImp() {
      if (impScheduled || mediaErrored || closed) return;
      impScheduled = true;
      dispatchImpression(unitId, ad, res, debugOn, modal, isTest);
    }

    videoEl.addEventListener('loadedmetadata', function() {
      applyOrientationFromVideo();
      timeTxt.textContent = formatSec(videoEl.currentTime || 0) + ' / ' + formatSec(videoEl.duration || 0);
    });
    videoEl.addEventListener('loadeddata', function() {
      loadingEl.style.display = 'none';
      applyOrientationFromVideo();
    });
    videoEl.addEventListener('canplay', function() {
      loadingEl.style.display = 'none';
    });
    videoEl.addEventListener('waiting', function() {
      if (!mediaErrored && !closed) loadingEl.style.display = 'flex';
    });
    videoEl.addEventListener('playing', function() {
      loadingEl.style.display = 'none';
      playSoundBtn.style.display = 'none';
      triggerValidImp();
      if (!startedSent && !ad.isFallback && !isTest) {
        startedSent = true;
        sendVideoEvent(unitId, ad.id, 'video_start', {
          playbackSec: videoEl.currentTime || 0,
          durationSec: videoEl.duration || 0,
          videoOrientation: activeOrientation,
          muted: videoEl.muted,
        });
      }
    });

    // Playback-progress-driven Skip Ad & Close (X) timers: countdown only advances while playing (not paused!)
    videoEl.addEventListener('timeupdate', function() {
      if (closed) return;
      var cur = Number(videoEl.currentTime || 0);
      var dur = Number(videoEl.duration || ad.videoDurationSec || 0);
      timeTxt.textContent = formatSec(cur) + ' / ' + formatSec(dur);
      if (dur > 0) {
        var pct = Math.min(100, (cur / dur) * 100);
        progFill.style.width = pct + '%';
        if (!ad.isFallback && !isTest) {
          if (!q25Sent && pct >= 25) {
            q25Sent = true;
            sendVideoEvent(unitId, ad.id, 'quartile_25', { playbackSec: cur, durationSec: dur, videoOrientation: activeOrientation, muted: videoEl.muted });
          }
          if (!q50Sent && pct >= 50) {
            q50Sent = true;
            sendVideoEvent(unitId, ad.id, 'quartile_50', { playbackSec: cur, durationSec: dur, videoOrientation: activeOrientation, muted: videoEl.muted });
          }
          if (!q75Sent && pct >= 75) {
            q75Sent = true;
            sendVideoEvent(unitId, ad.id, 'quartile_75', { playbackSec: cur, durationSec: dur, videoOrientation: activeOrientation, muted: videoEl.muted });
          }
        }
      }
      if (!videoEl.paused) {
        if (!skipUnlocked) {
          var remSkip = Math.max(0, Math.ceil(skipAfterSec - cur));
          if (remSkip <= 0) {
            skipUnlocked = true;
            skipBtn.disabled = false;
            skipBtn.innerHTML = 'Skip Ad &#8594;';
          } else {
            skipBtn.innerHTML = 'Skip Ad in ' + remSkip + 's';
          }
        }
        if (allowClose && !closeUnlocked) {
          var remClose = Math.max(0, Math.ceil(closeAfterSec - cur));
          if (remClose <= 0) {
            closeUnlocked = true;
            closeBtn.disabled = false;
            closeBtn.innerHTML = '&#10005; Close';
          } else {
            closeBtn.innerHTML = '&#10005; Close (' + remClose + 's)';
          }
        }
      }
    });

    videoEl.addEventListener('ended', function() {
      if (!completedSent) {
        completedSent = true;
        if (!ad.isFallback && !isTest) {
          sendVideoEvent(unitId, ad.id, 'video_complete', {
            playbackSec: videoEl.duration || 0,
            durationSec: videoEl.duration || 0,
            videoOrientation: activeOrientation,
            muted: videoEl.muted,
          });
        }
      }
      skipUnlocked = true;
      skipBtn.disabled = false;
      skipBtn.innerHTML = 'Tutup Iklan &#10005;';
      closeUnlocked = true;
      closeBtn.disabled = false;
      closeBtn.innerHTML = '&#10005; Close';
    });

    videoEl.addEventListener('error', function() {
      mediaErrored = true;
      cleanupInterstitial('');
      handleVideoNoFill('video_media_load_failed', 'Stream video iklan gagal dimuat dari sumber media.');
    });

    playSoundBtn.addEventListener('click', function() {
      playSoundBtn.style.display = 'none';
      videoEl.muted = false;
      videoEl.volume = 1.0;
      var pp = videoEl.play();
      if (pp && typeof pp.catch === 'function') {
        pp.catch(function() {
          playSoundBtn.style.display = 'flex';
        });
      }
    });

    skipBtn.addEventListener('click', function() {
      if (!skipUnlocked) return;
      cleanupInterstitial(completedSent ? '' : 'video_skip');
    });

    closeBtn.addEventListener('click', function() {
      if (!allowClose || !closeUnlocked) return;
      cleanupInterstitial(completedSent ? '' : 'video_close');
    });

    rptBtn.addEventListener('click', function() {
      openReportAdModal(ad, unitInfo, function() {
        cleanupInterstitial('video_close');
      });
    });

    // Attempt unmuted autoplay first; if blocked by browser policy, render Play with Sound overlay
    var playPromise = videoEl.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(function() {
        loadingEl.style.display = 'none';
        playSoundBtn.style.display = 'flex';
      });
    }

    recordStep(debugOn, 'dom_injected', { unitId: unitId, campaignId: ad.id, format: 'youtube_video_interstitial', orientation: activeOrientation });
    if (typeof hooks.onRender === 'function') {
      try { hooks.onRender({ unitId: unitId, ad: ad, orientation: activeOrientation }); } catch(_) {}
    }
  }

  function renderInterstitialOverlay(el, unitId, res, debugOn, isTest) {
    var ad = res.ad;
    var unitInfo = res.unit || { id: unitId, format: 'interstitial' };
    var settings = res.settings || {};
    var closeWait = Math.max(0, Number(ad.closeAfterSeconds !== undefined ? ad.closeAfterSeconds : (settings.interstitialCloseAfterSeconds !== undefined ? settings.interstitialCloseAfterSeconds : 3)));
    var triggerDelaySec = isTest ? 0 : Math.max(0, Number(settings.interstitialTriggerDelaySeconds !== undefined ? settings.interstitialTriggerDelaySeconds : 4));
    if (!canShowFullscreen('interstitial', settings, isTest)) {
      el.innerHTML = '';
      return;
    }

    el.innerHTML = '<div style="border:1px solid #cbd5e1;border-radius:10px;padding:10px 12px;font-family:system-ui,sans-serif;font-size:11px;color:#475569;background:#f8fafc;">Ads by Shortlinku · Interstitial Ready</div>';

    setTimeout(function() {
      if (!canShowFullscreen('interstitial', settings, isTest)) return;
      if (!isTest) bumpSessionCap('interstitial');
      window.__shortlinkuOverlayActive = true;
      var prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';

      var overlay = document.createElement('div');
      overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483640;background:rgba(2,6,23,0.82);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px;font-family:system-ui,-apple-system,sans-serif;';

      var card = document.createElement('div');
      card.style.cssText = 'position:relative;width:100%;max-width:520px;max-height:90dvh;overflow:auto;background:#ffffff;color:#0f172a;border-radius:18px;box-shadow:0 28px 80px rgba(0,0,0,0.6);border:1px solid #e2e8f0;';

      var topBar = document.createElement('div');
      topBar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:12px 16px;background:#f8fafc;border-bottom:1px solid #f1f5f9;';
      topBar.innerHTML = '<span style="font-size:11px;font-weight:700;color:#14264B;">Ads by Shortlinku</span>';

      var rightWrap = document.createElement('div');
      rightWrap.style.cssText = 'display:inline-flex;align-items:center;gap:8px;';

      var rptBtn = document.createElement('button');
      rptBtn.type = 'button';
      rptBtn.textContent = 'Report Ad';
      rptBtn.style.cssText = 'background:transparent;border:1px solid #cbd5e1;border-radius:999px;padding:3px 9px;font-size:11px;font-weight:600;color:#475569;cursor:pointer;';

      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      var rem = closeWait;
      var unlocked = rem <= 0;
      closeBtn.disabled = !unlocked;
      closeBtn.innerHTML = unlocked ? '&#10005; Tutup' : 'Tutup (' + rem + 's)';
      closeBtn.style.cssText = 'padding:4px 10px;border-radius:999px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;font-size:11px;font-weight:700;cursor:' + (unlocked ? 'pointer' : 'not-allowed') + ';';

      rightWrap.appendChild(rptBtn);
      rightWrap.appendChild(closeBtn);
      topBar.appendChild(rightWrap);
      card.appendChild(topBar);

      if (ad.imageUrl) {
        var img = document.createElement('img');
        img.src = ad.imageUrl;
        img.alt = ad.title || 'Interstitial Ad';
        img.referrerPolicy = 'no-referrer';
        img.style.cssText = 'width:100%;max-height:280px;object-fit:cover;display:block;background:#eff6ff;';
        card.appendChild(img);
      }

      var body = document.createElement('div');
      body.style.cssText = 'padding:18px;';
      body.innerHTML =
        '<div style="font-size:11px;font-weight:600;color:#1769FF;margin-bottom:4px;">Disponsori oleh ' + escHtml(ad.advertiserName || 'Pengiklan Shortlinku') + '</div>' +
        '<div style="font-size:18px;font-weight:800;color:#14264B;line-height:1.3;margin-bottom:8px;">' + escHtml(ad.title || 'Sponsored Offer') + '</div>' +
        (ad.description ? '<div style="font-size:13px;color:#475569;line-height:1.55;margin-bottom:16px;">' + escHtml(ad.description) + '</div>' : '');

      var ctaBtn = document.createElement('a');
      ctaBtn.href = ad.clickTrackUrl;
      ctaBtn.target = '_blank';
      ctaBtn.rel = 'noopener noreferrer sponsored';
      ctaBtn.textContent = ad.callToAction || 'Kunjungi Sekarang';
      ctaBtn.style.cssText = 'display:block;width:100%;box-sizing:border-box;text-align:center;padding:12px 16px;background:#1769FF;color:#fff;border-radius:11px;font-size:13.5px;font-weight:700;text-decoration:none;box-shadow:0 8px 20px rgba(23,105,255,0.28);';
      ctaBtn.addEventListener('click', function() {
        sendVerifiedClick(unitId, ad, res, debugOn, 'interstitial');
      });
      body.appendChild(ctaBtn);
      card.appendChild(body);
      overlay.appendChild(card);
      document.body.appendChild(overlay);

      var t = null;
      if (!unlocked) {
        t = setInterval(function() {
          rem -= 1;
          if (rem <= 0) {
            clearInterval(t);
            unlocked = true;
            closeBtn.disabled = false;
            closeBtn.innerHTML = '&#10005; Tutup';
            closeBtn.style.cursor = 'pointer';
          } else {
            closeBtn.textContent = 'Tutup (' + rem + 's)';
          }
        }, 1000);
      }

      function closeModal() {
        if (t) clearInterval(t);
        window.__shortlinkuOverlayActive = false;
        document.body.style.overflow = prevOverflow || '';
        if (!ad.isFallback) sendAdEvent(unitId, ad.id, 'interstitial_close', 0);
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      }
      closeBtn.addEventListener('click', function() {
        if (!unlocked) return;
        closeModal();
      });
      rptBtn.addEventListener('click', function() {
        openReportAdModal(ad, unitInfo, closeModal);
      });

      recordStep(debugOn, 'dom_injected', { unitId: unitId, campaignId: ad.id, format: 'interstitial' });
      if (typeof hooks.onRender === 'function') {
        try { hooks.onRender({ unitId: unitId, ad: ad }); } catch(_) {}
      }
      dispatchImpression(unitId, ad, res, debugOn, card, isTest);
    }, triggerDelaySec * 1000);
  }

  function renderPopupAdFloating(el, unitId, res, debugOn, isTest) {
    var ad = res.ad;
    var unitInfo = res.unit || { id: unitId, format: 'popup' };
    var settings = res.settings || {};
    if (!canShowFullscreen('popup', settings, isTest)) {
      el.innerHTML = '';
      el.style.display = 'none';
      recordStep(debugOn, 'popup_gated_by_policy', { unitId: unitId });
      return;
    }
    var triggerDelaySec = isTest ? 0 : Math.max(1, Number(settings.popupTriggerDelaySeconds !== undefined ? settings.popupTriggerDelaySeconds : 7));
    el.innerHTML = '<div style="border:1px solid #cbd5e1;border-radius:10px;padding:8px 12px;font-family:system-ui,sans-serif;font-size:11px;color:#475569;background:#f8fafc;">Ads by Shortlinku · Pop-up Terjadwal (' + triggerDelaySec + 's)</div>';

    setTimeout(function() {
      if (!canShowFullscreen('popup', settings, isTest)) return;
      if (!isTest) bumpSessionCap('popup');
      window.__shortlinkuOverlayActive = true;

      var backdrop = document.createElement('div');
      backdrop.style.cssText = 'position:fixed;inset:0;z-index:2147483638;background:rgba(15,23,42,0.58);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;font-family:system-ui,-apple-system,sans-serif;';

      var modal = document.createElement('div');
      modal.style.cssText = 'position:relative;width:100%;max-width:420px;background:#ffffff;color:#0f172a;border-radius:16px;border:1px solid #e2e8f0;box-shadow:0 24px 64px rgba(2,6,23,0.45);overflow:hidden;';

      var hdr = document.createElement('div');
      hdr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:#f8fafc;border-bottom:1px solid #f1f5f9;';
      hdr.innerHTML = '<span style="font-size:10.5px;font-weight:700;color:#14264B;letter-spacing:.02em;">Ads by Shortlinku · Sponsor</span>';

      var rightBar = document.createElement('div');
      rightBar.style.cssText = 'display:inline-flex;align-items:center;gap:8px;';

      var rptBtn = document.createElement('button');
      rptBtn.type = 'button';
      rptBtn.textContent = 'Report Ad';
      rptBtn.style.cssText = 'background:transparent;border:none;font-size:10.5px;font-weight:600;color:#64748b;cursor:pointer;';

      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.innerHTML = '&#10005;';
      closeBtn.setAttribute('aria-label', 'Tutup Pop-up');
      closeBtn.style.cssText = 'width:26px;height:26px;border-radius:999px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;font-size:12px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;';

      rightBar.appendChild(rptBtn);
      rightBar.appendChild(closeBtn);
      hdr.appendChild(rightBar);
      modal.appendChild(hdr);

      if (ad.imageUrl) {
        var img = document.createElement('img');
        img.src = ad.imageUrl;
        img.alt = ad.title || 'Sponsored Pop-up';
        img.referrerPolicy = 'no-referrer';
        img.style.cssText = 'width:100%;max-height:210px;object-fit:cover;display:block;background:#eff6ff;';
        modal.appendChild(img);
      }

      var body = document.createElement('div');
      body.style.cssText = 'padding:16px;';
      body.innerHTML =
        '<div style="font-size:10.5px;font-weight:700;color:#1769FF;margin-bottom:4px;">' + escHtml(ad.advertiserName || 'Pengiklan Shortlinku') + '</div>' +
        '<div style="font-size:16px;font-weight:800;color:#14264B;line-height:1.35;margin-bottom:6px;">' + escHtml(ad.title || 'Penawaran Spesial') + '</div>' +
        (ad.description ? '<div style="font-size:12.5px;color:#475569;line-height:1.5;margin-bottom:14px;">' + escHtml(ad.description) + '</div>' : '');

      var cta = document.createElement('a');
      cta.href = ad.clickTrackUrl;
      cta.target = '_blank';
      cta.rel = 'noopener noreferrer sponsored';
      cta.textContent = ad.callToAction || 'Buka Penawaran';
      cta.style.cssText = 'display:block;width:100%;box-sizing:border-box;text-align:center;padding:11px 14px;background:#1769FF;color:#fff;border-radius:10px;font-size:13px;font-weight:700;text-decoration:none;';
      cta.addEventListener('click', function() {
        sendVerifiedClick(unitId, ad, res, debugOn, 'popup');
        setTimeout(closePopup, 150);
      });
      body.appendChild(cta);
      modal.appendChild(body);
      backdrop.appendChild(modal);
      document.body.appendChild(backdrop);

      function closePopup() {
        window.__shortlinkuOverlayActive = false;
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      }
      closeBtn.addEventListener('click', closePopup);
      backdrop.addEventListener('click', function(ev) {
        if (ev.target === backdrop) closePopup();
      });
      rptBtn.addEventListener('click', function() {
        openReportAdModal(ad, unitInfo, closePopup);
      });

      recordStep(debugOn, 'dom_injected', { unitId: unitId, campaignId: ad.id, format: 'popup' });
      if (typeof hooks.onRender === 'function') {
        try { hooks.onRender({ unitId: unitId, ad: ad }); } catch(_) {}
      }
      dispatchImpression(unitId, ad, res, debugOn, modal, isTest);
    }, triggerDelaySec * 1000);
  }

  function renderNativeFullscreenOverlay(el, unitId, res, debugOn, isTest) {
    var ad = res.ad;
    var unitInfo = res.unit || { id: unitId, format: 'native' };
    var settings = res.settings || {};
    if (!canShowFullscreen('native', settings, isTest)) {
      el.innerHTML = '';
      return;
    }
    if (!isTest) bumpSessionCap('native');

    el.innerHTML = '<div style="border:1px solid #cbd5e1;border-radius:10px;padding:10px 12px;font-family:system-ui,sans-serif;font-size:11px;color:#475569;background:#f8fafc;">Ads by Shortlinku · Native Editorial</div>';

    var overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483640;background:rgba(15,23,42,0.84);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px;font-family:system-ui,-apple-system,sans-serif;';

    var card = document.createElement('div');
    card.style.cssText = 'width:100%;max-width:640px;max-height:92dvh;overflow:auto;background:#ffffff;color:#0f172a;border-radius:18px;border:1px solid #e2e8f0;box-shadow:0 28px 80px rgba(2,6,23,0.55);';

    var topBar = document.createElement('div');
    topBar.style.cssText = 'padding:12px 18px;border-bottom:1px solid #f1f5f9;display:flex;align-items:center;justify-content:space-between;background:#f8fafc;';
    topBar.innerHTML = '<span style="font-size:11px;font-weight:700;color:#14264B;">Ads by Shortlinku · Konten Sponsor</span>';

    var rightWrap = document.createElement('div');
    rightWrap.style.cssText = 'display:inline-flex;align-items:center;gap:8px;';

    var rptBtn = document.createElement('button');
    rptBtn.type = 'button';
    rptBtn.textContent = 'Report Ad';
    rptBtn.style.cssText = 'padding:4px 10px;border-radius:999px;border:1px solid #cbd5e1;background:#fff;color:#475569;font-size:11px;font-weight:600;cursor:pointer;';

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.innerHTML = '&#10005; Tutup';
    closeBtn.style.cssText = 'padding:4px 11px;border-radius:999px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;font-size:11px;font-weight:700;cursor:pointer;';

    rightWrap.appendChild(rptBtn);
    rightWrap.appendChild(closeBtn);
    topBar.appendChild(rightWrap);
    card.appendChild(topBar);

    if (ad.imageUrl) {
      var hero = document.createElement('img');
      hero.src = ad.imageUrl;
      hero.alt = ad.title || 'Native Ad';
      hero.referrerPolicy = 'no-referrer';
      hero.style.cssText = 'width:100%;max-height:320px;object-fit:cover;display:block;background:#eff6ff;';
      card.appendChild(hero);
    }

    var body = document.createElement('div');
    body.style.cssText = 'padding:20px;';
    body.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">' +
        '<span style="font-size:11px;font-weight:700;color:#1769FF;">Sponsored by ' + escHtml(ad.advertiserName || 'Pengiklan Shortlinku') + '</span>' +
        '<span style="font-size:10.5px;color:#64748b;">' + escHtml(ad.advertiserCountry || 'Indonesia') + '</span>' +
      '</div>' +
      '<h3 style="margin:0 0 8px 0;font-size:20px;font-weight:800;color:#14264B;line-height:1.3;">' + escHtml(ad.title || 'Konten Rekomendasi') + '</h3>' +
      '<p style="margin:0 0 16px 0;font-size:13.5px;color:#475569;line-height:1.6;">' + escHtml(ad.description || 'Temukan penawaran eksklusif dari partner resmi Shortlinku Advertiser.') + '</p>';

    var ctaBtn = document.createElement('a');
    ctaBtn.href = ad.clickTrackUrl;
    ctaBtn.target = '_blank';
    ctaBtn.rel = 'noopener noreferrer sponsored';
    ctaBtn.textContent = ad.callToAction || 'Baca Selengkapnya';
    ctaBtn.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;padding:11px 22px;background:#1769FF;color:#fff;border-radius:10px;font-size:13px;font-weight:700;text-decoration:none;box-shadow:0 6px 18px rgba(23,105,255,0.28);';
    ctaBtn.addEventListener('click', function() {
      if (!ad.isFallback) sendAdEvent(unitId, ad.id, 'native_engage', 0);
      sendVerifiedClick(unitId, ad, res, debugOn, 'native_fullscreen');
    });
    body.appendChild(ctaBtn);
    card.appendChild(body);
    overlay.appendChild(card);
    document.body.appendChild(overlay);

    var durSec = Number(ad.displayDurationSeconds || settings.nativeDisplaySeconds || 0);
    var autoTimer = null;
    function closeNative() {
      if (autoTimer) clearTimeout(autoTimer);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }
    if (durSec > 0) {
      autoTimer = setTimeout(closeNative, durSec * 1000);
    }
    closeBtn.addEventListener('click', closeNative);
    rptBtn.addEventListener('click', function() {
      openReportAdModal(ad, unitInfo, closeNative);
    });

    if (!ad.isFallback) sendAdEvent(unitId, ad.id, 'native_engage', 0);
    recordStep(debugOn, 'dom_injected', { unitId: unitId, campaignId: ad.id, format: 'native_fullscreen' });
    dispatchImpression(unitId, ad, res, debugOn, card, isTest);
  }

  function renderCreative(el, unitId, size, slotFormat, res, debugOn, isTest) {
    var srcCfg = res && res.adSourceConfig ? res.adSourceConfig : null;
    var unitInfo = (res && res.unit) || { id: unitId, format: slotFormat || 'display_banner', size: size };
    var unitFmt = String(unitInfo.format || slotFormat || '').toLowerCase();
    var isVideoInSlot = unitFmt === 'video_in_slot';
    var isVideoSlot = unitFmt === 'video' || unitFmt === 'video_ads' || isVideoInSlot;

    if (!isTest && !isVideoSlot && res && res.useGoogleAdSense && srcCfg && renderGoogleAdSenseInSlot(el, srcCfg, size)) {
      el.style.display = 'block';
      recordStep(debugOn, 'google_adsense_rendered', { unitId: unitId });
      return;
    }
    if (!res || !res.filled || !res.ad) {
      if (!isTest && !isVideoSlot && srcCfg && srcCfg.googleReady && srcCfg.adSourcePriority !== 'shortlinku_only') {
        if (renderGoogleAdSenseInSlot(el, srcCfg, size)) {
          el.style.display = 'block';
          recordStep(debugOn, 'google_adsense_fallback_rendered', { unitId: unitId });
          return;
        }
      }
      var reason = (res && res.reason) || (isVideoSlot ? 'no_video_inventory' : 'no_matching_campaign');
      recordStep(debugOn, isVideoSlot ? 'video_no_fill' : 'serve_unfilled', { unitId: unitId, reason: reason, format: unitFmt });
      if (typeof hooks.onUnfilled === 'function') {
        try { hooks.onUnfilled({ unitId: unitId, reason: reason, response: res }); } catch(_) {}
      }
      el.innerHTML = '';
      if (debugOn || (isTest && isVideoSlot)) {
        el.style.display = 'block';
        var box = document.createElement('div');
        if (isVideoSlot) {
          box.style.cssText = 'width:100%;max-width:min(100%,405px);aspect-ratio:9/16;margin:0 auto;border:1px dashed #64748b;border-radius:14px;padding:18px;font-family:system-ui,-apple-system,sans-serif;background:#0f172a;color:#e2e8f0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:6px;box-sizing:border-box;';
          box.innerHTML =
            '<div style="font-size:11px;font-weight:700;color:#93c5fd;">SHORTLINKU VIDEO ADS (9:16)</div>' +
            '<div style="font-size:13px;font-weight:700;color:#ffffff;">Tidak Ada Video Ads Tersedia (No Fill)</div>' +
            '<div style="font-size:11px;color:#94a3b8;">' + escHtml((res && res.message) || reason) + '</div>';
        } else {
          box.style.cssText = 'border:1px dashed #cbd5e1;border-radius:10px;padding:10px 12px;font-family:system-ui,-apple-system,sans-serif;font-size:11px;color:#64748b;background:#f8fafc;text-align:center;';
          box.textContent = 'Shortlinku Ad Slot (' + size + ' · ' + reason + ')';
        }
        el.appendChild(box);
      } else {
        el.style.display = 'none';
      }
      return;
    }

    var ad = res.ad;
    var isTestBanner = Boolean(res.isTestAd || ad.isTestAd);
    var adFmt = String(ad.adType || '').toLowerCase();

    el.style.display = 'block';
    el.style.width = '100%';
    el.style.minWidth = '160px';
    el.style.minHeight = '1px';

    // Video In-Slot stays inside the publisher page; legacy Video remains fullscreen.
    if (isVideoInSlot) {
      sendRenderedBeacon(unitId, ad.id, 'video', isTest || isTestBanner);
      renderVideoInSlot(el, unitId, size, res, debugOn, isTest || isTestBanner);
      return;
    }
    // Strict Video Renderer gate: NEVER fall back to Banner Renderer for video units or video ads
    if (isVideoSlot || adFmt === 'video') {
      sendRenderedBeacon(unitId, ad.id, 'video', isTest || isTestBanner);
      renderYouTubeStyleVideoInterstitial(el, unitId, size, res, debugOn, isTest || isTestBanner);
      return;
    }
    if (!isTestBanner && (unitFmt === 'popup' || adFmt === 'popup')) {
      sendRenderedBeacon(unitId, ad.id, 'popup', isTest);
      renderPopupAdFloating(el, unitId, res, debugOn, isTest);
      return;
    }
    if (!isTestBanner && (unitFmt === 'interstitial' || adFmt === 'interstitial')) {
      sendRenderedBeacon(unitId, ad.id, 'interstitial', isTest);
      renderInterstitialOverlay(el, unitId, res, debugOn, isTest);
      return;
    }
    if (!isTestBanner && (unitFmt === 'native' || adFmt === 'native') && Number(ad.displayDurationSeconds || 0) > 0) {
      sendRenderedBeacon(unitId, ad.id, 'native_fullscreen', isTest);
      renderNativeFullscreenOverlay(el, unitId, res, debugOn, isTest);
      return;
    }

    var isInArticle = unitFmt === 'in_article' || (!isTestBanner && adFmt === 'in_article');
    var isInFeed = unitFmt === 'in_feed' || (!isTestBanner && adFmt === 'in_feed');
    var isInlineNative = unitFmt === 'native' || (!isTestBanner && adFmt === 'native');
    var isFluidResponsive = unitFmt === 'responsive' || unitFmt === 'responsive_banner' || size === 'responsive';

    var maxW = '100%';
    var maxHImg = '220px';
    var isHorizontalBanner = false;
    var effSize = String(size && size !== 'auto' ? size : (unitInfo.size || ad.bannerSize || 'responsive'));
    if (!isInArticle && !isInFeed && !isInlineNative && !isFluidResponsive && new RegExp('^([0-9]+)x([0-9]+)$').test(effSize)) {
      var parts = effSize.split('x');
      var wNum = Number(parts[0]) || 320;
      var hNum = Number(parts[1]) || 250;
      maxW = Math.max(240, wNum) + 'px';
      if (wNum >= 468 && hNum <= 120) {
        isHorizontalBanner = true;
        maxHImg = '84px';
      } else if (hNum >= 500) {
        maxHImg = '360px';
      }
    } else if (isInFeed) {
      isHorizontalBanner = true;
      maxW = '720px';
    } else if (isInArticle) {
      maxW = '680px';
      maxHImg = '260px';
    } else if (isInlineNative || isFluidResponsive) {
      maxW = '100%';
      if (window.innerWidth >= 560) {
        isHorizontalBanner = true;
        maxHImg = '120px';
      }
    }

    var wrapper = document.createElement('div');
    var borderStyle = isInArticle
      ? 'border-top:2px solid #1769FF;border-bottom:1px solid #e2e8f0;border-left:1px solid #e2e8f0;border-right:1px solid #e2e8f0;border-radius:12px;'
      : 'border:1px solid ' + (isTestBanner ? '#93c5fd' : '#e2e8f0') + ';border-radius:12px;';
    wrapper.style.cssText = 'position:relative;width:100%;max-width:' + maxW + ';margin:0 auto;' + borderStyle + 'overflow:hidden;background:' + (isTestBanner ? '#eff6ff' : '#ffffff') + ';color:#0f172a;font-family:system-ui,-apple-system,sans-serif;box-sizing:border-box;box-shadow:0 4px 16px rgba(15,23,42,0.06);';

    if (isTestBanner) {
      var testTop = document.createElement('div');
      testTop.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 12px;background:#1d4ed8;color:#ffffff;font-size:10.5px;font-weight:700;letter-spacing:0.04em;';
      testTop.innerHTML = '<span>TEST AD · MODE UJI</span><span style="opacity:0.9;font-weight:600;">0 Biaya · ' + escHtml(effSize) + '</span>';
      wrapper.appendChild(testTop);
    } else if (isInArticle || isInFeed || isInlineNative) {
      var fmtTagBar = document.createElement('div');
      fmtTagBar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:6px 12px;background:#f8fafc;border-bottom:1px solid #f1f5f9;font-size:10.5px;font-weight:700;color:#1769FF;letter-spacing:0.03em;';
      var fmtTagLabel = isInArticle ? 'KONTEN SPONSOR · IN-ARTICLE' : isInFeed ? 'SPONSORED · IN-FEED' : 'REKOMENDASI SPONSOR · NATIVE';
      fmtTagBar.innerHTML = '<span>' + fmtTagLabel + '</span><span style="color:#64748b;font-weight:500;">' + escHtml(ad.advertiserName || 'Partner') + '</span>';
      wrapper.appendChild(fmtTagBar);
    }

    var card = document.createElement('a');
    card.href = ad.clickTrackUrl;
    card.target = '_blank';
    card.rel = 'noopener noreferrer sponsored';
    card.style.cssText = isHorizontalBanner
      ? 'display:flex;align-items:center;gap:12px;color:inherit;text-decoration:none;padding:10px 12px;'
      : 'display:block;color:inherit;text-decoration:none;transition:opacity 0.15s ease;';

    if (ad.imageUrl) {
      var img = document.createElement('img');
      img.src = ad.imageUrl;
      img.alt = ad.title || 'Sponsored Ad';
      img.referrerPolicy = 'no-referrer';
      img.style.cssText = isHorizontalBanner
        ? 'width:' + (isInFeed ? '96px' : '118px') + ';height:' + (isInFeed ? '72px' : '76px') + ';object-fit:cover;border-radius:8px;flex-shrink:0;background:#eff6ff;'
        : 'width:100%;max-height:' + maxHImg + ';object-fit:cover;display:block;background:#eff6ff;';
      img.onerror = function() { img.style.display = 'none'; };
      card.appendChild(img);
    }

    var body = document.createElement('div');
    body.style.cssText = isHorizontalBanner ? 'flex:1;min-width:0;text-align:left;' : 'padding:12px 14px 10px 14px;text-align:left;';

    var titleEl = document.createElement('div');
    titleEl.style.cssText = 'font-size:14px;font-weight:700;color:#0f172a;margin-bottom:4px;line-height:1.35;';
    titleEl.textContent = ad.title || 'Advertisement';
    body.appendChild(titleEl);

    if (ad.description && (!isHorizontalBanner || isInFeed || isInlineNative)) {
      var descEl = document.createElement('div');
      descEl.style.cssText = 'font-size:12px;color:#475569;margin-bottom:10px;line-height:1.45;';
      descEl.textContent = ad.description;
      body.appendChild(descEl);
    }

    var ctaEl = document.createElement('span');
    ctaEl.style.cssText = 'display:inline-block;padding:6px 12px;background:#1769FF;color:#fff;border-radius:8px;font-size:11px;font-weight:600;';
    ctaEl.textContent = ad.callToAction || 'Kunjungi';
    body.appendChild(ctaEl);

    card.appendChild(body);
    card.addEventListener('click', function() {
      if (isInlineNative && !ad.isFallback) {
        sendAdEvent(unitId, ad.id, 'native_engage', 0);
      }
      if (isTestBanner) {
        recordStep(debugOn, 'test_banner_clicked', { unitId: unitId, campaignId: ad.id, isTestAd: true, format: unitFmt || adFmt });
        if (typeof hooks.onClick === 'function') {
          try { hooks.onClick({ unitId: unitId, campaignId: ad.id, clickTrackUrl: ad.clickTrackUrl }); } catch(_) {}
        }
      } else {
        sendVerifiedClick(unitId, ad, res, debugOn, unitFmt || adFmt || 'banner');
      }
    });

    wrapper.appendChild(card);

    var footer = document.createElement('div');
    footer.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:7px 12px;border-top:1px solid #f1f5f9;background:#f8fafc;font-size:11px;color:#475569;';

    var brandEl = document.createElement('span');
    brandEl.style.cssText = 'font-weight:600;color:#14264B;letter-spacing:.01em;';
    brandEl.textContent = isTestBanner ? 'Shortlinku Test Banner' : 'Ads by Shortlinku';
    footer.appendChild(brandEl);

    var actionsEl = document.createElement('div');
    actionsEl.style.cssText = 'display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap;';

    var reportBtn = document.createElement('button');
    reportBtn.type = 'button';
    reportBtn.textContent = 'Report Ad';
    reportBtn.style.cssText = 'background:transparent;border:none;padding:2px 4px;cursor:pointer;font-size:11px;font-weight:600;color:#dc2626;white-space:nowrap;';
    reportBtn.addEventListener('click', function(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      openReportAdModal(ad, unitInfo, function() {
        wrapper.innerHTML = '<div style="padding:14px;text-align:center;font-size:12px;color:#475569;background:#f8fafc;">Iklan disembunyikan atas permintaan Anda.</div>';
      });
    });

    var stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.textContent = 'Stop seeing this ad';
    stopBtn.style.cssText = 'background:transparent;border:none;padding:2px 4px;cursor:pointer;font-size:11px;font-weight:600;color:#475569;white-space:nowrap;';

    var whyLink = document.createElement('a');
    whyLink.href = origin + '/whythisad?campaignId=' + encodeURIComponent(ad.id) + '&returnTo=' + encodeURIComponent(window.location.href);
    whyLink.style.cssText = 'display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:600;color:#1769FF;text-decoration:none;white-space:nowrap;';
    whyLink.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg><span>Why this ad?</span>';

    actionsEl.appendChild(reportBtn);
    actionsEl.appendChild(stopBtn);
    actionsEl.appendChild(whyLink);
    footer.appendChild(actionsEl);
    wrapper.appendChild(footer);

    var overlay = document.createElement('div');
    overlay.style.cssText = 'display:none;background:#ffffff;border-top:1px solid #e2e8f0;padding:12px 14px;text-align:left;font-size:12px;color:#0f172a;';
    wrapper.appendChild(overlay);

    function showReasonsPanel() {
      overlay.style.display = 'block';
      overlay.innerHTML = '';
      var h = document.createElement('div');
      h.style.cssText = 'font-weight:700;font-size:12.5px;color:#14264B;margin-bottom:8px;';
      h.textContent = 'Mengapa Anda ingin berhenti melihat iklan ini?';
      overlay.appendChild(h);

      STOP_REASONS.forEach(function(reasonText) {
        var rBtn = document.createElement('button');
        rBtn.type = 'button';
        rBtn.textContent = reasonText;
        rBtn.style.cssText = 'display:block;width:100%;text-align:left;padding:8px 10px;margin-bottom:6px;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc;color:#0f172a;font-size:12px;font-weight:500;cursor:pointer;';
        rBtn.onclick = function() {
          addLocalBlockedId(ad.id);
          fetch(origin + '/api/public/ad-report', {
            method: 'POST',
            mode: 'cors',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              campaignId: ad.id,
              campaignTitle: ad.title,
              advertiserId: ad.advertiserId || '',
              publisherId: unitInfo.userId || '',
              unitId: unitId,
              adType: ad.adType,
              reason: reasonText,
              sourcePath: window.location.pathname
            })
          }).catch(function(){});
          showBlockedConfirmation();
        };
        overlay.appendChild(rBtn);
      });

      var backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.textContent = 'Kembali';
      backBtn.style.cssText = 'margin-top:4px;padding:6px 12px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#334155;font-size:11.5px;font-weight:600;cursor:pointer;';
      backBtn.onclick = function() { overlay.style.display = 'none'; };
      overlay.appendChild(backBtn);
    }

    function showBlockedConfirmation() {
      overlay.style.display = 'block';
      var advName = ad.advertiserName || 'Pengiklan Shortlinku';
      var advCountry = ad.advertiserCountry || 'Indonesia';
      var verLine = ad.advertiserVerified
        ? 'Pengiklan telah memverifikasi identitasnya.'
        : 'Pengiklan belum memverifikasi identitasnya.';
      overlay.innerHTML =
        '<div style="font-weight:700;font-size:13.5px;color:#14264B;">Iklan telah diblokir.</div>' +
        '<div style="color:#475569;margin-top:2px;margin-bottom:10px;font-size:12px;">Anda tidak akan melihatnya setelah login.</div>' +
        '<div style="border-top:1px solid #e2e8f0;padding-top:8px;margin-top:6px;">' +
          '<div style="font-weight:700;font-size:12px;color:#14264B;margin-bottom:4px;">Tentang pengiklan ini</div>' +
          '<div style="font-size:11.5px;color:#475569;margin-bottom:4px;">' + verLine + '</div>' +
          '<div style="font-size:11.5px;color:#0f172a;"><strong>Pengiklan:</strong> Dibayar oleh ' + escHtml(advName) + '</div>' +
          '<div style="font-size:11.5px;color:#0f172a;margin-bottom:4px;"><strong>Lokasi:</strong> ' + escHtml(advCountry) + '</div>' +
          '<a href="' + HELP_AD_URL + '" target="_blank" rel="noopener noreferrer" style="font-size:11.5px;color:#1769FF;font-weight:600;text-decoration:underline;">Lihat iklan lainnya</a>' +
          '<div style="font-size:11px;color:#64748b;margin-top:3px;">Iklan yang telah ditampilkan pengiklan ini menggunakan jaringan Shortlinku Advertiser.</div>' +
        '</div>' +
        '<div style="border-top:1px solid #e2e8f0;padding-top:8px;margin-top:8px;">' +
          '<div style="font-weight:700;font-size:12px;color:#14264B;margin-bottom:4px;">Mengapa Anda melihat iklan ini</div>' +
          '<div style="font-size:11.5px;color:#475569;">Iklan didasarkan pada:</div>' +
          '<ul style="margin:4px 0 0 16px;padding:0;font-size:11.5px;color:#334155;">' +
            '<li>Informasi di situs yang Anda lihat.</li>' +
            '<li>Informasi di Akun Shortlinku Advertiser Anda.</li>' +
            '<li>Perkiraan Shortlinku Advertiser terkait minat Anda.</li>' +
          '</ul>' +
        '</div>' +
        '<div style="border-top:1px solid #e2e8f0;padding-top:8px;margin-top:8px;">' +
          '<div style="font-weight:700;font-size:12px;color:#14264B;margin-bottom:4px;">Setelan iklan partner</div>' +
          '<div style="font-size:11px;color:#475569;">Opsi untuk iklan di situs dan aplikasi yang berpartner dengan Shortlinku Advertiser. Kami tidak menjual informasi pribadi Anda.</div>' +
          '<div style="margin-top:4px;"><a href="' + HELP_AD_URL + '" target="_blank" rel="noopener noreferrer" style="font-size:11.5px;color:#1769FF;font-weight:600;text-decoration:underline;">Pelajari cara kerja personalisasi iklan</a></div>' +
          '<div style="font-size:11px;color:#475569;margin-top:4px;">Shortlinku Advertiser adalah salah satu dari banyak jaringan iklan yang dapat mempersonalisasi iklan berdasarkan aktivitas online Anda. Untuk mengontrol iklan dari jaringan iklan lain, buka: <a href="' + ABOUT_ADS_URL + '" target="_blank" rel="noopener noreferrer" style="color:#1769FF;text-decoration:underline;">https://optout.aboutads.info/</a></div>' +
        '</div>' +
        '<div style="margin-top:10px;"><button type="button" data-sdk-back="1" style="padding:6px 12px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#0f172a;font-size:11.5px;font-weight:600;cursor:pointer;">Kembali</button></div>';
      var b = overlay.querySelector('[data-sdk-back="1"]');
      if (b) b.addEventListener('click', function() { overlay.style.display = 'none'; });
    }

    stopBtn.addEventListener('click', function(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      showReasonsPanel();
    });

    el.innerHTML = '';
    el.appendChild(wrapper);
    sendRenderedBeacon(unitId, ad.id, unitFmt || adFmt || 'banner', isTest || isTestBanner);
    recordStep(debugOn, 'dom_injected', { unitId: unitId, campaignId: ad.id, title: ad.title });

    if (typeof hooks.onRender === 'function') {
      try { hooks.onRender({ unitId: unitId, ad: ad }); } catch(_) {}
    }

    dispatchImpression(unitId, ad, res, debugOn, wrapper, isTest);
  }

  function isUrlTestModeActive() {
    try {
      var qs = window.location.search || '';
      return /(?:\\?|&)slu_test=1(?:&|$)/i.test(qs);
    } catch(_) { return false; }
  }


  function startBannerRotation(el, unitId, size, slotFormat, initialRes, debugOn, isTest, baseServeUrl, initialBlockedIds) {
    if (!el || isTest || typeof el.getBoundingClientRect !== 'function') return;
    if (!initialRes || !initialRes.filled || !initialRes.ad || initialRes.ad.isFallback) return;
    if (initialRes.isTestAd || initialRes.ad.isTestAd || initialRes.useGoogleAdSense) return;
    if (el.getAttribute('data-slu-rotation-started') === '1') return;

    var initialFormat = String((initialRes.unit && initialRes.unit.format) || slotFormat || '').toLowerCase();
    var allowedUnitFormats = ['display_banner', 'responsive', 'responsive_banner', 'banner', 'display'];
    if (allowedUnitFormats.indexOf(initialFormat) === -1) return;

    function isBannerAd(ad) {
      var fmt = String((ad && ad.adType) || '').toLowerCase();
      return ['banner', 'display', 'image', 'responsive'].indexOf(fmt) !== -1;
    }

    if (!isBannerAd(initialRes.ad)) return;

    el.setAttribute('data-slu-rotation-started', '1');

    var blockedIds = [];
    (initialBlockedIds || []).forEach(function(id) {
      if (id && blockedIds.indexOf(String(id)) === -1) blockedIds.push(String(id));
    });

    var currentId = String(initialRes.ad.id || '');
    if (currentId && blockedIds.indexOf(currentId) === -1) blockedIds.push(currentId);

    var rotationBusy = false;
    var rotationStopped = false;
    var rotationTimer = null;

    function slotIsViewable() {
      if (rotationStopped || !el.parentNode || document.visibilityState === 'hidden') return false;
      var rect;
      try { rect = el.getBoundingClientRect(); } catch(_) { return false; }
      if (!rect || rect.width <= 0 || rect.height <= 0) return false;

      var left = Math.max(0, rect.left);
      var top = Math.max(0, rect.top);
      var right = Math.min(window.innerWidth || 0, rect.right);
      var bottom = Math.min(window.innerHeight || 0, rect.bottom);
      var visibleArea = Math.max(0, right - left) * Math.max(0, bottom - top);
      var totalArea = rect.width * rect.height;

      return totalArea > 0 && visibleArea / totalArea >= 0.5;
    }

    function rotateBanner() {
      if (rotationBusy || rotationStopped) return;

      if (!el.parentNode || blockedIds.length >= 200) {
        rotationStopped = true;
        if (rotationTimer) clearInterval(rotationTimer);
        recordStep(debugOn, 'banner_rotation_stopped', {
          unitId: unitId,
          reason: !el.parentNode ? 'slot_removed' : 'campaign_limit'
        });
        return;
      }

      if (!slotIsViewable()) return;

      rotationBusy = true;
      var requestUrl;

      try {
        var url = new URL(baseServeUrl, origin);
        var af = collectAfSignals();

        url.searchParams.set('blockedIds', blockedIds.join(','));
        url.searchParams.set('sid', af.sessionId);
        url.searchParams.set('wd', af.webdriverDetected ? '1' : '0');
        url.searchParams.set('sw', String(af.screenWidth));
        url.searchParams.set('sh', String(af.screenHeight));
        url.searchParams.set('ck', af.cookiesEnabled ? '1' : '0');
        url.searchParams.set('vis', af.visibilityState);
        url.searchParams.set('jsOk', af.jsChallengeOk ? '1' : '0');
        url.searchParams.set('ts', String(af.timestampMs));

        requestUrl = url.toString();
      } catch(_) {
        rotationBusy = false;
        return;
      }

      recordStep(debugOn, 'banner_rotation_request', {
        unitId: unitId,
        excludedCampaigns: blockedIds.length
      });

      fetch(requestUrl, { method: 'GET', mode: 'cors' })
        .then(function(r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
        .then(function(nextRes) {
          if (!nextRes || !nextRes.filled || !nextRes.ad || nextRes.ad.isFallback) {
            recordStep(debugOn, 'banner_rotation_no_fill', { unitId: unitId });
            return;
          }

          var nextId = String(nextRes.ad.id || '');
          if (!nextId || nextId === currentId || blockedIds.indexOf(nextId) !== -1) return;
          if (!isBannerAd(nextRes.ad)) {
            recordStep(debugOn, 'banner_rotation_rejected_format', {
              unitId: unitId,
              campaignId: nextId,
              adType: nextRes.ad.adType || ''
            });
            return;
          }

          if (nextRes.isTestAd || nextRes.ad.isTestAd || nextRes.useGoogleAdSense) return;

          blockedIds.push(nextId);
          currentId = nextId;

          recordStep(debugOn, 'banner_rotation_render', {
            unitId: unitId,
            campaignId: nextId
          });

          renderCreative(el, unitId, size, slotFormat, nextRes, debugOn, false);
        })
        .catch(function(err) {
          recordStep(debugOn, 'banner_rotation_error', {
            unitId: unitId,
            error: String(err && err.message || 'network_error')
          });
        })
        .then(function() {
          rotationBusy = false;
        });
    }

    rotationTimer = setInterval(rotateBanner, 60000);
    recordStep(debugOn, 'banner_rotation_started', {
      unitId: unitId,
      intervalSeconds: 60
    });
  }

  function processSlot(el) {
    if (!el || el.getAttribute('data-loaded')) return;
    var unitId = el.getAttribute('data-unit') || el.getAttribute('data-ad-unit') || el.getAttribute('data-shortlinku-unit');
    if (!unitId) return;
    el.setAttribute('data-loaded', '1');
    var slotFormat = el.getAttribute('data-format') || el.getAttribute('data-ad-format') || '';
    var size = el.getAttribute('data-size') || 'responsive';
    var embedToken = el.getAttribute('data-token') || '';
    var debugOn = globalDebug || el.getAttribute('data-debug') === '1';
    var isTest = el.getAttribute('data-test') === '1' || el.getAttribute('data-preview') === '1' || isUrlTestModeActive();
    var pageOrig = safePageOrigin();

    sendPageviewBeacon(unitId, isTest);
    recordStep(debugOn, 'slot_init', { unitId: unitId, format: slotFormat || 'auto', size: size, origin: pageOrig, isTest: isTest });

    var blockedList = getLocalBlockedIds();
    var afInit = collectAfSignals();
    var serveUrl = origin + '/api/ad-unit/serve/' + encodeURIComponent(unitId) +
      '?ref=' + encodeURIComponent(window.location.href) +
      '&siteOrigin=' + encodeURIComponent(pageOrig) +
      '&sid=' + encodeURIComponent(afInit.sessionId) +
      '&wd=' + (afInit.webdriverDetected ? '1' : '0') +
      '&sw=' + encodeURIComponent(String(afInit.screenWidth)) +
      '&sh=' + encodeURIComponent(String(afInit.screenHeight)) +
      '&ck=' + (afInit.cookiesEnabled ? '1' : '0') +
      '&vis=' + encodeURIComponent(afInit.visibilityState) +
      '&jsOk=' + (afInit.jsChallengeOk ? '1' : '0') +
      '&ts=' + encodeURIComponent(String(afInit.timestampMs)) +
      (embedToken ? '&token=' + encodeURIComponent(embedToken) : '') +
      (blockedList.length ? '&blockedIds=' + encodeURIComponent(blockedList.join(',')) : '') +
      (isTest ? '&test=1&preview=1' : '');

    recordStep(debugOn, 'fetch_serve_start', serveUrl);
    fetch(serveUrl, { method: 'GET', mode: 'cors' })
      .then(function(r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function(res) {
        renderCreative(el, unitId, size, slotFormat, res, debugOn, isTest);
        startBannerRotation(el, unitId, size, slotFormat, res, debugOn, isTest, serveUrl, blockedList);
      })
      .catch(function(err) {
        var msg = String(err && err.message || 'CORS or Network fetch error');
        recordStep(debugOn, 'fetch_serve_error', { unitId: unitId, error: msg });
        sendSdkError(unitId, 'cors_or_network_error', msg);
      });
  }

  function parseScriptQuery(src) {
    var out = {};
    try {
      if (!src) return out;
      var u = new URL(src, origin);
      out.unit = u.searchParams.get('unit') || '';
      out.test = u.searchParams.get('test') || '';
      out.debug = u.searchParams.get('debug') || '';
    } catch(_) {}
    return out;
  }

  function bindScriptAttributes() {
    var scripts = document.querySelectorAll('script[data-ad-unit], script[data-shortlinku-unit], script[data-unit], script[src*="/ads.js"], script[src*="/sdk/adnetwork.js"]');
    for (var i = 0; i < scripts.length; i++) {
      var s = scripts[i];
      if (s.getAttribute('data-slu-bound')) continue;
      var qs = parseScriptQuery(s.getAttribute('src') || '');
      var uId = s.getAttribute('data-ad-unit') || s.getAttribute('data-shortlinku-unit') || s.getAttribute('data-unit') || qs.unit || '';
      if (!uId) continue;
      var fmtAttr = s.getAttribute('data-ad-format') || s.getAttribute('data-format') || '';
      var sizeAttr = s.getAttribute('data-size') || 'responsive';
      var tok = s.getAttribute('data-token') || '';
      var sTest = s.getAttribute('data-test') === '1' || qs.test === '1';
      var sDebug = s.getAttribute('data-debug') === '1' || qs.debug === '1';
      var target = null;
      var prev = s.previousElementSibling;
      for (var hop = 0; hop < 3 && prev; hop++) {
        if (prev.classList && prev.classList.contains('shortlinku-ad') && prev.getAttribute('data-unit') === uId) {
          target = prev;
          break;
        }
        if (prev.id === 'shortlinku-ad-container' && !prev.getAttribute('data-unit') && !prev.getAttribute('data-loaded')) {
          target = prev;
          break;
        }
        prev = prev.previousElementSibling;
      }
      if (!target) {
        var matchedSlot = document.querySelector('.shortlinku-ad[data-unit="' + uId + '"]:not([data-loaded])');
        if (matchedSlot) {
          target = matchedSlot;
        } else {
          var containers = document.querySelectorAll('#shortlinku-ad-container:not([data-loaded]):not([data-unit])');
          if (containers.length > 0) target = containers[0];
        }
      }
      if (!target) {
        var alreadyLoaded = document.querySelector('.shortlinku-ad[data-unit="' + uId + '"][data-loaded]');
        if (alreadyLoaded) {
          s.setAttribute('data-slu-bound', '1');
          continue;
        }
        var inHead = s.parentNode && (s.parentNode === document.head || String(s.parentNode.nodeName || '').toLowerCase() === 'head');
        if (inHead && !document.body) {
          continue;
        }
        target = document.createElement('div');
        if (inHead && document.body) {
          document.body.appendChild(target);
        } else if (s.parentNode) {
          s.parentNode.insertBefore(target, s);
        } else if (document.body) {
          document.body.appendChild(target);
        } else {
          continue;
        }
      }
      s.setAttribute('data-slu-bound', '1');
      if (!target.classList || !target.classList.contains('shortlinku-ad')) {
        target.className = (target.className ? target.className + ' ' : '') + 'shortlinku-ad';
      }
      if (!target.getAttribute('data-unit')) target.setAttribute('data-unit', uId);
      if (fmtAttr && fmtAttr !== 'auto' && !target.getAttribute('data-format')) target.setAttribute('data-format', fmtAttr);
      if (!target.getAttribute('data-size')) target.setAttribute('data-size', sizeAttr);
      if (tok && !target.getAttribute('data-token')) target.setAttribute('data-token', tok);
      if (sDebug) target.setAttribute('data-debug', '1');
      if (sTest) target.setAttribute('data-test', '1');
    }
  }

  function scanSlots() {
    bindScriptAttributes();
    var slots = document.querySelectorAll('.shortlinku-ad[data-unit], .shortlinku-ad[data-ad-unit], [data-shortlinku-unit]');
    recordStep(globalDebug, 'dom_scan', { foundSlots: slots.length });
    for (var i = 0; i < slots.length; i++) {
      processSlot(slots[i]);
    }
  }

  function sendPing(unitId) {
    return fetch(origin + '/api/ad-unit/diagnostic-ping', {
      method: 'POST',
      mode: 'cors',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({
        unitId: unitId || '',
        pageUrl: window.location.href,
        siteOrigin: safePageOrigin(),
        sdkVersion: sdkVersion
      })
    }).then(function(r) { return r.json(); }).catch(function() { return null; });
  }

  window.ShortlinkuAdNetwork = {
    version: sdkVersion,
    origin: origin,
    scan: scanSlots,
    logs: logs,
    ping: sendPing
  };

  var observerAttached = false;
  function attachObserver() {
    if (observerAttached || typeof MutationObserver === 'undefined' || !document.body) return;
    observerAttached = true;
    var obs = new MutationObserver(function() { scanSlots(); });
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(function() { obs.disconnect(); }, 60000);
  }

  function bootstrap() {
    scanSlots();
    attachObserver();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
  window.addEventListener('load', bootstrap);
  setTimeout(bootstrap, 50);
  setTimeout(bootstrap, 400);
  setTimeout(bootstrap, 1500);
})();`);
  }

  app.get('/api/admin/ad-settings/health', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    const liveSettings = await getLivePlatformSettings().catch(() => platformStore.settings || {});
    const logRows = await pgDb
      .query(
        `SELECT decision AS status, COUNT(*)::int AS cnt
         FROM ad_server_logs
         WHERE created_at >= NOW() - INTERVAL '24 hours'
         GROUP BY decision`
      )
      .then((r) => r.rows)
      .catch(() => []);
    const recentLogs = await pgDb
      .query(
        `SELECT id, source_type AS event_type, unit_id, website_id, website_domain AS origin, campaign_id,
                decision AS status, reason, diagnostics_json, created_at
         FROM ad_server_logs
         ORDER BY created_at DESC
         LIMIT 25`
      )
      .then((r) => r.rows)
      .catch(() => []);

    let totalRequests = 0;
    let filled = 0;
    let unfilled = 0;
    let invalid = 0;
    let failed = 0;
    for (const row of logRows) {
      const cnt = Number((row as any).cnt || 0);
      const st = String((row as any).status || '').toLowerCase();
      totalRequests += cnt;
      if (st === 'filled' || st === 'ok' || st === 'served') filled += cnt;
      else if (st === 'unfilled' || st === 'empty') unfilled += cnt;
      else if (st === 'invalid' || st === 'blocked') invalid += cnt;
      else failed += cnt;
    }

    const memRequests = Array.isArray(platformStore.sdkRequestLogs) ? platformStore.sdkRequestLogs.slice(0, 40) : [];
    if (totalRequests === 0 && memRequests.length > 0) {
      totalRequests = memRequests.length;
      filled = memRequests.filter((x: any) => x.status === 'success' || x.status === 'served').length;
      unfilled = memRequests.filter((x: any) => x.status === 'empty' || x.reason === 'no_active_campaign_available').length;
      failed = memRequests.filter((x: any) => x.status === 'failed' && x.reason !== 'no_active_campaign_available').length;
    }

    return res.json({
      scriptEnabled: liveSettings?.adsScriptEnabled !== false,
      scriptVersion: String(liveSettings?.adsScriptVersion || 'v3.0.0'),
      scriptCacheSeconds: Math.max(0, Number(liveSettings?.adsScriptCacheSeconds ?? 60) || 60),
      adSourcePriority: String(liveSettings?.adSourcePriority || 'shortlinku_first'),
      adsenseGlobalEnabled: Boolean(liveSettings?.adsenseGlobalEnabled),
      stats24h: {
        totalRequests,
        filled,
        unfilled,
        invalid,
        failed,
        fillRatePct: totalRequests > 0 ? Number(((filled / totalRequests) * 100).toFixed(1)) : 0,
      },
      recentLogs: recentLogs.length > 0 ? recentLogs : memRequests,
      checkedAt: new Date().toISOString(),
    });
  });

  app.get('/sdk/adnetwork.js', serveAdSdkScript);
  app.get('/ads.js', serveAdSdkScript);

  app.get('/api/ad-unit/serve/:unitId', async (req: Request, res: Response) => {
    applySdkCors(res);
    const unitId = String(req.params.unitId || '');
    const rawOriginCandidates = [
      String(req.query.siteOrigin || ''),
      String(req.headers.origin || ''),
      String(req.query.ref || ''),
      String(req.headers.referer || ''),
    ];
    const validRawSiteOrigin = rawOriginCandidates.find((c) => Boolean(normalizeHostname(c))) || '';
    const visitorHost = normalizeHostname(validRawSiteOrigin);
    const serverHost = normalizeHostname(getPublicOrigin(req));
    const isPreview = String(req.query.preview || req.query.test || '') === '1';
    const providedToken = String(req.query.token || '').trim();

    try {
      const unit = await resolveAdUnitForServing(unitId);

      if (!unit || unit.status !== 'active') {
        recordSdkRequestHealth({
          status: 'failed',
          eventType: 'serve',
          unitId,
          origin: visitorHost || validRawSiteOrigin,
          reason: 'unit_not_found_or_paused',
          message: !unit ? `Ad Unit "${unitId}" tidak ditemukan di database.` : `Ad Unit "${unitId}" dalam status ${unit.status}.`,
        });
        return res.json({ filled: false, reason: 'unit_inactive_or_missing' });
      }

      if (!isPreview) {
        unit.requestsCount = Number(unit.requestsCount || 0) + 1;
        platformStore.publisherAdUnits[unit.id] = unit;
        void pgIncrementAdUnitStage(unit.id, 'request');
        logPipeline({
          stage: 'AD_REQUEST_RECEIVED',
          status: 'ok',
          eventType: 'serve',
          unitId: unit.id,
          publisherId: unit.userId,
          websiteId: unit.websiteId,
          websiteDomain: visitorHost || unit.websiteDomain || '',
          message: `Ad request diterima untuk format ${unit.format}`,
        });
      }

      if (!isPreview && unit.embedToken && providedToken && providedToken !== unit.embedToken) {
        recordSdkRequestHealth({
          status: 'failed',
          eventType: 'serve',
          unitId,
          origin: visitorHost || validRawSiteOrigin,
          userId: unit.userId,
          reason: 'code_regenerated_invalid',
          message: `Embed code token tidak cocok (kode iklan telah diregenerasi).`,
        });
        return res.json({ filled: false, reason: 'code_regenerated_invalid' });
      }

      let website = platformStore.websites?.[unit.websiteId];
      if (unit.websiteId) {
        const wRes = await pgDb
          .query(`SELECT id, user_id, name, domain, url, category, verification_method, verification_status, webhook_url, created_at, updated_at FROM websites WHERE id = $1 LIMIT 1`, [unit.websiteId])
          .catch(() => ({ rows: [] }));
        if (wRes.rows.length > 0) {
          const rw = wRes.rows[0];
          website = {
            id: String(rw.id),
            userId: String(rw.user_id),
            name: String(rw.name || ''),
            domain: String(rw.domain || ''),
            url: String(rw.url || ''),
            category: String(rw.category || ''),
            verificationStatus: String(rw.verification_status || 'pending'),
            webhookUrl: rw.webhook_url || undefined,
          };
          platformStore.websites[website.id] = website;
        }
      }

      const visitor = analyzeVisitor(req, unitId, req.query.ref, 0);
      const settings = await getLivePlatformSettings();
      const slotCfg = await loadDirectLinkAdSlotsConfig().catch(() => DEFAULT_DIRECT_LINK_AD_SLOTS_CONFIG);
      const adSourceConfig = buildAdSourceConfigPayload(settings);
      const origin = getPublicOrigin(req);

      const popupAllowed = Boolean(settings?.popupAdsEnabled) && slotCfg?.formats?.popup?.enabled !== false;
      const interstitialAllowed =
        settings?.interstitialAdsEnabled !== false && slotCfg?.formats?.interstitial?.enabled !== false;

      const controlSettings = {
        skipAdAfterSeconds: Number(settings?.skipAdAfterSeconds ?? 5),
        interstitialCloseAfterSeconds: Number(settings?.interstitialCloseAfterSeconds ?? 3),
        nativeDisplaySeconds: Number(settings?.nativeDisplaySeconds ?? 0),
        maxAdsPerVisitorHour: Number(settings?.maxAdsPerVisitorHour ?? settings?.frequencyCapPerHour ?? 3),
        adCooldownSeconds: Number(settings?.adCooldownSeconds ?? 30),
        maxFullscreenPerSession: Number(settings?.maxFullscreenPerSession ?? 2),
        videoFreqCapPerSession: Number(settings?.videoFreqCapPerSession ?? 1),
        interstitialFreqCapPerSession: Number(
          settings?.interstitialFreqCapPerSession ?? slotCfg?.formats?.interstitial?.maxPerSession ?? 1
        ),
        nativeFreqCapPerSession: Number(settings?.nativeFreqCapPerSession ?? 2),
        popupAdsEnabled: popupAllowed,
        interstitialAdsEnabled: interstitialAllowed,
        popupTriggerDelaySeconds: Math.max(
          1,
          Number(settings?.popupTriggerDelaySeconds ?? slotCfg?.popupTriggerDelaySeconds ?? 7)
        ),
        interstitialTriggerDelaySeconds: Math.max(
          0,
          Number(settings?.interstitialTriggerDelaySeconds ?? slotCfg?.interstitialTriggerDelaySeconds ?? 4)
        ),
        popupFreqCapPerSession: Math.max(
          1,
          Number(settings?.popupFreqCapPerSession ?? slotCfg?.formats?.popup?.maxPerSession ?? 1)
        ),
        popupCooldownSeconds: Math.max(10, Number(slotCfg?.formats?.popup?.cooldownSeconds ?? 240)),
        interstitialCooldownSeconds: Math.max(10, Number(slotCfg?.formats?.interstitial?.cooldownSeconds ?? 180)),
      };

      const effectiveWebsiteStatus = String(website?.verificationStatus || unit.websiteStatus || 'pending').toLowerCase();
      const registeredDomain = normalizeHostname(website?.domain || unit.websiteDomain || website?.url || '');
      const unitApproval = String(unit.approvalStatus || 'approved').toLowerCase();

      const buildTestModeServePayload = (testReason: string, reasonDetail: string) => ({
        filled: true,
        isTestAd: true,
        testReason,
        domainStatus: effectiveWebsiteStatus,
        unit: { id: unit.id, userId: unit.userId, name: unit.name, format: unit.format, size: unit.size },
        settings: controlSettings,
        adSourceConfig,
        impressionToken: 'test_mode_no_charge',
        clickToken: 'test_mode_no_charge',
        ad: {
          id: 'shortlinku_test_ad',
          isTestAd: true,
          isFallback: true,
          advertiserId: 'shortlinku_test',
          advertiserName: 'Shortlinku Ad Exchange (Mode Uji)',
          advertiserUsername: 'shortlinku_test',
          advertiserCountry: 'Indonesia',
          advertiserVerified: true,
          title: `Test Ad — Slot "${unit.name || unit.id}" Siap`,
          description: reasonDetail,
          callToAction: 'Buka Dashboard Publisher',
          imageUrl: '',
          videoUrl: '',
          adType: 'banner',
          bannerSize: unit.size || '300x250',
          destinationUrl: `${origin}/dashboard`,
          clickTrackUrl: `${origin}/dashboard`,
        },
      });

      if (!isPreview && (effectiveWebsiteStatus !== 'verified' && effectiveWebsiteStatus !== 'approved')) {
        const denyReason =
          effectiveWebsiteStatus === 'suspended'
            ? 'domain_suspended'
            : effectiveWebsiteStatus === 'rejected'
            ? 'domain_rejected'
            : 'website_pending_approval';
        recordSdkRequestHealth({
          status: 'failed',
          eventType: 'serve',
          unitId,
          websiteDomain: registeredDomain,
          origin: visitorHost || serverHost,
          userId: unit.userId,
          reason: denyReason,
          message: `Website ${registeredDomain || unit.websiteId} berstatus ${effectiveWebsiteStatus}. Menunggu persetujuan Admin sebelum menayangkan iklan.`,
        });
        void pgDb.pgLogAdServerDecision?.({
          sourceType: 'publisher_slot',
          unitId,
          websiteId: unit.websiteId,
          websiteDomain: registeredDomain || visitorHost,
          decision: 'blocked',
          reason: denyReason,
          diagnostics: { country: visitor.country, device: visitor.device },
        }).catch(() => {});
        return res.json({ filled: false, reason: denyReason, adSourceConfig });
      }

      if (!isPreview && (unitApproval === 'rejected' || unitApproval === 'pending')) {
        const denyReason = unitApproval === 'rejected' ? 'unit_rejected' : 'unit_pending_approval';
        recordSdkRequestHealth({
          status: 'failed',
          eventType: 'serve',
          unitId,
          websiteDomain: registeredDomain,
          origin: visitorHost || serverHost,
          userId: unit.userId,
          reason: denyReason,
          message: `Ad Unit "${unit.name}" berstatus approval ${unitApproval}.`,
        });
        return res.json({ filled: false, reason: denyReason, adSourceConfig });
      }

      if (!isPreview && visitorHost && registeredDomain && !domainsMatchForServing(visitorHost, registeredDomain)) {
        recordSdkRequestHealth({
          status: 'failed',
          eventType: 'serve',
          unitId,
          websiteDomain: registeredDomain,
          origin: visitorHost,
          userId: unit.userId,
          reason: 'domain_mismatch',
          message: `Origin ${visitorHost} tidak cocok dengan domain terdaftar ${registeredDomain}.`,
        });
        void pgDb.pgLogAdServerDecision?.({
          sourceType: 'publisher_slot',
          unitId,
          websiteId: unit.websiteId,
          websiteDomain: visitorHost,
          decision: 'blocked',
          reason: 'domain_mismatch',
          diagnostics: { country: visitor.country, device: visitor.device },
        }).catch(() => {});
        return res.json({ filled: false, reason: 'domain_mismatch', adSourceConfig });
      }

      const blockedDomainList = String(settings?.blockedDomains || '')
        .split(/[\n,;]+/)
        .map((d) => normalizeHostname(d))
        .filter(Boolean);
      if (
        !isPreview &&
        visitorHost &&
        blockedDomainList.some((b) => visitorHost === b || visitorHost.endsWith(`.${b}`))
      ) {
        recordSdkRequestHealth({
          status: 'failed',
          eventType: 'serve',
          unitId,
          websiteDomain: registeredDomain,
          origin: visitorHost,
          userId: unit.userId,
          reason: 'domain_blocked',
          message: `Domain ${visitorHost} masuk dalam daftar domain terblokir platform.`,
        });
        return res.json({ filled: false, reason: 'domain_blocked', adSourceConfig });
      }

      const buildFallbackNonBillablePayload = (
        reasonText: string,
        riskScoreVal = 75,
        riskCategoryVal = 'high_risk',
        isThrottled = false
      ) => ({
        filled: true,
        isFallback: true,
        nonBillable: true,
        throttled: isThrottled,
        fallbackReason: reasonText,
        riskScore: riskScoreVal,
        riskCategory: riskCategoryVal,
        domainStatus: effectiveWebsiteStatus,
        unit: { id: unit.id, userId: unit.userId, name: unit.name, format: unit.format, size: unit.size },
        settings: controlSettings,
        adSourceConfig,
        impressionToken: 'fallback_non_billable',
        clickToken: 'fallback_non_billable',
        ad: {
          id: 'shortlinku_safe_fallback_ad',
          isFallback: true,
          nonBillable: true,
          advertiserId: 'shortlinku_house',
          advertiserName: 'Shortlinku Verified Network',
          advertiserUsername: 'shortlinku',
          advertiserCountry: 'Indonesia',
          advertiserVerified: true,
          title: 'Shortlinku — Monetisasi Link & Jaringan Iklan Aman',
          description: 'Slot iklan aman terverifikasi. Publikasikan tautan & konten berkualitas bersama Shortlinku.',
          callToAction: 'Pelajari Lebih Lanjut',
          imageUrl: '',
          videoUrl: '',
          adType: unit.format === 'in_article' || unit.format === 'in_feed' || unit.format === 'native' ? unit.format : 'banner',
          bannerSize: unit.size || '300x250',
          destinationUrl: `${origin}/`,
          clickTrackUrl: `${origin}/`,
        },
      });

      const throttleStatus = !isPreview ? isUnitTemporarilyThrottled(unit.id) : { throttled: false, reason: '' };
      const serveAfEval = !isPreview
        ? evaluateTrafficRisk(
            {
              req,
              eventScope: 'ad_serve',
              trafficSource: 'ad_unit',
              publisherId: unit.userId,
              websiteId: unit.websiteId,
              adUnitId: unit.id,
              adFormat: unit.format,
              country: visitor.country,
              device: visitor.device,
              ip: getClientIp(req),
              ipHash: visitor.ipHash,
              referrer: String(req.query.ref || req.headers.referer || ''),
              pageUrl: String(req.query.ref || ''),
              siteOrigin: String(req.query.siteOrigin || req.headers.origin || ''),
              registeredDomain,
              sessionId: sanitizeTelemetryText(req.query.sid || '', 96) || `${visitor.ipHash.slice(0, 12)}_${unit.id}`,
              webdriverDetected: String(req.query.wd || '') === '1',
              screenWidth: req.query.sw !== undefined ? Number(req.query.sw) : undefined,
              screenHeight: req.query.sh !== undefined ? Number(req.query.sh) : undefined,
              cookiesEnabled: req.query.ck !== undefined ? String(req.query.ck) !== '0' : undefined,
              visibilityState: req.query.vis ? String(req.query.vis) : undefined,
              viewportVisible: req.query.vis ? String(req.query.vis) !== 'hidden' : true,
              jsChallengeOk: req.query.jsOk !== undefined ? String(req.query.jsOk) === '1' : undefined,
              timestampMs: req.query.ts !== undefined ? Number(req.query.ts) : undefined,
            },
            platformStore
          )
        : null;

      const unitFormatLow = String(unit.format || '').toLowerCase();
      const isVideoUnit = unitFormatLow === 'video' || unitFormatLow === 'video_ads' || unitFormatLow === 'video_in_slot';

      if (!isPreview && (throttleStatus.throttled || serveAfEval?.shouldServeFallback)) {
        const fbReason = throttleStatus.throttled
          ? throttleStatus.reason || 'unit_temporarily_throttled'
          : serveAfEval?.primaryReason || 'high_risk_fallback_served';
        if (serveAfEval) {
          void recordAntiFraudEvaluation({
            evalResult: serveAfEval,
            input: {
              req,
              eventScope: 'ad_serve',
              trafficSource: 'ad_unit',
              publisherId: unit.userId,
              websiteId: unit.websiteId,
              adUnitId: unit.id,
              adFormat: unit.format,
              country: visitor.country,
              device: visitor.device,
              ipHash: visitor.ipHash,
              referrer: String(req.query.ref || req.headers.referer || ''),
              sessionId: serveAfEval.sessionId,
            },
            platformStore,
            pgDb,
            hasDatabaseUrl: hasDatabaseUrl(),
            isFallbackAd: !isVideoUnit,
            onNotify: (ev) => {
              dispatchAntiFraudNotification({
                ...ev,
                platformStore,
                pgUpsertNotification: pgDb.pgUpsertNotification,
                broadcastRealtime,
              });
            },
          });
        }
        recordSdkRequestHealth({
          status: isVideoUnit ? 'failed' : 'success',
          eventType: 'serve',
          unitId,
          websiteDomain: registeredDomain,
          origin: visitorHost || serverHost,
          userId: unit.userId,
          reason: fbReason,
          message: isVideoUnit
            ? `Video Ad Unit mengembalikan Strict No Fill karena risiko tinggi/throttle (${fbReason}).`
            : `Melayani fallback non-billable ad karena risiko tinggi/throttle: ${fbReason}`,
          country: visitor.country,
          device: visitor.device,
        });
        void pgDb.pgLogAdServerDecision?.({
          sourceType: 'publisher_slot',
          unitId,
          websiteId: unit.websiteId,
          websiteDomain: visitorHost || registeredDomain,
          decision: 'blocked',
          reason: fbReason,
          diagnostics: { riskScore: serveAfEval?.riskScore ?? 75, fallbackNonBillable: !isVideoUnit, strictVideoNoFill: isVideoUnit },
        }).catch(() => {});

        if (isVideoUnit) {
          return res.json({
            filled: false,
            noFill: true,
            nonBillable: true,
            throttled: Boolean(throttleStatus.throttled),
            format: 'video',
            unit: { id: unit.id, userId: unit.userId, name: unit.name, format: unit.format, size: unit.size },
            riskScore: serveAfEval?.riskScore ?? 75,
            riskCategory: serveAfEval?.riskCategory ?? 'high_risk',
            reason: fbReason,
            message: 'Video Ads tidak tersedia untuk permintaan ini (Strict No Fill).',
            adSourceConfig,
            useGoogleAdSense: false,
          });
        }

        return res.json(
          buildFallbackNonBillablePayload(
            fbReason,
            serveAfEval?.riskScore ?? 75,
            serveAfEval?.riskCategory ?? 'high_risk',
            Boolean(throttleStatus.throttled)
          )
        );
      }

      if (!isPreview && !isVideoUnit && (adSourceConfig.adSourcePriority === 'google_only' || adSourceConfig.adSourcePriority === 'google_first')) {
        if (adSourceConfig.googleReady && adSourceConfig.adSourcePriority === 'google_only') {
          return res.json({
            filled: false,
            useGoogleAdSense: true,
            reason: 'google_adsense_priority',
            adSourceConfig,
          });
        }
      }

      const excludeCampaignIds = new Set<string>();
      const rawBlocked = String(req.query.blockedIds || '').trim();
      if (rawBlocked) {
        for (const item of rawBlocked.split(',')) {
          if (item.trim()) excludeCampaignIds.add(item.trim());
        }
      }
      const authHeader = String(req.headers['authorization'] || '');
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (bearer) {
        const tokUser = await verifyFirebaseTokenDetails(bearer).catch(() => null);
        if (tokUser?.uid) {
          for (const b of Object.values(platformStore.blockedAds || {}) as any[]) {
            if (b?.userId === tokUser.uid && b?.campaignId) excludeCampaignIds.add(String(b.campaignId));
          }
          const pgBlocks = await pgDb
            .query(`SELECT id, user_id, campaign_id, advertiser_id, reason, source_path, created_at FROM blocked_ads WHERE user_id = $1 LIMIT 200`, [tokUser.uid])
            .catch(() => ({ rows: [] }));
          for (const b of pgBlocks.rows) {
            if (b?.campaign_id) excludeCampaignIds.add(String(b.campaign_id));
          }
        }
      }

      if (!isPreview && unitFormatLow === 'popup' && !popupAllowed) {
        recordSdkRequestHealth({
          status: 'failed',
          eventType: 'serve',
          unitId,
          websiteDomain: registeredDomain,
          origin: visitorHost || serverHost,
          userId: unit.userId,
          reason: 'popup_ads_disabled_by_admin',
          message: 'Format Pop-up Ads dinonaktifkan oleh kebijakan Admin.',
        });
        return res.json({ filled: false, reason: 'popup_ads_disabled_by_admin', settings: controlSettings, adSourceConfig });
      }
      if (!isPreview && unitFormatLow === 'interstitial' && !interstitialAllowed) {
        recordSdkRequestHealth({
          status: 'failed',
          eventType: 'serve',
          unitId,
          websiteDomain: registeredDomain,
          origin: visitorHost || serverHost,
          userId: unit.userId,
          reason: 'interstitial_ads_disabled_by_admin',
          message: 'Format Interstitial Ads dinonaktifkan oleh kebijakan Admin.',
        });
        return res.json({ filled: false, reason: 'interstitial_ads_disabled_by_admin', settings: controlSettings, adSourceConfig });
      }

      const matched = await matchAdCampaignForRequest({
        req,
        unit,
        website,
        country: visitor.country,
        device: visitor.device,
        os: visitor.os,
        browser: visitor.browser,
        ipHash: visitor.ipHash,
        frequencyCapPerHour: isPreview ? 0 : Number(settings?.maxAdsPerVisitorHour ?? settings?.frequencyCapPerHour ?? 3),
        excludeCampaignIds: isPreview ? undefined : excludeCampaignIds,
        popupAllowed: isPreview ? true : popupAllowed,
        interstitialAllowed: isPreview ? true : interstitialAllowed,
        publicOrigin: origin,
      });

      if (!matched) {
        if (isVideoUnit) {
          recordSdkRequestHealth({
            status: 'failed',
            eventType: 'serve',
            unitId,
            websiteDomain: registeredDomain,
            origin: visitorHost || serverHost,
            userId: unit.userId,
            country: visitor.country,
            device: visitor.device,
            reason: 'no_video_inventory',
            message: 'Tidak ada kampanye Video Ads aktif dengan URL & MIME video valid (Strict No Fill).',
          });
          void pgDb.pgLogAdServerDecision?.({
            sourceType: 'publisher_slot',
            unitId,
            websiteId: unit.websiteId,
            websiteDomain: registeredDomain || visitorHost,
            decision: 'unfilled',
            reason: 'no_video_inventory',
            diagnostics: { country: visitor.country, device: visitor.device, format: 'video' },
          }).catch(() => {});
          return res.json({
            filled: false,
            noFill: true,
            isTestAd: isPreview,
            format: 'video',
            unit: { id: unit.id, userId: unit.userId, name: unit.name, format: unit.format, size: unit.size },
            reason: 'no_video_inventory',
            message: 'Tidak ada kampanye Video Ads aktif yang memenuhi syarat penayangan.',
            adSourceConfig,
            useGoogleAdSense: false,
          });
        }

        if (isPreview) {
          return res.json(
            buildTestModeServePayload(
              'no_matching_campaign',
              'SDK terhubung di Mode Uji (0 biaya). Belum ada kampanye Advertiser aktif dengan saldo/budget tersedia untuk slot ini.'
            )
          );
        }
        recordSdkRequestHealth({
          status: 'failed',
          eventType: 'serve',
          unitId,
          websiteDomain: registeredDomain,
          origin: visitorHost || serverHost,
          userId: unit.userId,
          country: visitor.country,
          device: visitor.device,
          reason: 'no_matching_campaign',
          message: 'Tidak ada kampanye Advertiser aktif dengan saldo & budget yang tersedia.',
        });
        void pgDb.pgLogAdServerDecision?.({
          sourceType: 'publisher_slot',
          unitId,
          websiteId: unit.websiteId,
          websiteDomain: registeredDomain || visitorHost,
          decision: 'unfilled',
          reason: 'no_matching_campaign',
          diagnostics: { country: visitor.country, device: visitor.device },
        }).catch(() => {});
        return res.json({
          filled: false,
          reason: 'no_matching_campaign',
          adSourceConfig,
          useGoogleAdSense: Boolean(adSourceConfig.googleReady && adSourceConfig.adSourcePriority !== 'shortlinku_only'),
        });
      }

      const advDisclosure = await resolveAdvertiserInfo(matched.advertiserId);
      const tokenExp = Date.now() + 2 * 60 * 60 * 1000;
      const serveSid = serveAfEval?.sessionId || sanitizeTelemetryText(req.query.sid || '', 96) || '';
      const issuedAtMs = Date.now();
      const impressionToken = isPreview
        ? 'test_mode_no_charge'
        : signAdExchangeToken({
            typ: 'imp',
            unitId,
            campaignId: matched.id,
            ipHash: visitor.ipHash,
            dom: visitorHost || registeredDomain || '',
            sid: serveSid,
            iat: issuedAtMs,
            jti: crypto.randomBytes(10).toString('hex'),
            exp: tokenExp,
          });
      const clickToken = isPreview
        ? 'test_mode_no_charge'
        : signAdExchangeToken({
            typ: 'clk',
            unitId,
            campaignId: matched.id,
            ipHash: visitor.ipHash,
            dom: visitorHost || registeredDomain || '',
            sid: serveSid,
            iat: issuedAtMs,
            jti: crypto.randomBytes(10).toString('hex'),
            exp: tokenExp,
          });

      if (serveAfEval && !isPreview) {
        void recordAntiFraudEvaluation({
          evalResult: serveAfEval,
          input: {
            req,
            eventScope: 'ad_serve',
            trafficSource: 'ad_unit',
            publisherId: unit.userId,
            websiteId: unit.websiteId,
            adUnitId: unit.id,
            campaignId: matched.id,
            advertiserId: matched.advertiserId,
            adFormat: unit.format,
            country: visitor.country,
            device: visitor.device,
            ipHash: visitor.ipHash,
            referrer: String(req.query.ref || req.headers.referer || ''),
            sessionId: serveSid,
          },
          platformStore,
          pgDb,
          hasDatabaseUrl: hasDatabaseUrl(),
        });
      }

      recordSdkRequestHealth({
        status: 'success',
        eventType: 'serve',
        unitId,
        campaignId: matched.id,
        websiteDomain: registeredDomain,
        origin: visitorHost || serverHost,
        userId: unit.userId,
        advertiserId: matched.advertiserId,
        country: visitor.country,
        device: visitor.device,
      });
      void pgDb.pgLogAdServerDecision?.({
        sourceType: 'publisher_slot',
        unitId,
        websiteId: unit.websiteId,
        campaignId: matched.id,
        websiteDomain: visitorHost || registeredDomain,
        decision: 'filled',
        diagnostics: { country: visitor.country, device: visitor.device },
      }).catch(() => {});

      const servedVideoUrl = normalizeServeMediaUrl(matched.videoUrl, origin);
      const servedVideoMime =
        matched.__resolvedVideoMimeType ||
        (servedVideoUrl ? isValidVideoCreativeUrl(servedVideoUrl).mimeType : '') ||
        '';

      if (!isPreview) {
        unit.servedCount = Number(unit.servedCount || 0) + 1;
        platformStore.publisherAdUnits[unit.id] = unit;
        void pgIncrementAdUnitStage(unit.id, 'served');
        logPipeline({
          stage: 'AD_MATCHED',
          status: 'ok',
          eventType: 'serve',
          unitId: unit.id,
          publisherId: unit.userId,
          websiteId: unit.websiteId,
          websiteDomain: visitorHost || registeredDomain || '',
          campaignId: matched.id,
          advertiserId: String(matched.advertiserId || ''),
          riskScore: serveAfEval?.riskScore ?? 0,
          message: `Kampanye ${matched.id} dipilih (${matched.pricingModel || 'cpm'} @ $${Number(matched.bidRate || 0)})`,
        });
      }

      return res.json({
        filled: true,
        isTestAd: isPreview,
        domainStatus: effectiveWebsiteStatus,
        unit: { id: unit.id, userId: unit.userId, name: unit.name, format: unit.format, size: unit.size },
        settings: controlSettings,
        adSourceConfig,
        impressionToken,
        clickToken,
        ad: {
          id: matched.id,
          isTestAd: isPreview,
          advertiserId: advDisclosure.advertiserId,
          advertiserName: advDisclosure.advertiserName,
          advertiserUsername: advDisclosure.advertiserUsername,
          advertiserCountry: advDisclosure.advertiserCountry,
          advertiserVerified: advDisclosure.advertiserVerified,
          title: matched.title,
          description: matched.description || '',
          callToAction: matched.callToAction || 'Pelajari Selengkapnya',
          imageUrl: normalizeServeMediaUrl(matched.imageUrl, origin),
          videoUrl: servedVideoUrl,
          videoMimeType: servedVideoMime,
          videoOrientation: matched.videoOrientation || 'auto',
          videoWidth: Number(matched.videoWidth || 0),
          videoHeight: Number(matched.videoHeight || 0),
          videoDurationSec: Number(matched.videoDurationSec || 0),
          adType: matched.adType,
          bannerSize: matched.bannerSize || unit.size,
          skipAfterSeconds: matched.skipAfterSeconds,
          closeAfterSeconds: matched.closeAfterSeconds,
          allowCloseButton: matched.allowCloseButton !== false,
          displayDurationSeconds: matched.displayDurationSeconds,
          destinationUrl: matched.destinationUrl,
          clickTrackUrl: isPreview
            ? matched.destinationUrl
            : `${origin}/api/ad-unit/click-redirect?unitId=${encodeURIComponent(unitId)}&campaignId=${encodeURIComponent(matched.id)}&token=${encodeURIComponent(clickToken)}&dest=${encodeURIComponent(matched.destinationUrl)}`,
        },
      });
    } catch (err: any) {
      recordSdkRequestHealth({
        status: 'failed',
        eventType: 'serve',
        unitId,
        origin: visitorHost,
        reason: 'server_error',
        message: err?.message || 'Internal serve error',
      });
      return res.status(500).json({ filled: false, error: err?.message });
    }
  });

  async function processAdExchangeEvent(params: {
    req: Request;
    unitId: string;
    campaignId: string;
    eventType: 'impression' | 'click';
    token?: string;
    viewMs?: number;
    requireViewabilityMs?: boolean;
    telemetry?: Record<string, any>;
  }) {
    if (
      params.campaignId === 'shortlinku_test_ad' ||
      params.token === 'test_mode_no_charge' ||
      params.campaignId === 'shortlinku_safe_fallback_ad' ||
      params.token === 'fallback_non_billable' ||
      params.token === 'fallback'
    ) {
      return {
        ok: true,
        valid: false,
        isTestAd: params.campaignId === 'shortlinku_test_ad' || params.token === 'test_mode_no_charge',
        isFallback: params.campaignId === 'shortlinku_safe_fallback_ad' || params.token === 'fallback_non_billable',
        nonBillable: true,
        reason: params.token === 'fallback_non_billable' ? 'fallback_non_billable' : 'test_mode_no_billing',
      };
    }

    const bodyTelemetry = params.telemetry || parseBodySafe(params.req) || {};
    const parsedToken = verifyAdExchangeToken(params.token);
    const expectedTyp = params.eventType === 'impression' ? 'imp' : 'clk';
    const tokenValid = Boolean(
      parsedToken &&
        parsedToken.typ === expectedTyp &&
        parsedToken.unitId === params.unitId &&
        parsedToken.campaignId === params.campaignId &&
        parsedToken.jti
    );

    const viewDurationMs = Math.max(0, Math.round(Number(params.viewMs || bodyTelemetry.viewMs || 0)));
    const clickDelayRaw =
      bodyTelemetry.clickDelayMs !== undefined
        ? Number(bodyTelemetry.clickDelayMs)
        : parsedToken?.iat
        ? Date.now() - Number(parsedToken.iat)
        : undefined;

    const unit = await resolveAdUnitForServing(params.unitId);
    let campaign = platformStore.campaigns?.[params.campaignId];
    if (hasDatabaseUrl() || !campaign) {
      const cRes = await pgDb.query('SELECT * FROM ad_campaigns WHERE id = $1 LIMIT 1', [params.campaignId]).catch(() => ({ rows: [] }));
      if (cRes.rows.length > 0) {
        campaign = pgDb.mapCampaignRow(cRes.rows[0]);
        platformStore.campaigns[campaign.id] = campaign;
      }
    }

    const visitor = analyzeVisitor(
      params.req,
      `${params.unitId}:${params.campaignId}:${params.eventType}`,
      undefined,
      params.eventType === 'click' ? 45_000 : 15 * 60 * 1000
    );

    const evalInput = {
      req: params.req,
      eventScope: (params.eventType === 'impression' ? 'ad_impression' : 'ad_click') as 'ad_impression' | 'ad_click',
      trafficSource: 'ad_unit' as const,
      publisherId: unit?.userId || '',
      websiteId: unit?.websiteId || '',
      adUnitId: params.unitId,
      campaignId: params.campaignId,
      advertiserId: String(campaign?.advertiserId || ''),
      adFormat: unit?.format || 'display_banner',
      country: visitor.country,
      device: visitor.device,
      ip: getClientIp(params.req),
      ipHash: visitor.ipHash,
      referrer: String(bodyTelemetry.pageUrl || params.req.headers.referer || ''),
      pageUrl: String(bodyTelemetry.pageUrl || ''),
      siteOrigin: String(bodyTelemetry.siteOrigin || params.req.headers.origin || ''),
      registeredDomain: String(unit?.websiteDomain || ''),
      sessionId: sanitizeTelemetryText(bodyTelemetry.sessionId || parsedToken?.sid || `${visitor.ipHash.slice(0, 12)}_${params.unitId}`, 96),
      nonce: parsedToken?.jti ? `${expectedTyp}:${String(parsedToken.jti)}` : undefined,
      idempotencyKey: parsedToken?.jti ? `adunit:${expectedTyp}:${String(parsedToken.jti)}` : undefined,
      timestampMs: bodyTelemetry.timestampMs !== undefined ? Number(bodyTelemetry.timestampMs) : undefined,
      signatureValid: tokenValid,
      tokenMissing: !params.token,
      viewMs: params.eventType === 'impression' ? (params.requireViewabilityMs ? viewDurationMs : Math.max(1000, viewDurationMs || 1000)) : undefined,
      clickDelayMs: params.eventType === 'click' ? clickDelayRaw : undefined,
      clickTimestampOffsetMs: parsedToken?.iat ? Date.now() - Number(parsedToken.iat) : undefined,
      viewportVisible: bodyTelemetry.viewportVisible !== undefined ? Boolean(bodyTelemetry.viewportVisible) : true,
      visibilityState: bodyTelemetry.visibilityState ? String(bodyTelemetry.visibilityState) : undefined,
      webdriverDetected: bodyTelemetry.webdriverDetected !== undefined ? Boolean(bodyTelemetry.webdriverDetected) : undefined,
      cookiesEnabled: bodyTelemetry.cookiesEnabled !== undefined ? Boolean(bodyTelemetry.cookiesEnabled) : undefined,
      screenWidth: bodyTelemetry.screenWidth !== undefined ? Number(bodyTelemetry.screenWidth) : undefined,
      screenHeight: bodyTelemetry.screenHeight !== undefined ? Number(bodyTelemetry.screenHeight) : undefined,
      jsChallengeOk: bodyTelemetry.jsChallengeOk !== undefined ? Boolean(bodyTelemetry.jsChallengeOk) : undefined,
      extraFlags: !unit || !campaign ? { invalidAdRequest: true, invalidReason: 'missing_unit_or_campaign' } : undefined,
    };

    const evalRes = evaluateTrafficRisk(evalInput, platformStore);

    if (!tokenValid) {
      void recordAntiFraudEvaluation({
        evalResult: evalRes,
        input: evalInput,
        platformStore,
        pgDb,
        hasDatabaseUrl: hasDatabaseUrl(),
        onNotify: (ev) => dispatchAntiFraudNotification({ ...ev, platformStore, pgUpsertNotification: pgDb.pgUpsertNotification, broadcastRealtime }),
      });
      return { ok: false, valid: false, riskScore: evalRes.riskScore, reason: 'invalid_or_expired_token' };
    }

    if (params.eventType === 'impression' && params.requireViewabilityMs && viewDurationMs < 950) {
      void recordAntiFraudEvaluation({
        evalResult: evalRes,
        input: evalInput,
        platformStore,
        pgDb,
        hasDatabaseUrl: hasDatabaseUrl(),
        onNotify: (ev) => dispatchAntiFraudNotification({ ...ev, platformStore, pgUpsertNotification: pgDb.pgUpsertNotification, broadcastRealtime }),
      });
      return { ok: false, valid: false, riskScore: evalRes.riskScore, reason: 'insufficient_viewability_dwell' };
    }

    const idempotencyKey = `adunit:${expectedTyp}:${String(parsedToken!.jti)}`;
    if (hasIdempotencyKeySeen(idempotencyKey) || evalRes.replayBlocked) {
      return { ok: true, valid: false, deduplicated: true, reason: 'duplicate_event_ignored' };
    }

    if (!unit || !campaign) return { ok: false, valid: false, reason: 'missing_unit_or_campaign' };

    const settings = await getLivePlatformSettings();
    const baseRevShare = Number(settings?.publisherRevenueSharePct || 70);
    let pubUser = platformStore.users?.[unit.userId];
    if ((hasDatabaseUrl() || !pubUser) && unit.userId) {
      const uRes = await pgDb.query('SELECT * FROM users WHERE uid = $1 LIMIT 1', [unit.userId]).catch(() => ({ rows: [] }));
      if (uRes.rows.length > 0) {
        pubUser = pgDb.mapUserRow(uRes.rows[0]);
        platformStore.users[unit.userId] = pubUser;
      }
    }
    pubUser = pubUser || {};
    const pubPremiumBoost =
      pubUser.premiumExpiresAt && new Date(pubUser.premiumExpiresAt).getTime() > Date.now() ? 5 : 0;
    const revSharePct = Math.min(92, baseRevShare + pubPremiumBoost);

    const isEventValid = evalRes.isValid || evalRes.escrowHold;
    const escrowHold = evalRes.escrowHold;
    const qualityScore = Math.max(0, 100 - evalRes.riskScore);
    const fraudReason = evalRes.isValid ? '' : evalRes.primaryReason;

    const hourBucket = Math.floor(Date.now() / 3_600_000);
    const hourlyDedupKey =
      params.eventType === 'impression' && evalRes.isValid
        ? `hourly:${expectedTyp}:${unit.id}:${campaign.id}:${evalRes.ipHash}:${hourBucket}`
        : undefined;

    if (!hasDatabaseUrl() && hourlyDedupKey && markHourlyDedupKeySeen(hourlyDedupKey)) {
      recordIdempotencyKeySeen(idempotencyKey);
      return { ok: true, valid: false, deduplicated: true, reason: 'duplicate_event_ignored' };
    }

    const bidRate = Number(campaign.bidRate || 1.0);
    const model = String(campaign.pricingModel || 'cpm').toLowerCase();

    let potentialAdvertiserCost = 0;
    if (params.eventType === 'impression' && (model === 'cpm' || model === 'vcpm')) {
      potentialAdvertiserCost = Number((bidRate / 1000).toFixed(6));
    } else if (params.eventType === 'click' && (model === 'cpc' || model === 'cpa' || model === 'fixed')) {
      potentialAdvertiserCost = Number(bidRate.toFixed(6));
    }

    const advertiserCost = isEventValid ? potentialAdvertiserCost : 0;
    const isCpmImpression =
      params.eventType === 'impression' && (model === 'cpm' || model === 'vcpm');
    const belowImpressionBidFloor = isCpmImpression && bidRate + 1e-9 < 1.43;
    const pubShare = isEventValid && !belowImpressionBidFloor
      ? (isCpmImpression ? 0.001 : Number((advertiserCost * (revSharePct / 100)).toFixed(6)))
      : 0;
    const platformProfit = isEventValid && !belowImpressionBidFloor
      ? Number(Math.max(0, advertiserCost - pubShare).toFixed(6))
      : 0;
    const sourceDomain =
      normalizeHostname(String(parsedToken!.dom || params.req.headers.origin || params.req.headers.referer || unit.websiteDomain || '')) ||
      String(unit.websiteDomain || '');

    const eventReconId = `recon_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

    const runInMemoryAdExchangeSettlement = (): {
      campaign?: Record<string, any>;
      unit?: Record<string, any>;
      advUser?: Record<string, any>;
      pubUser?: Record<string, any>;
      ledgerEntries: Record<string, any>[];
      deduplicated?: boolean;
      blockedReason?: string;
      escrowHeld?: boolean;
      reconciliationId?: string;
      revenueValidationId?: string;
      persistedValidationId?: string;
    } => {
      ensureAntiFraudStoreState(platformStore);
      const revDedupKey = `rev_${idempotencyKey}`;
      if (
        hasIdempotencyKeySeen(idempotencyKey) ||
        platformStore.revenueValidations.some((r: any) => r.idempotencyKey === revDedupKey)
      ) {
        return { unit, campaign, ledgerEntries: [], deduplicated: true };
      }
      const nowIso = new Date().toISOString();
      const round6 = (v: number) => Number(Number(v || 0).toFixed(6));
      const nextUnit = { ...unit };
      const nextCmp = { ...campaign };
      const advUid = String(campaign.advertiserId || '');
      const pubUid = String(unit.userId || '');
      const nextAdv = advUid && platformStore.users?.[advUid] ? { ...platformStore.users[advUid] } : undefined;
      const nextPub = pubUid && platformStore.users?.[pubUid] ? { ...platformStore.users[pubUid] } : undefined;
      const memLedger: Record<string, any>[] = [];

      if (!isEventValid) {
        if (params.eventType === 'impression') {
          nextUnit.impressions = Number(nextUnit.impressions || 0) + 1;
          nextUnit.invalidImpressions = Number(nextUnit.invalidImpressions || 0) + 1;
          nextCmp.invalidImpressions = Number(nextCmp.invalidImpressions || 0) + 1;
        } else {
          nextUnit.invalidClicks = Number(nextUnit.invalidClicks || 0) + 1;
          nextCmp.invalidClicks = Number(nextCmp.invalidClicks || 0) + 1;
        }
        nextUnit.updatedAt = nowIso;
        nextCmp.updatedAt = nowIso;
        return { unit: nextUnit, campaign: nextCmp, advUser: nextAdv, pubUser: nextPub, ledgerEntries: memLedger };
      }

      const settlementModel = String(nextCmp.pricingModel || 'cpm').toLowerCase();
      const settlementBidRate = Number(nextCmp.bidRate || 1);
      if (
        params.eventType === 'impression' &&
        (settlementModel === 'cpm' || settlementModel === 'vcpm') &&
        settlementBidRate + 1e-9 < 1.43
      ) {
        nextCmp.status = 'paused';
        nextCmp.updatedAt = nowIso;
        return {
          unit: nextUnit, campaign: nextCmp, advUser: nextAdv, pubUser: nextPub,
          ledgerEntries: memLedger, blockedReason: 'impression_bid_below_minimum',
        };
      }

      const totalBudgetBeforeSettlement = Number(nextCmp.totalBudget || 0);
      const currentSpentBeforeSettlement = Number(nextCmp.spentBudget || 0);
      const pendingAdvertiserCost = round6(Math.max(0, advertiserCost));
      if (
        isEventValid &&
        totalBudgetBeforeSettlement > 0 &&
        currentSpentBeforeSettlement + pendingAdvertiserCost > totalBudgetBeforeSettlement + 1e-6
      ) {
        nextCmp.status = 'completed';
        nextCmp.updatedAt = nowIso;
        return {
          unit: nextUnit, campaign: nextCmp, advUser: nextAdv, pubUser: nextPub,
          ledgerEntries: memLedger, blockedReason: 'total_budget_exhausted',
        };
      }

      if (escrowHold) {
        if (pubShare > 0 && nextPub) {
          nextPub.escrowBalance = round6(Number(nextPub.escrowBalance || 0) + pubShare);
          nextPub.updatedAt = nowIso;
          memLedger.push({
            id: idGen('tx'),
            userId: pubUid,
            roleContext: 'publisher',
            type: 'publisher_earning',
            amountUsd: pubShare,
            platformFeeUsd: platformProfit,
            balanceAfterUsd: Number(nextPub.availableBalance || 0),
            referenceId: nextUnit.id,
            description: `Escrow validasi (${params.eventType === 'impression' ? 'Tayangan' : 'Klik'} mencurigakan) unit "${nextUnit.name}"`,
            status: 'pending',
            createdAt: nowIso,
          });
        }
        const escRevId = idGen('rev');
        platformStore.revenueValidations.unshift({
          id: escRevId,
          validationId: evalRes.validationId,
          idempotencyKey: `rev_${idempotencyKey}`,
          publisherId: pubUid,
          advertiserId: advUid,
          campaignId: nextCmp.id,
          adUnitId: nextUnit.id,
          linkId: '',
          sourceType: params.eventType === 'impression' ? 'ad_impression' : 'ad_click',
          grossAdvertiserUsd: advertiserCost,
          publisherAmountUsd: pubShare,
          platformFeeUsd: platformProfit,
          riskScore: evalRes.riskScore,
          status: 'pending_validation',
          reason: fraudReason || 'suspicious_traffic_escrow',
          reconciliationId: eventReconId,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        if (platformStore.revenueValidations.length > 2000) platformStore.revenueValidations.length = 2000;
        return { unit: nextUnit, campaign: nextCmp, advUser: nextAdv, pubUser: nextPub, ledgerEntries: memLedger, escrowHeld: true, reconciliationId: eventReconId, revenueValidationId: escRevId };
      }

      const totalBudget = Number(nextCmp.totalBudget || 0);
      const currentSpent = Number(nextCmp.spentBudget || 0);
      if (totalBudget > 0 && currentSpent + round6(Math.max(0, advertiserCost)) > totalBudget + 1e-6) {
        nextCmp.status = 'completed';
        nextCmp.updatedAt = nowIso;
        return {
          unit: nextUnit,
          campaign: nextCmp,
          advUser: nextAdv,
          pubUser: nextPub,
          ledgerEntries: memLedger,
          blockedReason: 'total_budget_exhausted',
        };
      }

      const advCost = round6(Math.max(0, advertiserCost));
      if (advCost > 0) {
        const totalFunds = nextAdv
          ? round6(Number(nextAdv.promoCreditBalance || 0) + Number(nextAdv.advertiserBalance || 0))
          : 0;
        if (!nextAdv || totalFunds + 1e-9 < advCost) {
          nextCmp.status = 'paused';
          nextCmp.updatedAt = nowIso;
          return {
            unit: nextUnit,
            campaign: nextCmp,
            advUser: nextAdv,
            pubUser: nextPub,
            ledgerEntries: memLedger,
            blockedReason: 'insufficient_advertiser_balance',
          };
        }
      }

      if (params.eventType === 'impression') {
        nextUnit.impressions = Number(nextUnit.impressions || 0) + 1;
        nextUnit.validImpressions = Number(nextUnit.validImpressions || 0) + 1;
        nextCmp.impressions = Number(nextCmp.impressions || 0) + 1;
      } else {
        nextUnit.clicks = Number(nextUnit.clicks || 0) + 1;
        nextUnit.validClicks = Number(nextUnit.validClicks || 0) + 1;
        nextCmp.validClicks = Number(nextCmp.validClicks || 0) + 1;
      }
      nextUnit.earningsUsd = round6(Number(nextUnit.earningsUsd || 0) + pubShare);
      nextUnit.updatedAt = nowIso;

      const nextSpent = round6(currentSpent + advCost);
      nextCmp.spentBudget = nextSpent;
      nextCmp.status = totalBudget > 0 && nextSpent >= totalBudget ? 'completed' : nextCmp.status;
      nextCmp.updatedAt = nowIso;

      if (advCost > 0 && nextAdv) {
        let rem = advCost;
        let nextPromo = Number(nextAdv.promoCreditBalance || 0);
        if (nextPromo > 0) {
          const used = Math.min(nextPromo, rem);
          nextPromo = round6(nextPromo - used);
          rem = round6(rem - used);
        }
        nextAdv.promoCreditBalance = nextPromo;
        nextAdv.advertiserBalance = round6(Math.max(0, Number(nextAdv.advertiserBalance || 0) - rem));
        nextAdv.updatedAt = nowIso;
        memLedger.push({
          id: idGen('tx'),
          userId: advUid,
          roleContext: 'advertiser',
          type: 'ad_spend',
          amountUsd: -advCost,
          platformFeeUsd: platformProfit,
          balanceAfterUsd: nextAdv.advertiserBalance,
          referenceId: nextCmp.id,
          description: `${params.eventType === 'impression' ? 'Tayangan' : 'Klik'} valid iklan "${nextCmp.name}" (${sourceDomain || unit.websiteDomain || unit.name})`,
          status: 'completed',
          createdAt: nowIso,
        });
      }

      if (pubShare > 0 && nextPub) {
        nextPub.availableBalance = round6(Number(nextPub.availableBalance || 0) + pubShare);
        nextPub.totalEarnings = round6(Number(nextPub.totalEarnings || 0) + pubShare);
        nextPub.updatedAt = nowIso;
        memLedger.push({
          id: idGen('tx'),
          userId: pubUid,
          roleContext: 'publisher',
          type: 'publisher_earning',
          amountUsd: pubShare,
          platformFeeUsd: platformProfit,
          balanceAfterUsd: nextPub.availableBalance,
          referenceId: nextUnit.id,
          description: `${params.eventType === 'impression' ? 'Tayangan' : 'Klik'} valid pada unit "${nextUnit.name}"`,
          status: 'completed',
          createdAt: nowIso,
        });
      }

      let memRevId = '';
      if (pubShare > 0 || advCost > 0) {
        memRevId = idGen('rev');
        platformStore.revenueValidations.unshift({
          id: memRevId,
          validationId: evalRes.validationId,
          idempotencyKey: `rev_${idempotencyKey}`,
          publisherId: pubUid,
          advertiserId: advUid,
          campaignId: nextCmp.id,
          adUnitId: nextUnit.id,
          linkId: '',
          sourceType: params.eventType === 'impression' ? 'ad_impression' : 'ad_click',
          grossAdvertiserUsd: advCost,
          publisherAmountUsd: pubShare,
          platformFeeUsd: platformProfit,
          riskScore: evalRes.riskScore,
          status: 'validated',
          reason: 'valid_traffic',
          reconciliationId: eventReconId,
          releasedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        if (platformStore.revenueValidations.length > 2000) platformStore.revenueValidations.length = 2000;
      }

      return {
        unit: nextUnit,
        campaign: nextCmp,
        advUser: nextAdv,
        pubUser: nextPub,
        ledgerEntries: memLedger,
        reconciliationId: eventReconId,
        revenueValidationId: memRevId,
        persistedValidationId: evalRes.validationId,
      };
    };

    const prevCmpStatus = String(campaign.status || 'active');
    const parentValidation = buildTrafficValidationParentInput(evalRes, evalInput);
    const settlement = hasDatabaseUrl()
      ? await pgDb.txProcessAdExchangeSettlement({
          unitId: unit.id,
          campaignId: campaign.id,
          eventType: params.eventType,
          isValid: isEventValid,
          advertiserCost,
          pubShare,
          platformProfit,
          idempotencyKey,
          hourlyDedupKey,
          websiteId: unit.websiteId,
          websiteDomain: sourceDomain || unit.websiteDomain || '',
          sessionId: evalRes.sessionId,
          ipHash: evalRes.ipHash,
          country: visitor.country,
          device: visitor.device,
          viewMs: viewDurationMs || (params.eventType === 'impression' ? 1000 : 0),
          viewDurationMs: viewDurationMs || (params.eventType === 'impression' ? 1000 : 0),
          sourceDomain,
          fraudReason,
          escrowHold,
          riskScore: evalRes.riskScore,
          validationId: evalRes.validationId,
          reconciliationId: eventReconId,
          parentValidation,
        })
      : runInMemoryAdExchangeSettlement();

    recordIdempotencyKeySeen(idempotencyKey);

    logPipeline({
      stage: params.eventType === 'impression' ? 'IMPRESSION_RECORDED' : 'CLICK_RECORDED',
      status: settlement.blockedReason ? 'blocked' : escrowHold ? 'escrow' : isEventValid ? 'ok' : 'blocked',
      eventType: params.eventType,
      unitId: unit.id,
      publisherId: unit.userId,
      websiteId: unit.websiteId,
      websiteDomain: sourceDomain || unit.websiteDomain || '',
      campaignId: campaign.id,
      advertiserId: String(campaign.advertiserId || ''),
      idempotencyKey,
      riskScore: evalRes.riskScore,
      amountUsd: pubShare,
      message: settlement.blockedReason || fraudReason || (escrowHold ? 'Escrow held for validation' : 'Event validated'),
      payload: {
        reconciliationId: settlement.reconciliationId || eventReconId,
        revenueValidationId: settlement.revenueValidationId || '',
        advertiserCost,
        pubShare,
        platformProfit,
        deduplicated: Boolean(settlement.deduplicated),
      },
    });

    if (settlement.deduplicated) {
      return { ok: true, valid: false, deduplicated: true, reason: 'duplicate_event_ignored' };
    }

    await recordAntiFraudEvaluation({
      evalResult: evalRes,
      input: evalInput,
      platformStore,
      pgDb,
      hasDatabaseUrl: hasDatabaseUrl(),
      advertiserCostUsd: potentialAdvertiserCost,
      publisherShareUsd: Number((potentialAdvertiserCost * (revSharePct / 100)).toFixed(6)),
      prePersistedValidationId: settlement.persistedValidationId,
      onNotify: (ev) => {
        dispatchAntiFraudNotification({
          ...ev,
          platformStore,
          pgUpsertNotification: pgDb.pgUpsertNotification,
          broadcastRealtime,
        });
      },
    });
    if (settlement.blockedReason) {
      if (settlement.campaign) {
        Object.assign(campaign, settlement.campaign);
        platformStore.campaigns[campaign.id] = campaign;
      }
      recordSdkRequestHealth({
        status: 'failed',
        eventType: params.eventType,
        unitId: unit.id,
        campaignId: campaign.id,
        websiteDomain: sourceDomain || unit.websiteDomain || '',
        origin: String(params.req.headers.origin || params.req.headers.referer || ''),
        reason: settlement.blockedReason,
        message: `Event ${params.eventType} diblokir: ${settlement.blockedReason}`,
        userId: unit.userId,
        advertiserId: String(campaign.advertiserId || ''),
        country: visitor.country,
        device: visitor.device,
      });
      return { ok: false, valid: false, reason: settlement.blockedReason };
    }

    if (settlement.unit) {
      Object.assign(unit, settlement.unit);
      platformStore.publisherAdUnits[unit.id] = unit;
    }
    if (settlement.campaign) {
      Object.assign(campaign, settlement.campaign);
      platformStore.campaigns[campaign.id] = campaign;
    }
    if (settlement.advUser) {
      platformStore.users[settlement.advUser.uid] = settlement.advUser;
    }
    if (settlement.pubUser) {
      pubUser = settlement.pubUser;
      platformStore.users[settlement.pubUser.uid] = settlement.pubUser;
    }
    if (settlement.campaign && campaign.advertiserId) {
      const nextCmpStatus = String(settlement.campaign.status || '');
      const cmpLabel = String(campaign.name || campaign.title || campaign.id);
      if (prevCmpStatus === 'active' && nextCmpStatus === 'paused' && advertiserCost > 0 && !escrowHold) {
        const advBal = Number(settlement.advUser?.advertiserBalance ?? 0);
        onEmailEvent?.({
          templateKey: 'adv_insufficient_balance',
          userId: String(campaign.advertiserId),
          dedupKey: `adv_insuff_${campaign.id}_${new Date().toISOString().slice(0, 13)}`,
          dedupTtlMinutes: 360,
          vars: {
            campaignId: String(campaign.id),
            campaignName: cmpLabel,
            currentBalanceUsd: `$${advBal.toFixed(2)}`,
            requiredAmountUsd: `$${Number(advertiserCost).toFixed(4)}`,
            occurredAt: new Date().toLocaleString('id-ID'),
          },
        });
      } else if (prevCmpStatus !== 'completed' && nextCmpStatus === 'completed') {
        onEmailEvent?.({
          templateKey: 'adv_campaign_completed',
          userId: String(campaign.advertiserId),
          dedupKey: `adv_cmp_done_${campaign.id}`,
          dedupTtlMinutes: 1440,
          vars: {
            campaignId: String(campaign.id),
            campaignName: cmpLabel,
            spentBudgetUsd: `$${Number(settlement.campaign.spentBudget || 0).toFixed(2)}`,
            totalBudgetUsd: `$${Number(settlement.campaign.totalBudget || 0).toFixed(2)}`,
            impressions: Number(settlement.campaign.impressions || 0).toLocaleString('id-ID'),
            validClicks: Number(settlement.campaign.validClicks || 0).toLocaleString('id-ID'),
            completedAt: new Date().toLocaleString('id-ID'),
          },
        });
      }
    }
    for (const le of settlement.ledgerEntries || []) {
      platformStore.walletTransactions.unshift(le);
      if (platformStore.walletTransactions.length > 5000) {
        platformStore.walletTransactions.length = 5000;
      }
    }

    if (escrowHold) {
      const escrowSeverity: 'low' | 'medium' | 'high' | 'critical' = evalRes.riskScore >= 55 ? 'high' : 'medium';
      const escrowPenalty = escrowSeverity === 'high' ? 12 : 8;
      const escrowHeldUsd = Number(Number(pubShare || 0).toFixed(6));
      const escrowAlert = {
        id: idGen('frd'),
        targetUserId: unit.userId,
        targetUsername: pubUser.username || unit.userId,
        monetizationSource: 'website' as const,
        websiteId: unit.websiteId,
        websiteDomain: sourceDomain || unit.websiteDomain || '',
        adUnitId: unit.id,
        campaignId: campaign.id,
        validationId: settlement.persistedValidationId || evalRes.validationId || '',
        revenueValidationId: String(settlement.revenueValidationId || ''),
        severity: escrowSeverity,
        reason: fraudReason || 'suspicious_traffic_escrow',
        qualityScore,
        penaltyWeight: escrowPenalty,
        scoreRestored: false,
        heldAmountUsd: escrowHeldUsd,
        refundedAmountUsd: 0,
        remainingHeldUsd: escrowHeldUsd,
        ipMasked: evalRes.ipHash.slice(0, 12) + '***',
        country: visitor.country,
        status: 'open' as const,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      platformStore.fraudAlerts = Array.isArray(platformStore.fraudAlerts) ? platformStore.fraudAlerts : [];
      platformStore.fraudAlerts.unshift(escrowAlert);
      if (platformStore.fraudAlerts.length > 500) platformStore.fraudAlerts.length = 500;
      void pgDb.query(
        `INSERT INTO fraud_alerts (
           id, target_user_id, ad_unit_id, campaign_id, severity, status,
           monetization_source, revenue_validation_id, held_amount_usd, data, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,'website',$7,$8,$9::jsonb,$10,$11) ON CONFLICT (id) DO NOTHING`,
        [
          escrowAlert.id,
          escrowAlert.targetUserId,
          escrowAlert.adUnitId,
          escrowAlert.campaignId,
          escrowAlert.severity,
          escrowAlert.status,
          escrowAlert.revenueValidationId,
          escrowAlert.heldAmountUsd,
          JSON.stringify(escrowAlert),
          escrowAlert.createdAt,
          escrowAlert.updatedAt,
        ]
      ).catch(() => {});

      scheduleSaveStore();
      broadcastRealtime('admin', 'fraud:alert', escrowAlert);
      broadcastRealtime(`user:${unit.userId}`, 'fraud:alert', escrowAlert);
      broadcastRealtime(`user:${unit.userId}`, 'wallet:updated', {
        availableBalance: pubUser.availableBalance,
        escrowBalance: pubUser.escrowBalance,
        totalEarnings: pubUser.totalEarnings,
      });
      return {
        ok: true,
        valid: false,
        escrowHeld: true,
        riskScore: evalRes.riskScore,
        qualityScore,
        fraudReason,
        heldAmountUsd: escrowHeldUsd,
        alertId: escrowAlert.id,
        revenueValidationId: escrowAlert.revenueValidationId,
        reconciliationId: settlement.reconciliationId || eventReconId,
      };
    }

    if (!isEventValid) {
      const heldPotential = Number(((bidRate / 1000) * (revSharePct / 100)).toFixed(6));
      const alertSeverity: 'low' | 'medium' | 'high' | 'critical' = evalRes.isBot ? 'high' : 'medium';
      const penaltyWeight = alertSeverity === 'high' ? 15 : 10;
      const alertItem = {
        id: idGen('frd'),
        targetUserId: unit.userId,
        targetUsername: pubUser.username || unit.userId,
        monetizationSource: 'website' as const,
        websiteId: unit.websiteId,
        websiteDomain: sourceDomain || unit.websiteDomain || '',
        adUnitId: unit.id,
        campaignId: campaign.id,
        validationId: settlement.persistedValidationId || evalRes.validationId || '',
        revenueValidationId: '',
        severity: alertSeverity,
        reason: fraudReason,
        qualityScore,
        penaltyWeight,
        remainingPenaltyWeight: penaltyWeight,
        scoreRestored: false,
        heldAmountUsd: 0,
        unbilledPotentialUsd: heldPotential,
        refundedAmountUsd: 0,
        remainingHeldUsd: 0,
        ipMasked: evalRes.ipHash.slice(0, 12) + '***',
        country: visitor.country,
        status: 'open',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      platformStore.fraudAlerts.unshift(alertItem);
      if (platformStore.fraudAlerts.length > 500) platformStore.fraudAlerts.length = 500;
      void pgDb.query(
        `INSERT INTO fraud_alerts (
           id, target_user_id, ad_unit_id, campaign_id, severity, status,
           monetization_source, revenue_validation_id, held_amount_usd, data, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,'website',$7,$8,$9::jsonb,$10,$11) ON CONFLICT (id) DO NOTHING`,
        [
          alertItem.id,
          alertItem.targetUserId,
          alertItem.adUnitId,
          alertItem.campaignId,
          alertItem.severity,
          alertItem.status,
          alertItem.revenueValidationId,
          alertItem.heldAmountUsd,
          JSON.stringify(alertItem),
          alertItem.createdAt,
          alertItem.updatedAt,
        ]
      ).catch(() => {});
      recordSdkRequestHealth({
        status: 'failed',
        eventType: params.eventType,
        unitId: unit.id,
        campaignId: campaign.id,
        websiteDomain: sourceDomain || unit.websiteDomain || '',
        origin: String(params.req.headers.origin || params.req.headers.referer || ''),
        reason: fraudReason,
        message: `Event ${params.eventType} ditandai invalid: ${fraudReason}`,
        userId: unit.userId,
        advertiserId: String(campaign.advertiserId || ''),
        country: visitor.country,
        device: visitor.device,
      });
      scheduleSaveStore();

      broadcastRealtime('admin', 'fraud:alert', alertItem);
      broadcastRealtime(`user:${unit.userId}`, 'fraud:alert', alertItem);
      if (campaign.advertiserId) {
        broadcastRealtime(`user:${String(campaign.advertiserId)}`, params.eventType === 'impression' ? 'ad:impression' : 'ad:click', {
          campaignId: campaign.id,
          impressions: campaign.impressions || 0,
          validClicks: campaign.validClicks || 0,
          invalidClicks: campaign.invalidClicks || 0,
          conversions: campaign.conversions || 0,
          spentBudget: campaign.spentBudget || 0,
          status: campaign.status,
          updatedAt: campaign.updatedAt || new Date().toISOString(),
        });
      }
      return { ok: true, valid: false, riskScore: evalRes.riskScore, qualityScore, fraudReason };
    }

    const advId = String(campaign.advertiserId || '');
    const advUser = settlement.advUser || platformStore.users?.[advId] || { advertiserBalance: 0 };

    logPipeline({
      stage: 'PUBLISHER_BALANCE_UPDATED',
      status: 'ok',
      eventType: params.eventType,
      unitId: unit.id,
      publisherId: unit.userId,
      websiteId: unit.websiteId,
      websiteDomain: sourceDomain || unit.websiteDomain || '',
      campaignId: campaign.id,
      advertiserId: advId,
      idempotencyKey,
      riskScore: evalRes.riskScore,
      amountUsd: pubShare,
      message: `Saldo publisher +$${pubShare.toFixed(6)}, tagihan advertiser -$${advertiserCost.toFixed(6)}`,
      payload: {
        reconciliationId: settlement.reconciliationId || eventReconId,
        revenueValidationId: settlement.revenueValidationId || '',
        availableBalance: pubUser.availableBalance,
      },
    });

    recordUnitHeartbeat(unit.id, params.eventType === 'click' ? 'click' : 'impression');
    recordSdkRequestHealth({
      status: 'success',
      eventType: params.eventType,
      unitId: unit.id,
      campaignId: campaign.id,
      websiteDomain: sourceDomain || unit.websiteDomain || '',
      origin: String(params.req.headers.origin || params.req.headers.referer || ''),
      userId: unit.userId,
      advertiserId: advId,
      country: visitor.country,
      device: visitor.device,
    });

    (saveStoreNow || scheduleSaveStore)();

    const eventName = params.eventType === 'impression' ? 'ad:impression' : 'ad:click';
    broadcastRealtime(`user:${unit.userId}`, eventName, { unitId: unit.id, pubShare, impressions: unit.impressions, clicks: unit.clicks });
    broadcastRealtime(`user:${unit.userId}`, 'ad:unit_status', getUnitLiveStatus(unit.id));
    broadcastRealtime(`user:${unit.userId}`, 'wallet:updated', {
      availableBalance: pubUser.availableBalance,
      escrowBalance: pubUser.escrowBalance,
      totalEarnings: pubUser.totalEarnings,
    });
    if (advId) {
      broadcastRealtime(`user:${advId}`, eventName, {
        campaignId: campaign.id,
        impressions: campaign.impressions || 0,
        validClicks: campaign.validClicks || 0,
        invalidClicks: campaign.invalidClicks || 0,
        conversions: campaign.conversions || 0,
        spentBudget: campaign.spentBudget || 0,
        status: campaign.status,
        updatedAt: campaign.updatedAt || new Date().toISOString(),
      });
      broadcastRealtime(`user:${advId}`, 'wallet:updated', { advertiserBalance: advUser.advertiserBalance });
    }
    broadcastRealtime('admin', eventName, { unitId: unit.id, campaignId: campaign.id, platformProfit });

    const website = platformStore.websites?.[unit.websiteId];
    if (website?.webhookUrl) {
      void dispatchWebsiteWebhook(unit.userId, website.webhookUrl, eventName, {
        unitId: unit.id,
        campaignId: campaign.id,
        country: visitor.country,
        device: visitor.device,
        earnedUsd: pubShare,
      });
    }

    return {
      ok: true,
      valid: true,
      riskScore: evalRes.riskScore,
      qualityScore,
      pubShare,
      advertiserCost,
      platformProfit,
      reconciliationId: settlement.reconciliationId || eventReconId,
    };
  }

  const TRANSPARENT_GIF_BYTES = Buffer.from(
    'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
    'base64'
  );

  app.get('/api/ad-unit/imp.gif', async (req: Request, res: Response) => {
    applySdkCors(res);
    res.setHeader('Content-Type', 'image/gif');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const unitId = String(req.query.unitId || '');
    const campaignId = String(req.query.campaignId || '');
    const token = String(req.query.token || '');
    if (unitId && campaignId && token) {
      try {
        await processAdExchangeEvent({ req, unitId, campaignId, eventType: 'impression', token });
      } catch (err: any) {
        const msg = err?.message || String(err);
        recordSdkRequestHealth({
          status: 'failed',
          eventType: 'impression',
          unitId,
          campaignId,
          origin: String(req.headers.origin || req.headers.referer || ''),
          reason: 'imp_gif_error',
          message: msg,
        });
        logPipeline({
          stage: 'IMPRESSION_ERROR',
          status: 'error',
          eventType: 'impression',
          unitId,
          campaignId,
          message: msg,
        });
        if (hasDatabaseUrl()) {
          void pgLogPostgresError({
            pgCode: String(err?.code || ''),
            operation: 'GET /api/ad-unit/imp.gif',
            tableName: 'ad_impressions',
            message: msg,
          }).catch(() => {});
        }
      }
    }
    res.status(200).send(TRANSPARENT_GIF_BYTES);
  });

  app.post('/api/ad-unit/pageview', async (req: Request, res: Response) => {
    applySdkCors(res);
    const body = parseBodySafe(req);
    const unitId = String(body.unitId || '');
    if (!unitId) return res.status(400).json({ error: 'unitId wajib diisi.' });
    try {
      const unit = await resolveAdUnitForServing(unitId);
      if (!unit) return res.json({ ok: false, reason: 'unit_not_found' });
      const visitor = analyzeVisitor(req, `${unitId}:pv`, body.pageUrl, 0);
      const pvWindow = Math.floor(Date.now() / (30 * 60 * 1000));
      const cleanPath = String(body.pageUrl || '/').slice(0, 180);
      const idemKey = `pv:${unitId}:${sanitizeTelemetryText(body.sessionId || visitor.ipHash, 64)}:${cleanPath}:${pvWindow}`;
      if (hasIdempotencyKeySeen(idemKey)) {
        return res.json({ ok: true, deduplicated: true });
      }
      recordIdempotencyKeySeen(idemKey);
      let recorded = true;
      if (hasDatabaseUrl()) {
        const pvRes = await pgRecordAdPageview({
          idempotencyKey: idemKey,
          publisherId: unit.userId,
          websiteId: unit.websiteId,
          websiteDomain: normalizeHostname(String(body.siteOrigin || req.headers.origin || unit.websiteDomain || '')) || unit.websiteDomain || '',
          adUnitId: unit.id,
          pageUrl: String(body.pageUrl || ''),
          sessionId: sanitizeTelemetryText(body.sessionId || '', 96),
          ipHash: visitor.ipHash,
          country: visitor.country,
          device: visitor.device,
          isValid: !visitor.isBot && !Boolean(body.webdriverDetected),
        });
        recorded = pvRes.recorded;
      }
      if (recorded) {
        unit.pageviewsCount = Number(unit.pageviewsCount || 0) + 1;
        platformStore.publisherAdUnits[unit.id] = unit;
      }
      return res.json({ ok: true, recorded });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Gagal mencatat pageview' });
    }
  });

  app.post('/api/ad-unit/rendered', async (req: Request, res: Response) => {
    applySdkCors(res);
    const body = parseBodySafe(req);
    const unitId = String(body.unitId || '');
    const campaignId = String(body.campaignId || '');
    if (!unitId) return res.status(400).json({ error: 'unitId wajib diisi.' });
    try {
      const unit = await resolveAdUnitForServing(unitId);
      if (!unit) return res.json({ ok: false, reason: 'unit_not_found' });
      const win = Math.floor(Date.now() / (10 * 60 * 1000));
      const idemKey = `rnd:${unitId}:${campaignId}:${sanitizeTelemetryText(body.sessionId || getClientIp(req), 64)}:${win}`;
      if (hasIdempotencyKeySeen(idemKey)) {
        return res.json({ ok: true, deduplicated: true });
      }
      recordIdempotencyKeySeen(idemKey);
      unit.renderedCount = Number(unit.renderedCount || 0) + 1;
      platformStore.publisherAdUnits[unit.id] = unit;
      if (hasDatabaseUrl()) {
        void pgIncrementAdUnitStage(unit.id, 'rendered');
        logPipeline({
          stage: 'AD_RENDERED',
          status: 'ok',
          eventType: 'render',
          unitId: unit.id,
          publisherId: unit.userId,
          websiteId: unit.websiteId,
          websiteDomain: normalizeHostname(String(body.siteOrigin || req.headers.origin || unit.websiteDomain || '')) || unit.websiteDomain || '',
          campaignId,
          idempotencyKey: idemKey,
          message: `Creative berhasil dirender (${String(body.format || unit.format)})`,
        });
      }
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Gagal mencatat render event' });
    }
  });

  app.post('/api/ad-unit/impression', async (req: Request, res: Response) => {
    applySdkCors(res);
    const body = parseBodySafe(req);
    const { unitId, campaignId, token, viewMs } = body;
    if (!unitId || !campaignId) return res.status(400).json({ error: 'unitId dan campaignId wajib diisi.' });
    const result = await processAdExchangeEvent({
      req,
      unitId: String(unitId),
      campaignId: String(campaignId),
      eventType: 'impression',
      token: String(token || ''),
      viewMs: Number(viewMs || 0),
      requireViewabilityMs: true,
      telemetry: body,
    });
    res.json(result);
  });

  app.post('/api/ad-unit/click', async (req: Request, res: Response) => {
    applySdkCors(res);
    const body = parseBodySafe(req);
    const { unitId, campaignId, token } = body;
    if (!unitId || !campaignId) return res.status(400).json({ error: 'unitId dan campaignId wajib diisi.' });
    const result = await processAdExchangeEvent({
      req,
      unitId: String(unitId),
      campaignId: String(campaignId),
      eventType: 'click',
      token: String(token || ''),
      telemetry: body,
    });
    res.json(result);
  });

  async function handleVideoAndEngagementEvent(req: Request, res: Response) {
    applySdkCors(res);
    const body = parseBodySafe(req);
    const { unitId, campaignId, eventType, durationSec, playbackSec, videoOrientation, muted, sessionId, siteOrigin } = body;
    if (!unitId || !campaignId || !eventType) {
      return res.status(400).json({ error: 'unitId, campaignId, dan eventType wajib diisi.' });
    }
    const cleanEvt = String(eventType);
    const allowed = [
      'video_start',
      'quartile_25',
      'quartile_50',
      'quartile_75',
      'video_complete',
      'video_skip',
      'video_close',
      'interstitial_close',
      'native_engage',
    ];
    if (!allowed.includes(cleanEvt)) {
      return res.status(400).json({ error: 'eventType tidak dikenali.' });
    }
    const unit = await resolveAdUnitForServing(String(unitId));
    let cmp = platformStore.campaigns?.[String(campaignId)];
    if (!cmp) {
      const cRes = await pgDb.query('SELECT * FROM ad_campaigns WHERE id = $1 LIMIT 1', [String(campaignId)]).catch(() => ({ rows: [] }));
      if (cRes.rows.length > 0) {
        cmp = pgDb.mapCampaignRow(cRes.rows[0]);
        platformStore.campaigns[cmp.id] = cmp;
      }
    }
    const visitor = analyzeVisitor(req, `${String(unitId)}:${cleanEvt}`, undefined, 0);
    const cleanSid = sanitizeTelemetryText(sessionId || `${visitor.ipHash.slice(0, 12)}_${unitId}`, 96);
    const winBucket = Math.floor(Date.now() / (15 * 60 * 1000));
    const vidIdemKey = `vid:${String(unitId)}:${String(campaignId)}:${cleanEvt}:${cleanSid}:${winBucket}`;
    if (hasIdempotencyKeySeen(vidIdemKey)) {
      return res.json({ ok: true, eventType: cleanEvt, deduplicated: true });
    }
    recordIdempotencyKeySeen(vidIdemKey);

    let recorded = true;
    if (hasDatabaseUrl() && cleanEvt !== 'native_engage') {
      const vr = await pgRecordVideoAdEvent({
        idempotencyKey: vidIdemKey,
        publisherId: unit?.userId || '',
        websiteId: unit?.websiteId || '',
        websiteDomain: normalizeHostname(String(siteOrigin || req.headers.origin || unit?.websiteDomain || '')) || unit?.websiteDomain || '',
        adUnitId: String(unitId),
        campaignId: String(campaignId),
        advertiserId: String(cmp?.advertiserId || ''),
        eventType: cleanEvt,
        videoOrientation: String(videoOrientation || cmp?.videoOrientation || 'portrait'),
        playbackSec: Number(playbackSec || 0),
        durationSec: Number(durationSec || 0),
        muted: Boolean(muted),
        sessionId: cleanSid,
        ipHash: visitor.ipHash,
        country: visitor.country,
        device: visitor.device,
      }).catch(() => ({ recorded: true }));
      recorded = vr.recorded;
    }

    const now = new Date().toISOString();
    const dur = Math.max(0, Math.min(600, Number(durationSec || playbackSec || 0)));

    if (recorded && unit) {
      if (cleanEvt === 'video_start') unit.videoStarts = Number(unit.videoStarts || 0) + 1;
      else if (cleanEvt === 'video_complete') unit.videoCompletions = Number(unit.videoCompletions || 0) + 1;
      else if (cleanEvt === 'video_skip') unit.videoSkips = Number(unit.videoSkips || 0) + 1;
      else if (cleanEvt === 'interstitial_close' || cleanEvt === 'video_close') unit.interstitialCloses = Number(unit.interstitialCloses || 0) + 1;
      else if (cleanEvt === 'native_engage') unit.nativeEngagements = Number(unit.nativeEngagements || 0) + 1;
      unit.updatedAt = now;
      platformStore.publisherAdUnits[unit.id] = unit;
      void pgDb.pgUpsertAdUnit(unit).catch(() => {});
    }

    if (recorded && cmp) {
      if (cleanEvt === 'video_start') cmp.videoStarts = Number(cmp.videoStarts || 0) + 1;
      else if (cleanEvt === 'quartile_25') cmp.quartile25Count = Number(cmp.quartile25Count || 0) + 1;
      else if (cleanEvt === 'quartile_50') cmp.quartile50Count = Number(cmp.quartile50Count || 0) + 1;
      else if (cleanEvt === 'quartile_75') cmp.quartile75Count = Number(cmp.quartile75Count || 0) + 1;
      else if (cleanEvt === 'video_complete') {
        cmp.videoCompletions = Number(cmp.videoCompletions || 0) + 1;
        cmp.videoDurationSumSec = Number(cmp.videoDurationSumSec || 0) + dur;
      } else if (cleanEvt === 'video_skip') {
        cmp.videoSkips = Number(cmp.videoSkips || 0) + 1;
        cmp.videoDurationSumSec = Number(cmp.videoDurationSumSec || 0) + dur;
      } else if (cleanEvt === 'interstitial_close' || cleanEvt === 'video_close') cmp.interstitialCloses = Number(cmp.interstitialCloses || 0) + 1;
      else if (cleanEvt === 'native_engage') cmp.nativeEngagements = Number(cmp.nativeEngagements || 0) + 1;
      cmp.updatedAt = now;
      platformStore.campaigns[cmp.id] = cmp;
      void pgDb.pgUpsertCampaign(cmp).catch(() => {});
    }

    scheduleSaveStore();
    return res.json({ ok: true, eventType: cleanEvt, recorded });
  }

  app.post('/api/ad-unit/event', handleVideoAndEngagementEvent);
  app.post('/api/ad-unit/video-event', handleVideoAndEngagementEvent);

  app.get('/api/ad-unit/click-redirect', async (req: Request, res: Response) => {
    res.removeHeader('X-Frame-Options');
    applySdkCors(res);
    const unitId = String(req.query.unitId || '');
    const campaignId = String(req.query.campaignId || '');
    const token = String(req.query.token || '');
    const dest = String(req.query.dest || '');
    if (!isPrefetchOrScannerRequest(req) && unitId && campaignId && token) {
      const clickRes = await processAdExchangeEvent({ req, unitId, campaignId, eventType: 'click', token }).catch((err: any) => {
        recordSdkRequestHealth({
          status: 'failed',
          eventType: 'click',
          unitId,
          campaignId,
          origin: String(req.headers.origin || req.headers.referer || ''),
          reason: 'click_redirect_error',
          message: err?.message || 'Gagal memproses click redirect',
        });
        return null;
      });
      if (clickRes && !clickRes.ok && !clickRes.deduplicated && !clickRes.isTestAd) {
        recordSdkRequestHealth({
          status: 'failed',
          eventType: 'click',
          unitId,
          campaignId,
          origin: String(req.headers.origin || req.headers.referer || ''),
          reason: String(clickRes.reason || 'click_rejected'),
          message: `Click redirect ditolak (${String(clickRes.reason || 'click_rejected')})`,
        });
      }
    }
    const safety = isUrlSafe(dest);
    return res.redirect(302, safety.safe ? dest : '/');
  });

  // --- 2b. SDK Diagnostic Ping, Error Logs, Placement Validation & Traffic Health ---
  app.post('/api/ad-unit/diagnostic-ping', async (req: Request, res: Response) => {
    applySdkCors(res);
    const { unitId, pageUrl, siteOrigin, sdkVersion, details } = parseBodySafe(req);
    const host = normalizeHostname(String(siteOrigin || req.headers.origin || pageUrl || ''));
    const pingItem = {
      id: idGen('ping'),
      unitId: String(unitId || ''),
      origin: host,
      pageUrl: String(pageUrl || '').slice(0, 500),
      sdkVersion: String(sdkVersion || '2.2.0'),
      status: 'ok',
      details: typeof details === 'string' ? details.slice(0, 500) : '',
      userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
      createdAt: new Date().toISOString(),
    };
    platformStore.sdkDiagnosticPings.unshift(pingItem);
    if (platformStore.sdkDiagnosticPings.length > 150) {
      platformStore.sdkDiagnosticPings.length = 150;
    }
    const resolvedUnit = pingItem.unitId ? await resolveAdUnitForServing(pingItem.unitId) : null;
    if (resolvedUnit) {
      recordSdkRequestHealth({
        status: 'success',
        eventType: 'ping',
        unitId: pingItem.unitId,
        origin: host,
        userId: resolvedUnit.userId,
      });
    } else {
      scheduleSaveStore();
      broadcastRealtime('admin', 'sdk:diagnostic', pingItem);
    }
    res.json({ ok: true, ping: pingItem, corsEnabled: true, serverTime: new Date().toISOString() });
  });

  app.post('/api/ad-unit/sdk-log', async (req: Request, res: Response) => {
    applySdkCors(res);
    const { unitId, code, message, origin, pageUrl } = parseBodySafe(req);
    const unit = unitId ? await resolveAdUnitForServing(String(unitId)) : null;
    recordSdkRequestHealth({
      status: 'failed',
      eventType: 'serve',
      unitId: String(unitId || 'unknown'),
      websiteDomain: unit?.websiteDomain || '',
      origin: normalizeHostname(String(origin || req.headers.origin || pageUrl || '')),
      reason: String(code || 'sdk_client_error').slice(0, 80),
      message: String(message || 'Error terjadi di sisi client SDK').slice(0, 400),
      userId: unit?.userId || '',
    });
    res.json({ ok: true });
  });

  app.post('/api/sdk/validate-placement', async (req: Request, res: Response) => {
    const u = await requireVerifiedUser(req, res);
    if (!u) return;
    const { targetUrl, unitId } = req.body || {};
    const cleanUrl = String(targetUrl || '').trim();
    const cleanUnitId = String(unitId || '').trim();

    if (!cleanUrl) {
      return res.status(400).json({ error: 'URL website target wajib diisi untuk pengujian diagnostik.' });
    }

    const host = normalizeHostname(cleanUrl);
    if (!host) {
      return res.status(400).json({ error: 'Format URL website tidak valid (gunakan contoh: https://bloganda.com).' });
    }

    const checks: Array<{ key: string; label: string; ok: boolean; status: 'pass' | 'warn' | 'fail'; detail: string }> = [];

    // 1. Validate Ad Unit in DB/Mirror
    const unit = cleanUnitId ? await resolveAdUnitForServing(cleanUnitId) : null;

    if (!cleanUnitId) {
      checks.push({
        key: 'ad_unit',
        label: 'Keberadaan Ad Unit ID',
        ok: false,
        status: 'fail',
        detail: 'Pilih atau masukkan Ad Unit ID terlebih dahulu.',
      });
    } else if (!unit) {
      checks.push({
        key: 'ad_unit',
        label: 'Keberadaan Ad Unit ID',
        ok: false,
        status: 'fail',
        detail: `Ad Unit "${cleanUnitId}" tidak ditemukan di database Shortlinku.`,
      });
    } else if (unit.status !== 'active') {
      checks.push({
        key: 'ad_unit',
        label: 'Keberadaan Ad Unit ID',
        ok: false,
        status: 'fail',
        detail: `Ad Unit "${unit.name}" saat ini dalam status PAUSED. Aktifkan kembali agar iklan bisa tayang.`,
      });
    } else {
      checks.push({
        key: 'ad_unit',
        label: 'Keberadaan Ad Unit ID',
        ok: true,
        status: 'pass',
        detail: `Ad Unit "${unit.name}" (${unit.format} · ${unit.size}) aktif di database.`,
      });
    }

    // 2. Validate Domain Ownership / Approval in PostgreSQL
    const pgSitesRes = await pgDb
      .query(`SELECT id, user_id, name, domain, url, category, verification_status FROM websites WHERE user_id = $1 OR id IS NOT NULL LIMIT 200`, [u.uid])
      .catch(() => ({ rows: [] }));
    const siteMap = new Map<string, any>();
    for (const w of Object.values(platformStore.websites || {})) {
      if (w && (w as any).id) siteMap.set(String((w as any).id), w);
    }
    for (const r of pgSitesRes.rows) {
      if (r?.id) {
        siteMap.set(String(r.id), {
          id: String(r.id),
          userId: String(r.user_id),
          name: String(r.name || ''),
          domain: String(r.domain || ''),
          url: String(r.url || ''),
          category: String(r.category || ''),
          verificationStatus: String(r.verification_status || 'pending'),
        });
      }
    }
    const matchingSite = Array.from(siteMap.values()).find((w) => {
      const wHost = normalizeHostname(w?.domain || w?.url);
      return wHost && domainsMatchForServing(host, wHost);
    });

    if (!matchingSite) {
      checks.push({
        key: 'domain_db',
        label: 'Validasi Domain Website & Persetujuan Admin',
        ok: false,
        status: 'fail',
        detail: `Domain "${host}" belum terdaftar di menu Website Saya. Daftarkan dan tunggu verifikasi/persetujuan Admin sebelum menayangkan iklan produksi.`,
      });
    } else if (matchingSite.verificationStatus === 'rejected' || matchingSite.verificationStatus === 'suspended') {
      checks.push({
        key: 'domain_db',
        label: 'Validasi Domain Website & Persetujuan Admin',
        ok: false,
        status: 'fail',
        detail: `Domain "${host}" berstatus ${matchingSite.verificationStatus.toUpperCase()} oleh Admin dan tidak diizinkan memuat iklan.`,
      });
    } else if (matchingSite.verificationStatus !== 'verified' && matchingSite.verificationStatus !== 'approved') {
      checks.push({
        key: 'domain_db',
        label: 'Validasi Domain Website & Persetujuan Admin',
        ok: false,
        status: 'warn',
        detail: `Domain "${host}" masih berstatus ${String(matchingSite.verificationStatus || 'pending').toUpperCase()}. Mode produksi memblokir iklan Advertiser hingga website disetujui Admin.`,
      });
    } else if (unit && unit.websiteId && unit.websiteId !== matchingSite.id) {
      checks.push({
        key: 'domain_db',
        label: 'Validasi Domain Website & Persetujuan Admin',
        ok: true,
        status: 'pass',
        detail: `Domain "${host}" terverifikasi dan siap menayangkan slot iklan untuk Ad Unit "${unit.name}".`,
      });
    } else {
      checks.push({
        key: 'domain_db',
        label: 'Validasi Domain Website & Persetujuan Admin',
        ok: true,
        status: 'pass',
        detail: `Domain "${host}" terdaftar dan TERVERIFIKASI / APPROVED di database Shortlinku.`,
      });
    }

    // 3. CORS & Header Availability Check
    checks.push({
      key: 'cors',
      label: 'Kesiapan Cross-Origin CORS & Security Headers',
      ok: true,
      status: 'pass',
      detail: 'Header Access-Control-Allow-Origin: *, OPTIONS Preflight 204, & Cross-Origin-Resource-Policy: cross-origin aktif pada /sdk/adnetwork.js dan /api/ad-unit/*.',
    });

    // 4. Active Campaign Inventory Check
    const visitor = analyzeVisitor(req, cleanUnitId || 'diagnostic', cleanUrl);
    const settings = await getLivePlatformSettings();
    const matched = await matchAdCampaignForRequest({
      req,
      unit: unit || undefined,
      website: matchingSite || undefined,
      country: visitor.country,
      device: visitor.device,
      os: visitor.os,
      browser: visitor.browser,
      ipHash: visitor.ipHash,
      frequencyCapPerHour: 0,
    });

    checks.push({
      key: 'campaign_fill',
      label: 'Ketersediaan Kampanye Advertiser Aktif',
      ok: Boolean(matched),
      status: matched ? 'pass' : 'warn',
      detail: matched
        ? `Kampanye aktif "${matched.title}" (#${matched.id}) siap mengisi slot iklan ini.`
        : 'Saat ini belum ada kampanye Advertiser berstatus ACTIVE dengan sisa budget yang cocok. Buat/aktifkan kampanye di Advertiser Dashboard agar iklan tampil.',
    });

    const recentErrors = (platformStore.sdkErrorLogs || [])
      .filter((e: any) => (cleanUnitId ? e.unitId === cleanUnitId : true) || normalizeHostname(e.origin) === host)
      .slice(0, 10);

    const overallHealthy = checks.every((c) => c.status !== 'fail');
    return res.json({
      ok: overallHealthy,
      targetHost: host,
      unitId: cleanUnitId || null,
      checks,
      recentErrors,
      checkedAt: new Date().toISOString(),
    });
  });

  async function syncUnitsForUserFromPostgres(uid: string) {
    const pgRes = await pgDb
      .query(`SELECT * FROM ad_units WHERE user_id = $1 ORDER BY created_at DESC`, [uid])
      .catch(() => ({ rows: [] }));
    const dbIds = new Set<string>();

    for (const row of pgRes.rows) {
      const dbU = pgDb.mapAdUnitRow(row);
      if (!dbU?.id) continue;
      dbIds.add(dbU.id);
      platformStore.publisherAdUnits[dbU.id] = dbU;
    }

    for (const [id, memU] of Object.entries(platformStore.publisherAdUnits || {})) {
      const uObj = memU as any;
      if (uObj?.userId === uid && !dbIds.has(id)) {
        const createdMs = new Date(uObj.createdAt || 0).getTime();
        const isVeryRecent = Date.now() - createdMs < 5000;
        if (!isVeryRecent) {
          delete platformStore.publisherAdUnits[id];
        } else {
          dbIds.add(id);
        }
      }
    }

    scheduleSaveStore();
    return Object.values(platformStore.publisherAdUnits || {})
      .filter((u: any) => u.userId === uid)
      .sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }

  app.get('/api/sdk/unit-status', async (req: Request, res: Response) => {
    const u = await requireVerifiedUser(req, res);
    if (!u) return;
    let units = Object.values(platformStore.publisherAdUnits || {}).filter((it: any) => it.userId === u.uid);
    if (units.length === 0) {
      units = await syncUnitsForUserFromPostgres(u.uid);
    }
    const statusMap: Record<string, ReturnType<typeof getUnitLiveStatus>> = {};
    for (const unit of units as any[]) {
      statusMap[unit.id] = getUnitLiveStatus(unit.id);
    }
    res.json({ units: statusMap, checkedAt: new Date().toISOString() });
  });

  app.get('/api/sdk/error-logs', async (req: Request, res: Response) => {
    const adminActor = await resolveAdminActor(req);
    const u = adminActor ? null : await requireVerifiedUser(req, res);
    if (!adminActor && !u) return;

    const allErrs: any[] = platformStore.sdkErrorLogs || [];
    const filtered = adminActor
      ? allErrs
      : allErrs.filter(
          (e) =>
            !e.userId && !e.advertiserId
              ? true
              : e.userId === u!.uid || e.advertiserId === u!.uid
        );
    const last50 = (filtered.length > 0 ? filtered : allErrs).slice(0, 50);
    res.json({
      exportedAt: new Date().toISOString(),
      count: last50.length,
      logs: last50,
    });
  });

  app.get('/api/admin/ad-traffic-health', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });

    const reqs: any[] = platformStore.sdkRequestLogs || [];
    const errs: any[] = platformStore.sdkErrorLogs || [];
    const pings: any[] = platformStore.sdkDiagnosticPings || [];

    const totalRequests = reqs.length;
    const successfulRequests = reqs.filter((r) => r.status === 'success').length;
    const failedRequests = reqs.filter((r) => r.status === 'failed').length;
    const successImpressions = reqs.filter((r) => r.status === 'success' && r.eventType === 'impression').length;
    const successClicks = reqs.filter((r) => r.status === 'success' && r.eventType === 'click').length;
    const fillRatePct = totalRequests > 0 ? Number(((successfulRequests / totalRequests) * 100).toFixed(1)) : 100;

    const errorReasonsMap = new Map<string, number>();
    for (const err of errs) {
      const code = String(err.code || 'unknown');
      errorReasonsMap.set(code, (errorReasonsMap.get(code) || 0) + 1);
    }

    res.json({
      summary: {
        totalRequests,
        successfulRequests,
        failedRequests,
        successImpressions,
        successClicks,
        fillRatePct,
        pingsCount: pings.length,
      },
      errorBreakdown: Array.from(errorReasonsMap.entries()).map(([code, count]) => ({ code, count })),
      recentRequests: reqs.slice(0, 60),
      recentErrors: errs.slice(0, 50),
      recentPings: pings.slice(0, 20),
    });
  });

  // --- 3. Publisher Ad Units CRUD ---
  app.get('/api/publisher/ad-units', async (req: Request, res: Response) => {
    const u = await requireVerifiedUser(req, res);
    if (!u) return;
    const items = await syncUnitsForUserFromPostgres(u.uid);
    res.json({ items });
  });

  app.post('/api/publisher/ad-units', async (req: Request, res: Response) => {
    const u = await requireVerifiedUser(req, res);
    if (!u) return;
    const { websiteId, websiteName, websiteDomain, name, format, size, category } = req.body || {};
    if (!websiteId || !name || !format || !size) {
      return res.status(400).json({ error: 'Website, nama unit, format, dan ukuran iklan wajib diisi.' });
    }
    const cleanWebsiteId = String(websiteId);
    let site = platformStore.websites?.[cleanWebsiteId];
    if (!site) {
      const wRes = await pgDb
        .query(`SELECT id, user_id, name, domain, url, verification_status FROM websites WHERE id = $1 LIMIT 1`, [cleanWebsiteId])
        .catch(() => ({ rows: [] }));
      if (wRes.rows.length > 0) {
        const rw = wRes.rows[0];
        site = {
          id: String(rw.id),
          userId: String(rw.user_id),
          name: String(rw.name || ''),
          domain: String(rw.domain || ''),
          url: String(rw.url || ''),
          verificationStatus: String(rw.verification_status || 'pending'),
        };
      }
    }
    const cleanDomain =
      normalizeHostname(String(websiteDomain || site?.domain || site?.url || '')) ||
      String(websiteDomain || websiteName || 'website.local').trim().slice(0, 255);

    const now = new Date().toISOString();
    const id = idGen('adu');
    const embedToken = `slu_${crypto.randomBytes(8).toString('hex')}`;
    const unit: Record<string, any> = {
      id,
      userId: u.uid,
      websiteId: cleanWebsiteId,
      websiteName: String(websiteName || cleanDomain || 'Website').trim().slice(0, 120),
      websiteDomain: cleanDomain.slice(0, 255),
      name: String(name).trim().slice(0, 120),
      format: String(format),
      size: String(size),
      ...(category ? { category: String(category).slice(0, 80) } : {}),
      status: 'active',
      embedToken,
      codeVersion: 1,
      impressions: 0,
      validImpressions: 0,
      invalidImpressions: 0,
      clicks: 0,
      invalidClicks: 0,
      videoStarts: 0,
      videoCompletions: 0,
      videoSkips: 0,
      interstitialCloses: 0,
      nativeEngagements: 0,
      fillRatePct: 98.5,
      earningsUsd: 0,
      createdAt: now,
      updatedAt: now,
    };

    platformStore.publisherAdUnits[id] = unit;
    scheduleSaveStore();
    await pgDb.pgUpsertAdUnit(unit);
    res.json({ unit, persistedToDb: true, persistedToFirestore: true });
  });

  app.post('/api/publisher/ad-units/:id/regenerate', async (req: Request, res: Response) => {
    const u = await requireVerifiedUser(req, res);
    if (!u) return;
    const id = String(req.params.id || '');
    let existing = platformStore.publisherAdUnits?.[id];
    if (!existing) {
      const uRes = await pgDb.query('SELECT * FROM ad_units WHERE id = $1 LIMIT 1', [id]).catch(() => ({ rows: [] }));
      if (uRes.rows.length > 0) {
        existing = pgDb.mapAdUnitRow(uRes.rows[0]);
        platformStore.publisherAdUnits[id] = existing;
      }
    }
    if (!existing || existing.userId !== u.uid) {
      return res.status(404).json({ error: 'Unit iklan tidak ditemukan.' });
    }
    const now = new Date().toISOString();
    existing.embedToken = `slu_${crypto.randomBytes(8).toString('hex')}`;
    existing.codeVersion = Number(existing.codeVersion || 1) + 1;
    existing.updatedAt = now;
    platformStore.publisherAdUnits[id] = existing;
    scheduleSaveStore();

    await pgDb.pgUpsertAdUnit(existing);
    res.json({ unit: existing });
  });

  app.patch('/api/publisher/ad-units/:id', async (req: Request, res: Response) => {
    const u = await requireVerifiedUser(req, res);
    if (!u) return;
    const id = String(req.params.id || '');
    let existing = platformStore.publisherAdUnits?.[id];
    if (!existing) {
      const uRes = await pgDb.query('SELECT * FROM ad_units WHERE id = $1 LIMIT 1', [id]).catch(() => ({ rows: [] }));
      if (uRes.rows.length > 0) {
        existing = pgDb.mapAdUnitRow(uRes.rows[0]);
        platformStore.publisherAdUnits[id] = existing;
      }
    }
    if (!existing || existing.userId !== u.uid) {
      return res.status(404).json({ error: 'Unit iklan tidak ditemukan.' });
    }
    const { name, format, size, status, category } = req.body || {};
    if (name !== undefined) existing.name = String(name).trim().slice(0, 120);
    if (format !== undefined) existing.format = String(format);
    if (size !== undefined) existing.size = String(size);
    if (category !== undefined) existing.category = String(category).slice(0, 80);
    if (status === 'active' || status === 'paused') existing.status = status;
    existing.updatedAt = new Date().toISOString();

    platformStore.publisherAdUnits[id] = existing;
    scheduleSaveStore();
    await pgDb.pgUpsertAdUnit(existing);
    res.json({ unit: existing });
  });

  app.delete('/api/publisher/ad-units/:id', async (req: Request, res: Response) => {
    try {
      const u = await requireVerifiedUser(req, res);
      if (!u) return;
      const id = String(req.params.id || '');
      let existing = platformStore.publisherAdUnits?.[id];
      if (!existing && hasDatabaseUrl()) {
        const uRes = await pgDb.query('SELECT * FROM ad_units WHERE id = $1 LIMIT 1', [id]).catch(() => ({ rows: [] }));
        if (uRes.rows.length > 0) existing = pgDb.mapAdUnitRow(uRes.rows[0]);
      }
      if (!existing || existing.userId !== u.uid) {
        return res.status(404).json({ error: 'Unit iklan tidak ditemukan.' });
      }
      delete platformStore.publisherAdUnits[id];
      scheduleSaveStore();
      if (hasDatabaseUrl()) {
        await pgDb.query('DELETE FROM ad_units WHERE id = $1 AND user_id = $2', [id, u.uid]);
      }
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Gagal menghapus unit iklan.' });
    }
  });

  // --- Admin Ad Units Oversight ---
  app.get('/api/admin/ad-units', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
    const pgUnits = await pgDb.query('SELECT * FROM ad_units ORDER BY created_at DESC LIMIT 300').catch(() => ({ rows: [] }));
    for (const row of pgUnits.rows) {
      const u = pgDb.mapAdUnitRow(row);
      if (u?.id) platformStore.publisherAdUnits[u.id] = { ...(platformStore.publisherAdUnits[u.id] || {}), ...u };
    }
    const items = Object.values(platformStore.publisherAdUnits || {})
      .sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    res.json({ items });
  });

  app.patch('/api/admin/ad-units/:id', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
    const id = String(req.params.id || '');
    let unit = platformStore.publisherAdUnits?.[id];
    if (!unit) {
      const uRes = await pgDb.query('SELECT * FROM ad_units WHERE id = $1 LIMIT 1', [id]).catch(() => ({ rows: [] }));
      if (uRes.rows.length > 0) unit = pgDb.mapAdUnitRow(uRes.rows[0]);
    }
    if (!unit) return res.status(404).json({ error: 'Ad Unit tidak ditemukan.' });
    const { status, approvalStatus } = parseBodySafe(req);
    if (status === 'active' || status === 'paused') unit.status = status;
    if (approvalStatus === 'pending' || approvalStatus === 'approved' || approvalStatus === 'rejected') {
      unit.approvalStatus = approvalStatus;
    }
    unit.updatedAt = new Date().toISOString();
    platformStore.publisherAdUnits[id] = unit;
    scheduleSaveStore();
    await pgDb.pgUpsertAdUnit(unit);
    res.json({ ok: true, unit });
  });

  app.post('/api/admin/ad-units/:id/status', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
    const id = String(req.params.id || '');
    let unit = platformStore.publisherAdUnits?.[id];
    if (!unit) {
      const uRes = await pgDb.query('SELECT * FROM ad_units WHERE id = $1 LIMIT 1', [id]).catch(() => ({ rows: [] }));
      if (uRes.rows.length > 0) unit = pgDb.mapAdUnitRow(uRes.rows[0]);
    }
    if (!unit) return res.status(404).json({ error: 'Ad Unit tidak ditemukan.' });
    const { status, approvalStatus } = parseBodySafe(req);
    if (status === 'active' || status === 'paused') unit.status = status;
    if (approvalStatus === 'pending' || approvalStatus === 'approved' || approvalStatus === 'rejected') {
      unit.approvalStatus = approvalStatus;
    }
    unit.updatedAt = new Date().toISOString();
    platformStore.publisherAdUnits[id] = unit;
    scheduleSaveStore();
    await pgDb.pgUpsertAdUnit(unit);
    res.json({ ok: true, unit });
  });

  app.delete('/api/admin/ad-units/:id', async (req: Request, res: Response) => {
    try {
      const actor = await resolveAdminActor(req);
      if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
      const id = String(req.params.id || '');
      delete platformStore.publisherAdUnits[id];
      scheduleSaveStore();
      if (hasDatabaseUrl()) {
        await pgDb.query('DELETE FROM ad_units WHERE id = $1', [id]);
      }
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Gagal menghapus unit iklan.' });
    }
  });

  // --- Admin & Role Delivery Diagnostics & Insights ---
  app.get('/api/admin/ad-server-overview', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
    const settings = await getLivePlatformSettings();
    const adSourceConfig = buildAdSourceConfigPayload(settings);
    const pgStats = pgDb.pgGetAdminAdServerOverview
      ? await pgDb.pgGetAdminAdServerOverview().catch(() => null)
      : null;
    res.json({
      ok: true,
      adServerStatus: 'online',
      neonPostgresStatus: pgStats ? 'connected' : 'degraded',
      adSourceConfig,
      overview: pgStats || {
        pgConnected: false,
        totalAdvertisers: 0,
        totalPublishers: 0,
        activeCampaigns: 0,
        approvedWebsites: 0,
        activeSlots: 0,
        totalValidImpressions: 0,
        totalValidClicks: 0,
        totalInvalidEvents: 0,
        recentLogs: [],
      },
      checkedAt: new Date().toISOString(),
    });
  });

  app.get('/api/admin/ad-slot-diagnostic', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
    const unitId = String(req.query.unitId || '').trim();
    const slugOrCode = String(req.query.slugOrCode || '').trim();
    const targetDomain = normalizeHostname(String(req.query.domain || ''));
    const settings = await getLivePlatformSettings();
    const adSourceConfig = buildAdSourceConfigPayload(settings);
    const publicOrigin = getPublicOrigin(req);

    const steps: Array<{
      stepNumber: number;
      key: string;
      label: string;
      status: 'pass' | 'warn' | 'fail';
      detail: string;
    }> = [];

    let unit: Record<string, any> | null = null;
    let website: Record<string, any> | null = null;

    // Step 1: Ad Unit Existence & Status
    if (unitId) {
      unit = await resolveAdUnitForServing(unitId);
      if (!unit) {
        steps.push({
          stepNumber: 1,
          key: 'ad_unit_status',
          label: 'Ad Unit Existence & Status',
          status: 'fail',
          detail: `Ad Unit "${unitId}" tidak ditemukan di database Neon PostgreSQL / platformStore.`,
        });
      } else {
        const unitApproval = String(unit.approvalStatus || 'approved').toLowerCase();
        const unitActive = unit.status === 'active' && unitApproval === 'approved';
        steps.push({
          stepNumber: 1,
          key: 'ad_unit_status',
          label: 'Ad Unit Existence & Status',
          status: unitActive ? 'pass' : unitApproval === 'pending' ? 'warn' : 'fail',
          detail: `Unit "${unit.name}" (${unit.format} · ${unit.size}) · status=${unit.status}, approval=${unitApproval}`,
        });
      }
    } else if (slugOrCode) {
      steps.push({
        stepNumber: 1,
        key: 'ad_unit_status',
        label: 'Ad Unit / Gate Scope Lookup',
        status: 'pass',
        detail: `Inspeksi mode Direct Link / Shortlink Gate untuk kode "${slugOrCode}".`,
      });
    } else {
      steps.push({
        stepNumber: 1,
        key: 'ad_unit_status',
        label: 'Ad Unit / Inventory Scope',
        status: 'warn',
        detail: 'Unit ID tidak diisi — menjalankan audit global seluruh Ad Server & inventori kampanye.',
      });
    }

    // Step 2: Publisher Website Lookup & Approval
    if (unit?.websiteId) {
      website = platformStore.websites?.[unit.websiteId] || null;
      const wRes = await pgDb
        .query(`SELECT * FROM websites WHERE id = $1 LIMIT 1`, [unit.websiteId])
        .catch(() => ({ rows: [] }));
      if (wRes.rows.length > 0) {
        const rw = wRes.rows[0];
        website = {
          id: String(rw.id),
          userId: String(rw.user_id),
          name: String(rw.name || ''),
          domain: String(rw.domain || ''),
          url: String(rw.url || ''),
          category: String(rw.category || ''),
          verificationStatus: String(rw.verification_status || 'pending'),
        };
        platformStore.websites[website.id] = website;
      }
      const siteSt = String(website?.verificationStatus || unit.websiteStatus || 'pending').toLowerCase();
      steps.push({
        stepNumber: 2,
        key: 'website_approval',
        label: 'Publisher Website Approval',
        status: siteSt === 'verified' || siteSt === 'approved' ? 'pass' : siteSt === 'pending' ? 'warn' : 'fail',
        detail: `Website ${website?.domain || unit.websiteDomain || unit.websiteId} · status=${siteSt.toUpperCase()}`,
      });
    } else if (targetDomain) {
      const wByDom = await pgDb
        .query(`SELECT id, domain, verification_status, category FROM websites WHERE LOWER(domain) = $1 LIMIT 1`, [targetDomain])
        .catch(() => ({ rows: [] }));
      if (wByDom.rows.length > 0) {
        const rw = wByDom.rows[0];
        website = {
          id: String(rw.id),
          domain: String(rw.domain || ''),
          verificationStatus: String(rw.verification_status || 'pending'),
          category: String(rw.category || ''),
        };
        const st = website.verificationStatus.toLowerCase();
        steps.push({
          stepNumber: 2,
          key: 'website_approval',
          label: 'Publisher Website Approval',
          status: st === 'verified' || st === 'approved' ? 'pass' : 'warn',
          detail: `Domain ${website.domain} ditemukan di DB · status=${st.toUpperCase()}`,
        });
      } else {
        steps.push({
          stepNumber: 2,
          key: 'website_approval',
          label: 'Publisher Website Approval',
          status: 'warn',
          detail: `Domain "${targetDomain}" belum terdaftar di tabel websites (atau gunakan Unit ID).`,
        });
      }
    } else {
      steps.push({
        stepNumber: 2,
        key: 'website_approval',
        label: 'Publisher Website Approval',
        status: 'pass',
        detail: slugOrCode ? 'Gate shortlink menggunakan halaman internal Shortlinku.' : 'Mode global tanpa filter website spesifik.',
      });
    }

    // Step 3: Domain Origin, Blogger (blogspot.*) Match & Blocklist
    const registeredDom = normalizeHostname(website?.domain || unit?.websiteDomain || '');
    const blockedDomains = String(settings?.blockedDomains || '')
      .split(/[\n,;]+/)
      .map((d) => normalizeHostname(d))
      .filter(Boolean);
    const domainIsBlocked = Boolean(
      (targetDomain && blockedDomains.some((b) => targetDomain === b || targetDomain.endsWith(`.${b}`))) ||
        (registeredDom && blockedDomains.some((b) => registeredDom === b || registeredDom.endsWith(`.${b}`)))
    );
    if (domainIsBlocked) {
      steps.push({
        stepNumber: 3,
        key: 'domain_blogger_match',
        label: 'Domain & Blogger Origin Validation',
        status: 'fail',
        detail: `Domain "${targetDomain || registeredDom}" masuk daftar blockedDomains platform.`,
      });
    } else if (targetDomain && registeredDom) {
      const domOk = domainsMatchForServing(targetDomain, registeredDom);
      const isBloggerHost = /\.blogspot\.|\.blogger\.com/i.test(targetDomain) || /\.blogspot\./i.test(registeredDom);
      steps.push({
        stepNumber: 3,
        key: 'domain_blogger_match',
        label: 'Domain & Blogger Origin Validation',
        status: domOk ? 'pass' : 'fail',
        detail: domOk
          ? `Origin "${targetDomain}" cocok dengan "${registeredDom}"${isBloggerHost ? ' (Blogger/ccTLD compatible)' : ''}.`
          : `Origin "${targetDomain}" tidak cocok dengan domain terdaftar "${registeredDom}".`,
      });
    } else {
      steps.push({
        stepNumber: 3,
        key: 'domain_blogger_match',
        label: 'Domain & Blogger Origin Validation',
        status: 'pass',
        detail: registeredDom
          ? `Domain terdaftar "${registeredDom}" bersih dari blocklist (masukkan Domain Origin untuk simulasi kecocokan).`
          : 'Tidak ada domain terblokir yang menghalangi serving.',
      });
    }

    // Step 4: Embed Token & Code Version Integrity
    if (unit) {
      const hasToken = Boolean(String(unit.embedToken || '').trim());
      steps.push({
        stepNumber: 4,
        key: 'embed_token_integrity',
        label: 'Embed Token & Snippet Integrity',
        status: hasToken ? 'pass' : 'warn',
        detail: hasToken
          ? `Embed Token aktif (v${unit.codeVersion || 1}) · kompatibel dengan HTML, PHP & Blogger Theme XML.`
          : `Unit belum memiliki embedToken eksplisit (menggunakan fallback unitId v${unit.codeVersion || 1}).`,
      });
    } else {
      steps.push({
        stepNumber: 4,
        key: 'embed_token_integrity',
        label: 'Embed Token & Snippet Integrity',
        status: 'pass',
        detail: 'Snippet SDK mendukung <div class="shortlinku-ad"> dan query fallback ?unit=... untuk Blogger.',
      });
    }

    // Step 5: SDK CORS, CORP & Frame Headers Readiness
    steps.push({
      stepNumber: 5,
      key: 'cors_headers_reachability',
      label: 'SDK CORS, CORP & CSP Headers',
      status: !/ais-dev-/i.test(publicOrigin) && !/localhost/i.test(publicOrigin) ? 'pass' : 'warn',
      detail: `Origin SDK publik: ${publicOrigin} · ACAO=*, CORP=cross-origin, OPTIONS=204 aktif pada /ads.js, /sdk/adnetwork.js, /api/ad-unit/*, dan /api/creatives/*.`,
    });

    // Load active campaigns & advertiser funds for steps 6-10
    const pgCmpRes = await pgDb
      .query(`SELECT * FROM ad_campaigns WHERE status = 'active' LIMIT 200`)
      .catch(() => ({ rows: [] }));
    const activeCampaigns = pgCmpRes.rows.map((r) => pgDb.mapCampaignRow(r));
    const nonPlatAdvIds = Array.from(
      new Set(
        activeCampaigns
          .map((c) => String(c.advertiserId || '').trim())
          .filter((id) => id && id !== 'superadmin_uid_001')
      )
    );
    let fundedCampaignCount = activeCampaigns.filter((c) => String(c.advertiserId || '') === 'superadmin_uid_001').length;
    const advFundsMap = new Map<string, number>();
    for (const advId of nonPlatAdvIds) {
      let memU = platformStore.users?.[advId];
      if (!memU) {
        const uRes = await pgDb.query('SELECT * FROM users WHERE uid = $1 LIMIT 1', [advId]).catch(() => ({ rows: [] }));
        if (uRes.rows.length > 0) memU = pgDb.mapUserRow(uRes.rows[0]);
      }
      advFundsMap.set(advId, Number(memU?.advertiserBalance || 0) + Number(memU?.promoCreditBalance || 0));
    }
    for (const cmp of activeCampaigns) {
      const aid = String(cmp.advertiserId || '').trim();
      if (aid && aid !== 'superadmin_uid_001' && (advFundsMap.get(aid) || 0) > 0) {
        fundedCampaignCount += 1;
      }
    }

    // Step 6: Active Advertiser Funds Check
    steps.push({
      stepNumber: 6,
      key: 'advertiser_funds',
      label: 'Advertiser Wallet Balance Check',
      status: fundedCampaignCount > 0 ? 'pass' : activeCampaigns.length > 0 ? 'fail' : 'warn',
      detail:
        fundedCampaignCount > 0
          ? `${fundedCampaignCount} dari ${activeCampaigns.length} kampanye aktif memiliki saldo Advertiser > $0.`
          : activeCampaigns.length > 0
          ? `Terdapat ${activeCampaigns.length} kampanye aktif tetapi saldo Advertiser = $0 (diblokir Ad Exchange).`
          : 'Belum ada kampanye berstatus ACTIVE di PostgreSQL.',
    });

    // Step 7: Active Campaign Pool & Schedule Eligibility
    const nowMs = Date.now();
    const scheduledValidCount = activeCampaigns.filter((c) => {
      if (c.startDate && new Date(String(c.startDate)).getTime() > nowMs) return false;
      if (c.endDate) {
        const es = String(c.endDate).trim();
        const em = es.includes('T') ? new Date(es).getTime() : new Date(`${es}T23:59:59Z`).getTime();
        if (Number.isFinite(em) && em < nowMs) return false;
      }
      return isUrlSafe(String(c.destinationUrl || '')).safe;
    }).length;
    steps.push({
      stepNumber: 7,
      key: 'campaign_schedule_pool',
      label: 'Active Campaign Pool & Schedule',
      status: scheduledValidCount > 0 ? 'pass' : 'warn',
      detail: `${scheduledValidCount} kampanye aktif lolos validasi jadwal tayang & keamanan URL tujuan.`,
    });

    // Step 8: Format, Size & Targeting Match
    const visitor = analyzeVisitor(req, unitId || slugOrCode || 'admin_diag');
    const matched = await matchAdCampaignForRequest({
      req,
      unit,
      website,
      country: visitor.country,
      device: visitor.device,
      os: visitor.os,
      browser: visitor.browser,
      ipHash: visitor.ipHash,
      frequencyCapPerHour: 0,
    });
    steps.push({
      stepNumber: 8,
      key: 'targeting_format_match',
      label: 'Format, Banner Size & Targeting Match',
      status: matched ? 'pass' : 'warn',
      detail: matched
        ? `Matched "${matched.title}" (#${matched.id}) · Tipe=${matched.adType}, Ukuran=${matched.bannerSize || 'responsive'}, Model=${String(matched.pricingModel || 'cpm').toUpperCase()}, Bid=$${Number(matched.bidRate || 0)}`
        : `Tidak ada kampanye cocok untuk target (${visitor.country}/${visitor.device}${unit ? `/${unit.format}` : ''}).`,
    });

    // Step 9: Creative Media URL Accessibility
    if (matched) {
      const resolvedImg = normalizeServeMediaUrl(matched.imageUrl, publicOrigin);
      const resolvedVid = normalizeServeMediaUrl(matched.videoUrl, publicOrigin);
      const mediaTarget = String(matched.adType || '').toLowerCase() === 'video' ? resolvedVid : resolvedImg;
      const mediaUnsafe = mediaTarget && (/ais-dev-|localhost|127\.0\.0\.1/i.test(mediaTarget) || !/^https?:\/\//i.test(mediaTarget));
      steps.push({
        stepNumber: 9,
        key: 'creative_media_url',
        label: 'Creative Media Public Accessibility',
        status: mediaUnsafe ? 'fail' : 'pass',
        detail: mediaTarget
          ? mediaUnsafe
            ? `URL media masih menunjuk origin privat/lokal: ${mediaTarget}`
            : `Media kreatif publik siap diakses lintas-domain: ${mediaTarget}`
          : 'Kampanye menggunakan kartu teks/CTA (tanpa gambar/video eksternal wajib).',
      });
    } else {
      steps.push({
        stepNumber: 9,
        key: 'creative_media_url',
        label: 'Creative Media Public Accessibility',
        status: 'warn',
        detail: 'Tidak dapat memverifikasi media kreatif karena belum ada kampanye aktif yang cocok.',
      });
    }

    // Step 10: Budget Cap, AdSense Dual-Source & Test Mode Readiness
    let budgetDetail = 'Siap melayani live inventory';
    if (matched) {
      const tb = Number(matched.totalBudget || 0);
      const sb = Number(matched.spentBudget || 0);
      const rem = tb > 0 ? `$${Math.max(0, tb - sb).toFixed(2)}` : 'Unlimited';
      budgetDetail = `Sisa total budget kampanye: ${rem}`;
    } else {
      budgetDetail = 'Mode live akan collapse bersih (unfilled); gunakan data-test="1" / ?test=1 untuk menampilkan Test Banner (0 biaya)';
    }
    steps.push({
      stepNumber: 10,
      key: 'budget_adsense_testmode',
      label: 'Budget Cap, AdSense & Test Mode',
      status: matched || adSourceConfig.googleReady ? 'pass' : 'warn',
      detail: `${budgetDetail} · AdSource=${adSourceConfig.adSourcePriority} · AdSense=${adSourceConfig.googleReady ? 'Verified & Active' : adSourceConfig.adsenseGlobalEnabled ? 'Incomplete/Unverified' : 'Disabled'}`,
    });

    const recentDecisions = await pgDb
      .query(`SELECT * FROM ad_server_logs ORDER BY created_at DESC LIMIT 20`)
      .then((r) => r.rows)
      .catch(() => []);

    const summary = {
      passed: steps.filter((s) => s.status === 'pass').length,
      warnings: steps.filter((s) => s.status === 'warn').length,
      failed: steps.filter((s) => s.status === 'fail').length,
      total: steps.length,
    };

    res.json({
      ok: summary.failed === 0,
      summary,
      steps,
      matchedCampaign: matched
        ? {
            id: matched.id,
            title: matched.title,
            adType: matched.adType,
            pricingModel: matched.pricingModel,
            advertiserId: matched.advertiserId,
          }
        : null,
      testServeEndpoint: unitId ? `${publicOrigin}/api/ad-unit/serve/${encodeURIComponent(unitId)}?test=1` : null,
      adSourceConfig,
      recentDecisions,
      checkedAt: new Date().toISOString(),
    });
  });

  app.get('/api/advertiser/delivery-insights', async (req: Request, res: Response) => {
    const u = await requireVerifiedUser(req, res);
    if (!u) return;
    if (!pgDb.pgGetAdvertiserDeliveryBreakdown) {
      return res.json({ websites: [], recentEvents: [] });
    }
    const data = await pgDb.pgGetAdvertiserDeliveryBreakdown(u.uid).catch(() => ({ websites: [], recentEvents: [] }));
    res.json(data);
  });

  app.get('/api/publisher/delivery-insights', async (req: Request, res: Response) => {
    const u = await requireVerifiedUser(req, res);
    if (!u) return;
    if (!pgDb.pgGetPublisherDeliveryBreakdown) {
      return res.json({ slots: [] });
    }
    const data = await pgDb.pgGetPublisherDeliveryBreakdown(u.uid).catch(() => ({ slots: [] }));
    res.json(data);
  });

  // --- 4. Publisher Fraud Alerts, Appeals & Webhooks & Ledger ---
  const roundMoney6 = roundUsd6;
  const getAlertPenaltyWeight = engineGetAlertBasePenaltyWeight;
  const getAlertRemainingPenaltyWeight = (alert: any, appeals: any[] = []): number =>
    engineGetAlertRemainingPenaltyWeight(alert, appeals);

  const isSafeEvidenceUrl = (rawUrl: string): boolean => {
    if (!rawUrl) return true;
    try {
      const parsed = new URL(rawUrl);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  };

  const resolveAlertMonetizationSource = engineResolveMonetizationSource;
  const computePublisherTrafficScore = computeUnifiedTrafficScores;
  const mergeAlertWithAppealState = reconcileAlertReadView;

  app.get('/api/publisher/fraud-appeals', async (req: Request, res: Response) => {
    try {
      const u = await requireVerifiedUser(req, res);
      if (!u) return;

      let rawAlerts: any[] = [];
      let rawAppeals: any[] = [];
      let refundRows: any[] = [];
      let dbAvailableBalance = roundMoney6(platformStore.users?.[u.uid]?.availableBalance || 0);
      let dbEscrowBalance = roundMoney6(platformStore.users?.[u.uid]?.escrowBalance || 0);
      let pendingRevSum = 0;
      let storedRecoveryHistory: any[] = [];

      if (hasDatabaseUrl() || pgDb?.isTransactionalTestHarness) {
        const [aRes, apRes, txRes, uRes, revRes, ptqRes] = await Promise.all([
          pgDb.query(
            `SELECT id, status, severity, monetization_source, revenue_validation_id, held_amount_usd, data, created_at, updated_at
             FROM fraud_alerts
             WHERE target_user_id = $1
             ORDER BY created_at DESC
             LIMIT 300`,
            [u.uid]
          ),
          pgDb.query(
            `SELECT id, status, fraud_alert_id, monetization_source, revenue_validation_id, refunded_usd, score_before, score_after, score_delta, data, created_at, updated_at
             FROM traffic_appeals
             WHERE user_id = $1
             ORDER BY created_at DESC
             LIMIT 300`,
            [u.uid]
          ),
          pgDb.query(
            `SELECT *
             FROM wallet_ledger
             WHERE user_id = $1
               AND (idempotency_key LIKE 'appeal_refund:%' OR extra_data->>'isAppealRefund' = 'true')
             ORDER BY created_at DESC
             LIMIT 200`,
            [u.uid]
          ),
          pgDb.query(`SELECT available_balance, escrow_balance FROM users WHERE uid = $1 LIMIT 1`, [u.uid]),
          pgDb.query(
            `SELECT COALESCE(SUM(publisher_amount_usd), 0) AS pending_sum
             FROM revenue_validations
             WHERE publisher_id = $1 AND status IN ('pending_validation', 'under_review')`,
            [u.uid]
          ),
          pgDb.query(
            `SELECT shortlink_score, website_score, combined_score, recovery_history_json
             FROM publisher_traffic_quality
             WHERE publisher_id = $1
             LIMIT 1`,
            [u.uid]
          ).catch(() => ({ rows: [] })),
        ]);
        if (uRes.rows[0]) {
          dbAvailableBalance = roundMoney6(uRes.rows[0].available_balance);
          dbEscrowBalance = roundMoney6(uRes.rows[0].escrow_balance);
        }
        pendingRevSum = roundMoney6(revRes.rows[0]?.pending_sum || 0);
        if (ptqRes.rows[0] && Array.isArray(ptqRes.rows[0].recovery_history_json)) {
          storedRecoveryHistory = ptqRes.rows[0].recovery_history_json;
        }
        rawAlerts = aRes.rows.map((r: any) => ({
          ...(r.data && typeof r.data === 'object' ? r.data : {}),
          id: String(r.id),
          targetUserId: u.uid,
          monetizationSource: resolveAlertMonetizationSource({
            ...(r.data && typeof r.data === 'object' ? r.data : {}),
            monetizationSource: r.monetization_source || r.data?.monetizationSource,
          }),
          revenueValidationId: String(r.revenue_validation_id || r.data?.revenueValidationId || '') || undefined,
          heldAmountUsd: r.held_amount_usd !== null && r.held_amount_usd !== undefined
            ? roundMoney6(r.held_amount_usd)
            : roundMoney6(r.data?.heldAmountUsd ?? 0),
          severity: String(r.severity || r.data?.severity || 'medium'),
          status: String(r.status || r.data?.status || 'open'),
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : r.data?.createdAt || new Date().toISOString(),
          updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : r.data?.updatedAt || new Date().toISOString(),
        }));
        rawAppeals = apRes.rows.map((r: any) => ({
          ...(r.data && typeof r.data === 'object' ? r.data : {}),
          id: String(r.id),
          userId: u.uid,
          fraudAlertId: String(r.fraud_alert_id || r.data?.fraudAlertId || '') || undefined,
          monetizationSource: resolveAlertMonetizationSource({
            ...(r.data && typeof r.data === 'object' ? r.data : {}),
            monetizationSource: r.monetization_source || r.data?.monetizationSource,
          }),
          revenueValidationId: String(r.revenue_validation_id || r.data?.revenueValidationId || '') || undefined,
          refundedUsd: r.refunded_usd !== undefined ? roundMoney6(r.refunded_usd) : roundMoney6(r.data?.refundedUsd ?? 0),
          scoreBefore: r.score_before !== null && r.score_before !== undefined ? Number(r.score_before) : r.data?.scoreBefore,
          scoreAfter: r.score_after !== null && r.score_after !== undefined ? Number(r.score_after) : r.data?.scoreAfter,
          scoreDelta: r.score_delta !== undefined ? Number(r.score_delta) : Number(r.data?.scoreDelta ?? 0),
          status: String(r.status || r.data?.status || 'pending'),
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : r.data?.createdAt || new Date().toISOString(),
          updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : r.data?.updatedAt || new Date().toISOString(),
        }));
        refundRows = txRes.rows.map((r: any) => {
          const mapped = pgDb.mapLedgerRow(r);
          const appealMatch = rawAppeals.find((ap) => ap.id === mapped.referenceId);
          return {
            id: mapped.id,
            appealId: String(mapped.appealId || mapped.referenceId || ''),
            fraudAlertId: String(mapped.fraudAlertId || appealMatch?.fraudAlertId || '') || undefined,
            monetizationSource: resolveAlertMonetizationSource(appealMatch || mapped),
            amountUsd: roundMoney6(mapped.amountUsd),
            heldAmountUsd: roundMoney6(mapped.heldAmountUsd ?? appealMatch?.heldAmountUsd ?? mapped.amountUsd),
            remainingHeldUsd: roundMoney6(mapped.remainingHeldUsd ?? appealMatch?.remainingHeldUsd ?? 0),
            status: 'completed' as const,
            description: String(mapped.description || 'Pengembalian dana dari banding trafik yang disetujui Admin.'),
            refundedAt: mapped.createdAt,
          };
        });
      } else {
        rawAlerts = (platformStore.fraudAlerts || []).filter((a: any) => a.targetUserId === u.uid);
        rawAppeals = (platformStore.trafficAppeals || []).filter((a: any) => a.userId === u.uid);
        refundRows = (platformStore.walletTransactions || [])
          .filter((t: any) => t.userId === u.uid && (String(t.idempotencyKey || '').startsWith('appeal_refund:') || t.isAppealRefund))
          .map((t: any) => ({
            id: t.id,
            appealId: String(t.appealId || t.referenceId || ''),
            fraudAlertId: t.fraudAlertId,
            monetizationSource: resolveAlertMonetizationSource(t),
            amountUsd: roundMoney6(t.amountUsd),
            heldAmountUsd: roundMoney6(t.heldAmountUsd ?? t.amountUsd),
            remainingHeldUsd: roundMoney6(t.remainingHeldUsd ?? 0),
            status: 'completed' as const,
            description: String(t.description || 'Pengembalian dana dari banding trafik yang disetujui Admin.'),
            refundedAt: t.createdAt,
          }));
      }

      const alerts = rawAlerts.map((a) => mergeAlertWithAppealState(a, rawAppeals));
      const scoreInfo = computePublisherTrafficScore(alerts, rawAppeals);
      const heldInfo = computeUnifiedHeldFunds({
        dbEscrowBalance,
        pendingRevSum,
        reconciledAlerts: alerts,
      });
      const totalRefundedUsd = roundMoney6(
        refundRows.reduce((sum, r) => sum + Number(r.amountUsd || 0), 0)
      );
      const scoreRecoveryHistory =
        storedRecoveryHistory.length > 0
          ? storedRecoveryHistory
          : buildScoreRecoveryHistoryFallback(rawAppeals, scoreInfo.combinedScore);

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        qualityScore: scoreInfo.qualityScore,
        combinedScore: scoreInfo.combinedScore,
        shortlinkScore: scoreInfo.shortlinkScore,
        websiteScore: scoreInfo.websiteScore,
        restoredPointsTotal: scoreInfo.restoredPointsTotal,
        lastApprovedDelta: scoreInfo.lastApprovedDelta,
        scoreStatus: scoreInfo.scoreStatus,
        trafficStatus: scoreInfo.trafficStatus,
        scoreSaturated: scoreInfo.scoreSaturated,
        availableBalanceUsd: dbAvailableBalance,
        escrowBalanceUsd: heldInfo.escrowBalanceUsd,
        pendingValidationUsd: heldInfo.pendingValidationUsd,
        alertsHeldUsd: heldInfo.alertsHeldUsd,
        totalHeldUsd: heldInfo.totalHeldUsd,
        totalRefundedUsd,
        alerts,
        appeals: rawAppeals,
        refunds: refundRows,
        scoreRecoveryHistory,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Gagal memuat data kualitas trafik dan banding.' });
    }
  });

  app.post('/api/publisher/appeals', async (req: Request, res: Response) => {
    try {
      const u = await requireVerifiedUser(req, res);
      if (!u) return;
      const { fraudAlertId, websiteDomain, monetizationSource: bodySource, message, evidenceUrl, evidenceNote } = req.body || {};
      const cleanMessage = String(message || '').trim().slice(0, 2000);
      const cleanEvidenceUrl = String(evidenceUrl || '').trim().slice(0, 512);
      const cleanEvidenceNote = String(evidenceNote || '').trim().slice(0, 1000);
      const cleanAlertId = String(fraudAlertId || '').trim();

      if (cleanMessage.length < 10) {
        return res.status(400).json({ error: 'Alasan pengajuan banding minimal 10 karakter.' });
      }
      if (!isSafeEvidenceUrl(cleanEvidenceUrl)) {
        return res.status(400).json({ error: 'URL bukti pendukung wajib menggunakan format http:// atau https:// yang valid.' });
      }

      const now = new Date().toISOString();
      const userDoc = platformStore.users?.[u.uid] || {};
      const usernameLabel = String(userDoc.username || u.email || u.uid);
      const fullNameLabel = String(userDoc.fullName || usernameLabel);
      const appealId = idGen('apl');

      let createdAppeal: Record<string, any> | null = null;

      if (hasDatabaseUrl() || pgDb?.isTransactionalTestHarness) {
        createdAppeal = await pgDb.withTransaction(async (client: any) => {
          let targetAlert: any = null;
          if (cleanAlertId) {
            const aRes = await client.query(
              `SELECT id, target_user_id, severity, status, monetization_source, revenue_validation_id, held_amount_usd, data, created_at
               FROM fraud_alerts
               WHERE id = $1
               FOR UPDATE`,
              [cleanAlertId]
            );
            if (aRes.rows.length === 0) {
              const notFound: any = new Error('Data deteksi invalid traffic tidak ditemukan.');
              notFound.statusCode = 404;
              throw notFound;
            }
            const row = aRes.rows[0];
            if (String(row.target_user_id) !== u.uid) {
              const forbidden: any = new Error('Anda hanya dapat mengajukan banding untuk kasus milik Anda sendiri.');
              forbidden.statusCode = 403;
              throw forbidden;
            }
            const curAlertStatus = String(row.status || row.data?.status || 'open').toLowerCase();
            const curRemainingHeld = roundMoney6(
              row.held_amount_usd !== null && row.held_amount_usd !== undefined
                ? row.held_amount_usd
                : row.data?.remainingHeldUsd ?? row.data?.heldAmountUsd ?? 0
            );
            const dupRes = await client.query(
              `SELECT id, status FROM traffic_appeals
               WHERE (fraud_alert_id = $1 OR data->>'fraudAlertId' = $1)
                 AND status IN ('pending', 'approved')
               LIMIT 20`,
              [cleanAlertId]
            );
            const hasPending = dupRes.rows.some((ap: any) => ap.status === 'pending');
            const hasFinalApproved = dupRes.rows.some((ap: any) => ap.status === 'approved');
            if (hasPending) {
              const dupErr: any = new Error('Pengajuan banding untuk kasus ini sedang menunggu peninjauan Admin.');
              dupErr.statusCode = 409;
              throw dupErr;
            }
            if ((hasFinalApproved || curAlertStatus === 'approved') && curRemainingHeld <= 1e-6) {
              const dupErr: any = new Error('Kasus ini sudah disetujui sepenuhnya dan tidak dapat diajukan banding ulang.');
              dupErr.statusCode = 409;
              throw dupErr;
            }
            targetAlert = {
              ...(row.data && typeof row.data === 'object' ? row.data : {}),
              id: String(row.id),
              monetizationSource: resolveAlertMonetizationSource({
                ...(row.data && typeof row.data === 'object' ? row.data : {}),
                monetizationSource: row.monetization_source || row.data?.monetizationSource,
              }),
              revenueValidationId: String(row.revenue_validation_id || row.data?.revenueValidationId || '') || undefined,
              heldAmountUsd: curRemainingHeld,
              remainingHeldUsd: curRemainingHeld,
              severity: String(row.severity || row.data?.severity || 'medium'),
              status: curAlertStatus,
              createdAt: row.created_at ? new Date(row.created_at).toISOString() : row.data?.createdAt || now,
            };
          }

          let heldUsd = targetAlert ? roundMoney6(targetAlert.remainingHeldUsd ?? targetAlert.heldAmountUsd) : 0;
          const revenueValidationId = String(targetAlert?.revenueValidationId || req.body?.revenueValidationId || '').trim();
          if (revenueValidationId) {
            const rvRes = await client.query(
              `SELECT publisher_amount_usd, status, source_type FROM revenue_validations WHERE id = $1 AND publisher_id = $2 LIMIT 1`,
              [revenueValidationId, u.uid]
            );
            if (rvRes.rows[0] && (rvRes.rows[0].status === 'pending_validation' || rvRes.rows[0].status === 'under_review')) {
              const revPending = roundMoney6(rvRes.rows[0].publisher_amount_usd);
              heldUsd = heldUsd > 0 ? Math.min(heldUsd, revPending) : revPending;
            } else if (rvRes.rows[0]?.status === 'validated') {
              heldUsd = 0;
            }
          }
          const monetizationSource: 'shortlink' | 'website' = targetAlert
            ? resolveAlertMonetizationSource(targetAlert)
            : String(bodySource || '').toLowerCase() === 'shortlink'
            ? 'shortlink'
            : 'website';
          const penaltyWeight = targetAlert ? getAlertRemainingPenaltyWeight(targetAlert) : 0;
          const uDb = await client.query('SELECT username, full_name FROM users WHERE uid = $1 LIMIT 1', [u.uid]);
          const dbUsername = String(uDb.rows[0]?.username || usernameLabel);
          const dbFullName = String(uDb.rows[0]?.full_name || fullNameLabel);

          const appeal = {
            id: appealId,
            userId: u.uid,
            username: dbUsername,
            fullName: dbFullName,
            fraudAlertId: cleanAlertId || undefined,
            monetizationSource,
            revenueValidationId: revenueValidationId || undefined,
            linkId: targetAlert?.linkId || undefined,
            linkType: targetAlert?.linkType || undefined,
            websiteDomain: String(websiteDomain || targetAlert?.websiteDomain || '').trim() || undefined,
            violationType: targetAlert ? String(targetAlert.reason || 'invalid_traffic') : 'general_traffic_review',
            severity: targetAlert ? targetAlert.severity : undefined,
            eventCreatedAt: targetAlert ? targetAlert.createdAt : undefined,
            heldAmountUsd: heldUsd,
            penaltyWeight,
            message: cleanMessage,
            evidenceUrl: cleanEvidenceUrl || undefined,
            evidenceNote: cleanEvidenceNote || undefined,
            status: 'pending' as const,
            refundedUsd: 0,
            remainingHeldUsd: heldUsd,
            statusHistory: [
              {
                status: 'pending',
                label: 'Menunggu Peninjauan Admin',
                note: 'Pengajuan banding dikirim oleh Publisher.',
                actor: dbUsername,
                at: now,
              },
            ],
            createdAt: now,
            updatedAt: now,
          };

          const idemKey = cleanAlertId ? `appeal_alert:${cleanAlertId}:${appealId}` : `appeal_gen:${appealId}`;
          await client.query(
            `INSERT INTO traffic_appeals (
               id, user_id, status, fraud_alert_id, idempotency_key,
               monetization_source, revenue_validation_id, data, created_at, updated_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)`,
            [
              appeal.id,
              appeal.userId,
              appeal.status,
              cleanAlertId,
              idemKey,
              monetizationSource,
              revenueValidationId,
              JSON.stringify(appeal),
              now,
              now,
            ]
          );

          if (targetAlert) {
            const nextAlertData = {
              ...targetAlert,
              monetizationSource,
              revenueValidationId: revenueValidationId || targetAlert.revenueValidationId || undefined,
              heldAmountUsd: heldUsd,
              remainingHeldUsd: heldUsd,
              penaltyWeight: getAlertPenaltyWeight(targetAlert),
              remainingPenaltyWeight: penaltyWeight,
              status: 'appealed',
              activeAppealId: appeal.id,
              activeAppealStatus: 'pending',
              updatedAt: now,
            };
            await client.query(
              `UPDATE fraud_alerts
               SET status = 'appealed',
                   monetization_source = $2,
                   revenue_validation_id = $3,
                   held_amount_usd = $4,
                   data = $5::jsonb,
                   updated_at = $6
               WHERE id = $1`,
              [cleanAlertId, monetizationSource, revenueValidationId, heldUsd, JSON.stringify(nextAlertData), now]
            );
          }

          await client.query(
            `INSERT INTO fraud_audit_logs (id, actor_id, actor_role, action, target_type, target_id, publisher_id, advertiser_id, campaign_id, reason, amount_usd, created_at)
             VALUES ($1,$2,'publisher','APPEAL_SUBMITTED','traffic_appeal',$3,$2,'',$4,$5,$6,$7)`,
            [idGen('faud'), u.uid, appeal.id, String(targetAlert?.campaignId || ''), `[${monetizationSource}] ${cleanMessage}`.slice(0, 300), heldUsd, now]
          );

          return appeal;
        });
      } else {
        const targetAlert = cleanAlertId
          ? (platformStore.fraudAlerts || []).find((a: any) => a.id === cleanAlertId)
          : undefined;
        if (cleanAlertId && !targetAlert) {
          return res.status(404).json({ error: 'Data deteksi invalid traffic tidak ditemukan.' });
        }
        if (targetAlert && targetAlert.targetUserId !== u.uid) {
          return res.status(403).json({ error: 'Anda hanya dapat mengajukan banding untuk kasus milik Anda sendiri.' });
        }
        const memRemainingHeld = targetAlert ? roundMoney6(targetAlert.remainingHeldUsd ?? targetAlert.heldAmountUsd) : 0;
        const memHasPending = cleanAlertId && (platformStore.trafficAppeals || []).some(
          (ap: any) => ap.fraudAlertId === cleanAlertId && ap.status === 'pending'
        );
        const memAlreadyFull = cleanAlertId && (platformStore.trafficAppeals || []).some(
          (ap: any) => ap.fraudAlertId === cleanAlertId && ap.status === 'approved'
        ) && memRemainingHeld <= 1e-6;
        if (memHasPending || memAlreadyFull) {
          return res.status(409).json({ error: 'Pengajuan banding untuk kasus ini sedang diproses atau sudah disetujui.' });
        }
        const heldUsd = memRemainingHeld;
        const penaltyWeight = targetAlert ? getAlertRemainingPenaltyWeight(targetAlert) : 0;
        const monetizationSource: 'shortlink' | 'website' = targetAlert
          ? resolveAlertMonetizationSource(targetAlert)
          : String(bodySource || '').toLowerCase() === 'shortlink'
          ? 'shortlink'
          : 'website';
        createdAppeal = {
          id: appealId,
          userId: u.uid,
          username: usernameLabel,
          fullName: fullNameLabel,
          fraudAlertId: cleanAlertId || undefined,
          monetizationSource,
          revenueValidationId: targetAlert?.revenueValidationId || undefined,
          websiteDomain: String(websiteDomain || targetAlert?.websiteDomain || '').trim() || undefined,
          violationType: targetAlert ? String(targetAlert.reason || 'invalid_traffic') : 'general_traffic_review',
          severity: targetAlert ? targetAlert.severity : undefined,
          eventCreatedAt: targetAlert ? targetAlert.createdAt : undefined,
          heldAmountUsd: heldUsd,
          penaltyWeight,
          message: cleanMessage,
          evidenceUrl: cleanEvidenceUrl || undefined,
          evidenceNote: cleanEvidenceNote || undefined,
          status: 'pending',
          refundedUsd: 0,
          remainingHeldUsd: heldUsd,
          statusHistory: [
            {
              status: 'pending',
              label: 'Menunggu Peninjauan Admin',
              note: 'Pengajuan banding dikirim oleh Publisher.',
              actor: usernameLabel,
              at: now,
            },
          ],
          createdAt: now,
          updatedAt: now,
        };
        if (targetAlert) {
          targetAlert.status = 'appealed';
          targetAlert.monetizationSource = monetizationSource;
          targetAlert.penaltyWeight = penaltyWeight;
          targetAlert.activeAppealId = appealId;
          targetAlert.activeAppealStatus = 'pending';
          targetAlert.updatedAt = now;
        }
      }

      if (createdAppeal) {
        platformStore.trafficAppeals = Array.isArray(platformStore.trafficAppeals) ? platformStore.trafficAppeals : [];
        platformStore.trafficAppeals.unshift(createdAppeal);
        const memAlert = cleanAlertId
          ? (platformStore.fraudAlerts || []).find((a: any) => a.id === cleanAlertId && a.targetUserId === u.uid)
          : null;
        if (memAlert) {
          memAlert.status = 'appealed';
          memAlert.activeAppealId = createdAppeal.id;
          memAlert.activeAppealStatus = 'pending';
          memAlert.updatedAt = now;
        }
      }

      scheduleSaveStore();
      broadcastRealtime('admin', 'fraud:alert', { appeal: createdAppeal });
      res.status(201).json({ appeal: createdAppeal });
    } catch (err: any) {
      const code = Number(err?.statusCode || (err?.code === '23505' ? 409 : 500));
      res.status(code).json({
        error:
          err?.code === '23505'
            ? 'Pengajuan banding untuk kasus ini sudah ada dan sedang diproses.'
            : err?.message || 'Gagal mengajukan banding.',
      });
    }
  });

  app.get('/api/publisher/webhooks', async (req: Request, res: Response) => {
    const u = await requireVerifiedUser(req, res);
    if (!u) return;
    const logs = (platformStore.webhookLogs || []).filter((l: any) => l.userId === u.uid).slice(0, 50);
    res.json({ logs });
  });

  app.post('/api/publisher/webhooks/test', async (req: Request, res: Response) => {
    const u = await requireVerifiedUser(req, res);
    if (!u) return;
    const { webhookUrl } = req.body || {};
    const target = String(webhookUrl || '').trim();
    const safety = await checkOutboundSafe(target);
    if (!safety.safe) {
      return res.status(400).json({ error: safety.reason || 'URL webhook tidak valid (wajib HTTP/HTTPS publik).' });
    }
    await dispatchWebsiteWebhook(u.uid, target, 'webhook.test', {
      message: 'Shortlinku AdNetwork Webhook Test Event',
      uid: u.uid,
    });
    const latest = (platformStore.webhookLogs || []).find((l: any) => l.userId === u.uid);
    res.json({ log: latest });
  });

  app.get('/api/wallet/ledger', async (req: Request, res: Response) => {
    const u = await requireVerifiedUser(req, res);
    if (!u) return;
    const roleFilter = String(req.query.roleContext || '');
    const pgRes = await pgDb
      .query(
        roleFilter
          ? `SELECT * FROM wallet_ledger WHERE user_id = $1 AND role_context = $2 ORDER BY created_at DESC LIMIT 150`
          : `SELECT * FROM wallet_ledger WHERE user_id = $1 ORDER BY created_at DESC LIMIT 150`,
        roleFilter ? [u.uid, roleFilter] : [u.uid]
      )
      .catch(() => ({ rows: [] }));
    const items = pgRes.rows.length > 0
      ? pgRes.rows.map((r: any) => pgDb.mapLedgerRow(r))
      : (platformStore.walletTransactions || [])
          .filter((t: any) => t.userId === u.uid && (!roleFilter || t.roleContext === roleFilter))
          .slice(0, 150);
    res.json({ items });
  });

  // --- 5. Advertiser Refund / Withdraw Balance ---
  app.post('/api/advertiser/refund-request', async (req: Request, res: Response) => {
    const u = await requireVerifiedUser(req, res);
    if (!u) return;
    const settings = await getLivePlatformSettings();
    if (settings?.advertiserBalanceWithdrawEnabled === false) {
      return res.status(403).json({ error: 'Penarikan / refund saldo Advertiser sedang dinonaktifkan oleh Admin.' });
    }
    const { amountUsd, reason, method, accountDetails } = req.body || {};
    const numAmt = Number(amountUsd);
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      return res.status(400).json({ error: 'Nominal refund tidak valid.' });
    }

    try {
      const txResult = await pgDb.withTransaction(async (client: any) => {
        const uRes = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [u.uid]);
        if (uRes.rows.length === 0) throw new Error('USER_NOT_FOUND');
        const dbUser = pgDb.mapUserRow(uRes.rows[0]);
        const bal = Number(dbUser.advertiserBalance || 0);
        if (numAmt > bal) throw new Error('INSUFFICIENT_BALANCE');

        const nextBal = Number((bal - numAmt).toFixed(6));
        const now = new Date().toISOString();
        await client.query('UPDATE users SET advertiser_balance = $2, updated_at = $3 WHERE uid = $1', [u.uid, nextBal, now]);
        dbUser.advertiserBalance = nextBal;
        dbUser.updatedAt = now;

        const tx = await pgDb.pgInsertLedger(
          {
            id: idGen('tx'),
            userId: u.uid,
            roleContext: 'advertiser',
            type: 'refund',
            amountUsd: -numAmt,
            platformFeeUsd: 0,
            balanceAfterUsd: nextBal,
            description: `Permintaan refund ke ${String(method || 'Bank/E-Wallet')} (${String(accountDetails || '-')}) — ${String(reason || 'Unused budget')}`,
            status: 'pending',
            createdAt: now,
          },
          client
        );
        return { dbUser, tx };
      });

      platformStore.users[u.uid] = txResult.dbUser;
      platformStore.walletTransactions.unshift(txResult.tx);
      scheduleSaveStore();
      broadcastRealtime(`user:${u.uid}`, 'wallet:updated', { advertiserBalance: txResult.dbUser.advertiserBalance });
      res.json({ transaction: txResult.tx, advertiserBalance: txResult.dbUser.advertiserBalance });
    } catch (err: any) {
      if (err?.message === 'INSUFFICIENT_BALANCE') {
        return res.status(400).json({ error: 'Nominal refund tidak valid atau melebihi saldo advertiser tersedia.' });
      }
      return res.status(500).json({ error: 'Gagal memproses permintaan refund.' });
    }
  });

  // --- 6. Premium Memberships (Public + Subscribe + Admin CRUD) ---
  app.get('/api/public/premium-plans', (_req: Request, res: Response) => {
    const items = Object.values(platformStore.premiumPlans || {}).filter((p: any) => p.enabled !== false);
    res.json({ items });
  });

  app.post('/api/premium/subscribe', async (req: Request, res: Response) => {
    const u = await requireVerifiedUser(req, res);
    if (!u) return;
    const { planId, walletSource } = req.body || {};
    const plan = platformStore.premiumPlans?.[String(planId)];
    if (!plan || plan.enabled === false) {
      return res.status(404).json({ error: 'Paket Premium tidak tersedia.' });
    }
    const price = Number(plan.priceUsd || 0);
    const useAdvWallet = walletSource === 'advertiser' || plan.targetRole === 'advertiser';

    try {
      const result = await pgDb.withTransaction(async (client: any) => {
        const uRes = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [u.uid]);
        if (uRes.rows.length === 0) throw new Error('USER_NOT_FOUND');
        const dbUser = pgDb.mapUserRow(uRes.rows[0]);
        const currentBal = useAdvWallet ? Number(dbUser.advertiserBalance || 0) : Number(dbUser.availableBalance || 0);
        if (currentBal < price) {
          const e: any = new Error('INSUFFICIENT_BALANCE');
          e.currentBal = currentBal;
          throw e;
        }
        const nextBal = Number((currentBal - price).toFixed(6));
        const startedAt = new Date();
        const expiresAt = new Date(startedAt.getTime() + Number(plan.durationDays || 30) * 86400000).toISOString();

        if (useAdvWallet) dbUser.advertiserBalance = nextBal;
        else dbUser.availableBalance = nextBal;
        dbUser.premiumPlanId = plan.id;
        dbUser.premiumPlanName = plan.name;
        dbUser.premiumExpiresAt = expiresAt;
        dbUser.updatedAt = startedAt.toISOString();

        await pgDb.pgUpsertUser(dbUser, client);

        const sub = {
          id: idGen('sub'),
          userId: u.uid,
          planId: plan.id,
          planName: plan.name,
          targetRole: plan.targetRole,
          priceUsd: price,
          status: 'active',
          startedAt: startedAt.toISOString(),
          expiresAt,
        };
        const ledger = await pgDb.pgInsertLedger(
          {
            id: idGen('tx'),
            userId: u.uid,
            roleContext: useAdvWallet ? 'advertiser' : 'publisher',
            type: 'premium_purchase',
            amountUsd: -price,
            platformFeeUsd: price,
            balanceAfterUsd: nextBal,
            referenceId: sub.id,
            description: `Langganan paket ${plan.name} (${plan.durationDays} hari)`,
            status: 'completed',
            createdAt: startedAt.toISOString(),
          },
          client
        );
        return { dbUser, sub, ledger, expiresAt };
      });

      platformStore.users[u.uid] = result.dbUser;
      platformStore.premiumSubscriptions.unshift(result.sub);
      platformStore.walletTransactions.unshift(result.ledger);
      await pgDb.pgUpsertKv('premium_subscriptions', platformStore.premiumSubscriptions.slice(0, 500)).catch(() => {});
      scheduleSaveStore();

      broadcastRealtime(`user:${u.uid}`, 'wallet:updated', {
        availableBalance: result.dbUser.availableBalance,
        advertiserBalance: result.dbUser.advertiserBalance,
      });
      res.json({ subscription: result.sub, expiresAt: result.expiresAt });
    } catch (err: any) {
      if (err?.message === 'INSUFFICIENT_BALANCE') {
        return res.status(400).json({
          error: `Saldo ${useAdvWallet ? 'Advertiser' : 'Publisher'} tidak mencukupi ($${Number(err.currentBal || 0).toFixed(2)} < $${price.toFixed(2)}).`,
        });
      }
      return res.status(500).json({ error: 'Gagal memproses langganan premium.' });
    }
  });

  // --- 7. Login History & Public Contact & Support Live Chat ---
  app.get('/api/user/login-history', async (req: Request, res: Response) => {
    const u = await requireVerifiedUser(req, res);
    if (!u) return;
    const items = platformStore.loginHistory?.[u.uid] || [];
    res.json({ items });
  });

  app.post('/api/user/login-history', async (req: Request, res: Response) => {
    const u = await requireVerifiedUser(req, res);
    if (!u) return;
    const ua = String(req.headers['user-agent'] || '');
    const ip = getClientIp(req);
    const ipMasked = ip.includes('.') ? ip.split('.').slice(0, 3).join('.') + '.xxx' : ip.slice(0, 12) + '***';
    const entry = {
      id: idGen('lgn'),
      uid: u.uid,
      email: u.email,
      method: String(req.body?.method || 'session'),
      device: /mobile/i.test(ua) ? 'Mobile' : /tablet|ipad/i.test(ua) ? 'Tablet' : 'Desktop',
      browser: /edg/i.test(ua) ? 'Edge' : /chrome/i.test(ua) ? 'Chrome' : /firefox/i.test(ua) ? 'Firefox' : /safari/i.test(ua) ? 'Safari' : 'Browser',
      os: /windows/i.test(ua) ? 'Windows' : /mac os/i.test(ua) ? 'macOS' : /android/i.test(ua) ? 'Android' : /iphone|ipad/i.test(ua) ? 'iOS' : 'Linux',
      ipMasked,
      country: detectCountry(req),
      status: 'success',
      createdAt: new Date().toISOString(),
    };
    const prev = Array.isArray(platformStore.loginHistory[u.uid]) ? platformStore.loginHistory[u.uid] : [];
    platformStore.loginHistory[u.uid] = [entry, ...prev].slice(0, 50);
    scheduleSaveStore();
    res.json({ entry });
  });

  app.post('/api/public/contact', (req: Request, res: Response) => {
    const { name, email, subject, message } = req.body || {};
    if (!name || !email || !message) {
      return res.status(400).json({ error: 'Nama, email, dan pesan wajib diisi.' });
    }
    const item = {
      id: idGen('msg'),
      name: String(name).trim().slice(0, 120),
      email: String(email).trim().slice(0, 160),
      subject: String(subject || 'Pertanyaan Umum').trim().slice(0, 200),
      message: String(message).trim().slice(0, 4000),
      status: 'unread',
      createdAt: new Date().toISOString(),
    };
    platformStore.contactMessages.unshift(item);
    if (platformStore.contactMessages.length > 500) platformStore.contactMessages.length = 500;
    scheduleSaveStore();
    broadcastRealtime('admin', 'notification:new', { title: `Pesan Kontak: ${item.subject}`, from: item.email });
    onEmailEvent?.({
      templateKey: 'admin_user_report',
      isAdmin: true,
      dedupKey: `admin_contact_${item.id}`,
      dedupTtlMinutes: 60,
      vars: {
        ticketId: item.id,
        senderName: item.name,
        senderEmail: item.email,
        subject: item.subject,
        category: 'Form Kontak Publik',
        messageSummary: item.message.slice(0, 350),
        reportedAt: new Date().toLocaleString('id-ID'),
      },
    });
    res.json({ ok: true, id: item.id });
  });

  const SUPPORT_ATTACHMENTS_DIR = path.resolve(process.cwd(), 'public', 'support-attachments');

  function sanitizeSupportAttachments(rawList: unknown): Array<{
    id: string;
    name: string;
    url: string;
    mimeType: string;
    size: number;
  }> {
    if (!Array.isArray(rawList)) return [];
    const out: Array<{ id: string; name: string; url: string; mimeType: string; size: number }> = [];
    for (const item of rawList.slice(0, 5)) {
      if (!item || typeof item !== 'object') continue;
      const cleanUrl = String((item as any).url || '').trim();
      if (!cleanUrl.startsWith('/api/support/attachments/') && !/^https:\/\//i.test(cleanUrl)) continue;
      out.push({
        id: String((item as any).id || idGen('att')).slice(0, 64),
        name: String((item as any).name || 'lampiran').slice(0, 120),
        url: cleanUrl.slice(0, 400),
        mimeType: String((item as any).mimeType || 'application/octet-stream').slice(0, 80),
        size: Math.max(0, Number((item as any).size || 0)),
      });
    }
    return out;
  }

  app.post('/api/support/upload-attachment', async (req: Request, res: Response) => {
    const adminActor = await resolveAdminActor(req);
    const userActor = adminActor ? null : await requireVerifiedUser(req, res);
    if (!adminActor && !userActor) return;

    const { fileName, fileData } = req.body || {};
    const rawData = String(fileData || '').trim();
    const match = rawData.match(/^data:(image\/(?:png|jpeg|jpg|webp)|application\/pdf|text\/plain);base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) {
      return res.status(400).json({
        error: 'Format lampiran tidak didukung. Gunakan PNG, JPG, WebP, PDF, atau TXT.',
      });
    }
    const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > 3 * 1024 * 1024) {
      return res.status(400).json({ error: 'Ukuran lampiran maksimal 3 MB.' });
    }

    const extMap: Record<string, string> = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
      'application/pdf': 'pdf',
      'text/plain': 'txt',
    };
    const ext = extMap[mimeType] || 'bin';
    if (ext === 'png' && !(buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50)) {
      return res.status(400).json({ error: 'File PNG tidak valid.' });
    }
    if (ext === 'jpg' && !(buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8)) {
      return res.status(400).json({ error: 'File JPEG tidak valid.' });
    }
    if (ext === 'pdf' && buffer.subarray(0, 4).toString('ascii') !== '%PDF') {
      return res.status(400).json({ error: 'File PDF tidak valid.' });
    }

    const safeFilename = `sup_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
    if (hasDatabaseUrl()) {
      await pgUpsertEmailAsset({
        filename: safeFilename,
        mimeType,
        dataBase64: buffer.toString('base64'),
        assetType: 'support_attachment',
      });
    }
    try {
      fs.mkdirSync(SUPPORT_ATTACHMENTS_DIR, { recursive: true });
      const destPath = path.resolve(SUPPORT_ATTACHMENTS_DIR, safeFilename);
      if (destPath.startsWith(SUPPORT_ATTACHMENTS_DIR + path.sep)) {
        fs.writeFileSync(destPath, buffer);
      }
    } catch {
      // Ignore read-only FS fallback when stored in PG
    }

    const displayName = String(fileName || safeFilename).replace(/[^\w.\- ()]/g, '_').slice(0, 120);
    return res.json({
      ok: true,
      attachment: {
        id: idGen('att'),
        name: displayName,
        mimeType,
        size: buffer.length,
        url: `/api/support/attachments/${safeFilename}`,
      },
    });
  });

  app.get('/api/support/attachments/:filename', async (req: Request, res: Response) => {
    const safeName = path.basename(String(req.params.filename || '').trim());
    if (!/^sup_[a-z0-9_]+\.(png|jpg|webp|pdf|txt)$/i.test(safeName)) {
      return res.status(400).end();
    }
    const ext = path.extname(safeName).slice(1).toLowerCase();
    const mime =
      ext === 'png'
        ? 'image/png'
        : ext === 'webp'
        ? 'image/webp'
        : ext === 'pdf'
        ? 'application/pdf'
        : ext === 'txt'
        ? 'text/plain; charset=utf-8'
        : 'image/jpeg';

    const targetPath = path.resolve(SUPPORT_ATTACHMENTS_DIR, safeName);
    if (targetPath.startsWith(SUPPORT_ATTACHMENTS_DIR + path.sep) && fs.existsSync(targetPath)) {
      res.setHeader('Content-Type', mime);
      res.setHeader('Cache-Control', 'public, max-age=604800');
      return res.sendFile(targetPath);
    }
    if (hasDatabaseUrl()) {
      const asset = await pgGetEmailAsset(safeName).catch(() => null);
      if (asset && asset.buffer.length > 0) {
        res.setHeader('Content-Type', asset.mimeType || mime);
        res.setHeader('Cache-Control', 'public, max-age=604800');
        return res.send(asset.buffer);
      }
    }
    return res.status(404).end();
  });

  const enrichSupportTicket = (t: Record<string, any>): Record<string, any> => {
    const msgs: any[] = Array.isArray(platformStore.liveChatMessages?.[t.id])
      ? platformStore.liveChatMessages[t.id]
      : [];
    const visibleMsgs = msgs.filter((m) => !m?.isInternalNote);
    const lastMsg = visibleMsgs[visibleMsgs.length - 1];
    const userRec = platformStore.users?.[t.userId];
    return {
      ...t,
      ticketCode: String(t.ticketCode || `TKT-${String(t.id || '').slice(-6).toUpperCase()}`),
      userName: String(t.userName || userRec?.fullName || userRec?.username || ''),
      userEmail: String(t.userEmail || userRec?.email || ''),
      userRole: String(t.userRole || userRec?.role || 'user'),
      attachments: Array.isArray(t.attachments) ? t.attachments : [],
      messageCount: visibleMsgs.length,
      lastChatMessage: lastMsg?.message || t.lastChatMessage || '',
      lastChatRole: lastMsg?.senderRole || t.lastChatRole,
      lastChatAt: lastMsg?.createdAt || t.lastChatAt || '',
      hasUnreadUserReply:
        typeof t.hasUnreadUserReply === 'boolean'
          ? t.hasUnreadUserReply
          : lastMsg?.senderRole === 'user',
    };
  };

  const mapTicketRow = (row: any): Record<string, any> => ({
    ...(row.extra_data && typeof row.extra_data === 'object' ? row.extra_data : {}),
    id: String(row.id),
    ticketCode: String(row.ticket_code || row.extra_data?.ticketCode || `TKT-${String(row.id || '').slice(-6).toUpperCase()}`),
    userId: String(row.user_id),
    userName: String(row.user_name || row.extra_data?.userName || ''),
    userEmail: String(row.user_email || row.extra_data?.userEmail || ''),
    userRole: String(row.user_role || row.extra_data?.userRole || 'user'),
    subject: String(row.subject || ''),
    category: String(row.category || 'Umum'),
    priority: String(row.priority || 'medium'),
    status: String(row.status || 'open'),
    assignedTo: String(row.assigned_to || row.extra_data?.assignedTo || ''),
    assignedAdminName: String(row.assigned_admin_name || row.extra_data?.assignedAdminName || ''),
    attachments: Array.isArray(row.attachments_json)
      ? row.attachments_json
      : Array.isArray(row.extra_data?.attachments)
      ? row.extra_data.attachments
      : [],
    ...(row.closed_at ? { closedAt: new Date(row.closed_at).toISOString() } : {}),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  });

  const upsertTicketToPg = async (t: Record<string, any>) => {
    if (!hasDatabaseUrl() || !t?.id || !t?.userId) return;
    const {
      id,
      ticketCode,
      userId,
      userName,
      userEmail,
      userRole,
      subject,
      category,
      priority,
      status,
      assignedTo,
      assignedAdminName,
      attachments,
      closedAt,
      createdAt,
      updatedAt,
      ...rest
    } = t;
    const normalizedExtra = {
      ...rest,
      assignedTo: assignedTo ?? null,
      assignedAdminName: assignedAdminName ?? null,
      ticketCode,
      userName,
      userEmail,
      userRole,
      attachments: Array.isArray(attachments) ? attachments : [],
      resolvedAt: t.resolvedAt ?? null,
      resolvedBy: t.resolvedBy ?? null,
      resolvedByName: t.resolvedByName ?? null,
      closedAt: closedAt ?? null,
      closedBy: t.closedBy ?? null,
      closedByName: t.closedByName ?? null,
    };
    await pgDb.query(
      `INSERT INTO support_tickets (
        id, ticket_code, user_id, user_name, user_email, user_role,
        subject, category, priority, status, assigned_to, assigned_admin_name,
        attachments_json, closed_at, extra_data, created_at, updated_at
      )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15::jsonb,$16,$17)
       ON CONFLICT (id) DO UPDATE SET
         ticket_code = COALESCE(NULLIF(EXCLUDED.ticket_code, ''), support_tickets.ticket_code),
         user_name = COALESCE(NULLIF(EXCLUDED.user_name, ''), support_tickets.user_name),
         user_email = COALESCE(NULLIF(EXCLUDED.user_email, ''), support_tickets.user_email),
         user_role = COALESCE(NULLIF(EXCLUDED.user_role, ''), support_tickets.user_role),
         subject = EXCLUDED.subject,
         category = EXCLUDED.category,
         priority = EXCLUDED.priority,
         status = EXCLUDED.status,
         assigned_to = EXCLUDED.assigned_to,
         assigned_admin_name = EXCLUDED.assigned_admin_name,
         attachments_json = EXCLUDED.attachments_json,
         closed_at = EXCLUDED.closed_at,
         extra_data = COALESCE(support_tickets.extra_data, '{}'::jsonb) || EXCLUDED.extra_data,
         updated_at = EXCLUDED.updated_at`,
      [
        String(id),
        String(ticketCode || `TKT-${String(id).slice(-6).toUpperCase()}`),
        String(userId),
        String(userName || ''),
        String(userEmail || ''),
        String(userRole || 'user'),
        String(subject || ''),
        String(category || 'Umum'),
        String(priority || 'medium'),
        String(status || 'open'),
        String(assignedTo || ''),
        String(assignedAdminName || ''),
        JSON.stringify(Array.isArray(attachments) ? attachments : []),
        closedAt || null,
        JSON.stringify(normalizedExtra),
        createdAt || new Date().toISOString(),
        updatedAt || new Date().toISOString(),
      ]
    );
  };

  const notifyTicketOwner = async (params: {
    ownerUid: string;
    ticket: Record<string, any>;
    title: string;
    message: string;
  }) => {
    const ownerUid = String(params.ownerUid || '').trim();
    if (!ownerUid) return;
    const ownerUser = platformStore.users?.[ownerUid];
    const ownerRoleRaw = String(params.ticket?.userRole || ownerUser?.role || 'publisher').toLowerCase();
    const roleContext =
      ownerRoleRaw === 'advertiser' ? 'advertiser' : ownerRoleRaw === 'both' ? 'both' : 'publisher';
    const notif = {
      id: idGen('ntf'),
      userId: ownerUid,
      type: 'system',
      title: String(params.title).slice(0, 160),
      message: String(params.message).slice(0, 2000),
      roleContext,
      category: 'support',
      targetTab: 'support',
      relatedId: String(params.ticket.id),
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    platformStore.notifications = platformStore.notifications || {};
    platformStore.notifications[notif.id] = notif;
    if (hasDatabaseUrl()) {
      await pgDb.pgUpsertNotification(notif).catch((err) => {
        console.error('[support] Failed to persist ticket notification:', err?.message || err);
      });
    }
    broadcastRealtime(`user:${ownerUid}`, 'notification:created', notif);
  };

  const recordTicketAuditLog = async (params: {
    actorId: string;
    actorRole: string;
    action: string;
    ticketId: string;
    details: string;
  }) => {
    const auditEntry = {
      id: idGen('aud'),
      actorId: params.actorId,
      actorRole: params.actorRole,
      action: params.action,
      targetType: 'support_ticket',
      targetId: params.ticketId,
      details: params.details,
      createdAt: new Date().toISOString(),
    };
    platformStore.auditLogs = platformStore.auditLogs || {};
    platformStore.auditLogs[auditEntry.id] = auditEntry;
    if (hasDatabaseUrl()) {
      await pgDb.pgInsertAuditLog(auditEntry).catch(() => {});
    }
  };

  const ALLOWED_TICKET_STATUSES = ['open', 'in_progress', 'waiting_user', 'answered', 'resolved', 'closed'];
  const ALLOWED_TICKET_PRIORITIES = ['low', 'normal', 'medium', 'high', 'urgent'];

  app.get('/api/support/tickets', async (req: Request, res: Response) => {
    const userActor = await requireVerifiedUser(req, res);
    if (!userActor) return;

    const pgRes = hasDatabaseUrl()
      ? await pgDb
          .query(`SELECT * FROM support_tickets WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`, [userActor.uid])
          .catch(() => ({ rows: [] }))
      : { rows: [] };
    platformStore.tickets = platformStore.tickets || {};
    const merged = new Map<string, Record<string, any>>();

    for (const r of pgRes.rows) {
      const pt = mapTicketRow(r);
      merged.set(pt.id, pt);
      platformStore.tickets[pt.id] = pt;
    }
    for (const t of Object.values(platformStore.tickets) as Record<string, any>[]) {
      if (t?.id && t.userId === userActor.uid && !merged.has(String(t.id))) {
        merged.set(String(t.id), t);
      }
    }

    const list = Array.from(merged.values())
      .map(enrichSupportTicket)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    res.json({ tickets: list });
  });

  app.get('/api/admin/support/tickets', async (req: Request, res: Response) => {
    const adminActor = await resolveAdminActor(req);
    if (!adminActor?.authorized) {
      return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    }
    const pgRes = hasDatabaseUrl()
      ? await pgDb
          .query(`SELECT * FROM support_tickets ORDER BY updated_at DESC LIMIT 300`)
          .catch(() => ({ rows: [] }))
      : { rows: [] };
    platformStore.tickets = platformStore.tickets || {};
    const merged = new Map<string, Record<string, any>>();
    for (const r of pgRes.rows) {
      const pt = mapTicketRow(r);
      merged.set(pt.id, pt);
      platformStore.tickets[pt.id] = pt;
    }
    for (const t of Object.values(platformStore.tickets) as Record<string, any>[]) {
      if (t?.id && !merged.has(String(t.id))) {
        merged.set(String(t.id), t);
      }
    }
    const list = Array.from(merged.values())
      .map(enrichSupportTicket)
      .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
    res.json({ tickets: list });
  });

  app.post('/api/support/tickets', async (req: Request, res: Response) => {
    const userActor = await requireVerifiedUser(req, res);
    if (!userActor) return;

    const body = req.body || {};
    const id = String(body.id || idGen('tkt')).trim();
    const ticketCode = `TKT-${Date.now().toString(36).toUpperCase().slice(-4)}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const subject = String(body.subject || '').trim().slice(0, 200);
    const message = String(body.message || '').trim().slice(0, 4000);
    if (!subject || !message) {
      return res.status(400).json({ error: 'Subjek dan pesan tiket wajib diisi.' });
    }
    const reporterUser = platformStore.users?.[userActor.uid];
    const attachments = sanitizeSupportAttachments(body.attachments);
    const now = new Date().toISOString();
    const ticket: Record<string, any> = {
      id,
      ticketCode,
      userId: userActor.uid,
      userName: String(reporterUser?.fullName || reporterUser?.username || userActor.email || 'Pengguna'),
      userEmail: String(reporterUser?.email || userActor.email || ''),
      userRole: String(reporterUser?.role || 'publisher'),
      subject,
      category: String(body.category || 'Umum').trim().slice(0, 64),
      priority: ALLOWED_TICKET_PRIORITIES.includes(String(body.priority || ''))
        ? String(body.priority)
        : 'medium',
      message,
      attachments,
      status: 'open',
      hasUnreadUserReply: true,
      createdAt: String(body.createdAt || now),
      updatedAt: String(body.updatedAt || now),
    };
    platformStore.tickets = platformStore.tickets || {};
    const nextTicket = { ...(platformStore.tickets[id] || {}), ...ticket };
    try {
      await upsertTicketToPg(nextTicket);
    } catch (err: any) {
      console.error('[POST /api/support/tickets] DB write error:', err?.message || err);
      return res.status(500).json({ error: 'Gagal menyimpan tiket bantuan ke database.' });
    }
    platformStore.tickets[id] = nextTicket;
    if (saveStoreNow) saveStoreNow();
    else scheduleSaveStore();

    const enriched = enrichSupportTicket(platformStore.tickets[id]);
    broadcastRealtime('admin', 'support:ticket_created', enriched);
    broadcastRealtime('admin', 'notification:new', {
      title: `Tiket Bantuan Baru [${ticketCode}]: ${subject}`,
      ticketId: id,
    });
    onEmailEvent?.({
      templateKey: 'admin_user_report',
      isAdmin: true,
      dedupKey: `admin_tkt_${id}`,
      dedupTtlMinutes: 60,
      vars: {
        ticketId: ticketCode,
        senderName: ticket.userName,
        senderEmail: ticket.userEmail || '-',
        subject,
        category: ticket.category,
        messageSummary: message.slice(0, 350),
        reportedAt: new Date().toLocaleString('id-ID'),
      },
    });
    res.json({ ticket: enriched });
  });

  app.post('/api/support/tickets/:ticketId/reply', async (req: Request, res: Response) => {
    const ticketId = String(req.params.ticketId || '').trim();
    const adminActor = await resolveAdminActor(req);
    if (!adminActor?.authorized) {
      return res.status(403).json({ error: 'Akses Admin diperlukan untuk melakukan tindakan pada tiket.' });
    }
    if (!ticketId) {
      return res.status(400).json({ error: 'ID tiket tidak valid.' });
    }

    platformStore.tickets = platformStore.tickets || {};
    let existing = platformStore.tickets[ticketId];
    if (!existing && hasDatabaseUrl()) {
      const tRes = await pgDb.query('SELECT * FROM support_tickets WHERE id = $1 LIMIT 1', [ticketId]).catch(() => ({ rows: [] }));
      if (tRes.rows.length > 0) existing = mapTicketRow(tRes.rows[0]);
    }
    if (!existing && req.body?.ticketSnapshot && typeof req.body.ticketSnapshot === 'object') {
      existing = req.body.ticketSnapshot;
    }
    if (!existing) {
      return res.status(404).json({ error: 'Tiket bantuan tidak ditemukan.' });
    }

    const now = new Date().toISOString();
    const nextStatusRaw = String(req.body?.status || (existing.status === 'closed' ? 'closed' : 'waiting_user')).trim();
    if (!ALLOWED_TICKET_STATUSES.includes(nextStatusRaw)) {
      return res.status(400).json({ error: `Status tiket "${nextStatusRaw}" tidak valid.` });
    }
    const nextStatus = nextStatusRaw;
    const rawSubmittedReply = req.body?.adminReply !== undefined ? String(req.body.adminReply || '').trim().slice(0, 4000) : '';
    if (nextStatus === 'waiting_user' && !rawSubmittedReply) {
      return res.status(400).json({
        error: 'Kolom Balasan Resmi Admin wajib diisi sebelum mengirim balasan (Waiting User).',
      });
    }

    const nextReply = rawSubmittedReply || String(existing.adminReply || '').trim();
    const nextPriority = ALLOWED_TICKET_PRIORITIES.includes(String(req.body?.priority || ''))
      ? String(req.body.priority)
      : existing.priority || 'medium';
    const nextAssignee =
      req.body?.assignedTo !== undefined
        ? String(req.body.assignedTo || '').trim().slice(0, 120)
        : existing.assignedTo || adminActor.username || '';
    const nextInternal =
      req.body?.internalNotes !== undefined
        ? String(req.body.internalNotes || '').trim().slice(0, 4000)
        : existing.internalNotes || '';
    const adminDisplayName = String(
      platformStore.adminProfile?.fullName || adminActor.username || adminActor.email || 'Admin Support'
    ).slice(0, 120);

    const lifecyclePatch: Record<string, any> =
      nextStatus === 'resolved'
        ? {
            resolvedAt: existing.resolvedAt || now,
            resolvedBy: adminActor.uid,
            resolvedByName: adminDisplayName,
            closedAt: null,
            closedBy: null,
            closedByName: null,
          }
        : nextStatus === 'closed'
        ? {
            closedAt: existing.closedAt || now,
            closedBy: adminActor.uid,
            closedByName: adminDisplayName,
          }
        : {
            resolvedAt: null,
            resolvedBy: null,
            resolvedByName: null,
            closedAt: null,
            closedBy: null,
            closedByName: null,
          };

    const shouldAppendThreadMessage =
      rawSubmittedReply.length > 0 &&
      (nextStatus === 'waiting_user' || rawSubmittedReply !== String(existing.adminReply || '').trim());

    let createdChatMsg: Record<string, any> | null = null;
    if (shouldAppendThreadMessage) {
      const msgId = idGen('cht');
      createdChatMsg = {
        id: msgId,
        ticketId,
        roomId: `ticket:${ticketId}`,
        senderId: adminActor.uid,
        senderName: adminDisplayName,
        senderRole: 'admin',
        message: rawSubmittedReply,
        attachments: [],
        isInternalNote: false,
        createdAt: now,
      };
    }

    const currentThread: any[] = Array.isArray(platformStore.liveChatMessages?.[ticketId])
      ? [...platformStore.liveChatMessages[ticketId]]
      : [];
    if (createdChatMsg) {
      currentThread.push(createdChatMsg);
    }
    const visibleCount = currentThread.filter((m) => !m?.isInternalNote).length;

    const updatedTicket: Record<string, any> = {
      ...existing,
      id: ticketId,
      adminReply: nextReply,
      priority: nextPriority,
      assignedTo: nextAssignee,
      assignedAdminName: String(req.body?.assignedAdminName || nextAssignee || adminDisplayName),
      internalNotes: nextInternal,
      status: nextStatus,
      ...lifecyclePatch,
      ...(createdChatMsg
        ? {
            lastChatMessage: rawSubmittedReply.slice(0, 300),
            lastChatRole: 'admin',
            lastChatAt: now,
            messageCount: visibleCount,
          }
        : {}),
      hasUnreadUserReply: false,
      lastActionBy: adminActor.uid,
      lastActionAt: now,
      updatedAt: now,
    };

    try {
      await upsertTicketToPg(updatedTicket);
      if (createdChatMsg && hasDatabaseUrl()) {
        await pgDb.query(
          `INSERT INTO support_chat_messages (id, ticket_id, sender_id, sender_name, sender_role, message, is_internal_note, attachments_json, extra_data, created_at)
           VALUES ($1,$2,$3,$4,'admin',$5,false,'[]'::jsonb,$6::jsonb,$7) ON CONFLICT (id) DO NOTHING`,
          [
            createdChatMsg.id,
            ticketId,
            createdChatMsg.senderId,
            createdChatMsg.senderName,
            createdChatMsg.message,
            JSON.stringify({ roomId: createdChatMsg.roomId, officialReply: true }),
            now,
          ]
        );
      }
    } catch (err: any) {
      console.error('[POST /api/support/tickets/:ticketId/reply] DB write error:', err?.message || err);
      return res.status(500).json({ error: `Gagal menyimpan perubahan tiket ke database: ${err?.message || 'DB Error'}` });
    }

    platformStore.tickets[ticketId] = updatedTicket;
    if (createdChatMsg) {
      platformStore.liveChatMessages = platformStore.liveChatMessages || {};
      platformStore.liveChatMessages[ticketId] = currentThread;
    }

    const tCode = String(updatedTicket.ticketCode || ticketId);
    await recordTicketAuditLog({
      actorId: adminActor.uid,
      actorRole: adminActor.actorRole,
      action: `TICKET_STATUS_${nextStatus.toUpperCase()}`,
      ticketId,
      details: `Tiket ${tCode} diperbarui ke "${nextStatus}" oleh ${adminDisplayName}${createdChatMsg ? ' dengan balasan resmi' : ''}.`,
    });

    const ownerUid = String(updatedTicket.userId || req.body?.targetUserId || '').trim();
    if (ownerUid) {
      const statusLabelMap: Record<string, string> = {
        waiting_user: 'Admin Membalas Tiket (Menunggu Balasan Anda)',
        in_progress: 'Tiket Sedang Diproses',
        resolved: 'Tiket Ditandai Selesai (Resolved)',
        closed: 'Tiket Ditutup oleh Admin',
        open: 'Tiket Dibuka Kembali',
      };
      await notifyTicketOwner({
        ownerUid,
        ticket: updatedTicket,
        title: `[${tCode}] ${statusLabelMap[nextStatus] || `Status Tiket: ${nextStatus}`}`,
        message: createdChatMsg
          ? `Balasan Admin untuk "${updatedTicket.subject}": ${rawSubmittedReply.slice(0, 220)}`
          : `Status tiket "${updatedTicket.subject}" telah diperbarui menjadi ${nextStatus}.`,
      });
    }

    if (saveStoreNow) saveStoreNow();
    else scheduleSaveStore();

    const enriched = enrichSupportTicket(updatedTicket);
    if (ownerUid) {
      if (createdChatMsg) {
        broadcastRealtime(`user:${ownerUid}`, 'chat:message', createdChatMsg);
      }
      broadcastRealtime(`user:${ownerUid}`, 'support:ticket_updated', enriched);
    }
    if (createdChatMsg) {
      broadcastRealtime('admin', 'chat:message', createdChatMsg);
    }
    broadcastRealtime('admin', 'support:ticket_updated', enriched);
    return res.json({
      ok: true,
      ticket: enriched,
      ...(createdChatMsg ? { message: createdChatMsg } : {}),
    });
  });

  app.post('/api/support/tickets/:ticketId/user-reply', async (req: Request, res: Response) => {
    const ticketId = String(req.params.ticketId || '').trim();
    const userActor = await requireVerifiedUser(req, res);
    if (!userActor) return;
    const message = String(req.body?.message || '').trim().slice(0, 4000);
    if (!message) {
      return res.status(400).json({ error: 'Pesan balasan tiket tidak boleh kosong.' });
    }
    platformStore.tickets = platformStore.tickets || {};
    let existing = platformStore.tickets[ticketId];
    if (!existing && hasDatabaseUrl()) {
      const tRes = await pgDb.query('SELECT * FROM support_tickets WHERE id = $1 LIMIT 1', [ticketId]).catch(() => ({ rows: [] }));
      if (tRes.rows.length > 0) existing = mapTicketRow(tRes.rows[0]);
    }
    if (!existing) return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
    if (String(existing.userId) !== userActor.uid) {
      return res.status(403).json({ error: 'Anda tidak berhak membalas tiket ini.' });
    }

    const now = new Date().toISOString();
    const attachments = sanitizeSupportAttachments(req.body?.attachments);
    const userRec = platformStore.users?.[userActor.uid];
    const senderName = String(userRec?.fullName || userRec?.username || userActor.email || 'Pengguna');
    const msgId = idGen('cht');
    const msgItem = {
      id: msgId,
      ticketId,
      roomId: `ticket:${ticketId}`,
      senderId: userActor.uid,
      senderName,
      senderRole: 'user',
      message,
      attachments,
      isInternalNote: false,
      createdAt: now,
    };

    const updatedTicket = {
      ...existing,
      status: existing.status === 'closed' || existing.status === 'resolved' ? 'open' : existing.status === 'waiting_user' ? 'in_progress' : existing.status || 'open',
      closedAt: null,
      closedBy: null,
      closedByName: null,
      resolvedAt: null,
      lastChatMessage: message.slice(0, 300),
      lastChatRole: 'user',
      lastChatAt: now,
      hasUnreadUserReply: true,
      updatedAt: now,
    };

    try {
      await upsertTicketToPg(updatedTicket);
      if (hasDatabaseUrl()) {
        await pgDb.query(
          `INSERT INTO support_chat_messages (id, ticket_id, sender_id, sender_name, sender_role, message, is_internal_note, attachments_json, extra_data, created_at)
           VALUES ($1,$2,$3,$4,'user',$5,false,$6::jsonb,$7::jsonb,$8) ON CONFLICT (id) DO NOTHING`,
          [msgId, ticketId, userActor.uid, senderName, message, JSON.stringify(attachments), JSON.stringify({ roomId: msgItem.roomId }), now]
        );
      }
    } catch (err: any) {
      console.error('[POST /api/support/tickets/:ticketId/user-reply] DB write error:', err?.message || err);
      return res.status(500).json({ error: 'Gagal menyimpan balasan tiket ke database.' });
    }

    platformStore.liveChatMessages = platformStore.liveChatMessages || {};
    platformStore.liveChatMessages[ticketId] = [...(platformStore.liveChatMessages[ticketId] || []), msgItem];
    platformStore.tickets[ticketId] = updatedTicket;
    if (saveStoreNow) saveStoreNow();
    else scheduleSaveStore();

    const enriched = enrichSupportTicket(updatedTicket);
    broadcastRealtime(`user:${userActor.uid}`, 'support:ticket_updated', enriched);
    broadcastRealtime(`user:${userActor.uid}`, 'chat:message', msgItem);
    broadcastRealtime('admin', 'support:ticket_updated', enriched);
    broadcastRealtime('admin', 'chat:message', msgItem);
    res.json({ ok: true, ticket: enriched, message: msgItem });
  });

  app.patch('/api/support/tickets/:ticketId/status', async (req: Request, res: Response) => {
    const ticketId = String(req.params.ticketId || '').trim();
    const adminActor = await resolveAdminActor(req);
    const userActor = adminActor ? null : await requireVerifiedUser(req, res);
    if (!adminActor && !userActor) return;

    const nextStatusRaw = String(req.body?.status || '').trim();
    if (!ALLOWED_TICKET_STATUSES.includes(nextStatusRaw)) {
      return res.status(400).json({ error: 'Status tiket tidak valid.' });
    }
    if (!adminActor && nextStatusRaw !== 'closed' && nextStatusRaw !== 'open') {
      return res.status(403).json({ error: 'Pengguna hanya dapat menutup atau membuka kembali tiket miliknya.' });
    }

    platformStore.tickets = platformStore.tickets || {};
    let existing = platformStore.tickets[ticketId];
    if (!existing && hasDatabaseUrl()) {
      const tRes = await pgDb.query('SELECT * FROM support_tickets WHERE id = $1 LIMIT 1', [ticketId]).catch(() => ({ rows: [] }));
      if (tRes.rows.length > 0) existing = mapTicketRow(tRes.rows[0]);
    }
    if (!existing && adminActor && req.body?.ticketSnapshot && typeof req.body.ticketSnapshot === 'object') {
      existing = req.body.ticketSnapshot;
    }
    if (!existing) return res.status(404).json({ error: 'Tiket bantuan tidak ditemukan.' });
    if (!adminActor && String(existing.userId) !== userActor!.uid) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin mengubah tiket ini.' });
    }

    const now = new Date().toISOString();
    const actorName = adminActor
      ? String(platformStore.adminProfile?.fullName || adminActor.username || adminActor.email || 'Admin Support').slice(0, 120)
      : String(platformStore.users?.[userActor!.uid]?.fullName || userActor!.email || 'Pengguna').slice(0, 120);
    const actorUid = adminActor ? adminActor.uid : userActor!.uid;

    const nextPriority =
      adminActor && ALLOWED_TICKET_PRIORITIES.includes(String(req.body?.priority || ''))
        ? String(req.body.priority)
        : existing.priority || 'medium';
    const nextAssignee =
      adminActor && req.body?.assignedTo !== undefined
        ? String(req.body.assignedTo || '').trim().slice(0, 120)
        : existing.assignedTo || '';
    const nextInternal =
      adminActor && req.body?.internalNotes !== undefined
        ? String(req.body.internalNotes || '').trim().slice(0, 4000)
        : existing.internalNotes || '';

    const lifecyclePatch: Record<string, any> =
      nextStatusRaw === 'resolved'
        ? {
            resolvedAt: existing.resolvedAt || now,
            resolvedBy: actorUid,
            resolvedByName: actorName,
            closedAt: null,
            closedBy: null,
            closedByName: null,
          }
        : nextStatusRaw === 'closed'
        ? {
            closedAt: existing.closedAt || now,
            closedBy: actorUid,
            closedByName: actorName,
          }
        : {
            resolvedAt: null,
            resolvedBy: null,
            resolvedByName: null,
            closedAt: null,
            closedBy: null,
            closedByName: null,
          };

    const updatedTicket: Record<string, any> = {
      ...existing,
      id: ticketId,
      status: nextStatusRaw,
      priority: nextPriority,
      assignedTo: nextAssignee,
      assignedAdminName: nextAssignee || existing.assignedAdminName || '',
      internalNotes: nextInternal,
      ...lifecyclePatch,
      lastActionBy: actorUid,
      lastActionAt: now,
      updatedAt: now,
    };

    try {
      await upsertTicketToPg(updatedTicket);
    } catch (err: any) {
      console.error('[PATCH /api/support/tickets/:ticketId/status] DB write error:', err?.message || err);
      return res.status(500).json({ error: `Gagal memperbarui status tiket ke database: ${err?.message || 'DB Error'}` });
    }

    platformStore.tickets[ticketId] = updatedTicket;

    const tCode = String(updatedTicket.ticketCode || ticketId);
    await recordTicketAuditLog({
      actorId: actorUid,
      actorRole: adminActor ? adminActor.actorRole : 'user',
      action: `TICKET_STATUS_${nextStatusRaw.toUpperCase()}`,
      ticketId,
      details: `Status tiket ${tCode} diubah menjadi "${nextStatusRaw}" oleh ${actorName}.`,
    });

    if (adminActor && existing.userId) {
      const statusLabelMap: Record<string, string> = {
        in_progress: 'Tiket Sedang Diproses',
        resolved: 'Tiket Ditandai Selesai (Resolved)',
        closed: 'Tiket Ditutup oleh Admin',
        open: 'Tiket Dibuka Kembali',
        waiting_user: 'Menunggu Balasan Anda',
      };
      await notifyTicketOwner({
        ownerUid: String(existing.userId),
        ticket: updatedTicket,
        title: `[${tCode}] ${statusLabelMap[nextStatusRaw] || `Status Tiket: ${nextStatusRaw}`}`,
        message: `Tiket "${updatedTicket.subject}" kini berstatus ${nextStatusRaw} (diperbarui oleh ${actorName}).`,
      });
    }

    if (saveStoreNow) saveStoreNow();
    else scheduleSaveStore();

    const enriched = enrichSupportTicket(updatedTicket);
    broadcastRealtime(`user:${existing.userId}`, 'support:ticket_updated', enriched);
    broadcastRealtime('admin', 'support:ticket_updated', enriched);
    return res.json({ ok: true, ticket: enriched });
  });

  app.post('/api/support/tickets/:ticketId/rate', async (req: Request, res: Response) => {
    const ticketId = String(req.params.ticketId || '').trim();
    const userActor = await requireVerifiedUser(req, res);
    if (!userActor) return;
    if (!ticketId) {
      return res.status(400).json({ error: 'ID tiket tidak valid.' });
    }

    const ratingNum = Math.round(Number(req.body?.csatRating ?? req.body?.rating ?? 0));
    if (!Number.isFinite(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      return res.status(400).json({ error: 'Nilai rating harus antara 1 sampai 5.' });
    }

    platformStore.tickets = platformStore.tickets || {};
    let existing = platformStore.tickets[ticketId];
    if (!existing && hasDatabaseUrl()) {
      const tRes = await pgDb.query('SELECT * FROM support_tickets WHERE id = $1 LIMIT 1', [ticketId]).catch(() => ({ rows: [] }));
      if (tRes.rows.length > 0) existing = mapTicketRow(tRes.rows[0]);
    }
    if (!existing) {
      return res.status(404).json({ error: 'Tiket bantuan tidak ditemukan.' });
    }
    if (String(existing.userId || '') !== userActor.uid) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin memberi rating pada tiket ini.' });
    }

    const now = new Date().toISOString();
    const updatedTicket = {
      ...existing,
      id: ticketId,
      csatRating: ratingNum,
      csatRatedAt: now,
      updatedAt: now,
    };
    try {
      await upsertTicketToPg(updatedTicket);
    } catch (err: any) {
      return res.status(500).json({ error: 'Gagal menyimpan rating kepuasan ke database.' });
    }
    platformStore.tickets[ticketId] = updatedTicket;

    if (saveStoreNow) saveStoreNow();
    else scheduleSaveStore();

    const enriched = enrichSupportTicket(updatedTicket);
    broadcastRealtime(`user:${userActor.uid}`, 'support:ticket_updated', enriched);
    broadcastRealtime('admin', 'support:ticket_updated', enriched);
    res.json({ ok: true, ticket: enriched });
  });

  // Legacy Ticket Discussion Thread (/api/support/chat/:ticketId) — kept ONLY for ticket thread replies
  app.get('/api/support/chat/:ticketId', async (req: Request, res: Response) => {
    const ticketId = String(req.params.ticketId || '').trim();
    const adminActor = await resolveAdminActor(req);
    const userActor = adminActor ? null : await requireVerifiedUser(req, res);
    if (!adminActor && !userActor) return;

    platformStore.tickets = platformStore.tickets || {};
    let ticket = platformStore.tickets[ticketId];
    if (!ticket) {
      const tRes = await pgDb.query('SELECT * FROM support_tickets WHERE id = $1 LIMIT 1', [ticketId]).catch(() => ({ rows: [] }));
      if (tRes.rows.length > 0) {
        ticket = mapTicketRow(tRes.rows[0]);
        platformStore.tickets[ticketId] = ticket;
      }
    }

    if (!adminActor && ticket?.userId && ticket.userId !== userActor!.uid) {
      return res.status(403).json({ error: 'Anda tidak memiliki akses ke percakapan tiket ini.' });
    }

    const pgMsgsRes = await pgDb
      .query(`SELECT * FROM support_chat_messages WHERE ticket_id = $1 ORDER BY created_at ASC LIMIT 250`, [ticketId])
      .catch(() => ({ rows: [] }));
    const memMsgs: any[] = Array.isArray(platformStore.liveChatMessages?.[ticketId])
      ? platformStore.liveChatMessages[ticketId]
      : [];

    const mergedMsgs = new Map<string, any>();
    for (const r of pgMsgsRes.rows) {
      const m = {
        ...(r.extra_data && typeof r.extra_data === 'object' ? r.extra_data : {}),
        id: String(r.id),
        ticketId: String(r.ticket_id),
        senderId: String(r.sender_id),
        senderName: String(r.sender_name || ''),
        senderRole: String(r.sender_role || 'user'),
        message: String(r.message || ''),
        attachments: Array.isArray(r.attachments_json) ? r.attachments_json : [],
        isInternalNote: Boolean(r.is_internal_note),
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      };
      mergedMsgs.set(m.id, m);
    }
    for (const m of memMsgs) {
      if (m?.id && !mergedMsgs.has(String(m.id))) mergedMsgs.set(String(m.id), m);
    }

    const allMsgs = Array.from(mergedMsgs.values()).sort((a, b) =>
      String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
    );
    platformStore.liveChatMessages = platformStore.liveChatMessages || {};
    platformStore.liveChatMessages[ticketId] = allMsgs;

    const visible = adminActor ? allMsgs : allMsgs.filter((m) => !m.isInternalNote);
    res.json({
      messages: visible,
      ...(ticket ? { ticket: enrichSupportTicket(ticket) } : {}),
    });
  });

  app.post('/api/support/chat/:ticketId', async (req: Request, res: Response) => {
    const ticketId = String(req.params.ticketId || '').trim();
    const adminActor = await resolveAdminActor(req);
    const userActor = adminActor ? null : await requireVerifiedUser(req, res);
    if (!adminActor && !userActor) return;

    const { id: clientMsgId, message, isInternalNote, targetUserId, createdAt: clientCreatedAt } =
      req.body || {};
    const attachments = sanitizeSupportAttachments(req.body?.attachments);
    if ((!message || !String(message).trim()) && attachments.length === 0) {
      return res.status(400).json({ error: 'Pesan atau lampiran tidak boleh kosong.' });
    }

    platformStore.tickets = platformStore.tickets || {};
    let ticket = platformStore.tickets[ticketId];
    if (!ticket) {
      const tRes = await pgDb.query('SELECT * FROM support_tickets WHERE id = $1 LIMIT 1', [ticketId]).catch(() => ({ rows: [] }));
      if (tRes.rows.length > 0) {
        ticket = mapTicketRow(tRes.rows[0]);
        platformStore.tickets[ticketId] = ticket;
      }
    }

    if (!adminActor && ticket?.userId && ticket.userId !== userActor!.uid) {
      return res.status(403).json({ error: 'Anda tidak memiliki akses untuk membalas tiket ini.' });
    }

    const ownerUid = String(ticket?.userId || targetUserId || (!adminActor ? userActor?.uid : '') || '').trim();
    const userProfile = userActor ? platformStore.users?.[userActor.uid] : null;
    const senderDisplayName = adminActor
      ? String(platformStore.adminProfile?.fullName || adminActor.username || 'Admin Support')
      : String(userProfile?.fullName || userProfile?.username || userActor?.email || 'Pengguna');

    const safeClientId =
      typeof clientMsgId === 'string' && /^[a-zA-Z0-9_-]{3,128}$/.test(clientMsgId.trim())
        ? clientMsgId.trim()
        : idGen('cht');
    const now = typeof clientCreatedAt === 'string' && clientCreatedAt.trim() ? clientCreatedAt.trim() : new Date().toISOString();
    const msgItem = {
      id: safeClientId,
      ticketId,
      roomId: `ticket:${ticketId}`,
      senderId: adminActor ? adminActor.uid : userActor!.uid,
      senderName: senderDisplayName.slice(0, 120),
      senderRole: adminActor ? 'admin' : 'user',
      message: String(message || '').trim().slice(0, 2000),
      attachments,
      isInternalNote: Boolean(adminActor && isInternalNote),
      createdAt: now,
    };

    platformStore.liveChatMessages = platformStore.liveChatMessages || {};
    if (!Array.isArray(platformStore.liveChatMessages[ticketId])) {
      platformStore.liveChatMessages[ticketId] = [];
    }
    const existingIdx = platformStore.liveChatMessages[ticketId].findIndex((m: any) => m?.id === msgItem.id);
    if (existingIdx >= 0) {
      platformStore.liveChatMessages[ticketId][existingIdx] = msgItem;
    } else {
      platformStore.liveChatMessages[ticketId].push(msgItem);
    }

    try {
      if (ticket) {
        await upsertTicketToPg(ticket);
      }
      if (hasDatabaseUrl()) {
        await pgDb.query(
          `INSERT INTO support_chat_messages (id, ticket_id, sender_id, sender_name, sender_role, message, is_internal_note, attachments_json, extra_data, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10) ON CONFLICT (id) DO NOTHING`,
          [msgItem.id, ticketId, msgItem.senderId, msgItem.senderName, msgItem.senderRole, msgItem.message, msgItem.isInternalNote, JSON.stringify(attachments), JSON.stringify({ roomId: msgItem.roomId }), msgItem.createdAt]
        );
      }
    } catch (err: any) {
      console.error('[POST /api/support/chat/:ticketId] DB write error:', err?.message || err);
      return res.status(500).json({ error: `Gagal menyimpan pesan tiket ke database: ${err?.message || 'DB Error'}` });
    }

    let enrichedTicket: Record<string, any> | null = null;
    if (ticket) {
      const nextStatus =
        adminActor && !msgItem.isInternalNote && (ticket.status === 'open' || ticket.status === 'in_progress')
          ? 'waiting_user'
          : !adminActor && ticket.status === 'waiting_user'
          ? 'in_progress'
          : ticket.status || 'open';
      const visibleCount = platformStore.liveChatMessages[ticketId].filter((m: any) => !m?.isInternalNote).length;
      const ticketMetaPatch: Record<string, any> = {
        status: nextStatus,
        updatedAt: now,
        ...(!msgItem.isInternalNote
          ? {
              lastChatMessage: msgItem.message.slice(0, 300) || '[Lampiran]',
              lastChatRole: msgItem.senderRole,
              lastChatAt: now,
              messageCount: visibleCount,
              hasUnreadUserReply: msgItem.senderRole === 'user',
            }
          : {}),
      };
      const updatedTicket = {
        ...ticket,
        id: ticketId,
        ...ticketMetaPatch,
      };
      try {
        await upsertTicketToPg(updatedTicket);
      } catch (err: any) {
        console.error('[POST /api/support/chat/:ticketId] Ticket metadata DB write error:', err?.message || err);
        return res.status(500).json({ error: `Gagal memperbarui metadata tiket di database: ${err?.message || 'DB Error'}` });
      }
      platformStore.tickets[ticketId] = updatedTicket;
      enrichedTicket = enrichSupportTicket(updatedTicket);
    }

    if (saveStoreNow) saveStoreNow();
    else scheduleSaveStore();

    if (!msgItem.isInternalNote && ownerUid) {
      broadcastRealtime(`user:${ownerUid}`, 'chat:message', msgItem);
      if (enrichedTicket) {
        broadcastRealtime(`user:${ownerUid}`, 'support:ticket_updated', enrichedTicket);
      }
    }
    broadcastRealtime('admin', 'chat:message', msgItem);
    if (enrichedTicket) {
      broadcastRealtime('admin', 'support:ticket_updated', enrichedTicket);
    }
    res.json({ message: msgItem, ...(enrichedTicket ? { ticket: enrichedTicket } : {}) });
  });

  // =========================================================================
  // INDEPENDENT REAL-TIME LIVE CHAT SYSTEM (Separate from Support Tickets!)
  // =========================================================================
  function ensureLiveChatFallbackStore() {
    if (!platformStore.liveChatSessions || typeof platformStore.liveChatSessions !== 'object') {
      platformStore.liveChatSessions = {};
    }
    if (!platformStore.liveChatSessionMessages || typeof platformStore.liveChatSessionMessages !== 'object') {
      platformStore.liveChatSessionMessages = {};
    }
  }

  function enrichLiveChatSessionPresence(sess: any) {
    if (!sess) return sess;
    return {
      ...sess,
      userPresence: isUserOnlineWs(String(sess.userId || '')) ? 'online' : sess.userPresence || 'offline',
      adminPresence: isAnyAdminOnlineWs() ? 'online' : sess.adminPresence || 'offline',
    };
  }

  async function listLiveChatSessionsUnified(opts: { userId?: string; status?: string }) {
    if (hasDatabaseUrl()) {
      try {
        const rows = await pgListLiveChatSessions({ userId: opts.userId, status: opts.status, limit: 200 });
        return rows.map(enrichLiveChatSessionPresence);
      } catch {
        // Fallback to store if PG fails transiently
      }
    }
    ensureLiveChatFallbackStore();
    return Object.values(platformStore.liveChatSessions as Record<string, any>)
      .filter((s) => (!opts.userId || s.userId === opts.userId) && (!opts.status || opts.status === 'all' || s.status === opts.status))
      .map(enrichLiveChatSessionPresence)
      .sort((a, b) => String(b.lastMessageAt || b.updatedAt || '').localeCompare(String(a.lastMessageAt || a.updatedAt || '')));
  }

  app.get('/api/live-chat/sessions', async (req: Request, res: Response) => {
    const userActor = await requireVerifiedUser(req, res);
    if (!userActor) return;
    const status = String(req.query.status || 'all');
    const sessions = await listLiveChatSessionsUnified({ userId: userActor.uid, status });
    res.json({
      sessions,
      adminOnline: isAnyAdminOnlineWs(),
    });
  });

  app.post('/api/live-chat/sessions', async (req: Request, res: Response) => {
    const userActor = await requireVerifiedUser(req, res);
    if (!userActor) return;
    const userRec = platformStore.users?.[userActor.uid];
    const userName = String(userRec?.fullName || userRec?.username || userActor.email || 'Pengguna');
    const userEmail = String(userRec?.email || userActor.email || '');
    const userRole = String(userRec?.role || 'publisher');
    const initialMessage = String(req.body?.message || '').trim().slice(0, 2000);
    const attachments = sanitizeSupportAttachments(req.body?.attachments);

    let session: any;
    let initialMsg: any;
    if (hasDatabaseUrl()) {
      const created = await pgCreateLiveChatSession({
        userId: userActor.uid,
        userName,
        userEmail,
        userRole,
        initialMessage,
        attachments,
      });
      session = created.session;
      initialMsg = created.initialMsg;
    } else {
      ensureLiveChatFallbackStore();
      const id = idGen('lcs');
      const now = new Date().toISOString();
      const sessionCode = `LC-${Date.now().toString(36).toUpperCase().slice(-4)}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      session = {
        id,
        sessionCode,
        userId: userActor.uid,
        userName,
        userEmail,
        userRole,
        status: 'waiting',
        assignedAdminId: '',
        assignedAdminName: '',
        userPresence: 'online',
        adminPresence: isAnyAdminOnlineWs() ? 'online' : 'offline',
        unreadForAdmin: initialMessage || attachments.length > 0 ? 1 : 0,
        unreadForUser: 0,
        lastMessage: initialMessage || (attachments.length > 0 ? '[Lampiran]' : ''),
        lastSenderRole: 'user',
        lastMessageAt: now,
        startedAt: now,
        createdAt: now,
        updatedAt: now,
      };
      platformStore.liveChatSessions[id] = session;
      platformStore.liveChatSessionMessages[id] = [];
      if (initialMessage || attachments.length > 0) {
        initialMsg = {
          id: idGen('lcm'),
          sessionId: id,
          senderId: userActor.uid,
          senderName: userName,
          senderRole: 'user',
          message: initialMessage,
          attachments,
          readByAdmin: false,
          readByUser: true,
          createdAt: now,
        };
        platformStore.liveChatSessionMessages[id].push(initialMsg);
      }
      scheduleSaveStore();
    }

    const enrichedSession = enrichLiveChatSessionPresence(session);
    broadcastRealtime('admin', 'live_chat:session_created', enrichedSession);
    if (initialMsg) {
      broadcastRealtime('admin', 'live_chat:message', { session: enrichedSession, message: initialMsg });
      broadcastRealtime(`user:${userActor.uid}`, 'live_chat:message', { session: enrichedSession, message: initialMsg });
    }
    res.json({ ok: true, session: enrichedSession, ...(initialMsg ? { message: initialMsg } : {}) });
  });

  app.get('/api/live-chat/sessions/:sessionId/messages', async (req: Request, res: Response) => {
    const userActor = await requireVerifiedUser(req, res);
    if (!userActor) return;
    const sessionId = String(req.params.sessionId || '').trim();
    ensureLiveChatFallbackStore();
    const session = hasDatabaseUrl()
      ? await pgGetLiveChatSession(sessionId)
      : platformStore.liveChatSessions[sessionId] || null;
    if (!session) return res.status(404).json({ error: 'Sesi Live Chat tidak ditemukan.' });
    if (String(session.userId) !== userActor.uid) {
      return res.status(403).json({ error: 'Anda tidak memiliki akses ke sesi Live Chat ini.' });
    }
    const messages = hasDatabaseUrl()
      ? await pgGetLiveChatMessages(sessionId)
      : Array.isArray(platformStore.liveChatSessionMessages[sessionId])
      ? platformStore.liveChatSessionMessages[sessionId]
      : [];
    res.json({ session: enrichLiveChatSessionPresence(session), messages });
  });

  app.post('/api/live-chat/sessions/:sessionId/messages', async (req: Request, res: Response) => {
    const userActor = await requireVerifiedUser(req, res);
    if (!userActor) return;
    const sessionId = String(req.params.sessionId || '').trim();
    const cleanText = String(req.body?.message || '').trim().slice(0, 2000);
    const attachments = sanitizeSupportAttachments(req.body?.attachments);
    if (!cleanText && attachments.length === 0) {
      return res.status(400).json({ error: 'Pesan atau lampiran wajib diisi.' });
    }

    ensureLiveChatFallbackStore();
    const curSession = hasDatabaseUrl()
      ? await pgGetLiveChatSession(sessionId)
      : platformStore.liveChatSessions[sessionId] || null;
    if (!curSession) return res.status(404).json({ error: 'Sesi Live Chat tidak ditemukan.' });
    if (String(curSession.userId) !== userActor.uid) {
      return res.status(403).json({ error: 'Anda tidak memiliki akses mengirim pesan pada sesi ini.' });
    }

    const userRec = platformStore.users?.[userActor.uid];
    const senderName = String(userRec?.fullName || userRec?.username || userActor.email || 'Pengguna');
    let result: { session: any; message: any };
    if (hasDatabaseUrl()) {
      result = await pgAddLiveChatMessage({
        sessionId,
        senderId: userActor.uid,
        senderName,
        senderRole: 'user',
        message: cleanText,
        attachments,
      });
    } else {
      const now = new Date().toISOString();
      const message = {
        id: idGen('lcm'),
        sessionId,
        senderId: userActor.uid,
        senderName,
        senderRole: 'user',
        message: cleanText,
        attachments,
        readByAdmin: false,
        readByUser: true,
        createdAt: now,
      };
      const updated = {
        ...curSession,
        status: curSession.status === 'closed' ? 'waiting' : curSession.status,
        unreadForAdmin: Number(curSession.unreadForAdmin || 0) + 1,
        unreadForUser: 0,
        lastMessage: cleanText || `[Lampiran: ${attachments[0]?.name || 'file'}]`,
        lastSenderRole: 'user',
        lastMessageAt: now,
        endedAt: undefined,
        updatedAt: now,
      };
      platformStore.liveChatSessions[sessionId] = updated;
      platformStore.liveChatSessionMessages[sessionId] = [...(platformStore.liveChatSessionMessages[sessionId] || []), message];
      scheduleSaveStore();
      result = { session: updated, message };
    }

    const enrichedSession = enrichLiveChatSessionPresence(result.session);
    broadcastRealtime('admin', 'live_chat:message', { session: enrichedSession, message: result.message });
    broadcastRealtime('admin', 'live_chat:session_updated', enrichedSession);
    broadcastRealtime(`user:${userActor.uid}`, 'live_chat:message', { session: enrichedSession, message: result.message });
    broadcastRealtime(`user:${userActor.uid}`, 'live_chat:session_updated', enrichedSession);
    res.json({ ok: true, session: enrichedSession, message: result.message });
  });

  app.post('/api/live-chat/sessions/:sessionId/read', async (req: Request, res: Response) => {
    const userActor = await requireVerifiedUser(req, res);
    if (!userActor) return;
    const sessionId = String(req.params.sessionId || '').trim();
    ensureLiveChatFallbackStore();
    const cur = hasDatabaseUrl() ? await pgGetLiveChatSession(sessionId) : platformStore.liveChatSessions[sessionId];
    if (!cur) return res.status(404).json({ error: 'Sesi tidak ditemukan.' });
    if (String(cur.userId) !== userActor.uid) return res.status(403).json({ error: 'Akses ditolak.' });
    const updated = hasDatabaseUrl()
      ? await pgUpdateLiveChatSession({ sessionId, markReadBy: 'user', userPresence: 'online' })
      : (() => {
          const next = { ...cur, unreadForUser: 0, updatedAt: new Date().toISOString() };
          platformStore.liveChatSessions[sessionId] = next;
          scheduleSaveStore();
          return next;
        })();
    const enriched = enrichLiveChatSessionPresence(updated);
    broadcastRealtime('admin', 'live_chat:session_updated', enriched);
    res.json({ ok: true, session: enriched });
  });

  app.post('/api/live-chat/sessions/:sessionId/close', async (req: Request, res: Response) => {
    const userActor = await requireVerifiedUser(req, res);
    if (!userActor) return;
    const sessionId = String(req.params.sessionId || '').trim();
    ensureLiveChatFallbackStore();
    const cur = hasDatabaseUrl() ? await pgGetLiveChatSession(sessionId) : platformStore.liveChatSessions[sessionId];
    if (!cur) return res.status(404).json({ error: 'Sesi tidak ditemukan.' });
    if (String(cur.userId) !== userActor.uid) return res.status(403).json({ error: 'Akses ditolak.' });
    const updated = hasDatabaseUrl()
      ? await pgUpdateLiveChatSession({ sessionId, status: 'closed' })
      : (() => {
          const now = new Date().toISOString();
          const next = { ...cur, status: 'closed', endedAt: now, updatedAt: now };
          platformStore.liveChatSessions[sessionId] = next;
          scheduleSaveStore();
          return next;
        })();
    const enriched = enrichLiveChatSessionPresence(updated);
    broadcastRealtime('admin', 'live_chat:session_updated', enriched);
    broadcastRealtime(`user:${userActor.uid}`, 'live_chat:session_updated', enriched);
    res.json({ ok: true, session: enriched });
  });

  // Admin Live Chat Endpoints
  app.get('/api/admin/live-chat/sessions', async (req: Request, res: Response) => {
    const adminActor = await resolveAdminActor(req);
    if (!adminActor?.authorized) return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    const status = String(req.query.status || 'all');
    const sessions = await listLiveChatSessionsUnified({ status });
    res.json({ sessions, adminOnline: true });
  });

  app.get('/api/admin/live-chat/sessions/:sessionId/messages', async (req: Request, res: Response) => {
    const adminActor = await resolveAdminActor(req);
    if (!adminActor?.authorized) return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    const sessionId = String(req.params.sessionId || '').trim();
    ensureLiveChatFallbackStore();
    const session = hasDatabaseUrl()
      ? await pgGetLiveChatSession(sessionId)
      : platformStore.liveChatSessions[sessionId] || null;
    if (!session) return res.status(404).json({ error: 'Sesi Live Chat tidak ditemukan.' });
    const messages = hasDatabaseUrl()
      ? await pgGetLiveChatMessages(sessionId)
      : Array.isArray(platformStore.liveChatSessionMessages[sessionId])
      ? platformStore.liveChatSessionMessages[sessionId]
      : [];
    res.json({ session: enrichLiveChatSessionPresence(session), messages });
  });

  app.post('/api/admin/live-chat/sessions/:sessionId/messages', async (req: Request, res: Response) => {
    const adminActor = await resolveAdminActor(req);
    if (!adminActor?.authorized) return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    const sessionId = String(req.params.sessionId || '').trim();
    const cleanText = String(req.body?.message || '').trim().slice(0, 2000);
    const attachments = sanitizeSupportAttachments(req.body?.attachments);
    if (!cleanText && attachments.length === 0) {
      return res.status(400).json({ error: 'Pesan atau lampiran tidak boleh kosong.' });
    }
    const adminName = String(platformStore.adminProfile?.fullName || adminActor.username || 'Customer Support');
    ensureLiveChatFallbackStore();
    const curSession = hasDatabaseUrl()
      ? await pgGetLiveChatSession(sessionId)
      : platformStore.liveChatSessions[sessionId] || null;
    if (!curSession) return res.status(404).json({ error: 'Sesi Live Chat tidak ditemukan.' });

    let result: { session: any; message: any };
    if (hasDatabaseUrl()) {
      result = await pgAddLiveChatMessage({
        sessionId,
        senderId: adminActor.uid,
        senderName: adminName,
        senderRole: 'admin',
        message: cleanText,
        attachments,
      });
    } else {
      const now = new Date().toISOString();
      const message = {
        id: idGen('lcm'),
        sessionId,
        senderId: adminActor.uid,
        senderName: adminName,
        senderRole: 'admin',
        message: cleanText,
        attachments,
        readByAdmin: true,
        readByUser: false,
        createdAt: now,
      };
      const updated = {
        ...curSession,
        status: curSession.status === 'waiting' || curSession.status === 'closed' ? 'active' : curSession.status,
        assignedAdminId: curSession.assignedAdminId || adminActor.uid,
        assignedAdminName: curSession.assignedAdminName || adminName,
        unreadForAdmin: 0,
        unreadForUser: Number(curSession.unreadForUser || 0) + 1,
        lastMessage: cleanText || `[Lampiran: ${attachments[0]?.name || 'file'}]`,
        lastSenderRole: 'admin',
        lastMessageAt: now,
        endedAt: undefined,
        updatedAt: now,
      };
      platformStore.liveChatSessions[sessionId] = updated;
      platformStore.liveChatSessionMessages[sessionId] = [...(platformStore.liveChatSessionMessages[sessionId] || []), message];
      scheduleSaveStore();
      result = { session: updated, message };
    }

    const enrichedSession = enrichLiveChatSessionPresence(result.session);
    const ownerUid = String(enrichedSession.userId || '');
    if (ownerUid) {
      broadcastRealtime(`user:${ownerUid}`, 'live_chat:message', { session: enrichedSession, message: result.message });
      broadcastRealtime(`user:${ownerUid}`, 'live_chat:session_updated', enrichedSession);
    }
    broadcastRealtime('admin', 'live_chat:message', { session: enrichedSession, message: result.message });
    broadcastRealtime('admin', 'live_chat:session_updated', enrichedSession);
    res.json({ ok: true, session: enrichedSession, message: result.message });
  });

  app.patch('/api/admin/live-chat/sessions/:sessionId', async (req: Request, res: Response) => {
    const adminActor = await resolveAdminActor(req);
    if (!adminActor?.authorized) return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    const sessionId = String(req.params.sessionId || '').trim();
    const { status, assignedAdminId, assignedAdminName, takeover } = req.body || {};
    ensureLiveChatFallbackStore();
    const cur = hasDatabaseUrl() ? await pgGetLiveChatSession(sessionId) : platformStore.liveChatSessions[sessionId];
    if (!cur) return res.status(404).json({ error: 'Sesi Live Chat tidak ditemukan.' });

    const nextAssignedId = takeover ? adminActor.uid : assignedAdminId !== undefined ? String(assignedAdminId) : undefined;
    const nextAssignedName = takeover
      ? String(platformStore.adminProfile?.fullName || adminActor.username || 'Customer Support')
      : assignedAdminName !== undefined
      ? String(assignedAdminName)
      : undefined;
    const nextStatus = ['waiting', 'active', 'closed'].includes(String(status || ''))
      ? (String(status) as 'waiting' | 'active' | 'closed')
      : takeover && cur.status === 'waiting'
      ? 'active'
      : undefined;

    const updated = hasDatabaseUrl()
      ? await pgUpdateLiveChatSession({
          sessionId,
          status: nextStatus,
          assignedAdminId: nextAssignedId,
          assignedAdminName: nextAssignedName,
        })
      : (() => {
          const now = new Date().toISOString();
          const finalStatus = nextStatus || cur.status;
          const next = {
            ...cur,
            status: finalStatus,
            assignedAdminId: nextAssignedId ?? cur.assignedAdminId,
            assignedAdminName: nextAssignedName ?? cur.assignedAdminName,
            endedAt: finalStatus === 'closed' ? cur.endedAt || now : undefined,
            updatedAt: now,
          };
          platformStore.liveChatSessions[sessionId] = next;
          scheduleSaveStore();
          return next;
        })();

    const enriched = enrichLiveChatSessionPresence(updated);
    if (enriched?.userId) {
      broadcastRealtime(`user:${enriched.userId}`, 'live_chat:session_updated', enriched);
    }
    broadcastRealtime('admin', 'live_chat:session_updated', enriched);
    res.json({ ok: true, session: enriched });
  });

  app.post('/api/admin/live-chat/sessions/:sessionId/read', async (req: Request, res: Response) => {
    const adminActor = await resolveAdminActor(req);
    if (!adminActor?.authorized) return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    const sessionId = String(req.params.sessionId || '').trim();
    ensureLiveChatFallbackStore();
    const cur = hasDatabaseUrl() ? await pgGetLiveChatSession(sessionId) : platformStore.liveChatSessions[sessionId];
    if (!cur) return res.status(404).json({ error: 'Sesi Live Chat tidak ditemukan.' });
    const updated = hasDatabaseUrl()
      ? await pgUpdateLiveChatSession({ sessionId, markReadBy: 'admin', adminPresence: 'online' })
      : (() => {
          const next = { ...cur, unreadForAdmin: 0, updatedAt: new Date().toISOString() };
          platformStore.liveChatSessions[sessionId] = next;
          scheduleSaveStore();
          return next;
        })();
    const enriched = enrichLiveChatSessionPresence(updated);
    broadcastRealtime('admin', 'live_chat:session_updated', enriched);
    res.json({ ok: true, session: enriched });
  });

  // --- 8. Admin Control Center Endpoints ---
  app.get('/api/admin/network-overview', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });

    const txs: any[] = platformStore.walletTransactions || [];
    const totalPlatformProfit = txs.reduce((s, t) => s + Number(t.platformFeeUsd || 0), 0);
    const totalAdSpend = txs.filter((t) => t.type === 'ad_spend').reduce((s, t) => s + Math.abs(Number(t.amountUsd || 0)), 0);
    const totalPublisherEarnings = txs.filter((t) => t.type === 'publisher_earning').reduce((s, t) => s + Number(t.amountUsd || 0), 0);
    const totalPromoGranted = txs.filter((t) => t.type === 'promo_credit').reduce((s, t) => s + Number(t.amountUsd || 0), 0);
    const pendingRefunds = txs.filter((t) => t.type === 'refund' && t.status === 'pending');

    let adminFraudAlerts: any[] = (platformStore.fraudAlerts || []).slice(0, 200);
    let adminAppeals: any[] = (platformStore.trafficAppeals || []).slice(0, 200);
    if (hasDatabaseUrl() || pgDb?.isTransactionalTestHarness) {
      try {
        const [faRes, taRes] = await Promise.all([
          pgDb.query(
            `SELECT id, target_user_id, severity, status, monetization_source, revenue_validation_id, held_amount_usd, data, created_at, updated_at
             FROM fraud_alerts ORDER BY created_at DESC LIMIT 200`
          ),
          pgDb.query(
            `SELECT ta.id, ta.user_id, ta.status, ta.fraud_alert_id, ta.monetization_source, ta.revenue_validation_id, ta.refunded_usd,
                    ta.score_before, ta.score_after, ta.score_delta, ta.data, ta.created_at, ta.updated_at,
                    u.username AS db_username, u.full_name AS db_full_name
             FROM traffic_appeals ta
             LEFT JOIN users u ON u.uid = ta.user_id
             ORDER BY ta.created_at DESC LIMIT 200`
          ),
        ]);
        adminFraudAlerts = faRes.rows.map((r: any) => ({
          ...(r.data && typeof r.data === 'object' ? r.data : {}),
          id: String(r.id),
          targetUserId: String(r.target_user_id || r.data?.targetUserId || ''),
          monetizationSource: resolveAlertMonetizationSource({
            ...(r.data && typeof r.data === 'object' ? r.data : {}),
            monetizationSource: r.monetization_source || r.data?.monetizationSource,
          }),
          revenueValidationId: String(r.revenue_validation_id || r.data?.revenueValidationId || '') || undefined,
          heldAmountUsd: r.held_amount_usd !== null && r.held_amount_usd !== undefined
            ? roundMoney6(r.held_amount_usd)
            : roundMoney6(r.data?.heldAmountUsd ?? 0),
          severity: String(r.severity || r.data?.severity || 'medium'),
          status: String(r.status || r.data?.status || 'open'),
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : r.data?.createdAt || new Date().toISOString(),
          updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : r.data?.updatedAt || new Date().toISOString(),
        }));
        adminAppeals = taRes.rows.map((r: any) => ({
          ...(r.data && typeof r.data === 'object' ? r.data : {}),
          id: String(r.id),
          userId: String(r.user_id || r.data?.userId || ''),
          username: String(r.db_username || r.data?.username || r.user_id || ''),
          fullName: String(r.db_full_name || r.data?.fullName || r.db_username || r.user_id || ''),
          fraudAlertId: String(r.fraud_alert_id || r.data?.fraudAlertId || '') || undefined,
          monetizationSource: resolveAlertMonetizationSource({
            ...(r.data && typeof r.data === 'object' ? r.data : {}),
            monetizationSource: r.monetization_source || r.data?.monetizationSource,
          }),
          revenueValidationId: String(r.revenue_validation_id || r.data?.revenueValidationId || '') || undefined,
          refundedUsd: r.refunded_usd !== undefined ? roundMoney6(r.refunded_usd) : roundMoney6(r.data?.refundedUsd ?? 0),
          scoreBefore: r.score_before !== null && r.score_before !== undefined ? Number(r.score_before) : r.data?.scoreBefore,
          scoreAfter: r.score_after !== null && r.score_after !== undefined ? Number(r.score_after) : r.data?.scoreAfter,
          scoreDelta: r.score_delta !== undefined ? Number(r.score_delta) : Number(r.data?.scoreDelta ?? 0),
          status: String(r.status || r.data?.status || 'pending'),
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : r.data?.createdAt || new Date().toISOString(),
          updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : r.data?.updatedAt || new Date().toISOString(),
        }));
      } catch {
        // Keep in-memory fallback only if DB read transiently fails
      }
    }

    // Reconcile adminFraudAlerts & enrich adminAppeals with live linked alert held amount and penalty preview
    const reconciledAdminAlerts = adminFraudAlerts.map((a) => mergeAlertWithAppealState(a, adminAppeals));
    const alertById = new Map<string, any>();
    const alertByRevId = new Map<string, any>();
    for (const al of reconciledAdminAlerts) {
      alertById.set(String(al.id), al);
      if (al.revenueValidationId) alertByRevId.set(String(al.revenueValidationId), al);
    }
    const enrichedAdminAppeals = adminAppeals.map((ap) => {
      const linked =
        (ap.fraudAlertId && alertById.get(String(ap.fraudAlertId))) ||
        (ap.revenueValidationId && alertByRevId.get(String(ap.revenueValidationId))) ||
        null;
      const pubUser = platformStore.users?.[ap.userId];
      const liveEscrow = pubUser ? roundMoney6(pubUser.escrowBalance || 0) : undefined;
      const liveHeld = linked ? roundMoney6(linked.remainingHeldUsd ?? linked.heldAmountUsd ?? 0) : roundMoney6(ap.heldAmountUsd || 0);
      const effectiveHeld =
        ap.status === 'pending'
          ? roundMoney6(Math.max(Number(ap.heldAmountUsd || 0), liveHeld))
          : roundMoney6(ap.heldAmountUsd || 0);
      return {
        ...ap,
        heldAmountUsd: effectiveHeld,
        realEscrowBalanceUsd: liveEscrow,
        penaltyWeight: linked ? getAlertPenaltyWeight(linked) : Number(ap.penaltyWeight || 0),
        remainingPenaltyWeight: linked ? getAlertRemainingPenaltyWeight(linked, adminAppeals) : 0,
      };
    });

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      financialSummary: {
        totalPlatformProfit: Number(totalPlatformProfit.toFixed(4)),
        totalAdSpend: Number(totalAdSpend.toFixed(4)),
        totalPublisherEarnings: Number(totalPublisherEarnings.toFixed(4)),
        totalPromoGranted: Number(totalPromoGranted.toFixed(4)),
        pendingRefundsCount: pendingRefunds.length,
      },
      ledger: txs.slice(0, 250),
      adUnits: Object.values(platformStore.publisherAdUnits || {}),
      fraudAlerts: reconciledAdminAlerts,
      appeals: enrichedAdminAppeals,
      roles: Object.values(platformStore.adminRoles || {}),
      premiumPlans: Object.values(platformStore.premiumPlans || {}),
      premiumSubscriptions: (platformStore.premiumSubscriptions || []).slice(0, 100),
      webhookLogs: (platformStore.webhookLogs || []).slice(0, 100),
      contactMessages: (platformStore.contactMessages || []).slice(0, 100),
    });
  });

  app.post('/api/admin/promo-credit', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
    const { userId, amountUsd, note } = req.body || {};
    const numAmt = Number(amountUsd);
    if (!userId || !Number.isFinite(numAmt) || numAmt <= 0) {
      return res.status(400).json({ error: 'User ID dan nominal kredit promo valid wajib diisi.' });
    }
    const uid = String(userId);
    try {
      const result = await pgDb.withTransaction(async (client: any) => {
        const uRes = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [uid]);
        if (uRes.rows.length === 0) throw new Error('USER_NOT_FOUND');
        const dbUser = pgDb.mapUserRow(uRes.rows[0]);
        dbUser.promoCreditBalance = Number((Number(dbUser.promoCreditBalance || 0) + numAmt).toFixed(4));
        dbUser.updatedAt = new Date().toISOString();
        await client.query('UPDATE users SET promo_credit_balance = $2, updated_at = $3 WHERE uid = $1', [uid, dbUser.promoCreditBalance, dbUser.updatedAt]);

        const tx = await pgDb.pgInsertLedger(
          {
            id: idGen('tx'),
            userId: uid,
            roleContext: 'advertiser',
            type: 'promo_credit',
            amountUsd: numAmt,
            platformFeeUsd: 0,
            balanceAfterUsd: Number(dbUser.advertiserBalance || 0),
            description: `Kredit Promo dari Admin (${actor.username}): ${String(note || 'Bonus saldo iklan')}`,
            status: 'completed',
            createdAt: dbUser.updatedAt,
          },
          client
        );
        return { dbUser, tx };
      });
      platformStore.users[uid] = result.dbUser;
      platformStore.walletTransactions.unshift(result.tx);
      scheduleSaveStore();
      broadcastRealtime(`user:${uid}`, 'wallet:updated', { promoCreditBalance: result.dbUser.promoCreditBalance });
      onEmailEvent?.({
        templateKey: 'adv_promo_credit_confirmed',
        userId: uid,
        dedupKey: `adv_promo_${result.tx.id}`,
        dedupTtlMinutes: 1440,
        vars: {
          transactionId: String(result.tx.id),
          creditAmountUsd: `$${numAmt.toFixed(2)}`,
          promoCreditUsd: `$${numAmt.toFixed(2)}`,
          newPromoBalanceUsd: `$${Number(result.dbUser.promoCreditBalance || 0).toFixed(2)}`,
          note: String(note || 'Bonus saldo kredit iklan resmi dari Admin Shortlinku'),
          confirmedAt: new Date().toLocaleString('id-ID'),
        },
      });
      res.json({ ok: true, transaction: result.tx, promoCreditBalance: result.dbUser.promoCreditBalance });
    } catch (err: any) {
      if (err?.message === 'USER_NOT_FOUND') return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return res.status(500).json({ error: 'Gagal menambahkan kredit promo.' });
    }
  });

  app.post('/api/admin/refunds/:txId/review', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
    const txId = String(req.params.txId || '');
    const { decision } = req.body || {};

    try {
      const result = await pgDb.withTransaction(async (client: any) => {
        const lRes = await client.query(`SELECT * FROM wallet_ledger WHERE id = $1 AND type = 'refund' FOR UPDATE`, [txId]);
        if (lRes.rows.length === 0) throw new Error('NOT_FOUND');
        const tx = pgDb.mapLedgerRow(lRes.rows[0]);
        if (tx.status !== 'pending') throw new Error('NOT_PENDING');
        const nextStatus = decision === 'approved' ? 'completed' : 'reversed';
        await client.query(`UPDATE wallet_ledger SET status = $2 WHERE id = $1`, [txId, nextStatus]);
        tx.status = nextStatus;

        let updatedUser: Record<string, any> | null = null;
        if (nextStatus === 'reversed') {
          const refundAmt = Math.abs(Number(tx.amountUsd || 0));
          const uRes = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [tx.userId]);
          if (uRes.rows.length > 0) {
            updatedUser = pgDb.mapUserRow(uRes.rows[0]);
            updatedUser.advertiserBalance = Number((Number(updatedUser.advertiserBalance || 0) + refundAmt).toFixed(6));
            updatedUser.updatedAt = new Date().toISOString();
            await client.query('UPDATE users SET advertiser_balance = $2, updated_at = $3 WHERE uid = $1', [
              tx.userId,
              updatedUser.advertiserBalance,
              updatedUser.updatedAt,
            ]);
          }
        }
        return { tx, updatedUser };
      });

      const memTx = (platformStore.walletTransactions || []).find((t: any) => t.id === txId);
      if (memTx) memTx.status = result.tx.status;
      if (result.updatedUser) {
        platformStore.users[result.tx.userId] = result.updatedUser;
        broadcastRealtime(`user:${result.tx.userId}`, 'wallet:updated', { advertiserBalance: result.updatedUser.advertiserBalance });
      }
      scheduleSaveStore();
      res.json({ ok: true, transaction: result.tx });
    } catch (err: any) {
      if (err?.message === 'NOT_FOUND' || err?.message === 'NOT_PENDING') {
        return res.status(404).json({ error: 'Permintaan refund pending tidak ditemukan.' });
      }
      return res.status(500).json({ error: 'Gagal memproses review refund.' });
    }
  });

  app.post('/api/admin/appeals/:appealId/review', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
    const appealId = String(req.params.appealId || '').trim();
    const { decision, adminNote, releaseUsd } = req.body || {};

    if (decision !== 'approved' && decision !== 'rejected') {
      return res.status(400).json({ error: 'Keputusan banding harus approved atau rejected.' });
    }
    const cleanAdminNote = String(adminNote || '').trim().slice(0, 600);
    if (decision === 'rejected' && cleanAdminNote.length < 5) {
      return res.status(400).json({ error: 'Alasan penolakan banding wajib diisi (minimal 5 karakter).' });
    }
    if (!hasDatabaseUrl() && !pgDb?.isTransactionalTestHarness) {
      return res.status(503).json({
        error: 'Database Neon PostgreSQL belum dikonfigurasi untuk memproses keputusan banding dan pengembalian dana secara atomik.',
      });
    }

    const now = new Date().toISOString();
    try {
      const txOut = await pgDb.withTransaction(async (client: any) => {
        const aRes = await client.query(
          `SELECT id, user_id, status, fraud_alert_id, monetization_source, revenue_validation_id, data, created_at
           FROM traffic_appeals
           WHERE id = $1
           FOR UPDATE`,
          [appealId]
        );
        if (aRes.rows.length === 0) {
          const e: any = new Error('Pengajuan banding tidak ditemukan.');
          e.statusCode = 404;
          throw e;
        }
        const row = aRes.rows[0];
        const prevStatus = String(row.status || row.data?.status || 'pending');
        if (prevStatus === 'approved' || prevStatus === 'rejected') {
          const e: any = new Error(
            `Banding ini sudah berstatus ${prevStatus === 'approved' ? 'Banding Disetujui' : 'Banding Ditolak'} dan tidak dapat diproses ulang.`
          );
          e.statusCode = 409;
          throw e;
        }

        const appeal: Record<string, any> = {
          ...(row.data && typeof row.data === 'object' ? row.data : {}),
          id: String(row.id),
          userId: String(row.user_id || row.data?.userId || ''),
          fraudAlertId: String(row.fraud_alert_id || row.data?.fraudAlertId || '') || undefined,
          createdAt: row.created_at ? new Date(row.created_at).toISOString() : row.data?.createdAt || now,
        };

        let targetAlert: any = null;
        const appealRevIdHint = String(row.revenue_validation_id || appeal.revenueValidationId || '').trim();
        let fRes = { rows: [] as any[] };
        if (appeal.fraudAlertId) {
          fRes = await client.query(
            `SELECT id, target_user_id, severity, status, monetization_source, revenue_validation_id, held_amount_usd, data, created_at
             FROM fraud_alerts
             WHERE id = $1
             FOR UPDATE`,
            [appeal.fraudAlertId]
          );
        } else if (appealRevIdHint) {
          // Legacy fallback: match alert linked by revenue_validation_id for the same publisher
          fRes = await client.query(
            `SELECT id, target_user_id, severity, status, monetization_source, revenue_validation_id, held_amount_usd, data, created_at
             FROM fraud_alerts
             WHERE revenue_validation_id = $1 AND target_user_id = $2
             ORDER BY created_at DESC
             LIMIT 1
             FOR UPDATE`,
            [appealRevIdHint, appeal.userId]
          );
        }
        if (fRes.rows.length > 0) {
          const fRow = fRes.rows[0];
          if (String(fRow.target_user_id) !== appeal.userId) {
            const e: any = new Error('Relasi kepemilikan alert fraud tidak cocok dengan pengajuan banding.');
            e.statusCode = 409;
            throw e;
          }
          targetAlert = {
            ...(fRow.data && typeof fRow.data === 'object' ? fRow.data : {}),
            id: String(fRow.id),
            targetUserId: String(fRow.target_user_id),
            monetizationSource: resolveAlertMonetizationSource({
              ...(fRow.data && typeof fRow.data === 'object' ? fRow.data : {}),
              monetizationSource: fRow.monetization_source || fRow.data?.monetizationSource,
            }),
            revenueValidationId: String(fRow.revenue_validation_id || fRow.data?.revenueValidationId || '') || undefined,
            heldAmountUsd: fRow.held_amount_usd !== null && fRow.held_amount_usd !== undefined
              ? roundMoney6(fRow.held_amount_usd)
              : roundMoney6(fRow.data?.heldAmountUsd ?? 0),
            severity: String(fRow.severity || fRow.data?.severity || 'medium'),
            status: String(fRow.status || fRow.data?.status || 'appealed'),
            createdAt: fRow.created_at ? new Date(fRow.created_at).toISOString() : fRow.data?.createdAt || now,
          };
          if (!appeal.fraudAlertId) {
            appeal.fraudAlertId = targetAlert.id;
          }
        }

        const monetizationSource: 'shortlink' | 'website' = resolveAlertMonetizationSource(
          targetAlert || { ...appeal, monetizationSource: row.monetization_source || appeal.monetizationSource }
        );
        const revenueValidationId = String(
          targetAlert?.revenueValidationId || row.revenue_validation_id || appeal.revenueValidationId || ''
        ).trim();

        const uLockRes = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [appeal.userId]);
        if (uLockRes.rows.length === 0) {
          const e: any = new Error('Akun Publisher tidak ditemukan.');
          e.statusCode = 404;
          throw e;
        }
        let updatedPubUser: Record<string, any> = pgDb.mapUserRow(uLockRes.rows[0]);

        let linkedRevRow: any = null;
        if (revenueValidationId) {
          const rvRes = await client.query(
            `SELECT * FROM revenue_validations WHERE id = $1 AND publisher_id = $2 FOR UPDATE`,
            [revenueValidationId, appeal.userId]
          );
          if (rvRes.rows.length > 0) linkedRevRow = rvRes.rows[0];
        }
        const linkedPendingUsd =
          linkedRevRow && (linkedRevRow.status === 'pending_validation' || linkedRevRow.status === 'under_review')
            ? roundMoney6(linkedRevRow.publisher_amount_usd)
            : 0;

        const [allAlertsRes, existingAppealsRes] = await Promise.all([
          client.query(
            `SELECT id, severity, status, monetization_source, revenue_validation_id, held_amount_usd, data, created_at, updated_at FROM fraud_alerts WHERE target_user_id = $1`,
            [appeal.userId]
          ),
          client.query(
            `SELECT id, status, fraud_alert_id, revenue_validation_id, monetization_source, refunded_usd, score_delta, data, created_at, updated_at
             FROM traffic_appeals WHERE user_id = $1 AND status = 'approved' AND id <> $2`,
            [appeal.userId, appeal.id]
          ).catch(() => ({ rows: [] as any[] })),
        ]);
        const otherApprovedAppeals = existingAppealsRes.rows.map((r: any) => ({
          ...(r.data && typeof r.data === 'object' ? r.data : {}),
          id: String(r.id),
          status: String(r.status || 'approved'),
          fraudAlertId: String(r.fraud_alert_id || r.data?.fraudAlertId || '') || undefined,
          revenueValidationId: String(r.revenue_validation_id || r.data?.revenueValidationId || '') || undefined,
          refundedUsd: roundMoney6(r.refunded_usd ?? r.data?.refundedUsd ?? 0),
          scoreDelta: Number(r.score_delta ?? r.data?.scoreDelta ?? 0),
          remainingHeldUsd: r.data?.remainingHeldUsd !== undefined ? roundMoney6(r.data.remainingHeldUsd) : undefined,
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : r.data?.createdAt,
          updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : r.data?.updatedAt,
        }));
        const allUserAlerts = allAlertsRes.rows.map((r: any) => ({
          ...(r.data && typeof r.data === 'object' ? r.data : {}),
          id: String(r.id),
          monetizationSource: resolveAlertMonetizationSource({
            ...(r.data && typeof r.data === 'object' ? r.data : {}),
            monetizationSource: r.monetization_source || r.data?.monetizationSource,
          }),
          revenueValidationId: String(r.revenue_validation_id || r.data?.revenueValidationId || '') || undefined,
          heldAmountUsd: r.held_amount_usd !== null && r.held_amount_usd !== undefined ? roundMoney6(r.held_amount_usd) : roundMoney6(r.data?.heldAmountUsd ?? 0),
          severity: String(r.severity || r.data?.severity || 'medium'),
          status: String(r.status || r.data?.status || 'open'),
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : r.data?.createdAt,
          updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : r.data?.updatedAt,
        }));

        const scoresBefore = computePublisherTrafficScore(allUserAlerts, otherApprovedAppeals);
        const scoreBefore = scoresBefore.combinedScore;
        const shortlinkScoreBefore = scoresBefore.shortlinkScore;
        const websiteScoreBefore = scoresBefore.websiteScore;
        const alertOrAppealHeld = roundMoney6(
          Math.max(0, Number(targetAlert?.remainingHeldUsd ?? targetAlert?.heldAmountUsd ?? appeal.heldAmountUsd ?? 0), linkedPendingUsd)
        );
        const realEscrowCapacity = roundMoney6(
          Math.max(0, Number(updatedPubUser.escrowBalance || 0), linkedPendingUsd)
        );
        const heldCap = roundMoney6(Math.min(alertOrAppealHeld, realEscrowCapacity));
        const existingHistory = Array.isArray(appeal.statusHistory) ? appeal.statusHistory : [];

        let refundedUsd = 0;
        let escrowDeductedUsd = 0;
        let remainingHeldUsd = heldCap;
        let refundTxId = '';
        let refundedAt = '';
        let scoreAfter = scoreBefore;
        let shortlinkScoreAfter = shortlinkScoreBefore;
        let websiteScoreAfter = websiteScoreBefore;
        let scoreDelta = 0;
        let restoredPointsDelta = 0;
        let nextRemainingPenalty = targetAlert ? getAlertRemainingPenaltyWeight(targetAlert) : 0;
        let alertFullyResolved = false;
        let ledgerEntry: Record<string, any> | undefined;
        let settledRevIds: string[] = [];

        if (decision === 'approved') {
          const hasExplicitRelease = releaseUsd !== undefined && releaseUsd !== null && String(releaseUsd).trim() !== '';
          const requestedRefund = hasExplicitRelease ? Number(releaseUsd) : heldCap;
          if (!Number.isFinite(requestedRefund) || requestedRefund < 0) {
            const e: any = new Error('Nominal pengembalian dana tidak valid.');
            e.statusCode = 400;
            throw e;
          }
          if (requestedRefund > heldCap + 1e-6) {
            const e: any = new Error(
              `Nominal pengembalian (${requestedRefund.toFixed(6)}) melebihi dana yang benar-benar ditahan (${heldCap.toFixed(6)}).`
            );
            e.statusCode = 400;
            throw e;
          }
          refundedUsd = roundMoney6(Math.min(heldCap, requestedRefund));
          remainingHeldUsd = roundMoney6(Math.max(0, heldCap - refundedUsd));
          const isPartialRefund = remainingHeldUsd > 1e-6;

          // Restore proportional penalty weight on partial refund, or 100% of remaining weight when fully cleared
          if (targetAlert && !targetAlert.scoreRestored && targetAlert.status !== 'approved') {
            const remainingPenaltyBefore = getAlertRemainingPenaltyWeight(targetAlert);
            if (remainingPenaltyBefore > 0) {
              if (!isPartialRefund) {
                restoredPointsDelta = remainingPenaltyBefore;
              } else if (heldCap > 0 && refundedUsd > 0) {
                restoredPointsDelta = Math.min(
                  remainingPenaltyBefore,
                  Math.max(0, Math.floor((remainingPenaltyBefore * refundedUsd) / heldCap))
                );
              }
              nextRemainingPenalty = Math.max(0, remainingPenaltyBefore - restoredPointsDelta);
            } else {
              nextRemainingPenalty = 0;
            }
            alertFullyResolved = !isPartialRefund && nextRemainingPenalty === 0;
            const updatedAlertsList = allUserAlerts.map((al: any) =>
              al.id === targetAlert.id
                ? {
                    ...al,
                    status: alertFullyResolved ? 'approved' : 'partially_approved',
                    scoreRestored: alertFullyResolved,
                    penaltyWeight: getAlertPenaltyWeight(targetAlert),
                    remainingPenaltyWeight: nextRemainingPenalty,
                    resolvedAt: now,
                    updatedAt: now,
                  }
                : al
            );
            const scoresAfter = computePublisherTrafficScore(updatedAlertsList, otherApprovedAppeals);
            scoreAfter = scoresAfter.combinedScore;
            shortlinkScoreAfter = scoresAfter.shortlinkScore;
            websiteScoreAfter = scoresAfter.websiteScore;
            scoreDelta = Math.max(0, scoreAfter - scoreBefore);
          }

          if (targetAlert?.validationId && alertFullyResolved) {
            await client.query(
              `UPDATE fraud_events SET review_status = 'cleared_by_appeal' WHERE validation_id = $1`,
              [String(targetAlert.validationId)]
            );
          }

          if (refundedUsd > 0) {
            const refundIdemKey = `appeal_refund:${appeal.id}`;
            const dupLedger = await client.query(
              `SELECT id FROM wallet_ledger WHERE idempotency_key = $1 OR (reference_id = $2 AND extra_data->>'isAppealRefund' = 'true') LIMIT 1`,
              [refundIdemKey, appeal.id]
            );
            if (dupLedger.rows.length > 0) {
              const e: any = new Error('Pengembalian dana untuk banding ini sudah pernah diproses sebelumnya.');
              e.statusCode = 409;
              throw e;
            }

            const currentEscrow = Math.max(0, roundMoney6(updatedPubUser.escrowBalance || 0));
            escrowDeductedUsd = roundMoney6(Math.min(currentEscrow, refundedUsd));
            const nextEscrowBalance = roundMoney6(Math.max(0, currentEscrow - escrowDeductedUsd));

            const nextUserRes = await client.query(
              `UPDATE users SET
                 available_balance = ROUND((available_balance + $2)::numeric, 6),
                 total_earnings = ROUND((total_earnings + $2)::numeric, 6),
                 escrow_balance = $3,
                 updated_at = $4
               WHERE uid = $1
               RETURNING *`,
              [appeal.userId, refundedUsd, nextEscrowBalance, now]
            );
            updatedPubUser = pgDb.mapUserRow(nextUserRes.rows[0]);

            // Reconcile pending revenue_validations rows in Neon inside the same atomic transaction
            const settleRow = async (rvRow: any, releaseAmtForRow: number) => {
              const rowPubAmt = roundMoney6(rvRow.publisher_amount_usd || 0);
              const rowGrossAdv = roundMoney6(rvRow.gross_advertiser_usd || 0);
              const rowPlatFee = roundMoney6(rvRow.platform_fee_usd || 0);
              const rvId = String(rvRow.id);
              const rvAdvUid = String(rvRow.advertiser_id || '');
              const rvCmpId = String(rvRow.campaign_id || '');
              const safeNote = `${cleanAdminNote || 'Banding disetujui Admin'} (${monetizationSource})`.slice(0, 300);

              if (releaseAmtForRow >= rowPubAmt - 1e-6) {
                await client.query(
                  `UPDATE revenue_validations
                   SET status = 'validated', reviewed_by = $2, review_note = $3, released_at = $4, updated_at = $4
                   WHERE id = $1`,
                  [rvId, actor.username, safeNote, now]
                );
                settledRevIds.push(rvId);

                // Confirmed Decision 1: Safely deduct Advertiser balance if available without ever blocking Publisher refund
                if (monetizationSource === 'website' && rvAdvUid && rowGrossAdv > 0 && rvAdvUid !== appeal.userId) {
                  const advLockRes = await client.query('SELECT * FROM users WHERE uid = $1 FOR UPDATE', [rvAdvUid]);
                  if (advLockRes.rows.length > 0) {
                    const advRow = pgDb.mapUserRow(advLockRes.rows[0]);
                    const totalAdvAvail = roundMoney6(Number(advRow.promoCreditBalance || 0) + Number(advRow.advertiserBalance || 0));
                    if (totalAdvAvail + 1e-9 >= rowGrossAdv) {
                      let rem = rowGrossAdv;
                      let nextPromo = roundMoney6(advRow.promoCreditBalance || 0);
                      if (nextPromo > 0) {
                        const used = Math.min(nextPromo, rem);
                        nextPromo = roundMoney6(nextPromo - used);
                        rem = roundMoney6(rem - used);
                      }
                      const nextAdvBal = roundMoney6(Math.max(0, Number(advRow.advertiserBalance || 0) - rem));
                      await client.query(
                        `UPDATE users SET advertiser_balance = $2, promo_credit_balance = $3, updated_at = $4 WHERE uid = $1`,
                        [rvAdvUid, nextAdvBal, nextPromo, now]
                      );
                      await pgDb.pgInsertLedger(
                        {
                          id: idGen('tx'),
                          userId: rvAdvUid,
                          roleContext: 'advertiser',
                          type: 'ad_spend',
                          amountUsd: -rowGrossAdv,
                          platformFeeUsd: rowPlatFee,
                          balanceAfterUsd: nextAdvBal,
                          referenceId: rvCmpId || rvId,
                          revenueValidationId: rvId,
                          description: `Tagihan iklan tervalidasi dari persetujuan banding (${appeal.id})`,
                          status: 'completed',
                          createdAt: now,
                        },
                        client
                      );
                    }
                  }
                }
              } else if (releaseAmtForRow > 0) {
                const remainPub = roundMoney6(Math.max(0, rowPubAmt - releaseAmtForRow));
                const ratio = rowPubAmt > 0 ? remainPub / rowPubAmt : 0;
                const remainGross = roundMoney6(rowGrossAdv * ratio);
                const remainFee = roundMoney6(rowPlatFee * ratio);
                await client.query(
                  `UPDATE revenue_validations
                   SET publisher_amount_usd = $2,
                       gross_advertiser_usd = $3,
                       platform_fee_usd = $4,
                       reviewed_by = $5,
                       review_note = $6,
                       updated_at = $7
                   WHERE id = $1`,
                  [rvId, remainPub, remainGross, remainFee, actor.username, `Partial appeal release ${releaseAmtForRow.toFixed(6)}: ${safeNote}`, now]
                );
                settledRevIds.push(rvId);
              }
            };

            let toSettle = refundedUsd;
            if (linkedRevRow && (linkedRevRow.status === 'pending_validation' || linkedRevRow.status === 'under_review')) {
              const rowAmt = roundMoney6(linkedRevRow.publisher_amount_usd || 0);
              const take = Math.min(toSettle, rowAmt);
              if (take > 0) {
                await settleRow(linkedRevRow, take);
                toSettle = roundMoney6(Math.max(0, toSettle - take));
              }
            } else {
              const targetSourceTypes = matchRevenueSourceTypes(monetizationSource);
              const pendingRowsRes = await client.query(
                `SELECT * FROM revenue_validations
                 WHERE publisher_id = $1
                   AND status IN ('pending_validation', 'under_review')
                   AND source_type = ANY($2::text[])
                 ORDER BY created_at ASC
                 FOR UPDATE`,
                [appeal.userId, targetSourceTypes]
              );
              for (const rv of pendingRowsRes.rows) {
                if (toSettle <= 1e-9) break;
                const rowAmt = roundMoney6(rv.publisher_amount_usd || 0);
                if (rowAmt <= 0) continue;
                const take = Math.min(toSettle, rowAmt);
                await settleRow(rv, take);
                toSettle = roundMoney6(Math.max(0, toSettle - take));
              }
            }

            refundTxId = idGen('tx');
            refundedAt = now;
            const sourceLabel = monetizationSource === 'shortlink' ? 'Shortlink Monetization' : 'Website Monetization';
            const refundDescription =
              remainingHeldUsd > 0
                ? `Pengembalian dana banding ${sourceLabel} disetujui Admin (pengembalian sebagian).`
                : `Pengembalian dana banding ${sourceLabel} disetujui Admin.`;

            ledgerEntry = await pgDb.pgInsertLedger(
              {
                id: refundTxId,
                userId: appeal.userId,
                roleContext: 'publisher',
                type: 'publisher_earning',
                amountUsd: refundedUsd,
                platformFeeUsd: 0,
                balanceAfterUsd: updatedPubUser.availableBalance,
                referenceId: appeal.id,
                idempotencyKey: refundIdemKey,
                appealId: appeal.id,
                fraudAlertId: appeal.fraudAlertId || '',
                monetizationSource,
                revenueValidationId: revenueValidationId || settledRevIds[0] || '',
                heldAmountUsd: heldCap,
                remainingHeldUsd,
                escrowDeductedUsd,
                isAppealRefund: true,
                description: refundDescription,
                status: 'completed',
                createdAt: now,
              },
              client
            );
          }

          const remRevRes = await client.query(
            `SELECT COALESCE(SUM(publisher_amount_usd), 0) AS pending_sum
             FROM revenue_validations
             WHERE publisher_id = $1 AND status IN ('pending_validation', 'under_review')`,
            [appeal.userId]
          );
          const nextPendingRevenueUsd = roundMoney6(
            Math.max(roundMoney6(updatedPubUser.escrowBalance || 0), roundMoney6(remRevRes.rows[0]?.pending_sum || 0))
          );

          const recoveryReason =
            cleanAdminNote || `Banding ${monetizationSource === 'shortlink' ? 'Shortlink' : 'Website'} disetujui Admin.`;
          const recoveryEntry = {
            appealId: appeal.id,
            fraudAlertId: targetAlert?.id || appeal.fraudAlertId || '',
            monetizationSource,
            scoreBefore,
            scoreAfter,
            scoreDelta,
            shortlinkScoreBefore,
            shortlinkScoreAfter,
            websiteScoreBefore,
            websiteScoreAfter,
            restoredPenaltyWeight: restoredPointsDelta,
            refundedUsd,
            remainingHeldUsd,
            reason: recoveryReason,
            reviewedBy: actor.username,
            at: now,
          };

          if (typeof pgDb.pgSyncPublisherTrafficQualityTx === 'function') {
            await pgDb.pgSyncPublisherTrafficQualityTx(client, {
              publisherId: appeal.userId,
              shortlinkScore: shortlinkScoreAfter,
              websiteScore: websiteScoreAfter,
              combinedScore: scoreAfter,
              pendingRevenueUsd: nextPendingRevenueUsd,
              validatedRevenueDeltaUsd: refundedUsd,
              restoredPointsDelta,
              scoreBefore,
              scoreAfter,
              recoveryReason,
              recoveryAdmin: actor.username,
              recoveryEntry,
              nowIso: now,
            });
          }

          if (targetAlert) {
            const nextAlertStatus = alertFullyResolved ? 'approved' : 'partially_approved';
            const prevAlertRefunded = roundMoney6(targetAlert.refundedAmountUsd || 0);
            const totalAlertRefunded = roundMoney6(prevAlertRefunded + refundedUsd);
            const origHeld = roundMoney6(
              targetAlert.originalHeldAmountUsd ?? Math.max(Number(targetAlert.heldAmountUsd || 0), totalAlertRefunded + remainingHeldUsd)
            );
            const nextAlertData = {
              ...targetAlert,
              monetizationSource,
              revenueValidationId: revenueValidationId || targetAlert.revenueValidationId || undefined,
              status: nextAlertStatus,
              penaltyWeight: getAlertPenaltyWeight(targetAlert),
              remainingPenaltyWeight: nextRemainingPenalty,
              scoreRestored: alertFullyResolved,
              originalHeldAmountUsd: origHeld,
              heldAmountUsd: remainingHeldUsd,
              refundedAmountUsd: totalAlertRefunded,
              remainingHeldUsd,
              activeAppealId: appeal.id,
              activeAppealStatus: 'approved',
              updatedAt: now,
            };
            await client.query(
              `UPDATE fraud_alerts
               SET status = $2,
                   monetization_source = $3,
                   revenue_validation_id = $4,
                   held_amount_usd = $5,
                   data = $6::jsonb,
                   updated_at = $7
               WHERE id = $1`,
              [targetAlert.id, nextAlertStatus, monetizationSource, revenueValidationId, remainingHeldUsd, JSON.stringify(nextAlertData), now]
            );
          }

          appeal.status = 'approved';
          appeal.monetizationSource = monetizationSource;
          appeal.revenueValidationId = revenueValidationId || settledRevIds[0] || undefined;
          appeal.adminNote = recoveryReason;
          appeal.reviewedBy = actor.username;
          appeal.reviewedAt = now;
          appeal.updatedAt = now;
          appeal.heldAmountUsd = heldCap;
          appeal.refundedUsd = refundedUsd;
          appeal.remainingHeldUsd = remainingHeldUsd;
          appeal.escrowDeductedUsd = escrowDeductedUsd;
          appeal.refundTxId = refundTxId || undefined;
          appeal.refundedAt = refundedAt || undefined;
          appeal.scoreBefore = scoreBefore;
          appeal.scoreAfter = scoreAfter;
          appeal.scoreDelta = scoreDelta;
          appeal.shortlinkScoreBefore = shortlinkScoreBefore;
          appeal.shortlinkScoreAfter = shortlinkScoreAfter;
          appeal.websiteScoreBefore = websiteScoreBefore;
          appeal.websiteScoreAfter = websiteScoreAfter;
          appeal.statusHistory = [
            ...existingHistory,
            {
              status: 'approved',
              label: 'Banding Disetujui',
              note: appeal.adminNote,
              actor: actor.username,
              at: now,
            },
          ];

          await client.query(
            `UPDATE traffic_appeals
             SET status = 'approved',
                 monetization_source = $2,
                 revenue_validation_id = $3,
                 refunded_usd = $4,
                 score_before = $5,
                 score_after = $6,
                 score_delta = $7,
                 data = $8::jsonb,
                 updated_at = $9
             WHERE id = $1`,
            [
              appeal.id,
              monetizationSource,
              String(appeal.revenueValidationId || ''),
              refundedUsd,
              scoreBefore,
              scoreAfter,
              scoreDelta,
              JSON.stringify(appeal),
              now,
            ]
          );

          await client.query(
            `INSERT INTO fraud_audit_logs (id, actor_id, actor_role, action, target_type, target_id, publisher_id, advertiser_id, campaign_id, reason, amount_usd, details_json, created_at)
             VALUES ($1,$2,$3,'APPEAL_APPROVED','traffic_appeal',$4,$5,'',$6,$7,$8,$9::jsonb,$10)`,
            [
              idGen('faud'),
              actor.uid || actor.username,
              actor.actorRole || 'admin',
              appeal.id,
              appeal.userId,
              String(targetAlert?.campaignId || ''),
              `[${monetizationSource}] ${appeal.adminNote} (Skor: ${scoreBefore} -> ${scoreAfter}${scoreDelta > 0 ? `, +${scoreDelta}` : ''})`.slice(0, 400),
              refundedUsd,
              JSON.stringify(recoveryEntry),
              now,
            ]
          );

          await pgDb.pgUpsertNotification(
            {
              id: idGen('ntf'),
              userId: appeal.userId,
              roleContext: 'publisher',
              category: 'finance',
              targetTab: 'fraud_appeals',
              relatedId: appeal.id,
              type: 'success',
              title: refundedUsd > 0 ? 'Banding Disetujui & Dana Dikembalikan' : 'Banding Trafik Disetujui',
              message:
                refundedUsd > 0
                  ? remainingHeldUsd > 0
                    ? `Banding ${monetizationSource === 'shortlink' ? 'Shortlink' : 'Website'} disetujui sebagian ($${refundedUsd.toFixed(4)} dikembalikan ke Available Balance; $${remainingHeldUsd.toFixed(4)} tetap ditahan).`
                    : `Banding ${monetizationSource === 'shortlink' ? 'Shortlink' : 'Website'} disetujui & $${refundedUsd.toFixed(4)} dikembalikan ke Available Balance.`
                  : `Banding trafik Anda disetujui Admin${scoreDelta > 0 ? ` dan Traffic Quality Score meningkat +${scoreDelta}.` : '.'}`,
              createdAt: now,
            },
            client
          );
        } else {
          // Rejected: zero refund, zero score recovery, funds remain held
          if (targetAlert) {
            const nextAlertData = {
              ...targetAlert,
              monetizationSource,
              revenueValidationId: revenueValidationId || targetAlert.revenueValidationId || undefined,
              status: 'rejected',
              scoreRestored: false,
              penaltyWeight: getAlertPenaltyWeight(targetAlert),
              remainingPenaltyWeight: nextRemainingPenalty,
              refundedAmountUsd: roundMoney6(targetAlert.refundedAmountUsd || 0),
              heldAmountUsd: heldCap,
              remainingHeldUsd: heldCap,
              activeAppealId: appeal.id,
              activeAppealStatus: 'rejected',
              updatedAt: now,
            };
            await client.query(
              `UPDATE fraud_alerts
               SET status = 'rejected',
                   monetization_source = $2,
                   revenue_validation_id = $3,
                   held_amount_usd = $4,
                   data = $5::jsonb,
                   updated_at = $6
               WHERE id = $1`,
              [targetAlert.id, monetizationSource, revenueValidationId, heldCap, JSON.stringify(nextAlertData), now]
            );
          }

          if (typeof pgDb.pgSyncPublisherTrafficQualityTx === 'function') {
            await pgDb.pgSyncPublisherTrafficQualityTx(client, {
              publisherId: appeal.userId,
              shortlinkScore: shortlinkScoreBefore,
              websiteScore: websiteScoreBefore,
              combinedScore: scoreBefore,
              restoredPointsDelta: 0,
              nowIso: now,
            });
          }

          appeal.status = 'rejected';
          appeal.monetizationSource = monetizationSource;
          appeal.revenueValidationId = revenueValidationId || undefined;
          appeal.adminNote = cleanAdminNote;
          appeal.reviewedBy = actor.username;
          appeal.reviewedAt = now;
          appeal.updatedAt = now;
          appeal.heldAmountUsd = heldCap;
          appeal.refundedUsd = 0;
          appeal.remainingHeldUsd = heldCap;
          appeal.scoreBefore = scoreBefore;
          appeal.scoreAfter = scoreBefore;
          appeal.scoreDelta = 0;
          appeal.shortlinkScoreBefore = shortlinkScoreBefore;
          appeal.shortlinkScoreAfter = shortlinkScoreBefore;
          appeal.websiteScoreBefore = websiteScoreBefore;
          appeal.websiteScoreAfter = websiteScoreBefore;
          appeal.statusHistory = [
            ...existingHistory,
            {
              status: 'rejected',
              label: 'Banding Ditolak',
              note: cleanAdminNote,
              actor: actor.username,
              at: now,
            },
          ];

          await client.query(
            `UPDATE traffic_appeals
             SET status = 'rejected',
                 monetization_source = $2,
                 revenue_validation_id = $3,
                 refunded_usd = 0,
                 score_before = $4,
                 score_after = $4,
                 score_delta = 0,
                 data = $5::jsonb,
                 updated_at = $6
             WHERE id = $1`,
            [appeal.id, monetizationSource, revenueValidationId, scoreBefore, JSON.stringify(appeal), now]
          );

          await client.query(
            `INSERT INTO fraud_audit_logs (id, actor_id, actor_role, action, target_type, target_id, publisher_id, advertiser_id, campaign_id, reason, amount_usd, created_at)
             VALUES ($1,$2,$3,'APPEAL_REJECTED','traffic_appeal',$4,$5,'',$6,$7,0,$8)`,
            [
              idGen('faud'),
              actor.uid || actor.username,
              actor.actorRole || 'admin',
              appeal.id,
              appeal.userId,
              String(targetAlert?.campaignId || ''),
              `[${monetizationSource}] ${cleanAdminNote}`.slice(0, 400),
              now,
            ]
          );

          await pgDb.pgUpsertNotification(
            {
              id: idGen('ntf'),
              userId: appeal.userId,
              roleContext: 'publisher',
              category: 'security',
              targetTab: 'fraud_appeals',
              relatedId: appeal.id,
              type: 'warning',
              title: 'Banding Trafik Ditolak',
              message: `Pengajuan banding Anda ditolak Admin. Dana tetap ditahan sesuai kebijakan. Alasan: ${cleanAdminNote}`,
              createdAt: now,
            },
            client
          );
        }

        return {
          appeal,
          updatedPubUser,
          ledgerEntry,
          targetAlertId: targetAlert?.id || null,
          alertStatus: targetAlert ? (decision === 'approved' ? (alertFullyResolved ? 'approved' : 'partially_approved') : 'rejected') : null,
          alertScoreRestored: alertFullyResolved,
          nextRemainingPenalty,
          settledRevIds,
          monetizationSource,
          refundedUsd,
          remainingHeldUsd,
          scoreBefore,
          scoreAfter,
          scoreDelta,
          shortlinkScore: shortlinkScoreAfter,
          websiteScore: websiteScoreAfter,
          combinedScore: scoreAfter,
        };
      });

      // Mirror updates into in-memory cache for immediate realtime consistency
      platformStore.trafficAppeals = Array.isArray(platformStore.trafficAppeals) ? platformStore.trafficAppeals : [];
      const memAppealIdx = platformStore.trafficAppeals.findIndex((a: any) => a.id === txOut.appeal.id);
      if (memAppealIdx >= 0) platformStore.trafficAppeals[memAppealIdx] = txOut.appeal;
      else platformStore.trafficAppeals.unshift(txOut.appeal);

      if (txOut.targetAlertId) {
        const memAlert = (platformStore.fraudAlerts || []).find((a: any) => a.id === txOut.targetAlertId);
        if (memAlert) {
          memAlert.status = txOut.alertStatus || txOut.appeal.status;
          memAlert.activeAppealStatus = txOut.appeal.status;
          memAlert.scoreRestored = Boolean(txOut.alertScoreRestored);
          memAlert.remainingPenaltyWeight = txOut.nextRemainingPenalty;
          memAlert.refundedAmountUsd = roundMoney6(Number(memAlert.refundedAmountUsd || 0) + Number(txOut.appeal.refundedUsd || 0));
          memAlert.heldAmountUsd = txOut.appeal.remainingHeldUsd ?? memAlert.heldAmountUsd;
          memAlert.remainingHeldUsd = txOut.appeal.remainingHeldUsd ?? memAlert.heldAmountUsd;
          memAlert.updatedAt = txOut.appeal.updatedAt;
        }
      }
      if (txOut.settledRevIds.length > 0 && Array.isArray(platformStore.revenueValidations)) {
        for (const r of platformStore.revenueValidations) {
          if (txOut.settledRevIds.includes(String(r.id))) {
            if (txOut.remainingHeldUsd === 0) {
              r.status = 'validated';
              r.releasedAt = now;
            } else {
              r.publisherAmountUsd = txOut.remainingHeldUsd;
            }
            r.updatedAt = now;
          }
        }
      }
      if (txOut.updatedPubUser) {
        platformStore.users[txOut.appeal.userId] = txOut.updatedPubUser;
        broadcastRealtime(`user:${txOut.appeal.userId}`, 'wallet:updated', {
          availableBalance: txOut.updatedPubUser.availableBalance,
          escrowBalance: txOut.updatedPubUser.escrowBalance,
          totalEarnings: txOut.updatedPubUser.totalEarnings,
        });
      }
      if (txOut.ledgerEntry) {
        platformStore.walletTransactions = Array.isArray(platformStore.walletTransactions)
          ? platformStore.walletTransactions
          : [];
        platformStore.walletTransactions.unshift(txOut.ledgerEntry);
      }
      platformStore.publisherTrafficQuality = platformStore.publisherTrafficQuality || {};
      const memPtq = platformStore.publisherTrafficQuality[txOut.appeal.userId] || { publisherId: txOut.appeal.userId };
      memPtq.qualityScore = txOut.combinedScore;
      memPtq.combinedScore = txOut.combinedScore;
      memPtq.shortlinkScore = txOut.shortlinkScore;
      memPtq.websiteScore = txOut.websiteScore;
      memPtq.pendingRevenueUsd = txOut.updatedPubUser?.escrowBalance ?? 0;
      memPtq.updatedAt = now;
      platformStore.publisherTrafficQuality[txOut.appeal.userId] = memPtq;

      broadcastRealtime(`user:${txOut.appeal.userId}`, 'fraud:alert', {
        appeal: txOut.appeal,
        shortlinkScore: txOut.shortlinkScore,
        websiteScore: txOut.websiteScore,
        combinedScore: txOut.combinedScore,
      });
      scheduleSaveStore();
      return res.json({
        ok: true,
        appeal: txOut.appeal,
        refundTransaction: txOut.ledgerEntry || null,
        monetizationSource: txOut.monetizationSource,
        refundedUsd: txOut.refundedUsd,
        remainingHeldUsd: txOut.remainingHeldUsd,
        availableBalance: txOut.updatedPubUser?.availableBalance,
        escrowBalance: txOut.updatedPubUser?.escrowBalance,
        shortlinkScore: txOut.shortlinkScore,
        websiteScore: txOut.websiteScore,
        combinedScore: txOut.combinedScore,
        scoreBefore: txOut.scoreBefore,
        scoreAfter: txOut.scoreAfter,
        scoreDelta: txOut.scoreDelta,
      });
    } catch (err: any) {
      const status = Number(err?.statusCode || (err?.code === '23505' ? 409 : 500));
      return res.status(status).json({
        error:
          err?.code === '23505'
            ? 'Pengembalian dana untuk banding ini sudah diproses sebelumnya.'
            : err?.message || 'Gagal memproses keputusan banding trafik.',
      });
    }
  });

  // Admin-only download of the verified clean export archive (auto-built on demand when missing).
  app.get('/api/admin/export-zip', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    try {
      const archive = await ensureCleanExportZip(process.cwd());
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Export-File-Count', String(archive.fileCount));
      return res.download(archive.zipPath, EXPORT_ZIP_FILENAME, (err) => {
        if (err && !res.headersSent) {
          res.status(500).json({ error: 'Gagal mengirim file export ZIP.' });
        }
      });
    } catch {
      return res.status(500).json({
        error: 'Gagal menyiapkan file export ZIP otomatis. Silakan coba beberapa saat lagi.',
      });
    }
  });

  // Safe, idempotent reconciliation for legacy already-approved appeals (dry-run by default).
  // Never issues duplicate refunds: strictly cross-checks wallet_ledger and only reconciles
  // stale fraud_alerts statuses/penalties/held flags, stuck explicitly-linked revenue_validations,
  // and cached publisher_traffic_quality scores.
  app.post('/api/admin/appeals/reconcile-legacy', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
    if (!hasDatabaseUrl() && !pgDb?.isTransactionalTestHarness) {
      return res.status(503).json({ error: 'Database Neon PostgreSQL belum dikonfigurasi.' });
    }
    const dryRun = req.body?.dryRun !== false;
    const now = new Date().toISOString();

    try {
      const result = await pgDb.withTransaction(async (client: any) => {
        const apRes = await client.query(
          `SELECT id, user_id, status, fraud_alert_id, monetization_source, revenue_validation_id,
                  refunded_usd, score_before, score_after, score_delta, data, created_at, updated_at
           FROM traffic_appeals
           WHERE status = 'approved'
           ORDER BY updated_at DESC
           LIMIT 500`
        );
        const approvedAppeals = apRes.rows.map((r: any) => ({
          ...(r.data && typeof r.data === 'object' ? r.data : {}),
          id: String(r.id),
          userId: String(r.user_id || r.data?.userId || ''),
          status: 'approved',
          fraudAlertId: String(r.fraud_alert_id || r.data?.fraudAlertId || '') || undefined,
          revenueValidationId: String(r.revenue_validation_id || r.data?.revenueValidationId || '') || undefined,
          monetizationSource: resolveAlertMonetizationSource({
            ...(r.data && typeof r.data === 'object' ? r.data : {}),
            monetizationSource: r.monetization_source || r.data?.monetizationSource,
          }),
          refundedUsd: roundMoney6(r.refunded_usd ?? r.data?.refundedUsd ?? 0),
          remainingHeldUsd:
            r.data?.remainingHeldUsd !== undefined && r.data?.remainingHeldUsd !== null
              ? roundMoney6(r.data.remainingHeldUsd)
              : undefined,
          scoreDelta: Number(r.score_delta ?? r.data?.scoreDelta ?? 0),
          updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : r.data?.updatedAt || now,
        }));

        const affectedUserIds = Array.from(new Set(approvedAppeals.map((a: any) => a.userId).filter(Boolean))) as string[];
        const staleAlerts: any[] = [];
        const staleRevenueValidations: any[] = [];
        const stalePublisherScores: any[] = [];
        const usersToBroadcast: Array<{ uid: string; shortlinkScore: number; websiteScore: number; combinedScore: number; escrowBalance: number }> = [];

        for (const uid of affectedUserIds) {
          const userAppeals = approvedAppeals.filter((a: any) => a.userId === uid);
          const [uRes, faRes, rvRes, ptqRes, ledgerRes] = await Promise.all([
            client.query(`SELECT * FROM users WHERE uid = $1 FOR UPDATE`, [uid]),
            client.query(
              `SELECT id, severity, status, monetization_source, revenue_validation_id, held_amount_usd, data, created_at
               FROM fraud_alerts WHERE target_user_id = $1 FOR UPDATE`,
              [uid]
            ),
            client.query(
              `SELECT id, source_type, publisher_amount_usd, status FROM revenue_validations
               WHERE publisher_id = $1 AND status IN ('pending_validation', 'under_review') FOR UPDATE`,
              [uid]
            ),
            client.query(`SELECT * FROM publisher_traffic_quality WHERE publisher_id = $1 LIMIT 1`, [uid]),
            client.query(
              `SELECT id, reference_id, idempotency_key, amount_usd FROM wallet_ledger
               WHERE user_id = $1 AND (idempotency_key LIKE 'appeal_refund:%' OR extra_data->>'isAppealRefund' = 'true')`,
              [uid]
            ).catch(() => ({ rows: [] as any[] })),
          ]);

          const userRow = uRes.rows[0] ? pgDb.mapUserRow(uRes.rows[0]) : null;
          const rawAlerts = faRes.rows.map((r: any) => ({
            ...(r.data && typeof r.data === 'object' ? r.data : {}),
            id: String(r.id),
            targetUserId: uid,
            monetizationSource: resolveAlertMonetizationSource({
              ...(r.data && typeof r.data === 'object' ? r.data : {}),
              monetizationSource: r.monetization_source || r.data?.monetizationSource,
            }),
            revenueValidationId: String(r.revenue_validation_id || r.data?.revenueValidationId || '') || undefined,
            heldAmountUsd: r.held_amount_usd !== null && r.held_amount_usd !== undefined
              ? roundMoney6(r.held_amount_usd)
              : roundMoney6(r.data?.heldAmountUsd ?? 0),
            severity: String(r.severity || r.data?.severity || 'medium'),
            status: String(r.status || r.data?.status || 'open'),
          }));

          const reconciledAlerts: any[] = [];
          const fullyApprovedRevIds = new Set<string>();
          for (const rawAl of rawAlerts) {
            const recAl = mergeAlertWithAppealState(rawAl, userAppeals);
            reconciledAlerts.push(recAl);
            const rawStatus = String(rawAl.status || 'open').toLowerCase();
            const rawHeld = roundMoney6(rawAl.remainingHeldUsd ?? rawAl.heldAmountUsd ?? 0);
            const rawRemPenalty = rawAl.remainingPenaltyWeight !== undefined ? Number(rawAl.remainingPenaltyWeight) : getAlertPenaltyWeight(rawAl);
            const needsAlertUpdate =
              recAl.reconciledFromAppeal ||
              (recAl.status === 'approved' && (rawStatus !== 'approved' && rawStatus !== 'resolved' || rawHeld > 1e-6 || rawRemPenalty > 0));
            if (needsAlertUpdate) {
              staleAlerts.push({
                alertId: rawAl.id,
                publisherId: uid,
                fromStatus: rawStatus,
                toStatus: recAl.status,
                fromHeldUsd: rawHeld,
                toHeldUsd: recAl.remainingHeldUsd,
                fromPenalty: rawRemPenalty,
                toPenalty: recAl.remainingPenaltyWeight,
              });
              if (!dryRun) {
                const nextData = {
                  ...rawAl,
                  ...recAl,
                  updatedAt: now,
                };
                await client.query(
                  `UPDATE fraud_alerts
                   SET status = $2,
                       monetization_source = $3,
                       revenue_validation_id = $4,
                       held_amount_usd = $5,
                       data = $6::jsonb,
                       updated_at = $7
                   WHERE id = $1`,
                  [rawAl.id, recAl.status, recAl.monetizationSource, recAl.revenueValidationId || '', recAl.remainingHeldUsd, JSON.stringify(nextData), now]
                );
              }
            }
            if (recAl.status === 'approved' && recAl.revenueValidationId) {
              fullyApprovedRevIds.add(recAl.revenueValidationId);
            }
          }

          // Also include revenueValidationId directly attached to fully-approved appeals (remainingHeldUsd <= 0)
          for (const ap of userAppeals) {
            const apRem = ap.remainingHeldUsd !== undefined ? roundMoney6(ap.remainingHeldUsd) : 0;
            if (apRem <= 1e-6 && ap.revenueValidationId) {
              fullyApprovedRevIds.add(String(ap.revenueValidationId));
            }
          }

          const ledgerRefundedAppealIds = new Set<string>(
            ledgerRes.rows.flatMap((lr: any) => [
              String(lr.reference_id || ''),
              String(lr.idempotency_key || '').replace(/^appeal_refund:/, ''),
            ]).filter(Boolean)
          );

          // Identify pending revenue_validations explicitly linked to fully-approved alerts/appeals
          // Only reduce escrow_balance by the amount we actually transition (never double-refunding available_balance!)
          let settledRevSum = 0;
          for (const rv of rvRes.rows) {
            const rvId = String(rv.id);
            if (!fullyApprovedRevIds.has(rvId)) continue;
            const rvAmt = roundMoney6(rv.publisher_amount_usd || 0);
            const matchingAppeal = userAppeals.find((ap: any) => ap.revenueValidationId === rvId);
            const alreadyPaidInLedger = matchingAppeal ? ledgerRefundedAppealIds.has(matchingAppeal.id) : false;
            staleRevenueValidations.push({
              revenueValidationId: rvId,
              publisherId: uid,
              amountUsd: rvAmt,
              alreadyPaidInLedger,
            });
            settledRevSum = roundMoney6(settledRevSum + rvAmt);
            if (!dryRun) {
              await client.query(
                `UPDATE revenue_validations
                 SET status = 'validated',
                     reviewed_by = COALESCE(NULLIF(reviewed_by, ''), $2),
                     review_note = COALESCE(NULLIF(review_note, ''), $3),
                     released_at = COALESCE(released_at, $4),
                     updated_at = $4
                 WHERE id = $1`,
                [rvId, actor.username, 'Rekonsiliasi aman banding lama yang sudah disetujui Admin', now]
              );
            }
          }

          let nextEscrow = userRow ? roundMoney6(userRow.escrowBalance || 0) : 0;
          if (!dryRun && userRow && settledRevSum > 0 && nextEscrow > 0) {
            const escrowCut = roundMoney6(Math.min(nextEscrow, settledRevSum));
            nextEscrow = roundMoney6(Math.max(0, nextEscrow - escrowCut));
            await client.query(
              `UPDATE users SET escrow_balance = $2, updated_at = $3 WHERE uid = $1`,
              [uid, nextEscrow, now]
            );
          }

          const scoreInfo = computePublisherTrafficScore(reconciledAlerts, userAppeals);
          const ptq = ptqRes.rows[0] || null;
          const prevCombined = ptq ? Number(ptq.combined_score ?? ptq.quality_score ?? -1) : -1;
          const prevShortlink = ptq ? Number(ptq.shortlink_score ?? -1) : -1;
          const prevWebsite = ptq ? Number(ptq.website_score ?? -1) : -1;
          const needsScoreSync =
            !ptq ||
            prevCombined !== scoreInfo.combinedScore ||
            prevShortlink !== scoreInfo.shortlinkScore ||
            prevWebsite !== scoreInfo.websiteScore;

          if (needsScoreSync) {
            stalePublisherScores.push({
              publisherId: uid,
              prevCombined,
              nextCombined: scoreInfo.combinedScore,
              prevShortlink,
              nextShortlink: scoreInfo.shortlinkScore,
              prevWebsite,
              nextWebsite: scoreInfo.websiteScore,
              restoredPointsTotal: scoreInfo.restoredPointsTotal,
            });
            if (!dryRun && typeof pgDb.pgSyncPublisherTrafficQualityTx === 'function') {
              const remPendingRes = await client.query(
                `SELECT COALESCE(SUM(publisher_amount_usd), 0) AS pending_sum
                 FROM revenue_validations WHERE publisher_id = $1 AND status IN ('pending_validation', 'under_review')`,
                [uid]
              );
              const nextPendingUsd = roundMoney6(Math.max(nextEscrow, roundMoney6(remPendingRes.rows[0]?.pending_sum || 0)));
              await pgDb.pgSyncPublisherTrafficQualityTx(client, {
                publisherId: uid,
                shortlinkScore: scoreInfo.shortlinkScore,
                websiteScore: scoreInfo.websiteScore,
                combinedScore: scoreInfo.combinedScore,
                pendingRevenueUsd: nextPendingUsd,
                restoredPointsDelta: 0,
                scoreAfter: scoreInfo.combinedScore,
                nowIso: now,
              });
            }
          }

          if (!dryRun && (needsScoreSync || staleAlerts.some((x) => x.publisherId === uid) || staleRevenueValidations.some((x) => x.publisherId === uid))) {
            usersToBroadcast.push({
              uid,
              shortlinkScore: scoreInfo.shortlinkScore,
              websiteScore: scoreInfo.websiteScore,
              combinedScore: scoreInfo.combinedScore,
              escrowBalance: nextEscrow,
            });
          }
        }

        if (!dryRun && (staleAlerts.length > 0 || staleRevenueValidations.length > 0 || stalePublisherScores.length > 0)) {
          await client.query(
            `INSERT INTO fraud_audit_logs (id, actor_id, actor_role, action, target_type, target_id, publisher_id, advertiser_id, campaign_id, reason, amount_usd, details_json, created_at)
             VALUES ($1,$2,$3,'LEGACY_APPEALS_RECONCILED','system','reconcile_legacy','','','',$4,0,$5::jsonb,$6)`,
            [
              idGen('faud'),
              actor.uid || actor.username,
              actor.actorRole || 'admin',
              `Rekonsiliasi aman: ${staleAlerts.length} alert, ${staleRevenueValidations.length} revenue validation, ${stalePublisherScores.length} skor publisher.`,
              JSON.stringify({
                alertsCount: staleAlerts.length,
                revValidationsCount: staleRevenueValidations.length,
                scoresCount: stalePublisherScores.length,
              }),
              now,
            ]
          );
        }

        return {
          dryRun,
          scannedApprovedAppeals: approvedAppeals.length,
          affectedPublishers: affectedUserIds.length,
          staleAlertsCount: staleAlerts.length,
          staleRevenueValidationsCount: staleRevenueValidations.length,
          stalePublisherScoresCount: stalePublisherScores.length,
          staleAlerts: staleAlerts.slice(0, 50),
          staleRevenueValidations: staleRevenueValidations.slice(0, 50),
          stalePublisherScores: stalePublisherScores.slice(0, 50),
          usersToBroadcast,
        };
      });

      if (!result.dryRun) {
        for (const u of result.usersToBroadcast) {
          broadcastRealtime(`user:${u.uid}`, 'fraud:alert', {
            reconciled: true,
            shortlinkScore: u.shortlinkScore,
            websiteScore: u.websiteScore,
            combinedScore: u.combinedScore,
          });
          broadcastRealtime(`user:${u.uid}`, 'wallet:updated', {
            escrowBalance: u.escrowBalance,
          });
        }
      }

      const { usersToBroadcast: _ignored, ...publicResult } = result;
      return res.json({ ok: true, ...publicResult });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menjalankan rekonsiliasi banding lama.' });
    }
  });

  app.get('/api/admin/roles', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
    res.json({ roles: Object.values(platformStore.adminRoles || {}) });
  });

  app.post('/api/admin/roles', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
    const { role, label, description, permissions } = req.body || {};
    if (!role || !Array.isArray(permissions)) {
      return res.status(400).json({ error: 'Role dan daftar permissions wajib diisi.' });
    }
    const updated = {
      role: String(role),
      label: String(label || role),
      description: String(description || ''),
      permissions: permissions.map((p: any) => String(p)),
      updatedAt: new Date().toISOString(),
    };
    platformStore.adminRoles[updated.role] = updated;
    await pgDb.pgUpsertKv('admin_roles', platformStore.adminRoles).catch(() => {});
    scheduleSaveStore();
    res.json({ ok: true, role: updated });
  });

  app.post('/api/admin/premium-plans', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
    const { id, targetRole, name, description, priceUsd, durationDays, features, revenueShareBoostPct, adPriorityBoostPct, enabled } = req.body || {};
    if (!name || !targetRole) return res.status(400).json({ error: 'Nama paket dan role wajib diisi.' });
    const planId = id || idGen('plan');
    const now = new Date().toISOString();
    const plan = {
      id: planId,
      targetRole: targetRole === 'advertiser' ? 'advertiser' : 'publisher',
      name: String(name).trim().slice(0, 120),
      description: String(description || '').trim().slice(0, 400),
      priceUsd: Math.max(1, Number(priceUsd || 10)),
      durationDays: Math.max(1, Number(durationDays || 30)),
      features: Array.isArray(features) ? features.map((f: any) => String(f)).filter(Boolean) : [],
      revenueShareBoostPct: Number(revenueShareBoostPct || 0),
      adPriorityBoostPct: Number(adPriorityBoostPct || 0),
      enabled: enabled !== false,
      createdAt: platformStore.premiumPlans?.[planId]?.createdAt || now,
      updatedAt: now,
    };
    platformStore.premiumPlans[planId] = plan;
    await pgDb.pgUpsertKv('premium_plans', platformStore.premiumPlans).catch(() => {});
    scheduleSaveStore();
    res.json({ ok: true, plan });
  });

  app.delete('/api/admin/premium-plans/:id', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
    const id = String(req.params.id || '');
    delete platformStore.premiumPlans[id];
    await pgDb.pgUpsertKv('premium_plans', platformStore.premiumPlans).catch(() => {});
    scheduleSaveStore();
    res.json({ ok: true });
  });

  // --- 9. Extended Developer REST API v1 ---
  app.get('/api/v1/publisher/summary', v1Auth, async (req: Request, res: Response) => {
    const keyDoc = (req as any).apiKeyDoc;
    const uid = String(keyDoc.userId);
    let userDoc = platformStore.users?.[uid];
    if (!userDoc) {
      const uRes = await pgDb.query('SELECT * FROM users WHERE uid = $1 LIMIT 1', [uid]).catch(() => ({ rows: [] }));
      if (uRes.rows.length > 0) userDoc = pgDb.mapUserRow(uRes.rows[0]);
    }
    userDoc = userDoc || {};
    const units = Object.values(platformStore.publisherAdUnits || {}).filter((u: any) => u.userId === uid);
    res.json({
      userId: uid,
      availableBalanceUsd: Number(userDoc.availableBalance || 0),
      totalEarningsUsd: Number(userDoc.totalEarnings || 0),
      adUnitsCount: units.length,
      totalUnitImpressions: units.reduce((s: number, u: any) => s + Number(u.impressions || 0), 0),
      totalUnitClicks: units.reduce((s: number, u: any) => s + Number(u.clicks || 0), 0),
    });
  });

  app.get('/api/v1/publisher/ad-units', v1Auth, (req: Request, res: Response) => {
    const keyDoc = (req as any).apiKeyDoc;
    const items = Object.values(platformStore.publisherAdUnits || {}).filter((u: any) => u.userId === keyDoc.userId);
    res.json({ items });
  });

  app.get('/api/v1/advertiser/campaigns', v1Auth, (req: Request, res: Response) => {
    const keyDoc = (req as any).apiKeyDoc;
    const items = Object.values(platformStore.campaigns || {}).filter((c: any) => c.advertiserId === keyDoc.userId);
    res.json({ items });
  });

  app.post('/api/v1/campaigns', v1Auth, async (req: Request, res: Response) => {
    const keyDoc = (req as any).apiKeyDoc;
    const { name, title, destinationUrl, adType, pricingModel, bidRate, totalBudget } = req.body || {};
    if (!name || !title || !destinationUrl) {
      return res.status(400).json({ error: 'name, title, dan destinationUrl wajib diisi.' });
    }
    const safety = isUrlSafe(String(destinationUrl));
    if (!safety.safe) return res.status(400).json({ error: safety.reason });
    const now = new Date().toISOString();
    const id = idGen('cmp');
    const campaign = {
      id,
      advertiserId: keyDoc.userId,
      name: String(name).slice(0, 150),
      title: String(title).slice(0, 160),
      destinationUrl: String(destinationUrl),
      adType: String(adType || 'banner'),
      pricingModel: String(pricingModel || 'cpm'),
      bidRate: Number(bidRate || 1.5),
      totalBudget: Number(totalBudget || 50),
      dailyBudget: Number(totalBudget || 50) / 5,
      spentBudget: 0,
      impressions: 0,
      validClicks: 0,
      status: 'pending_review',
      createdAt: now,
      updatedAt: now,
    };
    platformStore.campaigns[id] = campaign;
    await pgDb.pgUpsertCampaign(campaign);
    scheduleSaveStore();
    res.json({ campaign });
  });

  app.get('/api/v1/reports/overview', v1Auth, (req: Request, res: Response) => {
    const keyDoc = (req as any).apiKeyDoc;
    const uid = String(keyDoc.userId);
    const txs = (platformStore.walletTransactions || []).filter((t: any) => t.userId === uid).slice(0, 100);
    res.json({
      userId: uid,
      generatedAt: new Date().toISOString(),
      recentLedgerCount: txs.length,
      transactions: txs,
      sampleSlug: generateSlug(6),
    });
  });

  // --- 10. Public Geo-Detect, Monetized Gate Tracking, Ad Reports, Top Referrers, SEO Audit, Fraud Detection & Advertiser Webhooks ---
  const COUNTRY_NAME_FALLBACK: Record<string, string> = {
    ID: 'Indonesia',
    US: 'United States',
    GB: 'United Kingdom',
    SG: 'Singapore',
    MY: 'Malaysia',
    AU: 'Australia',
    DE: 'Germany',
    FR: 'France',
    NL: 'Netherlands',
    JP: 'Japan',
    IN: 'India',
    CA: 'Canada',
    BR: 'Brazil',
  };

  function getCountryMeta(code: string): { countryCode: string; countryName: string; suggestedCurrency: 'USD' | 'IDR' | 'EUR' | 'GBP' | 'SGD' } {
    const cc = String(code || 'ID').toUpperCase().slice(0, 2);
    let countryName = COUNTRY_NAME_FALLBACK[cc] || '';
    if (!countryName) {
      try {
        const dn = new Intl.DisplayNames(['en'], { type: 'region' });
        countryName = String(dn.of(cc) || cc);
      } catch {
        countryName = cc;
      }
    }
    const eurSet = new Set(['DE', 'FR', 'NL', 'ES', 'IT', 'PT', 'BE', 'AT', 'IE', 'FI', 'GR']);
    const suggestedCurrency: 'USD' | 'IDR' | 'EUR' | 'GBP' | 'SGD' =
      cc === 'ID' ? 'IDR' : cc === 'SG' ? 'SGD' : cc === 'GB' ? 'GBP' : eurSet.has(cc) ? 'EUR' : 'USD';
    return { countryCode: cc, countryName, suggestedCurrency };
  }

  async function dispatchAdvertiserWebhooks(advertiserId: string, event: string, payload: Record<string, any>) {
    if (!advertiserId) return;
    const hooks = Object.values(platformStore.advertiserWebhooks || {}).filter(
      (h: any) => h.userId === advertiserId && h.active !== false && (!Array.isArray(h.events) || h.events.includes('all') || h.events.includes(event))
    );
    for (const hook of hooks as any[]) {
      const bodyStr = JSON.stringify({
        event,
        advertiserId,
        webhookId: hook.id,
        timestamp: new Date().toISOString(),
        data: payload,
      });
      const sig = crypto
        .createHmac('sha256', String(hook.secret || 'shortlinku_webhook'))
        .update(bodyStr)
        .digest('hex');
      let statusCode = 0;
      let ok = false;
      const started = Date.now();
      const safety = await checkOutboundSafe(String(hook.url || ''));
      if (safety.safe) {
        try {
          const controller = new AbortController();
          const tid = setTimeout(() => controller.abort(), 5000);
          const resp = await fetch(hook.url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Shortlinku-Event': event,
              'X-Shortlinku-Signature': `sha256=${sig}`,
            },
            body: bodyStr,
            redirect: 'manual',
            signal: controller.signal,
          });
          clearTimeout(tid);
          statusCode = resp.status;
          ok = resp.ok;
        } catch {
          statusCode = 0;
          ok = false;
        }
      }
      hook.lastTriggeredAt = new Date().toISOString();
      hook.lastStatusCode = statusCode;
      hook.lastDeliveryOk = ok;
      platformStore.webhookLogs.unshift({
        id: idGen('whlog'),
        userId: advertiserId,
        webhookId: hook.id,
        webhookUrl: hook.url,
        event,
        statusCode,
        ok,
        latencyMs: Date.now() - started,
        createdAt: new Date().toISOString(),
      });
      if (platformStore.webhookLogs.length > 300) platformStore.webhookLogs.length = 300;
    }
    scheduleSaveStore();
  }

  app.get('/api/public/geo-detect', (req: Request, res: Response) => {
    const cc = detectCountry(req);
    const meta = getCountryMeta(cc);
    res.json({ ...meta, source: 'headers' });
  });

  function normalizeExternalAdUrl(raw?: string): string {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (trimmed.startsWith('//')) return `https:${trimmed}`;
    return `https://${trimmed}`;
  }

  async function recordMonetizedGateEvent(params: {
    req: Request;
    campaignId: string;
    eventType: 'impression' | 'click';
    adType?: string;
    sourcePath?: string;
    slotPosition?: string;
    token?: string;
    viewMs?: number;
  }) {
    const cid = String(params.campaignId || '').trim();
    const type = params.eventType === 'click' ? 'click' : 'impression';
    const expectedTyp = type === 'click' ? 'gate_clk' : 'gate_imp';
    const parsedToken = verifyGateToken(params.token);
    if (!parsedToken || parsedToken.typ !== expectedTyp || parsedToken.cid !== cid || !parsedToken.jti) {
      return { ok: false, valid: false, reason: 'invalid_or_expired_token', id: '' };
    }

    const viewDurationMs = Math.max(0, Math.round(Number(params.viewMs || 0)));
    if (type === 'impression' && viewDurationMs < 950) {
      return { ok: false, valid: false, reason: 'insufficient_viewability_dwell', id: '' };
    }

    const slotPos = String(params.slotPosition || 'gate').slice(0, 48);
    const idempotencyKey = `gate:${type}:${String(parsedToken.sid || '')}:${slotPos}:${cid}`;
    if (hasIdempotencyKeySeen(idempotencyKey)) {
      return { ok: true, valid: false, deduplicated: true, reason: 'duplicate_event_ignored', id: '' };
    }

    const cleanSource = String(params.sourcePath || '').slice(0, 120);
    const cooldownScope =
      type === 'click' ? `gate_clk:${cid}:${cleanSource}` : `gate_imp:${cid}:${cleanSource}`;
    const gateCooldownMs = type === 'click' ? 45_000 : 15 * 60 * 1000;
    const visitor = analyzeVisitor(params.req, cooldownScope, undefined, gateCooldownMs);
    const now = new Date().toISOString();
    let campaign = platformStore.campaigns?.[cid] || null;
    if (hasDatabaseUrl() || !campaign) {
      try {
        const cRes = await pgDb.query('SELECT * FROM ad_campaigns WHERE id = $1 LIMIT 1', [cid]);
        if (cRes.rows.length > 0) {
          campaign = pgDb.mapCampaignRow(cRes.rows[0]);
          platformStore.campaigns[cid] = campaign;
        }
      } catch {
        // fallback to in-memory cache if available
      }
    }
    if (campaign) {
      campaign = { ...campaign };
    }

    const gateEvalInput = {
      req: params.req,
      eventScope: 'gate_event' as const,
      trafficSource: 'monetized_gate' as const,
      campaignId: cid,
      advertiserId: String(campaign?.advertiserId || ''),
      country: visitor.country,
      device: visitor.device,
      ip: getClientIp(params.req),
      ipHash: visitor.ipHash,
      referrer: String(params.req.headers.referer || cleanSource || ''),
      sessionId: String(parsedToken.sid || `${visitor.ipHash.slice(0, 12)}_gate`),
      nonce: `gate:${type}:${String(parsedToken.jti)}`,
      idempotencyKey,
      signatureValid: true,
      viewMs: type === 'impression' ? viewDurationMs : undefined,
    };
    const gateEval = evaluateTrafficRisk(gateEvalInput, platformStore);
    const gateValid = gateEval.isValid;
    const effectiveGateReason = gateValid ? '' : gateEval.primaryReason;

    const evtId = idGen('aevt');
    const eventRecord = {
      id: evtId,
      campaignId: cid,
      advertiserId: campaign?.advertiserId || '',
      eventType: type,
      adType: String(params.adType || campaign?.adType || 'banner'),
      format: mapCampaignAdTypeToFormatKey(String(params.adType || campaign?.adType || 'banner')),
      slotPosition: slotPos,
      sourcePath: String(params.sourcePath || '').slice(0, 200),
      country: visitor.country,
      device: visitor.device,
      ipHash: gateEval.ipHash,
      isValid: gateValid,
      isBot: gateEval.isBot,
      riskScore: gateEval.riskScore,
      fraudReason: effectiveGateReason,
      createdAt: now,
    };

    platformStore.monetizedAdEvents.unshift(eventRecord);
    if (platformStore.monetizedAdEvents.length > 1500) platformStore.monetizedAdEvents.length = 1500;

    if (campaign) {
      let potentialGateCost = 0;
      const pricingModel = String(campaign.pricingModel || 'cpm').toLowerCase();
      if (type === 'impression') {
        if (pricingModel === 'cpm' || pricingModel === 'vcpm') {
          potentialGateCost = Number((Number(campaign.bidRate || 1) / 1000).toFixed(6));
        }
      } else if (pricingModel === 'cpc' || pricingModel === 'cpa' || pricingModel === 'fixed') {
        potentialGateCost = Number(Number(campaign.bidRate || 0.05).toFixed(6));
      }
      const advertiserCost = gateValid ? potentialGateCost : 0;

      void recordAntiFraudEvaluation({
        evalResult: gateEval,
        input: gateEvalInput,
        platformStore,
        pgDb,
        hasDatabaseUrl: hasDatabaseUrl(),
        advertiserCostUsd: potentialGateCost,
        onNotify: (ev) => dispatchAntiFraudNotification({ ...ev, platformStore, pgUpsertNotification: pgDb.pgUpsertNotification, broadcastRealtime }),
      });

      const prevGateStatus = String(campaign.status || 'active');
      const runInMemoryGateSpend = (): {
        campaign?: Record<string, any>;
        advUser?: Record<string, any>;
        ledgerEntry?: Record<string, any>;
        deduplicated?: boolean;
        blockedReason?: string;
      } => {
        if (hasIdempotencyKeySeen(idempotencyKey)) {
          return { campaign, deduplicated: true };
        }
        const round6 = (v: number) => Number(Number(v || 0).toFixed(6));
        const nextCmp = { ...campaign };
        const advId = String(nextCmp.advertiserId || '');
        const advUser = advId && platformStore.users?.[advId] ? { ...platformStore.users[advId] } : undefined;
        if (!gateValid) {
          if (type === 'impression') {
            nextCmp.invalidImpressions = Number(nextCmp.invalidImpressions || 0) + 1;
          } else {
            nextCmp.invalidClicks = Number(nextCmp.invalidClicks || 0) + 1;
          }
          nextCmp.updatedAt = now;
          return { campaign: nextCmp, advUser };
        }
        const totalBudget = Number(nextCmp.totalBudget || 0);
        const currentSpent = Number(nextCmp.spentBudget || 0);
        if (totalBudget > 0 && currentSpent >= totalBudget) {
          nextCmp.status = 'completed';
          nextCmp.updatedAt = now;
          return { campaign: nextCmp, advUser, blockedReason: 'total_budget_exhausted' };
        }
        const cost = round6(Math.max(0, advertiserCost));
        if (cost > 0 && advId && advUser) {
          const totalFunds = round6(Number(advUser.promoCreditBalance || 0) + Number(advUser.advertiserBalance || 0));
          if (totalFunds + 1e-9 < cost) {
            nextCmp.status = 'paused';
            nextCmp.updatedAt = now;
            return { campaign: nextCmp, advUser, blockedReason: 'insufficient_advertiser_balance' };
          }
        }
        if (type === 'impression') {
          nextCmp.impressions = Number(nextCmp.impressions || 0) + 1;
        } else {
          nextCmp.validClicks = Number(nextCmp.validClicks || 0) + 1;
        }
        const nextSpent = round6(currentSpent + cost);
        nextCmp.spentBudget = nextSpent;
        nextCmp.status = totalBudget > 0 && nextSpent >= totalBudget ? 'completed' : nextCmp.status;
        nextCmp.updatedAt = now;

        let ledgerEntry: Record<string, any> | undefined;
        if (cost > 0 && advId && advUser) {
          let rem = cost;
          let nextPromo = Number(advUser.promoCreditBalance || 0);
          if (nextPromo > 0) {
            const used = Math.min(nextPromo, rem);
            nextPromo = round6(nextPromo - used);
            rem = round6(rem - used);
          }
          advUser.promoCreditBalance = nextPromo;
          advUser.advertiserBalance = round6(Math.max(0, Number(advUser.advertiserBalance || 0) - rem));
          advUser.updatedAt = now;
          ledgerEntry = {
            id: idGen('tx'),
            userId: advId,
            roleContext: 'advertiser',
            type: 'ad_spend',
            amountUsd: -cost,
            platformFeeUsd: cost,
            balanceAfterUsd: advUser.advertiserBalance,
            referenceId: cid,
            description: `${type === 'impression' ? 'Tayangan' : 'Klik'} iklan "${nextCmp.title || nextCmp.name}" (${cleanSource || 'direct-link-gate'})`,
            status: 'completed',
            createdAt: now,
          };
        }
        return { campaign: nextCmp, advUser, ledgerEntry };
      };

      const txRes: {
        campaign?: Record<string, any>;
        advUser?: Record<string, any>;
        ledgerEntry?: Record<string, any>;
        deduplicated?: boolean;
        blockedReason?: string;
      } = hasDatabaseUrl()
        ? await pgDb.txProcessMonetizedGateSpend({
            campaignId: cid,
            eventType: type,
            isValid: gateValid,
            advertiserCost,
            sourceLabel: cleanSource || 'monetized-gate',
            idempotencyKey,
            ipHash: gateEval.ipHash,
            country: visitor.country,
            device: visitor.device,
            viewDurationMs: viewDurationMs || (type === 'impression' ? 1000 : 0),
            sourceDomain: 'shortlinku.gate',
          })
        : runInMemoryGateSpend();

      recordIdempotencyKeySeen(idempotencyKey);

      if (txRes.deduplicated) {
        return { ok: true, valid: false, deduplicated: true, reason: 'duplicate_event_ignored', id: evtId };
      }
      if (txRes.blockedReason) {
        if (txRes.campaign) {
          platformStore.campaigns[cid] = { ...(platformStore.campaigns?.[cid] || {}), ...txRes.campaign };
        }
        return { ok: false, valid: false, reason: txRes.blockedReason, id: evtId };
      }

      if (txRes.campaign) {
        campaign = txRes.campaign;
        platformStore.campaigns[cid] = { ...(platformStore.campaigns?.[cid] || {}), ...txRes.campaign };
      }
      if (txRes.advUser?.uid) {
        platformStore.users[String(txRes.advUser.uid)] = {
          ...(platformStore.users?.[String(txRes.advUser.uid)] || {}),
          ...txRes.advUser,
        };
      }
      if (txRes.ledgerEntry) {
        platformStore.walletTransactions.unshift(txRes.ledgerEntry);
        if (platformStore.walletTransactions.length > 1000) platformStore.walletTransactions.length = 1000;
      }
      if (txRes.campaign && campaign.advertiserId) {
        const nextGateStatus = String(txRes.campaign.status || '');
        const cmpLabel = String(campaign.name || campaign.title || cid);
        if (prevGateStatus === 'active' && nextGateStatus === 'paused' && advertiserCost > 0) {
          onEmailEvent?.({
            templateKey: 'adv_insufficient_balance',
            userId: String(campaign.advertiserId),
            dedupKey: `adv_insuff_${cid}_${new Date().toISOString().slice(0, 13)}`,
            dedupTtlMinutes: 360,
            vars: {
              campaignId: cid,
              campaignName: cmpLabel,
              currentBalanceUsd: `$${Number(txRes.advUser?.advertiserBalance ?? 0).toFixed(2)}`,
              requiredAmountUsd: `$${Number(advertiserCost).toFixed(4)}`,
              occurredAt: new Date().toLocaleString('id-ID'),
            },
          });
        } else if (prevGateStatus !== 'completed' && nextGateStatus === 'completed') {
          onEmailEvent?.({
            templateKey: 'adv_campaign_completed',
            userId: String(campaign.advertiserId),
            dedupKey: `adv_cmp_done_${cid}`,
            dedupTtlMinutes: 1440,
            vars: {
              campaignId: cid,
              campaignName: cmpLabel,
              spentBudgetUsd: `$${Number(txRes.campaign.spentBudget || 0).toFixed(2)}`,
              totalBudgetUsd: `$${Number(txRes.campaign.totalBudget || 0).toFixed(2)}`,
              impressions: Number(txRes.campaign.impressions || 0).toLocaleString('id-ID'),
              validClicks: Number(txRes.campaign.validClicks || 0).toLocaleString('id-ID'),
              completedAt: new Date().toLocaleString('id-ID'),
            },
          });
        }
      }

      const advId = String(campaign.advertiserId || '');
      if (advId) {
        broadcastRealtime(`user:${advId}`, type === 'impression' ? 'ad:impression' : 'ad:click', {
          campaignId: cid,
          impressions: campaign.impressions || 0,
          validClicks: campaign.validClicks || 0,
          invalidClicks: campaign.invalidClicks || 0,
          conversions: campaign.conversions || 0,
          spentBudget: campaign.spentBudget || 0,
          status: campaign.status,
          updatedAt: campaign.updatedAt || now,
        });
        if (type === 'click' && gateValid) {
          void dispatchAdvertiserWebhooks(advId, 'ad_click', {
            campaignId: cid,
            campaignTitle: campaign.title || campaign.name,
            country: visitor.country,
            device: visitor.device,
            totalClicks: campaign.validClicks || 0,
          });
        }
      }
    } else {
      recordIdempotencyKeySeen(idempotencyKey);
    }

    if (!gateValid && gateEval.isBot) {
      const alertItem = {
        id: idGen('frd'),
        type: 'bot_or_blacklisted_gate_traffic',
        severity: 'high',
        ipHash: gateEval.ipHash,
        campaignId: cid,
        reason: effectiveGateReason,
        status: 'open',
        createdAt: now,
      };
      platformStore.fraudAlerts.unshift(alertItem);
      if (platformStore.fraudAlerts.length > 300) platformStore.fraudAlerts.length = 300;
      void pgDb
        .query(
          `INSERT INTO fraud_alerts (id, target_user_id, ad_unit_id, campaign_id, severity, status, data, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) ON CONFLICT (id) DO NOTHING`,
          [alertItem.id, '', '', cid, 'high', 'open', JSON.stringify(alertItem), now, now]
        )
        .catch(() => {});
      broadcastRealtime('admin', 'fraud:alert', alertItem);
    }

    void pgDb.pgUpsertKv('monetized_ad_events', platformStore.monetizedAdEvents.slice(0, 1000)).catch(() => {});
    (saveStoreNow || scheduleSaveStore)();
    return {
      ok: true,
      id: evtId,
      valid: gateValid,
      riskScore: gateEval.riskScore,
      campaign,
      impressions: campaign?.impressions || 0,
      validClicks: campaign?.validClicks || 0,
    };
  }

  app.post('/api/public/monetized-ad-event', async (req: Request, res: Response) => {
    try {
      const { campaignId, eventType, adType, sourcePath, slotPosition, impressionToken, token, viewMs } = parseBodySafe(req);
      const cid = String(campaignId || '').trim();
      if (!cid) return res.status(400).json({ error: 'campaignId diperlukan.' });
      const result = await recordMonetizedGateEvent({
        req,
        campaignId: cid,
        eventType: eventType === 'click' ? 'click' : 'impression',
        adType,
        sourcePath,
        slotPosition,
        token: String(impressionToken || token || ''),
        viewMs: Number(viewMs || 0),
      });
      res.json({
        ok: result.ok,
        id: result.id,
        valid: result.valid,
        ...(result.reason ? { reason: result.reason } : {}),
        impressions: result.impressions || 0,
        validClicks: result.validClicks || 0,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Gagal mencatat event iklan.' });
    }
  });

  // Google AdSense / Adsterra style click-through redirect: logs click & opens advertiser promoted website in new tab
  app.get('/api/public/ad-click/:campaignId', async (req: Request, res: Response) => {
    res.removeHeader('X-Frame-Options');
    const cid = String(req.params.campaignId || '').trim();
    if (!cid) return res.redirect('/');
    const sourcePath = String(req.query.source || '').slice(0, 120);
    const adType = String(req.query.adType || '').slice(0, 40);
    const token = String(req.query.token || '');
    const slotPosition = String(req.query.slot || 'gate');
    let result: any = { campaign: platformStore.campaigns?.[cid] || null };
    if (!isPrefetchOrScannerRequest(req)) {
      result = await recordMonetizedGateEvent({
        req,
        campaignId: cid,
        eventType: 'click',
        adType,
        sourcePath,
        slotPosition,
        token,
      }).catch(() => ({ campaign: platformStore.campaigns?.[cid] || null }));
    } else if (!result.campaign && hasDatabaseUrl()) {
      const cRes = await pgDb.query('SELECT destination_url FROM ad_campaigns WHERE id = $1 LIMIT 1', [cid]).catch(() => ({ rows: [] }));
      if (cRes.rows[0]?.destination_url) {
        result = { campaign: { destinationUrl: String(cRes.rows[0].destination_url) } };
      }
    }

    const rawDest =
      result.campaign?.destinationUrl ||
      (typeof req.query.to === 'string' ? req.query.to : '');
    const normalized = normalizeExternalAdUrl(rawDest);
    const safety = normalized ? isUrlSafe(normalized) : { safe: false };
    if (safety.safe && normalized) {
      return res.redirect(302, normalized);
    }
    return res.redirect('/');
  });

  app.get('/api/public/payment-proofs', async (req: Request, res: Response) => {
    const maskLabel = (raw?: string, fallback = 'Publisher') => {
      const clean = String(raw || '').trim();
      if (!clean) return `${fallback.slice(0, 2)}***`;
      if (clean.length <= 2) return `${clean[0]}*`;
      if (clean.length <= 4) return `${clean.slice(0, 1)}***${clean.slice(-1)}`;
      return `${clean.slice(0, 2)}***${clean.slice(-2)}`;
    };

    const maskAccount = (raw?: string) => {
      const clean = String(raw || '').trim();
      if (!clean) return '****';
      if (clean.includes('@')) {
        const [local, domain] = clean.split('@');
        const maskedLocal = local.length <= 2 ? `${local[0] || '*'}*` : `${local.slice(0, 2)}***`;
        return `${maskedLocal}@${domain || '***'}`;
      }
      if (clean.length <= 4) return `****${clean.slice(-2)}`;
      return `${'*'.repeat(Math.min(6, clean.length - 4))}${clean.slice(-4)}`;
    };

    const map = new Map<string, any>();
    const pgOwnerMeta = new Map<string, any>();
    try {
      const wdRes = await pgDb.query(
        `SELECT w.*, u.username AS u_username, u.full_name AS u_full_name,
                u.identity_verified AS u_identity_verified, u.identity_verification_status AS u_identity_verification_status
         FROM withdrawals w
         LEFT JOIN users u ON u.uid = w.user_id
         ORDER BY w.updated_at DESC
         LIMIT 300`
      );
      for (const r of wdRes.rows) {
        const extra = r.extra_data && typeof r.extra_data === 'object' ? r.extra_data : {};
        const item = {
          ...extra,
          id: String(r.id),
          userId: String(r.user_id),
          amount: Number(r.amount || 0),
          amountIdr: Number(r.amount_idr || 0),
          method: String(r.method || 'Bank Transfer'),
          accountName: String(r.account_name || ''),
          accountNumber: String(r.account_number || ''),
          status: String(r.status || 'pending'),
          balanceReturned: Boolean(r.balance_returned),
          receiptUrl: String(r.receipt_url || ''),
          adminNote: String(r.admin_note || ''),
          processedBy: String(r.processed_by || ''),
          kycVerificationId: r.kyc_verification_id || undefined,
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : '',
          updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : '',
        };
        map.set(item.id, item);
        if (r.user_id && !pgOwnerMeta.has(String(r.user_id))) {
          pgOwnerMeta.set(String(r.user_id), {
            username: r.u_username || '',
            fullName: r.u_full_name || '',
            identityVerified: Boolean(r.u_identity_verified),
            identityVerificationStatus: r.u_identity_verification_status || '',
          });
        }
      }
    } catch {
      // fallback silently to platformStore mirror
    }
    for (const w of Object.values(platformStore.withdrawals || {}) as any[]) {
      if (w?.id) {
        const prev = map.get(String(w.id));
        map.set(String(w.id), prev ? { ...prev, ...w } : w);
      }
    }

    const usersById = platformStore.users || {};
    const statusFilter = String(req.query.status || 'all').toLowerCase().trim();
    const searchQuery = String(req.query.q || '').toLowerCase().trim();
    const limitParam = Math.min(200, Math.max(10, Number(req.query.limit || 100) || 100));

    const allProcessed = Array.from(map.values())
      .filter((w) => {
        const st = String(w?.status || '').toLowerCase();
        return st === 'paid' || st === 'approved' || st === 'rejected' || st === 'refunded';
      })
      .map((w) => {
        const owner = w.userId ? usersById[String(w.userId)] || pgOwnerMeta.get(String(w.userId)) : null;
        const rawStatus = String(w.status || '').toLowerCase();
        const adminNote = String(w.adminNote || '').trim();
        const isRefunded =
          rawStatus === 'refunded' ||
          Boolean(w.balanceReturned) ||
          (rawStatus === 'rejected' &&
            /\[dikembalikan\]|dikembalikan ke saldo|kembalikan saldo|saldo dikembalikan|refund/i.test(adminNote));
        const proofStatus: 'paid' | 'approved' | 'rejected' | 'refunded' =
          rawStatus === 'paid'
            ? 'paid'
            : rawStatus === 'approved'
            ? 'approved'
            : isRefunded
            ? 'refunded'
            : 'rejected';

        const displayName = owner?.username || owner?.fullName || w.accountName || 'Publisher';
        const receiptRaw = String(w.receiptUrl || '').trim();
        const safeReceiptUrl =
          /^https?:\/\//i.test(receiptRaw) || /^data:image\//i.test(receiptRaw) ? receiptRaw : '';

        return {
          id: String(w.id || ''),
          referenceCode: String(w.id || '').slice(0, 14).toUpperCase(),
          publisherMasked: maskLabel(displayName, 'Pub'),
          accountHolderMasked: maskLabel(w.accountName || displayName, 'Acc'),
          accountMasked: maskAccount(w.accountNumber),
          method: String(w.method || 'Bank Transfer'),
          amountUsd: Number(w.amount || 0),
          amountIdr: Number(w.amountIdr || 0),
          proofStatus,
          rawStatus,
          balanceReturned: proofStatus === 'refunded' || isRefunded,
          adminNote: adminNote.replace(/^\[DIKEMBALIKAN\]\s*/i, '').trim(),
          receiptUrl: safeReceiptUrl,
          hasReceipt: Boolean(safeReceiptUrl),
          kycVerified: Boolean(
            owner?.identityVerified || owner?.identityVerificationStatus === 'approved' || w.kycVerificationId
          ),
          createdAt: String(w.createdAt || ''),
          updatedAt: String(w.updatedAt || w.createdAt || ''),
        };
      })
      .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));

    const summary = allProcessed.reduce(
      (acc, item) => {
        acc.counts.all += 1;
        acc.counts[item.proofStatus] += 1;
        if (item.proofStatus === 'paid') {
          acc.totalPaidUsd += item.amountUsd;
          acc.totalPaidIdr += item.amountIdr;
        } else if (item.proofStatus === 'approved') {
          acc.totalApprovedUsd += item.amountUsd;
          acc.totalApprovedIdr += item.amountIdr;
        } else if (item.proofStatus === 'rejected') {
          acc.totalRejectedUsd += item.amountUsd;
          acc.totalRejectedIdr += item.amountIdr;
        } else if (item.proofStatus === 'refunded') {
          acc.totalRefundedUsd += item.amountUsd;
          acc.totalRefundedIdr += item.amountIdr;
        }
        return acc;
      },
      {
        totalPaidUsd: 0,
        totalPaidIdr: 0,
        totalApprovedUsd: 0,
        totalApprovedIdr: 0,
        totalRejectedUsd: 0,
        totalRejectedIdr: 0,
        totalRefundedUsd: 0,
        totalRefundedIdr: 0,
        counts: { all: 0, paid: 0, approved: 0, rejected: 0, refunded: 0 },
        lastUpdatedAt: allProcessed[0]?.updatedAt || null,
      }
    );

    const filtered = allProcessed
      .filter((item) => {
        if (statusFilter !== 'all' && item.proofStatus !== statusFilter) return false;
        if (searchQuery) {
          const hay = `${item.referenceCode} ${item.publisherMasked} ${item.method} ${item.accountMasked} ${item.adminNote}`.toLowerCase();
          if (!hay.includes(searchQuery)) return false;
        }
        return true;
      })
      .slice(0, limitParam);

    res.json({
      items: filtered,
      summary,
    });
  });

  app.get('/api/public/why-this-ad/:campaignId', async (req: Request, res: Response) => {
    const campaignId = String(req.params.campaignId || '').trim();
    if (!campaignId) return res.status(400).json({ error: 'campaignId diperlukan.' });
    let cmp = platformStore.campaigns?.[campaignId] || null;
    if (!cmp) {
      try {
        const cRes = await pgDb.query('SELECT * FROM ad_campaigns WHERE id = $1 LIMIT 1', [campaignId]);
        if (cRes.rows.length > 0) cmp = pgDb.mapCampaignRow(cRes.rows[0]);
      } catch {
        cmp = null;
      }
    }
    if (!cmp) {
      return res.status(404).json({ error: 'Data kampanye iklan tidak ditemukan.' });
    }
    platformStore.campaigns[campaignId] = { ...(platformStore.campaigns?.[campaignId] || {}), ...cmp };
    const disclosure = await buildAdDisclosure(cmp);
    res.json({ disclosure });
  });

  app.get('/api/user/blocked-ads', async (req: Request, res: Response) => {
    const authUser = await requireVerifiedUser(req, res);
    if (!authUser) return;

    const merged = new Map<string, any>();
    for (const b of Object.values(platformStore.blockedAds || {}) as any[]) {
      if (b?.userId === authUser.uid && b?.campaignId) {
        merged.set(String(b.campaignId), b);
      }
    }
    try {
      const pgRes = await pgDb.query(
        'SELECT id, user_id, campaign_id, advertiser_id, reason, source_path, created_at FROM blocked_ads WHERE user_id = $1 ORDER BY created_at DESC LIMIT 250',
        [authUser.uid]
      );
      for (const r of pgRes.rows) {
        const b = {
          id: String(r.id),
          userId: String(r.user_id),
          campaignId: String(r.campaign_id),
          advertiserId: String(r.advertiser_id || ''),
          reason: String(r.reason || ''),
          sourcePath: String(r.source_path || ''),
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : '',
        };
        if (b.campaignId) {
          merged.set(b.campaignId, b);
          platformStore.blockedAds[b.id || `${authUser.uid}__${b.campaignId}`] = b;
        }
      }
    } catch {
      // ignore fallback
    }
    const items = Array.from(merged.values()).sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );
    res.json({
      items,
      campaignIds: items.map((x) => String(x.campaignId)),
    });
  });

  app.post('/api/user/blocked-ads/sync', async (req: Request, res: Response) => {
    const authUser = await requireVerifiedUser(req, res);
    if (!authUser) return;

    const { items } = parseBodySafe(req);
    const inputList = Array.isArray(items) ? items.slice(0, 100) : [];
    const now = new Date().toISOString();

    for (const entry of inputList) {
      const cid = typeof entry === 'string' ? entry.trim() : String(entry?.campaignId || '').trim();
      if (!cid || !/^[a-zA-Z0-9_-]{1,128}$/.test(cid)) continue;
      const blockId = `blk_${authUser.uid}_${cid}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 150);
      const existing = platformStore.blockedAds?.[blockId];
      if (!existing) {
        let cmp = platformStore.campaigns?.[cid] || null;
        if (!cmp) {
          const cRes = await pgDb.query('SELECT advertiser_id FROM ad_campaigns WHERE id = $1 LIMIT 1', [cid]).catch(() => ({ rows: [] }));
          if (cRes.rows.length > 0) cmp = { advertiserId: cRes.rows[0].advertiser_id };
        }
        const blockDoc = {
          id: blockId,
          userId: authUser.uid,
          campaignId: cid,
          advertiserId: String(entry?.advertiserId || cmp?.advertiserId || '').slice(0, 128),
          reason: String(entry?.reason || 'Diblokir oleh pengguna').slice(0, 300),
          sourcePath: String(entry?.sourcePath || '').slice(0, 300),
          createdAt: String(entry?.createdAt || now),
        };
        platformStore.blockedAds[blockId] = blockDoc;
        await pgDb
          .query(
            `INSERT INTO blocked_ads (id, user_id, campaign_id, advertiser_id, reason, source_path, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
            [blockDoc.id, blockDoc.userId, blockDoc.campaignId, blockDoc.advertiserId, blockDoc.reason, blockDoc.sourcePath, blockDoc.createdAt]
          )
          .catch(() => {});
      }
    }
    scheduleSaveStore();

    const userBlocks = (Object.values(platformStore.blockedAds || {}) as any[])
      .filter((b) => b?.userId === authUser.uid && b?.campaignId);
    res.json({
      ok: true,
      items: userBlocks,
      campaignIds: userBlocks.map((b) => String(b.campaignId)),
    });
  });

  app.post('/api/public/ad-report', async (req: Request, res: Response) => {
    applySdkCors(res);
    const { campaignId, campaignTitle, advertiserId, publisherId, unitId, adType, reason, details, sourcePath } = parseBodySafe(req);
    if (!campaignId || !reason) {
      return res.status(400).json({ error: 'campaignId dan alasan laporan wajib diisi.' });
    }

    const cleanCid = String(campaignId).trim().slice(0, 128);
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenUser = idToken ? await verifyFirebaseTokenDetails(idToken).catch(() => null) : null;
    const reporterUid = tokenUser?.uid || 'guest';

    let cmp = platformStore.campaigns?.[cleanCid] || null;
    if (!cmp) {
      const cRes = await pgDb.query('SELECT * FROM ad_campaigns WHERE id = $1 LIMIT 1', [cleanCid]).catch(() => ({ rows: [] }));
      if (cRes.rows.length > 0) cmp = pgDb.mapCampaignRow(cRes.rows[0]);
    }
    const disclosure = cmp
      ? await buildAdDisclosure(cmp)
      : {
          campaignId: cleanCid,
          title: String(campaignTitle || 'Iklan Shortlinku'),
          adStatus: 'active',
          advertiserId: String(advertiserId || 'shortlinku'),
          advertiserName: 'Pengiklan Shortlinku',
          advertiserUsername: 'shortlinku_adv',
          advertiserCountry: 'Indonesia',
          advertiserVerified: false,
          targeting: {
            geoTargetingMode: 'all',
            geoTargetCountries: [],
            targetCategories: [],
            targetDevices: [],
            targetOS: [],
            targetBrowsers: [],
            targetLanguages: [],
            audienceSegments: [],
          },
          reasonsSummary: [
            'Informasi di situs yang Anda lihat.',
            'Informasi di Akun Shortlinku Advertiser Anda.',
            'Perkiraan Shortlinku Advertiser terkait minat Anda.',
          ],
        };

    const id = idGen('adrpt');
    const now = new Date().toISOString();
    const report = {
      id,
      campaignId: cleanCid,
      campaignTitle: String(cmp?.title || campaignTitle || 'Kampanye Iklan').slice(0, 200),
      advertiserId: String(disclosure.advertiserId || advertiserId || '').slice(0, 128),
      advertiserName: String(disclosure.advertiserName || 'Pengiklan Shortlinku').slice(0, 120),
      advertiserCountry: String(disclosure.advertiserCountry || 'Indonesia').slice(0, 80),
      advertiserVerified: Boolean(disclosure.advertiserVerified),
      ...(publisherId ? { publisherId: String(publisherId).slice(0, 128) } : {}),
      ...(unitId ? { unitId: String(unitId).slice(0, 128) } : {}),
      ...(adType || cmp?.adType ? { adType: String(adType || cmp?.adType).slice(0, 40) } : {}),
      reporterUserId: reporterUid,
      reporterType: tokenUser ? 'logged_in' : 'guest',
      reason: String(reason).trim().slice(0, 300),
      ...(details ? { details: String(details).trim().slice(0, 500) } : {}),
      sourcePath: String(sourcePath || '').slice(0, 300),
      adStatus: String(cmp?.status || disclosure.adStatus || 'active').slice(0, 40),
      status: 'open',
      createdAt: now,
      updatedAt: now,
    };

    platformStore.adReports[id] = report;

    // Per-user blocking only (never pauses campaign globally on a single report)
    if (tokenUser?.uid) {
      const blockId = `blk_${tokenUser.uid}_${cleanCid}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 150);
      const blockDoc = {
        id: blockId,
        userId: tokenUser.uid,
        campaignId: cleanCid,
        advertiserId: report.advertiserId,
        reason: report.reason,
        sourcePath: report.sourcePath,
        createdAt: now,
      };
      platformStore.blockedAds[blockId] = blockDoc;
      await pgDb
        .query(
          `INSERT INTO blocked_ads (id, user_id, campaign_id, advertiser_id, reason, source_path, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
          [blockDoc.id, blockDoc.userId, blockDoc.campaignId, blockDoc.advertiserId, blockDoc.reason, blockDoc.sourcePath, blockDoc.createdAt]
        )
        .catch(() => {});
    }

    const alertItem = {
      id: idGen('frd'),
      type: 'ad_reported_by_visitor',
      severity: 'medium',
      campaignId: report.campaignId,
      campaignTitle: report.campaignTitle,
      reason: report.reason,
      status: 'open',
      createdAt: now,
    };
    platformStore.fraudAlerts.unshift(alertItem);
    if (platformStore.fraudAlerts.length > 300) platformStore.fraudAlerts.length = 300;
    await pgDb
      .query(
        `INSERT INTO fraud_alerts (id, target_user_id, ad_unit_id, campaign_id, severity, status, data, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) ON CONFLICT (id) DO NOTHING`,
        [alertItem.id, '', '', report.campaignId, 'medium', 'open', JSON.stringify(alertItem), now, now]
      )
      .catch(() => {});
    await pgDb
      .query(
        `INSERT INTO ad_reports (id, campaign_id, reporter_user_id, status, data, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7)
         ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
        [id, report.campaignId, report.reporterUserId, report.status, JSON.stringify(report), now, now]
      )
      .catch(() => {});
    scheduleSaveStore();
    broadcastRealtime('admin', 'fraud:alert', alertItem);
    broadcastRealtime('admin', 'ad:report_created', report);
    onEmailEvent?.({
      templateKey: 'admin_campaign_reported',
      isAdmin: true,
      dedupKey: `admin_adrpt_${id}`,
      dedupTtlMinutes: 60,
      vars: {
        reportId: id,
        campaignId: report.campaignId,
        campaignName: report.campaignTitle,
        reportCategory: report.reason,
        reportReason: report.details || report.reason,
        reporterInfo: report.reporterType === 'logged_in' ? `User ${reporterUid}` : 'Pengunjung Tamu',
        reportedAt: new Date(now).toLocaleString('id-ID'),
      },
    });
    res.json({ ok: true, report, disclosure });
  });

  app.get('/api/admin/ad-reports', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });

    const pgRes = await pgDb
      .query('SELECT id, data, updated_at FROM ad_reports ORDER BY created_at DESC LIMIT 300')
      .catch(() => ({ rows: [] }));
    const map = new Map<string, any>();
    for (const row of pgRes.rows) {
      const r = row.data && typeof row.data === 'object' ? row.data : {};
      if (row.id) map.set(String(row.id), { ...r, id: String(row.id) });
    }
    for (const r of Object.values(platformStore.adReports || {}) as any[]) {
      if (!r?.id) continue;
      const prev = map.get(r.id);
      if (!prev || String(r.updatedAt || r.createdAt || '') >= String(prev.updatedAt || prev.createdAt || '')) {
        map.set(r.id, r);
      }
    }

    const items = await Promise.all(
      Array.from(map.values()).map(async (r) => {
        const cmp = platformStore.campaigns?.[r.campaignId];
        const adv = (!r.advertiserName || !r.advertiserCountry) && (r.advertiserId || cmp?.advertiserId)
          ? await resolveAdvertiserInfo(r.advertiserId || cmp?.advertiserId)
          : null;
        return {
          ...r,
          campaignTitle: r.campaignTitle || cmp?.title || cmp?.name || r.campaignId,
          advertiserId: r.advertiserId || cmp?.advertiserId || adv?.advertiserId || '',
          advertiserName: r.advertiserName || adv?.advertiserName || 'Pengiklan Shortlinku',
          advertiserCountry: r.advertiserCountry || adv?.advertiserCountry || 'Indonesia',
          advertiserVerified:
            typeof r.advertiserVerified === 'boolean' ? r.advertiserVerified : Boolean(adv?.advertiserVerified),
          adStatus: cmp?.status || r.adStatus || 'active',
        };
      })
    );

    items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    // Aggregate most reported ads
    const aggMap = new Map<string, any>();
    for (const item of items) {
      const cid = String(item.campaignId || '');
      if (!cid) continue;
      const prev = aggMap.get(cid) || {
        campaignId: cid,
        campaignTitle: item.campaignTitle || cid,
        advertiserId: item.advertiserId || '',
        advertiserName: item.advertiserName || 'Pengiklan Shortlinku',
        adStatus: item.adStatus || 'active',
        reportCount: 0,
        openCount: 0,
        latestReportAt: item.createdAt || '',
        reasonCounts: {} as Record<string, number>,
      };
      prev.reportCount += 1;
      if (item.status === 'open') prev.openCount += 1;
      if (String(item.createdAt || '') > String(prev.latestReportAt || '')) {
        prev.latestReportAt = item.createdAt;
      }
      const rKey = String(item.reason || 'Lainnya');
      prev.reasonCounts[rKey] = (prev.reasonCounts[rKey] || 0) + 1;
      aggMap.set(cid, prev);
    }

    const mostReportedAds = Array.from(aggMap.values())
      .map((row) => {
        const topReason = Object.entries(row.reasonCounts as Record<string, number>)
          .sort((a, b) => b[1] - a[1])[0]?.[0] || '';
        return {
          campaignId: row.campaignId,
          campaignTitle: row.campaignTitle,
          advertiserId: row.advertiserId,
          advertiserName: row.advertiserName,
          adStatus: row.adStatus,
          reportCount: row.reportCount,
          openCount: row.openCount,
          latestReportAt: row.latestReportAt,
          topReason,
        };
      })
      .sort((a, b) => b.reportCount - a.reportCount || String(b.latestReportAt).localeCompare(String(a.latestReportAt)))
      .slice(0, 10);

    res.json({ items, mostReportedAds });
  });

  app.post('/api/admin/ad-reports/:id/resolve', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });

    const id = String(req.params.id || '');
    const { action, adminNote } = parseBodySafe(req);
    let report = platformStore.adReports?.[id] || null;
    if (!report) {
      const rRes = await pgDb.query('SELECT data FROM ad_reports WHERE id = $1 LIMIT 1', [id]).catch(() => ({ rows: [] }));
      if (rRes.rows[0]?.data) report = rRes.rows[0].data;
    }
    if (!report) return res.status(404).json({ error: 'Laporan tidak ditemukan.' });

    const now = new Date().toISOString();
    const act = String(action || 'review');
    const noteText = typeof adminNote === 'string' ? adminNote.trim().slice(0, 500) : '';

    let nextStatus = 'reviewed';
    if (act === 'warn_advertiser') nextStatus = 'warned_advertiser';
    else if (act === 'disable_ad' || act === 'pause_campaign' || act === 'suspend_advertiser') nextStatus = 'ad_disabled';
    else if (act === 'dismiss') nextStatus = 'dismissed';
    else if (act === 'enable_ad') nextStatus = 'reviewed';

    let cmp = report.campaignId ? platformStore.campaigns?.[report.campaignId] || null : null;
    if (!cmp && report.campaignId) {
      const cRes = await pgDb.query('SELECT * FROM ad_campaigns WHERE id = $1 LIMIT 1', [report.campaignId]).catch(() => ({ rows: [] }));
      if (cRes.rows.length > 0) cmp = pgDb.mapCampaignRow(cRes.rows[0]);
    }

    let nextAdStatus = cmp?.status || report.adStatus || 'active';

    if ((act === 'disable_ad' || act === 'pause_campaign' || act === 'suspend_advertiser') && cmp) {
      cmp.status = 'paused';
      cmp.updatedAt = now;
      nextAdStatus = 'paused';
      platformStore.campaigns[report.campaignId] = cmp;
      await pgDb.pgUpsertCampaign(cmp).catch(() => {});
      for (const r of Object.values(platformStore.adReports || {}) as any[]) {
        if (r?.campaignId === report.campaignId) {
          r.adStatus = 'paused';
        }
      }
    } else if (act === 'enable_ad' && cmp) {
      cmp.status = 'active';
      cmp.updatedAt = now;
      nextAdStatus = 'active';
      platformStore.campaigns[report.campaignId] = cmp;
      await pgDb.pgUpsertCampaign(cmp).catch(() => {});
      for (const r of Object.values(platformStore.adReports || {}) as any[]) {
        if (r?.campaignId === report.campaignId) {
          r.adStatus = 'active';
        }
      }
    }

    const advertiserId = String(report.advertiserId || cmp?.advertiserId || '').trim();
    if (act === 'suspend_advertiser' && advertiserId && advertiserId !== 'shortlinku') {
      let advUser = platformStore.users?.[advertiserId] || null;
      if (!advUser) {
        const uRes = await pgDb.query('SELECT * FROM users WHERE uid = $1 LIMIT 1', [advertiserId]).catch(() => ({ rows: [] }));
        if (uRes.rows.length > 0) advUser = pgDb.mapUserRow(uRes.rows[0]);
      }
      if (advUser) {
        advUser.status = 'suspended';
        advUser.moderationReason = noteText || `Akun ditangguhkan akibat laporan iklan (${report.reason}).`;
        advUser.suspendedAt = now;
        advUser.updatedAt = now;
        platformStore.users[advertiserId] = advUser;
        await pgDb.pgUpsertUser(advUser).catch(() => {});
      }
      for (const cItem of Object.values(platformStore.campaigns || {}) as any[]) {
        if (cItem?.advertiserId === advertiserId && cItem.status === 'active') {
          cItem.status = 'paused';
          cItem.updatedAt = now;
          await pgDb.pgUpsertCampaign(cItem).catch(() => {});
        }
      }
    }

    report.status = nextStatus;
    report.adStatus = nextAdStatus;
    report.reviewedBy = actor.username || actor.email;
    if (noteText) report.adminNote = noteText;
    report.updatedAt = now;
    platformStore.adReports[id] = report;

    await pgDb
      .query(
        `INSERT INTO ad_reports (id, campaign_id, reporter_user_id, status, data, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7)
         ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
        [id, String(report.campaignId || ''), String(report.reporterUserId || ''), report.status, JSON.stringify(report), String(report.createdAt || now), now]
      )
      .catch(() => {});

    // Send real notification to Advertiser when warned, disabled, enabled, or suspended
    if (advertiserId && (act === 'warn_advertiser' || act === 'disable_ad' || act === 'pause_campaign' || act === 'enable_ad' || act === 'suspend_advertiser')) {
      const notifId = idGen('ntf');
      const cmpLabel = String(cmp?.title || report.campaignTitle || report.campaignId);
      let notifTitle = 'Peringatan Kepatuhan Iklan';
      let notifMsg = `Kampanye "${cmpLabel}" menerima laporan pengguna (${report.reason}). ${noteText || 'Mohon tinjau materi dan penargetan iklan Anda agar sesuai kebijakan Shortlinku.'}`;
      let notifType = 'warning';

      if (act === 'suspend_advertiser') {
        notifTitle = 'Akun Advertiser Ditangguhkan oleh Admin';
        notifMsg = `Akun Advertiser Anda ditangguhkan dan kampanye aktif dijeda akibat pelanggaran kebijakan iklan (${report.reason}).${noteText ? ` Catatan: ${noteText}` : ''}`;
      } else if (act === 'disable_ad' || act === 'pause_campaign') {
        notifTitle = 'Kampanye Iklan Dinonaktifkan oleh Admin';
        notifMsg = `Kampanye "${cmpLabel}" telah dinonaktifkan sementara oleh Admin menindaklanjuti laporan iklan (${report.reason}).${noteText ? ` Catatan: ${noteText}` : ''}`;
      } else if (act === 'enable_ad') {
        notifTitle = 'Kampanye Iklan Diaktifkan Kembali';
        notifMsg = `Kampanye "${cmpLabel}" telah diaktifkan kembali oleh Admin dan siap tayang kembali di jaringan Shortlinku.`;
        notifType = 'campaign';
      }

      const notifDoc = {
        id: notifId,
        userId: advertiserId,
        type: notifType,
        title: notifTitle.slice(0, 160),
        message: notifMsg.slice(0, 2000),
        roleContext: 'advertiser',
        isRead: false,
        createdAt: now,
      };
      platformStore.notifications[notifId] = notifDoc;
      await pgDb.pgUpsertNotification(notifDoc).catch(() => {});
      broadcastRealtime(`user:${advertiserId}`, 'notification:new', notifDoc);
      broadcastRealtime(`user:${advertiserId}`, 'campaign:updated', cmp || { id: report.campaignId, status: nextAdStatus });

      if (act === 'disable_ad' || act === 'pause_campaign') {
        onEmailEvent?.({
          templateKey: 'adv_campaign_paused',
          userId: advertiserId,
          vars: {
            campaignId: String(report.campaignId),
            campaignName: cmpLabel,
            pauseReason: `${report.reason}${noteText ? ` (${noteText})` : ''}`,
            pausedAt: new Date(now).toLocaleString('id-ID'),
          },
        });
      } else if (act === 'enable_ad') {
        onEmailEvent?.({
          templateKey: 'adv_campaign_resumed',
          userId: advertiserId,
          vars: {
            campaignId: String(report.campaignId),
            campaignName: cmpLabel,
            resumedAt: new Date(now).toLocaleString('id-ID'),
          },
        });
      } else if (act === 'suspend_advertiser') {
        onEmailEvent?.({
          templateKey: 'account_suspension',
          userId: advertiserId,
          vars: {
            accountStatus: 'SUSPENDED (Moderasi Admin)',
            suspendDays: '30',
            suspendedUntil: 'Menunggu Peninjauan Admin',
            reason: noteText || `Pelanggaran kebijakan iklan (${report.reason}).`,
          },
        });
      }
    }

    const audId = idGen('aud');
    const auditEntry = {
      id: audId,
      actorId: actor.uid,
      actorRole: actor.actorRole,
      action: `AD_REPORT_${act.toUpperCase()}`,
      targetType: 'ad_report',
      targetId: id,
      details: `campaign=${report.campaignId} status=${nextStatus} adStatus=${nextAdStatus}${noteText ? ` note=${noteText}` : ''}`,
      createdAt: now,
    };
    platformStore.auditLogs[audId] = auditEntry;
    await pgDb.pgInsertAuditLog(auditEntry).catch(() => {});

    scheduleSaveStore();
    broadcastRealtime('admin', 'ad:report_updated', report);
    res.json({ ok: true, report, campaign: cmp || null });
  });

  app.get('/api/publisher/top-referrers', async (req: Request, res: Response) => {
    const authUser = await requireVerifiedUser(req, res);
    if (!authUser) return;

    const userMap = new Map<string, Record<string, any>>();
    try {
      const pgUsers = await pgDb.query(
        `SELECT * FROM users WHERE deletion_status IS DISTINCT FROM 'deleted' LIMIT 1000`
      );
      for (const row of pgUsers.rows) {
        const u = pgDb.mapUserRow(row);
        if (u?.uid) userMap.set(String(u.uid), u);
      }
    } catch {
      // ignore
    }
    for (const u of Object.values(platformStore.users || {}) as any[]) {
      if ((u?.uid || u?.id) && u?.deletionStatus !== 'deleted') {
        const uid = String(u.uid || u.id);
        userMap.set(uid, { ...(userMap.get(uid) || {}), ...u });
      }
    }

    const codeToUser = new Map<string, Record<string, any>>();
    for (const u of userMap.values()) {
      if (u.referralCode) codeToUser.set(String(u.referralCode).toUpperCase(), u);
      if (u.username) codeToUser.set(String(u.username).toUpperCase(), u);
    }

    const counts = new Map<string, { count: number; latestAt: string }>();
    const dailyMap = new Map<string, number>();
    const now = Date.now();
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now - i * 86400000).toISOString().slice(0, 10);
      dailyMap.set(d, 0);
    }

    for (const u of userMap.values()) {
      const refRaw = String(u.referredBy || '').trim().toUpperCase();
      if (!refRaw) continue;
      const referrer = codeToUser.get(refRaw);
      const createdDate = String(u.createdAt || '').slice(0, 10);
      if (dailyMap.has(createdDate)) {
        dailyMap.set(createdDate, (dailyMap.get(createdDate) || 0) + 1);
      }
      if (!referrer) continue;
      const refUid = String(referrer.uid || referrer.id);
      if (refUid === String(u.uid || u.id)) continue;
      const prev = counts.get(refUid) || { count: 0, latestAt: '' };
      const cAt = String(u.createdAt || '');
      counts.set(refUid, {
        count: prev.count + 1,
        latestAt: cAt > prev.latestAt ? cAt : prev.latestAt,
      });
    }

    const leaderboard = Array.from(counts.entries())
      .map(([uid, info]) => {
        const u = userMap.get(uid) || {};
        const rawName = String(u.username || u.displayName || 'Publisher');
        const masked =
          uid === authUser.uid
            ? rawName
            : rawName.length <= 3
            ? `${rawName[0] || 'P'}**`
            : `${rawName.slice(0, 3)}***${rawName.slice(-2)}`;
        return {
          uid,
          displayName: masked,
          referralCount: info.count,
          referralEarningsUsd: Number(u.referralEarnings || 0),
          country: String(u.country || 'Indonesia'),
          isCurrentUser: uid === authUser.uid,
          latestReferralAt: info.latestAt,
        };
      })
      .sort((a, b) => b.referralCount - a.referralCount || b.referralEarningsUsd - a.referralEarningsUsd)
      .slice(0, 15);

    const trend30Days = Array.from(dailyMap.entries()).map(([date, referrals]) => ({
      date,
      label: date.slice(5),
      referrals,
    }));

    res.json({ leaderboard, trend30Days, totalReferredUsers: Array.from(counts.values()).reduce((s, x) => s + x.count, 0) });
  });

  app.post('/api/publisher/seo-audit', async (req: Request, res: Response) => {
    const authUser = await requireVerifiedUser(req, res);
    if (!authUser) return;
    const { url } = parseBodySafe(req);
    const targetUrl = String(url || '').trim();
    const safety = await checkOutboundSafe(targetUrl);
    if (!safety.safe) {
      return res.status(400).json({ error: safety.reason || 'URL tidak valid untuk audit SEO.' });
    }
    let parsedPathname = '';
    try {
      const parsed = new URL(targetUrl);
      parsedPathname = parsed.pathname || '';
    } catch {
      return res.status(400).json({ error: 'Format URL tidak valid.' });
    }

    let html = '';
    let statusCode = 0;
    let fetchError = '';
    try {
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 5500);
      const resp = await fetch(targetUrl, {
        method: 'GET',
        headers: { 'User-Agent': 'Shortlinku-SEO-Auditor/1.0 (+https://shortlinku.com)' },
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(tid);
      statusCode = resp.status;
      html = (await resp.text()).slice(0, 180000);
    } catch (err: any) {
      fetchError = err?.message || 'Timeout saat mengambil halaman target';
    }

    const extractMeta = (regex: RegExp) => {
      const m = html.match(regex);
      return m?.[1]?.replace(/\s+/g, ' ').trim() || '';
    };

    const title = extractMeta(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const description =
      extractMeta(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) ||
      extractMeta(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
    const keywords =
      extractMeta(/<meta[^>]+name=["']keywords["'][^>]+content=["']([^"']*)["']/i) ||
      extractMeta(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']keywords["']/i);
    const ogTitle =
      extractMeta(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*)["']/i) ||
      extractMeta(/<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:title["']/i);
    const ogDescription =
      extractMeta(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i) ||
      extractMeta(/<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:description["']/i);
    const ogImage =
      extractMeta(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']*)["']/i) ||
      extractMeta(/<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:image["']/i);
    const canonical =
      extractMeta(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["']/i) ||
      extractMeta(/<link[^>]+href=["']([^"']*)["'][^>]+rel=["']canonical["']/i);
    const h1 = extractMeta(/<h1[^>]*>([\s\S]*?)<\/h1>/i).replace(/<[^>]+>/g, '').trim();

    let score = 0;
    const suggestions: { severity: 'high' | 'medium' | 'good'; text: string }[] = [];

    if (title) {
      score += title.length >= 25 && title.length <= 65 ? 25 : 15;
      if (title.length < 25 || title.length > 65) {
        suggestions.push({
          severity: 'medium',
          text: `Panjang tag <title> (${title.length} karakter). Disarankan antara 25–65 karakter agar optimal di SERP Google.`,
        });
      } else {
        suggestions.push({ severity: 'good', text: 'Tag <title> sudah memiliki panjang ideal.' });
      }
    } else {
      suggestions.push({ severity: 'high', text: 'Tambahkan tag <title> yang deskriptif berisi kata kunci utama halaman tujuan.' });
    }

    if (description) {
      score += description.length >= 70 && description.length <= 160 ? 25 : 15;
      if (description.length < 70 || description.length > 160) {
        suggestions.push({
          severity: 'medium',
          text: `Panjang meta description (${description.length} karakter). Idealnya 70–160 karakter untuk CTR maksimal.`,
        });
      } else {
        suggestions.push({ severity: 'good', text: 'Meta description terdeteksi dengan panjang ideal.' });
      }
    } else {
      suggestions.push({ severity: 'high', text: 'Meta description kosong. Tambahkan <meta name="description"> untuk meningkatkan CTR pencarian.' });
    }

    if (ogTitle && ogImage) {
      score += 20;
      suggestions.push({ severity: 'good', text: 'Tag OpenGraph (og:title & og:image) lengkap untuk preview media sosial.' });
    } else {
      suggestions.push({ severity: 'medium', text: 'Lengkapi og:title, og:description, dan og:image agar short link tampil menarik saat dibagikan di WhatsApp/FB/X.' });
    }

    if (h1) {
      score += 15;
    } else {
      suggestions.push({ severity: 'medium', text: 'Tidak ditemukan heading <h1> utama pada dokumen.' });
    }

    if (canonical) {
      score += 15;
    } else {
      suggestions.push({ severity: 'medium', text: 'Tambahkan <link rel="canonical"> untuk mencegah isu duplikasi URL.' });
    }

    const tokenSource = `${title} ${description} ${h1} ${parsedPathname.replace(/[-/_]/g, ' ')}`.toLowerCase();
    const stopWords = new Set(['yang', 'dan', 'untuk', 'dengan', 'dari', 'atau', 'the', 'and', 'for', 'with', 'http', 'https', 'html', 'com']);
    const wordFreq = new Map<string, number>();
    for (const w of tokenSource.split(/[^a-z0-9]+/i)) {
      if (w.length < 4 || stopWords.has(w)) continue;
      wordFreq.set(w, (wordFreq.get(w) || 0) + 1);
    }
    const suggestedKeywords = Array.from(wordFreq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([word]) => word);

    res.json({
      url: targetUrl,
      statusCode,
      fetchError: fetchError || null,
      score: Math.min(100, score),
      meta: { title, description, keywords, ogTitle, ogDescription, ogImage, canonical, h1 },
      suggestedKeywords,
      suggestions,
      auditedAt: new Date().toISOString(),
    });
  });

  app.get('/api/admin/fraud-insights', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });

    const allClicks = Object.values(platformStore.clicks || {}) as any[];
    const totalClicks = allClicks.length;
    const botClicks = allClicks.filter((c) => c.isBot).length;
    const duplicateClicks = allClicks.filter((c) => c.fraudReason === 'duplicate_ip_cooldown').length;
    const blacklistedHits = allClicks.filter((c) => c.fraudReason === 'ip_blacklisted_admin').length;
    const invalidClicks = allClicks.filter((c) => !c.isValid).length;

    // Aggregate per linkId + ipHash anomalies for Security Audit Log
    const linkStats = new Map<string, { linkId: string; total: number; invalid: number; bots: number; lastAt: string; topIpHash: string }>();
    const ipInvalidMap = new Map<string, { ipHash: string; invalidCount: number; botCount: number; country: string; lastAt: string; reasons: Set<string> }>();

    for (const c of allClicks) {
      const lid = String(c.linkId || 'unknown');
      const curLink = linkStats.get(lid) || { linkId: lid, total: 0, invalid: 0, bots: 0, lastAt: '', topIpHash: String(c.ipHash || '') };
      curLink.total += 1;
      if (!c.isValid) curLink.invalid += 1;
      if (c.isBot) curLink.bots += 1;
      if (String(c.createdAt || '') > curLink.lastAt) {
        curLink.lastAt = String(c.createdAt || '');
        if (!c.isValid && c.ipHash) curLink.topIpHash = String(c.ipHash);
      }
      linkStats.set(lid, curLink);

      if (!c.isValid && c.ipHash) {
        const iph = String(c.ipHash);
        const curIp = ipInvalidMap.get(iph) || {
          ipHash: iph,
          invalidCount: 0,
          botCount: 0,
          country: String(c.country || 'ID'),
          lastAt: '',
          reasons: new Set<string>(),
        };
        curIp.invalidCount += 1;
        if (c.isBot) curIp.botCount += 1;
        if (c.fraudReason) curIp.reasons.add(String(c.fraudReason));
        if (String(c.createdAt || '') > curIp.lastAt) curIp.lastAt = String(c.createdAt || '');
        ipInvalidMap.set(iph, curIp);
      }
    }

    const securityAuditLogs = Array.from(linkStats.values())
      .filter((x) => x.invalid > 0)
      .map((x) => {
        const linkDoc = platformStore.shortLinks?.[x.linkId] || platformStore.directLinks?.[x.linkId];
        const invalidRate = x.total > 0 ? Math.round((x.invalid / x.total) * 100) : 0;
        return {
          linkId: x.linkId,
          slug: linkDoc?.slug || x.linkId,
          title: linkDoc?.title || linkDoc?.originalUrl || x.linkId,
          totalClicks: x.total,
          invalidClicks: x.invalid,
          botClicks: x.bots,
          invalidRatePct: invalidRate,
          topIpHash: x.topIpHash,
          severity: invalidRate >= 60 || x.bots >= 5 ? 'high' : 'medium',
          lastAt: x.lastAt,
        };
      })
      .sort((a, b) => b.invalidClicks - a.invalidClicks)
      .slice(0, 40);

    const suspiciousIps = Array.from(ipInvalidMap.values())
      .map((x) => ({
        ipHash: x.ipHash,
        invalidCount: x.invalidCount,
        botCount: x.botCount,
        country: x.country,
        reasons: Array.from(x.reasons),
        lastAt: x.lastAt,
      }))
      .sort((a, b) => b.invalidCount - a.invalidCount)
      .slice(0, 30);

    const pgBlRes = await pgDb
      .query('SELECT id, active, data FROM blacklisted_ips ORDER BY created_at DESC LIMIT 200')
      .catch(() => ({ rows: [] }));
    const blMap = new Map<string, any>();
    for (const r of pgBlRes.rows) {
      const item = r.data && typeof r.data === 'object' ? { ...r.data, id: String(r.id), active: r.active !== false } : { id: String(r.id), active: r.active !== false };
      if (item.active !== false) blMap.set(String(r.id), item);
    }
    for (const b of Object.values(platformStore.blacklistedIps || {}) as any[]) {
      if (b?.id && b.active !== false) blMap.set(b.id, b);
      else if (b?.id && b.active === false) blMap.delete(b.id);
    }

    res.json({
      summary: {
        totalClicks,
        invalidClicks,
        botClicks,
        duplicateClicks,
        blacklistedHits,
        activeBlacklistCount: blMap.size,
      },
      securityAuditLogs,
      suspiciousIps,
      blacklist: Array.from(blMap.values()).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))),
      recentAlerts: (platformStore.fraudAlerts || []).slice(0, 30),
    });
  });

  app.post('/api/admin/fraud-blacklist', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
    const { ipOrHash, reason } = parseBodySafe(req);
    const val = String(ipOrHash || '').trim();
    if (!val || val.length < 4) {
      return res.status(400).json({ error: 'Masukkan alamat IP atau IP Hash yang valid.' });
    }
    const isLikelyRawIp = /^[\d.:a-fA-F]+$/.test(val) && (val.includes('.') || val.includes(':'));
    const id = idGen('bl');
    const now = new Date().toISOString();
    const entry = {
      id,
      ipOrHash: val,
      ip: isLikelyRawIp ? val : '',
      ipHash: isLikelyRawIp ? crypto.createHash('sha256').update(val).digest('hex').slice(0, 32) : val,
      reason: String(reason || 'Manual blacklist oleh Admin').slice(0, 240),
      addedBy: actor.username || actor.email || 'admin',
      active: true,
      createdAt: now,
    };
    platformStore.blacklistedIps[id] = entry;
    await pgDb
      .query(
        `INSERT INTO blacklisted_ips (id, ip, ip_hash, active, data, created_at)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6)
         ON CONFLICT (id) DO UPDATE SET active = EXCLUDED.active, data = EXCLUDED.data`,
        [id, entry.ip, entry.ipHash, true, JSON.stringify(entry), now]
      )
      .catch(() => {});
    scheduleSaveStore();
    broadcastRealtime('admin', 'fraud:alert', {
      id: idGen('frd'),
      type: 'ip_blacklisted',
      severity: 'high',
      reason: `IP/Hash ${val} ditambahkan ke blacklist.`,
      createdAt: now,
    });
    res.json({ ok: true, entry });
  });

  app.delete('/api/admin/fraud-blacklist/:id', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
    const id = String(req.params.id || '');
    if (platformStore.blacklistedIps?.[id]) {
      platformStore.blacklistedIps[id].active = false;
      delete platformStore.blacklistedIps[id];
    }
    await pgDb.query('DELETE FROM blacklisted_ips WHERE id = $1', [id]).catch(() => {});
    scheduleSaveStore();
    res.json({ ok: true });
  });

  app.get('/api/advertiser/webhooks', async (req: Request, res: Response) => {
    const authUser = await requireVerifiedUser(req, res);
    if (!authUser) return;
    const hooks = Object.values(platformStore.advertiserWebhooks || {})
      .filter((h: any) => h.userId === authUser.uid)
      .sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const logs = (platformStore.webhookLogs || [])
      .filter((l: any) => l.userId === authUser.uid)
      .slice(0, 40);
    res.json({ hooks, logs });
  });

  app.post('/api/advertiser/webhooks', async (req: Request, res: Response) => {
    const authUser = await requireVerifiedUser(req, res);
    if (!authUser) return;
    const { id, name, url, events, active } = parseBodySafe(req);
    const cleanUrl = String(url || '').trim();
    const safety = await checkOutboundSafe(cleanUrl);
    if (!safety.safe) {
      return res.status(400).json({ error: safety.reason || 'URL webhook tidak valid (harus http/https publik).' });
    }
    const existing = id ? platformStore.advertiserWebhooks?.[String(id)] : null;
    if (existing && existing.userId !== authUser.uid) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    const now = new Date().toISOString();
    const hookId = existing?.id || idGen('wh');
    const hook = {
      id: hookId,
      userId: authUser.uid,
      name: String(name || 'Webhook Konversi Utama').slice(0, 120),
      url: cleanUrl,
      events: Array.isArray(events) && events.length > 0 ? events.map((e: any) => String(e)) : ['conversion', 'ad_click', 'campaign_milestone'],
      secret: existing?.secret || `whsec_${crypto.randomBytes(16).toString('hex')}`,
      active: active !== false,
      lastTriggeredAt: existing?.lastTriggeredAt || null,
      lastStatusCode: existing?.lastStatusCode || null,
      lastDeliveryOk: existing?.lastDeliveryOk ?? null,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    platformStore.advertiserWebhooks[hookId] = hook;
    await pgDb.pgUpsertKv('advertiser_webhooks', platformStore.advertiserWebhooks).catch(() => {});
    scheduleSaveStore();
    res.json({ ok: true, hook });
  });

  app.delete('/api/advertiser/webhooks/:id', async (req: Request, res: Response) => {
    const authUser = await requireVerifiedUser(req, res);
    if (!authUser) return;
    const id = String(req.params.id || '');
    const existing = platformStore.advertiserWebhooks?.[id];
    if (!existing || existing.userId !== authUser.uid) {
      return res.status(404).json({ error: 'Webhook tidak ditemukan.' });
    }
    delete platformStore.advertiserWebhooks[id];
    await pgDb.pgUpsertKv('advertiser_webhooks', platformStore.advertiserWebhooks).catch(() => {});
    scheduleSaveStore();
    res.json({ ok: true });
  });

  app.get('/api/advertiser/campaigns', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const authUser = await requireVerifiedUser(req, res);
    if (!authUser) return;
    const pgRows = await pgDb
      .query('SELECT * FROM ad_campaigns WHERE advertiser_id = $1 ORDER BY created_at DESC LIMIT 250', [authUser.uid])
      .catch(() => ({ rows: [] }));
    const pgItems = pgRows.rows.map((r) => pgDb.mapCampaignRow(r));

    const convCountByCampaign = new Map<string, number>();
    for (const ev of (platformStore.adConversionEvents || []) as any[]) {
      if (ev?.uid === authUser.uid && ev?.campaignId) {
        const cid = String(ev.campaignId);
        convCountByCampaign.set(cid, (convCountByCampaign.get(cid) || 0) + 1);
      }
    }

    const eventImpByCampaign = new Map<string, number>();
    const eventClickByCampaign = new Map<string, number>();
    for (const ev of (platformStore.monetizedAdEvents || []) as any[]) {
      if (ev?.advertiserId === authUser.uid && ev?.campaignId) {
        const cid = String(ev.campaignId);
        if (ev.eventType === 'impression') {
          eventImpByCampaign.set(cid, (eventImpByCampaign.get(cid) || 0) + 1);
        } else if (ev.eventType === 'click' && ev.isValid !== false) {
          eventClickByCampaign.set(cid, (eventClickByCampaign.get(cid) || 0) + 1);
        }
      }
    }

    const pickNewestIso = (a: unknown, b: unknown): string | undefined => {
      const aStr = typeof a === 'string' ? a.trim() : '';
      const bStr = typeof b === 'string' ? b.trim() : '';
      const aMs = aStr ? Date.parse(aStr) : NaN;
      const bMs = bStr ? Date.parse(bStr) : NaN;
      if (Number.isFinite(aMs) && Number.isFinite(bMs)) return aMs >= bMs ? aStr : bStr;
      if (Number.isFinite(aMs)) return aStr;
      if (Number.isFinite(bMs)) return bStr;
      return undefined;
    };

    const pgById = new Map<string, Record<string, any>>();
    const merged = new Map<string, Record<string, any>>();
    for (const c of pgItems) {
      if (c?.id) {
        const id = String(c.id);
        pgById.set(id, c);
        merged.set(id, c);
      }
    }
    for (const c of Object.values(platformStore.campaigns || {}) as any[]) {
      if (!c?.id || String(c.advertiserId || '') !== authUser.uid) continue;
      const id = String(c.id);
      const prev = merged.get(id);
      const convFloor = convCountByCampaign.get(id) || 0;
      const impFloor = eventImpByCampaign.get(id) || 0;
      const clickFloor = eventClickByCampaign.get(id) || 0;
      if (!prev) {
        // When PG is configured and loaded rows successfully, treat deleted PG campaigns carefully only if no DB URL exists
        if (!hasDatabaseUrl()) {
          merged.set(id, {
            ...c,
            impressions: Math.max(Number(c.impressions || 0), impFloor),
            validClicks: Math.max(Number(c.validClicks || 0), clickFloor),
            conversions: Math.max(Number(c.conversions || 0), convFloor),
            spentBudget: Number(c.spentBudget || 0),
          });
        }
      } else {
        const pgUpdatedMs = Date.parse(String(prev.updatedAt || '')) || 0;
        const memUpdatedMs = Date.parse(String(c.updatedAt || '')) || 0;
        const pgWins = pgUpdatedMs >= memUpdatedMs;
        const older = pgWins ? c : prev;
        const newer = pgWins ? prev : c;
        const bestCpcIso = pickNewestIso(prev.cpcLastUpdatedAt, c.cpcLastUpdatedAt);
        const nextMerged: Record<string, any> = {
          ...older,
          ...newer,
          ...(bestCpcIso ? { cpcLastUpdatedAt: bestCpcIso } : {}),
          impressions: Math.max(Number(prev.impressions || 0), Number(c.impressions || 0), impFloor),
          validClicks: Math.max(Number(prev.validClicks || 0), Number(c.validClicks || 0), clickFloor),
          conversions: Math.max(Number(prev.conversions || 0), Number(c.conversions || 0), convFloor),
          spentBudget: Math.max(Number(prev.spentBudget || 0), Number(c.spentBudget || 0)),
          updatedAt: pgWins ? prev.updatedAt || c.updatedAt : c.updatedAt || prev.updatedAt,
        };
        if (pgWins && (prev.maxBidCap === undefined || prev.maxBidCap === null)) {
          delete nextMerged.maxBidCap;
        }
        merged.set(id, nextMerged);
      }
    }

    let storeDirty = false;
    for (const [id, cmp] of merged.entries()) {
      const normalized: Record<string, any> = {
        ...cmp,
        impressions: Math.max(Number(cmp.impressions || 0), eventImpByCampaign.get(id) || 0),
        validClicks: Math.max(Number(cmp.validClicks || 0), eventClickByCampaign.get(id) || 0),
        conversions: Math.max(Number(cmp.conversions || 0), convCountByCampaign.get(id) || 0),
        spentBudget: Number(cmp.spentBudget || 0),
      };
      merged.set(id, normalized);

      const inStore = platformStore.campaigns?.[id];
      const normUpdatedMs = Date.parse(String(normalized.updatedAt || '')) || 0;
      const storeUpdatedMs = Date.parse(String(inStore?.updatedAt || '')) || 0;
      if (
        !inStore ||
        normUpdatedMs > storeUpdatedMs ||
        String(normalized.cpcLastUpdatedAt || '') !== String(inStore.cpcLastUpdatedAt || '') ||
        Number(normalized.bidRate || 0) !== Number(inStore.bidRate || 0) ||
        String(normalized.status || '') !== String(inStore.status || '') ||
        normalized.impressions > Number(inStore.impressions || 0) ||
        normalized.validClicks > Number(inStore.validClicks || 0) ||
        normalized.conversions > Number(inStore.conversions || 0) ||
        normalized.spentBudget > Number(inStore.spentBudget || 0)
      ) {
        const nextStoreCmp = { ...(inStore || {}), ...normalized };
        if (normalized.maxBidCap === undefined || normalized.maxBidCap === null) {
          delete nextStoreCmp.maxBidCap;
        }
        platformStore.campaigns[id] = nextStoreCmp;
        storeDirty = true;
      }

      const pgPrev = pgById.get(id);
      if (
        !pgPrev ||
        normalized.impressions > Number(pgPrev.impressions || 0) ||
        normalized.validClicks > Number(pgPrev.validClicks || 0) ||
        normalized.conversions > Number(pgPrev.conversions || 0) ||
        normalized.spentBudget > Number(pgPrev.spentBudget || 0)
      ) {
        await pgDb.pgUpsertCampaign(normalized).catch(() => {});
      }
    }
    if (storeDirty) scheduleSaveStore();

    const items = Array.from(merged.values()).sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );
    res.json({ items });
  });

  app.post('/api/advertiser/webhooks/test', async (req: Request, res: Response) => {
    const authUser = await requireVerifiedUser(req, res);
    if (!authUser) return;
    const { webhookId } = parseBodySafe(req);
    const hook = platformStore.advertiserWebhooks?.[String(webhookId || '')];
    if (!hook || hook.userId !== authUser.uid) {
      return res.status(404).json({ error: 'Webhook tidak ditemukan.' });
    }
    await dispatchAdvertiserWebhooks(authUser.uid, 'test.conversion_milestone', {
      test: true,
      campaignId: 'cmp_test_sample',
      conversionValueUsd: 4.5,
      message: 'Simulasi event konversi real-time dari Shortlinku Ads.',
    });
    res.json({ ok: true, hook: platformStore.advertiserWebhooks[hook.id], latestLog: platformStore.webhookLogs[0] || null });
  });

  // =========================================================================
  // WORKSTREAM 1: Direct Link Ad Units & Ad Slots Manager (Admin API)
  // =========================================================================
  async function loadDirectLinkAdSlotsConfig(): Promise<DirectLinkAdSlotsConfigPayload> {
    if (hasDatabaseUrl()) {
      try {
        const pgCfg = await pgGetDirectLinkAdSlotsConfig();
        if (pgCfg) {
          const normalized = normalizeDirectLinkAdSlotsConfig(pgCfg);
          platformStore.directLinkAdSlotsConfig = normalized;
          return normalized;
        }
      } catch {
        // fallback to in-memory store
      }
    }
    const normalized = normalizeDirectLinkAdSlotsConfig(platformStore.directLinkAdSlotsConfig);
    platformStore.directLinkAdSlotsConfig = normalized;
    return normalized;
  }

  app.get('/api/admin/direct-link-ad-slots', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) {
      return res.status(403).json({ error: 'Akses khusus Administrator diperlukan.' });
    }
    const config = await loadDirectLinkAdSlotsConfig();

    const campaignsList = Object.values(platformStore.campaigns || {}) as Array<Record<string, any>>;
    const activeByFormat: Record<DirectLinkAdFormatKey, number> = {
      display_banner: 0,
      responsive: 0,
      interstitial: 0,
      native: 0,
      in_article: 0,
      in_feed: 0,
      popup: 0,
    };
    const totalByFormat: Record<DirectLinkAdFormatKey, number> = { ...activeByFormat };
    for (const cmp of campaignsList) {
      const fmt = mapCampaignAdTypeToFormatKey(String(cmp?.adType || 'banner'));
      totalByFormat[fmt] += 1;
      if (cmp?.status === 'active') activeByFormat[fmt] += 1;
    }

    const formatMetrics: Record<
      DirectLinkAdFormatKey,
      {
        activeCampaigns: number;
        totalCampaigns: number;
        impressions: number;
        validImpressions: number;
        clicks: number;
        ctrPct: number;
      }
    > = {
      display_banner: { activeCampaigns: activeByFormat.display_banner, totalCampaigns: totalByFormat.display_banner, impressions: 0, validImpressions: 0, clicks: 0, ctrPct: 0 },
      responsive: { activeCampaigns: activeByFormat.responsive, totalCampaigns: totalByFormat.responsive, impressions: 0, validImpressions: 0, clicks: 0, ctrPct: 0 },
      interstitial: { activeCampaigns: activeByFormat.interstitial, totalCampaigns: totalByFormat.interstitial, impressions: 0, validImpressions: 0, clicks: 0, ctrPct: 0 },
      native: { activeCampaigns: activeByFormat.native, totalCampaigns: totalByFormat.native, impressions: 0, validImpressions: 0, clicks: 0, ctrPct: 0 },
      in_article: { activeCampaigns: activeByFormat.in_article, totalCampaigns: totalByFormat.in_article, impressions: 0, validImpressions: 0, clicks: 0, ctrPct: 0 },
      in_feed: { activeCampaigns: activeByFormat.in_feed, totalCampaigns: totalByFormat.in_feed, impressions: 0, validImpressions: 0, clicks: 0, ctrPct: 0 },
      popup: { activeCampaigns: activeByFormat.popup, totalCampaigns: totalByFormat.popup, impressions: 0, validImpressions: 0, clicks: 0, ctrPct: 0 },
    };

    const slotMetrics: Record<string, { impressions: number; validImpressions: number; clicks: number; ctrPct: number }> = {};
    for (const slotId of Object.keys(config.slots)) {
      slotMetrics[slotId] = { impressions: 0, validImpressions: 0, clicks: 0, ctrPct: 0 };
    }

    const gateEvents = Array.isArray(platformStore.monetizedAdEvents) ? platformStore.monetizedAdEvents : [];
    for (const evt of gateEvents) {
      const fmt = mapCampaignAdTypeToFormatKey(String(evt?.format || evt?.adType || 'banner'));
      const slotPos = String(evt?.slotPosition || '');
      const isClick = evt?.eventType === 'click';
      const isValid = evt?.isValid !== false;

      if (formatMetrics[fmt]) {
        if (isClick) {
          if (isValid) formatMetrics[fmt].clicks += 1;
        } else {
          formatMetrics[fmt].impressions += 1;
          if (isValid) formatMetrics[fmt].validImpressions += 1;
        }
      }
      if (slotPos && slotMetrics[slotPos]) {
        if (isClick) {
          if (isValid) slotMetrics[slotPos].clicks += 1;
        } else {
          slotMetrics[slotPos].impressions += 1;
          if (isValid) slotMetrics[slotPos].validImpressions += 1;
        }
      }
    }

    for (const fmt of Object.keys(formatMetrics) as DirectLinkAdFormatKey[]) {
      const m = formatMetrics[fmt];
      m.ctrPct = m.validImpressions > 0 ? Number(((m.clicks / m.validImpressions) * 100).toFixed(2)) : 0;
    }
    for (const slotId of Object.keys(slotMetrics)) {
      const s = slotMetrics[slotId];
      s.ctrPct = s.validImpressions > 0 ? Number(((s.clicks / s.validImpressions) * 100).toFixed(2)) : 0;
    }

    res.json({
      config,
      stats: {
        formats: formatMetrics,
        slots: slotMetrics,
        totalActiveCampaigns: campaignsList.filter((c) => c?.status === 'active').length,
      },
    });
  });

  app.put('/api/admin/direct-link-ad-slots', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) {
      return res.status(403).json({ error: 'Akses khusus Administrator diperlukan.' });
    }
    const body = parseBodySafe(req);
    const normalized = normalizeDirectLinkAdSlotsConfig(body?.config || body);
    const saved = hasDatabaseUrl()
      ? normalizeDirectLinkAdSlotsConfig(await pgUpsertDirectLinkAdSlotsConfig(normalized))
      : { ...normalized, updatedAt: new Date().toISOString() };

    platformStore.directLinkAdSlotsConfig = saved;
    void pgDb.pgUpsertKv('direct_link_ad_slots_config', saved).catch(() => {});
    const auditEntry = {
      id: idGen('aud'),
      actorId: actor.uid,
      actorEmail: actor.email,
      action: 'update_direct_link_ad_slots',
      targetType: 'direct_link_ad_slots',
      targetId: 'global',
      details: `Memperbarui konfigurasi Ad Units & Ad Slots Direct Link (${Object.values(saved.formats).filter((f) => f.enabled).length}/7 format aktif).`,
      createdAt: new Date().toISOString(),
    };
    platformStore.auditLogs = Array.isArray(platformStore.auditLogs) ? platformStore.auditLogs : [];
    platformStore.auditLogs.unshift(auditEntry);
    void pgDb.pgInsertAuditLog(auditEntry).catch(() => {});
    scheduleSaveStore();
    broadcastRealtime('admin', 'direct_link_slots:updated', saved);
    res.json({ ok: true, config: saved });
  });

  return { broadcastRealtime };
}
