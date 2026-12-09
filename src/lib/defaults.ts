import { BankTransferAccount, CountryCpmRate, PlatformSettings } from '../types';
import defaultOgBanner from '../assets/images/og_shortlinku_banner_1794687483080.jpg';

export const ADMIN_EMAIL = 'nadiafebriana310@gmail.com';
export const DEFAULT_OG_IMAGE_URL = defaultOgBanner;

export const DEFAULT_BANK_TRANSFER_ACCOUNTS: BankTransferAccount[] = [
  { id: 'bank_bca_default', bankName: 'Bank BCA', accountNumber: '8820194810', accountHolder: 'Shortlinku Digital', enabled: true },
  { id: 'bank_mandiri_default', bankName: 'Bank Mandiri', accountNumber: '1370019284710', accountHolder: 'Shortlinku Digital', enabled: true },
  { id: 'bank_bri_default', bankName: 'Bank BRI', accountNumber: '020601004921508', accountHolder: 'Shortlinku Digital', enabled: true },
  { id: 'bank_bni_default', bankName: 'Bank BNI', accountNumber: '0849102941', accountHolder: 'Shortlinku Digital', enabled: true },
  { id: 'bank_seabank_default', bankName: 'SeaBank', accountNumber: '901824910294', accountHolder: 'Shortlinku Digital', enabled: true },
];

export function formatBankTransferChannel(
  acc: Pick<BankTransferAccount, 'bankName' | 'accountNumber' | 'accountHolder'>
): string {
  return `${acc.bankName.trim()} — ${acc.accountNumber.trim()} (${acc.accountHolder.trim()})`.slice(0, 80);
}

export function formatBankTransferPaymentCode(
  acc: Pick<BankTransferAccount, 'bankName' | 'accountNumber' | 'accountHolder'>
): string {
  return `${acc.bankName.trim()} | ${acc.accountNumber.trim()} | a.n. ${acc.accountHolder.trim()}`.slice(0, 512);
}

export function parseBankTransferPaymentCode(
  code?: string
): { bankName: string; accountNumber: string; accountHolder: string } | null {
  if (!code || !code.includes('|')) return null;
  const parts = code.split('|').map((s) => s.trim());
  if (parts.length < 3) return null;
  const bankName = parts[0];
  const accountNumber = parts[1];
  const accountHolder = parts.slice(2).join(' | ').replace(/^a\.n\.\s*/i, '').trim();
  if (!bankName || !accountNumber) return null;
  return { bankName, accountNumber, accountHolder };
}

