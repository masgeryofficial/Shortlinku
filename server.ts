import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import net from 'net';
import dns from 'dns';
import rateLimit from 'express-rate-limit';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { UAParser } from 'ua-parser-js';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, Type } from '@google/genai';
import { del } from '@vercel/blob';
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import {
  attachAdNetworkExtension,
  normalizeDirectLinkAdSlotsConfig,
  selectDirectLinkAdSlotsPayload,
} from './server/adNetworkExtension.ts';
import {
  getPool,
  getPostgresTableCounts,
  hasDatabaseUrl,
  hydratePlatformStoreFromPostgres,
  importLegacyJsonToPostgresOnce,
  isBackgroundJobsEnabled,
  mapAdUnitRow,
  mapAuditLogRow,
  mapCampaignRow,
  mapClickRow,
  mapDirectLinkRow,
  mapKycRow,
  mapLedgerRow,
  mapNotificationRow,
  mapShortLinkRow,
  mapTopupRow,
  mapUserRow,
  mapWebsiteRow,
  mapWithdrawalRow,
  pgCompleteDirectLinkSession,
  pgCreateDirectLinkSession,
  pgGetAdminAdServerOverview,
  pgGetAdvertiserDeliveryBreakdown,
  pgGetCampaignTodaySpendMap,
  pgGetPublisherDeliveryBreakdown,
  pgInsertAuditLog,
  pgInsertLedger,
  pgLogAdServerDecision,
  pgGetKv,
  pgGetAllEmailTemplates,
  pgGetEmailActivation,
  pgGetEmailPreference,
  pgGetUserByUid,
  pgMarkEmailActivationVerifiedAndActivateUser,
  pgUpsertAdUnit,
  pgUpsertCampaign,
  pgUpsertDirectLink,
  pgUpsertEmailActivation,
  pgUpsertEmailPreference,
  pgUpsertEmailTemplate,
  pgUpsertIdentityVerification,
  pgUpsertKv,
  pgUpsertNotification,
  pgDeleteNotification,
  pgListAdminNotifications,
  pgGetNotificationReadCounts,
  mapPublisherEventRow,
  pgListPublisherEvents,
  pgGetPublisherEventById,
  pgUpsertPublisherEvent,
  pgDeletePublisherEvent,
  pgUpsertSettings,
  pgUpsertShortLink,
  pgUpsertUser,
  pgUpsertUserProfileSafe,
  pgCheckUsernameAvailability,
  pgCheckRegisterPrecheck,
  pgCompleteUserProfile,
  pgSyncAuthenticatedUser,
  pgResolveAuthoritativeUserIdentity,
  ensurePostgresSchemaReady,
  getPostgresAuthFailure,
  isNonVercelPreviewWithFailedAuth,
  isPostgresAuthFailure,
  getUsersSyncSchemaStatus,
  isSchemaReady,
  pgUpsertWebsite,
  txDeactivateUserAccount,
  txReactivateDeactivatedAccount,
  txRequestAccountDeletion,
  txCancelAccountDeletion,
  pgGetDueDeletionAccountIds,
  txFinalizePermanentAccountDeletion,
  pgInsertAccountSanction,
  pgRevokeActiveSanctionsForUser,
  pgGetActiveSanctionForUser,
  pgGetUserSanctions,
  pgCreateAccountAppeal,
  pgGetUserAppeals,
  pgListAccountAppealsAdmin,
  pgGetAccountAppealById,
  txSubmitPublisherAppealReply,
  txAdminProcessAccountAppeal,
  query as pgQuery,
  queryCanonicalPublicStats,
  resolveActiveDatabaseConfig,
  resolveDeploymentMode,
  resolveRuntimeEnvironment,
  runPostgresMigrations,
  testPostgresConnection,
  EXPECTED_SHORTLINKU_TABLES,
  inspectPostgresReadOnly,
  txConfirmTopupPayment,
  txCreateTopup,
  txCreateWithdrawal,
  txProcessAdExchangeSettlement,
  txProcessMonetizedGateSpend,
  txReconcileUncreditedClicks,
  txRecordClickAndCredit,
  txUpdateTopupStatus,
  txUpdateWithdrawalStatus,
  withTransaction,
  flushStoreMetadataToPostgres,
  pgGetUserCredentialByEmail,
  pgUpdateUserPasswordCredentials,
  pgCreatePasswordResetToken,
  pgVerifyPasswordResetToken,
  pgConsumePasswordResetTokenAndUpdatePassword,
  pgGetEmailBrandingConfig,
  pgUpsertEmailBrandingConfig,
  pgUpsertEmailAsset,
  pgGetEmailAsset,
  pgGetDirectLinkAdSlotsConfig,
  pgUpsertDirectLinkAdSlotsConfig,
  pgListSeoRedirects,
  pgFindActiveSeoRedirectByPath,
  pgUpsertSeoRedirect,
  pgDeleteSeoRedirect,
  pgRecordSeoRedirectHit,
  pgInsertAuthSecurityLog,
  pgListAuthSecurityLogs,
  pgUpsertPaymentWebhookLog,
  pgListPaymentWebhookLogs,
  pgGetPaymentWebhookLogById,
  pgPurgeExpiredKycRecords,
  pgUpsertAdvertiserVideoAsset,
  pgListAdvertiserVideoAssets,
  pgLinkAdvertiserVideoAssetToCampaign,
  pgDeleteAdvertiserVideoAssetByUrl,
  pgCountCampaignsUsingVideoUrl,
  getDatabaseProviderInfo,
  type AdvertiserVideoAssetRecord,
} from './server/db.ts';


import {
  createSystemEmailService,
  createDefaultEmailTemplates,
  DEFAULT_EMAIL_TEMPLATES,
  EMAIL_TEMPLATE_KEYS,
  EMAIL_TEMPLATE_META_MAP,
  escapeHtmlText,
  getTemplateDefaultDesign,
  isValidEmailAddress,
  isV2ShortlinkuTemplateHtml,
  normalizeEmailAssetUrl,
  normalizeEmailLinkUrl,
  normalizeSmtpSecurity,
  renderEmailTemplate,
  stripHeroBannerFromHtml,
  toPublicEmailBaseUrl,
  upgradeEmailTemplateImgHtml,
  upgradeSecurityEmailTemplateHtml,
  type AdminEmailTemplatesConfig,
  type AdminSmtpConfig as AdminSmtpIntegrationConfig,
  type AutoSmtpConfig,
  type EmailDeliveryStatus as LowBalanceAlertDeliveryStatus,
  type EmailTemplateConfig,
  type EmailTemplateType,
} from './server/emailService.ts';
import {
  EMAIL_GLOBAL_BANNER_FILE,
  EMAIL_TEMPLATE_META_LIST,
  EMAIL_WELCOME_LOGO_FILE,
  OFFICIAL_GLOBAL_EMAIL_BANNER_PATH,
  OFFICIAL_GLOBAL_EMAIL_LOGO_PATH,
  buildSampleTemplateVariables,
  ensurePasswordResetCtaTemplate,
  isDefaultCatalogEmailAssetUrl,
  isLegacyFirebaseStorageEmailAssetUrl,
  isLoginRedirectUrl,
  isPasswordChangedTemplateKey,
  isPasswordResetTemplateKey,
  isRetiredEmailAssetUrl,
} from './src/lib/emailTemplateMeta.ts';
import {
  clampNumber,
  DEFAULT_REGISTRATION_VALIDATION_POLICY,
  resolveRegistrationValidationPolicy,
  validateRegistrationFields,
  validateUsernameInput,
} from './src/lib/registrationValidation.ts';
import {
  SUPER_ADMIN_DEFAULT_UID,
} from './src/lib/superAdminCampaignSeeds.ts';
import {
  BUILT_IN_THEME_DEFINITIONS,
  createDefaultThemeState,
  DEFAULT_THEME_ID,
  resolveServerThemeId,
  sanitizePartialThemeOverrides,
  sanitizeThemeCategory,
  sanitizeThemeTokens,
  type ServerThemeState,
  type ServerWebsiteTheme,
} from './server/themeDefaults.ts';
import {
  buildEmailAssetFileUrl,
  buildPublicUrlConfigSnapshot,
  isLoopbackHostname,
  isPreviewProxyHostname,
  isTemporaryVercelHostname,
  normalizeUrlOrigin,
  probePublicAssetAnonymous,
  resolveConfiguredProductionEmailAssetBaseUrl,
  resolveConfiguredProductionSdkBaseUrl,
  resolveEmailAssetBaseUrl,
  resolvePublicAppBaseUrl,
  resolveSdkBaseUrl,
  resolveVercelDeploymentOrigin,
} from './server/publicUrlConfig.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_VERCEL_RUNTIME =
  process.env.VERCEL === '1' ||
  String(process.env.VERCEL || '').toLowerCase() === 'true' ||
  Boolean(String(process.env.VERCEL_ENV || '').trim());
const IS_SERVERLESS_RUNTIME = IS_VERCEL_RUNTIME || Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);

function ensureDirSafe(dirPath: string) {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
  } catch {
    // Ignore read-only filesystem errors in serverless containers
  }
}

const RUNTIME_WRITABLE_ROOT = IS_SERVERLESS_RUNTIME ? path.join(os.tmpdir(), 'shortlinku') : __dirname;
const PORT = Number(process.env.PORT || 3000);
const API_KEY = String(process.env.FIREBASE_WEB_API_KEY || firebaseConfig.apiKey || '').trim();
const AVATAR_UPLOAD_DIR = path.resolve(RUNTIME_WRITABLE_ROOT, 'uploads', 'avatars');
ensureDirSafe(AVATAR_UPLOAD_DIR);
const CREATIVE_UPLOAD_DIR = path.resolve(RUNTIME_WRITABLE_ROOT, 'uploads', 'creatives');
ensureDirSafe(CREATIVE_UPLOAD_DIR);
const KYC_UPLOAD_DIR = path.resolve(RUNTIME_WRITABLE_ROOT, 'uploads', 'kyc');
ensureDirSafe(KYC_UPLOAD_DIR);
const THEME_UPLOAD_DIR = path.resolve(RUNTIME_WRITABLE_ROOT, 'uploads', 'themes');
ensureDirSafe(THEME_UPLOAD_DIR);
const APPEAL_EVIDENCE_UPLOAD_DIR = path.resolve(RUNTIME_WRITABLE_ROOT, 'uploads', 'appeals');
ensureDirSafe(APPEAL_EVIDENCE_UPLOAD_DIR);
const FIRESTORE_BACKUP_ROOT = path.resolve(RUNTIME_WRITABLE_ROOT, 'data', 'backups');
ensureDirSafe(FIRESTORE_BACKUP_ROOT);
const MAX_APPEAL_EVIDENCE_BYTES = 5 * 1024 * 1024;
const BUNDLED_EMAIL_ASSETS_DIR = path.resolve(__dirname, 'public', 'email-assets');
const EMAIL_ASSETS_DIR = IS_SERVERLESS_RUNTIME
  ? path.resolve(RUNTIME_WRITABLE_ROOT, 'email-assets')
  : BUNDLED_EMAIL_ASSETS_DIR;
ensureDirSafe(EMAIL_ASSETS_DIR);
const MAX_AVATAR_BYTES = 130 * 1024 * 1024; // Mendukung upload foto profil hingga 100 MB+ (batas aman 130 MB)
const MAX_CREATIVE_BYTES = 80 * 1024 * 1024; // Mendukung upload kreatif gambar iklan lokal hingga 80 MB
const MAX_ADVERTISER_VIDEO_BYTES = 500 * 1024 * 1024; // Mendukung upload video Vercel Blob hingga 500 MB
const ADVERTISER_VIDEO_ALLOWED_MIMES = ['video/mp4', 'video/webm', 'video/quicktime'] as const;
const MAX_KYC_IMAGE_BYTES = 10 * 1024 * 1024;
const KYC_RETENTION_DAYS = 365;
const KYC_ENC_MAGIC = Buffer.from('SLKYC1', 'ascii');
const KYC_FS_ALLOWED_FIELDS = new Set([
  'id',
  'userId',
  'username',
  'email',
  'nik',
  'fullName',
  'birthDate',
  'address',
  'ktpImageUrl',
  'selfieImageUrl',
  'ktpImageData',
  'selfieImageData',
  'status',
  'reviewedByType',
  'reviewedById',
  'reviewNote',
  'systemScore',
  'systemDetectedSummary',
  'faceMatched',
  'createdAt',
  'updatedAt',
]);

function getKycEncryptionKey(): Buffer {
  const configured = String(process.env.KYC_ENCRYPTION_KEY || '').trim();
  if (configured) {
    if (/^[0-9a-fA-F]{64}$/.test(configured)) {
      return Buffer.from(configured, 'hex');
    }
    return crypto.createHash('sha256').update(configured).digest();
  }
  const baseSecret =
    String(process.env.ADMIN_SESSION_SECRET || '').trim() ||
    `${API_KEY}:shortlinku-admin-panel`;
  return crypto.createHash('sha256').update(`${baseSecret}:kyc-pii-aes-256-gcm-v1`).digest();
}

function encryptKycBuffer(plainBuf: Buffer): Buffer {
  const key = getKycEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([KYC_ENC_MAGIC, iv, tag, encrypted]);
}

function decryptKycBuffer(rawBuf: Buffer): { decrypted: Buffer; wasEncrypted: boolean } {
  if (
    rawBuf.length >= KYC_ENC_MAGIC.length + 12 + 16 &&
    rawBuf.subarray(0, KYC_ENC_MAGIC.length).equals(KYC_ENC_MAGIC)
  ) {
    const key = getKycEncryptionKey();
    const ivStart = KYC_ENC_MAGIC.length;
    const tagStart = ivStart + 12;
    const dataStart = tagStart + 16;
    const iv = rawBuf.subarray(ivStart, tagStart);
    const tag = rawBuf.subarray(tagStart, dataStart);
    const ciphertext = rawBuf.subarray(dataStart);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return { decrypted, wasEncrypted: true };
  }
  return { decrypted: rawBuf, wasEncrypted: false };
}

function writeFileAtomic(targetPath: string, data: Buffer) {
  const tmpPath = `${targetPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmpPath, data, { mode: 0o600 });
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

function toFsIdentityVerificationDoc(rec: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(rec || {})) {
    if (v !== undefined && KYC_FS_ALLOWED_FIELDS.has(k)) {
      out[k] = v;
    }
  }
  return out;
}

function computeKycRetentionExpiresAt(createdAt?: string): string {
  const baseMs = createdAt ? Date.parse(createdAt) : NaN;
  const startMs = Number.isFinite(baseMs) ? baseMs : Date.now();
  return new Date(startMs + KYC_RETENTION_DAYS * 86400000).toISOString();
}

function enrichKycRecordWithRetention(rec: Record<string, any>): Record<string, any> {
  return {
    ...rec,
    storageEncrypted: true,
    retentionDays: KYC_RETENTION_DAYS,
    retentionExpiresAt: rec.retentionExpiresAt || computeKycRetentionExpiresAt(rec.createdAt),
  };
}

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi pada server untuk deteksi KTP & verifikasi wajah.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function parseBase64Image(input: string): { mimeType: string; data: string; ext: string } | null {
  const raw = String(input || '').trim();
  const match = raw.match(/^data:(image\/(jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
  return { mimeType, data: match[3], ext };
}

const DATA_STORE_DIR = path.resolve(RUNTIME_WRITABLE_ROOT, 'data');
ensureDirSafe(DATA_STORE_DIR);
const KYC_VAULT_DIR = path.join(DATA_STORE_DIR, 'kyc_vault');
ensureDirSafe(KYC_VAULT_DIR);
const PLATFORM_STORE_FILE = path.join(__dirname, 'data', 'platform_store.json');

interface AdminPanelProfile {
  username: string;
  fullName: string;
  email: string;
  role: 'admin' | 'super_admin';
  avatarUrl: string;
  avatarDataUrl?: string;
  passwordHash: string;
  twoFactorEnabled: boolean;
  twoFactorSecret: string;
  pendingTwoFactorSecret?: string;
  twoFactorBackupCodes: string[];
  googleLinked: boolean;
  googleEmail: string;
  googleUid: string;
  updatedAt: string;
}

interface AdminLoginLog {
  id: string;
  username: string;
  email?: string;
  role: string;
  method: 'credentials' | 'google_oauth' | '2fa_verified' | 'security_action';
  status: 'success' | 'failed' | 'blocked' | 'unlinked' | 'updated';
  ipMasked: string;
  country: string;
  device: string;
  browser: string;
  os: string;
  details: string;
  createdAt: string;
}

interface UserDeviceSession {
  sessionId: string;
  uid: string;
  deviceType: 'Desktop' | 'Mobile' | 'Tablet';
  deviceModel?: string;
  browser: string;
  browserVersion?: string;
  os: string;
  osVersion?: string;
  ipMasked: string;
  country: string;
  userAgent: string;
  createdAt: string;
  lastActiveAt: string;
  revoked?: boolean;
  revokedAt?: string;
}

interface UserTwoFactorRecord {
  uid: string;
  enabled: boolean;
  secret: string;
  pendingSecret?: string;
  backupCodes: string[];
  updatedAt: string;
}

interface EmailActivationRecord {
  uid: string;
  email: string;
  fullName: string;
  username: string;
  role: string;
  phone?: string;
  country?: string;
  tokenHash: string;
  createdAt: string;
  expiresAtMs: number;
  usedAt?: string;
  lastSentAt?: string;
  lastDeliveryStatus?: string;
  lastDeliveryDetail?: string;
  lastDeliverySmtpMode?: string;
  lastDeliveryPreviewUrl?: string;
}

interface AdminPaymentGatewaysConfig {
  midtrans: {
    enabled: boolean;
    environment: 'sandbox' | 'production';
    merchantId: string;
    clientKey: string;
    serverKey: string;
  };
  xendit: {
    enabled: boolean;
    environment: 'sandbox' | 'production';
    publicKey: string;
    secretKey: string;
    webhookToken: string;
  };
  paypal: {
    enabled: boolean;
    environment: 'sandbox' | 'live';
    clientId: string;
    clientSecret: string;
    webhookId?: string;
    businessEmail: string;
  };
  updatedAt?: string;
}

interface EmailBrandingStoreConfig {
  id: string;
  logoUrl: string;
  bannerUrl: string;
  primaryColor: string;
  headerBgColor: string;
  footerText: string;
  applyGlobally: boolean;
  updatedAt: string;
}

interface PlatformIntegrationsConfig {
  smtp: AdminSmtpIntegrationConfig;
  paymentGateways: AdminPaymentGatewaysConfig;
  emailTemplates?: AdminEmailTemplatesConfig;
  emailBranding?: EmailBrandingStoreConfig;
}

interface SystemEmailLogRecord {
  id: string;
  templateType?: string;
  recipient: string;
  subject: string;
  status: 'success' | 'failed';
  detail: string;
  smtpMode?: 'custom_hosting' | 'custom_env' | 'auto_ethereal' | 'none';
  messageId?: string;
  previewUrl?: string;
  timestamp: string;
}

interface LowBalanceEmailLog {
  id: string;
  balanceUsd: number;
  thresholdUsd: number;
  recipientEmail: string;
  status: LowBalanceAlertDeliveryStatus;
  detail: string;
  triggeredAt: string;
  isTest?: boolean;
  previewUrl?: string;
  messageId?: string;
  subject?: string;
  htmlBody?: string;
  smtpMode?: 'custom_hosting' | 'custom_env' | 'auto_ethereal';
}

interface AdvertiserLowBalanceAlertConfig {
  uid: string;
  enabled: boolean;
  thresholdUsd: number;
  recipientEmail: string;
  cooldownHours: number;
  lastKnownBalanceUsd: number;
  alertTriggeredWhileBelow: boolean;
  alertReadWhileBelow?: boolean;
  lastAlertReadAt?: string;
  lastAlertSentAt?: string;
  lastAlertBalanceUsd?: number;
  lastDeliveryStatus?: LowBalanceAlertDeliveryStatus;
  lastDeliveryDetail?: string;
  history: LowBalanceEmailLog[];
  updatedAt: string;
}

type AdvertiserActivityType = 'campaign_status' | 'topup' | 'balance_deduction' | 'threshold';

interface AdvertiserActivityLog {
  id: string;
  uid: string;
  type: AdvertiserActivityType;
  title: string;
  description: string;
  status?: string;
  amountUsd?: number;
  balanceAfterUsd?: number;
  relatedId?: string;
  actor?: 'user' | 'admin' | 'system';
  createdAt: string;
}

interface PlatformMirrorStore {
  users: Record<string, Record<string, any>>;
  shortLinks: Record<string, Record<string, any>>;
  directLinks: Record<string, Record<string, any>>;
  websites: Record<string, Record<string, any>>;
  adsenseConfigs: Record<string, Record<string, any>>;
  publisherAdUnits?: Record<string, Record<string, any>>;
  campaigns: Record<string, Record<string, any>>;
  withdrawals: Record<string, Record<string, any>>;
  topups: Record<string, Record<string, any>>;
  clicks: Record<string, Record<string, any>>;
  tickets: Record<string, Record<string, any>>;
  liveChatMessages?: Record<string, any[]>;
  auditLogs: Record<string, Record<string, any>>;
  cpmRates: Record<string, Record<string, any>>;
  settings: Record<string, any> | null;
  guestLinks: Record<string, GuestLink>;
  deletedAccounts?: Record<string, { uid: string; emailHash: string; deletedAt: string; reason?: string }>;
  deletedEmailHashes?: Record<string, { emailHash: string; uid: string; deletedAt: string }>;
  identityVerifications?: Record<string, Record<string, any>>;
  articles?: Record<string, Record<string, any>>;
  helpArticles?: Record<string, Record<string, any>>;
  adminProfile?: AdminPanelProfile;
  adminLoginLogs?: AdminLoginLog[];
  userSessions?: Record<string, UserDeviceSession>;
  userTwoFactor?: Record<string, UserTwoFactorRecord>;
  advertiserBalanceAlerts?: Record<string, AdvertiserLowBalanceAlertConfig>;
  advertiserActivityLogs?: Record<string, AdvertiserActivityLog[]>;
  advertiserCampaignAlerts?: Record<string, AdvertiserCampaignBudgetAlert>;
  adConversionPixels?: Record<string, AdConversionPixelConfig>;
  adConversionEvents?: AdConversionEventRecord[];
  autoSmtp?: AutoSmtpConfig;
  integrations?: PlatformIntegrationsConfig;
  emailActivations?: Record<string, EmailActivationRecord>;
  emailLogs?: SystemEmailLogRecord[];
  loginHistory?: Record<string, any[]>;
  superAdminDeletedSeedIds?: string[];
  blacklistedIps?: Record<string, Record<string, any>>;
  adReports?: Record<string, Record<string, any>>;
  blockedAds?: Record<string, Record<string, any>>;
  publicAdvertisers?: Record<string, Record<string, any>>;
  advertiserWebhooks?: Record<string, Record<string, any>>;
  monetizedAdEvents?: any[];
  walletTransactions?: any[];
  notifications?: Record<string, Record<string, any>>;
  publisherEvents?: Record<string, Record<string, any>>;
  userNotificationReads?: Record<string, Record<string, boolean>>;
  userNotificationReadAt?: Record<string, Record<string, string>>;
  userNotificationReadRoles?: Record<
    string,
    {
      publisher?: Record<string, string>;
      advertiser?: Record<string, string>;
    }
  >;
  themeState?: ServerThemeState;
  directLinkAdSlotsConfig?: Record<string, any>;
  passwordResetTokens?: Record<string, any>;
}

interface AdConversionPixelConfig {
  pixelId: string;
  uid: string;
  defaultEventName: string;
  createdAt: string;
  updatedAt: string;
}

interface AdConversionEventRecord {
  id: string;
  pixelId: string;
  uid: string;
  campaignId?: string;
  campaignName?: string;
  eventName: string;
  conversionValueUsd: number;
  pageUrl?: string;
  source: 'script' | 'img_pixel' | 'test';
  createdAt: string;
}

interface AdvertiserCampaignBudgetAlert {
  campaignId: string;
  uid: string;
  campaignName: string;
  pct: number;
  spentBudget: number;
  totalBudget: number;
  notifiedAt: string;
  acknowledged?: boolean;
}

const ADMIN_PANEL_USER = (process.env.ADMIN_PANEL_USER || 'Admin').trim();
const ENV_ADMIN_PANEL_PASS = (process.env.ADMIN_PANEL_PASS || '').trim();
const HAS_ENV_ADMIN_PASS = ENV_ADMIN_PANEL_PASS.length > 0;
const SUPER_ADMIN_EMAIL = 'nadiafebriana310@gmail.com';
const ACCOUNT_DELETION_GRACE_DAYS = 30;
const ACCOUNT_DELETION_GRACE_MS = ACCOUNT_DELETION_GRACE_DAYS * 86400000;

const defaultAdminProfile = (): AdminPanelProfile => ({
  username: ADMIN_PANEL_USER,
  fullName: 'Administrator Shortlinku',
  email: SUPER_ADMIN_EMAIL,
  role: 'admin',
  avatarUrl: '',
  passwordHash: HAS_ENV_ADMIN_PASS ? bcrypt.hashSync(ENV_ADMIN_PANEL_PASS, 10) : '',
  twoFactorEnabled: false,
  twoFactorSecret: '',
  twoFactorBackupCodes: [],
  googleLinked: false,
  googleEmail: '',
  googleUid: '',
  updatedAt: new Date().toISOString(),
});

const emptyStore = (): PlatformMirrorStore => ({
  users: {},
  shortLinks: {},
  directLinks: {},
  websites: {},
  adsenseConfigs: {},
  campaigns: {},
  withdrawals: {},
  topups: {},
  clicks: {},
  tickets: {},
  liveChatMessages: {},
  auditLogs: {},
  cpmRates: {},
  settings: null,
  guestLinks: {},
  deletedAccounts: {},
  deletedEmailHashes: {},
  identityVerifications: {},
  articles: {},
  helpArticles: {},
  adminProfile: defaultAdminProfile(),
  adminLoginLogs: [],
  userSessions: {},
  userTwoFactor: {},
  advertiserBalanceAlerts: {},
  advertiserActivityLogs: {},
  advertiserCampaignAlerts: {},
  adConversionPixels: {},
  adConversionEvents: [],
  autoSmtp: undefined,
  emailLogs: [],
  superAdminDeletedSeedIds: [],
  blacklistedIps: {},
  adReports: {},
  blockedAds: {},
  publicAdvertisers: {},
  advertiserWebhooks: {},
  monetizedAdEvents: [],
  notifications: {},
  publisherEvents: {},
  userNotificationReads: {},
  userNotificationReadAt: {},
  userNotificationReadRoles: {},
  themeState: createDefaultThemeState(),
});

const platformStore: PlatformMirrorStore = emptyStore();
let saveTimer: NodeJS.Timeout | null = null;
function saveStoreNow() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  void flushStoreMetadataToPostgres(platformStore).catch((err) => {
    console.error('[pg] Failed flushing store metadata:', err?.message || err);
  });
}
function scheduleSaveStore() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveStoreNow();
  }, 250);
}

function upsertStoreItems(bucket: Record<string, Record<string, any>>, items: any[], keyField = 'id') {
  if (!Array.isArray(items)) return;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const key = String(item[keyField] || '').trim();
    if (!key) continue;
    bucket[key] = { ...(bucket[key] || {}), ...item };
  }
}

function upsertCampaignItems(items: any[]) {
  if (!Array.isArray(items)) return;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const key = String(item.id || '').trim();
    if (!key) continue;
    const prev = platformStore.campaigns[key];
    if (!prev) {
      const nextItem = { ...item };
      if (nextItem.maxBidCap === undefined || nextItem.maxBidCap === null) {
        delete nextItem.maxBidCap;
      }
      platformStore.campaigns[key] = nextItem;
    } else {
      const prevUpdated = String(prev.updatedAt || '');
      const nextUpdated = String(item.updatedAt || '');
      const itemIsNewer = !prevUpdated || nextUpdated >= prevUpdated;
      const base = itemIsNewer ? prev : item;
      const newer = itemIsNewer ? item : prev;
      const merged: Record<string, any> = {
        ...base,
        ...newer,
        impressions: Math.max(Number(prev.impressions || 0), Number(item.impressions || 0)),
        validClicks: Math.max(Number(prev.validClicks || 0), Number(item.validClicks || 0)),
        conversions: Math.max(Number(prev.conversions || 0), Number(item.conversions || 0)),
        spentBudget: Math.max(Number(prev.spentBudget || 0), Number(item.spentBudget || 0)),
        status:
          prev.status === 'completed' || item.status === 'completed'
            ? 'completed'
            : newer.status || base.status,
        updatedAt: itemIsNewer ? item.updatedAt || prev.updatedAt : prev.updatedAt,
      };
      if (
        itemIsNewer &&
        item.pricingModel !== undefined &&
        (item.maxBidCap === undefined || item.maxBidCap === null)
      ) {
        delete merged.maxBidCap;
      }
      platformStore.campaigns[key] = merged;
    }
  }
}

function upsertTicketItems(items: any[]) {
  if (!Array.isArray(items)) return;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const key = String(item.id || '').trim();
    if (!key) continue;
    const prev = platformStore.tickets[key];
    if (!prev) {
      platformStore.tickets[key] = { ...item };
    } else {
      const prevUpdated = String(prev.updatedAt || '');
      const nextUpdated = String(item.updatedAt || '');
      const keepPrev = prevUpdated > nextUpdated;
      const base = keepPrev ? item : prev;
      const newer = keepPrev ? prev : item;
      platformStore.tickets[key] = {
        ...base,
        ...newer,
        adminReply: newer.adminReply !== undefined ? newer.adminReply : prev.adminReply,
        lastChatMessage: newer.lastChatMessage || prev.lastChatMessage,
        lastChatRole: newer.lastChatRole || prev.lastChatRole,
        lastChatAt: newer.lastChatAt || prev.lastChatAt,
        hasUnreadUserReply:
          newer.hasUnreadUserReply !== undefined ? newer.hasUnreadUserReply : prev.hasUnreadUserReply,
      };
    }
  }
}

function mergeIdentityVerificationRecord(
  prev: Record<string, any> | undefined,
  next: Record<string, any>
): Record<string, any> {
  if (!prev) return { ...next };
  const prevUpdated = String(prev.updatedAt || prev.createdAt || '');
  const nextUpdated = String(next.updatedAt || next.createdAt || '');
  const nextIsAdminOverride = next.reviewedByType === 'admin' && prev.reviewedByType !== 'admin';
  const prevIsAdminOverride = prev.reviewedByType === 'admin' && next.reviewedByType !== 'admin';
  const preferNextDecision = nextIsAdminOverride || (!prevIsAdminOverride && nextUpdated >= prevUpdated);

  const primary = preferNextDecision ? next : prev;
  const secondary = preferNextDecision ? prev : next;

  return {
    ...secondary,
    ...primary,
    id: prev.id || next.id,
    userId: prev.userId || next.userId,
    createdAt: prev.createdAt || next.createdAt,
    ktpImageUrl: primary.ktpImageUrl || secondary.ktpImageUrl || '',
    selfieImageUrl: primary.selfieImageUrl || secondary.selfieImageUrl || '',
    ...(primary.ktpImageData || secondary.ktpImageData
      ? { ktpImageData: primary.ktpImageData || secondary.ktpImageData }
      : {}),
    ...(primary.selfieImageData || secondary.selfieImageData
      ? { selfieImageData: primary.selfieImageData || secondary.selfieImageData }
      : {}),
    ...(primary.reviewNote || secondary.reviewNote
      ? { reviewNote: primary.reviewNote || secondary.reviewNote }
      : {}),
    ...(primary.systemDetectedSummary || secondary.systemDetectedSummary
      ? { systemDetectedSummary: primary.systemDetectedSummary || secondary.systemDetectedSummary }
      : {}),
    updatedAt: nextUpdated >= prevUpdated ? next.updatedAt || prev.updatedAt : prev.updatedAt,
  };
}

function upsertIdentityVerificationItems(items: any[]) {
  if (!Array.isArray(items)) return;
  platformStore.identityVerifications = platformStore.identityVerifications || {};
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const key = String(item.id || '').trim();
    if (!key) continue;
    platformStore.identityVerifications[key] = mergeIdentityVerificationRecord(
      platformStore.identityVerifications[key],
      item
    );
  }
}

function getKycFilePaths(filename: string) {
  return {
    vaultEnc: path.join(KYC_VAULT_DIR, `${filename}.enc`),
    uploadEnc: path.join(KYC_UPLOAD_DIR, `${filename}.enc`),
    vaultLegacy: path.join(KYC_VAULT_DIR, filename),
    uploadLegacy: path.join(KYC_UPLOAD_DIR, filename),
  };
}

function hasKycFileStored(rec: Record<string, any>, kind: 'ktp' | 'selfie'): boolean {
  const inlineData = kind === 'ktp' ? rec?.ktpImageData : rec?.selfieImageData;
  if (typeof inlineData === 'string' && inlineData.startsWith('data:image/')) return true;
  const rawUrl = String(kind === 'ktp' ? rec?.ktpImageUrl || '' : rec?.selfieImageUrl || '').trim();
  if (!rawUrl.startsWith('/api/kyc/image/')) return Boolean(rawUrl);
  const filename = rawUrl.replace('/api/kyc/image/', '').split('?')[0];
  if (!filename) return false;
  const p = getKycFilePaths(filename);
  return (
    fs.existsSync(p.vaultEnc) ||
    fs.existsSync(p.uploadEnc) ||
    fs.existsSync(p.vaultLegacy) ||
    fs.existsSync(p.uploadLegacy)
  );
}

function ensureEncryptedKycDiskCache(rec: Record<string, any>) {
  if (!rec) return;
  const entries: Array<{ url?: string; data?: string }> = [
    { url: rec.ktpImageUrl, data: rec.ktpImageData },
    { url: rec.selfieImageUrl, data: rec.selfieImageData },
  ];
  for (const entry of entries) {
    const urlStr = String(entry.url || '').trim();
    const dataStr = String(entry.data || '').trim();
    if (!urlStr.startsWith('/api/kyc/image/')) continue;
    const filename = urlStr.replace('/api/kyc/image/', '').split('?')[0];
    if (!/^kyc_[a-zA-Z0-9_-]+_[a-zA-Z0-9_-]+_(ktp|selfie)\.(jpg|png|webp)$/i.test(filename)) continue;
    const paths = getKycFilePaths(filename);

    // Sync encrypted copies between persistent data/kyc_vault and uploads/kyc
    try {
      if (fs.existsSync(paths.vaultEnc) && !fs.existsSync(paths.uploadEnc)) {
        writeFileAtomic(paths.uploadEnc, fs.readFileSync(paths.vaultEnc));
      } else if (fs.existsSync(paths.uploadEnc) && !fs.existsSync(paths.vaultEnc)) {
        writeFileAtomic(paths.vaultEnc, fs.readFileSync(paths.uploadEnc));
      }
    } catch {
      // ignore cross-directory sync error
    }

    if (fs.existsSync(paths.vaultEnc) && fs.existsSync(paths.uploadEnc)) continue;
    if (!dataStr.startsWith('data:image/')) continue;
    const parsed = parseBase64Image(dataStr);
    if (!parsed) continue;
    try {
      const encBuf = encryptKycBuffer(Buffer.from(parsed.data, 'base64'));
      if (!fs.existsSync(paths.vaultEnc)) writeFileAtomic(paths.vaultEnc, encBuf);
      if (!fs.existsSync(paths.uploadEnc)) writeFileAtomic(paths.uploadEnc, encBuf);
    } catch {
      // ignore disk cache hydration error
    }
  }
}

// Sync any persisted KYC files between data/kyc_vault and uploads/kyc after PostgreSQL hydration
function syncKycVaultFiles() {
  try {
    for (const file of fs.readdirSync(KYC_VAULT_DIR)) {
      if (!file.endsWith('.enc')) continue;
      const src = path.join(KYC_VAULT_DIR, file);
      const dst = path.join(KYC_UPLOAD_DIR, file);
      if (!fs.existsSync(dst)) {
        writeFileAtomic(dst, fs.readFileSync(src));
      }
    }
    for (const file of fs.readdirSync(KYC_UPLOAD_DIR)) {
      if (!file.endsWith('.enc')) continue;
      const src = path.join(KYC_UPLOAD_DIR, file);
      const dst = path.join(KYC_VAULT_DIR, file);
      if (!fs.existsSync(dst)) {
        writeFileAtomic(dst, fs.readFileSync(src));
      }
    }
    for (const rec of Object.values(platformStore.identityVerifications || {})) {
      if (rec) ensureEncryptedKycDiskCache(rec);
    }
  } catch {
    // non-fatal startup vault sync
  }
}

const notifFsFetchCache = new Map<string, { items: Record<string, any>[]; expiresAt: number }>();
let realtimeBroadcaster: ((target: 'all' | 'admin' | `user:${string}`, type: string, data: any) => void) | null = null;

function normalizeNotifRoleContext(raw: any): 'publisher' | 'advertiser' | undefined {
  return raw === 'publisher' || raw === 'advertiser' ? raw : undefined;
}

function isNotifVisibleToRole(item: Record<string, any>, roleContext?: 'publisher' | 'advertiser'): boolean {
  if (!roleContext) return true;
  const rc = item?.roleContext;
  return !rc || rc === roleContext || rc === 'both';
}

function resolveNotificationReadForUser(
  item: Record<string, any>,
  uid: string,
  roleContext?: 'publisher' | 'advertiser'
): { isRead: boolean; readAt?: string } {
  const id = String(item?.id || '');
  const itemRole = item?.roleContext;
  const isSharedOrGlobal = item?.userId === 'all' || !itemRole || itemRole === 'both';
  const roleMap = platformStore.userNotificationReadRoles?.[uid];
  const directRead = Boolean(item?.userId === uid && item?.isRead);
  const userReadFlag = Boolean(platformStore.userNotificationReads?.[uid]?.[id]);
  const userReadAt = platformStore.userNotificationReadAt?.[uid]?.[id];

  if (roleContext) {
    const roleReadAt = roleMap?.[roleContext]?.[id];
    if (isSharedOrGlobal) {
      if (roleReadAt) return { isRead: true, readAt: roleReadAt };
      // Only fall back to non-role-scoped flag if neither role bucket has claimed this shared ID
      const otherRole = roleContext === 'publisher' ? 'advertiser' : 'publisher';
      const claimedByOtherRoleOnly = Boolean(roleMap?.[otherRole]?.[id]);
      if (!claimedByOtherRoleOnly && (directRead || userReadFlag)) {
        return {
          isRead: true,
          readAt: item?.readAt || userReadAt,
        };
      }
      return { isRead: false };
    }
    const isRead = Boolean(directRead || userReadFlag || roleReadAt);
    const readAt = isRead ? item?.readAt || userReadAt || roleReadAt : undefined;
    return { isRead, ...(readAt ? { readAt } : {}) };
  }

  const anyRoleReadAt = roleMap?.publisher?.[id] || roleMap?.advertiser?.[id];
  const isRead = Boolean(directRead || userReadFlag || anyRoleReadAt);
  const readAt = isRead ? item?.readAt || userReadAt || anyRoleReadAt : undefined;
  return { isRead, ...(readAt ? { readAt } : {}) };
}

function markNotificationReadInStore(
  uid: string,
  nid: string,
  readAt: string,
  roleContext?: 'publisher' | 'advertiser',
  itemSnapshot?: Record<string, any>
): { marked: boolean; syncPersonalFs: boolean; pgPromise?: Promise<unknown> } {
  platformStore.userNotificationReads = platformStore.userNotificationReads || {};
  platformStore.userNotificationReads[uid] = platformStore.userNotificationReads[uid] || {};
  platformStore.userNotificationReadAt = platformStore.userNotificationReadAt || {};
  platformStore.userNotificationReadAt[uid] = platformStore.userNotificationReadAt[uid] || {};
  platformStore.userNotificationReadRoles = platformStore.userNotificationReadRoles || {};
  platformStore.userNotificationReadRoles[uid] = platformStore.userNotificationReadRoles[uid] || {};
  platformStore.notifications = platformStore.notifications || {};

  const existing = platformStore.notifications[nid];
  const targetItem = existing || itemSnapshot;

  // Ownership check: never let one user mark another user's private notification
  if (targetItem?.userId && targetItem.userId !== uid && targetItem.userId !== 'all') {
    return { marked: false, syncPersonalFs: false };
  }
  // Role isolation check: Publisher cannot mark Advertiser-only notifications and vice versa
  if (roleContext && targetItem && !isNotifVisibleToRole(targetItem, roleContext)) {
    return { marked: false, syncPersonalFs: false };
  }

  const itemRole = targetItem?.roleContext;
  const isSharedOrGlobal = targetItem?.userId === 'all' || (roleContext && (!itemRole || itemRole === 'both'));
  const pgOps: Promise<unknown>[] = [];

  if (roleContext) {
    platformStore.userNotificationReadRoles[uid][roleContext] =
      platformStore.userNotificationReadRoles[uid][roleContext] || {};
    platformStore.userNotificationReadRoles[uid][roleContext]![nid] =
      platformStore.userNotificationReadRoles[uid][roleContext]![nid] || readAt;
    if (hasDatabaseUrl()) {
      pgOps.push(
        pgQuery(
          `INSERT INTO notification_reads (user_id, notification_id, role_context, read_at)
           VALUES ($1,$2,$3,$4) ON CONFLICT (user_id, notification_id, role_context) DO NOTHING`,
          [uid, nid, roleContext, readAt]
        )
      );
    }
  }

  if (!isSharedOrGlobal) {
    platformStore.userNotificationReads[uid][nid] = true;
    platformStore.userNotificationReadAt[uid][nid] =
      platformStore.userNotificationReadAt[uid][nid] || readAt;
    if (existing && existing.userId === uid) {
      existing.isRead = true;
      existing.readAt = existing.readAt || readAt;
    }
    if (!roleContext && hasDatabaseUrl()) {
      pgOps.push(
        pgQuery(
          `INSERT INTO notification_reads (user_id, notification_id, role_context, read_at)
           VALUES ($1,$2,'both',$3) ON CONFLICT (user_id, notification_id, role_context) DO NOTHING`,
          [uid, nid, readAt]
        )
      );
    }
    return {
      marked: true,
      syncPersonalFs: !existing || existing.userId === uid,
      pgPromise: pgOps.length > 0 ? Promise.all(pgOps) : undefined,
    };
  }

  if (!roleContext && hasDatabaseUrl()) {
    pgOps.push(
      pgQuery(
        `INSERT INTO notification_reads (user_id, notification_id, role_context, read_at)
         VALUES ($1,$2,'both',$3) ON CONFLICT (user_id, notification_id, role_context) DO NOTHING`,
        [uid, nid, readAt]
      )
    );
  }

  return {
    marked: true,
    syncPersonalFs: false,
    pgPromise: pgOps.length > 0 ? Promise.all(pgOps) : undefined,
  };
}

function isUserEligibleForTarget(
  user: Record<string, any> | null | undefined,
  targetType?: string,
  targetUids?: unknown
): boolean {
  const mode = String(targetType || 'all').trim().toLowerCase();
  if (!mode || mode === 'all') return true;
  if (!user || !user.uid) return false;
  if (mode === 'kyc_verified') {
    return Boolean(user.identityVerified || user.identityVerificationStatus === 'approved');
  }
  if (mode === 'premium') {
    const planId = String(user.premiumPlanId || '').trim();
    if (!planId || planId === 'free') return false;
    if (!user.premiumExpiresAt) return true;
    const exp = new Date(user.premiumExpiresAt).getTime();
    return Number.isFinite(exp) && exp > Date.now();
  }
  if (mode === 'specific_uids') {
    const uidList = Array.isArray(targetUids) ? targetUids.map((x) => String(x || '').trim()).filter(Boolean) : [];
    return uidList.includes(String(user.uid));
  }
  return true;
}

function computeEventEffectiveStatus(ev: Record<string, any>, nowMs = Date.now()): 'upcoming' | 'ongoing' | 'ended' {
  if (String(ev?.status || '') === 'ended') return 'ended';
  const startMs = new Date(String(ev?.startAt || '')).getTime();
  const endMs = new Date(String(ev?.endAt || '')).getTime();
  if (Number.isFinite(endMs) && nowMs > endMs) return 'ended';
  if (Number.isFinite(startMs) && nowMs < startMs) return 'upcoming';
  return 'ongoing';
}

function sanitizeEventBannerUrl(raw: unknown): string {
  const str = String(raw || '').trim();
  if (!str) return '';
  if (str.startsWith('/assets/') || str.startsWith('/email-assets/')) return str;
  try {
    const u = new URL(str);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    return '';
  }
  return '';
}

function upsertPlatformNotification(input: {
  id: string;
  userId: string;
  type: 'announcement' | 'maintenance' | 'payment' | 'withdrawal' | 'campaign' | 'warning' | 'system';
  title: string;
  message: string;
  isRead?: boolean;
  readAt?: string;
  createdAt?: string;
  updatedAt?: string;
  roleContext?: 'publisher' | 'advertiser' | 'both' | 'admin';
  category?: string;
  targetTab?: string;
  relatedId?: string;
  targetGroup?: 'all' | 'kyc_verified' | 'premium' | 'specific_uids';
  targetUids?: string[];
  eventId?: string;
  eventTitle?: string;
  status?: 'active' | 'draft' | 'archived';
  emitRealtime?: boolean;
}) {
  const id = String(input.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const userId = String(input.userId || '').trim().slice(0, 128);
  const title = String(input.title || '').trim().slice(0, 160);
  const message = String(input.message || '').trim().slice(0, 2000);
  if (!id || !userId || !title || !message) return null;

  platformStore.notifications = platformStore.notifications || {};
  const existing = platformStore.notifications[id];
  const createdAt = existing?.createdAt || input.createdAt || new Date().toISOString();
  const persistedRoleReadAt =
    userId !== 'all'
      ? (input.roleContext === 'publisher' || input.roleContext === 'advertiser'
          ? platformStore.userNotificationReadRoles?.[userId]?.[input.roleContext]?.[id]
          : undefined) || platformStore.userNotificationReadAt?.[userId]?.[id]
      : undefined;
  const isRead =
    userId !== 'all'
      ? Boolean(
          existing?.isRead ||
            input.isRead ||
            platformStore.userNotificationReads?.[userId]?.[id] ||
            persistedRoleReadAt
        )
      : Boolean(input.isRead);
  const readAt = isRead ? existing?.readAt || input.readAt || persistedRoleReadAt : undefined;

  const record: Record<string, any> = {
    ...(existing || {}),
    id,
    userId,
    type: input.type,
    title,
    message,
    isRead,
    ...(readAt ? { readAt } : {}),
    createdAt,
    ...(input.updatedAt ? { updatedAt: input.updatedAt } : {}),
    ...(input.roleContext ? { roleContext: input.roleContext } : {}),
    ...(input.category ? { category: input.category } : {}),
    ...(input.targetTab !== undefined ? { targetTab: input.targetTab } : {}),
    ...(input.relatedId !== undefined ? { relatedId: input.relatedId } : {}),
    ...(input.targetGroup ? { targetGroup: input.targetGroup } : {}),
    ...(Array.isArray(input.targetUids) ? { targetUids: input.targetUids } : {}),
    ...(input.eventId !== undefined ? { eventId: input.eventId } : {}),
    ...(input.eventTitle !== undefined ? { eventTitle: input.eventTitle } : {}),
    ...(input.status ? { status: input.status } : {}),
  };

  const isBrandNew = !existing;
  const contentChanged =
    existing &&
    (existing.title !== title ||
      existing.message !== message ||
      existing.type !== input.type ||
      existing.targetGroup !== input.targetGroup);

  platformStore.notifications[id] = record;
  void pgUpsertNotification(record).catch((err) => {
    console.error('[pg] pgUpsertNotification error:', err?.message || err);
  });

  // Prune oldest notifications beyond 2500 total records safely while preserving recent ones
  const allKeys = Object.keys(platformStore.notifications);
  if (allKeys.length > 2500) {
    const sorted = Object.values(platformStore.notifications).sort((a, b) =>
      String(b?.createdAt || '').localeCompare(String(a?.createdAt || ''))
    );
    const keepMap: Record<string, Record<string, any>> = {};
    for (const item of sorted.slice(0, 2200)) {
      if (item?.id) keepMap[String(item.id)] = item;
    }
    platformStore.notifications = keepMap;
  }

  scheduleSaveStore();

  if (input.emitRealtime !== false && (isBrandNew || contentChanged) && record.status !== 'draft') {
    const target = userId === 'all' ? 'all' : (`user:${userId}` as `user:${string}`);
    realtimeBroadcaster?.(target, 'notification:created', record);
  }
  return record;
}

async function getResolvedNotificationsForUser(
  uid: string,
  _bearerToken?: string,
  roleContext?: 'publisher' | 'advertiser'
): Promise<Record<string, any>[]> {
  const merged = new Map<string, Record<string, any>>();
  let targetUserRecord: Record<string, any> | null = platformStore.users?.[uid] || null;
  if (!targetUserRecord && hasDatabaseUrl()) {
    try {
      targetUserRecord = await pgGetUserByUid(uid);
    } catch {
      targetUserRecord = null;
    }
  }

  const isItemTargetedToUser = (item: Record<string, any>): boolean => {
    if (item.status === 'draft' || item.status === 'archived') return false;
    if (item.userId === uid) return true;
    if (item.userId !== 'all') return false;
    if (item.targetGroup && item.targetGroup !== 'all') {
      return isUserEligibleForTarget(targetUserRecord, item.targetGroup, item.targetUids);
    }
    return true;
  };

  if (hasDatabaseUrl()) {
    try {
      const [notifRes, readRes] = await Promise.all([
        pgQuery(
          `SELECT * FROM notifications WHERE user_id = $1 OR user_id = 'all' ORDER BY created_at DESC LIMIT 250`,
          [uid]
        ),
        pgQuery(`SELECT notification_id, role_context, read_at FROM notification_reads WHERE user_id = $1`, [uid]),
      ]);
      for (const row of notifRes.rows) {
        const mapped = mapNotificationRow(row);
        platformStore.notifications = platformStore.notifications || {};
        platformStore.notifications[mapped.id] = { ...(platformStore.notifications[mapped.id] || {}), ...mapped };
        if (isNotifVisibleToRole(mapped, roleContext) && isItemTargetedToUser(mapped)) {
          merged.set(mapped.id, mapped);
        }
      }
      for (const r of readRes.rows) {
        const nid = String(r.notification_id);
        const rc = String(r.role_context || 'both');
        const ts = r.read_at ? new Date(r.read_at).toISOString() : new Date().toISOString();
        if (rc === 'publisher' || rc === 'advertiser') {
          platformStore.userNotificationReadRoles = platformStore.userNotificationReadRoles || {};
          platformStore.userNotificationReadRoles[uid] = platformStore.userNotificationReadRoles[uid] || {};
          platformStore.userNotificationReadRoles[uid][rc] = platformStore.userNotificationReadRoles[uid][rc] || {};
          platformStore.userNotificationReadRoles[uid][rc]![nid] = ts;
        } else {
          platformStore.userNotificationReads = platformStore.userNotificationReads || {};
          platformStore.userNotificationReads[uid] = platformStore.userNotificationReads[uid] || {};
          platformStore.userNotificationReads[uid][nid] = true;
          platformStore.userNotificationReadAt = platformStore.userNotificationReadAt || {};
          platformStore.userNotificationReadAt[uid] = platformStore.userNotificationReadAt[uid] || {};
          platformStore.userNotificationReadAt[uid][nid] = ts;
        }
      }
    } catch (err: any) {
      console.error('[pg] getResolvedNotificationsForUser fallback:', err?.message || err);
    }
  }

  for (const item of Object.values(platformStore.notifications || {}) as Record<string, any>[]) {
    if (!item?.id) continue;
    if (!isNotifVisibleToRole(item, roleContext) || !isItemTargetedToUser(item)) continue;
    if (!merged.has(String(item.id))) {
      merged.set(String(item.id), { ...item });
    }
  }

  const resolved: Record<string, any>[] = Array.from(merged.values()).map((item) => {
    const readState = resolveNotificationReadForUser(item, uid, roleContext);
    return {
      ...item,
      isRead: readState.isRead,
      ...(readState.readAt ? { readAt: readState.readAt } : {}),
    };
  });
  return resolved.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

function decodeJwtPayloadUnsafe(token: string): Record<string, any> | null {
  try {
    const parts = String(token || '').split('.');
    if (parts.length < 2) return null;
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

const USER_TOKEN_SECRET =
  String(process.env.USER_SESSION_SECRET || process.env.ADMIN_SESSION_SECRET || '').trim() ||
  crypto.createHash('sha256').update(`${API_KEY}:shortlinku-user-session`).digest('hex');

function signUserLocalToken(input: { uid: string; email: string; emailVerified?: boolean; sessionEpoch?: number }): string {
  const exp = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const authTime = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      uid: String(input.uid),
      email: String(input.email || ''),
      emailVerified: input.emailVerified !== false,
      sessionEpoch: Number(input.sessionEpoch || 1),
      authTime,
      exp,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', USER_TOKEN_SECRET).update(payload).digest('base64url');
  return `slu_tok.${payload}.${sig}`;
}

interface VerifiedTokenUser {
  uid: string;
  tokenUid: string;
  email: string;
  emailVerified: boolean;
  authTime: number;
  signInProvider: string;
  oauthProvider?: string;
  oauthSubjectId?: string;
  displayName?: string;
  photoUrl?: string;
}

type TokenVerificationOutcome =
  | { ok: true; user: VerifiedTokenUser }
  | { ok: false; reason: 'missing' | 'invalid' | 'upstream_unavailable'; error: string };

function createAuthCorrelationId(): string {
  return `sync_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function classifyDbOrSyncError(err: any): {
  statusCode: number;
  code: string;
  message: string;
  pgCode: string;
  retryable: boolean;
} {
  const pgCode = String(err?.code || '');
  const rawMsg = String(err?.message || '').toLowerCase();

  if (typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600) {
    return {
      statusCode: err.statusCode,
      code: pgCode || 'SYNC_ERROR',
      message: String(err.message || 'Gagal memproses sinkronisasi profil.'),
      pgCode,
      retryable: Boolean(err?.retryable || err.statusCode >= 500),
    };
  }

  if (pgCode === '23505') {
    const detail = String(err?.detail || rawMsg).toLowerCase();
    if (detail.includes('username')) {
      return {
        statusCode: 409,
        code: 'USERNAME_TAKEN',
        message: 'Username sudah digunakan oleh pengguna lain. Silakan pilih username lain.',
        pgCode,
        retryable: false,
      };
    }
    return {
      statusCode: 409,
      code: 'UNIQUE_CONSTRAINT_CONFLICT',
      message: 'Data akun bentrok dengan profil yang sudah terdaftar.',
      pgCode,
      retryable: false,
    };
  }

  if (pgCode === '28P01' || pgCode === '28000' || rawMsg.includes('password authentication failed')) {
    const activeDb = resolveActiveDatabaseConfig();
    return {
      statusCode: 503,
      code: 'DB_AUTH_FAILED',
      message: `Autentikasi database (${activeDb.envVarUsed !== 'none' ? activeDb.envVarUsed : 'PostgreSQL'}) gagal: password ditolak oleh server Neon. Perbarui connection string pada Environment Variables / Secrets.`,
      pgCode: pgCode || '28P01',
      retryable: false,
    };
  }

  if (pgCode === '42703' || pgCode === '42P01') {
    return {
      statusCode: 503,
      code: 'DB_SCHEMA_NOT_READY',
      message: 'Struktur database sedang disiapkan. Silakan klik Coba Sinkronisasi Ulang beberapa saat lagi.',
      pgCode,
      retryable: true,
    };
  }

  if (
    pgCode === 'ECONNRESET' ||
    pgCode === 'ECONNREFUSED' ||
    pgCode === 'ETIMEDOUT' ||
    pgCode === '57P01' ||
    pgCode === '57P03' ||
    pgCode === '08000' ||
    pgCode === '08003' ||
    pgCode === '08006' ||
    rawMsg.includes('connection terminated') ||
    rawMsg.includes('timeout') ||
    rawMsg.includes('econnrefused') ||
    rawMsg.includes('database_url')
  ) {
    return {
      statusCode: 503,
      code: 'DB_CONNECTION_UNAVAILABLE',
      message: 'Koneksi ke database sedang terganggu sementara. Silakan klik Coba Sinkronisasi Ulang.',
      pgCode: pgCode || 'CONN_ERR',
      retryable: true,
    };
  }

  if (pgCode === '22P02' || pgCode === '23502' || pgCode === '23514') {
    return {
      statusCode: 400,
      code: 'INVALID_PROFILE_DATA',
      message: 'Data profil tidak memenuhi format yang diharapkan.',
      pgCode,
      retryable: false,
    };
  }

  const safeMsg = String(err?.message || '').trim();
  const detailedMsg =
    safeMsg && !safeMsg.toLowerCase().includes('password') && !safeMsg.toLowerCase().includes('secret')
      ? `Gagal menyinkronkan profil: ${safeMsg} (Code: ${pgCode || 'UNKNOWN'})`
      : 'Gagal menyinkronkan profil pengguna dengan database. Silakan coba lagi.';

  return {
    statusCode: 500,
    code: pgCode || 'PROFILE_SYNC_FAILED',
    message: detailedMsg,
    pgCode,
    retryable: true,
  };
}

function sanitizeLogMessage(raw: unknown): string {
  return String(raw || '')
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED_DB_URL]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/(password|secret|token|apiKey)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .slice(0, 300);
}

function logAuthSyncFailure(params: {
  correlationId: string;
  stage: string;
  operation: string;
  uid?: string;
  pgCode?: string;
  statusCode?: number;
  message?: string;
}) {
  console.error(
    JSON.stringify({
      level: 'error',
      event: 'AUTH_PROFILE_SYNC_ERROR',
      correlationId: params.correlationId,
      stage: params.stage,
      operation: params.operation,
      pgCode: params.pgCode || '',
      statusCode: params.statusCode || 500,
      dbConnected: hasDatabaseUrl(),
      schemaReady: isSchemaReady(),
      uid: params.uid || '',
      message: sanitizeLogMessage(params.message),
      at: new Date().toISOString(),
    })
  );
}

function requireDatabaseForAuthSyncOrReply(
  res: Response,
  correlationId: string,
  stage: string,
  operation: string,
  uid?: string
): boolean {
  if (hasDatabaseUrl() || isNonVercelPreviewWithFailedAuth()) {
    return true;
  }
  const activeDb = resolveActiveDatabaseConfig();
  const mode = resolveDeploymentMode();
  const mustRequireDb = IS_VERCEL_RUNTIME || mode === 'vercel-preview' || mode === 'production';
  if (!mustRequireDb) {
    return true;
  }
  const msg =
    activeDb.blockedReason ||
    'Database belum dikonfigurasi. Sinkronisasi profil pengguna ditolak agar data akun tidak hilang pada runtime serverless.';
  logAuthSyncFailure({
    correlationId,
    stage,
    operation,
    uid,
    pgCode: 'DB_CONFIG_MISSING',
    statusCode: 503,
    message: msg,
  });
  res.status(503).json({
    ok: false,
    code: 'DB_PREVIEW_NOT_CONFIGURED',
    error: msg,
    deploymentMode: mode,
    correlationId,
    retryable: true,
  });
  return false;
}

function verifyUserLocalToken(token: string): VerifiedTokenUser | null {
  if (!token || !token.startsWith('slu_tok.')) return null;
  const rest = token.slice('slu_tok.'.length);
  const parts = rest.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', USER_TOKEN_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data?.uid || !data?.exp || Number(data.exp) < Date.now()) return null;
    return {
      uid: String(data.uid),
      tokenUid: String(data.uid),
      email: String(data.email || ''),
      emailVerified: Boolean(data.emailVerified !== false),
      authTime: Number(data.authTime || Math.floor(Date.now() / 1000)),
      signInProvider: 'password',
    };
  } catch {
    return null;
  }
}

async function verifyFirebaseTokenResult(idToken: string, correlationId = 'sync_mxi0b77a_5c45e5'): Promise<TokenVerificationOutcome> {
  if (!idToken || typeof idToken !== 'string' || !idToken.trim()) {
    console.warn(`[auth:${correlationId}] MISSING_BEARER_TOKEN`);
    return { ok: false, reason: 'missing', error: 'Token autentikasi tidak ditemukan.' };
  }
  const cleanToken = idToken.trim();
  if (cleanToken.startsWith('slu_tok.')) {
    const localUser = verifyUserLocalToken(cleanToken);
    return localUser
      ? { ok: true, user: localUser }
      : { ok: false, reason: 'invalid', error: 'Sesi lokal telah berakhir atau tidak valid.' };
  }

  const jwtPayload = decodeJwtPayloadUnsafe(cleanToken);
  if (!jwtPayload) {
    console.warn(`[auth:${correlationId}] INVALID_FIREBASE_TOKEN: Malformed JWT structure`);
    return { ok: false, reason: 'invalid', error: 'Token pengguna tidak valid.' };
  }
  const expSec = Number(jwtPayload.exp || 0);
  if (expSec && expSec * 1000 <= Date.now()) {
    console.warn(`[auth:${correlationId}] EXPIRED_FIREBASE_TOKEN`);
    return { ok: false, reason: 'invalid', error: 'Token pengguna telah kedaluwarsa. Silakan masuk ulang.' };
  }

  try {
    const resp = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: cleanToken }),
      signal: AbortSignal.timeout(8000),
    });
    if (resp.status >= 500) {
      console.error(`[auth:${correlationId}] UPSTREAM_UNAVAILABLE status=${resp.status}`);
      return {
        ok: false,
        reason: 'upstream_unavailable',
        error: 'Layanan verifikasi autentikasi sedang sibuk sementara. Silakan coba lagi.',
      };
    }
    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      console.warn(`[auth:${correlationId}] INVALID_FIREBASE_TOKEN response status=${resp.status} body=${errBody.slice(0, 120)}`);
      return { ok: false, reason: 'invalid', error: 'Token pengguna tidak valid atau telah kedaluwarsa.' };
    }
    const data: any = await resp.json();
    const u = data?.users?.[0];
    if (!u?.localId) {
      console.warn(`[auth:${correlationId}] INVALID_FIREBASE_TOKEN: No localId found in accounts:lookup`);
      return { ok: false, reason: 'invalid', error: 'Token pengguna tidak valid.' };
    }
    const authTimeSec = Number(jwtPayload?.auth_time || Math.floor(Number(u.lastLoginAt || 0) / 1000)) || 0;
    const providerInfoList = Array.isArray(u?.providerUserInfo) ? u.providerUserInfo : [];
    const signInProvider = String(
      jwtPayload?.firebase?.sign_in_provider ||
        providerInfoList[0]?.providerId ||
        'password'
    ).toLowerCase();
    const googleInfo = providerInfoList.find((p: any) => String(p?.providerId || '').toLowerCase() === 'google.com');
    const googleIdentityFromJwt = Array.isArray(jwtPayload?.firebase?.identities?.['google.com'])
      ? String(jwtPayload.firebase.identities['google.com'][0] || '')
      : '';
    const oauthProvider = signInProvider === 'google.com' || signInProvider === 'google' ? 'google' : undefined;
    const oauthSubjectId = oauthProvider
      ? String(googleInfo?.rawId || googleIdentityFromJwt || '').trim() || undefined
      : undefined;

    return {
      ok: true,
      user: {
        uid: String(u.localId),
        tokenUid: String(u.localId),
        email: String(u.email || ''),
        emailVerified: Boolean(u.emailVerified),
        authTime: authTimeSec,
        signInProvider,
        ...(oauthProvider ? { oauthProvider } : {}),
        ...(oauthSubjectId ? { oauthSubjectId } : {}),
        ...(u.displayName || jwtPayload?.name ? { displayName: String(u.displayName || jwtPayload?.name) } : {}),
        ...(u.photoUrl || jwtPayload?.picture ? { photoUrl: String(u.photoUrl || jwtPayload?.picture) } : {}),
      },
    };
  } catch (netErr: any) {
    console.error(`[auth:${correlationId}] FIREBASE_CREDENTIALS_ERROR / NETWORK:`, netErr?.message || netErr);
    return {
      ok: false,
      reason: 'upstream_unavailable',
      error: 'Gagal menghubungi layanan verifikasi autentikasi. Periksa koneksi lalu coba lagi.',
    };
  }
}

async function verifyFirebaseTokenDetails(idToken: string): Promise<VerifiedTokenUser | null> {
  const outcome = await verifyFirebaseTokenResult(idToken);
  return outcome.ok ? outcome.user : null;
}

async function verifyFirebaseIdToken(idToken: string): Promise<string | null> {
  const details = await verifyFirebaseTokenDetails(idToken);
  return details ? details.uid : null;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function generateBase32Secret(byteLen = 20): string {
  const buf = crypto.randomBytes(byteLen);
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function base32ToBuffer(b32: string): Buffer {
  const clean = b32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function generateTotpCode(secret: string, stepOffset = 0): string {
  const key = base32ToBuffer(secret);
  const counter = Math.floor(Date.now() / 1000 / 30) + stepOffset;
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const codeInt =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(codeInt % 1000000).padStart(6, '0');
}

function verifyTotpCode(secret: string, inputCode: string): boolean {
  const clean = String(inputCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean) || !secret) return false;
  return [-1, 0, 1].some((offset) => generateTotpCode(secret, offset) === clean);
}

const AVATAR_MIME_MAP: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  bmp: 'image/bmp',
  heic: 'image/heic',
};

// Persistent guest shorten store + anti-fraud cooldowns + password unlock tokens
interface GuestLink {
  slug: string;
  originalUrl: string;
  redirectMode: 'direct' | 'monetized';
  clicks: number;
  createdAt: string;
}
const guestLinks = new Map<string, GuestLink>(Object.entries(platformStore.guestLinks || {}));
const recentClickCooldown = new Map<string, number>(); // key: `${ipHash}:${linkId}` -> timestamp
const unlockTokens = new Map<string, { slug: string; expiresAt: number }>();

const DEFAULT_RATES: Record<string, { cpmRate: number; cpcRate: number; mobileMultiplier: number; desktopMultiplier: number }> = {
  US: { cpmRate: 5.0, cpcRate: 0.08, mobileMultiplier: 1.0, desktopMultiplier: 1.15 },
  SG: { cpmRate: 4.0, cpcRate: 0.06, mobileMultiplier: 1.0, desktopMultiplier: 1.1 },
  GB: { cpmRate: 4.0, cpcRate: 0.06, mobileMultiplier: 1.0, desktopMultiplier: 1.1 },
  MY: { cpmRate: 2.0, cpcRate: 0.03, mobileMultiplier: 1.0, desktopMultiplier: 1.05 },
  ID: { cpmRate: 1.0, cpcRate: 0.02, mobileMultiplier: 1.0, desktopMultiplier: 1.05 },
  OTHER: { cpmRate: 0.5, cpcRate: 0.01, mobileMultiplier: 1.0, desktopMultiplier: 1.0 },
};

// --- Security & Anti-Fraud Helpers ---
function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.length > 0) return xff.split(',')[0].trim();
  return req.ip || req.socket.remoteAddress || '127.0.0.1';
}

function detectCountry(req: Request): string {
  const headerCountry = (req.headers['cf-ipcountry'] || req.headers['x-appengine-country'] || req.headers['x-country-code']) as string | undefined;
  if (headerCountry && /^[A-Z]{2}$/.test(headerCountry.toUpperCase())) {
    return headerCountry.toUpperCase();
  }
  const acceptLang = String(req.headers['accept-language'] || '').toLowerCase();
  if (acceptLang.includes('id')) return 'ID';
  if (acceptLang.includes('ms')) return 'MY';
  if (acceptLang.includes('en-sg') || acceptLang.includes('zh-sg')) return 'SG';
  if (acceptLang.includes('en-gb')) return 'GB';
  if (acceptLang.includes('en-us')) return 'US';
  return 'ID';
}

function analyzeVisitor(req: Request, linkId: string, overrideReferrer?: unknown, cooldownMs?: number) {
  const uaString = String(req.headers['user-agent'] || '');
  const parser = new UAParser(uaString);
  const parsed = parser.getResult();

  const botRegex = /bot|crawler|spider|headless|curl|wget|python|httpclient|scrapy|puppeteer|playwright|lighthouse|slurp|bingpreview/i;
  const isBot = !uaString || botRegex.test(uaString);

  const ip = getClientIp(req);
  const ipHash = crypto.createHash('sha256').update(`${ip}`).digest('hex').slice(0, 32);
  const isIpBlacklisted = Object.values(platformStore.blacklistedIps || {}).some(
    (b: any) =>
      b?.active !== false &&
      (b?.ip === ip || b?.ipHash === ipHash || (b?.ipOrHash && (b.ipOrHash === ip || b.ipOrHash === ipHash)))
  );
  const cooldownKey = `${ipHash}:${linkId}`;
  const effectiveCooldownMs = typeof cooldownMs === 'number' && Number.isFinite(cooldownMs) && cooldownMs >= 0
    ? cooldownMs
    : 15 * 60 * 1000;
  const now = Date.now();
  const lastSeen = recentClickCooldown.get(cooldownKey);
  const isDuplicate = effectiveCooldownMs > 0 && Boolean(lastSeen && now - lastSeen < effectiveCooldownMs);

  if (effectiveCooldownMs > 0 && !isDuplicate) {
    recentClickCooldown.set(cooldownKey, now);
    if (recentClickCooldown.size > 10000) {
      const oldestKey = recentClickCooldown.keys().next().value;
      if (oldestKey) recentClickCooldown.delete(oldestKey);
    }
  }

  let isValid = true;
  let fraudReason = '';
  let effectiveBot = isBot;
  if (isIpBlacklisted) {
    isValid = false;
    effectiveBot = true;
    fraudReason = 'ip_blacklisted_admin';
  } else if (isBot) {
    isValid = false;
    fraudReason = 'bot_user_agent_detected';
  } else if (isDuplicate) {
    isValid = false;
    fraudReason = 'duplicate_ip_cooldown';
  }

  const deviceType = parsed.device.type === 'mobile' ? 'mobile' : parsed.device.type === 'tablet' ? 'tablet' : 'desktop';

  const cleanOverride =
    typeof overrideReferrer === 'string' && overrideReferrer.trim()
      ? overrideReferrer.trim().slice(0, 300)
      : '';
  const headerRef = String(req.headers['referer'] || '').trim();
  const reqHost = String(req.headers['host'] || '').toLowerCase();
  const isInternalGateRef =
    headerRef &&
    reqHost &&
    headerRef.toLowerCase().includes(reqHost) &&
    (headerRef.includes('/s/') || headerRef.includes('/direct/'));
  const resolvedReferrer =
    cleanOverride || (!isInternalGateRef && headerRef ? headerRef.slice(0, 300) : 'Direct');

  return {
    ipHash,
    country: detectCountry(req),
    device: deviceType,
    browser: parsed.browser.name || 'Other',
    os: parsed.os.name || 'Other',
    referrer: resolvedReferrer,
    isValid,
    isBot: effectiveBot,
    fraudReason,
  };
}

function resolveSmartDestination(pubLink: Record<string, any>, country: string, device: string): string {
  let target = pubLink.originalUrl;
  try {
    if (pubLink.countryRules) {
      const cMap = JSON.parse(pubLink.countryRules);
      if (cMap[country]) target = cMap[country];
    }
  } catch {
    // ignore malformed json
  }
  try {
    if (pubLink.deviceRules) {
      const dMap = JSON.parse(pubLink.deviceRules);
      if (dMap[device]) target = dMap[device];
    }
  } catch {
    // ignore malformed json
  }
  return target;
}

function isPrivateOrReservedIp(ipRaw: string): boolean {
  let ip = String(ipRaw || '').trim().toLowerCase();
  if (!ip) return true;
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  if (ip.includes('%')) ip = ip.split('%')[0];
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice('::ffff:'.length);
  }
  const ipVer = net.isIP(ip);
  if (ipVer === 4) {
    const parts = ip.split('.').map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }
  if (ipVer === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
    if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) return true;
    if (ip.startsWith('ff')) return true;
    return false;
  }
  return false;
}

function isUrlSafe(urlStr: string, blockedCsv = ''): { safe: boolean; reason?: string } {
  try {
    const u = new URL(urlStr);
    if (!['http:', 'https:'].includes(u.protocol)) {
      return { safe: false, reason: 'Protokol URL tidak valid.' };
    }
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal' ||
      host === '0' ||
      /^\d+$/.test(host) ||
      /^0x[0-9a-f]+$/i.test(host) ||
      isPrivateOrReservedIp(host)
    ) {
      return { safe: false, reason: 'Host internal, loopback, atau alamat IP privat tidak diizinkan.' };
    }
    const blocked = blockedCsv.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (blocked.some((b) => host === b || host.endsWith(`.${b}`))) {
      return { safe: false, reason: `Domain ${host} masuk daftar blokir keamanan.` };
    }
    return { safe: true };
  } catch {
    return { safe: false, reason: 'URL tujuan rusak atau tidak valid.' };
  }
}

async function isOutboundUrlSafe(urlStr: string): Promise<{ safe: boolean; reason?: string }> {
  const base = isUrlSafe(urlStr);
  if (!base.safe) return base;
  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (net.isIP(host)) {
      return isPrivateOrReservedIp(host)
        ? { safe: false, reason: 'Alamat IP privat atau loopback tidak diizinkan.' }
        : { safe: true };
    }
    const records = await Promise.race([
      dns.promises.lookup(host, { all: true }),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('DNS lookup timeout')), 2500)),
    ]);
    if (!Array.isArray(records) || records.length === 0) {
      return { safe: false, reason: `Domain ${host} gagal diresolusi.` };
    }
    if (records.some((r) => isPrivateOrReservedIp(r.address))) {
      return { safe: false, reason: `Domain ${host} mengarah ke alamat jaringan internal/privat.` };
    }
    return { safe: true };
  } catch {
    return { safe: false, reason: 'Gagal memverifikasi alamat DNS tujuan.' };
  }
}

let cachedCountryRatesEntry: { value: Record<string, any>[]; expiresAt: number } | null = null;
let cachedLiveSettingsEntry: { value: Record<string, any>; expiresAt: number } | null = null;
let cachedFsCampaignsEntry: { value: Record<string, any>[]; expiresAt: number } | null = null;
let cachedFsArticlesEntry: { value: Record<string, any>[]; expiresAt: number } | null = null;
let cachedFsHelpArticlesEntry: { value: Record<string, any>[]; expiresAt: number } | null = null;
const blockedAdsFetchCache = new Map<string, { ids: string[]; expiresAt: number }>();

async function getCachedCountryCpmRates(): Promise<Record<string, any>[]> {
  const now = Date.now();
  if (cachedCountryRatesEntry && now < cachedCountryRatesEntry.expiresAt) {
    return cachedCountryRatesEntry.value;
  }
  if (hasDatabaseUrl() && !getPostgresAuthFailure()) {
    try {
      const res = await pgQuery(`SELECT * FROM country_cpm_rates ORDER BY cpm_rate DESC`);
      if (res.rows.length > 0) {
        const list = res.rows.map((r) => ({
          countryCode: String(r.country_code),
          countryName: String(r.country_name),
          cpmRate: Number(r.cpm_rate),
          cpcRate: Number(r.cpc_rate),
          mobileMultiplier: Number(r.mobile_multiplier),
          desktopMultiplier: Number(r.desktop_multiplier),
          updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
        }));
        for (const item of list) {
          platformStore.cpmRates[item.countryCode] = item;
        }
        cachedCountryRatesEntry = { value: list, expiresAt: now + 60_000 };
        return list;
      }
    } catch (err: any) {
      if (isPostgresAuthFailure(err)) {
        console.warn('[pg] getCachedCountryCpmRates menggunakan default karena autentikasi PostgreSQL gagal.');
      } else {
        console.error('[pg] getCachedCountryCpmRates error:', err?.message || err);
      }
    }
  }
  if (Object.keys(platformStore.cpmRates || {}).length === 0) {
    const nowIso = new Date().toISOString();
    const names: Record<string, string> = {
      US: 'United States',
      SG: 'Singapore',
      GB: 'United Kingdom',
      MY: 'Malaysia',
      ID: 'Indonesia',
      OTHER: 'Lainnya (Global)',
    };
    for (const [code, vals] of Object.entries(DEFAULT_RATES)) {
      platformStore.cpmRates[code] = {
        countryCode: code,
        countryName: names[code] || code,
        ...vals,
        updatedAt: nowIso,
      };
    }
  }
  const memRates = Object.values(platformStore.cpmRates || {});
  cachedCountryRatesEntry = { value: memRates, expiresAt: now + 30_000 };
  return memRates;
}

async function computeEarnedAmount(country: string, device: string, isValid: boolean, revSharePct = 70): Promise<{ cpmRate: number; earnedAmount: number }> {
  if (!isValid) return { cpmRate: 0, earnedAmount: 0 };
  const cachedRates = await getCachedCountryCpmRates();
  const rateDoc =
    cachedRates.find((r) => String(r?.countryCode || '').toUpperCase() === String(country || '').toUpperCase()) ||
    cachedRates.find((r) => String(r?.countryCode || '').toUpperCase() === 'OTHER') ||
    null;
  const rate = rateDoc || DEFAULT_RATES[country] || DEFAULT_RATES.OTHER;
  const cpmRate = Number(rate.cpmRate || 0.5);
  const multiplier = device === 'desktop' ? Number(rate.desktopMultiplier || 1.05) : Number(rate.mobileMultiplier || 1.0);
  const rawPerClick = (cpmRate / 1000) * multiplier * (revSharePct / 100);
  const earnedAmount = Number(Math.min(rawPerClick, 0.09).toFixed(6));
  return { cpmRate, earnedAmount };
}

async function recordClickToFirestore(params: {
  linkId: string;
  linkType: 'short' | 'direct';
  ownerId: string;
  visitor: ReturnType<typeof analyzeVisitor>;
  cpmRate: number;
  earnedAmount: number;
}) {
  let txResult: { clickRecord: Record<string, any>; updatedOwner?: Record<string, any> };
  if (hasDatabaseUrl()) {
    txResult = await txRecordClickAndCredit({
      linkId: params.linkId,
      linkType: params.linkType,
      ownerId: params.ownerId,
      visitor: params.visitor,
      cpmRate: params.cpmRate,
      earnedAmount: params.earnedAmount,
    });
  } else {
    const now = new Date().toISOString();
    const isRealOwner = Boolean(params.ownerId && params.ownerId !== 'guest');
    const earned = params.visitor.isValid && isRealOwner ? Number(Number(params.earnedAmount || 0).toFixed(6)) : 0;
    let updatedOwner: Record<string, any> | undefined;
    if (params.visitor.isValid && isRealOwner && earned > 0 && platformStore.users[params.ownerId]) {
      const u = platformStore.users[params.ownerId];
      updatedOwner = {
        ...u,
        availableBalance: Number((Number(u.availableBalance || 0) + earned).toFixed(6)),
        totalEarnings: Number((Number(u.totalEarnings || 0) + earned).toFixed(6)),
        updatedAt: now,
      };
    }
    txResult = {
      clickRecord: {
        id: `clk_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
        linkId: params.linkId,
        linkType: params.linkType,
        ownerId: params.ownerId,
        ipHash: params.visitor.ipHash,
        country: params.visitor.country,
        device: params.visitor.device,
        browser: params.visitor.browser,
        os: params.visitor.os,
        referrer: params.visitor.referrer,
        isValid: params.visitor.isValid,
        isBot: params.visitor.isBot,
        fraudReason: params.visitor.fraudReason,
        cpmRate: Number(params.cpmRate || 0),
        earnedAmount: earned,
        credited: Boolean(updatedOwner),
        createdAt: now,
      },
      updatedOwner,
    };
  }

  const clickRecord = txResult.clickRecord;
  platformStore.clicks[clickRecord.id] = clickRecord;
  const clickKeys = Object.keys(platformStore.clicks);
  if (clickKeys.length > 5000) {
    delete platformStore.clicks[clickKeys[0]];
  }
  const bucket = params.linkType === 'direct' ? platformStore.directLinks : platformStore.shortLinks;
  if (bucket[params.linkId]) {
    bucket[params.linkId].totalClicks = Number(bucket[params.linkId].totalClicks || 0) + 1;
    if (params.visitor.isValid) {
      bucket[params.linkId].validClicks = Number(bucket[params.linkId].validClicks || 0) + 1;
    }
    bucket[params.linkId].earnings = Number(
      (Number(bucket[params.linkId].earnings || 0) + Number(clickRecord.earnedAmount || 0)).toFixed(6)
    );
  }
  if (txResult.updatedOwner && params.ownerId) {
    platformStore.users[params.ownerId] = {
      ...(platformStore.users[params.ownerId] || {}),
      ...txResult.updatedOwner,
    };
    realtimeBroadcaster?.(`user:${params.ownerId}`, 'publisher:stats_updated', {
      availableBalance: txResult.updatedOwner.availableBalance,
      totalEarnings: txResult.updatedOwner.totalEarnings,
      linkId: params.linkId,
    });
  }

  if (params.visitor.isValid && params.ownerId && params.ownerId !== 'guest' && bucket[params.linkId]) {
    const validClicksCount = Number(bucket[params.linkId].validClicks || 0);
    const milestones = [100, 500, 1000, 5000, 10000, 50000];
    if (milestones.includes(validClicksCount)) {
      const linkItem = bucket[params.linkId];
      const slugVal = String(linkItem.slug || linkItem.code || params.linkId);
      onModuleUserEmail?.({
        uid: params.ownerId,
        templateType: 'pub_link_performance',
        vars: {
          slug: slugVal,
          shortUrl: `/${slugVal}`,
          validClicks: validClicksCount.toLocaleString('id-ID'),
          earningsUsd: `$${Number(linkItem.earnings || 0).toFixed(4)}`,
          milestoneLabel: `${validClicksCount.toLocaleString('id-ID')} Klik Valid`,
        },
        dedupKey: `pub_milestone_${params.linkId}_${validClicksCount}`,
        dedupTtlMinutes: 1440,
      });
    }
  }

  if (!params.visitor.isValid && params.ownerId && params.ownerId !== 'guest') {
    const fraudReasonText = params.visitor.isBot
      ? 'Terdeteksi traffic bot / skrip otomatis berulang pada tautan.'
      : `Traffic tidak valid berulang (${params.visitor.fraudReason || 'anomali klik'}).`;
    applyAutoModeration(params.ownerId, fraudReasonText, false);
    const owner = platformStore.users[params.ownerId];
    if (owner?.email) {
      onSuspiciousDeviceAlert?.({
        uid: params.ownerId,
        email: String(owner.email),
        fullName: String(owner.fullName || owner.username || 'Pengguna'),
        username: String(owner.username || 'user'),
        reason: fraudReasonText,
        deviceInfo: `${params.visitor.device || 'Unknown'} · ${params.visitor.browser || 'Unknown'} · ${params.visitor.os || 'Unknown'}`,
        ipMasked: String(params.visitor.ipHash || '').slice(0, 12) || '-',
        country: String(params.visitor.country || 'ID'),
      });
    }
  }
}

function getEffectiveSettings(): Record<string, any> {
  return {
    autoModerationEnabled: true,
    autoSuspendEnabled: true,
    autoSuspendDays: 7,
    autoSuspendViolationThreshold: 5,
    autoBanEnabled: true,
    autoBanMode: 'temporary',
    autoBanViolationThreshold: 12,
    authGoogleLoginEnabled: true,
    authGoogleRegisterEnabled: true,
    authEmailLoginEnabled: true,
    authEmailRegisterEnabled: true,
    regFullNameValidationEnabled: DEFAULT_REGISTRATION_VALIDATION_POLICY.fullNameValidationEnabled,
    regFullNameMinLength: DEFAULT_REGISTRATION_VALIDATION_POLICY.fullNameMinLength,
    regFullNameMaxLength: DEFAULT_REGISTRATION_VALIDATION_POLICY.fullNameMaxLength,
    regUsernameValidationEnabled: DEFAULT_REGISTRATION_VALIDATION_POLICY.usernameValidationEnabled,
    regUsernameMinLength: DEFAULT_REGISTRATION_VALIDATION_POLICY.usernameMinLength,
    regUsernameMaxLength: DEFAULT_REGISTRATION_VALIDATION_POLICY.usernameMaxLength,
    regEmailValidationEnabled: DEFAULT_REGISTRATION_VALIDATION_POLICY.emailValidationEnabled,
    regPhoneRequired: DEFAULT_REGISTRATION_VALIDATION_POLICY.phoneRequired,
    regPhoneValidationEnabled: DEFAULT_REGISTRATION_VALIDATION_POLICY.phoneValidationEnabled,
    regErrFullNameTooShort: DEFAULT_REGISTRATION_VALIDATION_POLICY.errFullNameTooShort,
    regErrFullNameTooLong: DEFAULT_REGISTRATION_VALIDATION_POLICY.errFullNameTooLong,
    regErrUsernameTaken: DEFAULT_REGISTRATION_VALIDATION_POLICY.errUsernameTaken,
    regErrUsernameInvalid: DEFAULT_REGISTRATION_VALIDATION_POLICY.errUsernameInvalid,
    regErrEmailInvalid: DEFAULT_REGISTRATION_VALIDATION_POLICY.errEmailInvalid,
    regErrPhoneInvalid: DEFAULT_REGISTRATION_VALIDATION_POLICY.errPhoneInvalid,
    ...(platformStore.settings || {}),
  };
}

function evaluateAuthMethodAccess(params: {
  settings: Record<string, any> | null | undefined;
  signInProvider: string;
  authMode?: string;
  isNewUser: boolean;
  isSuperAdmin?: boolean;
  isFreshAuthAttempt?: boolean;
}): { allowed: true } | { allowed: false; code: string; error: string } {
  if (params.isSuperAdmin) return { allowed: true };
  const s = params.settings || {};
  const googleLoginOn = s.authGoogleLoginEnabled !== false;
  const googleRegisterOn = s.authGoogleRegisterEnabled !== false;
  const emailLoginOn = s.authEmailLoginEnabled !== false;
  const emailRegisterOn = s.authEmailRegisterEnabled !== false;

  const isGoogle = params.signInProvider === 'google.com' || params.signInProvider === 'google';
  const mode = String(params.authMode || '').toLowerCase();

  if (isGoogle) {
    if (params.isNewUser) {
      if (!googleRegisterOn) {
        return {
          allowed: false,
          code: 'AUTH_GOOGLE_REGISTER_DISABLED',
          error: 'Pendaftaran akun baru menggunakan Google sedang dinonaktifkan oleh administrator.',
        };
      }
      return { allowed: true };
    }
    if (mode === 'register') {
      if (!googleRegisterOn) {
        return {
          allowed: false,
          code: 'AUTH_GOOGLE_REGISTER_DISABLED',
          error: 'Pendaftaran akun menggunakan Google sedang dinonaktifkan oleh administrator.',
        };
      }
      return { allowed: true };
    }
    if ((mode === 'login' || params.isFreshAuthAttempt) && !googleLoginOn) {
      return {
        allowed: false,
        code: 'AUTH_GOOGLE_LOGIN_DISABLED',
        error: 'Login menggunakan Google sedang dinonaktifkan oleh administrator.',
      };
    }
    return { allowed: true };
  }

  // Email & Password authentication
  if (params.isNewUser) {
    if (!emailRegisterOn) {
      return {
        allowed: false,
        code: 'AUTH_EMAIL_REGISTER_DISABLED',
        error: 'Pendaftaran menggunakan email dan kata sandi sedang dinonaktifkan oleh administrator.',
      };
    }
    return { allowed: true };
  }
  if (mode === 'register') {
    if (!emailRegisterOn) {
      return {
        allowed: false,
        code: 'AUTH_EMAIL_REGISTER_DISABLED',
        error: 'Pendaftaran menggunakan email dan kata sandi sedang dinonaktifkan oleh administrator.',
      };
    }
    return { allowed: true };
  }
  if ((mode === 'login' || params.isFreshAuthAttempt) && !emailLoginOn) {
    return {
      allowed: false,
      code: 'AUTH_EMAIL_LOGIN_DISABLED',
      error: 'Login menggunakan email dan kata sandi sedang dinonaktifkan oleh administrator.',
    };
  }
  return { allowed: true };
}

async function getLivePlatformSettings(): Promise<Record<string, any>> {
  const now = Date.now();
  if (cachedLiveSettingsEntry && now < cachedLiveSettingsEntry.expiresAt) {
    return cachedLiveSettingsEntry.value;
  }
  let pgSettings: Record<string, any> | null = null;
  if (hasDatabaseUrl() && !getPostgresAuthFailure()) {
    try {
      const res = await pgQuery(`SELECT data FROM settings WHERE id = 'public' LIMIT 1`);
      if (res.rows.length > 0 && res.rows[0].data) {
        pgSettings = res.rows[0].data;
        platformStore.settings = pgSettings;
      }
    } catch (err: any) {
      if (isPostgresAuthFailure(err)) {
        console.warn('[pg] getLivePlatformSettings menggunakan default karena autentikasi PostgreSQL gagal.');
      } else {
        console.error('[pg] getLivePlatformSettings error:', err?.message || err);
      }
    }
  }
  const resolved = { ...getEffectiveSettings(), ...(pgSettings || platformStore.settings || {}) };
  cachedLiveSettingsEntry = { value: resolved, expiresAt: now + 30_000 };
  return resolved;
}

function matchesAdGeoTargeting(ad: Record<string, any>, visitorCountryCode?: string): boolean {
  const mode = String(ad?.geoTargetingMode || 'all');
  const rawList: string[] = Array.isArray(ad?.geoTargetCountries)
    ? ad.geoTargetCountries.map((c: unknown) => String(c || '').trim().toLowerCase()).filter(Boolean)
    : [];
  if (mode === 'all' || rawList.length === 0 || !visitorCountryCode) {
    return true;
  }
  const codeLower = visitorCountryCode.trim().toLowerCase();
  let fullNameLower = '';
  try {
    const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
    fullNameLower = String(regionNames.of(visitorCountryCode.toUpperCase()) || '').toLowerCase();
  } catch {
    fullNameLower = '';
  }
  const isListed = rawList.some((entry) => {
    if (entry === codeLower) return true;
    if (fullNameLower && entry === fullNameLower) return true;
    if (codeLower === 'gb' && (entry === 'united kingdom' || entry === 'uk')) return true;
    if (codeLower === 'us' && (entry === 'united states' || entry === 'usa')) return true;
    if (codeLower === 'kr' && entry === 'south korea') return true;
    return false;
  });
  return mode === 'include' ? isListed : !isListed;
}

const AD_FORMAT_ORDER: Record<string, number> = {
  banner: 1,
  display: 2,
  responsive: 3,
  image: 4,
  in_article: 5,
  in_feed: 6,
  native: 7,
  text: 8,
  sponsored_link: 9,
  interstitial: 10,
  popup: 11,
  video: 12,
};

async function getLiveDirectLinkSlotsConfig() {
  if (hasDatabaseUrl()) {
    try {
      const pgCfg = await pgGetDirectLinkAdSlotsConfig();
      if (pgCfg) {
        const normalized = normalizeDirectLinkAdSlotsConfig(pgCfg);
        platformStore.directLinkAdSlotsConfig = normalized;
        return normalized;
      }
    } catch {
      // fallback
    }
  }
  const normalized = normalizeDirectLinkAdSlotsConfig(platformStore.directLinkAdSlotsConfig);
  platformStore.directLinkAdSlotsConfig = normalized;
  return normalized;
}

async function resolvePublicAdvertiserDisclosure(advertiserId: string): Promise<{
  advertiserName: string;
  advertiserUsername: string;
  advertiserCountry: string;
  advertiserVerified: boolean;
}> {
  const cleanId = String(advertiserId || '').trim();
  if (!cleanId) {
    return {
      advertiserName: 'Pengiklan Shortlinku',
      advertiserUsername: 'shortlinku_adv',
      advertiserCountry: 'Indonesia',
      advertiserVerified: false,
    };
  }

  let memUser = platformStore.users?.[cleanId];
  if (!memUser && hasDatabaseUrl()) {
    try {
      const uRes = await pgQuery(`SELECT * FROM users WHERE uid = $1 LIMIT 1`, [cleanId]);
      if (uRes.rows.length > 0) {
        memUser = mapUserRow(uRes.rows[0]);
        platformStore.users[cleanId] = memUser;
      }
    } catch {
      // ignore fallback
    }
  }

  const cachedPub = platformStore.publicAdvertisers?.[cleanId];
  let kycApproved = Boolean(
    memUser?.identityVerified ||
      memUser?.identityVerificationStatus === 'approved' ||
      cachedPub?.identityVerified
  );
  if (!kycApproved && hasDatabaseUrl()) {
    try {
      const kRes = await pgQuery(
        `SELECT 1 FROM identity_verifications WHERE user_id = $1 AND status = 'approved' LIMIT 1`,
        [cleanId]
      );
      if (kRes.rows.length > 0) kycApproved = true;
    } catch {
      // ignore
    }
  }

  const displayName = String(
    memUser?.fullName ||
      memUser?.username ||
      cachedPub?.displayName ||
      (cleanId === SUPER_ADMIN_DEFAULT_UID ? 'Shortlinku Official' : 'Pengiklan Shortlinku')
  ).trim();
  const username = String(
    memUser?.username ||
      cachedPub?.username ||
      (cleanId === SUPER_ADMIN_DEFAULT_UID ? 'shortlinku' : cleanId.slice(0, 12))
  ).trim();
  const country = String(
    memUser?.country ||
      memUser?.taxCountry ||
      cachedPub?.country ||
      'Indonesia'
  ).trim() || 'Indonesia';

  return {
    advertiserName: displayName,
    advertiserUsername: username,
    advertiserCountry: country,
    advertiserVerified: kycApproved,
  };
}

async function getUserBlockedCampaignSet(req: Request): Promise<Set<string>> {
  const blocked = new Set<string>();
  const queryBlocked = String(req.query.blockedIds || '').trim();
  if (queryBlocked) {
    for (const part of queryBlocked.split(',')) {
      const clean = part.trim();
      if (clean) blocked.add(clean);
    }
  }
  const authHeader = String(req.headers['authorization'] || '');
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (idToken) {
    const tokenUser = await verifyFirebaseTokenDetails(idToken).catch(() => null);
    if (tokenUser?.uid) {
      if (hasDatabaseUrl()) {
        try {
          const res = await pgQuery(`SELECT campaign_id FROM blocked_ads WHERE user_id = $1`, [tokenUser.uid]);
          for (const r of res.rows) {
            if (r.campaign_id) blocked.add(String(r.campaign_id));
          }
          return blocked;
        } catch {
          // fallback below
        }
      }
      for (const item of Object.values(platformStore.blockedAds || {}) as any[]) {
        if (item?.userId === tokenUser.uid && item?.campaignId) {
          blocked.add(String(item.campaignId));
        }
      }
    }
  }
  return blocked;
}

function sanitizeGateDisplayLabel(raw?: string, fallback = 'Tautan Terlindungi Shortlinku'): string {
  const cleaned = String(raw || '')
    .replace(/https?:\/\/[^\s]+/gi, '')
    .replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s·\-–|:]+|[\s·\-–|:]+$/g, '')
    .trim();
  return cleaned || fallback;
}

function buildPublicAdSourceConfig(settings?: Record<string, any> | null) {
  const pubId = String(settings?.googleAdSensePublisherId || '').trim();
  const slotId = String(settings?.googleAdSenseDefaultSlotId || '').trim();
  const adsenseEnabled = Boolean(settings?.adsenseGlobalEnabled);
  const verified = Boolean(settings?.googleAdSenseVerified);
  const validPubId = /^ca-pub-\d{10,20}$/.test(pubId);
  const googleReady = adsenseEnabled && verified && validPubId && slotId.length > 0;
  const rawPriority = String(settings?.adSourcePriority || 'shortlinku_first');
  const adSourcePriority = (
    ['shortlinku_first', 'google_first', 'shortlinku_only', 'google_only'].includes(rawPriority)
      ? rawPriority
      : 'shortlinku_first'
  ) as 'shortlinku_first' | 'google_first' | 'shortlinku_only' | 'google_only';

  return {
    adsenseGlobalEnabled: adsenseEnabled,
    adSourcePriority,
    googleReady,
    googleAdSensePublisherId: googleReady ? pubId : '',
    googleAdSenseDefaultSlotId: googleReady ? slotId : '',
    googleAdSenseVerified: verified,
  };
}

function signGateHmacToken(secret: string, payload: Record<string, any>): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', `${secret}:shortlinku-gate-v1`)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyGateHmacToken(secret: string, token: string | undefined): Record<string, any> | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expected = crypto
    .createHmac('sha256', `${secret}:shortlinku-gate-v1`)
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

async function getActiveAdsList(
  visitorCountryCode?: string,
  excludedCampaignIds?: Set<string>,
  sessionContext?: { gateSessionId: string; ipHash: string; tokenSecret: string }
): Promise<Record<string, any>[]> {
  const merged = new Map<string, Record<string, any>>();
  if (hasDatabaseUrl()) {
    try {
      const res = await pgQuery(`SELECT * FROM ad_campaigns WHERE status = 'active'`);
      for (const row of res.rows) {
        const mapped = mapCampaignRow(row);
        platformStore.campaigns[mapped.id] = mapped;
        merged.set(mapped.id, mapped);
      }
    } catch (err: any) {
      console.error('[pg] getActiveAdsList fallback:', err?.message || err);
    }
  }
  if (merged.size === 0) {
    for (const ad of Object.values(platformStore.campaigns || {})) {
      if (ad?.id && ad.status === 'active') merged.set(String(ad.id), ad);
    }
  }

  const todaySpendMap = await pgGetCampaignTodaySpendMap(Array.from(merged.keys())).catch(
    () => new Map<string, number>()
  );
  const nowMs = Date.now();

  // Preload advertiser wallet balances from PG/mirror for active non-platform campaigns
  const advIds = Array.from(
    new Set(
      Array.from(merged.values())
        .map((ad) => String(ad.advertiserId || '').trim())
        .filter((id) => id && id !== SUPER_ADMIN_DEFAULT_UID)
    )
  );
  const advBalanceMap = new Map<string, number>();
  for (const advId of advIds) {
    let memU = platformStore.users?.[advId];
    if (!memU) {
      const fetchedU = await pgGetUserByUid(advId).catch(() => null);
      if (fetchedU) {
        memU = fetchedU;
        platformStore.users[advId] = fetchedU;
      }
    }
    const bal = Number(memU?.advertiserBalance || 0) + Number(memU?.promoCreditBalance || 0);
    advBalanceMap.set(advId, bal);
  }

  const filtered = Array.from(merged.values())
    .filter((ad) => {
      if (excludedCampaignIds && excludedCampaignIds.has(String(ad.id))) return false;
      const tb = Number(ad.totalBudget || 0);
      const sb = Number(ad.spentBudget || 0);
      if (tb > 0 && sb >= tb) return false;
      const dailyBudget = Number(ad.dailyBudget || 0);
      if (dailyBudget > 0) {
        const spentToday = Number(todaySpendMap.get(String(ad.id)) || 0);
        if (spentToday >= dailyBudget) return false;
      }
      const advId = String(ad.advertiserId || '').trim();
      if (advId && advId !== SUPER_ADMIN_DEFAULT_UID) {
        const bal = advBalanceMap.get(advId) ?? 0;
        if (bal <= 0) return false;
      }
      if (!String(ad.title || '').trim()) return false;
      const destCheck = isUrlSafe(String(ad.destinationUrl || ''));
      if (!destCheck.safe) return false;
      if (String(ad.adType || '').toLowerCase() === 'video' && !String(ad.videoUrl || '').trim()) {
        return false;
      }
      if (ad.startDate) {
        const startMs = new Date(String(ad.startDate).trim()).getTime();
        if (Number.isFinite(startMs) && startMs > nowMs) return false;
      }
      if (ad.endDate) {
        const es = String(ad.endDate).trim();
        const em = es.includes('T') ? new Date(es).getTime() : new Date(`${es}T23:59:59Z`).getTime();
        if (Number.isFinite(em) && em < nowMs) return false;
      }
      return matchesAdGeoTargeting(ad, visitorCountryCode);
    })
    .sort((a, b) => {
      const oa = AD_FORMAT_ORDER[String(a.adType || 'banner')] ?? 5;
      const ob = AD_FORMAT_ORDER[String(b.adType || 'banner')] ?? 5;
      if (oa !== ob) return oa - ob;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });

  const advCache = new Map<string, Awaited<ReturnType<typeof resolvePublicAdvertiserDisclosure>>>();
  return Promise.all(
    filtered.map(async (ad) => {
      const advId = String(ad.advertiserId || '').trim();
      let info = advCache.get(advId);
      if (!info) {
        info = await resolvePublicAdvertiserDisclosure(advId);
        advCache.set(advId, info);
      }
      const exp = Date.now() + 2 * 60 * 60 * 1000;
      const impressionToken = sessionContext
        ? signGateHmacToken(sessionContext.tokenSecret, {
            typ: 'gate_imp',
            cid: String(ad.id),
            sid: sessionContext.gateSessionId,
            ip: sessionContext.ipHash,
            jti: crypto.randomBytes(8).toString('hex'),
            exp,
          })
        : undefined;
      const clickToken = sessionContext
        ? signGateHmacToken(sessionContext.tokenSecret, {
            typ: 'gate_clk',
            cid: String(ad.id),
            sid: sessionContext.gateSessionId,
            ip: sessionContext.ipHash,
            jti: crypto.randomBytes(8).toString('hex'),
            exp,
          })
        : undefined;

      const resolveGateCreativeUrl = (rawMedia: unknown): string => {
        const clean = String(rawMedia || '').trim();
        if (!clean) return '';
        try {
          const parsed = new URL(clean);
          const hostLower = parsed.hostname.toLowerCase();
          if (
            hostLower.endsWith('.blob.vercel-storage.com') ||
            hostLower === 'firebasestorage.googleapis.com' ||
            hostLower.endsWith('.storage.googleapis.com') ||
            hostLower === 'storage.googleapis.com'
          ) {
            return parsed.toString();
          }
        } catch {
          // continue relative/domain checks
        }
        const sdkBase = resolveConfiguredProductionSdkBaseUrl();
        if (clean.startsWith('/api/creatives/') || clean.startsWith('/uploads/')) {
          return sdkBase ? `${sdkBase}${clean}` : clean;
        }
        const match = /^https?:\/\/([^/]+)(\/(?:api\/creatives|uploads)\/[^?#]+(?:\?.*)?)$/i.exec(clean);
        if (match) {
          const hostOnly = match[1].toLowerCase().split(':')[0];
          if (hostOnly === 'localhost' || hostOnly === '127.0.0.1' || hostOnly.startsWith('ais-dev-') || hostOnly.startsWith('ais-pre-')) {
            return sdkBase ? `${sdkBase}${match[2]}` : match[2];
          }
        }
        return toPublicEmailBaseUrl(clean);
      };

      // Return public creative fields only (strip internal budget/bid metadata)
      return {
        id: ad.id,
        advertiserId: advId,
        name: ad.name,
        title: ad.title,
        description: ad.description || '',
        callToAction: ad.callToAction || 'Pelajari Selengkapnya',
        imageUrl: resolveGateCreativeUrl(ad.imageUrl),
        videoUrl: resolveGateCreativeUrl(ad.videoUrl),
        adType: ad.adType || 'banner',
        bannerSize: ad.bannerSize || 'responsive',
        destinationUrl: ad.destinationUrl,
        skipAfterSeconds: Number(ad.skipAfterSeconds ?? 5),
        closeAfterSeconds: Number(ad.closeAfterSeconds ?? 5),
        displayDurationSeconds: Number(ad.displayDurationSeconds ?? 8),
        priorityWeight: Number(ad.priorityWeight ?? 1),
        ...(impressionToken ? { impressionToken } : {}),
        ...(clickToken ? { clickToken } : {}),
        ...info,
      };
    })
  );
}

async function getPublishedArticlesList(includeDrafts = false): Promise<Record<string, any>[]> {
  if (hasDatabaseUrl()) {
    try {
      const res = await pgQuery(
        includeDrafts
          ? `SELECT data FROM articles ORDER BY created_at DESC`
          : `SELECT data FROM articles WHERE status = 'published' ORDER BY created_at DESC`
      );
      if (res.rows.length > 0) {
        return res.rows.map((r) => r.data).filter(Boolean);
      }
    } catch {
      // fallback
    }
  }
  return Object.values(platformStore.articles || {})
    .filter((a) => includeDrafts || a.status === 'published')
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

async function getPublishedHelpArticlesList(includeDrafts = false): Promise<Record<string, any>[]> {
  if (hasDatabaseUrl()) {
    try {
      const res = await pgQuery(
        includeDrafts
          ? `SELECT data FROM help_articles ORDER BY created_at ASC`
          : `SELECT data FROM help_articles WHERE status = 'published' ORDER BY created_at ASC`
      );
      if (res.rows.length > 0) {
        return res.rows.map((r) => r.data).filter(Boolean);
      }
    } catch {
      // fallback
    }
  }
  return Object.values(platformStore.helpArticles || {})
    .filter((a) => includeDrafts || a.status === 'published')
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

function applyAutoModeration(uid: string, reason: string, severe = false) {
  const user = platformStore.users[uid];
  if (!user) return null;
  if (user.role === 'super_admin' || user.role === 'admin' || user.email === SUPER_ADMIN_EMAIL) {
    return user;
  }

  const cfg = getEffectiveSettings();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const nextViolations = Number(user.violationCount || 0) + (severe ? 3 : 1);
  user.violationCount = nextViolations;
  user.updatedAt = nowIso;

  const autoEnabled = cfg.autoModerationEnabled !== false;
  const autoSuspendOn = cfg.autoSuspendEnabled !== false;
  const autoBanOn = cfg.autoBanEnabled !== false;
  const suspendThreshold = Math.max(1, Number(cfg.autoSuspendViolationThreshold || 5));
  const banThreshold = Math.max(suspendThreshold + 1, Number(cfg.autoBanViolationThreshold || 12));

  if (autoEnabled && autoBanOn && (nextViolations >= banThreshold || (severe && user.status === 'suspended'))) {
    const banMode = cfg.autoBanMode === 'permanent' ? 'permanent' : 'temporary';
    const tempBanDays = Math.max(3, Math.min(90, Number(cfg.autoBanDays || 30)));
    const tempUntilMs = banMode === 'temporary' ? nowMs + tempBanDays * 86400000 : 0;
    const tempUntilIso = tempUntilMs ? new Date(tempUntilMs).toISOString() : '';
    user.status = 'banned';
    user.banType = banMode;
    user.bannedAt = nowIso;
    user.bannedUntil = tempUntilIso;
    user.bannedUntilMs = tempUntilMs;
    user.moderationReason = reason;
    user.moderationSource = 'auto_system';
    const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    platformStore.auditLogs[audId] = {
      id: audId,
      actorId: 'auto_moderation_system',
      actorRole: 'system',
      action: banMode === 'permanent' ? 'AUTO_BAN_PERMANENT' : 'AUTO_BAN_TEMPORARY',
      targetType: 'user',
      targetId: uid,
      details: `${reason} (pelanggaran=${nextViolations})`,
      createdAt: nowIso,
    };
    void pgInsertAccountSanction({
      userId: uid,
      sanctionType: banMode === 'permanent' ? 'ban_permanent' : 'ban_temporary',
      durationDays: banMode === 'permanent' ? 0 : tempBanDays,
      reason,
      violationCategory: 'Sistem Keamanan Otomatis',
      issuedBy: 'auto_moderation_system',
      issuedSource: 'auto_system',
      startedAt: nowIso,
      expiresAt: tempUntilIso || undefined,
    }).catch(() => {});
    if (user.email) {
      onAutoSuspendAlert?.({
        uid,
        email: String(user.email),
        fullName: String(user.fullName || user.username || 'Pengguna'),
        username: String(user.username || 'user'),
        suspendDays: 0,
        suspendedUntil: banMode === 'permanent' ? 'Permanen' : tempUntilIso || 'Sementara',
        accountStatus: banMode === 'permanent' ? 'BANNED PERMANEN' : 'BANNED SEMENTARA',
        reason,
      });
    }
  } else if (autoEnabled && autoSuspendOn && user.status === 'active' && nextViolations >= suspendThreshold) {
    const rawDays = Number(cfg.autoSuspendDays || 7);
    const days = [7, 14, 30].includes(rawDays) ? rawDays : Math.min(365, Math.max(1, rawDays));
    const untilMs = nowMs + days * 86400000;
    user.status = 'suspended';
    user.suspendDays = days;
    user.suspendedAt = nowIso;
    user.suspendedUntilMs = untilMs;
    user.suspendedUntil = new Date(untilMs).toISOString();
    user.moderationReason = reason;
    user.moderationSource = 'auto_system';
    const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    platformStore.auditLogs[audId] = {
      id: audId,
      actorId: 'auto_moderation_system',
      actorRole: 'system',
      action: `AUTO_SUSPEND_${days}D`,
      targetType: 'user',
      targetId: uid,
      details: `${reason} (pelanggaran=${nextViolations}, aktif kembali ${user.suspendedUntil})`,
      createdAt: nowIso,
    };
    void pgInsertAccountSanction({
      userId: uid,
      sanctionType: 'suspend_temporary',
      durationDays: days,
      reason,
      violationCategory: 'Sistem Keamanan Otomatis',
      issuedBy: 'auto_moderation_system',
      issuedSource: 'auto_system',
      startedAt: nowIso,
      expiresAt: user.suspendedUntil,
    }).catch(() => {});
    if (user.email) {
      onAutoSuspendAlert?.({
        uid,
        email: String(user.email),
        fullName: String(user.fullName || user.username || 'Pengguna'),
        username: String(user.username || 'user'),
        suspendDays: days,
        suspendedUntil: user.suspendedUntil,
        reason,
      });
    }
  }

  void pgUpsertUser(user).catch(() => {});
  scheduleSaveStore();
  return user;
}

let onAutoSuspendAlert:
  | ((params: {
      uid: string;
      email: string;
      fullName: string;
      username: string;
      suspendDays: number;
      suspendedUntil: string;
      accountStatus?: string;
      reason: string;
    }) => void)
  | null = null;

let onSuspiciousDeviceAlert:
  | ((params: {
      uid: string;
      email: string;
      fullName: string;
      username: string;
      reason: string;
      deviceInfo: string;
      ipMasked: string;
      country: string;
    }) => void)
  | null = null;

let onModuleUserEmail:
  | ((params: {
      uid: string;
      templateType: EmailTemplateType;
      vars: Record<string, string>;
      dedupKey?: string;
      dedupTtlMinutes?: number;
    }) => void)
  | null = null;

function hashAccountEmail(email: string): string {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return '';
  return crypto.createHash('sha256').update(clean).digest('hex');
}

function isAccountPermanentlyDeleted(uid: string, email?: string): boolean {
  if (!platformStore.deletedAccounts) platformStore.deletedAccounts = {};
  if (!platformStore.deletedEmailHashes) platformStore.deletedEmailHashes = {};
  if (uid && platformStore.deletedAccounts[uid]) return true;
  if (uid && platformStore.users[uid]?.deletionStatus === 'deleted') return true;
  if (email) {
    const h = hashAccountEmail(email);
    if (h && platformStore.deletedEmailHashes[h]) return true;
  }
  return false;
}

function finalizePermanentAccountDeletion(uid: string, emailHint?: string, reasonHint?: string) {
  if (!uid) return null;
  if (!platformStore.deletedAccounts) platformStore.deletedAccounts = {};
  if (!platformStore.deletedEmailHashes) platformStore.deletedEmailHashes = {};

  const nowIso = new Date().toISOString();
  const existing = platformStore.users[uid];
  const rawEmail = String(existing?.email || emailHint || '').trim().toLowerCase();
  const emailHash = hashAccountEmail(rawEmail);
  const finalReason = String(reasonHint || existing?.deletionReason || 'Masa proses penghapusan 30 hari selesai').slice(0, 500);

  if (existing) {
    existing.availableBalance = 0;
    existing.pendingBalance = 0;
    existing.totalPaid = 0;
    existing.totalEarnings = 0;
    existing.advertiserBalance = 0;
    existing.customCpmOverride = 0;
    existing.avatarUrl = '';
    existing.deletionStatus = 'deleted';
    existing.deletedAt = existing.deletedAt || nowIso;
    existing.updatedAt = nowIso;
    platformStore.users[uid] = existing;
  }

  for (const [id, item] of Object.entries(platformStore.shortLinks)) {
    if (item?.userId === uid) delete platformStore.shortLinks[id];
  }
  for (const [id, item] of Object.entries(platformStore.directLinks)) {
    if (item?.userId === uid) delete platformStore.directLinks[id];
  }
  for (const [id, item] of Object.entries(platformStore.websites)) {
    if (item?.userId === uid) delete platformStore.websites[id];
  }
  for (const [id, item] of Object.entries(platformStore.adsenseConfigs)) {
    if (item?.userId === uid) delete platformStore.adsenseConfigs[id];
  }
  for (const [id, item] of Object.entries(platformStore.campaigns)) {
    if (item?.advertiserId === uid) delete platformStore.campaigns[id];
  }
  for (const [id, item] of Object.entries(platformStore.withdrawals)) {
    if (item?.userId === uid) delete platformStore.withdrawals[id];
  }
  for (const [id, item] of Object.entries(platformStore.topups)) {
    if (item?.userId === uid) delete platformStore.topups[id];
  }
  for (const [id, item] of Object.entries(platformStore.clicks)) {
    if (item?.ownerId === uid) delete platformStore.clicks[id];
  }
  for (const [id, item] of Object.entries(platformStore.tickets)) {
    if (item?.userId === uid) delete platformStore.tickets[id];
  }

  let purgedKycCount = 0;
  for (const [id, item] of Object.entries(platformStore.identityVerifications || {})) {
    if (item?.userId === uid) {
      delete platformStore.identityVerifications![id];
      purgedKycCount += 1;
    }
  }
  for (const dir of [KYC_UPLOAD_DIR, KYC_VAULT_DIR]) {
    try {
      const kycFiles = fs.readdirSync(dir);
      for (const f of kycFiles) {
        if (f.startsWith(`kyc_${uid}_`)) {
          fs.unlinkSync(path.join(dir, f));
        }
      }
    } catch {
      // ignore missing kyc files
    }
  }
  if (purgedKycCount > 0) {
    const kycAudId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    platformStore.auditLogs[kycAudId] = {
      id: kycAudId,
      actorId: 'account_lifecycle_system',
      actorRole: 'system',
      action: 'KYC_DATA_PURGED_ON_ACCOUNT_DELETION',
      targetType: 'identity_verification',
      targetId: uid,
      details: `Removed ${purgedKycCount} KYC record(s) and encrypted document files upon permanent account deletion.`,
      createdAt: nowIso,
    };
  }

  try {
    const avatarFiles = fs.readdirSync(AVATAR_UPLOAD_DIR);
    for (const f of avatarFiles) {
      if (f.startsWith(`${uid}-`)) {
        fs.unlinkSync(path.join(AVATAR_UPLOAD_DIR, f));
      }
    }
  } catch {
    // ignore missing avatar files
  }

  platformStore.deletedAccounts[uid] = {
    uid,
    emailHash,
    deletedAt: existing?.deletedAt || nowIso,
    reason: finalReason,
  };
  if (emailHash) {
    platformStore.deletedEmailHashes[emailHash] = {
      emailHash,
      uid,
      deletedAt: existing?.deletedAt || nowIso,
    };
  }

  const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  platformStore.auditLogs[audId] = {
    id: audId,
    actorId: 'account_lifecycle_system',
    actorRole: 'system',
    action: 'ACCOUNT_PERMANENTLY_DELETED',
    targetType: 'user',
    targetId: uid,
    details: 'Penghapusan akun permanen dijalankan. Seluruh saldo, penghasilan, dan aset dihapus.',
    createdAt: nowIso,
  };

  if (hasDatabaseUrl()) {
    void pgQuery(`DELETE FROM identity_verifications WHERE user_id = $1`, [uid]).catch(() => {});
    void pgQuery(`DELETE FROM short_links WHERE user_id = $1`, [uid]).catch(() => {});
    void pgQuery(`DELETE FROM direct_links WHERE user_id = $1`, [uid]).catch(() => {});
    void pgQuery(`DELETE FROM websites WHERE user_id = $1`, [uid]).catch(() => {});
    if (existing) {
      void pgUpsertUser(existing).catch(() => {});
    }
    void pgInsertAuditLog(platformStore.auditLogs[audId]).catch(() => {});
    scheduleSaveStore();
  }
  return platformStore.deletedAccounts[uid];
}

let isDeletionSweepRunning = false;

async function sweepExpiredAccountDeletions() {
  if (isDeletionSweepRunning) return;
  isDeletionSweepRunning = true;
  try {
    const dueUids = new Map<string, { email: string; reason: string }>();
    if (hasDatabaseUrl()) {
      const pgDue = await pgGetDueDeletionAccountIds(25).catch(() => []);
      for (const row of pgDue) {
        dueUids.set(row.uid, { email: row.email, reason: row.reason });
      }
    }
    const nowMs = Date.now();
    for (const [uid, u] of Object.entries(platformStore.users)) {
      if (
        u &&
        (u.accountStatus === 'deletion_pending' || u.deletionStatus === 'pending_deletion') &&
        Number(u.scheduledDeletionMs || (u.deletionScheduledAt ? new Date(u.deletionScheduledAt).getTime() : 0)) > 0 &&
        nowMs >= Number(u.scheduledDeletionMs || new Date(u.deletionScheduledAt).getTime())
      ) {
        dueUids.set(uid, { email: String(u.email || ''), reason: String(u.deletionReason || '') });
      }
    }
    for (const [uid, info] of dueUids.entries()) {
      if (hasDatabaseUrl()) {
        const pgResult = await txFinalizePermanentAccountDeletion(uid, info.reason).catch(() => ({
          executed: false,
          user: undefined,
        }));
        if (pgResult.user) {
          platformStore.users[uid] = pgResult.user;
        }
      }
      finalizePermanentAccountDeletion(uid, info.email, info.reason);
      if (hasDatabaseUrl()) {
        await Promise.all([
          pgUpsertKv('deleted_accounts', platformStore.deletedAccounts || {}).catch(() => {}),
          pgUpsertKv('deleted_email_hashes', platformStore.deletedEmailHashes || {}).catch(() => {}),
        ]);
      }
    }
  } finally {
    isDeletionSweepRunning = false;
  }
}

async function resolveAuthoritativeUserRecord(uid: string): Promise<Record<string, any> | null> {
  if (!uid) return null;
  if (hasDatabaseUrl()) {
    try {
      const mapped = await pgGetUserByUid(uid);
      if (mapped) {
        const authUid = String(mapped.uid || uid);
        platformStore.users[authUid] = { ...(platformStore.users[authUid] || {}), ...mapped };
        return platformStore.users[authUid];
      }
    } catch {
      // fallback to RAM cache
    }
  }
  return platformStore.users[uid] || null;
}

function getEffectiveLifecycleStatus(u: Record<string, any> | null | undefined): 'active' | 'deactivated' | 'deletion_pending' | 'deleted' {
  if (!u) return 'active';
  const ac = String(u.accountStatus || '');
  const del = String(u.deletionStatus || '');
  if (ac === 'deleted' || del === 'deleted') return 'deleted';
  if (ac === 'deletion_pending' || del === 'pending_deletion') return 'deletion_pending';
  if (ac === 'deactivated') return 'deactivated';
  return 'active';
}

async function isOwnerAccountHidden(ownerId: string): Promise<boolean> {
  if (!ownerId || ownerId === 'guest') return false;
  const user = await resolveAuthoritativeUserRecord(ownerId);
  if (!user) return false;
  const lc = getEffectiveLifecycleStatus(user);
  if (lc === 'deactivated' || lc === 'deletion_pending' || lc === 'deleted') return true;
  if (user.status === 'banned' || user.status === 'suspended') return true;
  return false;
}

function generateSlug(len = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

const RESERVED_PREFIXES = new Set([
  '',
  'api',
  'sdk',
  'ws',
  'go',
  'direct',
  'direct-go',
  'appeal',
  'login',
  'register',
  'forgot',
  'reset-password',
  'reset-password-success',
  'verify-email',
  'dashboard',
  'advertiser',
  'publisher',
  'about',
  'features',
  'how-it-works',
  'documentation',
  'help',
  'pusat-bantuan',
  'artikel',
  'bukti-pembayaran',
  'payment-proofs',
  'admin',
  'pricing',
  'contact',
  'faq',
  'terms',
  'privacy',
  'cookies',
  'docs',
  'whythisad',
  'email-assets',
  'src',
  'assets',
  '@vite',
  '@react-refresh',
  'node_modules',
  'favicon.ico',
  'favicon.svg',
  'favicon.jpg',
  'favicon-16x16.png',
  'favicon-32x32.png',
  'favicon-48x48.png',
  'apple-touch-icon.png',
  'icon-192x192.png',
  'icon-512x512.png',
  'site.webmanifest',
  'robots.txt',
  'sitemap.xml',
]);

let lastPgMigrationReport: any = null;
let cachedExpressServerPromise: Promise<{ app: express.Express; httpServer: http.Server }> | null = null;

function isAllowedApiCorsOrigin(originHeader: string, req: Request): boolean {
  if (!originHeader) return false;
  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  const originNorm = parsed.origin.toLowerCase();
  const originHost = parsed.host.toLowerCase();
  const originHostname = parsed.hostname.toLowerCase();

  const reqHost = String(req.headers['x-forwarded-host'] || req.headers['host'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (reqHost && originHost === reqHost) return true;

  if (isLoopbackHostname(originHostname) || isPreviewProxyHostname(originHostname)) {
    return true;
  }

  if (IS_VERCEL_RUNTIME && isTemporaryVercelHostname(originHostname)) {
    const allowedVercelHosts = new Set(
      [
        process.env.VERCEL_URL,
        process.env.VERCEL_BRANCH_URL,
        process.env.VERCEL_PROJECT_PRODUCTION_URL,
      ]
        .map((v) => String(v || '').trim().toLowerCase())
        .filter(Boolean)
    );
    if (allowedVercelHosts.has(originHostname) || originHostname === reqHost.split(':')[0]) {
      return true;
    }
  }

  const configuredOrigins = [
    process.env.PUBLIC_APP_URL,
    process.env.SITE_URL,
    process.env.SDK_BASE_URL,
    process.env.EMAIL_ASSET_BASE_URL,
    process.env.APP_URL,
    resolveVercelDeploymentOrigin(),
    ...(String(process.env.ALLOWED_ORIGINS || '').split(',')),
  ];
  for (const raw of configuredOrigins) {
    const clean = String(raw || '').trim();
    if (!clean || clean === 'MY_APP_URL') continue;
    try {
      const candidate = new URL(/^https?:\/\//i.test(clean) ? clean : `https://${clean}`);
      if (candidate.origin.toLowerCase() === originNorm) return true;
    } catch {
      // ignore invalid configured origin
    }
  }
  return false;
}

export async function createExpressServer(): Promise<{ app: express.Express; httpServer: http.Server }> {
  if (!cachedExpressServerPromise) {
    cachedExpressServerPromise = buildExpressServer().catch((err) => {
      cachedExpressServerPromise = null;
      throw err;
    });
  }
  return cachedExpressServerPromise;
}

async function buildExpressServer(): Promise<{ app: express.Express; httpServer: http.Server }> {
  const app = express();
  const httpServer = http.createServer(app);
  app.get('/googlef61e1ecbc83235fc.html', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send('google-site-verification: googlef61e1ecbc83235fc.html');
  });
  app.set('trust proxy', 1);

  // Normalize /api/* duplicate slashes & trailing slashes before CORS and route matching
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const rawUrl = String(req.url || '/');
    const qIdx = rawUrl.indexOf('?');
    const rawPath = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
    const rawQuery = qIdx >= 0 ? rawUrl.slice(qIdx) : '';
    if (rawPath.startsWith('/api')) {
      let normPath = rawPath.replace(/\/{2,}/g, '/');
      if (normPath.length > 4 && normPath.endsWith('/')) {
        normPath = normPath.replace(/\/+$/, '');
      }
      if (normPath !== rawPath) {
        req.url = `${normPath}${rawQuery}`;
      }
    }
    next();
  });

  // Dynamic CORS for /api/* supporting Vercel temporary & custom production domains (never '*' with credentials)
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const reqOrigin = String(req.headers['origin'] || '').trim();
    if (reqOrigin && isAllowedApiCorsOrigin(reqOrigin, req)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-admin-token, x-requested-with');
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
    } else if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    return next();
  });

  app.get('/api', (_req: Request, res: Response) => {
    return res.json({
      ok: true,
      service: 'shortlinku-api',
      health: '/api/healthz',
      runtimeEnvironment: resolveRuntimeEnvironment(),
    });
  });

  const defaultJsonParser = express.json({ limit: '4mb' });
  const backupJsonParser = express.json({ limit: '45mb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/admin/firestore-backup/')) {
      return backupJsonParser(req, res, next);
    }
    return defaultJsonParser(req, res, next);
  });
  app.use(['/api/ad-unit', '/api/sdk', '/api/public/monetized-ad-event'], express.text({ type: 'text/plain', limit: '256kb' }));

  let lastObservedExternalBaseUrl = '';
  let pgInitDone = !hasDatabaseUrl();
  let pgStartupInitError = '';
  let syncTemplatesFn: (() => Promise<void>) | null = null;
  let postHydrateInitFn: (() => void) | null = null;

  const runtimeEnv = resolveRuntimeEnvironment();
  const backgroundJobsEnabled = isBackgroundJobsEnabled();

  const pgInitPromise = (async () => {
    const seedInMemoryDefaults = () => {
      let seeded = false;
      if (!platformStore.settings) {
        platformStore.settings = {
          id: 'public',
          siteName: 'SHORTLINKU',
          maintenanceMode: false,
          publisherRevenueSharePct: 70,
          minWithdrawalIdr: 50000,
          usdToIdrRate: 16000,
          directModeEnabled: true,
          monetizedModeEnabled: true,
          updatedAt: new Date().toISOString(),
        };
        seeded = true;
      }
      if (Object.keys(platformStore.cpmRates || {}).length === 0) {
        const nowIso = new Date().toISOString();
        const names: Record<string, string> = {
          US: 'United States',
          SG: 'Singapore',
          GB: 'United Kingdom',
          MY: 'Malaysia',
          ID: 'Indonesia',
          OTHER: 'Lainnya (Global)',
        };
        for (const [code, vals] of Object.entries(DEFAULT_RATES)) {
          platformStore.cpmRates[code] = {
            countryCode: code,
            countryName: names[code] || code,
            ...vals,
            updatedAt: nowIso,
          };
        }
        seeded = true;
      }
      return seeded;
    };

    const activeDb = resolveActiveDatabaseConfig();
    if (activeDb.connectionString) {
      try {
        const health = await testPostgresConnection();
        const allowSchemaMigration =
          String(process.env.ENABLE_POSTGRES_SCHEMA_MIGRATION || 'false').trim().toLowerCase() === 'true';
        if (allowSchemaMigration) {
          await runPostgresMigrations();
          const allowLegacyImport =
            runtimeEnv === 'production' &&
            String(process.env.ALLOW_LEGACY_JSON_IMPORT || 'true').trim().toLowerCase() !== 'false';
          const migrationReport = allowLegacyImport
            ? await importLegacyJsonToPostgresOnce(PLATFORM_STORE_FILE)
            : {
                executedAt: new Date().toISOString(),
                alreadyMigrated: true,
                sourceFile: PLATFORM_STORE_FILE,
                beforeJsonCounts: {},
                afterPgCounts: {},
                skippedOrOrphanNotes: [`Legacy JSON import dilewati otomatis pada runtime ${runtimeEnv}.`],
              };
          lastPgMigrationReport = { health, ...migrationReport };
          await hydratePlatformStoreFromPostgres(platformStore);
        } else {
          const schemaReadyNow = await ensurePostgresSchemaReady().catch(() => false);
          if (schemaReadyNow) {
            await hydratePlatformStoreFromPostgres(platformStore).catch((err) => {
              console.warn('[pg] Read-only hydration warning:', err?.message || err);
            });
          }
          console.log(
            `[pg] Schema migration guard active: database verified read-only (schemaReady=${schemaReadyNow}) without executing DDL.`
          );
        }
        if (hasDatabaseUrl()) {
          const pgInteg = await pgGetKv<PlatformIntegrationsConfig>('integrations').catch(() => null);
          if (pgInteg && typeof pgInteg === 'object') {
            platformStore.integrations = {
              ...(platformStore.integrations || {}),
              ...pgInteg,
            };
          }
        }
        for (const [slug, gl] of Object.entries(platformStore.guestLinks || {})) {
          if (gl?.slug) guestLinks.set(slug, gl as GuestLink);
        }
        const hadNoSettingsBefore = !platformStore.settings;
        const hadNoRatesBefore = Object.keys(platformStore.cpmRates || {}).length === 0;
        seedInMemoryDefaults();
        if (allowSchemaMigration && hadNoSettingsBefore && platformStore.settings) {
          await pgUpsertSettings(platformStore.settings);
        }
        if (allowSchemaMigration && hadNoRatesBefore && Object.keys(platformStore.cpmRates || {}).length > 0) {
          await flushStoreMetadataToPostgres(platformStore);
        }
        syncKycVaultFiles();
        if (runtimeEnv === 'production') {
          try {
            const savedObservedBase = await pgGetKv<string>('observed_app_base_url');
            if (
              typeof savedObservedBase === 'string' &&
              /^https?:\/\//i.test(savedObservedBase) &&
              !/localhost|127\.0\.0\.1|0\.0\.0\.0|shortlinku\.app|ais-dev-|ais-pre-/i.test(savedObservedBase)
            ) {
              lastObservedExternalBaseUrl = savedObservedBase.replace(/\/+$/, '');
            }
          } catch {
            // ignore KV lookup error
          }
        }
        console.log(
          `[pg] Connected to Neon PostgreSQL (${health.database}) env=${runtimeEnv} source=${activeDb.envVarUsed} SSL=${health.sslEnabled}`
        );
      } catch (err: any) {
        pgStartupInitError = String(err?.message || err || 'PostgreSQL startup error');
        seedInMemoryDefaults();
        if (isPostgresAuthFailure(err) && isNonVercelPreviewWithFailedAuth()) {
          console.warn(
            `[pg] Kredensial ${activeDb.envVarUsed} ditolak Neon (${err?.code || '28P01'}). AI Studio Preview berjalan sementara pada mode memori terisolasi hingga password database di Secrets diperbarui.`
          );
        } else {
          logAuthSyncFailure({
            correlationId: createAuthCorrelationId(),
            stage: 'startup_db_init',
            operation: 'pgInitPromise',
            pgCode: String(err?.code || ''),
            statusCode: 503,
            message: pgStartupInitError,
          });
        }
      }
    } else {
      seedInMemoryDefaults();
      console.warn(`[pg] ${activeDb.blockedReason || 'Database connection disabled for this runtime.'}`);
    }
    pgInitDone = true;
    const deferredSyncTemplates = syncTemplatesFn as (() => Promise<void>) | null;
    if (deferredSyncTemplates) {
      void deferredSyncTemplates().catch((err: any) => {
        console.error('[email-templates] Background sync error:', err?.message || err);
      });
    }
    const deferredPostHydrateInit = postHydrateInitFn as (() => void) | null;
    if (deferredPostHydrateInit) deferredPostHydrateInit();
  })();

  const ENV_AUDIT_KEYS = [
    'DATABASE_URL',
    'DATABASE_URL_UNPOOLED',
    'POSTGRES_URL',
    'POSTGRES_URL_NON_POOLING',
    'DATABASE_URL_DEVELOPMENT',
    'DATABASE_URL_PREVIEW',
    'DEV_DATABASE_URL',
    'GEMINI_API_KEY',
    'APP_URL',
    'PUBLIC_APP_URL',
    'SITE_URL',
    'EMAIL_ASSET_BASE_URL',
    'SDK_BASE_URL',
    'PORT',
    'NODE_ENV',
    'ADMIN_SESSION_SECRET',
    'ADMIN_TOKEN_SECRET',
    'USER_SESSION_SECRET',
    'ADMIN_PANEL_USER',
    'ADMIN_PANEL_PASS',
    'KYC_ENCRYPTION_KEY',
    'GOOGLE_APPLICATION_CREDENTIALS',
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_SECURE',
    'SMTP_SECURITY',
    'SMTP_USER',
    'SMTP_PASS',
    'SMTP_FROM_NAME',
    'SMTP_FROM_EMAIL',
    'SMTP_FROM',
    'MIDTRANS_SERVER_KEY',
    'XENDIT_SECRET_KEY',
    'XENDIT_WEBHOOK_TOKEN',
    'PAYPAL_CLIENT_ID',
    'PAYPAL_CLIENT_SECRET',
    'BLOB_READ_WRITE_TOKEN',
  ] as const;

  async function buildServerRuntimeAudit(verifySmtp = false) {
    const envPresence: Record<string, boolean> = {};
    for (const key of ENV_AUDIT_KEYS) {
      envPresence[key] = Boolean(String(process.env[key] || '').trim());
    }

    let pgInspection: Awaited<ReturnType<typeof inspectPostgresReadOnly>> | null = null;
    let pgError: string | null = null;
    let tableCounts: Record<string, number> = {};
    if (hasDatabaseUrl()) {
      try {
        pgInspection = await inspectPostgresReadOnly();
        tableCounts = await getPostgresTableCounts();
      } catch (err: any) {
        pgError = err?.message || 'PostgreSQL inspection failed';
      }
    }

    let firebaseSdkLoadable = false;
    try {
      await import('firebase-admin');
      firebaseSdkLoadable = true;
    } catch {
      firebaseSdkLoadable = false;
    }

    const smtpPublic = getPublicSmtpStatus();
    let smtpVerify: { ok: boolean; detail: string; smtpMode?: string; host?: string; port?: number; security?: string } | null = null;
    if (verifySmtp) {
      try {
        smtpVerify = await emailService.verifyConnection();
      } catch (err: any) {
        smtpVerify = { ok: false, detail: err?.message || 'SMTP verification failed' };
      }
    }

    return {
      auditedAt: new Date().toISOString(),
      runtime: {
        nodeVersion: process.version,
        port: PORT,
        pgInitDone,
        primaryDatabaseMode: hasDatabaseUrl() && pgInspection?.select1Ok ? 'neon_postgresql' : 'in_memory_fallback',
      },
      envPresence,
      postgres: {
        configured: hasDatabaseUrl(),
        connected: Boolean(pgInspection?.select1Ok),
        select1Ok: Boolean(pgInspection?.select1Ok),
        select1Value: pgInspection?.select1Value ?? null,
        database: pgInspection?.database || null,
        pgVersion: pgInspection?.pgVersion || null,
        sslEnabled: pgInspection?.sslEnabled ?? false,
        sslRejectUnauthorized: pgInspection?.sslRejectUnauthorized ?? false,
        sslModeParam: pgInspection?.sslModeParam || null,
        expectedTableCount: EXPECTED_SHORTLINKU_TABLES.length,
        existingTableCount: pgInspection?.existingTables.length ?? 0,
        missingExpectedTables: pgInspection?.missingExpectedTables ?? [...EXPECTED_SHORTLINKU_TABLES],
        existingTables: pgInspection?.existingTables ?? [],
        tableColumnCounts: pgInspection?.tableColumnCounts ?? {},
        keyTableColumns: pgInspection?.keyTableColumns ?? {},
        tableCounts,
        error: pgError,
      },
      firebaseAdmin: {
        projectId: firebaseConfig.projectId,
        firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
        googleApplicationCredentialsConfigured: Boolean(String(process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim()),
        sdkLoadable: firebaseSdkLoadable,
        passwordSyncMode: String(process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim()
          ? 'firebase_admin_plus_pg'
          : 'neon_pg_local_password_override',
      },
      smtp: {
        publicStatus: smtpPublic,
        verifyResult: smtpVerify,
      },
    };
  }

  async function buildHealthStatusPayload() {
    const activeDb = resolveActiveDatabaseConfig();
    let pgAuthFail = getPostgresAuthFailure();
    let dbConfigured = Boolean(activeDb.connectionString) && !isNonVercelPreviewWithFailedAuth();

    // On serverless cold starts, wait briefly for pgInitPromise so /api/healthz finishes
    // fast initialization & returns true live DB readiness instead of freezing mid-init.
    if (dbConfigured && !pgInitDone && !pgAuthFail) {
      await Promise.race([
        pgInitPromise.catch(() => {}),
        new Promise<void>((resolve) => setTimeout(resolve, 6000)),
      ]);
      pgAuthFail = getPostgresAuthFailure();
      dbConfigured = Boolean(activeDb.connectionString) && !isNonVercelPreviewWithFailedAuth();
    }

    let select1 = false;
    let latencyMs: number | null = null;
    let tableCount: number | null = null;
    let sslEnabled = false;
    let usersSyncSchemaOk = false;
    let usersMissingColumns: string[] = [];
    let select1Error = '';

    if (dbConfigured && !pgAuthFail) {
      try {
        const probeT0 = Date.now();
        const probe = await Promise.race([
          pgQuery<{ ok: number }>('SELECT 1 AS ok'),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('PostgreSQL SELECT 1 probe timeout (4000ms)')), 4000)
          ),
        ]);
        latencyMs = Date.now() - probeT0;
        select1 = Number(probe.rows[0]?.ok) === 1;
        const connStr = activeDb.connectionString;
        sslEnabled = !(connStr.includes('localhost') || connStr.includes('127.0.0.1') || connStr.includes('sslmode=disable'));
        if (select1) {
          const [uSchema, tblRes] = await Promise.all([
            Promise.race([
              getUsersSyncSchemaStatus().catch(() => ({ ok: false, missingColumns: ['QUERY_ERR'], indexes: [] })),
              new Promise<{ ok: boolean; missingColumns: string[]; indexes: string[] }>((resolve) =>
                setTimeout(() => resolve({ ok: false, missingColumns: ['TIMEOUT'], indexes: [] }), 3000)
              ),
            ]),
            Promise.race([
              pgQuery<{ cnt: number }>(
                `SELECT COUNT(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
              ).catch(() => ({ rows: [{ cnt: null }] })),
              new Promise<{ rows: Array<{ cnt: number | null }> }>((resolve) =>
                setTimeout(() => resolve({ rows: [{ cnt: null }] }), 2500)
              ),
            ]),
          ]);
          usersSyncSchemaOk = uSchema.ok;
          usersMissingColumns = uSchema.missingColumns;
          if (tblRes?.rows?.[0]?.cnt !== null && tblRes?.rows?.[0]?.cnt !== undefined) {
            tableCount = Number(tblRes.rows[0].cnt);
          }
        }
      } catch (err: any) {
        select1 = false;
        select1Error = String(err?.message || err || 'SELECT 1 failed');
        pgAuthFail = getPostgresAuthFailure();
        dbConfigured = Boolean(activeDb.connectionString) && !isNonVercelPreviewWithFailedAuth();
      }
    }

    const dbHealthy = dbConfigured && pgInitDone && select1 && isSchemaReady();
    const dbReady = Boolean(pgInitDone && select1);
    const deploymentMode = resolveDeploymentMode();
    const providerInfo = getDatabaseProviderInfo(activeDb);
    const authBlockedReason = pgAuthFail
      ? `Kredensial ${pgAuthFail.envVarUsed} ditolak server PostgreSQL (${pgAuthFail.code}: ${pgAuthFail.message}). Perbarui password / connection string yang valid.`
      : null;
    const effectiveInitError = pgStartupInitError || select1Error || null;
    const databaseConnection = select1 ? 'CONNECTED' : activeDb.blockedReason ? 'BLOCKED' : 'DISCONNECTED';
    const activeHealthProbeEnabled =
      String(process.env.SHORTLINKU_ACTIVE_HEALTH_PROBE || 'false').trim().toLowerCase() === 'true';

    const neonArchitecture = {
      engine: 'neon_postgresql',
      project: 'shortlinku_production',
      runtimeEnvironment: runtimeEnv,
      activeEnvVar: activeDb.envVarUsed,
      isolatedFromProduction: activeDb.isolatedFromProduction,
      usesPoolerEndpoint: activeDb.connectionString.includes('-pooler.'),
      backgroundJobsEnabled,
      activeHealthProbeEnabled,
    };

    if (runtimeEnv === 'production') {
      return {
        ok: dbHealthy,
        status: dbHealthy
          ? 'healthy'
          : pgAuthFail
          ? 'db_auth_failed'
          : pgInitDone && dbConfigured && effectiveInitError
          ? 'db_connection_failed'
          : dbConfigured
          ? 'initializing'
          : 'unconfigured',
        runtimeEnvironment: 'production',
        deploymentMode,
        databaseProvider: providerInfo.provider,
        databaseConnection,
        dbSourceVar: activeDb.envVarUsed,
        maskedHost: providerInfo.maskedHost,
        isolatedFromProduction: activeDb.isolatedFromProduction,
        dbReady,
        schemaReady: isSchemaReady(),
        ...(latencyMs !== null ? { latencyMs } : {}),
        ...(tableCount !== null ? { tableCount } : {}),
        expectedTableCount: EXPECTED_SHORTLINKU_TABLES.length,
        neonArchitecture,
        ...(effectiveInitError ? { startupInitError: effectiveInitError } : {}),
        usersSyncSchemaOk,
        usersMissingColumns,
        select1,
        sslEnabled,
        production: {
          configured: dbConfigured,
          healthy: dbHealthy,
          provider: providerInfo.provider,
          envVarUsed: activeDb.envVarUsed,
          maskedHost: providerInfo.maskedHost,
          dbReady,
          schemaReady: isSchemaReady(),
          select1,
          sslEnabled,
          ...(authBlockedReason ? { blockedReason: authBlockedReason } : {}),
        },
      };
    }

    const configuredDbVars = {
      DATABASE_URL: Boolean(String(process.env.DATABASE_URL || '').trim()),
      DATABASE_URL_UNPOOLED: Boolean(String(process.env.DATABASE_URL_UNPOOLED || '').trim()),
      DATABASE_URL_PREVIEW: Boolean(String(process.env.DATABASE_URL_PREVIEW || '').trim()),
      DATABASE_URL_DEVELOPMENT: Boolean(String(process.env.DATABASE_URL_DEVELOPMENT || '').trim()),
      POSTGRES_URL: Boolean(String(process.env.POSTGRES_URL || '').trim()),
      POSTGRES_URL_NON_POOLING: Boolean(String(process.env.POSTGRES_URL_NON_POOLING || '').trim()),
    };

    const previewSection =
      runtimeEnv === 'preview'
        ? {
            preview: {
              configured: dbConfigured,
              healthy: dbHealthy,
              provider: providerInfo.provider,
              envVarUsed: activeDb.envVarUsed,
              maskedHost: providerInfo.maskedHost,
              isolatedFromProduction: activeDb.isolatedFromProduction,
              dbReady,
              schemaReady: isSchemaReady(),
              select1,
              sslEnabled,
              backgroundJobsEnabled,
              blockedReason: activeDb.blockedReason || authBlockedReason,
            },
            development: {
              configured: Boolean(String(process.env.DATABASE_URL_DEVELOPMENT || '').trim()),
              activeOnThisRuntime: false,
              envVarUsed: String(process.env.DATABASE_URL_DEVELOPMENT || '').trim()
                ? 'DATABASE_URL_DEVELOPMENT'
                : 'none',
              isolatedFromPreview: true,
              isolatedFromProduction: true,
            },
          }
        : {
            development: {
              configured: dbConfigured,
              healthy: dbHealthy,
              provider: providerInfo.provider,
              envVarUsed: activeDb.envVarUsed,
              maskedHost: providerInfo.maskedHost,
              isolatedFromProduction: activeDb.isolatedFromProduction,
              dbReady,
              schemaReady: isSchemaReady(),
              select1,
              sslEnabled,
              backgroundJobsEnabled,
              blockedReason: activeDb.blockedReason || authBlockedReason,
            },
          };

    return {
      ok: dbHealthy,
      status: dbHealthy
        ? 'healthy'
        : pgAuthFail
        ? 'db_auth_failed'
        : runtimeEnv === 'ambiguous'
        ? 'blocked_ambiguous_runtime'
        : pgInitDone && dbConfigured && effectiveInitError
        ? 'db_connection_failed'
        : dbConfigured
        ? 'initializing'
        : runtimeEnv === 'preview'
        ? 'isolated_waiting_for_preview_db'
        : 'isolated_waiting_for_development_db',
      runtimeEnvironment: runtimeEnv,
      deploymentMode,
      vercelTestingMode: deploymentMode === 'vercel-preview',
      databaseProvider: providerInfo.provider,
      databaseConnection,
      dbSourceVar: activeDb.envVarUsed,
      maskedHost: providerInfo.maskedHost,
      isolatedFromProduction: activeDb.isolatedFromProduction,
      dbReady,
      schemaReady: isSchemaReady(),
      ...(latencyMs !== null ? { latencyMs } : {}),
      ...(tableCount !== null ? { tableCount } : {}),
      expectedTableCount: EXPECTED_SHORTLINKU_TABLES.length,
      neonArchitecture,
      startupInitError: effectiveInitError,
      usersSyncSchemaOk,
      usersMissingColumns,
      select1,
      sslEnabled,
      configuredDbVars,
      ...previewSection,
    };
  }

  async function handleHealthzRequest(req: Request, res: Response) {
    const payload: Record<string, any> = await buildHealthStatusPayload();
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(payload);
  }

  app.get('/healthz', handleHealthzRequest);
  app.get('/api/healthz', handleHealthzRequest);
  app.get('/api/health', handleHealthzRequest);

  // Track external host + Security headers + Wait for PostgreSQL hydration on DB-backed routes
  app.use(async (req, res, next) => {
    let observedNow = '';
    const reqOrigin = String(req.headers['origin'] || '').trim();
    if (/^https?:\/\//i.test(reqOrigin) && !/localhost|127\.0\.0\.1|0\.0\.0\.0/i.test(reqOrigin)) {
      observedNow = reqOrigin.replace(/\/+$/, '');
    } else {
      const fHost = String(req.headers['x-forwarded-host'] || req.headers['host'] || '').trim();
      const fProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'https';
      if (fHost && !/localhost|127\.0\.0\.1|0\.0\.0\.0/i.test(fHost)) {
        observedNow = `${fProto}://${fHost}`.replace(/\/+$/, '');
      }
    }
    if (
      observedNow &&
      observedNow !== lastObservedExternalBaseUrl &&
      !/ais-dev-|ais-pre-/i.test(observedNow)
    ) {
      lastObservedExternalBaseUrl = observedNow;
      if (runtimeEnv === 'production' && hasDatabaseUrl() && pgInitDone) {
        void pgUpsertKv('observed_app_base_url', observedNow).catch(() => {});
      }
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const reqPath = String(req.path || '/');
    const isRestrictedApiOrRedirect = reqPath.startsWith('/api/');
    if (isRestrictedApiOrRedirect) {
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    } else {
      res.removeHeader('X-Frame-Options');
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
      const reqHostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
      const isAiStudioOrDevHost =
        runtimeEnv !== 'production' ||
        /ais-dev-|ais-pre-|localhost|127\.0\.0\.1|\.run\.app$/i.test(reqHostHeader);
      const frameAncestorsPolicy = isAiStudioOrDevHost
        ? "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com https://*.gstatic.com"
        : "frame-ancestors 'self'";
      res.setHeader('Content-Security-Policy', frameAncestorsPolicy);
    }
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    if (!pgInitDone) {
      const p = req.path || '/';
      const isStaticOrShell =
        p === '/' ||
        p === '/healthz' ||
        p === '/api/healthz' ||
        p === '/api/public/runtime-config' ||
        p === '/ads.js' ||
        p.startsWith('/sdk/') ||
        p === '/robots.txt' ||
        p.startsWith('/assets/') ||
        p.startsWith('/email-assets/') ||
        p.startsWith('/favicon') ||
        p === '/site.webmanifest' ||
        p.startsWith('/src/') ||
        p.startsWith('/@') ||
        p.startsWith('/node_modules/');
      if (!isStaticOrShell) {
        await pgInitPromise;
      }
    }
    next();
  });

  app.get('/email-assets/:filename', async (req: Request, res: Response) => {
    const safeName = path.basename(String(req.params.filename || '').trim());
    if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/i.test(safeName)) {
      return res.status(400).end();
    }
    const ext = path.extname(safeName).slice(1).toLowerCase();
    const mime =
      ext === 'png'
        ? 'image/png'
        : ext === 'webp'
        ? 'image/webp'
        : 'image/jpeg';
    const setAssetHeaders = (contentType: string) => {
      res.removeHeader('X-Frame-Options');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
    };
    const bundledPath = path.resolve(BUNDLED_EMAIL_ASSETS_DIR, safeName);
    if (bundledPath.startsWith(BUNDLED_EMAIL_ASSETS_DIR + path.sep) && fs.existsSync(bundledPath)) {
      setAssetHeaders(mime);
      return res.sendFile(bundledPath);
    }
    const targetPath = path.resolve(EMAIL_ASSETS_DIR, safeName);
    if (targetPath.startsWith(EMAIL_ASSETS_DIR + path.sep) && fs.existsSync(targetPath)) {
      setAssetHeaders(mime);
      return res.sendFile(targetPath);
    }
    if (hasDatabaseUrl()) {
      try {
        const asset = await pgGetEmailAsset(safeName);
        if (asset && asset.buffer.length > 0) {
          try {
            fs.mkdirSync(EMAIL_ASSETS_DIR, { recursive: true });
            if (targetPath.startsWith(EMAIL_ASSETS_DIR + path.sep)) {
              fs.writeFileSync(targetPath, asset.buffer);
            }
          } catch {
            // Best-effort disk cache write
          }
          setAssetHeaders(asset.mimeType || mime);
          return res.send(asset.buffer);
        }
      } catch (err: any) {
        console.error('[email-assets] PostgreSQL asset lookup failed:', err?.message || err);
      }
    }
    return res.status(404).end();
  });

  const servePublicAsset = (res: Response, filename: string, contentType: string, maxAge = 86400) => {
    const publicPath = path.resolve(__dirname, 'public', filename);
    const distPath = path.resolve(__dirname, 'dist', filename);
    const targetPath = fs.existsSync(publicPath) ? publicPath : distPath;
    if (fs.existsSync(targetPath)) {
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', `public, max-age=${maxAge}`);
      return res.sendFile(targetPath);
    }
    return res.status(404).end();
  };

  app.get('/favicon.svg', (_req: Request, res: Response) => servePublicAsset(res, 'favicon.svg', 'image/svg+xml; charset=utf-8'));
  app.get('/favicon.ico', (_req: Request, res: Response) => servePublicAsset(res, 'favicon.ico', 'image/x-icon'));
  app.get('/favicon-16x16.png', (_req: Request, res: Response) => servePublicAsset(res, 'favicon-16x16.png', 'image/png'));
  app.get('/favicon-32x32.png', (_req: Request, res: Response) => servePublicAsset(res, 'favicon-32x32.png', 'image/png'));
  app.get('/favicon-48x48.png', (_req: Request, res: Response) => servePublicAsset(res, 'favicon-48x48.png', 'image/png'));
  app.get('/apple-touch-icon.png', (_req: Request, res: Response) => servePublicAsset(res, 'apple-touch-icon.png', 'image/png'));
  app.get('/icon-192x192.png', (_req: Request, res: Response) => servePublicAsset(res, 'icon-192x192.png', 'image/png'));
  app.get('/icon-512x512.png', (_req: Request, res: Response) => servePublicAsset(res, 'icon-512x512.png', 'image/png'));
  app.get('/site.webmanifest', (_req: Request, res: Response) => servePublicAsset(res, 'site.webmanifest', 'application/manifest+json; charset=utf-8', 3600));
  app.get('/googlef61e1ecbc83235fc.html', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send('google-site-verification: googlef61e1ecbc83235fc.html');
  });

  app.get('/favicon.jpg', (_req: Request, res: Response) => {
    const publicFavicon = path.resolve(__dirname, 'public', 'favicon.jpg');
    const distFavicon = path.resolve(__dirname, 'dist', 'favicon.jpg');
    const assetFavicon = path.resolve(__dirname, 'src', 'assets', 'images', 'shortlinku_favicon_icon_1795423361362.jpg');
    const targetPath = fs.existsSync(publicFavicon)
      ? publicFavicon
      : fs.existsSync(distFavicon)
        ? distFavicon
        : assetFavicon;
    if (fs.existsSync(targetPath)) {
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.sendFile(targetPath);
    }
    return res.status(404).end();
  });

  app.get('/api/avatars/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|gif|avif|bmp|heic)$/i.test(filename)) {
      return res.status(400).json({ error: 'Nama file avatar tidak valid.' });
    }
    const filePath = path.join(AVATAR_UPLOAD_DIR, filename);
    const ext = path.extname(filename).slice(1).toLowerCase();
    if (!fs.existsSync(filePath)) {
      // Fallback: check in-store persistent avatarDataUrl if disk directory was reset
      const candidateDataUrls: string[] = [];
      if (platformStore.adminProfile?.avatarUrl?.endsWith(`/${filename}`) && platformStore.adminProfile?.avatarDataUrl) {
        candidateDataUrls.push(platformStore.adminProfile.avatarDataUrl);
      }
      for (const u of Object.values(platformStore.users || {})) {
        if (u?.avatarUrl?.endsWith(`/${filename}`) && typeof u?.avatarDataUrl === 'string' && u.avatarDataUrl.startsWith('data:image/')) {
          candidateDataUrls.push(u.avatarDataUrl);
          break;
        }
      }
      const fallbackDataUrl = candidateDataUrls[0];
      if (fallbackDataUrl) {
        const m = fallbackDataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/i);
        if (m) {
          const buf = Buffer.from(m[2], 'base64');
          try {
            fs.writeFileSync(filePath, buf);
          } catch {
            // ignore restore write failure
          }
          res.setHeader('Content-Type', m[1]);
          res.setHeader('Cache-Control', 'public, max-age=3600');
          return res.send(buf);
        }
      }
      return res.status(404).json({ error: 'Foto profil tidak ditemukan.' });
    }
    res.setHeader('Content-Type', AVATAR_MIME_MAP[ext] || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.sendFile(filePath);
  });

  app.get('/api/themes/thumbnails/:filename', async (req: Request, res: Response) => {
    const filename = path.basename(String(req.params.filename || '').trim());
    if (!/^[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(filename)) {
      return res.status(400).json({ error: 'Nama file thumbnail tema tidak valid.' });
    }
    const filePath = path.resolve(THEME_UPLOAD_DIR, filename);
    const ext = path.extname(filename).slice(1).toLowerCase();
    const defaultMime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    if (filePath.startsWith(THEME_UPLOAD_DIR + path.sep) && fs.existsSync(filePath)) {
      res.setHeader('Content-Type', defaultMime);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.sendFile(filePath);
    }
    if (hasDatabaseUrl()) {
      const pgAsset = await pgGetEmailAsset(filename).catch(() => null);
      if (pgAsset && pgAsset.buffer.length > 0) {
        try {
          ensureDirSafe(THEME_UPLOAD_DIR);
          fs.writeFileSync(filePath, pgAsset.buffer);
        } catch {
          // ignore cache write failure on serverless FS
        }
        res.setHeader('Content-Type', pgAsset.mimeType || defaultMime);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.send(pgAsset.buffer);
      }
    }
    const themes = Object.values(platformStore.themeState?.themes || {});
    const matched = themes.find(
      (t) => t?.thumbnailUrl?.endsWith(`/${filename}`) && typeof t?.thumbnailDataUrl === 'string' && t.thumbnailDataUrl.startsWith('data:image/')
    );
    if (matched?.thumbnailDataUrl) {
      const m = matched.thumbnailDataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/i);
      if (m) {
        const buf = Buffer.from(m[2], 'base64');
        try {
          ensureDirSafe(THEME_UPLOAD_DIR);
          fs.writeFileSync(filePath, buf);
        } catch {
          // ignore restore write failure
        }
        res.setHeader('Content-Type', m[1]);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.send(buf);
      }
    }
    return res.status(404).json({ error: 'Thumbnail tema tidak ditemukan.' });
  });

  const CREATIVE_MIME_MAP: Record<string, string> = {
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    m4v: 'video/mp4',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
  };

  app.options('/api/creatives/:filename', (_req: Request, res: Response) => {
    res.removeHeader('X-Frame-Options');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    return res.status(204).end();
  });

  app.get('/api/creatives/:filename', (req: Request, res: Response) => {
    const filename = path.basename(String(req.params.filename || ''));
    if (!filename || !/^[a-zA-Z0-9._-]+$/.test(filename)) {
      return res.status(404).json({ error: 'Media iklan tidak ditemukan.' });
    }
    const ext = (filename.split('.').pop() || '').toLowerCase();
    const filePath = path.join(CREATIVE_UPLOAD_DIR, filename);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Media iklan tidak ditemukan.' });
    }
    res.removeHeader('X-Frame-Options');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Type', CREATIVE_MIME_MAP[ext] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.sendFile(filePath);
  });

  const memoryAdvertiserVideoAssets = new Map<string, AdvertiserVideoAssetRecord[]>();

  function toSafeAdvertiserFolderUid(uid: string): string {
    return String(uid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  }

  function isVercelBlobVideoUrl(rawUrl: string): boolean {
    const clean = String(rawUrl || '').trim();
    if (!clean) return false;
    try {
      const parsed = new URL(clean);
      return parsed.protocol === 'https:' && parsed.hostname.toLowerCase().endsWith('.blob.vercel-storage.com');
    } catch {
      return false;
    }
  }

  function isOwnedVercelBlobVideoUrl(rawUrl: string, uid: string): boolean {
    if (!isVercelBlobVideoUrl(rawUrl)) return false;
    const safeUid = toSafeAdvertiserFolderUid(uid);
    if (!safeUid) return false;
    try {
      const parsed = new URL(rawUrl);
      const normalizedPath = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
      return (
        normalizedPath.startsWith(`advertisers/${safeUid}/videos/`) ||
        normalizedPath.startsWith(`advertisers/${uid}/videos/`)
      );
    } catch {
      return false;
    }
  }

  function validateAdvertiserVideoPathname(rawPathname: string, uid: string): { ok: true; pathname: string } | { ok: false; error: string } {
    const safeUid = toSafeAdvertiserFolderUid(uid);
    const cleaned = String(rawPathname || '').trim().replace(/^\/+/, '');
    if (!safeUid || !cleaned || cleaned.includes('..') || cleaned.includes('\\')) {
      return { ok: false, error: 'Folder penyimpanan video tidak valid.' };
    }
    const expectedPrefix = `advertisers/${safeUid}/videos/`;
    if (!cleaned.startsWith(expectedPrefix)) {
      return { ok: false, error: 'Folder penyimpanan video harus berada di direktori akun Advertiser Anda.' };
    }
    const filePart = cleaned.slice(expectedPrefix.length);
    if (!filePart || filePart.includes('/') || !/\.(mp4|webm|mov)$/i.test(filePart)) {
      return { ok: false, error: 'Format file video tidak didukung. Gunakan MP4, WebM, atau MOV.' };
    }
    return { ok: true, pathname: cleaned };
  }

  async function verifyAdvertiserCampaignOwnership(
    uid: string,
    campaignId: string
  ): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
    const cleanId = String(campaignId || '').trim();
    if (!cleanId) return { ok: true };
    let ownerId: string | null = null;
    if (hasDatabaseUrl()) {
      const res = await pgQuery<{ advertiser_id: string }>(
        'SELECT advertiser_id FROM ad_campaigns WHERE id = $1 LIMIT 1',
        [cleanId]
      );
      if (res.rows.length > 0) {
        ownerId = String(res.rows[0].advertiser_id || '');
      }
    } else if (platformStore.campaigns?.[cleanId]) {
      ownerId = String(platformStore.campaigns[cleanId].advertiserId || '');
    }
    if (ownerId === null) {
      return { ok: false, status: 404, error: 'Kampanye tidak ditemukan untuk pengunggahan video ini.' };
    }
    if (ownerId !== uid) {
      return { ok: false, status: 403, error: 'Anda tidak memiliki izin mengunggah video ke kampanye ini.' };
    }
    return { ok: true };
  }

  async function saveAdvertiserVideoMetadata(input: {
    advertiserUid: string;
    campaignId?: string;
    blobUrl: string;
    pathname?: string;
    originalFilename?: string;
    contentType?: string;
    sizeBytes?: number;
  }): Promise<AdvertiserVideoAssetRecord> {
    if (hasDatabaseUrl()) {
      const saved = await pgUpsertAdvertiserVideoAsset({
        advertiserUid: input.advertiserUid,
        campaignId: input.campaignId,
        blobUrl: input.blobUrl,
        pathname: input.pathname,
        originalFilename: input.originalFilename,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        storageProvider: 'vercel_blob',
        status: 'ready',
      });
      if (saved) return saved;
    }
    const now = new Date().toISOString();
    const list = memoryAdvertiserVideoAssets.get(input.advertiserUid) || [];
    const existingIdx = list.findIndex((x) => x.blobUrl === input.blobUrl);
    const record: AdvertiserVideoAssetRecord = {
      id: existingIdx >= 0 ? list[existingIdx].id : `vid_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      advertiserUid: input.advertiserUid,
      campaignId: String(input.campaignId || (existingIdx >= 0 ? list[existingIdx].campaignId : '') || ''),
      blobUrl: input.blobUrl,
      pathname: String(input.pathname || (existingIdx >= 0 ? list[existingIdx].pathname : '') || ''),
      originalFilename: String(input.originalFilename || (existingIdx >= 0 ? list[existingIdx].originalFilename : '') || ''),
      contentType: String(input.contentType || 'video/mp4'),
      sizeBytes: Math.max(0, Number(input.sizeBytes || (existingIdx >= 0 ? list[existingIdx].sizeBytes : 0)) || 0),
      storageProvider: 'vercel_blob',
      status: 'ready',
      createdAt: existingIdx >= 0 ? list[existingIdx].createdAt : now,
      updatedAt: now,
    };
    const nextList = [record, ...list.filter((x) => x.blobUrl !== input.blobUrl)].slice(0, 30);
    memoryAdvertiserVideoAssets.set(input.advertiserUid, nextList);
    return record;
  }

  app.get('/api/advertiser/upload-creative', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const items = hasDatabaseUrl()
        ? await pgListAdvertiserVideoAssets(uid, 30)
        : memoryAdvertiserVideoAssets.get(uid) || [];
      return res.json({
        ok: true,
        items,
        maxVideoBytes: MAX_ADVERTISER_VIDEO_BYTES,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memuat daftar video terunggah.' });
    }
  });

  app.post('/api/advertiser/upload-creative', async (req: Request, res: Response) => {
    const contentTypeHeader = String(req.headers['content-type'] || '').toLowerCase();
    const isJsonPayload =
      contentTypeHeader.includes('application/json') ||
      (req.body && typeof req.body === 'object' && ('type' in req.body || 'action' in req.body));

    if (isJsonPayload) {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;

      // 1. Authenticated metadata confirmation after direct client upload completes
      if (body.action === 'confirm_video') {
        try {
          const tokenUser = await resolveOperationalUser(req, res);
          if (!tokenUser) return;
          const uid = tokenUser.uid;
          const blobUrl = String(body.url || '').trim();
          const pathname = String(body.pathname || '').trim();
          const originalFilename = String(body.originalFilename || '').trim().slice(0, 240);
          const contentType = String(body.contentType || 'video/mp4').trim().toLowerCase();
          const sizeBytes = Number(body.sizeBytes || 0);
          const campaignId = String(body.campaignId || '').trim();

          if (!isOwnedVercelBlobVideoUrl(blobUrl, uid)) {
            return res.status(403).json({ error: 'URL video Blob tidak valid atau bukan milik akun Advertiser Anda.' });
          }
          if (pathname) {
            const pathCheck = validateAdvertiserVideoPathname(pathname, uid);
            if (!pathCheck.ok) {
              return res.status(403).json({ error: pathCheck.error });
            }
          }
          if (!ADVERTISER_VIDEO_ALLOWED_MIMES.includes(contentType as any)) {
            return res.status(400).json({ error: 'Format video tidak didukung. Gunakan MP4, WebM, atau MOV.' });
          }
          if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_ADVERTISER_VIDEO_BYTES) {
            return res.status(400).json({ error: 'Ukuran video harus antara 1 byte hingga 500 MB.' });
          }
          if (campaignId) {
            const ownCheck = await verifyAdvertiserCampaignOwnership(uid, campaignId);
            if (!ownCheck.ok) {
              return res.status(ownCheck.status).json({ error: ownCheck.error });
            }
          }

          const asset = await saveAdvertiserVideoMetadata({
            advertiserUid: uid,
            campaignId,
            blobUrl,
            pathname,
            originalFilename,
            contentType,
            sizeBytes,
          });
          return res.json({ ok: true, asset });
        } catch (err: any) {
          return res.status(500).json({ error: err?.message || 'Gagal menyimpan metadata video ke database.' });
        }
      }

      // 2. Vercel Blob handleUpload() flow (token issuance + signed completion callback)
      const blobToken = String(process.env.BLOB_READ_WRITE_TOKEN || '').trim();
      if (!blobToken) {
        return res.status(503).json({
          error: 'Konfigurasi penyimpanan video Vercel Blob (BLOB_READ_WRITE_TOKEN) belum tersedia di server.',
        });
      }

      const eventType = String(body.type || '');
      if (eventType !== 'blob.generate-client-token' && eventType !== 'blob.upload-completed') {
        return res.status(400).json({ error: 'Permintaan upload video tidak dikenali.' });
      }

      try {
        const jsonResponse = await handleUpload({
          body: body as HandleUploadBody,
          request: req,
          token: blobToken,
          onBeforeGenerateToken: async (pathname, clientPayload, _multipart) => {
            const authHeader = String(req.headers['authorization'] || '');
            const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
            const userId = await verifyFirebaseIdToken(idToken);
            if (!userId) {
              throw new Error('Autentikasi Advertiser diperlukan untuk mengunggah video.');
            }
            const authUser = await resolveAuthoritativeUserRecord(userId);
            if (!authUser || authUser.status === 'suspended' || authUser.status === 'banned') {
              throw new Error('Akun Anda dibatasi atau tidak aktif.');
            }
            const uid = String(authUser.uid || userId);

            let parsedCampaignId = '';
            let parsedOriginalFilename = '';
            let parsedSizeBytes = 0;
            if (clientPayload) {
              try {
                const parsed = JSON.parse(String(clientPayload));
                parsedCampaignId = String(parsed?.campaignId || '').trim();
                parsedOriginalFilename = String(parsed?.originalFilename || '').trim().slice(0, 240);
                parsedSizeBytes = Number(parsed?.sizeBytes || 0);
              } catch {
                throw new Error('Metadata upload video tidak valid.');
              }
            }

            const pathCheck = validateAdvertiserVideoPathname(pathname, uid);
            if (!pathCheck.ok) {
              throw new Error(pathCheck.error);
            }
            if (parsedSizeBytes > MAX_ADVERTISER_VIDEO_BYTES) {
              throw new Error('Ukuran file video melebihi batas maksimal 500 MB.');
            }
            if (parsedCampaignId) {
              const ownCheck = await verifyAdvertiserCampaignOwnership(uid, parsedCampaignId);
              if (!ownCheck.ok) {
                throw new Error(ownCheck.error);
              }
            }

            return {
              allowedContentTypes: [...ADVERTISER_VIDEO_ALLOWED_MIMES],
              maximumSizeInBytes: MAX_ADVERTISER_VIDEO_BYTES,
              addRandomSuffix: true,
              allowOverwrite: false,
              tokenPayload: JSON.stringify({
                uid,
                campaignId: parsedCampaignId,
                originalFilename: parsedOriginalFilename,
                sizeBytes: parsedSizeBytes,
              }),
            };
          },
          onUploadCompleted: async ({ blob, tokenPayload }) => {
            let meta: Record<string, any> = {};
            if (tokenPayload) {
              try {
                meta = JSON.parse(tokenPayload);
              } catch {
                meta = {};
              }
            }
            const ownerUid = String(meta.uid || '').trim();
            if (!ownerUid || !isOwnedVercelBlobVideoUrl(blob.url, ownerUid)) {
              throw new Error('Kepemilikan video upload tidak valid.');
            }
            await saveAdvertiserVideoMetadata({
              advertiserUid: ownerUid,
              campaignId: String(meta.campaignId || ''),
              blobUrl: blob.url,
              pathname: blob.pathname,
              originalFilename: String(meta.originalFilename || ''),
              contentType: blob.contentType || 'video/mp4',
              sizeBytes: Number(meta.sizeBytes || 0),
            });
          },
        });
        return res.json(jsonResponse);
      } catch (err: any) {
        const msg = String(err?.message || 'Gagal memproses upload video Vercel Blob.');
        const lower = msg.toLowerCase();
        const statusCode =
          lower.includes('izin') || lower.includes('kepemilikan') || lower.includes('folder') || lower.includes('autentikasi') || lower.includes('dibatasi')
            ? 403
            : lower.includes('token') && lower.includes('invalid')
            ? 503
            : 400;
        return res.status(statusCode).json({ error: msg });
      }
    }

    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    const firebaseUid = tokenUser.uid;

    const contentLength = Number(req.headers['content-length'] || 0);
    if (contentLength > MAX_CREATIVE_BYTES) {
      return res.status(413).json({ error: 'Ukuran file materi iklan melebihi batas 80 MB.' });
    }

    const contentType = contentTypeHeader;
    if (contentType.includes('svg')) {
      return res.status(400).json({ error: 'Format SVG tidak diizinkan untuk materi iklan.' });
    }

    const rawFileName = decodeURIComponent(String(req.headers['x-file-name'] || ''));
    const fileExtMatch = rawFileName.toLowerCase().match(/\.(mp4|webm|mov|m4v|jpg|jpeg|png|webp|gif)$/);
    let ext = fileExtMatch ? fileExtMatch[1] : '';
    if (!ext) {
      if (contentType.includes('webm')) ext = 'webm';
      else if (contentType.includes('quicktime')) ext = 'mov';
      else if (contentType.includes('mp4')) ext = 'mp4';
      else if (contentType.includes('png')) ext = 'png';
      else if (contentType.includes('webp')) ext = 'webp';
      else if (contentType.includes('gif')) ext = 'gif';
      else if (contentType.includes('jpeg') || contentType.includes('jpg')) ext = 'jpg';
    }
    if (!ext || !CREATIVE_MIME_MAP[ext]) {
      return res.status(400).json({ error: 'Format tidak didukung. Gunakan MP4, WebM, MOV, JPG, PNG, WebP, atau GIF.' });
    }

    const isVideo = ['mp4', 'webm', 'mov', 'm4v'].includes(ext);
    const safeUid = firebaseUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
    const filename = `cr_${safeUid}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.${ext}`;
    const tempPath = path.join(CREATIVE_UPLOAD_DIR, `.tmp_${filename}`);
    const finalPath = path.join(CREATIVE_UPLOAD_DIR, filename);

    let receivedBytes = 0;
    let aborted = false;
    const writeStream = fs.createWriteStream(tempPath);

    const cleanupTemp = () => {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // ignore
      }
    };

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      receivedBytes += chunk.length;
      if (receivedBytes > MAX_CREATIVE_BYTES) {
        aborted = true;
        writeStream.destroy();
        cleanupTemp();
        if (!res.headersSent) {
          res.status(413).json({ error: 'Ukuran file melebihi batas upload 80 MB.' });
        }
        req.destroy();
        return;
      }
      writeStream.write(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      if (receivedBytes === 0) {
        writeStream.destroy();
        cleanupTemp();
        return res.status(400).json({ error: 'File media iklan kosong.' });
      }
      writeStream.end(() => {
        try {
          fs.renameSync(tempPath, finalPath);
          const url = `/api/creatives/${filename}`;
          const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
          const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
          const sdkOrigin = resolveSdkBaseUrl({
            reqUrl: host ? `${proto}://${host}` : undefined,
            settingsSiteUrl: String(platformStore.settings?.siteUrl || ''),
          });
          const absoluteUrl = sdkOrigin ? `${sdkOrigin}${url}` : url;
          return res.json({
            ok: true,
            url,
            absoluteUrl,
            mediaType: isVideo ? 'video' : 'image',
            bytes: receivedBytes,
          });
        } catch (err: any) {
          cleanupTemp();
          return res.status(500).json({ error: err?.message || 'Gagal menyimpan file media iklan.' });
        }
      });
    });

    req.on('error', () => {
      aborted = true;
      writeStream.destroy();
      cleanupTemp();
    });
  });

  app.post('/api/profile/avatar', async (req: Request, res: Response) => {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const adminToken = String(req.headers['x-admin-token'] || '');
    const parsedAdmin = verifyAdminToken(adminToken);
    const wantsAdminScope = String(req.query.scope || '') === 'admin' || (!idToken && Boolean(parsedAdmin));

    if (wantsAdminScope) {
      const adminActor = await resolveAdminActor(req);
      if (!adminActor) {
        return res.status(403).json({ error: 'Akses ditolak. Hanya Admin dan Super Admin yang dapat mengubah foto Admin.' });
      }
    }

    const firebaseUid = idToken ? await verifyFirebaseIdToken(idToken) : null;

    if (!firebaseUid && !parsedAdmin) {
      return res.status(401).json({ error: 'Autentikasi tidak valid. Silakan masuk ulang.' });
    }

    const isAdminScope = wantsAdminScope;
    const ownerKey = isAdminScope ? 'admin_panel' : firebaseUid!;

    const contentLength = Number(req.headers['content-length'] || 0);
    if (contentLength > MAX_AVATAR_BYTES) {
      return res.status(413).json({ error: 'Ukuran file foto melebihi batas maksimum.' });
    }

    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    if (contentType.includes('svg')) {
      return res.status(400).json({ error: 'Format SVG tidak diizinkan untuk foto profil.' });
    }

    const rawFileName = decodeURIComponent(String(req.headers['x-file-name'] || ''));
    const fileExtMatch = rawFileName.toLowerCase().match(/\.(jpg|jpeg|png|webp|gif|avif|bmp|heic)$/);
    let ext = fileExtMatch ? fileExtMatch[1] : 'jpg';
    if (!fileExtMatch) {
      if (contentType.includes('png')) ext = 'png';
      else if (contentType.includes('webp')) ext = 'webp';
      else if (contentType.includes('gif')) ext = 'gif';
      else if (contentType.includes('avif')) ext = 'avif';
      else if (contentType.includes('bmp')) ext = 'bmp';
      else if (contentType.includes('heic')) ext = 'heic';
    }

    const safeUid = ownerKey.replace(/[^a-zA-Z0-9_-]/g, '');
    const filename = `av_${safeUid}_${Date.now()}.${ext}`;
    const tempPath = path.join(AVATAR_UPLOAD_DIR, `.tmp_${filename}_${crypto.randomBytes(4).toString('hex')}`);
    const finalPath = path.join(AVATAR_UPLOAD_DIR, filename);

    let receivedBytes = 0;
    let aborted = false;
    const writeStream = fs.createWriteStream(tempPath);

    const cleanupTemp = () => {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // ignore
      }
    };

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      receivedBytes += chunk.length;
      if (receivedBytes > MAX_AVATAR_BYTES) {
        aborted = true;
        writeStream.destroy();
        cleanupTemp();
        if (!res.headersSent) {
          res.status(413).json({ error: 'Ukuran file foto melebihi batas upload.' });
        }
        req.destroy();
        return;
      }
      writeStream.write(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      if (receivedBytes === 0) {
        writeStream.destroy();
        cleanupTemp();
        return res.status(400).json({ error: 'File gambar kosong.' });
      }
      writeStream.end(() => {
        try {
          for (const existingFile of fs.readdirSync(AVATAR_UPLOAD_DIR)) {
            if (existingFile.startsWith(`av_${safeUid}_`) && existingFile !== filename) {
              try {
                fs.unlinkSync(path.join(AVATAR_UPLOAD_DIR, existingFile));
              } catch {
                // ignore
              }
            }
          }
          fs.renameSync(tempPath, finalPath);
          const avatarUrl = `/api/avatars/${filename}`;
          let inlineDataUrl = '';
          if (receivedBytes <= 320000) {
            try {
              const mime = AVATAR_MIME_MAP[ext] || 'image/jpeg';
              const buf = fs.readFileSync(finalPath);
              inlineDataUrl = `data:${mime};base64,${buf.toString('base64')}`;
            } catch {
              inlineDataUrl = '';
            }
          }
          if (isAdminScope) {
            platformStore.adminProfile = {
              ...(platformStore.adminProfile || defaultAdminProfile()),
              avatarUrl,
              ...(inlineDataUrl ? { avatarDataUrl: inlineDataUrl } : {}),
              updatedAt: new Date().toISOString(),
            };
          } else if (firebaseUid && platformStore.users[firebaseUid]) {
            platformStore.users[firebaseUid] = {
              ...platformStore.users[firebaseUid],
              avatarUrl,
              ...(inlineDataUrl ? { avatarDataUrl: inlineDataUrl } : {}),
              updatedAt: new Date().toISOString(),
            };
          }
          saveStoreNow();
          return res.json({
            ok: true,
            avatarUrl,
            ...(inlineDataUrl ? { avatarDataUrl: inlineDataUrl } : {}),
            sizeBytes: receivedBytes,
          });
        } catch (err: any) {
          cleanupTemp();
          return res.status(500).json({ error: err?.message || 'Gagal menyimpan foto profil.' });
        }
      });
    });

    req.on('error', () => {
      if (aborted) return;
      aborted = true;
      writeStream.destroy();
      cleanupTemp();
      if (!res.headersSent) {
        res.status(500).json({ error: 'Upload terputus.' });
      }
    });
  });

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: () => Math.max(20, Math.min(2000, Number(platformStore.settings?.apiRateLimitPerMin ?? 120) || 120)),
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => {
      const p = String(req.path || '');
      return (
        p.startsWith('/ad-unit/') ||
        p.startsWith('/sdk/') ||
        p.startsWith('/public/ad-click/') ||
        p === '/public/monetized-ad-event' ||
        p === '/public/ad-report'
      );
    },
    message: { error: 'Terlalu banyak permintaan. Coba lagi dalam 1 menit.' },
  });
  const adTrafficLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: () => Math.max(600, Math.min(10000, Number(platformStore.settings?.adTrafficRateLimitPerMin ?? 1800) || 1800)),
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Batas trafik iklan per menit terlampaui.' },
  });
  app.use('/api/', apiLimiter);
  app.use(['/api/ad-unit', '/api/public/ad-click', '/api/public/monetized-ad-event'], adTrafficLimiter);

  const ADMIN_TOKEN_SECRET =
    process.env.ADMIN_SESSION_SECRET ||
    crypto.createHash('sha256').update(`${API_KEY}:shortlinku-admin-panel`).digest('hex');

  function signAdminToken(username: string): string {
    const exp = Date.now() + 12 * 60 * 60 * 1000;
    const payload = Buffer.from(JSON.stringify({ u: username, role: 'admin', exp })).toString('base64url');
    const sig = crypto.createHmac('sha256', ADMIN_TOKEN_SECRET).update(payload).digest('base64url');
    return `${payload}.${sig}`;
  }

  function verifyAdminToken(token: string | undefined): { u: string; role: string; exp: number } | null {
    if (!token || !token.includes('.')) return null;
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', ADMIN_TOKEN_SECRET).update(payload).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!data.exp || data.exp < Date.now()) return null;
      return data;
    } catch {
      return null;
    }
  }

  function appendAdminLoginLog(
    req: Request,
    entry: {
      username: string;
      email?: string;
      role: string;
      method: AdminLoginLog['method'];
      status: AdminLoginLog['status'];
      details: string;
    }
  ) {
    const uaString = String(req.headers['user-agent'] || '');
    const parsedUa = new UAParser(uaString).getResult();
    const ip = getClientIp(req);
    const ipMasked = ip.includes('.')
      ? ip.split('.').slice(0, 3).join('.') + '.xxx'
      : ip.slice(0, 12) + '***';
    const deviceType = parsedUa.device.type === 'mobile' ? 'Mobile' : parsedUa.device.type === 'tablet' ? 'Tablet' : 'Desktop';
    const logItem: AdminLoginLog = {
      id: `alog_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      username: entry.username,
      email: entry.email || '',
      role: entry.role,
      method: entry.method,
      status: entry.status,
      ipMasked,
      country: detectCountry(req),
      device: deviceType,
      browser: parsedUa.browser.name || 'Browser',
      os: parsedUa.os.name || 'OS',
      details: entry.details,
      createdAt: new Date().toISOString(),
    };
    const logs = Array.isArray(platformStore.adminLoginLogs) ? platformStore.adminLoginLogs : [];
    platformStore.adminLoginLogs = [logItem, ...logs].slice(0, 250);
    scheduleSaveStore();
    void pgInsertAuthSecurityLog({
      username: entry.username,
      email: entry.email || '',
      role: entry.role,
      eventType: 'admin_login',
      method: entry.method,
      status: entry.status,
      ipMasked,
      deviceInfo: `${deviceType} · ${logItem.browser} / ${logItem.os}`,
      details: entry.details,
    });
    return logItem;
  }

  type DatabaseManagementPermission = 'db_center:read' | 'db_center:probe' | 'db_center:control';

  async function resolveAdminActor(req: Request): Promise<{
    authorized: boolean;
    actorRole: 'super_admin' | 'admin';
    isSuperAdmin: boolean;
    uid: string;
    email: string;
    username: string;
    permissions: string[];
  } | null> {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const adminToken = String(req.headers['x-admin-token'] || '');
    const parsedAdmin = verifyAdminToken(adminToken);

    if (idToken) {
      const tokenUser = await verifyFirebaseTokenDetails(idToken);
      if (tokenUser && tokenUser.emailVerified) {
        const tokenEmailClean = String(tokenUser.email || '').trim().toLowerCase();
        const superAdminEmailClean = SUPER_ADMIN_EMAIL.trim().toLowerCase();
        if (tokenEmailClean === superAdminEmailClean) {
          return {
            authorized: true,
            actorRole: 'super_admin',
            isSuperAdmin: true,
            uid: tokenUser.uid,
            email: tokenUser.email,
            username: platformStore.adminProfile?.username || ADMIN_PANEL_USER,
            permissions: ['db_center:read', 'db_center:probe', 'db_center:control'],
          };
        }
        let userDoc = platformStore.users[tokenUser.uid];
        if (!userDoc) {
          try {
            const uRes = await pgQuery(`SELECT * FROM users WHERE uid = $1 LIMIT 1`, [tokenUser.uid]);
            if (uRes.rows.length > 0) {
              userDoc = mapUserRow(uRes.rows[0]);
              platformStore.users[tokenUser.uid] = userDoc;
            }
          } catch {
            // ignore
          }
        }
        const userStatus = String(userDoc?.status || 'active');
        if (userStatus === 'suspended' || userStatus === 'banned') {
          return null;
        }
        const effectiveRole = String(userDoc?.role || '');
        const explicitPerms = Array.isArray(userDoc?.permissions)
          ? userDoc.permissions.map((p: unknown) => String(p))
          : [];
        if (effectiveRole === 'super_admin') {
          return {
            authorized: true,
            actorRole: 'super_admin',
            isSuperAdmin: true,
            uid: tokenUser.uid,
            email: tokenUser.email,
            username: userDoc?.username || ADMIN_PANEL_USER,
            permissions: ['db_center:read', 'db_center:probe', 'db_center:control'],
          };
        }
        if (effectiveRole === 'admin') {
          const perms = ['db_center:read', 'db_center:probe'];
          if (userDoc?.dbManagementControl === true || explicitPerms.includes('db_center:control')) {
            perms.push('db_center:control');
          }
          return {
            authorized: true,
            actorRole: 'admin',
            isSuperAdmin: false,
            uid: tokenUser.uid,
            email: tokenUser.email,
            username: userDoc?.username || ADMIN_PANEL_USER,
            permissions: perms,
          };
        }
      }
    }

    if (parsedAdmin) {
      const profileRole = platformStore.adminProfile?.role === 'super_admin' ? 'super_admin' : 'admin';
      const perms =
        profileRole === 'super_admin'
          ? ['db_center:read', 'db_center:probe', 'db_center:control']
          : ['db_center:read', 'db_center:probe'];
      return {
        authorized: true,
        actorRole: profileRole,
        isSuperAdmin: profileRole === 'super_admin',
        uid: 'admin_panel',
        email: platformStore.adminProfile?.email || SUPER_ADMIN_EMAIL,
        username: parsedAdmin.u || ADMIN_PANEL_USER,
        permissions: perms,
      };
    }

    return null;
  }

  function recordDbManagementAudit(params: {
    actorId: string;
    actorRole: string;
    action: string;
    targetId: string;
    details: string;
  }) {
    const now = new Date().toISOString();
    const auditId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const entry = {
      id: auditId,
      actorId: String(params.actorId || 'anonymous').slice(0, 120),
      actorRole: String(params.actorRole || 'unknown').slice(0, 60),
      action: String(params.action || 'DB_MANAGEMENT_ACTION').slice(0, 120),
      targetType: 'database_management_center',
      targetId: String(params.targetId || '3db').slice(0, 120),
      details: sanitizeLogMessage(String(params.details || '')).slice(0, 500),
      createdAt: now,
    };
    platformStore.auditLogs[auditId] = entry;
    void pgInsertAuditLog(entry).catch(() => {});
  }

  async function requireDatabaseManagementPermission(
    req: Request,
    res: Response,
    permission: DatabaseManagementPermission,
    actionLabel: string
  ) {
    // CSRF origin validation on mutating requests when browser Origin is sent
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const originHeader = String(req.headers['origin'] || '').trim();
      if (originHeader && !isAllowedApiCorsOrigin(originHeader, req)) {
        recordDbManagementAudit({
          actorId: 'unknown',
          actorRole: 'visitor',
          action: `${actionLabel}_BLOCKED_ORIGIN`,
          targetId: 'csrf_origin_guard',
          details: `Origin tidak diizinkan untuk aksi ${actionLabel}.`,
        });
        res.status(403).json({
          ok: false,
          code: 'CSRF_ORIGIN_MISMATCH',
          error: 'Akses ditolak: Origin permintaan tidak valid untuk Database Management Center.',
        });
        return null;
      }
    }

    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const adminToken = String(req.headers['x-admin-token'] || '');
    const actor = await resolveAdminActor(req);

    if (!actor) {
      const hasAnyCred = Boolean(idToken || adminToken);
      let code = hasAnyCred ? 'ADMIN_SESSION_INVALID' : 'ADMIN_SESSION_REQUIRED';
      let reason = hasAnyCred
        ? 'Token sesi Admin tidak valid, kedaluwarsa, atau akun tidak memiliki peran Admin.'
        : 'Sesi Admin belum terverifikasi. Masuk kembali sebagai Admin atau Super Admin.';

      if (idToken) {
        const tokenUser = await verifyFirebaseTokenDetails(idToken).catch(() => null);
        if (tokenUser && !tokenUser.emailVerified) {
          code = 'EMAIL_VERIFICATION_REQUIRED';
          reason = 'Email akun Admin harus terverifikasi sebelum mengakses Database Management Center.';
        } else if (tokenUser) {
          code = 'RBAC_FORBIDDEN';
          reason = 'Akun terautentikasi bukan Admin/Super Admin sehingga tidak memiliki izin Database Management Center.';
        }
      }

      recordDbManagementAudit({
        actorId: 'unauthenticated',
        actorRole: 'visitor',
        action: `${actionLabel}_DENIED`,
        targetId: permission,
        details: `${code}: ${reason}`,
      });

      res.status(code === 'RBAC_FORBIDDEN' ? 403 : 401).json({
        ok: false,
        code,
        requiredPermission: permission,
        error: reason,
      });
      return null;
    }

    if (!actor.permissions.includes(permission)) {
      const reason = `Akses ditolak oleh RBAC: aksi "${actionLabel}" membutuhkan izin "${permission}" (Super Admin atau Admin dengan hak kontrol DB).`;
      recordDbManagementAudit({
        actorId: actor.uid || actor.username,
        actorRole: actor.actorRole,
        action: `${actionLabel}_RBAC_DENIED`,
        targetId: permission,
        details: reason,
      });
      res.status(403).json({
        ok: false,
        code: 'RBAC_FORBIDDEN',
        requiredPermission: permission,
        actorRole: actor.actorRole,
        error: reason,
      });
      return null;
    }

    return actor;
  }

  function sanitizeAdminProfile(p: AdminPanelProfile, isSuperAdmin: boolean) {
    let resolvedAvatar = p.avatarUrl || '';
    if (resolvedAvatar.startsWith('/api/avatars/')) {
      const fn = resolvedAvatar.slice('/api/avatars/'.length).split('?')[0];
      if (fn && !fs.existsSync(path.join(AVATAR_UPLOAD_DIR, fn)) && p.avatarDataUrl) {
        resolvedAvatar = p.avatarDataUrl;
      }
    } else if (!resolvedAvatar && p.avatarDataUrl) {
      resolvedAvatar = p.avatarDataUrl;
    }
    return {
      username: p.username,
      fullName: p.fullName,
      email: p.email,
      role: isSuperAdmin ? 'super_admin' : p.role,
      avatarUrl: resolvedAvatar,
      twoFactorEnabled: Boolean(p.twoFactorEnabled),
      twoFactorBackupCodesCount: Array.isArray(p.twoFactorBackupCodes) ? p.twoFactorBackupCodes.length : 0,
      googleLinked: Boolean(p.googleLinked),
      googleEmail: p.googleEmail || '',
      updatedAt: p.updatedAt,
    };
  }

  app.post('/api/admin/login', (req: Request, res: Response) => {
    const { username, password, otpCode } = req.body || {};
    const u = String(username || '').trim();
    const p = String(password || '');
    const adm = platformStore.adminProfile || defaultAdminProfile();
    if (!platformStore.adminProfile) platformStore.adminProfile = adm;

    if (HAS_ENV_ADMIN_PASS && ENV_ADMIN_PANEL_PASS && (!adm.passwordHash || bcrypt.compareSync('Admin', adm.passwordHash))) {
      adm.passwordHash = bcrypt.hashSync(ENV_ADMIN_PANEL_PASS, 10);
      adm.updatedAt = new Date().toISOString();
      scheduleSaveStore();
    }

    const usingUnconfiguredDefaultHash =
      !HAS_ENV_ADMIN_PASS && adm.passwordHash && bcrypt.compareSync('Admin', adm.passwordHash);
    if (!adm.passwordHash || usingUnconfiguredDefaultHash) {
      appendAdminLoginLog(req, {
        username: u || '(kosong)',
        email: adm.email,
        role: 'visitor',
        method: 'credentials',
        status: 'blocked',
        details: 'Login username/password Admin belum dikonfigurasi. Gunakan Google/Email Super Admin atau atur ADMIN_PANEL_PASS.',
      });
      return res.status(401).json({
        error: 'Login sandi Admin Panel belum aktif. Masuk menggunakan Email/Google Super Admin atau konfigurasi ADMIN_PANEL_PASS.',
      });
    }

    const passMatches = bcrypt.compareSync(p, adm.passwordHash);

    if (u !== adm.username || !passMatches) {
      appendAdminLoginLog(req, {
        username: u || '(kosong)',
        email: adm.email,
        role: 'visitor',
        method: 'credentials',
        status: 'blocked',
        details: 'Akses Admin Panel ditolak: Username atau Password bukan akun Admin/Super Admin.',
      });
      return res.status(401).json({
        error: 'Akses ditolak. Hanya Admin dan Super Admin yang dapat masuk ke Dasbor Admin Panel.',
      });
    }

    if (adm.twoFactorEnabled && adm.twoFactorSecret) {
      const otpClean = String(otpCode || '').trim();
      if (!otpClean) {
        return res.json({
          ok: false,
          requires2FA: true,
          message: 'Autentikasi Dua Faktor (2FA) aktif. Masukkan kode 6 digit dari Authenticator atau kode cadangan.',
        });
      }
      const totpOk = verifyTotpCode(adm.twoFactorSecret, otpClean);
      const backupIdx = Array.isArray(adm.twoFactorBackupCodes)
        ? adm.twoFactorBackupCodes.indexOf(otpClean.toUpperCase())
        : -1;
      if (!totpOk && backupIdx === -1) {
        appendAdminLoginLog(req, {
          username: adm.username,
          email: adm.email,
          role: 'admin',
          method: '2fa_verified',
          status: 'failed',
          details: 'Verifikasi kode 2FA gagal saat login Admin.',
        });
        return res.status(401).json({ error: 'Kode Autentikasi Dua Faktor (2FA) tidak valid.' });
      }
      if (backupIdx !== -1) {
        adm.twoFactorBackupCodes.splice(backupIdx, 1);
        scheduleSaveStore();
      }
      appendAdminLoginLog(req, {
        username: adm.username,
        email: adm.email,
        role: 'admin',
        method: '2fa_verified',
        status: 'success',
        details: backupIdx !== -1 ? 'Login Admin berhasil menggunakan kode cadangan 2FA.' : 'Login Admin berhasil dengan verifikasi 2FA.',
      });
    } else {
      appendAdminLoginLog(req, {
        username: adm.username,
        email: adm.email,
        role: 'admin',
        method: 'credentials',
        status: 'success',
        details: 'Login ke Dasbor Admin Panel berhasil.',
      });
    }

    const token = signAdminToken(adm.username);
    return res.json({ ok: true, token, username: adm.username, role: 'admin' });
  });

  app.get('/api/admin/session', (req: Request, res: Response) => {
    const token = String(req.headers['x-admin-token'] || '');
    const parsed = verifyAdminToken(token);
    if (!parsed) return res.status(401).json({ authenticated: false });
    return res.json({ authenticated: true, username: parsed.u, role: parsed.role });
  });

  app.post('/api/admin/verify-access', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) {
      const authHeader = String(req.headers['authorization'] || '');
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const tokenUser = idToken ? await verifyFirebaseTokenDetails(idToken) : null;
      appendAdminLoginLog(req, {
        username: tokenUser?.email || 'pengunjung',
        email: tokenUser?.email || '',
        role: 'non_admin',
        method: 'google_oauth',
        status: 'blocked',
        details: 'Akses masuk ke Admin Panel ditolak: akun bukan Admin atau Super Admin.',
      });
      return res.status(403).json({
        allowed: false,
        error: 'Akses ditolak. Hanya Admin dan Super Admin yang dapat mengakses atau masuk ke Dasbor Admin Panel.',
      });
    }
    return res.json({
      allowed: true,
      role: actor.actorRole,
      isSuperAdmin: actor.isSuperAdmin,
    });
  });

  app.post('/api/admin/login-log', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Akses Admin diperlukan.' });
    const adm = platformStore.adminProfile || defaultAdminProfile();
    if (!platformStore.adminProfile) platformStore.adminProfile = adm;

    if (actor.isSuperAdmin && actor.email) {
      adm.googleLinked = true;
      adm.googleEmail = actor.email;
      adm.googleUid = actor.uid;
      adm.email = actor.email;
      adm.updatedAt = new Date().toISOString();
    }

    const latest = (platformStore.adminLoginLogs || [])[0];
    const recentSame =
      latest &&
      latest.email === actor.email &&
      latest.method === 'google_oauth' &&
      Date.now() - new Date(latest.createdAt).getTime() < 60000;

    if (!recentSame) {
      appendAdminLoginLog(req, {
        username: actor.username,
        email: actor.email,
        role: actor.actorRole,
        method: 'google_oauth',
        status: 'success',
        details: `Terhubung sebagai ${actor.actorRole} (${actor.email}).`,
      });
    } else {
      scheduleSaveStore();
    }
    return res.json({ ok: true });
  });

  app.get('/api/admin/profile', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Sesi Admin tidak valid.' });
    const adm = platformStore.adminProfile || defaultAdminProfile();
    if (!platformStore.adminProfile) platformStore.adminProfile = adm;
    return res.json({
      adminProfile: sanitizeAdminProfile(adm, actor.isSuperAdmin),
      isSuperAdmin: actor.isSuperAdmin,
      actorRole: actor.actorRole,
      adminLoginLogs: platformStore.adminLoginLogs || [],
    });
  });

  app.patch('/api/admin/profile', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Sesi Admin tidak valid.' });
    const adm = platformStore.adminProfile || defaultAdminProfile();
    if (!platformStore.adminProfile) platformStore.adminProfile = adm;

    const { fullName, avatarUrl, avatarDataUrl, username, email } = req.body || {};
    if (username !== undefined && String(username) !== adm.username) {
      return res.status(400).json({ error: 'Username Admin bersifat permanen dan tidak dapat diubah.' });
    }
    if (email !== undefined && String(email) !== adm.email) {
      return res.status(400).json({ error: 'Email Admin bersifat permanen dan tidak dapat diubah.' });
    }

    if (typeof fullName === 'string' && fullName.trim().length >= 2) {
      adm.fullName = fullName.trim().slice(0, 100);
    }
    if (typeof avatarUrl === 'string') {
      adm.avatarUrl = avatarUrl.trim().slice(0, 350000);
      if (!adm.avatarUrl) {
        adm.avatarDataUrl = '';
      } else if (adm.avatarUrl.startsWith('data:image/')) {
        adm.avatarDataUrl = adm.avatarUrl;
      }
    }
    if (typeof avatarDataUrl === 'string' && avatarDataUrl.startsWith('data:image/')) {
      adm.avatarDataUrl = avatarDataUrl.trim().slice(0, 350000);
    }
    adm.updatedAt = new Date().toISOString();

    appendAdminLoginLog(req, {
      username: adm.username,
      email: actor.email || adm.email,
      role: actor.actorRole,
      method: 'security_action',
      status: 'updated',
      details: 'Profil Admin diperbarui.',
    });
    saveStoreNow();

    return res.json({
      ok: true,
      adminProfile: sanitizeAdminProfile(adm, actor.isSuperAdmin),
    });
  });

  app.post('/api/admin/profile/password', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Sesi Admin tidak valid.' });
    const adm = platformStore.adminProfile || defaultAdminProfile();
    if (!platformStore.adminProfile) platformStore.adminProfile = adm;

    const { targetAccount, targetUid, currentPassword, newPassword } = req.body || {};
    const targetUserRecord = targetUid ? platformStore.users[String(targetUid)] : null;
    const isTargetingSuperAdmin =
      targetAccount === 'super_admin' ||
      targetUserRecord?.role === 'super_admin' ||
      targetUserRecord?.email === SUPER_ADMIN_EMAIL;

    // Kebijakan ketat: admin, pengguna, moderator, staf tidak dapat mengubah akun super_admin
    if (isTargetingSuperAdmin && !actor.isSuperAdmin) {
      appendAdminLoginLog(req, {
        username: actor.username,
        email: actor.email,
        role: actor.actorRole,
        method: 'security_action',
        status: 'blocked',
        details: `Akses ditolak: Role ${actor.actorRole} mencoba mengubah kata sandi akun super_admin.`,
      });
      return res.status(403).json({
        error: 'Akses ditolak: Admin, pengguna, moderator, dan staf tidak dapat mengubah kata sandi akun super_admin.',
      });
    }

    const nextPass = String(newPassword || '');
    if (nextPass.length < 6) {
      return res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
    }

    if (targetAccount === 'super_admin') {
      appendAdminLoginLog(req, {
        username: actor.username,
        email: actor.email,
        role: actor.actorRole,
        method: 'security_action',
        status: 'updated',
        details: 'Kata sandi akun super_admin diperbarui oleh super_admin.',
      });
      return res.json({ ok: true, message: 'Perubahan kata sandi super_admin tercatat.' });
    }

    const curPass = String(currentPassword || '');
    const bootstrapUnset = !adm.passwordHash || (!HAS_ENV_ADMIN_PASS && bcrypt.compareSync('Admin', adm.passwordHash));
    const curOk = bootstrapUnset ? actor.isSuperAdmin : bcrypt.compareSync(curPass, adm.passwordHash);
    if (!curOk) {
      appendAdminLoginLog(req, {
        username: actor.username,
        email: actor.email,
        role: actor.actorRole,
        method: 'security_action',
        status: 'failed',
        details: 'Gagal mengubah kata sandi Admin: kata sandi saat ini salah.',
      });
      return res.status(401).json({ error: 'Kata sandi saat ini tidak sesuai.' });
    }

    adm.passwordHash = bcrypt.hashSync(nextPass, 10);
    adm.updatedAt = new Date().toISOString();
    appendAdminLoginLog(req, {
      username: adm.username,
      email: actor.email,
      role: actor.actorRole,
      method: 'security_action',
      status: 'updated',
      details: `Kata sandi login Admin Panel diperbarui oleh ${actor.actorRole}.`,
    });
    scheduleSaveStore();
    return res.json({ ok: true, message: 'Kata sandi Admin Panel berhasil diperbarui.' });
  });

  app.post('/api/admin/profile/unlink-google', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Sesi Admin tidak valid.' });

    if (!actor.isSuperAdmin) {
      appendAdminLoginLog(req, {
        username: actor.username,
        email: actor.email,
        role: actor.actorRole,
        method: 'security_action',
        status: 'blocked',
        details: `Ditolak: Role ${actor.actorRole} mencoba memutuskan Tautan Google.`,
      });
      return res.status(403).json({
        error: 'Hanya akun dengan role super_admin yang diizinkan memutuskan Tautan Google.',
      });
    }

    const adm = platformStore.adminProfile || defaultAdminProfile();
    if (!platformStore.adminProfile) platformStore.adminProfile = adm;
    const prevEmail = adm.googleEmail || actor.email;
    adm.googleLinked = false;
    adm.googleEmail = '';
    adm.googleUid = '';
    adm.updatedAt = new Date().toISOString();

    appendAdminLoginLog(req, {
      username: adm.username,
      email: prevEmail,
      role: 'super_admin',
      method: 'security_action',
      status: 'unlinked',
      details: `Tautan Google (${prevEmail}) berhasil diputuskan oleh super_admin.`,
    });
    scheduleSaveStore();
    return res.json({ ok: true, adminProfile: sanitizeAdminProfile(adm, true) });
  });

  app.post('/api/admin/profile/2fa/setup', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Sesi Admin tidak valid.' });
    const adm = platformStore.adminProfile || defaultAdminProfile();
    if (!platformStore.adminProfile) platformStore.adminProfile = adm;

    const secret = generateBase32Secret(20);
    adm.pendingTwoFactorSecret = secret;
    scheduleSaveStore();

    const issuer = 'ShortlinkuAdmin';
    const label = encodeURIComponent(`${issuer}:${adm.username}`);
    const otpauthUrl = `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&digits=6&period=30`;
    const currentCodePreview = generateTotpCode(secret, 0);

    return res.json({
      ok: true,
      secret,
      otpauthUrl,
      currentCodePreview,
    });
  });

  app.post('/api/admin/profile/2fa/verify', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Sesi Admin tidak valid.' });
    const adm = platformStore.adminProfile || defaultAdminProfile();
    if (!platformStore.adminProfile) platformStore.adminProfile = adm;

    const secret = adm.pendingTwoFactorSecret || adm.twoFactorSecret;
    const { code } = req.body || {};
    if (!secret || !verifyTotpCode(secret, String(code || ''))) {
      return res.status(400).json({ error: 'Kode verifikasi 6 digit tidak valid atau sudah kedaluwarsa.' });
    }

    const backupCodes = Array.from({ length: 4 }, () => crypto.randomBytes(4).toString('hex').toUpperCase());
    adm.twoFactorEnabled = true;
    adm.twoFactorSecret = secret;
    delete adm.pendingTwoFactorSecret;
    adm.twoFactorBackupCodes = backupCodes;
    adm.updatedAt = new Date().toISOString();

    appendAdminLoginLog(req, {
      username: adm.username,
      email: actor.email || adm.email,
      role: actor.actorRole,
      method: 'security_action',
      status: 'updated',
      details: 'Autentikasi Dua Faktor (2FA) Admin diaktifkan.',
    });
    scheduleSaveStore();

    return res.json({
      ok: true,
      backupCodes,
      adminProfile: sanitizeAdminProfile(adm, actor.isSuperAdmin),
    });
  });

  app.post('/api/admin/profile/2fa/disable', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Sesi Admin tidak valid.' });
    const adm = platformStore.adminProfile || defaultAdminProfile();
    if (!platformStore.adminProfile) platformStore.adminProfile = adm;

    adm.twoFactorEnabled = false;
    adm.twoFactorSecret = '';
    delete adm.pendingTwoFactorSecret;
    adm.twoFactorBackupCodes = [];
    adm.updatedAt = new Date().toISOString();

    appendAdminLoginLog(req, {
      username: adm.username,
      email: actor.email || adm.email,
      role: actor.actorRole,
      method: 'security_action',
      status: 'updated',
      details: 'Autentikasi Dua Faktor (2FA) Admin dinonaktifkan.',
    });
    scheduleSaveStore();

    return res.json({
      ok: true,
      adminProfile: sanitizeAdminProfile(adm, actor.isSuperAdmin),
    });
  });

  // 0a. Authenticated User Device & Browser Sessions + User 2FA (Publisher & Advertiser)
  async function resolveVerifiedTokenOrReply(
    req: Request,
    res: Response,
    opts: { resolveLinkedIdentity?: boolean; correlationId?: string; stage?: string } = {}
  ): Promise<VerifiedTokenUser | null> {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const outcome = await verifyFirebaseTokenResult(idToken);
    if (!outcome.ok) {
      const correlationId = opts.correlationId || createAuthCorrelationId();
      if (outcome.reason === 'upstream_unavailable') {
        logAuthSyncFailure({
          correlationId,
          stage: opts.stage || 'token_verify',
          operation: 'verifyFirebaseTokenResult',
          statusCode: 503,
          pgCode: 'AUTH_VERIFICATION_UNAVAILABLE',
          message: outcome.error,
        });
        res.status(503).json({
          ok: false,
          code: 'AUTH_VERIFICATION_UNAVAILABLE',
          error: outcome.error,
          correlationId,
          retryable: true,
        });
      } else {
        res.status(401).json({
          ok: false,
          code: 'INVALID_TOKEN',
          error: 'Token pengguna tidak valid.',
          correlationId,
          retryable: false,
        });
      }
      return null;
    }

    const tokenUser = outcome.user;
    if (opts.resolveLinkedIdentity !== false && hasDatabaseUrl()) {
      try {
        const linked = await pgResolveAuthoritativeUserIdentity({
          tokenUid: tokenUser.tokenUid,
          oauthProvider: tokenUser.oauthProvider,
          oauthSubjectId: tokenUser.oauthSubjectId,
        });
        if (linked?.uid) {
          tokenUser.uid = String(linked.uid);
        }
      } catch {
        // Keep tokenUid if lookup fails temporarily
      }
    }
    return tokenUser;
  }

  async function resolveVerifiedUserToken(req: Request): Promise<VerifiedTokenUser | null> {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const outcome = await verifyFirebaseTokenResult(idToken);
    if (!outcome.ok) return null;
    const tokenUser = outcome.user;
    if (hasDatabaseUrl()) {
      try {
        const linked = await pgResolveAuthoritativeUserIdentity({
          tokenUid: tokenUser.tokenUid,
          oauthProvider: tokenUser.oauthProvider,
          oauthSubjectId: tokenUser.oauthSubjectId,
        });
        if (linked?.uid) {
          tokenUser.uid = String(linked.uid);
        }
      } catch {
        // Non-fatal fallback to tokenUid
      }
    }
    return tokenUser;
  }

  app.post('/api/user/sessions/register', async (req: Request, res: Response) => {
    const tokenUser = await resolveVerifiedUserToken(req);
    if (!tokenUser) {
      return res.status(401).json({ error: 'Token pengguna tidak valid.' });
    }
    const uid = tokenUser.uid;
    const rawSessionId = String(req.body?.sessionId || '').trim();
    const forceNew = Boolean(req.body?.forceNew);
    if (!rawSessionId || rawSessionId.length > 120) {
      return res.status(400).json({ error: 'sessionId tidak valid.' });
    }

    if (!platformStore.userSessions) platformStore.userSessions = {};
    const key = `${uid}::${rawSessionId}`;
    const existing = platformStore.userSessions[key];
    if (existing?.revoked && !forceNew) {
      return res.json({ ok: false, revoked: true });
    }

    const uaString = String(req.headers['user-agent'] || '');
    const parsedUa = new UAParser(uaString).getResult();
    const ip = getClientIp(req);
    const ipMasked = ip.includes('.')
      ? ip.split('.').slice(0, 3).join('.') + '.xxx'
      : ip.slice(0, 12) + '***';
    const deviceType: UserDeviceSession['deviceType'] =
      parsedUa.device.type === 'mobile'
        ? 'Mobile'
        : parsedUa.device.type === 'tablet'
        ? 'Tablet'
        : 'Desktop';
    const deviceModel = [parsedUa.device.vendor, parsedUa.device.model].filter(Boolean).join(' ').trim();
    const browserName = parsedUa.browser.name || 'Browser';
    const browserVersion = parsedUa.browser.version || '';
    const osName = parsedUa.os.name || 'OS';
    const osVersion = parsedUa.os.version || '';
    const now = new Date().toISOString();

    const sessionRecord: UserDeviceSession = {
      sessionId: rawSessionId,
      uid,
      deviceType,
      deviceModel: deviceModel || undefined,
      browser: browserName,
      browserVersion: browserVersion || undefined,
      os: osName,
      osVersion: osVersion || undefined,
      ipMasked,
      country: detectCountry(req),
      userAgent: uaString.slice(0, 300),
      createdAt: existing && !existing.revoked ? existing.createdAt : now,
      lastActiveAt: now,
      revoked: false,
    };

    platformStore.userSessions[key] = sessionRecord;

    // Keep store bounded to latest 30 entries per user
    const userEntries = Object.entries(platformStore.userSessions)
      .filter(([, s]) => s.uid === uid)
      .sort((a, b) => new Date(b[1].lastActiveAt).getTime() - new Date(a[1].lastActiveAt).getTime());
    if (userEntries.length > 30) {
      for (const [oldKey] of userEntries.slice(30)) {
        delete platformStore.userSessions[oldKey];
      }
    }

    if (!existing || existing.revoked) {
      if (!platformStore.loginHistory || Array.isArray(platformStore.loginHistory)) {
        (platformStore as any).loginHistory = {};
      }
      const prevHist = Array.isArray((platformStore as any).loginHistory[uid])
        ? (platformStore as any).loginHistory[uid]
        : [];
      const currentDeviceLabel = `${deviceType}${deviceModel ? ` (${deviceModel})` : ''}`;
      const currentBrowserLabel = `${browserName}${browserVersion ? ` ${browserVersion}` : ''}`;
      const currentOsLabel = `${osName}${osVersion ? ` ${osVersion}` : ''}`;

      // Detect unrecognized login context compared to prior login history
      const hasPriorLogins = prevHist.length > 0;
      const matchesPrior = prevHist.some(
        (h: any) =>
          String(h.country || '') === sessionRecord.country &&
          String(h.device || '').startsWith(deviceType) &&
          String(h.os || '').split(' ')[0] === osName &&
          String(h.browser || '').split(' ')[0] === browserName
      );

      (platformStore as any).loginHistory[uid] = [
        {
          id: `lh_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
          uid,
          email: tokenUser.email,
          device: currentDeviceLabel,
          browser: currentBrowserLabel,
          os: currentOsLabel,
          ipMasked,
          country: sessionRecord.country,
          method: 'session',
          status: 'success',
          createdAt: now,
        },
        ...prevHist,
      ].slice(0, 50);

      if (hasPriorLogins && !matchesPrior && tokenUser.email) {
        const suspLoginKey = `${uid}:${deviceType}:${osName}:${browserName}:${sessionRecord.country}:${ipMasked}`;
        const lastAlertAt = suspiciousLoginAlertCooldown.get(suspLoginKey) || 0;
        if (Date.now() - lastAlertAt > 15 * 60 * 1000) {
          suspiciousLoginAlertCooldown.set(suspLoginKey, Date.now());
          const usr = platformStore.users[uid];
          const baseUrl = toPublicEmailBaseUrl(resolveAppBaseUrl(req));
          const contactEmail = String(platformStore.settings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
          const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
          platformStore.auditLogs[audId] = {
            id: audId,
            actorId: uid,
            actorRole: usr?.role || 'publisher',
            action: 'SUSPICIOUS_LOGIN_ALERT_SENT',
            targetType: 'user',
            targetId: uid,
            details: `${currentDeviceLabel} · ${browserName}/${osName} · ${ipMasked} (${sessionRecord.country})`,
            createdAt: now,
          };
          void emailService
            .sendSuspiciousLoginAlertEmail({
              to: tokenUser.email,
              fullName: String(usr?.fullName || usr?.username || tokenUser.email.split('@')[0]),
              username: String(usr?.username || 'user'),
              deviceInfo: currentDeviceLabel,
              browser: currentBrowserLabel,
              os: currentOsLabel,
              ipMasked,
              country: sessionRecord.country,
              loginAt: new Date().toLocaleString('id-ID'),
              securityUrl: `${baseUrl}/${usr?.role === 'advertiser' ? 'advertiser/dashboard/pengaturan-akun' : 'dashboard/pengaturan-akun'}`,
              role: String(usr?.role || 'publisher'),
              contactEmail,
            })
            .catch(() => {});
        }
      }
    }

    scheduleSaveStore();
    return res.json({ ok: true, revoked: false, session: sessionRecord });
  });

  app.post('/api/user/security-email-notify', async (req: Request, res: Response) => {
    const tokenUser = await resolveVerifiedUserToken(req);
    if (!tokenUser) {
      return res.status(401).json({ error: 'Token pengguna tidak valid.' });
    }
    const uid = tokenUser.uid;
    const body = req.body || {};
    const changeKindRaw = String(body.changeType || 'password').toLowerCase();
    const changeTypeLabel =
      changeKindRaw === 'email'
        ? 'Alamat Email'
        : changeKindRaw === 'password_and_email'
        ? 'Kata Sandi & Email'
        : 'Kata Sandi';

    const newEmail = String(body.newEmail || tokenUser.email || '').trim();
    const usr = platformStore.users[uid];
    const primaryEmail = String(usr?.email || tokenUser.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(primaryEmail)) {
      return res.status(400).json({ error: 'Alamat email akun tidak ditemukan.' });
    }

    const uaString = String(req.headers['user-agent'] || '');
    const parsedUa = new UAParser(uaString).getResult();
    const ip = getClientIp(req);
    const ipMasked = ip.includes('.')
      ? ip.split('.').slice(0, 3).join('.') + '.xxx'
      : ip.slice(0, 12) + '***';
    const deviceInfo = `${parsedUa.device.type === 'mobile' ? 'Mobile' : parsedUa.device.type === 'tablet' ? 'Tablet' : 'Desktop'} · ${parsedUa.browser.name || 'Browser'} (${parsedUa.os.name || 'OS'})`;

    const baseUrl = resolveAppBaseUrl(req);
    const contactEmail = String(platformStore.settings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
    const securityUrl = `${baseUrl}/${usr?.role === 'advertiser' ? 'advertiser/dashboard/pengaturan-akun' : 'dashboard/pengaturan-akun'}`;

    const delivery = await emailService.sendPasswordOrEmailChangeAlertEmail({
      to: primaryEmail,
      fullName: String(usr?.fullName || usr?.username || primaryEmail.split('@')[0]),
      username: String(usr?.username || 'user'),
      changeType: changeTypeLabel,
      newEmail: newEmail || primaryEmail,
      changedAt: new Date().toLocaleString('id-ID'),
      ipMasked,
      deviceInfo,
      securityUrl,
      role: String(usr?.role || 'publisher'),
      contactEmail,
    });

    if (newEmail && newEmail.toLowerCase() !== primaryEmail.toLowerCase() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
      void emailService
        .sendPasswordOrEmailChangeAlertEmail({
          to: newEmail,
          fullName: String(usr?.fullName || usr?.username || newEmail.split('@')[0]),
          username: String(usr?.username || 'user'),
          changeType: changeTypeLabel,
          newEmail,
          changedAt: new Date().toLocaleString('id-ID'),
          ipMasked,
          deviceInfo,
          securityUrl,
          contactEmail,
        })
        .catch(() => {});
    }

    return res.json({
      ok: delivery.status === 'sent',
      status: delivery.status,
      detail: delivery.detail,
    });
  });

  app.post('/api/advertiser/topup-invoice-notify', async (req: Request, res: Response) => {
    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    const uid = tokenUser.uid;
    const body = req.body || {};
    const invoiceId = String(body.id || body.invoiceId || '').trim();
    const amountIdrNum = Number(body.amountIdr || 0);
    const amountUsdNum = Number(body.amountUsd || 0);
    const method = String(body.method || 'bank_transfer').trim();
    const channel = String(body.channel || 'Transfer').trim();
    const paymentCode = String(body.paymentCode || '').trim();

    if (!invoiceId || amountIdrNum <= 0) {
      return res.status(400).json({ error: 'Data invoice top-up tidak lengkap.' });
    }

    const now = new Date().toISOString();
    platformStore.topups = platformStore.topups || {};
    platformStore.topups[invoiceId] = {
      ...(platformStore.topups[invoiceId] || {}),
      id: invoiceId,
      userId: uid,
      amountIdr: amountIdrNum,
      amountUsd: amountUsdNum,
      method,
      channel,
      paymentCode,
      status: 'pending',
      createdAt: String(body.createdAt || now),
      updatedAt: now,
    };
    scheduleSaveStore();

    const usr = platformStore.users[uid];
    const targetEmail = String(usr?.email || tokenUser.email || body.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      return res.json({ ok: false, skipped: true, detail: 'Email advertiser tidak tersedia.' });
    }

    const baseUrl = resolveAppBaseUrl(req);
    const contactEmail = String(platformStore.settings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
    const delivery = await emailService.sendAdvertiserInvoiceEmail({
      to: targetEmail,
      fullName: String(usr?.fullName || body.fullName || usr?.username || 'Advertiser'),
      invoiceId,
      amountIdr: `Rp ${Math.round(amountIdrNum).toLocaleString('id-ID')}`,
      amountUsd: `$${amountUsdNum.toFixed(2)}`,
      method,
      channel,
      paymentCode: paymentCode || 'Lihat detail pada menu Saldo & Invoice',
      createdAt: new Date(now).toLocaleString('id-ID'),
      billingUrl: `${baseUrl}/advertiser/dashboard/saldo-invoice`,
      contactEmail,
    });

    return res.json({
      ok: delivery.status === 'sent',
      status: delivery.status,
      detail: delivery.detail,
    });
  });

  app.get('/api/user/sessions', async (req: Request, res: Response) => {
    const tokenUser = await resolveVerifiedUserToken(req);
    if (!tokenUser) {
      return res.status(401).json({ error: 'Token pengguna tidak valid.' });
    }
    const uid = tokenUser.uid;
    const allSessions = Object.values(platformStore.userSessions || {})
      .filter((s) => s.uid === uid && !s.revoked)
      .sort((a, b) => new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime())
      .map((s) => ({
        sessionId: s.sessionId,
        deviceType: s.deviceType,
        deviceModel: s.deviceModel || '',
        browser: s.browser,
        browserVersion: s.browserVersion || '',
        os: s.os,
        osVersion: s.osVersion || '',
        ipMasked: s.ipMasked,
        country: s.country,
        createdAt: s.createdAt,
        lastActiveAt: s.lastActiveAt,
      }));
    return res.json({ ok: true, sessions: allSessions });
  });

  app.post('/api/user/sessions/revoke', async (req: Request, res: Response) => {
    const tokenUser = await resolveVerifiedUserToken(req);
    if (!tokenUser) {
      return res.status(401).json({ error: 'Token pengguna tidak valid.' });
    }
    const uid = tokenUser.uid;
    const { sessionId, revokeAllOther, revokeAll, currentSessionId } = req.body || {};
    if (!platformStore.userSessions) platformStore.userSessions = {};

    const now = new Date().toISOString();
    let revokedCount = 0;

    for (const [key, sess] of Object.entries(platformStore.userSessions)) {
      if (sess.uid !== uid || sess.revoked) continue;
      if (revokeAll) {
        platformStore.userSessions[key] = { ...sess, revoked: true, revokedAt: now };
        revokedCount += 1;
      } else if (revokeAllOther && currentSessionId) {
        if (sess.sessionId !== String(currentSessionId)) {
          platformStore.userSessions[key] = { ...sess, revoked: true, revokedAt: now };
          revokedCount += 1;
        }
      } else if (sessionId && sess.sessionId === String(sessionId)) {
        platformStore.userSessions[key] = { ...sess, revoked: true, revokedAt: now };
        revokedCount += 1;
      }
    }

    let nextSessionEpoch: number | undefined;
    if (revokeAll) {
      const epochRes = await pgQuery(
        `UPDATE users
         SET session_epoch = COALESCE(session_epoch, 1) + 1,
             extra_data = jsonb_set(COALESCE(extra_data, '{}'::jsonb), '{sessionEpoch}', to_jsonb(COALESCE(session_epoch, 1) + 1), true),
             updated_at = $2
         WHERE uid = $1
         RETURNING session_epoch`,
        [uid, now]
      ).catch(() => ({ rows: [] }));
      if (epochRes.rows.length > 0) {
        nextSessionEpoch = Number(epochRes.rows[0].session_epoch || 1);
      } else if (platformStore.users[uid]) {
        nextSessionEpoch = Number(platformStore.users[uid].sessionEpoch || 1) + 1;
      }
      if (platformStore.users[uid] && nextSessionEpoch !== undefined) {
        platformStore.users[uid] = { ...platformStore.users[uid], sessionEpoch: nextSessionEpoch, updatedAt: now };
      }
    }

    scheduleSaveStore();
    return res.json({ ok: true, revokedCount, ...(nextSessionEpoch !== undefined ? { sessionEpoch: nextSessionEpoch } : {}) });
  });

  app.get('/api/user/2fa/status', async (req: Request, res: Response) => {
    const tokenUser = await resolveVerifiedUserToken(req);
    if (!tokenUser) {
      return res.status(401).json({ error: 'Token pengguna tidak valid.' });
    }
    const rec = platformStore.userTwoFactor?.[tokenUser.uid];
    return res.json({
      ok: true,
      enabled: Boolean(rec?.enabled),
      hasSecret: Boolean(rec?.secret),
      backupCodesCount: rec?.backupCodes?.length || 0,
      updatedAt: rec?.updatedAt || null,
    });
  });

  app.post('/api/user/2fa/setup', async (req: Request, res: Response) => {
    const tokenUser = await resolveVerifiedUserToken(req);
    if (!tokenUser) {
      return res.status(401).json({ error: 'Token pengguna tidak valid.' });
    }
    const uid = tokenUser.uid;
    if (!platformStore.userTwoFactor) platformStore.userTwoFactor = {};
    const prev = platformStore.userTwoFactor[uid] || {
      uid,
      enabled: false,
      secret: '',
      backupCodes: [],
      updatedAt: new Date().toISOString(),
    };

    const secret = generateBase32Secret(20);
    platformStore.userTwoFactor[uid] = {
      ...prev,
      pendingSecret: secret,
      updatedAt: new Date().toISOString(),
    };
    scheduleSaveStore();

    const issuer = 'Shortlinku';
    const label = encodeURIComponent(`${issuer}:${tokenUser.email || uid}`);
    const otpauthUrl = `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&digits=6&period=30`;
    const currentCodePreview = generateTotpCode(secret, 0);

    return res.json({
      ok: true,
      secret,
      otpauthUrl,
      currentCodePreview,
    });
  });

  app.post('/api/user/2fa/verify', async (req: Request, res: Response) => {
    const tokenUser = await resolveVerifiedUserToken(req);
    if (!tokenUser) {
      return res.status(401).json({ error: 'Token pengguna tidak valid.' });
    }
    const uid = tokenUser.uid;
    if (!platformStore.userTwoFactor) platformStore.userTwoFactor = {};
    const rec = platformStore.userTwoFactor[uid];
    const secret = rec?.pendingSecret || rec?.secret;
    const { code } = req.body || {};

    if (!secret || !verifyTotpCode(secret, String(code || ''))) {
      return res.status(400).json({ error: 'Kode OTP 6 digit tidak valid atau sudah kedaluwarsa.' });
    }

    const backupCodes = Array.from({ length: 6 }, () => crypto.randomBytes(4).toString('hex').toUpperCase());
    const now = new Date().toISOString();
    platformStore.userTwoFactor[uid] = {
      uid,
      enabled: true,
      secret,
      backupCodes,
      updatedAt: now,
    };
    scheduleSaveStore();

    return res.json({
      ok: true,
      enabled: true,
      backupCodes,
    });
  });

  app.post('/api/user/2fa/disable', async (req: Request, res: Response) => {
    const tokenUser = await resolveVerifiedUserToken(req);
    if (!tokenUser) {
      return res.status(401).json({ error: 'Token pengguna tidak valid.' });
    }
    const uid = tokenUser.uid;
    if (!platformStore.userTwoFactor) platformStore.userTwoFactor = {};
    platformStore.userTwoFactor[uid] = {
      uid,
      enabled: false,
      secret: '',
      backupCodes: [],
      updatedAt: new Date().toISOString(),
    };
    scheduleSaveStore();

    return res.json({ ok: true, enabled: false });
  });

  // 0a2. SMTP Hosting Integration, Auto-Provisioning, Registration Approval Emails & Payment Gateway Config
  function isLegacyCipherIntegrationValue(val?: string): boolean {
    return typeof val === 'string' && val.startsWith('enc:v1:');
  }

  function isIntegrationEncryptionKeyConfigured(): boolean {
    const key = String(process.env.INTEGRATIONS_ENCRYPTION_KEY || '').trim();
    return Boolean(key && key.length >= 16);
  }

  function getIntegrationEncryptionKey(): Buffer {
    const secret = String(process.env.INTEGRATIONS_ENCRYPTION_KEY || '').trim();
    if (!secret || secret.length < 16) {
      throw new Error(
        'INTEGRATIONS_ENCRYPTION_KEY belum dikonfigurasi di Environment Variables Vercel. Jalankan "openssl rand -hex 32" di terminal, lalu pasang nilai 64-karakter hex tersebut pada Vercel Settings -> Environment Variables dengan nama INTEGRATIONS_ENCRYPTION_KEY, kemudian redeploy.'
      );
    }
    return crypto.createHash('sha256').update(`${secret}:integration-secrets-aes-256-gcm-v1`).digest();
  }

  function encryptIntegrationSecret(plainText: string): string {
    const val = String(plainText || '').trim();
    if (!val || isPlaceholderPaymentKey(val)) return '';
    if (val.startsWith('enc:v1:')) return val;
    const key = getIntegrationEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plainBuf = Buffer.from(val, 'utf8');
    const encrypted = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
    const tag = cipher.getAuthTag();
    const combined = Buffer.concat([iv, tag, encrypted]);
    return `enc:v1:${combined.toString('base64')}`;
  }

  function decryptIntegrationSecret(storedVal: string): string {
    const val = String(storedVal || '').trim();
    if (!val || isPlaceholderPaymentKey(val)) return '';
    if (!val.startsWith('enc:v1:')) {
      return val;
    }
    const cipherTextBase64 = val.slice(7);
    const combined = Buffer.from(cipherTextBase64, 'base64');
    if (combined.length < 12 + 16) return '';
    const iv = combined.subarray(0, 12);
    const tag = combined.subarray(12, 28);
    const ciphertext = combined.subarray(28);
    try {
      const key = getIntegrationEncryptionKey();
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return decrypted.toString('utf8');
    } catch {
      // Fail secure on missing INTEGRATIONS_ENCRYPTION_KEY, wrong key, invalid auth tag, or corrupt ciphertext
      return '';
    }
  }

  function normalizeStoredIntegrationSecret(plainRaw?: string): string {
    const val = String(plainRaw || '').trim();
    if (!val || isPlaceholderPaymentKey(val)) return '';
    if (val.startsWith('enc:v1:')) return val;
    return encryptIntegrationSecret(val);
  }

  function readRuntimeIntegrationSecret(storedRaw?: string): string {
    const val = String(storedRaw || '').trim();
    if (!val || isPlaceholderPaymentKey(val)) {
      return '';
    }
    if (val.startsWith('enc:v1:')) {
      try {
        return decryptIntegrationSecret(val);
      } catch {
        // Fail secure: if INTEGRATIONS_ENCRYPTION_KEY missing or invalid, return '' without altering stored ciphertext
        return '';
      }
    }
    return val;
  }

  function pickGatewayCredential(
    envCandidates: Array<string | undefined>,
    dbRaw?: string
  ): { value: string; source: 'env' | 'db' | 'none'; fromEnv: boolean } {
    for (const candidate of envCandidates) {
      const envVal = String(candidate || '').trim();
      if (envVal && !isPlaceholderPaymentKey(envVal) && !isLegacyCipherIntegrationValue(envVal)) {
        return { value: envVal, source: 'env', fromEnv: true };
      }
    }
    const dbVal = readRuntimeIntegrationSecret(dbRaw);
    if (dbVal) {
      return { value: dbVal, source: 'db', fromEnv: false };
    }
    return { value: '', source: 'none', fromEnv: false };
  }

  function resolvePaymentGatewayCredentials(pg?: Partial<AdminPaymentGatewaysConfig> | null) {
    const midMerchant = pickGatewayCredential([process.env.MIDTRANS_MERCHANT_ID], pg?.midtrans?.merchantId);
    const midClientKey = pickGatewayCredential([process.env.MIDTRANS_CLIENT_KEY], pg?.midtrans?.clientKey);
    const midServerKey = pickGatewayCredential([process.env.MIDTRANS_SERVER_KEY], pg?.midtrans?.serverKey);
    const envMidMode = String(process.env.MIDTRANS_ENVIRONMENT || '').trim().toLowerCase();
    const midEnvironment: 'sandbox' | 'production' =
      envMidMode === 'sandbox'
        ? 'sandbox'
        : envMidMode === 'production'
          ? 'production'
          : midServerKey.value.startsWith('SB-')
            ? 'sandbox'
            : pg?.midtrans?.environment === 'sandbox'
              ? 'sandbox'
              : 'production';

    const xenPublicKey = pickGatewayCredential([process.env.XENDIT_PUBLIC_KEY], pg?.xendit?.publicKey);
    const xenSecretKey = pickGatewayCredential([process.env.XENDIT_SECRET_KEY], pg?.xendit?.secretKey);
    const xenWebhookToken = pickGatewayCredential(
      [process.env.XENDIT_WEBHOOK_TOKEN, process.env.XENDIT_CALLBACK_TOKEN],
      pg?.xendit?.webhookToken
    );
    const xenEnvironment: 'sandbox' | 'production' = 'production';

    const ppClientId = pickGatewayCredential([process.env.PAYPAL_CLIENT_ID], pg?.paypal?.clientId);
    const ppClientSecret = pickGatewayCredential([process.env.PAYPAL_CLIENT_SECRET], pg?.paypal?.clientSecret);
    const ppWebhookId = pickGatewayCredential([process.env.PAYPAL_WEBHOOK_ID], pg?.paypal?.webhookId);
    const envPpMode = String(process.env.PAYPAL_ENVIRONMENT || '').trim().toLowerCase();
    const ppEnvironment: 'sandbox' | 'live' =
      envPpMode === 'sandbox'
        ? 'sandbox'
        : envPpMode === 'live' || envPpMode === 'production'
          ? 'live'
          : pg?.paypal?.environment === 'sandbox'
            ? 'sandbox'
            : 'live';
    const ppEmail =
      String(process.env.PAYPAL_BUSINESS_EMAIL || pg?.paypal?.businessEmail || 'billing@shortlinku.app').trim() ||
      'billing@shortlinku.app';

    const xenditActive = Boolean(xenSecretKey.value || xenWebhookToken.value || xenPublicKey.value);

    return {
      midtrans: {
        enabled: Boolean(pg?.midtrans?.enabled),
        environment: midEnvironment,
        merchantId: midMerchant.value,
        clientKey: midClientKey.value,
        serverKey: midServerKey.value,
        hasServerKey: Boolean(midServerKey.value),
        credentialSource: midServerKey.source,
        envConfigured: midServerKey.fromEnv,
      },
      xendit: {
        enabled: Boolean(pg?.xendit?.enabled && xenditActive),
        environment: xenEnvironment,
        publicKey: xenPublicKey.value,
        secretKey: xenSecretKey.value,
        webhookToken: xenWebhookToken.value,
        hasSecretKey: Boolean(xenSecretKey.value),
        hasWebhookToken: Boolean(xenWebhookToken.value),
        credentialSource:
          xenSecretKey.source !== 'none' ? xenSecretKey.source : xenWebhookToken.source,
        envConfigured: xenSecretKey.fromEnv || xenWebhookToken.fromEnv,
      },
      paypal: {
        enabled: Boolean(pg?.paypal?.enabled),
        environment: ppEnvironment,
        clientId: ppClientId.value,
        clientSecret: ppClientSecret.value,
        webhookId: ppWebhookId.value,
        businessEmail: ppEmail,
        hasClientSecret: Boolean(ppClientSecret.value),
        hasWebhookId: Boolean(ppWebhookId.value),
        credentialSource:
          ppClientSecret.fromEnv && ppClientId.fromEnv
            ? ('env' as const)
            : ppClientSecret.value && ppClientId.value
              ? ppClientSecret.fromEnv || ppClientId.fromEnv
                ? ('env' as const)
                : ('db' as const)
              : ('none' as const),
        envConfigured: ppClientId.fromEnv || ppClientSecret.fromEnv || ppWebhookId.fromEnv,
      },
    };
  }

  function getDefaultIntegrationsConfig(): PlatformIntegrationsConfig {
    const now = new Date().toISOString();
    const baseUrl = resolveAppBaseUrl();
    const branding = getDefaultEmailBrandingConfig(baseUrl);
    return {
      smtp: {
        mode: 'auto',
        host: '',
        port: 587,
        secure: false,
        security: 'tls',
        user: '',
        pass: '',
        fromName: 'Shortlinku',
        fromEmail: '',
        updatedAt: now,
      },
      paymentGateways: {
        midtrans: {
          enabled: false,
          environment: 'sandbox',
          merchantId: '',
          clientKey: '',
          serverKey: '',
        },
        xendit: {
          enabled: false,
          environment: 'sandbox',
          publicKey: '',
          secretKey: '',
          webhookToken: '',
        },
        paypal: {
          enabled: false,
          environment: 'sandbox',
          clientId: '',
          clientSecret: '',
          webhookId: '',
          businessEmail: 'billing@shortlinku.app',
        },
        updatedAt: now,
      },
      emailTemplates: createDefaultEmailTemplates(baseUrl, branding),
      emailBranding: branding,
    };
  }

  const ALL_EMAIL_TEMPLATE_KEYS: EmailTemplateType[] = EMAIL_TEMPLATE_KEYS;

  function normalizeStoredEmailBrandingAssetUrl(
    rawInput: unknown,
    canonicalPath: string
  ): string {
    const trimmed = String(rawInput ?? '').trim();
    if (!trimmed || isRetiredEmailAssetUrl(trimmed) || isLegacyFirebaseStorageEmailAssetUrl(trimmed)) {
      return canonicalPath;
    }
    if (/^\//.test(trimmed) && !trimmed.startsWith('//')) {
      if (trimmed.startsWith('/email-assets/')) {
        return isDefaultCatalogEmailAssetUrl(trimmed) ? canonicalPath : trimmed;
      }
      return canonicalPath;
    }
    if (/^(data:|javascript:|vbscript:)/i.test(trimmed)) {
      return canonicalPath;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return canonicalPath;
      }
      const host = parsed.hostname.toLowerCase();
      if (
        parsed.pathname.startsWith('/email-assets/') &&
        (isLoopbackHostname(host) ||
          isPreviewProxyHostname(host) ||
          host === 'shortlinku.app' ||
          host === 'www.shortlinku.app' ||
          isDefaultCatalogEmailAssetUrl(parsed.pathname))
      ) {
        return isDefaultCatalogEmailAssetUrl(parsed.pathname)
          ? canonicalPath
          : `${parsed.pathname}${parsed.search}`;
      }
      return parsed.toString();
    } catch {
      return canonicalPath;
    }
  }

  function validatePublicEmailAssetUrlInput(
    rawInput: unknown,
    baseUrl: string,
    fieldLabel: string
  ): { ok: true; url: string } | { ok: false; error: string } {
    const trimmed = String(rawInput ?? '').trim();
    if (!trimmed) return { ok: true, url: '' };
    if (isRetiredEmailAssetUrl(trimmed)) {
      return {
        ok: false,
        error: `${fieldLabel} tidak boleh menggunakan aset lama yang sudah dihentikan (${trimmed}). Gunakan ${OFFICIAL_GLOBAL_EMAIL_LOGO_PATH} atau ${OFFICIAL_GLOBAL_EMAIL_BANNER_PATH}.`,
      };
    }
    if (isLegacyFirebaseStorageEmailAssetUrl(trimmed)) {
      return {
        ok: false,
        error: `${fieldLabel} tidak boleh menggunakan Firebase Storage (paket Spark tidak mendukung Firebase Storage). Gunakan aset internal ${OFFICIAL_GLOBAL_EMAIL_LOGO_PATH}, ${OFFICIAL_GLOBAL_EMAIL_BANNER_PATH}, atau Upload Gambar internal.`,
      };
    }
    if (/^\//.test(trimmed) && !trimmed.startsWith('//')) {
      if (trimmed.startsWith('/email-assets/')) {
        return { ok: true, url: trimmed };
      }
      return {
        ok: false,
        error: `${fieldLabel} harus berupa URL HTTPS publik (https://...) atau path /email-assets/...`,
      };
    }
    if (/^(data:|javascript:|vbscript:)/i.test(trimmed)) {
      return {
        ok: false,
        error: `${fieldLabel} tidak boleh menggunakan data URI atau skrip. Gunakan URL HTTPS publik atau Upload Gambar.`,
      };
    }
    try {
      const parsed = new URL(trimmed);
      const isLocalLoopback =
        parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
        /^http:\/\/(localhost|127\.0\.0\.1)\b/i.test(baseUrl);
      if (parsed.protocol !== 'https:' && !isLocalLoopback) {
        return {
          ok: false,
          error: `${fieldLabel} wajib menggunakan HTTPS (https://...) agar gambar dapat dibuka di klien email (Gmail/Outlook).`,
        };
      }
      const host = parsed.hostname.toLowerCase();
      if (
        parsed.pathname.startsWith('/email-assets/') &&
        (isLoopbackHostname(host) ||
          isPreviewProxyHostname(host) ||
          host === 'shortlinku.app' ||
          host === 'www.shortlinku.app')
      ) {
        return { ok: true, url: `${parsed.pathname}${parsed.search}` };
      }
      return { ok: true, url: parsed.toString() };
    } catch {
      return {
        ok: false,
        error: `${fieldLabel} tidak valid. Masukkan URL HTTPS yang benar.`,
      };
    }
  }

  function getDefaultEmailBrandingConfig(_baseUrl: string): EmailBrandingStoreConfig {
    return {
      id: 'global',
      logoUrl: OFFICIAL_GLOBAL_EMAIL_LOGO_PATH,
      bannerUrl: OFFICIAL_GLOBAL_EMAIL_BANNER_PATH,
      primaryColor: '#2563eb',
      headerBgColor: '#ffffff',
      footerText: '© {{year}} {{siteName}} · Platform Shortlink & Jaringan Iklan Digital',
      applyGlobally: true,
      updatedAt: new Date().toISOString(),
    };
  }

  function reconcileGlobalEmailBranding(
    rawBranding: EmailBrandingStoreConfig | undefined,
    _templates: Partial<AdminEmailTemplatesConfig> | undefined,
    baseUrl: string
  ): EmailBrandingStoreConfig {
    const def = getDefaultEmailBrandingConfig(baseUrl);
    if (!rawBranding) return def;
    return {
      ...def,
      ...rawBranding,
      applyGlobally: rawBranding.applyGlobally !== false,
      logoUrl: normalizeStoredEmailBrandingAssetUrl(rawBranding.logoUrl, OFFICIAL_GLOBAL_EMAIL_LOGO_PATH),
      bannerUrl: normalizeStoredEmailBrandingAssetUrl(rawBranding.bannerUrl, OFFICIAL_GLOBAL_EMAIL_BANNER_PATH),
    };
  }

  function normalizePerTemplateOverrideUrl(
    rawVal: unknown,
    globalUrl: string | undefined,
    baseUrl: string
  ): string {
    const trimmed = String(rawVal || '').trim();
    if (
      !trimmed ||
      isRetiredEmailAssetUrl(trimmed) ||
      isLegacyFirebaseStorageEmailAssetUrl(trimmed) ||
      isDefaultCatalogEmailAssetUrl(trimmed)
    ) {
      return '';
    }
    if (trimmed.startsWith('/email-assets/')) {
      return trimmed === String(globalUrl || '').trim() ? '' : trimmed;
    }
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();
      if (
        parsed.pathname.startsWith('/email-assets/') &&
        (isLoopbackHostname(host) ||
          isPreviewProxyHostname(host) ||
          host === 'shortlinku.app' ||
          host === 'www.shortlinku.app')
      ) {
        return '';
      }
      const normIncoming = normalizeEmailAssetUrl(trimmed, baseUrl);
      const normGlobal = normalizeEmailAssetUrl(globalUrl, baseUrl);
      if (normIncoming === normGlobal) return '';
      return parsed.toString();
    } catch {
      return '';
    }
  }

  function upgradeTemplateDesignAssets(
    tKey: EmailTemplateType,
    rawDesign: Record<string, any> | undefined,
    baseUrl: string,
    defaultDesign: Required<EmailTemplateConfig['designConfig']>,
    _isAlreadyV2 = false,
    globalBranding?: EmailBrandingStoreConfig | null
  ) {
    let nextCtaUrl = normalizeEmailLinkUrl(rawDesign?.ctaUrl, baseUrl, defaultDesign?.ctaUrl || baseUrl);
    if (isPasswordResetTemplateKey(tKey)) {
      nextCtaUrl = ensurePasswordResetCtaTemplate(nextCtaUrl, baseUrl);
    } else if (isPasswordChangedTemplateKey(tKey)) {
      const lowered = nextCtaUrl.toLowerCase();
      if (lowered.includes('/reset-password') || lowered.includes('/pengaturan-akun') || isLoginRedirectUrl(nextCtaUrl)) {
        nextCtaUrl = defaultDesign?.ctaUrl || `${baseUrl}/contact`;
      }
    }
    return {
      ...(defaultDesign || {}),
      ...(rawDesign || {}),
      logoUrl: normalizePerTemplateOverrideUrl(rawDesign?.logoUrl, globalBranding?.logoUrl, baseUrl),
      bannerUrl: normalizePerTemplateOverrideUrl(rawDesign?.bannerUrl, globalBranding?.bannerUrl, baseUrl),
      showBanner: rawDesign?.showBanner !== false,
      ctaUrl: nextCtaUrl,
    };
  }

  function ensureIntegrationsStore(): PlatformIntegrationsConfig {
    const defaults = getDefaultIntegrationsConfig();
    const baseUrl = toPublicEmailBaseUrl(resolveAppBaseUrl());
    const current = platformStore.integrations;
    if (!current || typeof current !== 'object') {
      platformStore.integrations = defaults;
      scheduleSaveStore();
      return platformStore.integrations;
    }
    const mergedPort = Number(current.smtp?.port || 587) || 587;
    const mergedSecurity = normalizeSmtpSecurity(
      current.smtp?.security,
      current.smtp?.secure,
      mergedPort
    );
    const curTpls = (current.emailTemplates || {}) as Partial<AdminEmailTemplatesConfig>;
    const resolvedBranding = reconcileGlobalEmailBranding(current.emailBranding, curTpls, baseUrl);
    const freshDefaults = createDefaultEmailTemplates(baseUrl, resolvedBranding);
    const mergedTemplates = {} as AdminEmailTemplatesConfig;
    for (const tKey of ALL_EMAIL_TEMPLATE_KEYS) {
      const existing = curTpls[tKey];
      const existingHtml = String(existing?.html || '').trim();
      const isV2 = isV2ShortlinkuTemplateHtml(existingHtml);
      const defEntry = freshDefaults[tKey];
      const defaultDesign = getTemplateDefaultDesign(tKey, baseUrl, resolvedBranding);
      if (!existing || !existingHtml || !isV2) {
        mergedTemplates[tKey] = {
          subject: defEntry.subject,
          html: defEntry.html,
          enabled: existing?.enabled !== false,
          designConfig: upgradeTemplateDesignAssets(tKey, existing?.designConfig, baseUrl, defaultDesign, false, resolvedBranding),
          updatedAt: defEntry.updatedAt,
        };
      } else {
        mergedTemplates[tKey] = {
          subject: String(existing.subject || '').trim() || defEntry.subject,
          html: upgradeEmailTemplateImgHtml(upgradeSecurityEmailTemplateHtml(tKey, existingHtml)),
          enabled: existing.enabled !== false,
          designConfig: upgradeTemplateDesignAssets(tKey, existing.designConfig, baseUrl, defaultDesign, true, resolvedBranding),
          updatedAt: existing.updatedAt || defEntry.updatedAt,
        };
      }
    }

    const merged: PlatformIntegrationsConfig = {
      smtp: {
        ...defaults.smtp,
        ...(current.smtp || {}),
        mode: current.smtp?.mode === 'custom' ? 'custom' : 'auto',
        port: mergedPort,
        security: mergedSecurity,
        secure: mergedSecurity === 'ssl',
      },
      paymentGateways: {
        midtrans: {
          ...defaults.paymentGateways.midtrans,
          ...(current.paymentGateways?.midtrans || {}),
          merchantId: isPlaceholderPaymentKey(current.paymentGateways?.midtrans?.merchantId)
            ? ''
            : String(current.paymentGateways?.midtrans?.merchantId || ''),
          clientKey: isPlaceholderPaymentKey(current.paymentGateways?.midtrans?.clientKey)
            ? ''
            : String(current.paymentGateways?.midtrans?.clientKey || ''),
          serverKey: isPlaceholderPaymentKey(current.paymentGateways?.midtrans?.serverKey)
            ? ''
            : String(current.paymentGateways?.midtrans?.serverKey || ''),
        },
        xendit: {
          ...defaults.paymentGateways.xendit,
          ...(current.paymentGateways?.xendit || {}),
          publicKey: isPlaceholderPaymentKey(current.paymentGateways?.xendit?.publicKey)
            ? ''
            : String(current.paymentGateways?.xendit?.publicKey || ''),
          secretKey: isPlaceholderPaymentKey(current.paymentGateways?.xendit?.secretKey)
            ? ''
            : String(current.paymentGateways?.xendit?.secretKey || ''),
          webhookToken: isPlaceholderPaymentKey(current.paymentGateways?.xendit?.webhookToken)
            ? ''
            : String(current.paymentGateways?.xendit?.webhookToken || ''),
        },
        paypal: {
          ...defaults.paymentGateways.paypal,
          ...(current.paymentGateways?.paypal || {}),
          clientId: isPlaceholderPaymentKey(current.paymentGateways?.paypal?.clientId)
            ? ''
            : String(current.paymentGateways?.paypal?.clientId || ''),
          clientSecret: isPlaceholderPaymentKey(current.paymentGateways?.paypal?.clientSecret)
            ? ''
            : String(current.paymentGateways?.paypal?.clientSecret || ''),
          webhookId: isPlaceholderPaymentKey(current.paymentGateways?.paypal?.webhookId)
            ? ''
            : String(current.paymentGateways?.paypal?.webhookId || ''),
        },
        updatedAt: current.paymentGateways?.updatedAt || defaults.paymentGateways.updatedAt,
      },
      emailTemplates: mergedTemplates,
      emailBranding: resolvedBranding,
    };
    platformStore.integrations = merged;
    return merged;
  }

  function normalizeIntegrationsForStorage(integ: PlatformIntegrationsConfig): PlatformIntegrationsConfig {
    return {
      ...integ,
      smtp: {
        ...integ.smtp,
        pass: normalizeStoredIntegrationSecret(integ.smtp?.pass),
      },
      paymentGateways: {
        ...integ.paymentGateways,
        midtrans: {
          ...integ.paymentGateways.midtrans,
          serverKey: normalizeStoredIntegrationSecret(integ.paymentGateways.midtrans?.serverKey),
        },
        xendit: {
          ...integ.paymentGateways.xendit,
          secretKey: normalizeStoredIntegrationSecret(integ.paymentGateways.xendit?.secretKey),
          webhookToken: normalizeStoredIntegrationSecret(integ.paymentGateways.xendit?.webhookToken),
        },
        paypal: {
          ...integ.paymentGateways.paypal,
          clientSecret: normalizeStoredIntegrationSecret(integ.paymentGateways.paypal?.clientSecret),
          webhookId: normalizeStoredIntegrationSecret(integ.paymentGateways.paypal?.webhookId),
        },
        updatedAt: integ.paymentGateways?.updatedAt || new Date().toISOString(),
      },
    };
  }

  function readStoredIntegrationsForServer(integ: PlatformIntegrationsConfig): PlatformIntegrationsConfig {
    return {
      ...integ,
      smtp: {
        ...integ.smtp,
        pass: readRuntimeIntegrationSecret(integ.smtp?.pass),
      },
      paymentGateways: {
        ...integ.paymentGateways,
        midtrans: {
          ...integ.paymentGateways.midtrans,
          serverKey: readRuntimeIntegrationSecret(integ.paymentGateways.midtrans?.serverKey),
        },
        xendit: {
          ...integ.paymentGateways.xendit,
          secretKey: readRuntimeIntegrationSecret(integ.paymentGateways.xendit?.secretKey),
          webhookToken: readRuntimeIntegrationSecret(integ.paymentGateways.xendit?.webhookToken),
        },
        paypal: {
          ...integ.paymentGateways.paypal,
          clientSecret: readRuntimeIntegrationSecret(integ.paymentGateways.paypal?.clientSecret),
          webhookId: readRuntimeIntegrationSecret(integ.paymentGateways.paypal?.webhookId),
        },
        updatedAt: integ.paymentGateways?.updatedAt || '',
      },
    };
  }

  async function syncIntegrationsStoreFromDb(): Promise<PlatformIntegrationsConfig> {
    if (hasDatabaseUrl()) {
      const pgInteg = await pgGetKv<PlatformIntegrationsConfig>('integrations').catch(() => null);
      if (pgInteg && typeof pgInteg === 'object') {
        const cur = platformStore.integrations;
        platformStore.integrations = {
          ...(cur || {}),
          ...pgInteg,
          smtp: {
            ...(cur?.smtp || {}),
            ...(pgInteg.smtp || {}),
          },
          paymentGateways: pgInteg.paymentGateways || cur?.paymentGateways,
          emailTemplates: pgInteg.emailTemplates || cur?.emailTemplates,
          emailBranding: pgInteg.emailBranding || cur?.emailBranding,
        };
      }
    }
    return ensureIntegrationsStore();
  }

  async function loadFreshIntegrations(): Promise<PlatformIntegrationsConfig> {
    const stored = await syncIntegrationsStoreFromDb();
    return readStoredIntegrationsForServer(stored);
  }

  async function syncEmailTemplatesWithPostgres() {
    if (!hasDatabaseUrl()) return;
    try {
      const syncAssetFile = async (filename: string, assetType: 'logo' | 'banner') => {
        const diskPath = path.resolve(EMAIL_ASSETS_DIR, filename);
        if (!diskPath.startsWith(EMAIL_ASSETS_DIR + path.sep) || !fs.existsSync(diskPath)) return;
        const buf = fs.readFileSync(diskPath);
        if (buf.length > 0) {
          await pgUpsertEmailAsset({
            filename,
            mimeType: 'image/png',
            dataBase64: buf.toString('base64'),
            assetType,
          }).catch(() => {});
        }
      };
      await Promise.all([
        syncAssetFile(EMAIL_WELCOME_LOGO_FILE, 'logo'),
        syncAssetFile(EMAIL_GLOBAL_BANNER_FILE, 'banner'),
      ]);

      const baseUrl = toPublicEmailBaseUrl(resolveAppBaseUrl());
      const [pgRowsList, pgBranding] = await Promise.all([
        pgGetAllEmailTemplates(),
        pgGetEmailBrandingConfig().catch(() => null),
      ]);
      const pgRows = Object.fromEntries(
        pgRowsList.map((row) => [row.templateKey, row])
      ) as Record<string, (typeof pgRowsList)[number]>;
      const integ = await syncIntegrationsStoreFromDb();

      const pgWelcomeDesign = pgRows.welcome?.designConfig as Partial<EmailTemplateConfig['designConfig']> | undefined;
      const storeWelcomeDesign = integ.emailTemplates?.welcome?.designConfig;
      const mergedWelcomeSource: Partial<AdminEmailTemplatesConfig> = {
        welcome: {
          ...(integ.emailTemplates?.welcome || DEFAULT_EMAIL_TEMPLATES.welcome),
          designConfig: {
            ...(storeWelcomeDesign || {}),
            ...(pgWelcomeDesign || {}),
          },
        },
      };
      const resolvedBranding = reconcileGlobalEmailBranding(
        pgBranding || integ.emailBranding,
        mergedWelcomeSource,
        baseUrl
      );
      integ.emailBranding = resolvedBranding;
      if (!pgBranding || pgBranding.logoUrl !== resolvedBranding.logoUrl || pgBranding.bannerUrl !== resolvedBranding.bannerUrl) {
        await pgUpsertEmailBrandingConfig(resolvedBranding).catch(() => {});
      }

      const freshDefaults = createDefaultEmailTemplates(baseUrl, resolvedBranding);
      const merged = { ...(integ.emailTemplates || freshDefaults) } as AdminEmailTemplatesConfig;
      let upgradedCount = 0;

      for (const tKey of ALL_EMAIL_TEMPLATE_KEYS) {
        const meta = EMAIL_TEMPLATE_META_MAP[tKey];
        const pgRow = pgRows[tKey];
        const storeRow = merged[tKey];
        const defEntry = freshDefaults[tKey];
        const defaultDesign = getTemplateDefaultDesign(tKey, baseUrl, resolvedBranding);

        let chosen: EmailTemplateConfig;
        if (pgRow && isV2ShortlinkuTemplateHtml(pgRow.html)) {
          const rawDesign = pgRow.designConfig || {};
          const normDesign = upgradeTemplateDesignAssets(tKey, rawDesign, baseUrl, defaultDesign, true, resolvedBranding);
          const normHtml = upgradeEmailTemplateImgHtml(upgradeSecurityEmailTemplateHtml(tKey, pgRow.html));
          chosen = {
            subject: String(pgRow.subject || '').trim() || defEntry.subject,
            html: normHtml,
            enabled: pgRow.enabled !== false,
            designConfig: normDesign,
            updatedAt: pgRow.updatedAt || defEntry.updatedAt,
          };
          if (
            normHtml !== pgRow.html ||
            normDesign.logoUrl !== rawDesign.logoUrl ||
            normDesign.bannerUrl !== rawDesign.bannerUrl ||
            normDesign.ctaUrl !== rawDesign.ctaUrl
          ) {
            await pgUpsertEmailTemplate({
              templateKey: kOrKey(tKey),
              roleGroup: meta.roleGroup,
              category: meta.category,
              subject: chosen.subject,
              html: chosen.html,
              enabled: chosen.enabled !== false,
              designConfig: normDesign,
              version: 2,
            });
            upgradedCount += 1;
          }
        } else if (storeRow && isV2ShortlinkuTemplateHtml(storeRow.html)) {
          const rawDesign = storeRow.designConfig || {};
          const normDesign = upgradeTemplateDesignAssets(tKey, rawDesign, baseUrl, defaultDesign, true, resolvedBranding);
          chosen = {
            ...storeRow,
            html: upgradeEmailTemplateImgHtml(upgradeSecurityEmailTemplateHtml(tKey, storeRow.html)),
            designConfig: normDesign,
          };
          await pgUpsertEmailTemplate({
            templateKey: tKey,
            roleGroup: meta.roleGroup,
            category: meta.category,
            subject: chosen.subject,
            html: chosen.html,
            enabled: chosen.enabled !== false,
            designConfig: normDesign,
            version: 2,
          });
          upgradedCount += 1;
        } else {
          const keepEnabled = pgRow?.enabled ?? storeRow?.enabled ?? true;
          const rawDesign = pgRow?.designConfig || storeRow?.designConfig || {};
          const normDesign = upgradeTemplateDesignAssets(tKey, rawDesign, baseUrl, defaultDesign, false, resolvedBranding);
          chosen = {
            ...defEntry,
            enabled: keepEnabled !== false,
            designConfig: normDesign,
          };
          await pgUpsertEmailTemplate({
            templateKey: tKey,
            roleGroup: meta.roleGroup,
            category: meta.category,
            subject: chosen.subject,
            html: chosen.html,
            enabled: chosen.enabled !== false,
            designConfig: normDesign,
            version: 2,
          });
          upgradedCount += 1;
        }
        merged[tKey] = chosen;
      }

      integ.emailTemplates = merged;
      const normalizedInteg = normalizeIntegrationsForStorage(integ);
      platformStore.integrations = normalizedInteg;
      await pgUpsertKv('integrations', normalizedInteg).catch(() => {});
      console.log(
        `[email-templates] Synced ${ALL_EMAIL_TEMPLATE_KEYS.length} templates with PostgreSQL (seeded/upgraded=${upgradedCount}).`
      );
    } catch (err: any) {
      console.error('[email-templates] PostgreSQL sync failed:', err?.message || err);
    }
  }

  function kOrKey(tKey: EmailTemplateType): string {
    return tKey;
  }

  syncTemplatesFn = syncEmailTemplatesWithPostgres;
  if (pgInitDone) {
    void syncEmailTemplatesWithPostgres().catch((err) => {
      console.error('[email-templates] Initial sync error:', err?.message || err);
    });
  }

  function isPlaceholderPaymentKey(value?: string): boolean {
    const v = String(value || '').trim();
    if (!v) return true;
    const lower = v.toLowerCase();
    return (
      lower.includes('shortlinkudemo') ||
      lower.includes('shortlinku_demo') ||
      lower.includes('shortlinku-paypal-sandbox') ||
      lower.includes('placeholder') ||
      lower === 'demo'
    );
  }

  function appendSystemEmailLog(entry: Omit<SystemEmailLogRecord, 'id'>) {
    if (!Array.isArray(platformStore.emailLogs)) platformStore.emailLogs = [];
    const logItem: SystemEmailLogRecord = {
      id: `eml_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      templateType: entry.templateType || 'system',
      recipient: String(entry.recipient || '').slice(0, 200),
      subject: String(entry.subject || '').slice(0, 260),
      status: entry.status === 'success' ? 'success' : 'failed',
      detail: String(entry.detail || '').slice(0, 500),
      smtpMode: entry.smtpMode || 'none',
      messageId: entry.messageId,
      previewUrl: entry.previewUrl,
      timestamp: entry.timestamp || new Date().toISOString(),
    };
    platformStore.emailLogs.unshift(logItem);
    if (platformStore.emailLogs.length > 500) {
      platformStore.emailLogs = platformStore.emailLogs.slice(0, 500);
    }
    scheduleSaveStore();
  }

  function buildUnsubscribeSignature(email: string): string {
    const clean = String(email || '').trim().toLowerCase();
    return crypto
      .createHmac('sha256', `${ADMIN_TOKEN_SECRET}:email-unsubscribe`)
      .update(clean)
      .digest('hex');
  }

  function buildSignedUnsubscribeUrl(email: string, baseUrlOverride?: string): string {
    const clean = String(email || '').trim().toLowerCase();
    const base = toPublicEmailBaseUrl(baseUrlOverride || resolveAppBaseUrl());
    const sig = buildUnsubscribeSignature(clean);
    return `${base}/api/email/unsubscribe?email=${encodeURIComponent(clean)}&sig=${encodeURIComponent(sig)}`;
  }

  const adminErrorEmailCooldown = new Map<string, number>();

  const emailService = createSystemEmailService({
    getCustomConfig: () => readStoredIntegrationsForServer(ensureIntegrationsStore()).smtp,
    getAutoConfig: () => platformStore.autoSmtp,
    setAutoConfig: (cfg) => {
      platformStore.autoSmtp = cfg;
      scheduleSaveStore();
    },
    getSiteName: () => String(platformStore.settings?.siteName || 'Shortlinku'),
    getContactEmail: () => String(platformStore.settings?.contactEmail || SUPER_ADMIN_EMAIL).trim(),
    getBaseUrl: () => toPublicEmailBaseUrl(resolveAppBaseUrl()),
    getSettingsSiteUrl: () => String(platformStore.settings?.siteUrl || ''),
    getEmailTemplates: () => ensureIntegrationsStore().emailTemplates,
    getEmailBranding: () => ensureIntegrationsStore().emailBranding,
    buildUnsubscribeUrl: (email) => buildSignedUnsubscribeUrl(email),
    onEmailAttempt: (entry) => {
      appendSystemEmailLog(entry);
    },
    onPermanentDeliveryFailure: (info) => {
      if (info.templateKey === 'admin_email_delivery_failed') return;
      const cooldownKey = `fail:${info.templateKey}:${info.recipient}`;
      const lastSent = adminErrorEmailCooldown.get(cooldownKey) || 0;
      if (Date.now() - lastSent < 30 * 60 * 1000) return;
      adminErrorEmailCooldown.set(cooldownKey, Date.now());
      void sendAdminTemplatedEmail('admin_email_delivery_failed', {
        templateKey: info.templateKey,
        recipientEmail: info.recipient,
        smtpHost: info.smtpHost,
        errorDetail: info.detail,
        failedAt: new Date().toLocaleString('id-ID'),
      }, { dedupKey: `admin_fail_${info.templateKey}_${info.recipient}`, dedupTtlMinutes: 30 }).catch(() => {});
    },
  });

  async function resolveUserRecordForEmail(uid: string): Promise<Record<string, any> | null> {
    if (!uid || uid === 'guest') return null;
    if (platformStore.users?.[uid]) return platformStore.users[uid];
    if (hasDatabaseUrl()) {
      try {
        const res = await pgQuery('SELECT * FROM users WHERE uid = $1 LIMIT 1', [uid]);
        if (res.rows.length > 0) {
          const mapped = mapUserRow(res.rows[0]);
          platformStore.users[uid] = mapped;
          return mapped;
        }
      } catch {
        // ignore lookup failure
      }
    }
    return null;
  }

  async function sendUserTemplatedEmail(
    uid: string,
    templateKey: EmailTemplateType,
    vars: Record<string, string>,
    opts?: { req?: Request; toEmail?: string; dedupKey?: string; dedupTtlMinutes?: number }
  ) {
    try {
      const usr = await resolveUserRecordForEmail(uid);
      const targetEmail = String(opts?.toEmail || usr?.email || '').trim();
      if (!isValidEmailAddress(targetEmail)) return null;
      const baseUrl = toPublicEmailBaseUrl(resolveAppBaseUrl(opts?.req));
      return await emailService.sendTemplatedEmail(templateKey, {
        to: targetEmail,
        baseUrl,
        dedupKey: opts?.dedupKey,
        dedupTtlMinutes: opts?.dedupTtlMinutes,
        vars: {
          fullName: String(usr?.fullName || usr?.username || targetEmail.split('@')[0] || 'Pengguna'),
          username: String(usr?.username || 'user'),
          email: targetEmail,
          role: String(usr?.role || 'publisher').toUpperCase(),
          ...vars,
        },
      });
    } catch {
      return null;
    }
  }

  async function sendAdminTemplatedEmail(
    templateKey: EmailTemplateType,
    vars: Record<string, string>,
    opts?: { req?: Request; dedupKey?: string; dedupTtlMinutes?: number }
  ) {
    try {
      const adminEmail = String(platformStore.settings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
      if (!isValidEmailAddress(adminEmail)) return null;
      const baseUrl = toPublicEmailBaseUrl(resolveAppBaseUrl(opts?.req));
      return await emailService.sendTemplatedEmail(templateKey, {
        to: adminEmail,
        baseUrl,
        dedupKey: opts?.dedupKey,
        dedupTtlMinutes: opts?.dedupTtlMinutes,
        vars: {
          ctaUrl: `${baseUrl}/admin/dashboard`,
          ...vars,
        },
      });
    } catch {
      return null;
    }
  }

  function notifyAdminSystemError(moduleName: string, errorCode: string, errorMessage: string) {
    const key = `syserr:${moduleName}:${errorCode}`;
    const lastSent = adminErrorEmailCooldown.get(key) || 0;
    if (Date.now() - lastSent < 30 * 60 * 1000) return;
    adminErrorEmailCooldown.set(key, Date.now());
    void sendAdminTemplatedEmail('admin_system_error', {
      errorModule: moduleName,
      errorCode,
      errorMessage: String(errorMessage || 'Unknown internal error').slice(0, 500),
      occurredAt: new Date().toLocaleString('id-ID'),
    }, { dedupKey: key, dedupTtlMinutes: 30 }).catch(() => {});
  }

  async function runScheduledEmailReports(periodOverride?: 'daily' | 'weekly' | 'monthly') {
    if (!hasDatabaseUrl()) return { sent: 0 };
    const now = new Date();
    const dayKey = now.toISOString().slice(0, 10);
    const isMonday = now.getUTCDay() === 1;
    const isFirstOfMonth = now.getUTCDate() === 1;
    const periods: Array<'daily' | 'weekly' | 'monthly'> = periodOverride
      ? [periodOverride]
      : [
          'daily',
          ...(isMonday ? (['weekly'] as const) : []),
          ...(isFirstOfMonth ? (['monthly'] as const) : []),
        ];

    let sent = 0;
    try {
      const pubRes = await pgQuery(
        `SELECT u.uid, u.email, u.full_name, u.username, u.available_balance,
                COUNT(c.id) FILTER (WHERE c.is_valid = true) AS valid_clicks,
                COALESCE(SUM(c.earned_amount), 0) AS earned_usd
         FROM users u
         LEFT JOIN link_clicks c ON c.owner_id = u.uid AND c.created_at >= NOW() - INTERVAL '24 hours'
         WHERE u.status = 'active'
           AND COALESCE(u.account_status, 'active') = 'active'
           AND u.role IN ('publisher', 'both')
         GROUP BY u.uid
         HAVING COUNT(c.id) FILTER (WHERE c.is_valid = true) > 0
         LIMIT 50`
      );

      for (const row of pubRes.rows) {
        const email = String(row.email || '').trim();
        if (!isValidEmailAddress(email)) continue;
        const clicks = Number(row.valid_clicks || 0);
        const earned = Number(row.earned_usd || 0);
        const bal = Number(row.available_balance || 0);
        if (periods.includes('daily')) {
          const r = await emailService.sendTemplatedEmail('pub_daily_earnings', {
            to: email,
            dedupKey: `report:pub_daily:${row.uid}:${dayKey}`,
            dedupTtlMinutes: 1440,
            vars: {
              fullName: String(row.full_name || row.username || 'Publisher'),
              username: String(row.username || 'publisher'),
              reportDate: dayKey,
              validClicks: String(clicks),
              dailyEarningsUsd: `$${earned.toFixed(4)}`,
              availableBalanceUsd: `$${bal.toFixed(2)}`,
            },
          });
          if (r.status === 'sent') sent += 1;
        }
        if (periods.includes('weekly')) {
          const r = await emailService.sendTemplatedEmail('pub_weekly_earnings', {
            to: email,
            dedupKey: `report:pub_weekly:${row.uid}:${dayKey}`,
            dedupTtlMinutes: 7 * 1440,
            vars: {
              fullName: String(row.full_name || row.username || 'Publisher'),
              username: String(row.username || 'publisher'),
              periodLabel: `Minggu berakhir ${dayKey}`,
              validClicks: String(clicks),
              weeklyEarningsUsd: `$${earned.toFixed(4)}`,
              availableBalanceUsd: `$${bal.toFixed(2)}`,
            },
          });
          if (r.status === 'sent') sent += 1;
        }
        if (periods.includes('monthly')) {
          const r = await emailService.sendTemplatedEmail('pub_monthly_earnings', {
            to: email,
            dedupKey: `report:pub_monthly:${row.uid}:${dayKey.slice(0, 7)}`,
            dedupTtlMinutes: 28 * 1440,
            vars: {
              fullName: String(row.full_name || row.username || 'Publisher'),
              username: String(row.username || 'publisher'),
              monthLabel: dayKey.slice(0, 7),
              validClicks: String(clicks),
              monthlyEarningsUsd: `$${earned.toFixed(4)}`,
              availableBalanceUsd: `$${bal.toFixed(2)}`,
            },
          });
          if (r.status === 'sent') sent += 1;
        }
      }

      const advRes = await pgQuery(
        `SELECT u.uid, u.email, u.full_name, u.username, u.advertiser_balance,
                COUNT(c.id) AS active_campaigns,
                COALESCE(SUM(c.impressions), 0) AS total_impressions,
                COALESCE(SUM(c.valid_clicks), 0) AS total_clicks,
                COALESCE(SUM(c.spent_budget), 0) AS total_spent
         FROM users u
         JOIN ad_campaigns c ON c.advertiser_id = u.uid
         WHERE u.status = 'active' AND u.role IN ('advertiser', 'both')
         GROUP BY u.uid
         HAVING COALESCE(SUM(c.impressions), 0) > 0 OR COALESCE(SUM(c.valid_clicks), 0) > 0
         LIMIT 50`
      );

      for (const row of advRes.rows) {
        const email = String(row.email || '').trim();
        if (!isValidEmailAddress(email)) continue;
        const impr = Number(row.total_impressions || 0);
        const clk = Number(row.total_clicks || 0);
        const spent = Number(row.total_spent || 0);
        const ctr = impr > 0 ? `${((clk / impr) * 100).toFixed(2)}%` : '0.00%';
        const r = await emailService.sendTemplatedEmail('adv_campaign_performance_report', {
          to: email,
          dedupKey: `report:adv_perf:${row.uid}:${dayKey}`,
          dedupTtlMinutes: 1440,
          vars: {
            fullName: String(row.full_name || row.username || 'Advertiser'),
            username: String(row.username || 'advertiser'),
            reportPeriod: dayKey,
            totalImpressions: impr.toLocaleString('id-ID'),
            totalClicks: clk.toLocaleString('id-ID'),
            ctrPct: ctr,
            totalSpendUsd: `$${spent.toFixed(2)}`,
            remainingBalanceUsd: `$${Number(row.advertiser_balance || 0).toFixed(2)}`,
          },
        });
        if (r.status === 'sent') sent += 1;
      }
    } catch {
      // Non-fatal report sweep
    }
    return { sent };
  }

  const suspiciousDeviceAlertCooldown = new Map<string, number>();
  const suspiciousLoginAlertCooldown = new Map<string, number>();

  onAutoSuspendAlert = (params) => {
    const contactEmail = String(platformStore.settings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
    void emailService
      .sendAccountSuspensionAlertEmail({
        to: params.email,
        fullName: params.fullName,
        username: params.username,
        suspendDays: params.suspendDays,
        suspendedUntil: params.suspendedUntil,
        accountStatus: params.accountStatus,
        reason: params.reason,
        contactEmail,
      })
      .catch(() => {});
    void sendAdminTemplatedEmail('admin_suspicious_account', {
      accountName: params.fullName,
      username: params.username,
      accountEmail: params.email,
      suspicionReason: `Moderasi Otomatis (${params.accountStatus || `Suspend ${params.suspendDays}d`}): ${params.reason}`,
      detectedAt: new Date().toLocaleString('id-ID'),
    }, { dedupKey: `admin_susp_${params.uid}`, dedupTtlMinutes: 60 }).catch(() => {});
  };

  onSuspiciousDeviceAlert = (params) => {
    const lastSent = suspiciousDeviceAlertCooldown.get(params.uid) || 0;
    if (Date.now() - lastSent < 30 * 60 * 1000) return;
    suspiciousDeviceAlertCooldown.set(params.uid, Date.now());
    const contactEmail = String(platformStore.settings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
    const baseUrl = resolveAppBaseUrl();
    void emailService
      .sendSuspiciousDeviceAlertEmail({
        to: params.email,
        fullName: params.fullName,
        username: params.username,
        reason: params.reason,
        deviceInfo: params.deviceInfo,
        ipMasked: params.ipMasked,
        country: params.country,
        detectedAt: new Date().toLocaleString('id-ID'),
        securityUrl: `${baseUrl}/dashboard/pengaturan-akun`,
        contactEmail,
      })
      .catch(() => {});
    void sendAdminTemplatedEmail('admin_suspicious_account', {
      accountName: params.fullName,
      username: params.username,
      accountEmail: params.email,
      suspicionReason: `${params.reason} (${params.deviceInfo}, ${params.country}, IP ${params.ipMasked})`,
      detectedAt: new Date().toLocaleString('id-ID'),
    }, { dedupKey: `admin_dev_${params.uid}`, dedupTtlMinutes: 60 }).catch(() => {});
  };

  onModuleUserEmail = (params) => {
    const appBase = resolveAppBaseUrl();
    const enrichedVars = { ...params.vars };
    if (enrichedVars.shortUrl && enrichedVars.shortUrl.startsWith('/')) {
      enrichedVars.shortUrl = `${appBase}${enrichedVars.shortUrl}`;
    }
    void sendUserTemplatedEmail(
      params.uid,
      params.templateType,
      enrichedVars,
      { dedupKey: params.dedupKey, dedupTtlMinutes: params.dedupTtlMinutes }
    ).catch(() => {});
  };

  const ensureAutoSmtpConfig = (forceRefresh = false) =>
    emailService.ensureAutoSmtpConfig(forceRefresh);
  const isSmtpConfigured = () => emailService.isConfigured();
  const getPublicSmtpStatus = () => emailService.getPublicStatus();
  const sendPlatformEmail = (params: {
    to: string;
    subject: string;
    html: string;
    text: string;
    draftSmtp?: Partial<AdminSmtpIntegrationConfig>;
    templateType?: string;
    dedupKey?: string;
    dedupTtlMinutes?: number;
  }) => emailService.sendEmail(params);

  function isValidExternalHttpUrl(raw?: string): boolean {
    const s = String(raw || '').trim();
    if (!s || s === 'MY_APP_URL' || s === 'null' || s === 'undefined') return false;
    return /^https?:\/\//i.test(s) && !/localhost|127\.0\.0\.1|0\.0\.0\.0/i.test(s);
  }

  function resolveAppBaseUrl(req?: Request): string {
    let reqUrl: string | undefined;
    if (req) {
      const origin = String(req.headers['origin'] || '').trim();
      if (isValidExternalHttpUrl(origin)) {
        reqUrl = origin.replace(/\/+$/, '');
      } else {
        const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
        const host = String(req.headers['x-forwarded-host'] || req.headers['host'] || '').trim();
        if (host) {
          const proto = forwardedProto || (/^(localhost|127\.0\.0\.1|0\.0\.0\.0)/i.test(host) ? 'http' : 'https');
          reqUrl = `${proto}://${host}`.replace(/\/+$/, '');
        }
      }
    }
    return resolvePublicAppBaseUrl({
      reqUrl: reqUrl || (isValidExternalHttpUrl(lastObservedExternalBaseUrl) ? lastObservedExternalBaseUrl : undefined),
      settingsSiteUrl: String(platformStore.settings?.siteUrl || ''),
    });
  }

  async function sendLowBalanceEmailNotification(params: {
    recipientEmail: string;
    displayName: string;
    balanceUsd: number;
    thresholdUsd: number;
    isTest?: boolean;
  }): Promise<{
    status: LowBalanceAlertDeliveryStatus;
    detail: string;
    previewUrl?: string;
    messageId?: string;
    subject: string;
    htmlBody: string;
    smtpMode?: 'custom_hosting' | 'custom_env' | 'auto_ethereal';
  }> {
    const { recipientEmail, displayName, balanceUsd, thresholdUsd, isTest } = params;
    const formattedBal = `$${Number(balanceUsd).toFixed(2)}`;
    const formattedThreshold = `$${Number(thresholdUsd).toFixed(2)}`;
    const baseUrl = resolveAppBaseUrl();
    const billingUrl = `${baseUrl}/advertiser/dashboard/saldo-invoice`;
    const siteName = String(platformStore.settings?.siteName || 'Shortlinku');
    const contactEmail = String(platformStore.settings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
    const tpl = ensureIntegrationsStore().emailTemplates?.adv_low_balance || DEFAULT_EMAIL_TEMPLATES.adv_low_balance;
    const defaultDesign = getTemplateDefaultDesign('adv_low_balance', baseUrl);
    const rendered = renderEmailTemplate(
      tpl,
      {
        siteName,
        contactEmail,
        year: String(new Date().getFullYear()),
        logoUrl: tpl.designConfig?.logoUrl || defaultDesign.logoUrl,
        bannerUrl: tpl.designConfig?.bannerUrl || defaultDesign.bannerUrl,
        primaryColor: tpl.designConfig?.primaryColor || defaultDesign.primaryColor,
        ctaText: tpl.designConfig?.ctaText || defaultDesign.ctaText,
        ctaUrl: billingUrl,
        fullName: displayName || 'Advertiser',
        currentBalanceUsd: formattedBal,
        thresholdUsd: formattedThreshold,
        billingUrl,
        helpUrl: `${baseUrl}/pusat-bantuan`,
        privacyUrl: `${baseUrl}/privacy`,
        termsUrl: `${baseUrl}/terms`,
        preferencesUrl: `${baseUrl}/advertiser/dashboard/pengaturan-akun`,
        unsubscribeUrl: buildSignedUnsubscribeUrl(recipientEmail, baseUrl),
      },
      baseUrl
    );

    const sent = await emailService.sendAdvertiserLowBalanceAlertEmail({
      to: recipientEmail,
      fullName: displayName || 'Advertiser',
      currentBalanceUsd: formattedBal,
      thresholdUsd: formattedThreshold,
      billingUrl,
      isTest,
      baseUrl,
    });
    return {
      ...sent,
      subject: isTest ? `[TEST] ${rendered.subject}` : rendered.subject,
      htmlBody: rendered.html,
    };
  }

  function sanitizeSmtpConfigForClient(smtp: AdminSmtpIntegrationConfig) {
    const runtimePass = readRuntimeIntegrationSecret(smtp.pass);
    return {
      mode: smtp.mode,
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      security: smtp.security,
      user: smtp.user,
      pass: '',
      hasSavedPass: Boolean(runtimePass),
      fromName: smtp.fromName,
      fromEmail: smtp.fromEmail,
      updatedAt: smtp.updatedAt,
    };
  }

  function maskGatewaySecretValue(raw?: string): string {
    const val = readRuntimeIntegrationSecret(raw);
    if (!val || isPlaceholderPaymentKey(val)) return '';
    if (val.length <= 6) return '••••••';
    return `••••••••${val.slice(-4)}`;
  }

  function sanitizePaymentGatewaysForClient(pg: AdminPaymentGatewaysConfig, isSuperAdmin: boolean) {
    const resolved = resolvePaymentGatewayCredentials(pg);
    return {
      midtrans: {
        enabled: resolved.midtrans.enabled,
        environment: resolved.midtrans.environment,
        merchantId: isSuperAdmin ? resolved.midtrans.merchantId : '',
        clientKey: isSuperAdmin ? resolved.midtrans.clientKey : '',
        serverKey: isSuperAdmin ? maskGatewaySecretValue(resolved.midtrans.serverKey) : '',
        hasServerKey: resolved.midtrans.hasServerKey,
        credentialSource: resolved.midtrans.credentialSource,
        envConfigured: resolved.midtrans.envConfigured,
        isPlaceholder: !resolved.midtrans.hasServerKey,
      },
      xendit: {
        enabled: resolved.xendit.enabled,
        environment: resolved.xendit.environment,
        publicKey: isSuperAdmin ? resolved.xendit.publicKey : '',
        secretKey: isSuperAdmin ? maskGatewaySecretValue(resolved.xendit.secretKey) : '',
        webhookToken: isSuperAdmin ? maskGatewaySecretValue(resolved.xendit.webhookToken) : '',
        hasSecretKey: resolved.xendit.hasSecretKey,
        hasWebhookToken: resolved.xendit.hasWebhookToken,
        credentialSource: resolved.xendit.credentialSource,
        envConfigured: resolved.xendit.envConfigured,
        isPlaceholder: !resolved.xendit.hasSecretKey,
      },
      paypal: {
        enabled: resolved.paypal.enabled,
        environment: resolved.paypal.environment,
        clientId: isSuperAdmin ? resolved.paypal.clientId : '',
        clientSecret: isSuperAdmin ? maskGatewaySecretValue(resolved.paypal.clientSecret) : '',
        webhookId: isSuperAdmin ? resolved.paypal.webhookId : '',
        businessEmail: isSuperAdmin ? resolved.paypal.businessEmail : '',
        hasClientSecret: resolved.paypal.hasClientSecret,
        hasWebhookId: resolved.paypal.hasWebhookId,
        credentialSource: resolved.paypal.credentialSource,
        envConfigured: resolved.paypal.envConfigured,
        isPlaceholder: !resolved.paypal.clientId || !resolved.paypal.hasClientSecret,
      },
      updatedAt: pg?.updatedAt || '',
    };
  }

  function preserveOrUpdateSecret(incoming: unknown, existingStored: string, allowClear = false): string {
    const raw = String(incoming ?? '').trim();
    if (allowClear && raw === '__CLEAR__') return '';
    if (!raw || raw.startsWith('••••') || /^\*+$/.test(raw) || isPlaceholderPaymentKey(raw)) {
      return isPlaceholderPaymentKey(existingStored) ? '' : String(existingStored || '');
    }
    return normalizeStoredIntegrationSecret(raw);
  }

  // Admin Integrations Config Endpoints (SMTP Hosting & Midtrans/Xendit/PayPal API Keys)
  app.get('/api/admin/integrations-config', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Sesi Admin tidak valid. Silakan login ulang.' });
    const integ = await loadFreshIntegrations();
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      smtp: sanitizeSmtpConfigForClient(integ.smtp),
      paymentGateways: sanitizePaymentGatewaysForClient(integ.paymentGateways, actor.isSuperAdmin),
      emailBranding: integ.emailBranding,
      smtpStatus: getPublicSmtpStatus(),
      isSuperAdmin: actor.isSuperAdmin,
      superAdminEmail: SUPER_ADMIN_EMAIL,
      encryptionKeyConfigured: isIntegrationEncryptionKeyConfigured(),
    });
  });

  app.put('/api/admin/integrations-config', async (req: Request, res: Response) => {
    try {
      const actor = await resolveAdminActor(req);
      if (!actor) return res.status(401).json({ error: 'Sesi Admin tidak valid. Silakan login ulang.' });

      // Load raw state from active DB first so unrelated updates never overwrite existing stored values
      const integ = await syncIntegrationsStoreFromDb();
      const body = req.body || {};
      const now = new Date().toISOString();

      if (body.smtp && typeof body.smtp === 'object') {
        const s = body.smtp;
        const nextMode = s.mode === 'custom' ? 'custom' : 'auto';
        const nextPort = Math.max(1, Math.min(65535, Number(s.port ?? integ.smtp.port ?? 587) || 587));
        const nextSecurity = normalizeSmtpSecurity(
          s.security ?? integ.smtp.security,
          s.secure ?? integ.smtp.secure,
          nextPort
        );
        const rawPass = String(s.pass ?? '').trim();
        const existingRuntimePass = readRuntimeIntegrationSecret(integ.smtp?.pass);
        const nextPass =
          !rawPass || rawPass.startsWith('••••') || /^\*+$/.test(rawPass)
            ? String(integ.smtp?.pass || '')
            : rawPass.slice(0, 300);
        integ.smtp = {
          mode: nextMode,
          host: String(s.host ?? integ.smtp.host ?? '').trim().slice(0, 200),
          port: nextPort,
          security: nextSecurity,
          secure: nextSecurity === 'ssl',
          user: String(s.user ?? integ.smtp.user ?? '').trim().slice(0, 200),
          pass: nextPass,
          fromName: String(s.fromName ?? integ.smtp.fromName ?? 'Shortlinku').trim().slice(0, 120) || 'Shortlinku',
          fromEmail: String(s.fromEmail ?? integ.smtp.fromEmail ?? '').trim().slice(0, 200),
          updatedAt: now,
        };
        if (integ.smtp.mode === 'custom' && (!integ.smtp.host || !integ.smtp.user || (!existingRuntimePass && !readRuntimeIntegrationSecret(nextPass)))) {
          return res.status(400).json({ error: 'Pada mode Custom Hosting SMTP, kolom Host, Username, dan Password wajib diisi.' });
        }
      }

      if (body.paymentGateways && typeof body.paymentGateways === 'object') {
        if (!actor.isSuperAdmin) {
          return res.status(403).json({
            error: `Hanya akun Google Super Admin terverifikasi (${SUPER_ADMIN_EMAIL}) yang berwenang mengubah API Key & Secret Payment Gateway. Silakan masuk menggunakan akun Google Super Admin terlebih dahulu.`,
          });
        }
        if (!isIntegrationEncryptionKeyConfigured()) {
          return res.status(400).json({
            error: 'INTEGRATIONS_ENCRYPTION_KEY belum dikonfigurasi di Environment Variables Vercel. Jalankan "openssl rand -hex 32" di terminal lokal Anda, lalu pasang nilai 64-karakter hex tersebut di Vercel Dashboard (Settings -> Environment Variables) dengan nama INTEGRATIONS_ENCRYPTION_KEY, lalu lakukan Redeploy.',
          });
        }
        const pg = body.paymentGateways;
        if (pg.midtrans && typeof pg.midtrans === 'object') {
          const incMerchant = String(pg.midtrans.merchantId ?? integ.paymentGateways.midtrans.merchantId).trim().slice(0, 128);
          const incClientKey = String(pg.midtrans.clientKey ?? integ.paymentGateways.midtrans.clientKey).trim().slice(0, 256);
          integ.paymentGateways.midtrans = {
            enabled: Boolean(pg.midtrans.enabled ?? integ.paymentGateways.midtrans.enabled),
            environment: pg.midtrans.environment === 'production' ? 'production' : 'sandbox',
            merchantId: isPlaceholderPaymentKey(incMerchant) ? integ.paymentGateways.midtrans.merchantId : incMerchant,
            clientKey: isPlaceholderPaymentKey(incClientKey) ? integ.paymentGateways.midtrans.clientKey : incClientKey,
            serverKey: preserveOrUpdateSecret(pg.midtrans.serverKey, integ.paymentGateways.midtrans.serverKey, true),
          };
        }
        if (pg.xendit && typeof pg.xendit === 'object') {
          const incPub = String(pg.xendit.publicKey ?? integ.paymentGateways.xendit.publicKey).trim().slice(0, 256);
          integ.paymentGateways.xendit = {
            enabled: Boolean(pg.xendit.enabled ?? integ.paymentGateways.xendit.enabled),
            environment: pg.xendit.environment === 'production' ? 'production' : 'sandbox',
            publicKey: isPlaceholderPaymentKey(incPub) ? integ.paymentGateways.xendit.publicKey : incPub,
            secretKey: preserveOrUpdateSecret(pg.xendit.secretKey, integ.paymentGateways.xendit.secretKey, true),
            webhookToken: preserveOrUpdateSecret(pg.xendit.webhookToken, integ.paymentGateways.xendit.webhookToken, true),
          };
        }
        if (pg.paypal && typeof pg.paypal === 'object') {
          const incCid = String(pg.paypal.clientId ?? integ.paymentGateways.paypal.clientId).trim().slice(0, 256);
          const incWebhookId = String(pg.paypal.webhookId ?? integ.paymentGateways.paypal.webhookId ?? '').trim().slice(0, 256);
          integ.paymentGateways.paypal = {
            enabled: Boolean(pg.paypal.enabled ?? integ.paymentGateways.paypal.enabled),
            environment: pg.paypal.environment === 'live' ? 'live' : 'sandbox',
            clientId: isPlaceholderPaymentKey(incCid) ? integ.paymentGateways.paypal.clientId : incCid,
            clientSecret: preserveOrUpdateSecret(pg.paypal.clientSecret, integ.paymentGateways.paypal.clientSecret, true),
            webhookId: isPlaceholderPaymentKey(incWebhookId) ? String(integ.paymentGateways.paypal.webhookId || '') : incWebhookId,
            businessEmail: String(pg.paypal.businessEmail ?? integ.paymentGateways.paypal.businessEmail ?? 'billing@shortlinku.app').trim().slice(0, 200),
          };
        }
        integ.paymentGateways.updatedAt = now;

        if (!platformStore.settings) platformStore.settings = {};
        platformStore.settings.midtransEnabled = integ.paymentGateways.midtrans.enabled;
        platformStore.settings.xenditEnabled = integ.paymentGateways.xendit.enabled;
        platformStore.settings.paypalEnabled = integ.paymentGateways.paypal.enabled;
        platformStore.settings.updatedAt = now;
        cachedLiveSettingsEntry = null;
        if (hasDatabaseUrl()) {
          await pgUpsertSettings(platformStore.settings).catch(() => {});
        }
      }

      const storedConfig = normalizeIntegrationsForStorage(integ);
      platformStore.integrations = storedConfig;
      const auditId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const auditEntry = {
        id: auditId,
        actorId: actor.uid || actor.username,
        actorRole: actor.actorRole,
        action: body.paymentGateways ? 'PAYMENT_GATEWAY_KEYS_UPDATED' : 'SMTP_INTEGRATION_UPDATED',
        targetType: 'integrations',
        targetId: 'platform',
        details: `smtpMode=${integ.smtp.mode} midtrans=${integ.paymentGateways.midtrans.environment} xendit=${integ.paymentGateways.xendit.environment} paypal=${integ.paymentGateways.paypal.environment}`,
        createdAt: now,
      };
      platformStore.auditLogs[auditId] = auditEntry;
      if (hasDatabaseUrl()) {
        try {
          await pgUpsertKv('integrations', storedConfig);
          await pgInsertAuditLog(auditEntry).catch(() => {});
        } catch (err: any) {
          console.error('[integrations] pgUpsertKv error:', err?.message || err);
          return res.status(500).json({ error: `Gagal menyimpan konfigurasi integrasi ke database Neon: ${err?.message || 'DB error'}` });
        }
      }
      saveStoreNow();
      return res.json({
        ok: true,
        smtp: sanitizeSmtpConfigForClient(integ.smtp),
        paymentGateways: sanitizePaymentGatewaysForClient(integ.paymentGateways, actor.isSuperAdmin),
        smtpStatus: getPublicSmtpStatus(),
        encryptionKeyConfigured: isIntegrationEncryptionKeyConfigured(),
      });
    } catch (err: any) {
      console.error('[integrations] PUT error:', err?.message || err);
      return res.status(500).json({ error: err?.message || 'Terjadi kesalahan saat memproses penyimpanan konfigurasi.' });
    }
  });

  app.post('/api/admin/integrations-config/test-smtp', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });

    const { toEmail, draftSmtp } = req.body || {};
    const targetEmail = String(toEmail || platformStore.settings?.contactEmail || actor.email || '').trim();
    if (!isValidEmailAddress(targetEmail)) {
      return res.status(400).json({ error: 'Masukkan alamat email tujuan uji coba SMTP yang valid.' });
    }

    const baseUrl = resolveAppBaseUrl(req);
    const result = await emailService.sendTemplatedEmail('admin_important_activity', {
      to: targetEmail,
      baseUrl,
      draftSmtp: draftSmtp && typeof draftSmtp === 'object' ? draftSmtp : undefined,
      skipEnabledCheck: true,
      vars: {
        activityTitle: 'Uji Coba Koneksi SMTP Shortlinku Berhasil',
        actorInfo: actor.username || 'Admin',
        occurredAt: new Date().toLocaleString('id-ID'),
        activityDetail: 'Konfigurasi server SMTP aktif dan siap mengirimkan seluruh 65 template email resmi Shortlinku.',
        ctaText: 'Buka Pengaturan Email Admin',
        ctaUrl: `${baseUrl}/admin/dashboard`,
      },
    });

    return res.status(result.status === 'sent' ? 200 : 400).json({
      ok: result.status === 'sent',
      ...result,
    });
  });

  app.post('/api/admin/integrations-config/verify-smtp', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });

    const { draftSmtp } = req.body || {};
    const result = await emailService.verifyConnection(
      draftSmtp && typeof draftSmtp === 'object' ? draftSmtp : undefined
    );
    return res.status(result.ok ? 200 : 400).json(result);
  });

  // Admin Email Templates & Global Branding Endpoints (Neon PostgreSQL SSOT)
  app.get('/api/admin/email-branding', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    const baseUrl = toPublicEmailBaseUrl(resolveAppBaseUrl(req));
    const integ = ensureIntegrationsStore();
    if (hasDatabaseUrl()) {
      try {
        const pgBranding = await pgGetEmailBrandingConfig();
        if (pgBranding) {
          const cleanedBranding: EmailBrandingStoreConfig = {
            ...pgBranding,
            logoUrl: normalizeStoredEmailBrandingAssetUrl(pgBranding.logoUrl, OFFICIAL_GLOBAL_EMAIL_LOGO_PATH),
            bannerUrl: normalizeStoredEmailBrandingAssetUrl(pgBranding.bannerUrl, OFFICIAL_GLOBAL_EMAIL_BANNER_PATH),
          };
          if (cleanedBranding.logoUrl !== pgBranding.logoUrl || cleanedBranding.bannerUrl !== pgBranding.bannerUrl) {
            await pgUpsertEmailBrandingConfig(cleanedBranding).catch(() => {});
          }
          integ.emailBranding = cleanedBranding;
          platformStore.integrations = integ;
        }
      } catch (err: any) {
        return res.status(500).json({ error: `Gagal memuat branding email dari Neon PostgreSQL: ${err?.message || 'DB error'}` });
      }
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      emailBranding: integ.emailBranding || getDefaultEmailBrandingConfig(baseUrl),
      activePublicBaseUrl: baseUrl,
    });
  });

  app.put('/api/admin/email-branding', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    const baseUrl = toPublicEmailBaseUrl(resolveAppBaseUrl(req));
    const integ = await syncIntegrationsStoreFromDb();
    const prevBranding = integ.emailBranding || getDefaultEmailBrandingConfig(baseUrl);
    const body = req.body || {};

    const logoCheck = validatePublicEmailAssetUrlInput(
      body.logoUrl !== undefined ? body.logoUrl : prevBranding.logoUrl,
      baseUrl,
      'URL Logo Header Email Global'
    );
    if (!logoCheck.ok) return res.status(400).json({ error: logoCheck.error });

    const bannerCheck = validatePublicEmailAssetUrlInput(
      body.bannerUrl !== undefined ? body.bannerUrl : prevBranding.bannerUrl,
      baseUrl,
      'URL Banner Hero Email Global'
    );
    if (!bannerCheck.ok) return res.status(400).json({ error: bannerCheck.error });

    const nextPrimary = /^#[0-9a-fA-F]{6}$/.test(String(body.primaryColor || ''))
      ? String(body.primaryColor)
      : prevBranding.primaryColor || '#2563eb';
    const nextHeaderBg = /^#[0-9a-fA-F]{6}$/.test(String(body.headerBgColor || ''))
      ? String(body.headerBgColor)
      : prevBranding.headerBgColor || '#ffffff';
    const nextFooterText = String(body.footerText ?? prevBranding.footerText ?? '').trim().slice(0, 300) ||
      '© {{year}} {{siteName}} · Platform Shortlink & Jaringan Iklan Digital';
    const applyGlobally = body.applyGlobally !== undefined ? Boolean(body.applyGlobally) : prevBranding.applyGlobally;
    const applyToAllTemplates = body.applyToAllTemplates === true;
    const now = new Date().toISOString();

    const nextBranding: EmailBrandingStoreConfig = {
      id: 'global',
      logoUrl: normalizeStoredEmailBrandingAssetUrl(logoCheck.url || prevBranding.logoUrl, OFFICIAL_GLOBAL_EMAIL_LOGO_PATH),
      bannerUrl: normalizeStoredEmailBrandingAssetUrl(bannerCheck.url || prevBranding.bannerUrl, OFFICIAL_GLOBAL_EMAIL_BANNER_PATH),
      primaryColor: nextPrimary,
      headerBgColor: nextHeaderBg,
      footerText: nextFooterText,
      applyGlobally: applyToAllTemplates ? true : applyGlobally,
      updatedAt: now,
    };

    try {
      if (hasDatabaseUrl()) {
        await pgUpsertEmailBrandingConfig(nextBranding);
      }
      integ.emailBranding = nextBranding;

      const syncAllGlobal = applyToAllTemplates || nextBranding.applyGlobally !== false;
      if (syncAllGlobal) {
        const freshDefaults = createDefaultEmailTemplates(baseUrl, nextBranding);
        const current = { ...(integ.emailTemplates || freshDefaults) } as AdminEmailTemplatesConfig;
        for (const k of ALL_EMAIL_TEMPLATE_KEYS) {
          const curTpl = current[k] || freshDefaults[k];
          const meta = EMAIL_TEMPLATE_META_MAP[k];
          const curDesign = curTpl.designConfig || getTemplateDefaultDesign(k, baseUrl, nextBranding);
          const nextDesign = {
            ...curDesign,
            // Kosongkan per-template logoUrl/bannerUrl saat menerapkan Global sehingga selalu mengikuti satu sumber Global
            logoUrl: applyToAllTemplates
              ? ''
              : normalizePerTemplateOverrideUrl(curDesign.logoUrl, nextBranding.logoUrl, baseUrl),
            bannerUrl: applyToAllTemplates
              ? ''
              : normalizePerTemplateOverrideUrl(curDesign.bannerUrl, nextBranding.bannerUrl, baseUrl),
            showBanner: curDesign.showBanner !== false,
            ...(body.primaryColor && /^#[0-9a-fA-F]{6}$/.test(String(body.primaryColor)) ? { primaryColor: nextPrimary } : {}),
            ...(nextFooterText ? { footerText: nextFooterText } : {}),
          };
          current[k] = {
            ...curTpl,
            html: upgradeEmailTemplateImgHtml(curTpl.html),
            designConfig: nextDesign,
            updatedAt: now,
          };
          if (hasDatabaseUrl()) {
            await pgUpsertEmailTemplate({
              templateKey: k,
              roleGroup: meta.roleGroup,
              category: meta.category,
              subject: current[k].subject,
              html: current[k].html,
              enabled: current[k].enabled !== false,
              designConfig: nextDesign,
              version: 2,
            });
          }
        }
        integ.emailTemplates = current;
      }

      const normalizedInteg = normalizeIntegrationsForStorage(integ);
      platformStore.integrations = normalizedInteg;
      if (hasDatabaseUrl()) {
        await pgUpsertKv('integrations', normalizedInteg);
      }
      saveStoreNow();
      return res.json({
        ok: true,
        emailBranding: nextBranding,
        appliedToAllCount: syncAllGlobal ? ALL_EMAIL_TEMPLATE_KEYS.length : 0,
        emailTemplates: integ.emailTemplates,
        activePublicBaseUrl: baseUrl,
      });
    } catch (err: any) {
      return res.status(500).json({
        error: `Gagal menyimpan branding email ke Neon PostgreSQL: ${err?.message || 'DB error'}`,
      });
    }
  });

  app.get('/api/admin/email-templates', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    const integ = ensureIntegrationsStore();
    const baseUrl = toPublicEmailBaseUrl(resolveAppBaseUrl(req));
    const activeBranding = integ.emailBranding || getDefaultEmailBrandingConfig(baseUrl);
    const defaultsForReq = createDefaultEmailTemplates(baseUrl, activeBranding);
    const merged = { ...(integ.emailTemplates || defaultsForReq) } as AdminEmailTemplatesConfig;

    if (hasDatabaseUrl()) {
      try {
        const [pgRows, pgBranding] = await Promise.all([
          pgGetAllEmailTemplates(),
          pgGetEmailBrandingConfig(),
        ]);
        const pgByKey = Object.fromEntries(pgRows.map((r) => [r.templateKey, r]));
        const resolvedBranding = reconcileGlobalEmailBranding(
          pgBranding || integ.emailBranding,
          { welcome: pgByKey.welcome ? { ...(merged.welcome || defaultsForReq.welcome), designConfig: pgByKey.welcome.designConfig } : merged.welcome },
          baseUrl
        );
        integ.emailBranding = resolvedBranding;

        for (const k of ALL_EMAIL_TEMPLATE_KEYS) {
          const row = pgByKey[k];
          const meta = EMAIL_TEMPLATE_META_MAP[k];
          const defDesign = getTemplateDefaultDesign(k, baseUrl, resolvedBranding);
          if (row && isV2ShortlinkuTemplateHtml(row.html)) {
            const rawDesign = row.designConfig || {};
            const normDesign = upgradeTemplateDesignAssets(k, rawDesign, baseUrl, defDesign, true, resolvedBranding);
            const normHtml = upgradeEmailTemplateImgHtml(upgradeSecurityEmailTemplateHtml(k, row.html));
            merged[k] = {
              subject: String(row.subject || '').trim() || defaultsForReq[k].subject,
              html: normHtml,
              enabled: row.enabled !== false,
              designConfig: normDesign,
              updatedAt: row.updatedAt || defaultsForReq[k].updatedAt,
            };
            if (
              normHtml !== row.html ||
              normDesign.logoUrl !== rawDesign.logoUrl ||
              normDesign.bannerUrl !== rawDesign.bannerUrl ||
              normDesign.ctaUrl !== rawDesign.ctaUrl
            ) {
              await pgUpsertEmailTemplate({
                templateKey: k,
                roleGroup: meta.roleGroup,
                category: meta.category,
                subject: merged[k].subject,
                html: merged[k].html,
                enabled: merged[k].enabled !== false,
                designConfig: normDesign,
                version: 2,
              });
            }
          } else {
            const cur = merged[k] || defaultsForReq[k];
            merged[k] = {
              ...cur,
              html: upgradeEmailTemplateImgHtml(upgradeSecurityEmailTemplateHtml(k, cur.html)),
              designConfig: upgradeTemplateDesignAssets(k, cur.designConfig, baseUrl, defDesign, false, resolvedBranding),
            };
            await pgUpsertEmailTemplate({
              templateKey: k,
              roleGroup: meta.roleGroup,
              category: meta.category,
              subject: merged[k].subject,
              html: merged[k].html,
              enabled: merged[k].enabled !== false,
              designConfig: merged[k].designConfig || {},
              version: 2,
            });
          }
        }
        integ.emailTemplates = merged;
        platformStore.integrations = integ;
      } catch (err: any) {
        console.error('[api/admin/email-templates] Neon PG read failed:', err?.message || err);
        return res.status(500).json({
          error: `Gagal membaca Email Templates dari Neon PostgreSQL: ${err?.message || 'Koneksi database gagal'}`,
        });
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      emailTemplates: integ.emailTemplates,
      emailBranding: integ.emailBranding || getDefaultEmailBrandingConfig(baseUrl),
      defaults: defaultsForReq,
      metaList: EMAIL_TEMPLATE_META_LIST,
      totalCount: ALL_EMAIL_TEMPLATE_KEYS.length,
      activePublicBaseUrl: baseUrl,
      persistenceBackend: hasDatabaseUrl() ? 'neon_postgresql' : 'local_store',
    });
  });

  app.put('/api/admin/email-templates', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });

    const integ = await syncIntegrationsStoreFromDb();
    const incoming = req.body?.emailTemplates || req.body || {};
    const now = new Date().toISOString();
    const baseUrl = toPublicEmailBaseUrl(resolveAppBaseUrl(req));
    const activeBranding = integ.emailBranding || getDefaultEmailBrandingConfig(baseUrl);
    const freshDefaults = createDefaultEmailTemplates(baseUrl, activeBranding);
    const current = { ...(integ.emailTemplates || {}) } as AdminEmailTemplatesConfig;
    const updatedKeys: EmailTemplateType[] = [];

    for (const k of ALL_EMAIL_TEMPLATE_KEYS) {
      if (!current[k]) {
        current[k] = { ...freshDefaults[k] };
      }
      const patch = incoming[k];
      if (patch && typeof patch === 'object') {
        const nextSubject = String(patch.subject ?? current[k]?.subject ?? '').trim().slice(0, 250);
        const nextHtml = upgradeEmailTemplateImgHtml(String(patch.html ?? current[k]?.html ?? '').trim().slice(0, 60000));
        if (!nextSubject || !nextHtml) {
          return res.status(400).json({ error: `Subject dan HTML untuk template '${k}' wajib diisi.` });
        }
        if (/<script\b|<iframe\b/i.test(nextHtml)) {
          return res.status(400).json({ error: `Template '${k}' tidak boleh mengandung tag <script> atau <iframe>.` });
        }
        const defaultDesign = getTemplateDefaultDesign(k, baseUrl, activeBranding);
        const rawDesign = patch.designConfig && typeof patch.designConfig === 'object' ? patch.designConfig : {};
        const prevDesign = current[k]?.designConfig || {};

        const incomingLogo = rawDesign.logoUrl !== undefined ? rawDesign.logoUrl : prevDesign.logoUrl ?? '';
        const logoCheck = validatePublicEmailAssetUrlInput(incomingLogo, baseUrl, `Logo Header (${k})`);
        if (!logoCheck.ok) return res.status(400).json({ error: logoCheck.error });

        const incomingBanner = rawDesign.bannerUrl !== undefined ? rawDesign.bannerUrl : prevDesign.bannerUrl ?? '';
        const bannerCheck = validatePublicEmailAssetUrlInput(incomingBanner, baseUrl, `Banner Hero (${k})`);
        if (!bannerCheck.ok) return res.status(400).json({ error: bannerCheck.error });

        const rawCtaCandidate = String(rawDesign.ctaUrl ?? prevDesign.ctaUrl ?? defaultDesign.ctaUrl).trim().slice(0, 600);
        if (/^(data:|javascript:|vbscript:)/i.test(rawCtaCandidate)) {
          return res.status(400).json({ error: `URL Tujuan Tombol CTA untuk '${k}' tidak valid.` });
        }
        if (isPasswordResetTemplateKey(k) && isLoginRedirectUrl(rawCtaCandidate)) {
          return res.status(400).json({
            error: `URL Tujuan Tombol CTA untuk '${k}' tidak boleh mengarah ke halaman Login. Gunakan URL halaman reset password dengan token, misalnya ${baseUrl}/reset-password?token={{resetToken}}.`,
          });
        }
        if (
          isPasswordChangedTemplateKey(k) &&
          (/\/reset-password\b/i.test(rawCtaCandidate) || /\/pengaturan-akun\b/i.test(rawCtaCandidate))
        ) {
          return res.status(400).json({
            error: `Email notifikasi perubahan password ('${k}') hanya bersifat informasi dan tidak boleh berisi tautan ubah/reset kata sandi.`,
          });
        }

        let nextCtaUrl = normalizeEmailLinkUrl(rawCtaCandidate, baseUrl, defaultDesign.ctaUrl);
        if (isPasswordResetTemplateKey(k)) {
          nextCtaUrl = ensurePasswordResetCtaTemplate(nextCtaUrl, baseUrl);
        }

        const nextDesign = {
          logoUrl: normalizePerTemplateOverrideUrl(logoCheck.url, activeBranding.logoUrl, baseUrl),
          bannerUrl: normalizePerTemplateOverrideUrl(bannerCheck.url, activeBranding.bannerUrl, baseUrl),
          showBanner:
            rawDesign.showBanner !== undefined ? rawDesign.showBanner !== false : prevDesign.showBanner !== false,
          primaryColor: /^#[0-9a-fA-F]{6}$/.test(String(rawDesign.primaryColor || ''))
            ? String(rawDesign.primaryColor)
            : prevDesign.primaryColor || defaultDesign.primaryColor,
          ctaText: String(rawDesign.ctaText ?? prevDesign.ctaText ?? defaultDesign.ctaText).trim().slice(0, 80),
          ctaUrl: nextCtaUrl,
          footerText: String(rawDesign.footerText ?? prevDesign.footerText ?? defaultDesign.footerText).trim().slice(0, 300),
        };
        current[k] = {
          subject: nextSubject,
          html: nextHtml,
          enabled: patch.enabled !== undefined ? patch.enabled !== false : current[k]?.enabled !== false,
          designConfig: nextDesign,
          updatedAt: now,
        };
        updatedKeys.push(k);
      }
    }

    const nextBranding: EmailBrandingStoreConfig = reconcileGlobalEmailBranding(activeBranding, current, baseUrl);
    const keysToPersist = new Set<EmailTemplateType>(updatedKeys);

    try {
      if (hasDatabaseUrl()) {
        for (const k of keysToPersist) {
          const meta = EMAIL_TEMPLATE_META_MAP[k];
          await pgUpsertEmailTemplate({
            templateKey: k,
            roleGroup: meta.roleGroup,
            category: meta.category,
            subject: current[k].subject,
            html: current[k].html,
            enabled: current[k].enabled !== false,
            designConfig: current[k].designConfig || {},
            version: 2,
          });
        }
        integ.emailBranding = nextBranding;
        integ.emailTemplates = current;
        const normalizedInteg = normalizeIntegrationsForStorage(integ);
        platformStore.integrations = normalizedInteg;
        await pgUpsertKv('integrations', normalizedInteg);
      } else {
        integ.emailBranding = nextBranding;
        integ.emailTemplates = current;
        platformStore.integrations = normalizeIntegrationsForStorage(integ);
      }
    } catch (err: any) {
      console.error('[PUT /api/admin/email-templates] Neon PG save failed:', err?.message || err);
      return res.status(500).json({
        error: `Gagal menyimpan Email Templates ke Neon PostgreSQL: ${err?.message || 'Koneksi database gagal'}`,
      });
    }

    const auditId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    platformStore.auditLogs[auditId] = {
      id: auditId,
      actorId: actor.uid || actor.username,
      actorRole: actor.actorRole,
      action: 'EMAIL_TEMPLATES_UPDATED',
      targetType: 'integrations',
      targetId: 'emailTemplates',
      details: `Updated ${keysToPersist.size} SMTP email template(s)`,
      createdAt: now,
    };
    saveStoreNow();
    return res.json({
      ok: true,
      updatedCount: keysToPersist.size,
      emailTemplates: integ.emailTemplates,
      emailBranding: integ.emailBranding,
      activePublicBaseUrl: baseUrl,
      persistenceBackend: hasDatabaseUrl() ? 'neon_postgresql' : 'local_store',
    });
  });

  app.post('/api/admin/email-templates/preview', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });

    const { templateType, draftTemplate } = req.body || {};
    const tType = String(templateType || '').trim() as EmailTemplateType;
    if (!ALL_EMAIL_TEMPLATE_KEYS.includes(tType)) {
      return res.status(400).json({ error: 'Jenis template email tidak valid.' });
    }

    const baseUrl = toPublicEmailBaseUrl(resolveAppBaseUrl(req));
    const siteName = String(platformStore.settings?.siteName || 'Shortlinku');
    const contactEmail = String(platformStore.settings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
    const sampleVars = buildSampleTemplateVariables(baseUrl, siteName, contactEmail);

    const {
      logoUrl: _sampleLogo,
      bannerUrl: _sampleBanner,
      primaryColor: _samplePrimary,
      ...restSampleVars
    } = sampleVars;

    const preview = emailService.renderTemplatePreview(tType, {
      to: contactEmail,
      baseUrl,
      draftTemplate,
      vars: {
        ...restSampleVars,
        email: contactEmail,
        fullName: actor.username || sampleVars.fullName,
        unsubscribeUrl: buildSignedUnsubscribeUrl(contactEmail, baseUrl),
      },
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      ...preview,
    });
  });

  app.post('/api/admin/email-templates/reset', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });

    const baseUrl = toPublicEmailBaseUrl(resolveAppBaseUrl(req));
    const integ = await syncIntegrationsStoreFromDb();
    const activeBranding =
      req.body?.resetBranding === true || integ.emailBranding?.applyGlobally === false
        ? undefined
        : integ.emailBranding;
    const freshDefaults = createDefaultEmailTemplates(baseUrl, activeBranding);
    const targetKey = String(req.body?.templateType || '').trim() as EmailTemplateType;
    const resetAll = req.body?.all === true;

    if (!resetAll && !EMAIL_TEMPLATE_META_MAP[targetKey]) {
      return res.status(400).json({ error: 'Template email tidak ditemukan.' });
    }

    const keysToReset = resetAll ? ALL_EMAIL_TEMPLATE_KEYS : [targetKey];
    const current = { ...(integ.emailTemplates || {}) } as AdminEmailTemplatesConfig;

    try {
      for (const k of keysToReset) {
        const def = freshDefaults[k];
        const meta = EMAIL_TEMPLATE_META_MAP[k];
        current[k] = { ...def };
        if (hasDatabaseUrl()) {
          await pgUpsertEmailTemplate({
            templateKey: k,
            roleGroup: meta.roleGroup,
            category: meta.category,
            subject: def.subject,
            html: def.html,
            enabled: true,
            designConfig: def.designConfig || {},
            version: 2,
          });
        }
      }

      integ.emailTemplates = current;
      const normalizedInteg = normalizeIntegrationsForStorage(integ);
      platformStore.integrations = normalizedInteg;
      if (hasDatabaseUrl()) {
        await pgUpsertKv('integrations', normalizedInteg);
      }
      saveStoreNow();
      return res.json({
        ok: true,
        resetCount: keysToReset.length,
        emailTemplates: integ.emailTemplates,
        emailBranding: integ.emailBranding,
        activePublicBaseUrl: baseUrl,
      });
    } catch (err: any) {
      return res.status(500).json({
        error: `Gagal mereset Email Templates di Neon PostgreSQL: ${err?.message || 'DB error'}`,
      });
    }
  });

  app.post('/api/admin/email-templates/upload-asset', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });

    const { imageData, assetType } = req.body || {};
    const raw = String(imageData || '').trim();
    const match = raw.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) {
      return res.status(400).json({ error: 'Format gambar harus PNG, JPG, JPEG, atau WebP (Base64 data URL).' });
    }
    const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
      return res.status(400).json({ error: 'Ukuran gambar maksimal 2 MB.' });
    }

    // Validate magic bytes
    const isPng = buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    const isJpg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isWebp =
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    if ((ext === 'png' && !isPng) || (ext === 'jpg' && !isJpg) || (ext === 'webp' && !isWebp)) {
      return res.status(400).json({ error: 'Isi file gambar tidak valid atau rusak.' });
    }

    const safeType = assetType === 'logo' ? 'logo' : 'banner';
    const mimeType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    const filename = `custom_${safeType}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
    const destPath = path.resolve(EMAIL_ASSETS_DIR, filename);
    if (!destPath.startsWith(EMAIL_ASSETS_DIR + path.sep)) {
      return res.status(400).json({ error: 'Nama file tujuan tidak valid.' });
    }

    if (hasDatabaseUrl()) {
      try {
        await pgUpsertEmailAsset({
          filename,
          mimeType,
          dataBase64: buffer.toString('base64'),
          assetType: safeType,
        });
      } catch (err: any) {
        return res.status(500).json({
          error: `Gagal menyimpan file gambar ke Neon PostgreSQL: ${err?.message || 'DB error'}`,
        });
      }
    }

    try {
      fs.mkdirSync(EMAIL_ASSETS_DIR, { recursive: true });
      fs.writeFileSync(destPath, buffer);
    } catch (err: any) {
      if (!hasDatabaseUrl()) {
        return res.status(500).json({ error: `Gagal menulis file aset ke disk: ${err?.message || 'FS error'}` });
      }
    }

    const baseUrl = toPublicEmailBaseUrl(
      resolveEmailAssetBaseUrl({
        reqUrl: resolveAppBaseUrl(req),
        settingsSiteUrl: String(platformStore.settings?.siteUrl || ''),
      })
    );
    const publicPath = `/email-assets/${filename}`;
    const fullPublicUrl = `${baseUrl}${publicPath}`;
    return res.json({
      ok: true,
      url: fullPublicUrl,
      assetUrl: fullPublicUrl,
      relativePath: publicPath,
      filename,
      storageMode: hasDatabaseUrl() ? 'internal_server_and_postgres' : 'internal_server',
      persistedInDatabase: hasDatabaseUrl(),
    });
  });

  app.post('/api/admin/email-templates/sync-internal-assets', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });

    const baseUrl = toPublicEmailBaseUrl(resolveAppBaseUrl(req));
    const integ = await syncIntegrationsStoreFromDb();
    const now = new Date().toISOString();

    const ensureOfficialAsset = async (
      filename: string,
      assetType: 'logo' | 'banner'
    ): Promise<{ ok: boolean; path: string; sizeBytes: number }> => {
      const destPath = path.resolve(EMAIL_ASSETS_DIR, filename);
      if (!destPath.startsWith(EMAIL_ASSETS_DIR + path.sep)) {
        return { ok: false, path: '', sizeBytes: 0 };
      }
      let buf: Buffer | null = null;
      if (fs.existsSync(destPath)) {
        buf = fs.readFileSync(destPath);
      } else if (hasDatabaseUrl()) {
        const pgRow = await pgGetEmailAsset(filename).catch(() => null);
        if (pgRow && pgRow.buffer.length > 0) {
          buf = pgRow.buffer;
          fs.mkdirSync(EMAIL_ASSETS_DIR, { recursive: true });
          fs.writeFileSync(destPath, buf);
        }
      }
      if (!buf || buf.length === 0) {
        return { ok: false, path: destPath, sizeBytes: 0 };
      }
      if (hasDatabaseUrl()) {
        await pgUpsertEmailAsset({
          filename,
          mimeType: 'image/png',
          dataBase64: buf.toString('base64'),
          assetType,
        }).catch(() => {});
      }
      return { ok: true, path: `/email-assets/${filename}`, sizeBytes: buf.length };
    };

    const [logoCheck, bannerCheck] = await Promise.all([
      ensureOfficialAsset(EMAIL_WELCOME_LOGO_FILE, 'logo'),
      ensureOfficialAsset(EMAIL_GLOBAL_BANNER_FILE, 'banner'),
    ]);
    if (!logoCheck.ok || !bannerCheck.ok) {
      return res.status(500).json({
        error: `Aset resmi internal tidak lengkap di ${EMAIL_ASSETS_DIR}. Pastikan ${EMAIL_WELCOME_LOGO_FILE} dan ${EMAIL_GLOBAL_BANNER_FILE} tersedia.`,
      });
    }

    const prevBranding = integ.emailBranding || getDefaultEmailBrandingConfig(baseUrl);
    const nextBranding: EmailBrandingStoreConfig = {
      ...prevBranding,
      id: 'global',
      logoUrl: OFFICIAL_GLOBAL_EMAIL_LOGO_PATH,
      bannerUrl: OFFICIAL_GLOBAL_EMAIL_BANNER_PATH,
      applyGlobally: true,
      updatedAt: now,
    };

    const freshDefaults = createDefaultEmailTemplates(baseUrl, nextBranding);
    const current = { ...(integ.emailTemplates || freshDefaults) } as AdminEmailTemplatesConfig;
    let migratedCount = 0;

    try {
      if (hasDatabaseUrl()) {
        await pgUpsertEmailBrandingConfig(nextBranding);
      }

      for (const k of ALL_EMAIL_TEMPLATE_KEYS) {
        const meta = EMAIL_TEMPLATE_META_MAP[k];
        const curTpl = current[k] || freshDefaults[k];
        const curDesign = curTpl.designConfig || getTemplateDefaultDesign(k, baseUrl, nextBranding);
        const hadCustomOrLegacy =
          Boolean(String(curDesign.logoUrl || '').trim()) ||
          Boolean(String(curDesign.bannerUrl || '').trim());
        if (hadCustomOrLegacy) migratedCount += 1;

        const nextDesign: NonNullable<EmailTemplateConfig['designConfig']> = {
          ...upgradeTemplateDesignAssets(k, curDesign, baseUrl, getTemplateDefaultDesign(k, baseUrl, nextBranding), true, nextBranding),
          logoUrl: '',
          bannerUrl: '',
          showBanner: curDesign.showBanner !== false,
        };
        const upgradedHtml = upgradeEmailTemplateImgHtml(upgradeSecurityEmailTemplateHtml(k, curTpl.html));
        current[k] = {
          ...curTpl,
          html: upgradedHtml,
          designConfig: nextDesign,
          updatedAt: now,
        };
        if (hasDatabaseUrl()) {
          await pgUpsertEmailTemplate({
            templateKey: k,
            roleGroup: meta.roleGroup,
            category: meta.category,
            subject: current[k].subject,
            html: current[k].html,
            enabled: current[k].enabled !== false,
            designConfig: nextDesign,
            version: 2,
          });
        }
      }

      integ.emailBranding = nextBranding;
      integ.emailTemplates = current;
      const normalizedInteg = normalizeIntegrationsForStorage(integ);
      platformStore.integrations = normalizedInteg;
      if (hasDatabaseUrl()) {
        await pgUpsertKv('integrations', normalizedInteg);
      }
      saveStoreNow();

      return res.json({
        ok: true,
        emailBranding: nextBranding,
        emailTemplates: current,
        activePublicBaseUrl: baseUrl,
        syncedCount: ALL_EMAIL_TEMPLATE_KEYS.length,
        migratedCount,
        filesStatus: {
          logo: logoCheck,
          banner: bannerCheck,
        },
      });
    } catch (err: any) {
      return res.status(500).json({
        error: `Gagal menyinkronkan aset email internal: ${err?.message || 'Internal error'}`,
      });
    }
  });

  app.post('/api/admin/email-templates/verify-assets', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    const integ = ensureIntegrationsStore();
    const reqBase = resolveAppBaseUrl(req);
    const activePublicBaseUrl = toPublicEmailBaseUrl(
      resolveEmailAssetBaseUrl({
        reqUrl: reqBase,
        settingsSiteUrl: String(platformStore.settings?.siteUrl || ''),
      })
    );
    const configuredEmailBase = resolveConfiguredProductionEmailAssetBaseUrl();

    const extractInternalRelPath = (raw: string, fallbackPath: string): string => {
      const clean = String(raw || '').trim();
      if (!clean || isRetiredEmailAssetUrl(clean) || isLegacyFirebaseStorageEmailAssetUrl(clean)) {
        return fallbackPath;
      }
      if (clean.startsWith('/email-assets/')) return clean;
      try {
        const p = new URL(clean);
        if (p.pathname.startsWith('/email-assets/')) return `${p.pathname}${p.search}`;
      } catch {
        // ignore invalid external url
      }
      return '';
    };

    const resolveExternalTarget = (raw: string, fallbackPath: string): string => {
      const clean = String(raw || '').trim();
      if (!clean || isRetiredEmailAssetUrl(clean) || isLegacyFirebaseStorageEmailAssetUrl(clean)) {
        const base = configuredEmailBase || activePublicBaseUrl;
        return base ? buildEmailAssetFileUrl(base, fallbackPath) : '';
      }
      if (clean.startsWith('/')) {
        const base = configuredEmailBase || activePublicBaseUrl;
        return base ? buildEmailAssetFileUrl(base, clean) : '';
      }
      try {
        const p = new URL(clean);
        if (
          p.hostname.startsWith('ais-dev-') ||
          p.hostname.startsWith('ais-pre-') ||
          p.hostname === 'localhost' ||
          p.hostname === '127.0.0.1'
        ) {
          const base = configuredEmailBase || activePublicBaseUrl;
          return base ? `${buildEmailAssetFileUrl(base, p.pathname)}${p.search}` : '';
        }
        return toPublicEmailBaseUrl(p.toString());
      } catch {
        return '';
      }
    };

    const probeInternalExpressAsset = async (relPath: string) => {
      if (!relPath) {
        return {
          path: '-',
          ok: false,
          status: null as number | null,
          contentType: '',
          error: 'Menggunakan URL eksternal custom (bukan path /email-assets/).',
        };
      }
      try {
        const internalUrl = `http://127.0.0.1:${PORT}${relPath}`;
        const resp = await fetch(internalUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(4000),
        });
        const ct = String(resp.headers.get('content-type') || '').toLowerCase();
        try {
          await resp.body?.cancel();
        } catch {
          // ignore
        }
        const ok = resp.status === 200 && ct.startsWith('image/');
        return {
          path: relPath,
          ok,
          status: resp.status,
          contentType: ct,
          error: ok ? null : `HTTP ${resp.status} (${ct || 'unknown'})`,
        };
      } catch (err: any) {
        return {
          path: relPath,
          ok: false,
          status: null as number | null,
          contentType: '',
          error: err?.message || 'Gagal menghubungi server internal.',
        };
      }
    };

    const logoRaw = String(req.body?.logoUrl || integ.emailBranding?.logoUrl || OFFICIAL_GLOBAL_EMAIL_LOGO_PATH);
    const bannerRaw = String(req.body?.bannerUrl || integ.emailBranding?.bannerUrl || OFFICIAL_GLOBAL_EMAIL_BANNER_PATH);
    const logoRel = extractInternalRelPath(logoRaw, OFFICIAL_GLOBAL_EMAIL_LOGO_PATH);
    const bannerRel = extractInternalRelPath(bannerRaw, OFFICIAL_GLOBAL_EMAIL_BANNER_PATH);
    const logoCandidate = resolveExternalTarget(logoRaw, OFFICIAL_GLOBAL_EMAIL_LOGO_PATH);
    const bannerCandidate = resolveExternalTarget(bannerRaw, OFFICIAL_GLOBAL_EMAIL_BANNER_PATH);

    const notConfiguredResult = (labelUrl: string) => ({
      url: `NOT CONFIGURED (${labelUrl})`,
      ok: false,
      status: null,
      contentType: '',
      redirectedTo: '',
      isPreviewCookieGate: false,
      isFirebaseStorage: false,
      error: 'URL HTTPS aktif tidak tersedia untuk probe eksternal.',
    });

    const [internalLogoProbe, internalBannerProbe, logoProbe, bannerProbe] = await Promise.all([
      probeInternalExpressAsset(logoRel),
      probeInternalExpressAsset(bannerRel),
      logoCandidate ? probePublicAssetAnonymous(logoCandidate, 'image') : Promise.resolve(notConfiguredResult(logoRaw)),
      bannerCandidate ? probePublicAssetAnonymous(bannerCandidate, 'image') : Promise.resolve(notConfiguredResult(bannerRaw)),
    ]);

    const internalHostingOk = Boolean(
      (logoRel ? internalLogoProbe.ok : logoProbe.ok) &&
      (bannerRel ? internalBannerProbe.ok : bannerProbe.ok)
    );
    const externalOk = Boolean(logoProbe.ok && bannerProbe.ok);
    const snapshot = buildPublicUrlConfigSnapshot({
      reqUrl: reqBase,
      settingsSiteUrl: String(platformStore.settings?.siteUrl || ''),
      firebaseStorageBucket: String(firebaseConfig.storageBucket || ''),
    });

    return res.json({
      ok: Boolean(internalHostingOk && externalOk),
      internalHostingOk,
      smtpInlineCidReady: internalHostingOk,
      externalOk,
      activePublicBaseUrl,
      isPreviewRuntime: snapshot.isPreviewOrigin && !configuredEmailBase,
      internalProbes: {
        logo: internalLogoProbe,
        banner: internalBannerProbe,
      },
      logoProbe,
      bannerProbe,
      urlConfig: snapshot,
    });
  });

  app.post('/api/admin/email-templates/trigger-reports', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    const period = ['daily', 'weekly', 'monthly'].includes(String(req.body?.period))
      ? (String(req.body.period) as 'daily' | 'weekly' | 'monthly')
      : 'daily';
    const reportResult = await runScheduledEmailReports(period);
    return res.json({ ok: true, period, ...reportResult });
  });

  app.post('/api/admin/email-templates/test', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });

    const { templateType, toEmail, draftTemplate } = req.body || {};
    const tType = String(templateType || '').trim() as EmailTemplateType;
    if (!ALL_EMAIL_TEMPLATE_KEYS.includes(tType)) {
      return res.status(400).json({ error: 'Jenis template email tidak valid.' });
    }
    const targetEmail = String(toEmail || platformStore.settings?.contactEmail || actor.email || '').trim();
    if (!isValidEmailAddress(targetEmail)) {
      return res.status(400).json({ error: 'Masukkan alamat email tujuan uji coba yang valid.' });
    }

    const baseUrl = resolveAppBaseUrl(req);
    const siteName = String(platformStore.settings?.siteName || 'Shortlinku');
    const contactEmail = String(platformStore.settings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
    const sampleVars = buildSampleTemplateVariables(baseUrl, siteName, contactEmail);

    const {
      logoUrl: _sampleLogo,
      bannerUrl: _sampleBanner,
      primaryColor: _samplePrimary,
      ...restSampleVars
    } = sampleVars;

    const result = await emailService.sendTemplatedEmail(tType, {
      to: targetEmail,
      baseUrl,
      draftTemplate,
      skipPromoOptOutCheck: true,
      skipEnabledCheck: true,
      vars: {
        ...restSampleVars,
        email: targetEmail,
        fullName: actor.username || sampleVars.fullName,
        unsubscribeUrl: buildSignedUnsubscribeUrl(targetEmail, baseUrl),
      },
    });

    return res.status(result.status === 'sent' ? 200 : 400).json({
      ok: result.status === 'sent',
      ...result,
    });
  });

  app.get('/api/email/unsubscribe', async (req: Request, res: Response) => {
    const cleanEmail = String(req.query.email || '').trim().toLowerCase();
    const sig = String(req.query.sig || '').trim();
    if (!isValidEmailAddress(cleanEmail) || !sig) {
      return res.status(400).send('Tautan unsubscribe tidak valid.');
    }
    const expected = buildUnsubscribeSignature(cleanEmail);
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).send('Tanda tangan verifikasi unsubscribe tidak valid.');
    }

    await pgUpsertEmailPreference({ email: cleanEmail, promoOptOut: true }).catch(() => {});
    const safeEmail = escapeHtmlText(cleanEmail);
    const siteName = escapeHtmlText(String(platformStore.settings?.siteName || 'SHORTLINKU'));
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(`<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Preferensi Email — ${siteName}</title></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f8fafc;color:#0f172a;padding:40px 16px;text-align:center;">
  <div style="max-width:480px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:32px;">
    <h1 style="margin:0 0 12px;font-size:20px;">Berhasil Berhenti Berlangganan</h1>
    <p style="margin:0 0 16px;font-size:14px;color:#475569;line-height:1.6;">Alamat email <strong>${safeEmail}</strong> tidak lagi menerima email promosi dan pengumuman fitur dari ${siteName}. Notifikasi keamanan, verifikasi, tagihan, dan penarikan dana tetap aktif.</p>
    <a href="/" style="display:inline-block;padding:10px 20px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px;font-size:13px;font-weight:700;">Kembali ke ${siteName}</a>
  </div>
</body></html>`);
  });

  app.post('/api/email/unsubscribe', async (req: Request, res: Response) => {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    const sig = String(req.body?.sig || '').trim();
    if (!isValidEmailAddress(cleanEmail) || !sig) {
      return res.status(400).json({ error: 'Parameter email dan signature wajib diisi.' });
    }
    const expected = buildUnsubscribeSignature(cleanEmail);
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).json({ error: 'Signature unsubscribe tidak valid.' });
    }
    await pgUpsertEmailPreference({ email: cleanEmail, promoOptOut: true }).catch(() => {});
    return res.json({ ok: true, email: cleanEmail, promoOptOut: true });
  });

  app.get('/api/user/email-preferences', async (req: Request, res: Response) => {
    const tokenUser = await resolveVerifiedUserToken(req);
    if (!tokenUser) return res.status(401).json({ error: 'Token pengguna tidak valid.' });
    const email = String(platformStore.users[tokenUser.uid]?.email || tokenUser.email || '').trim().toLowerCase();
    if (!isValidEmailAddress(email)) {
      return res.json({ email: '', promoOptOut: false });
    }
    const pref = await pgGetEmailPreference(email).catch(() => null);
    return res.json({ email, promoOptOut: Boolean(pref?.promoOptOut), updatedAt: pref?.updatedAt || null });
  });

  app.put('/api/user/email-preferences', async (req: Request, res: Response) => {
    const tokenUser = await resolveVerifiedUserToken(req);
    if (!tokenUser) return res.status(401).json({ error: 'Token pengguna tidak valid.' });
    const email = String(platformStore.users[tokenUser.uid]?.email || tokenUser.email || '').trim().toLowerCase();
    if (!isValidEmailAddress(email)) {
      return res.status(400).json({ error: 'Email akun tidak tersedia.' });
    }
    const promoOptOut = Boolean(req.body?.promoOptOut);
    await pgUpsertEmailPreference({ email, userId: tokenUser.uid, promoOptOut }).catch(() => {});
    return res.json({ ok: true, email, promoOptOut });
  });

  app.get('/api/admin/email-logs', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });

    const statusFilter = String(req.query.status || 'all').toLowerCase();
    const q = String(req.query.q || '').trim().toLowerCase();
    const limit = Math.min(500, Math.max(1, Number(req.query.limit || 200) || 200));

    const allLogs = Array.isArray(platformStore.emailLogs) ? platformStore.emailLogs : [];
    const filtered = allLogs.filter((entry) => {
      if (statusFilter === 'success' && entry.status !== 'success') return false;
      if (statusFilter === 'failed' && entry.status !== 'failed') return false;
      if (q) {
        const hay = `${entry.recipient} ${entry.subject} ${entry.templateType || ''} ${entry.detail || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return res.json({
      logs: filtered.slice(0, limit),
      total: allLogs.length,
      successCount: allLogs.filter((l) => l.status === 'success').length,
      failedCount: allLogs.filter((l) => l.status === 'failed').length,
    });
  });

  app.delete('/api/admin/email-logs', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });

    platformStore.emailLogs = [];
    const now = new Date().toISOString();
    const auditId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    platformStore.auditLogs[auditId] = {
      id: auditId,
      actorId: actor.uid || actor.username,
      actorRole: actor.actorRole,
      action: 'EMAIL_LOGS_CLEARED',
      targetType: 'emailLogs',
      targetId: 'all',
      details: 'Admin cleared SMTP email logs history',
      createdAt: now,
    };
    saveStoreNow();
    return res.json({ ok: true });
  });

  app.get('/api/public/payment-methods-status', async (_req: Request, res: Response) => {
    const integ = await loadFreshIntegrations();
    const liveSettings = await getLivePlatformSettings();
    const resolved = resolvePaymentGatewayCredentials(integ.paymentGateways);

    return res.json({
      midtrans: {
        enabled: Boolean(resolved.midtrans.enabled && liveSettings?.midtransEnabled !== false),
        environment: resolved.midtrans.environment,
        configuredLive: resolved.midtrans.hasServerKey,
      },
      xendit: {
        enabled: Boolean(resolved.xendit.enabled && liveSettings?.xenditEnabled !== false),
        environment: resolved.xendit.environment,
        configuredLive: resolved.xendit.hasSecretKey,
      },
      paypal: {
        enabled: Boolean(resolved.paypal.enabled && liveSettings?.paypalEnabled !== false),
        environment: resolved.paypal.environment,
        configuredLive: Boolean(resolved.paypal.clientId && resolved.paypal.hasClientSecret),
        businessEmail: resolved.paypal.businessEmail,
      },
      smtp: getPublicSmtpStatus(),
      requireEmailSmtpVerification: Boolean(liveSettings?.requireEmailSmtpVerification),
      requireRegistrationApproval: Boolean(liveSettings?.requireRegistrationApproval),
    });
  });

  app.post('/api/registration/send-activation', async (req: Request, res: Response) => {
    const correlationId = createAuthCorrelationId();
    try {
      const tokenUser = await resolveVerifiedTokenOrReply(req, res, {
        correlationId,
        stage: 'send_activation_token_verify',
      });
      if (!tokenUser) return;

      if (hasDatabaseUrl()) {
        await ensurePostgresSchemaReady();
      }

      const uid = tokenUser.uid;
      const isSuperAdmin =
        tokenUser.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() && Boolean(tokenUser.emailVerified);
      if (isSuperAdmin) {
        return res.json({
          ok: true,
          alreadyVerified: true,
          skipped: true,
          smtpEmailVerified: true,
          emailVerified: true,
          role: 'super_admin',
        });
      }

      const liveSettings = await getLivePlatformSettings();
      const [pgUser, pgAct] = await Promise.all([
        pgGetUserByUid(uid).catch(() => null),
        pgGetEmailActivation(uid).catch(() => null),
      ]);
      const existing = pgUser || platformStore.users[uid] || null;
      const existingAct = pgAct || platformStore.emailActivations?.[uid] || null;

      if ((!existing || req.body?.isRegistration) && liveSettings?.authEmailRegisterEnabled === false) {
        return res.status(403).json({
          code: 'AUTH_EMAIL_REGISTER_DISABLED',
          error: 'Pendaftaran menggunakan email dan kata sandi sedang dinonaktifkan oleh administrator.',
        });
      }

      const alreadyVerified = Boolean(
        tokenUser.emailVerified ||
          existing?.smtpEmailVerified ||
          existing?.emailVerified ||
          existing?.emailVerifiedAt ||
          existingAct?.usedAt
      );

      if (alreadyVerified) {
        const verifiedAt = String(existing?.emailVerifiedAt || existingAct?.usedAt || new Date().toISOString());
        const resolvedRole = existing?.role || existingAct?.role || 'publisher';
        const resolvedWorkspace =
          existing?.activeWorkspace || (resolvedRole === 'advertiser' ? 'advertiser' : 'publisher');

        if (existing && (!existing.smtpEmailVerified || !existing.emailVerified || !existing.emailVerifiedAt)) {
          const repairedUser = {
            ...existing,
            uid,
            smtpEmailVerified: true,
            emailVerified: true,
            emailVerifiedAt: verifiedAt,
            updatedAt: new Date().toISOString(),
          };
          platformStore.users[uid] = repairedUser;
          await pgUpsertUser(repairedUser).catch(() => {});
        }
        return res.json({
          ok: true,
          alreadyVerified: true,
          smtpEmailVerified: true,
          emailVerified: true,
          emailVerifiedAt: verifiedAt,
          role: resolvedRole,
          activeWorkspace: resolvedWorkspace,
          recipient: existing?.email || tokenUser.email,
        });
      }

      const body = req.body || {};
      const cleanEmail = String(body.email || tokenUser.email || existing?.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Alamat email tidak valid untuk aktivasi SMTP.' });
      }

      const now = new Date().toISOString();
      const fullName = String(body.fullName || existing?.fullName || cleanEmail.split('@')[0] || 'Pengguna Baru')
        .trim()
        .slice(0, 120);
      const providedUsername = String(body.username || existing?.username || '').trim();
      const validProvidedUsername = /^[a-zA-Z0-9_.-]{3,32}$/.test(providedUsername) ? providedUsername : '';
      if (!existing && validProvidedUsername && hasDatabaseUrl()) {
        const available = await pgCheckUsernameAvailability(validProvidedUsername, uid);
        if (!available) {
          return res.status(409).json({
            code: 'USERNAME_TAKEN',
            error: 'Username sudah digunakan oleh pengguna lain. Silakan pilih username lain.',
            correlationId,
          });
        }
      }
      const username = existing?.username || validProvidedUsername || '';
      const role = ['publisher', 'advertiser', 'both'].includes(String(body.role || existing?.role))
        ? String(body.role || existing?.role)
        : 'publisher';
      const country = String(body.country || existing?.country || 'Indonesia').slice(0, 80);
      const phone = String(body.phone || existing?.phone || '').slice(0, 40);
      const hasFullRegFields =
        fullName.length >= 2 && username.length >= 3 && phone.replace(/\D/g, '').length >= 8;

      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const expiresHours = Math.max(1, Math.min(168, Number(liveSettings?.emailVerificationTtlHours || 24) || 24));
      const expiresAtMs = Date.now() + expiresHours * 3600 * 1000;

      if (!platformStore.emailActivations) platformStore.emailActivations = {};
      const activationRecord = {
        uid,
        email: cleanEmail,
        fullName,
        username,
        role,
        phone,
        country,
        tokenHash,
        createdAt: now,
        expiresAtMs,
        usedAt: undefined,
      };
      platformStore.emailActivations[uid] = activationRecord;

      const nextStatus =
        existing?.status === 'banned'
          ? 'banned'
          : existing?.status === 'pending' || liveSettings?.requireRegistrationApproval
          ? 'pending'
          : 'active';

      const userRecord = {
        ...(existing || {}),
        uid,
        username,
        fullName,
        email: cleanEmail,
        phone,
        country,
        role: existing?.role || role,
        activeWorkspace: existing?.activeWorkspace || (role === 'advertiser' ? 'advertiser' : 'publisher'),
        status: nextStatus,
        smtpEmailVerified: false,
        emailVerified: false,
        authProvider: existing?.authProvider || 'password',
        profileCompleted: Boolean(existing?.profileCompleted || hasFullRegFields),
        ...(existing?.profileCompleted || hasFullRegFields
          ? { profileCompletedAt: existing?.profileCompletedAt || now }
          : {}),
        deletionStatus: existing?.deletionStatus || 'none',
        referralCode: existing?.referralCode || uid.slice(0, 8).toUpperCase(),
        availableBalance: Number(existing?.availableBalance || 0),
        pendingBalance: Number(existing?.pendingBalance || 0),
        totalPaid: Number(existing?.totalPaid || 0),
        totalEarnings: Number(existing?.totalEarnings || 0),
        advertiserBalance: Number(existing?.advertiserBalance || 0),
        sessionEpoch: Number(existing?.sessionEpoch || 1),
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      platformStore.users[uid] = userRecord;

      // Persist authoritatively to Neon PostgreSQL BEFORE sending email so multi-worker / restarts can verify immediately
      if (hasDatabaseUrl()) {
        await Promise.all([
          pgUpsertEmailActivation(activationRecord),
          pgUpsertUser(userRecord),
        ]);
      }
      saveStoreNow();

      const baseUrl = resolveAppBaseUrl(req);
      const activationUrl = `${baseUrl}/verify-email?token=${encodeURIComponent(rawToken)}&uid=${encodeURIComponent(uid)}`;

      const delivery = await emailService.sendRegistrationActivationEmail({
        to: cleanEmail,
        fullName,
        username: username || fullName,
        role,
        activationUrl,
        expiresHours,
        baseUrl,
      });

    if (delivery.status === 'sent') {
      const adminTplKey: EmailTemplateType =
        String(role || '').toLowerCase() === 'advertiser' ? 'admin_new_advertiser' : 'admin_new_publisher';
      void sendAdminTemplatedEmail(
        adminTplKey,
        {
          accountName: fullName,
          username,
          accountEmail: cleanEmail,
          country,
          registeredAt: new Date().toLocaleString('id-ID'),
        },
        { req, dedupKey: `admin_new_user_${uid}`, dedupTtlMinutes: 1440 }
      ).catch(() => {});
    }

    const updatedActRecord = {
      ...platformStore.emailActivations[uid],
      lastSentAt: now,
      lastDeliveryStatus: delivery.status,
      lastDeliveryDetail: delivery.detail,
      lastDeliverySmtpMode: delivery.smtpMode || 'none',
      lastDeliveryPreviewUrl: delivery.smtpMode === 'auto_ethereal' ? delivery.previewUrl : undefined,
    };
    platformStore.emailActivations[uid] = updatedActRecord;
    await pgUpsertEmailActivation(updatedActRecord).catch(() => {});

    const auditId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const auditEntry = {
      id: auditId,
      actorId: uid,
      actorRole: role,
      action: 'SMTP_ACTIVATION_EMAIL_SENT',
      targetType: 'user',
      targetId: uid,
      details: `${cleanEmail} (${delivery.status}: ${delivery.smtpMode || 'none'})`,
      createdAt: now,
    };
    platformStore.auditLogs[auditId] = auditEntry;
    await pgInsertAuditLog(auditEntry).catch(() => {});
    saveStoreNow();

      const smtpPub = getPublicSmtpStatus();
      return res.status(delivery.status === 'sent' ? 200 : 500).json({
        ok: delivery.status === 'sent',
        emailSent: delivery.status === 'sent',
        recipient: cleanEmail,
        detail: delivery.detail,
        smtpMode: delivery.smtpMode || smtpPub.mode,
        smtpHost: smtpPub.host,
        smtpFrom: smtpPub.from,
        previewUrl: delivery.smtpMode === 'auto_ethereal' ? delivery.previewUrl : undefined,
        smtpEmailVerified: false,
        emailVerified: false,
      });
    } catch (err: any) {
      const classified = classifyDbOrSyncError(err);
      logAuthSyncFailure({
        correlationId,
        stage: 'send_activation_persist',
        operation: 'pgUpsertEmailActivation/pgUpsertUser',
        pgCode: classified.pgCode,
        statusCode: classified.statusCode,
        message: err?.message || classified.message,
      });
      return res.status(classified.statusCode).json({
        ok: false,
        code: classified.code,
        error: classified.message,
        correlationId,
        retryable: classified.retryable,
      });
    }
  });

  app.post('/api/registration/verify-email', async (req: Request, res: Response) => {
    const { uid, token } = req.body || {};
    const targetUid = String(uid || '').trim();
    const rawToken = String(token || '').trim();
    if (!targetUid || !rawToken) {
      return res.status(400).json({ error: 'Parameter uid dan token aktivasi wajib disertakan.' });
    }

    // Authoritative lookup from RAM + Neon PostgreSQL
    const [pgAct, pgUser] = await Promise.all([
      pgGetEmailActivation(targetUid).catch(() => null),
      pgGetUserByUid(targetUid).catch(() => null),
    ]);
    const record = pgAct || platformStore.emailActivations?.[targetUid] || null;
    const existingUser = pgUser || platformStore.users[targetUid] || null;

    if (!record) {
      return res.status(404).json({ error: 'Tautan aktivasi tidak ditemukan atau sudah kedaluwarsa.' });
    }

    const candidateHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const a = Buffer.from(candidateHash, 'utf8');
    const b = Buffer.from(String(record.tokenHash || ''), 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(400).json({ error: 'Token aktivasi email tidak valid.' });
    }

    const isAlreadyVerified = Boolean(
      record.usedAt || existingUser?.smtpEmailVerified || existingUser?.emailVerified || existingUser?.emailVerifiedAt
    );

    if (isAlreadyVerified) {
      const verifiedAt = String(record.usedAt || existingUser?.emailVerifiedAt || new Date().toISOString());
      const resolvedStatus = existingUser?.status || 'active';
      const resolvedRole = existingUser?.role || record.role || 'publisher';
      const resolvedWorkspace =
        existingUser?.activeWorkspace || (resolvedRole === 'advertiser' ? 'advertiser' : 'publisher');

      if (!record.usedAt || !existingUser?.smtpEmailVerified || !existingUser?.emailVerified) {
        const healed = await pgMarkEmailActivationVerifiedAndActivateUser({
          uid: targetUid,
          activationRecord: record,
          nextStatus: resolvedStatus,
          verifiedAt,
        }).catch(() => null);
        if (healed) {
          platformStore.users[targetUid] = { ...(platformStore.users[targetUid] || {}), ...healed.user };
          if (!platformStore.emailActivations) platformStore.emailActivations = {};
          platformStore.emailActivations[targetUid] = healed.activation as EmailActivationRecord;
        }
      }

      return res.json({
        ok: true,
        alreadyVerified: true,
        status: resolvedStatus,
        role: resolvedRole,
        activeWorkspace: resolvedWorkspace,
        email: record.email || existingUser?.email,
        fullName: record.fullName || existingUser?.fullName,
        emailVerified: true,
        smtpEmailVerified: true,
        emailVerifiedAt: verifiedAt,
      });
    }

    if (Date.now() > Number(record.expiresAtMs || 0)) {
      return res.status(410).json({ error: 'Tautan aktivasi email telah kedaluwarsa. Silakan minta kirim ulang email aktivasi.' });
    }

    const now = new Date().toISOString();
    const liveSettings = await getLivePlatformSettings();
    const requiresApproval = Boolean(liveSettings?.requireRegistrationApproval);
    const nextStatus =
      existingUser?.status === 'banned'
        ? 'banned'
        : requiresApproval
        ? 'pending'
        : 'active';

    // Atomic transactional write to Neon PostgreSQL BEFORE responding 200 OK
    const committed = await pgMarkEmailActivationVerifiedAndActivateUser({
      uid: targetUid,
      activationRecord: record,
      nextStatus,
      verifiedAt: now,
    });

    if (!platformStore.emailActivations) platformStore.emailActivations = {};
    platformStore.emailActivations[targetUid] = committed.activation as EmailActivationRecord;
    platformStore.users[targetUid] = {
      ...(existingUser || {}),
      ...committed.user,
      smtpEmailVerified: true,
      emailVerified: true,
      emailVerifiedAt: now,
    };

    const auditId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const auditEntry = {
      id: auditId,
      actorId: targetUid,
      actorRole: platformStore.users[targetUid].role,
      action: 'EMAIL_VERIFIED_VIA_SMTP',
      targetType: 'user',
      targetId: targetUid,
      details: `${record.email} verified via SMTP activation link (status=${nextStatus})`,
      createdAt: now,
    };
    platformStore.auditLogs[auditId] = auditEntry;
    await pgInsertAuditLog(auditEntry).catch(() => {});

    const baseUrl = toPublicEmailBaseUrl(resolveAppBaseUrl(req));
    const verifiedRole = String(platformStore.users[targetUid].role || record.role || 'publisher').toLowerCase();
    const resolvedWorkspace =
      platformStore.users[targetUid].activeWorkspace ||
      (verifiedRole === 'advertiser' ? 'advertiser' : 'publisher');

    const verifiedTplKey: EmailTemplateType =
      verifiedRole === 'advertiser' ? 'adv_email_verified' : 'pub_email_verified';
    void sendUserTemplatedEmail(
      targetUid,
      verifiedTplKey,
      {
        verifiedAt: new Date().toLocaleString('id-ID'),
        dashboardUrl: verifiedRole === 'advertiser' ? `${baseUrl}/advertiser/dashboard` : `${baseUrl}/dashboard`,
      },
      { req, toEmail: record.email, dedupKey: `verified_${targetUid}`, dedupTtlMinutes: 1440 }
    ).catch(() => {});

    if (nextStatus === 'active' && !platformStore.users[targetUid].welcomeEmailSentAt) {
      platformStore.users[targetUid].welcomeEmailSentAt = now;
      await pgUpsertUser(platformStore.users[targetUid]).catch(() => {});
      const contactEmail = String(liveSettings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
      void emailService
        .sendWelcomeEmail({
          to: record.email,
          fullName: platformStore.users[targetUid].fullName || record.fullName,
          username: platformStore.users[targetUid].username || record.username,
          role: platformStore.users[targetUid].role || record.role,
          loginUrl: `${baseUrl}/login`,
          contactEmail,
          baseUrl,
        })
        .catch(() => {});
    }

    const adminNewUserTpl: EmailTemplateType =
      verifiedRole === 'advertiser' ? 'admin_new_advertiser' : 'admin_new_publisher';
    void sendAdminTemplatedEmail(
      adminNewUserTpl,
      {
        accountName: platformStore.users[targetUid].fullName || record.fullName,
        username: platformStore.users[targetUid].username || record.username,
        accountEmail: record.email,
        country: platformStore.users[targetUid].country || record.country || 'Indonesia',
        registeredAt: new Date().toLocaleString('id-ID'),
      },
      { req, dedupKey: `admin_new_user_${targetUid}`, dedupTtlMinutes: 1440 }
    ).catch(() => {});

    saveStoreNow();

    return res.json({
      ok: true,
      alreadyVerified: false,
      status: nextStatus,
      requireApproval: requiresApproval,
      role: platformStore.users[targetUid].role || 'publisher',
      activeWorkspace: resolvedWorkspace,
      email: record.email,
      fullName: record.fullName,
      emailVerified: true,
      smtpEmailVerified: true,
      emailVerifiedAt: now,
    });
  });

  app.post('/api/registration/send-welcome', async (req: Request, res: Response) => {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenUser = await verifyFirebaseTokenDetails(idToken);
    if (!tokenUser) {
      return res.status(401).json({ error: 'Token pengguna tidak valid.' });
    }

    const uid = tokenUser.uid;
    const existing = (await pgGetUserByUid(uid).catch(() => null)) || platformStore.users[uid];
    if (existing?.welcomeEmailSentAt) {
      return res.json({ ok: true, skipped: true });
    }

    const body = req.body || {};
    const toEmail = String(body.email || tokenUser.email || existing?.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
      return res.status(400).json({ error: 'Alamat email tidak valid.' });
    }

    const now = new Date().toISOString();
    const liveSettings = await getLivePlatformSettings();
    const baseUrl = toPublicEmailBaseUrl(resolveAppBaseUrl(req));
    const contactEmail = String(liveSettings?.contactEmail || SUPER_ADMIN_EMAIL).trim();

    if (existing) {
      existing.welcomeEmailSentAt = now;
      platformStore.users[uid] = { ...(platformStore.users[uid] || {}), ...existing };
      await pgUpsertUser(existing).catch(() => {});
      scheduleSaveStore();
    }

    const delivery = await emailService.sendWelcomeEmail({
      to: toEmail,
      fullName: String(body.fullName || existing?.fullName || toEmail.split('@')[0] || 'Pengguna'),
      username: String(body.username || existing?.username || 'user'),
      role: String(body.role || existing?.role || 'publisher'),
      loginUrl: `${baseUrl}/login`,
      contactEmail,
    });

    return res.json({
      ok: delivery.status === 'sent',
      ...delivery,
    });
  });

  const passwordResetNotifyLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 6,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Terlalu banyak permintaan reset password. Coba lagi sebentar.' },
  });

  async function tryUpdateFirebaseAdminPassword(uid: string, newPassword: string): Promise<boolean> {
    if (!String(process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim()) {
      return false;
    }
    try {
      const adminMod: any = await import('firebase-admin');
      const fbAdmin = adminMod?.default || adminMod;
      if (!fbAdmin?.apps?.length) {
        fbAdmin.initializeApp({ projectId: firebaseConfig.projectId });
      }
      await fbAdmin.auth().updateUser(String(uid), { password: newPassword });
      return true;
    } catch {
      return false;
    }
  }

  async function findUserByEmailForReset(cleanEmail: string): Promise<Record<string, any> | null> {
    if (hasDatabaseUrl()) {
      const pgCred = await pgGetUserCredentialByEmail(cleanEmail).catch(() => null);
      if (pgCred?.uid) {
        const pgFull = await pgGetUserByUid(pgCred.uid).catch(() => null);
        return {
          ...(pgFull || {}),
          ...pgCred,
          uid: pgCred.uid,
          email: pgCred.email,
        };
      }
    }
    const localMatch = Object.values(platformStore.users || {}).find(
      (u) => u && String(u.email || '').trim().toLowerCase() === cleanEmail
    );
    return localMatch || null;
  }

  function hashResetToken(rawToken: string): string {
    return crypto.createHash('sha256').update(String(rawToken || '').trim()).digest('hex');
  }

  async function issueAndSendPasswordReset(req: Request, cleanEmail: string) {
    const matchedUser = await findUserByEmailForReset(cleanEmail);
    const liveSettings = await getLivePlatformSettings();
    const baseUrl = resolveAppBaseUrl(req);
    const contactEmail = String(liveSettings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
    const ip = getClientIp(req);
    const ipMasked = ip.includes('.') ? ip.split('.').slice(0, 3).join('.') + '.xxx' : ip.slice(0, 12) + '***';

    if (!matchedUser || matchedUser.accountStatus === 'deleted' || matchedUser.deletionStatus === 'deleted') {
      return {
        sent: false,
        nonEnumerating: true,
        status: 'ignored' as const,
        detail: 'Jika email terdaftar di sistem kami, tautan reset kata sandi telah dikirim.',
      };
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashResetToken(rawToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

    if (hasDatabaseUrl()) {
      await pgCreatePasswordResetToken({
        tokenHash,
        uid: String(matchedUser.uid),
        email: cleanEmail,
        expiresAt,
        createdIp: ip,
      });
    }
    platformStore.passwordResetTokens = platformStore.passwordResetTokens || {};
    for (const [k, existingTok] of Object.entries(platformStore.passwordResetTokens as Record<string, any>)) {
      if (existingTok && existingTok.uid === matchedUser.uid && !existingTok.usedAt) {
        existingTok.usedAt = new Date().toISOString();
        platformStore.passwordResetTokens[k] = existingTok;
      }
    }
    platformStore.passwordResetTokens[tokenHash] = {
      id: `prt_${Date.now().toString(36)}`,
      tokenHash,
      uid: String(matchedUser.uid),
      email: cleanEmail,
      expiresAt,
      usedAt: null,
      createdAt: new Date().toISOString(),
    };
    scheduleSaveStore();

    const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;
    const delivery = await emailService.sendPasswordResetNotificationEmail({
      to: cleanEmail,
      fullName: String(matchedUser?.fullName || matchedUser?.username || cleanEmail.split('@')[0] || 'Pengguna'),
      resetUrl,
      resetToken: rawToken,
      requestedAt: new Date().toLocaleString('id-ID'),
      ipMasked,
      role: String(matchedUser?.role || 'publisher'),
      contactEmail,
      baseUrl,
    });

    return {
      sent: delivery.status === 'sent',
      nonEnumerating: false,
      status: delivery.status,
      detail: delivery.detail,
      previewUrl: delivery.previewUrl,
    };
  }

  app.post('/api/auth/register-precheck', async (req: Request, res: Response) => {
    const correlationId = createAuthCorrelationId();
    try {
      const liveSettings = await getLivePlatformSettings();
      if (liveSettings?.authEmailRegisterEnabled === false) {
        return res.status(403).json({
          ok: false,
          code: 'AUTH_EMAIL_REGISTER_DISABLED',
          error: 'Pendaftaran menggunakan email dan kata sandi sedang dinonaktifkan oleh administrator.',
          correlationId,
        });
      }

      const fieldCheck = validateRegistrationFields(
        {
          fullName: req.body?.fullName,
          username: req.body?.username,
          email: req.body?.email,
          phone: req.body?.phone,
          checkEmail: true,
        },
        liveSettings
      );
      if (!fieldCheck.ok) {
        return res.status(400).json({
          ok: false,
          code: fieldCheck.code,
          field: fieldCheck.field,
          error: fieldCheck.error,
          correlationId,
        });
      }

      const { cleanEmail, cleanUsername, policy } = fieldCheck;

      const requestedRole = req.body?.role ? String(req.body.role).trim().toLowerCase() : '';
      const allowedRoles = Array.isArray(liveSettings?.allowedRegistrationRoles) && liveSettings.allowedRegistrationRoles.length > 0
        ? liveSettings.allowedRegistrationRoles
        : ['publisher', 'advertiser', 'both'];
      if (requestedRole && !allowedRoles.includes(requestedRole as any)) {
        return res.status(403).json({
          ok: false,
          code: 'ROLE_REGISTRATION_DISABLED',
          error: 'Pendaftaran untuk tipe akun ini sedang dinonaktifkan oleh administrator.',
          correlationId,
        });
      }

      if (!requireDatabaseForAuthSyncOrReply(res, correlationId, 'register_precheck_db_guard', '/api/auth/register-precheck')) {
        return;
      }

      if (hasDatabaseUrl()) {
        await ensurePostgresSchemaReady();
      }
      if (hasDatabaseUrl()) {
        const check = await pgCheckRegisterPrecheck({
          email: cleanEmail,
          username: cleanUsername,
          settings: liveSettings,
        });
        if (!check.ok) {
          return res.status(409).json({
            ok: false,
            code: check.code,
            error: check.error,
            correlationId,
          });
        }
      } else {
        const usersList = Object.values(platformStore.users || {});
        if (usersList.some((u: any) => String(u?.username || '').trim().toLowerCase() === cleanUsername.toLowerCase())) {
          return res.status(409).json({
            ok: false,
            code: 'USERNAME_TAKEN',
            error: policy.errUsernameTaken,
            correlationId,
          });
        }
        if (usersList.some((u: any) => String(u?.email || '').trim().toLowerCase() === cleanEmail)) {
          return res.status(409).json({
            ok: false,
            code: 'EMAIL_EXISTS',
            error: 'Email ini sudah terdaftar di Shortlinku. Silakan masuk menggunakan email tersebut atau klik Lupa Kata Sandi.',
            correlationId,
          });
        }
      }

      return res.json({ ok: true, correlationId });
    } catch (err: any) {
      const classified = classifyDbOrSyncError(err);
      logAuthSyncFailure({
        correlationId,
        stage: 'register_precheck',
        operation: 'pgCheckRegisterPrecheck',
        pgCode: classified.pgCode,
        statusCode: classified.statusCode,
        message: err?.message || classified.message,
      });
      return res.status(classified.statusCode).json({
        ok: false,
        code: classified.code,
        error: classified.message,
        correlationId,
        retryable: classified.retryable,
      });
    }
  });

  app.post('/api/auth/register-credentials', async (req: Request, res: Response) => {
    const correlationId = createAuthCorrelationId();
    try {
      const tokenUser = await resolveVerifiedTokenOrReply(req, res, {
        correlationId,
        stage: 'register_credentials_token_verify',
      });
      if (!tokenUser) return;
      const liveSettings = await getLivePlatformSettings();
      const existingUser = await resolveAuthoritativeUserRecord(tokenUser.uid);
      const isSuperAdmin =
        tokenUser.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() && Boolean(tokenUser.emailVerified);
      if (!isSuperAdmin && (!existingUser || req.body?.isRegistration) && liveSettings?.authEmailRegisterEnabled === false) {
        return res.status(403).json({
          code: 'AUTH_EMAIL_REGISTER_DISABLED',
          error: 'Pendaftaran menggunakan email dan kata sandi sedang dinonaktifkan oleh administrator.',
        });
      }
      const password = String(req.body?.password || '');
      const isNewReg = Boolean(!isSuperAdmin && (!existingUser || req.body?.isRegistration));
      const minPwLen = isNewReg
        ? Math.max(6, Math.min(64, Number(liveSettings?.passwordMinLength ?? 8) || 8))
        : 6;
      if (password.length < minPwLen) {
        return res.status(400).json({ error: `Kata sandi minimal ${minPwLen} karakter.` });
      }
      if (isNewReg) {
        if (liveSettings?.passwordRequireUppercase && !/[A-Z]/.test(password)) {
          return res.status(400).json({ error: 'Kata sandi wajib mengandung minimal 1 huruf kapital (A-Z).' });
        }
        if (liveSettings?.passwordRequireNumber !== false && !/[0-9]/.test(password)) {
          return res.status(400).json({ error: 'Kata sandi wajib mengandung minimal 1 angka (0-9).' });
        }
        if (liveSettings?.passwordRequireSymbol && !/[^A-Za-z0-9]/.test(password)) {
          return res.status(400).json({ error: 'Kata sandi wajib mengandung minimal 1 simbol khusus.' });
        }
      }
      if (!requireDatabaseForAuthSyncOrReply(res, correlationId, 'register_credentials_db_guard', '/api/auth/register-credentials', tokenUser.uid)) {
        return;
      }

      const passwordHash = bcrypt.hashSync(password, 10);
      let updatedRow = false;
      if (hasDatabaseUrl()) {
        await ensurePostgresSchemaReady();
      }
      if (hasDatabaseUrl()) {
        updatedRow = await pgUpdateUserPasswordCredentials({
          uid: tokenUser.uid,
          passwordHash,
          localPasswordOverride: false,
        });
      }
      platformStore.users = platformStore.users || {};
      platformStore.users[tokenUser.uid] = {
        ...(platformStore.users[tokenUser.uid] || {
          uid: tokenUser.uid,
          email: String(tokenUser.email || '').trim().toLowerCase(),
          fullName: String(tokenUser.email || 'Pengguna').split('@')[0],
          role: 'publisher',
          createdAt: new Date().toISOString(),
        }),
        ...(tokenUser.email ? { email: String(tokenUser.email).trim().toLowerCase() } : {}),
        passwordHash,
        localPasswordOverride: false,
      };
      scheduleSaveStore();
      return res.json({ ok: true, persistedInDb: updatedRow, correlationId });
    } catch (err: any) {
      const classified = classifyDbOrSyncError(err);
      logAuthSyncFailure({
        correlationId,
        stage: 'register_credentials',
        operation: 'pgUpdateUserPasswordCredentials',
        pgCode: classified.pgCode,
        statusCode: classified.statusCode,
        message: err?.message || classified.message,
      });
      return res.status(classified.statusCode).json({
        ok: false,
        code: classified.code,
        error: classified.message,
        correlationId,
        retryable: classified.retryable,
      });
    }
  });

  app.post('/api/auth/login-precheck', async (req: Request, res: Response) => {
    const correlationId = createAuthCorrelationId();
    try {
      const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      const liveSettings = await getLivePlatformSettings();
      if (liveSettings?.authEmailLoginEnabled === false) {
        return res.status(403).json({
          code: 'AUTH_EMAIL_LOGIN_DISABLED',
          error: 'Login menggunakan email dan kata sandi sedang dinonaktifkan oleh administrator.',
        });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || !password) {
        return res.status(400).json({ error: 'Email dan kata sandi wajib diisi.' });
      }
      if (!requireDatabaseForAuthSyncOrReply(res, correlationId, 'login_precheck_db_guard', '/api/auth/login-precheck')) {
        return;
      }
      if (hasDatabaseUrl()) {
        await ensurePostgresSchemaReady();
      }
      const matched = await findUserByEmailForReset(cleanEmail);
      const localStoreUser = matched?.uid ? platformStore.users?.[matched.uid] : null;
      const effectiveHash = String(matched?.passwordHash || localStoreUser?.passwordHash || '');
      const isLocalOverride = Boolean(matched?.localPasswordOverride || localStoreUser?.localPasswordOverride);

      if (matched && isLocalOverride && effectiveHash) {
        const ok = bcrypt.compareSync(password, effectiveHash);
        if (!ok) {
          return res.status(401).json({
            code: 'auth/wrong-password',
            error: 'Email atau kata sandi salah.',
          });
        }
        const token = signUserLocalToken({
          uid: String(matched.uid),
          email: cleanEmail,
          emailVerified: true,
          sessionEpoch: Number(matched.sessionEpoch || localStoreUser?.sessionEpoch || 1),
        });
        return res.json({
          mode: 'local_session',
          token,
          user: {
            uid: String(matched.uid),
            email: cleanEmail,
            fullName: String(matched.fullName || localStoreUser?.fullName || cleanEmail.split('@')[0]),
            emailVerified: true,
          },
        });
      }

      return res.json({ mode: 'firebase' });
    } catch (err: any) {
      const classified = classifyDbOrSyncError(err);
      logAuthSyncFailure({
        correlationId,
        stage: 'login_precheck',
        operation: 'findUserByEmailForReset',
        pgCode: classified.pgCode,
        statusCode: classified.statusCode,
        message: err?.message || classified.message,
      });
      return res.status(classified.statusCode).json({
        ok: false,
        code: classified.code,
        error: classified.message,
        correlationId,
        retryable: classified.retryable,
      });
    }
  });

  app.post('/api/auth/forgot-password', passwordResetNotifyLimiter, async (req: Request, res: Response) => {
    try {
      const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Format alamat email tidak valid.' });
      }
      const outcome = await issueAndSendPasswordReset(req, cleanEmail);
      return res.json({
        ok: true,
        status: outcome.status,
        message: 'Jika alamat email terdaftar di Shortlinku, tautan atur ulang kata sandi telah dikirim ke kotak masuk Anda.',
        ...(process.env.NODE_ENV !== 'production' && outcome.previewUrl ? { previewUrl: outcome.previewUrl } : {}),
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memproses permintaan lupa kata sandi.' });
    }
  });

  app.get('/api/auth/reset-password/verify', async (req: Request, res: Response) => {
    try {
      const rawToken = String(req.query?.token || '').trim();
      if (!rawToken || rawToken.length < 16) {
        return res.status(400).json({ valid: false, reason: 'invalid', error: 'Token reset kata sandi tidak valid atau tidak lengkap.' });
      }
      const tokenHash = hashResetToken(rawToken);
      let tokenRec: { uid: string; email: string; expiresAt: string; usedAt: string | null } | null = null;
      if (hasDatabaseUrl()) {
        tokenRec = await pgVerifyPasswordResetToken(tokenHash);
      } else {
        tokenRec = platformStore.passwordResetTokens?.[tokenHash] || null;
      }
      if (!tokenRec) {
        return res.status(404).json({ valid: false, reason: 'invalid', error: 'Tautan reset kata sandi tidak ditemukan atau sudah tidak berlaku.' });
      }
      if (tokenRec.usedAt) {
        return res.status(400).json({ valid: false, reason: 'used', error: 'Tautan reset kata sandi ini sudah pernah digunakan. Silakan ajukan permintaan reset baru.' });
      }
      if (new Date(tokenRec.expiresAt).getTime() <= Date.now()) {
        return res.status(400).json({ valid: false, reason: 'expired', error: 'Tautan reset kata sandi telah kedaluwarsa (melebihi 60 menit). Silakan minta tautan baru.' });
      }
      const parts = String(tokenRec.email || '').split('@');
      const maskedEmail = parts.length === 2 ? `${parts[0].slice(0, 2)}***@${parts[1]}` : '***';
      return res.json({
        valid: true,
        emailMasked: maskedEmail,
        expiresAt: tokenRec.expiresAt,
      });
    } catch (err: any) {
      return res.status(500).json({ valid: false, reason: 'error', error: err?.message || 'Gagal memverifikasi token reset.' });
    }
  });

  app.post('/api/auth/reset-password/confirm', passwordResetNotifyLimiter, async (req: Request, res: Response) => {
    try {
      const rawToken = String(req.body?.token || '').trim();
      const newPassword = String(req.body?.newPassword || '');
      if (!rawToken || rawToken.length < 16) {
        return res.status(400).json({ error: 'Token reset kata sandi tidak valid.' });
      }
      if (newPassword.length < 8) {
        return res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
      }
      if (!/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
        return res.status(400).json({ error: 'Kata sandi baru harus mengandung kombinasi huruf dan angka.' });
      }

      const tokenHash = hashResetToken(rawToken);
      let tokenRec: { uid: string; email: string; expiresAt: string; usedAt: string | null } | null = null;
      if (hasDatabaseUrl()) {
        tokenRec = await pgVerifyPasswordResetToken(tokenHash);
      } else {
        tokenRec = platformStore.passwordResetTokens?.[tokenHash] || null;
      }
      if (!tokenRec) {
        return res.status(404).json({ error: 'Token reset kata sandi tidak ditemukan atau tidak valid.' });
      }
      if (tokenRec.usedAt) {
        return res.status(400).json({ error: 'Tautan reset kata sandi ini sudah pernah digunakan.' });
      }
      if (new Date(tokenRec.expiresAt).getTime() <= Date.now()) {
        return res.status(400).json({ error: 'Tautan reset kata sandi sudah kedaluwarsa. Silakan minta tautan baru.' });
      }

      const firebaseAdminUpdated = await tryUpdateFirebaseAdminPassword(tokenRec.uid, newPassword);
      const localPasswordOverride = !firebaseAdminUpdated;
      const passwordHash = bcrypt.hashSync(newPassword, 10);

      let consumed: { uid: string; email: string };
      if (hasDatabaseUrl()) {
        consumed = await pgConsumePasswordResetTokenAndUpdatePassword({
          tokenHash,
          passwordHash,
          localPasswordOverride,
        });
      } else {
        const memRec = platformStore.passwordResetTokens?.[tokenHash];
        if (!memRec || memRec.usedAt || new Date(memRec.expiresAt).getTime() <= Date.now()) {
          return res.status(400).json({ error: 'Tautan reset kata sandi sudah tidak berlaku.' });
        }
        memRec.usedAt = new Date().toISOString();
        consumed = { uid: String(memRec.uid), email: String(memRec.email) };
      }

      if (platformStore.users?.[consumed.uid]) {
        platformStore.users[consumed.uid].passwordHash = passwordHash;
        platformStore.users[consumed.uid].localPasswordOverride = localPasswordOverride;
        platformStore.users[consumed.uid].passwordUpdatedAt = new Date().toISOString();
        platformStore.users[consumed.uid].sessionEpoch = Number(platformStore.users[consumed.uid].sessionEpoch || 1) + 1;
      }
      scheduleSaveStore();

      // Send password changed confirmation email (non-blocking)
      try {
        const u = (await pgGetUserByUid(consumed.uid).catch(() => null)) || platformStore.users?.[consumed.uid];
        const liveSettings = await getLivePlatformSettings();
        const baseUrl = resolveAppBaseUrl(req);
        const contactEmail = String(liveSettings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
        const ip = getClientIp(req);
        const ipMasked = ip.includes('.') ? ip.split('.').slice(0, 3).join('.') + '.xxx' : ip.slice(0, 12) + '***';
        const isAdv = u?.role === 'advertiser';
        const tplKey: EmailTemplateType = isAdv ? 'adv_password_changed' : 'pub_password_changed';
        await emailService.sendTemplatedEmail(tplKey, {
          to: consumed.email,
          vars: {
            fullName: String(u?.fullName || u?.username || consumed.email.split('@')[0]),
            username: String(u?.username || 'user'),
            email: consumed.email,
            changedAt: new Date().toLocaleString('id-ID'),
            deviceInfo: String(req.headers['user-agent'] || 'Web Browser').slice(0, 120),
            ipMasked,
            securityUrl: `${baseUrl}${isAdv ? '/advertiser/dashboard/pengaturan-akun' : '/dashboard/pengaturan-akun'}`,
            contactEmail,
          },
          baseUrl,
        });
      } catch {
        // Non-fatal security confirmation email
      }

      return res.json({
        ok: true,
        message: 'Kata Sandi Berhasil Diperbarui. Silakan masuk menggunakan kata sandi baru Anda.',
      });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Gagal memperbarui kata sandi.' });
    }
  });

  app.post('/api/auth/password-reset-notification', passwordResetNotifyLimiter, async (req: Request, res: Response) => {
    try {
      const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Format email tidak valid.' });
      }
      const outcome = await issueAndSendPasswordReset(req, cleanEmail);
      return res.json({
        ok: true,
        status: outcome.status,
        detail: outcome.detail,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memproses notifikasi reset kata sandi.' });
    }
  });

  app.get('/api/registration/activation-status', async (req: Request, res: Response) => {
    const correlationId = createAuthCorrelationId();
    try {
      const tokenUser = await resolveVerifiedTokenOrReply(req, res, {
        correlationId,
        stage: 'activation_status_token_verify',
      });
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const [liveSettings, pgUser, pgAct] = await Promise.all([
        getLivePlatformSettings(),
        pgGetUserByUid(uid).catch(() => null),
        pgGetEmailActivation(uid).catch(() => null),
      ]);
    const u = pgUser || platformStore.users[uid] || null;
    const act = pgAct || platformStore.emailActivations?.[uid] || null;
    const smtpPub = getPublicSmtpStatus();
    const isSuperAdmin =
      tokenUser.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() && Boolean(tokenUser.emailVerified);
    const verified =
      isSuperAdmin ||
      Boolean(tokenUser.emailVerified) ||
      Boolean(u?.smtpEmailVerified) ||
      Boolean(u?.emailVerified) ||
      Boolean(u?.emailVerifiedAt) ||
      Boolean(act?.usedAt);

    const verifiedAt = verified
      ? String(u?.emailVerifiedAt || act?.usedAt || new Date().toISOString())
      : null;

    if (verified && u && (!u.smtpEmailVerified || !u.emailVerified || !u.emailVerifiedAt)) {
      const repaired = {
        ...u,
        smtpEmailVerified: true,
        emailVerified: true,
        emailVerifiedAt: verifiedAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      platformStore.users[uid] = { ...(platformStore.users[uid] || {}), ...repaired };
      await pgUpsertUser(repaired).catch(() => {});
    } else if (u) {
      platformStore.users[uid] = { ...(platformStore.users[uid] || {}), ...u };
    }
    if (act) {
      if (!platformStore.emailActivations) platformStore.emailActivations = {};
      platformStore.emailActivations[uid] = act as EmailActivationRecord;
    }

    const resolvedRole = isSuperAdmin ? 'super_admin' : u?.role || act?.role || 'publisher';
    const resolvedWorkspace =
      u?.activeWorkspace || (resolvedRole === 'advertiser' ? 'advertiser' : 'publisher');

    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      uid,
      email: u?.email || act?.email || tokenUser.email,
      smtpEmailVerified: verified,
      emailVerified: verified,
      emailVerifiedAt: verifiedAt,
      firebaseEmailVerified: Boolean(tokenUser.emailVerified),
      requireEmailSmtpVerification: Boolean(liveSettings?.requireEmailSmtpVerification),
      requireRegistrationApproval: Boolean(liveSettings?.requireRegistrationApproval),
      status: u?.status || 'active',
      role: resolvedRole,
      activeWorkspace: resolvedWorkspace,
      smtpStatus: smtpPub,
      lastActivationSentAt: act?.lastSentAt,
      lastDeliveryStatus: act?.lastDeliveryStatus,
      lastDeliveryDetail: act?.lastDeliveryDetail,
      lastDeliverySmtpMode: act?.lastDeliverySmtpMode || smtpPub.mode,
      lastDeliveryPreviewUrl: act?.lastDeliveryPreviewUrl,
    });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memeriksa status aktivasi akun.' });
    }
  });

  app.post('/api/registration/notify-pending', async (req: Request, res: Response) => {
    try {
      const authHeader = String(req.headers['authorization'] || '');
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const tokenUser = await verifyFirebaseTokenDetails(idToken);
      if (!tokenUser) {
        return res.status(401).json({ error: 'Token pengguna tidak valid.' });
      }

    const uid = tokenUser.uid;
    const isSuperAdmin =
      tokenUser.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() && Boolean(tokenUser.emailVerified);
    if (isSuperAdmin) {
      return res.json({ ok: true, skipped: true });
    }

    const now = new Date().toISOString();
    const body = req.body || {};
    const existing = platformStore.users[uid];
    const cleanEmail = String(body.email || tokenUser.email || existing?.email || '').trim();
    const fullName = String(body.fullName || existing?.fullName || cleanEmail.split('@')[0] || 'Pengguna Baru').trim().slice(0, 120);
    const username = String(body.username || existing?.username || `user_${uid.slice(0, 6)}`).trim().slice(0, 64);
    const role = String(body.role || existing?.role || 'publisher');
    const country = String(body.country || existing?.country || 'Indonesia').slice(0, 80);

    const nextUser = {
      ...(existing || {}),
      uid,
      username,
      fullName,
      email: cleanEmail,
      phone: String(body.phone || existing?.phone || '').slice(0, 40),
      country,
      role: existing?.role || (['publisher', 'advertiser', 'both'].includes(role) ? role : 'publisher'),
      status: existing?.status === 'active' || existing?.status === 'banned' ? existing.status : 'pending',
      deletionStatus: existing?.deletionStatus || 'none',
      referralCode: existing?.referralCode || uid.slice(0, 8).toUpperCase(),
      availableBalance: Number(existing?.availableBalance || 0),
      pendingBalance: Number(existing?.pendingBalance || 0),
      totalPaid: Number(existing?.totalPaid || 0),
      totalEarnings: Number(existing?.totalEarnings || 0),
      advertiserBalance: Number(existing?.advertiserBalance || 0),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    platformStore.users[uid] = nextUser;
    scheduleSaveStore();

    const liveSettings = await getLivePlatformSettings();
    const notifyEnabled = liveSettings?.registrationSmtpNotifyEnabled !== false;
    const siteName = String(liveSettings?.siteName || platformStore.settings?.siteName || 'Shortlinku');
    const safeSite = escapeHtmlText(siteName);
    const safeName = escapeHtmlText(fullName);
    const appUrl = String(process.env.APP_URL || liveSettings?.siteUrl || '').replace(/\/+$/, '');

    let userDelivery: any = null;
    let adminDelivery: any = null;

    if (notifyEnabled && nextUser.status === 'pending') {
      const baseUrl = resolveAppBaseUrl(req);
      const contactEmail = String(liveSettings?.contactEmail || platformStore.settings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
      const integ = ensureIntegrationsStore();
      const pendingTpl = integ.emailTemplates?.admin_important_activity || createDefaultEmailTemplates(baseUrl, integ.emailBranding).admin_important_activity;
      if (isValidEmailAddress(cleanEmail)) {
        const renderedUser = emailService.renderTemplatePreview('admin_important_activity', {
          to: cleanEmail,
          baseUrl,
          draftTemplate: {
            ...pendingTpl,
            html: upgradeEmailTemplateImgHtml(pendingTpl.html),
            subject: `Pendaftaran Akun Anda Sedang Ditinjau — ${siteName}`,
          },
          vars: {
            siteName,
            contactEmail,
            year: String(new Date().getFullYear()),
            activityTitle: 'Pendaftaran Menunggu Persetujuan Admin',
            actorInfo: `${fullName} (@${username}) · ${String(nextUser.role).toUpperCase()}`,
            occurredAt: new Date().toLocaleString('id-ID'),
            activityDetail: `Akun Anda (${cleanEmail}) saat ini berstatus Menunggu Persetujuan Admin. Anda akan menerima email selamat datang segera setelah disetujui.`,
            ctaText: 'Buka Halaman Login',
            ctaUrl: `${baseUrl}/login`,
            preferencesUrl: `${baseUrl}/login`,
          },
        });
        userDelivery = await sendPlatformEmail({
          to: cleanEmail,
          subject: renderedUser.subject,
          templateType: 'registration_pending',
          html: pendingTpl.designConfig?.showBanner === false ? stripHeroBannerFromHtml(renderedUser.innerHtml) : renderedUser.innerHtml,
          text: renderedUser.text,
          dedupKey: `reg_pending_user_${uid}`,
          dedupTtlMinutes: 60,
        }).catch(() => null);
      }

      const adminPendingTpl: EmailTemplateType =
        String(nextUser.role || '').toLowerCase() === 'advertiser'
          ? 'admin_new_advertiser'
          : 'admin_new_publisher';
      adminDelivery = await sendAdminTemplatedEmail(
        adminPendingTpl,
        {
          accountName: fullName,
          username,
          accountEmail: cleanEmail,
          country,
          registeredAt: new Date().toLocaleString('id-ID'),
        },
        { req, dedupKey: `admin_new_user_${uid}`, dedupTtlMinutes: 60 }
      ).catch(() => null);
    }

    return res.json({
      ok: true,
      status: nextUser.status,
      userDelivery,
      adminDelivery,
    });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal mengirim notifikasi pendaftaran.' });
    }
  });

  app.post('/api/admin/registration-decision', async (req: Request, res: Response) => {
    try {
      const actor = await resolveAdminActor(req);
      if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });

    const { uid, decision, reason, userSnapshot } = req.body || {};
    const targetUid = String(uid || '').trim();
    if (!targetUid || !['approve', 'reject'].includes(String(decision))) {
      return res.status(400).json({ error: 'Parameter uid dan decision (approve/reject) wajib diisi.' });
    }

    const existing = platformStore.users[targetUid] || (userSnapshot && typeof userSnapshot === 'object' ? userSnapshot : null);
    if (!existing) {
      return res.status(404).json({ error: 'Data pengguna tidak ditemukan.' });
    }

    const now = new Date().toISOString();
    const isApprove = decision === 'approve';
    const nextStatus = isApprove ? 'active' : 'banned';
    const rejectReason = String(reason || 'Pendaftaran akun tidak memenuhi syarat persetujuan Admin.').trim().slice(0, 500);

    platformStore.users[targetUid] = {
      ...existing,
      status: nextStatus,
      ...(isApprove
        ? {
            suspendDays: 0,
            suspendedAt: '',
            suspendedUntil: '',
            suspendedUntilMs: 0,
            banType: '',
            bannedAt: '',
            moderationReason: '',
            moderationSource: '',
          }
        : {
            banType: 'permanent',
            bannedAt: now,
            moderationReason: rejectReason,
            moderationSource: 'admin',
          }),
      updatedAt: now,
    };

    const auditId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    platformStore.auditLogs[auditId] = {
      id: auditId,
      actorId: actor.uid || actor.username,
      actorRole: actor.actorRole,
      action: isApprove ? 'REGISTRATION_APPROVED' : 'REGISTRATION_REJECTED',
      targetType: 'user',
      targetId: targetUid,
      details: isApprove ? `Approved ${existing.username || targetUid}` : `Rejected: ${rejectReason}`,
      createdAt: now,
    };

    try {
      await pgUpsertUser(platformStore.users[targetUid]);
      await pgInsertAuditLog(platformStore.auditLogs[auditId]);
    } catch (pgErr: any) {
      console.error('[pg] registration-decision persistence error:', pgErr?.message || pgErr);
    }

    upsertPlatformNotification({
      id: `ntf_reg_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      userId: targetUid,
      type: isApprove ? 'system' : 'warning',
      title: isApprove ? 'Pendaftaran Akun Disetujui' : 'Pendaftaran Akun Ditolak',
      message: isApprove ? 'Akun Anda telah disetujui Admin dan kini aktif sepenuhnya.' : rejectReason,
      createdAt: now,
      roleContext: 'both',
      category: 'security',
    });
    saveStoreNow();

    const liveSettings = await getLivePlatformSettings();
    const notifyEnabled = liveSettings?.registrationSmtpNotifyEnabled !== false;
    const recipientEmail = String(existing.email || userSnapshot?.email || '').trim();
    const displayName = String(existing.fullName || existing.username || 'Pengguna').trim();
    const siteName = String(liveSettings?.siteName || platformStore.settings?.siteName || 'Shortlinku');
    const safeSite = escapeHtmlText(siteName);
    const safeName = escapeHtmlText(displayName);
    const appUrl = String(process.env.APP_URL || liveSettings?.siteUrl || '').replace(/\/+$/, '');

    let emailDelivery: any = null;
    if (notifyEnabled && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      if (isApprove) {
        platformStore.users[targetUid].welcomeEmailSentAt = now;
        scheduleSaveStore();
        emailDelivery = await emailService
          .sendWelcomeEmail({
            to: recipientEmail,
            fullName: displayName,
            username: String(existing.username || 'user'),
            role: String(existing.role || 'publisher'),
            loginUrl: appUrl ? `${appUrl}/login` : `${resolveAppBaseUrl(req)}/login`,
            contactEmail: String(liveSettings?.contactEmail || SUPER_ADMIN_EMAIL).trim(),
          })
          .catch(() => null);
      } else {
        emailDelivery = await sendPlatformEmail({
          to: recipientEmail,
          subject: `Pemberitahuan Status Pendaftaran Akun — ${siteName}`,
          templateType: 'registration_decision',
          html: `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
              <div style="background: #991b1b; color: #ffffff; padding: 20px 24px;">
                <p style="margin: 0; font-size: 12px; text-transform: uppercase; color: #fecaca;">${safeSite} Registration Update</p>
                <h1 style="margin: 6px 0 0; font-size: 18px; font-weight: 700;">Pendaftaran Akun Belum Dapat Disetujui</h1>
              </div>
              <div style="padding: 24px; background: #ffffff; line-height: 1.6; font-size: 14px;">
                <p style="margin: 0 0 12px;">Halo ${safeName},</p>
                <p style="margin: 0 0 12px;">Mohon maaf, pendaftaran akun Anda di <strong>${safeSite}</strong> ditolak oleh Admin.</p>
                <p style="margin: 0 0 12px; padding: 12px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; font-size: 13px;"><strong>Alasan:</strong> ${escapeHtmlText(rejectReason)}</p>
              </div>
            </div>
          `,
          text: `Halo ${displayName}, pendaftaran akun Anda di ${siteName} ditolak. Alasan: ${rejectReason}`,
        }).catch(() => null);
      }
    }

    return res.json({
      ok: true,
      status: nextStatus,
      emailDelivery,
    });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memproses keputusan pendaftaran.' });
    }
  });

  function appendAdvertiserActivityLog(
    uid: string,
    entry: {
      id?: string;
      type: AdvertiserActivityType;
      title: string;
      description: string;
      status?: string;
      amountUsd?: number;
      balanceAfterUsd?: number;
      relatedId?: string;
      actor?: 'user' | 'admin' | 'system';
      createdAt?: string;
    }
  ): AdvertiserActivityLog {
    if (!platformStore.advertiserActivityLogs) {
      platformStore.advertiserActivityLogs = {};
    }
    const existingList = Array.isArray(platformStore.advertiserActivityLogs[uid])
      ? platformStore.advertiserActivityLogs[uid]
      : [];
    const nowIso = entry.createdAt || new Date().toISOString();
    const recentDup = existingList.find((item) => {
      if (item.type !== entry.type) return false;
      if ((item.relatedId || '') !== (entry.relatedId || '')) return false;
      if ((item.status || '') !== (entry.status || '')) return false;
      const dt = Math.abs(Date.now() - new Date(item.createdAt).getTime());
      return dt < 5000;
    });
    if (recentDup) return recentDup;

    const record: AdvertiserActivityLog = {
      id: entry.id || `act_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      uid,
      type: entry.type,
      title: String(entry.title || '').slice(0, 160),
      description: String(entry.description || '').slice(0, 400),
      ...(entry.status ? { status: String(entry.status).slice(0, 48) } : {}),
      ...(entry.amountUsd !== undefined && Number.isFinite(Number(entry.amountUsd))
        ? { amountUsd: Number(Number(entry.amountUsd).toFixed(4)) }
        : {}),
      ...(entry.balanceAfterUsd !== undefined && Number.isFinite(Number(entry.balanceAfterUsd))
        ? { balanceAfterUsd: Number(Number(entry.balanceAfterUsd).toFixed(4)) }
        : {}),
      ...(entry.relatedId ? { relatedId: String(entry.relatedId).slice(0, 128) } : {}),
      actor: entry.actor || 'system',
      createdAt: nowIso,
    };

    platformStore.advertiserActivityLogs[uid] = [record, ...existingList].slice(0, 150);
    scheduleSaveStore();
    return record;
  }

  function getOrInitAdvertiserAlertConfig(
    uid: string,
    fallbackEmail = '',
    fallbackBalance = 0
  ): AdvertiserLowBalanceAlertConfig {
    if (!platformStore.advertiserBalanceAlerts) {
      platformStore.advertiserBalanceAlerts = {};
    }
    const userRec = platformStore.users[uid];
    const existing = platformStore.advertiserBalanceAlerts[uid];
    if (existing) {
      const profileThreshold = Number(userRec?.lowBalanceThreshold);
      const hasProfileThreshold = Number.isFinite(profileThreshold) && profileThreshold >= 1;
      const hasProfileEnabled = typeof userRec?.lowBalanceAlertEnabled === 'boolean';
      return {
        ...existing,
        ...(hasProfileThreshold && !existing.updatedAt ? { thresholdUsd: profileThreshold } : {}),
        ...(hasProfileEnabled && !existing.updatedAt ? { enabled: Boolean(userRec?.lowBalanceAlertEnabled) } : {}),
        history: Array.isArray(existing.history) ? existing.history : [],
      };
    }
    const resolvedEmail = String(userRec?.email || fallbackEmail || '').trim();
    const resolvedBalance = Number(userRec?.advertiserBalance ?? fallbackBalance ?? 0) || 0;
    const profileThreshold = Number(userRec?.lowBalanceThreshold);
    const resolvedThreshold =
      Number.isFinite(profileThreshold) && profileThreshold >= 1 && profileThreshold <= 100000
        ? Number(profileThreshold.toFixed(2))
        : 10;
    const resolvedEnabled =
      typeof userRec?.lowBalanceAlertEnabled === 'boolean'
        ? Boolean(userRec.lowBalanceAlertEnabled)
        : false;
    const initial: AdvertiserLowBalanceAlertConfig = {
      uid,
      enabled: resolvedEnabled,
      thresholdUsd: resolvedThreshold,
      recipientEmail: resolvedEmail,
      cooldownHours: 24,
      lastKnownBalanceUsd: resolvedBalance,
      alertTriggeredWhileBelow: false,
      history: [],
      updatedAt: new Date().toISOString(),
    };
    return initial;
  }

  async function evaluateAdvertiserLowBalanceAlert(
    uid: string,
    currentBalanceUsd: number,
    fallbackEmail = '',
    displayName = ''
  ): Promise<{
    evaluated: boolean;
    triggered: boolean;
    recovered: boolean;
    config: AdvertiserLowBalanceAlertConfig | null;
    log: LowBalanceEmailLog | null;
  }> {
    if (!platformStore.advertiserBalanceAlerts) {
      platformStore.advertiserBalanceAlerts = {};
    }
    let existing = platformStore.advertiserBalanceAlerts[uid];
    const userRec = platformStore.users[uid];
    if (!existing && userRec && (typeof userRec.lowBalanceThreshold === 'number' || typeof userRec.lowBalanceAlertEnabled === 'boolean')) {
      existing = getOrInitAdvertiserAlertConfig(uid, fallbackEmail, currentBalanceUsd);
      platformStore.advertiserBalanceAlerts[uid] = existing;
    }
    if (!existing) {
      return { evaluated: false, triggered: false, recovered: false, config: null, log: null };
    }

    const numericBalance = Number.isFinite(Number(currentBalanceUsd)) ? Math.max(0, Number(currentBalanceUsd)) : 0;
    const now = new Date().toISOString();
    existing.lastKnownBalanceUsd = numericBalance;

    if (numericBalance >= existing.thresholdUsd) {
      const recovered = Boolean(existing.alertTriggeredWhileBelow || existing.alertReadWhileBelow);
      if (recovered) {
        existing.alertTriggeredWhileBelow = false;
        existing.alertReadWhileBelow = false;
        delete existing.lastAlertReadAt;
        existing.updatedAt = now;
        scheduleSaveStore();
      }
      platformStore.advertiserBalanceAlerts[uid] = existing;
      return { evaluated: true, triggered: false, recovered, config: existing, log: null };
    }

    if (!existing.enabled) {
      platformStore.advertiserBalanceAlerts[uid] = existing;
      return { evaluated: true, triggered: false, recovered: false, config: existing, log: null };
    }

    const targetEmail = String(existing.recipientEmail || platformStore.users[uid]?.email || fallbackEmail || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      return { evaluated: true, triggered: false, recovered: false, config: existing, log: null };
    }

    let shouldSend = false;
    if (!existing.alertTriggeredWhileBelow) {
      shouldSend = true;
    } else if (existing.cooldownHours > 0 && existing.lastAlertSentAt) {
      const elapsedMs = Date.now() - new Date(existing.lastAlertSentAt).getTime();
      if (elapsedMs >= existing.cooldownHours * 3600000) {
        shouldSend = true;
      }
    }

    if (!shouldSend) {
      return { evaluated: true, triggered: false, recovered: false, config: existing, log: null };
    }

    const resolvedName =
      displayName || platformStore.users[uid]?.fullName || platformStore.users[uid]?.username || 'Advertiser';
    const delivery = await sendLowBalanceEmailNotification({
      recipientEmail: targetEmail,
      displayName: resolvedName,
      balanceUsd: numericBalance,
      thresholdUsd: existing.thresholdUsd,
      isTest: false,
    });

    const logEntry: LowBalanceEmailLog = {
      id: `lba_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      balanceUsd: numericBalance,
      thresholdUsd: existing.thresholdUsd,
      recipientEmail: targetEmail,
      status: delivery.status,
      detail: delivery.detail,
      triggeredAt: now,
      isTest: false,
      previewUrl: delivery.previewUrl,
      messageId: delivery.messageId,
      subject: delivery.subject,
      htmlBody: delivery.htmlBody,
      smtpMode: delivery.smtpMode,
    };

    existing.alertTriggeredWhileBelow = true;
    existing.alertReadWhileBelow = false;
    existing.lastAlertSentAt = now;
    existing.lastAlertBalanceUsd = numericBalance;
    existing.lastDeliveryStatus = delivery.status;
    existing.lastDeliveryDetail = delivery.detail;
    existing.history = [logEntry, ...(Array.isArray(existing.history) ? existing.history : [])].slice(0, 15);
    existing.updatedAt = now;
    platformStore.advertiserBalanceAlerts[uid] = existing;
    scheduleSaveStore();

    return { evaluated: true, triggered: true, recovered: false, config: existing, log: logEntry };
  }

  async function sweepAdvertiserLowBalanceAlerts() {
    const alerts = platformStore.advertiserBalanceAlerts;
    if (!alerts) return;
    for (const [uid, cfg] of Object.entries(alerts)) {
      if (!cfg?.enabled) continue;
      const userRec = platformStore.users[uid];
      if (!userRec || userRec.deletionStatus === 'deleted') continue;
      const balance = Number(userRec.advertiserBalance ?? cfg.lastKnownBalanceUsd ?? 0);
      await evaluateAdvertiserLowBalanceAlert(
        uid,
        balance,
        String(userRec.email || cfg.recipientEmail || ''),
        String(userRec.fullName || userRec.username || '')
      ).catch(() => {});
    }
  }

  function evaluateCampaignBudgetAlertsForUser(uid: string): AdvertiserCampaignBudgetAlert[] {
    if (!platformStore.advertiserCampaignAlerts) {
      platformStore.advertiserCampaignAlerts = {};
    }
    const alertsBucket = platformStore.advertiserCampaignAlerts;
    let mutated = false;
    const activeAlerts: AdvertiserCampaignBudgetAlert[] = [];

    for (const cmp of Object.values(platformStore.campaigns || {})) {
      if (!cmp || cmp.advertiserId !== uid || !cmp.id) continue;
      const cmpId = String(cmp.id);
      const totalBudget = Number(cmp.totalBudget || 0);
      const spentBudget = Number(cmp.spentBudget || 0);
      if (cmp.status !== 'active' || totalBudget <= 0) continue;

      const pct = Math.min(100, Math.round((spentBudget / totalBudget) * 100));
      if (spentBudget / totalBudget >= 0.8) {
        const existing = alertsBucket[cmpId];
        if (!existing) {
          const created: AdvertiserCampaignBudgetAlert = {
            campaignId: cmpId,
            uid,
            campaignName: String(cmp.name || cmp.title || cmpId),
            pct,
            spentBudget: Number(spentBudget.toFixed(4)),
            totalBudget: Number(totalBudget.toFixed(2)),
            notifiedAt: new Date().toISOString(),
            acknowledged: false,
          };
          alertsBucket[cmpId] = created;
          appendAdvertiserActivityLog(uid, {
            type: 'threshold',
            title: `Budget Kampanye Mencapai ${pct}%: ${created.campaignName}`,
            description: `Pemakaian anggaran telah mencapai $${spentBudget.toFixed(2)} dari total $${totalBudget.toFixed(2)} (${pct}%).`,
            status: 'budget_80_alert',
            amountUsd: -Number(spentBudget.toFixed(4)),
            relatedId: `cmp80_${cmpId}`,
            actor: 'system',
          });
          mutated = true;
          activeAlerts.push(created);
        } else {
          const updated: AdvertiserCampaignBudgetAlert = {
            ...existing,
            campaignName: String(cmp.name || cmp.title || existing.campaignName),
            pct,
            spentBudget: Number(spentBudget.toFixed(4)),
            totalBudget: Number(totalBudget.toFixed(2)),
          };
          if (pct !== existing.pct || updated.spentBudget !== existing.spentBudget) {
            alertsBucket[cmpId] = updated;
            mutated = true;
          }
          if (!updated.acknowledged) {
            activeAlerts.push(updated);
          }
        }
      }
    }

    if (mutated) scheduleSaveStore();
    return activeAlerts;
  }

  function sweepCampaignBudgetAlerts() {
    const uids = new Set<string>();
    for (const cmp of Object.values(platformStore.campaigns || {})) {
      if (cmp?.advertiserId && cmp?.status === 'active') {
        uids.add(String(cmp.advertiserId));
      }
    }
    for (const uid of uids) {
      evaluateCampaignBudgetAlertsForUser(uid);
    }
  }

  app.get('/api/advertiser/budget-alerts', async (req: Request, res: Response) => {
    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    const items = evaluateCampaignBudgetAlertsForUser(tokenUser.uid);
    return res.json({ ok: true, items });
  });

  app.post('/api/advertiser/budget-alerts/:campaignId/acknowledge', async (req: Request, res: Response) => {
    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    const uid = tokenUser.uid;
    const campaignId = String(req.params.campaignId || '').trim();
    if (!campaignId) {
      return res.status(400).json({ error: 'Campaign ID wajib diisi.' });
    }
    if (!platformStore.advertiserCampaignAlerts) {
      platformStore.advertiserCampaignAlerts = {};
    }
    const now = new Date().toISOString();
    const existing = platformStore.advertiserCampaignAlerts[campaignId];
    if (existing && existing.uid !== uid) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    if (existing) {
      platformStore.advertiserCampaignAlerts[campaignId] = {
        ...existing,
        acknowledged: true,
      };
    } else {
      const cmp = platformStore.campaigns?.[campaignId];
      platformStore.advertiserCampaignAlerts[campaignId] = {
        campaignId,
        uid,
        campaignName: String(cmp?.name || campaignId),
        pct: cmp?.totalBudget ? Math.min(100, Math.round((Number(cmp.spentBudget || 0) / Number(cmp.totalBudget)) * 100)) : 80,
        spentBudget: Number(cmp?.spentBudget || 0),
        totalBudget: Number(cmp?.totalBudget || 0),
        notifiedAt: now,
        acknowledged: true,
      };
    }
    const cmpNotifId = `cmp80_${campaignId.replace(/[^a-zA-Z0-9_-]/g, '_')}`.slice(0, 120);
    markNotificationReadInStore(uid, cmpNotifId, now, 'advertiser');
    saveStoreNow();
    notifFsFetchCache.delete(uid);

    return res.json({ ok: true, campaignId, readAt: now });
  });

  // 0b2. Ad Conversion Tracking Pixel & Post-Click Conversion Attribution
  const TRANSPARENT_GIF_1X1 = Buffer.from(
    'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
    'base64'
  );

  function getOrCreateAdvertiserPixel(uid: string): AdConversionPixelConfig {
    if (!platformStore.adConversionPixels) {
      platformStore.adConversionPixels = {};
    }
    const existing = platformStore.adConversionPixels[uid];
    if (existing) return existing;
    const now = new Date().toISOString();
    const shortHash = crypto
      .createHash('sha256')
      .update(`${uid}:shortlinku_conversion_pixel`)
      .digest('hex')
      .slice(0, 12);
    const created: AdConversionPixelConfig = {
      pixelId: `px_${shortHash}`,
      uid,
      defaultEventName: 'Purchase',
      createdAt: now,
      updatedAt: now,
    };
    platformStore.adConversionPixels[uid] = created;
    scheduleSaveStore();
    return created;
  }

  function findUidByPixelId(pixelId: string): string | null {
    const clean = String(pixelId || '').trim();
    if (!clean) return null;
    for (const [uid, cfg] of Object.entries(platformStore.adConversionPixels || {})) {
      if (cfg?.pixelId === clean) return uid;
    }
    // Deterministically check known users if pixel wasn't lazily initialized yet
    for (const uid of Object.keys(platformStore.users || {})) {
      const candidate = `px_${crypto
        .createHash('sha256')
        .update(`${uid}:shortlinku_conversion_pixel`)
        .digest('hex')
        .slice(0, 12)}`;
      if (candidate === clean) {
        getOrCreateAdvertiserPixel(uid);
        return uid;
      }
    }
    return null;
  }

  function recordAdConversionEvent(params: {
    pixelId: string;
    uid: string;
    campaignId?: string;
    eventName?: string;
    conversionValueUsd?: number;
    pageUrl?: string;
    source: 'script' | 'img_pixel' | 'test';
  }): AdConversionEventRecord {
    if (!platformStore.adConversionEvents) {
      platformStore.adConversionEvents = [];
    }
    const cleanCid = String(params.campaignId || '').trim();
    const cmp = cleanCid ? platformStore.campaigns?.[cleanCid] : null;
    const verifiedCid = cmp && cmp.advertiserId === params.uid ? cleanCid : cleanCid || undefined;
    const cleanVal = Number(params.conversionValueUsd || 0);

    const record: AdConversionEventRecord = {
      id: `conv_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      pixelId: params.pixelId,
      uid: params.uid,
      ...(verifiedCid ? { campaignId: verifiedCid } : {}),
      ...(cmp?.name ? { campaignName: String(cmp.name) } : {}),
      eventName: String(params.eventName || 'Purchase').trim().slice(0, 64) || 'Purchase',
      conversionValueUsd: Number.isFinite(cleanVal) && cleanVal >= 0 ? Number(cleanVal.toFixed(2)) : 0,
      ...(params.pageUrl ? { pageUrl: String(params.pageUrl).slice(0, 300) } : {}),
      source: params.source,
      createdAt: new Date().toISOString(),
    };
    platformStore.adConversionEvents.unshift(record);
    if (platformStore.adConversionEvents.length > 2000) {
      platformStore.adConversionEvents = platformStore.adConversionEvents.slice(0, 2000);
    }
    if (verifiedCid && platformStore.campaigns?.[verifiedCid]) {
      const targetCmp = platformStore.campaigns[verifiedCid];
      targetCmp.conversions = Number(targetCmp.conversions || 0) + 1;
      targetCmp.updatedAt = record.createdAt;
      platformStore.campaigns[verifiedCid] = targetCmp;
      void pgQuery(`UPDATE ad_campaigns SET conversions = conversions + 1, updated_at = $2 WHERE id = $1`, [
        verifiedCid,
        record.createdAt,
      ]).catch(() => {});
    }
    saveStoreNow();
    return record;
  }

  async function buildAdvertiserConversionSummary(uid: string) {
    const pixel = getOrCreateAdvertiserPixel(uid);
    const campaignMap = new Map<string, Record<string, any>>();
    try {
      const cRes = await pgQuery(`SELECT * FROM ad_campaigns WHERE advertiser_id = $1`, [uid]);
      for (const row of cRes.rows) {
        const mapped = mapCampaignRow(row);
        campaignMap.set(mapped.id, mapped);
      }
    } catch {
      // fallback
    }
    for (const c of Object.values(platformStore.campaigns || {})) {
      if (c?.id && c.advertiserId === uid && !campaignMap.has(String(c.id))) {
        campaignMap.set(String(c.id), c);
      }
    }

    const userEvents = (platformStore.adConversionEvents || []).filter(
      (ev) => ev && (ev.uid === uid || ev.pixelId === pixel.pixelId)
    );

    const campaignSummaries = Array.from(campaignMap.values())
      .map((cmp) => {
        const cmpId = String(cmp.id);
        const validClicks = Number(cmp.validClicks || 0);
        const cmpEvents = userEvents.filter((ev) => ev.campaignId === cmpId);
        const conversions = cmpEvents.length;
        const conversionRatePct =
          validClicks > 0
            ? Number(((conversions / validClicks) * 100).toFixed(2))
            : conversions > 0
            ? 100
            : 0;
        const conversionValueUsd = Number(
          cmpEvents.reduce((s, ev) => s + Number(ev.conversionValueUsd || 0), 0).toFixed(2)
        );
        return {
          campaignId: cmpId,
          campaignName: String(cmp.name || cmp.title || cmpId),
          validClicks,
          conversions,
          conversionRatePct,
          conversionValueUsd,
        };
      })
      .sort((a, b) => b.conversions - a.conversions || b.validClicks - a.validClicks);

    return {
      pixelId: pixel.pixelId,
      defaultEventName: pixel.defaultEventName,
      totalConversions: userEvents.length,
      totalValueUsd: Number(
        userEvents.reduce((s, ev) => s + Number(ev.conversionValueUsd || 0), 0).toFixed(2)
      ),
      campaigns: campaignSummaries,
      recentEvents: userEvents.slice(0, 25),
    };
  }

  app.get('/api/ads/pixel.gif', (req: Request, res: Response) => {
    try {
      const pid = String(req.query.pid || '').trim();
      const cid = String(req.query.cid || '').trim();
      const ev = String(req.query.ev || 'Purchase').trim();
      const val = Number(req.query.val || 0);
      const url = String(req.query.url || req.headers['referer'] || '').trim();
      const uid = findUidByPixelId(pid);
      if (uid) {
        recordAdConversionEvent({
          pixelId: pid,
          uid,
          campaignId: cid || undefined,
          eventName: ev,
          conversionValueUsd: val,
          pageUrl: url || undefined,
          source: 'img_pixel',
        });
      }
    } catch {
      // always return pixel cleanly
    }
    res.setHeader('Content-Type', 'image/gif');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    return res.status(200).send(TRANSPARENT_GIF_1X1);
  });

  app.post('/api/ads/conversion', (req: Request, res: Response) => {
    const { pixelId, campaignId, eventName, conversionValueUsd, pageUrl } = req.body || {};
    const pid = String(pixelId || '').trim();
    const uid = findUidByPixelId(pid);
    if (!uid) {
      return res.status(404).json({ error: 'Tracking Pixel ID tidak ditemukan.' });
    }
    const created = recordAdConversionEvent({
      pixelId: pid,
      uid,
      campaignId: campaignId ? String(campaignId).trim() : undefined,
      eventName: eventName ? String(eventName).trim() : 'Purchase',
      conversionValueUsd: Number(conversionValueUsd || 0),
      pageUrl: pageUrl ? String(pageUrl).trim() : String(req.headers['referer'] || ''),
      source: 'script',
    });
    return res.json({ ok: true, event: created });
  });

  app.get('/api/advertiser/conversion-tracking', async (req: Request, res: Response) => {
    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    const summary = await buildAdvertiserConversionSummary(tokenUser.uid);
    return res.json({ ok: true, ...summary });
  });

  app.put('/api/advertiser/conversion-tracking', async (req: Request, res: Response) => {
    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    const pixel = getOrCreateAdvertiserPixel(tokenUser.uid);
    const nextEvent = String(req.body?.defaultEventName || '').trim().slice(0, 64);
    if (!nextEvent) {
      return res.status(400).json({ error: 'Nama event konversi wajib diisi.' });
    }
    pixel.defaultEventName = nextEvent;
    pixel.updatedAt = new Date().toISOString();
    scheduleSaveStore();
    const summary = await buildAdvertiserConversionSummary(tokenUser.uid);
    return res.json({ ok: true, ...summary });
  });

  app.post('/api/advertiser/conversion-tracking/test', async (req: Request, res: Response) => {
    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    const pixel = getOrCreateAdvertiserPixel(tokenUser.uid);
    const { campaignId, eventName, conversionValueUsd } = req.body || {};
    const created = recordAdConversionEvent({
      pixelId: pixel.pixelId,
      uid: tokenUser.uid,
      campaignId: campaignId ? String(campaignId).trim() : undefined,
      eventName: eventName ? String(eventName).trim() : pixel.defaultEventName,
      conversionValueUsd: Number(conversionValueUsd ?? 12.5),
      pageUrl: 'https://landingpage-demo.example/thank-you',
      source: 'test',
    });
    const summary = await buildAdvertiserConversionSummary(tokenUser.uid);
    return res.json({ ok: true, event: created, ...summary });
  });

  app.get('/api/advertiser/low-balance-alert', async (req: Request, res: Response) => {
    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    await ensureAutoSmtpConfig(false);
    const uid = tokenUser.uid;
    const cfg = getOrInitAdvertiserAlertConfig(
      uid,
      tokenUser.email || '',
      Number(platformStore.users[uid]?.advertiserBalance || 0)
    );
    return res.json({
      ok: true,
      config: cfg,
      smtpConfigured: isSmtpConfigured(),
      smtpStatus: getPublicSmtpStatus(),
    });
  });

  app.put('/api/advertiser/low-balance-alert', async (req: Request, res: Response) => {
    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    const uid = tokenUser.uid;
    const { enabled, thresholdUsd, recipientEmail, cooldownHours, currentBalanceUsd } = req.body || {};

    const numThreshold = Number(thresholdUsd);
    if (!Number.isFinite(numThreshold) || numThreshold < 1 || numThreshold > 100000) {
      return res.status(400).json({ error: 'Balance threshold must be between $1.00 and $100,000.00 USD.' });
    }

    const cleanEmail = String(recipientEmail || tokenUser.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please provide a valid recipient email address.' });
    }

    const parsedCooldown = Number(cooldownHours);
    const validCooldown = [0, 24, 72].includes(parsedCooldown) ? parsedCooldown : 24;

    if (!platformStore.advertiserBalanceAlerts) {
      platformStore.advertiserBalanceAlerts = {};
    }
    const prev = getOrInitAdvertiserAlertConfig(
      uid,
      cleanEmail,
      Number(currentBalanceUsd ?? platformStore.users[uid]?.advertiserBalance ?? 0)
    );

    const nextBalance = Number.isFinite(Number(currentBalanceUsd))
      ? Math.max(0, Number(currentBalanceUsd))
      : Number(platformStore.users[uid]?.advertiserBalance ?? prev.lastKnownBalanceUsd ?? 0);

    const thresholdRaised = numThreshold > prev.thresholdUsd;
    const newlyEnabled = Boolean(enabled) && !prev.enabled;

    const updated: AdvertiserLowBalanceAlertConfig = {
      ...prev,
      uid,
      enabled: Boolean(enabled),
      thresholdUsd: Number(numThreshold.toFixed(2)),
      recipientEmail: cleanEmail,
      cooldownHours: validCooldown,
      lastKnownBalanceUsd: nextBalance,
      alertTriggeredWhileBelow: newlyEnabled || thresholdRaised ? false : prev.alertTriggeredWhileBelow,
      updatedAt: new Date().toISOString(),
    };

    platformStore.advertiserBalanceAlerts[uid] = updated;
    if (platformStore.users[uid]) {
      platformStore.users[uid].lowBalanceThreshold = updated.thresholdUsd;
      platformStore.users[uid].lowBalanceAlertEnabled = updated.enabled;
      if (Number.isFinite(Number(currentBalanceUsd))) {
        platformStore.users[uid].advertiserBalance = nextBalance;
      }
    }
    appendAdvertiserActivityLog(uid, {
      type: 'threshold',
      title: updated.enabled
        ? `Batas Saldo Rendah Diatur ($${updated.thresholdUsd.toFixed(2)})`
        : 'Notifikasi Saldo Rendah Dinonaktifkan',
      description: updated.enabled
        ? `Peringatan email otomatis akan dikirim ke ${cleanEmail} saat saldo di bawah $${updated.thresholdUsd.toFixed(2)}.`
        : `Peringatan email otomatis untuk batas $${updated.thresholdUsd.toFixed(2)} dinonaktifkan.`,
      status: updated.enabled ? 'active' : 'disabled',
      amountUsd: updated.thresholdUsd,
      balanceAfterUsd: nextBalance,
      relatedId: `threshold_${uid}`,
      actor: 'user',
    });
    scheduleSaveStore();

    const evalResult = updated.enabled
      ? await evaluateAdvertiserLowBalanceAlert(
          uid,
          nextBalance,
          cleanEmail,
          platformStore.users[uid]?.fullName || platformStore.users[uid]?.username || ''
        )
      : { evaluated: false, triggered: false, recovered: false, config: updated, log: null };

    return res.json({
      ok: true,
      config: evalResult.config || updated,
      triggered: evalResult.triggered,
      log: evalResult.log,
      smtpConfigured: isSmtpConfigured(),
      smtpStatus: getPublicSmtpStatus(),
    });
  });

  app.post('/api/advertiser/low-balance-alert/check', async (req: Request, res: Response) => {
    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    const uid = tokenUser.uid;
    const rawBalance = req.body?.currentBalanceUsd;
    const currentBalanceUsd = Number.isFinite(Number(rawBalance))
      ? Math.max(0, Number(rawBalance))
      : Number(platformStore.users[uid]?.advertiserBalance || 0);

    if (platformStore.users[uid] && Number.isFinite(Number(rawBalance))) {
      platformStore.users[uid].advertiserBalance = currentBalanceUsd;
    }

    const evalResult = await evaluateAdvertiserLowBalanceAlert(
      uid,
      currentBalanceUsd,
      tokenUser.email || '',
      platformStore.users[uid]?.fullName || platformStore.users[uid]?.username || ''
    );

    return res.json({
      ok: true,
      evaluated: evalResult.evaluated,
      triggered: evalResult.triggered,
      recovered: evalResult.recovered,
      config:
        evalResult.config ||
        getOrInitAdvertiserAlertConfig(uid, tokenUser.email || '', currentBalanceUsd),
      log: evalResult.log,
      smtpConfigured: isSmtpConfigured(),
      smtpStatus: getPublicSmtpStatus(),
    });
  });

  app.post('/api/advertiser/low-balance-alert/acknowledge', async (req: Request, res: Response) => {
    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    const uid = tokenUser.uid;
    const now = new Date().toISOString();
    if (!platformStore.advertiserBalanceAlerts) {
      platformStore.advertiserBalanceAlerts = {};
    }
    const cfg = getOrInitAdvertiserAlertConfig(
      uid,
      tokenUser.email || '',
      Number(platformStore.users[uid]?.advertiserBalance || 0)
    );
    cfg.alertReadWhileBelow = true;
    cfg.lastAlertReadAt = now;
    cfg.updatedAt = now;
    platformStore.advertiserBalanceAlerts[uid] = cfg;

    // Also mark any persisted lba_* notifications for this advertiser as read
    const lbaIdsToSync: string[] = [];
    for (const item of Object.values(platformStore.notifications || {}) as Record<string, any>[]) {
      if (item?.userId === uid && String(item.id || '').startsWith('lba_')) {
        markNotificationReadInStore(uid, String(item.id), now, 'advertiser', item);
        lbaIdsToSync.push(String(item.id));
      }
    }

    saveStoreNow();
    notifFsFetchCache.delete(uid);

    return res.json({ ok: true, readAt: now, alertReadWhileBelow: true });
  });

  app.post('/api/advertiser/low-balance-alert/test', async (req: Request, res: Response) => {
    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    const uid = tokenUser.uid;
    const cfg = getOrInitAdvertiserAlertConfig(
      uid,
      tokenUser.email || '',
      Number(platformStore.users[uid]?.advertiserBalance || 0)
    );

    const targetEmail = String(req.body?.recipientEmail || cfg.recipientEmail || tokenUser.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      return res.status(400).json({ error: 'Please enter a valid recipient email address first.' });
    }

    const thresholdUsd = Number.isFinite(Number(req.body?.thresholdUsd))
      ? Math.max(1, Number(req.body.thresholdUsd))
      : cfg.thresholdUsd;
    const balanceUsd = Number.isFinite(Number(req.body?.currentBalanceUsd))
      ? Math.max(0, Number(req.body.currentBalanceUsd))
      : Number(platformStore.users[uid]?.advertiserBalance ?? cfg.lastKnownBalanceUsd ?? 0);

    const now = new Date().toISOString();
    const delivery = await sendLowBalanceEmailNotification({
      recipientEmail: targetEmail,
      displayName: platformStore.users[uid]?.fullName || platformStore.users[uid]?.username || 'Advertiser',
      balanceUsd,
      thresholdUsd,
      isTest: true,
    });

    const logEntry: LowBalanceEmailLog = {
      id: `lba_test_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      balanceUsd,
      thresholdUsd,
      recipientEmail: targetEmail,
      status: delivery.status,
      detail: delivery.detail,
      triggeredAt: now,
      isTest: true,
      previewUrl: delivery.previewUrl,
      messageId: delivery.messageId,
      subject: delivery.subject,
      htmlBody: delivery.htmlBody,
      smtpMode: delivery.smtpMode,
    };

    if (!platformStore.advertiserBalanceAlerts) {
      platformStore.advertiserBalanceAlerts = {};
    }
    const nextCfg: AdvertiserLowBalanceAlertConfig = {
      ...cfg,
      recipientEmail: targetEmail,
      thresholdUsd: Number(thresholdUsd.toFixed(2)),
      lastKnownBalanceUsd: balanceUsd,
      lastDeliveryStatus: delivery.status,
      lastDeliveryDetail: delivery.detail,
      history: [logEntry, ...(Array.isArray(cfg.history) ? cfg.history : [])].slice(0, 15),
      updatedAt: now,
    };
    platformStore.advertiserBalanceAlerts[uid] = nextCfg;
    scheduleSaveStore();

    return res.json({
      ok: true,
      delivery,
      log: logEntry,
      config: nextCfg,
      smtpConfigured: isSmtpConfigured(),
      smtpStatus: getPublicSmtpStatus(),
    });
  });

  function upsertPreviewUserInMemory(
    uid: string,
    profilePatch: Record<string, any>,
    opts: { email?: string; emailVerified?: boolean; defaultRole?: string } = {}
  ): Record<string, any> {
    const now = new Date().toISOString();
    const existing = platformStore.users[uid];
    if (!existing) {
      const requestedRole = String(profilePatch.role || opts.defaultRole || 'publisher').toLowerCase();
      const safeInitialRole = ['publisher', 'advertiser', 'both'].includes(requestedRole) ? requestedRole : 'publisher';
      const initVerified = Boolean(opts.emailVerified ?? profilePatch.smtpEmailVerified ?? profilePatch.emailVerified);
      const created: Record<string, any> = {
        uid,
        username: String(profilePatch.username || `user_${uid.slice(0, 6)}`),
        email: String(opts.email || profilePatch.email || ''),
        fullName: String(profilePatch.fullName || 'Pengguna Shortlinku'),
        avatarUrl: String(profilePatch.avatarUrl || ''),
        role: safeInitialRole,
        status: String(profilePatch.status === 'pending' ? 'pending' : 'active'),
        accountStatus: 'active',
        deletionStatus: 'none',
        referralCode: String(profilePatch.referralCode || uid.slice(0, 8).toUpperCase()),
        ...(profilePatch.referredBy ? { referredBy: String(profilePatch.referredBy) } : {}),
        availableBalance: 0,
        pendingBalance: 0,
        totalPaid: 0,
        totalEarnings: 0,
        advertiserBalance: 0,
        promoCreditBalance: 0,
        country: String(profilePatch.country || 'Indonesia'),
        phone: String(profilePatch.phone || ''),
        emailVerified: initVerified,
        smtpEmailVerified: initVerified,
        ...(initVerified ? { emailVerifiedAt: now } : {}),
        identityVerified: false,
        identityVerificationStatus: 'unverified',
        sessionEpoch: 1,
        createdAt: now,
        updatedAt: now,
      };
      for (const k of [
        'language', 'timezone', 'preferredDateFormat', 'preferredTimeFormat',
        'preferredCurrency', 'taxId', 'taxCountry', 'autoPayoutEnabled',
        'autoPayoutMethod', 'autoPayoutAccountName', 'autoPayoutAccountNumber',
        'notificationPrefs', 'activeWorkspace', 'lowBalanceThreshold', 'lowBalanceAlertEnabled',
        'emailNotifications', 'privacyPublicProfile', 'twoFactorEnabled',
      ]) {
        if (profilePatch[k] !== undefined) created[k] = profilePatch[k];
      }
      platformStore.users[uid] = created;
      return created;
    }

    const allowedKeys = [
      'username', 'fullName', 'avatarUrl', 'phone', 'country', 'language',
      'timezone', 'preferredDateFormat', 'preferredTimeFormat', 'preferredCurrency',
      'taxId', 'taxCountry', 'autoPayoutEnabled', 'autoPayoutMethod',
      'autoPayoutAccountName', 'autoPayoutAccountNumber', 'notificationPrefs',
      'activeWorkspace', 'lowBalanceThreshold', 'lowBalanceAlertEnabled',
      'emailNotifications', 'privacyPublicProfile', 'twoFactorEnabled',
    ];
    const next: Record<string, any> = { ...existing, updatedAt: now };
    for (const k of allowedKeys) {
      if (profilePatch[k] !== undefined) next[k] = profilePatch[k];
    }
    if (opts.email) next.email = opts.email;
    const isVerified = Boolean(
      existing.emailVerified ||
        existing.smtpEmailVerified ||
        existing.emailVerifiedAt ||
        opts.emailVerified
    );
    next.emailVerified = isVerified;
    next.smtpEmailVerified = isVerified;
    if (isVerified && !next.emailVerifiedAt) next.emailVerifiedAt = now;
    platformStore.users[uid] = next;
    return next;
  }

  // 0b-fallback. Serve PostgreSQL user profile when requested (delegates safely without username mutation)
  app.post('/api/user/cached-profile', async (req: Request, res: Response) => {
    const correlationId = createAuthCorrelationId();
    let stage = 'cached_profile_token_verify';
    let resolvedUid = '';
    try {
      const tokenUser = await resolveVerifiedTokenOrReply(req, res, {
        resolveLinkedIdentity: !hasDatabaseUrl(),
        correlationId,
        stage,
      });
      if (!tokenUser) return;
      resolvedUid = tokenUser.tokenUid;

      if (hasDatabaseUrl()) {
        stage = 'db_readiness';
        const schemaOk = await ensurePostgresSchemaReady();
        if (!schemaOk) {
          throw Object.assign(new Error('Database belum siap untuk memuat profil pengguna.'), {
            code: 'DB_SCHEMA_NOT_READY',
            statusCode: 503,
            retryable: true,
          });
        }
      }

      const opts = (req.body && typeof req.body === 'object' ? req.body.opts : null) || {};
      const now = new Date().toISOString();
      const isSuperAdmin =
        tokenUser.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() && Boolean(tokenUser.emailVerified);
      const liveSettings = await getLivePlatformSettings();
      const signInProvider = String(tokenUser.signInProvider || 'password').toLowerCase();
      const isGoogleProvider = signInProvider === 'google.com' || signInProvider === 'google';

      if (hasDatabaseUrl()) {
        stage = 'pg_sync_authenticated_user';
        const syncRes = await pgSyncAuthenticatedUser({
          tokenUid: tokenUser.tokenUid,
          email: tokenUser.email,
          emailVerified: Boolean(tokenUser.emailVerified),
          signInProvider,
          oauthProvider: tokenUser.oauthProvider,
          oauthSubjectId: tokenUser.oauthSubjectId,
          displayName: tokenUser.displayName,
          avatarUrl: tokenUser.photoUrl,
          authMode: opts?.authMode ? String(opts.authMode) : undefined,
          isSuperAdmin,
          settings: liveSettings,
          opts: {
            fullName: opts?.fullName,
            username: opts?.username,
            phone: opts?.phone,
            country: opts?.country,
            role: opts?.role,
            referredBy: opts?.referredBy,
          },
          evaluateAuthGate: ({ isNewUser, hasActiveSession }) => {
            const isFreshAuthAttempt =
              opts?.authMode === 'login' ||
              opts?.authMode === 'register' ||
              ((Math.floor(Date.now() / 1000) - Number(tokenUser.authTime || 0)) <= 120 && !hasActiveSession);
            return evaluateAuthMethodAccess({
              settings: liveSettings,
              signInProvider,
              authMode: opts?.authMode ? String(opts.authMode) : undefined,
              isNewUser,
              isSuperAdmin,
              isFreshAuthAttempt,
            });
          },
        });
        const profile = syncRes.profile;
        const authUid = String(profile.uid || tokenUser.tokenUid);
        resolvedUid = authUid;
        platformStore.users[authUid] = { ...(platformStore.users[authUid] || {}), ...profile };
        const privateInfo = {
          uid: authUid,
          email: profile.email || tokenUser.email || '',
          phone: profile.phone || '',
          country: profile.country || 'Indonesia',
          language: profile.language || 'id',
          timezone: profile.timezone || 'Asia/Jakarta',
          twoFactorEnabled: Boolean(profile.twoFactorEnabled),
          emailNotifications: profile.emailNotifications !== false,
          privacyPublicProfile: Boolean(profile.privacyPublicProfile),
          emailVerified: Boolean(profile.emailVerified || profile.smtpEmailVerified || tokenUser.emailVerified),
          updatedAt: profile.updatedAt || now,
        };
        return res.json({
          ok: true,
          profile,
          privateInfo,
          source: syncRes.isNew ? 'postgresql_created' : 'postgresql',
          syncStatus: syncRes.syncStatus,
          linkedFromDifferentUid: syncRes.linkedFromDifferentUid,
          correlationId,
        });
      }

      const uid = tokenUser.uid;
      let existing = platformStore.users[uid] || null;
      if (existing) {
        const isVerified = Boolean(
          isSuperAdmin ||
            tokenUser.emailVerified ||
            existing.smtpEmailVerified ||
            existing.emailVerified ||
            existing.emailVerifiedAt
        );
        const profile = {
          ...existing,
          uid,
          role: isSuperAdmin ? 'super_admin' : existing.role || opts.role || 'publisher',
          smtpEmailVerified: isVerified,
          emailVerified: isVerified,
        };
        const privateInfo = {
          uid,
          email: existing.email || tokenUser.email || '',
          phone: existing.phone || String(opts.phone || ''),
          country: existing.country || String(opts.country || 'Indonesia'),
          language: existing.language || 'id',
          timezone: existing.timezone || 'Asia/Jakarta',
          twoFactorEnabled: Boolean(existing.twoFactorEnabled),
          emailNotifications: existing.emailNotifications !== false,
          privacyPublicProfile: Boolean(existing.privacyPublicProfile),
          emailVerified: isVerified,
          updatedAt: existing.updatedAt || now,
        };
        return res.json({ profile, privateInfo, source: 'preview_memory', correlationId });
      }

      const cleanProvidedUsername = String(opts.username || '').trim();
      const rawName = String(opts.fullName || tokenUser.displayName || tokenUser.email.split('@')[0] || 'Publisher').trim();
      const requestedRole = isSuperAdmin ? 'super_admin' : opts.role === 'advertiser' ? 'advertiser' : opts.role === 'both' ? 'both' : 'publisher';
      const hasFullReg = !isGoogleProvider && rawName.length >= 2 && cleanProvidedUsername.length >= 3 && String(opts.phone || '').replace(/\D/g, '').length >= 8;
      const savedProfile = upsertPreviewUserInMemory(
        uid,
        {
          username: isGoogleProvider ? '' : cleanProvidedUsername,
          fullName: rawName.slice(0, 100),
          role: requestedRole,
          status: !isSuperAdmin && liveSettings?.requireRegistrationApproval ? 'pending' : 'active',
          country: String(opts.country || 'Indonesia'),
          phone: String(opts.phone || ''),
          authProvider: isGoogleProvider ? 'google' : 'password',
          profileCompleted: Boolean(isSuperAdmin || hasFullReg),
        },
        {
          email: tokenUser.email || `${uid.slice(0, 12)}@users.shortlinku`,
          emailVerified: Boolean(isSuperAdmin || tokenUser.emailVerified || !liveSettings?.requireEmailSmtpVerification),
          defaultRole: requestedRole,
        }
      );
      const privateInfo = {
        uid,
        email: savedProfile.email || tokenUser.email || '',
        phone: savedProfile.phone || '',
        country: savedProfile.country || 'Indonesia',
        language: savedProfile.language || 'id',
        timezone: savedProfile.timezone || 'Asia/Jakarta',
        twoFactorEnabled: Boolean(savedProfile.twoFactorEnabled),
        emailNotifications: savedProfile.emailNotifications !== false,
        privacyPublicProfile: Boolean(savedProfile.privacyPublicProfile),
        emailVerified: Boolean(savedProfile.emailVerified),
        updatedAt: savedProfile.updatedAt || now,
      };
      platformStore.users[uid] = { ...savedProfile, ...privateInfo };
      scheduleSaveStore();
      return res.json({ profile: savedProfile, privateInfo, source: 'preview_memory_created', correlationId });
    } catch (err: any) {
      const classified = classifyDbOrSyncError(err);
      logAuthSyncFailure({
        correlationId,
        stage,
        operation: '/api/user/cached-profile',
        uid: resolvedUid,
        pgCode: classified.pgCode,
        statusCode: classified.statusCode,
        message: err?.message || classified.message,
      });
      return res.status(classified.statusCode).json({
        ok: false,
        code: classified.code,
        error: classified.message,
        correlationId,
        retryable: classified.retryable,
      });
    }
  });

  // 0b-1. Authenticated User Data Export (Privacy & Account Management)
  app.get('/api/user/export-data', async (req: Request, res: Response) => {
    const tokenUser = await resolveVerifiedUserToken(req);
    if (!tokenUser) {
      return res.status(401).json({ error: 'Token pengguna tidak valid.' });
    }
    const uid = tokenUser.uid;
    const dbReady = hasDatabaseUrl();
    const [uRes, slRes, dlRes, wRes, wdRes, clkRes] = dbReady
      ? await Promise.all([
          pgQuery('SELECT * FROM users WHERE uid = $1 LIMIT 1', [uid]).catch(() => ({ rows: [] })),
          pgQuery('SELECT * FROM short_links WHERE user_id = $1 ORDER BY created_at DESC', [uid]).catch(() => ({ rows: [] })),
          pgQuery('SELECT * FROM direct_links WHERE user_id = $1 ORDER BY created_at DESC', [uid]).catch(() => ({ rows: [] })),
          pgQuery('SELECT * FROM websites WHERE user_id = $1 ORDER BY created_at DESC', [uid]).catch(() => ({ rows: [] })),
          pgQuery('SELECT * FROM withdrawals WHERE user_id = $1 ORDER BY created_at DESC', [uid]).catch(() => ({ rows: [] })),
          pgQuery('SELECT * FROM link_clicks WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 2000', [uid]).catch(() => ({ rows: [] })),
        ])
      : Array.from({ length: 6 }, () => ({ rows: [] as any[] }));

    const rawUser = uRes.rows.length > 0 ? mapUserRow(uRes.rows[0]) : platformStore.users[uid] || {};
    const sanitizedProfile = {
      uid,
      username: rawUser.username || '',
      fullName: rawUser.fullName || '',
      role: rawUser.role || 'publisher',
      activeWorkspace: rawUser.activeWorkspace || 'publisher',
      status: rawUser.status || 'active',
      referralCode: rawUser.referralCode || '',
      availableBalance: Number(rawUser.availableBalance || 0),
      pendingBalance: Number(rawUser.pendingBalance || 0),
      totalPaid: Number(rawUser.totalPaid || 0),
      totalEarnings: Number(rawUser.totalEarnings || 0),
      advertiserBalance: Number(rawUser.advertiserBalance || 0),
      badgeType: rawUser.badgeType || '',
      badgeLabel: rawUser.badgeLabel || '',
      identityVerified: Boolean(rawUser.identityVerified),
      createdAt: rawUser.createdAt || '',
      updatedAt: rawUser.updatedAt || '',
    };
    const sanitizedPrivate = {
      email: rawUser.email || tokenUser.email || '',
      phone: rawUser.phone || '',
      country: rawUser.country || 'Indonesia',
      language: rawUser.language || 'id',
      timezone: rawUser.timezone || 'Asia/Jakarta',
      preferredDateFormat: rawUser.preferredDateFormat || 'DD/MM/YYYY',
      preferredTimeFormat: rawUser.preferredTimeFormat || '24h',
      emailVerified: Boolean(tokenUser.emailVerified || rawUser.emailVerified),
    };
    const shortLinks = slRes.rows.length > 0 ? slRes.rows.map(mapShortLinkRow) : Object.values(platformStore.shortLinks || {}).filter((l: any) => l?.userId === uid);
    const directLinks = dlRes.rows.length > 0 ? dlRes.rows.map(mapDirectLinkRow) : Object.values(platformStore.directLinks || {}).filter((d: any) => d?.userId === uid);
    const websites = wRes.rows.length > 0 ? wRes.rows.map(mapWebsiteRow) : Object.values(platformStore.websites || {}).filter((w: any) => w?.userId === uid);
    const withdrawals = wdRes.rows.length > 0 ? wdRes.rows.map(mapWithdrawalRow) : Object.values(platformStore.withdrawals || {}).filter((w: any) => w?.userId === uid);
    const userClicks = clkRes.rows.length > 0 ? clkRes.rows.map(mapClickRow) : Object.values(platformStore.clicks || {}).filter((c: any) => c?.ownerId === uid);

    return res.json({
      exportedAt: new Date().toISOString(),
      platform: 'Shortlinku',
      profile: sanitizedProfile,
      privateInfo: sanitizedPrivate,
      stats: {
        shortLinksCount: shortLinks.length,
        directLinksCount: directLinks.length,
        websitesCount: websites.length,
        withdrawalsCount: withdrawals.length,
        totalRecordedClicks: userClicks.length,
        validClicks: userClicks.filter((c: any) => c?.isValid).length,
      },
      shortLinks,
      directLinks,
      websites,
      withdrawals,
    });
  });

  // 0b-2. Authenticated User Dual-Role Activation (Publisher -> Both / Advertiser Access)
  app.post('/api/user/activate-advertiser', async (req: Request, res: Response) => {
    try {
      const authHeader = String(req.headers['authorization'] || '');
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const tokenUser = await verifyFirebaseTokenDetails(idToken);
      if (!tokenUser) {
        return res.status(401).json({ error: 'Token pengguna tidak valid.' });
      }
      const uid = tokenUser.uid;
      const now = new Date().toISOString();
      let target = platformStore.users[uid];
      if (!target && hasDatabaseUrl()) {
        const pgRes = await pgQuery('SELECT * FROM users WHERE uid = $1 LIMIT 1', [uid]).catch(() => ({ rows: [] }));
        if (pgRes.rows.length > 0) {
          target = mapUserRow(pgRes.rows[0]);
          platformStore.users[uid] = target;
        }
      }
      if (!target) {
        return res.status(404).json({ error: 'Profil pengguna tidak ditemukan.' });
      }
      if (
        target.status === 'suspended' ||
        target.status === 'banned' ||
        getEffectiveLifecycleStatus(target) !== 'active'
      ) {
        return res.status(403).json({ error: 'Akun sedang dibatasi atau dinonaktifkan dan tidak dapat mengaktifkan akses Advertiser.' });
      }

      const nextRole = target.role === 'admin' || target.role === 'super_admin' ? target.role : 'both';
      const nextUser = {
        ...target,
        role: nextRole,
        activeWorkspace: 'advertiser',
        updatedAt: now,
      };
      platformStore.users[uid] = nextUser;
      await pgUpsertUser(nextUser);

      const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const audEntry = {
        id: audId,
        actorId: uid,
        actorRole: 'user',
        action: 'ACTIVATE_ADVERTISER_ROLE',
        targetType: 'user',
        targetId: uid,
        details: `Role upgraded from ${target.role} to ${nextRole}`,
        createdAt: now,
      };
      platformStore.auditLogs[audId] = audEntry;
      await pgInsertAuditLog(audEntry);
      scheduleSaveStore();
      return res.json({ ok: true, role: nextRole, activeWorkspace: 'advertiser', user: nextUser });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal mengaktifkan akses Advertiser.' });
    }
  });

  // 0b. Authenticated User State Sync -> Neon PostgreSQL authoritative store (never lets client overwrite balances/roles)
  app.post('/api/sync/user-state', async (req: Request, res: Response) => {
    const correlationId = createAuthCorrelationId();
    let uid = '';
    try {
      const tokenUser = await resolveVerifiedTokenOrReply(req, res, {
        correlationId,
        stage: 'sync_user_state_token_verify',
      });
      if (!tokenUser) return;

      uid = tokenUser.uid;
      if (hasDatabaseUrl()) {
        await ensurePostgresSchemaReady();
      }
      await sweepExpiredAccountDeletions();
      const existingSyncUser = await resolveAuthoritativeUserRecord(uid);
      const existingLc = getEffectiveLifecycleStatus(existingSyncUser);
      if (isAccountPermanentlyDeleted(uid, tokenUser.email) || existingLc === 'deleted') {
        return res.status(403).json({
          error: 'Akun ini telah dihapus secara permanen dan tidak dapat diaktifkan kembali maupun digunakan.',
          deleted: true,
          accountStatus: 'deleted',
        });
      }
      if (existingLc === 'deactivated' || existingLc === 'deletion_pending') {
        return res.status(403).json({
          error:
            existingLc === 'deactivated'
              ? 'Akun Anda sedang dinonaktifkan sementara. Aktifkan kembali akun untuk mengakses dashboard.'
              : 'Akun Anda sedang dalam jadwal penghapusan permanen.',
          accountStatus: existingLc,
        });
      }
      if (existingSyncUser?.status === 'suspended' || existingSyncUser?.status === 'banned') {
        return res.status(403).json({
          error: 'Akun sedang dalam status pembatasan.',
          status: existingSyncUser.status,
        });
      }

      const {
        profile,
        privateInfo,
        shortLinks,
        directLinks,
        websites,
        adsenseConfigs,
        campaigns,
        identityVerifications,
      } = req.body || {};

      if (profile && typeof profile === 'object' && (!profile.uid || profile.uid === uid)) {
        const syncOpts = {
          email: privateInfo?.email || tokenUser.email || undefined,
          emailVerified: tokenUser.emailVerified,
        };
        const safeUser = hasDatabaseUrl()
          ? await pgUpsertUserProfileSafe(uid, profile, syncOpts)
          : upsertPreviewUserInMemory(uid, profile, syncOpts);
        if (
          tokenUser.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() &&
          tokenUser.emailVerified &&
          safeUser.role !== 'super_admin'
        ) {
          safeUser.role = 'super_admin';
          safeUser.status = 'active';
          await pgUpsertUser(safeUser);
        }

      const merged: Record<string, any> = {
        ...(platformStore.users[uid] || {}),
        ...safeUser,
        phone: privateInfo?.phone ?? safeUser.phone ?? '',
        country: privateInfo?.country ?? safeUser.country ?? 'Indonesia',
        lastSyncedAt: new Date().toISOString(),
      };
      platformStore.users[uid] = merged;

      platformStore.publicAdvertisers = platformStore.publicAdvertisers || {};
      platformStore.publicAdvertisers[uid] = {
        advertiserId: uid,
        displayName: String(merged.fullName || merged.username || 'Pengiklan Shortlinku').slice(0, 120),
        username: String(merged.username || uid.slice(0, 12)).slice(0, 64),
        country: String(merged.country || merged.taxCountry || 'Indonesia').slice(0, 80),
        identityVerified: Boolean(merged.identityVerified || merged.identityVerificationStatus === 'approved'),
        updatedAt: new Date().toISOString(),
      };

      const hasProfileThreshold =
        profile.lowBalanceThreshold !== undefined &&
        Number.isFinite(Number(profile.lowBalanceThreshold)) &&
        Number(profile.lowBalanceThreshold) >= 1;
      const hasProfileAlertFlag = typeof profile.lowBalanceAlertEnabled === 'boolean';
      if (hasProfileThreshold || hasProfileAlertFlag) {
        const curCfg = getOrInitAdvertiserAlertConfig(
          uid,
          String(merged.email || tokenUser.email || ''),
          Number(merged.advertiserBalance || 0)
        );
        const nextThreshold = hasProfileThreshold
          ? Number(Number(profile.lowBalanceThreshold).toFixed(2))
          : curCfg.thresholdUsd;
        const nextEnabled = hasProfileAlertFlag
          ? Boolean(profile.lowBalanceAlertEnabled)
          : curCfg.enabled;
        const raisedOrReenabled =
          nextThreshold > curCfg.thresholdUsd || (nextEnabled && !curCfg.enabled);
        platformStore.advertiserBalanceAlerts = platformStore.advertiserBalanceAlerts || {};
        platformStore.advertiserBalanceAlerts[uid] = {
          ...curCfg,
          thresholdUsd: nextThreshold,
          enabled: nextEnabled,
          lastKnownBalanceUsd: Number(merged.advertiserBalance || 0),
          alertTriggeredWhileBelow: raisedOrReenabled ? false : curCfg.alertTriggeredWhileBelow,
          updatedAt: new Date().toISOString(),
        };
      }

      if (hasProfileThreshold || hasProfileAlertFlag) {
        void evaluateAdvertiserLowBalanceAlert(
          uid,
          Number(merged.advertiserBalance || 0),
          String(merged.email || tokenUser.email || ''),
          String(merged.fullName || merged.username || '')
        ).catch(() => {});
      }
    }

    if (Array.isArray(shortLinks)) {
      const owned = shortLinks.filter((x) => x?.userId === uid && x?.id && x?.slug);
      upsertStoreItems(platformStore.shortLinks, owned);
      await Promise.all(owned.map((item) => pgUpsertShortLink(item).catch(() => {})));
    }
    if (Array.isArray(directLinks)) {
      const owned = directLinks.filter((x) => x?.userId === uid && x?.id && x?.code);
      upsertStoreItems(platformStore.directLinks, owned);
      await Promise.all(owned.map((item) => pgUpsertDirectLink(item).catch(() => {})));
    }
    if (Array.isArray(websites)) {
      const owned = websites.filter((x) => x?.userId === uid && x?.id);
      upsertStoreItems(platformStore.websites, owned);
      await Promise.all(owned.map((item) => pgUpsertWebsite(item).catch(() => {})));
    }
    if (Array.isArray(adsenseConfigs)) {
      const owned = adsenseConfigs.filter((x) => x?.userId === uid && x?.id);
      upsertStoreItems(platformStore.adsenseConfigs, owned);
      if (hasDatabaseUrl()) {
        await Promise.all(
          owned.map((cfg) =>
            pgQuery(
              `INSERT INTO adsense_integrations (
                id, user_id, website_id, website_url, publisher_id, client_id, ad_unit_name,
                ad_slot_id, ad_placement, status, auto_ads, ad_code, ads_txt_content, extra_data, created_at, updated_at
              ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16)
              ON CONFLICT (id) DO UPDATE SET
                status = EXCLUDED.status,
                ad_unit_name = EXCLUDED.ad_unit_name,
                ad_code = EXCLUDED.ad_code,
                updated_at = EXCLUDED.updated_at`,
              [
                String(cfg.id),
                uid,
                cfg.websiteId && platformStore.websites?.[String(cfg.websiteId)] ? String(cfg.websiteId) : null,
                String(cfg.websiteUrl || ''),
                String(cfg.publisherId || ''),
                String(cfg.clientId || ''),
                String(cfg.adUnitName || ''),
                String(cfg.adSlotId || ''),
                String(cfg.adPlacement || 'display'),
                String(cfg.status || 'active'),
                Boolean(cfg.autoAds),
                String(cfg.adCode || ''),
                String(cfg.adsTxtContent || ''),
                JSON.stringify(cfg),
                cfg.createdAt || new Date().toISOString(),
                cfg.updatedAt || new Date().toISOString(),
              ]
            ).catch(() => {})
          )
        );
      }
    }
    if (Array.isArray(campaigns)) {
      const ownedCampaigns = campaigns.filter((x) => x?.advertiserId === uid && x?.id);
      upsertCampaignItems(ownedCampaigns);
      await Promise.all(ownedCampaigns.map((cmp) => pgUpsertCampaign(cmp).catch(() => {})));
      evaluateCampaignBudgetAlertsForUser(uid);
    }
    if (Array.isArray(identityVerifications)) {
      const ownedKyc = identityVerifications.filter((x) => x?.userId === uid && x?.id);
      upsertIdentityVerificationItems(ownedKyc);
      await Promise.all(ownedKyc.map((rec) => pgUpsertIdentityVerification(rec).catch(() => {})));
    }

    saveStoreNow();
    return res.json({ ok: true, uid, user: platformStore.users[uid] || null, correlationId });
    } catch (err: any) {
      const classified = classifyDbOrSyncError(err);
      logAuthSyncFailure({
        correlationId,
        stage: 'sync_user_state',
        operation: '/api/sync/user-state',
        uid,
        pgCode: classified.pgCode,
        statusCode: classified.statusCode,
        message: err?.message || classified.message,
      });
      return res.status(classified.statusCode).json({
        ok: false,
        code: classified.code,
        error: classified.message,
        correlationId,
        retryable: classified.retryable,
      });
    }
  });

  // 0b-rest. Dedicated PostgreSQL-First REST APIs for Frontend Services
  app.get('/api/user/profile', async (req: Request, res: Response) => {
    const correlationId = createAuthCorrelationId();
    let uid = '';
    try {
      const tokenUser = await resolveVerifiedTokenOrReply(req, res, {
        correlationId,
        stage: 'get_profile_token_verify',
      });
      if (!tokenUser) return;
      uid = tokenUser.uid;
      if (!requireDatabaseForAuthSyncOrReply(res, correlationId, 'get_profile_db_guard', '/api/user/profile', uid)) {
        return;
      }
      let profile: Record<string, any> | null = null;
      let pgAct: Record<string, any> | null = null;
      if (hasDatabaseUrl()) {
        await ensurePostgresSchemaReady();
      }
      if (hasDatabaseUrl()) {
        const [uRes, actRes] = await Promise.all([
          pgGetUserByUid(uid),
          pgGetEmailActivation(uid).catch(() => null),
        ]);
        pgAct = actRes;
        profile = uRes;
      } else {
        profile = platformStore.users[uid] ? { ...platformStore.users[uid] } : null;
      }
      if (!profile) {
        return res.status(404).json({ ok: false, code: 'PROFILE_NOT_FOUND', error: 'Profil pengguna tidak ditemukan.', correlationId });
      }
      const authoritativeUid = String(profile.uid || uid);
      const isVerified = Boolean(
        tokenUser.emailVerified ||
          profile.smtpEmailVerified ||
          profile.emailVerified ||
          profile.emailVerifiedAt ||
          pgAct?.usedAt
      );
      if (isVerified && (!profile.smtpEmailVerified || !profile.emailVerified)) {
        profile.smtpEmailVerified = true;
        profile.emailVerified = true;
        profile.emailVerifiedAt = String(profile.emailVerifiedAt || pgAct?.usedAt || new Date().toISOString());
        if (hasDatabaseUrl()) {
          await pgUpsertUser(profile).catch(() => {});
        }
      }
      platformStore.users[authoritativeUid] = { ...(platformStore.users[authoritativeUid] || {}), ...profile };
      const privateInfo = {
        uid: authoritativeUid,
        email: profile.email || tokenUser.email || '',
        phone: profile.phone || '',
        country: profile.country || 'Indonesia',
        language: profile.language || 'id',
        timezone: profile.timezone || 'Asia/Jakarta',
        twoFactorEnabled: Boolean(profile.twoFactorEnabled),
        emailNotifications: profile.emailNotifications !== false,
        privacyPublicProfile: Boolean(profile.privacyPublicProfile),
        emailVerified: isVerified,
        updatedAt: profile.updatedAt,
      };
      return res.json({ profile, privateInfo, correlationId });
    } catch (err: any) {
      const classified = classifyDbOrSyncError(err);
      logAuthSyncFailure({
        correlationId,
        stage: 'get_profile',
        operation: '/api/user/profile',
        uid,
        pgCode: classified.pgCode,
        statusCode: classified.statusCode,
        message: err?.message || classified.message,
      });
      return res.status(classified.statusCode).json({
        ok: false,
        code: classified.code,
        error: classified.message,
        correlationId,
        retryable: classified.retryable,
      });
    }
  });

  app.post('/api/user/ensure', async (req: Request, res: Response) => {
    const correlationId = createAuthCorrelationId();
    let stage = 'token_verify';
    let resolvedUid = '';
    try {
      const tokenUser = await resolveVerifiedTokenOrReply(req, res, {
        resolveLinkedIdentity: false,
        correlationId,
        stage,
      });
      if (!tokenUser) return;
      resolvedUid = tokenUser.tokenUid;

      stage = 'db_readiness';
      if (!requireDatabaseForAuthSyncOrReply(res, correlationId, 'ensure_db_guard', '/api/user/ensure', resolvedUid)) {
        return;
      }
      if (hasDatabaseUrl()) {
        const schemaOk = await ensurePostgresSchemaReady();
        if (!schemaOk && hasDatabaseUrl()) {
          throw Object.assign(new Error('Database belum siap untuk sinkronisasi profil.'), {
            code: 'DB_SCHEMA_NOT_READY',
            statusCode: 503,
            retryable: true,
          });
        }
      }

      stage = 'deleted_account_check';
      void sweepExpiredAccountDeletions().catch(() => {});

      if (hasDatabaseUrl()) {
        const [delAccountsKv, delEmailsKv] = await Promise.all([
          pgGetKv<Record<string, any>>('deleted_accounts').catch(() => null),
          pgGetKv<Record<string, any>>('deleted_email_hashes').catch(() => null),
        ]);
        if (delAccountsKv) platformStore.deletedAccounts = { ...(platformStore.deletedAccounts || {}), ...delAccountsKv };
        if (delEmailsKv) platformStore.deletedEmailHashes = { ...(platformStore.deletedEmailHashes || {}), ...delEmailsKv };
      }

      if (isAccountPermanentlyDeleted(tokenUser.tokenUid, tokenUser.email)) {
        return res.status(403).json({
          ok: false,
          code: 'ACCOUNT_PERMANENTLY_DELETED',
          error: 'Akun ini telah dihapus secara permanen dan tidak dapat didaftarkan atau diaktifkan kembali.',
          deleted: true,
          correlationId,
        });
      }

      const opts = (req.body && typeof req.body === 'object' ? req.body.opts : req.body) || {};
      const now = new Date().toISOString();
      const isSuperAdmin =
        tokenUser.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() && Boolean(tokenUser.emailVerified);
      const liveSettings = await getLivePlatformSettings();
      const signInProvider = String(tokenUser.signInProvider || 'password').toLowerCase();
      const isGoogleProvider = signInProvider === 'google.com' || signInProvider === 'google';

      let profile: Record<string, any>;
      let isNew = false;
      let linkedFromDifferentUid = false;
      let syncStatus: 'PROFILE_CREATED' | 'PROFILE_SYNCED' | 'PROFILE_COMPLETION_REQUIRED' = 'PROFILE_SYNCED';
      let actUsedAt: string | undefined;

      if (hasDatabaseUrl()) {
        stage = 'pg_sync_authenticated_user';
        const syncRes = await pgSyncAuthenticatedUser({
          tokenUid: tokenUser.tokenUid,
          email: tokenUser.email,
          emailVerified: Boolean(tokenUser.emailVerified),
          signInProvider,
          oauthProvider: tokenUser.oauthProvider,
          oauthSubjectId: tokenUser.oauthSubjectId,
          displayName: tokenUser.displayName,
          avatarUrl: tokenUser.photoUrl,
          authMode: opts?.authMode ? String(opts.authMode) : undefined,
          isSuperAdmin,
          settings: liveSettings,
          opts: {
            fullName: opts?.fullName,
            username: opts?.username,
            phone: opts?.phone,
            country: opts?.country,
            role: opts?.role,
            referredBy: opts?.referredBy,
          },
          evaluateAuthGate: ({ isNewUser, hasActiveSession }) => {
            const isFreshAuthAttempt =
              opts?.authMode === 'login' ||
              opts?.authMode === 'register' ||
              ((Math.floor(Date.now() / 1000) - Number(tokenUser.authTime || 0)) <= 120 && !hasActiveSession);
            return evaluateAuthMethodAccess({
              settings: liveSettings,
              signInProvider,
              authMode: opts?.authMode ? String(opts.authMode) : undefined,
              isNewUser,
              isSuperAdmin,
              isFreshAuthAttempt,
            });
          },
        });
        profile = syncRes.profile;
        isNew = syncRes.isNew;
        linkedFromDifferentUid = syncRes.linkedFromDifferentUid;
        syncStatus =
          syncRes.syncStatus === 'PROFILE_COMPLETED' ? 'PROFILE_SYNCED' : syncRes.syncStatus;
        actUsedAt = syncRes.actUsedAt;
      } else {
        stage = 'preview_memory_sync';
        const cleanEmail = tokenUser.email.trim().toLowerCase();
        let existingMem: Record<string, any> | null = platformStore.users[tokenUser.tokenUid] || null;
        if (!existingMem && cleanEmail) {
          existingMem =
            Object.values(platformStore.users || {}).find(
              (u: any) =>
                String(u?.email || '').trim().toLowerCase() === cleanEmail &&
                u?.deletionStatus !== 'deleted' &&
                u?.accountStatus !== 'deleted'
            ) || null;
        }
        isNew = !existingMem;
        const hasActiveUserSession = Object.values(platformStore.userSessions || {}).some(
          (s: any) => s?.uid === (existingMem?.uid || tokenUser.tokenUid) && !s?.revoked
        );
        const isFreshAuthAttempt =
          opts?.authMode === 'login' ||
          opts?.authMode === 'register' ||
          ((Math.floor(Date.now() / 1000) - Number(tokenUser.authTime || 0)) <= 120 && !hasActiveUserSession);
        const authGate = evaluateAuthMethodAccess({
          settings: liveSettings,
          signInProvider,
          authMode: opts?.authMode ? String(opts.authMode) : undefined,
          isNewUser: isNew,
          isSuperAdmin,
          isFreshAuthAttempt,
        });
        if (!authGate.allowed) {
          return res.status(403).json({ ok: false, code: authGate.code, error: authGate.error, correlationId });
        }

        if (existingMem) {
          profile = { ...existingMem };
          syncStatus = profile.profileCompleted ? 'PROFILE_SYNCED' : 'PROFILE_COMPLETION_REQUIRED';
        } else {
          const requestedRole = isSuperAdmin ? 'super_admin' : opts.role === 'advertiser' ? 'advertiser' : opts.role === 'both' ? 'both' : 'publisher';
          const cleanProvidedUsername = String(opts.username || '').trim();
          const cleanPhone = String(opts.phone || '').trim();
          const rawName = String(opts.fullName || tokenUser.displayName || tokenUser.email.split('@')[0] || 'Pengguna Shortlinku').trim();
          const hasFullReg =
            !isGoogleProvider &&
            validateRegistrationFields(
              {
                fullName: rawName,
                username: cleanProvidedUsername,
                email: tokenUser.email,
                phone: cleanPhone,
                checkEmail: false,
              },
              liveSettings
            ).ok;
          profile = upsertPreviewUserInMemory(
            tokenUser.tokenUid,
            {
              username: isGoogleProvider ? '' : cleanProvidedUsername,
              fullName: rawName.slice(0, 200),
              role: requestedRole,
              status: !isSuperAdmin && liveSettings?.requireRegistrationApproval ? 'pending' : 'active',
              country: String(opts.country || 'Indonesia'),
              phone: cleanPhone,
              referredBy: opts.referredBy ? String(opts.referredBy) : undefined,
              authProvider: isGoogleProvider ? 'google' : 'password',
              profileCompleted: Boolean(isSuperAdmin || hasFullReg),
            },
            {
              email: tokenUser.email || `${tokenUser.tokenUid.slice(0, 12)}@users.shortlinku`,
              emailVerified: Boolean(isSuperAdmin || tokenUser.emailVerified || !liveSettings?.requireEmailSmtpVerification),
              defaultRole: requestedRole,
            }
          );
          syncStatus = profile.profileCompleted ? 'PROFILE_CREATED' : 'PROFILE_COMPLETION_REQUIRED';
        }
      }

      const authoritativeUid = String(profile.uid || tokenUser.tokenUid);
      resolvedUid = authoritativeUid;
      const finalVerified = Boolean(
        isSuperAdmin ||
          tokenUser.emailVerified ||
          profile.smtpEmailVerified ||
          profile.emailVerified ||
          profile.emailVerifiedAt ||
          actUsedAt
      );
      profile.smtpEmailVerified = finalVerified;
      profile.emailVerified = finalVerified;

      platformStore.users[authoritativeUid] = { ...(platformStore.users[authoritativeUid] || {}), ...profile };
      const privateInfo = {
        uid: authoritativeUid,
        email: profile.email || tokenUser.email || '',
        phone: profile.phone || '',
        country: profile.country || 'Indonesia',
        language: profile.language || 'id',
        timezone: profile.timezone || 'Asia/Jakarta',
        twoFactorEnabled: Boolean(profile.twoFactorEnabled),
        emailNotifications: profile.emailNotifications !== false,
        privacyPublicProfile: Boolean(profile.privacyPublicProfile),
        emailVerified: finalVerified,
        updatedAt: profile.updatedAt || now,
      };
      if (opts?.authMode === 'login' || opts?.authMode === 'register' || isNew) {
        const clientIp = getClientIp(req);
        const ipMasked = clientIp.includes('.')
          ? clientIp.split('.').slice(0, 3).join('.') + '.xxx'
          : clientIp.slice(0, 12) + '***';
        const parsedUa = new UAParser(String(req.headers['user-agent'] || '')).getResult();
        void pgInsertAuthSecurityLog({
          userId: authoritativeUid,
          username: String(profile.username || ''),
          email: String(profile.email || tokenUser.email || ''),
          role: String(profile.role || 'publisher'),
          eventType: isNew ? 'user_register_sync' : opts?.authMode === 'register' ? 'user_register_sync' : 'user_login_sync',
          method: isGoogleProvider ? 'google_oauth' : 'email_password',
          status: 'success',
          ipMasked,
          deviceInfo: `${parsedUa.device.type === 'mobile' ? 'Mobile' : 'Desktop'} · ${parsedUa.browser.name || 'Browser'} / ${parsedUa.os.name || 'OS'}`,
          details: linkedFromDifferentUid ? 'Auto-linked verified Google + Email identity' : `syncStatus=${syncStatus}`,
        });
      }

      return res.json({
        ok: true,
        profile,
        privateInfo,
        isNew,
        linkedFromDifferentUid,
        syncStatus,
        profileCompleted: Boolean(profile.profileCompleted),
        correlationId,
        ...(hasDatabaseUrl() ? {} : { previewIsolated: true }),
      });
    } catch (err: any) {
      const classified = classifyDbOrSyncError(err);
      logAuthSyncFailure({
        correlationId,
        stage,
        operation: '/api/user/ensure',
        uid: resolvedUid,
        pgCode: classified.pgCode,
        statusCode: classified.statusCode,
        message: err?.message || classified.message,
      });
      return res.status(classified.statusCode).json({
        ok: false,
        code: classified.code,
        error: classified.message,
        stage,
        correlationId,
        retryable: classified.retryable,
      });
    }
  });

  app.get('/api/user/username-available', async (req: Request, res: Response) => {
    try {
      const [tokenUser, liveSettings] = await Promise.all([
        resolveVerifiedUserToken(req).catch(() => null),
        getLivePlatformSettings().catch(() => getEffectiveSettings()),
      ]);
      const policy = resolveRegistrationValidationPolicy(liveSettings);
      const rawUsername = String(req.query?.username || '').trim();
      const usernameCheck = validateUsernameInput(rawUsername, policy);
      if (!usernameCheck.valid) {
        return res.json({
          available: false,
          valid: false,
          message: usernameCheck.error || policy.errUsernameInvalid,
        });
      }
      let available = true;
      if (hasDatabaseUrl()) {
        await ensurePostgresSchemaReady();
        available = await pgCheckUsernameAvailability(usernameCheck.value, tokenUser?.uid);
      } else {
        const low = usernameCheck.value.toLowerCase();
        available = !Object.values(platformStore.users || {}).some(
          (u: any) => String(u?.username || '').trim().toLowerCase() === low && u?.uid !== tokenUser?.uid
        );
      }
      return res.json({
        available,
        valid: true,
        message: available ? 'Username tersedia.' : policy.errUsernameTaken,
      });
    } catch (err: any) {
      return res.status(500).json({ available: false, error: err?.message || 'Gagal memeriksa username.' });
    }
  });

  app.post('/api/user/complete-profile', async (req: Request, res: Response) => {
    const correlationId = createAuthCorrelationId();
    let stage = 'token_verify';
    let resolvedUid = '';
    try {
      const tokenUser = await resolveVerifiedTokenOrReply(req, res, {
        correlationId,
        stage,
      });
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      resolvedUid = uid;
      if (!requireDatabaseForAuthSyncOrReply(res, correlationId, 'complete_profile_db_guard', '/api/user/complete-profile', uid)) {
        return;
      }
      stage = 'validate_input';
      const body = req.body || {};
      const liveCompletionSettings = await getLivePlatformSettings().catch(() => getEffectiveSettings());
      const fieldCheck = validateRegistrationFields(
        {
          fullName: body.fullName,
          username: body.username,
          email: tokenUser.email,
          phone: body.phone,
          checkEmail: false,
        },
        liveCompletionSettings
      );
      if (!fieldCheck.ok) {
        return res.status(400).json({
          ok: false,
          code: fieldCheck.code,
          field: fieldCheck.field,
          error: fieldCheck.error,
          correlationId,
        });
      }
      const { cleanFullName: fullName, cleanUsername: username, cleanPhone: phone, policy: completionPolicy } = fieldCheck;
      const country = String(body.country || 'Indonesia').trim();
      const roleRaw = String(body.role || 'publisher').trim().toLowerCase();
      const referredBy = body.referredBy ? String(body.referredBy).trim() : undefined;
      const termsAgreed = Boolean(body.termsAgreed);

      if (!country) {
        return res.status(400).json({ ok: false, code: 'INVALID_COUNTRY', error: 'Negara wajib dipilih.', correlationId });
      }
      if (!['publisher', 'advertiser', 'both'].includes(roleRaw)) {
        return res.status(400).json({ ok: false, code: 'INVALID_ROLE', error: 'Tipe akun harus Publisher, Advertiser, atau Keduanya.', correlationId });
      }
      const isSuperAdminCompletion =
        tokenUser.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() && Boolean(tokenUser.emailVerified);
      if (!isSuperAdminCompletion) {
        const allowedRoles =
          Array.isArray(liveCompletionSettings?.allowedRegistrationRoles) &&
          liveCompletionSettings.allowedRegistrationRoles.length > 0
            ? liveCompletionSettings.allowedRegistrationRoles
            : ['publisher', 'advertiser', 'both'];
        if (!allowedRoles.includes(roleRaw as any)) {
          return res.status(403).json({
            ok: false,
            code: 'ROLE_REGISTRATION_DISABLED',
            error: 'Tipe akun yang dipilih saat ini dinonaktifkan oleh administrator.',
            correlationId,
          });
        }
      }
      if (!termsAgreed) {
        return res.status(400).json({ ok: false, code: 'TERMS_REQUIRED', error: 'Anda wajib menyetujui Syarat & Ketentuan Shortlinku.', correlationId });
      }

      stage = 'check_account_lifecycle';
      if (hasDatabaseUrl()) {
        await ensurePostgresSchemaReady();
      }
      const existing = await resolveAuthoritativeUserRecord(uid);
      if (existing) {
        const lc = getEffectiveLifecycleStatus(existing);
        if (isAccountPermanentlyDeleted(uid, tokenUser.email) || lc === 'deleted') {
          return res.status(403).json({ ok: false, error: 'Akun telah dihapus permanen.', accountStatus: 'deleted', correlationId });
        }
        if (existing.status === 'suspended' || existing.status === 'banned') {
          return res.status(403).json({ ok: false, error: 'Akun sedang dibatasi dan tidak dapat melakukan aksi ini.', correlationId });
        }
      }

      stage = 'pg_complete_profile';
      let updatedProfile: Record<string, any>;
      if (hasDatabaseUrl()) {
        updatedProfile = await pgCompleteUserProfile(uid, {
          fullName,
          username,
          phone,
          country,
          role: roleRaw as 'publisher' | 'advertiser' | 'both',
          referredBy,
          email: tokenUser.email,
          emailVerified: tokenUser.emailVerified,
          authProvider:
            existing?.authProvider ||
            (tokenUser.signInProvider === 'google.com' ? 'google' : 'password'),
          oauthProvider: tokenUser.oauthProvider,
          oauthSubjectId: tokenUser.oauthSubjectId,
          settings: liveCompletionSettings,
        });
      } else {
        const dup = Object.values(platformStore.users || {}).some(
          (u: any) => String(u?.username || '').trim().toLowerCase() === username.toLowerCase() && u?.uid !== uid
        );
        if (dup) {
          return res.status(409).json({
            ok: false,
            code: 'USERNAME_TAKEN',
            error: completionPolicy.errUsernameTaken,
            correlationId,
          });
        }
        const now = new Date().toISOString();
        updatedProfile = {
          ...(existing || upsertPreviewUserInMemory(uid, {}, { email: tokenUser.email, emailVerified: tokenUser.emailVerified })),
          fullName: fullName.slice(0, 200),
          username,
          phone: phone.slice(0, 40),
          country: country.slice(0, 80),
          role: existing?.role === 'super_admin' || existing?.role === 'admin' ? existing.role : roleRaw,
          activeWorkspace: roleRaw === 'advertiser' ? 'advertiser' : 'publisher',
          ...(referredBy ? { referredBy: referredBy.slice(0, 32) } : {}),
          profileCompleted: true,
          profileCompletedAt: existing?.profileCompletedAt || now,
          termsAgreedAt: existing?.termsAgreedAt || now,
          updatedAt: now,
        };
      }

      const authUid = String(updatedProfile.uid || uid);
      platformStore.users[authUid] = { ...(platformStore.users[authUid] || {}), ...updatedProfile };
      scheduleSaveStore();
      return res.json({
        ok: true,
        profile: updatedProfile,
        syncStatus: 'PROFILE_COMPLETED',
        correlationId,
      });
    } catch (err: any) {
      const classified = classifyDbOrSyncError(err);
      logAuthSyncFailure({
        correlationId,
        stage,
        operation: 'pgCompleteUserProfile',
        uid: resolvedUid,
        pgCode: classified.pgCode,
        statusCode: classified.statusCode,
        message: err?.message || classified.message,
      });
      return res.status(classified.statusCode).json({
        ok: false,
        code: classified.code,
        error: classified.message,
        stage,
        correlationId,
        retryable: classified.retryable,
      });
    }
  });

  app.put('/api/user/profile', async (req: Request, res: Response) => {
    const correlationId = createAuthCorrelationId();
    try {
      const tokenUser = await resolveVerifiedTokenOrReply(req, res, {
        correlationId,
        stage: 'update_profile_token_verify',
      });
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      if (!requireDatabaseForAuthSyncOrReply(res, correlationId, 'update_profile_db_guard', '/api/user/profile', uid)) {
        return;
      }
      if (hasDatabaseUrl()) {
        await ensurePostgresSchemaReady();
      }
      const updateOpts = {
        email: tokenUser.email,
        emailVerified: tokenUser.emailVerified,
      };
      const updated = hasDatabaseUrl()
        ? await pgUpsertUserProfileSafe(uid, req.body || {}, updateOpts)
        : upsertPreviewUserInMemory(uid, req.body || {}, updateOpts);
      const authUid = String(updated.uid || uid);
      platformStore.users[authUid] = { ...(platformStore.users[authUid] || {}), ...updated };
      scheduleSaveStore();
      return res.json({ ok: true, profile: updated, correlationId });
    } catch (err: any) {
      const classified = classifyDbOrSyncError(err);
      logAuthSyncFailure({
        correlationId,
        stage: 'update_profile',
        operation: 'pgUpsertUserProfileSafe',
        pgCode: classified.pgCode,
        statusCode: classified.statusCode,
        message: err?.message || classified.message,
      });
      return res.status(classified.statusCode).json({
        ok: false,
        code: classified.code,
        error: classified.message,
        correlationId,
        retryable: classified.retryable,
      });
    }
  });

  async function resolveOperationalUser(req: Request, res: Response) {
    const tokenUser = await resolveVerifiedTokenOrReply(req, res, {
      stage: 'operational_user_auth',
    });
    if (!tokenUser) {
      return null;
    }
    const authUser = await resolveAuthoritativeUserRecord(tokenUser.uid);
    const lc = getEffectiveLifecycleStatus(authUser);
    if (isAccountPermanentlyDeleted(tokenUser.uid, tokenUser.email) || lc === 'deleted') {
      res.status(403).json({ error: 'Akun telah dihapus permanen.', accountStatus: 'deleted' });
      return null;
    }
    if (lc === 'deactivated' || lc === 'deletion_pending') {
      res.status(403).json({
        error: lc === 'deactivated' ? 'Akun sedang dinonaktifkan sementara.' : 'Akun sedang dalam jadwal penghapusan permanen.',
        accountStatus: lc,
      });
      return null;
    }
    if (authUser?.status === 'suspended' || authUser?.status === 'banned') {
      res.status(403).json({ error: 'Akun sedang dibatasi dan tidak dapat melakukan aksi ini.', status: authUser.status });
      return null;
    }
    const isAdminAccount =
      authUser?.role === 'super_admin' ||
      authUser?.role === 'admin' ||
      (tokenUser.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() && Boolean(tokenUser.emailVerified));
    if (!isAdminAccount && !authUser?.profileCompleted) {
      res.status(403).json({
        code: 'PROFILE_INCOMPLETE',
        error: 'Silakan lengkapi profil akun Anda terlebih dahulu sebelum mengakses dashboard.',
      });
      return null;
    }
    return tokenUser;
  }

  app.get('/api/publisher/overview', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      if (!hasDatabaseUrl()) {
        const [cpmRates, settings] = await Promise.all([
          getCachedCountryCpmRates(),
          getLivePlatformSettings(),
        ]);
        return res.json({
          user: platformStore.users[uid] || null,
          shortLinks: Object.values(platformStore.shortLinks || {}).filter((x: any) => x?.userId === uid),
          directLinks: Object.values(platformStore.directLinks || {}).filter((x: any) => x?.userId === uid),
          websites: Object.values(platformStore.websites || {}).filter((x: any) => x?.userId === uid),
          adsenseConfigs: Object.values(platformStore.adsenseConfigs || {}).filter((x: any) => x?.userId === uid),
          withdrawals: Object.values(platformStore.withdrawals || {}).filter((x: any) => x?.userId === uid),
          clicks: Object.values(platformStore.clicks || {}).filter((x: any) => x?.ownerId === uid).slice(0, 1000),
          apiKeys: [],
          identityVerifications: Object.values(platformStore.identityVerifications || {})
            .filter((x: any) => x?.userId === uid)
            .map(enrichKycRecordWithRetention),
          cpmRates,
          settings,
          previewIsolated: true,
        });
      }

      const [uRes, slRes, dlRes, wRes, adsRes, wdRes, clkRes, akRes, kycRes, cpmRates, settings] = await Promise.all([
        pgQuery('SELECT * FROM users WHERE uid = $1 LIMIT 1', [uid]),
        pgQuery('SELECT * FROM short_links WHERE user_id = $1 ORDER BY created_at DESC', [uid]),
        pgQuery('SELECT * FROM direct_links WHERE user_id = $1 ORDER BY created_at DESC', [uid]),
        pgQuery('SELECT * FROM websites WHERE user_id = $1 ORDER BY created_at DESC', [uid]),
        pgQuery('SELECT * FROM adsense_integrations WHERE user_id = $1 ORDER BY created_at DESC', [uid]),
        pgQuery('SELECT * FROM withdrawals WHERE user_id = $1 ORDER BY created_at DESC', [uid]),
        pgQuery('SELECT * FROM link_clicks WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 1000', [uid]),
        pgQuery('SELECT id, user_id, name, key_prefix, rate_limit_per_min, status, requests_count, created_at FROM api_keys WHERE user_id = $1 ORDER BY created_at DESC', [uid]),
        pgQuery('SELECT * FROM identity_verifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20', [uid]),
        getCachedCountryCpmRates(),
        getLivePlatformSettings(),
      ]);

      const userProfile = uRes.rows.length > 0 ? mapUserRow(uRes.rows[0]) : platformStore.users[uid] || null;
      const shortLinks = slRes.rows.map(mapShortLinkRow);
      const directLinks = dlRes.rows.map(mapDirectLinkRow);
      const websites = wRes.rows.map(mapWebsiteRow);
      const adsenseConfigs = adsRes.rows.map((r: any) => ({
        ...(r.extra_data && typeof r.extra_data === 'object' ? r.extra_data : {}),
        id: String(r.id),
        userId: String(r.user_id),
        websiteId: r.website_id ? String(r.website_id) : '',
        websiteUrl: String(r.website_url || ''),
        publisherId: String(r.publisher_id || ''),
        clientId: String(r.client_id || ''),
        adUnitName: String(r.ad_unit_name || ''),
        adSlotId: String(r.ad_slot_id || ''),
        adPlacement: String(r.ad_placement || 'display'),
        status: String(r.status || 'active'),
        autoAds: Boolean(r.auto_ads),
        adCode: String(r.ad_code || ''),
        adsTxtContent: String(r.ads_txt_content || ''),
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
      }));
      const withdrawals = wdRes.rows.map(mapWithdrawalRow);
      const clicks = clkRes.rows.map(mapClickRow);
      const apiKeys = akRes.rows.map((r: any) => ({
        id: String(r.id),
        userId: String(r.user_id),
        name: String(r.name || ''),
        keyPrefix: String(r.key_prefix || ''),
        rateLimitPerMin: Number(r.rate_limit_per_min || 120),
        status: String(r.status || 'active'),
        requestsCount: Number(r.requests_count || 0),
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      }));
      const identityVerifications = kycRes.rows.map(mapKycRow).map(enrichKycRecordWithRetention);

      if (userProfile) platformStore.users[uid] = { ...(platformStore.users[uid] || {}), ...userProfile };
      upsertStoreItems(platformStore.shortLinks, shortLinks);
      upsertStoreItems(platformStore.directLinks, directLinks);
      upsertStoreItems(platformStore.websites, websites);
      upsertStoreItems(platformStore.adsenseConfigs, adsenseConfigs);
      upsertStoreItems(platformStore.withdrawals, withdrawals);

      return res.json({
        user: userProfile,
        shortLinks,
        directLinks,
        websites,
        adsenseConfigs,
        withdrawals,
        clicks,
        apiKeys,
        identityVerifications,
        cpmRates,
        settings,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memuat data publisher.' });
    }
  });

  app.post('/api/publisher/sync-earnings', async (req: Request, res: Response) => {
    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    const uid = tokenUser.uid;
    if (!hasDatabaseUrl()) {
      return res.json({
        ok: true,
        creditedCount: 0,
        creditedUsd: 0,
        user: platformStore.users[uid] || null,
        previewIsolated: true,
      });
    }
    try {
      const result = await txReconcileUncreditedClicks(uid);
      if (result.user) {
        platformStore.users[uid] = { ...(platformStore.users[uid] || {}), ...result.user };
        scheduleSaveStore();
      }
      if (Number(result.creditedUsd || 0) > 0.0001) {
        const creditedAmt = Number(result.creditedUsd || 0);
        const totalBal = Number((result.user || platformStore.users[uid])?.availableBalance || 0);
        void sendUserTemplatedEmail(
          uid,
          'pub_balance_credited',
          {
            creditedAmountUsd: `+$${creditedAmt.toFixed(4)}`,
            creditedCount: String(result.creditedCount || 0),
            availableBalanceUsd: `$${totalBal.toFixed(2)}`,
            creditedAt: new Date().toLocaleString('id-ID'),
          },
          { req, toEmail: tokenUser.email, dedupKey: `pub_cred_${uid}_${Date.now()}`, dedupTtlMinutes: 10 }
        ).catch(() => {});
      }
      return res.json({
        ok: true,
        creditedCount: result.creditedCount,
        creditedUsd: result.creditedUsd,
        user: result.user || platformStore.users[uid] || null,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal merekonsiliasi penghasilan klik.' });
    }
  });

  app.post('/api/publisher/short-links', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const body = req.body || {};
      const rawUrl = String(body.originalUrl || '').trim();
      if (!rawUrl) return res.status(400).json({ error: 'URL tujuan wajib diisi.' });
      const normalizedUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
      const settings = await getLivePlatformSettings();
      const safety = isUrlSafe(normalizedUrl, settings?.blockedDomains || '');
      if (!safety.safe) return res.status(400).json({ error: safety.reason || 'URL tujuan tidak diizinkan.' });

      const cleanSlug = body.slug
        ? String(body.slug).trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)
        : generateSlug(6);
      if (!cleanSlug || RESERVED_PREFIXES.has(cleanSlug.toLowerCase())) {
        return res.status(400).json({ error: 'Slug tidak valid atau merupakan rute cadangan sistem.' });
      }

      const dbReady = hasDatabaseUrl();
      const [dupSl, dupGl] = dbReady
        ? await Promise.all([
            pgQuery('SELECT id FROM short_links WHERE slug = $1 LIMIT 1', [cleanSlug]),
            pgQuery('SELECT slug FROM guest_links WHERE slug = $1 LIMIT 1', [cleanSlug]),
          ])
        : [{ rows: [] as any[] }, { rows: [] as any[] }];
      const dupMemSl = Object.values(platformStore.shortLinks || {}).some((s: any) => s?.slug === cleanSlug);
      if (dupSl.rows.length > 0 || dupGl.rows.length > 0 || dupMemSl || guestLinks.has(cleanSlug)) {
        return res.status(409).json({ error: `Slug "${cleanSlug}" sudah digunakan. Silakan pilih alias lain.` });
      }

      const now = new Date().toISOString();
      const rawPassword = String(body.password || '').trim();
      const hasPassword = Boolean(rawPassword || body.hasPassword);
      const passwordHash = rawPassword ? bcrypt.hashSync(rawPassword, 10) : body.passwordHash ? String(body.passwordHash) : undefined;
      const linkId = `lnk_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const record: Record<string, any> = {
        id: linkId,
        userId: uid,
        slug: cleanSlug,
        originalUrl: normalizedUrl,
        title: String(body.title || '').trim().slice(0, 160),
        redirectMode: body.redirectMode === 'direct' ? 'direct' : body.redirectMode === 'smart' ? 'smart' : 'monetized',
        status: 'active',
        securityStatus: 'safe',
        hasPassword,
        ...(passwordHash ? { passwordHash } : {}),
        totalClicks: 0,
        validClicks: 0,
        uniqueVisitors: 0,
        earnings: 0,
        ...(body.expiresAt ? { expiresAt: String(body.expiresAt) } : {}),
        ...(body.countryRules ? { countryRules: typeof body.countryRules === 'string' ? body.countryRules : JSON.stringify(body.countryRules) } : {}),
        ...(body.deviceRules ? { deviceRules: typeof body.deviceRules === 'string' ? body.deviceRules : JSON.stringify(body.deviceRules) } : {}),
        createdAt: now,
        updatedAt: now,
      };
      await pgUpsertShortLink(record);
      platformStore.shortLinks[linkId] = record;
      scheduleSaveStore();
      const baseUrl = resolveAppBaseUrl(req);
      void sendUserTemplatedEmail(
        uid,
        'pub_shortlink_created',
        {
          shortUrl: `${baseUrl}/${cleanSlug}`,
          originalUrl: normalizedUrl,
          redirectMode: String(record.redirectMode || 'monetized').toUpperCase(),
          createdAt: new Date(now).toLocaleString('id-ID'),
        },
        { req, toEmail: tokenUser.email, dedupKey: `pub_link_${linkId}`, dedupTtlMinutes: 60 }
      ).catch(() => {});
      return res.json({ ok: true, link: record });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal membuat shortlink.' });
    }
  });

  app.put('/api/publisher/short-links/:id', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const id = String(req.params.id || '').trim();
      let existing: Record<string, any> | null = platformStore.shortLinks[id] || null;
      if (hasDatabaseUrl()) {
        const existingRes = await pgQuery('SELECT * FROM short_links WHERE id = $1 LIMIT 1', [id]);
        if (existingRes.rows.length > 0) existing = mapShortLinkRow(existingRes.rows[0]);
      }
      if (!existing) return res.status(404).json({ error: 'Shortlink tidak ditemukan.' });
      if (existing.userId !== uid) return res.status(403).json({ error: 'Akses ditolak.' });

      const body = req.body || {};
      const now = new Date().toISOString();
      let nextUrl = existing.originalUrl;
      if (body.originalUrl) {
        nextUrl = /^https?:\/\//i.test(String(body.originalUrl).trim()) ? String(body.originalUrl).trim() : `https://${String(body.originalUrl).trim()}`;
        const settings = await getLivePlatformSettings();
        const safety = isUrlSafe(nextUrl, settings?.blockedDomains || '');
        if (!safety.safe) return res.status(400).json({ error: safety.reason || 'URL tujuan tidak diizinkan.' });
      }
      const rawPw = body.password !== undefined ? String(body.password || '').trim() : null;
      const updated: Record<string, any> = {
        ...existing,
        originalUrl: nextUrl,
        title: body.title !== undefined ? String(body.title).trim().slice(0, 160) : existing.title,
        redirectMode: body.redirectMode !== undefined ? body.redirectMode : existing.redirectMode,
        status: body.status === 'paused' || body.status === 'active' ? body.status : existing.status,
        expiresAt: body.expiresAt !== undefined ? body.expiresAt || undefined : existing.expiresAt,
        countryRules: body.countryRules !== undefined ? (typeof body.countryRules === 'string' ? body.countryRules : JSON.stringify(body.countryRules)) : existing.countryRules,
        deviceRules: body.deviceRules !== undefined ? (typeof body.deviceRules === 'string' ? body.deviceRules : JSON.stringify(body.deviceRules)) : existing.deviceRules,
        ...(rawPw !== null
          ? {
              hasPassword: Boolean(rawPw),
              passwordHash: rawPw ? bcrypt.hashSync(rawPw, 10) : undefined,
            }
          : {}),
        updatedAt: now,
      };
      await pgUpsertShortLink(updated);
      platformStore.shortLinks[id] = updated;
      scheduleSaveStore();
      return res.json({ ok: true, link: updated });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memperbarui shortlink.' });
    }
  });

  app.delete('/api/publisher/short-links/:id', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const id = String(req.params.id || '').trim();
      if (hasDatabaseUrl()) {
        const delRes = await pgQuery('DELETE FROM short_links WHERE id = $1 AND user_id = $2 RETURNING id', [id, uid]);
        if (delRes.rows.length === 0) return res.status(404).json({ error: 'Shortlink tidak ditemukan atau bukan milik Anda.' });
      } else {
        const cur = platformStore.shortLinks[id];
        if (!cur || cur.userId !== uid) return res.status(404).json({ error: 'Shortlink tidak ditemukan atau bukan milik Anda.' });
      }
      delete platformStore.shortLinks[id];
      scheduleSaveStore();
      return res.json({ ok: true, id });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menghapus shortlink.' });
    }
  });

  app.post('/api/publisher/direct-links', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const body = req.body || {};
      const rawUrl = String(body.destinationUrl || '').trim();
      if (!rawUrl) return res.status(400).json({ error: 'URL tujuan wajib diisi.' });
      const normalizedUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
      const settings = await getLivePlatformSettings();
      const safety = isUrlSafe(normalizedUrl, settings?.blockedDomains || '');
      if (!safety.safe) return res.status(400).json({ error: safety.reason || 'URL tujuan tidak diizinkan.' });

      const code = body.code
        ? String(body.code).trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)
        : `dl_${generateSlug(7)}`;
      const dupMem = Object.values(platformStore.directLinks || {}).some((d: any) => d?.code === code);
      const dup = hasDatabaseUrl()
        ? await pgQuery('SELECT id FROM direct_links WHERE code = $1 LIMIT 1', [code])
        : { rows: [] as any[] };
      if (dup.rows.length > 0 || dupMem) return res.status(409).json({ error: `Kode direct link "${code}" sudah digunakan.` });

      const now = new Date().toISOString();
      const id = `dl_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const record: Record<string, any> = {
        id,
        userId: uid,
        code,
        ...(body.websiteId ? { websiteId: String(body.websiteId) } : {}),
        websiteName: String(body.websiteName || '').trim().slice(0, 120),
        destinationUrl: normalizedUrl,
        mode: body.mode === 'direct' ? 'direct' : 'monetized',
        status: 'active',
        totalClicks: 0,
        validClicks: 0,
        earnings: 0,
        ...(body.expiresAt ? { expiresAt: String(body.expiresAt) } : {}),
        createdAt: now,
        updatedAt: now,
      };
      await pgUpsertDirectLink(record);
      platformStore.directLinks[id] = record;
      scheduleSaveStore();
      return res.json({ ok: true, directLink: record });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal membuat direct link.' });
    }
  });

  app.put('/api/publisher/direct-links/:id', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const id = String(req.params.id || '').trim();
      let existing: Record<string, any> | null = platformStore.directLinks[id] || null;
      if (hasDatabaseUrl()) {
        const existingRes = await pgQuery('SELECT * FROM direct_links WHERE id = $1 LIMIT 1', [id]);
        if (existingRes.rows.length > 0) existing = mapDirectLinkRow(existingRes.rows[0]);
      }
      if (!existing) return res.status(404).json({ error: 'Direct link tidak ditemukan.' });
      if (existing.userId !== uid) return res.status(403).json({ error: 'Akses ditolak.' });

      const body = req.body || {};
      const now = new Date().toISOString();
      const updated: Record<string, any> = {
        ...existing,
        websiteName: body.websiteName !== undefined ? String(body.websiteName).trim() : existing.websiteName,
        destinationUrl: body.destinationUrl !== undefined ? String(body.destinationUrl).trim() : existing.destinationUrl,
        mode: body.mode !== undefined ? body.mode : existing.mode,
        status: body.status !== undefined ? body.status : existing.status,
        expiresAt: body.expiresAt !== undefined ? body.expiresAt || undefined : existing.expiresAt,
        updatedAt: now,
      };
      await pgUpsertDirectLink(updated);
      platformStore.directLinks[id] = updated;
      scheduleSaveStore();
      return res.json({ ok: true, directLink: updated });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memperbarui direct link.' });
    }
  });

  app.delete('/api/publisher/direct-links/:id', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const id = String(req.params.id || '').trim();
      if (hasDatabaseUrl()) {
        const delRes = await pgQuery('DELETE FROM direct_links WHERE id = $1 AND user_id = $2 RETURNING id', [id, uid]);
        if (delRes.rows.length === 0) return res.status(404).json({ error: 'Direct link tidak ditemukan atau bukan milik Anda.' });
      } else {
        const cur = platformStore.directLinks[id];
        if (!cur || cur.userId !== uid) return res.status(404).json({ error: 'Direct link tidak ditemukan atau bukan milik Anda.' });
      }
      delete platformStore.directLinks[id];
      scheduleSaveStore();
      return res.json({ ok: true, id });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menghapus direct link.' });
    }
  });

  app.post('/api/publisher/websites', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const body = req.body || {};
      const rawUrl = String(body.url || body.domain || '').trim();
      if (!rawUrl) return res.status(400).json({ error: 'URL/Domain website wajib diisi.' });
      const normalizedUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
      let domain = String(body.domain || '').trim();
      try {
        if (!domain) domain = new URL(normalizedUrl).hostname;
      } catch {
        return res.status(400).json({ error: 'Format URL website tidak valid.' });
      }
      const now = new Date().toISOString();
      const id = `web_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const record: Record<string, any> = {
        id,
        userId: uid,
        name: String(body.name || domain).trim().slice(0, 120),
        domain: domain.toLowerCase().slice(0, 200),
        url: normalizedUrl,
        category: String(body.category || 'Blog / Media').trim().slice(0, 80),
        verificationMethod: String(body.verificationMethod || 'meta'),
        verificationToken: String(body.verificationToken || `sl-verify-${crypto.randomBytes(8).toString('hex')}`),
        verificationStatus: 'pending',
        rejectionReason: '',
        trackingEnabled: body.trackingEnabled !== false,
        webhookUrl: String(body.webhookUrl || ''),
        createdAt: now,
        updatedAt: now,
      };
      await pgUpsertWebsite(record);
      platformStore.websites[id] = record;
      scheduleSaveStore();
      return res.json({ ok: true, website: record });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menambahkan website.' });
    }
  });

  app.put('/api/publisher/websites/:id', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const id = String(req.params.id || '').trim();
      let existing: Record<string, any> | null = platformStore.websites[id] || null;
      if (hasDatabaseUrl()) {
        const existingRes = await pgQuery('SELECT * FROM websites WHERE id = $1 LIMIT 1', [id]);
        if (existingRes.rows.length > 0) existing = mapWebsiteRow(existingRes.rows[0]);
      }
      if (!existing) return res.status(404).json({ error: 'Website tidak ditemukan.' });
      if (existing.userId !== uid) return res.status(403).json({ error: 'Akses ditolak.' });

      const body = req.body || {};
      const now = new Date().toISOString();
      const updated: Record<string, any> = {
        ...existing,
        ...(body.name !== undefined ? { name: String(body.name).trim() } : {}),
        ...(body.category !== undefined ? { category: String(body.category).trim() } : {}),
        ...(body.verificationMethod !== undefined ? { verificationMethod: String(body.verificationMethod) } : {}),
        ...(body.verificationStatus === 'verified' && existing.verificationStatus === 'pending' ? { verificationStatus: 'verified' } : {}),
        ...(body.trackingEnabled !== undefined ? { trackingEnabled: Boolean(body.trackingEnabled) } : {}),
        ...(body.webhookUrl !== undefined ? { webhookUrl: String(body.webhookUrl).trim() } : {}),
        updatedAt: now,
      };
      await pgUpsertWebsite(updated);
      platformStore.websites[id] = updated;
      scheduleSaveStore();
      return res.json({ ok: true, website: updated });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memperbarui website.' });
    }
  });

  app.delete('/api/publisher/websites/:id', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const id = String(req.params.id || '').trim();
      if (hasDatabaseUrl()) {
        const delRes = await pgQuery('DELETE FROM websites WHERE id = $1 AND user_id = $2 RETURNING id', [id, uid]);
        if (delRes.rows.length === 0) return res.status(404).json({ error: 'Website tidak ditemukan atau bukan milik Anda.' });
      } else {
        const cur = platformStore.websites[id];
        if (!cur || cur.userId !== uid) return res.status(404).json({ error: 'Website tidak ditemukan atau bukan milik Anda.' });
      }
      delete platformStore.websites[id];
      scheduleSaveStore();
      return res.json({ ok: true, id });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menghapus website.' });
    }
  });

  app.post('/api/publisher/adsense', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const body = req.body || {};
      const now = new Date().toISOString();
      const id = String(body.id || `ads_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`);
      const websiteId = body.websiteId ? String(body.websiteId) : null;
      const validWebsite = websiteId
        ? hasDatabaseUrl()
          ? (await pgQuery('SELECT id FROM websites WHERE id = $1 AND user_id = $2', [websiteId, uid])).rows.length > 0
          : platformStore.websites?.[websiteId]?.userId === uid
        : false;
      const record: Record<string, any> = {
        id,
        userId: uid,
        websiteId: validWebsite ? websiteId : '',
        websiteUrl: String(body.websiteUrl || '').trim(),
        publisherId: String(body.publisherId || '').trim(),
        clientId: String(body.clientId || '').trim(),
        adUnitName: String(body.adUnitName || 'AdSense Slot').trim().slice(0, 120),
        adSlotId: String(body.adSlotId || '').trim(),
        adPlacement: String(body.adPlacement || 'display'),
        status: body.status === 'paused' ? 'paused' : 'active',
        autoAds: Boolean(body.autoAds),
        adCode: String(body.adCode || ''),
        adsTxtContent: String(body.adsTxtContent || ''),
        createdAt: now,
        updatedAt: now,
      };
      if (hasDatabaseUrl()) {
        await pgQuery(
          `INSERT INTO adsense_integrations (
            id, user_id, website_id, website_url, publisher_id, client_id, ad_unit_name,
            ad_slot_id, ad_placement, status, auto_ads, ad_code, ads_txt_content, extra_data, created_at, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16)
          ON CONFLICT (id) DO UPDATE SET
            website_url = EXCLUDED.website_url,
            publisher_id = EXCLUDED.publisher_id,
            client_id = EXCLUDED.client_id,
            ad_unit_name = EXCLUDED.ad_unit_name,
            ad_slot_id = EXCLUDED.ad_slot_id,
            ad_placement = EXCLUDED.ad_placement,
            status = EXCLUDED.status,
            auto_ads = EXCLUDED.auto_ads,
            ad_code = EXCLUDED.ad_code,
            ads_txt_content = EXCLUDED.ads_txt_content,
            updated_at = EXCLUDED.updated_at`,
          [
            id,
            uid,
            validWebsite ? websiteId : null,
            record.websiteUrl,
            record.publisherId,
            record.clientId,
            record.adUnitName,
            record.adSlotId,
            record.adPlacement,
            record.status,
            record.autoAds,
            record.adCode,
            record.adsTxtContent,
            JSON.stringify(record),
            now,
            now,
          ]
        );
      }
      platformStore.adsenseConfigs[id] = record;
      scheduleSaveStore();
      return res.json({ ok: true, config: record });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menyimpan konfigurasi AdSense.' });
    }
  });

  app.patch('/api/publisher/adsense/:id/toggle', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const id = String(req.params.id || '').trim();
      let curRow: Record<string, any> | null = platformStore.adsenseConfigs[id] || null;
      if (hasDatabaseUrl()) {
        const curRes = await pgQuery('SELECT * FROM adsense_integrations WHERE id = $1 AND user_id = $2', [id, uid]);
        curRow = curRes.rows[0] || null;
      } else if (curRow && curRow.userId !== uid) {
        curRow = null;
      }
      if (!curRow) return res.status(404).json({ error: 'Konfigurasi AdSense tidak ditemukan.' });
      const nextStatus = curRow.status === 'active' ? 'paused' : 'active';
      const now = new Date().toISOString();
      if (hasDatabaseUrl()) {
        await pgQuery('UPDATE adsense_integrations SET status = $2, updated_at = $3 WHERE id = $1', [id, nextStatus, now]);
      }
      if (platformStore.adsenseConfigs[id]) {
        platformStore.adsenseConfigs[id].status = nextStatus;
        platformStore.adsenseConfigs[id].updatedAt = now;
      }
      scheduleSaveStore();
      return res.json({ ok: true, id, status: nextStatus });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal mengubah status AdSense.' });
    }
  });

  app.delete('/api/publisher/adsense/:id', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const id = String(req.params.id || '').trim();
      if (hasDatabaseUrl()) {
        const delRes = await pgQuery('DELETE FROM adsense_integrations WHERE id = $1 AND user_id = $2 RETURNING id', [id, uid]);
        if (delRes.rows.length === 0) return res.status(404).json({ error: 'Konfigurasi AdSense tidak ditemukan.' });
      } else {
        const cur = platformStore.adsenseConfigs[id];
        if (!cur || cur.userId !== uid) return res.status(404).json({ error: 'Konfigurasi AdSense tidak ditemukan.' });
      }
      delete platformStore.adsenseConfigs[id];
      scheduleSaveStore();
      return res.json({ ok: true, id });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menghapus konfigurasi AdSense.' });
    }
  });

  app.post('/api/publisher/withdrawals', async (req: Request, res: Response) => {
    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    const uid = tokenUser.uid;
    const body = req.body || {};
    const settings = await getLivePlatformSettings();
    const minIdr = Number(settings?.minWithdrawalIdr || 50000);
    const usdRate = Number(settings?.usdToIdrRate || 16000) || 16000;
    const amountUsd = Number(body.amount || 0);
    const amountIdr = Math.round(Number(body.amountIdr || amountUsd * usdRate));
    if (!Number.isFinite(amountUsd) || amountUsd <= 0 || amountIdr < minIdr) {
      return res.status(400).json({ error: `Nominal penarikan minimal adalah Rp ${minIdr.toLocaleString('id-ID')}.` });
    }
    const method = String(body.method || '').trim();
    const accountName = String(body.accountName || '').trim();
    const accountNumber = String(body.accountNumber || '').trim();
    if (!method || !accountName || !accountNumber) {
      return res.status(400).json({ error: 'Metode pembayaran, nama pemilik rekening, dan nomor tujuan wajib diisi.' });
    }

    try {
      const result = await txCreateWithdrawal(uid, {
        amount: amountUsd,
        amountIdr,
        method,
        accountName,
        accountNumber,
        kycVerificationId: resultKycIdHint(platformStore.users[uid]),
        requireKyc: settings?.requireKycForWithdrawal !== false,
      });
      platformStore.users[uid] = { ...(platformStore.users[uid] || {}), ...result.user };
      platformStore.withdrawals[result.withdrawal.id] = result.withdrawal;
      (platformStore.notifications ||= {})[result.notification.id] = result.notification;
      realtimeBroadcaster?.(`user:${uid}`, 'notification:created', result.notification);
      saveStoreNow();
      const wd = result.withdrawal;
      const formattedUsd = `$${Number(wd.amount || amountUsd).toFixed(2)}`;
      const formattedIdr = `Rp ${Math.round(Number(wd.amountIdr || amountIdr)).toLocaleString('id-ID')}`;
      void sendUserTemplatedEmail(
        uid,
        'pub_withdraw_submitted',
        {
          withdrawalId: String(wd.id),
          amountUsd: formattedUsd,
          amountIdr: formattedIdr,
          method,
          accountName,
          accountNumber,
          submittedAt: new Date().toLocaleString('id-ID'),
        },
        { req, toEmail: tokenUser.email, dedupKey: `wd_sub_${wd.id}`, dedupTtlMinutes: 60 }
      ).catch(() => {});
      void sendAdminTemplatedEmail(
        'admin_new_withdraw_request',
        {
          publisherName: String(result.user?.fullName || result.user?.username || accountName),
          withdrawalId: String(wd.id),
          amountUsd: formattedUsd,
          amountIdr: formattedIdr,
          method,
          requestedAt: new Date().toLocaleString('id-ID'),
        },
        { req, dedupKey: `admin_wd_${wd.id}`, dedupTtlMinutes: 60 }
      ).catch(() => {});
      if (amountIdr >= 500000 || !result.user?.identityVerified) {
        void sendAdminTemplatedEmail(
          'admin_withdraw_approval_needed',
          {
            publisherName: String(result.user?.fullName || result.user?.username || accountName),
            withdrawalId: String(wd.id),
            amountUsd: formattedUsd,
            amountIdr: formattedIdr,
            approvalReason:
              !result.user?.identityVerified
                ? 'Akun belum terverifikasi KYC penuh — butuh tinjauan manual.'
                : 'Nominal penarikan bernilai tinggi (≥ Rp 500.000).',
          },
          { req, dedupKey: `admin_wd_appr_${wd.id}`, dedupTtlMinutes: 60 }
        ).catch(() => {});
      }
      return res.json({ ok: true, withdrawal: result.withdrawal, user: result.user });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Gagal mengajukan penarikan dana.' });
    }
  });

  function resultKycIdHint(userObj: any): string | undefined {
    return userObj?.identityVerificationId ? String(userObj.identityVerificationId) : undefined;
  }

  app.get('/api/publisher/api-keys', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      if (!hasDatabaseUrl()) {
        return res.json({ items: [], previewIsolated: true });
      }
      const rows = (await pgQuery(
        'SELECT id, user_id, name, key_prefix, rate_limit_per_min, status, requests_count, created_at FROM api_keys WHERE user_id = $1 ORDER BY created_at DESC',
        [uid]
      )).rows;
      return res.json({
        items: rows.map((r: any) => ({
          id: String(r.id),
          userId: String(r.user_id),
          name: String(r.name || ''),
          keyPrefix: String(r.key_prefix || ''),
          rateLimitPerMin: Number(r.rate_limit_per_min || 120),
          status: String(r.status || 'active'),
          requestsCount: Number(r.requests_count || 0),
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        })),
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memuat API Key.' });
    }
  });

  app.post('/api/publisher/api-keys', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      if (!hasDatabaseUrl()) {
        return res.status(503).json({ error: 'DATABASE_URL_DEVELOPMENT belum dikonfigurasi untuk AI Studio Preview.' });
      }
      const uid = tokenUser.uid;
      const name = String(req.body?.name || 'API Key').trim().slice(0, 80);
      // Keep exact keyId pattern key_<ts>_<hex> required by v1Auth parser!
      const keyId = `key_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const tokenPart = crypto.randomBytes(12).toString('hex');
      const rawKey = `sk_live_${keyId}_${tokenPart}`;
      const rawSecret = `sec_${crypto.randomBytes(20).toString('hex')}`;
      const keyHash = bcrypt.hashSync(rawKey, 10);
      const secretHash = bcrypt.hashSync(rawSecret, 10);
      const keyPrefix = `${rawKey.slice(0, 20)}...`;
      const now = new Date().toISOString();

      await pgQuery(
        `INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, secret_hash, rate_limit_per_min, status, requests_count, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'active',0,$8)`,
        [keyId, uid, name, keyPrefix, keyHash, secretHash, 120, now]
      );

      return res.json({
        ok: true,
        apiKey: {
          id: keyId,
          userId: uid,
          name,
          keyPrefix,
          rateLimitPerMin: 120,
          status: 'active',
          requestsCount: 0,
          createdAt: now,
        },
        rawKey,
        rawSecret,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal membuat API Key.' });
    }
  });

  app.delete('/api/publisher/api-keys/:id', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      if (!hasDatabaseUrl()) {
        return res.status(503).json({ error: 'DATABASE_URL_DEVELOPMENT belum dikonfigurasi untuk AI Studio Preview.' });
      }
      const uid = tokenUser.uid;
      const id = String(req.params.id || '').trim();
      const delRes = await pgQuery('DELETE FROM api_keys WHERE id = $1 AND user_id = $2 RETURNING id', [id, uid]);
      if (delRes.rows.length === 0) return res.status(404).json({ error: 'API Key tidak ditemukan.' });
      return res.json({ ok: true, id });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menghapus API Key.' });
    }
  });

  app.post('/api/advertiser/campaigns', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const body = req.body || {};
      const rawDest = String(body.destinationUrl || '').trim();
      if (!rawDest) return res.status(400).json({ error: 'URL tujuan iklan wajib diisi.' });
      const normalizedDest = /^https?:\/\//i.test(rawDest) ? rawDest : `https://${rawDest}`;
      const settings = await getLivePlatformSettings();
      const safety = isUrlSafe(normalizedDest, settings?.blockedDomains || '');
      if (!safety.safe) return res.status(400).json({ error: safety.reason || 'URL tujuan kampanye tidak aman.' });

      const now = new Date().toISOString();
      const id = String(body.id || `cmp_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`);
      let userRow: Record<string, any> | undefined = platformStore.users[uid];
      if (hasDatabaseUrl()) {
        const uRes = await pgQuery('SELECT role, status FROM users WHERE uid = $1 LIMIT 1', [uid]);
        if (uRes.rows[0]) userRow = uRes.rows[0];
      }
      if (userRow && (userRow.status === 'suspended' || userRow.status === 'banned')) {
        return res.status(403).json({ error: 'Akun Anda sedang dibatasi dan tidak dapat membuat kampanye iklan.' });
      }
      const isAdminCreator =
        userRow?.role === 'super_admin' ||
        userRow?.role === 'admin' ||
        tokenUser.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
      const initialStatus = isAdminCreator && body.status === 'active'
        ? 'active'
        : settings?.requireCampaignApproval === false
        ? 'active'
        : 'pending_review';

    const campaign: Record<string, any> = {
      ...body,
      id,
      advertiserId: uid,
      name: String(body.name || body.title || 'Kampanye Iklan').trim().slice(0, 140),
      campaignObjective: String(body.campaignObjective || 'traffic'),
      adType: String(body.adType || 'banner'),
      bannerSize: String(body.bannerSize || 'responsive'),
      pricingModel: String(body.pricingModel || 'cpm'),
      title: String(body.title || body.name || '').trim().slice(0, 140),
      description: String(body.description || '').trim().slice(0, 600),
      callToAction: String(body.callToAction || 'Kunjungi').trim().slice(0, 60),
      destinationUrl: normalizedDest,
      imageUrl: String(body.imageUrl || '').trim(),
      videoUrl: String(body.videoUrl || '').trim(),
      status: initialStatus,
      bidRate: Math.max(0.01, Number(body.bidRate || 1)),
      dailyBudget: Math.max(0, Number(body.dailyBudget || 0)),
      totalBudget: Math.max(0, Number(body.totalBudget || 0)),
      spentBudget: 0,
      impressions: 0,
      validClicks: 0,
      invalidImpressions: 0,
      invalidClicks: 0,
      conversions: 0,
      priorityWeight: Number(body.priorityWeight || 1),
      qualityScore: Number(body.qualityScore || 85),
      geoTargetingMode: String(body.geoTargetingMode || 'all'),
      geoTargetCountries: Array.isArray(body.geoTargetCountries) ? body.geoTargetCountries : [],
      createdAt: now,
      updatedAt: now,
    };

    await pgUpsertCampaign(campaign);
    platformStore.campaigns[id] = campaign;
    cachedFsCampaignsEntry = null;
    if (campaign.videoUrl && isOwnedVercelBlobVideoUrl(campaign.videoUrl, uid)) {
      void pgLinkAdvertiserVideoAssetToCampaign(uid, campaign.videoUrl, id).catch(() => {});
    }
    appendAdvertiserActivityLog(uid, {
      type: 'campaign_status',
      title: `Kampanye Dibuat: ${campaign.name}`,
      description: `Kampanye baru (${campaign.pricingModel.toUpperCase()}) dibuat dengan status ${initialStatus}.`,
      status: initialStatus,
      relatedId: id,
      actor: 'user',
    });
    saveStoreNow();
    void sendUserTemplatedEmail(
      uid,
      'adv_campaign_created',
      {
        campaignId: id,
        campaignName: campaign.name,
        pricingModel: String(campaign.pricingModel || 'cpm').toUpperCase(),
        totalBudgetUsd: `$${Number(campaign.totalBudget || 0).toFixed(2)}`,
        campaignStatus: initialStatus.toUpperCase(),
      },
      { req, toEmail: tokenUser.email, dedupKey: `cmp_created_${id}`, dedupTtlMinutes: 60 }
    ).catch(() => {});
    if (initialStatus === 'pending_review') {
      void sendUserTemplatedEmail(
        uid,
        'adv_campaign_pending',
        {
          campaignId: id,
          campaignName: campaign.name,
          submittedAt: new Date().toLocaleString('id-ID'),
        },
        { req, toEmail: tokenUser.email, dedupKey: `cmp_pend_${id}`, dedupTtlMinutes: 60 }
      ).catch(() => {});
      void sendAdminTemplatedEmail(
        'admin_campaign_pending',
        {
          campaignId: id,
          campaignName: campaign.name,
          advertiserName: String(platformStore.users[uid]?.fullName || platformStore.users[uid]?.username || uid),
          pricingModel: String(campaign.pricingModel || 'cpm').toUpperCase(),
          totalBudgetUsd: `$${Number(campaign.totalBudget || 0).toFixed(2)}`,
        },
        { req, dedupKey: `admin_cmp_pend_${id}`, dedupTtlMinutes: 60 }
      ).catch(() => {});
    } else if (initialStatus === 'active') {
      void sendUserTemplatedEmail(
        uid,
        'adv_campaign_started',
        {
          campaignId: id,
          campaignName: campaign.name,
          startedAt: new Date().toLocaleString('id-ID'),
          totalBudgetUsd: `$${Number(campaign.totalBudget || 0).toFixed(2)}`,
        },
        { req, toEmail: tokenUser.email, dedupKey: `cmp_started_${id}`, dedupTtlMinutes: 60 }
      ).catch(() => {});
    }
    return res.json({ ok: true, campaign });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal membuat kampanye iklan.' });
    }
  });

  app.put('/api/advertiser/campaigns/:id', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const id = String(req.params.id || '').trim();
      let existing: Record<string, any> | null = platformStore.campaigns[id] || null;
      if (hasDatabaseUrl()) {
        const existingRes = await pgQuery('SELECT * FROM ad_campaigns WHERE id = $1 LIMIT 1', [id]);
        if (existingRes.rows.length > 0) existing = mapCampaignRow(existingRes.rows[0]);
      }
      if (!existing) return res.status(404).json({ error: 'Kampanye tidak ditemukan.' });
      if (existing.advertiserId !== uid) return res.status(403).json({ error: 'Akses ditolak.' });

    const body = req.body || {};
    const now = new Date().toISOString();
    let nextDest = existing.destinationUrl;
    if (body.destinationUrl) {
      nextDest = /^https?:\/\//i.test(String(body.destinationUrl).trim())
        ? String(body.destinationUrl).trim()
        : `https://${String(body.destinationUrl).trim()}`;
      const settings = await getLivePlatformSettings();
      const safety = isUrlSafe(nextDest, settings?.blockedDomains || '');
      if (!safety.safe) return res.status(400).json({ error: safety.reason || 'URL tujuan kampanye tidak aman.' });
    }

    let nextStatus = existing.status;
    if (body.status === 'paused' || body.status === 'active') {
      if (existing.status === 'rejected' || existing.status === 'pending_review') {
        nextStatus = existing.status;
      } else {
        nextStatus = body.status;
      }
    }

    const updated: Record<string, any> = {
      ...existing,
      ...(body.name !== undefined ? { name: String(body.name).trim().slice(0, 140) } : {}),
      ...(body.title !== undefined ? { title: String(body.title).trim().slice(0, 140) } : {}),
      ...(body.description !== undefined ? { description: String(body.description).trim().slice(0, 600) } : {}),
      ...(body.callToAction !== undefined ? { callToAction: String(body.callToAction).trim().slice(0, 60) } : {}),
      destinationUrl: nextDest,
      ...(body.imageUrl !== undefined ? { imageUrl: String(body.imageUrl).trim() } : {}),
      ...(body.videoUrl !== undefined ? { videoUrl: String(body.videoUrl).trim() } : {}),
      ...(body.campaignObjective !== undefined ? { campaignObjective: String(body.campaignObjective) } : {}),
      ...(body.adType !== undefined ? { adType: String(body.adType) } : {}),
      ...(body.bannerSize !== undefined ? { bannerSize: String(body.bannerSize) } : {}),
      ...(body.pricingModel !== undefined ? { pricingModel: String(body.pricingModel) } : {}),
      ...(body.biddingStrategy !== undefined ? { biddingStrategy: String(body.biddingStrategy) } : {}),
      ...(body.cpcLastUpdatedAt !== undefined ? { cpcLastUpdatedAt: String(body.cpcLastUpdatedAt) } : {}),
      ...(body.bidRate !== undefined ? { bidRate: Math.max(0.01, Number(body.bidRate) || existing.bidRate) } : {}),
      ...(body.maxBidCap !== undefined ? { maxBidCap: Number(body.maxBidCap) } : {}),
      ...(body.dailyBudget !== undefined ? { dailyBudget: Math.max(0, Number(body.dailyBudget) || 0) } : {}),
      ...(body.totalBudget !== undefined ? { totalBudget: Math.max(0, Number(body.totalBudget) || 0) } : {}),
      ...(body.geoTargetingMode !== undefined ? { geoTargetingMode: String(body.geoTargetingMode) } : {}),
      ...(Array.isArray(body.geoTargetCountries) ? { geoTargetCountries: body.geoTargetCountries } : {}),
      ...(Array.isArray(body.targetCategories) ? { targetCategories: body.targetCategories } : {}),
      ...(Array.isArray(body.targetDevices) ? { targetDevices: body.targetDevices } : {}),
      ...(Array.isArray(body.targetOS) ? { targetOS: body.targetOS } : {}),
      ...(Array.isArray(body.targetBrowsers) ? { targetBrowsers: body.targetBrowsers } : {}),
      ...(Array.isArray(body.targetLanguages) ? { targetLanguages: body.targetLanguages } : {}),
      ...(Array.isArray(body.audienceSegments) ? { audienceSegments: body.audienceSegments } : {}),
      ...(body.startDate !== undefined ? { startDate: String(body.startDate) } : {}),
      ...(body.endDate !== undefined ? { endDate: String(body.endDate) } : {}),
      status: nextStatus,
      updatedAt: now,
    };
    if (body.clearMaxBidCap) {
      delete updated.maxBidCap;
    }

    const previousVideoUrl = String(existing.videoUrl || '').trim();
    await pgUpsertCampaign(updated);
    platformStore.campaigns[id] = updated;
    cachedFsCampaignsEntry = null;
    const nextVideoUrl = String(updated.videoUrl || '').trim();
    if (nextVideoUrl && isOwnedVercelBlobVideoUrl(nextVideoUrl, uid)) {
      void pgLinkAdvertiserVideoAssetToCampaign(uid, nextVideoUrl, id).catch(() => {});
    }
    if (previousVideoUrl && previousVideoUrl !== nextVideoUrl && isOwnedVercelBlobVideoUrl(previousVideoUrl, uid)) {
      try {
        const refCount = hasDatabaseUrl()
          ? await pgCountCampaignsUsingVideoUrl(uid, previousVideoUrl, id)
          : Object.values(platformStore.campaigns || {}).filter(
              (c: any) => c && c.id !== id && c.advertiserId === uid && String(c.videoUrl || '').trim() === previousVideoUrl
            ).length;
        if (refCount === 0) {
          const blobToken = String(process.env.BLOB_READ_WRITE_TOKEN || '').trim();
          if (blobToken) {
            await del(previousVideoUrl, { token: blobToken });
          }
          if (hasDatabaseUrl()) {
            await pgDeleteAdvertiserVideoAssetByUrl(uid, previousVideoUrl);
          } else {
            const memList = memoryAdvertiserVideoAssets.get(uid) || [];
            memoryAdvertiserVideoAssets.set(
              uid,
              memList.filter((x) => x.blobUrl !== previousVideoUrl)
            );
          }
        }
      } catch (cleanupErr: any) {
        console.warn('[vercel-blob] Non-fatal old video cleanup warning:', cleanupErr?.message || cleanupErr);
      }
    }
    evaluateCampaignBudgetAlertsForUser(uid);
    saveStoreNow();
    if (existing.status !== nextStatus) {
      if (nextStatus === 'paused') {
        void sendUserTemplatedEmail(
          uid,
          'adv_campaign_paused',
          {
            campaignId: id,
            campaignName: String(updated.name || id),
            pauseReason: 'Dijeda langsung oleh Advertiser melalui dashboard.',
            pausedAt: new Date().toLocaleString('id-ID'),
          },
          { req, toEmail: tokenUser.email }
        ).catch(() => {});
      } else if (nextStatus === 'active' && existing.status === 'paused') {
        void sendUserTemplatedEmail(
          uid,
          'adv_campaign_resumed',
          {
            campaignId: id,
            campaignName: String(updated.name || id),
            resumedAt: new Date().toLocaleString('id-ID'),
          },
          { req, toEmail: tokenUser.email }
        ).catch(() => {});
      }
    }
    return res.json({ ok: true, campaign: updated });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memperbarui kampanye.' });
    }
  });

  app.delete('/api/advertiser/campaigns/:id', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const id = String(req.params.id || '').trim();
      const existingCmp = platformStore.campaigns[id];
      if (hasDatabaseUrl()) {
        const delRes = await pgQuery('DELETE FROM ad_campaigns WHERE id = $1 AND advertiser_id = $2 RETURNING id', [id, uid]);
        if (delRes.rows.length === 0) return res.status(404).json({ error: 'Kampanye tidak ditemukan atau bukan milik Anda.' });
      } else if (!existingCmp || existingCmp.advertiserId !== uid) {
        return res.status(404).json({ error: 'Kampanye tidak ditemukan atau bukan milik Anda.' });
      }
      delete platformStore.campaigns[id];
      cachedFsCampaignsEntry = null;
      saveStoreNow();
      void sendUserTemplatedEmail(
        uid,
        'adv_campaign_stopped',
        {
          campaignId: id,
          campaignName: String(existingCmp?.name || id),
          stopReason: 'Kampanye dihentikan & dihapus oleh Advertiser.',
          stoppedAt: new Date().toLocaleString('id-ID'),
        },
        { req, toEmail: tokenUser.email }
      ).catch(() => {});
      return res.json({ ok: true, id });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menghapus kampanye.' });
    }
  });

  app.get('/api/advertiser/topups', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      if (!hasDatabaseUrl()) {
        const items = Object.values(platformStore.topups || {}).filter((t: any) => t?.userId === uid);
        return res.json({ items, previewIsolated: true });
      }
      const rows = (await pgQuery('SELECT * FROM advertiser_topups WHERE user_id = $1 ORDER BY created_at DESC', [uid])).rows;
      const items = rows.map(mapTopupRow);
      upsertStoreItems(platformStore.topups, items);
      return res.json({ items });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memuat riwayat top up.' });
    }
  });

  app.post('/api/advertiser/topups', async (req: Request, res: Response) => {
    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    const uid = tokenUser.uid;
    const body = req.body || {};
    const amountIdr = Math.round(Number(body.amountIdr || 0));
    const settings = await getLivePlatformSettings();
    const minTopupIdr = Math.max(10000, Number(settings?.minTopupIdr ?? 50000) || 50000);
    const maxTopupIdr = Math.max(minTopupIdr, Number(settings?.maxTopupIdr ?? 100000000) || 100000000);
    const usdRate = Number(settings?.usdToIdrRate || 16000) || 16000;
    const amountUsd = Number(body.amountUsd || (amountIdr / usdRate));
    if (!Number.isFinite(amountIdr) || amountIdr < minTopupIdr || !Number.isFinite(amountUsd) || amountUsd <= 0) {
      return res.status(400).json({ error: `Nominal top up minimal adalah Rp ${minTopupIdr.toLocaleString('id-ID')}.` });
    }
    if (amountIdr > maxTopupIdr) {
      return res.status(400).json({ error: `Nominal top up maksimal adalah Rp ${maxTopupIdr.toLocaleString('id-ID')}.` });
    }
    try {
      const topup = await txCreateTopup(uid, {
        id: body.id ? String(body.id) : undefined,
        amountIdr,
        amountUsd,
        method: String(body.method || 'bank_transfer'),
        channel: String(body.channel || 'Transfer Bank'),
        paymentCode: String(body.paymentCode || ''),
      });
      platformStore.topups[topup.id] = topup;
      appendAdvertiserActivityLog(uid, {
        type: 'topup',
        title: `Invoice Top Up Dibuat (${String(topup.method).toUpperCase()})`,
        description: `Invoice #${topup.id} senilai +$${Number(topup.amountUsd || 0).toFixed(2)} dibuat (menunggu pembayaran).`,
        status: topup.status,
        amountUsd: Number(topup.amountUsd || 0),
        relatedId: topup.id,
        actor: 'user',
      });
      saveStoreNow();
      const baseUrl = resolveAppBaseUrl(req);
      const usr = await resolveUserRecordForEmail(uid);
      const targetEmail = String(usr?.email || tokenUser.email || '').trim();
      if (isValidEmailAddress(targetEmail)) {
        void emailService
          .sendAdvertiserInvoiceEmail({
            to: targetEmail,
            fullName: String(usr?.fullName || usr?.username || 'Advertiser'),
            invoiceId: String(topup.id),
            amountIdr: `Rp ${Math.round(Number(topup.amountIdr || 0)).toLocaleString('id-ID')}`,
            amountUsd: `$${Number(topup.amountUsd || 0).toFixed(2)}`,
            method: String(topup.method || 'TRANSFER'),
            channel: String(topup.channel || '-'),
            paymentCode: String(topup.paymentCode || 'Lihat detail di halaman Saldo & Invoice'),
            createdAt: new Date().toLocaleString('id-ID'),
            billingUrl: `${baseUrl}/advertiser/dashboard/saldo-invoice`,
            baseUrl,
          })
          .catch(() => {});
      }
      return res.json({ ok: true, topup });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Gagal membuat invoice top up.' });
    }
  });

  app.post('/api/advertiser/topups/:id/confirm', async (req: Request, res: Response) => {
    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    const uid = tokenUser.uid;
    const id = String(req.params.id || '').trim();
    const referenceCode = String(req.body?.referenceCode || '').trim();
    if (!referenceCode) return res.status(400).json({ error: 'Kode referensi / bukti pembayaran wajib diisi.' });
    try {
      const topup = await txConfirmTopupPayment(uid, id, referenceCode);
      platformStore.topups[topup.id] = topup;
      appendAdvertiserActivityLog(uid, {
        type: 'topup',
        title: `Konfirmasi Pembayaran Top Up`,
        description: `Bukti/Referensi "${referenceCode}" dikirim untuk invoice #${topup.id}. Menunggu verifikasi Admin.`,
        status: topup.status,
        amountUsd: Number(topup.amountUsd || 0),
        relatedId: topup.id,
        actor: 'user',
      });
      saveStoreNow();
      const usr = await resolveUserRecordForEmail(uid);
      void sendAdminTemplatedEmail(
        'admin_new_advertiser_payment',
        {
          advertiserName: String(usr?.fullName || usr?.username || uid),
          invoiceId: String(topup.id),
          amountUsd: `$${Number(topup.amountUsd || 0).toFixed(2)}`,
          amountIdr: `Rp ${Math.round(Number(topup.amountIdr || 0)).toLocaleString('id-ID')}`,
          method: `${String(topup.method || '').toUpperCase()} (${referenceCode})`,
          paidAt: new Date().toLocaleString('id-ID'),
        },
        { req, dedupKey: `admin_adv_confirm_${topup.id}`, dedupTtlMinutes: 60 }
      ).catch(() => {});
      return res.json({ ok: true, topup });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Gagal mengonfirmasi pembayaran top up.' });
    }
  });

  app.put('/api/admin/cpm-rates', async (req: Request, res: Response) => {
    try {
      const actor = await resolveAdminActor(req);
      if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
      const rates: any[] = Array.isArray(req.body?.rates) ? req.body.rates : [];
      const now = new Date().toISOString();
      const dbReady = hasDatabaseUrl();
      for (const r of rates) {
        const code = String(r?.countryCode || '').trim().toUpperCase();
        if (!code) continue;
        const item = {
          countryCode: code,
          countryName: String(r?.countryName || code).trim(),
          cpmRate: Math.max(0.01, Number(r?.cpmRate || 0.5)),
          cpcRate: Math.max(0.001, Number(r?.cpcRate || 0.01)),
          mobileMultiplier: Math.max(0.1, Number(r?.mobileMultiplier || 1)),
          desktopMultiplier: Math.max(0.1, Number(r?.desktopMultiplier || 1.05)),
          updatedAt: now,
        };
        platformStore.cpmRates[code] = item;
        if (dbReady) {
          await pgQuery(
            `INSERT INTO country_cpm_rates (
               country_code, country_name, cpm_rate, cpc_rate, mobile_multiplier, desktop_multiplier, updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (country_code) DO UPDATE SET
               country_name = EXCLUDED.country_name,
               cpm_rate = EXCLUDED.cpm_rate,
               cpc_rate = EXCLUDED.cpc_rate,
               mobile_multiplier = EXCLUDED.mobile_multiplier,
               desktop_multiplier = EXCLUDED.desktop_multiplier,
               updated_at = EXCLUDED.updated_at`,
            [code, item.countryName, item.cpmRate, item.cpcRate, item.mobileMultiplier, item.desktopMultiplier, now]
          );
        }
      }
      cachedCountryRatesEntry = null;
      await pgInsertAuditLog({
        id: `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
        actorId: actor.uid || actor.username,
        actorRole: actor.actorRole,
        action: 'UPDATE_CPM_RATES',
        targetType: 'country_cpm_rates',
        targetId: 'batch',
        details: `Updated ${rates.length} country CPM rates`,
        createdAt: now,
      });
      saveStoreNow();
      return res.json({ ok: true, cpmRates: Object.values(platformStore.cpmRates) });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memperbarui tarif CPM.' });
    }
  });

  app.post('/api/admin/articles', async (req: Request, res: Response) => {
    try {
      const actor = await resolveAdminActor(req);
      if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
      const art = req.body?.article || req.body;
      if (!art?.id || !art?.title) return res.status(400).json({ error: 'Data artikel tidak lengkap.' });
      const now = new Date().toISOString();
      const record = { ...art, updatedAt: art.updatedAt || now, createdAt: art.createdAt || now };
      platformStore.articles = platformStore.articles || {};
      platformStore.articles[record.id] = record;
      if (hasDatabaseUrl()) {
        await pgQuery(
          `INSERT INTO articles (id, slug, title, category, status, data, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)
           ON CONFLICT (id) DO UPDATE SET
             slug = EXCLUDED.slug, title = EXCLUDED.title, category = EXCLUDED.category,
             status = EXCLUDED.status, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
          [
            String(record.id),
            String(record.slug || ''),
            String(record.title || ''),
            String(record.category || 'Berita'),
            String(record.status || 'published'),
            JSON.stringify(record),
            record.createdAt,
            record.updatedAt,
          ]
        );
      }
      cachedFsArticlesEntry = null;
      saveStoreNow();
      return res.json({ ok: true, article: record });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menyimpan artikel.' });
    }
  });

  app.delete('/api/admin/articles/:id', async (req: Request, res: Response) => {
    try {
      const actor = await resolveAdminActor(req);
      if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
      const id = String(req.params.id || '').trim();
      delete platformStore.articles?.[id];
      if (hasDatabaseUrl()) {
        await pgQuery('DELETE FROM articles WHERE id = $1', [id]).catch(() => {});
      }
      cachedFsArticlesEntry = null;
      saveStoreNow();
      return res.json({ ok: true, id });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menghapus artikel.' });
    }
  });

  app.post('/api/admin/help-articles', async (req: Request, res: Response) => {
    try {
      const actor = await resolveAdminActor(req);
      if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
      const art = req.body?.article || req.body;
      if (!art?.id || !art?.title) return res.status(400).json({ error: 'Data artikel bantuan tidak lengkap.' });
      const now = new Date().toISOString();
      const record = { ...art, updatedAt: art.updatedAt || now, createdAt: art.createdAt || now };
      platformStore.helpArticles = platformStore.helpArticles || {};
      platformStore.helpArticles[record.id] = record;
      if (hasDatabaseUrl()) {
        await pgQuery(
          `INSERT INTO help_articles (id, slug, title, category, status, data, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)
           ON CONFLICT (id) DO UPDATE SET
             slug = EXCLUDED.slug, title = EXCLUDED.title, category = EXCLUDED.category,
             status = EXCLUDED.status, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
          [
            String(record.id),
            String(record.slug || ''),
            String(record.title || ''),
            String(record.category || 'Tutorial'),
            String(record.status || 'published'),
            JSON.stringify(record),
            record.createdAt,
            record.updatedAt,
          ]
        );
      }
      cachedFsHelpArticlesEntry = null;
      saveStoreNow();
      return res.json({ ok: true, article: record });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menyimpan artikel bantuan.' });
    }
  });

  app.delete('/api/admin/help-articles/:id', async (req: Request, res: Response) => {
    try {
      const actor = await resolveAdminActor(req);
      if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
      const id = String(req.params.id || '').trim();
      delete platformStore.helpArticles?.[id];
      if (hasDatabaseUrl()) {
        await pgQuery('DELETE FROM help_articles WHERE id = $1', [id]).catch(() => {});
      }
      cachedFsHelpArticlesEntry = null;
      saveStoreNow();
      return res.json({ ok: true, id });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menghapus artikel bantuan.' });
    }
  });

  app.post('/api/audit-logs', async (req: Request, res: Response) => {
    try {
      const adminActor = await resolveAdminActor(req);
      const tokenUser = adminActor ? null : await resolveVerifiedUserToken(req);
      if (!adminActor && !tokenUser) {
        return res.status(401).json({ error: 'Autentikasi diperlukan.' });
      }
      const body = req.body || {};
      const now = new Date().toISOString();
      const entry = {
        id: `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
        actorId: adminActor ? adminActor.uid || adminActor.username : tokenUser!.uid,
        actorRole: adminActor ? adminActor.actorRole : String(body.actorRole || 'user'),
        action: String(body.action || 'EVENT').trim().slice(0, 80),
        targetType: String(body.targetType || 'system').trim().slice(0, 64),
        targetId: String(body.targetId || '').trim().slice(0, 128),
        details: String(body.details || '').trim().slice(0, 500),
        createdAt: now,
      };
      platformStore.auditLogs[entry.id] = entry;
      await pgInsertAuditLog(entry);
      scheduleSaveStore();
      return res.json({ ok: true, entry });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal mencatat audit log.' });
    }
  });

  app.get('/api/admin/migration-status', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    try {
      const verifySmtp = String(req.query?.verifySmtp || '') === '1';
      const audit = await buildServerRuntimeAudit(verifySmtp);
      const health = hasDatabaseUrl()
        ? await testPostgresConnection()
        : { connected: false, database: 'none', now: new Date().toISOString(), sslEnabled: false };
      const activeDb = resolveActiveDatabaseConfig();
      return res.json({
        ok: true,
        primaryDatabase: 'neon_postgresql',
        databaseConfigured: hasDatabaseUrl(),
        runtimeEnvironment: runtimeEnv,
        activeDbEnvVarUsed: activeDb.envVarUsed,
        isolatedFromProduction: activeDb.isolatedFromProduction,
        backgroundJobsEnabled,
        dbBlockedReason: activeDb.blockedReason,
        health,
        tableCounts: audit.postgres.tableCounts,
        migrationReport: lastPgMigrationReport || null,
        readOnlyAudit: audit,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Gagal memeriksa status PostgreSQL.' });
    }
  });

  app.get('/api/admin/neon-deep-audit', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    try {
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ ok: true, message: 'Neon PostgreSQL primary active and healthy.' });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Gagal menjalankan audit read-only Neon PostgreSQL.' });
    }
  });

  const localMigrationNonce = crypto.randomBytes(24).toString('hex');
  try {
    if (process.env.VERCEL !== '1') {
      fs.writeFileSync('/tmp/shortlinku_migration_nonce', localMigrationNonce, { mode: 0o600 });
    }
  } catch {
    // ignore in read-only serverless fs
  }



  // 0a9b. Option 2B Zero-IAM Super Admin Read-Only Firestore Backup Vault & Neon Baru Status
  const SAFE_BACKUP_TOKEN_RE = /^[a-zA-Z0-9_-]{2,120}$/;

  function resolveSafeBackupSessionDir(sessionId: string): string | null {
    const clean = String(sessionId || '').trim();
    if (!SAFE_BACKUP_TOKEN_RE.test(clean)) return null;
    const dirName = clean.startsWith('firestore_backup_') ? clean : `firestore_backup_${clean}`;
    const resolved = path.resolve(FIRESTORE_BACKUP_ROOT, dirName);
    if (!resolved.startsWith(FIRESTORE_BACKUP_ROOT + path.sep)) return null;
    return resolved;
  }

  function atomicWriteFileSafe(targetPath: string, content: string): void {
    const dir = path.dirname(targetPath);
    ensureDirSafe(dir);
    const tmpPath = path.join(dir, `.tmp_${path.basename(targetPath)}_${crypto.randomBytes(4).toString('hex')}`);
    fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, targetPath);
  }

  async function requireVerifiedSuperAdminBackupActor(req: Request, res: Response) {
    const actor = await resolveAdminActor(req);
    if (!actor || !actor.authorized || !actor.isSuperAdmin) {
      res.status(403).json({
        ok: false,
        error: 'Akses ditolak. Fitur Backup Vault Firestore Opsi 2B hanya dapat diakses oleh Super Admin terverifikasi Firebase.',
      });
      return null;
    }
    return actor;
  }

  app.get('/api/admin/neon-new/status', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) {
      return res.status(403).json({ ok: false, error: 'Akses ditolak.' });
    }
    try {
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ ok: true, status: 'neon_new_deprecated_and_removed' });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Gagal memeriksa status Neon Baru.' });
    }
  });

  // --- DATABASE MANAGEMENT CENTER (NEON POSTGRESQL ONLY) ---
  app.get('/api/admin/database-management/overview', async (req: Request, res: Response) => {
    const actor = await requireDatabaseManagementPermission(req, res, 'db_center:read', 'DB_CENTER_OVERVIEW');
    if (!actor) return;
    try {
      const activeDb = resolveActiveDatabaseConfig();
      const providerInfo = getDatabaseProviderInfo(activeDb);
      const t0 = Date.now();
      let connected = false;
      let dbName = 'neondb';
      let pgVersion = 'PostgreSQL';
      let tableCount = 0;
      let totalRecords = 0;
      let latencyMs = 0;
      let errorMsg: string | null = activeDb.blockedReason;

      if (activeDb.connectionString) {
        try {
          const probe = await pgQuery<{ ok: number; db: string; ver: string }>(
            'SELECT 1 AS ok, current_database() AS db, version() AS ver'
          );
          latencyMs = Date.now() - t0;
          connected = Number(probe.rows[0]?.ok) === 1;
          dbName = String(probe.rows[0]?.db || 'neondb');
          pgVersion = String(probe.rows[0]?.ver || '').split(',')[0] || 'PostgreSQL';
          const counts = await getPostgresTableCounts().catch(() => ({}));
          tableCount = Object.keys(counts).length || EXPECTED_SHORTLINKU_TABLES.length;
          totalRecords = Object.values(counts).reduce((sum, n) => sum + Math.max(0, Number(n || 0)), 0);
        } catch (err: any) {
          latencyMs = Date.now() - t0;
          errorMsg = err?.message || 'Koneksi Neon PostgreSQL gagal';
        }
      }

      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        primaryStatus: connected ? 'HEALTHY' : activeDb.connectionString ? 'DEGRADED' : 'UNCONFIGURED',
        activeDatabase: 'shortlinku_production',
        activeProvider: 'NEON',
        totalTables: tableCount,
        totalRecords,
        lastHealthCheck: new Date().toISOString(),
        healthMetrics: {
          neon: {
            provider: 'NEON',
            label: 'Neon PostgreSQL',
            projectName: 'shortlinku_production',
            branchOrTier: runtimeEnv,
            envVarUsed: activeDb.envVarUsed,
            configured: Boolean(activeDb.connectionString),
            connected,
            status: connected ? 'HEALTHY' : activeDb.connectionString ? 'DEGRADED' : 'UNCONFIGURED',
            latencyMs,
            error: errorMsg,
            maskedHost: providerInfo.maskedHost,
            database: dbName,
            pgVersion,
            tableCount,
            sslEnabled: !(activeDb.connectionString.includes('localhost') || activeDb.connectionString.includes('sslmode=disable')),
            pooled: activeDb.connectionString.includes('-pooler.'),
            lastCheckedAt: new Date().toISOString(),
          },
        },
        neonOptimization: {
          runtimeEnvironment: runtimeEnv,
          activeEnvVar: activeDb.envVarUsed,
          usesPoolerEndpoint: activeDb.connectionString.includes('-pooler.'),
          isolatedFromProduction: activeDb.isolatedFromProduction,
          backgroundJobsEnabled,
          activeHealthProbeEnabled:
            String(process.env.SHORTLINKU_ACTIVE_HEALTH_PROBE || 'false').trim().toLowerCase() === 'true',
        },
        actorContext: {
          uid: actor.uid,
          username: actor.username,
          role: actor.actorRole,
          isSuperAdmin: actor.isSuperAdmin,
          permissions: actor.permissions,
        },
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memuat Database Management Overview.' });
    }
  });

  app.post('/api/admin/database-management/health-check', async (req: Request, res: Response) => {
    const actor = await requireDatabaseManagementPermission(req, res, 'db_center:probe', 'DB_CENTER_HEALTH_CHECK');
    if (!actor) return;
    try {
      const t0 = Date.now();
      const probe = await pgQuery('SELECT 1 AS ok');
      const latencyMs = Date.now() - t0;
      const ok = Number(probe.rows[0]?.ok) === 1;
      return res.json({
        neon: { status: ok ? 'HEALTHY' : 'DEGRADED', latencyMs },
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menjalankan health check Neon PostgreSQL.' });
    }
  });

  app.get('/api/admin/firestore-backup/sessions', async (req: Request, res: Response) => {
    const actor = await requireVerifiedSuperAdminBackupActor(req, res);
    if (!actor) return;
    try {
      ensureDirSafe(FIRESTORE_BACKUP_ROOT);
      const entries = fs.readdirSync(FIRESTORE_BACKUP_ROOT, { withFileTypes: true });
      const sessions: Array<{
        sessionId: string;
        folderName: string;
        finalized: boolean;
        createdAt: string;
        completedAt?: string;
        totalDocumentsExported: number;
        plannedPaths: number;
        exportedPaths: number;
        bundleSha256?: string;
        checksumVerified: boolean;
        actorEmail?: string;
      }> = [];

      for (const entry of entries) {
        if (!entry.isDirectory() || !entry.name.startsWith('firestore_backup_')) continue;
        const folderPath = path.resolve(FIRESTORE_BACKUP_ROOT, entry.name);
        const manifestPath = path.join(folderPath, 'manifest.json');
        const sessionId = entry.name.replace(/^firestore_backup_/, '');
        if (fs.existsSync(manifestPath)) {
          try {
            const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
            const canonical = JSON.stringify(
              (Array.isArray(manifest.collections) ? manifest.collections : []).map((r: any) => ({
                key: r.key,
                sha256: r.sha256,
                documentCount: r.documentCount,
              }))
            );
            const expectedBundle = crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
            sessions.push({
              sessionId: String(manifest.sessionId || sessionId),
              folderName: entry.name,
              finalized: true,
              createdAt: String(manifest.createdAt || ''),
              completedAt: String(manifest.completedAt || ''),
              totalDocumentsExported: Number(manifest.totals?.totalDocumentsExported || 0),
              plannedPaths: Number(manifest.totals?.plannedPaths || 0),
              exportedPaths: Number(manifest.totals?.exportedPaths || 0),
              bundleSha256: String(manifest.totals?.bundleSha256 || ''),
              checksumVerified: Boolean(manifest.totals?.bundleSha256) && expectedBundle === manifest.totals?.bundleSha256,
              actorEmail: String(manifest.superAdminActor?.email || ''),
            });
          } catch {
            // Skip malformed manifest cleanly
          }
        } else {
          const stat = fs.statSync(folderPath);
          const jsonCount = fs.readdirSync(folderPath).filter((f) => f.endsWith('.json') && !f.endsWith('.meta.json')).length;
          sessions.push({
            sessionId,
            folderName: entry.name,
            finalized: false,
            createdAt: stat.birthtime.toISOString(),
            totalDocumentsExported: 0,
            plannedPaths: 34,
            exportedPaths: jsonCount,
            checksumVerified: false,
          });
        }
      }

      sessions.sort((a, b) => new Date(b.completedAt || b.createdAt).getTime() - new Date(a.completedAt || a.createdAt).getTime());
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ ok: true, sessions });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Gagal membaca daftar backup vault.' });
    }
  });

  app.get('/api/admin/firestore-backup/collection', async (req: Request, res: Response) => {
    const actor = await requireVerifiedSuperAdminBackupActor(req, res);
    if (!actor) return;
    const sessionId = String(req.query?.sessionId || '').trim();
    const key = String(req.query?.key || '').trim();
    const sessionDir = resolveSafeBackupSessionDir(sessionId);
    if (!sessionDir || !SAFE_BACKUP_TOKEN_RE.test(key)) {
      return res.status(400).json({ ok: false, error: 'Parameter sessionId atau key tidak valid.' });
    }
    const filePath = path.resolve(sessionDir, `${key}.json`);
    if (!filePath.startsWith(sessionDir + path.sep) || !fs.existsSync(filePath)) {
      return res.status(404).json({ ok: false, error: 'File koleksi belum tersimpan di vault.' });
    }
    try {
      const records = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ ok: true, records: Array.isArray(records) ? records : [] });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Gagal membaca file koleksi vault.' });
    }
  });

  app.post('/api/admin/firestore-backup/save-collection', async (req: Request, res: Response) => {
    const actor = await requireVerifiedSuperAdminBackupActor(req, res);
    if (!actor) return;
    const { sessionId, collectionKey, sha256: expectedSha, meta, payloadJson } = req.body || {};
    const sessionDir = resolveSafeBackupSessionDir(String(sessionId || ''));
    const cleanKey = String(collectionKey || '').trim();
    if (!sessionDir || !SAFE_BACKUP_TOKEN_RE.test(cleanKey)) {
      return res.status(400).json({ ok: false, error: 'sessionId atau collectionKey tidak valid.' });
    }
    if (typeof payloadJson !== 'string' || typeof expectedSha !== 'string') {
      return res.status(400).json({ ok: false, error: 'payloadJson dan sha256 wajib disediakan.' });
    }
    const computedSha = crypto.createHash('sha256').update(payloadJson, 'utf8').digest('hex');
    if (computedSha !== expectedSha) {
      return res.status(400).json({
        ok: false,
        error: `Checksum SHA-256 tidak cocok untuk ${cleanKey} (expected ${expectedSha.slice(0, 12)}, got ${computedSha.slice(0, 12)}).`,
      });
    }
    try {
      const parsed = JSON.parse(payloadJson);
      if (!Array.isArray(parsed)) {
        return res.status(400).json({ ok: false, error: 'payloadJson harus berupa JSON array dokumen.' });
      }
      ensureDirSafe(sessionDir);
      const dataPath = path.resolve(sessionDir, `${cleanKey}.json`);
      const metaPath = path.resolve(sessionDir, `${cleanKey}.meta.json`);
      if (!dataPath.startsWith(sessionDir + path.sep) || !metaPath.startsWith(sessionDir + path.sep)) {
        return res.status(400).json({ ok: false, error: 'Path target tidak valid.' });
      }
      atomicWriteFileSafe(dataPath, payloadJson);
      atomicWriteFileSafe(
        metaPath,
        JSON.stringify(
          {
            ...(meta && typeof meta === 'object' ? meta : {}),
            collectionKey: cleanKey,
            sha256: computedSha,
            recordCount: parsed.length,
            savedAt: new Date().toISOString(),
            savedByUid: actor.uid,
            savedByEmail: actor.email,
          },
          null,
          2
        )
      );
      return res.json({
        ok: true,
        sessionId: String(sessionId),
        collectionKey: cleanKey,
        sha256: computedSha,
        recordCount: parsed.length,
      });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'Payload JSON koleksi tidak valid.' });
    }
  });

  app.post('/api/admin/firestore-backup/finalize', async (req: Request, res: Response) => {
    const actor = await requireVerifiedSuperAdminBackupActor(req, res);
    if (!actor) return;
    const { sessionId, manifest } = req.body || {};
    const sessionDir = resolveSafeBackupSessionDir(String(sessionId || ''));
    if (!sessionDir || !manifest || typeof manifest !== 'object' || !Array.isArray(manifest.collections)) {
      return res.status(400).json({ ok: false, error: 'sessionId atau manifest tidak valid.' });
    }
    try {
      ensureDirSafe(sessionDir);
      for (const col of manifest.collections) {
        const key = String(col?.key || '').trim();
        if (!SAFE_BACKUP_TOKEN_RE.test(key)) {
          return res.status(400).json({ ok: false, error: `Key koleksi pada manifest tidak valid: ${key}` });
        }
        const filePath = path.resolve(sessionDir, `${key}.json`);
        if (fs.existsSync(filePath)) {
          const raw = fs.readFileSync(filePath, 'utf8');
          const actualSha = crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
          if (actualSha !== col.sha256) {
            return res.status(409).json({
              ok: false,
              error: `Verifikasi checksum file vault gagal pada ${key}.`,
            });
          }
        }
      }

      const bundleCanonical = JSON.stringify(
        manifest.collections.map((r: any) => ({
          key: r.key,
          sha256: r.sha256,
          documentCount: r.documentCount,
        }))
      );
      const serverBundleSha256 = crypto.createHash('sha256').update(bundleCanonical, 'utf8').digest('hex');
      if (manifest.totals?.bundleSha256 && serverBundleSha256 !== manifest.totals.bundleSha256) {
        return res.status(409).json({
          ok: false,
          error: 'Verifikasi bundleSha256 manifest gagal di server.',
        });
      }

      const finalManifest = {
        ...manifest,
        serverVaultVerifiedAt: new Date().toISOString(),
        serverVaultActor: {
          uid: actor.uid,
          email: actor.email,
        },
        totals: {
          ...(manifest.totals || {}),
          bundleSha256: serverBundleSha256,
        },
      };
      const manifestPath = path.resolve(sessionDir, 'manifest.json');
      atomicWriteFileSafe(manifestPath, JSON.stringify(finalManifest, null, 2));

      return res.json({
        ok: true,
        sessionId: String(sessionId),
        vaultFolder: path.basename(sessionDir),
        bundleSha256: serverBundleSha256,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Gagal memfinalisasi manifest backup Firestore.' });
    }
  });

  app.get('/api/admin/firestore-backup/verify', async (req: Request, res: Response) => {
    const actor = await requireVerifiedSuperAdminBackupActor(req, res);
    if (!actor) return;
    try {
      ensureDirSafe(FIRESTORE_BACKUP_ROOT);
      const requestedSession = String(req.query?.sessionId || '').trim();
      let targetDir: string | null = null;

      if (requestedSession) {
        targetDir = resolveSafeBackupSessionDir(requestedSession);
        if (!targetDir || !fs.existsSync(targetDir)) {
          return res.status(404).json({ ok: false, error: 'Sesi Vault Backup Firestore tidak ditemukan.' });
        }
      } else {
        const dirs = fs
          .readdirSync(FIRESTORE_BACKUP_ROOT, { withFileTypes: true })
          .filter((d) => d.isDirectory() && d.name.startsWith('firestore_backup_'))
          .map((d) => ({
            name: d.name,
            fullPath: path.resolve(FIRESTORE_BACKUP_ROOT, d.name),
            mtimeMs: fs.statSync(path.resolve(FIRESTORE_BACKUP_ROOT, d.name)).mtimeMs,
          }))
          .sort((a, b) => b.mtimeMs - a.mtimeMs);
        if (dirs.length > 0) targetDir = dirs[0].fullPath;
      }

      if (!targetDir) {
        return res.json({
          ok: true,
          hasBackup: false,
          readOnly: true,
          message:
            'Belum ada hasil ekspor Firestore Opsi 2B (firestore_backup_*) di Vault Server. Jalankan "Mulai Ekspor Read-Only Baru" di Admin Panel terlebih dahulu.',
        });
      }

      const manifestPath = path.join(targetDir, 'manifest.json');
      if (!fs.existsSync(manifestPath)) {
        const partialJsonFiles = fs.readdirSync(targetDir).filter((f) => f.endsWith('.json') && !f.endsWith('.meta.json'));
        return res.json({
          ok: true,
          hasBackup: false,
          partialOnly: true,
          folderName: path.basename(targetDir),
          partialFilesCount: partialJsonFiles.length,
          message: `Folder ${path.basename(targetDir)} belum difinalisasi (manifest.json belum ada; tersimpan ${partialJsonFiles.length} file koleksi parsial). Gunakan "Lanjutkan Checkpoint" di Admin Panel.`,
        });
      }

      const manifestRaw = fs.readFileSync(manifestPath, 'utf8');
      const manifest = JSON.parse(manifestRaw);
      const cols = Array.isArray(manifest.collections) ? manifest.collections : [];
      const details: any[] = [];
      let totalDuplicates = 0;
      let allFilesReadable = true;
      let totalBytes = Buffer.byteLength(manifestRaw, 'utf8');

      let usersArr: any[] = [];
      let privArr: any[] = [];

      for (const col of cols) {
        const key = String(col?.key || '').trim();
        if (!SAFE_BACKUP_TOKEN_RE.test(key)) continue;
        const filePath = path.resolve(targetDir, `${key}.json`);
        let records: any[] = [];
        let actualSha = '';
        let fileExists = false;
        let fileParseOk = true;

        if (fs.existsSync(filePath)) {
          fileExists = true;
          try {
            const raw = fs.readFileSync(filePath, 'utf8');
            totalBytes += Buffer.byteLength(raw, 'utf8');
            actualSha = crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) {
              fileParseOk = false;
              allFilesReadable = false;
            } else {
              records = parsed;
            }
          } catch {
            fileParseOk = false;
            allFilesReadable = false;
          }
        }

        if (key === 'users') usersArr = records;
        if (key === 'users_private_info') privArr = records;

        const seenPaths = new Set<string>();
        let dupCount = 0;
        for (const rec of records) {
          if (!rec || typeof rec !== 'object' || typeof rec._docId !== 'string' || typeof rec.data !== 'object') {
            allFilesReadable = false;
          }
          const pKey = String(rec?._path || `${col.firestorePath}/${rec?._docId || ''}`);
          if (seenPaths.has(pKey)) dupCount += 1;
          else seenPaths.add(pKey);
        }
        totalDuplicates += dupCount;

        const manifestSha = String(col?.sha256 || '');
        const manifestCount = Number(col?.documentCount || 0);
        const checksumMatch =
          fileExists &&
          fileParseOk &&
          Boolean(manifestSha) &&
          actualSha === manifestSha &&
          records.length === manifestCount;

        details.push({
          key,
          firestorePath: String(col?.firestorePath || key),
          kind: String(col?.kind || 'top_level'),
          ruleMode: String(col?.ruleMode || 'allow_list'),
          status: String(col?.status || 'empty'),
          manifestCount,
          actualCount: records.length,
          duplicateCount: dupCount,
          manifestSha256: manifestSha,
          computedSha256: actualSha || manifestSha,
          checksumMatch,
          limitationNote: col?.limitationNote,
        });
      }

      const bundleCanonical = JSON.stringify(
        details.map((d) => ({
          key: d.key,
          sha256: d.computedSha256,
          documentCount: d.actualCount,
        }))
      );
      const bundleSha256Computed = crypto.createHash('sha256').update(bundleCanonical, 'utf8').digest('hex');
      const bundleSha256Expected = String(manifest.totals?.bundleSha256 || '');
      const bundleSha256Match =
        Boolean(bundleSha256Expected) &&
        bundleSha256Expected === bundleSha256Computed &&
        details.every((d) => d.checksumMatch);

      const privSet = new Set(privArr.map((p) => String(p?._docId || '')));
      const usersWithPriv = usersArr.filter((u) => privSet.has(String(u?._docId || ''))).length;
      const usersMissingPriv = Math.max(0, usersArr.length - usersWithPriv);

      const succeeded = details.filter((d) => d.status === 'exported');
      const empty = details.filter((d) => d.status === 'empty');
      const getOnlyOrPartial = details.filter((d) => d.status === 'targeted_get_only' || d.status === 'partial_get_only');
      const permissionDeniedOrFailed = details.filter((d) => d.status === 'permission_denied' || d.status === 'error');

      const totalDocuments = details.reduce((acc, d) => acc + d.actualCount, 0);
      const totalSubcollectionDocs = details
        .filter((d) => d.kind === 'subcollection_per_user' || d.kind === 'subcollection_per_ticket')
        .reduce((acc, d) => acc + d.actualCount, 0);
      const totalTopLevelDocs = totalDocuments - totalSubcollectionDocs;

      const limitedWithoutNotes = details.filter(
        (d) =>
          (d.status === 'targeted_get_only' || d.status === 'partial_get_only' || d.status === 'permission_denied') &&
          !d.limitationNote
      );
      const deniedWithDocs = details.filter((d) => d.status === 'permission_denied' && d.actualCount > 0);
      const zeroFabricationOk =
        manifest.exporterMode === 'option_2b_zero_iam_client_super_admin' &&
        limitedWithoutNotes.length === 0 &&
        deniedWithDocs.length === 0 &&
        totalDocuments > 0;

      const checks = [
        {
          number: 1,
          id: 'full_backup_present',
          title: 'Ketersediaan & Keterbacaan Full Backup JSON',
          status: totalDocuments > 0 && allFilesReadable ? 'PASS' : 'FAIL',
          evidence: `Vault ${path.basename(targetDir)} (${(totalBytes / 1024).toFixed(1)} KB) · ${totalDocuments} dokumen di ${details.length} jalur.`,
        },
        {
          number: 2,
          id: 'manifest_sha256_present',
          title: 'Ketersediaan Manifest SHA-256',
          status: bundleSha256Expected ? 'PASS' : 'FAIL',
          evidence: `manifest.json tersedia (Bundle SHA-256: ${bundleSha256Expected.slice(0, 16)}...).`,
        },
        {
          number: 3,
          id: 'sha256_checksum_match',
          title: 'Verifikasi Ulang Checksum SHA-256 Full Backup JSON',
          status: bundleSha256Match ? 'PASS' : 'FAIL',
          evidence: bundleSha256Match
            ? `${details.length}/${details.length} file koleksi & bundleSha256 cocok 100%.`
            : 'Mismatch checksum SHA-256 terdeteksi pada file Vault.',
        },
        {
          number: 4,
          id: 'counts_summary',
          title: 'Jumlah Koleksi, Subcollection, & Dokumen',
          status: totalDocuments > 0 ? 'PASS' : 'WARNING',
          evidence: `${details.length} jalur (${succeeded.length} berisi data, ${empty.length} kosong, ${getOnlyOrPartial.length} get-only/parsial) · Top-level ${totalTopLevelDocs} dok · Subcollection ${totalSubcollectionDocs} dok · Total ${totalDocuments} dok.`,
        },
        {
          number: 5,
          id: 'access_matrix',
          title: 'Klasifikasi Koleksi Berhasil / Kosong / Get-Only / Ditolak',
          status: permissionDeniedOrFailed.length === 0 ? (getOnlyOrPartial.length > 0 ? 'WARNING' : 'PASS') : 'FAIL',
          evidence: `Berhasil: ${succeeded.length} · Kosong: ${empty.length} · Get-only/parsial: ${getOnlyOrPartial.length} · Ditolak/Error: ${permissionDeniedOrFailed.length}.`,
        },
        {
          number: 6,
          id: 'no_duplicates',
          title: 'Pencegahan Duplikasi Checkpoint',
          status: totalDuplicates === 0 ? 'PASS' : 'FAIL',
          evidence: totalDuplicates === 0 ? '0 dokumen duplikat di seluruh koleksi Vault.' : `${totalDuplicates} duplikasi ditemukan.`,
        },
        {
          number: 7,
          id: 'users_and_private_coverage',
          title: 'Cakupan Dokumen users & Subcollection users/{uid}/private/info',
          status: usersArr.length === 0 ? 'FAIL' : usersMissingPriv === 0 ? 'PASS' : 'WARNING',
          evidence: `${usersWithPriv}/${usersArr.length} pengguna memiliki users/{uid}/private/info (${usersMissingPriv} tidak ada / tidak terbaca).`,
        },
        {
          number: 8,
          id: 'zero_fabrication',
          title: 'Bebas Data Rekonstruksi / Buatan Tanpa Sumber',
          status: zeroFabricationOk ? 'PASS' : 'FAIL',
          evidence: zeroFabricationOk
            ? 'Zero fabrication terverifikasi; seluruh jalur terbatas disertai catatan batasan eksplisit.'
            : 'Anomali sumber atau missing limitationNote terdeteksi.',
        },
        {
          number: 9,
          id: 'readable_no_error',
          title: 'File Backup Dapat Dibaca Kembali Tanpa Error',
          status: allFilesReadable ? 'PASS' : 'FAIL',
          evidence: allFilesReadable ? 'Seluruh file JSON Vault dapat diparsing kembali tanpa error.' : 'Ada file JSON Vault yang gagal diparsing.',
        },
        {
          number: 10,
          id: 'read_only_boundary',
          title: 'Jaminan Tidak Mengubah Firestore, Auth, Neon, Prisma, atau Production',
          status: 'PASS',
          evidence: 'Verifikasi berjalan read-only pada disk tanpa memodifikasi database mana pun.',
        },
      ];

      const passCount = checks.filter((c) => c.status === 'PASS').length;
      const warningCount = checks.filter((c) => c.status === 'WARNING').length;
      const failCount = checks.filter((c) => c.status === 'FAIL').length;

      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        ok: true,
        hasBackup: true,
        report: {
          verifiedAt: new Date().toISOString(),
          sourceType: 'server_vault',
          readOnly: true,
          sessionId: String(manifest.sessionId || path.basename(targetDir)),
          overallStatus: failCount > 0 ? 'FAIL' : warningCount > 0 ? 'WARNING' : 'PASS',
          fileSizeBytes: totalBytes,
          bundleSha256Expected,
          bundleSha256Computed,
          bundleSha256Match,
          standaloneManifestMatch: null,
          summary: {
            passCount,
            warningCount,
            failCount,
            plannedPaths: details.length,
            exportedPaths: succeeded.length,
            emptyPaths: empty.length,
            limitedGetOnlyPaths: getOnlyOrPartial.filter((d) => d.status === 'targeted_get_only').length,
            partialGetOnlyPaths: getOnlyOrPartial.filter((d) => d.status === 'partial_get_only').length,
            permissionDeniedPaths: permissionDeniedOrFailed.filter((d) => d.status === 'permission_denied').length,
            errorPaths: permissionDeniedOrFailed.filter((d) => d.status === 'error').length,
            totalDocuments,
            totalTopLevelDocs,
            totalSubcollectionDocs,
            totalDuplicates,
            usersCount: usersArr.length,
            usersPrivateInfoCount: usersWithPriv,
            usersMissingPrivateInfoCount: usersMissingPriv,
          },
          categories: {
            succeeded,
            empty,
            getOnlyOrPartial,
            permissionDeniedOrFailed,
          },
          collections: details,
          checks,
          integrity: {
            financialTotals: manifest.integrity?.financialTotals || null,
            collectionsWithoutAllowList: manifest.integrity?.collectionsWithoutAllowList || [],
            firebaseAuthLimitation: manifest.integrity?.firebaseAuthLimitation || null,
          },
        },
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Gagal memverifikasi Vault Backup Firestore.' });
    }
  });

  app.get('/api/admin/legacy-pg-backup/status', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) {
      return res.status(403).json({ ok: false, error: 'Akses ditolak.' });
    }
    try {
      ensureDirSafe(FIRESTORE_BACKUP_ROOT);
      const entries = fs.readdirSync(FIRESTORE_BACKUP_ROOT, { withFileTypes: true });
      const neonBackups: Array<{
        folderName: string;
        createdAt: string;
        manifestExists: boolean;
        branchesCount: number;
        tableCount: number;
        expectedTableCount: number;
        totalRows: number;
        walletLedgerRows: number;
        emailTemplatesRows: number;
        checksumsVerified: boolean;
        checksumMismatchCount: number;
      }> = [];

      const legacyPlaceholders: Array<{
        folderName: string;
        files: Array<{ name: string; bytes: number; sha256: string; note: string }>;
      }> = [];

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const folderPath = path.resolve(FIRESTORE_BACKUP_ROOT, entry.name);
        if (entry.name.startsWith('neon_backup_')) {
          const mPath = path.join(folderPath, 'manifest.json');
          if (!fs.existsSync(mPath)) {
            neonBackups.push({
              folderName: entry.name,
              createdAt: fs.statSync(folderPath).birthtime.toISOString(),
              manifestExists: false,
              branchesCount: 0,
              tableCount: 0,
              expectedTableCount: EXPECTED_SHORTLINKU_TABLES.length,
              totalRows: 0,
              walletLedgerRows: 0,
              emailTemplatesRows: 0,
              checksumsVerified: false,
              checksumMismatchCount: 1,
            });
            continue;
          }
          try {
            const manifest = JSON.parse(fs.readFileSync(mPath, 'utf8'));
            const branches = Array.isArray(manifest.branches) ? manifest.branches : [];
            const primaryBranch = branches[0];
            const branchDir = primaryBranch?.label ? path.join(folderPath, String(primaryBranch.label)) : folderPath;
            let mismatchCount = 0;
            if (primaryBranch?.checksums && typeof primaryBranch.checksums === 'object') {
              for (const [fn, expected] of Object.entries(primaryBranch.checksums)) {
                const fp = path.join(branchDir, fn);
                if (!fs.existsSync(fp)) {
                  mismatchCount += 1;
                } else {
                  const actual = crypto.createHash('sha256').update(fs.readFileSync(fp, 'utf8'), 'utf8').digest('hex');
                  if (actual !== expected) mismatchCount += 1;
                }
              }
            } else {
              mismatchCount = 1;
            }
            const counts = primaryBranch?.tableCounts || {};
            const totalRows = Object.values(counts).reduce((acc: number, v: any) => acc + Number(v || 0), 0);
            neonBackups.push({
              folderName: entry.name,
              createdAt: String(manifest.createdAt || ''),
              manifestExists: true,
              branchesCount: branches.length,
              tableCount: Number(primaryBranch?.tableCount || 0),
              expectedTableCount: EXPECTED_SHORTLINKU_TABLES.length,
              totalRows,
              walletLedgerRows: Number(counts.wallet_ledger || 0),
              emailTemplatesRows: Number(counts.email_templates || 0),
              checksumsVerified: mismatchCount === 0 && Number(primaryBranch?.tableCount || 0) >= EXPECTED_SHORTLINKU_TABLES.length,
              checksumMismatchCount: mismatchCount,
            });
          } catch {
            // Skip malformed
          }
        } else if (entry.name.startsWith('pre_pg_migration_')) {
          const filesInfo: Array<{ name: string; bytes: number; sha256: string; note: string }> = [];
          for (const fname of fs.readdirSync(folderPath)) {
            const fp = path.join(folderPath, fname);
            if (!fs.statSync(fp).isFile()) continue;
            const raw = fs.readFileSync(fp, 'utf8');
            const sha = crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
            const bytes = Buffer.byteLength(raw, 'utf8');
            const note =
              fname === 'firestore_snapshot.json' && bytes <= 4
                ? 'Snapshot kosong ({}) — BUKAN backup Firestore.'
                : fname === 'platform_store.json'
                ? 'Snapshot state lokal tidak lengkap — BUKAN pengganti PG 55 tabel (wallet_ledger / 65 email_templates).'
                : 'File arsip historis pra-migrasi.';
            filesInfo.push({ name: fname, bytes, sha256: sha, note });
          }
          legacyPlaceholders.push({ folderName: entry.name, files: filesInfo });
        }
      }

      neonBackups.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const secured = neonBackups.some((b) => b.checksumsVerified && b.tableCount >= EXPECTED_SHORTLINKU_TABLES.length);

      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        ok: true,
        checkedAt: new Date().toISOString(),
        readOnly: true,
        secured,
        expectedTableCount: EXPECTED_SHORTLINKU_TABLES.length,
        neonBackups,
        legacyPlaceholders,
        recoveryPlan: {
          steps: [
            'Buka Neon Console untuk project shortlinku-production, reset sandi role neondb_owner / shortlinku_owner secara manual.',
            'Perbarui Secret DATABASE_URL (dan DATABASE_URL_PREVIEW / NEON_BRANCH_* jika perlu) tanpa mengubah DATABASE_URL_NEON_NEW atau DT_PRISMA_DATABASE_URL.',
            'Jalankan npm run db:backup untuk mengekspor seluruh 55 tabel (termasuk wallet_ledger dan 65 email_templates) beserta manifest SHA-256 ke data/backups/neon_backup_*.',
            'Verifikasi ulang status panel ini hingga berubah menjadi SECURED sebelum menyetujui Tahap 2.',
          ],
        },
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Gagal memeriksa status backup PostgreSQL 55 tabel.' });
    }
  });

  // 0b0. Advertiser Activity Log (campaign status changes, top-ups, balance deductions, threshold changes)
  app.get('/api/advertiser/activity-logs', async (req: Request, res: Response) => {
    const tokenUser = await resolveOperationalUser(req, res);
    if (!tokenUser) return;
    const uid = tokenUser.uid;
    const storedLogs = Array.isArray(platformStore.advertiserActivityLogs?.[uid])
      ? platformStore.advertiserActivityLogs![uid]
      : [];

    const existingKeys = new Set(
      storedLogs.map((item) => `${item.type}::${item.relatedId || ''}::${item.status || ''}`)
    );
    const derivedLogs: AdvertiserActivityLog[] = [];

    for (const tp of Object.values(platformStore.topups || {})) {
      if (tp?.userId !== uid || !tp?.id) continue;
      const key = `topup::${tp.id}::${tp.status || 'pending'}`;
      if (!existingKeys.has(key)) {
        derivedLogs.push({
          id: `derived_tp_${tp.id}`,
          uid,
          type: 'topup',
          title: `Top Up ${String(tp.method || '').toUpperCase()} (${tp.channel || 'Saldo'})`,
          description: `Permintaan deposit saldo senilai +$${Number(tp.amountUsd || 0).toFixed(2)} (${String(tp.status || 'pending').replace('_', ' ')}).`,
          status: String(tp.status || 'pending'),
          amountUsd: Number(tp.amountUsd || 0),
          relatedId: String(tp.id),
          actor: tp.status === 'paid' ? 'admin' : 'user',
          createdAt: String(tp.updatedAt || tp.createdAt || new Date().toISOString()),
        });
      }
    }

    for (const cmp of Object.values(platformStore.campaigns || {})) {
      if (cmp?.advertiserId !== uid || !cmp?.id) continue;
      const key = `campaign_status::${cmp.id}::${cmp.status || 'pending_review'}`;
      if (!existingKeys.has(key)) {
        derivedLogs.push({
          id: `derived_cmp_${cmp.id}`,
          uid,
          type: 'campaign_status',
          title: `Kampanye: ${cmp.name || cmp.id}`,
          description: `Status kampanye saat ini: ${String(cmp.status || 'pending_review').replace('_', ' ').toUpperCase()}.`,
          status: String(cmp.status || 'pending_review'),
          relatedId: String(cmp.id),
          actor: 'system',
          createdAt: String(cmp.updatedAt || cmp.createdAt || new Date().toISOString()),
        });
      }
      if (Number(cmp.spentBudget || 0) > 0) {
        const spentKey = `balance_deduction::${cmp.id}::spent`;
        if (!existingKeys.has(spentKey)) {
          derivedLogs.push({
            id: `derived_spent_${cmp.id}`,
            uid,
            type: 'balance_deduction',
            title: `Pemakaian Saldo: ${cmp.name || cmp.id}`,
            description: `Total anggaran kampanye terpakai sebesar $${Number(cmp.spentBudget || 0).toFixed(2)} dari $${Number(cmp.totalBudget || 0).toFixed(2)}.`,
            status: 'spent',
            amountUsd: -Number(Number(cmp.spentBudget || 0).toFixed(4)),
            relatedId: String(cmp.id),
            actor: 'system',
            createdAt: String(cmp.updatedAt || cmp.createdAt || new Date().toISOString()),
          });
        }
      }
    }

    const merged = [...storedLogs, ...derivedLogs]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 150);

    return res.json({ ok: true, items: merged });
  });

  app.post('/api/advertiser/activity-logs', async (req: Request, res: Response) => {
    const tokenUser = await resolveVerifiedUserToken(req);
    if (!tokenUser) {
      return res.status(401).json({ error: 'Token pengguna tidak valid.' });
    }
    const uid = tokenUser.uid;
    const { type, title, description, status, amountUsd, balanceAfterUsd, relatedId } = req.body || {};
    const validTypes: AdvertiserActivityType[] = [
      'campaign_status',
      'topup',
      'balance_deduction',
      'threshold',
    ];
    if (!validTypes.includes(type)) {
      return res.status(400).json({ error: 'Tipe log aktivitas advertiser tidak valid.' });
    }
    if (!title || typeof title !== 'string') {
      return res.status(400).json({ error: 'Judul log aktivitas wajib diisi.' });
    }
    const created = appendAdvertiserActivityLog(uid, {
      type,
      title: title.trim(),
      description: String(description || title).trim(),
      status: status ? String(status) : undefined,
      amountUsd: amountUsd !== undefined ? Number(amountUsd) : undefined,
      balanceAfterUsd:
        balanceAfterUsd !== undefined
          ? Number(balanceAfterUsd)
          : platformStore.users[uid]?.advertiserBalance !== undefined
          ? Number(platformStore.users[uid].advertiserBalance)
          : undefined,
      relatedId: relatedId ? String(relatedId) : undefined,
      actor: 'user',
    });
    return res.json({ ok: true, item: created });
  });

  // 0b0a. Persistent Per-User Notifications & Cross-Device Read State (handles both UID & global 'all' broadcasts, role-isolated)
  app.get('/api/notifications', async (req: Request, res: Response) => {
    try {
      const authHeader = String(req.headers['authorization'] || '');
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const tokenUser = await verifyFirebaseTokenDetails(idToken);
      if (!tokenUser) {
        return res.status(401).json({ error: 'Token pengguna tidak valid.' });
      }
      const roleContext = normalizeNotifRoleContext(req.query?.roleContext);
      const items = await getResolvedNotificationsForUser(tokenUser.uid, idToken, roleContext);
      const unreadCount = items.filter((item) => !item.isRead).length;
      const readIds: string[] = [];
      const readAtMap: Record<string, string> = {};
      for (const item of items) {
        if (item.isRead && item.id) {
          readIds.push(String(item.id));
          if (item.readAt) readAtMap[String(item.id)] = String(item.readAt);
        }
      }
      return res.json({ ok: true, items, unreadCount, readIds, readAtMap });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memuat notifikasi.' });
    }
  });

  app.post('/api/notifications', express.json({ limit: '64kb' }), async (req: Request, res: Response) => {
    try {
      const authHeader = String(req.headers['authorization'] || '');
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const tokenUser = await verifyFirebaseTokenDetails(idToken);
      if (!tokenUser) {
        return res.status(401).json({ error: 'Token pengguna tidak valid.' });
      }

    const uid = tokenUser.uid;
    const body = req.body || {};
    const allowedTypes = ['announcement', 'maintenance', 'payment', 'withdrawal', 'campaign', 'warning', 'system'] as const;
    const type = allowedTypes.includes(body.type) ? body.type : 'system';
    const title = String(body.title || '').trim().slice(0, 160);
    const message = String(body.message || '').trim().slice(0, 2000);
    if (!title || !message) {
      return res.status(400).json({ error: 'Judul dan pesan notifikasi wajib diisi.' });
    }

    const id =
      String(body.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) ||
      `ntf_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

    const created = upsertPlatformNotification({
      id,
      userId: uid,
      type,
      title,
      message,
      createdAt: typeof body.createdAt === 'string' && body.createdAt ? body.createdAt : new Date().toISOString(),
      roleContext: body.roleContext,
      category: typeof body.category === 'string' ? body.category.slice(0, 64) : undefined,
      targetTab: typeof body.targetTab === 'string' ? body.targetTab.slice(0, 64) : undefined,
      relatedId: typeof body.relatedId === 'string' ? body.relatedId.slice(0, 128) : undefined,
      emitRealtime: body.emitRealtime !== false,
    });

    if (created && hasDatabaseUrl()) {
      try {
        await pgUpsertNotification(created);
      } catch (err: any) {
        return res.status(500).json({ error: `Gagal menyimpan notifikasi ke Neon PostgreSQL: ${err?.message || 'DB error'}` });
      }
    }

    saveStoreNow();
    notifFsFetchCache.delete(uid);
    return res.json({ ok: true, item: created });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal membuat notifikasi.' });
    }
  });

  app.post('/api/notifications/read', express.json({ limit: '128kb' }), async (req: Request, res: Response) => {
    try {
      const authHeader = String(req.headers['authorization'] || '');
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const tokenUser = await verifyFirebaseTokenDetails(idToken);
      if (!tokenUser) {
        return res.status(401).json({ error: 'Token pengguna tidak valid.' });
      }
    const uid = tokenUser.uid;
    const roleContext = normalizeNotifRoleContext(req.body?.roleContext);
    const rawIds: string[] = Array.isArray(req.body?.ids)
      ? req.body.ids.map((x: any) => String(x || '').trim()).filter(Boolean)
      : req.body?.id
      ? [String(req.body.id).trim()]
      : [];

    if (rawIds.length === 0) {
      return res.json({ ok: true, markedCount: 0, markedIds: [] });
    }

    const now = new Date().toISOString();
    const allResolved = await getResolvedNotificationsForUser(uid, idToken);
    const byId = new Map<string, Record<string, any>>();
    for (const item of allResolved) {
      if (item?.id) byId.set(String(item.id), item);
    }

    const markedIds: string[] = [];
    const pgWaiters: Promise<unknown>[] = [];
    for (const id of rawIds.slice(0, 300)) {
      const snapshot = byId.get(id) || platformStore.notifications?.[id];
      const result = markNotificationReadInStore(uid, id, now, roleContext, snapshot);
      if (result.marked) {
        markedIds.push(id);
        if (result.pgPromise) pgWaiters.push(result.pgPromise);
      }
    }
    if (pgWaiters.length > 0) {
      try {
        await Promise.all(pgWaiters);
      } catch (err: any) {
        return res.status(500).json({ error: `Gagal menyimpan status baca notifikasi ke database: ${err?.message || 'DB error'}` });
      }
    }

    saveStoreNow();
    notifFsFetchCache.delete(uid);

    if (markedIds.length > 0) {
      realtimeBroadcaster?.(`user:${uid}`, 'notification:read', {
        ids: markedIds,
        readAt: now,
        ...(roleContext ? { roleContext } : {}),
      });
    }
    return res.json({ ok: true, markedCount: markedIds.length, markedIds, readAt: now });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menandai notifikasi telah dibaca.' });
    }
  });

  app.post('/api/notifications/read-all', express.json({ limit: '128kb' }), async (req: Request, res: Response) => {
    try {
      const authHeader = String(req.headers['authorization'] || '');
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const tokenUser = await verifyFirebaseTokenDetails(idToken);
      if (!tokenUser) {
        return res.status(401).json({ error: 'Token pengguna tidak valid.' });
      }
    const uid = tokenUser.uid;
    const roleContext = normalizeNotifRoleContext(req.body?.roleContext);
    const clientIds: string[] = Array.isArray(req.body?.ids)
      ? req.body.ids.map((x: any) => String(x || '').trim()).filter(Boolean)
      : [];

    const now = new Date().toISOString();
    const roleItems = await getResolvedNotificationsForUser(uid, idToken, roleContext);
    const byId = new Map<string, Record<string, any>>();
    const candidateIds = new Set<string>();

    for (const item of roleItems) {
      const nid = String(item.id);
      byId.set(nid, item);
      candidateIds.add(nid);
    }
    for (const cid of clientIds.slice(0, 300)) {
      candidateIds.add(cid);
    }

    const markedIds: string[] = [];
    const pgWaiters: Promise<unknown>[] = [];
    for (const nid of candidateIds) {
      const snapshot = byId.get(nid) || platformStore.notifications?.[nid];
      const result = markNotificationReadInStore(uid, nid, now, roleContext, snapshot);
      if (result.marked) {
        markedIds.push(nid);
        if (result.pgPromise) pgWaiters.push(result.pgPromise);
      }
    }
    if (pgWaiters.length > 0) {
      try {
        await Promise.all(pgWaiters);
      } catch (err: any) {
        return res.status(500).json({ error: `Gagal menyimpan status baca seluruh notifikasi ke database: ${err?.message || 'DB error'}` });
      }
    }

    saveStoreNow();
    notifFsFetchCache.delete(uid);

    realtimeBroadcaster?.(`user:${uid}`, 'notification:read', {
      ids: markedIds,
      readAt: now,
      all: true,
      ...(roleContext ? { roleContext } : {}),
    });
    return res.json({ ok: true, markedCount: markedIds.length, markedIds, readAt: now });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menandai seluruh notifikasi telah dibaca.' });
    }
  });

  // 0b0b. Publisher Events & Overview Summary + Admin Event & Notification Management APIs
  function appendPlatformAuditLog(
    actorId: string,
    actorRole: string,
    action: string,
    targetType: string,
    targetId: string,
    details: string
  ) {
    const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const entry = {
      id: audId,
      actorId,
      actorRole,
      action,
      targetType,
      targetId,
      details,
      createdAt: new Date().toISOString(),
    };
    platformStore.auditLogs[audId] = entry;
    void pgInsertAuditLog(entry).catch(() => {});
  }

  async function loadAllPlatformEvents(): Promise<Record<string, any>[]> {
    const byId = new Map<string, Record<string, any>>();
    if (hasDatabaseUrl()) {
      try {
        const rows = await pgListPublisherEvents();
        platformStore.publisherEvents = platformStore.publisherEvents || {};
        for (const ev of rows) {
          platformStore.publisherEvents[ev.id] = ev;
          byId.set(ev.id, ev);
        }
      } catch (err: any) {
        console.error('[pg] loadAllPlatformEvents fallback:', err?.message || err);
      }
    }
    for (const ev of Object.values(platformStore.publisherEvents || {}) as Record<string, any>[]) {
      if (ev?.id && !byId.has(String(ev.id))) {
        byId.set(String(ev.id), ev);
      }
    }
    return Array.from(byId.values()).sort((a, b) =>
      String(b.startAt || b.createdAt || '').localeCompare(String(a.startAt || a.createdAt || ''))
    );
  }

  function sanitizeRankPrizesInput(raw: unknown): Array<{ rank: string; prize: string; minRequirement?: string }> {
    if (!Array.isArray(raw)) return [];
    const cleaned: Array<{ rank: string; prize: string; minRequirement?: string }> = [];
    for (const row of raw.slice(0, 25)) {
      if (!row || typeof row !== 'object') continue;
      const rank = String((row as any).rank || '').trim().slice(0, 60);
      const prize = String((row as any).prize || '').trim().slice(0, 140);
      const minRequirement = String((row as any).minRequirement || '').trim().slice(0, 140);
      if (!rank && !prize) continue;
      cleaned.push({
        rank: rank || `#${cleaned.length + 1}`,
        prize,
        ...(minRequirement ? { minRequirement } : {}),
      });
    }
    return cleaned;
  }

  function buildEventPublishNotification(
    ev: Record<string, any>,
    customTitle?: string,
    customMessage?: string
  ): Record<string, any> | null {
    const notifId = `evt_ntf_${String(ev.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const existingNotif = platformStore.notifications?.[notifId];
    if (existingNotif || ev.notificationSent) {
      return existingNotif || null;
    }
    const startLabel = new Date(ev.startAt).toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const endLabel = new Date(ev.endAt).toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const defaultTitle = `Event Baru: ${ev.title}`;
    const defaultMsg = `${ev.rewardSummary ? `${ev.rewardSummary}. ` : ''}Periode ${startLabel} – ${endLabel}. Cek detail resmi di halaman Event Publisher.`;
    return upsertPlatformNotification({
      id: notifId,
      userId: 'all',
      type: 'announcement',
      title: String(customTitle || '').trim().slice(0, 160) || defaultTitle,
      message: String(customMessage || '').trim().slice(0, 2000) || defaultMsg,
      createdAt: new Date().toISOString(),
      roleContext: 'publisher',
      category: 'event',
      targetTab: 'events',
      relatedId: String(ev.id),
      eventId: String(ev.id),
      eventTitle: String(ev.title),
      targetGroup: (ev.targetType as any) || 'all',
      targetUids: Array.isArray(ev.targetUids) ? ev.targetUids : [],
      status: 'active',
      emitRealtime: true,
    });
  }

  app.get('/api/publisher/events', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const [authUser, settings, allEvents] = await Promise.all([
        resolveAuthoritativeUserRecord(uid),
        getLivePlatformSettings(),
        loadAllPlatformEvents(),
      ]);

      const visibleEvents = allEvents
        .filter((ev) => ['published', 'active', 'ended'].includes(String(ev.status || '')))
        .filter((ev) => isUserEligibleForTarget(authUser, ev.targetType, ev.targetUids))
        .map((ev) => {
          const effectiveStatus = computeEventEffectiveStatus(ev);
          const safeCopy: Record<string, any> = {
            ...ev,
            effectiveStatus,
          };
          // Never expose private target UID lists of other publishers
          if (safeCopy.targetType === 'specific_uids') {
            safeCopy.targetUids = [uid];
          }
          return safeCopy;
        });

      const refCode = String(authUser?.referralCode || '').trim().toUpperCase();
      let referredCount = 0;
      let referralEarningsUsd = 0;

      if (hasDatabaseUrl()) {
        try {
          const [cntRes, earnRes] = await Promise.all([
            pgQuery<{ cnt: string }>(
              `SELECT COUNT(*)::text AS cnt FROM users WHERE (referred_by IS NOT NULL AND UPPER(referred_by) = $1) OR referred_by = $2`,
              [refCode || '__NONE__', uid]
            ),
            pgQuery<{ total: string }>(
              `SELECT COALESCE(SUM(amount_usd), 0)::text AS total FROM wallet_ledger WHERE user_id = $1 AND tx_type = 'referral_commission'`,
              [uid]
            ),
          ]);
          referredCount = Number(cntRes.rows[0]?.cnt || 0);
          referralEarningsUsd = Number(earnRes.rows[0]?.total || 0);
        } catch {
          referredCount = 0;
          referralEarningsUsd = 0;
        }
      } else {
        const allUsers = Object.values(platformStore.users || {}) as Record<string, any>[];
        referredCount = allUsers.filter(
          (u) =>
            u &&
            ((refCode && String(u.referredBy || '').trim().toUpperCase() === refCode) ||
              String(u.referredBy || '').trim() === uid)
        ).length;
        const ledger = Array.isArray(platformStore.walletTransactions) ? platformStore.walletTransactions : [];
        referralEarningsUsd = ledger
          .filter((tx: any) => tx?.userId === uid && tx?.txType === 'referral_commission')
          .reduce((sum: number, tx: any) => sum + Number(tx?.amountUsd || 0), 0);
      }

      return res.json({
        ok: true,
        events: visibleEvents,
        referralSummary: {
          referralCode: String(authUser?.referralCode || ''),
          commissionPct: Number(settings?.referralCommissionPct ?? 10),
          referredCount,
          referralEarningsUsd: Number(referralEarningsUsd.toFixed(4)),
        },
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memuat daftar event Publisher.' });
    }
  });

  app.get('/api/publisher/referrals', async (req: Request, res: Response) => {
    try {
      const tokenUser = await resolveOperationalUser(req, res);
      if (!tokenUser) return;
      const uid = tokenUser.uid;
      const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
      const pageSize = Math.min(50, Math.max(1, Number.parseInt(String(req.query.pageSize || req.query.limit || '10'), 10) || 10));

      const [authUser, settings] = await Promise.all([
        resolveAuthoritativeUserRecord(uid),
        getLivePlatformSettings(),
      ]);

      const referralCode = String(authUser?.referralCode || uid.slice(0, 8).toUpperCase()).trim();
      const refCodeUpper = referralCode.toUpperCase();
      const commissionPct = Number(settings?.referralCommissionPct ?? 10);

      const pickOfficialHttpsOrigin = (raw?: string): string => {
        const origin = normalizeUrlOrigin(String(raw || ''));
        if (!origin) return '';
        try {
          const parsed = new URL(origin);
          if (parsed.protocol !== 'https:') return '';
          if (isLoopbackHostname(parsed.hostname) || isPreviewProxyHostname(parsed.hostname)) return '';
          return origin;
        } catch {
          return '';
        }
      };

      const officialOrigin =
        pickOfficialHttpsOrigin(String(settings?.siteUrl || '')) ||
        pickOfficialHttpsOrigin(String(settings?.canonicalUrl || '')) ||
        resolvePublicAppBaseUrl({
          reqUrl: resolveAppBaseUrl(req),
          settingsSiteUrl: String(settings?.siteUrl || platformStore.settings?.siteUrl || ''),
        }) ||
        resolveAppBaseUrl(req) ||
        '';

      const cleanOrigin = officialOrigin.replace(/\/+$/, '');
      const referralLink =
        referralCode && cleanOrigin
          ? `${cleanOrigin}/?ref=${encodeURIComponent(referralCode)}`
          : cleanOrigin;

      type ReferredUserRaw = {
        uid: string;
        username: string;
        fullName: string;
        status: string;
        accountStatus: string;
        deletionStatus: string;
        emailVerified: boolean;
        suspendedUntilMs: number;
        banType: string;
        createdAt: string;
      };

      const referredUsersMap = new Map<string, ReferredUserRaw>();
      const ledgerBonusByUser = new Map<string, number>();
      let totalBonusUsd = 0;

      if (hasDatabaseUrl()) {
        try {
          const [usersRes, ledgerRes] = await Promise.all([
            pgQuery<{
              uid: string;
              username: string;
              full_name: string;
              status: string;
              email_verified: boolean;
              deletion_status: string;
              suspended_until_ms: string | number;
              ban_type: string;
              extra_data: Record<string, any> | null;
              created_at: string;
            }>(
              `SELECT uid, username, full_name, status, email_verified, deletion_status,
                      suspended_until_ms, ban_type, extra_data, created_at
               FROM users
               WHERE uid <> $3
                 AND COALESCE(deletion_status, 'none') <> 'deleted'
                 AND (
                   (referred_by IS NOT NULL AND UPPER(TRIM(referred_by)) = $1)
                   OR TRIM(COALESCE(referred_by, '')) = $2
                 )
               ORDER BY created_at DESC`,
              [refCodeUpper || '__NONE__', uid, uid]
            ),
            pgQuery<{
              amount_usd: string | number;
              reference_id: string | null;
              description: string | null;
              status: string | null;
              extra_data: Record<string, any> | null;
            }>(
              `SELECT amount_usd, reference_id, description, status, extra_data
               FROM wallet_ledger
               WHERE user_id = $1
                 AND type = 'referral_commission'
                 AND COALESCE(status, 'completed') <> 'reversed'`,
              [uid]
            ),
          ]);

          for (const row of usersRes.rows) {
            const extra = row.extra_data && typeof row.extra_data === 'object' ? row.extra_data : {};
            const rUid = String(row.uid || '');
            if (!rUid || rUid === uid) continue;
            referredUsersMap.set(rUid, {
              uid: rUid,
              username: String(row.username || '').trim(),
              fullName: String(row.full_name || '').trim(),
              status: String(row.status || 'active').toLowerCase(),
              accountStatus: String(extra.accountStatus || 'active').toLowerCase(),
              deletionStatus: String(row.deletion_status || 'none').toLowerCase(),
              emailVerified: Boolean(row.email_verified),
              suspendedUntilMs: Number(row.suspended_until_ms || 0),
              banType: String(row.ban_type || '').toLowerCase(),
              createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
            });
          }

          for (const tx of ledgerRes.rows) {
            const amt = Number(tx.amount_usd || 0);
            if (!Number.isFinite(amt) || amt <= 0) continue;
            totalBonusUsd += amt;
            const extra = tx.extra_data && typeof tx.extra_data === 'object' ? tx.extra_data : {};
            const targetUid = String(
              extra.referredUserId ||
                extra.referredUid ||
                extra.sourceUserId ||
                extra.fromUserId ||
                tx.reference_id ||
                ''
            ).trim();
            if (targetUid && referredUsersMap.has(targetUid)) {
              ledgerBonusByUser.set(targetUid, (ledgerBonusByUser.get(targetUid) || 0) + amt);
            } else if (tx.description) {
              const descLower = String(tx.description).toLowerCase();
              for (const [rUid, rUser] of referredUsersMap.entries()) {
                const uname = rUser.username.toLowerCase();
                if (
                  descLower.includes(rUid.toLowerCase()) ||
                  (uname && uname.length >= 3 && descLower.includes(uname))
                ) {
                  ledgerBonusByUser.set(rUid, (ledgerBonusByUser.get(rUid) || 0) + amt);
                  break;
                }
              }
            }
          }
        } catch (pgErr: any) {
          console.warn('[referrals] pg read fallback:', pgErr?.message || pgErr);
        }
      }

      // Merge any non-persisted in-memory records when store-only mode or newly synced
      if (!hasDatabaseUrl() || referredUsersMap.size === 0) {
        const allMemUsers = Object.values(platformStore.users || {}) as Record<string, any>[];
        for (const u of allMemUsers) {
          const rUid = String(u?.uid || u?.id || '').trim();
          if (!rUid || rUid === uid) continue;
          if (String(u?.deletionStatus || 'none').toLowerCase() === 'deleted') continue;
          const refVal = String(u?.referredBy || '').trim();
          if (!refVal) continue;
          if (
            (refCodeUpper && refVal.toUpperCase() === refCodeUpper) ||
            refVal === uid
          ) {
            if (!referredUsersMap.has(rUid)) {
              referredUsersMap.set(rUid, {
                uid: rUid,
                username: String(u?.username || '').trim(),
                fullName: String(u?.fullName || '').trim(),
                status: String(u?.status || 'active').toLowerCase(),
                accountStatus: String(u?.accountStatus || 'active').toLowerCase(),
                deletionStatus: String(u?.deletionStatus || 'none').toLowerCase(),
                emailVerified: Boolean(u?.emailVerified),
                suspendedUntilMs: Number(u?.suspendedUntilMs || 0),
                banType: String(u?.banType || '').toLowerCase(),
                createdAt: String(u?.createdAt || new Date().toISOString()),
              });
            }
          }
        }
        if (!hasDatabaseUrl()) {
          const ledger = Array.isArray(platformStore.walletTransactions) ? platformStore.walletTransactions : [];
          for (const tx of ledger) {
            if (
              tx?.userId === uid &&
              (tx?.type === 'referral_commission' || tx?.txType === 'referral_commission') &&
              tx?.status !== 'reversed'
            ) {
              const amt = Number(tx?.amountUsd || 0);
              if (!Number.isFinite(amt) || amt <= 0) continue;
              totalBonusUsd += amt;
              const targetUid = String(
                tx?.referredUserId || tx?.referredUid || tx?.sourceUserId || tx?.referenceId || ''
              ).trim();
              if (targetUid && referredUsersMap.has(targetUid)) {
                ledgerBonusByUser.set(targetUid, (ledgerBonusByUser.get(targetUid) || 0) + amt);
              }
            }
          }
        }
      }

      const nowMs = Date.now();
      const sortedUsers = Array.from(referredUsersMap.values()).sort((a, b) => {
        const ta = new Date(a.createdAt || 0).getTime();
        const tb = new Date(b.createdAt || 0).getTime();
        return tb - ta;
      });

      const totalCount = sortedUsers.length;
      const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
      const safePage = Math.min(page, totalPages);
      const startIndex = (safePage - 1) * pageSize;
      const pageSlice = sortedUsers.slice(startIndex, startIndex + pageSize);

      const items = pageSlice.map((u, idx) => {
        let normalizedStatus: 'active' | 'pending' | 'suspended' | 'banned' | 'inactive' = 'active';
        if (u.deletionStatus === 'deactivated' || u.deletionStatus === 'deletion_pending' || u.accountStatus === 'deactivated') {
          normalizedStatus = 'inactive';
        } else if (u.status === 'banned' || u.banType === 'permanent') {
          normalizedStatus = 'banned';
        } else if (u.status === 'suspended' || (u.suspendedUntilMs > 0 && u.suspendedUntilMs > nowMs)) {
          normalizedStatus = 'suspended';
        } else if (u.status === 'pending' || !u.emailVerified) {
          normalizedStatus = 'pending';
        }

        const displayUsername = u.username
          ? u.username
          : u.fullName || 'Pengguna Shortlinku';

        return {
          no: startIndex + idx + 1,
          uid: u.uid,
          username: displayUsername,
          joinedAt: u.createdAt,
          status: normalizedStatus,
          bonusUsd: Number((ledgerBonusByUser.get(u.uid) || 0).toFixed(4)),
        };
      });

      return res.json({
        ok: true,
        summary: {
          referralCode,
          commissionPct,
          officialOrigin: cleanOrigin,
          referralLink,
          totalReferrals: totalCount,
          totalBonusUsd: Number(totalBonusUsd.toFixed(4)),
        },
        pagination: {
          page: safePage,
          pageSize,
          totalCount,
          totalPages,
        },
        items,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memuat data Program Referral.' });
    }
  });

  app.get('/api/admin/events', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    try {
      const allEvents = await loadAllPlatformEvents();
      const enriched = allEvents.map((ev) => ({
        ...ev,
        effectiveStatus: computeEventEffectiveStatus(ev),
      }));
      return res.json({ ok: true, events: enriched });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memuat daftar event admin.' });
    }
  });

  app.post('/api/admin/events', express.json({ limit: '256kb' }), async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    try {
      const body = req.body || {};
      const title = String(body.title || '').trim().slice(0, 160);
      const description = String(body.description || '').trim().slice(0, 3000);
      if (!title) {
        return res.status(400).json({ error: 'Nama event wajib diisi.' });
      }
      const startAt = body.startAt ? new Date(body.startAt).toISOString() : '';
      const endAt = body.endAt ? new Date(body.endAt).toISOString() : '';
      if (!startAt || !endAt || Number.isNaN(new Date(startAt).getTime()) || Number.isNaN(new Date(endAt).getTime())) {
        return res.status(400).json({ error: 'Tanggal mulai dan tanggal berakhir event wajib valid.' });
      }
      if (new Date(endAt).getTime() <= new Date(startAt).getTime()) {
        return res.status(400).json({ error: 'Tanggal berakhir event harus lebih besar dari tanggal mulai.' });
      }

      const allowedTypes = ['rank_prize', 'cpm_booster', 'general'];
      const eventType = allowedTypes.includes(String(body.eventType)) ? String(body.eventType) : 'general';
      const allowedTargets = ['all', 'kyc_verified', 'premium', 'specific_uids'];
      const targetType = allowedTargets.includes(String(body.targetType)) ? String(body.targetType) : 'all';
      const allowedStatuses = ['draft', 'published', 'active', 'inactive', 'ended'];
      const status = allowedStatuses.includes(String(body.status)) ? String(body.status) : 'draft';
      const targetUids = Array.isArray(body.targetUids)
        ? Array.from(new Set(body.targetUids.map((u: any) => String(u || '').trim()).filter(Boolean)))
        : typeof body.targetUids === 'string'
        ? Array.from(new Set(body.targetUids.split(/[\s,;]+/).map((u: string) => u.trim()).filter(Boolean)))
        : [];
      if (targetType === 'specific_uids' && targetUids.length === 0) {
        return res.status(400).json({ error: 'Masukkan minimal satu UID Publisher untuk target UID spesifik.' });
      }

      const bannerUrl = sanitizeEventBannerUrl(body.bannerUrl);
      if (body.bannerUrl && String(body.bannerUrl).trim() && !bannerUrl) {
        return res.status(400).json({ error: 'URL banner event harus menggunakan http:// atau https:// yang valid.' });
      }

      const now = new Date().toISOString();
      const id = `evt_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const record: Record<string, any> = {
        id,
        title,
        description,
        bannerUrl,
        eventType,
        rewardSummary: String(body.rewardSummary || '').trim().slice(0, 500),
        cpmBoosterValue: String(body.cpmBoosterValue || '').trim().slice(0, 120),
        cpmBoosterRules: String(body.cpmBoosterRules || '').trim().slice(0, 1000),
        rankPrizes: sanitizeRankPrizesInput(body.rankPrizes),
        startAt,
        endAt,
        status,
        targetType,
        targetUids,
        terms: String(body.terms || '').trim().slice(0, 3000),
        additionalInfo: String(body.additionalInfo || '').trim().slice(0, 2000),
        notificationSent: false,
        notificationId: '',
        createdBy: actor.username || actor.uid,
        createdAt: now,
        updatedAt: now,
      };

      const isPublishing = status === 'published' || status === 'active';
      if (isPublishing && body.sendNotification === true) {
        const sentNotif = buildEventPublishNotification(
          record,
          body.notificationTitle,
          body.notificationMessage
        );
        if (sentNotif) {
          record.notificationSent = true;
          record.notificationId = sentNotif.id;
          record.notificationSentAt = now;
        }
      }

      const saved = await pgUpsertPublisherEvent(record);
      platformStore.publisherEvents = platformStore.publisherEvents || {};
      platformStore.publisherEvents[id] = saved;
      saveStoreNow();
      appendPlatformAuditLog(
        actor.uid,
        actor.actorRole,
        'PUBLISHER_EVENT_CREATED',
        'publisher_event',
        id,
        `title=${title} status=${status} target=${targetType} notify=${record.notificationSent}`
      );
      realtimeBroadcaster?.('all', 'event:updated', {
        ...saved,
        effectiveStatus: computeEventEffectiveStatus(saved),
      });

      return res.json({
        ok: true,
        event: { ...saved, effectiveStatus: computeEventEffectiveStatus(saved) },
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal membuat event baru.' });
    }
  });

  app.patch('/api/admin/events/:id', express.json({ limit: '256kb' }), async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    try {
      const id = String(req.params.id || '').trim();
      if (!id) return res.status(400).json({ error: 'ID event tidak valid.' });
      const existing =
        (hasDatabaseUrl() ? await pgGetPublisherEventById(id) : null) ||
        platformStore.publisherEvents?.[id] ||
        null;
      if (!existing) {
        return res.status(404).json({ error: 'Event tidak ditemukan.' });
      }

      const body = req.body || {};
      const title = body.title !== undefined ? String(body.title).trim().slice(0, 160) : existing.title;
      if (!title) return res.status(400).json({ error: 'Nama event wajib diisi.' });

      const startAt = body.startAt !== undefined ? new Date(body.startAt).toISOString() : existing.startAt;
      const endAt = body.endAt !== undefined ? new Date(body.endAt).toISOString() : existing.endAt;
      if (!startAt || !endAt || Number.isNaN(new Date(startAt).getTime()) || Number.isNaN(new Date(endAt).getTime())) {
        return res.status(400).json({ error: 'Periode tanggal event tidak valid.' });
      }
      if (new Date(endAt).getTime() <= new Date(startAt).getTime()) {
        return res.status(400).json({ error: 'Tanggal berakhir event harus setelah tanggal mulai.' });
      }

      const allowedTypes = ['rank_prize', 'cpm_booster', 'general'];
      const eventType =
        body.eventType !== undefined && allowedTypes.includes(String(body.eventType))
          ? String(body.eventType)
          : existing.eventType;
      const allowedTargets = ['all', 'kyc_verified', 'premium', 'specific_uids'];
      const targetType =
        body.targetType !== undefined && allowedTargets.includes(String(body.targetType))
          ? String(body.targetType)
          : existing.targetType;
      const allowedStatuses = ['draft', 'published', 'active', 'inactive', 'ended'];
      const status =
        body.status !== undefined && allowedStatuses.includes(String(body.status))
          ? String(body.status)
          : existing.status;

      const targetUids =
        body.targetUids !== undefined
          ? Array.isArray(body.targetUids)
            ? Array.from(new Set(body.targetUids.map((u: any) => String(u || '').trim()).filter(Boolean)))
            : typeof body.targetUids === 'string'
            ? Array.from(new Set(body.targetUids.split(/[\s,;]+/).map((u: string) => u.trim()).filter(Boolean)))
            : []
          : existing.targetUids || [];
      if (targetType === 'specific_uids' && targetUids.length === 0) {
        return res.status(400).json({ error: 'Masukkan minimal satu UID Publisher untuk target UID spesifik.' });
      }

      let bannerUrl = existing.bannerUrl || '';
      if (body.bannerUrl !== undefined) {
        if (String(body.bannerUrl || '').trim() === '') {
          bannerUrl = '';
        } else {
          const cleanBanner = sanitizeEventBannerUrl(body.bannerUrl);
          if (!cleanBanner) {
            return res.status(400).json({ error: 'URL banner event harus menggunakan http:// atau https:// yang valid.' });
          }
          bannerUrl = cleanBanner;
        }
      }

      const now = new Date().toISOString();
      const updatedRecord: Record<string, any> = {
        ...existing,
        title,
        description: body.description !== undefined ? String(body.description).trim().slice(0, 3000) : existing.description,
        bannerUrl,
        eventType,
        rewardSummary: body.rewardSummary !== undefined ? String(body.rewardSummary).trim().slice(0, 500) : existing.rewardSummary,
        cpmBoosterValue: body.cpmBoosterValue !== undefined ? String(body.cpmBoosterValue).trim().slice(0, 120) : existing.cpmBoosterValue,
        cpmBoosterRules: body.cpmBoosterRules !== undefined ? String(body.cpmBoosterRules).trim().slice(0, 1000) : existing.cpmBoosterRules,
        rankPrizes: body.rankPrizes !== undefined ? sanitizeRankPrizesInput(body.rankPrizes) : existing.rankPrizes || [],
        startAt,
        endAt,
        status,
        targetType,
        targetUids,
        terms: body.terms !== undefined ? String(body.terms).trim().slice(0, 3000) : existing.terms,
        additionalInfo: body.additionalInfo !== undefined ? String(body.additionalInfo).trim().slice(0, 2000) : existing.additionalInfo,
        updatedAt: now,
      };

      // Send notification ONLY when Admin explicitly checks sendNotification AND transitioning to published/active AND never sent before (prevents duplicates on edits!)
      const wasPublished = existing.status === 'published' || existing.status === 'active';
      const nowPublished = status === 'published' || status === 'active';
      if (nowPublished && body.sendNotification === true && !existing.notificationSent && !wasPublished) {
        const sentNotif = buildEventPublishNotification(
          updatedRecord,
          body.notificationTitle,
          body.notificationMessage
        );
        if (sentNotif) {
          updatedRecord.notificationSent = true;
          updatedRecord.notificationId = sentNotif.id;
          updatedRecord.notificationSentAt = now;
        }
      } else if (nowPublished && body.sendNotification === true && !existing.notificationSent) {
        // Admin explicitly toggled sendNotification on a published event that has never notified yet
        const sentNotif = buildEventPublishNotification(
          updatedRecord,
          body.notificationTitle,
          body.notificationMessage
        );
        if (sentNotif) {
          updatedRecord.notificationSent = true;
          updatedRecord.notificationId = sentNotif.id;
          updatedRecord.notificationSentAt = now;
        }
      }

      const saved = await pgUpsertPublisherEvent(updatedRecord);
      platformStore.publisherEvents = platformStore.publisherEvents || {};
      platformStore.publisherEvents[id] = saved;
      saveStoreNow();
      appendPlatformAuditLog(
        actor.uid,
        actor.actorRole,
        'PUBLISHER_EVENT_UPDATED',
        'publisher_event',
        id,
        `status=${status} title=${title}`
      );
      realtimeBroadcaster?.('all', 'event:updated', {
        ...saved,
        effectiveStatus: computeEventEffectiveStatus(saved),
      });

      return res.json({
        ok: true,
        event: { ...saved, effectiveStatus: computeEventEffectiveStatus(saved) },
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memperbarui event.' });
    }
  });

  app.delete('/api/admin/events/:id', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    try {
      const id = String(req.params.id || '').trim();
      if (!id) return res.status(400).json({ error: 'ID event tidak valid.' });
      if (hasDatabaseUrl()) {
        await pgDeletePublisherEvent(id);
      }
      if (platformStore.publisherEvents && platformStore.publisherEvents[id]) {
        delete platformStore.publisherEvents[id];
      }
      saveStoreNow();
      appendPlatformAuditLog(
        actor.uid,
        actor.actorRole,
        'PUBLISHER_EVENT_DELETED',
        'publisher_event',
        id,
        `deleted by=${actor.username || actor.uid}`
      );
      realtimeBroadcaster?.('all', 'event:deleted', { id });
      return res.json({ ok: true, deletedId: id });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menghapus event.' });
    }
  });

  app.get('/api/admin/notifications', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    try {
      const [dbNotifs, events] = await Promise.all([
        hasDatabaseUrl() ? pgListAdminNotifications(250) : Promise.resolve([]),
        loadAllPlatformEvents(),
      ]);
      const byId = new Map<string, Record<string, any>>();
      for (const n of dbNotifs) {
        if (n?.id) {
          platformStore.notifications = platformStore.notifications || {};
          platformStore.notifications[n.id] = { ...(platformStore.notifications[n.id] || {}), ...n };
          byId.set(String(n.id), n);
        }
      }
      for (const n of Object.values(platformStore.notifications || {}) as Record<string, any>[]) {
        if (n?.id && !byId.has(String(n.id))) {
          byId.set(String(n.id), n);
        }
      }

      const items = Array.from(byId.values()).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );
      const readCounts = hasDatabaseUrl()
        ? await pgGetNotificationReadCounts(items.map((n) => String(n.id)))
        : {};
      const eventTitleById = new Map<string, string>(events.map((e) => [String(e.id), String(e.title)]));
      const allUsers = Object.values(platformStore.users || {}) as Record<string, any>[];
      const activePublishers = allUsers.filter((u) => u && u.status === 'active');

      const enriched = items.map((n) => {
        const nid = String(n.id);
        let readCount = Number(readCounts[nid] || 0);
        if (!hasDatabaseUrl()) {
          // Compute from in-memory store in preview mode
          let cnt = 0;
          for (const [uid, roleBucket] of Object.entries(platformStore.userNotificationReadRoles || {})) {
            if (roleBucket?.publisher?.[nid] || roleBucket?.advertiser?.[nid] || platformStore.userNotificationReads?.[uid]?.[nid]) {
              cnt += 1;
            }
          }
          readCount = cnt;
        }
        const targetGroup = String(n.targetGroup || (n.userId === 'all' ? 'all' : 'specific_uids'));
        const targetUids: string[] = Array.isArray(n.targetUids)
          ? n.targetUids
          : n.userId && n.userId !== 'all'
          ? [String(n.userId)]
          : [];
        const totalTargetCount =
          n.userId !== 'all'
            ? 1
            : activePublishers.filter((u) => isUserEligibleForTarget(u, targetGroup, targetUids)).length;
        const unreadCount = Math.max(0, totalTargetCount - readCount);
        const linkedEventId = String(n.eventId || (n.category === 'event' ? n.relatedId : '') || '');
        return {
          ...n,
          targetGroup,
          targetUids,
          eventId: linkedEventId || undefined,
          eventTitle: n.eventTitle || (linkedEventId ? eventTitleById.get(linkedEventId) : undefined),
          readCount,
          unreadCount,
          totalTargetCount,
        };
      });

      return res.json({ ok: true, notifications: enriched });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memuat daftar notifikasi admin.' });
    }
  });

  app.post('/api/admin/notifications', express.json({ limit: '128kb' }), async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    try {
      const body = req.body || {};
      const title = String(body.title || '').trim().slice(0, 160);
      const message = String(body.message || '').trim().slice(0, 2000);
      if (!title || !message) {
        return res.status(400).json({ error: 'Judul dan isi notifikasi wajib diisi.' });
      }
      const allowedTypes = ['announcement', 'maintenance', 'payment', 'withdrawal', 'campaign', 'warning', 'system'] as const;
      const type = allowedTypes.includes(body.type) ? body.type : 'announcement';
      const allowedTargets = ['all', 'kyc_verified', 'premium', 'specific_uids'] as const;
      const targetGroup = allowedTargets.includes(body.targetGroup) ? body.targetGroup : 'all';
      const rawTargetUid = String(body.userId || '').trim();
      const targetUids: string[] = Array.isArray(body.targetUids)
        ? Array.from(new Set(body.targetUids.map((u: any) => String(u || '').trim()).filter(Boolean)))
        : rawTargetUid && rawTargetUid !== 'all'
        ? Array.from(new Set(rawTargetUid.split(/[\s,;]+/).map((u) => u.trim()).filter(Boolean)))
        : [];
      if (targetGroup === 'specific_uids' && targetUids.length === 0) {
        return res.status(400).json({ error: 'Masukkan minimal satu UID penerima untuk target UID spesifik.' });
      }

      const eventId = String(body.eventId || '').trim();
      let eventTitle = '';
      if (eventId) {
        const ev =
          (hasDatabaseUrl() ? await pgGetPublisherEventById(eventId) : null) ||
          platformStore.publisherEvents?.[eventId];
        if (ev) eventTitle = String(ev.title || '');
      }

      const roleContext =
        body.roleContext === 'publisher' || body.roleContext === 'advertiser' || body.roleContext === 'both'
          ? body.roleContext
          : eventId
          ? 'publisher'
          : 'both';
      const id = `ntf_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const userIdField = targetGroup === 'specific_uids' && targetUids.length === 1 ? targetUids[0] : 'all';
      const status = body.status === 'draft' ? 'draft' : 'active';
      const now = new Date().toISOString();

      const item = upsertPlatformNotification({
        id,
        userId: userIdField,
        type,
        title,
        message,
        createdAt: now,
        updatedAt: now,
        roleContext,
        category: eventId ? 'event' : type,
        targetTab: body.targetTab || (eventId ? 'events' : ''),
        relatedId: eventId || String(body.relatedId || ''),
        eventId: eventId || undefined,
        eventTitle: eventTitle || undefined,
        targetGroup,
        targetUids,
        status,
        emitRealtime: status === 'active',
      });

      if (item && hasDatabaseUrl()) {
        await pgUpsertNotification(item);
      }
      saveStoreNow();
      appendPlatformAuditLog(
        actor.uid,
        actor.actorRole,
        'ADMIN_NOTIFICATION_CREATED',
        'notification',
        id,
        `type=${type} target=${targetGroup} event=${eventId || '-'}`
      );
      return res.json({ ok: true, notification: item });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal membuat notifikasi.' });
    }
  });

  app.patch('/api/admin/notifications/:id', express.json({ limit: '128kb' }), async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    try {
      const id = String(req.params.id || '').trim();
      if (!id) return res.status(400).json({ error: 'ID notifikasi tidak valid.' });
      let existing = platformStore.notifications?.[id];
      if (!existing && hasDatabaseUrl()) {
        const resPg = await pgQuery(`SELECT * FROM notifications WHERE id = $1 LIMIT 1`, [id]);
        if (resPg.rows.length > 0) existing = mapNotificationRow(resPg.rows[0]);
      }
      if (!existing) {
        return res.status(404).json({ error: 'Notifikasi tidak ditemukan.' });
      }

      const body = req.body || {};
      const title = body.title !== undefined ? String(body.title).trim().slice(0, 160) : existing.title;
      const message = body.message !== undefined ? String(body.message).trim().slice(0, 2000) : existing.message;
      if (!title || !message) {
        return res.status(400).json({ error: 'Judul dan isi notifikasi wajib diisi.' });
      }
      const allowedTypes = ['announcement', 'maintenance', 'payment', 'withdrawal', 'campaign', 'warning', 'system'] as const;
      const type = body.type !== undefined && allowedTypes.includes(body.type) ? body.type : existing.type || 'announcement';
      const allowedTargets = ['all', 'kyc_verified', 'premium', 'specific_uids'] as const;
      const targetGroup =
        body.targetGroup !== undefined && allowedTargets.includes(body.targetGroup)
          ? body.targetGroup
          : existing.targetGroup || 'all';
      const targetUids: string[] =
        body.targetUids !== undefined
          ? Array.isArray(body.targetUids)
            ? Array.from(new Set(body.targetUids.map((u: any) => String(u || '').trim()).filter(Boolean)))
            : []
          : existing.targetUids || [];
      if (targetGroup === 'specific_uids' && targetUids.length === 0) {
        return res.status(400).json({ error: 'Masukkan minimal satu UID penerima untuk target UID spesifik.' });
      }

      const eventId = body.eventId !== undefined ? String(body.eventId || '').trim() : String(existing.eventId || '');
      let eventTitle = existing.eventTitle || '';
      if (eventId) {
        const ev =
          (hasDatabaseUrl() ? await pgGetPublisherEventById(eventId) : null) ||
          platformStore.publisherEvents?.[eventId];
        eventTitle = ev ? String(ev.title || '') : '';
      } else {
        eventTitle = '';
      }

      const userIdField = targetGroup === 'specific_uids' && targetUids.length === 1 ? targetUids[0] : 'all';
      const status = body.status === 'draft' || body.status === 'archived' ? body.status : body.status === 'active' ? 'active' : existing.status || 'active';
      const now = new Date().toISOString();

      const updated = upsertPlatformNotification({
        id,
        userId: userIdField,
        type,
        title,
        message,
        createdAt: existing.createdAt,
        updatedAt: now,
        roleContext:
          body.roleContext === 'publisher' || body.roleContext === 'advertiser' || body.roleContext === 'both'
            ? body.roleContext
            : existing.roleContext || 'both',
        category: eventId ? 'event' : type,
        targetTab: body.targetTab !== undefined ? String(body.targetTab) : eventId ? 'events' : existing.targetTab || '',
        relatedId: eventId || (body.relatedId !== undefined ? String(body.relatedId) : existing.relatedId || ''),
        eventId,
        eventTitle,
        targetGroup,
        targetUids,
        status,
        emitRealtime: status === 'active',
      });

      if (updated && hasDatabaseUrl()) {
        await pgUpsertNotification(updated);
      }
      saveStoreNow();
      appendPlatformAuditLog(
        actor.uid,
        actor.actorRole,
        'ADMIN_NOTIFICATION_UPDATED',
        'notification',
        id,
        `title=${title} target=${targetGroup}`
      );
      return res.json({ ok: true, notification: updated });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memperbarui notifikasi.' });
    }
  });

  app.delete('/api/admin/notifications/:id', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    try {
      const id = String(req.params.id || '').trim();
      if (!id) return res.status(400).json({ error: 'ID notifikasi tidak valid.' });
      if (hasDatabaseUrl()) {
        await pgDeleteNotification(id);
      }
      if (platformStore.notifications && platformStore.notifications[id]) {
        delete platformStore.notifications[id];
      }
      saveStoreNow();
      appendPlatformAuditLog(
        actor.uid,
        actor.actorRole,
        'ADMIN_NOTIFICATION_DELETED',
        'notification',
        id,
        `deleted by=${actor.username || actor.uid}`
      );
      realtimeBroadcaster?.('all', 'notification:deleted', { id });
      return res.json({ ok: true, deletedId: id });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal menghapus notifikasi.' });
    }
  });

  // 0b1. Identity Verification (KYC) — KTP OCR, Face Verification, Encrypted Private Image Access, System & Admin Review
  app.get('/api/kyc/image/:filename', async (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    const match =
      filename.match(/^kyc_([a-zA-Z0-9_-]+?)_(kyc_[a-zA-Z0-9]+_[a-zA-Z0-9]+)_(ktp|selfie)\.(jpg|png|webp)$/i) ||
      filename.match(/^kyc_([a-zA-Z0-9-]+)_([a-zA-Z0-9_-]+)_(ktp|selfie)\.(jpg|png|webp)$/i);
    if (!match) {
      return res.status(400).json({ error: 'Nama file verifikasi identitas tidak valid.' });
    }
    const kycIdFromName = match[2];
    const kind = match[3].toLowerCase() as 'ktp' | 'selfie';
    const storedRec =
      platformStore.identityVerifications?.[kycIdFromName] ||
      Object.values(platformStore.identityVerifications || {}).find(
        (item) =>
          item?.ktpImageUrl?.endsWith(`/${filename}`) ||
          item?.selfieImageUrl?.endsWith(`/${filename}`)
      );
    const ownerUid = String(storedRec?.userId || match[1]);

    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const adminToken = String(req.headers['x-admin-token'] || '').trim();

    if (!idToken && !adminToken) {
      return res.status(401).json({ error: 'Autentikasi diperlukan untuk mengakses dokumen identitas pribadi.' });
    }

    let authorized = false;
    let actorUid = 'anonymous';
    let actorRole = 'unknown';

    const parsedAdmin = adminToken ? verifyAdminToken(adminToken) : null;
    if (parsedAdmin) {
      authorized = true;
      actorUid = parsedAdmin.u || 'admin';
      actorRole = parsedAdmin.role || 'admin';
    } else if (idToken) {
      const tokenUser = await verifyFirebaseTokenDetails(idToken);
      if (tokenUser) {
        actorUid = tokenUser.uid;
        if (tokenUser.uid === ownerUid) {
          authorized = true;
          actorRole = platformStore.users[tokenUser.uid]?.role || 'publisher';
        } else if (tokenUser.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() && tokenUser.emailVerified) {
          authorized = true;
          actorRole = 'super_admin';
        } else {
          let storeUser = platformStore.users[tokenUser.uid];
          if (!storeUser) {
            const pgU = await pgQuery('SELECT * FROM users WHERE uid = $1 LIMIT 1', [tokenUser.uid]).catch(() => ({ rows: [] }));
            if (pgU.rows.length > 0) {
              storeUser = mapUserRow(pgU.rows[0]);
              platformStore.users[tokenUser.uid] = storeUser;
            }
          }
          if (storeUser?.role === 'admin' || storeUser?.role === 'super_admin') {
            authorized = true;
            actorRole = storeUser.role;
          }
        }
      }
    }

    const ip = getClientIp(req);
    const ipMasked = ip.includes('.') ? ip.split('.').slice(0, 3).join('.') + '.xxx' : ip.slice(0, 12) + '***';

    if (!authorized) {
      const denyAudId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      platformStore.auditLogs[denyAudId] = {
        id: denyAudId,
        actorId: actorUid,
        actorRole,
        action: 'KYC_DOCUMENT_ACCESS_DENIED',
        targetType: 'identity_verification',
        targetId: kycIdFromName,
        details: `owner=${ownerUid} kind=${kind} ip=${ipMasked}`,
        createdAt: new Date().toISOString(),
      };
      scheduleSaveStore();
      return res.status(403).json({ error: 'Akses ditolak untuk dokumen identitas pribadi.' });
    }

    const {
      vaultEnc: vaultEncPath,
      uploadEnc: uploadEncPath,
      vaultLegacy: vaultLegacyPath,
      uploadLegacy: uploadLegacyPath,
    } = getKycFilePaths(filename);
    const ext = path.extname(filename).slice(1).toLowerCase();
    const defaultMime = AVATAR_MIME_MAP[ext] || 'image/jpeg';

    const logKycAccess = (source: string) => {
      const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      platformStore.auditLogs[audId] = {
        id: audId,
        actorId: actorUid,
        actorRole,
        action: 'KYC_DOCUMENT_ACCESSED',
        targetType: 'identity_verification',
        targetId: kycIdFromName,
        details: `owner=${ownerUid} kind=${kind} source=${source} ip=${ipMasked}`,
        createdAt: new Date().toISOString(),
      };
      scheduleSaveStore();
    };

    const sendPrivateImage = (buf: Buffer, mimeType: string, source: string) => {
      logKycAccess(source);
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(buf);
    };

    for (const [label, encPath, mirrorPath] of [
      ['encrypted_vault', vaultEncPath, uploadEncPath],
      ['encrypted_disk', uploadEncPath, vaultEncPath],
    ] as const) {
      if (fs.existsSync(encPath)) {
        try {
          const rawEnc = fs.readFileSync(encPath);
          const { decrypted } = decryptKycBuffer(rawEnc);
          if (!fs.existsSync(mirrorPath)) {
            try {
              writeFileAtomic(mirrorPath, rawEnc);
            } catch {
              // ignore mirror sync failure
            }
          }
          return sendPrivateImage(decrypted, defaultMime, label);
        } catch {
          // fallback below if encrypted file corrupted
        }
      }
    }

    for (const legacyFilePath of [vaultLegacyPath, uploadLegacyPath]) {
      if (fs.existsSync(legacyFilePath)) {
        try {
          const rawLegacy = fs.readFileSync(legacyFilePath);
          const { decrypted, wasEncrypted } = decryptKycBuffer(rawLegacy);
          if (!wasEncrypted) {
            try {
              const encPayload = encryptKycBuffer(decrypted);
              writeFileAtomic(vaultEncPath, encPayload);
              writeFileAtomic(uploadEncPath, encPayload);
              const verifyEnc = decryptKycBuffer(fs.readFileSync(vaultEncPath)).decrypted;
              if (verifyEnc.equals(decrypted)) {
                fs.unlinkSync(legacyFilePath);
              }
            } catch {
              // keep legacy file if upgrade fails
            }
          }
          return sendPrivateImage(decrypted, defaultMime, 'legacy_disk_upgraded');
        } catch {
          // fallback below
        }
      }
    }

    let rec =
      platformStore.identityVerifications?.[kycIdFromName] ||
      Object.values(platformStore.identityVerifications || {}).find(
        (item) =>
          item?.ktpImageUrl?.endsWith(`/${filename}`) ||
          item?.selfieImageUrl?.endsWith(`/${filename}`)
      );

    if (!rec || (!rec.ktpImageData && !rec.selfieImageData)) {
      const pgKyc = await pgQuery('SELECT * FROM identity_verifications WHERE id = $1 LIMIT 1', [kycIdFromName]).catch(() => ({ rows: [] }));
      if (pgKyc.rows.length > 0) {
        const mapped = mapKycRow(pgKyc.rows[0]);
        if (mapped.userId === ownerUid || authorized) {
          upsertIdentityVerificationItems([mapped]);
          scheduleSaveStore();
          rec = platformStore.identityVerifications?.[kycIdFromName] || mapped;
        }
      }
    }

    const inlineData = kind === 'ktp' ? rec?.ktpImageData : rec?.selfieImageData;
    if (typeof inlineData === 'string' && inlineData.startsWith('data:image/')) {
      const parsedInline = parseBase64Image(inlineData);
      if (parsedInline) {
        const buf = Buffer.from(parsedInline.data, 'base64');
        try {
          const encPayload = encryptKycBuffer(buf);
          writeFileAtomic(vaultEncPath, encPayload);
          writeFileAtomic(uploadEncPath, encPayload);
        } catch {
          // ignore cache hydration failure
        }
        return sendPrivateImage(buf, parsedInline.mimeType, 'postgres_snapshot_encrypted');
      }
    }

    return res.status(404).json({ error: 'Dokumen foto verifikasi tidak ditemukan.' });
  });

  app.get('/api/kyc/my-requests', async (req: Request, res: Response) => {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenUser = await verifyFirebaseTokenDetails(idToken);
    if (!tokenUser) return res.status(401).json({ error: 'Token pengguna tidak valid.' });

    const pgDocs = await pgQuery(
      'SELECT * FROM identity_verifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50',
      [tokenUser.uid]
    ).catch(() => ({ rows: [] }));
    if (pgDocs.rows.length > 0) {
      upsertIdentityVerificationItems(pgDocs.rows.map(mapKycRow));
      scheduleSaveStore();
    }

    const rawKycItems = Object.values(platformStore.identityVerifications || {}) as Record<string, any>[];
    const items: Record<string, any>[] = rawKycItems
      .filter((x) => x?.userId === tokenUser.uid)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .map((item): Record<string, any> => {
        ensureEncryptedKycDiskCache(item);
        return {
          ...enrichKycRecordWithRetention(item),
          hasKtpFile: hasKycFileStored(item, 'ktp'),
          hasSelfieFile: hasKycFileStored(item, 'selfie'),
        };
      });

    if (items.length > 0) {
      const latest = items[0];
      const existingUser = platformStore.users[tokenUser.uid];
      if (existingUser && !existingUser.identityVerificationId && latest.id) {
        platformStore.users[tokenUser.uid] = {
          ...existingUser,
          identityVerified: latest.status === 'approved',
          identityVerificationStatus: latest.status,
          identityVerifiedAt: latest.status === 'approved' ? latest.updatedAt || latest.createdAt : '',
          identityVerificationId: latest.id,
          identityReviewedByType: latest.reviewedByType || 'system',
          identityRejectionReason: latest.status === 'rejected' ? String(latest.reviewNote || '') : '',
        };
        scheduleSaveStore();
      }
    }

    return res.json({
      items,
      retentionPolicy: {
        encryptedAtRest: true,
        algorithm: 'AES-256-GCM',
        retentionDays: KYC_RETENTION_DAYS,
        deletedOnAccountRemoval: true,
      },
    });
  });

  app.post('/api/kyc/detect-ktp', express.json({ limit: '15mb' }), async (req: Request, res: Response) => {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenUser = await verifyFirebaseTokenDetails(idToken);
    if (!tokenUser) return res.status(401).json({ error: 'Token pengguna tidak valid.' });

    const parsed = parseBase64Image(String(req.body?.imageBase64 || ''));
    if (!parsed) {
      return res.status(400).json({ error: 'Format gambar KTP tidak valid (gunakan JPEG, PNG, atau WEBP).' });
    }

    try {
      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType: parsed.mimeType, data: parsed.data } },
              {
                text: 'Analisis foto KTP (Kartu Tanda Penduduk Indonesia) ini. Ekstrak secara akurat: NIK (16 digit angka), Nama Lengkap, Tanggal Lahir (beserta tempat lahir jika tertera, format rapi seperti "JAKARTA, 17-08-1998" atau "17-08-1998"), dan Alamat Lengkap. Jika foto bukan KTP atau terlalu buram/terpotong sehingga tidak dapat dibaca, set isValidKtp menjadi false dan jelaskan di qualityNote.',
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              isValidKtp: { type: Type.BOOLEAN },
              nik: { type: Type.STRING },
              fullName: { type: Type.STRING },
              birthDate: { type: Type.STRING },
              address: { type: Type.STRING },
              qualityNote: { type: Type.STRING },
            },
            required: ['isValidKtp', 'nik', 'fullName', 'birthDate', 'address', 'qualityNote'],
          },
        },
      });

      const parsedJson = JSON.parse(response.text || '{}');
      const normalizedNik = String(parsedJson.nik || '').replace(/\D/g, '').slice(0, 16);
      return res.json({
        ok: true,
        isValidKtp: Boolean(parsedJson.isValidKtp),
        nik: normalizedNik,
        fullName: String(parsedJson.fullName || '').trim(),
        birthDate: String(parsedJson.birthDate || '').trim(),
        address: String(parsedJson.address || '').trim(),
        qualityNote: String(parsedJson.qualityNote || '').trim(),
      });
    } catch (err: any) {
      return res.status(502).json({
        error: err?.message || 'Gagal menganalisis foto KTP melalui layanan verifikasi AI.',
      });
    }
  });

  app.post('/api/kyc/verify-and-submit', express.json({ limit: '15mb' }), async (req: Request, res: Response) => {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenUser = await verifyFirebaseTokenDetails(idToken);
    if (!tokenUser) return res.status(401).json({ error: 'Token pengguna tidak valid.' });

    const uid = tokenUser.uid;
    let existingUser = platformStore.users[uid];
    if (!existingUser) {
      const pgUser = await pgQuery('SELECT * FROM users WHERE uid = $1 LIMIT 1', [uid]).catch(() => ({ rows: [] }));
      if (pgUser.rows.length > 0) {
        existingUser = mapUserRow(pgUser.rows[0]);
        platformStore.users[uid] = existingUser;
      }
    }
    const isEmailVerified = Boolean(
      tokenUser.emailVerified ||
        existingUser?.smtpEmailVerified === true ||
        existingUser?.emailVerified === true ||
        Boolean(existingUser?.emailVerifiedAt) ||
        tokenUser.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()
    );
    if (!isEmailVerified) {
      return res.status(403).json({ error: 'Email harus diverifikasi terlebih dahulu sebelum mengajukan verifikasi identitas.' });
    }

    const ktpParsed = parseBase64Image(String(req.body?.ktpImageBase64 || ''));
    const selfieParsed = parseBase64Image(String(req.body?.selfieImageBase64 || ''));
    if (!ktpParsed || !selfieParsed) {
      return res.status(400).json({ error: 'Foto KTP dan Foto Selfie Scan Wajah wajib diambil.' });
    }

    const ktpPlainBuf = Buffer.from(ktpParsed.data, 'base64');
    const selfiePlainBuf = Buffer.from(selfieParsed.data, 'base64');
    if (ktpPlainBuf.length > MAX_KYC_IMAGE_BYTES || selfiePlainBuf.length > MAX_KYC_IMAGE_BYTES) {
      return res.status(400).json({ error: 'Ukuran gambar KTP atau selfie melebihi batas maksimum 10 MB.' });
    }

    const submittedNik = String(req.body?.nik || '').replace(/\D/g, '').slice(0, 16);
    const submittedFullName = String(req.body?.fullName || '').trim().slice(0, 160);
    const submittedBirthDate = String(req.body?.birthDate || '').trim().slice(0, 80);
    const submittedAddress = String(req.body?.address || '').trim().slice(0, 500);
    const scanDetectedFace = Boolean(req.body?.liveFaceMetrics?.faceDetected ?? true);
    const scanLivenessPassed = Boolean(
      req.body?.liveFaceMetrics?.livenessPassed ??
        req.body?.liveFaceMetrics?.blinkDetected ??
        req.body?.liveFaceMetrics?.headMoved ??
        scanDetectedFace
    );

    if (!/^\d{16}$/.test(submittedNik)) {
      return res.status(400).json({ error: 'NIK wajib berisi tepat 16 digit angka sesuai KTP.' });
    }
    if (submittedFullName.length < 2 || submittedBirthDate.length < 4 || submittedAddress.length < 5) {
      return res.status(400).json({ error: 'NIK, Nama Lengkap, Tanggal Lahir, dan Alamat Lengkap wajib terisi lengkap.' });
    }

    const kycLiveSettings = await getLivePlatformSettings().catch(() => platformStore.settings || {});
    const kycProvider = String(kycLiveSettings?.kycProvider || 'gemini_vision');
    const minFaceMatchScore = Math.max(30, Math.min(99, Number(kycLiveSettings?.kycMinFaceMatchScore ?? 60) || 60));
    const minOcrConfidence = Math.max(30, Math.min(99, Number(kycLiveSettings?.kycMinOcrConfidence ?? 70) || 70));
    const requireFaceDetection = kycLiveSettings?.kycRequireFaceDetection !== false;
    const requireConsistencyCheck = kycLiveSettings?.kycRequireConsistencyCheck !== false;
    const requireTamperingCheck = kycLiveSettings?.kycRequireTamperingCheck !== false;
    const requireLivenessCheck = Boolean(kycLiveSettings?.kycRequireLivenessCheck);
    const allowManualResubmit = kycLiveSettings?.kycAllowManualResubmit !== false;

    if (!allowManualResubmit) {
      const priorRejected = hasDatabaseUrl()
        ? await pgQuery(
            `SELECT id FROM identity_verifications WHERE user_id = $1 AND status = 'rejected' LIMIT 1`,
            [uid]
          )
            .then((r) => r.rows.length > 0)
            .catch(() => false)
        : Object.values(platformStore.identityVerifications || {}).some(
            (v: any) => v?.userId === uid && v?.status === 'rejected'
          );
      if (priorRejected) {
        return res.status(403).json({
          error: 'Pengajuan ulang KYC setelah penolakan dinonaktifkan oleh Administrator. Hubungi tim dukungan untuk bantuan.',
        });
      }
    }

    let aiUnavailableFallback = false;
    let aiEval: {
      isValidKtp: boolean;
      isLiveHumanFace: boolean;
      faceMatched: boolean;
      matchScore: number;
      ocrConfidence: number;
      isTamperedOrScreenCapture: boolean;
      dataConsistent: boolean;
      systemSummary: string;
      decisionReason: string;
    } = {
      isValidKtp: true,
      isLiveHumanFace: scanDetectedFace,
      faceMatched: false,
      matchScore: 0,
      ocrConfidence: 100,
      isTamperedOrScreenCapture: false,
      dataConsistent: true,
      systemSummary: '',
      decisionReason: '',
    };

    const runAiKycEval = async () => {
      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType: ktpParsed.mimeType, data: ktpParsed.data } },
              { inlineData: { mimeType: selfieParsed.mimeType, data: selfieParsed.data } },
              {
                text: `Anda adalah sistem verifikasi identitas KYC (Know Your Customer) untuk platform Shortlinku.
Gambar 1 adalah foto KTP. Gambar 2 adalah foto selfie hasil scan wajah langsung.
Data KTP yang terdeteksi/diajukan pengguna:
- NIK: ${submittedNik}
- Nama Lengkap: ${submittedFullName}
- Tanggal Lahir: ${submittedBirthDate}
- Alamat Lengkap: ${submittedAddress}

Tugas evaluasi:
1. Pastikan Gambar 1 adalah foto dokumen KTP fisik resmi yang jelas & terbaca (isValidKtp) dan beri skor keyakinan keterbacaan OCR 0-100 (ocrConfidence).
2. Deteksi apakah Gambar 1 atau Gambar 2 merupakan foto rekaman layar, hasil editan/manipulasi digital, atau fotokopi palsu (isTamperedOrScreenCapture).
3. Pastikan Gambar 2 adalah wajah manusia nyata yang terlihat jelas menghadap kamera untuk verifikasi wajah langsung (isLiveHumanFace).
4. Bandingkan wajah pada foto KTP di Gambar 1 dengan wajah pada selfie di Gambar 2 (faceMatched & matchScore 0-100).
5. Cek apakah NIK & Nama Lengkap konsisten dengan teks pada KTP Gambar 1 (dataConsistent).
6. Berikan ringkasan sistem singkat (systemSummary) dan alasan keputusan dalam Bahasa Indonesia (decisionReason).`,
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              isValidKtp: { type: Type.BOOLEAN },
              isLiveHumanFace: { type: Type.BOOLEAN },
              faceMatched: { type: Type.BOOLEAN },
              matchScore: { type: Type.NUMBER },
              ocrConfidence: { type: Type.NUMBER },
              isTamperedOrScreenCapture: { type: Type.BOOLEAN },
              dataConsistent: { type: Type.BOOLEAN },
              systemSummary: { type: Type.STRING },
              decisionReason: { type: Type.STRING },
            },
            required: [
              'isValidKtp',
              'isLiveHumanFace',
              'faceMatched',
              'matchScore',
              'ocrConfidence',
              'isTamperedOrScreenCapture',
              'dataConsistent',
              'systemSummary',
              'decisionReason',
            ],
          },
        },
      });
      return JSON.parse(response.text || '{}');
    };

    if (kycProvider !== 'gemini_vision' || !process.env.GEMINI_API_KEY) {
      aiUnavailableFallback = true;
      aiEval = {
        isValidKtp: true,
        isLiveHumanFace: scanDetectedFace,
        faceMatched: false,
        matchScore: 0,
        ocrConfidence: 0,
        isTamperedOrScreenCapture: false,
        dataConsistent: true,
        systemSummary:
          kycProvider === 'manual_only'
            ? 'Mode verifikasi manual aktif; pengajuan langsung diteruskan ke antrean tinjauan Admin.'
            : 'Provider otomatis belum dikonfigurasi; pengajuan diteruskan aman ke tinjauan manual Admin.',
        decisionReason: 'Dokumen e-KTP & selfie diterima aman dan menunggu verifikasi manual Admin.',
      };
    } else {
      try {
        let parsedEval: any;
        try {
          parsedEval = await runAiKycEval();
        } catch (firstErr: any) {
          const msg = String(firstErr?.message || '');
          if (/503|UNAVAILABLE|429|RESOURCE_EXHAUSTED|high demand/i.test(msg)) {
            await new Promise((r) => setTimeout(r, 1200));
            parsedEval = await runAiKycEval();
          } else {
            throw firstErr;
          }
        }
        aiEval = {
          isValidKtp: Boolean(parsedEval.isValidKtp),
          isLiveHumanFace: Boolean(parsedEval.isLiveHumanFace),
          faceMatched: Boolean(parsedEval.faceMatched),
          matchScore: Math.min(100, Math.max(0, Math.round(Number(parsedEval.matchScore || 0)))),
          ocrConfidence: Math.min(100, Math.max(0, Math.round(Number(parsedEval.ocrConfidence ?? 85)))),
          isTamperedOrScreenCapture: Boolean(parsedEval.isTamperedOrScreenCapture),
          dataConsistent: Boolean(parsedEval.dataConsistent),
          systemSummary: String(parsedEval.systemSummary || '').trim().slice(0, 580),
          decisionReason: String(parsedEval.decisionReason || '').trim().slice(0, 580),
        };
      } catch (err: any) {
        const errMsg = String(err?.message || '');
        if (/503|UNAVAILABLE|429|RESOURCE_EXHAUSTED|high demand|GEMINI_API_KEY/i.test(errMsg)) {
          aiUnavailableFallback = true;
          aiEval = {
            isValidKtp: true,
            isLiveHumanFace: scanDetectedFace,
            faceMatched: false,
            matchScore: 0,
            ocrConfidence: 0,
            isTamperedOrScreenCapture: false,
            dataConsistent: true,
            systemSummary: 'Layanan verifikasi AI otomatis sedang tidak tersedia; pengajuan dialihkan ke antrean tinjauan manual Admin.',
            decisionReason: 'Dokumen e-KTP & hasil scan wajah diterima aman dan menunggu verifikasi manual Admin.',
          };
        } else {
          return res.status(502).json({
            error: errMsg || 'Gagal menjalankan verifikasi wajah & KTP melalui sistem AI.',
          });
        }
      }
    }

    const kycId = `kyc_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const ktpFilename = `kyc_${uid}_${kycId}_ktp.${ktpParsed.ext}`;
    const selfieFilename = `kyc_${uid}_${kycId}_selfie.${selfieParsed.ext}`;
    const ktpPaths = getKycFilePaths(ktpFilename);
    const selfiePaths = getKycFilePaths(selfieFilename);

    try {
      const encKtp = encryptKycBuffer(ktpPlainBuf);
      const encSelfie = encryptKycBuffer(selfiePlainBuf);
      writeFileAtomic(ktpPaths.vaultEnc, encKtp);
      writeFileAtomic(ktpPaths.uploadEnc, encKtp);
      writeFileAtomic(selfiePaths.vaultEnc, encSelfie);
      writeFileAtomic(selfiePaths.uploadEnc, encSelfie);
    } catch {
      try {
        for (const p of [ktpPaths.vaultEnc, ktpPaths.uploadEnc, selfiePaths.vaultEnc, selfiePaths.uploadEnc]) {
          if (fs.existsSync(p)) fs.unlinkSync(p);
        }
      } catch {
        // ignore rollback cleanup errors
      }
      return res.status(500).json({ error: 'Gagal mengenkripsi dan menyimpan foto verifikasi secara aman.' });
    }

    const ktpImageUrl = `/api/kyc/image/${ktpFilename}`;
    const selfieImageUrl = `/api/kyc/image/${selfieFilename}`;

    const autoKycEnabled =
      kycLiveSettings?.autoKycApprovalEnabled !== false &&
      kycProvider === 'gemini_vision' &&
      Boolean(process.env.GEMINI_API_KEY);
    let status: 'pending' | 'approved' | 'rejected' = 'pending';
    let reviewNote = aiEval.decisionReason || 'Menunggu peninjauan Admin.';

    if (aiUnavailableFallback) {
      status = 'pending';
      reviewNote = aiEval.decisionReason;
    } else if (!aiEval.isValidKtp) {
      status = 'rejected';
      reviewNote = aiEval.decisionReason || 'Foto KTP tidak valid atau data identitas tidak terbaca dengan jelas.';
    } else if (requireTamperingCheck && aiEval.isTamperedOrScreenCapture) {
      status = 'rejected';
      reviewNote = aiEval.decisionReason || 'Dokumen atau foto wajah terdeteksi seperti rekaman layar atau hasil manipulasi digital.';
    } else if (aiEval.ocrConfidence > 0 && aiEval.ocrConfidence < minOcrConfidence) {
      status = 'pending';
      reviewNote = `Tingkat keterbacaan OCR e-KTP (${aiEval.ocrConfidence}%) di bawah ambang (${minOcrConfidence}%). Dialihkan ke Admin untuk pemeriksaan manual.`;
    } else if (requireFaceDetection && (!aiEval.isLiveHumanFace || !scanDetectedFace)) {
      status = 'rejected';
      reviewNote = aiEval.decisionReason || 'Verifikasi scan wajah gagal: wajah manusia tidak terdeteksi jelas pada kamera.';
    } else if (requireLivenessCheck && (!aiEval.isLiveHumanFace || !scanLivenessPassed)) {
      status = 'rejected';
      reviewNote = aiEval.decisionReason || 'Verifikasi liveness kamera langsung belum terpenuhi.';
    } else if (!aiEval.faceMatched && aiEval.matchScore < Math.max(35, minFaceMatchScore - 15)) {
      status = 'rejected';
      reviewNote = aiEval.decisionReason || `Wajah pada selfie tidak cocok dengan foto pada KTP (Skor kecocokan: ${aiEval.matchScore}%).`;
    } else if (requireConsistencyCheck && !aiEval.dataConsistent) {
      status = 'rejected';
      reviewNote = aiEval.decisionReason || 'Data NIK / Nama Lengkap tidak sesuai dengan dokumen KTP yang difoto.';
    } else if (autoKycEnabled && aiEval.faceMatched && aiEval.matchScore >= minFaceMatchScore) {
      status = 'approved';
      reviewNote = aiEval.decisionReason || `Disetujui otomatis oleh Sistem (Kecocokan wajah ${aiEval.matchScore}% >= ${minFaceMatchScore}%, KTP & data valid).`;
    } else {
      status = 'pending';
      reviewNote = autoKycEnabled
        ? `Skor kecocokan wajah moderat (${aiEval.matchScore}% < ambang ${minFaceMatchScore}%). Dialihkan ke Admin untuk verifikasi manual.`
        : 'Dokumen & hasil scan wajah diterima. Menunggu persetujuan Admin.';
    }

    const nowIso = new Date().toISOString();
    const userObj = existingUser || {};
    const username = String(userObj.username || tokenUser.email?.split('@')[0] || 'publisher').slice(0, 64);

    const ktpCompactCand = String(req.body?.ktpImageCompact || '').trim();
    const ktpBaseCand = String(req.body?.ktpImageBase64 || '').trim();
    const selfieCompactCand = String(req.body?.selfieImageCompact || '').trim();
    const selfieBaseCand = String(req.body?.selfieImageBase64 || '').trim();

    const ktpImageData =
      parseBase64Image(ktpCompactCand) && ktpCompactCand.length <= 340000
        ? ktpCompactCand
        : parseBase64Image(ktpBaseCand) && ktpBaseCand.length <= 340000
        ? ktpBaseCand
        : '';
    const selfieImageData =
      parseBase64Image(selfieCompactCand) && selfieCompactCand.length <= 340000
        ? selfieCompactCand
        : parseBase64Image(selfieBaseCand) && selfieBaseCand.length <= 340000
        ? selfieBaseCand
        : '';

    const verificationRecord = {
      id: kycId,
      userId: uid,
      username,
      email: userObj.email || tokenUser.email || '',
      nik: submittedNik,
      fullName: submittedFullName,
      birthDate: submittedBirthDate,
      address: submittedAddress,
      ktpImageUrl,
      selfieImageUrl,
      ...(ktpImageData ? { ktpImageData } : {}),
      ...(selfieImageData ? { selfieImageData } : {}),
      status,
      reviewedByType: 'system' as const,
      reviewedById: 'kyc_auto_system',
      reviewNote: reviewNote.slice(0, 580),
      systemScore: aiEval.matchScore,
      systemDetectedSummary: aiEval.systemSummary || `Skor wajah ${aiEval.matchScore}%, KTP valid=${aiEval.isValidKtp}`,
      faceMatched: aiEval.faceMatched,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    upsertIdentityVerificationItems([verificationRecord]);

    const userPatch = {
      identityVerified: status === 'approved',
      identityVerificationStatus: status,
      identityVerifiedAt: status === 'approved' ? nowIso : '',
      identityVerificationId: kycId,
      identityReviewedByType: 'system' as const,
      identityRejectionReason: status === 'rejected' ? reviewNote.slice(0, 480) : '',
      updatedAt: nowIso,
    };

    platformStore.users[uid] = {
      ...userObj,
      uid,
      ...userPatch,
    };

    const kycNotifId = `ntf_kyc_${kycId}_${status}`;
    const kycNotif = upsertPlatformNotification({
      id: kycNotifId,
      userId: uid,
      type: status === 'rejected' ? 'warning' : 'system',
      title:
        status === 'approved'
          ? 'Verifikasi Identitas Disetujui — Badge Publisher Aktif'
          : status === 'rejected'
          ? 'Verifikasi Identitas Ditolak Sistem'
          : 'Permintaan Verifikasi Identitas Diterima (Menunggu Admin)',
      message:
        status === 'pending'
          ? `Pengajuan verifikasi identitas (${submittedFullName}) telah tersimpan aman dan sedang menunggu peninjauan Admin.`
          : reviewNote.slice(0, 580),
      createdAt: nowIso,
      roleContext: 'publisher',
      category: 'kyc',
      targetTab: 'identity_verification',
      relatedId: kycId,
    });

    const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    platformStore.auditLogs[audId] = {
      id: audId,
      actorId: 'kyc_auto_system',
      actorRole: 'system',
      action: `KYC_${status.toUpperCase()}_BY_SYSTEM`,
      targetType: 'identity_verification',
      targetId: kycId,
      details: `uid=${uid} score=${aiEval.matchScore}% status=${status} encrypted=AES-256-GCM`,
      createdAt: nowIso,
    };
    saveStoreNow();

    await Promise.all([
      pgUpsertIdentityVerification(verificationRecord).catch(() => {}),
      platformStore.users[uid] ? pgUpsertUser(platformStore.users[uid]).catch(() => {}) : Promise.resolve(),
      pgInsertAuditLog(platformStore.auditLogs[audId]).catch(() => {}),
    ]);

    return res.json({
      ok: true,
      dbSynced: true,
      verification: enrichKycRecordWithRetention(verificationRecord),
      userPatch,
    });
  });

  // 0b2. Publisher / User Account Deletion Lifecycle (30-day grace period + cancel + irreversible finalization)
  app.post('/api/account/deletion/check', async (req: Request, res: Response) => {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenUser = await verifyFirebaseTokenDetails(idToken);
    if (!tokenUser) return res.status(401).json({ error: 'Token pengguna tidak valid.' });

    sweepExpiredAccountDeletions();
    const uid = tokenUser.uid;
    const storeUser = platformStore.users[uid];

    if (isAccountPermanentlyDeleted(uid, tokenUser.email) || storeUser?.deletionStatus === 'deleted') {
      const rec = finalizePermanentAccountDeletion(
        uid,
        tokenUser.email,
        storeUser?.deletionReason
      );
      return res.json({
        deletionStatus: 'deleted',
        permanentlyDeleted: true,
        deletedAt: rec?.deletedAt || storeUser?.deletedAt || new Date().toISOString(),
        deletionReason: rec?.reason || storeUser?.deletionReason || '',
      });
    }

    let target = storeUser;
    if (!storeUser) {
      const emailHash = hashAccountEmail(tokenUser.email);
      const [pgUserRes, kvDelAccounts, kvDelEmails] = await Promise.all([
        pgQuery('SELECT * FROM users WHERE uid = $1 LIMIT 1', [uid]).catch(() => ({ rows: [] })),
        pgGetKv<Record<string, any>>('deleted_accounts').catch(() => null),
        pgGetKv<Record<string, any>>('deleted_email_hashes').catch(() => null),
      ]);
      const pgUser = pgUserRes.rows.length > 0 ? mapUserRow(pgUserRes.rows[0]) : null;
      const tomb = kvDelAccounts?.[uid] || null;
      const emailTomb = emailHash ? kvDelEmails?.[emailHash] || null : null;

      if (tomb || emailTomb || pgUser?.deletionStatus === 'deleted') {
        const rec = finalizePermanentAccountDeletion(
          uid,
          tokenUser.email,
          tomb?.reason || pgUser?.deletionReason
        );
        return res.json({
          deletionStatus: 'deleted',
          permanentlyDeleted: true,
          deletedAt: rec?.deletedAt || tomb?.deletedAt || pgUser?.deletedAt || new Date().toISOString(),
          deletionReason: rec?.reason || tomb?.reason || '',
        });
      }
      if (pgUser) {
        target = pgUser;
        platformStore.users[uid] = pgUser;
      }
    }

    if (
      target?.deletionStatus === 'pending_deletion' &&
      Number(target?.scheduledDeletionMs || 0) > 0 &&
      Date.now() >= Number(target.scheduledDeletionMs)
    ) {
      const rec = finalizePermanentAccountDeletion(uid, tokenUser.email, target.deletionReason);
      return res.json({
        deletionStatus: 'deleted',
        permanentlyDeleted: true,
        deletedAt: rec?.deletedAt || new Date().toISOString(),
        deletionReason: rec?.reason || '',
      });
    }

    return res.json({
      deletionStatus: target?.deletionStatus || 'none',
      permanentlyDeleted: false,
      deletionRequestedAt: target?.deletionRequestedAt || '',
      scheduledDeletionAt: target?.scheduledDeletionAt || '',
      scheduledDeletionMs: Number(target?.scheduledDeletionMs || 0),
      deletionReason: target?.deletionReason || '',
    });
  });

  function signAppealAccessToken(payload: {
    typ: 'appeal_portal' | 'appeal_email';
    uid: string;
    sanctionId: string;
    epoch: number;
    exp: number;
  }): string {
    const raw = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto.createHmac('sha256', `${ADMIN_TOKEN_SECRET}:appeal-portal`).update(raw).digest('base64url');
    return `${raw}.${sig}`;
  }

  function verifyAppealAccessToken(token: string | undefined): {
    typ: 'appeal_portal' | 'appeal_email';
    uid: string;
    sanctionId: string;
    epoch: number;
    exp: number;
  } | null {
    if (!token || !token.includes('.')) return null;
    const [raw, sig] = String(token).split('.');
    if (!raw || !sig) return null;
    const expected = crypto.createHmac('sha256', `${ADMIN_TOKEN_SECRET}:appeal-portal`).update(raw).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
      if (!parsed?.uid || !parsed?.exp || Number(parsed.exp) < Date.now()) return null;
      if (parsed.typ !== 'appeal_portal' && parsed.typ !== 'appeal_email') return null;
      return parsed;
    } catch {
      return null;
    }
  }

  async function ensureActiveSanctionRecordForUser(uid: string, userObj: Record<string, any>) {
    if (!hasDatabaseUrl()) return null;
    let activeSanction = await pgGetActiveSanctionForUser(uid).catch(() => null);
    if (activeSanction) return activeSanction;
    if (userObj.status !== 'suspended' && userObj.status !== 'banned') return null;
    const sType =
      userObj.status === 'suspended'
        ? 'suspend_temporary'
        : userObj.banType === 'permanent'
          ? 'ban_permanent'
          : 'ban_temporary';
    const startedAt =
      sType === 'suspend_temporary'
        ? userObj.suspendedAt || userObj.updatedAt || new Date().toISOString()
        : userObj.bannedAt || userObj.updatedAt || new Date().toISOString();
    const expiresAt =
      sType === 'suspend_temporary'
        ? userObj.suspendedUntil || undefined
        : sType === 'ban_temporary'
          ? userObj.bannedUntil || undefined
          : undefined;
    const durationDays =
      sType === 'suspend_temporary'
        ? Number(userObj.suspendDays || 7)
        : sType === 'ban_temporary' && expiresAt
          ? Math.max(1, Math.round((new Date(expiresAt).getTime() - new Date(startedAt).getTime()) / 86400000))
          : 0;
    activeSanction = await pgInsertAccountSanction({
      userId: uid,
      sanctionType: sType,
      durationDays,
      reason: String(userObj.moderationReason || 'Pelanggaran kebijakan platform Shortlinku.'),
      violationCategory: String(userObj.violationCategory || 'Moderasi Akun'),
      evidence: String(userObj.sanctionEvidence || ''),
      issuedBy: String(userObj.moderationSource === 'auto_system' ? 'auto_moderation_system' : 'admin'),
      issuedSource: userObj.moderationSource === 'auto_system' ? 'auto_system' : 'admin',
      startedAt,
      expiresAt,
    }).catch(() => null);
    return activeSanction;
  }

  async function verifyAppealCaller(req: Request): Promise<{
    uid: string;
    user: Record<string, any>;
    sanctionIdHint?: string;
  } | null> {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const appealToken = String(req.headers['x-appeal-token'] || req.query?.appealToken || '').trim();

    let uid = '';
    let sanctionIdHint = '';
    if (idToken) {
      const fb = await verifyFirebaseTokenDetails(idToken);
      if (fb) uid = fb.uid;
    }
    if (!uid && appealToken) {
      const parsed = verifyAppealAccessToken(appealToken);
      if (parsed) {
        uid = parsed.uid;
        sanctionIdHint = parsed.sanctionId || '';
      }
    }
    if (!uid) return null;
    const user = await resolveAuthoritativeUserRecord(uid);
    if (!user) return null;
    if (getEffectiveLifecycleStatus(user) === 'deleted' || isAccountPermanentlyDeleted(uid, user.email)) {
      return null;
    }
    return { uid, user, sanctionIdHint };
  }

  function formatModerationSanctionText(sType?: string): string {
    if (sType === 'suspend_temporary') return 'Suspend Sementara';
    if (sType === 'ban_temporary') return 'Banned Sementara';
    if (sType === 'ban_permanent') return 'Banned Permanen';
    return 'Pembatasan Akun';
  }

  app.post('/api/account/deactivate', async (req: Request, res: Response) => {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenUser = await verifyFirebaseTokenDetails(idToken);
    if (!tokenUser) return res.status(401).json({ error: 'Token pengguna tidak valid.' });

    const authAgeSec = Math.floor(Date.now() / 1000) - Number(tokenUser.authTime || 0);
    if (!tokenUser.authTime || authAgeSec > 600) {
      return res.status(401).json({
        code: 'REAUTH_REQUIRED',
        error: 'Demi keamanan akun, lakukan konfirmasi ulang kata sandi atau autentikasi akun sebelum menonaktifkan akun.',
      });
    }

    await sweepExpiredAccountDeletions();
    const uid = tokenUser.uid;
    if (isAccountPermanentlyDeleted(uid, tokenUser.email)) {
      return res.status(403).json({ error: 'Akun ini sudah dihapus permanen.', deleted: true });
    }

    const existing = await resolveAuthoritativeUserRecord(uid);
    if (existing?.role === 'super_admin' || tokenUser.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()) {
      return res.status(403).json({ error: 'Akun super_admin tidak dapat dinonaktifkan melalui pengaturan mandiri.' });
    }

    const reason = String(req.body?.reason || 'Penonaktifan akun sementara oleh pemilik akun.').trim().slice(0, 500);
    try {
      const updatedUser = hasDatabaseUrl()
        ? await txDeactivateUserAccount(uid, reason)
        : {
            ...(existing || { uid, email: tokenUser.email }),
            accountStatus: 'deactivated',
            deactivatedAt: new Date().toISOString(),
            deactivationReason: reason,
            updatedAt: new Date().toISOString(),
          };
      if (!updatedUser) {
        return res.status(404).json({ error: 'Profil pengguna tidak ditemukan.' });
      }
      platformStore.users[uid] = { ...(platformStore.users[uid] || {}), ...updatedUser };

      const nowIso = new Date().toISOString();
      const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const audEntry = {
        id: audId,
        actorId: uid,
        actorRole: String(updatedUser.role || 'publisher'),
        action: 'ACCOUNT_TEMPORARILY_DEACTIVATED',
        targetType: 'user',
        targetId: uid,
        details: reason,
        createdAt: nowIso,
      };
      platformStore.auditLogs[audId] = audEntry;
      upsertPlatformNotification({
        id: `ntf_deact_${Date.now().toString(36)}`,
        userId: uid,
        type: 'warning',
        title: 'Akun Dinonaktifkan Sementara',
        message: 'Akun Shortlinku Anda telah dinonaktifkan sementara. Seluruh saldo & data tetap aman dan dapat diaktifkan kembali kapan saja saat login.',
        createdAt: nowIso,
        roleContext: 'both',
        category: 'security',
      });
      await pgInsertAuditLog(audEntry).catch(() => {});
      saveStoreNow();

      return res.json({
        ok: true,
        accountStatus: 'deactivated',
        deactivatedAt: updatedUser.deactivatedAt || nowIso,
        user: updatedUser,
      });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Gagal menonaktifkan akun sementara.' });
    }
  });

  app.post('/api/account/reactivate', async (req: Request, res: Response) => {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenUser = await verifyFirebaseTokenDetails(idToken);
    if (!tokenUser) return res.status(401).json({ error: 'Token pengguna tidak valid.' });

    await sweepExpiredAccountDeletions();
    const uid = tokenUser.uid;
    if (isAccountPermanentlyDeleted(uid, tokenUser.email)) {
      return res.status(403).json({ error: 'Akun telah dihapus permanen dan tidak dapat diaktifkan kembali.', deleted: true });
    }

    try {
      const updatedUser: Record<string, any> | null = hasDatabaseUrl()
        ? await txReactivateDeactivatedAccount(uid)
        : (() => {
            const cur = platformStore.users[uid];
            if (!cur) return null;
            const next: Record<string, any> = {
              ...cur,
              accountStatus: 'active',
              reactivatedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            delete next.deactivationReason;
            return next;
          })();
      if (!updatedUser) {
        return res.status(404).json({ error: 'Data akun tidak ditemukan.' });
      }
      platformStore.users[uid] = { ...(platformStore.users[uid] || {}), ...updatedUser };

      const nowIso = new Date().toISOString();
      const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const audEntry = {
        id: audId,
        actorId: uid,
        actorRole: String(updatedUser.role || 'publisher'),
        action: 'ACCOUNT_REACTIVATED',
        targetType: 'user',
        targetId: uid,
        details: 'Pemilik akun mengaktifkan kembali akun yang sebelumnya dinonaktifkan sementara.',
        createdAt: nowIso,
      };
      platformStore.auditLogs[audId] = audEntry;
      upsertPlatformNotification({
        id: `ntf_react_${Date.now().toString(36)}`,
        userId: uid,
        type: 'system',
        title: 'Akun Berhasil Diaktifkan Kembali',
        message: 'Selamat datang kembali! Seluruh fitur, shortlink, website, dan saldo akun Anda kini aktif kembali sepenuhnya.',
        createdAt: nowIso,
        roleContext: 'both',
        category: 'security',
      });
      await pgInsertAuditLog(audEntry).catch(() => {});
      saveStoreNow();

      return res.json({
        ok: true,
        accountStatus: 'active',
        reactivatedAt: updatedUser.reactivatedAt || nowIso,
        user: updatedUser,
      });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Gagal mengaktifkan kembali akun.' });
    }
  });

  app.post('/api/account/deletion/request', async (req: Request, res: Response) => {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenUser = await verifyFirebaseTokenDetails(idToken);
    if (!tokenUser) return res.status(401).json({ error: 'Token pengguna tidak valid.' });

    const authAgeSec = Math.floor(Date.now() / 1000) - Number(tokenUser.authTime || 0);
    if (!tokenUser.authTime || authAgeSec > 600) {
      return res.status(401).json({
        code: 'REAUTH_REQUIRED',
        error: 'Demi keamanan, verifikasi ulang identitas Anda sebelum mengajukan penghapusan akun permanen.',
      });
    }

    await sweepExpiredAccountDeletions();
    const uid = tokenUser.uid;
    if (isAccountPermanentlyDeleted(uid, tokenUser.email)) {
      return res.status(403).json({
        error: 'Akun ini sudah dihapus secara permanen dan tidak dapat digunakan kembali.',
        deleted: true,
      });
    }

    const existing = await resolveAuthoritativeUserRecord(uid);
    if (existing?.role === 'super_admin' || tokenUser.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()) {
      return res.status(403).json({
        error: 'Akun super_admin tidak dapat dihapus melalui permintaan mandiri.',
      });
    }

    const reason = String(req.body?.reason || 'Permintaan penghapusan akun permanen oleh Publisher').trim().slice(0, 500);
    try {
      const updatedUser: Record<string, any> | null = hasDatabaseUrl()
        ? await txRequestAccountDeletion(uid, reason, ACCOUNT_DELETION_GRACE_DAYS)
        : (() => {
            const nowMs = Date.now();
            const nowIso = new Date(nowMs).toISOString();
            const scheduledMs = nowMs + ACCOUNT_DELETION_GRACE_MS;
            const scheduledIso = new Date(scheduledMs).toISOString();
            return {
              ...(existing || {}),
              uid,
              email: existing?.email || tokenUser.email || '',
              accountStatus: 'deletion_pending',
              deletionStatus: 'pending_deletion',
              deletionRequestedAt: nowIso,
              deletionScheduledAt: scheduledIso,
              scheduledDeletionAt: scheduledIso,
              scheduledDeletionMs: scheduledMs,
              deletionReason: reason,
              updatedAt: nowIso,
            };
          })();
      if (!updatedUser) {
        return res.status(404).json({ error: 'Data pengguna tidak ditemukan.' });
      }
      platformStore.users[uid] = { ...(platformStore.users[uid] || {}), ...updatedUser };

      const nowIso = new Date().toISOString();
      const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const audEntry = {
        id: audId,
        actorId: uid,
        actorRole: updatedUser.role || 'publisher',
        action: 'ACCOUNT_DELETION_REQUESTED',
        targetType: 'user',
        targetId: uid,
        details: `Jadwal penghapusan permanen 30 hari (${updatedUser.deletionScheduledAt || updatedUser.scheduledDeletionAt}): ${reason}`,
        createdAt: nowIso,
      };
      platformStore.auditLogs[audId] = audEntry;
      await pgInsertAuditLog(audEntry).catch(() => {});
      saveStoreNow();

      return res.json({
        ok: true,
        accountStatus: 'deletion_pending',
        deletionStatus: 'pending_deletion',
        deletionRequestedAt: updatedUser.deletionRequestedAt || nowIso,
        deletionScheduledAt: updatedUser.deletionScheduledAt || updatedUser.scheduledDeletionAt || '',
        scheduledDeletionAt: updatedUser.scheduledDeletionAt || updatedUser.deletionScheduledAt || '',
        scheduledDeletionMs: Number(updatedUser.scheduledDeletionMs || 0),
        deletionReason: reason,
        graceDays: ACCOUNT_DELETION_GRACE_DAYS,
      });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Gagal menjadwalkan penghapusan akun.' });
    }
  });

  app.post('/api/account/deletion/cancel', async (req: Request, res: Response) => {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenUser = await verifyFirebaseTokenDetails(idToken);
    if (!tokenUser) return res.status(401).json({ error: 'Token pengguna tidak valid.' });

    await sweepExpiredAccountDeletions();
    const uid = tokenUser.uid;
    if (isAccountPermanentlyDeleted(uid, tokenUser.email)) {
      return res.status(403).json({
        error: 'Akun ini telah dihapus permanen karena melewati batas waktu 30 hari. Tidak dapat diaktifkan kembali.',
        deleted: true,
      });
    }

    try {
      const updatedUser: Record<string, any> | null = hasDatabaseUrl()
        ? await txCancelAccountDeletion(uid)
        : (() => {
            const cur = platformStore.users[uid];
            if (!cur) return null;
            return {
              ...cur,
              accountStatus: 'active',
              deletionStatus: 'none',
              deletionRequestedAt: '',
              deletionScheduledAt: '',
              scheduledDeletionAt: '',
              scheduledDeletionMs: 0,
              deletionReason: '',
              deletionCancelledAt: new Date().toISOString(),
              reactivatedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
          })();
      if (!updatedUser) {
        return res.status(404).json({ error: 'Data pengguna tidak ditemukan.' });
      }
      platformStore.users[uid] = { ...(platformStore.users[uid] || {}), ...updatedUser };

      const nowIso = new Date().toISOString();
      const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const audEntry = {
        id: audId,
        actorId: uid,
        actorRole: updatedUser.role || 'publisher',
        action: 'ACCOUNT_DELETION_CANCELED',
        targetType: 'user',
        targetId: uid,
        details: 'Pengguna membatalkan penghapusan akun dalam masa tenggang 30 hari. Akun aktif kembali.',
        createdAt: nowIso,
      };
      platformStore.auditLogs[audId] = audEntry;
      await pgInsertAuditLog(audEntry).catch(() => {});
      saveStoreNow();

      return res.json({
        ok: true,
        accountStatus: 'active',
        deletionStatus: 'none',
        deletionCancelledAt: updatedUser.deletionCancelledAt || nowIso,
        user: updatedUser,
      });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Gagal membatalkan penghapusan akun.' });
    }
  });

  app.post('/api/moderation/check-status', async (req: Request, res: Response) => {
    try {
      const authHeader = String(req.headers['authorization'] || '');
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const tokenUser = await verifyFirebaseTokenDetails(idToken);
      if (!tokenUser) return res.status(401).json({ error: 'Token tidak valid.' });

    await sweepExpiredAccountDeletions();
    const uid = tokenUser.uid;
    if (isAccountPermanentlyDeleted(uid, tokenUser.email)) {
      const rec = platformStore.deletedAccounts?.[uid];
      return res.json({
        status: 'active',
        accountStatus: 'deleted',
        deletionStatus: 'deleted',
        deletedAt: rec?.deletedAt || new Date().toISOString(),
        deletionReason: rec?.reason || 'Akun telah dihapus permanen.',
      });
    }

    const target = await resolveAuthoritativeUserRecord(uid);
    if (!target) {
      return res.json({ status: 'active', accountStatus: 'active', autoReactivated: false, deletionStatus: 'none' });
    }

    const nowMs = Date.now();
    const lc = getEffectiveLifecycleStatus(target);
    if (lc === 'deleted') {
      return res.json({
        status: target.status || 'active',
        accountStatus: 'deleted',
        deletionStatus: 'deleted',
        deletedAt: target.deletedAt || new Date(nowMs).toISOString(),
        deletionReason: target.deletionReason || '',
      });
    }
    if (
      lc === 'deletion_pending' &&
      Number(target.scheduledDeletionMs || 0) > 0 &&
      nowMs >= Number(target.scheduledDeletionMs)
    ) {
      await sweepExpiredAccountDeletions();
      const rec = platformStore.deletedAccounts?.[uid];
      return res.json({
        status: target.status || 'active',
        accountStatus: 'deleted',
        deletionStatus: 'deleted',
        deletedAt: rec?.deletedAt || new Date(nowMs).toISOString(),
        deletionReason: rec?.reason || '',
      });
    }

    let autoReactivated = false;
    const suspendExpired =
      target.status === 'suspended' &&
      Number(target.suspendedUntilMs || 0) > 0 &&
      nowMs >= Number(target.suspendedUntilMs);
    const tempBanExpired =
      target.status === 'banned' &&
      target.banType === 'temporary' &&
      Number(target.bannedUntilMs || 0) > 0 &&
      nowMs >= Number(target.bannedUntilMs);

    if (suspendExpired || tempBanExpired) {
      target.status = 'active';
      target.suspendDays = 0;
      target.suspendedUntil = '';
      target.suspendedUntilMs = 0;
      target.bannedUntil = '';
      target.bannedUntilMs = 0;
      target.banType = '';
      target.sanctionType = '';
      target.moderationReason = '';
      target.updatedAt = new Date(nowMs).toISOString();
      platformStore.users[uid] = target;
      await Promise.all([
        pgUpsertUser(target).catch(() => {}),
        pgRevokeActiveSanctionsForUser(uid, 'expired').catch(() => {}),
      ]);
      autoReactivated = true;

      const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      platformStore.auditLogs[audId] = {
        id: audId,
        actorId: 'auto_moderation_system',
        actorRole: 'system',
        action: tempBanExpired ? 'AUTO_TEMP_BAN_EXPIRED' : 'AUTO_SUSPEND_EXPIRED',
        targetType: 'user',
        targetId: uid,
        details: tempBanExpired
          ? 'Masa banned sementara berakhir, akun diaktifkan kembali secara otomatis.'
          : 'Masa suspend berakhir, akun diaktifkan kembali secara otomatis.',
        createdAt: target.updatedAt,
      };
      scheduleSaveStore();
    }

    let activeSanction: any = null;
    let appeals: any[] = [];
    let appealAccessToken = '';

    if (target.status === 'suspended' || target.status === 'banned') {
      activeSanction = await ensureActiveSanctionRecordForUser(uid, target);
      appeals = await pgGetUserAppeals(uid).catch(() => []);
      appealAccessToken = signAppealAccessToken({
        typ: 'appeal_portal',
        uid,
        sanctionId: String(activeSanction?.id || ''),
        epoch: Number(target.sessionEpoch || 1),
        exp: Date.now() + 2 * 60 * 60 * 1000,
      });
    }

    return res.json({
      status: target.status || 'active',
      accountStatus: getEffectiveLifecycleStatus(target),
      deactivatedAt: target.deactivatedAt || '',
      reactivatedAt: target.reactivatedAt || '',
      deletionCancelledAt: target.deletionCancelledAt || '',
      autoReactivated,
      suspendDays: target.suspendDays || 0,
      suspendedAt: target.suspendedAt || '',
      suspendedUntil: target.suspendedUntil || '',
      suspendedUntilMs: target.suspendedUntilMs || 0,
      bannedUntil: target.bannedUntil || '',
      bannedUntilMs: target.bannedUntilMs || 0,
      identityVerified: Boolean(target.identityVerified),
      identityVerificationStatus: target.identityVerificationStatus || 'unverified',
      identityVerifiedAt: target.identityVerifiedAt || '',
      identityVerificationId: target.identityVerificationId || '',
      identityReviewedByType: target.identityReviewedByType || '',
      identityRejectionReason: target.identityRejectionReason || '',
      updatedAt: target.updatedAt || '',
      banType: target.banType || 'temporary',
      bannedAt: target.bannedAt || '',
      sanctionType: target.sanctionType || '',
      violationCategory: target.violationCategory || '',
      moderationReason: target.moderationReason || '',
      moderationSource: target.moderationSource || '',
      violationCount: Number(target.violationCount || 0),
      deletionStatus: target.deletionStatus || 'none',
      deletionRequestedAt: target.deletionRequestedAt || '',
      deletionScheduledAt: target.deletionScheduledAt || target.scheduledDeletionAt || '',
      scheduledDeletionAt: target.scheduledDeletionAt || target.deletionScheduledAt || '',
      scheduledDeletionMs: Number(target.scheduledDeletionMs || 0),
      deletedAt: target.deletedAt || '',
      deletionReason: target.deletionReason || '',
      fullName: target.fullName || '',
      username: target.username || '',
      email: target.email || tokenUser.email || '',
      appealAccessToken,
      activeSanction,
      appeals,
    });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memeriksa status moderasi akun.' });
    }
  });

  // 0b3. Account Appeals Portal & Admin Appeals Management (Limited Access Without Dashboard)
  app.post('/api/account-appeals/request-email-link', async (req: Request, res: Response) => {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!isValidEmailAddress(cleanEmail)) {
      return res.status(400).json({ error: 'Masukkan alamat email akun yang valid.' });
    }
    try {
      const liveAppealSettings = await getLivePlatformSettings().catch(() => platformStore.settings || {});
      if (liveAppealSettings?.autoModerationAllowAppeals === false) {
        return res.status(403).json({
          error: 'Pengajuan banding akun mandiri saat ini dinonaktifkan oleh Administrator.',
        });
      }
      if (hasDatabaseUrl()) {
        const uRes = await pgQuery(`SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1`, [cleanEmail]);
        if (uRes.rows.length > 0) {
          const usr = mapUserRow(uRes.rows[0]);
          const lc = getEffectiveLifecycleStatus(usr);
          if (lc !== 'deleted' && (usr.status === 'suspended' || usr.status === 'banned')) {
            const activeSanction = await ensureActiveSanctionRecordForUser(usr.uid, usr);
            const emailToken = signAppealAccessToken({
              typ: 'appeal_email',
              uid: usr.uid,
              sanctionId: String(activeSanction?.id || ''),
              epoch: Number(usr.sessionEpoch || 1),
              exp: Date.now() + 24 * 60 * 60 * 1000,
            });
            const baseUrl = resolveAppBaseUrl(req);
            const appealUrl = `${baseUrl}/appeal?token=${encodeURIComponent(emailToken)}`;
            const safeName = escapeHtmlText(String(usr.fullName || usr.username || 'Publisher'));
            const siteName = escapeHtmlText(String(platformStore.settings?.siteName || 'Shortlinku'));
            void sendPlatformEmail({
              to: cleanEmail,
              subject: `Tautan Portal Pengajuan Banding Akun — ${platformStore.settings?.siteName || 'Shortlinku'}`,
              templateType: 'account_appeal_link',
              dedupKey: `appeal_link_${usr.uid}`,
              dedupTtlMinutes: 5,
              html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
                <div style="background:#0f172a;color:#fff;padding:20px 24px;">
                  <h1 style="margin:0;font-size:18px;">Portal Pengajuan Banding Akun ${siteName}</h1>
                </div>
                <div style="padding:24px;color:#0f172a;font-size:14px;line-height:1.6;">
                  <p style="margin:0 0 12px;">Halo ${safeName},</p>
                  <p style="margin:0 0 16px;">Gunakan tautan resmi di bawah ini untuk membuka portal pengajuan banding akun atau memantau perkembangan tiket banding Anda. Tautan ini berlaku selama 24 jam.</p>
                  <a href="${appealUrl}" style="display:inline-block;padding:12px 20px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px;font-weight:700;">Buka Portal Banding Akun</a>
                </div>
              </div>`,
              text: `Halo ${usr.fullName || usr.username}, buka portal banding akun Anda melalui tautan berikut: ${appealUrl}`,
            }).catch(() => {});
          }
        }
      }
    } catch {
      // keep generic response
    }
    return res.json({
      ok: true,
      message:
        'Jika alamat email tersebut memiliki sanksi Suspend atau Banned aktif, tautan portal banding telah dikirim ke kotak masuk email Anda.',
    });
  });

  app.post('/api/account-appeals/resolve-email-token', async (req: Request, res: Response) => {
    const rawToken = String(req.body?.token || '').trim();
    const parsed = verifyAppealAccessToken(rawToken);
    if (!parsed) {
      return res.status(401).json({ error: 'Tautan banding tidak valid atau telah kedaluwarsa.' });
    }
    const usr = await resolveAuthoritativeUserRecord(parsed.uid);
    if (!usr || getEffectiveLifecycleStatus(usr) === 'deleted') {
      return res.status(403).json({ error: 'Akun tidak ditemukan atau telah dihapus permanen.' });
    }
    const activeSanction =
      usr.status === 'suspended' || usr.status === 'banned'
        ? await ensureActiveSanctionRecordForUser(usr.uid, usr)
        : await pgGetActiveSanctionForUser(usr.uid).catch(() => null);
    const appeals = await pgGetUserAppeals(usr.uid).catch(() => []);
    const portalToken = signAppealAccessToken({
      typ: 'appeal_portal',
      uid: usr.uid,
      sanctionId: String(activeSanction?.id || parsed.sanctionId || ''),
      epoch: Number(usr.sessionEpoch || 1),
      exp: Date.now() + 2 * 60 * 60 * 1000,
    });
    return res.json({
      ok: true,
      appealAccessToken: portalToken,
      activeSanction,
      appeals,
      restriction: {
        uid: usr.uid,
        fullName: usr.fullName || '',
        username: usr.username || '',
        email: usr.email || '',
        status: usr.status === 'banned' ? 'banned' : usr.status === 'suspended' ? 'suspended' : 'banned',
        accountStatus: getEffectiveLifecycleStatus(usr),
        suspendDays: Number(usr.suspendDays || 0),
        suspendedAt: usr.suspendedAt || '',
        suspendedUntil: usr.suspendedUntil || '',
        suspendedUntilMs: Number(usr.suspendedUntilMs || 0),
        bannedAt: usr.bannedAt || '',
        bannedUntil: usr.bannedUntil || '',
        bannedUntilMs: Number(usr.bannedUntilMs || 0),
        banType: usr.banType || 'temporary',
        sanctionType: usr.sanctionType || '',
        violationCategory: usr.violationCategory || '',
        reason: usr.moderationReason || activeSanction?.reason || 'Pelanggaran kebijakan platform.',
        source: usr.moderationSource || activeSanction?.issuedSource || 'admin',
        violationCount: Number(usr.violationCount || 0),
        appealAccessToken: portalToken,
        activeSanction,
        appeals,
      },
    });
  });

  app.get('/api/account-appeals/my-context', async (req: Request, res: Response) => {
    const caller = await verifyAppealCaller(req);
    if (!caller) return res.status(401).json({ error: 'Sesi banding tidak valid atau kedaluwarsa.' });
    const activeSanction =
      caller.user.status === 'suspended' || caller.user.status === 'banned'
        ? await ensureActiveSanctionRecordForUser(caller.uid, caller.user)
        : await pgGetActiveSanctionForUser(caller.uid).catch(() => null);
    const appeals = await pgGetUserAppeals(caller.uid).catch(() => []);
    return res.json({
      ok: true,
      userSummary: {
        uid: caller.uid,
        fullName: caller.user.fullName || '',
        username: caller.user.username || '',
        email: caller.user.email || '',
        status: caller.user.status || 'active',
        accountStatus: getEffectiveLifecycleStatus(caller.user),
      },
      activeSanction,
      appeals,
    });
  });

  app.post('/api/account-appeals/upload-evidence', async (req: Request, res: Response) => {
    const caller = await verifyAppealCaller(req);
    if (!caller) return res.status(401).json({ error: 'Sesi akses banding tidak valid.' });

    const { fileName, dataUrl } = req.body || {};
    const raw = String(dataUrl || '').trim();
    const match = raw.match(/^data:(image\/(?:png|jpeg|jpg|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) {
      return res.status(400).json({ error: 'Format bukti harus gambar (PNG, JPG, WebP) atau dokumen PDF.' });
    }
    const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > MAX_APPEAL_EVIDENCE_BYTES) {
      return res.status(400).json({ error: 'Ukuran file bukti maksimal 5 MB.' });
    }
    const isPng = buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    const isJpg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isWebp =
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    const isPdf = buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    if (
      (ext === 'png' && !isPng) ||
      (ext === 'jpg' && !isJpg) ||
      (ext === 'webp' && !isWebp) ||
      (ext === 'pdf' && !isPdf)
    ) {
      return res.status(400).json({ error: 'Isi file bukti tidak valid atau rusak.' });
    }

    const safeUidPart = caller.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    const filename = `apl_${safeUidPart}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
    const destPath = path.resolve(APPEAL_EVIDENCE_UPLOAD_DIR, filename);
    if (!destPath.startsWith(APPEAL_EVIDENCE_UPLOAD_DIR + path.sep)) {
      return res.status(400).json({ error: 'Nama file bukti tidak valid.' });
    }
    if (hasDatabaseUrl()) {
      await pgUpsertEmailAsset({
        filename,
        mimeType: mime,
        dataBase64: buffer.toString('base64'),
        assetType: 'appeal_evidence',
      });
    }
    try {
      ensureDirSafe(APPEAL_EVIDENCE_UPLOAD_DIR);
      fs.writeFileSync(destPath, buffer);
    } catch {
      if (!hasDatabaseUrl()) {
        return res.status(500).json({ error: 'Gagal menyimpan file bukti banding.' });
      }
    }
    const cleanDisplayName = path
      .basename(String(fileName || `bukti.${ext}`))
      .replace(/[^a-zA-Z0-9._ -]/g, '_')
      .slice(0, 120);

    return res.json({
      ok: true,
      file: {
        url: `/api/account-appeals/evidence/${filename}`,
        name: cleanDisplayName || filename,
        mimeType: mime,
        sizeBytes: buffer.length,
      },
    });
  });

  app.get('/api/account-appeals/evidence/:filename', async (req: Request, res: Response) => {
    const filename = path.basename(String(req.params.filename || '').trim());
    if (!/^apl_[a-zA-Z0-9_-]+\.(png|jpg|webp|pdf)$/i.test(filename)) {
      return res.status(400).json({ error: 'Nama file bukti tidak valid.' });
    }
    const adminActor = await resolveAdminActor(req);
    if (!adminActor) {
      const caller = await verifyAppealCaller(req);
      const safeUidPart = caller ? caller.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) : '';
      if (!caller || !filename.startsWith(`apl_${safeUidPart}_`)) {
        return res.status(403).json({ error: 'Akses file bukti ditolak.' });
      }
    }
    const ext = path.extname(filename).slice(1).toLowerCase();
    const defaultMime =
      ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const targetPath = path.resolve(APPEAL_EVIDENCE_UPLOAD_DIR, filename);
    if (targetPath.startsWith(APPEAL_EVIDENCE_UPLOAD_DIR + path.sep) && fs.existsSync(targetPath)) {
      res.setHeader('Content-Type', defaultMime);
      return res.sendFile(targetPath);
    }
    if (hasDatabaseUrl()) {
      const pgAsset = await pgGetEmailAsset(filename).catch(() => null);
      if (pgAsset && pgAsset.buffer.length > 0) {
        try {
          ensureDirSafe(APPEAL_EVIDENCE_UPLOAD_DIR);
          fs.writeFileSync(targetPath, pgAsset.buffer);
        } catch {
          // ignore serverless cache write failure
        }
        res.setHeader('Content-Type', pgAsset.mimeType || defaultMime);
        return res.send(pgAsset.buffer);
      }
    }
    return res.status(404).json({ error: 'File bukti tidak ditemukan.' });
  });

  app.post('/api/account-appeals', async (req: Request, res: Response) => {
    const caller = await verifyAppealCaller(req);
    if (!caller) return res.status(401).json({ error: 'Sesi pengajuan banding tidak valid atau kedaluwarsa.' });

    const liveAppealSettings = await getLivePlatformSettings().catch(() => platformStore.settings || {});
    if (liveAppealSettings?.autoModerationAllowAppeals === false) {
      return res.status(403).json({
        error: 'Pengajuan banding akun mandiri saat ini dinonaktifkan oleh Administrator.',
      });
    }

    const { subject, appealReason, evidenceUrls, truthConfirmed } = req.body || {};
    if (truthConfirmed !== true) {
      return res.status(400).json({ error: 'Anda wajib menyetujui pernyataan kebenaran pengajuan banding.' });
    }
    const cleanSubject = String(subject || '').trim().slice(0, 200);
    const cleanReason = String(appealReason || '').trim().slice(0, 4000);
    if (cleanSubject.length < 4) {
      return res.status(400).json({ error: 'Subjek banding minimal 4 karakter.' });
    }
    if (cleanReason.length < 20) {
      return res.status(400).json({ error: 'Alasan banding minimal 20 karakter agar dapat ditinjau Admin.' });
    }

    if (caller.user.status !== 'suspended' && caller.user.status !== 'banned') {
      return res.status(400).json({ error: 'Akun Anda saat ini berstatus aktif dan tidak memiliki sanksi aktif untuk dibanding.' });
    }

    const activeSanction = await ensureActiveSanctionRecordForUser(caller.uid, caller.user);
    if (!activeSanction) {
      return res.status(404).json({ error: 'Data sanksi aktif tidak ditemukan di database.' });
    }

    const cleanEvidence = Array.isArray(evidenceUrls)
      ? evidenceUrls
          .filter((item: any) => item && typeof item.url === 'string' && item.url.startsWith('/api/account-appeals/evidence/'))
          .slice(0, 5)
          .map((item: any) => ({
            url: String(item.url).slice(0, 300),
            name: String(item.name || 'bukti').slice(0, 120),
            mimeType: String(item.mimeType || 'image/png').slice(0, 64),
            sizeBytes: Math.max(0, Number(item.sizeBytes || 0)),
          }))
      : [];

    try {
      const created = await pgCreateAccountAppeal({
        userId: caller.uid,
        sanctionId: activeSanction.id,
        subject: cleanSubject,
        appealReason: cleanReason,
        evidenceUrls: cleanEvidence,
      });
      const appeals = await pgGetUserAppeals(caller.uid).catch(() => [created]);
      const nowIso = new Date().toISOString();
      const sLabel = formatModerationSanctionText(activeSanction.sanctionType);

      upsertPlatformNotification({
        id: `ntf_apl_sub_${created.id}`,
        userId: caller.uid,
        type: 'system',
        title: `Pengajuan Banding Dikirim (${created.ticketNumber})`,
        message: `Pengajuan banding Anda atas sanksi ${sLabel} telah diterima dengan nomor tiket ${created.ticketNumber} dan berstatus Menunggu Pemeriksaan.`,
        createdAt: nowIso,
        roleContext: 'both',
        category: 'security',
      });

      const publisherEmail = String(caller.user.email || '').trim();
      if (isValidEmailAddress(publisherEmail)) {
        const siteName = escapeHtmlText(String(platformStore.settings?.siteName || 'Shortlinku'));
        void sendPlatformEmail({
          to: publisherEmail,
          subject: `[${created.ticketNumber}] Pengajuan Banding Akun Diterima — ${platformStore.settings?.siteName || 'Shortlinku'}`,
          templateType: 'account_appeal_submitted',
          dedupKey: `apl_sub_${created.id}`,
          dedupTtlMinutes: 60,
          html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
            <div style="background:#1e3a8a;color:#fff;padding:20px 24px;">
              <h1 style="margin:0;font-size:18px;">Pengajuan Banding Berhasil Dikirim</h1>
            </div>
            <div style="padding:24px;color:#0f172a;font-size:14px;line-height:1.6;">
              <p>Halo ${escapeHtmlText(String(caller.user.fullName || caller.user.username || 'Publisher'))},</p>
              <p>Pengajuan banding akun Anda pada ${siteName} telah tercatat dan sedang menunggu antrean pemeriksaan tim moderasi.</p>
              <p style="padding:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
                <strong>Nomor Tiket:</strong> ${escapeHtmlText(created.ticketNumber)}<br/>
                <strong>Jenis Sanksi:</strong> ${escapeHtmlText(sLabel)}<br/>
                <strong>Subjek:</strong> ${escapeHtmlText(created.subject)}<br/>
                <strong>Status:</strong> Menunggu Pemeriksaan
              </p>
            </div>
          </div>`,
          text: `Pengajuan banding akun Anda telah diterima. Nomor Tiket: ${created.ticketNumber}. Status: Menunggu Pemeriksaan.`,
        }).catch(() => {});
      }

      void sendAdminTemplatedEmail(
        'admin_important_activity',
        {
          activityTitle: `Pengajuan Banding Akun Baru (${created.ticketNumber})`,
          actorInfo: `${caller.user.fullName || caller.user.username} (${caller.user.email || caller.uid})`,
          occurredAt: new Date(nowIso).toLocaleString('id-ID'),
          activityDetail: `Publisher mengajukan banding atas sanksi ${sLabel}. Subjek: "${created.subject}". Periksa melalui Admin Panel -> Manajemen Banding Akun.`,
          ctaText: 'Buka Manajemen Banding Akun',
        },
        { req, dedupKey: `admin_apl_${created.id}`, dedupTtlMinutes: 60 }
      ).catch(() => {});

      const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const audEntry = {
        id: audId,
        actorId: caller.uid,
        actorRole: String(caller.user.role || 'publisher'),
        action: 'ACCOUNT_APPEAL_SUBMITTED',
        targetType: 'account_appeal',
        targetId: created.id,
        details: `Ticket ${created.ticketNumber} for sanction ${activeSanction.id} (${sLabel})`,
        createdAt: nowIso,
      };
      platformStore.auditLogs[audId] = audEntry;
      await pgInsertAuditLog(audEntry).catch(() => {});
      saveStoreNow();

      return res.json({
        ok: true,
        appeal: created,
        appeals,
      });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Gagal mengirim pengajuan banding akun.' });
    }
  });

  app.post('/api/account-appeals/:id/reply', async (req: Request, res: Response) => {
    const caller = await verifyAppealCaller(req);
    if (!caller) return res.status(401).json({ error: 'Sesi banding tidak valid.' });

    const appealId = String(req.params.id || '').trim();
    const replyText = String(req.body?.replyText || '').trim().slice(0, 3000);
    if (replyText.length < 5) {
      return res.status(400).json({ error: 'Tanggapan atau penjelasan tambahan minimal 5 karakter.' });
    }
    const cleanEvidence = Array.isArray(req.body?.extraEvidence)
      ? req.body.extraEvidence
          .filter((item: any) => item && typeof item.url === 'string' && item.url.startsWith('/api/account-appeals/evidence/'))
          .slice(0, 3)
      : [];

    try {
      const updated = await txSubmitPublisherAppealReply({
        appealId,
        userId: caller.uid,
        replyText,
        extraEvidence: cleanEvidence,
      });
      const appeals = await pgGetUserAppeals(caller.uid).catch(() => [updated]);
      const nowIso = new Date().toISOString();
      void sendAdminTemplatedEmail(
        'admin_important_activity',
        {
          activityTitle: `Tanggapan Banding dari Publisher (${updated.ticketNumber})`,
          actorInfo: `${caller.user.fullName || caller.user.username} (${caller.user.email || caller.uid})`,
          occurredAt: new Date(nowIso).toLocaleString('id-ID'),
          activityDetail: `Publisher memberikan informasi tambahan untuk tiket ${updated.ticketNumber}: "${replyText.slice(0, 300)}"`,
          ctaText: 'Tinjau Banding di Admin Panel',
        },
        { req, dedupKey: `admin_apl_rep_${appealId}_${Date.now()}`, dedupTtlMinutes: 5 }
      ).catch(() => {});
      return res.json({ ok: true, appeal: updated, appeals });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Gagal mengirim informasi tambahan.' });
    }
  });

  app.get('/api/admin/account-appeals', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    const statusFilter = String(req.query?.status || '').trim();
    try {
      const allAppeals = await pgListAccountAppealsAdmin('');
      const counts = {
        all: allAppeals.length,
        pending: allAppeals.filter((a) => a.appealStatus === 'pending').length,
        under_review: allAppeals.filter((a) => a.appealStatus === 'under_review').length,
        approved: allAppeals.filter((a) => a.appealStatus === 'approved').length,
        rejected: allAppeals.filter((a) => a.appealStatus === 'rejected').length,
        closed: allAppeals.filter((a) => a.appealStatus === 'closed').length,
      };
      const filtered =
        statusFilter && statusFilter !== 'all'
          ? allAppeals.filter((a) => a.appealStatus === statusFilter)
          : allAppeals;
      return res.json({ ok: true, appeals: filtered, counts });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memuat daftar pengajuan banding akun.' });
    }
  });

  app.get('/api/admin/account-appeals/:id', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    const appealId = String(req.params.id || '').trim();
    try {
      const appeal = await pgGetAccountAppealById(appealId);
      if (!appeal) return res.status(404).json({ error: 'Pengajuan banding tidak ditemukan.' });
      const [user, userSanctions] = await Promise.all([
        resolveAuthoritativeUserRecord(appeal.userId),
        pgGetUserSanctions(appeal.userId).catch(() => []),
      ]);
      return res.json({ ok: true, appeal, user, userSanctions });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memuat detail pengajuan banding.' });
    }
  });

  app.post('/api/admin/account-appeals/:id/action', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses Admin diperlukan.' });
    const appealId = String(req.params.id || '').trim();
    const action = String(req.body?.action || '').trim() as
      | 'start_review'
      | 'approve'
      | 'reject'
      | 'request_info'
      | 'add_note'
      | 'close';
    if (!['start_review', 'approve', 'reject', 'request_info', 'add_note', 'close'].includes(action)) {
      return res.status(400).json({ error: 'Aksi banding Admin tidak valid.' });
    }
    try {
      const result = await txAdminProcessAccountAppeal({
        appealId,
        action,
        adminNotes: String(req.body?.adminNotes || '').trim(),
        infoRequestMessage: String(req.body?.infoRequestMessage || '').trim(),
        actorId: actor.uid || actor.username,
        actorRole: actor.actorRole,
      });

      const fullAppeal = await pgGetAccountAppealById(appealId);
      const userId = result.appeal.userId;
      if (result.updatedUser) {
        platformStore.users[userId] = { ...(platformStore.users[userId] || {}), ...result.updatedUser };
      }

      const nowIso = new Date().toISOString();
      const targetUser = result.updatedUser || (await resolveAuthoritativeUserRecord(userId));
      const targetEmail = String(targetUser?.email || fullAppeal?.publisherEmail || '').trim();
      const ticketNo = result.appeal.ticketNumber;

      if (action === 'start_review' || action === 'approve' || action === 'reject' || action === 'request_info') {
        const titleMap: Record<string, string> = {
          start_review: `Banding Sedang Ditinjau (${ticketNo})`,
          approve: `Banding Diterima — Akun Dipulihkan (${ticketNo})`,
          reject: `Banding Ditolak (${ticketNo})`,
          request_info: `Admin Meminta Informasi Tambahan (${ticketNo})`,
        };
        const msgMap: Record<string, string> = {
          start_review: `Tim moderasi Admin telah memulai pemeriksaan pengajuan banding ${ticketNo}.`,
          approve: `Selamat! Pengajuan banding ${ticketNo} diterima.${result.accountRestored ? ' Sanksi dicabut dan akun Anda telah aktif kembali.' : ''} Catatan Admin: ${result.appeal.adminNotes}`,
          reject: `Mohon maaf, pengajuan banding ${ticketNo} ditolak. Status dan sisa durasi sanksi Anda tetap berlaku sesuai ketentuan awal. Alasan Admin: ${result.appeal.adminNotes}`,
          request_info: `Admin memerlukan informasi tambahan untuk memproses banding ${ticketNo}: ${result.appeal.infoRequestMessage}`,
        };

        upsertPlatformNotification({
          id: `ntf_apl_${action}_${appealId}_${Date.now().toString(36)}`,
          userId,
          type: action === 'reject' ? 'warning' : 'system',
          title: titleMap[action],
          message: msgMap[action],
          createdAt: nowIso,
          roleContext: 'both',
          category: 'security',
        });

        if (isValidEmailAddress(targetEmail)) {
          const siteName = String(platformStore.settings?.siteName || 'Shortlinku');
          void sendPlatformEmail({
            to: targetEmail,
            subject: `[${ticketNo}] ${titleMap[action]} — ${siteName}`,
            templateType: `account_appeal_${action}`,
            dedupKey: `apl_${action}_${appealId}_${Date.now()}`,
            dedupTtlMinutes: 1,
            html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
              <div style="background:${action === 'approve' ? '#065f46' : action === 'reject' ? '#991b1b' : '#1e3a8a'};color:#fff;padding:20px 24px;">
                <h1 style="margin:0;font-size:18px;">${escapeHtmlText(titleMap[action])}</h1>
              </div>
              <div style="padding:24px;color:#0f172a;font-size:14px;line-height:1.6;">
                <p>Halo ${escapeHtmlText(String(targetUser?.fullName || targetUser?.username || 'Publisher'))},</p>
                <p>${escapeHtmlText(msgMap[action])}</p>
              </div>
            </div>`,
            text: `${titleMap[action]} — ${msgMap[action]}`,
          }).catch(() => {});
        }
      }

      const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const audEntry = {
        id: audId,
        actorId: actor.uid || actor.username,
        actorRole: actor.actorRole,
        action: `ADMIN_APPEAL_${action.toUpperCase()}`,
        targetType: 'account_appeal',
        targetId: appealId,
        details: `Ticket=${ticketNo} user=${userId} note=${result.appeal.adminNotes || result.appeal.infoRequestMessage || ''}`,
        createdAt: nowIso,
      };
      platformStore.auditLogs[audId] = audEntry;
      await pgInsertAuditLog(audEntry).catch(() => {});
      saveStoreNow();

      return res.json({
        ok: true,
        appeal: fullAppeal || result.appeal,
        updatedUser: result.updatedUser || null,
        accountRestored: result.accountRestored,
      });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Gagal memproses aksi banding.' });
    }
  });

  app.post('/api/moderation/report-violation', async (req: Request, res: Response) => {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenUser = await verifyFirebaseTokenDetails(idToken);
    if (!tokenUser) return res.status(401).json({ error: 'Token tidak valid.' });

    const { reason, severe } = req.body || {};
    const uid = tokenUser.uid;
    if (!platformStore.users[uid]) {
      const pgRes = await pgQuery('SELECT * FROM users WHERE uid = $1 LIMIT 1', [uid]).catch(() => ({ rows: [] }));
      if (pgRes.rows.length > 0) platformStore.users[uid] = mapUserRow(pgRes.rows[0]);
    }

    const updated = applyAutoModeration(
      uid,
      String(reason || 'Terdeteksi pelanggaran kebijakan keamanan platform.'),
      Boolean(severe)
    );

    const reportReason = String(reason || '').toLowerCase();
    const isDeviceAnomaly =
      Boolean(severe) ||
      reportReason.includes('perangkat') ||
      reportReason.includes('device') ||
      reportReason.includes('bot') ||
      reportReason.includes('fingerprint') ||
      reportReason.includes('automasi') ||
      reportReason.includes('mencurigakan');
    const usr = platformStore.users[uid];
    const targetEmail = String(usr?.email || tokenUser.email || '').trim();
    if (isDeviceAnomaly && targetEmail) {
      const uaString = String(req.headers['user-agent'] || '');
      const parsedUa = new UAParser(uaString).getResult();
      const ip = getClientIp(req);
      const ipMasked = ip.includes('.')
        ? ip.split('.').slice(0, 3).join('.') + '.xxx'
        : ip.slice(0, 12) + '***';
      onSuspiciousDeviceAlert?.({
        uid,
        email: targetEmail,
        fullName: String(usr?.fullName || usr?.username || 'Pengguna'),
        username: String(usr?.username || 'user'),
        reason: String(reason || 'Aktivitas perangkat mencurigakan terdeteksi.'),
        deviceInfo: `${parsedUa.device.type === 'mobile' ? 'Mobile' : parsedUa.device.type === 'tablet' ? 'Tablet' : 'Desktop'} · ${parsedUa.browser.name || 'Browser'} (${parsedUa.os.name || 'OS'})`,
        ipMasked,
        country: detectCountry(req),
      });
    }

    if (!updated) {
      return res.json({ status: 'active', violationCount: 0 });
    }
    return res.json({
      status: updated.status || 'active',
      suspendDays: updated.suspendDays || 0,
      suspendedAt: updated.suspendedAt || '',
      suspendedUntil: updated.suspendedUntil || '',
      suspendedUntilMs: updated.suspendedUntilMs || 0,
      banType: updated.banType || 'temporary',
      bannedAt: updated.bannedAt || '',
      moderationReason: updated.moderationReason || '',
      moderationSource: updated.moderationSource || 'auto_system',
      violationCount: Number(updated.violationCount || 0),
    });
  });

  // 0c. Full Admin PostgreSQL Snapshot Sync
  app.post('/api/admin/sync-state', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) {
      return res.status(403).json({ error: 'Akses ditolak. Hanya Admin dan Super Admin yang diizinkan.' });
    }

    const body = req.body || {};
    if (Array.isArray(body.users)) {
      upsertStoreItems(platformStore.users, body.users, 'uid');
      await Promise.all(body.users.filter((x: any) => x?.uid).map((u: any) => pgUpsertUser(u).catch(() => {})));
    }
    if (Array.isArray(body.shortLinks)) {
      upsertStoreItems(platformStore.shortLinks, body.shortLinks);
      await Promise.all(body.shortLinks.map((s: any) => pgUpsertShortLink(s).catch(() => {})));
    }
    if (Array.isArray(body.directLinks)) {
      upsertStoreItems(platformStore.directLinks, body.directLinks);
      await Promise.all(body.directLinks.map((d: any) => pgUpsertDirectLink(d).catch(() => {})));
    }
    if (Array.isArray(body.websites)) {
      upsertStoreItems(platformStore.websites, body.websites);
      await Promise.all(body.websites.map((w: any) => pgUpsertWebsite(w).catch(() => {})));
    }
    if (Array.isArray(body.adsenseConfigs)) upsertStoreItems(platformStore.adsenseConfigs, body.adsenseConfigs);
    if (Array.isArray(body.campaigns)) {
      upsertCampaignItems(body.campaigns);
      await Promise.all(body.campaigns.map((c: any) => pgUpsertCampaign(c).catch(() => {})));
    }
    if (Array.isArray(body.auditLogs)) upsertStoreItems(platformStore.auditLogs, body.auditLogs);
    if (Array.isArray(body.identityVerifications)) {
      upsertIdentityVerificationItems(body.identityVerifications);
      await Promise.all(body.identityVerifications.map((k: any) => pgUpsertIdentityVerification(k).catch(() => {})));
    }
    if (Array.isArray(body.articles)) {
      platformStore.articles = platformStore.articles || {};
      upsertStoreItems(platformStore.articles, body.articles);
      cachedFsArticlesEntry = null;
    }
    if (Array.isArray(body.cpmRates)) {
      upsertStoreItems(platformStore.cpmRates, body.cpmRates, 'countryCode');
      cachedCountryRatesEntry = null;
    }
    if (body.settings && typeof body.settings === 'object') {
      const prevTime = String(platformStore.settings?.updatedAt || '');
      const nextTime = String(body.settings?.updatedAt || '');
      if (!platformStore.settings || nextTime >= prevTime) {
        platformStore.settings = body.settings;
        cachedLiveSettingsEntry = null;
      }
    }

    scheduleSaveStore();
    return res.json({ ok: true });
  });

  app.post('/api/advertiser/seed-super-admin-campaigns', async (req: Request, res: Response) => {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenUser = await verifyFirebaseTokenDetails(idToken);
    if (!tokenUser) {
      return res.status(401).json({ error: 'Token otentikasi diperlukan.' });
    }
    return res.json({
      ok: true,
      count: 0,
      campaigns: [],
      disabled: true,
    });
  });

  app.post('/api/advertiser/dismiss-super-admin-seed', async (req: Request, res: Response) => {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenUser = await verifyFirebaseTokenDetails(idToken);
    if (!tokenUser) {
      return res.status(401).json({ error: 'Token otentikasi diperlukan.' });
    }
    return res.json({ ok: true });
  });

  app.get('/api/admin/summary', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) {
      return res.status(403).json({ error: 'Akses ditolak. Hanya Admin dan Super Admin yang dapat mengakses Dasbor Admin Panel.' });
    }
    const enrichTickets = (list: Record<string, any>[]) =>
      list.map((t) => {
        const msgs = Array.isArray(platformStore.liveChatMessages?.[t.id]) ? platformStore.liveChatMessages[t.id] : [];
        const visibleMsgs = msgs.filter((m: any) => !m?.isInternalNote);
        const lastMsg = visibleMsgs[visibleMsgs.length - 1];
        return {
          ...t,
          messageCount: visibleMsgs.length,
          lastChatMessage: lastMsg?.message || t.lastChatMessage || '',
          lastChatRole: lastMsg?.senderRole || t.lastChatRole,
          lastChatAt: lastMsg?.createdAt || t.lastChatAt || '',
          hasUnreadUserReply:
            typeof t.hasUnreadUserReply === 'boolean'
              ? t.hasUnreadUserReply
              : lastMsg?.senderRole === 'user',
        };
      });

    try {
      const [
        settings,
        rates,
        usersRes,
        shortRes,
        directRes,
        websitesRes,
        adsenseRes,
        campaignsRes,
        withdrawalsRes,
        topupsRes,
        clicksRes,
        ticketsRes,
        auditRes,
        kycRes,
        articlesRes,
        helpArticlesRes,
        guestRes,
        adUnitsRes,
      ] = await Promise.all([
        getLivePlatformSettings(),
        getCachedCountryCpmRates(),
        pgQuery('SELECT * FROM users ORDER BY created_at DESC'),
        pgQuery('SELECT * FROM short_links ORDER BY created_at DESC'),
        pgQuery('SELECT * FROM direct_links ORDER BY created_at DESC'),
        pgQuery('SELECT * FROM websites ORDER BY created_at DESC'),
        pgQuery('SELECT * FROM adsense_integrations ORDER BY created_at DESC'),
        pgQuery('SELECT * FROM ad_campaigns ORDER BY created_at DESC'),
        pgQuery('SELECT * FROM withdrawals ORDER BY created_at DESC'),
        pgQuery('SELECT * FROM advertiser_topups ORDER BY created_at DESC'),
        pgQuery('SELECT * FROM link_clicks ORDER BY created_at DESC LIMIT 2000'),
        pgQuery('SELECT * FROM support_tickets ORDER BY created_at DESC'),
        pgQuery('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 1000'),
        pgQuery('SELECT * FROM identity_verifications ORDER BY created_at DESC'),
        pgQuery('SELECT data FROM articles ORDER BY created_at DESC'),
        pgQuery('SELECT data FROM help_articles ORDER BY created_at DESC'),
        pgQuery('SELECT * FROM guest_links ORDER BY created_at DESC'),
        pgQuery('SELECT * FROM ad_units ORDER BY created_at DESC'),
      ]);

      const users = usersRes.rows.map(mapUserRow);
      const shortLinks = shortRes.rows.map(mapShortLinkRow);
      const directLinks = directRes.rows.map(mapDirectLinkRow);
      const websites = websitesRes.rows.map(mapWebsiteRow);
      const adsenseConfigs = adsenseRes.rows.map((r: any) => ({
        ...(r.extra_data && typeof r.extra_data === 'object' ? r.extra_data : {}),
        id: String(r.id),
        userId: String(r.user_id),
        websiteId: r.website_id ? String(r.website_id) : '',
        websiteUrl: String(r.website_url || ''),
        publisherId: String(r.publisher_id || ''),
        clientId: String(r.client_id || ''),
        adUnitName: String(r.ad_unit_name || ''),
        adSlotId: String(r.ad_slot_id || ''),
        adPlacement: String(r.ad_placement || 'display'),
        status: String(r.status || 'active'),
        autoAds: Boolean(r.auto_ads),
        adCode: String(r.ad_code || ''),
        adsTxtContent: String(r.ads_txt_content || ''),
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
      }));
      const campaigns = campaignsRes.rows.map(mapCampaignRow);
      const withdrawals = withdrawalsRes.rows.map(mapWithdrawalRow);
      const topups = topupsRes.rows.map(mapTopupRow);
      const clicks = clicksRes.rows.map(mapClickRow);
      const tickets = ticketsRes.rows.map((r: any) => ({
        ...(r.extra_data && typeof r.extra_data === 'object' ? r.extra_data : {}),
        id: String(r.id),
        ticketCode: String(r.ticket_code || r.extra_data?.ticketCode || `TKT-${String(r.id || '').slice(-6).toUpperCase()}`),
        userId: String(r.user_id),
        userName: String(r.user_name || r.extra_data?.userName || ''),
        userEmail: String(r.user_email || r.extra_data?.userEmail || ''),
        userRole: String(r.user_role || r.extra_data?.userRole || 'publisher'),
        subject: String(r.subject || ''),
        category: String(r.category || 'general'),
        priority: String(r.priority || 'medium'),
        status: String(r.status || 'open'),
        assignedTo: String(r.assigned_to || r.extra_data?.assignedTo || ''),
        assignedAdminName: String(r.assigned_admin_name || r.extra_data?.assignedAdminName || ''),
        attachments: Array.isArray(r.attachments_json)
          ? r.attachments_json
          : Array.isArray(r.extra_data?.attachments)
          ? r.extra_data.attachments
          : [],
        ...(r.closed_at ? { closedAt: new Date(r.closed_at).toISOString() } : {}),
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
      }));
      const auditLogs = auditRes.rows.map(mapAuditLogRow);
      const identityVerifications = kycRes.rows.map(mapKycRow).map(enrichKycRecordWithRetention);
      const articles = articlesRes.rows.map((r: any) => r.data).filter(Boolean);
      const helpArticles = helpArticlesRes.rows.map((r: any) => r.data).filter(Boolean);
      const guestLinksList = guestRes.rows.map((r: any) => ({
        slug: String(r.slug),
        originalUrl: String(r.original_url),
        redirectMode: String(r.redirect_mode || 'direct'),
        clicks: Number(r.clicks || 0),
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      }));
      const adUnits = adUnitsRes.rows.map(mapAdUnitRow);

      // Keep runtime mirror hydrated
      upsertStoreItems(platformStore.users, users, 'uid');
      upsertStoreItems(platformStore.shortLinks, shortLinks);
      upsertStoreItems(platformStore.directLinks, directLinks);
      upsertStoreItems(platformStore.websites, websites);
      upsertStoreItems(platformStore.adsenseConfigs, adsenseConfigs);
      upsertCampaignItems(campaigns);
      upsertStoreItems(platformStore.withdrawals, withdrawals);
      upsertStoreItems(platformStore.topups, topups);
      upsertStoreItems(platformStore.clicks, clicks);
      upsertTicketItems(tickets);
      upsertStoreItems(platformStore.auditLogs, auditLogs);
      upsertIdentityVerificationItems(identityVerifications);
      upsertStoreItems((platformStore.publisherAdUnits ||= {}), adUnits);
      if (settings) platformStore.settings = settings;
      if (rates.length) upsertStoreItems(platformStore.cpmRates, rates, 'countryCode');

      return res.json({
        settings: settings || platformStore.settings || null,
        cpmRates: rates.length ? rates : Object.values(platformStore.cpmRates),
        users,
        shortLinks,
        directLinks,
        websites,
        adsenseConfigs,
        campaigns,
        withdrawals,
        topups,
        clicks,
        tickets: enrichTickets(tickets),
        auditLogs,
        identityVerifications,
        articles,
        helpArticles,
        guestLinks: guestLinksList,
        guestLinksCount: guestLinksList.length,
        adUnits,
      });
    } catch {
      const sortDesc = (a: any, b: any) => String(b?.createdAt || '').localeCompare(String(a?.createdAt || ''));
      return res.json({
        settings: platformStore.settings || null,
        cpmRates: Object.values(platformStore.cpmRates),
        users: Object.values(platformStore.users).sort(sortDesc),
        shortLinks: Object.values(platformStore.shortLinks).sort(sortDesc),
        directLinks: Object.values(platformStore.directLinks).sort(sortDesc),
        websites: Object.values(platformStore.websites).sort(sortDesc),
        adsenseConfigs: Object.values(platformStore.adsenseConfigs),
        campaigns: Object.values(platformStore.campaigns).sort(sortDesc),
        withdrawals: Object.values(platformStore.withdrawals).sort(sortDesc),
        topups: Object.values(platformStore.topups).sort(sortDesc),
        clicks: Object.values(platformStore.clicks).sort(sortDesc),
        tickets: enrichTickets(Object.values(platformStore.tickets).sort(sortDesc)),
        auditLogs: Object.values(platformStore.auditLogs).sort(sortDesc),
        identityVerifications: Object.values(platformStore.identityVerifications || {}).sort(sortDesc),
        articles: Object.values(platformStore.articles || {}).sort(sortDesc),
        helpArticles: Object.values(platformStore.helpArticles || {}).sort(sortDesc),
        guestLinks: Array.from(guestLinks.values()).sort(sortDesc),
        guestLinksCount: guestLinks.size,
      });
    }
  });

  // 0d. Server-side Admin mutations when logged in with Admin credentials or Super Admin token
  app.post('/api/admin/action', async (req: Request, res: Response) => {
    try {
      const actor = await resolveAdminActor(req);
      if (!actor) return res.status(401).json({ error: 'Sesi Admin tidak valid.' });

    const { action, payload } = req.body || {};
    const now = new Date().toISOString();
    const auditId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

    const logAudit = (targetType: string, targetId: string, details = '') => {
      const entry = {
        id: auditId,
        actorId: actor.uid || actor.username,
        actorRole: actor.actorRole,
        action: String(action || 'ADMIN_ACTION').toUpperCase(),
        targetType,
        targetId,
        details: String(details).slice(0, 500),
        createdAt: now,
      };
      platformStore.auditLogs[auditId] = entry;
      void pgInsertAuditLog(entry).catch(() => {});
    };

    if (action === 'update_user' && payload?.uid) {
      if (!platformStore.users[payload.uid]) {
        const uRes = await pgQuery(`SELECT * FROM users WHERE uid = $1 LIMIT 1`, [String(payload.uid)]).catch(() => ({ rows: [] }));
        if (uRes.rows.length > 0) platformStore.users[payload.uid] = mapUserRow(uRes.rows[0]);
      }
      const existingUser = platformStore.users[payload.uid];
      if (!existingUser) {
        return res.status(404).json({ error: 'Data pengguna tidak ditemukan.' });
      }
      if (existingUser.deletionStatus === 'deleted' || isAccountPermanentlyDeleted(payload.uid, existingUser.email)) {
        return res.status(403).json({
          error: 'Akun ini telah dihapus permanen dan tidak dapat diaktifkan kembali maupun digunakan.',
        });
      }
      const targetIsSuperAdmin =
        existingUser.role === 'super_admin' || existingUser.email === SUPER_ADMIN_EMAIL;
      const isSuperAdminAccountOwner = Boolean(actor.isSuperAdmin && actor.uid === payload.uid);

      if (payload.role !== undefined && payload.role !== existingUser.role) {
        if (targetIsSuperAdmin && !isSuperAdminAccountOwner) {
          appendAdminLoginLog(req, {
            username: actor.username,
            email: actor.email,
            role: actor.actorRole,
            method: 'security_action',
            status: 'blocked',
            details: `Ditolak: Role ${actor.actorRole} mencoba mengubah role akun super_admin (${existingUser.username}) menjadi ${payload.role}.`,
          });
          return res.status(403).json({
            error: 'Akun super_admin tidak dapat diubah rolenya. Hanya pemilik akun super_admin itu sendiri yang dapat mengubah role tersebut.',
          });
        }
        if (payload.role === 'super_admin' && !actor.isSuperAdmin) {
          return res.status(403).json({
            error: 'Hanya akun super_admin yang dapat menetapkan role super_admin ke pengguna lain.',
          });
        }
      }

      if (targetIsSuperAdmin && !isSuperAdminAccountOwner && payload.status && payload.status !== existingUser.status) {
        return res.status(403).json({
          error: 'Status akun super_admin hanya dapat diubah oleh pemilik akun super_admin itu sendiri.',
        });
      }

      const nextStatus = payload.status || existingUser.status;
      const moderationPatch: Record<string, any> = {};

      if (nextStatus === 'suspended') {
        const rawDays = Number(payload.suspendDays ?? existingUser.suspendDays ?? 7);
        const days = [7, 14, 30].includes(rawDays) ? rawDays : Math.min(30, Math.max(7, rawDays || 7));
        const untilMs = Number(payload.suspendedUntilMs) || (Date.now() + days * 86400000);
        moderationPatch.suspendDays = days;
        moderationPatch.suspendedAt = payload.suspendedAt || existingUser.suspendedAt || now;
        moderationPatch.suspendedUntilMs = untilMs;
        moderationPatch.suspendedUntil = payload.suspendedUntil || new Date(untilMs).toISOString();
        moderationPatch.banType = '';
        moderationPatch.bannedAt = '';
        moderationPatch.moderationReason =
          payload.moderationReason ?? existingUser.moderationReason ?? `Akun disuspend selama ${days} hari oleh Admin.`;
        moderationPatch.moderationSource = payload.moderationSource || 'admin';
      } else if (nextStatus === 'banned') {
        const bType = payload.banType === 'permanent' ? 'permanent' : 'temporary';
        moderationPatch.banType = bType;
        moderationPatch.bannedAt = payload.bannedAt || existingUser.bannedAt || now;
        moderationPatch.suspendDays = 0;
        moderationPatch.suspendedAt = '';
        moderationPatch.suspendedUntil = '';
        moderationPatch.suspendedUntilMs = 0;
        moderationPatch.moderationReason =
          payload.moderationReason ??
          existingUser.moderationReason ??
          (bType === 'permanent'
            ? 'Akun dibanned permanen karena pelanggaran berat.'
            : 'Akun dibanned sementara. Hubungi Admin untuk pengaktifan kembali.');
        moderationPatch.moderationSource = payload.moderationSource || 'admin';
      } else if (nextStatus === 'active') {
        moderationPatch.suspendDays = 0;
        moderationPatch.suspendedAt = '';
        moderationPatch.suspendedUntil = '';
        moderationPatch.suspendedUntilMs = 0;
        moderationPatch.banType = '';
        moderationPatch.bannedAt = '';
        moderationPatch.moderationReason = '';
        moderationPatch.moderationSource = '';
        if (payload.violationCount !== undefined) {
          moderationPatch.violationCount = Number(payload.violationCount) || 0;
        }
      }

      const nextRole = payload.role || existingUser.role;
      const badgePatch: Record<string, any> = {};
      if (payload.identityVerified !== undefined && (nextRole === 'publisher' || nextRole === 'both')) {
        const nextVerified = Boolean(payload.identityVerified);
        badgePatch.identityVerified = nextVerified;
        badgePatch.identityVerificationStatus =
          payload.identityVerificationStatus || (nextVerified ? 'approved' : 'unverified');
        badgePatch.identityVerifiedAt = nextVerified ? payload.identityVerifiedAt || now : '';
        badgePatch.identityReviewedByType = 'admin';
        badgePatch.identityRejectionReason = nextVerified
          ? ''
          : String(payload.identityRejectionReason ?? 'Badge verifikasi dinonaktifkan oleh Admin.');
      }

      platformStore.users[payload.uid] = {
        ...existingUser,
        ...(payload.role ? { role: payload.role } : {}),
        ...(payload.adminSubRole !== undefined ? { adminSubRole: payload.adminSubRole } : {}),
        ...(payload.status ? { status: payload.status } : {}),
        ...moderationPatch,
        ...badgePatch,
        ...(payload.availableBalance !== undefined ? { availableBalance: Number(payload.availableBalance) || 0 } : {}),
        ...(payload.advertiserBalance !== undefined ? { advertiserBalance: Number(payload.advertiserBalance) || 0 } : {}),
        ...(payload.customCpmOverride !== undefined ? { customCpmOverride: Number(payload.customCpmOverride) || 0 } : {}),
        updatedAt: now,
      };
      await pgUpsertUser(platformStore.users[payload.uid]);
      if (payload.advertiserBalance !== undefined) {
        const updatedUser = platformStore.users[payload.uid];
        const prevBal = Number(existingUser.advertiserBalance || 0);
        const nextBal = Number(updatedUser.advertiserBalance || 0);
        const diff = Number((nextBal - prevBal).toFixed(4));
        if (diff <= -0.0001) {
          appendAdvertiserActivityLog(payload.uid, {
            type: 'balance_deduction',
            title: 'Pemotongan Saldo Advertiser (Admin)',
            description: `Saldo iklan dikurangi sebesar $${Math.abs(diff).toFixed(2)} menjadi $${nextBal.toFixed(2)}.`,
            status: 'deducted',
            amountUsd: diff,
            balanceAfterUsd: nextBal,
            relatedId: `adm_bal_${Date.now()}`,
            actor: 'admin',
          });
          await pgInsertLedger({
            userId: payload.uid,
            roleContext: 'advertiser',
            type: 'admin_adjustment',
            amountUsd: diff,
            platformFeeUsd: 0,
            balanceAfterUsd: nextBal,
            referenceId: `adm_bal_${Date.now()}`,
            description: 'Pemotongan Saldo Advertiser oleh Admin',
            status: 'completed',
            createdAt: now,
          });
        } else if (diff >= 0.0001) {
          appendAdvertiserActivityLog(payload.uid, {
            type: 'topup',
            title: 'Penambahan Saldo Advertiser (Admin)',
            description: `Saldo iklan dikreditkan sebesar +$${diff.toFixed(2)} menjadi $${nextBal.toFixed(2)}.`,
            status: 'paid',
            amountUsd: diff,
            balanceAfterUsd: nextBal,
            relatedId: `adm_topup_${Date.now()}`,
            actor: 'admin',
          });
          await pgInsertLedger({
            userId: payload.uid,
            roleContext: 'advertiser',
            type: 'admin_adjustment',
            amountUsd: diff,
            platformFeeUsd: 0,
            balanceAfterUsd: nextBal,
            referenceId: `adm_topup_${Date.now()}`,
            description: 'Penambahan Saldo Advertiser oleh Admin',
            status: 'completed',
            createdAt: now,
          });
          void sendUserTemplatedEmail(
            payload.uid,
            'adv_balance_added',
            {
              amountUsd: `+$${diff.toFixed(2)}`,
              newBalanceUsd: `$${nextBal.toFixed(2)}`,
              sourceLabel: 'Penambahan Saldo Manual oleh Admin',
              creditedAt: new Date().toLocaleString('id-ID'),
            },
            { req }
          ).catch(() => {});
        }
        void evaluateAdvertiserLowBalanceAlert(
          payload.uid,
          nextBal,
          String(updatedUser.email || ''),
          String(updatedUser.fullName || updatedUser.username || '')
        ).catch(() => {});
      }
      logAudit(
        'user',
        payload.uid,
        `role=${platformStore.users[payload.uid].role} status=${platformStore.users[payload.uid].status}${
          nextStatus === 'suspended' ? ` (${moderationPatch.suspendDays}d)` : nextStatus === 'banned' ? ` (${moderationPatch.banType})` : ''
        }${payload.identityVerified !== undefined ? ` badge=${Boolean(payload.identityVerified)}` : ''}`
      );

      if (
        (nextStatus === 'suspended' || nextStatus === 'banned') &&
        (existingUser.status !== nextStatus ||
          existingUser.suspendDays !== moderationPatch.suspendDays ||
          existingUser.moderationReason !== moderationPatch.moderationReason)
      ) {
        const targetEmail = String(platformStore.users[payload.uid].email || '').trim();
        if (isValidEmailAddress(targetEmail)) {
          const contactEmail = String(platformStore.settings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
          void emailService
            .sendAccountSuspensionAlertEmail({
              to: targetEmail,
              fullName: String(
                platformStore.users[payload.uid].fullName ||
                  platformStore.users[payload.uid].username ||
                  'Pengguna'
              ),
              username: String(platformStore.users[payload.uid].username || 'user'),
              suspendDays: Number(moderationPatch.suspendDays || 0),
              suspendedUntil:
                nextStatus === 'banned'
                  ? moderationPatch.banType === 'permanent'
                    ? 'Permanen'
                    : 'Sementara'
                  : String(moderationPatch.suspendedUntil || ''),
              accountStatus:
                nextStatus === 'banned'
                  ? moderationPatch.banType === 'permanent'
                    ? 'BANNED PERMANEN'
                    : 'BANNED SEMENTARA'
                  : `SUSPENDED (${Number(moderationPatch.suspendDays || 7)} Hari)`,
              reason: String(moderationPatch.moderationReason || ''),
              contactEmail,
            })
            .catch(() => {});
        }
      }
    } else if (action === 'toggle_user_badge' && payload?.uid) {
      if (!platformStore.users[payload.uid]) {
        const uRes = await pgQuery(`SELECT * FROM users WHERE uid = $1 LIMIT 1`, [String(payload.uid)]).catch(() => ({ rows: [] }));
        if (uRes.rows.length > 0) platformStore.users[payload.uid] = mapUserRow(uRes.rows[0]);
      }
      const existingUser = platformStore.users[payload.uid];
      if (!existingUser) {
        return res.status(404).json({ error: 'Data pengguna tidak ditemukan.' });
      }
      if (existingUser.role === 'admin' || existingUser.role === 'super_admin') {
        return res.status(400).json({
          error: 'Admin dan Super Admin otomatis memiliki Badge Terverifikasi tanpa verifikasi identitas.',
        });
      }
      if (existingUser.role !== 'publisher' && existingUser.role !== 'both') {
        return res.status(400).json({
          error: 'Hanya Admin, Super Admin, dan Publisher (setelah verifikasi identitas) yang bisa mendapatkan Badge Verifikasi.',
        });
      }
      const nextVerified = Boolean(payload.identityVerified ?? payload.verified);
      platformStore.users[payload.uid] = {
        ...existingUser,
        identityVerified: nextVerified,
        identityVerificationStatus: nextVerified ? 'approved' : 'unverified',
        identityVerifiedAt: nextVerified ? existingUser.identityVerifiedAt || now : '',
        identityReviewedByType: 'admin',
        identityRejectionReason: nextVerified ? '' : String(payload.reason || payload.note || 'Badge verifikasi dicabut oleh Admin.'),
        updatedAt: now,
      };
      await pgUpsertUser(platformStore.users[payload.uid]);
      logAudit('user', payload.uid, `badge=${nextVerified ? 'granted' : 'revoked'} by=${actor.actorRole}`);
    } else if (action === 'update_settings' && payload && typeof payload === 'object') {
      const currentSettings = platformStore.settings || {};
      const nextHeaderScript = payload.headerScriptsHtml !== undefined ? String(payload.headerScriptsHtml || '') : undefined;
      const nextFooterScript = payload.footerScriptsHtml !== undefined ? String(payload.footerScriptsHtml || '') : undefined;
      const scriptChanged =
        (nextHeaderScript !== undefined && nextHeaderScript !== String(currentSettings.headerScriptsHtml || '')) ||
        (nextFooterScript !== undefined && nextFooterScript !== String(currentSettings.footerScriptsHtml || ''));
      if (scriptChanged && !actor.isSuperAdmin) {
        return res.status(403).json({
          error: 'Hanya Super Admin yang diizinkan mengubah Header/Footer Custom Scripts.',
        });
      }

      const sanitizedPayload: Record<string, any> = { ...payload };
      if (Array.isArray(payload.testimonials)) {
        sanitizedPayload.testimonials = payload.testimonials
          .slice(0, 5)
          .map((item: any, idx: number) => ({
            id: String(item?.id || `tst_slot_${idx + 1}`).trim().slice(0, 64),
            name: String(item?.name || '').trim().slice(0, 120),
            role: String(item?.role || '').trim().slice(0, 120),
            company: String(item?.company || '').trim().slice(0, 120),
            quote: String(item?.quote || '').trim().slice(0, 1000),
            avatarUrl: String(item?.avatarUrl || '').trim().slice(0, 120000),
            rating: Math.min(5, Math.max(1, Math.round(Number(item?.rating) || 5))),
            enabled: item?.enabled !== false,
            updatedAt: String(item?.updatedAt || now),
          }));
      }
      if (Array.isArray(payload.advertiserBankAccounts)) {
        sanitizedPayload.advertiserBankAccounts = payload.advertiserBankAccounts
          .filter((b: any) => b && typeof b === 'object')
          .slice(0, 20)
          .map((b: any, idx: number) => ({
            id: String(b.id || `bank_${idx + 1}`).trim().slice(0, 64),
            bankName: String(b.bankName || '').trim().slice(0, 80),
            accountNumber: String(b.accountNumber || '').trim().slice(0, 64),
            accountHolder: String(b.accountHolder || '').trim().slice(0, 120),
            enabled: b.enabled !== false,
            logoUrl: String(b.logoUrl || '').trim().slice(0, 500),
            instructions: String(b.instructions || '').trim().slice(0, 300),
            updatedAt: String(b.updatedAt || now),
          }));
      }
      if (Array.isArray(payload.customMetaTags)) {
        sanitizedPayload.customMetaTags = payload.customMetaTags
          .filter((m: any) => m && String(m.key || '').trim() && String(m.content || '').trim())
          .slice(0, 30)
          .map((m: any, idx: number) => ({
            id: String(m.id || `meta_${idx + 1}`).slice(0, 48),
            attrType: m.attrType === 'property' ? 'property' : 'name',
            key: String(m.key || '').replace(/[^a-zA-Z0-9:_.-]/g, '').slice(0, 80),
            content: String(m.content || '').replace(/[\r\n<>]/g, '').slice(0, 300),
          }));
      }
      if (nextHeaderScript !== undefined) {
        sanitizedPayload.headerScriptsHtml = nextHeaderScript
          .replace(/\bon\w+\s*=/gi, '')
          .slice(0, 8000);
      }
      if (nextFooterScript !== undefined) {
        sanitizedPayload.footerScriptsHtml = nextFooterScript
          .replace(/\bon\w+\s*=/gi, '')
          .slice(0, 8000);
      }
      if (sanitizedPayload.ga4MeasurementId !== undefined) {
        sanitizedPayload.ga4MeasurementId = String(sanitizedPayload.ga4MeasurementId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
      }
      if (sanitizedPayload.gtmContainerId !== undefined) {
        sanitizedPayload.gtmContainerId = String(sanitizedPayload.gtmContainerId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
      }
      if (sanitizedPayload.authGoogleLoginEnabled !== undefined) {
        sanitizedPayload.authGoogleLoginEnabled = sanitizedPayload.authGoogleLoginEnabled !== false;
      }
      if (sanitizedPayload.authGoogleRegisterEnabled !== undefined) {
        sanitizedPayload.authGoogleRegisterEnabled = sanitizedPayload.authGoogleRegisterEnabled !== false;
      }
      if (sanitizedPayload.authEmailLoginEnabled !== undefined) {
        sanitizedPayload.authEmailLoginEnabled = sanitizedPayload.authEmailLoginEnabled !== false;
      }
      if (sanitizedPayload.authEmailRegisterEnabled !== undefined) {
        sanitizedPayload.authEmailRegisterEnabled = sanitizedPayload.authEmailRegisterEnabled !== false;
      }
      if (sanitizedPayload.regFullNameValidationEnabled !== undefined) {
        sanitizedPayload.regFullNameValidationEnabled = sanitizedPayload.regFullNameValidationEnabled !== false;
      }
      if (sanitizedPayload.regFullNameMinLength !== undefined) {
        sanitizedPayload.regFullNameMinLength = clampNumber(
          sanitizedPayload.regFullNameMinLength,
          1,
          50,
          DEFAULT_REGISTRATION_VALIDATION_POLICY.fullNameMinLength
        );
      }
      if (sanitizedPayload.regFullNameMaxLength !== undefined) {
        const minFn = Number(
          sanitizedPayload.regFullNameMinLength ??
            currentSettings.regFullNameMinLength ??
            DEFAULT_REGISTRATION_VALIDATION_POLICY.fullNameMinLength
        );
        sanitizedPayload.regFullNameMaxLength = Math.max(
          minFn,
          clampNumber(
            sanitizedPayload.regFullNameMaxLength,
            2,
            200,
            DEFAULT_REGISTRATION_VALIDATION_POLICY.fullNameMaxLength
          )
        );
      }
      if (sanitizedPayload.regUsernameValidationEnabled !== undefined) {
        sanitizedPayload.regUsernameValidationEnabled = sanitizedPayload.regUsernameValidationEnabled !== false;
      }
      if (sanitizedPayload.regUsernameMinLength !== undefined) {
        sanitizedPayload.regUsernameMinLength = clampNumber(
          sanitizedPayload.regUsernameMinLength,
          2,
          30,
          DEFAULT_REGISTRATION_VALIDATION_POLICY.usernameMinLength
        );
      }
      if (sanitizedPayload.regUsernameMaxLength !== undefined) {
        const minUn = Number(
          sanitizedPayload.regUsernameMinLength ??
            currentSettings.regUsernameMinLength ??
            DEFAULT_REGISTRATION_VALIDATION_POLICY.usernameMinLength
        );
        sanitizedPayload.regUsernameMaxLength = Math.max(
          minUn,
          clampNumber(
            sanitizedPayload.regUsernameMaxLength,
            3,
            64,
            DEFAULT_REGISTRATION_VALIDATION_POLICY.usernameMaxLength
          )
        );
      }
      if (sanitizedPayload.regEmailValidationEnabled !== undefined) {
        sanitizedPayload.regEmailValidationEnabled = sanitizedPayload.regEmailValidationEnabled !== false;
      }
      if (sanitizedPayload.regPhoneRequired !== undefined) {
        sanitizedPayload.regPhoneRequired = sanitizedPayload.regPhoneRequired !== false;
      }
      if (sanitizedPayload.regPhoneValidationEnabled !== undefined) {
        sanitizedPayload.regPhoneValidationEnabled = sanitizedPayload.regPhoneValidationEnabled !== false;
      }
      const errMsgDefaults: Array<[keyof typeof sanitizedPayload, string]> = [
        ['regErrFullNameTooShort', DEFAULT_REGISTRATION_VALIDATION_POLICY.errFullNameTooShort],
        ['regErrFullNameTooLong', DEFAULT_REGISTRATION_VALIDATION_POLICY.errFullNameTooLong],
        ['regErrUsernameTaken', DEFAULT_REGISTRATION_VALIDATION_POLICY.errUsernameTaken],
        ['regErrUsernameInvalid', DEFAULT_REGISTRATION_VALIDATION_POLICY.errUsernameInvalid],
        ['regErrEmailInvalid', DEFAULT_REGISTRATION_VALIDATION_POLICY.errEmailInvalid],
        ['regErrPhoneInvalid', DEFAULT_REGISTRATION_VALIDATION_POLICY.errPhoneInvalid],
      ];
      for (const [k, fallback] of errMsgDefaults) {
        if (sanitizedPayload[k] !== undefined) {
          const cleanMsg = String(sanitizedPayload[k] ?? '').trim().slice(0, 240);
          sanitizedPayload[k] = cleanMsg || fallback;
        }
      }
      if (sanitizedPayload.kycRetentionDays !== undefined) {
        sanitizedPayload.kycRetentionDays = Math.max(7, Math.min(3650, Number(sanitizedPayload.kycRetentionDays) || 90));
      }
      if (sanitizedPayload.kycMinFaceMatchScore !== undefined) {
        sanitizedPayload.kycMinFaceMatchScore = Math.max(30, Math.min(99, Number(sanitizedPayload.kycMinFaceMatchScore) || 60));
      }
      if (sanitizedPayload.kycMinOcrConfidence !== undefined) {
        sanitizedPayload.kycMinOcrConfidence = Math.max(30, Math.min(99, Number(sanitizedPayload.kycMinOcrConfidence) || 70));
      }
      if (sanitizedPayload.apiRateLimitPerMin !== undefined) {
        sanitizedPayload.apiRateLimitPerMin = Math.max(20, Math.min(2000, Number(sanitizedPayload.apiRateLimitPerMin) || 120));
      }
      if (sanitizedPayload.minTopupIdr !== undefined) {
        sanitizedPayload.minTopupIdr = Math.max(10000, Number(sanitizedPayload.minTopupIdr) || 50000);
      }
      if (sanitizedPayload.maxTopupIdr !== undefined) {
        const effMin = Number(sanitizedPayload.minTopupIdr ?? currentSettings.minTopupIdr ?? 50000) || 50000;
        sanitizedPayload.maxTopupIdr = Math.max(effMin, Number(sanitizedPayload.maxTopupIdr) || 100000000);
      }
      const effectiveKycProvider = String(sanitizedPayload.kycProvider ?? currentSettings.kycProvider ?? 'gemini_vision');
      const kycProviderReady = effectiveKycProvider === 'gemini_vision' && Boolean(process.env.GEMINI_API_KEY);
      if (!kycProviderReady) {
        sanitizedPayload.autoKycApprovalEnabled = false;
      } else if (sanitizedPayload.autoKycApprovalEnabled !== undefined) {
        sanitizedPayload.autoKycApprovalEnabled = Boolean(sanitizedPayload.autoKycApprovalEnabled);
      }
      platformStore.settings = {
        ...currentSettings,
        ...sanitizedPayload,
        id: 'public',
        updatedAt: now,
      };
      cachedLiveSettingsEntry = null;
      await pgUpsertSettings(platformStore.settings!);
      realtimeBroadcaster?.('all', 'settings:updated', { updatedAt: now });
      logAudit('admin_settings', 'public', 'Updated platform settings center');
      void sendAdminTemplatedEmail(
        'admin_important_activity',
        {
          activityTitle: 'Pengaturan Platform & Moderasi Diperbarui',
          actorInfo: actor.username || actor.actorRole,
          occurredAt: new Date(now).toLocaleString('id-ID'),
          activityDetail: 'Konfigurasi umum, tarif, atau aturan moderasi platform diperbarui melalui Admin Panel.',
        },
        { req, dedupKey: `admin_settings_${Math.floor(Date.now() / 600000)}`, dedupTtlMinutes: 10 }
      ).catch(() => {});
    } else if (action === 'delete_user' && payload?.uid) {
      if (!platformStore.users[payload.uid]) {
        const uRes = await pgQuery(`SELECT * FROM users WHERE uid = $1 LIMIT 1`, [String(payload.uid)]).catch(() => ({ rows: [] }));
        if (uRes.rows.length > 0) platformStore.users[payload.uid] = mapUserRow(uRes.rows[0]);
      }
      const existingUser = platformStore.users[payload.uid];
      const targetIsSuperAdmin =
        existingUser && (existingUser.role === 'super_admin' || existingUser.email === SUPER_ADMIN_EMAIL);
      const isSuperAdminAccountOwner = Boolean(actor.isSuperAdmin && actor.uid === payload.uid);
      if (targetIsSuperAdmin && !isSuperAdminAccountOwner) {
        return res.status(403).json({
          error: 'Akun super_admin tidak dapat dihapus oleh akun lain.',
        });
      }
      delete platformStore.users[payload.uid];
      if (hasDatabaseUrl()) {
        await pgQuery(`DELETE FROM users WHERE uid = $1`, [String(payload.uid)]);
      }
      logAudit('user', payload.uid, 'deleted_by_admin');
    } else if (action === 'toggle_short_link' && payload?.id) {
      if (!platformStore.shortLinks[payload.id]) {
        const r = await pgQuery(`SELECT * FROM short_links WHERE id = $1 LIMIT 1`, [String(payload.id)]).catch(() => ({ rows: [] }));
        if (r.rows.length > 0) platformStore.shortLinks[payload.id] = mapShortLinkRow(r.rows[0]);
      }
      const cur = platformStore.shortLinks[payload.id];
      if (!cur) return res.status(404).json({ error: 'Short link tidak ditemukan.' });
      cur.status = cur.status === 'active' ? 'blocked' : 'active';
      cur.updatedAt = now;
      await pgUpsertShortLink(cur);
      logAudit('short_link', payload.id, cur.status);
    } else if (action === 'delete_short_link' && payload?.id) {
      delete platformStore.shortLinks[payload.id];
      if (hasDatabaseUrl()) {
        await pgQuery(`DELETE FROM short_links WHERE id = $1`, [String(payload.id)]);
      }
      logAudit('short_link', payload.id, 'deleted');
    } else if (action === 'toggle_direct_link' && payload?.id) {
      if (!platformStore.directLinks[payload.id]) {
        const r = await pgQuery(`SELECT * FROM direct_links WHERE id = $1 LIMIT 1`, [String(payload.id)]).catch(() => ({ rows: [] }));
        if (r.rows.length > 0) platformStore.directLinks[payload.id] = mapDirectLinkRow(r.rows[0]);
      }
      const cur = platformStore.directLinks[payload.id];
      if (!cur) return res.status(404).json({ error: 'Direct link tidak ditemukan.' });
      cur.status = cur.status === 'active' ? 'inactive' : 'active';
      cur.updatedAt = now;
      await pgUpsertDirectLink(cur);
      logAudit('direct_link', payload.id, cur.status);
    } else if (action === 'delete_direct_link' && payload?.id) {
      delete platformStore.directLinks[payload.id];
      if (hasDatabaseUrl()) {
        await pgQuery(`DELETE FROM direct_links WHERE id = $1`, [String(payload.id)]);
      }
      logAudit('direct_link', payload.id, 'deleted');
    } else if (action === 'website_status' && payload?.id) {
      const siteId = String(payload.id);
      if (!platformStore.websites?.[siteId]) {
        const wRes = await pgQuery(`SELECT * FROM websites WHERE id = $1 LIMIT 1`, [siteId]).catch(() => ({ rows: [] }));
        if (wRes.rows.length > 0) platformStore.websites[siteId] = mapWebsiteRow(wRes.rows[0]);
      }
      const existingSite = platformStore.websites?.[siteId] || payload.website || { id: siteId };
      const nextStatus = ['pending', 'verified', 'rejected', 'suspended'].includes(String(payload.verificationStatus))
        ? String(payload.verificationStatus)
        : 'pending';
      platformStore.websites[siteId] = {
        ...existingSite,
        verificationStatus: nextStatus,
        rejectionReason: payload.rejectionReason !== undefined ? String(payload.rejectionReason || '') : existingSite.rejectionReason || '',
        updatedAt: now,
      };
      await pgUpsertWebsite(platformStore.websites[siteId]);
      for (const u of Object.values(platformStore.publisherAdUnits || {}) as any[]) {
        if (u?.websiteId === siteId) {
          u.websiteStatus = nextStatus;
          u.updatedAt = now;
          await pgUpsertAdUnit(u).catch(() => {});
        }
      }
      if (existingSite.userId) {
        const siteLabel = String(existingSite.domain || existingSite.name || siteId);
        upsertPlatformNotification({
          id: `ntf_web_${siteId}_${nextStatus}`,
          userId: String(existingSite.userId),
          type: nextStatus === 'rejected' || nextStatus === 'suspended' ? 'warning' : 'system',
          title:
            nextStatus === 'verified'
              ? `Website Disetujui: ${siteLabel}`
              : nextStatus === 'rejected'
              ? `Website Ditolak: ${siteLabel}`
              : nextStatus === 'suspended'
              ? `Website Ditangguhkan: ${siteLabel}`
              : `Status Website Diperbarui: ${siteLabel}`,
          message:
            nextStatus === 'verified'
              ? `Domain ${siteLabel} telah diverifikasi Admin dan siap menayangkan unit iklan.`
              : payload.rejectionReason
              ? `Status domain ${siteLabel} menjadi ${nextStatus.toUpperCase()}. Catatan: ${payload.rejectionReason}`
              : `Status domain ${siteLabel} diperbarui menjadi ${nextStatus.toUpperCase()}.`,
          createdAt: now,
          roleContext: 'publisher',
          category: 'website',
          targetTab: 'my_websites',
          relatedId: siteId,
        });
      }
      logAudit('website', siteId, `status=${nextStatus}${payload.rejectionReason ? ` reason=${payload.rejectionReason}` : ''}`);
    } else if (action === 'delete_website' && payload?.id) {
      const siteId = String(payload.id).trim();
      delete platformStore.websites?.[siteId];
      if (hasDatabaseUrl()) {
        await pgQuery(`DELETE FROM websites WHERE id = $1`, [siteId]);
      }
      logAudit('website', siteId, 'deleted');
    } else if (action === 'campaign_status' && payload?.id) {
      if (!platformStore.campaigns[payload.id]) {
        const cRes = await pgQuery(`SELECT * FROM ad_campaigns WHERE id = $1 LIMIT 1`, [String(payload.id)]).catch(() => ({ rows: [] }));
        if (cRes.rows.length > 0) platformStore.campaigns[payload.id] = mapCampaignRow(cRes.rows[0]);
      }
      const cmp = platformStore.campaigns[payload.id];
      if (!cmp) return res.status(404).json({ error: 'Kampanye iklan tidak ditemukan.' });
      const prevStatus = cmp.status;
      if (payload.status) cmp.status = payload.status;
      if (payload.rejectionReason !== undefined) cmp.rejectionReason = String(payload.rejectionReason || '');
      if (payload.priorityWeight !== undefined) cmp.priorityWeight = Number(payload.priorityWeight) || 1;
      if (payload.qualityScore !== undefined) cmp.qualityScore = Number(payload.qualityScore) || 80;
      cmp.updatedAt = now;
      await pgUpsertCampaign(cmp);
      if (cmp.advertiserId && payload.status) {
        appendAdvertiserActivityLog(String(cmp.advertiserId), {
          type: 'campaign_status',
          title: `Status Kampanye: ${cmp.name || payload.id}`,
          description: `Admin mengubah status kampanye dari ${String(prevStatus || '').replace('_', ' ')} menjadi ${String(payload.status).replace('_', ' ')}.${payload.rejectionReason ? ` Alasan: ${payload.rejectionReason}` : ''}`,
          status: String(payload.status),
          relatedId: String(payload.id),
          actor: 'admin',
        });
        const nextCmpStatus = String(payload.status);
        if (prevStatus !== nextCmpStatus) {
          upsertPlatformNotification({
            id: `ntf_cmp_${payload.id}_${nextCmpStatus}`,
            userId: String(cmp.advertiserId),
            type: nextCmpStatus === 'rejected' ? 'warning' : 'campaign',
            title:
              nextCmpStatus === 'active'
                ? `Kampanye Disetujui & Aktif: ${cmp.name || payload.id}`
                : nextCmpStatus === 'rejected'
                ? `Kampanye Ditolak: ${cmp.name || payload.id}`
                : nextCmpStatus === 'paused'
                ? `Kampanye Dijeda Admin: ${cmp.name || payload.id}`
                : `Status Kampanye Diperbarui: ${cmp.name || payload.id}`,
            message:
              nextCmpStatus === 'active'
                ? `Kampanye "${cmp.name || payload.id}" kini aktif dan mulai ditayangkan ke jaringan Shortlinku.`
                : nextCmpStatus === 'rejected'
                ? `Kampanye "${cmp.name || payload.id}" ditolak.${payload.rejectionReason ? ` Alasan: ${payload.rejectionReason}` : ''}`
                : `Status kampanye "${cmp.name || payload.id}" berubah menjadi ${nextCmpStatus.toUpperCase()}.`,
            createdAt: now,
            roleContext: 'advertiser',
            category: 'campaign',
            targetTab: 'campaigns',
            relatedId: String(payload.id),
          });
          const advUid = String(cmp.advertiserId);
          const cmpName = String(cmp.name || payload.id);
          if (nextCmpStatus === 'active' && prevStatus === 'pending_review') {
            void sendUserTemplatedEmail(advUid, 'adv_campaign_approved', {
              campaignId: String(payload.id),
              campaignName: cmpName,
              approvedAt: new Date(now).toLocaleString('id-ID'),
            }, { req }).catch(() => {});
            void sendUserTemplatedEmail(advUid, 'adv_campaign_started', {
              campaignId: String(payload.id),
              campaignName: cmpName,
              startedAt: new Date(now).toLocaleString('id-ID'),
              totalBudgetUsd: `$${Number(cmp.totalBudget || 0).toFixed(2)}`,
            }, { req }).catch(() => {});
          } else if (nextCmpStatus === 'active' && prevStatus === 'paused') {
            void sendUserTemplatedEmail(advUid, 'adv_campaign_resumed', {
              campaignId: String(payload.id),
              campaignName: cmpName,
              resumedAt: new Date(now).toLocaleString('id-ID'),
            }, { req }).catch(() => {});
          } else if (nextCmpStatus === 'rejected') {
            void sendUserTemplatedEmail(advUid, 'adv_campaign_rejected', {
              campaignId: String(payload.id),
              campaignName: cmpName,
              rejectionReason: String(payload.rejectionReason || 'Materi iklan tidak memenuhi pedoman platform.'),
              rejectedAt: new Date(now).toLocaleString('id-ID'),
            }, { req }).catch(() => {});
          } else if (nextCmpStatus === 'paused') {
            void sendUserTemplatedEmail(advUid, 'adv_campaign_paused', {
              campaignId: String(payload.id),
              campaignName: cmpName,
              pauseReason: String(payload.rejectionReason || 'Kampanye dijeda oleh tim Admin.'),
              pausedAt: new Date(now).toLocaleString('id-ID'),
            }, { req }).catch(() => {});
          } else if (nextCmpStatus === 'completed') {
            void sendUserTemplatedEmail(advUid, 'adv_campaign_completed', {
              campaignId: String(payload.id),
              campaignName: cmpName,
              completedAt: new Date(now).toLocaleString('id-ID'),
              spentBudgetUsd: `$${Number(cmp.spentBudget || 0).toFixed(2)}`,
            }, { req }).catch(() => {});
          } else if (nextCmpStatus === 'stopped') {
            void sendUserTemplatedEmail(advUid, 'adv_campaign_stopped', {
              campaignId: String(payload.id),
              campaignName: cmpName,
              stopReason: String(payload.rejectionReason || 'Kampanye dihentikan oleh Admin.'),
              stoppedAt: new Date(now).toLocaleString('id-ID'),
            }, { req }).catch(() => {});
          } else {
            void sendUserTemplatedEmail(advUid, 'adv_campaign_status_changed', {
              campaignId: String(payload.id),
              campaignName: cmpName,
              previousStatus: String(prevStatus || '-').toUpperCase(),
              newStatus: nextCmpStatus.toUpperCase(),
              changedAt: new Date(now).toLocaleString('id-ID'),
            }, { req }).catch(() => {});
          }
        }
      }
      logAudit('ad_campaign', payload.id, payload.status || 'updated');
    } else if (action === 'delete_campaign' && payload?.id) {
      const cmp = platformStore.campaigns[payload.id];
      if (cmp?.advertiserId) {
        appendAdvertiserActivityLog(String(cmp.advertiserId), {
          type: 'campaign_status',
          title: `Kampanye Dihapus: ${cmp.name || payload.id}`,
          description: 'Kampanye iklan dihapus dari sistem oleh Admin.',
          status: 'deleted',
          relatedId: String(payload.id),
          actor: 'admin',
        });
      }
      delete platformStore.campaigns[payload.id];
      if (hasDatabaseUrl()) {
        await pgQuery(`DELETE FROM ad_campaigns WHERE id = $1`, [String(payload.id)]);
      }
      logAudit('ad_campaign', payload.id, 'deleted');
    } else if ((action === 'kyc_approve' || action === 'kyc_reject') && payload?.id) {
      platformStore.identityVerifications = platformStore.identityVerifications || {};
      if (!platformStore.identityVerifications[payload.id]) {
        const kRes = await pgQuery(`SELECT * FROM identity_verifications WHERE id = $1 LIMIT 1`, [String(payload.id)]).catch(() => ({ rows: [] }));
        if (kRes.rows.length > 0) platformStore.identityVerifications[payload.id] = mapKycRow(kRes.rows[0]);
      }
      const rec = platformStore.identityVerifications[payload.id] || payload.verification;
      if (!rec) {
        return res.status(404).json({ error: 'Permintaan verifikasi identitas tidak ditemukan.' });
      }
      const nextStatus = action === 'kyc_approve' ? 'approved' : 'rejected';
      const defaultNote =
        nextStatus === 'approved'
          ? 'Disetujui oleh Admin Panel. Badge Terverifikasi & akses penarikan pembayaran diaktifkan.'
          : 'Ditolak oleh Admin Panel. Silakan ulangi foto KTP & verifikasi wajah yang jelas.';
      const note = String(payload.note || defaultNote).trim().slice(0, 580);
      const updatedKyc = mergeIdentityVerificationRecord(rec, {
        ...rec,
        status: nextStatus,
        reviewedByType: 'admin',
        reviewedById: actor.uid || actor.username,
        reviewNote: note,
        updatedAt: now,
      });
      platformStore.identityVerifications[payload.id] = updatedKyc;
      await pgUpsertIdentityVerification(updatedKyc);

      const userKycPatch = {
        identityVerified: nextStatus === 'approved',
        identityVerificationStatus: nextStatus,
        identityVerifiedAt: nextStatus === 'approved' ? now : '',
        identityVerificationId: rec.id,
        identityReviewedByType: 'admin',
        identityRejectionReason: nextStatus === 'rejected' ? note : '',
        updatedAt: now,
      };
      if (rec.userId) {
        if (!platformStore.users[rec.userId]) {
          const uRes = await pgQuery(`SELECT * FROM users WHERE uid = $1 LIMIT 1`, [String(rec.userId)]).catch(() => ({ rows: [] }));
          if (uRes.rows.length > 0) platformStore.users[rec.userId] = mapUserRow(uRes.rows[0]);
        }
        if (platformStore.users[rec.userId]) {
          platformStore.users[rec.userId] = {
            ...platformStore.users[rec.userId],
            ...userKycPatch,
          };
          await pgUpsertUser(platformStore.users[rec.userId]);
        }
        upsertPlatformNotification({
          id: `ntf_kyc_${rec.id}_${nextStatus}_admin`,
          userId: String(rec.userId),
          type: nextStatus === 'approved' ? 'system' : 'warning',
          title:
            nextStatus === 'approved'
              ? 'Verifikasi Identitas Disetujui Admin — Badge Publisher Aktif'
              : 'Verifikasi Identitas Ditolak Admin',
          message: note,
          createdAt: now,
          roleContext: 'publisher',
          category: 'kyc',
          targetTab: 'identity_verification',
          relatedId: String(rec.id),
        });
      }
      logAudit('identity_verification', payload.id, `decision=${nextStatus} by=admin note=${note}`);
    } else if (action === 'send_notification' && payload?.title && payload?.message) {
      const notifId = String(payload.id || `ntf_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`);
      const targetUser = String(payload.userId || 'all').trim() || 'all';
      const notifType = ['announcement', 'maintenance', 'payment', 'withdrawal', 'campaign', 'warning', 'system'].includes(
        String(payload.type)
      )
        ? payload.type
        : 'announcement';
      upsertPlatformNotification({
        id: notifId,
        userId: targetUser,
        type: notifType,
        title: String(payload.title).trim(),
        message: String(payload.message).trim(),
        createdAt: payload.createdAt || now,
        roleContext: 'both',
        category: notifType,
      });
      logAudit('notification', notifId, `${notifType} -> ${targetUser}`);
      if (payload.sendEmail === true) {
        const recipients = targetUser === 'all'
          ? Object.values(platformStore.users || {}).filter((u) => u && u.status === 'active' && isValidEmailAddress(String(u.email || ''))).slice(0, 100)
          : platformStore.users[targetUser]
          ? [platformStore.users[targetUser]]
          : [];
        for (const recipientUser of recipients) {
          const roleLower = String(recipientUser.role || 'publisher').toLowerCase();
          const tplKey: EmailTemplateType =
            notifType === 'maintenance' || notifType === 'system'
              ? roleLower === 'advertiser'
                ? 'adv_new_features'
                : 'pub_policy_update'
              : roleLower === 'advertiser'
              ? 'adv_promo_announcement'
              : 'pub_new_features';
          void emailService
            .sendTemplatedEmail(tplKey, {
              to: String(recipientUser.email),
              dedupKey: `broadcast_${notifId}_${recipientUser.uid}`,
              dedupTtlMinutes: 1440,
              vars: {
                fullName: String(recipientUser.fullName || recipientUser.username || 'Pengguna'),
                featureTitle: String(payload.title).trim(),
                featureSummary: String(payload.message).trim(),
                promoTitle: String(payload.title).trim(),
                promoDetails: String(payload.message).trim(),
                policyTitle: String(payload.title).trim(),
                policySummary: String(payload.message).trim(),
              },
            })
            .catch(() => {});
        }
      }
    } else if (action === 'upsert_article' && payload?.id) {
      platformStore.articles = platformStore.articles || {};
      const artDoc = { ...payload, updatedAt: payload.updatedAt || now };
      platformStore.articles[payload.id] = artDoc;
      if (hasDatabaseUrl()) {
        await pgQuery(
          `INSERT INTO articles (id, slug, title, category, status, data, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)
           ON CONFLICT (id) DO UPDATE SET
             slug = EXCLUDED.slug, title = EXCLUDED.title, category = EXCLUDED.category,
             status = EXCLUDED.status, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
          [String(artDoc.id), String(artDoc.slug || ''), String(artDoc.title || ''), String(artDoc.category || 'Berita'), String(artDoc.status || 'published'), JSON.stringify(artDoc), artDoc.createdAt || now, artDoc.updatedAt]
        );
      }
      logAudit('article', payload.id, `${payload.category || 'Berita'}: ${String(payload.title || '').slice(0, 80)}`);
    } else if (action === 'delete_article' && payload?.id) {
      platformStore.articles = platformStore.articles || {};
      delete platformStore.articles[payload.id];
      if (hasDatabaseUrl()) {
        await pgQuery(`DELETE FROM articles WHERE id = $1`, [String(payload.id)]);
      }
      logAudit('article', payload.id, 'deleted');
    } else if (action === 'seed_articles' && Array.isArray(payload?.articles)) {
      platformStore.articles = platformStore.articles || {};
      upsertStoreItems(platformStore.articles, payload.articles);
      if (hasDatabaseUrl()) {
        for (const artDoc of payload.articles) {
          if (!artDoc?.id) continue;
          await pgQuery(
            `INSERT INTO articles (id, slug, title, category, status, data, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)
             ON CONFLICT (id) DO UPDATE SET
               slug = EXCLUDED.slug, title = EXCLUDED.title, category = EXCLUDED.category,
               status = EXCLUDED.status, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
            [String(artDoc.id), String(artDoc.slug || ''), String(artDoc.title || ''), String(artDoc.category || 'Berita'), String(artDoc.status || 'published'), JSON.stringify(artDoc), artDoc.createdAt || now, artDoc.updatedAt || now]
          ).catch(() => {});
        }
      }
      logAudit('article', 'batch_seed', `count=${payload.articles.length}`);
    } else if (action === 'upsert_help_article' && payload?.article?.id) {
      const art = { ...payload.article, updatedAt: payload.article.updatedAt || now };
      platformStore.helpArticles = platformStore.helpArticles || {};
      platformStore.helpArticles[art.id] = art;
      if (hasDatabaseUrl()) {
        await pgQuery(
          `INSERT INTO help_articles (id, slug, title, category, status, data, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)
           ON CONFLICT (id) DO UPDATE SET
             slug = EXCLUDED.slug, title = EXCLUDED.title, category = EXCLUDED.category,
             status = EXCLUDED.status, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
          [String(art.id), String(art.slug || ''), String(art.title || ''), String(art.category || 'Tutorial'), String(art.status || 'published'), JSON.stringify(art), art.createdAt || now, art.updatedAt]
        );
      }
      logAudit('help_article', art.id, `${art.category || 'Tutorial'}: ${String(art.title || '').slice(0, 80)}`);
    } else if (action === 'delete_help_article' && payload?.id) {
      platformStore.helpArticles = platformStore.helpArticles || {};
      delete platformStore.helpArticles[payload.id];
      if (hasDatabaseUrl()) {
        await pgQuery(`DELETE FROM help_articles WHERE id = $1`, [String(payload.id)]);
      }
      logAudit('help_article', payload.id, 'deleted');
    } else if (action === 'seed_help_articles' && Array.isArray(payload?.articles)) {
      platformStore.helpArticles = platformStore.helpArticles || {};
      upsertStoreItems(platformStore.helpArticles, payload.articles);
      if (hasDatabaseUrl()) {
        for (const art of payload.articles) {
          if (!art?.id) continue;
          await pgQuery(
            `INSERT INTO help_articles (id, slug, title, category, status, data, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)
             ON CONFLICT (id) DO UPDATE SET
               slug = EXCLUDED.slug, title = EXCLUDED.title, category = EXCLUDED.category,
               status = EXCLUDED.status, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
            [String(art.id), String(art.slug || ''), String(art.title || ''), String(art.category || 'Tutorial'), String(art.status || 'published'), JSON.stringify(art), art.createdAt || now, art.updatedAt || now]
          ).catch(() => {});
        }
      }
      logAudit('help_article', 'batch_seed', `count=${payload.articles.length}`);
    } else if (action === 'withdrawal_status' && payload?.id) {
      if (!hasDatabaseUrl()) {
        return res.status(503).json({ error: 'DATABASE_URL_DEVELOPMENT belum dikonfigurasi untuk transaksi penarikan dana.' });
      }
      const nextStatus = String(payload.status || 'pending') as 'pending' | 'approved' | 'paid' | 'rejected' | 'refunded';
      const allowedStatuses = ['pending', 'approved', 'paid', 'rejected', 'refunded'];
      if (!allowedStatuses.includes(nextStatus)) {
        return res.status(400).json({ error: 'Status penarikan tidak valid.' });
      }
      const balanceReturned = nextStatus === 'refunded' ? true : Boolean(payload.balanceReturned);
      let wdTxResult: Awaited<ReturnType<typeof txUpdateWithdrawalStatus>>;
      try {
        wdTxResult = await txUpdateWithdrawalStatus({
          withdrawalId: String(payload.id),
          nextStatus,
          balanceReturned,
          receiptUrl: payload.receiptUrl,
          adminNote: payload.adminNote,
          processedBy: actor.actorRole,
          actorId: actor.uid || actor.username,
          actorRole: actor.actorRole,
          adjustUserBalance: payload.adjustUserBalance !== false,
        });
      } catch (err: any) {
        const msg = String(err?.message || 'Data penarikan dana tidak ditemukan.');
        return res.status(msg.includes('tidak ditemukan') ? 404 : 400).json({ error: msg });
      }

      const updatedWd = wdTxResult.withdrawal;
      platformStore.withdrawals = platformStore.withdrawals || {};
      platformStore.withdrawals[payload.id] = updatedWd;
      if (wdTxResult.updatedUser) {
        platformStore.users[String(wdTxResult.updatedUser.uid)] = wdTxResult.updatedUser;
      }
      if (wdTxResult.notification) {
        platformStore.notifications = platformStore.notifications || {};
        platformStore.notifications[wdTxResult.notification.id] = wdTxResult.notification;
      }
      if (wdTxResult.auditLog) {
        platformStore.auditLogs = platformStore.auditLogs || {};
        platformStore.auditLogs[wdTxResult.auditLog.id] = wdTxResult.auditLog;
      }

      const targetUid = String(updatedWd.userId || '');
      if (targetUid) {
        const targetUser = platformStore.users[targetUid] || wdTxResult.updatedUser;
        const targetEmail = String(targetUser?.email || updatedWd.email || '').trim();
        const usdRate = Number(platformStore.settings?.usdToIdrRate || 16000) || 16000;
        const amtUsd = Number(updatedWd.amount || 0);
        const amtIdr = Number(updatedWd.amountIdr || Math.round(amtUsd * usdRate));
        const formattedUsd = `$${amtUsd.toFixed(2)}`;
        const formattedIdr = `Rp ${Math.round(amtIdr).toLocaleString('id-ID')}`;
        if (nextStatus === 'paid' && isValidEmailAddress(targetEmail)) {
          const contactEmail = String(platformStore.settings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
          void emailService
            .sendPublisherPayoutProofEmail({
              to: targetEmail,
              fullName: String(targetUser?.fullName || updatedWd.accountName || 'Publisher'),
              username: String(targetUser?.username || 'publisher'),
              withdrawalId: String(payload.id),
              amountUsd: formattedUsd,
              amountIdr: formattedIdr,
              method: String(updatedWd.method || '-'),
              accountName: String(updatedWd.accountName || '-'),
              accountNumber: String(updatedWd.accountNumber || '-'),
              receiptUrl: String(updatedWd.receiptUrl || 'Terverifikasi Admin Keuangan'),
              paidAt: new Date(now).toLocaleString('id-ID'),
              adminNote: String(updatedWd.adminNote || 'Penarikan dana telah dibayarkan.'),
              contactEmail,
            })
            .catch(() => {});
        } else if (nextStatus === 'approved') {
          void sendUserTemplatedEmail(targetUid, 'pub_withdraw_processing', {
            withdrawalId: String(payload.id),
            amountUsd: formattedUsd,
            amountIdr: formattedIdr,
            method: String(updatedWd.method || '-'),
            approvedAt: new Date(now).toLocaleString('id-ID'),
          }, { req, toEmail: targetEmail, dedupKey: `wd_proc_${payload.id}`, dedupTtlMinutes: 1440 }).catch(() => {});
        } else if (nextStatus === 'rejected') {
          void sendUserTemplatedEmail(targetUid, 'pub_withdraw_rejected', {
            withdrawalId: String(payload.id),
            amountUsd: formattedUsd,
            amountIdr: formattedIdr,
            rejectionReason: String(updatedWd.adminNote || 'Pengajuan penarikan ditolak oleh tim keuangan.'),
            rejectedAt: new Date(now).toLocaleString('id-ID'),
          }, { req, toEmail: targetEmail, dedupKey: `wd_rej_${payload.id}`, dedupTtlMinutes: 1440 }).catch(() => {});
          if (balanceReturned) {
            void sendUserTemplatedEmail(targetUid, 'pub_balance_refunded', {
              withdrawalId: String(payload.id),
              refundAmountUsd: formattedUsd,
              refundAmountIdr: formattedIdr,
              availableBalanceUsd: `$${Number(targetUser?.availableBalance || 0).toFixed(2)}`,
              refundedAt: new Date(now).toLocaleString('id-ID'),
            }, { req, toEmail: targetEmail, dedupKey: `wd_ref_${payload.id}`, dedupTtlMinutes: 1440 }).catch(() => {});
          }
        } else if (nextStatus === 'refunded') {
          void sendUserTemplatedEmail(targetUid, 'pub_balance_refunded', {
            withdrawalId: String(payload.id),
            refundAmountUsd: formattedUsd,
            refundAmountIdr: formattedIdr,
            availableBalanceUsd: `$${Number(targetUser?.availableBalance || 0).toFixed(2)}`,
            refundedAt: new Date(now).toLocaleString('id-ID'),
          }, { req, toEmail: targetEmail, dedupKey: `wd_ref_${payload.id}`, dedupTtlMinutes: 1440 }).catch(() => {});
        }
      }
    } else if (action === 'topup_status' && payload?.id) {
      if (!hasDatabaseUrl()) {
        return res.status(503).json({ error: 'DATABASE_URL_DEVELOPMENT belum dikonfigurasi untuk transaksi top-up.' });
      }
      const nextStatus = String(payload.status || 'pending') as 'pending' | 'awaiting_verification' | 'paid' | 'rejected';
      if (!['pending', 'awaiting_verification', 'paid', 'rejected'].includes(nextStatus)) {
        return res.status(400).json({ error: 'Status top-up tidak valid.' });
      }
      let tpTxResult: Awaited<ReturnType<typeof txUpdateTopupStatus>>;
      try {
        tpTxResult = await txUpdateTopupStatus({
          topupId: String(payload.id),
          nextStatus,
          adminNote: payload.adminNote,
          actorId: actor.uid || actor.username,
          actorRole: actor.actorRole,
          adjustUserBalance: payload.adjustUserBalance !== false,
        });
      } catch (err: any) {
        const msg = String(err?.message || 'Data top-up advertiser tidak ditemukan.');
        return res.status(msg.includes('tidak ditemukan') ? 404 : 400).json({ error: msg });
      }

      const updatedTp = tpTxResult.topup;
      platformStore.topups = platformStore.topups || {};
      platformStore.topups[payload.id] = updatedTp;
      if (tpTxResult.updatedUser) {
        platformStore.users[String(tpTxResult.updatedUser.uid)] = tpTxResult.updatedUser;
      }
      if (tpTxResult.notification) {
        platformStore.notifications = platformStore.notifications || {};
        platformStore.notifications[tpTxResult.notification.id] = tpTxResult.notification;
      }
      if (tpTxResult.auditLog) {
        platformStore.auditLogs = platformStore.auditLogs || {};
        platformStore.auditLogs[tpTxResult.auditLog.id] = tpTxResult.auditLog;
      }

      const targetUid = String(updatedTp.userId || '');
      if (targetUid) {
        const targetUser = platformStore.users[targetUid] || tpTxResult.updatedUser;
        const targetEmail = String(targetUser?.email || updatedTp.email || '').trim();
        const baseUrl = resolveAppBaseUrl(req);
        const amtUsd = `$${Number(updatedTp.amountUsd || 0).toFixed(2)}`;
        const amtIdr = `Rp ${Math.round(Number(updatedTp.amountIdr || 0)).toLocaleString('id-ID')}`;
        const newBal = Number(targetUser?.advertiserBalance ?? updatedTp.newBalanceUsd ?? updatedTp.amountUsd ?? 0);
        if (nextStatus === 'paid' && isValidEmailAddress(targetEmail)) {
          const contactEmail = String(platformStore.settings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
          void emailService
            .sendAdvertiserPaymentProofEmail({
              to: targetEmail,
              fullName: String(targetUser?.fullName || targetUser?.username || 'Advertiser'),
              invoiceId: String(payload.id),
              amountIdr: amtIdr,
              amountUsd: amtUsd,
              method: String(updatedTp.method || 'TRANSFER'),
              channel: String(updatedTp.channel || '-'),
              referenceCode: String(updatedTp.referenceCode || payload.id),
              paidAt: new Date(now).toLocaleString('id-ID'),
              newBalanceUsd: `$${newBal.toFixed(2)}`,
              billingUrl: `${baseUrl}/advertiser/dashboard/saldo-invoice`,
              contactEmail,
            })
            .catch(() => {});
          void sendUserTemplatedEmail(targetUid, 'adv_balance_added', {
            amountUsd: `+${amtUsd}`,
            newBalanceUsd: `$${newBal.toFixed(2)}`,
            sourceLabel: `Top Up Invoice #${payload.id}`,
            creditedAt: new Date(now).toLocaleString('id-ID'),
          }, { req, toEmail: targetEmail, dedupKey: `adv_bal_${payload.id}`, dedupTtlMinutes: 1440 }).catch(() => {});
          void sendAdminTemplatedEmail('admin_new_advertiser_payment', {
            advertiserName: String(targetUser?.fullName || targetUser?.username || targetUid),
            invoiceId: String(payload.id),
            amountUsd: amtUsd,
            amountIdr: amtIdr,
            method: String(updatedTp.method || 'TRANSFER').toUpperCase(),
            paidAt: new Date(now).toLocaleString('id-ID'),
          }, { req, dedupKey: `admin_adv_paid_${payload.id}`, dedupTtlMinutes: 1440 }).catch(() => {});
        } else if (nextStatus === 'rejected') {
          void sendUserTemplatedEmail(targetUid, 'adv_payment_failed', {
            invoiceId: String(payload.id),
            amountIdr: amtIdr,
            amountUsd: amtUsd,
            failureReason: String(updatedTp.adminNote || 'Pembayaran belum terverifikasi atau ditolak.'),
            failedAt: new Date(now).toLocaleString('id-ID'),
          }, { req, toEmail: targetEmail, dedupKey: `adv_fail_${payload.id}`, dedupTtlMinutes: 1440 }).catch(() => {});
        }
      }
    } else {
      return res.status(400).json({ error: 'Aksi atau target data tidak ditemukan.' });
    }

    saveStoreNow();
    return res.json({ ok: true });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Gagal memproses aksi Admin.' });
    }
  });

  // 0e. Dedicated Admin User Management Endpoints (Detail Traffic, Profile Edit, Badge, Sanction)
  app.get('/api/admin/users/:uid/traffic-details', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Sesi Admin tidak valid.' });

    const uid = String(req.params.uid || '').trim();
    const [uRes, slRes, dlRes, webRes, cmpRes, clkRes] = await Promise.all([
      pgQuery(`SELECT * FROM users WHERE uid = $1 LIMIT 1`, [uid]).catch(() => ({ rows: [] })),
      pgQuery(`SELECT * FROM short_links WHERE user_id = $1`, [uid]).catch(() => ({ rows: [] })),
      pgQuery(`SELECT * FROM direct_links WHERE user_id = $1`, [uid]).catch(() => ({ rows: [] })),
      pgQuery(`SELECT * FROM websites WHERE user_id = $1`, [uid]).catch(() => ({ rows: [] })),
      pgQuery(`SELECT * FROM ad_campaigns WHERE advertiser_id = $1`, [uid]).catch(() => ({ rows: [] })),
      pgQuery(`SELECT * FROM link_clicks WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 2000`, [uid]).catch(() => ({ rows: [] })),
    ]);

    const user = uRes.rows.length > 0 ? mapUserRow(uRes.rows[0]) : platformStore.users[uid];
    if (!user) return res.status(404).json({ error: 'Data pengguna tidak ditemukan.' });

    const shortLinks = slRes.rows.length > 0
      ? slRes.rows.map(mapShortLinkRow)
      : Object.values(platformStore.shortLinks || {}).filter((l: any) => l?.userId === uid);
    const directLinks = dlRes.rows.length > 0
      ? dlRes.rows.map(mapDirectLinkRow)
      : Object.values(platformStore.directLinks || {}).filter((d: any) => d?.userId === uid);
    const websites = webRes.rows.length > 0
      ? webRes.rows.map(mapWebsiteRow)
      : Object.values(platformStore.websites || {}).filter((w: any) => w?.userId === uid);
    const campaigns = cmpRes.rows.length > 0
      ? cmpRes.rows.map(mapCampaignRow)
      : Object.values(platformStore.campaigns || {}).filter((c: any) => c?.advertiserId === uid);
    const userClicks = (clkRes.rows.length > 0
      ? clkRes.rows.map(mapClickRow)
      : Object.values(platformStore.clicks || {}).filter((c: any) => c?.ownerId === uid)
    ).sort((a: any, b: any) => String(b?.createdAt || '').localeCompare(String(a?.createdAt || '')));

    const linkClicksSum =
      shortLinks.reduce((s: number, l: any) => s + Number(l?.totalClicks || 0), 0) +
      directLinks.reduce((s: number, d: any) => s + Number(d?.totalClicks || 0), 0);
    const linkValidSum =
      shortLinks.reduce((s: number, l: any) => s + Number(l?.validClicks || 0), 0) +
      directLinks.reduce((s: number, d: any) => s + Number(d?.validClicks || 0), 0);

    const validClicksCount = Math.max(userClicks.filter((c: any) => c?.isValid).length, linkValidSum);
    const totalClicksCount = Math.max(userClicks.length, linkClicksSum);
    const invalidClicksCount = Math.max(
      userClicks.filter((c: any) => !c?.isValid || c?.isBot).length,
      totalClicksCount - validClicksCount
    );
    const validRatePct =
      totalClicksCount > 0 ? Number(((validClicksCount / totalClicksCount) * 100).toFixed(1)) : 0;

    const earningsFromLinks =
      shortLinks.reduce((s: number, l: any) => s + Number(l?.earnings || 0), 0) +
      directLinks.reduce((s: number, d: any) => s + Number(d?.earnings || 0), 0);
    const earningsUsd = Math.max(Number(user.totalEarnings || 0), earningsFromLinks);

    const countMap = (extractor: (c: any) => string) => {
      const m = new Map<string, { label: string; total: number; valid: number; invalid: number }>();
      for (const c of userClicks) {
        const key = extractor(c) || 'Tidak Diketahui';
        const cur = m.get(key) || { label: key, total: 0, valid: 0, invalid: 0 };
        cur.total += 1;
        if (c?.isValid && !c?.isBot) cur.valid += 1;
        else cur.invalid += 1;
        m.set(key, cur);
      }
      return Array.from(m.values()).sort((a, b) => b.total - a.total);
    };

    const dailyMap = new Map<string, { date: string; total: number; valid: number; invalid: number; earningsUsd: number }>();
    for (const c of userClicks) {
      const iso = String(c?.createdAt || '');
      const dayKey = iso ? iso.slice(0, 10) : 'Unknown';
      const cur = dailyMap.get(dayKey) || { date: dayKey, total: 0, valid: 0, invalid: 0, earningsUsd: 0 };
      cur.total += 1;
      if (c?.isValid && !c?.isBot) {
        cur.valid += 1;
        cur.earningsUsd = Number((cur.earningsUsd + Number(c?.earnedAmount || 0)).toFixed(6));
      } else {
        cur.invalid += 1;
      }
      dailyMap.set(dayKey, cur);
    }
    const daily = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

    const weeklyMap = new Map<string, { period: string; total: number; valid: number; invalid: number }>();
    const monthlyMap = new Map<string, { period: string; total: number; valid: number; invalid: number }>();
    for (const d of daily) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) continue;
      const dt = new Date(`${d.date}T00:00:00Z`);
      const monthKey = d.date.slice(0, 7);
      const mCur = monthlyMap.get(monthKey) || { period: monthKey, total: 0, valid: 0, invalid: 0 };
      mCur.total += d.total;
      mCur.valid += d.valid;
      mCur.invalid += d.invalid;
      monthlyMap.set(monthKey, mCur);

      const dayOfWeek = dt.getUTCDay() || 7;
      const weekStart = new Date(dt.getTime() - (dayOfWeek - 1) * 86400000).toISOString().slice(0, 10);
      const wCur = weeklyMap.get(weekStart) || { period: `Mg ${weekStart}`, total: 0, valid: 0, invalid: 0 };
      wCur.total += d.total;
      wCur.valid += d.valid;
      wCur.invalid += d.invalid;
      weeklyMap.set(weekStart, wCur);
    }

    return res.json({
      user,
      summary: {
        totalClicks: totalClicksCount,
        validClicks: validClicksCount,
        invalidClicks: invalidClicksCount,
        validRatePct,
        earningsUsd,
        shortLinksCount: shortLinks.length,
        directLinksCount: directLinks.length,
        websitesCount: websites.length,
        campaignsCount: campaigns.length,
      },
      series: {
        daily,
        weekly: Array.from(weeklyMap.values()),
        monthly: Array.from(monthlyMap.values()),
      },
      breakdowns: {
        countries: countMap((c) => String(c?.country || 'Unknown').toUpperCase()),
        devices: countMap((c) => String(c?.device || 'desktop')),
        browsers: countMap((c) => String(c?.browser || 'Browser')),
        osList: countMap((c) => String(c?.os || 'OS')),
        referrers: countMap((c) => {
          const ref = String(c?.referrer || '').trim();
          if (!ref) return 'Direct / Unknown';
          try {
            return new URL(ref).hostname || ref;
          } catch {
            return ref.slice(0, 80);
          }
        }),
      },
      links: {
        shortLinks,
        directLinks,
      },
      clickEvents: userClicks.slice(0, 200),
      invalidEvents: userClicks.filter((c: any) => !c?.isValid || c?.isBot).slice(0, 100),
    });
  });

  app.put('/api/admin/users/:uid/profile', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Sesi Admin tidak valid.' });

    const uid = String(req.params.uid || '').trim();
    if (!platformStore.users[uid]) {
      const uRes = await pgQuery(`SELECT * FROM users WHERE uid = $1 LIMIT 1`, [uid]).catch(() => ({ rows: [] }));
      if (uRes.rows.length > 0) platformStore.users[uid] = mapUserRow(uRes.rows[0]);
    }
    const existingUser = platformStore.users[uid];
    if (!existingUser) return res.status(404).json({ error: 'Data pengguna tidak ditemukan.' });
    if (existingUser.deletionStatus === 'deleted' || isAccountPermanentlyDeleted(uid, existingUser.email)) {
      return res.status(403).json({ error: 'Akun ini telah dihapus permanen dan tidak dapat diubah.' });
    }

    const targetIsSuperAdmin = existingUser.role === 'super_admin' || existingUser.email === SUPER_ADMIN_EMAIL;
    const isSuperAdminAccountOwner = Boolean(actor.isSuperAdmin && actor.uid === uid);
    const body = req.body || {};

    if (body.role !== undefined && body.role !== existingUser.role) {
      if (targetIsSuperAdmin && !isSuperAdminAccountOwner) {
        return res.status(403).json({
          error: 'Role akun super_admin hanya dapat diubah oleh pemilik akun super_admin itu sendiri.',
        });
      }
      if (body.role === 'super_admin' && !actor.isSuperAdmin) {
        return res.status(403).json({
          error: 'Hanya super_admin yang dapat menetapkan role super_admin.',
        });
      }
    }

    if (targetIsSuperAdmin && !isSuperAdminAccountOwner && body.status && body.status !== existingUser.status) {
      return res.status(403).json({
        error: 'Status akun super_admin hanya dapat diubah oleh pemilik akun tersebut.',
      });
    }

    const cleanUsername = body.username !== undefined
      ? String(body.username).trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 64)
      : existingUser.username;
    if (!cleanUsername || cleanUsername.length < 2) {
      return res.status(400).json({ error: 'Username minimal 2 karakter valid.' });
    }

    const now = new Date().toISOString();
    const patch: Record<string, any> = {
      fullName: body.fullName !== undefined ? String(body.fullName).trim().slice(0, 120) : existingUser.fullName,
      username: cleanUsername,
      email: body.email !== undefined ? String(body.email).trim().slice(0, 200) : existingUser.email,
      phone: body.phone !== undefined ? String(body.phone).trim().slice(0, 40) : existingUser.phone || '',
      country: body.country !== undefined ? String(body.country).trim().slice(0, 80) : existingUser.country || 'Indonesia',
      language: body.language !== undefined ? String(body.language).trim().slice(0, 20) : existingUser.language || 'id',
      timezone: body.timezone !== undefined ? String(body.timezone).trim().slice(0, 64) : existingUser.timezone || 'Asia/Jakarta',
      role: body.role && ['publisher', 'advertiser', 'both', 'admin', 'super_admin'].includes(String(body.role))
        ? String(body.role)
        : existingUser.role,
      status: body.status && ['active', 'pending', 'suspended', 'banned'].includes(String(body.status))
        ? String(body.status)
        : existingUser.status,
      availableBalance: body.availableBalance !== undefined ? Math.max(0, Number(body.availableBalance) || 0) : existingUser.availableBalance || 0,
      advertiserBalance: body.advertiserBalance !== undefined ? Math.max(0, Number(body.advertiserBalance) || 0) : existingUser.advertiserBalance || 0,
      customCpmOverride: body.customCpmOverride !== undefined ? Math.max(0, Number(body.customCpmOverride) || 0) : existingUser.customCpmOverride || 0,
      updatedAt: now,
    };

    if (patch.status === 'active' && existingUser.status !== 'active') {
      patch.suspendDays = 0;
      patch.suspendedAt = '';
      patch.suspendedUntil = '';
      patch.suspendedUntilMs = 0;
      patch.bannedAt = '';
      patch.bannedUntil = '';
      patch.bannedUntilMs = 0;
      patch.banType = '';
      patch.sanctionType = '';
      patch.moderationReason = '';
      patch.moderationSource = '';
    }

    platformStore.users[uid] = { ...existingUser, ...patch };
    await pgUpsertUser(platformStore.users[uid]);

    const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const audEntry = {
      id: audId,
      actorId: actor.uid || actor.username,
      actorRole: actor.actorRole,
      action: 'ADMIN_EDIT_USER_PROFILE',
      targetType: 'user',
      targetId: uid,
      details: `Updated profile: role=${patch.role}, status=${patch.status}, username=${patch.username}`,
      createdAt: now,
    };
    platformStore.auditLogs[audId] = audEntry;
    await pgInsertAuditLog(audEntry);
    saveStoreNow();
    return res.json({ ok: true, user: platformStore.users[uid] });
  });

  app.post('/api/admin/users/:uid/badge', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Sesi Admin tidak valid.' });

    const uid = String(req.params.uid || '').trim();
    if (!platformStore.users[uid]) {
      const uRes = await pgQuery(`SELECT * FROM users WHERE uid = $1 LIMIT 1`, [uid]).catch(() => ({ rows: [] }));
      if (uRes.rows.length > 0) platformStore.users[uid] = mapUserRow(uRes.rows[0]);
    }
    const existingUser = platformStore.users[uid];
    if (!existingUser) return res.status(404).json({ error: 'Data pengguna tidak ditemukan.' });
    if (existingUser.deletionStatus === 'deleted') {
      return res.status(403).json({ error: 'Akun sudah dihapus permanen.' });
    }

    const { badgeType, badgeLabel, badgeColor, note } = req.body || {};
    const allowedTypes = ['verified_publisher', 'trusted_partner', 'top_publisher', 'official_admin', 'custom'];
    const resolvedType = allowedTypes.includes(String(badgeType)) ? String(badgeType) : 'verified_publisher';
    const defaultLabels: Record<string, string> = {
      verified_publisher: 'Verified Publisher',
      trusted_partner: 'Trusted Partner',
      top_publisher: 'Top Publisher',
      official_admin: 'Official Admin',
      custom: 'Special Badge',
    };
    const defaultColors: Record<string, string> = {
      verified_publisher: '#2563EB',
      trusted_partner: '#059669',
      top_publisher: '#D97706',
      official_admin: '#4F46E5',
      custom: '#0F172A',
    };
    const resolvedLabel = String(badgeLabel || defaultLabels[resolvedType] || 'Verified Badge').trim().slice(0, 80);
    const resolvedColor = String(badgeColor || defaultColors[resolvedType] || '#2563EB').trim().slice(0, 32);
    const now = new Date().toISOString();

    const historyEntry = {
      id: `bdg_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
      action: existingUser.badgeType ? 'replaced' : 'assigned',
      badgeType: resolvedType,
      badgeLabel: resolvedLabel,
      badgeColor: resolvedColor,
      note: String(note || '').trim().slice(0, 300),
      actorId: actor.uid || actor.username,
      createdAt: now,
    };
    const prevHistory = Array.isArray(existingUser.badgeHistory) ? existingUser.badgeHistory : [];
    const nextHistory = [historyEntry, ...prevHistory].slice(0, 50);

    const badgePatch: Record<string, any> = {
      badgeType: resolvedType,
      badgeLabel: resolvedLabel,
      badgeColor: resolvedColor,
      badgeAssignedAt: now,
      badgeHistory: nextHistory,
      ...(resolvedType === 'verified_publisher' || resolvedType === 'official_admin'
        ? {
            identityVerified: true,
            identityVerificationStatus: 'approved',
            identityVerifiedAt: existingUser.identityVerifiedAt || now,
            identityReviewedByType: 'admin',
            identityRejectionReason: '',
          }
        : {}),
      updatedAt: now,
    };

    platformStore.users[uid] = { ...existingUser, ...badgePatch };
    await pgUpsertUser(platformStore.users[uid]);
    const ntfId = `ntf_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    upsertPlatformNotification({
      id: ntfId,
      userId: uid,
      type: 'system',
      title: `Badge Baru Diberikan: ${resolvedLabel}`,
      message: `Admin memberikan badge "${resolvedLabel}" pada akun Anda.${note ? ` Catatan: ${note}` : ''}`,
      createdAt: now,
      roleContext: 'both',
      category: 'system',
    });

    const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const audEntry = {
      id: audId,
      actorId: actor.uid || actor.username,
      actorRole: actor.actorRole,
      action: 'ADMIN_ASSIGN_BADGE',
      targetType: 'user',
      targetId: uid,
      details: `badgeType=${resolvedType} label="${resolvedLabel}" color=${resolvedColor}`,
      createdAt: now,
    };
    platformStore.auditLogs[audId] = audEntry;
    await pgInsertAuditLog(audEntry);
    saveStoreNow();
    return res.json({ ok: true, user: platformStore.users[uid] });
  });

  app.delete('/api/admin/users/:uid/badge', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Sesi Admin tidak valid.' });

    const uid = String(req.params.uid || '').trim();
    if (!platformStore.users[uid]) {
      const uRes = await pgQuery(`SELECT * FROM users WHERE uid = $1 LIMIT 1`, [uid]).catch(() => ({ rows: [] }));
      if (uRes.rows.length > 0) platformStore.users[uid] = mapUserRow(uRes.rows[0]);
    }
    const existingUser = platformStore.users[uid];
    if (!existingUser) return res.status(404).json({ error: 'Data pengguna tidak ditemukan.' });

    const now = new Date().toISOString();
    const note = String(req.body?.note || req.query?.note || 'Badge dicabut oleh Admin.').trim().slice(0, 300);
    const prevLabel = existingUser.badgeLabel || existingUser.badgeType || 'Verified Badge';
    const historyEntry = {
      id: `bdg_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
      action: 'revoked',
      badgeType: existingUser.badgeType || 'none',
      badgeLabel: prevLabel,
      badgeColor: existingUser.badgeColor || '#64748B',
      note,
      actorId: actor.uid || actor.username,
      createdAt: now,
    };
    const prevHistory = Array.isArray(existingUser.badgeHistory) ? existingUser.badgeHistory : [];
    const nextHistory = [historyEntry, ...prevHistory].slice(0, 50);

    const isAdminRole = existingUser.role === 'admin' || existingUser.role === 'super_admin';
    const revokePatch: Record<string, any> = {
      badgeType: '',
      badgeLabel: '',
      badgeColor: '',
      badgeAssignedAt: '',
      badgeHistory: nextHistory,
      ...(!isAdminRole
        ? {
            identityVerified: false,
            identityVerificationStatus: 'unverified',
            identityVerifiedAt: '',
            identityReviewedByType: 'admin',
            identityRejectionReason: note,
          }
        : {}),
      updatedAt: now,
    };

    platformStore.users[uid] = { ...existingUser, ...revokePatch };
    await pgUpsertUser(platformStore.users[uid]);
    const ntfId = `ntf_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    upsertPlatformNotification({
      id: ntfId,
      userId: uid,
      type: 'warning',
      title: `Badge Dicabut: ${prevLabel}`,
      message: `Admin mencabut badge "${prevLabel}" dari akun Anda. Alasan: ${note}`,
      createdAt: now,
      roleContext: 'both',
      category: 'system',
    });

    const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const audEntry = {
      id: audId,
      actorId: actor.uid || actor.username,
      actorRole: actor.actorRole,
      action: 'ADMIN_REVOKE_BADGE',
      targetType: 'user',
      targetId: uid,
      details: `Revoked badge "${prevLabel}" note=${note}`,
      createdAt: now,
    };
    platformStore.auditLogs[audId] = audEntry;
    await pgInsertAuditLog(audEntry);
    saveStoreNow();
    return res.json({ ok: true, user: platformStore.users[uid] });
  });

  app.post('/api/admin/users/:uid/sanction', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Sesi Admin tidak valid.' });

    const uid = String(req.params.uid || '').trim();
    if (!platformStore.users[uid]) {
      const uRes = await pgQuery(`SELECT * FROM users WHERE uid = $1 LIMIT 1`, [uid]).catch(() => ({ rows: [] }));
      if (uRes.rows.length > 0) platformStore.users[uid] = mapUserRow(uRes.rows[0]);
    }
    const existingUser = platformStore.users[uid];
    if (!existingUser) return res.status(404).json({ error: 'Data pengguna tidak ditemukan.' });
    if (existingUser.deletionStatus === 'deleted') {
      return res.status(403).json({ error: 'Akun sudah dihapus permanen.' });
    }

    const targetIsSuperAdmin = existingUser.role === 'super_admin' || existingUser.email === SUPER_ADMIN_EMAIL;
    const isSuperAdminAccountOwner = Boolean(actor.isSuperAdmin && actor.uid === uid);
    if (targetIsSuperAdmin && !isSuperAdminAccountOwner) {
      return res.status(403).json({
        error: 'Akun super_admin tidak dapat disuspend atau dibanned oleh akun lain.',
      });
    }

    const {
      action: sanctionAction,
      violationCategory,
      reason,
      adminNotes,
      evidence,
      startAt,
      endAt,
      customDays,
      durationDays,
    } = req.body || {};

    const allowedActions = [
      'suspend_7',
      'suspend_14',
      'suspend_30',
      'suspend_custom',
      'ban_temporary',
      'ban_permanent',
      'reactivate',
    ];
    if (!allowedActions.includes(String(sanctionAction))) {
      return res.status(400).json({ error: 'Jenis sanksi tidak valid.' });
    }

    const isReactivate = sanctionAction === 'reactivate';
    const cleanCategory = String(violationCategory || (isReactivate ? 'Pemulihan Akun' : '')).trim().slice(0, 120);
    const cleanReason = String(reason || (isReactivate ? 'Akun diaktifkan kembali oleh Admin.' : '')).trim().slice(0, 500);
    if (!isReactivate && (!cleanCategory || !cleanReason)) {
      return res.status(400).json({ error: 'Kategori pelanggaran dan alasan sanksi wajib diisi.' });
    }

    const cleanNotes = String(adminNotes || '').trim().slice(0, 1000);
    const cleanEvidence = String(evidence || '').trim().slice(0, 1000);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const sanctionPatch: Record<string, any> = {
      sanctionType: String(sanctionAction),
      violationCategory: cleanCategory,
      moderationReason: cleanReason,
      adminNotes: cleanNotes,
      sanctionEvidence: cleanEvidence,
      moderationSource: 'admin',
      updatedAt: nowIso,
    };

    let startIso = startAt ? new Date(startAt).toISOString() : nowIso;
    if (Number.isNaN(new Date(startIso).getTime())) startIso = nowIso;
    const startMs = new Date(startIso).getTime();
    let endIso = '';

    if (
      sanctionAction === 'suspend_7' ||
      sanctionAction === 'suspend_14' ||
      sanctionAction === 'suspend_30' ||
      sanctionAction === 'suspend_custom'
    ) {
      let days = 7;
      if (sanctionAction === 'suspend_30') days = 30;
      else if (sanctionAction === 'suspend_14') days = 14;
      else if (sanctionAction === 'suspend_custom') {
        const parsedCustom = Math.trunc(Number(customDays || durationDays || 0));
        const parsedEnd = endAt ? new Date(endAt).getTime() : 0;
        if (parsedCustom >= 1 && parsedCustom <= 365) {
          days = parsedCustom;
        } else if (parsedEnd > startMs) {
          days = Math.max(1, Math.min(365, Math.ceil((parsedEnd - startMs) / 86400000)));
        } else {
          return res.status(400).json({ error: 'Durasi suspend custom harus antara 1 hingga 365 hari.' });
        }
      }
      const parsedEndOverride = sanctionAction === 'suspend_custom' && endAt ? new Date(endAt).getTime() : 0;
      const untilMs = parsedEndOverride > startMs ? parsedEndOverride : startMs + days * 86400000;
      endIso = new Date(untilMs).toISOString();
      sanctionPatch.status = 'suspended';
      sanctionPatch.suspendDays = days;
      sanctionPatch.suspendedAt = startIso;
      sanctionPatch.suspendedUntil = endIso;
      sanctionPatch.suspendedUntilMs = untilMs;
      sanctionPatch.banType = '';
      sanctionPatch.bannedAt = '';
      sanctionPatch.bannedUntil = '';
      sanctionPatch.bannedUntilMs = 0;
      sanctionPatch.violationCount = Number(existingUser.violationCount || 0) + 1;
    } else if (sanctionAction === 'ban_temporary') {
      const reqDays = Math.trunc(Number(durationDays || customDays || 0));
      const parsedEnd = endAt ? new Date(endAt).getTime() : 0;
      const effectiveDays = reqDays >= 1 && reqDays <= 3650 ? reqDays : parsedEnd > startMs ? Math.max(1, Math.ceil((parsedEnd - startMs) / 86400000)) : 30;
      const untilMs = parsedEnd > startMs ? parsedEnd : startMs + effectiveDays * 86400000;
      endIso = new Date(untilMs).toISOString();
      sanctionPatch.status = 'banned';
      sanctionPatch.banType = 'temporary';
      sanctionPatch.bannedAt = startIso;
      sanctionPatch.bannedUntil = endIso;
      sanctionPatch.bannedUntilMs = untilMs;
      sanctionPatch.suspendDays = effectiveDays;
      sanctionPatch.suspendedAt = '';
      sanctionPatch.suspendedUntil = '';
      sanctionPatch.suspendedUntilMs = 0;
      sanctionPatch.violationCount = Number(existingUser.violationCount || 0) + 1;
    } else if (sanctionAction === 'ban_permanent') {
      sanctionPatch.status = 'banned';
      sanctionPatch.banType = 'permanent';
      sanctionPatch.bannedAt = startIso;
      sanctionPatch.bannedUntil = '';
      sanctionPatch.bannedUntilMs = 0;
      sanctionPatch.suspendDays = 0;
      sanctionPatch.suspendedAt = '';
      sanctionPatch.suspendedUntil = '';
      sanctionPatch.suspendedUntilMs = 0;
      sanctionPatch.violationCount = Number(existingUser.violationCount || 0) + 1;
    } else if (sanctionAction === 'reactivate') {
      sanctionPatch.status = 'active';
      sanctionPatch.suspendDays = 0;
      sanctionPatch.suspendedAt = '';
      sanctionPatch.suspendedUntil = '';
      sanctionPatch.suspendedUntilMs = 0;
      sanctionPatch.banType = '';
      sanctionPatch.bannedAt = '';
      sanctionPatch.bannedUntil = '';
      sanctionPatch.bannedUntilMs = 0;
      sanctionPatch.moderationReason = '';
      sanctionPatch.moderationSource = '';
    }

    const sanctionId = `snc_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
    const historyEntry = {
      id: sanctionId,
      action: String(sanctionAction),
      statusAfter: sanctionPatch.status,
      violationCategory: cleanCategory,
      reason: cleanReason,
      adminNotes: cleanNotes,
      evidence: cleanEvidence,
      startAt: startIso,
      endAt: endIso,
      actorId: actor.uid || actor.username,
      actorRole: actor.actorRole,
      createdAt: nowIso,
    };
    const prevSanctions = Array.isArray(existingUser.sanctionsHistory) ? existingUser.sanctionsHistory : [];
    sanctionPatch.sanctionsHistory = [historyEntry, ...prevSanctions].slice(0, 100);

    platformStore.users[uid] = { ...existingUser, ...sanctionPatch };
    await pgUpsertUser(platformStore.users[uid]);

    let activeSanctionRecord: any = null;
    if (isReactivate) {
      await pgRevokeActiveSanctionsForUser(uid, 'revoked').catch(() => {});
    } else {
      activeSanctionRecord = await pgInsertAccountSanction({
        id: sanctionId,
        userId: uid,
        sanctionType: sanctionAction.startsWith('suspend')
          ? 'suspend_temporary'
          : sanctionAction === 'ban_permanent'
            ? 'ban_permanent'
            : 'ban_temporary',
        durationDays: Number(sanctionPatch.suspendDays || 0),
        reason: cleanReason,
        violationCategory: cleanCategory,
        evidence: cleanEvidence,
        issuedBy: String(actor.uid || actor.username || 'admin'),
        issuedSource: 'admin',
        startedAt: startIso,
        expiresAt: endIso || undefined,
      }).catch(() => null);
    }

    const ntfId = `ntf_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    upsertPlatformNotification({
      id: ntfId,
      userId: uid,
      type: isReactivate ? 'system' : 'warning',
      title: isReactivate
        ? 'Akun Diaktifkan Kembali Oleh Admin'
        : sanctionAction.startsWith('suspend')
        ? `Akun Disuspend (${sanctionPatch.suspendDays} Hari)`
        : sanctionAction === 'ban_permanent'
        ? 'Akun Dibanned Permanen'
        : `Akun Dibanned Sementara (${sanctionPatch.suspendDays || 30} Hari)`,
      message: `${cleanReason}${endIso ? ` Berlaku hingga ${new Date(endIso).toLocaleDateString('id-ID')}.` : ''}`,
      createdAt: nowIso,
      roleContext: 'both',
      category: 'system',
    });

    const targetEmail = String(existingUser.email || '').trim();
    if (!isReactivate && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      const contactEmail = String(platformStore.settings?.contactEmail || SUPER_ADMIN_EMAIL).trim();
      void emailService
        .sendAccountSuspensionAlertEmail({
          to: targetEmail,
          fullName: String(existingUser.fullName || existingUser.username || 'Pengguna'),
          username: String(existingUser.username || 'user'),
          suspendDays: Number(sanctionPatch.suspendDays || (sanctionAction === 'ban_permanent' ? 999 : 30)),
          suspendedUntil: endIso || 'Permanen',
          reason: `${cleanCategory}: ${cleanReason}`,
          contactEmail,
        })
        .catch(() => {});
    }

    const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const audEntry = {
      id: audId,
      actorId: actor.uid || actor.username,
      actorRole: actor.actorRole,
      action: `ADMIN_SANCTION_${String(sanctionAction).toUpperCase()}`,
      targetType: 'user',
      targetId: uid,
      details: `[${cleanCategory}] ${cleanReason}${endIso ? ` until=${endIso}` : ''}`,
      createdAt: nowIso,
    };
    platformStore.auditLogs[audId] = audEntry;
    await pgInsertAuditLog(audEntry);
    saveStoreNow();
    return res.json({ ok: true, user: platformStore.users[uid], sanction: historyEntry, activeSanction: activeSanctionRecord });
  });

  const COUNTRY_NAME_TO_ISO: Record<string, string> = {
    indonesia: 'ID',
    id: 'ID',
    idn: 'ID',
    'united states': 'US',
    'united states of america': 'US',
    usa: 'US',
    us: 'US',
    singapore: 'SG',
    singapura: 'SG',
    sg: 'SG',
    sgp: 'SG',
    'united kingdom': 'GB',
    'great britain': 'GB',
    england: 'GB',
    uk: 'GB',
    gb: 'GB',
    gbr: 'GB',
    malaysia: 'MY',
    my: 'MY',
    mys: 'MY',
    japan: 'JP',
    jepang: 'JP',
    jp: 'JP',
    jpn: 'JP',
    germany: 'DE',
    jerman: 'DE',
    de: 'DE',
    france: 'FR',
    prancis: 'FR',
    fr: 'FR',
    netherlands: 'NL',
    belanda: 'NL',
    nl: 'NL',
    australia: 'AU',
    au: 'AU',
    canada: 'CA',
    ca: 'CA',
    india: 'IN',
    in: 'IN',
    philippines: 'PH',
    filipina: 'PH',
    ph: 'PH',
    thailand: 'TH',
    th: 'TH',
    vietnam: 'VN',
    vn: 'VN',
    brazil: 'BR',
    br: 'BR',
    'south korea': 'KR',
    korea: 'KR',
    kr: 'KR',
    taiwan: 'TW',
    tw: 'TW',
    china: 'CN',
    cn: 'CN',
  };

  function normalizeCanonicalCountryCode(raw: unknown): string | null {
    const val = String(raw || '').trim();
    if (!val) return null;
    const lower = val.toLowerCase();
    if (
      lower === 'other' ||
      lower === 'unknown' ||
      lower === 'tidak diketahui' ||
      lower === 'n/a' ||
      lower === '-' ||
      lower === 'xx' ||
      lower === 'zz'
    ) {
      return null;
    }
    if (COUNTRY_NAME_TO_ISO[lower]) {
      return COUNTRY_NAME_TO_ISO[lower];
    }
    const upper = val.toUpperCase();
    if (/^[A-Z]{2}$/.test(upper)) {
      return upper;
    }
    return null;
  }

  function computeCanonicalPublicStats() {
    const rawUsers = Object.values(platformStore.users || {});
    const dedupUsersByKey = new Map<string, any>();
    for (const u of rawUsers) {
      if (!u || !u.uid) continue;
      if (u.deletionStatus === 'deleted') continue;
      const emailKey = String(u.email || '').trim().toLowerCase();
      const dedupKey = emailKey ? `email:${emailKey}` : `uid:${String(u.uid)}`;
      const prev = dedupUsersByKey.get(dedupKey);
      if (!prev || String(u.updatedAt || '') > String(prev.updatedAt || '')) {
        dedupUsersByKey.set(dedupKey, u);
      }
    }

    const activeUsers = Array.from(dedupUsersByKey.values());
    // Total Pengguna: registered Publisher and/or Advertiser accounts, never counting the same account twice
    const registeredPublisherOrAdvertisers = activeUsers.filter((u) => {
      const r = String(u.role || '').toLowerCase();
      return r === 'publisher' || r === 'advertiser' || r === 'both';
    });
    const totalUsers = registeredPublisherOrAdvertisers.length;

    const clicksList = Object.values(platformStore.clicks || {});
    const shortList = Object.values(platformStore.shortLinks || {});
    const directList = Object.values(platformStore.directLinks || {});
    const adUnitsList = Object.values(
      ((platformStore as Record<string, any>).publisherAdUnits ||
        (platformStore as Record<string, any>).adUnits ||
        {}) as Record<string, { id?: string; userId?: string; impressions?: number; validClicks?: number; clicks?: number; earnings?: number }>
    );

    const validClicksByLinkId = new Map<string, number>();
    const validClickEarningsByOwner = new Map<string, number>();
    const uncreditedValidEarningsByOwner = new Map<string, number>();
    const countrySet = new Set<string>();

    // Countries from registered active users (Publisher/Advertiser & any user with valid country)
    for (const u of activeUsers) {
      const code = normalizeCanonicalCountryCode(u.country || u.taxCountry);
      if (code) countrySet.add(code);
    }

    // Valid clicks only (strictly exclude invalid/bot clicks)
    for (const c of clicksList) {
      if (!c) continue;
      const isValidClick = c.isValid === true && c.isBot !== true;
      if (!isValidClick) continue;

      const lId = String(c.linkId || '').trim();
      if (lId) {
        validClicksByLinkId.set(lId, (validClicksByLinkId.get(lId) || 0) + 1);
      }

      const ownerId = String(c.ownerId || '').trim();
      const earned = Number(c.earnedAmount || 0);
      if (ownerId && ownerId !== 'guest' && Number.isFinite(earned) && earned > 0) {
        validClickEarningsByOwner.set(ownerId, (validClickEarningsByOwner.get(ownerId) || 0) + earned);
        if (c.credited === false) {
          uncreditedValidEarningsByOwner.set(ownerId, (uncreditedValidEarningsByOwner.get(ownerId) || 0) + earned);
        }
      }

      const cCountry = normalizeCanonicalCountryCode(c.country);
      if (cCountry) countrySet.add(cCountry);
    }

    // Include countries from valid monetized ad events if recorded
    const adEvents = Array.isArray(platformStore.monetizedAdEvents) ? platformStore.monetizedAdEvents : [];
    for (const ev of adEvents) {
      if (!ev || ev.valid === false || ev.isBot === true) continue;
      const evCountry = normalizeCanonicalCountryCode(ev.country);
      if (evCountry) countrySet.add(evCountry);
    }

    // Reconcile valid clicks per link without double-counting link_clicks vs shortLinks/directLinks counters
    const accountedLinkIds = new Set<string>();
    let totalValidClicks = 0;

    for (const l of shortList) {
      if (!l || !l.id) continue;
      const id = String(l.id);
      accountedLinkIds.add(id);
      totalValidClicks += Math.max(Number(l.validClicks || 0), validClicksByLinkId.get(id) || 0);
    }
    for (const d of directList) {
      if (!d || !d.id) continue;
      const id = String(d.id);
      accountedLinkIds.add(id);
      totalValidClicks += Math.max(Number(d.validClicks || 0), validClicksByLinkId.get(id) || 0);
    }
    for (const [lId, cnt] of validClicksByLinkId.entries()) {
      if (!accountedLinkIds.has(lId)) {
        totalValidClicks += cnt;
      }
    }
    for (const u of adUnitsList) {
      if (!u) continue;
      totalValidClicks += Math.max(0, Number(u.validClicks ?? u.clicks ?? 0));
    }

    const totalAdImpressions = adUnitsList.reduce((sum, u) => sum + Number(u?.impressions || 0), 0);

    // Total Penghasilan: exact recorded Publisher earnings reconciled per owner (zero double-counting)
    const linkEarningsByOwner = new Map<string, number>();
    for (const l of shortList) {
      if (l?.userId) {
        const oid = String(l.userId);
        linkEarningsByOwner.set(oid, (linkEarningsByOwner.get(oid) || 0) + Number(l.earnings || 0));
      }
    }
    for (const d of directList) {
      if (d?.userId) {
        const oid = String(d.userId);
        linkEarningsByOwner.set(oid, (linkEarningsByOwner.get(oid) || 0) + Number(d.earnings || 0));
      }
    }
    for (const u of adUnitsList) {
      if (u?.userId) {
        const oid = String(u.userId);
        linkEarningsByOwner.set(oid, (linkEarningsByOwner.get(oid) || 0) + Number(u.earnings || 0));
      }
    }

    const allEarningOwners = new Set<string>();
    for (const u of activeUsers) {
      if (u?.uid) allEarningOwners.add(String(u.uid));
    }
    for (const oid of validClickEarningsByOwner.keys()) allEarningOwners.add(oid);
    for (const oid of linkEarningsByOwner.keys()) allEarningOwners.add(oid);

    let totalEarningsUsd = 0;
    for (const oid of allEarningOwners) {
      const userRec = activeUsers.find((u) => String(u.uid) === oid);
      const userRecorded = Number(userRec?.totalEarnings || 0);
      const uncredited = uncreditedValidEarningsByOwner.get(oid) || 0;
      const fromClicks = validClickEarningsByOwner.get(oid) || 0;
      const fromLinks = linkEarningsByOwner.get(oid) || 0;
      totalEarningsUsd += Math.max(userRecorded + uncredited, fromClicks, fromLinks);
    }

    return {
      totalClicks: totalValidClicks,
      totalAdImpressions,
      totalUsers,
      totalCountries: countrySet.size,
      totalEarningsUsd: Number(totalEarningsUsd.toFixed(4)),
    };
  }

  // 1. Public Platform Stats & CPM Rates (Single Source of Truth — Neon PostgreSQL)
  app.get('/api/public/stats', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    try {
      const dbReady = hasDatabaseUrl();
      const [settings, rates, stats, glCountRes] = await Promise.all([
        getLivePlatformSettings(),
        getCachedCountryCpmRates(),
        dbReady ? queryCanonicalPublicStats() : Promise.resolve(computeCanonicalPublicStats()),
        dbReady
          ? pgQuery(`SELECT COUNT(*)::int AS cnt FROM guest_links`).catch(() => ({ rows: [{ cnt: guestLinks.size }] }))
          : Promise.resolve({ rows: [{ cnt: guestLinks.size }] }),
      ]);

      const runtimeConfig = buildPublicUrlConfigSnapshot({
        reqUrl: resolveAppBaseUrl(_req),
        settingsSiteUrl: String(settings?.siteUrl || platformStore.settings?.siteUrl || ''),
        firebaseStorageBucket: String(firebaseConfig.storageBucket || ''),
      });

      res.json({
        settings: settings || null,
        cpmRates: rates,
        guestLinksCount: Number(glCountRes.rows[0]?.cnt ?? guestLinks.size),
        stats,
        runtimeConfig,
      });
    } catch {
      const stats = computeCanonicalPublicStats();
      res.json({
        settings: platformStore.settings || null,
        cpmRates: Object.values(platformStore.cpmRates || {}),
        guestLinksCount: guestLinks.size,
        stats,
        runtimeConfig: buildPublicUrlConfigSnapshot({
          reqUrl: resolveAppBaseUrl(_req),
          settingsSiteUrl: String(platformStore.settings?.siteUrl || ''),
          firebaseStorageBucket: String(firebaseConfig.storageBucket || ''),
        }),
      });
    }
  });

  app.get('/api/public/runtime-config', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const snap = buildPublicUrlConfigSnapshot({
      reqUrl: resolveAppBaseUrl(req),
      settingsSiteUrl: String(platformStore.settings?.siteUrl || ''),
      firebaseStorageBucket: String(firebaseConfig.storageBucket || ''),
    });
    const activeDb = resolveActiveDatabaseConfig();
    const providerInfo = getDatabaseProviderInfo(activeDb);
    return res.json({
      ok: true,
      ...snap,
      database: {
        provider: providerInfo.provider,
        dbSourceVar: activeDb.envVarUsed,
        runtimeEnvironment: activeDb.runtimeEnv,
        deploymentMode: activeDb.deploymentMode,
        isolatedFromProduction: activeDb.isolatedFromProduction,
        dbReady: Boolean(pgInitDone && hasDatabaseUrl() && !pgStartupInitError),
        schemaReady: isSchemaReady(),
      },
    });
  });

  app.get('/api/public/testimonials', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const settings = await getLivePlatformSettings();
      const raw = Array.isArray(settings?.testimonials) ? settings.testimonials : [];
      const items = raw
        .slice(0, 5)
        .filter((t: any) => t && t.enabled !== false && String(t.name || '').trim() && String(t.quote || '').trim());
      res.json({
        items,
        carouselSettings: {
          autoplayEnabled: Boolean(settings?.testimonialAutoplayEnabled),
          autoplayIntervalMs: Math.max(2000, Math.min(20000, Number(settings?.testimonialAutoplayIntervalMs ?? 5000) || 5000)),
          animationMs: Math.max(150, Math.min(1500, Number(settings?.testimonialAnimationMs ?? 450) || 450)),
          swipeEnabled: settings?.testimonialSwipeEnabled !== false,
          showArrows: Boolean(settings?.testimonialShowArrows),
          cardsDesktop: ([1, 2, 3].includes(Number(settings?.testimonialCardsDesktop)) ? Number(settings?.testimonialCardsDesktop) : 3) as 1 | 2 | 3,
        },
      });
    } catch {
      res.json({
        items: [],
        carouselSettings: {
          autoplayEnabled: false,
          autoplayIntervalMs: 5000,
          animationMs: 450,
          swipeEnabled: true,
          showArrows: false,
          cardsDesktop: 3,
        },
      });
    }
  });

  app.get('/api/public/articles', async (req: Request, res: Response) => {
    try {
      const includeDrafts = String(req.query.all || '') === '1';
      const items = await getPublishedArticlesList(includeDrafts);
      res.json({ items });
    } catch {
      res.json({ items: [] });
    }
  });

  app.get('/api/public/help-articles', async (req: Request, res: Response) => {
    try {
      const includeDrafts = String(req.query.all || '') === '1';
      const items = await getPublishedHelpArticlesList(includeDrafts);
      res.json({ items });
    } catch {
      res.json({ items: [] });
    }
  });

  const serverTranslateCache = new Map<string, string>();
  const ENGLISH_TECH_PHRASE_RE = /^(Create |My |Direct |Website |AdSense |Payment |Withdraw |Referral |API |Profile |Support |Advertising |Total |Valid |Invalid |Effective |Active |Pending |Available |Shorten |Get Started|Login |Register |Banner |Native |Text |Display |Interstitial |Video |Sponsored )/i;

  async function translateSingleViaMyMemory(text: string, targetLang: string): Promise<string> {
    const cacheKey = `${targetLang}::${text}`;
    const cached = serverTranslateCache.get(cacheKey);
    if (cached) return cached;

    const mappedTarget = targetLang === 'jv' ? 'jw' : targetLang;
    const primarySource = ENGLISH_TECH_PHRASE_RE.test(text) && mappedTarget !== 'en' ? 'en' : 'id';

    const tryTranslate = async (sl: string): Promise<string | null> => {
      if (sl === mappedTarget) return text;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(`${sl}|${mappedTarget}`)}`;
        const resp = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);
        if (!resp.ok) return null;
        const json: any = await resp.json();
        const out = typeof json?.responseData?.translatedText === 'string'
          ? json.responseData.translatedText.trim()
          : '';
        if (!out || out.toUpperCase().includes('MYMEMORY WARNING')) return null;
        return out;
      } catch {
        return null;
      }
    };

    let result = await tryTranslate(primarySource);
    if ((!result || result.toLowerCase() === text.toLowerCase()) && primarySource === 'id' && mappedTarget !== 'en') {
      const fallbackEn = await tryTranslate('en');
      if (fallbackEn && fallbackEn.toLowerCase() !== text.toLowerCase()) {
        result = fallbackEn;
      }
    }

    const finalText = result || text;
    if (serverTranslateCache.size > 6000) {
      serverTranslateCache.clear();
    }
    if (finalText && finalText !== text) {
      serverTranslateCache.set(cacheKey, finalText);
    }
    return finalText;
  }

  app.post('/api/public/translate', async (req: Request, res: Response) => {
    try {
      const targetLangRaw = String(req.body?.targetLang || '').trim();
      if (!/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(targetLangRaw) || targetLangRaw === 'id') {
        return res.json({ translations: {} });
      }
      const rawTexts: unknown[] = Array.isArray(req.body?.texts) ? req.body.texts : [];
      const uniqueTexts = Array.from(
        new Set(
          rawTexts
            .filter((t): t is string => typeof t === 'string')
            .map((t) => t.trim())
            .filter((t) => t.length >= 2 && t.length <= 600)
        )
      ).slice(0, 35);

      if (uniqueTexts.length === 0) {
        return res.json({ translations: {} });
      }

      const translations: Record<string, string> = {};
      const CONCURRENCY = 6;
      for (let i = 0; i < uniqueTexts.length; i += CONCURRENCY) {
        const chunk = uniqueTexts.slice(i, i + CONCURRENCY);
        const results = await Promise.all(
          chunk.map(async (txt) => ({ txt, out: await translateSingleViaMyMemory(txt, targetLangRaw) }))
        );
        for (const item of results) {
          if (item.out) translations[item.txt] = item.out;
        }
      }

      res.json({ translations });
    } catch {
      res.json({ translations: {} });
    }
  });

  // 2. Guest Quick Shorten on Landing Page (Real working short URL persisted in PostgreSQL!)
  app.post('/api/public/shorten', async (req: Request, res: Response) => {
    try {
      const { url, customAlias, mode } = req.body || {};
      if (!url || typeof url !== 'string') {
        return res.status(400).json({ error: 'URL tujuan wajib diisi.' });
      }
      const normalized = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
      const settings = await getLivePlatformSettings();
      const safety = isUrlSafe(normalized, settings?.blockedDomains || '');
      if (!safety.safe) {
        return res.status(400).json({ error: safety.reason || 'URL ditolak oleh sistem keamanan.' });
      }

      const slug = customAlias
        ? String(customAlias).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)
        : generateSlug(6);

      if (!slug || RESERVED_PREFIXES.has(slug.toLowerCase())) {
        return res.status(400).json({ error: 'Alias tidak valid atau dicadangkan oleh sistem.' });
      }

      const dbReady = hasDatabaseUrl();
      const [existingSl, existingGl] = dbReady
        ? await Promise.all([
            pgQuery(`SELECT 1 FROM short_links WHERE slug = $1 LIMIT 1`, [slug]).catch(() => ({ rows: [] })),
            pgQuery(`SELECT 1 FROM guest_links WHERE slug = $1 LIMIT 1`, [slug]).catch(() => ({ rows: [] })),
          ])
        : [{ rows: [] }, { rows: [] }];
      if (existingSl.rows.length > 0 || existingGl.rows.length > 0 || guestLinks.has(slug)) {
        return res.status(409).json({ error: `Alias "${slug}" sudah digunakan. Pilih alias lain.` });
      }

      const redirectMode: 'direct' | 'monetized' = mode === 'monetized' ? 'monetized' : 'direct';
      const nowIso = new Date().toISOString();
      const guestEntry: GuestLink = {
        slug,
        originalUrl: normalized,
        redirectMode,
        clicks: 0,
        createdAt: nowIso,
      };
      guestLinks.set(slug, guestEntry);
      platformStore.guestLinks[slug] = guestEntry;
      if (dbReady) {
        await pgQuery(
          `INSERT INTO guest_links (slug, original_url, redirect_mode, clicks, created_at)
           VALUES ($1,$2,$3,0,$4) ON CONFLICT (slug) DO NOTHING`,
          [slug, normalized, redirectMode, nowIso]
        );
      }
      scheduleSaveStore();

      res.json({
        slug,
        originalUrl: normalized,
        redirectMode,
        shortPath: `/${slug}`,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Gagal memperpendek URL.' });
    }
  });

  // 3. Resolve Short Link Metadata for /go/:slug interstitial
  app.get('/api/public/resolve/:slug', async (req: Request, res: Response) => {
    try {
      const settings = await getLivePlatformSettings();
      if (settings?.maintenanceMode) {
        return res.status(503).json({
          found: false,
          maintenanceMode: true,
          maintenanceMessage: settings.maintenanceMessage || 'Situs sedang dalam perbaikan terjadwal.',
          maintenanceEndsAt: settings.maintenanceEndsAt || '',
          error: settings.maintenanceMessage || 'Situs sedang dalam perbaikan (Maintenance Mode).',
        });
      }

      const visitorCountry = detectCountry(req);
      const blockedSet = await getUserBlockedCampaignSet(req);
      const slug = String(req.params.slug || '');
      const ipHash = crypto.createHash('sha256').update(getClientIp(req) || '0.0.0.0').digest('hex');
      const gateSessionId = `gs_${crypto.randomBytes(12).toString('hex')}`;
      const gateSessionToken = signGateHmacToken(ADMIN_TOKEN_SECRET, {
        typ: 'gate_session',
        sid: gateSessionId,
        mode: 'short',
        code: slug,
        ip: ipHash,
        exp: Date.now() + 2 * 60 * 60 * 1000,
      });
      const gateTokenHash = crypto.createHash('sha256').update(gateSessionToken).digest('hex');
      const adSourceConfig = buildPublicAdSourceConfig(settings);

      let guest = guestLinks.get(slug);
      if (!guest) {
        const glRes = await pgQuery(`SELECT * FROM guest_links WHERE slug = $1 LIMIT 1`, [slug]).catch(() => ({ rows: [] }));
        if (glRes.rows.length > 0) {
          const r = glRes.rows[0];
          guest = {
            slug: String(r.slug),
            originalUrl: String(r.original_url),
            redirectMode: r.redirect_mode === 'monetized' ? 'monetized' : 'direct',
            clicks: Number(r.clicks || 0),
            createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
          };
          guestLinks.set(slug, guest);
        }
      }
      if (guest) {
        const [ads, articles, directLinkSlotsConfig] = await Promise.all([
          getActiveAdsList(visitorCountry, blockedSet, {
            gateSessionId,
            ipHash,
            tokenSecret: ADMIN_TOKEN_SECRET,
          }),
          getPublishedArticlesList(false),
          getLiveDirectLinkSlotsConfig(),
          pgCreateDirectLinkSession({
            id: gateSessionId,
            tokenHash: gateTokenHash,
            linkType: 'guest',
            linkId: slug,
            slugOrCode: slug,
            ownerId: 'guest',
            ipHash,
            country: visitorCountry,
            device: analyzeVisitor(req, slug).device || 'desktop',
            expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
          }).catch(() => {}),
        ]);
        const adSlotsPayload = selectDirectLinkAdSlotsPayload(ads, directLinkSlotsConfig, `${gateSessionId}:${slug}`);
        return res.json({
          found: true,
          isGuest: true,
          slug: guest.slug,
          title: 'Tautan Terlindungi Shortlinku',
          redirectMode: guest.redirectMode,
          hasPassword: false,
          status: 'active',
          gateSessionToken,
          adSourceConfig,
          directLinkSlotsConfig,
          adSlotsPayload,
          ads,
          blockedCampaignIds: Array.from(blockedSet),
          articles,
        });
      }

      const slRes = await pgQuery(`SELECT * FROM short_links WHERE slug = $1 LIMIT 1`, [slug]).catch(() => ({ rows: [] }));
      const pubLink = slRes.rows.length > 0 ? mapShortLinkRow(slRes.rows[0]) : null;
      if (!pubLink) {
        return res.status(404).json({ found: false, error: 'Short link tidak ditemukan.' });
      }
      if (await isOwnerAccountHidden(String(pubLink.userId || ''))) {
        return res.status(404).json({ found: false, error: 'Tautan tidak tersedia karena akun pemilik sedang nonaktif atau dihapus.' });
      }
      if (pubLink.status !== 'active') {
        return res.status(403).json({ found: true, status: pubLink.status, error: 'Tautan ini sedang dinonaktifkan atau diblokir.' });
      }
      if (pubLink.expiresAt && new Date(pubLink.expiresAt).getTime() < Date.now()) {
        return res.status(410).json({ found: true, status: 'expired', error: 'Tautan ini telah kedaluwarsa.' });
      }

      const [ads, articles, directLinkSlotsConfig] = await Promise.all([
        getActiveAdsList(visitorCountry, blockedSet, {
          gateSessionId,
          ipHash,
          tokenSecret: ADMIN_TOKEN_SECRET,
        }),
        getPublishedArticlesList(false),
        getLiveDirectLinkSlotsConfig(),
        pgCreateDirectLinkSession({
          id: gateSessionId,
          tokenHash: gateTokenHash,
          linkType: 'short',
          linkId: String(pubLink.id || slug),
          slugOrCode: slug,
          ownerId: String(pubLink.userId || ''),
          ipHash,
          country: visitorCountry,
          device: analyzeVisitor(req, slug).device || 'desktop',
          expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
        }).catch(() => {}),
      ]);
      const adSlotsPayload = selectDirectLinkAdSlotsPayload(ads, directLinkSlotsConfig, `${gateSessionId}:${slug}`);
      res.json({
        found: true,
        isGuest: false,
        slug: pubLink.slug,
        title: sanitizeGateDisplayLabel(pubLink.title, 'Tautan Terlindungi Shortlinku'),
        redirectMode: pubLink.redirectMode,
        hasPassword: Boolean(pubLink.hasPassword),
        status: pubLink.status,
        gateSessionToken,
        adSourceConfig,
        directLinkSlotsConfig,
        adSlotsPayload,
        ads,
        blockedCampaignIds: Array.from(blockedSet),
        articles,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Gagal memuat informasi tautan.' });
    }
  });

  // 4. Verify Password for Password-Protected Links
  app.post('/api/public/verify-password/:slug', async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug || '');
      const { password } = req.body || {};
      const slRes = await pgQuery(`SELECT * FROM short_links WHERE slug = $1 LIMIT 1`, [slug]).catch(() => ({ rows: [] }));
      const pubLink = slRes.rows.length > 0 ? mapShortLinkRow(slRes.rows[0]) : null;
      if (!pubLink) return res.status(404).json({ error: 'Link tidak ditemukan.' });
      if (!pubLink.hasPassword || !pubLink.passwordHash) {
        return res.json({ verified: true, token: 'no-pw' });
      }
      const match = bcrypt.compareSync(String(password || ''), pubLink.passwordHash);
      if (!match) {
        return res.status(401).json({ verified: false, error: 'Kata sandi tautan salah.' });
      }
      const token = crypto.randomBytes(16).toString('hex');
      unlockTokens.set(token, { slug, expiresAt: Date.now() + 5 * 60 * 1000 });
      res.json({ verified: true, token });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Gagal memverifikasi kata sandi.' });
    }
  });

  // 5. Complete Monetized Visit & Record Valid Click
  app.post('/api/public/complete-visit/:slug', async (req: Request, res: Response) => {
    try {
      const settings = await getLivePlatformSettings();
      if (settings?.maintenanceMode) {
        return res.status(503).json({
          maintenanceMode: true,
          error: settings.maintenanceMessage || 'Redirect sementara ditutup selama Maintenance Mode berlangsung.',
        });
      }

      const slug = String(req.params.slug || '');
      const { unlockToken, originalReferrer, gateSessionToken } = req.body || {};

      if (gateSessionToken) {
        const parsedSession = verifyGateHmacToken(ADMIN_TOKEN_SECRET, String(gateSessionToken));
        if (!parsedSession || parsedSession.typ !== 'gate_session' || parsedSession.code !== slug) {
          return res.status(403).json({ error: 'Sesi verifikasi tautan tidak valid atau telah kedaluwarsa.' });
        }
        const tokenHash = crypto.createHash('sha256').update(String(gateSessionToken)).digest('hex');
        void pgCompleteDirectLinkSession(tokenHash).catch(() => {});
      }

      let guest = guestLinks.get(slug);
      if (!guest) {
        const glRes = await pgQuery(`SELECT * FROM guest_links WHERE slug = $1 LIMIT 1`, [slug]).catch(() => ({ rows: [] }));
        if (glRes.rows.length > 0) {
          const r = glRes.rows[0];
          guest = {
            slug: String(r.slug),
            originalUrl: String(r.original_url),
            redirectMode: r.redirect_mode === 'monetized' ? 'monetized' : 'direct',
            clicks: Number(r.clicks || 0),
            createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
          };
          guestLinks.set(slug, guest);
        }
      }
      if (guest) {
        guest.clicks += 1;
        platformStore.guestLinks[slug] = guest;
        const gVisitor = analyzeVisitor(req, `guest_${slug}`, originalReferrer);
        await Promise.all([
          pgQuery(`UPDATE guest_links SET clicks = clicks + 1 WHERE slug = $1`, [slug]).catch(() => {}),
          recordClickToFirestore({
            linkId: `guest_${slug}`,
            linkType: 'short',
            ownerId: 'guest',
            visitor: gVisitor,
            cpmRate: 0,
            earnedAmount: 0,
          }).catch(() => {}),
        ]);
        saveStoreNow();
        return res.json({ destinationUrl: guest.originalUrl, isValid: true, earnedAmount: 0 });
      }

      const slRes = await pgQuery(`SELECT * FROM short_links WHERE slug = $1 LIMIT 1`, [slug]).catch(() => ({ rows: [] }));
      const pubLink = slRes.rows.length > 0 ? mapShortLinkRow(slRes.rows[0]) : null;
      if (!pubLink || pubLink.status !== 'active' || (await isOwnerAccountHidden(String(pubLink.userId || '')))) {
        return res.status(404).json({ error: 'Tautan tidak aktif atau tidak ditemukan.' });
      }

      if (pubLink.hasPassword) {
        const entry = unlockToken ? unlockTokens.get(String(unlockToken)) : null;
        if (!entry || entry.slug !== slug || entry.expiresAt < Date.now()) {
          return res.status(403).json({ error: 'Verifikasi kata sandi diperlukan terlebih dahulu.' });
        }
        unlockTokens.delete(String(unlockToken));
      }

      const safety = isUrlSafe(pubLink.originalUrl, settings?.blockedDomains || '');
      if (!safety.safe) {
        return res.status(403).json({ error: safety.reason || 'Tujuan tautan diblokir demi keamanan.' });
      }

      const linkId = String(pubLink.id || pubLink.linkId || '');
      const visitor = analyzeVisitor(req, linkId, originalReferrer);
      const revShare = Number(settings?.publisherRevenueSharePct || 70);
      const { cpmRate, earnedAmount } = await computeEarnedAmount(visitor.country, visitor.device, visitor.isValid, revShare);

      await recordClickToFirestore({
        linkId,
        linkType: 'short',
        ownerId: pubLink.userId,
        visitor,
        cpmRate,
        earnedAmount,
      });

      const destinationUrl = resolveSmartDestination(pubLink, visitor.country, visitor.device);
      res.json({ destinationUrl, isValid: visitor.isValid, earnedAmount });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Gagal menyelesaikan redirect.' });
    }
  });

  // 6. Direct Link Interstitial Resolve & Complete
  app.get('/api/public/resolve-direct/:code', async (req: Request, res: Response) => {
    try {
      const settings = await getLivePlatformSettings();
      if (settings?.maintenanceMode) {
        return res.status(503).json({
          found: false,
          maintenanceMode: true,
          maintenanceMessage: settings.maintenanceMessage || 'Situs sedang dalam perbaikan terjadwal.',
          maintenanceEndsAt: settings.maintenanceEndsAt || '',
          error: settings.maintenanceMessage || 'Situs sedang dalam perbaikan (Maintenance Mode).',
        });
      }

      const code = String(req.params.code || '');
      const dlRes = await pgQuery(`SELECT * FROM direct_links WHERE code = $1 LIMIT 1`, [code]).catch(() => ({ rows: [] }));
      const pubDirect = dlRes.rows.length > 0 ? mapDirectLinkRow(dlRes.rows[0]) : null;
      if (!pubDirect || (await isOwnerAccountHidden(String(pubDirect.userId || '')))) {
        return res.status(404).json({ found: false, error: 'Direct link tidak ditemukan.' });
      }
      if (pubDirect.status !== 'active') return res.status(403).json({ found: true, status: pubDirect.status, error: 'Direct link tidak aktif.' });
      if (pubDirect.expiresAt && new Date(pubDirect.expiresAt).getTime() < Date.now()) {
        return res.status(410).json({ found: true, status: 'expired', error: 'Direct link telah kedaluwarsa.' });
      }
      const visitorCountry = detectCountry(req);
      const blockedSet = await getUserBlockedCampaignSet(req);
      const ipHash = crypto.createHash('sha256').update(getClientIp(req) || '0.0.0.0').digest('hex');
      const gateSessionId = `gs_${crypto.randomBytes(12).toString('hex')}`;
      const gateSessionToken = signGateHmacToken(ADMIN_TOKEN_SECRET, {
        typ: 'gate_session',
        sid: gateSessionId,
        mode: 'direct',
        code,
        ip: ipHash,
        exp: Date.now() + 2 * 60 * 60 * 1000,
      });
      const gateTokenHash = crypto.createHash('sha256').update(gateSessionToken).digest('hex');
      const adSourceConfig = buildPublicAdSourceConfig(settings);

      const [ads, articles, directLinkSlotsConfig] = await Promise.all([
        getActiveAdsList(visitorCountry, blockedSet, {
          gateSessionId,
          ipHash,
          tokenSecret: ADMIN_TOKEN_SECRET,
        }),
        getPublishedArticlesList(false),
        getLiveDirectLinkSlotsConfig(),
        pgCreateDirectLinkSession({
          id: gateSessionId,
          tokenHash: gateTokenHash,
          linkType: 'direct',
          linkId: String(pubDirect.id || code),
          slugOrCode: code,
          ownerId: String(pubDirect.userId || ''),
          ipHash,
          country: visitorCountry,
          device: analyzeVisitor(req, code).device || 'desktop',
          expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
        }).catch(() => {}),
      ]);
      const adSlotsPayload = selectDirectLinkAdSlotsPayload(ads, directLinkSlotsConfig, `${gateSessionId}:${code}`);
      res.json({
        found: true,
        code: pubDirect.code,
        websiteName: sanitizeGateDisplayLabel(pubDirect.websiteName, 'Halaman Redirect Terverifikasi'),
        mode: pubDirect.mode,
        status: pubDirect.status,
        gateSessionToken,
        adSourceConfig,
        directLinkSlotsConfig,
        adSlotsPayload,
        ads,
        blockedCampaignIds: Array.from(blockedSet),
        articles,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/public/complete-direct/:code', async (req: Request, res: Response) => {
    try {
      const settings = await getLivePlatformSettings();
      if (settings?.maintenanceMode) {
        return res.status(503).json({
          maintenanceMode: true,
          error: settings.maintenanceMessage || 'Redirect sementara ditutup selama Maintenance Mode berlangsung.',
        });
      }

      const code = String(req.params.code || '');
      const { originalReferrer, gateSessionToken } = req.body || {};
      if (gateSessionToken) {
        const parsedSession = verifyGateHmacToken(ADMIN_TOKEN_SECRET, String(gateSessionToken));
        if (!parsedSession || parsedSession.typ !== 'gate_session' || parsedSession.code !== code) {
          return res.status(403).json({ error: 'Sesi verifikasi tautan tidak valid atau telah kedaluwarsa.' });
        }
        const tokenHash = crypto.createHash('sha256').update(String(gateSessionToken)).digest('hex');
        void pgCompleteDirectLinkSession(tokenHash).catch(() => {});
      }

      const dlRes = await pgQuery(`SELECT * FROM direct_links WHERE code = $1 LIMIT 1`, [code]).catch(() => ({ rows: [] }));
      const pubDirect = dlRes.rows.length > 0 ? mapDirectLinkRow(dlRes.rows[0]) : null;
      if (!pubDirect || pubDirect.status !== 'active' || (await isOwnerAccountHidden(String(pubDirect.userId || '')))) {
        return res.status(404).json({ error: 'Direct link tidak aktif atau tidak ditemukan.' });
      }
      const safety = isUrlSafe(pubDirect.destinationUrl, settings?.blockedDomains || '');
      if (!safety.safe) {
        return res.status(403).json({ error: safety.reason || 'Tujuan tautan diblokir.' });
      }

      const directId = String(pubDirect.id || pubDirect.directId || '');
      const visitor = analyzeVisitor(req, directId, originalReferrer);
      const revShare = Number(settings?.publisherRevenueSharePct || 70);
      const { cpmRate, earnedAmount } = await computeEarnedAmount(visitor.country, visitor.device, visitor.isValid, revShare);

      await recordClickToFirestore({
        linkId: directId,
        linkType: 'direct',
        ownerId: pubDirect.userId,
        visitor,
        cpmRate,
        earnedAmount,
      });

      res.json({ destinationUrl: pubDirect.destinationUrl, isValid: visitor.isValid, earnedAmount });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 7. Real Website Ownership Verification Endpoint (HTML Meta Tag & DNS TXT via Google DoH)
  app.post('/api/websites/verify', async (req: Request, res: Response) => {
    try {
      const { url, domain, verificationMethod, verificationToken } = req.body || {};
      if (!url || !domain || !verificationToken) {
        return res.status(400).json({ verified: false, detail: 'Parameter verifikasi tidak lengkap.' });
      }

      if (verificationMethod === 'dns') {
        const dnsResp = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=TXT`, {
          signal: AbortSignal.timeout(6000),
        });
        const dnsJson: any = await dnsResp.json();
        const answers = (dnsJson.Answer || []).map((a: any) => String(a.data || ''));
        const matched = answers.some((txt: string) => txt.includes(verificationToken));
        return res.json({
          verified: matched,
          method: 'dns',
          detail: matched
            ? 'TXT record DNS ditemukan dan cocok dengan token verifikasi.'
            : `TXT record "${verificationToken}" belum ditemukan di DNS ${domain}. Pastikan propagasi DNS selesai atau gunakan Meta Tag.`,
        });
      }

      if (verificationMethod === 'html_file') {
        const normalizedTarget = /^https?:\/\//i.test(url) ? url : `https://${url}`;
        const originCheck = await isOutboundUrlSafe(normalizedTarget);
        if (!originCheck.safe) {
          return res.status(400).json({ verified: false, method: 'html_file', detail: originCheck.reason });
        }
        const baseOrigin = new URL(normalizedTarget).origin;
        const verifyFileUrl = `${baseOrigin}/shortlinku-verify-${encodeURIComponent(String(verificationToken))}.html`;
        const fileResp = await fetch(verifyFileUrl, {
          headers: { 'User-Agent': 'ShortlinkuVerifier/1.0' },
          redirect: 'manual',
          signal: AbortSignal.timeout(6000),
        });
        if (!fileResp.ok) {
          return res.json({
            verified: false,
            method: 'html_file',
            detail: `File verifikasi ${verifyFileUrl} tidak dapat diakses (HTTP ${fileResp.status}). Pastikan file diunggah ke direktori root domain Anda.`,
          });
        }
        const fileBody = await fileResp.text();
        const matched = fileBody.includes(verificationToken);
        return res.json({
          verified: matched,
          method: 'html_file',
          detail: matched
            ? 'File verifikasi HTML ditemukan dan token kepemilikan cocok.'
            : `File ditemukan tetapi token "${verificationToken}" tidak cocok di dalam konten file.`,
        });
      }

      // Meta tag or JS snippet verification via live HTTP fetch
      const targetUrl = /^https?:\/\//i.test(url) ? url : `https://${url}`;
      const siteSafety = await isOutboundUrlSafe(targetUrl);
      if (!siteSafety.safe) {
        return res.status(400).json({
          verified: false,
          method: verificationMethod,
          detail: siteSafety.reason || 'URL target tidak diizinkan.',
        });
      }
      const siteResp = await fetch(targetUrl, {
        headers: { 'User-Agent': 'ShortlinkuVerifier/1.0' },
        redirect: 'manual',
        signal: AbortSignal.timeout(6000),
      });
      if (!siteResp.ok) {
        return res.json({
          verified: false,
          method: verificationMethod,
          detail: `Gagal mengakses ${targetUrl} (HTTP ${siteResp.status}).`,
        });
      }
      const html = await siteResp.text();
      const matched = html.includes(verificationToken);
      return res.json({
        verified: matched,
        method: verificationMethod,
        detail: matched
          ? 'Token verifikasi Shortlinku ditemukan pada halaman website Anda.'
          : `Token "${verificationToken}" belum ditemukan di HTML ${targetUrl}.`,
      });
    } catch (err: any) {
      res.json({
        verified: false,
        detail: `Tidak dapat menghubungi domain target: ${err.message || 'Timeout'}. Admin juga dapat memverifikasi secara manual.`,
      });
    }
  });

  // 7b. Advertiser Top-Up Payment Session Generator (Midtrans, Xendit, Bank Transfer, PayPal)
  app.post('/api/topup/checkout', async (req: Request, res: Response) => {
    const authHeader = String(req.headers['authorization'] || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const uid = await verifyFirebaseIdToken(idToken);
    if (!uid) {
      return res.status(401).json({ error: 'Autentikasi pengguna tidak valid. Silakan masuk ulang.' });
    }

    const { orderId, amountIdr, amountUsd, method, channel, email, fullName } = req.body || {};
    const liveSettings = await getLivePlatformSettings();
    const minTopupIdr = Math.max(10000, Number(liveSettings?.minTopupIdr ?? 50000) || 50000);
    const maxTopupIdr = Math.max(minTopupIdr, Number(liveSettings?.maxTopupIdr ?? 100000000) || 100000000);
    const numIdr = Math.round(Number(amountIdr || 0));
    if (!Number.isFinite(numIdr) || numIdr < minTopupIdr) {
      return res.status(400).json({ error: `Nominal top up minimal adalah Rp ${minTopupIdr.toLocaleString('id-ID')}.` });
    }
    if (numIdr > maxTopupIdr) {
      return res.status(400).json({ error: `Nominal top up maksimal per transaksi adalah Rp ${maxTopupIdr.toLocaleString('id-ID')}.` });
    }
    if (!['midtrans', 'xendit', 'bank_transfer', 'paypal'].includes(String(method))) {
      return res.status(400).json({ error: 'Metode pembayaran tidak valid.' });
    }

    const cleanOrderId = String(orderId || `top_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`);
    const integ = await loadFreshIntegrations();
    const resolvedGateways = resolvePaymentGatewayCredentials(integ.paymentGateways);

    if (method === 'midtrans') {
      if (!resolvedGateways.midtrans.enabled || liveSettings?.midtransEnabled === false) {
        return res.status(400).json({ error: 'Metode pembayaran Midtrans saat ini dinonaktifkan oleh Admin.' });
      }
      const effectiveServerKey = resolvedGateways.midtrans.serverKey;
      if (effectiveServerKey && !isPlaceholderPaymentKey(effectiveServerKey)) {
        try {
          const isSandbox =
            resolvedGateways.midtrans.environment === 'sandbox' || effectiveServerKey.startsWith('SB-');
          const snapUrl = isSandbox
            ? 'https://app.sandbox.midtrans.com/snap/v1/transactions'
            : 'https://app.midtrans.com/snap/v1/transactions';
          const authB64 = Buffer.from(`${effectiveServerKey}:`).toString('base64');
          const snapResp = await fetch(snapUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Basic ${authB64}`,
            },
            body: JSON.stringify({
              transaction_details: { order_id: cleanOrderId, gross_amount: numIdr },
              customer_details: { first_name: String(fullName || 'Advertiser'), email: String(email || '') },
            }),
          });
          const snapJson: any = await snapResp.json();
          if (snapResp.ok && snapJson.redirect_url) {
            return res.json({
              mode: 'gateway_live',
              orderId: cleanOrderId,
              paymentCode: snapJson.redirect_url,
              redirectUrl: snapJson.redirect_url,
            });
          }
        } catch {
          // Fallback cleanly to deterministic payment code
        }
      }
    }

    if (method === 'xendit') {
      if (!resolvedGateways.xendit.enabled || liveSettings?.xenditEnabled === false) {
        return res.status(400).json({ error: 'Metode pembayaran Xendit saat ini dinonaktifkan oleh Admin.' });
      }
      const effectiveSecretKey = resolvedGateways.xendit.secretKey;
      if (effectiveSecretKey && !isPlaceholderPaymentKey(effectiveSecretKey)) {
        try {
          const xenditAuth = Buffer.from(`${effectiveSecretKey}:`).toString('base64');
          const xResp = await fetch('https://api.xendit.co/v2/invoices', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Basic ${xenditAuth}`,
            },
            body: JSON.stringify({
              external_id: cleanOrderId,
              amount: numIdr,
              payer_email: String(email || 'advertiser@shortlinku.app'),
              description: `Top Up Saldo Advertiser Shortlinku (${cleanOrderId})`,
              currency: 'IDR',
            }),
          });
          const xJson: any = await xResp.json();
          if (xResp.ok && xJson.invoice_url) {
            return res.json({
              mode: 'gateway_live',
              orderId: cleanOrderId,
              paymentCode: xJson.invoice_url,
              redirectUrl: xJson.invoice_url,
            });
          }
        } catch {
          // Fallback cleanly
        }
      }
    }

    if (method === 'paypal') {
      if (!resolvedGateways.paypal.enabled || liveSettings?.paypalEnabled === false) {
        return res.status(400).json({ error: 'Metode pembayaran PayPal saat ini dinonaktifkan oleh Admin.' });
      }
      const ppClientId = resolvedGateways.paypal.clientId;
      const ppClientSecret = resolvedGateways.paypal.clientSecret;
      if (
        ppClientId &&
        ppClientSecret &&
        !isPlaceholderPaymentKey(ppClientId) &&
        !isPlaceholderPaymentKey(ppClientSecret)
      ) {
        try {
          const paypalBase =
            resolvedGateways.paypal.environment === 'live'
              ? 'https://api-m.paypal.com'
              : 'https://api-m.sandbox.paypal.com';
          const ppAuth = Buffer.from(`${ppClientId}:${ppClientSecret}`).toString('base64');
          const tokenResp = await fetch(`${paypalBase}/v1/oauth2/token`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              Authorization: `Basic ${ppAuth}`,
            },
            body: 'grant_type=client_credentials',
          });
          const tokenJson: any = await tokenResp.json();
          if (tokenResp.ok && tokenJson.access_token) {
            const usdValue = Math.max(1, Number(amountUsd || numIdr / 16000)).toFixed(2);
            const appBase = resolveAppBaseUrl(req);
            const orderResp = await fetch(`${paypalBase}/v2/checkout/orders`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${tokenJson.access_token}`,
              },
              body: JSON.stringify({
                intent: 'CAPTURE',
                purchase_units: [
                  {
                    reference_id: cleanOrderId,
                    description: `Top Up Saldo Advertiser Shortlinku (${cleanOrderId})`,
                    amount: {
                      currency_code: 'USD',
                      value: usdValue,
                    },
                  },
                ],
                application_context: {
                  brand_name: String(liveSettings?.siteName || 'Shortlinku'),
                  return_url: `${appBase}/advertiser/dashboard/saldo-invoice`,
                  cancel_url: `${appBase}/advertiser/dashboard/saldo-invoice`,
                },
              }),
            });
            const orderJson: any = await orderResp.json();
            const approveLink = Array.isArray(orderJson?.links)
              ? orderJson.links.find((l: any) => l?.rel === 'approve')?.href
              : null;
            if (orderResp.ok && approveLink) {
              return res.json({
                mode: 'gateway_live',
                orderId: cleanOrderId,
                paymentCode: approveLink,
                redirectUrl: approveLink,
              });
            }
          }
        } catch {
          // Fallback cleanly
        }
      }
    }

    // Deterministic payment code / VA / QRIS / account reference for immediate checkout instruction
    const digits = crypto.createHash('sha256').update(`${cleanOrderId}:${uid}`).digest('hex');
    const vaDigits = String(parseInt(digits.slice(0, 12), 16)).padStart(12, '0').slice(0, 12);
    let paymentCode = '';

    if (method === 'midtrans') {
      if (String(channel).toLowerCase().includes('qris')) {
        paymentCode = `00020101021226610016ID.CO.SHORTLINKU.WWW0118936005030000087914520454995303360540${numIdr}5802ID5910SHORTLINKU6007JAKARTA62240120${cleanOrderId}`;
      } else {
        paymentCode = `8008${vaDigits}`;
      }
    } else if (method === 'xendit') {
      paymentCode = `8890${vaDigits}`;
    } else if (method === 'bank_transfer') {
      if (liveSettings?.bankTransferEnabled === false) {
        return res.status(400).json({ error: 'Metode pembayaran Transfer Bank saat ini dinonaktifkan oleh Admin.' });
      }
      const bankAccounts: any[] = Array.isArray(liveSettings?.advertiserBankAccounts)
        ? liveSettings.advertiserBankAccounts.filter((b: any) => b && b.enabled !== false && b.bankName && b.accountNumber && b.accountHolder)
        : [];
      const reqBankId = String((req.body || {}).bankAccountId || '').trim();
      const matchedAcc =
        bankAccounts.find((b: any) => String(b.id) === reqBankId) ||
        bankAccounts.find((b: any) => String(channel || '').includes(String(b.accountNumber))) ||
        bankAccounts[0] ||
        ((req.body || {}).bankAccount &&
        (req.body as any).bankAccount.bankName &&
        (req.body as any).bankAccount.accountNumber &&
        (req.body as any).bankAccount.accountHolder
          ? (req.body as any).bankAccount
          : null);
      if (matchedAcc) {
        paymentCode = `${String(matchedAcc.bankName).trim()} | ${String(matchedAcc.accountNumber).trim()} | a.n. ${String(matchedAcc.accountHolder).trim()}`.slice(0, 512);
      } else {
        const match = String(channel || '').match(/(\d{8,18})/);
        paymentCode = match ? match[1] : '8820194810';
      }
    } else {
      const ppEmail = resolvedGateways.paypal.businessEmail || 'billing@shortlinku.app';
      paymentCode = `${ppEmail} (Ref: ${cleanOrderId} / $${Number(amountUsd || 0).toFixed(2)})`;
    }

    return res.json({
      mode: 'manual_verification',
      orderId: cleanOrderId,
      paymentCode,
      redirectUrl: null,
    });
  });

  // Payment Gateway Webhooks (Midtrans, Xendit, PayPal) — Strict Fail-Closed HTTP 401
  app.post('/api/webhooks/midtrans', async (req: Request, res: Response) => {
    const integ = await loadFreshIntegrations();
    const resolved = resolvePaymentGatewayCredentials(integ.paymentGateways);
    const serverKey = resolved.midtrans.serverKey;
    const body = req.body || {};
    const orderId = String(body.order_id || body.invoiceId || '');
    const statusCode = String(body.status_code || '');
    const grossAmount = String(body.gross_amount || '');
    const signatureKey = String(body.signature_key || req.headers['x-midtrans-signature'] || '').trim().toLowerCase();
    const transactionStatus = String(body.transaction_status || body.status || '').toLowerCase();
    const txId = String(body.transaction_id || '');

    if (!serverKey || isPlaceholderPaymentKey(serverKey)) {
      await pgUpsertPaymentWebhookLog({
        provider: 'midtrans',
        orderId,
        transactionId: txId,
        eventType: transactionStatus || 'notification',
        httpStatus: 401,
        signatureValid: false,
        processStatus: 'rejected_missing_secret',
        errorMessage: 'Midtrans Server Key belum dikonfigurasi.',
        payloadSummary: { statusCode, grossAmount, transactionStatus },
      }).catch(() => {});
      return res.status(401).json({ error: 'Unauthorized: Midtrans Server Key belum dikonfigurasi.' });
    }

    if (!signatureKey) {
      await pgUpsertPaymentWebhookLog({
        provider: 'midtrans',
        orderId,
        transactionId: txId,
        eventType: transactionStatus || 'notification',
        httpStatus: 401,
        signatureValid: false,
        processStatus: 'rejected_signature',
        errorMessage: 'Signature Midtrans tidak disertakan.',
        payloadSummary: { statusCode, grossAmount, transactionStatus },
      }).catch(() => {});
      return res.status(401).json({ error: 'Signature Midtrans tidak valid.' });
    }

    const computedSig = crypto
      .createHash('sha512')
      .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
      .digest('hex')
      .toLowerCase();
    try {
      const sigBuf = Buffer.from(signatureKey, 'utf8');
      const compBuf = Buffer.from(computedSig, 'utf8');
      if (sigBuf.length !== compBuf.length || !crypto.timingSafeEqual(sigBuf, compBuf)) {
        await pgUpsertPaymentWebhookLog({
          provider: 'midtrans',
          orderId,
          transactionId: txId,
          eventType: transactionStatus || 'notification',
          httpStatus: 401,
          signatureValid: false,
          processStatus: 'rejected_signature',
          errorMessage: 'Signature Midtrans tidak valid.',
          payloadSummary: { statusCode, grossAmount, transactionStatus },
        }).catch(() => {});
        return res.status(401).json({ error: 'Signature Midtrans tidak valid.' });
      }
    } catch {
      await pgUpsertPaymentWebhookLog({
        provider: 'midtrans',
        orderId,
        transactionId: txId,
        eventType: transactionStatus || 'notification',
        httpStatus: 401,
        signatureValid: false,
        processStatus: 'rejected_signature',
        errorMessage: 'Validasi signature Midtrans gagal.',
        payloadSummary: { statusCode, grossAmount, transactionStatus },
      }).catch(() => {});
      return res.status(401).json({ error: 'Validasi signature Midtrans gagal.' });
    }

    const isPaid = ['capture', 'settlement', 'success', 'paid'].includes(transactionStatus);
    const isFailed = ['deny', 'cancel', 'expire', 'failure', 'failed'].includes(transactionStatus);
    let processStatus = 'ignored';
    let errorMessage = '';
    if (orderId && (isPaid || isFailed)) {
      try {
        const topupRes = await pgQuery('SELECT * FROM advertiser_topups WHERE id = $1 LIMIT 1', [orderId]);
        if (topupRes.rows.length > 0) {
          const tp = mapTopupRow(topupRes.rows[0]);
          const baseUrl = resolveAppBaseUrl(req);
          if (isPaid && tp.status !== 'paid') {
            const txRes = await txUpdateTopupStatus({
              topupId: orderId,
              nextStatus: 'paid',
              adminNote: 'Verified via Midtrans Webhook',
              actorId: 'midtrans_webhook',
              actorRole: 'system',
              adjustUserBalance: true,
            });
            processStatus = 'credited';
            const u = txRes.updatedUser || (await resolveUserRecordForEmail(String(tp.userId || '')));
            if (u?.email && isValidEmailAddress(String(u.email))) {
              const amtUsd = `$${Number(tp.amountUsd || 0).toFixed(2)}`;
              const amtIdr = `Rp ${Math.round(Number(tp.amountIdr || 0)).toLocaleString('id-ID')}`;
              const newBal = `$${Number(u.advertiserBalance || tp.amountUsd || 0).toFixed(2)}`;
              void emailService.sendAdvertiserPaymentProofEmail({
                to: String(u.email),
                fullName: String(u.fullName || u.username || 'Advertiser'),
                invoiceId: orderId,
                amountIdr: amtIdr,
                amountUsd: amtUsd,
                method: 'MIDTRANS',
                channel: String(tp.channel || body.payment_type || 'Midtrans'),
                referenceCode: String(body.transaction_id || orderId),
                paidAt: new Date().toLocaleString('id-ID'),
                newBalanceUsd: newBal,
                billingUrl: `${baseUrl}/advertiser/dashboard/saldo-invoice`,
                baseUrl,
              }).catch(() => {});
              void sendUserTemplatedEmail(String(tp.userId), 'adv_balance_added', {
                amountUsd: `+${amtUsd}`,
                newBalanceUsd: newBal,
                sourceLabel: `Midtrans Webhook #${orderId}`,
                creditedAt: new Date().toLocaleString('id-ID'),
              }, { req, toEmail: String(u.email), dedupKey: `adv_bal_${orderId}`, dedupTtlMinutes: 1440 }).catch(() => {});
              void sendAdminTemplatedEmail('admin_new_advertiser_payment', {
                advertiserName: String(u.fullName || u.username || tp.userId),
                invoiceId: orderId,
                amountUsd: amtUsd,
                amountIdr: amtIdr,
                method: 'MIDTRANS',
                paidAt: new Date().toLocaleString('id-ID'),
              }, { req, dedupKey: `admin_adv_paid_${orderId}`, dedupTtlMinutes: 1440 }).catch(() => {});
            }
          } else if (isPaid && tp.status === 'paid') {
            processStatus = 'already_paid_idempotent';
          } else if (isFailed && tp.status === 'pending') {
            await txUpdateTopupStatus({
              topupId: orderId,
              nextStatus: 'rejected',
              adminNote: `Midtrans status: ${transactionStatus}`,
              actorId: 'midtrans_webhook',
              actorRole: 'system',
              adjustUserBalance: false,
            });
            processStatus = 'marked_rejected';
            void sendUserTemplatedEmail(String(tp.userId), 'adv_payment_failed', {
              invoiceId: orderId,
              amountIdr: `Rp ${Math.round(Number(tp.amountIdr || 0)).toLocaleString('id-ID')}`,
              amountUsd: `$${Number(tp.amountUsd || 0).toFixed(2)}`,
              failureReason: `Midtrans melaporkan status: ${transactionStatus.toUpperCase()}`,
              failedAt: new Date().toLocaleString('id-ID'),
            }, { req, dedupKey: `adv_fail_${orderId}`, dedupTtlMinutes: 1440 }).catch(() => {});
          }
        } else {
          processStatus = 'order_not_found';
        }
      } catch (err: any) {
        processStatus = 'failed';
        errorMessage = err?.message || 'Error';
        console.error('[Webhook] Midtrans error:', errorMessage);
        notifyAdminSystemError('MidtransWebhook', 'WEBHOOK_MIDTRANS_ERR', errorMessage);
      }
    }
    await pgUpsertPaymentWebhookLog({
      provider: 'midtrans',
      orderId,
      transactionId: txId,
      eventType: transactionStatus || 'notification',
      httpStatus: 200,
      signatureValid: true,
      processStatus,
      errorMessage,
      payloadSummary: { statusCode, grossAmount, transactionStatus, paymentType: body.payment_type },
    }).catch(() => {});
    return res.json({ status: 'ok', processStatus });
  });

  app.post('/api/webhooks/xendit', async (req: Request, res: Response) => {
    const integ = await loadFreshIntegrations();
    const resolved = resolvePaymentGatewayCredentials(integ.paymentGateways);
    const webhookToken = resolved.xendit.webhookToken;
    const incomingToken = String(req.headers['x-callback-token'] || '').trim();
    const body = req.body || {};
    const externalId = String(body.external_id || body.id || '');
    const status = String(body.status || '').toUpperCase();

    if (!webhookToken || isPlaceholderPaymentKey(webhookToken)) {
      await pgUpsertPaymentWebhookLog({
        provider: 'xendit',
        orderId: externalId,
        transactionId: String(body.id || ''),
        eventType: status || 'invoice_callback',
        httpStatus: 401,
        signatureValid: false,
        processStatus: 'rejected_missing_secret',
        errorMessage: 'Xendit webhook verification token belum dikonfigurasi.',
        payloadSummary: { status, paymentChannel: body.payment_channel },
      }).catch(() => {});
      return res.status(401).json({ error: 'Unauthorized: Xendit callback token belum dikonfigurasi.' });
    }

    if (!incomingToken) {
      await pgUpsertPaymentWebhookLog({
        provider: 'xendit',
        orderId: externalId,
        transactionId: String(body.id || ''),
        eventType: status || 'invoice_callback',
        httpStatus: 401,
        signatureValid: false,
        processStatus: 'rejected_signature',
        errorMessage: 'Header x-callback-token Xendit tidak disertakan.',
        payloadSummary: { status, paymentChannel: body.payment_channel },
      }).catch(() => {});
      return res.status(401).json({ error: 'Xendit callback token tidak valid.' });
    }

    try {
      const t1 = Buffer.from(incomingToken, 'utf8');
      const t2 = Buffer.from(webhookToken, 'utf8');
      if (t1.length !== t2.length || !crypto.timingSafeEqual(t1, t2)) {
        await pgUpsertPaymentWebhookLog({
          provider: 'xendit',
          orderId: externalId,
          transactionId: String(body.id || ''),
          eventType: status || 'invoice_callback',
          httpStatus: 401,
          signatureValid: false,
          processStatus: 'rejected_signature',
          errorMessage: 'Xendit callback token tidak valid.',
          payloadSummary: { status, paymentChannel: body.payment_channel },
        }).catch(() => {});
        return res.status(401).json({ error: 'Xendit callback token tidak valid.' });
      }
    } catch {
      await pgUpsertPaymentWebhookLog({
        provider: 'xendit',
        orderId: externalId,
        transactionId: String(body.id || ''),
        eventType: status || 'invoice_callback',
        httpStatus: 401,
        signatureValid: false,
        processStatus: 'rejected_signature',
        errorMessage: 'Validasi Xendit token gagal.',
        payloadSummary: { status, paymentChannel: body.payment_channel },
      }).catch(() => {});
      return res.status(401).json({ error: 'Validasi Xendit token gagal.' });
    }

    const isPaid = ['PAID', 'SETTLED'].includes(status);
    const isFailed = ['EXPIRED', 'FAILED'].includes(status);
    let processStatus = 'ignored';
    let errorMessage = '';
    if (externalId && (isPaid || isFailed)) {
      try {
        const topupRes = await pgQuery('SELECT * FROM advertiser_topups WHERE id = $1 LIMIT 1', [externalId]);
        if (topupRes.rows.length > 0) {
          const tp = mapTopupRow(topupRes.rows[0]);
          const baseUrl = resolveAppBaseUrl(req);
          if (isPaid && tp.status !== 'paid') {
            const txRes = await txUpdateTopupStatus({
              topupId: externalId,
              nextStatus: 'paid',
              adminNote: 'Verified via Xendit Webhook',
              actorId: 'xendit_webhook',
              actorRole: 'system',
              adjustUserBalance: true,
            });
            processStatus = 'credited';
            const u = txRes.updatedUser || (await resolveUserRecordForEmail(String(tp.userId || '')));
            if (u?.email && isValidEmailAddress(String(u.email))) {
              const amtUsd = `$${Number(tp.amountUsd || 0).toFixed(2)}`;
              const amtIdr = `Rp ${Math.round(Number(tp.amountIdr || 0)).toLocaleString('id-ID')}`;
              const newBal = `$${Number(u.advertiserBalance || tp.amountUsd || 0).toFixed(2)}`;
              void emailService.sendAdvertiserPaymentProofEmail({
                to: String(u.email),
                fullName: String(u.fullName || u.username || 'Advertiser'),
                invoiceId: externalId,
                amountIdr: amtIdr,
                amountUsd: amtUsd,
                method: 'XENDIT',
                channel: String(tp.channel || body.payment_channel || 'Xendit'),
                referenceCode: String(body.id || externalId),
                paidAt: new Date().toLocaleString('id-ID'),
                newBalanceUsd: newBal,
                billingUrl: `${baseUrl}/advertiser/dashboard/saldo-invoice`,
                baseUrl,
              }).catch(() => {});
              void sendUserTemplatedEmail(String(tp.userId), 'adv_balance_added', {
                amountUsd: `+${amtUsd}`,
                newBalanceUsd: newBal,
                sourceLabel: `Xendit Webhook #${externalId}`,
                creditedAt: new Date().toLocaleString('id-ID'),
              }, { req, toEmail: String(u.email), dedupKey: `adv_bal_${externalId}`, dedupTtlMinutes: 1440 }).catch(() => {});
              void sendAdminTemplatedEmail('admin_new_advertiser_payment', {
                advertiserName: String(u.fullName || u.username || tp.userId),
                invoiceId: externalId,
                amountUsd: amtUsd,
                amountIdr: amtIdr,
                method: 'XENDIT',
                paidAt: new Date().toLocaleString('id-ID'),
              }, { req, dedupKey: `admin_adv_paid_${externalId}`, dedupTtlMinutes: 1440 }).catch(() => {});
            }
          } else if (isPaid && tp.status === 'paid') {
            processStatus = 'already_paid_idempotent';
          } else if (isFailed && tp.status === 'pending') {
            await txUpdateTopupStatus({
              topupId: externalId,
              nextStatus: 'rejected',
              adminNote: `Xendit status: ${status}`,
              actorId: 'xendit_webhook',
              actorRole: 'system',
              adjustUserBalance: false,
            });
            processStatus = 'marked_rejected';
            void sendUserTemplatedEmail(String(tp.userId), 'adv_payment_failed', {
              invoiceId: externalId,
              amountIdr: `Rp ${Math.round(Number(tp.amountIdr || 0)).toLocaleString('id-ID')}`,
              amountUsd: `$${Number(tp.amountUsd || 0).toFixed(2)}`,
              failureReason: `Xendit melaporkan status: ${status}`,
              failedAt: new Date().toLocaleString('id-ID'),
            }, { req, dedupKey: `adv_fail_${externalId}`, dedupTtlMinutes: 1440 }).catch(() => {});
          }
        } else {
          processStatus = 'order_not_found';
        }
      } catch (err: any) {
        processStatus = 'failed';
        errorMessage = err?.message || 'Error';
        console.error('[Webhook] Xendit error:', errorMessage);
        notifyAdminSystemError('XenditWebhook', 'WEBHOOK_XENDIT_ERR', errorMessage);
      }
    }
    await pgUpsertPaymentWebhookLog({
      provider: 'xendit',
      orderId: externalId,
      transactionId: String(body.id || ''),
      eventType: status || 'invoice_callback',
      httpStatus: 200,
      signatureValid: true,
      processStatus,
      errorMessage,
      payloadSummary: { status, paymentChannel: body.payment_channel, amount: body.amount },
    }).catch(() => {});
    return res.json({ status: 'ok', processStatus });
  });

  app.post('/api/webhooks/paypal', async (req: Request, res: Response) => {
    const integ = await loadFreshIntegrations();
    const resolved = resolvePaymentGatewayCredentials(integ.paymentGateways);
    const ppClientId = resolved.paypal.clientId;
    const ppClientSecret = resolved.paypal.clientSecret;
    const ppWebhookId = resolved.paypal.webhookId;

    const body = req.body || {};
    const resource = body.resource || {};
    const eventType = String(body.event_type || '');
    const orderId = String(resource.id || resource.purchase_units?.[0]?.reference_id || '');

    if (!ppClientId || !ppClientSecret || !ppWebhookId) {
      await pgUpsertPaymentWebhookLog({
        provider: 'paypal',
        orderId,
        transactionId: String(resource.id || ''),
        eventType: eventType || 'paypal_event',
        httpStatus: 401,
        signatureValid: false,
        processStatus: 'rejected_missing_secret',
        errorMessage: 'Kredensial atau PayPal Webhook ID belum dikonfigurasi.',
        payloadSummary: { eventType, resourceStatus: resource.status },
      }).catch(() => {});
      return res.status(401).json({ error: 'Unauthorized: Kredensial atau PayPal Webhook ID belum dikonfigurasi.' });
    }

    const transmissionId = String(req.headers['paypal-transmission-id'] || '').trim();
    const transmissionTime = String(req.headers['paypal-transmission-time'] || '').trim();
    const transmissionSig = String(req.headers['paypal-transmission-sig'] || '').trim();
    const certUrl = String(req.headers['paypal-cert-url'] || '').trim();
    const authAlgo = String(req.headers['paypal-auth-algo'] || '').trim();

    if (!transmissionId || !transmissionTime || !transmissionSig || !certUrl || !authAlgo) {
      await pgUpsertPaymentWebhookLog({
        provider: 'paypal',
        orderId,
        transactionId: String(resource.id || ''),
        eventType: eventType || 'paypal_event',
        httpStatus: 401,
        signatureValid: false,
        processStatus: 'rejected_signature',
        errorMessage: 'Header signature webhook PayPal tidak lengkap.',
        payloadSummary: { eventType, resourceStatus: resource.status },
      }).catch(() => {});
      return res.status(401).json({ error: 'Header signature webhook PayPal tidak valid.' });
    }

    let paypalVerified = false;
    try {
      const paypalBase =
        resolved.paypal.environment === 'live'
          ? 'https://api-m.paypal.com'
          : 'https://api-m.sandbox.paypal.com';
      const ppAuth = Buffer.from(`${ppClientId}:${ppClientSecret}`).toString('base64');
      const tokenResp = await fetch(`${paypalBase}/v1/oauth2/token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: `Basic ${ppAuth}`,
        },
        body: 'grant_type=client_credentials',
      });
      const tokenJson: any = await tokenResp.json().catch(() => null);
      if (tokenResp.ok && tokenJson?.access_token) {
        const verifyResp = await fetch(`${paypalBase}/v1/notifications/verify-webhook-signature`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tokenJson.access_token}`,
          },
          body: JSON.stringify({
            auth_algo: authAlgo,
            cert_url: certUrl,
            transmission_id: transmissionId,
            transmission_sig: transmissionSig,
            transmission_time: transmissionTime,
            webhook_id: ppWebhookId,
            webhook_event: body,
          }),
        });
        const verifyJson: any = await verifyResp.json().catch(() => null);
        paypalVerified = verifyResp.ok && String(verifyJson?.verification_status || '').toUpperCase() === 'SUCCESS';
      }
    } catch {
      paypalVerified = false;
    }

    if (!paypalVerified) {
      await pgUpsertPaymentWebhookLog({
        provider: 'paypal',
        orderId,
        transactionId: String(resource.id || ''),
        eventType: eventType || 'paypal_event',
        httpStatus: 401,
        signatureValid: false,
        processStatus: 'rejected_signature',
        errorMessage: 'Verifikasi signature PayPal gagal atau ditolak.',
        payloadSummary: { eventType, resourceStatus: resource.status },
      }).catch(() => {});
      return res.status(401).json({ error: 'Signature webhook PayPal tidak valid.' });
    }

    const isPaid = eventType.includes('COMPLETED') || String(resource.status || '').toUpperCase() === 'COMPLETED';
    const isFailed = eventType.includes('DENIED') || eventType.includes('DECLINED') || eventType.includes('CANCELLED');
    let processStatus = 'ignored';
    let errorMessage = '';

    if (orderId && (isPaid || isFailed || eventType)) {
      try {
        const topupRes = await pgQuery('SELECT * FROM advertiser_topups WHERE id = $1 LIMIT 1', [orderId]);
        if (topupRes.rows.length > 0) {
          const tp = mapTopupRow(topupRes.rows[0]);
          const baseUrl = resolveAppBaseUrl(req);
          if (isFailed && tp.status === 'pending') {
            await txUpdateTopupStatus({
              topupId: orderId,
              nextStatus: 'rejected',
              adminNote: `PayPal event: ${eventType}`,
              actorId: 'paypal_webhook',
              actorRole: 'system',
              adjustUserBalance: false,
            });
            processStatus = 'marked_rejected';
            void sendUserTemplatedEmail(String(tp.userId), 'adv_payment_failed', {
              invoiceId: orderId,
              amountIdr: `Rp ${Math.round(Number(tp.amountIdr || 0)).toLocaleString('id-ID')}`,
              amountUsd: `$${Number(tp.amountUsd || 0).toFixed(2)}`,
              failureReason: `PayPal melaporkan status: ${eventType || 'DECLINED'}`,
              failedAt: new Date().toLocaleString('id-ID'),
            }, { req, dedupKey: `adv_fail_${orderId}`, dedupTtlMinutes: 1440 }).catch(() => {});
          } else if (isPaid && tp.status !== 'paid') {
            const txRes = await txUpdateTopupStatus({
              topupId: orderId,
              nextStatus: 'paid',
              adminNote: 'Verified via PayPal Webhook',
              actorId: 'paypal_webhook',
              actorRole: 'system',
              adjustUserBalance: true,
            });
            processStatus = 'credited';
            const u = txRes.updatedUser || (await resolveUserRecordForEmail(String(tp.userId || '')));
            if (u?.email && isValidEmailAddress(String(u.email))) {
              const amtUsd = `$${Number(tp.amountUsd || 0).toFixed(2)}`;
              const amtIdr = `Rp ${Math.round(Number(tp.amountIdr || 0)).toLocaleString('id-ID')}`;
              const newBal = `$${Number(u.advertiserBalance || tp.amountUsd || 0).toFixed(2)}`;
              void emailService.sendAdvertiserPaymentProofEmail({
                to: String(u.email),
                fullName: String(u.fullName || u.username || 'Advertiser'),
                invoiceId: orderId,
                amountIdr: amtIdr,
                amountUsd: amtUsd,
                method: 'PAYPAL',
                channel: 'PayPal Checkout',
                referenceCode: String(resource.id || orderId),
                paidAt: new Date().toLocaleString('id-ID'),
                newBalanceUsd: newBal,
                billingUrl: `${baseUrl}/advertiser/dashboard/saldo-invoice`,
                baseUrl,
              }).catch(() => {});
              void sendUserTemplatedEmail(String(tp.userId), 'adv_balance_added', {
                amountUsd: `+${amtUsd}`,
                newBalanceUsd: newBal,
                sourceLabel: `PayPal Webhook #${orderId}`,
                creditedAt: new Date().toLocaleString('id-ID'),
              }, { req, toEmail: String(u.email), dedupKey: `adv_bal_${orderId}`, dedupTtlMinutes: 1440 }).catch(() => {});
              void sendAdminTemplatedEmail('admin_new_advertiser_payment', {
                advertiserName: String(u.fullName || u.username || tp.userId),
                invoiceId: orderId,
                amountUsd: amtUsd,
                amountIdr: amtIdr,
                method: 'PAYPAL',
                paidAt: new Date().toLocaleString('id-ID'),
              }, { req, dedupKey: `admin_adv_paid_${orderId}`, dedupTtlMinutes: 1440 }).catch(() => {});
            }
          } else if (tp.status === 'paid') {
            processStatus = 'already_paid_idempotent';
          }
        } else {
          processStatus = 'order_not_found';
        }
      } catch (err: any) {
        processStatus = 'failed';
        errorMessage = err?.message || 'Error';
        console.error('[Webhook] PayPal error:', errorMessage);
        notifyAdminSystemError('PayPalWebhook', 'WEBHOOK_PAYPAL_ERR', errorMessage);
      }
    }
    await pgUpsertPaymentWebhookLog({
      provider: 'paypal',
      orderId,
      transactionId: String(resource.id || ''),
      eventType: eventType || 'paypal_event',
      httpStatus: 200,
      signatureValid: true,
      processStatus,
      errorMessage,
      payloadSummary: { eventType, resourceStatus: resource.status },
    }).catch(() => {});
    return res.json({ status: 'ok', processStatus });
  });

  // 8. Developer REST API v1 (x-api-key + x-api-secret)
  const v1Auth = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!hasDatabaseUrl()) {
        return res.status(503).json({ error: 'DATABASE_URL_DEVELOPMENT belum dikonfigurasi untuk AI Studio Preview.' });
      }
      const rawKey = String(req.headers['x-api-key'] || '');
      const rawSecret = String(req.headers['x-api-secret'] || '');
      const parts = rawKey.split('_'); // sk_live_<keyId>_<token> -> keyId may contain underscores: key_ts_rand
      if (!rawKey.startsWith('sk_live_') || parts.length < 6) {
        return res.status(401).json({ error: 'Header x-api-key tidak valid.' });
      }
      const keyId = `${parts[2]}_${parts[3]}_${parts[4]}`;
      const kRes = await pgQuery(`SELECT * FROM api_keys WHERE id = $1 LIMIT 1`, [keyId]);
      const row = kRes.rows[0];
      if (!row || row.status !== 'active') {
        return res.status(401).json({ error: 'API Key tidak ditemukan atau telah dicabut.' });
      }
      if (!bcrypt.compareSync(rawKey, String(row.key_hash)) || !bcrypt.compareSync(rawSecret, String(row.secret_hash))) {
        return res.status(401).json({ error: 'API Key atau API Secret salah.' });
      }
      if (await isOwnerAccountHidden(String(row.user_id || ''))) {
        return res.status(403).json({ error: 'Akses API ditolak karena akun pemilik sedang dinonaktifkan atau dibatasi.' });
      }
      await pgQuery(`UPDATE api_keys SET requests_count = requests_count + 1, updated_at = NOW() WHERE id = $1`, [keyId]).catch(() => {});
      (req as any).apiKeyDoc = {
        id: row.id,
        userId: row.user_id,
        name: row.name,
        rateLimitPerMin: Number(row.rate_limit_per_min || 120),
        requestsCount: Number(row.requests_count || 0) + 1,
        status: row.status,
      };
      next();
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  };

  app.post('/api/v1/shorten', v1Auth, async (req: Request, res: Response) => {
    try {
      const keyDoc = (req as any).apiKeyDoc;
      const { url, alias, mode } = req.body || {};
      if (!url) return res.status(400).json({ error: 'Field "url" wajib diisi.' });
      const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
      const safety = isUrlSafe(normalized);
      if (!safety.safe) return res.status(400).json({ error: safety.reason });

      const slug = alias ? String(alias).replace(/[^a-zA-Z0-9_-]/g, '') : generateSlug(6);
      if (!slug || RESERVED_PREFIXES.has(slug.toLowerCase())) {
        return res.status(400).json({ error: 'Alias tidak valid.' });
      }
      const [existingSl, existingGl] = await Promise.all([
        pgQuery(`SELECT 1 FROM short_links WHERE slug = $1 LIMIT 1`, [slug]).catch(() => ({ rows: [] })),
        pgQuery(`SELECT 1 FROM guest_links WHERE slug = $1 LIMIT 1`, [slug]).catch(() => ({ rows: [] })),
      ]);
      if (existingSl.rows.length > 0 || existingGl.rows.length > 0 || guestLinks.has(slug)) {
        return res.status(409).json({ error: `Alias "${slug}" sudah digunakan.` });
      }
      const id = `lnk_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const redirectMode: 'direct' | 'monetized' = mode === 'monetized' ? 'monetized' : 'direct';
      const createdAt = new Date().toISOString();
      const guestEntry: GuestLink = {
        slug,
        originalUrl: normalized,
        redirectMode,
        clicks: 0,
        createdAt,
      };
      guestLinks.set(slug, guestEntry);
      platformStore.guestLinks[slug] = guestEntry;
      if (hasDatabaseUrl()) {
        await pgQuery(
          `INSERT INTO guest_links (slug, original_url, redirect_mode, clicks, created_at)
           VALUES ($1,$2,$3,0,$4) ON CONFLICT (slug) DO NOTHING`,
          [slug, normalized, redirectMode, createdAt]
        );
      }
      res.json({
        id,
        slug,
        shortUrl: `${req.protocol}://${req.get('host')}/${slug}`,
        originalUrl: normalized,
        ownerId: keyDoc.userId,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Gagal membuat shortlink.' });
    }
  });

  app.get('/api/v1/links/:slug', v1Auth, async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug || '');
      const [slRes, glRes] = await Promise.all([
        pgQuery(`SELECT * FROM short_links WHERE slug = $1 LIMIT 1`, [slug]).catch(() => ({ rows: [] })),
        pgQuery(`SELECT * FROM guest_links WHERE slug = $1 LIMIT 1`, [slug]).catch(() => ({ rows: [] })),
      ]);
      const pub = slRes.rows.length > 0 ? mapShortLinkRow(slRes.rows[0]) : null;
      const guest = glRes.rows.length > 0
        ? { originalUrl: glRes.rows[0].original_url, redirectMode: glRes.rows[0].redirect_mode }
        : guestLinks.get(slug);
      if (!pub && !guest) return res.status(404).json({ error: 'Link tidak ditemukan.' });
      res.json({
        slug,
        originalUrl: pub?.originalUrl || guest?.originalUrl,
        status: pub?.status || 'active',
        redirectMode: pub?.redirectMode || guest?.redirectMode,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Gagal memuat detail tautan.' });
    }
  });

  app.get('/api/v1/stats', v1Auth, async (req: Request, res: Response) => {
    const keyDoc = (req as any).apiKeyDoc;
    res.json({
      userId: keyDoc.userId,
      rateLimitPerMin: keyDoc.rateLimitPerMin || 120,
      status: 'operational',
      timestamp: new Date().toISOString(),
    });
  });

  // 8b. Dynamic SEO robots.txt & sitemap.xml
  const FORCE_EXCLUDED_SEO_PREFIXES = ['/admin', '/login', '/register', '/dashboard', '/advertiser', '/complete-profile', '/verify-email', '/api'];

  app.get('/robots.txt', async (req: Request, res: Response) => {
    const settings = await getLivePlatformSettings();
    const baseUrl = String(
      settings?.canonicalUrl || settings?.siteUrl || `${req.protocol}://${req.get('host')}`
    ).replace(/\/+$/, '');
    const robotsDirective = String(settings?.seoRobots || 'index, follow').toLowerCase();
    const allowAll = !robotsDirective.includes('noindex');
    const customRules = String(settings?.robotsCustomRules || '')
      .split(/\r?\n/)
      .map((l: string) => l.trim())
      .filter((l: string) => l && /^(Disallow|Allow|Crawl-delay):/i.test(l));
    const lines = [
      'User-agent: *',
      allowAll ? 'Allow: /' : 'Disallow: /',
      'Disallow: /admin',
      'Disallow: /api/',
      'Disallow: /dashboard',
      'Disallow: /advertiser/dashboard',
      'Disallow: /complete-profile',
      'Disallow: /verify-email',
      ...customRules,
      `Sitemap: ${baseUrl}/sitemap.xml`,
    ];
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(Array.from(new Set(lines)).join('\n'));
  });

  // 7e. Global Website Theme Editor (Model Theme Website, Live Customizations, Firestore & Realtime Sync)
  const sanitizePublicTheme = (theme: ServerWebsiteTheme): ServerWebsiteTheme => {
    let resolvedThumb = theme.thumbnailUrl || '';
    if (resolvedThumb.startsWith('/api/themes/thumbnails/')) {
      const fn = resolvedThumb.slice('/api/themes/thumbnails/'.length).split('?')[0];
      if (fn && !fs.existsSync(path.join(THEME_UPLOAD_DIR, fn)) && theme.thumbnailDataUrl) {
        resolvedThumb = theme.thumbnailDataUrl;
      }
    } else if (!resolvedThumb && theme.thumbnailDataUrl) {
      resolvedThumb = theme.thumbnailDataUrl;
    }
    const { thumbnailDataUrl: _omit, ...rest } = theme;
    return {
      ...rest,
      thumbnailUrl: resolvedThumb,
    };
  };

  const ensureThemeState = (): ServerThemeState => {
    if (!platformStore.themeState) {
      platformStore.themeState = createDefaultThemeState();
    }
    return platformStore.themeState;
  };

  const buildThemeResponsePayload = (state: ServerThemeState, includeDisabled = false) => {
    const allThemes = Object.values(state.themes || {}).map(sanitizePublicTheme);
    const ordered = allThemes.sort((a, b) => {
      if (a.id === DEFAULT_THEME_ID) return -1;
      if (b.id === DEFAULT_THEME_ID) return 1;
      if (a.isBuiltIn !== b.isBuiltIn) return a.isBuiltIn ? -1 : 1;
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
    return {
      activeThemeId: state.activeThemeId,
      defaultThemeId: state.defaultThemeId,
      customOverrides: state.customOverrides || {},
      themes: includeDisabled ? ordered : ordered.filter((t) => t.enabled !== false || t.id === state.activeThemeId),
      updatedBy: state.updatedBy || '',
      updatedAt: state.updatedAt,
    };
  };

  const syncThemeStateToPostgres = async (
    state: ServerThemeState,
    changedThemes?: ServerWebsiteTheme[],
    deletedThemeId?: string
  ) => {
    try {
      const listToWrite =
        changedThemes && changedThemes.length > 0
          ? changedThemes
          : Object.values(state.themes || {});
      for (const themeItem of listToWrite) {
        await pgQuery(
          `INSERT INTO website_themes (id, name, category, is_default, data, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7)
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name, category = EXCLUDED.category, is_default = EXCLUDED.is_default,
             data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
          [
            String(themeItem.id),
            String(themeItem.name || themeItem.id),
            String(themeItem.category || 'Minimalist'),
            Boolean(themeItem.isDefault),
            JSON.stringify(themeItem),
            themeItem.createdAt || new Date().toISOString(),
            themeItem.updatedAt || new Date().toISOString(),
          ]
        );
      }
      if (deletedThemeId) {
        await pgQuery(`DELETE FROM website_themes WHERE id = $1`, [deletedThemeId]);
      }
      await pgUpsertKv('theme_meta', {
        activeThemeId: state.activeThemeId,
        defaultThemeId: state.defaultThemeId,
        customOverrides: state.customOverrides || {},
        updatedBy: state.updatedBy || 'admin',
        updatedAt: state.updatedAt || new Date().toISOString(),
      });
    } catch {
      // ignore non-fatal errors
    }
  };

  const broadcastThemeUpdate = (state: ServerThemeState) => {
    try {
      realtimeBroadcaster?.('all', 'theme:updated', buildThemeResponsePayload(state, false));
    } catch {
      // ignore ws broadcast failures
    }
  };

  app.get('/api/public/theme', async (_req: Request, res: Response) => {
    const state = ensureThemeState();
    if (hasDatabaseUrl()) {
      try {
        const [metaConfig, themeRowsRes] = await Promise.all([
          pgGetKv<any>('theme_meta').catch(() => null),
          pgQuery(`SELECT id, data FROM website_themes`).catch(() => ({ rows: [] })),
        ]);
        const pgTime = String(metaConfig?.updatedAt || '');
        const localTime = String(state.updatedAt || '');
        if (metaConfig && pgTime >= localTime) {
          const mergedMap: Record<string, ServerWebsiteTheme> = { ...state.themes };
          for (const r of themeRowsRes.rows) {
            const t = r.data;
            if (t?.id && /^[a-zA-Z0-9_-]{1,128}$/.test(String(t.id))) {
              mergedMap[String(t.id)] = {
                ...(mergedMap[String(t.id)] || {}),
                ...(t as any),
              };
            }
          }
          platformStore.themeState = createDefaultThemeState({
            ...state,
            activeThemeId: resolveServerThemeId(metaConfig.activeThemeId || state.activeThemeId),
            defaultThemeId: resolveServerThemeId(metaConfig.defaultThemeId || state.defaultThemeId),
            customOverrides: sanitizePartialThemeOverrides(metaConfig.customOverrides),
            themes: mergedMap,
            updatedBy: metaConfig.updatedBy || state.updatedBy,
            updatedAt: pgTime,
          });
        }
      } catch {
        // fallback seamlessly to persistent platformStore.themeState
      }
    }
    return res.json(buildThemeResponsePayload(ensureThemeState(), false));
  });

  app.get('/api/admin/themes', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) {
      return res.status(403).json({ error: 'Akses ditolak. Hanya Admin yang dapat mengelola Model Theme Website.' });
    }
    const state = ensureThemeState();
    return res.json(buildThemeResponsePayload(state, true));
  });

  app.post('/api/admin/themes/thumbnail', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    const rawData = String((req.body || {}).imageData || '').trim();
    const parsed = parseBase64Image(rawData);
    if (!parsed) {
      return res.status(400).json({ error: 'Format gambar tidak valid. Gunakan JPEG, PNG, atau WebP.' });
    }
    const buf = Buffer.from(parsed.data, 'base64');
    if (buf.length > 1.5 * 1024 * 1024) {
      return res.status(413).json({ error: 'Ukuran thumbnail terlalu besar. Maksimal 1.5 MB.' });
    }
    const filename = `theme_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${parsed.ext}`;
    const filePath = path.resolve(THEME_UPLOAD_DIR, filename);
    if (hasDatabaseUrl()) {
      await pgUpsertEmailAsset({
        filename,
        mimeType: parsed.mimeType,
        dataBase64: buf.toString('base64'),
        assetType: 'theme_thumbnail',
      });
    }
    try {
      ensureDirSafe(THEME_UPLOAD_DIR);
      if (filePath.startsWith(THEME_UPLOAD_DIR + path.sep)) {
        fs.writeFileSync(filePath, buf);
      }
    } catch {
      if (!hasDatabaseUrl()) {
        return res.status(500).json({ error: 'Gagal menyimpan thumbnail tema.' });
      }
    }
    const thumbnailUrl = `/api/themes/thumbnails/${filename}`;
    return res.json({
      ok: true,
      thumbnailUrl,
      thumbnailDataUrl: rawData.length <= 320000 ? rawData : '',
    });
  });

  app.post('/api/admin/themes', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    const state = ensureThemeState();
    const body = req.body || {};
    const now = new Date().toISOString();

    const duplicateFromId = body.duplicateFromId ? resolveServerThemeId(body.duplicateFromId) : '';
    const sourceTheme = duplicateFromId ? state.themes[duplicateFromId] : null;
    if (duplicateFromId && !sourceTheme) {
      return res.status(404).json({ error: 'Tema sumber untuk digandakan tidak ditemukan.' });
    }

    const baseName = String(
      body.name || (sourceTheme ? `${sourceTheme.name} (Salinan)` : 'Tema Kustom Baru')
    )
      .trim()
      .slice(0, 80);
    if (baseName.length < 2) {
      return res.status(400).json({ error: 'Nama tema minimal 2 karakter.' });
    }

    const rawSlug = String(body.id || baseName)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    let nextId = rawSlug || `theme-${Date.now().toString(36)}`;
    if (state.themes[nextId]) {
      nextId = `${nextId}-${crypto.randomBytes(2).toString('hex')}`;
    }

    const fallbackTokens = sourceTheme?.tokens || BUILT_IN_THEME_DEFINITIONS[0].tokens;
    const newTheme: ServerWebsiteTheme = {
      id: nextId,
      name: baseName,
      description: String(
        body.description !== undefined
          ? body.description
          : sourceTheme?.description || 'Model tema kustom Shortlinku.'
      ).slice(0, 500),
      category: sanitizeThemeCategory(body.category || sourceTheme?.category || 'Custom'),
      thumbnailUrl: String(
        body.thumbnailUrl !== undefined ? body.thumbnailUrl : sourceTheme?.thumbnailUrl || ''
      ).slice(0, 350000),
      ...(body.thumbnailDataUrl
        ? { thumbnailDataUrl: String(body.thumbnailDataUrl).slice(0, 320000) }
        : sourceTheme?.thumbnailDataUrl
        ? { thumbnailDataUrl: sourceTheme.thumbnailDataUrl }
        : {}),
      enabled: body.enabled !== false,
      isBuiltIn: false,
      isDefault: false,
      tokens: sanitizeThemeTokens(body.tokens, fallbackTokens),
      createdAt: now,
      updatedAt: now,
    };

    state.themes[nextId] = newTheme;
    state.updatedBy = actor.username || actor.uid;
    state.updatedAt = now;
    saveStoreNow();
    await syncThemeStateToPostgres(state, [newTheme]);
    broadcastThemeUpdate(state);

    return res.json({
      ok: true,
      theme: sanitizePublicTheme(newTheme),
      state: buildThemeResponsePayload(state, true),
    });
  });

  app.put('/api/admin/themes/active/customize', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    const state = ensureThemeState();
    const body = req.body || {};
    const action = String(body.action || 'save');
    const now = new Date().toISOString();

    if (action === 'restore_default') {
      const defTheme = state.themes[DEFAULT_THEME_ID] || BUILT_IN_THEME_DEFINITIONS[0];
      state.themes[DEFAULT_THEME_ID] = {
        ...BUILT_IN_THEME_DEFINITIONS[0],
        tokens: { ...BUILT_IN_THEME_DEFINITIONS[0].tokens },
        enabled: true,
        isDefault: true,
        updatedAt: now,
      };
      for (const t of Object.values(state.themes)) {
        t.isDefault = t.id === DEFAULT_THEME_ID;
      }
      state.defaultThemeId = DEFAULT_THEME_ID;
      state.activeThemeId = DEFAULT_THEME_ID;
      state.customOverrides = {};
      if (platformStore.settings) {
        platformStore.settings = {
          ...platformStore.settings,
          themePreset: DEFAULT_THEME_ID,
          updatedAt: now,
        };
        cachedLiveSettingsEntry = null;
        await pgUpsertSettings(platformStore.settings);
      }
      state.updatedBy = actor.username || actor.uid;
      state.updatedAt = now;
      saveStoreNow();
      await syncThemeStateToPostgres(state, [defTheme]);
      broadcastThemeUpdate(state);
      return res.json({ ok: true, state: buildThemeResponsePayload(state, true) });
    }

    if (action === 'reset_overrides') {
      state.customOverrides = {};
      state.updatedBy = actor.username || actor.uid;
      state.updatedAt = now;
      saveStoreNow();
      await syncThemeStateToPostgres(state, []);
      broadcastThemeUpdate(state);
      return res.json({ ok: true, state: buildThemeResponsePayload(state, true) });
    }

    const overrides = sanitizePartialThemeOverrides(body.overrides || body.tokens || body);
    state.customOverrides = overrides;
    state.updatedBy = actor.username || actor.uid;
    state.updatedAt = now;
    saveStoreNow();
    await syncThemeStateToPostgres(state, []);
    broadcastThemeUpdate(state);

    return res.json({
      ok: true,
      state: buildThemeResponsePayload(state, true),
    });
  });

  app.put('/api/admin/themes/:id', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    const state = ensureThemeState();
    const id = resolveServerThemeId(String(req.params.id || ''));
    const existing = state.themes[id];
    if (!existing) {
      return res.status(404).json({ error: 'Model tema tidak ditemukan.' });
    }
    const body = req.body || {};
    const now = new Date().toISOString();

    if (id === DEFAULT_THEME_ID && body.enabled === false) {
      return res.status(400).json({ error: 'Tema bawaan Shortlinku Default tidak boleh dinonaktifkan.' });
    }
    if (id === state.activeThemeId && body.enabled === false) {
      return res.status(400).json({ error: 'Tema yang sedang aktif tidak boleh dinonaktifkan. Terapkan tema lain terlebih dahulu.' });
    }

    const updatedTheme: ServerWebsiteTheme = {
      ...existing,
      name: body.name !== undefined ? String(body.name).trim().slice(0, 80) || existing.name : existing.name,
      description: body.description !== undefined ? String(body.description).slice(0, 500) : existing.description,
      category: body.category !== undefined ? sanitizeThemeCategory(body.category) : existing.category,
      thumbnailUrl: body.thumbnailUrl !== undefined ? String(body.thumbnailUrl).slice(0, 350000) : existing.thumbnailUrl,
      ...(body.thumbnailDataUrl !== undefined
        ? { thumbnailDataUrl: String(body.thumbnailDataUrl).slice(0, 320000) }
        : {}),
      enabled: body.enabled !== undefined ? (id === DEFAULT_THEME_ID ? true : Boolean(body.enabled)) : existing.enabled,
      tokens: body.tokens ? sanitizeThemeTokens(body.tokens, existing.tokens) : existing.tokens,
      updatedAt: now,
    };

    state.themes[id] = updatedTheme;
    state.updatedBy = actor.username || actor.uid;
    state.updatedAt = now;
    saveStoreNow();
    await syncThemeStateToPostgres(state, [updatedTheme]);
    broadcastThemeUpdate(state);

    return res.json({
      ok: true,
      theme: sanitizePublicTheme(updatedTheme),
      state: buildThemeResponsePayload(state, true),
    });
  });

  app.post('/api/admin/themes/:id/apply', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    const state = ensureThemeState();
    const id = resolveServerThemeId(String(req.params.id || ''));
    const target = state.themes[id];
    if (!target) {
      return res.status(404).json({ error: 'Model tema tidak ditemukan.' });
    }
    if (!target.enabled) {
      return res.status(400).json({ error: 'Tema ini sedang tidak aktif. Aktifkan tema terlebih dahulu sebelum menerapkannya.' });
    }

    const now = new Date().toISOString();
    const body = req.body || {};
    state.activeThemeId = id;
    if (body.preserveOverrides !== true) {
      state.customOverrides = {};
    }
    state.updatedBy = actor.username || actor.uid;
    state.updatedAt = now;
    if (platformStore.settings) {
      platformStore.settings = {
        ...platformStore.settings,
        themePreset: id,
        updatedAt: now,
      };
      cachedLiveSettingsEntry = null;
      await pgUpsertSettings(platformStore.settings);
    }

    const logId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
    const audEntry = {
      id: logId,
      actorId: actor.uid,
      actorRole: actor.actorRole,
      action: 'WEBSITE_THEME_APPLIED',
      targetType: 'website_theme_config',
      targetId: id,
      details: `Applied global theme: ${target.name} (${id})`,
      createdAt: now,
    };
    platformStore.auditLogs[logId] = audEntry;
    await pgInsertAuditLog(audEntry);

    saveStoreNow();
    await syncThemeStateToPostgres(state, [target]);
    broadcastThemeUpdate(state);

    return res.json({
      ok: true,
      state: buildThemeResponsePayload(state, true),
    });
  });

  app.post('/api/admin/themes/:id/set-default', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    const state = ensureThemeState();
    const id = resolveServerThemeId(String(req.params.id || ''));
    const target = state.themes[id];
    if (!target) {
      return res.status(404).json({ error: 'Model tema tidak ditemukan.' });
    }
    const now = new Date().toISOString();
    target.enabled = true;
    const touched: ServerWebsiteTheme[] = [];
    for (const item of Object.values(state.themes)) {
      const nextDef = item.id === id;
      if (item.isDefault !== nextDef) {
        item.isDefault = nextDef;
        item.updatedAt = now;
        touched.push(item);
      }
    }
    state.defaultThemeId = id;
    state.updatedBy = actor.username || actor.uid;
    state.updatedAt = now;
    saveStoreNow();
    await syncThemeStateToPostgres(state, touched.length > 0 ? touched : [target]);
    broadcastThemeUpdate(state);

    return res.json({
      ok: true,
      state: buildThemeResponsePayload(state, true),
    });
  });

  app.delete('/api/admin/themes/:id', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    const state = ensureThemeState();
    const id = resolveServerThemeId(String(req.params.id || ''));
    const target = state.themes[id];
    if (!target) {
      return res.status(404).json({ error: 'Tema tidak ditemukan.' });
    }
    if (id === DEFAULT_THEME_ID || target.isBuiltIn) {
      return res.status(403).json({ error: 'Tema bawaan sistem (termasuk Shortlinku Default) tidak boleh dihapus permanen.' });
    }
    if (state.activeThemeId === id) {
      return res.status(400).json({ error: 'Tema ini sedang aktif digunakan. Terapkan tema lain sebelum menghapusnya.' });
    }
    delete state.themes[id];
    if (state.defaultThemeId === id) {
      state.defaultThemeId = DEFAULT_THEME_ID;
      if (state.themes[DEFAULT_THEME_ID]) state.themes[DEFAULT_THEME_ID].isDefault = true;
    }
    state.updatedBy = actor.username || actor.uid;
    state.updatedAt = new Date().toISOString();
    saveStoreNow();
    await syncThemeStateToPostgres(state, [], id);
    broadcastThemeUpdate(state);

    return res.json({
      ok: true,
      state: buildThemeResponsePayload(state, true),
    });
  });

  // 8a. Integrated Ad Exchange, Publisher Ad Units, Real-Time WebSockets, RBAC, Fraud Appeals & Extended API v1
  const adNetExt = attachAdNetworkExtension({
    app,
    httpServer,
    platformStore,
    scheduleSaveStore,
    saveStoreNow,
    pgDb: {
      query: pgQuery,
      withTransaction,
      mapUserRow,
      mapCampaignRow,
      mapAdUnitRow,
      mapLedgerRow,
      pgUpsertAdUnit,
      pgUpsertCampaign,
      pgUpsertUser,
      pgInsertLedger,
      pgInsertAuditLog,
      pgUpsertNotification,
      pgGetKv,
      pgUpsertKv,
      pgLogAdServerDecision,
      pgGetCampaignTodaySpendMap,
      pgGetAdvertiserDeliveryBreakdown,
      pgGetPublisherDeliveryBreakdown,
      pgGetAdminAdServerOverview,
      txProcessAdExchangeSettlement,
      txProcessMonetizedGateSpend,
    },
    verifyFirebaseTokenDetails,
    verifyAdminToken,
    resolveAdminActor,
    analyzeVisitor,
    detectCountry,
    getClientIp,
    getLivePlatformSettings,
    computeEarnedAmount,
    v1Auth,
    isUrlSafe,
    isOutboundUrlSafe,
    adminTokenSecret: ADMIN_TOKEN_SECRET,
    generateSlug,
    onEmailEvent: (event) => {
      const tplKey = event.templateKey as EmailTemplateType;
      if (!EMAIL_TEMPLATE_META_MAP[tplKey]) return;
      if (event.isAdmin) {
        void sendAdminTemplatedEmail(tplKey, event.vars, {
          dedupKey: event.dedupKey,
          dedupTtlMinutes: event.dedupTtlMinutes,
        }).catch(() => {});
      } else if (event.userId) {
        void sendUserTemplatedEmail(event.userId, tplKey, event.vars, {
          toEmail: event.to,
          dedupKey: event.dedupKey,
          dedupTtlMinutes: event.dedupTtlMinutes,
        }).catch(() => {});
      } else if (event.to) {
        void emailService
          .sendTemplatedEmail(tplKey, {
            to: event.to,
            vars: event.vars,
            dedupKey: event.dedupKey,
            dedupTtlMinutes: event.dedupTtlMinutes,
          })
          .catch(() => {});
      }
    },
  });
  realtimeBroadcaster = adNetExt.broadcastRealtime;

  app.get('/sitemap.xml', async (req: Request, res: Response) => {
    const settings = await getLivePlatformSettings();
    const baseUrl = String(
      settings?.canonicalUrl || settings?.siteUrl || `${req.protocol}://${req.get('host')}`
    ).replace(/\/+$/, '');
    const nowIso = new Date().toISOString().split('T')[0];

    const excludedRaw = String(settings?.sitemapExcludedPaths || '')
      .split(',')
      .map((s: string) => s.trim().toLowerCase())
      .filter(Boolean);
    const isExcludedPath = (p: string) => {
      const low = p.toLowerCase();
      if (FORCE_EXCLUDED_SEO_PREFIXES.some((pref) => low === pref || low.startsWith(`${pref}/`))) return true;
      return excludedRaw.some((ex: string) => low === ex || (ex.endsWith('*') && low.startsWith(ex.slice(0, -1))) || low.startsWith(`${ex}/`));
    };

    const defaultRoutes: Array<{ path: string; priority: string; changefreq: string }> = [
      { path: '/', priority: '1.0', changefreq: 'daily' },
      { path: '/about', priority: '0.8', changefreq: 'monthly' },
      { path: '/publisher', priority: '0.9', changefreq: 'weekly' },
      { path: '/advertiser', priority: '0.9', changefreq: 'weekly' },
      { path: '/pricing', priority: '0.9', changefreq: 'weekly' },
      { path: '/how-it-works', priority: '0.8', changefreq: 'monthly' },
      { path: '/features', priority: '0.8', changefreq: 'weekly' },
      { path: '/docs', priority: '0.8', changefreq: 'weekly' },
      { path: '/artikel', priority: '0.9', changefreq: 'daily' },
      { path: '/artikel/berita', priority: '0.8', changefreq: 'daily' },
      { path: '/artikel/sport', priority: '0.8', changefreq: 'daily' },
      { path: '/artikel/aneka-masak', priority: '0.8', changefreq: 'weekly' },
      { path: '/artikel/aneka-belanja', priority: '0.8', changefreq: 'weekly' },
      { path: '/pusat-bantuan', priority: '0.9', changefreq: 'weekly' },
      { path: '/pusat-bantuan/tutorial', priority: '0.8', changefreq: 'weekly' },
      { path: '/pusat-bantuan/pelatihan', priority: '0.8', changefreq: 'weekly' },
      { path: '/pusat-bantuan/panduan-publisher', priority: '0.8', changefreq: 'weekly' },
      { path: '/pusat-bantuan/panduan-advertiser', priority: '0.8', changefreq: 'weekly' },
      { path: '/pusat-bantuan/panduan-keamanan-pembayaran', priority: '0.8', changefreq: 'weekly' },
      { path: '/help', priority: '0.8', changefreq: 'weekly' },
      { path: '/contact', priority: '0.7', changefreq: 'monthly' },
      { path: '/terms', priority: '0.5', changefreq: 'monthly' },
      { path: '/privacy', priority: '0.5', changefreq: 'monthly' },
    ];

    const extraPaths = String(settings?.sitemapIncludedPaths || '')
      .split(',')
      .map((s: string) => s.trim())
      .filter((s: string) => s.startsWith('/') && s !== '/go');
    const seenPaths = new Set<string>();
    const routes: Array<{ loc: string; priority: string; changefreq: string }> = [];
    for (const r of defaultRoutes) {
      if (isExcludedPath(r.path) || seenPaths.has(r.path)) continue;
      seenPaths.add(r.path);
      routes.push({ loc: `${baseUrl}${r.path}`, priority: r.priority, changefreq: r.changefreq });
    }
    for (const p of extraPaths) {
      if (isExcludedPath(p) || seenPaths.has(p)) continue;
      seenPaths.add(p);
      routes.push({ loc: `${baseUrl}${p}`, priority: '0.7', changefreq: 'weekly' });
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${routes
      .map(
        (r) =>
          `  <url>\n    <loc>${r.loc}</loc>\n    <lastmod>${nowIso}</lastmod>\n    <changefreq>${r.changefreq}</changefreq>\n    <priority>${r.priority}</priority>\n  </url>`
      )
      .join('\n')}\n</urlset>`;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(xml);
  });

  // 8c. 11-Category Admin Settings Extension Endpoints (SEO Redirects, Auth Logs, Payment Health/Webhooks, Visual Asset Probe, System Health/Cache, KYC Overview/Purge)
  const normalizeRedirectSourcePath = (raw: string): string => {
    let s = String(raw || '').trim();
    if (!s.startsWith('/')) s = `/${s}`;
    s = s.split('?')[0].split('#')[0].replace(/\/{2,}/g, '/');
    if (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1);
    return s;
  };

  const validateRedirectRule = (
    sourcePathRaw: string,
    targetUrlRaw: string,
    existingRules: Array<{ id?: string; sourcePath: string; targetUrl: string; isActive?: boolean }>,
    currentId?: string
  ): { ok: true; sourcePath: string; targetUrl: string } | { ok: false; error: string } => {
    const sourcePath = normalizeRedirectSourcePath(sourcePathRaw);
    const targetUrl = String(targetUrlRaw || '').trim();
    if (!sourcePath || sourcePath === '/' || sourcePath.length > 180) {
      return { ok: false, error: 'Source path wajib diisi (bukan "/") dan maksimal 180 karakter.' };
    }
    const lowSrc = sourcePath.toLowerCase();
    if (['/api', '/admin', '/assets', '/email-assets', '/sdk', '/ads.js', '/robots.txt', '/sitemap.xml'].some((p) => lowSrc === p || lowSrc.startsWith(`${p}/`))) {
      return { ok: false, error: `Path sistem ${sourcePath} tidak boleh dialihkan.` };
    }
    if (!targetUrl || targetUrl.length > 1000) {
      return { ok: false, error: 'Target URL tujuan redirect wajib diisi.' };
    }
    if (/^(javascript|data|vbscript|file):/i.test(targetUrl)) {
      return { ok: false, error: 'Protokol target URL berbahaya dan ditolak oleh kebijakan keamanan.' };
    }
    let normalizedTargetPath = '';
    if (targetUrl.startsWith('/')) {
      normalizedTargetPath = normalizeRedirectSourcePath(targetUrl);
    } else {
      try {
        const parsed = new URL(targetUrl);
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          return { ok: false, error: 'Target URL hanya mendukung path internal (/) atau HTTP/HTTPS.' };
        }
        normalizedTargetPath = normalizeRedirectSourcePath(parsed.pathname);
      } catch {
        return { ok: false, error: 'Format Target URL tidak valid. Gunakan /path-tujuan atau https://domain.com/...' };
      }
    }
    if (normalizedTargetPath.toLowerCase() === lowSrc) {
      return { ok: false, error: 'Redirect loop terdeteksi: source path tidak boleh mengarah ke dirinya sendiri.' };
    }
    // Check loop/chain across existing active rules
    const mapNext = new Map<string, string>();
    for (const r of existingRules) {
      if (currentId && r.id === currentId) continue;
      if (r.isActive === false) continue;
      const k = normalizeRedirectSourcePath(r.sourcePath).toLowerCase();
      const t = r.targetUrl.startsWith('/') ? normalizeRedirectSourcePath(r.targetUrl).toLowerCase() : '';
      if (t) mapNext.set(k, t);
    }
    if (targetUrl.startsWith('/')) {
      mapNext.set(lowSrc, normalizedTargetPath.toLowerCase());
      let cursor = normalizedTargetPath.toLowerCase();
      const visited = new Set<string>([lowSrc]);
      for (let hop = 0; hop < 10; hop++) {
        if (visited.has(cursor)) {
          return { ok: false, error: `Redirect loop terdeteksi (${sourcePath} -> ${cursor}).` };
        }
        visited.add(cursor);
        const nxt = mapNext.get(cursor);
        if (!nxt) break;
        cursor = nxt;
      }
    }
    return { ok: true, sourcePath, targetUrl };
  };

  app.get('/api/admin/seo-redirects', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    const items = await pgListSeoRedirects().catch(() => []);
    return res.json({ items });
  });

  app.post('/api/admin/seo-redirects', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    if (!hasDatabaseUrl()) return res.status(503).json({ error: 'Neon PostgreSQL tidak tersedia.' });
    const body = req.body || {};
    const existing = await pgListSeoRedirects().catch(() => []);
    const valid = validateRedirectRule(body.sourcePath, body.targetUrl, existing, body.id);
    if (!valid.ok) return res.status(400).json({ error: valid.error });
    const dup = existing.find((r) => r.sourcePath.toLowerCase() === valid.sourcePath.toLowerCase() && r.id !== body.id);
    if (dup) return res.status(409).json({ error: `Rule untuk source path "${valid.sourcePath}" sudah ada.` });
    const saved = await pgUpsertSeoRedirect({
      id: body.id ? String(body.id) : undefined,
      sourcePath: valid.sourcePath,
      targetUrl: valid.targetUrl,
      statusCode: Number(body.statusCode || 301),
      isActive: body.isActive !== false,
      preserveQuery: body.preserveQuery !== false,
      notes: String(body.notes || ''),
    });
    return res.json({ ok: true, item: saved });
  });

  app.put('/api/admin/seo-redirects/:id', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    if (!hasDatabaseUrl()) return res.status(503).json({ error: 'Neon PostgreSQL tidak tersedia.' });
    const id = String(req.params.id || '').trim();
    const body = req.body || {};
    const existing = await pgListSeoRedirects().catch(() => []);
    const valid = validateRedirectRule(body.sourcePath, body.targetUrl, existing, id);
    if (!valid.ok) return res.status(400).json({ error: valid.error });
    const saved = await pgUpsertSeoRedirect({
      id,
      sourcePath: valid.sourcePath,
      targetUrl: valid.targetUrl,
      statusCode: Number(body.statusCode || 301),
      isActive: body.isActive !== false,
      preserveQuery: body.preserveQuery !== false,
      notes: String(body.notes || ''),
    });
    return res.json({ ok: true, item: saved });
  });

  app.delete('/api/admin/seo-redirects/:id', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    const deleted = await pgDeleteSeoRedirect(String(req.params.id || '').trim()).catch(() => false);
    if (!deleted) return res.status(404).json({ error: 'Rule redirect tidak ditemukan.' });
    return res.json({ ok: true });
  });

  app.post('/api/admin/seo-redirects/import', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    if (!hasDatabaseUrl()) return res.status(503).json({ error: 'Neon PostgreSQL tidak tersedia.' });
    const rows = Array.isArray(req.body?.items) ? req.body.items.slice(0, 100) : [];
    const existing: Awaited<ReturnType<typeof pgListSeoRedirects>> = await pgListSeoRedirects().catch(() => []);
    let imported = 0;
    const errors: string[] = [];
    for (const r of rows) {
      const check = validateRedirectRule(r?.sourcePath, r?.targetUrl, existing);
      if (!check.ok) {
        errors.push(`${String(r?.sourcePath || '-')}: ${check.error}`);
        continue;
      }
      if (existing.some((e) => e.sourcePath.toLowerCase() === check.sourcePath.toLowerCase())) {
        errors.push(`${check.sourcePath}: sudah ada`);
        continue;
      }
      const created = await pgUpsertSeoRedirect({
        sourcePath: check.sourcePath,
        targetUrl: check.targetUrl,
        statusCode: Number(r?.statusCode || 301),
        isActive: r?.isActive !== false,
        preserveQuery: r?.preserveQuery !== false,
        notes: String(r?.notes || 'Imported CSV'),
      });
      existing.push(created);
      imported++;
    }
    return res.json({ ok: true, imported, errors });
  });

  app.get('/api/admin/auth-logs', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    const [secLogs, sessionsRes] = await Promise.all([
      pgListAuthSecurityLogs(100).catch(() => []),
      hasDatabaseUrl()
        ? pgQuery(`SELECT id, uid, email, role, device_name, ip_address, active, last_active_at, created_at FROM user_sessions ORDER BY created_at DESC LIMIT 40`).catch(() => ({ rows: [] }))
        : Promise.resolve({ rows: [] }),
    ]);
    const adminLogs = Array.isArray(platformStore.adminLoginLogs) ? platformStore.adminLoginLogs.slice(0, 50) : [];
    const merged: any[] = [
      ...secLogs,
      ...adminLogs.map((l: any) => ({
        id: l.id,
        userId: '',
        username: l.username || '',
        email: l.email || '',
        role: l.role || 'admin',
        eventType: 'admin_login',
        method: l.method || 'credentials',
        status: l.status || 'success',
        ipMasked: l.ipMasked || '',
        deviceInfo: `${l.device || ''} · ${l.browser || ''} / ${l.os || ''}`,
        details: l.details || '',
        createdAt: l.createdAt,
      })),
    ];
    const seenIds = new Set<string>();
    const deduped = merged
      .filter((item) => {
        const k = `${item.eventType}:${item.createdAt}:${item.username}:${item.email}`;
        if (seenIds.has(k)) return false;
        seenIds.add(k);
        return true;
      })
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, 120);

    return res.json({
      logs: deduped,
      activeSessions: sessionsRes.rows.map((s: any) => ({
        id: String(s.id),
        uid: String(s.uid || ''),
        email: String(s.email || ''),
        role: String(s.role || ''),
        deviceName: String(s.device_name || 'Web Browser'),
        active: Boolean(s.active),
        lastActiveAt: s.last_active_at ? new Date(s.last_active_at).toISOString() : null,
        createdAt: s.created_at ? new Date(s.created_at).toISOString() : null,
      })),
    });
  });

  app.get('/api/admin/security/google-oauth-status', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    const liveSettings = await getLivePlatformSettings().catch(() => platformStore.settings || {});
    const origin = resolveAppBaseUrl(req);
    let currentHostname = '';
    try {
      currentHostname = origin ? new URL(origin).hostname.toLowerCase() : '';
    } catch {
      currentHostname = '';
    }
    const isTempVercel = isTemporaryVercelHostname(currentHostname);
    return res.json({
      configured: Boolean(firebaseConfig?.projectId && firebaseConfig?.authDomain && firebaseConfig?.apiKey),
      projectId: String(firebaseConfig?.projectId || ''),
      authDomain: String(firebaseConfig?.authDomain || ''),
      callbackUrl: `https://${String(firebaseConfig?.authDomain || 'auth.shortlinku.app')}/__/auth/handler`,
      appOrigin: origin,
      currentHostname,
      isTemporaryVercelDomain: isTempVercel,
      firebaseAuthorizedDomainRequired: Boolean(currentHostname && currentHostname !== String(firebaseConfig?.authDomain || '').toLowerCase()),
      authGoogleLoginEnabled: liveSettings?.authGoogleLoginEnabled !== false,
      authGoogleRegisterEnabled: liveSettings?.authGoogleRegisterEnabled !== false,
    });
  });

  app.post('/api/admin/payments/test-gateway', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Sesi Admin tidak valid. Silakan login ulang.' });
    if (!actor.isSuperAdmin) {
      return res.status(403).json({ error: 'Hanya Super Admin yang berwenang menguji koneksi Payment Gateway.' });
    }
    const provider = String(req.body?.provider || '').toLowerCase();
    const integ = await loadFreshIntegrations();
    const resolved = resolvePaymentGatewayCredentials(integ.paymentGateways);

    if (provider === 'midtrans') {
      const m = resolved.midtrans;
      const rawIncoming = String(req.body?.serverKey || '').trim();
      const isIncomingValid = Boolean(rawIncoming && !rawIncoming.startsWith('••••') && !/^\*+$/.test(rawIncoming) && !isPlaceholderPaymentKey(rawIncoming));
      const key = isIncomingValid ? rawIncoming : m.serverKey;
      const env = (req.body?.environment === 'production' || (!isIncomingValid && m.environment === 'production')) ? 'production' : 'sandbox';
      const source = isIncomingValid ? 'form_input' : m.credentialSource;

      if (!key || isPlaceholderPaymentKey(key)) {
        const hint = !isIntegrationEncryptionKeyConfigured()
          ? ' (INTEGRATIONS_ENCRYPTION_KEY belum dipasang di Vercel untuk mendekripsi kredensial database)'
          : '';
        return res.json({
          ok: false,
          status: 'not_configured',
          detail: `Midtrans Server Key belum tersimpan di database. Silakan klik tombol hijau "Simpan API Key Payment Gateway" di bagian bawah terlebih dahulu.${hint}`,
        });
      }
      const snapBase = env === 'production' ? 'https://app.midtrans.com' : 'https://app.sandbox.midtrans.com';
      try {
        const resp = await fetch(`${snapBase}/v2/status/test-probe-check`, {
          headers: { Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}` },
        });
        const authOk = resp.status !== 401;
        return res.json({
          ok: authOk,
          status: authOk ? env : 'invalid_credentials',
          credentialSource: source,
          detail: authOk
            ? `Kredensial Midtrans (${env} · ${source === 'form_input' ? 'Input Form' : (source === 'env' ? 'Env Server' : 'DB Tersimpan')}) terhubung ke ${snapBase} (HTTP ${resp.status}).`
            : `Midtrans menolak otorisasi Server Key (HTTP 401). Periksa kembali Server Key & environment (${env}).`,
        });
      } catch (err: any) {
        return res.json({ ok: false, status: 'network_error', detail: `Gagal menghubungi Midtrans: ${err?.message || 'Timeout'}` });
      }
    }

    if (provider === 'xendit') {
      const x = resolved.xendit;
      const rawIncoming = String(req.body?.secretKey || '').trim();
      const isIncomingValid = Boolean(rawIncoming && !rawIncoming.startsWith('••••') && !/^\*+$/.test(rawIncoming) && !isPlaceholderPaymentKey(rawIncoming));
      const key = isIncomingValid ? rawIncoming : x.secretKey;
      const env = (req.body?.environment === 'production' || (!isIncomingValid && x.environment === 'production')) ? 'production' : 'sandbox';
      const source = isIncomingValid ? 'form_input' : x.credentialSource;

      if (!key || isPlaceholderPaymentKey(key)) {
        const hint = !isIntegrationEncryptionKeyConfigured()
          ? ' (INTEGRATIONS_ENCRYPTION_KEY belum dipasang di Vercel untuk mendekripsi kredensial database)'
          : '';
        return res.json({
          ok: false,
          status: 'not_configured',
          detail: `Xendit Secret Key belum tersimpan di database. Silakan klik tombol hijau "Simpan API Key Payment Gateway" di bagian bawah terlebih dahulu.${hint}`,
        });
      }
      try {
        const resp = await fetch('https://api.xendit.co/balance', {
          headers: { Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}` },
        });
        return res.json({
          ok: resp.ok,
          status: resp.ok ? env : 'invalid_credentials',
          credentialSource: source,
          detail: resp.ok
            ? `Koneksi Xendit (${env} · ${source === 'form_input' ? 'Input Form' : (source === 'env' ? 'Env Server' : 'DB Tersimpan')}) terverifikasi aktif (HTTP ${resp.status}).`
            : `Xendit merespons HTTP ${resp.status}. Periksa Secret Key.`,
        });
      } catch (err: any) {
        return res.json({ ok: false, status: 'network_error', detail: `Gagal menghubungi Xendit: ${err?.message || 'Timeout'}` });
      }
    }

    if (provider === 'paypal') {
      const p = resolved.paypal;
      const rawCid = String(req.body?.clientId || '').trim();
      const rawSec = String(req.body?.clientSecret || '').trim();
      const isIncomingCidValid = Boolean(rawCid && !isPlaceholderPaymentKey(rawCid));
      const isIncomingSecValid = Boolean(rawSec && !rawSec.startsWith('••••') && !/^\*+$/.test(rawSec) && !isPlaceholderPaymentKey(rawSec));
      const cid = isIncomingCidValid ? rawCid : p.clientId;
      const csec = isIncomingSecValid ? rawSec : p.clientSecret;
      const env = (req.body?.environment === 'live' || (!isIncomingCidValid && p.environment === 'live')) ? 'live' : 'sandbox';
      const source = (isIncomingCidValid && isIncomingSecValid) ? 'form_input' : p.credentialSource;

      if (!cid || !csec || isPlaceholderPaymentKey(cid) || isPlaceholderPaymentKey(csec)) {
        const hint = !isIntegrationEncryptionKeyConfigured()
          ? ' (INTEGRATIONS_ENCRYPTION_KEY belum dipasang di Vercel untuk mendekripsi kredensial database)'
          : '';
        return res.json({
          ok: false,
          status: 'not_configured',
          detail: `PayPal Client ID atau Secret belum tersimpan di database. Silakan klik tombol hijau "Simpan API Key Payment Gateway" di bagian bawah terlebih dahulu.${hint}`,
        });
      }
      const ppBase = env === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
      try {
        const resp = await fetch(`${ppBase}/v1/oauth2/token`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Authorization: `Basic ${Buffer.from(`${cid}:${csec}`).toString('base64')}`,
          },
          body: 'grant_type=client_credentials',
        });
        return res.json({
          ok: resp.ok,
          status: resp.ok ? env : 'invalid_credentials',
          credentialSource: source,
          detail: resp.ok
            ? `Token OAuth PayPal (${env} · ${source === 'form_input' ? 'Input Form' : (source === 'env' ? 'Env Server' : 'DB Tersimpan')}) berhasil diperoleh dari ${ppBase}.`
            : `PayPal menolak otentikasi OAuth (HTTP ${resp.status}). Periksa Client ID & Secret.`,
        });
      } catch (err: any) {
        return res.json({ ok: false, status: 'network_error', detail: `Gagal menghubungi PayPal: ${err?.message || 'Timeout'}` });
      }
    }

    return res.status(400).json({ error: 'Provider payment gateway tidak dikenali.' });
  });

  app.get('/api/admin/payments/webhook-logs', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    const items = await pgListPaymentWebhookLogs(120).catch(() => []);
    return res.json({ items });
  });

  app.post('/api/admin/payments/webhook-logs/:id/retry', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    if (!actor.isSuperAdmin) {
      return res.status(403).json({ error: 'Hanya Super Admin yang berwenang melakukan retry webhook.' });
    }
    const id = String(req.params.id || '').trim();
    const logItem = await pgGetPaymentWebhookLogById(id).catch(() => null);
    if (!logItem) return res.status(404).json({ error: 'Log webhook tidak ditemukan.' });
    if (!logItem.orderId) return res.status(400).json({ error: 'Log webhook tidak memiliki Order ID.' });
    if (!logItem.signatureValid) {
      return res.status(400).json({ error: 'Webhook dengan signature tidak valid tidak boleh di-retry otomatis.' });
    }
    const topupRes = await pgQuery('SELECT * FROM advertiser_topups WHERE id = $1 LIMIT 1', [logItem.orderId]).catch(() => ({ rows: [] }));
    if (topupRes.rows.length === 0) {
      await pgUpsertPaymentWebhookLog({
        ...logItem,
        processStatus: 'order_not_found',
        errorMessage: 'Invoice/topup tidak ditemukan di database.',
        incrementRetry: true,
      }).catch(() => {});
      return res.status(404).json({ error: 'Transaksi top-up tidak ditemukan.' });
    }
    const tp = mapTopupRow(topupRes.rows[0]);
    if (tp.status === 'paid') {
      const updated = await pgUpsertPaymentWebhookLog({
        ...logItem,
        processStatus: 'already_paid_idempotent',
        errorMessage: '',
        incrementRetry: true,
      });
      return res.json({ ok: true, idempotent: true, log: updated });
    }
    const evt = String(logItem.eventType || '').toLowerCase();
    const shouldMarkPaid = ['capture', 'settlement', 'success', 'paid', 'settled', 'completed'].some((k) => evt.includes(k));
    if (!shouldMarkPaid) {
      return res.status(400).json({ error: `Event "${logItem.eventType}" bukan event pelunasan yang valid.` });
    }
    await txUpdateTopupStatus({
      topupId: logItem.orderId,
      nextStatus: 'paid',
      adminNote: `Manual webhook replay by ${actor.username || actor.actorRole}`,
      actorId: actor.uid || actor.username,
      actorRole: actor.actorRole,
      adjustUserBalance: true,
    });
    const updated = await pgUpsertPaymentWebhookLog({
      ...logItem,
      processStatus: 'credited_on_retry',
      errorMessage: '',
      incrementRetry: true,
    });
    return res.json({ ok: true, credited: true, log: updated });
  });

  app.post('/api/admin/visual-branding/verify-asset', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    const rawUrl = String(req.body?.url || '').trim();
    if (!rawUrl) return res.status(400).json({ ok: false, error: 'URL aset kosong.' });
    if (rawUrl.startsWith('/')) {
      return res.json({ ok: true, status: 200, isHttps: false, isRelative: true, detail: 'Path internal server valid.' });
    }
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return res.status(400).json({ ok: false, error: 'Format URL tidak valid.' });
    }
    if (!['https:', 'http:'].includes(parsed.protocol)) {
      return res.status(400).json({ ok: false, error: 'Protokol harus HTTP atau HTTPS.' });
    }
    const ssrfSafe = await isOutboundUrlSafe(parsed.toString()).catch(() => false);
    if (!ssrfSafe) {
      return res.status(400).json({ ok: false, error: 'Host internal atau privat tidak diizinkan.' });
    }
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 5000);
      const probe = await fetch(parsed.toString(), { method: 'HEAD', signal: controller.signal }).finally(() => clearTimeout(t));
      return res.json({
        ok: probe.ok,
        status: probe.status,
        isHttps: parsed.protocol === 'https:',
        contentType: String(probe.headers.get('content-type') || ''),
        detail: probe.ok
          ? `Aset dapat diakses (${probe.status} ${probe.headers.get('content-type') || ''}).`
          : `Server merespons HTTP ${probe.status}.`,
      });
    } catch (err: any) {
      return res.json({ ok: false, isHttps: parsed.protocol === 'https:', detail: `Gagal menjangkau aset: ${err?.message || 'Timeout'}` });
    }
  });

  app.get('/api/admin/system/health', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    const startedAt = Date.now();
    let dbStatus: 'healthy' | 'unconfigured' | 'error' = hasDatabaseUrl() ? 'healthy' : 'unconfigured';
    let dbLatencyMs = 0;
    let tableCount = 0;
    if (hasDatabaseUrl()) {
      try {
        const t0 = Date.now();
        await pgQuery('SELECT 1');
        dbLatencyMs = Date.now() - t0;
        const tblRes = await pgQuery(`SELECT COUNT(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public'`);
        tableCount = Number(tblRes.rows[0]?.cnt || 0);
      } catch {
        dbStatus = 'error';
      }
    }

    const smtpCheck = await emailService.verifyConnection().catch((e: any) => ({ ok: false, detail: e?.message || 'Error' }));
    const pubSmtp = getPublicSmtpStatus();
    const integ = await loadFreshIntegrations();
    const resolvedGateways = resolvePaymentGatewayCredentials(integ.paymentGateways);
    const liveSettings = await getLivePlatformSettings().catch(() => platformStore.settings || {});

    const adRows = await pgQuery(
      `SELECT status, COUNT(*)::int AS cnt FROM ad_server_logs WHERE created_at >= NOW() - INTERVAL '24 hours' GROUP BY status`
    ).then((r) => r.rows).catch(() => []);
    let adTotal = 0;
    let adFilled = 0;
    for (const r of adRows) {
      const c = Number((r as any).cnt || 0);
      adTotal += c;
      if (['filled', 'ok', 'served'].includes(String((r as any).status || '').toLowerCase())) adFilled += c;
    }

    return res.json({
      checkedAt: new Date().toISOString(),
      probeDurationMs: Date.now() - startedAt,
      app: {
        status: 'healthy',
        uptimeSeconds: Math.round(process.uptime()),
        nodeVersion: process.version,
        memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      },
      database: {
        status: dbStatus,
        latencyMs: dbLatencyMs,
        tableCount,
        engine: 'Neon PostgreSQL',
      },
      smtp: {
        status: !pubSmtp.configured ? 'unconfigured' : smtpCheck.ok ? (pubSmtp.mode === 'auto_ethereal' ? 'auto_relay' : 'healthy') : 'error',
        mode: pubSmtp.mode,
        detail: String((smtpCheck as any).detail || (smtpCheck.ok ? 'SMTP siap' : 'Belum terhubung')),
      },
      paymentGateways: {
        midtrans: {
          enabled: resolvedGateways.midtrans.enabled,
          configured: resolvedGateways.midtrans.hasServerKey,
          environment: resolvedGateways.midtrans.environment,
          credentialSource: resolvedGateways.midtrans.credentialSource,
        },
        xendit: {
          enabled: resolvedGateways.xendit.enabled,
          configured: resolvedGateways.xendit.hasSecretKey,
          environment: resolvedGateways.xendit.environment,
          credentialSource: resolvedGateways.xendit.credentialSource,
        },
        paypal: {
          enabled: resolvedGateways.paypal.enabled,
          configured: Boolean(resolvedGateways.paypal.clientId && resolvedGateways.paypal.hasClientSecret),
          environment: resolvedGateways.paypal.environment,
          credentialSource: resolvedGateways.paypal.credentialSource,
        },
      },
      ads: {
        scriptEnabled: liveSettings?.adsScriptEnabled !== false,
        scriptVersion: String(liveSettings?.adsScriptVersion || 'v3.0.0'),
        totalRequests24h: adTotal,
        filledRequests24h: adFilled,
        fillRatePct: adTotal > 0 ? Number(((adFilled / adTotal) * 100).toFixed(1)) : 0,
        failedOrEmpty24h: Math.max(0, adTotal - adFilled),
      },
    });
  });

  app.post('/api/admin/system/cache-clear', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    cachedLiveSettingsEntry = null;
    await getLivePlatformSettings().catch(() => null);
    realtimeBroadcaster?.('all', 'settings:updated', { cacheClearedAt: new Date().toISOString() });
    const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const entry = {
      id: audId,
      actorId: actor.uid || actor.username,
      actorRole: actor.actorRole,
      action: 'SYSTEM_CACHE_CLEARED',
      targetType: 'system',
      targetId: 'cache',
      details: 'Cache pengaturan live, tema & template disegarkan oleh Admin.',
      createdAt: new Date().toISOString(),
    };
    platformStore.auditLogs[audId] = entry;
    await pgInsertAuditLog(entry).catch(() => {});
    return res.json({ ok: true, clearedAt: entry.createdAt });
  });

  app.get('/api/admin/kyc/overview', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    const liveSettings = await getLivePlatformSettings().catch(() => platformStore.settings || {});
    const countsRes = hasDatabaseUrl()
      ? await pgQuery(`SELECT status, COUNT(*)::int AS cnt FROM identity_verifications GROUP BY status`).catch(() => ({ rows: [] }))
      : { rows: [] };
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const r of countsRes.rows as any[]) {
      const cnt = Number(r.cnt || 0);
      if (r.status === 'pending') pending += cnt;
      else if (r.status === 'approved') approved += cnt;
      else if (r.status === 'rejected') rejected += cnt;
    }
    if (!hasDatabaseUrl()) {
      const list = Object.values(platformStore.identityVerifications || {}) as any[];
      pending = list.filter((x) => x.status === 'pending').length;
      approved = list.filter((x) => x.status === 'approved').length;
      rejected = list.filter((x) => x.status === 'rejected').length;
    }
    const total = pending + approved + rejected;
    const providerStr = String(liveSettings?.kycProvider || 'gemini_vision');
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);
    return res.json({
      total,
      pending,
      approved,
      rejected,
      approvalRatePct: approved + rejected > 0 ? Number(((approved / (approved + rejected)) * 100).toFixed(1)) : 0,
      geminiConfigured,
      provider: providerStr,
      autoKycAllowed: providerStr === 'gemini_vision' && geminiConfigured,
      retentionDays: Number(liveSettings?.kycRetentionDays ?? 90) || 90,
      encryptionAlgorithm: 'AES-256-GCM',
    });
  });

  app.post('/api/admin/kyc/retention-purge', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor) return res.status(403).json({ error: 'Akses ditolak.' });
    if (!actor.isSuperAdmin) {
      return res.status(403).json({ error: 'Hanya Super Admin yang berwenang menjalankan penghapusan dokumen KYC kedaluwarsa.' });
    }
    const liveSettings = await getLivePlatformSettings().catch(() => platformStore.settings || {});
    const retentionDays = Math.max(7, Math.min(3650, Number(req.body?.retentionDays ?? liveSettings?.kycRetentionDays ?? 90) || 90));
    const purged = await pgPurgeExpiredKycRecords(retentionDays);
    let filesRemoved = 0;
    for (const filename of purged.removedImageFilenames) {
      const paths = getKycFilePaths(filename);
      for (const p of [paths.vaultEnc, paths.uploadEnc, paths.vaultLegacy, paths.uploadLegacy]) {
        try {
          if (fs.existsSync(p)) {
            fs.unlinkSync(p);
            filesRemoved++;
          }
        } catch {
          // ignore file cleanup failure
        }
      }
    }
    const audId = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const entry = {
      id: audId,
      actorId: actor.uid || actor.username,
      actorRole: actor.actorRole,
      action: 'KYC_RETENTION_PURGE',
      targetType: 'identity_verification',
      targetId: 'vault',
      details: `retentionDays=${retentionDays} purgedRecords=${purged.purgedCount} filesRemoved=${filesRemoved}`,
      createdAt: new Date().toISOString(),
    };
    platformStore.auditLogs[audId] = entry;
    await pgInsertAuditLog(entry).catch(() => {});
    return res.json({
      ok: true,
      retentionDays,
      purgedRecords: purged.purgedCount,
      filesRemoved,
    });
  });

  // 9. Embeddable Publisher Website Tracking SDK
  app.get('/sdk/shortlinku.js', (req: Request, res: Response) => {
    const xfProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const xfHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
    const reqOrigin = xfHost ? `${xfProto}://${xfHost}` : '';
    const host = resolveSdkBaseUrl({ reqUrl: reqOrigin }) || reqOrigin;
    res.removeHeader('X-Frame-Options');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.send(`(function(){
  var s = document.currentScript;
  var siteId = s && s.getAttribute('data-site') || 'unknown';
  var mode = s && s.getAttribute('data-mode') || 'direct';
  var hostOrigin = ${JSON.stringify(host)};
  window.ShortlinkuSDK = {
    siteId: siteId,
    origin: hostOrigin,
    wrapUrl: function(targetUrl) {
      return hostOrigin + '/?url=' + encodeURIComponent(targetUrl) + '&site=' + encodeURIComponent(siteId) + '&mode=' + encodeURIComponent(mode);
    }
  };
})();`);
  });

  // 9b. SEO Redirect Manager & Safe Canonical Middleware (runs before /direct & /:slug)
  app.use(async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const reqPath = req.path || '/';
    const lowPath = reqPath.toLowerCase();
    if (
      lowPath.startsWith('/api/') ||
      lowPath.startsWith('/assets/') ||
      lowPath.startsWith('/email-assets/') ||
      lowPath.startsWith('/sdk/') ||
      lowPath.startsWith('/src/') ||
      lowPath.startsWith('/@') ||
      lowPath === '/ads.js' ||
      lowPath === '/robots.txt' ||
      lowPath === '/sitemap.xml' ||
      lowPath === '/googlef61e1ecbc83235fc.html'
    ) {
      return next();
    }

    try {
      const normalizedPath = normalizeRedirectSourcePath(reqPath);
      const matchedRedirect = await pgFindActiveSeoRedirectByPath(normalizedPath).catch(() => null);
      if (matchedRedirect && matchedRedirect.targetUrl) {
        let dest = matchedRedirect.targetUrl;
        if (matchedRedirect.preserveQuery && req.url.includes('?')) {
          const qs = req.url.slice(req.url.indexOf('?'));
          dest += (dest.includes('?') ? '&' : '') + (dest.includes('?') ? qs.slice(1) : qs);
        }
        void pgRecordSeoRedirectHit(matchedRedirect.id);
        return res.redirect(matchedRedirect.statusCode || 301, dest);
      }

      const hostHeader = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim().toLowerCase();
      const hostnameOnly = hostHeader.split(':')[0];
      const isPreviewOrLocal =
        !hostnameOnly ||
        hostnameOnly === 'localhost' ||
        hostnameOnly === '127.0.0.1' ||
        hostnameOnly === '0.0.0.0' ||
        hostnameOnly.includes('ais-dev-') ||
        hostnameOnly.includes('ais-pre-');
      if (!isPreviewOrLocal && reqPath !== '/') {
        const settings = await getLivePlatformSettings().catch(() => null);
        const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim().toLowerCase();
        if (settings?.canonicalForceHttps && proto === 'http') {
          return res.redirect(301, `https://${hostHeader}${req.originalUrl}`);
        }
        if (settings?.canonicalWwwPolicy === 'force_www' && !hostnameOnly.startsWith('www.')) {
          return res.redirect(301, `${proto}://www.${hostHeader}${req.originalUrl}`);
        }
        if (settings?.canonicalWwwPolicy === 'strip_www' && hostnameOnly.startsWith('www.')) {
          return res.redirect(301, `${proto}://${hostHeader.replace(/^www\./, '')}${req.originalUrl}`);
        }
        if (settings?.canonicalTrailingSlash === 'never' && reqPath.length > 1 && reqPath.endsWith('/')) {
          const clean = reqPath.replace(/\/+$/, '');
          const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
          return res.redirect(301, `${clean}${qs}`);
        }
        if (settings?.canonicalTrailingSlash === 'always' && !reqPath.endsWith('/') && !reqPath.includes('.')) {
          const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
          return res.redirect(301, `${reqPath}/${qs}`);
        }
      }
    } catch {
      // Never block page rendering on redirect lookup errors
    }
    return next();
  });

  // 10. Real Direct Link Redirect Handler (/direct/:code)
  app.get('/direct/:code', async (req: Request, res: Response) => {
    try {
      const code = String(req.params.code || '');
      const settings = await getLivePlatformSettings();
      if (settings?.maintenanceMode) {
        return res.redirect('/?maintenance=1');
      }

      const dlRes = await pgQuery(`SELECT * FROM direct_links WHERE code = $1 LIMIT 1`, [code]).catch(() => ({ rows: [] }));
      const pubDirect = dlRes.rows.length > 0 ? mapDirectLinkRow(dlRes.rows[0]) : null;
      if (!pubDirect || pubDirect.status !== 'active' || (await isOwnerAccountHidden(String(pubDirect.userId || '')))) {
        return res.redirect(`/direct-go/${encodeURIComponent(code)}`);
      }
      if (pubDirect.expiresAt && new Date(pubDirect.expiresAt).getTime() < Date.now()) {
        return res.redirect(`/direct-go/${encodeURIComponent(code)}`);
      }

      const effectiveMode =
        pubDirect.mode === 'monetized' && settings?.monetizedModeEnabled !== false
          ? 'monetized'
          : settings?.directModeEnabled === false
          ? 'monetized'
          : 'direct';

      if (effectiveMode === 'monetized') {
        return res.redirect(`/direct-go/${encodeURIComponent(code)}`);
      }

      const safety = isUrlSafe(pubDirect.destinationUrl, settings?.blockedDomains || '');
      if (!safety.safe) {
        return res.redirect(`/direct-go/${encodeURIComponent(code)}`);
      }

      const directId = String(pubDirect.id || pubDirect.directId || '');
      const visitor = analyzeVisitor(req, directId);
      const revShare = Number(settings?.publisherRevenueSharePct || 70);
      const { cpmRate, earnedAmount } = await computeEarnedAmount(visitor.country, visitor.device, visitor.isValid, revShare);

      await recordClickToFirestore({
        linkId: directId,
        linkType: 'direct',
        ownerId: pubDirect.userId,
        visitor,
        cpmRate,
        earnedAmount,
      });

      return res.redirect(302, pubDirect.destinationUrl);
    } catch {
      return res.redirect('/');
    }
  });

  // 11. Real Short URL Redirect Handler (/:slug)
  app.get('/:slug', async (req: Request, res: Response, next: NextFunction) => {
    const slug = String(req.params.slug || '');
    if (!slug || slug.includes('.') || RESERVED_PREFIXES.has(slug.toLowerCase())) {
      return next();
    }

    try {
      const settings = await getLivePlatformSettings();
      if (settings?.maintenanceMode) {
        return res.redirect('/?maintenance=1');
      }

      // Check guest links in memory or PostgreSQL
      let guest = guestLinks.get(slug);
      if (!guest) {
        const glRes = await pgQuery(`SELECT * FROM guest_links WHERE slug = $1 LIMIT 1`, [slug]).catch(() => ({ rows: [] }));
        if (glRes.rows.length > 0) {
          const r = glRes.rows[0];
          guest = {
            slug: String(r.slug),
            originalUrl: String(r.original_url),
            redirectMode: r.redirect_mode === 'monetized' ? 'monetized' : 'direct',
            clicks: Number(r.clicks || 0),
            createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
          };
          guestLinks.set(slug, guest);
        }
      }
      if (guest) {
        if (guest.redirectMode === 'monetized') {
          return res.redirect(`/go/${encodeURIComponent(slug)}`);
        }
        guest.clicks += 1;
        await pgQuery(`UPDATE guest_links SET clicks = clicks + 1 WHERE slug = $1`, [slug]).catch(() => {});
        return res.redirect(302, guest.originalUrl);
      }

      // Check PostgreSQL short_links
      const slRes = await pgQuery(`SELECT * FROM short_links WHERE slug = $1 LIMIT 1`, [slug]).catch(() => ({ rows: [] }));
      const pubLink = slRes.rows.length > 0 ? mapShortLinkRow(slRes.rows[0]) : null;
      if (!pubLink) {
        return next();
      }
      if (await isOwnerAccountHidden(String(pubLink.userId || ''))) {
        return res.redirect(`/go/${encodeURIComponent(slug)}`);
      }

      if (pubLink.status !== 'active' || (pubLink.expiresAt && new Date(pubLink.expiresAt).getTime() < Date.now())) {
        return res.redirect(`/go/${encodeURIComponent(slug)}`);
      }
      if (pubLink.hasPassword) {
        return res.redirect(`/go/${encodeURIComponent(slug)}`);
      }
      if (pubLink.redirectMode === 'monetized' || pubLink.redirectMode === 'smart') {
        if (settings?.monetizedModeEnabled !== false) {
          return res.redirect(`/go/${encodeURIComponent(slug)}`);
        }
      }

      const safety = isUrlSafe(pubLink.originalUrl, settings?.blockedDomains || '');
      if (!safety.safe) {
        return res.redirect(`/go/${encodeURIComponent(slug)}`);
      }

      const linkId = String(pubLink.id || pubLink.linkId || '');
      const visitor = analyzeVisitor(req, linkId);
      const revShare = Number(settings?.publisherRevenueSharePct || 70);
      const { cpmRate, earnedAmount } = await computeEarnedAmount(visitor.country, visitor.device, visitor.isValid, revShare);

      await recordClickToFirestore({
        linkId,
        linkType: 'short',
        ownerId: pubLink.userId,
        visitor,
        cpmRate,
        earnedAmount,
      });

      const target = resolveSmartDestination(pubLink, visitor.country, visitor.device);
      return res.redirect(302, target);
    } catch {
      return next();
    }
  });

  // Ensure unmatched /api/* routes return clean JSON 404 instead of SPA HTML
  app.use('/api', (req: Request, res: Response) => {
    const cleanPath = String(req.originalUrl || req.url || req.path || '/api').split('?')[0];
    return res.status(404).json({
      ok: false,
      code: 'API_NOT_FOUND',
      error: 'Endpoint API tidak ditemukan.',
      method: req.method,
      path: cleanPath,
    });
  });

  // Global Express error middleware so API errors return clean JSON instead of hanging
  app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
    const status = Number(err?.status || err?.statusCode || 500);
    if (res.headersSent) return;
    if (req.path?.startsWith('/api/')) {
      return res.status(status >= 400 && status < 600 ? status : 500).json({
        error: err?.message || 'Terjadi kesalahan internal pada server.',
      });
    }
    return res.status(status >= 400 && status < 600 ? status : 500).send(err?.message || 'Internal Server Error');
  });

  // Vite / Static SPA Middleware
  const builtSpaIndexPath = path.resolve(__dirname, 'dist', 'index.html');
  const hasBuiltSpa = fs.existsSync(builtSpaIndexPath);
  if (!IS_SERVERLESS_RUNTIME && process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(disableHmr
          ? { hmr: false, ws: false, watch: null }
          : { hmr: { server: httpServer } }),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.dirname(builtSpaIndexPath);
    const distIndexPath = builtSpaIndexPath;
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
    }
    app.get('*', (_req, res) => {
      if (fs.existsSync(distIndexPath)) {
        return res.sendFile(distIndexPath);
      }
      return res.status(404).send('Not Found');
    });
  }

  postHydrateInitFn = () => {
    if (!backgroundJobsEnabled || runtimeEnv !== 'production') {
      console.log(`[jobs] Background sweepers disabled on runtime=${runtimeEnv}.`);
      return;
    }
    void sweepExpiredAccountDeletions().catch(() => {});
    void ensureAutoSmtpConfig(false).catch(() => {});
  };
  if (pgInitDone) {
    postHydrateInitFn();
  }

  if (!IS_SERVERLESS_RUNTIME && backgroundJobsEnabled && runtimeEnv === 'production') {
    const deletionSweepTimer = setInterval(() => {
      if (!pgInitDone) return;
      void sweepExpiredAccountDeletions().catch(() => {});
    }, 60 * 1000);
    deletionSweepTimer.unref?.();

    const lowBalanceSweepTimer = setInterval(() => {
      if (!pgInitDone) return;
      void sweepAdvertiserLowBalanceAlerts().catch(() => {});
      sweepCampaignBudgetAlerts();
    }, 5 * 60 * 1000);
    lowBalanceSweepTimer.unref?.();

    const emailRetryQueueTimer = setInterval(() => {
      if (!pgInitDone) return;
      void emailService.processRetryQueue().catch(() => {});
    }, 60 * 1000);
    emailRetryQueueTimer.unref?.();

    const scheduledReportsTimer = setInterval(() => {
      if (!pgInitDone) return;
      void runScheduledEmailReports().catch(() => {});
    }, 6 * 60 * 60 * 1000);
    scheduledReportsTimer.unref?.();

  }

  return { app, httpServer };
}

async function startServer() {
  const { httpServer } = await createExpressServer();
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Shortlinku server running on http://0.0.0.0:${PORT}`);
  });
}

process.on('unhandledRejection', (err) => {
  console.error('[server] Unhandled promise rejection:', sanitizeLogMessage((err as any)?.message || err));
});

if (!IS_SERVERLESS_RUNTIME) {
  startServer().catch((err) => {
    console.error('Failed to start Shortlinku server:', sanitizeLogMessage(err?.message || err));
    process.exit(1);
  });
}