export const DEFAULT_CPM_RATES: CountryCpmRate[] = [
  { countryCode: 'US', countryName: 'United States', cpmRate: 5.0, cpcRate: 0.08, mobileMultiplier: 1.0, desktopMultiplier: 1.15, updatedAt: '2026-01-01T00:00:00.000Z' },
  { countryCode: 'SG', countryName: 'Singapore', cpmRate: 4.0, cpcRate: 0.06, mobileMultiplier: 1.0, desktopMultiplier: 1.1, updatedAt: '2026-01-01T00:00:00.000Z' },
  { countryCode: 'GB', countryName: 'United Kingdom', cpmRate: 4.0, cpcRate: 0.06, mobileMultiplier: 1.0, desktopMultiplier: 1.1, updatedAt: '2026-01-01T00:00:00.000Z' },
  { countryCode: 'MY', countryName: 'Malaysia', cpmRate: 2.0, cpcRate: 0.03, mobileMultiplier: 1.0, desktopMultiplier: 1.05, updatedAt: '2026-01-01T00:00:00.000Z' },
  { countryCode: 'ID', countryName: 'Indonesia', cpmRate: 1.0, cpcRate: 0.02, mobileMultiplier: 1.0, desktopMultiplier: 1.05, updatedAt: '2026-01-01T00:00:00.000Z' },
  { countryCode: 'OTHER', countryName: 'Other Countries', cpmRate: 0.5, cpcRate: 0.01, mobileMultiplier: 1.0, desktopMultiplier: 1.0, updatedAt: '2026-01-01T00:00:00.000Z' },
];

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  id: 'public',
  siteName: 'Shortlinku',
  siteUrl: typeof window !== 'undefined' ? window.location.origin : '',
  seoTitle: 'Shortlinku — URL Shortener & Link Monetization Platform',
  seoDescription: 'Shorten Links, Monetize Traffic, Earn Money. Platform monetisasi tautan, direct link, dan jaringan periklanan.',
  seoKeywords: 'shortlinku, url shortener, link monetization, safelinku, direct link, cpm publisher, advertising network',
  seoAuthor: 'Shortlinku Digital',
  seoRobots: 'index, follow',
  canonicalUrl: typeof window !== 'undefined' ? window.location.origin : '',
  seoAutoCanonical: true,
  ogTitle: 'Shortlinku — URL Shortener & Link Monetization Platform',
  ogDescription: 'Shorten Links, Monetize Traffic, Earn Money. Platform monetisasi tautan, direct link, dan jaringan periklanan.',
  ogImageUrl: defaultOgBanner,
  twitterCardType: 'summary_large_image',
  twitterHandle: '@shortlinku',
  twitterImageUrl: defaultOgBanner,
  seoSchemaEnabled: true,
  minWithdrawalIdr: 50000,
  minDepositUsd: 5,
  platformFeePct: 5,
  usdToIdrRate: 16000,
  usdToEurRate: 0.92,
  usdToGbpRate: 0.79,
  usdToSgdRate: 1.34,
  payoutScheduleDays: 'Tanggal 1 & 15 setiap bulan',
  referralCommissionPct: 10,
  publisherRevenueSharePct: 70,
  minCpmFloorUsd: 0.4,
  minCpcFloorUsd: 0.01,
  frequencyCapPerHour: 3,
  allowedWebsiteCategories: 'Teknologi, Berita & Media, Pendidikan, Bisnis & Keuangan, Lifestyle, Hiburan, Olahraga, Kuliner, E-Commerce, Gaming',
  advertiserBalanceWithdrawEnabled: true,
  directModeEnabled: true,
  monetizedModeEnabled: true,
  popupAdsEnabled: false,
  interstitialAdsEnabled: true,
  popupTriggerDelaySeconds: 7,
  interstitialTriggerDelaySeconds: 4,
  popupFreqCapPerSession: 1,
  adsenseGlobalEnabled: false,
  adSourcePriority: 'shortlinku_first',
  googleAdSensePublisherId: '',
  googleAdSenseDefaultSlotId: '',
  googleAdSenseVerified: false,
  bankTransferEnabled: true,
  advertiserBankAccounts: DEFAULT_BANK_TRANSFER_ACCOUNTS,
  testimonials: [],
  maintenanceMode: false,
  maintenanceMessage: 'Platform Shortlinku sedang menjalani pemeliharaan sistem terjadwal untuk peningkatan kecepatan, keamanan, dan stabilitas layanan.',
  maintenanceDurationMinutes: 30,
  maintenanceStartedAt: '',
  maintenanceEndsAt: '',
  themePreset: 'classic_cobalt',
  themeFrontHtml: '',
  themeFooterHtml: '',
  faviconUrl: '/favicon.svg',
  blockedDomains: 'malware-test.example,phishing-demo.example,scam-site.invalid',
  contactEmail: 'support@shortlinku.app',
  autoModerationEnabled: true,
  autoSuspendEnabled: true,
  autoSuspendDays: 7,
  autoSuspendViolationThreshold: 5,
  autoBanEnabled: true,
  autoBanMode: 'temporary',
  autoBanViolationThreshold: 12,
  autoKycApprovalEnabled: true,
  skipAdAfterSeconds: 5,
  interstitialCloseAfterSeconds: 3,
  nativeDisplaySeconds: 0,
  maxAdsPerVisitorHour: 3,
  adCooldownSeconds: 30,
  maxFullscreenPerSession: 2,
  videoFreqCapPerSession: 1,
  interstitialFreqCapPerSession: 1,
  nativeFreqCapPerSession: 2,
  allowedAdFormats: ['display_banner', 'responsive_banner', 'native', 'interstitial', 'video'],
  fallbackAdEnabled: false,
  fallbackAdTitle: 'Monetize Website & Shortlink Anda Bersama Shortlinku',
  fallbackAdDescription: 'Dapatkan penghasilan CPM kompetitif dari traffic global dengan integrasi cepat.',
  fallbackAdImageUrl: '',
  fallbackAdUrl: typeof window !== 'undefined' ? window.location.origin : '',
  requireRegistrationApproval: false,
  requireEmailSmtpVerification: false,
  registrationSmtpNotifyEnabled: true,
  authGoogleLoginEnabled: true,
  authGoogleRegisterEnabled: true,
  authEmailLoginEnabled: true,
  authEmailRegisterEnabled: true,
  regFullNameValidationEnabled: true,
  regFullNameMinLength: 2,
  regFullNameMaxLength: 100,
  regUsernameValidationEnabled: true,
  regUsernameMinLength: 3,
  regUsernameMaxLength: 30,
  regEmailValidationEnabled: true,
  regPhoneRequired: true,
  regPhoneValidationEnabled: true,
  regErrFullNameTooShort: 'Nama lengkap minimal {min} karakter.',
  regErrFullNameTooLong: 'Nama lengkap maksimal {max} karakter.',
  regErrUsernameTaken: 'Username sudah digunakan oleh pengguna lain. Silakan pilih username lain.',
  regErrUsernameInvalid: 'Username harus {min}–{max} karakter dan hanya boleh berisi huruf, angka, titik, garis bawah (_), atau tanda hubung (-).',
  regErrEmailInvalid: 'Format alamat email tidak valid.',
  regErrPhoneInvalid: 'Format nomor telepon tidak valid. Gunakan format Indonesia (+62 / 08) atau nomor internasional yang valid.',
  midtransEnabled: true,
  xenditEnabled: true,
  paypalEnabled: true,
  // Category 1
  googleSiteVerification: '',
  bingSiteVerification: '',
  ga4MeasurementId: '',
  gtmContainerId: '',
  customMetaTags: [],
  sitemapExcludedPaths: '/admin,/login,/register,/dashboard,/advertiser/dashboard,/complete-profile,/verify-email,/api',
  sitemapIncludedPaths: '/,/articles,/help,/go',
  robotsCustomRules: '',
  canonicalForceHttps: false,
  canonicalWwwPolicy: 'keep',
  canonicalTrailingSlash: 'keep',
  headerScriptsHtml: '',
  footerScriptsHtml: '',
  custom404Title: 'Halaman Tidak Ditemukan (404) — Shortlinku',
  custom404Description: 'Tautan atau halaman yang Anda cari tidak tersedia atau telah dipindahkan.',
  // Category 2
  allowedRegistrationRoles: ['publisher', 'advertiser', 'both'],
  googleOAuthEnabled: true,
  googleOAuthClientIdPreview: '',
  passwordMinLength: 8,
  passwordRequireUppercase: false,
  passwordRequireNumber: true,
  passwordRequireSymbol: false,
  sessionLifetimeHours: 72,
  maxConcurrentSessions: 5,
  loginMaxAttempts: 5,
  loginLockoutMinutes: 15,
  csrfProtectionEnabled: true,
  apiRateLimitPerMin: 120,
  cookieSecureMode: 'auto',
  // Category 3
  emailProviderType: 'auto_relay',
  emailFallbackEnabled: true,
  emailVerificationTtlHours: 24,
  emailResendCooldownSeconds: 60,
  // Category 5
  minTopupIdr: 50000,
  maxTopupIdr: 100000000,
  topupPaymentDeadlineHours: 24,
  topupAdminFeePct: 0,
  topupTransferInstructions: 'Transfer sesuai nominal tagihan hingga 3 digit terakhir (jika ada), lalu unggah bukti transfer melalui dashboard.',
  // Category 6
  adsScriptEnabled: true,
  adsScriptVersion: 'v2.4.0',
  adsScriptCacheSeconds: 300,
  adsGeoTargetingDefault: 'GLOBAL',
  adsDeviceTargetingDefault: 'all',
  // Category 7
  testimonialAutoplayEnabled: false,
  testimonialAutoplayIntervalMs: 5000,
  testimonialAnimationMs: 450,
  testimonialSwipeEnabled: true,
  testimonialShowArrows: false,
  testimonialCardsDesktop: 3,
  // Category 8
  autoModerationAllowAppeals: true,
  permanentBanRequireExplicitConfirm: true,
  // Category 9
  logoLightUrl: '',
  logoDarkUrl: '',
  heroBannerDesktopUrl: '',
  heroBannerMobileUrl: '',
  heroCtaText: 'Mulai Sekarang Gratis',
  heroCtaUrl: '/register',
  brandAccentColor: '#2563eb',
  // Category 10
  defaultLanguage: 'id',
  timezone: 'Asia/Jakarta',
  dateFormat: 'dd MMM yyyy',
  numberFormat: 'id-ID',
  defaultCurrency: 'IDR',
  defaultPaginationSize: 20,
  defaultNotificationChannels: ['in_app', 'email'],
  // Category 11
  kycProvider: 'gemini_vision',
  kycMinOcrConfidence: 70,
  kycRequireTamperingCheck: true,
  kycRequireConsistencyCheck: true,
  kycMinFaceMatchScore: 60,
  kycRequireFaceDetection: true,
  kycRequireLivenessCheck: false,
  kycAllowManualResubmit: true,
  kycRetentionDays: 90,
  updatedAt: '2026-01-01T00:00:00.000Z',
};

export const PAYMENT_METHODS = [
  { id: 'BCA', name: 'Bank BCA', category: 'Bank Transfer', minIdr: 50000 },
  { id: 'BRI', name: 'Bank BRI', category: 'Bank Transfer', minIdr: 50000 },
  { id: 'BNI', name: 'Bank BNI', category: 'Bank Transfer', minIdr: 50000 },
  { id: 'Mandiri', name: 'Bank Mandiri', category: 'Bank Transfer', minIdr: 50000 },
  { id: 'SeaBank', name: 'SeaBank', category: 'Bank Transfer', minIdr: 50000 },
  { id: 'DANA', name: 'DANA E-Wallet', category: 'E-Wallet', minIdr: 50000 },
  { id: 'OVO', name: 'OVO', category: 'E-Wallet', minIdr: 50000 },
  { id: 'GoPay', name: 'GoPay', category: 'E-Wallet', minIdr: 50000 },
  { id: 'PayPal', name: 'PayPal (USD)', category: 'International', minIdr: 80000 },
];

export const TOPUP_PRESETS_IDR = [
  { amountIdr: 50000, label: 'Rp50.000' },
  { amountIdr: 100000, label: 'Rp100.000' },
  { amountIdr: 250000, label: 'Rp250.000' },
  { amountIdr: 500000, label: 'Rp500.000' },
  { amountIdr: 1000000, label: 'Rp1.000.000' },
];

export const TOPUP_METHODS = [
  {
    id: 'midtrans' as const,
    name: 'Midtrans (QRIS / VA)',
    description: 'QRIS Instan & Virtual Account (BCA, Mandiri, BNI, BRI)',
    channels: ['QRIS (All E-Wallet & Mobile Banking)', 'Midtrans BCA Virtual Account', 'Midtrans Mandiri Bill', 'Midtrans BNI Virtual Account', 'Midtrans BRI Virtual Account'],
  },
  {
    id: 'xendit' as const,
    name: 'Xendit (VA / E-Wallet)',
    description: 'Pembayaran otomatis via Xendit Invoice, VA, OVO, DANA, ShopeePay',
    channels: ['Xendit Virtual Account', 'Xendit DANA', 'Xendit OVO', 'Xendit ShopeePay'],
  },
  {
    id: 'bank_transfer' as const,
    name: 'Transfer Bank',
    description: 'Transfer manual ke rekening resmi platform (verifikasi cepat)',
    channels: DEFAULT_BANK_TRANSFER_ACCOUNTS.map(formatBankTransferChannel),
  },
  {
    id: 'paypal' as const,
    name: 'PayPal (USD)',
    description: 'Pembayaran internasional dalam USD via PayPal Checkout / Transfer',
    channels: ['PayPal (billing@shortlinku.app)'],
  },
];

export function formatUsd(val: number): string {
  return `$${(Number.isFinite(val) ? val : 0).toFixed(4).replace(/\.?0+$/, (m) => (m.length > 2 ? '.00' : m))}`;
}

export function formatUsdClean(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: safe > 0 && safe < 0.01 ? 4 : 2,
    maximumFractionDigits: 4,
  }).format(safe);
}

export function formatIdr(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(safe);
}

export function generateShortCode(length = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export function generateId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

export function sanitizeSlug(input: string): string {
  return input.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
}

export function isSafeHttpUrl(urlStr: string, blockedDomainsCsv = ''): { valid: boolean; reason?: string; normalized?: string } {
  try {
    const trimmed = urlStr.trim();
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return { valid: false, reason: 'Hanya protokol HTTP/HTTPS yang diizinkan.' };
    }
    const host = parsed.hostname.toLowerCase();
    const blockedList = blockedDomainsCsv
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (blockedList.some((b) => host === b || host.endsWith(`.${b}`))) {
      return { valid: false, reason: `Domain ${host} diblokir oleh kebijakan keamanan platform.` };
    }
    const suspiciousKeywords = ['phish', 'malware-payload', 'credential-harvest', 'ransomware'];
    if (suspiciousKeywords.some((kw) => parsed.href.toLowerCase().includes(kw))) {
      return { valid: false, reason: 'URL terdeteksi mengandung pola berbahaya atau phishing.' };
    }
    return { valid: true, normalized: parsed.toString() };
  } catch {
    return { valid: false, reason: 'Format URL tidak valid.' };
  }
}

export function hasVerifiedBadge(
  user?: {
    role?: string;
    identityVerified?: boolean;
    identityVerificationStatus?: string;
    badgeType?: string;
  } | null
): boolean {
  if (!user) return false;
  if (user.role === 'admin' || user.role === 'super_admin') return true;
  if (user.badgeType === 'verified_publisher' || user.badgeType === 'official_admin') return true;
  if (user.role === 'publisher' || user.role === 'both') {
    return Boolean(user.identityVerified || user.identityVerificationStatus === 'approved');
  }
  return false;
}

