export type EmailTemplateRoleGroup = 'publisher' | 'advertiser' | 'admin';

export type EmailTemplateCategory =
  | 'welcome_publisher'
  | 'welcome_advertiser'
  | 'payment'
  | 'balance_earnings'
  | 'withdraw'
  | 'campaign'
  | 'security'
  | 'announcement';

export type EmailTemplateType =
  // Publisher (23): Registrasi & Keamanan (9)
  | 'welcome'
  | 'pub_email_verification'
  | 'pub_email_verified'
  | 'password_reset'
  | 'pub_password_changed'
  | 'suspicious_login'
  | 'password_email_change'
  | 'suspicious_device'
  | 'account_suspension'
  // Publisher (23): Pendapatan & Pembayaran (9)
  | 'pub_balance_credited'
  | 'pub_daily_earnings'
  | 'pub_weekly_earnings'
  | 'pub_monthly_earnings'
  | 'pub_withdraw_submitted'
  | 'pub_withdraw_processing'
  | 'publisher_payout_proof'
  | 'pub_withdraw_rejected'
  | 'pub_balance_refunded'
  // Publisher (23): Shortlink & Statistik (5)
  | 'pub_shortlink_created'
  | 'pub_link_stats_report'
  | 'pub_link_performance'
  | 'pub_new_features'
  | 'pub_policy_update'
  | 'pub_website_monetization_status'
  // Advertiser (30): Registrasi & Keamanan (7)
  | 'adv_welcome'
  | 'adv_email_verification'
  | 'adv_email_verified'
  | 'adv_password_reset'
  | 'adv_password_changed'
  | 'adv_new_login'
  | 'adv_account_updated'
  // Advertiser (30): Kampanye Iklan (10)
  | 'adv_campaign_created'
  | 'adv_campaign_pending'
  | 'adv_campaign_approved'
  | 'adv_campaign_rejected'
  | 'adv_campaign_started'
  | 'adv_campaign_paused'
  | 'adv_campaign_resumed'
  | 'adv_campaign_completed'
  | 'adv_campaign_stopped'
  | 'adv_campaign_status_changed'
  // Advertiser (30): Pembayaran & Saldo (7)
  | 'adv_balance_added'
  | 'advertiser_payment_proof'
  | 'adv_payment_failed'
  | 'adv_low_balance'
  | 'adv_insufficient_balance'
  | 'advertiser_invoice'
  | 'adv_promo_credit_confirmed'
  // Advertiser (30): Statistik & Laporan (6)
  | 'adv_campaign_performance_report'
  | 'adv_ad_clicks_report'
  | 'adv_ad_impressions_report'
  | 'adv_spend_summary'
  | 'adv_promo_announcement'
  | 'adv_new_features'
  // Admin Notifications (12)
  | 'admin_new_publisher'
  | 'admin_new_advertiser'
  | 'admin_new_withdraw_request'
  | 'admin_withdraw_approval_needed'
  | 'admin_new_advertiser_payment'
  | 'admin_campaign_pending'
  | 'admin_campaign_reported'
  | 'admin_user_report'
  | 'admin_suspicious_account'
  | 'admin_email_delivery_failed'
  | 'admin_system_error'
  | 'admin_important_activity';

export interface EmailTemplateDesignConfig {
  logoUrl?: string;
  bannerUrl?: string;
  showBanner?: boolean;
  primaryColor?: string;
  accentColor?: string;
  ctaText?: string;
  ctaUrl?: string;
  footerText?: string;
}

export interface EmailTemplateConfig {
  subject: string;
  html: string;
  enabled?: boolean;
  designConfig?: EmailTemplateDesignConfig;
  updatedAt?: string;
}

export interface EmailTemplateMeta {
  key: EmailTemplateType;
  roleGroup: EmailTemplateRoleGroup;
  section: string;
  category: EmailTemplateCategory;
  label: string;
  badge: string;
  description: string;
  placeholders: string[];
  bannerFile: string;
  logoFile?: string;
  primaryColor: string;
  defaultCtaText: string;
  defaultCtaPath: string;
  isPromotional?: boolean;
  isLegacyKey?: boolean;
}

export const EMAIL_BANNER_FILES: Record<EmailTemplateCategory, string> = {
  welcome_publisher: 'banner-welcome-publisher.png',
  welcome_advertiser: 'banner-welcome-advertiser.jpg',
  payment: 'banner-payment.jpg',
  balance_earnings: 'banner-balance-earnings.jpg',
  withdraw: 'banner-withdraw.jpg',
  campaign: 'banner-campaign.jpg',
  security: 'banner-security.jpg',
  announcement: 'banner-announcement.jpg',
};

export const EMAIL_LOGO_FILE = 'shortlinku-logo.png';
export const EMAIL_WELCOME_LOGO_FILE = 'shortlinku-email-logo.png';
export const EMAIL_GLOBAL_BANNER_FILE = 'banner-welcome-publisher.png';
export const OFFICIAL_GLOBAL_EMAIL_LOGO_PATH = `/email-assets/${EMAIL_WELCOME_LOGO_FILE}`;
export const OFFICIAL_GLOBAL_EMAIL_BANNER_PATH = `/email-assets/${EMAIL_GLOBAL_BANNER_FILE}`;

export const RETIRED_CUSTOM_EMAIL_ASSET_FILENAMES = new Set<string>([
  'custom_logo_mxbuf12j_b26f5b96.png',
  'custom_banner_mxbuf8r1_a854a944.jpg',
]);

export function isRetiredEmailAssetUrl(rawUrl: string | undefined): boolean {
  const s = String(rawUrl || '').trim().toLowerCase();
  if (!s) return false;
  for (const retired of RETIRED_CUSTOM_EMAIL_ASSET_FILENAMES) {
    if (s.includes(retired)) return true;
  }
  return false;
}

export function isLegacyFirebaseStorageEmailAssetUrl(rawUrl: string | undefined): boolean {
  const s = String(rawUrl || '').trim().toLowerCase();
  if (!s) return false;
  return (
    s.includes('firebasestorage.googleapis.com') ||
    s.includes('storage.googleapis.com')
  );
}

const COMMON_VARS = ['{{siteName}}', '{{logoUrl}}', '{{bannerUrl}}', '{{primaryColor}}', '{{contactEmail}}', '{{year}}', '{{unsubscribeUrl}}'];

export const EMAIL_TEMPLATE_META_LIST: EmailTemplateMeta[] = [
  // =========================================================================
  // PUBLISHER (23) — A. Registrasi & Keamanan (9)
  // =========================================================================
  {
    key: 'welcome',
    roleGroup: 'publisher',
    section: 'Registrasi & Keamanan',
    category: 'welcome_publisher',
    label: 'Welcome Email Publisher',
    badge: 'Welcome',
    description: 'Dikirim otomatis saat Publisher mengaktifkan atau menyelesaikan registrasi akun.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{email}}', '{{role}}', '{{loginUrl}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.welcome_publisher,
    logoFile: EMAIL_WELCOME_LOGO_FILE,
    primaryColor: '#2563eb',
    defaultCtaText: 'Buka Dashboard Publisher',
    defaultCtaPath: '/dashboard',
    isLegacyKey: true,
  },
  {
    key: 'pub_email_verification',
    roleGroup: 'publisher',
    section: 'Registrasi & Keamanan',
    category: 'security',
    label: 'Verifikasi Email Publisher',
    badge: 'Aktivasi',
    description: 'Dikirim otomatis untuk memverifikasi alamat email Publisher setelah mendaftar.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{email}}', '{{activationUrl}}', '{{expiresHours}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.security,
    primaryColor: '#1d4ed8',
    defaultCtaText: 'Verifikasi Email Sekarang',
    defaultCtaPath: '/verify-email',
  },
  {
    key: 'pub_email_verified',
    roleGroup: 'publisher',
    section: 'Registrasi & Keamanan',
    category: 'welcome_publisher',
    label: 'Verifikasi Email Berhasil',
    badge: 'Terverifikasi',
    description: 'Konfirmasi otomatis setelah alamat email Publisher berhasil diverifikasi.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{email}}', '{{verifiedAt}}', '{{dashboardUrl}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.welcome_publisher,
    primaryColor: '#059669',
    defaultCtaText: 'Mulai Buat Shortlink',
    defaultCtaPath: '/dashboard',
  },
  {
    key: 'password_reset',
    roleGroup: 'publisher',
    section: 'Registrasi & Keamanan',
    category: 'security',
    label: 'Permintaan Reset Password',
    badge: 'Reset Sandi',
    description: 'Dikirim otomatis saat Publisher mengajukan permintaan reset kata sandi.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{email}}', '{{resetUrl}}', '{{resetToken}}', '{{requestedAt}}', '{{ipMasked}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.security,
    primaryColor: '#1d4ed8',
    defaultCtaText: 'Atur Ulang Kata Sandi',
    defaultCtaPath: '/reset-password',
    isLegacyKey: true,
  },
  {
    key: 'pub_password_changed',
    roleGroup: 'publisher',
    section: 'Registrasi & Keamanan',
    category: 'security',
    label: 'Password Berhasil Diubah',
    badge: 'Sandi Baru',
    description: 'Pemberitahuan keamanan saat kata sandi Publisher selesai diperbarui (bersifat informasi).',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{email}}', '{{changedAt}}', '{{deviceInfo}}', '{{ipMasked}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.security,
    primaryColor: '#0f766e',
    defaultCtaText: 'Hubungi Tim Dukungan',
    defaultCtaPath: '/contact',
  },
  {
    key: 'suspicious_login',
    roleGroup: 'publisher',
    section: 'Registrasi & Keamanan',
    category: 'security',
    label: 'Notifikasi Login Baru Publisher',
    badge: 'Login Baru',
    description: 'Dikirim otomatis saat terdeteksi login dari perangkat, browser, atau lokasi baru.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{email}}', '{{deviceInfo}}', '{{browser}}', '{{os}}', '{{country}}', '{{ipMasked}}', '{{loginAt}}', '{{securityUrl}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.security,
    primaryColor: '#dc2626',
    defaultCtaText: 'Amankan Akun & Cabut Sesi',
    defaultCtaPath: '/dashboard/pengaturan-akun',
    isLegacyKey: true,
  },
  {
    key: 'password_email_change',
    roleGroup: 'publisher',
    section: 'Registrasi & Keamanan',
    category: 'security',
    label: 'Perubahan Informasi Akun Publisher',
    badge: 'Info Akun',
    description: 'Dikirim saat Publisher memperbarui profil, email, kata sandi, atau metode pencairan.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{email}}', '{{changeType}}', '{{newEmail}}', '{{changedAt}}', '{{deviceInfo}}', '{{ipMasked}}', '{{securityUrl}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.security,
    primaryColor: '#1e40af',
    defaultCtaText: 'Tinjau Informasi Akun',
    defaultCtaPath: '/dashboard/pengaturan-akun',
    isLegacyKey: true,
  },
  {
    key: 'suspicious_device',
    roleGroup: 'publisher',
    section: 'Registrasi & Keamanan',
    category: 'security',
    label: 'Peringatan Aktivitas Mencurigakan',
    badge: 'Anti-Fraud',
    description: 'Peringatan otomatis saat sistem mendeteksi traffic bot, proxy, atau perangkat mencurigakan.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{email}}', '{{reason}}', '{{deviceInfo}}', '{{country}}', '{{ipMasked}}', '{{detectedAt}}', '{{securityUrl}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.security,
    primaryColor: '#b45309',
    defaultCtaText: 'Tinjau Keamanan Sesi',
    defaultCtaPath: '/dashboard/pengaturan-akun',
    isLegacyKey: true,
  },
  {
    key: 'account_suspension',
    roleGroup: 'publisher',
    section: 'Registrasi & Keamanan',
    category: 'security',
    label: 'Pemberitahuan Status Akun',
    badge: 'Status Akun',
    description: 'Dikirim otomatis saat status akun Publisher berubah (Suspend, Banned, atau Diaktifkan Kembali).',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{email}}', '{{accountStatus}}', '{{suspendDays}}', '{{suspendedUntil}}', '{{reason}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.security,
    primaryColor: '#991b1b',
    defaultCtaText: 'Hubungi Dukungan / Banding',
    defaultCtaPath: '/contact',
    isLegacyKey: true,
  },

  // =========================================================================
  // PUBLISHER (23) — B. Pendapatan & Pembayaran (9)
  // =========================================================================
  {
    key: 'pub_balance_credited',
    roleGroup: 'publisher',
    section: 'Pendapatan & Pembayaran',
    category: 'balance_earnings',
    label: 'Saldo Bertambah',
    badge: 'Saldo +',
    description: 'Notifikasi otomatis saat pendapatan klik valid atau bonus dikreditkan ke saldo Publisher.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{amountUsd}}', '{{amountIdr}}', '{{newBalanceUsd}}', '{{sourceDetail}}', '{{creditedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.balance_earnings,
    primaryColor: '#059669',
    defaultCtaText: 'Lihat Saldo Publisher',
    defaultCtaPath: '/dashboard',
  },
  {
    key: 'pub_daily_earnings',
    roleGroup: 'publisher',
    section: 'Pendapatan & Pembayaran',
    category: 'balance_earnings',
    label: 'Pendapatan Harian',
    badge: 'Harian',
    description: 'Ringkasan total klik valid, eCPM, dan pendapatan harian Publisher.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{periodLabel}}', '{{validClicks}}', '{{avgCpm}}', '{{earningsUsd}}', '{{earningsIdr}}', '{{availableBalanceUsd}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.balance_earnings,
    primaryColor: '#0284c7',
    defaultCtaText: 'Lihat Statistik Harian',
    defaultCtaPath: '/dashboard',
  },
  {
    key: 'pub_weekly_earnings',
    roleGroup: 'publisher',
    section: 'Pendapatan & Pembayaran',
    category: 'balance_earnings',
    label: 'Pendapatan Mingguan',
    badge: 'Mingguan',
    description: 'Laporan rekap pendapatan dan pertumbuhan trafik mingguan Publisher.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{periodLabel}}', '{{validClicks}}', '{{avgCpm}}', '{{earningsUsd}}', '{{earningsIdr}}', '{{topLinkSlug}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.balance_earnings,
    primaryColor: '#2563eb',
    defaultCtaText: 'Buka Analitik Mingguan',
    defaultCtaPath: '/dashboard',
  },
  {
    key: 'pub_monthly_earnings',
    roleGroup: 'publisher',
    section: 'Pendapatan & Pembayaran',
    category: 'balance_earnings',
    label: 'Pendapatan Bulanan',
    badge: 'Bulanan',
    description: 'Laporan pendapatan bulanan lengkap beserta total pencairan Publisher.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{periodLabel}}', '{{validClicks}}', '{{avgCpm}}', '{{earningsUsd}}', '{{earningsIdr}}', '{{totalPaidUsd}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.balance_earnings,
    primaryColor: '#4f46e5',
    defaultCtaText: 'Lihat Laporan Bulanan',
    defaultCtaPath: '/dashboard',
  },
  {
    key: 'pub_withdraw_submitted',
    roleGroup: 'publisher',
    section: 'Pendapatan & Pembayaran',
    category: 'withdraw',
    label: 'Permintaan Withdraw Diajukan',
    badge: 'WD Diajukan',
    description: 'Konfirmasi otomatis saat Publisher mengajukan permintaan penarikan dana baru.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{withdrawalId}}', '{{amountUsd}}', '{{amountIdr}}', '{{method}}', '{{accountName}}', '{{accountNumber}}', '{{submittedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.withdraw,
    primaryColor: '#2563eb',
    defaultCtaText: 'Pantau Status Withdraw',
    defaultCtaPath: '/dashboard/withdraw',
  },
  {
    key: 'pub_withdraw_processing',
    roleGroup: 'publisher',
    section: 'Pendapatan & Pembayaran',
    category: 'withdraw',
    label: 'Withdraw Sedang Diproses',
    badge: 'WD Diproses',
    description: 'Dikirim otomatis saat Admin menyetujui penarikan dan dana sedang dalam proses transfer.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{withdrawalId}}', '{{amountUsd}}', '{{amountIdr}}', '{{method}}', '{{accountName}}', '{{accountNumber}}', '{{processedAt}}', '{{adminNote}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.withdraw,
    primaryColor: '#0284c7',
    defaultCtaText: 'Lihat Detail Pencairan',
    defaultCtaPath: '/dashboard/withdraw',
  },
  {
    key: 'publisher_payout_proof',
    roleGroup: 'publisher',
    section: 'Pendapatan & Pembayaran',
    category: 'withdraw',
    label: 'Withdraw Berhasil Dibayarkan',
    badge: 'WD Lunas',
    description: 'Bukti pembayaran resmi saat dana withdraw telah ditransfer ke rekening Publisher.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{email}}', '{{withdrawalId}}', '{{amountUsd}}', '{{amountIdr}}', '{{method}}', '{{accountName}}', '{{accountNumber}}', '{{paidAt}}', '{{receiptUrl}}', '{{adminNote}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.withdraw,
    primaryColor: '#059669',
    defaultCtaText: 'Lihat Bukti Transfer',
    defaultCtaPath: '/dashboard/withdraw',
    isLegacyKey: true,
  },
  {
    key: 'pub_withdraw_rejected',
    roleGroup: 'publisher',
    section: 'Pendapatan & Pembayaran',
    category: 'withdraw',
    label: 'Withdraw Ditolak',
    badge: 'WD Ditolak',
    description: 'Pemberitahuan penarikan ditolak beserta alasan dari tim keuangan.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{withdrawalId}}', '{{amountUsd}}', '{{amountIdr}}', '{{method}}', '{{reason}}', '{{rejectedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.withdraw,
    primaryColor: '#dc2626',
    defaultCtaText: 'Periksa Riwayat Withdraw',
    defaultCtaPath: '/dashboard/withdraw',
  },
  {
    key: 'pub_balance_refunded',
    roleGroup: 'publisher',
    section: 'Pendapatan & Pembayaran',
    category: 'balance_earnings',
    label: 'Informasi Pengembalian Saldo',
    badge: 'Refund Saldo',
    description: 'Dikirim otomatis saat dana penarikan dikembalikan ke saldo tersedia Publisher.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{withdrawalId}}', '{{refundAmountUsd}}', '{{refundAmountIdr}}', '{{newBalanceUsd}}', '{{reason}}', '{{refundedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.balance_earnings,
    primaryColor: '#0d9488',
    defaultCtaText: 'Cek Saldo Tersedia',
    defaultCtaPath: '/dashboard/withdraw',
  },

  // =========================================================================
  // PUBLISHER (23) — C. Shortlink & Statistik (5)
  // =========================================================================
  {
    key: 'pub_shortlink_created',
    roleGroup: 'publisher',
    section: 'Shortlink & Statistik',
    category: 'announcement',
    label: 'Shortlink Berhasil Dibuat',
    badge: 'Link Baru',
    description: 'Konfirmasi otomatis setiap Publisher membuat tautan pendek baru.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{shortUrl}}', '{{originalUrl}}', '{{slug}}', '{{redirectMode}}', '{{createdAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.announcement,
    primaryColor: '#2563eb',
    defaultCtaText: 'Kelola Tautan Shortlink',
    defaultCtaPath: '/dashboard/tautan',
  },
  {
    key: 'pub_link_stats_report',
    roleGroup: 'publisher',
    section: 'Shortlink & Statistik',
    category: 'balance_earnings',
    label: 'Laporan Statistik Shortlink',
    badge: 'Statistik',
    description: 'Ringkasan performa total klik, negara teratas, dan estimasi pendapatan link.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{periodLabel}}', '{{activeLinksCount}}', '{{totalClicks}}', '{{validClicks}}', '{{topCountry}}', '{{estimatedEarningsUsd}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.balance_earnings,
    primaryColor: '#1d4ed8',
    defaultCtaText: 'Buka Laporan Lengkap',
    defaultCtaPath: '/dashboard',
  },
  {
    key: 'pub_link_performance',
    roleGroup: 'publisher',
    section: 'Shortlink & Statistik',
    category: 'balance_earnings',
    label: 'Pemberitahuan Performa Link',
    badge: 'Milestone',
    description: 'Notifikasi pencapaian milestone klik atau lonjakan trafik pada link Publisher.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{shortUrl}}', '{{slug}}', '{{validClicks}}', '{{milestoneLabel}}', '{{earningsUsd}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.balance_earnings,
    primaryColor: '#7c3aed',
    defaultCtaText: 'Analisis Performa Link',
    defaultCtaPath: '/dashboard/tautan',
  },
  {
    key: 'pub_new_features',
    roleGroup: 'publisher',
    section: 'Shortlink & Statistik',
    category: 'announcement',
    label: 'Pengumuman Fitur Publisher',
    badge: 'Fitur Baru',
    description: 'Informasi fitur baru, optimasi CPM, atau pembaruan dashboard khusus Publisher.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{announcementTitle}}', '{{announcementBody}}', '{{highlightPoints}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.announcement,
    primaryColor: '#4f46e5',
    defaultCtaText: 'Coba Fitur Baru Sekarang',
    defaultCtaPath: '/dashboard',
    isPromotional: true,
  },
  {
    key: 'pub_policy_update',
    roleGroup: 'publisher',
    section: 'Shortlink & Statistik',
    category: 'announcement',
    label: 'Perubahan Kebijakan Publisher',
    badge: 'Kebijakan',
    description: 'Informasi resmi pembaruan syarat, aturan lalu lintas, dan kebijakan monetisasi Publisher.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{policyTitle}}', '{{effectiveDate}}', '{{policySummary}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.announcement,
    primaryColor: '#0f172a',
    defaultCtaText: 'Baca Syarat & Ketentuan',
    defaultCtaPath: '/terms',
  },

  // =========================================================================
  // ADVERTISER (30) — A. Registrasi & Keamanan (7)
  // =========================================================================
  {
    key: 'pub_website_monetization_status',
    roleGroup: 'publisher',
    section: 'Website & Monetisasi',
    category: 'announcement',
    label: 'Status Monetisasi Website',
    badge: 'Website',
    description: 'Email otomatis saat Admin mengubah status monetisasi website.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{siteName}}', '{{status}}', '{{reason}}', '{{scannedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.announcement,
    primaryColor: '#4f46e5',
    defaultCtaText: 'Lihat Website Saya',
    defaultCtaPath: '/publisher',
  },
  {
  key: 'adv_welcome',
    roleGroup: 'advertiser',
    section: 'Registrasi & Keamanan',
    category: 'welcome_advertiser',
    label: 'Welcome Email Advertiser',
    badge: 'Welcome',
    description: 'Email sambutan premium saat Advertiser mengaktifkan atau memulai akun iklannya.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{email}}', '{{loginUrl}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.welcome_advertiser,
    primaryColor: '#4f46e5',
    defaultCtaText: 'Buat Kampanye Pertama',
    defaultCtaPath: '/advertiser/dashboard/kampanye',
  },
  {
    key: 'adv_email_verification',
    roleGroup: 'advertiser',
    section: 'Registrasi & Keamanan',
    category: 'security',
    label: 'Verifikasi Email Advertiser',
    badge: 'Aktivasi',
    description: 'Email konfirmasi aktivasi akun Advertiser melalui tautan verifikasi aman.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{email}}', '{{activationUrl}}', '{{expiresHours}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.security,
    primaryColor: '#4338ca',
    defaultCtaText: 'Aktivasi Akun Advertiser',
    defaultCtaPath: '/verify-email',
  },
  {
    key: 'adv_email_verified',
    roleGroup: 'advertiser',
    section: 'Registrasi & Keamanan',
    category: 'welcome_advertiser',
    label: 'Verifikasi Berhasil Advertiser',
    badge: 'Terverifikasi',
    description: 'Konfirmasi sukses setelah email Advertiser terverifikasi.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{email}}', '{{verifiedAt}}', '{{dashboardUrl}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.welcome_advertiser,
    primaryColor: '#059669',
    defaultCtaText: 'Masuk Dashboard Advertiser',
    defaultCtaPath: '/advertiser/dashboard',
  },
  {
    key: 'adv_password_reset',
    roleGroup: 'advertiser',
    section: 'Registrasi & Keamanan',
    category: 'security',
    label: 'Reset Password Advertiser',
    badge: 'Reset Sandi',
    description: 'Notifikasi permintaan pengaturan ulang kata sandi untuk akun Advertiser.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{email}}', '{{resetUrl}}', '{{resetToken}}', '{{requestedAt}}', '{{ipMasked}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.security,
    primaryColor: '#1d4ed8',
    defaultCtaText: 'Atur Ulang Kata Sandi',
    defaultCtaPath: '/reset-password',
  },
  {
    key: 'adv_password_changed',
    roleGroup: 'advertiser',
    section: 'Registrasi & Keamanan',
    category: 'security',
    label: 'Password Diubah Advertiser',
    badge: 'Sandi Baru',
    description: 'Konfirmasi keamanan ketika kata sandi Advertiser diperbarui (bersifat informasi).',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{email}}', '{{changedAt}}', '{{deviceInfo}}', '{{ipMasked}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.security,
    primaryColor: '#0f766e',
    defaultCtaText: 'Hubungi Tim Dukungan',
    defaultCtaPath: '/contact',
  },
  {
    key: 'adv_new_login',
    roleGroup: 'advertiser',
    section: 'Registrasi & Keamanan',
    category: 'security',
    label: 'Notifikasi Login Baru Advertiser',
    badge: 'Login Baru',
    description: 'Peringatan keamanan saat akun Advertiser diakses dari perangkat atau negara baru.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{email}}', '{{deviceInfo}}', '{{browser}}', '{{os}}', '{{country}}', '{{ipMasked}}', '{{loginAt}}', '{{securityUrl}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.security,
    primaryColor: '#dc2626',
    defaultCtaText: 'Periksa Sesi Login Aktif',
    defaultCtaPath: '/advertiser/dashboard/pengaturan-akun',
  },
  {
    key: 'adv_account_updated',
    roleGroup: 'advertiser',
    section: 'Registrasi & Keamanan',
    category: 'security',
    label: 'Perubahan Akun Advertiser',
    badge: 'Info Akun',
    description: 'Pemberitahuan perubahan informasi profil, email, atau pengaturan keamanan Advertiser.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{username}}', '{{email}}', '{{changeType}}', '{{newEmail}}', '{{changedAt}}', '{{deviceInfo}}', '{{ipMasked}}', '{{securityUrl}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.security,
    primaryColor: '#1e40af',
    defaultCtaText: 'Lihat Profil Advertiser',
    defaultCtaPath: '/advertiser/dashboard/pengaturan-akun',
  },

  // =========================================================================
  // ADVERTISER (30) — B. Kampanye Iklan (10)
  // =========================================================================
  {
    key: 'adv_campaign_created',
    roleGroup: 'advertiser',
    section: 'Kampanye Iklan',
    category: 'campaign',
    label: 'Kampanye Berhasil Dibuat',
    badge: 'Dibuat',
    description: 'Konfirmasi otomatis setelah Advertiser membuat kampanye iklan baru.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{campaignId}}', '{{campaignName}}', '{{pricingModel}}', '{{totalBudgetUsd}}', '{{dailyBudgetUsd}}', '{{campaignStatus}}', '{{createdAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.campaign,
    primaryColor: '#2563eb',
    defaultCtaText: 'Kelola Kampanye Iklan',
    defaultCtaPath: '/advertiser/dashboard/kampanye',
  },
  {
    key: 'adv_campaign_pending',
    roleGroup: 'advertiser',
    section: 'Kampanye Iklan',
    category: 'campaign',
    label: 'Kampanye Menunggu Persetujuan',
    badge: 'Pending Review',
    description: 'Pemberitahuan bahwa materi kampanye sedang ditinjau oleh tim moderasi Admin.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{campaignId}}', '{{campaignName}}', '{{pricingModel}}', '{{totalBudgetUsd}}', '{{submittedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.campaign,
    primaryColor: '#d97706',
    defaultCtaText: 'Pantau Status Tinjauan',
    defaultCtaPath: '/advertiser/dashboard/kampanye',
  },
  {
    key: 'adv_campaign_approved',
    roleGroup: 'advertiser',
    section: 'Kampanye Iklan',
    category: 'campaign',
    label: 'Kampanye Disetujui',
    badge: 'Disetujui',
    description: 'Notifikasi resmi bahwa kampanye iklan lolos moderasi dan disetujui Admin.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{campaignId}}', '{{campaignName}}', '{{pricingModel}}', '{{totalBudgetUsd}}', '{{approvedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.campaign,
    primaryColor: '#059669',
    defaultCtaText: 'Lihat Kampanye Aktif',
    defaultCtaPath: '/advertiser/dashboard/kampanye',
  },
  {
    key: 'adv_campaign_rejected',
    roleGroup: 'advertiser',
    section: 'Kampanye Iklan',
    category: 'campaign',
    label: 'Kampanye Ditolak & Alasannya',
    badge: 'Ditolak',
    description: 'Pemberitahuan penolakan kampanye beserta alasan spesifik dari Admin untuk perbaikan.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{campaignId}}', '{{campaignName}}', '{{reason}}', '{{rejectedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.campaign,
    primaryColor: '#dc2626',
    defaultCtaText: 'Perbaiki & Ajukan Ulang',
    defaultCtaPath: '/advertiser/dashboard/kampanye',
  },
  {
    key: 'adv_campaign_started',
    roleGroup: 'advertiser',
    section: 'Kampanye Iklan',
    category: 'campaign',
    label: 'Kampanye Mulai Berjalan',
    badge: 'Mulai Tayang',
    description: 'Dikirim saat kampanye mulai menayangkan impresi ke jaringan trafik Shortlinku.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{campaignId}}', '{{campaignName}}', '{{pricingModel}}', '{{bidRate}}', '{{startedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.campaign,
    primaryColor: '#0284c7',
    defaultCtaText: 'Pantau Trafik Real-Time',
    defaultCtaPath: '/advertiser/dashboard/kampanye',
  },
  {
    key: 'adv_campaign_paused',
    roleGroup: 'advertiser',
    section: 'Kampanye Iklan',
    category: 'campaign',
    label: 'Kampanye Dijeda',
    badge: 'Dijeda',
    description: 'Konfirmasi saat kampanye dijeda oleh Advertiser atau dijeda sementara oleh sistem.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{campaignId}}', '{{campaignName}}', '{{pauseReason}}', '{{spentBudgetUsd}}', '{{pausedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.campaign,
    primaryColor: '#b45309',
    defaultCtaText: 'Kelola Status Kampanye',
    defaultCtaPath: '/advertiser/dashboard/kampanye',
  },
  {
    key: 'adv_campaign_resumed',
    roleGroup: 'advertiser',
    section: 'Kampanye Iklan',
    category: 'campaign',
    label: 'Kampanye Diaktifkan Kembali',
    badge: 'Aktif Lagi',
    description: 'Notifikasi saat kampanye yang sebelumnya dijeda kembali diaktifkan.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{campaignId}}', '{{campaignName}}', '{{remainingBudgetUsd}}', '{{resumedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.campaign,
    primaryColor: '#059669',
    defaultCtaText: 'Buka Dashboard Kampanye',
    defaultCtaPath: '/advertiser/dashboard/kampanye',
  },
  {
    key: 'adv_campaign_completed',
    roleGroup: 'advertiser',
    section: 'Kampanye Iklan',
    category: 'campaign',
    label: 'Kampanye Selesai',
    badge: 'Selesai',
    description: 'Dikirim otomatis saat total anggaran kampanye telah terpenuhi dan kampanye selesai.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{campaignId}}', '{{campaignName}}', '{{impressions}}', '{{validClicks}}', '{{ctr}}', '{{spentBudgetUsd}}', '{{completedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.campaign,
    primaryColor: '#4f46e5',
    defaultCtaText: 'Lihat Ringkasan Hasil',
    defaultCtaPath: '/advertiser/dashboard/kampanye',
  },
  {
    key: 'adv_campaign_stopped',
    roleGroup: 'advertiser',
    section: 'Kampanye Iklan',
    category: 'campaign',
    label: 'Kampanye Dihentikan',
    badge: 'Dihentikan',
    description: 'Pemberitahuan ketika kampanye dihentikan permanen atau dihapus oleh Advertiser/Admin.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{campaignId}}', '{{campaignName}}', '{{reason}}', '{{spentBudgetUsd}}', '{{stoppedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.campaign,
    primaryColor: '#991b1b',
    defaultCtaText: 'Lihat Daftar Kampanye',
    defaultCtaPath: '/advertiser/dashboard/kampanye',
  },
  {
    key: 'adv_campaign_status_changed',
    roleGroup: 'advertiser',
    section: 'Kampanye Iklan',
    category: 'campaign',
    label: 'Perubahan Status Kampanye',
    badge: 'Status Update',
    description: 'Notifikasi umum untuk setiap perubahan status atau pembaruan moderasi kampanye.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{campaignId}}', '{{campaignName}}', '{{previousStatus}}', '{{newStatus}}', '{{reason}}', '{{updatedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.campaign,
    primaryColor: '#1d4ed8',
    defaultCtaText: 'Tinjau Detail Kampanye',
    defaultCtaPath: '/advertiser/dashboard/kampanye',
  },

  // =========================================================================
  // ADVERTISER (30) — C. Pembayaran & Saldo (7)
  // =========================================================================
  {
    key: 'adv_balance_added',
    roleGroup: 'advertiser',
    section: 'Pembayaran & Saldo',
    category: 'balance_earnings',
    label: 'Saldo Berhasil Ditambahkan',
    badge: 'Saldo +',
    description: 'Notifikasi saat saldo iklan Advertiser bertambah dari top-up atau penyesuaian saldo.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{amountUsd}}', '{{amountIdr}}', '{{newBalanceUsd}}', '{{sourceDetail}}', '{{creditedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.balance_earnings,
    primaryColor: '#059669',
    defaultCtaText: 'Cek Saldo Iklan',
    defaultCtaPath: '/advertiser/dashboard/saldo-invoice',
  },
  {
    key: 'advertiser_payment_proof',
    roleGroup: 'advertiser',
    section: 'Pembayaran & Saldo',
    category: 'payment',
    label: 'Pembayaran Berhasil (Lunas)',
    badge: 'Lunas',
    description: 'Bukti resmi pelunasan invoice top-up Advertiser via Midtrans, Xendit, PayPal, atau Bank.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{email}}', '{{invoiceId}}', '{{amountIdr}}', '{{amountUsd}}', '{{method}}', '{{channel}}', '{{referenceCode}}', '{{newBalanceUsd}}', '{{paidAt}}', '{{billingUrl}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.payment,
    primaryColor: '#059669',
    defaultCtaText: 'Lihat Bukti Pembayaran',
    defaultCtaPath: '/advertiser/dashboard/saldo-invoice',
    isLegacyKey: true,
  },
  {
    key: 'adv_payment_failed',
    roleGroup: 'advertiser',
    section: 'Pembayaran & Saldo',
    category: 'payment',
    label: 'Pembayaran Gagal',
    badge: 'Gagal Bayar',
    description: 'Notifikasi otomatis jika transaksi top-up gagal, kedaluwarsa, atau ditolak.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{invoiceId}}', '{{amountIdr}}', '{{amountUsd}}', '{{method}}', '{{channel}}', '{{reason}}', '{{failedAt}}', '{{billingUrl}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.payment,
    primaryColor: '#dc2626',
    defaultCtaText: 'Ulangi Pembayaran',
    defaultCtaPath: '/advertiser/dashboard/saldo-invoice',
  },
  {
    key: 'adv_low_balance',
    roleGroup: 'advertiser',
    section: 'Pembayaran & Saldo',
    category: 'balance_earnings',
    label: 'Saldo Hampir Habis',
    badge: 'Saldo Rendah',
    description: 'Peringatan otomatis saat saldo iklan turun di bawah ambang batas yang ditentukan.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{currentBalanceUsd}}', '{{thresholdUsd}}', '{{billingUrl}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.balance_earnings,
    primaryColor: '#d97706',
    defaultCtaText: 'Top Up Saldo Sekarang',
    defaultCtaPath: '/advertiser/dashboard/saldo-invoice',
  },
  {
    key: 'adv_insufficient_balance',
    roleGroup: 'advertiser',
    section: 'Pembayaran & Saldo',
    category: 'payment',
    label: 'Saldo Tidak Mencukupi',
    badge: 'Saldo Habis',
    description: 'Dikirim otomatis saat saldo iklan tidak mencukupi dan kampanye aktif dijeda.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{campaignId}}', '{{campaignName}}', '{{currentBalanceUsd}}', '{{requiredAmountUsd}}', '{{billingUrl}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.payment,
    primaryColor: '#dc2626',
    defaultCtaText: 'Isi Saldo Agar Kampanye Jalan',
    defaultCtaPath: '/advertiser/dashboard/saldo-invoice',
  },
  {
    key: 'advertiser_invoice',
    roleGroup: 'advertiser',
    section: 'Pembayaran & Saldo',
    category: 'payment',
    label: 'Pemberitahuan Transaksi & Invoice',
    badge: 'Invoice',
    description: 'Tagihan invoice otomatis saat Advertiser membuat pesanan top-up saldo iklan.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{email}}', '{{invoiceId}}', '{{amountIdr}}', '{{amountUsd}}', '{{method}}', '{{channel}}', '{{paymentCode}}', '{{createdAt}}', '{{billingUrl}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.payment,
    primaryColor: '#1d4ed8',
    defaultCtaText: 'Selesaikan Pembayaran',
    defaultCtaPath: '/advertiser/dashboard/saldo-invoice',
    isLegacyKey: true,
  },
  {
    key: 'adv_promo_credit_confirmed',
    roleGroup: 'advertiser',
    section: 'Pembayaran & Saldo',
    category: 'payment',
    label: 'Konfirmasi Pembelian Kredit Iklan',
    badge: 'Kredit Iklan',
    description: 'Konfirmasi pembelian kredit iklan atau penambahan saldo promo kredit Advertiser.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{transactionId}}', '{{creditAmountUsd}}', '{{newPromoBalanceUsd}}', '{{note}}', '{{confirmedAt}}', '{{billingUrl}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.payment,
    primaryColor: '#4f46e5',
    defaultCtaText: 'Gunakan Kredit Iklan',
    defaultCtaPath: '/advertiser/dashboard/kampanye',
  },

  // =========================================================================
  // ADVERTISER (30) — D. Statistik & Laporan (6)
  // =========================================================================
  {
    key: 'adv_campaign_performance_report',
    roleGroup: 'advertiser',
    section: 'Statistik & Laporan',
    category: 'campaign',
    label: 'Laporan Performa Kampanye',
    badge: 'Performa',
    description: 'Laporan komprehensif impresi, klik, CTR, konversi, dan biaya kampanye Advertiser.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{campaignName}}', '{{periodLabel}}', '{{impressions}}', '{{validClicks}}', '{{ctr}}', '{{conversions}}', '{{spentBudgetUsd}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.campaign,
    primaryColor: '#2563eb',
    defaultCtaText: 'Lihat Analitik Kampanye',
    defaultCtaPath: '/advertiser/dashboard/kampanye',
  },
  {
    key: 'adv_ad_clicks_report',
    roleGroup: 'advertiser',
    section: 'Statistik & Laporan',
    category: 'campaign',
    label: 'Laporan Klik Iklan',
    badge: 'Laporan Klik',
    description: 'Statistik klik valid vs invalid, rata-rata CPC, dan negara asal klik iklan.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{periodLabel}}', '{{validClicks}}', '{{invalidClicks}}', '{{avgCpcUsd}}', '{{topCountry}}', '{{totalSpendUsd}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.campaign,
    primaryColor: '#0284c7',
    defaultCtaText: 'Detail Klik Iklan',
    defaultCtaPath: '/advertiser/dashboard',
  },
  {
    key: 'adv_ad_impressions_report',
    roleGroup: 'advertiser',
    section: 'Statistik & Laporan',
    category: 'campaign',
    label: 'Laporan Tayangan Iklan',
    badge: 'Impresi',
    description: 'Statistik total tayangan (impresi), CPM rata-rata, dan jangkauan jaringan.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{periodLabel}}', '{{impressions}}', '{{validImpressions}}', '{{avgCpmUsd}}', '{{topPlacement}}', '{{totalSpendUsd}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.campaign,
    primaryColor: '#4f46e5',
    defaultCtaText: 'Pantau Tayangan Iklan',
    defaultCtaPath: '/advertiser/dashboard',
  },
  {
    key: 'adv_spend_summary',
    roleGroup: 'advertiser',
    section: 'Statistik & Laporan',
    category: 'balance_earnings',
    label: 'Ringkasan Pengeluaran Iklan',
    badge: 'Pengeluaran',
    description: 'Rekap total belanja iklan, sisa saldo tunai & kredit promo Advertiser.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{periodLabel}}', '{{totalSpendUsd}}', '{{activeCampaignsCount}}', '{{remainingBalanceUsd}}', '{{promoCreditUsd}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.balance_earnings,
    primaryColor: '#0f172a',
    defaultCtaText: 'Buka Riwayat Pengeluaran',
    defaultCtaPath: '/advertiser/dashboard/saldo-invoice',
  },
  {
    key: 'adv_promo_announcement',
    roleGroup: 'advertiser',
    section: 'Statistik & Laporan',
    category: 'announcement',
    label: 'Pengumuman Promo Advertiser',
    badge: 'Promo',
    description: 'Penawaran bonus top-up, diskon CPM/CPC, atau program cashback resmi untuk Advertiser.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{promoTitle}}', '{{promoCode}}', '{{promoSummary}}', '{{validUntil}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.announcement,
    primaryColor: '#7c3aed',
    defaultCtaText: 'Klaim Promo Advertiser',
    defaultCtaPath: '/advertiser/dashboard/saldo-invoice',
    isPromotional: true,
  },
  {
    key: 'adv_new_features',
    roleGroup: 'advertiser',
    section: 'Statistik & Laporan',
    category: 'announcement',
    label: 'Informasi Fitur Advertiser Terbaru',
    badge: 'Fitur Baru',
    description: 'Pemberitahuan rilis fitur targeting, format iklan, atau analitik baru bagi Advertiser.',
    placeholders: [...COMMON_VARS, '{{fullName}}', '{{announcementTitle}}', '{{announcementBody}}', '{{highlightPoints}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.announcement,
    primaryColor: '#2563eb',
    defaultCtaText: 'Eksplorasi Fitur Baru',
    defaultCtaPath: '/advertiser/dashboard',
    isPromotional: true,
  },

  // =========================================================================
  // ADMIN NOTIFICATIONS (12)
  // =========================================================================
  {
    key: 'admin_new_publisher',
    roleGroup: 'admin',
    section: 'Moderasi & Operasional Admin',
    category: 'welcome_publisher',
    label: 'Publisher Baru Mendaftar',
    badge: 'Admin: Publisher',
    description: 'Notifikasi Admin ketika akun Publisher baru mendaftar ke platform.',
    placeholders: [...COMMON_VARS, '{{targetName}}', '{{targetUsername}}', '{{targetEmail}}', '{{targetUid}}', '{{country}}', '{{accountStatus}}', '{{registeredAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.welcome_publisher,
    primaryColor: '#1e3a8a',
    defaultCtaText: 'Tinjau Akun Publisher',
    defaultCtaPath: '/admin/dashboard',
  },
  {
    key: 'admin_new_advertiser',
    roleGroup: 'admin',
    section: 'Moderasi & Operasional Admin',
    category: 'welcome_advertiser',
    label: 'Advertiser Baru Mendaftar',
    badge: 'Admin: Advertiser',
    description: 'Notifikasi Admin ketika akun Advertiser baru mendaftar.',
    placeholders: [...COMMON_VARS, '{{targetName}}', '{{targetUsername}}', '{{targetEmail}}', '{{targetUid}}', '{{country}}', '{{accountStatus}}', '{{registeredAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.welcome_advertiser,
    primaryColor: '#4338ca',
    defaultCtaText: 'Tinjau Akun Advertiser',
    defaultCtaPath: '/admin/dashboard',
  },
  {
    key: 'admin_new_withdraw_request',
    roleGroup: 'admin',
    section: 'Moderasi & Operasional Admin',
    category: 'withdraw',
    label: 'Permintaan Withdraw Baru',
    badge: 'Admin: WD Baru',
    description: 'Peringatan Admin saat ada permintaan penarikan saldo baru dari Publisher.',
    placeholders: [...COMMON_VARS, '{{publisherName}}', '{{publisherEmail}}', '{{withdrawalId}}', '{{amountUsd}}', '{{amountIdr}}', '{{method}}', '{{accountName}}', '{{accountNumber}}', '{{requestedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.withdraw,
    primaryColor: '#1d4ed8',
    defaultCtaText: 'Buka Antrean Withdraw',
    defaultCtaPath: '/admin/dashboard',
  },
  {
    key: 'admin_withdraw_approval_needed',
    roleGroup: 'admin',
    section: 'Moderasi & Operasional Admin',
    category: 'withdraw',
    label: 'Withdraw Butuh Persetujuan',
    badge: 'Admin: Approval',
    description: 'Peringatan prioritas Admin untuk permintaan penarikan bernilai besar atau butuh verifikasi.',
    placeholders: [...COMMON_VARS, '{{publisherName}}', '{{publisherEmail}}', '{{withdrawalId}}', '{{amountUsd}}', '{{amountIdr}}', '{{kycStatus}}', '{{priorityReason}}', '{{requestedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.withdraw,
    primaryColor: '#b45309',
    defaultCtaText: 'Proses Persetujuan Withdraw',
    defaultCtaPath: '/admin/dashboard',
  },
  {
    key: 'admin_new_advertiser_payment',
    roleGroup: 'admin',
    section: 'Moderasi & Operasional Admin',
    category: 'payment',
    label: 'Pembayaran Advertiser Baru',
    badge: 'Admin: Payment',
    description: 'Notifikasi Admin saat Advertiser mengirim bukti transfer atau pembayaran gateway masuk.',
    placeholders: [...COMMON_VARS, '{{advertiserName}}', '{{advertiserEmail}}', '{{invoiceId}}', '{{amountIdr}}', '{{amountUsd}}', '{{method}}', '{{channel}}', '{{referenceCode}}', '{{paymentStatus}}', '{{paidAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.payment,
    primaryColor: '#059669',
    defaultCtaText: 'Verifikasi Pembayaran',
    defaultCtaPath: '/admin/dashboard',
  },
  {
    key: 'admin_campaign_pending',
    roleGroup: 'admin',
    section: 'Moderasi & Operasional Admin',
    category: 'campaign',
    label: 'Kampanye Baru Butuh Review',
    badge: 'Admin: Campaign',
    description: 'Notifikasi Admin saat kampanye iklan baru menunggu persetujuan penayangan.',
    placeholders: [...COMMON_VARS, '{{advertiserName}}', '{{advertiserEmail}}', '{{campaignId}}', '{{campaignName}}', '{{pricingModel}}', '{{totalBudgetUsd}}', '{{destinationUrl}}', '{{submittedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.campaign,
    primaryColor: '#4f46e5',
    defaultCtaText: 'Review Kampanye Iklan',
    defaultCtaPath: '/admin/dashboard',
  },
  {
    key: 'admin_campaign_reported',
    roleGroup: 'admin',
    section: 'Moderasi & Operasional Admin',
    category: 'security',
    label: 'Kampanye Dilaporkan',
    badge: 'Admin: Ad Report',
    description: 'Peringatan Admin ketika pengguna atau pengunjung melaporkan iklan/kampanye tertentu.',
    placeholders: [...COMMON_VARS, '{{reportId}}', '{{campaignId}}', '{{campaignName}}', '{{reportCategory}}', '{{reportReason}}', '{{reporterInfo}}', '{{reportedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.security,
    primaryColor: '#dc2626',
    defaultCtaText: 'Tinjau Laporan Iklan',
    defaultCtaPath: '/admin/dashboard',
  },
  {
    key: 'admin_user_report',
    roleGroup: 'admin',
    section: 'Moderasi & Operasional Admin',
    category: 'announcement',
    label: 'Pengguna Mengirim Laporan',
    badge: 'Admin: Support',
    description: 'Notifikasi Admin saat pengguna mengirim laporan, pengaduan, atau tiket bantuan baru.',
    placeholders: [...COMMON_VARS, '{{ticketId}}', '{{senderName}}', '{{senderEmail}}', '{{subject}}', '{{category}}', '{{messageSummary}}', '{{submittedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.announcement,
    primaryColor: '#0284c7',
    defaultCtaText: 'Balas Laporan Pengguna',
    defaultCtaPath: '/admin/dashboard',
  },
  {
    key: 'admin_suspicious_account',
    roleGroup: 'admin',
    section: 'Moderasi & Operasional Admin',
    category: 'security',
    label: 'Aktivitas Akun Mencurigakan',
    badge: 'Admin: Fraud',
    description: 'Peringatan Anti-Fraud Admin saat terdeteksi bot click, penyalahgunaan API, atau pelanggaran.',
    placeholders: [...COMMON_VARS, '{{targetName}}', '{{targetUsername}}', '{{targetUid}}', '{{reason}}', '{{severity}}', '{{ipMasked}}', '{{detectedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.security,
    primaryColor: '#991b1b',
    defaultCtaText: 'Periksa Pusat Anti-Fraud',
    defaultCtaPath: '/admin/dashboard',
  },
  {
    key: 'admin_email_delivery_failed',
    roleGroup: 'admin',
    section: 'Moderasi & Operasional Admin',
    category: 'security',
    label: 'Kegagalan Pengiriman Email',
    badge: 'Admin: SMTP Fail',
    description: 'Peringatan Admin jika pengiriman email SMTP gagal setelah seluruh percobaan ulang.',
    placeholders: [...COMMON_VARS, '{{failedTemplateKey}}', '{{failedRecipient}}', '{{errorDetail}}', '{{smtpHost}}', '{{failedAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.security,
    primaryColor: '#b91c1c',
    defaultCtaText: 'Periksa Pengaturan SMTP',
    defaultCtaPath: '/admin/dashboard',
  },
  {
    key: 'admin_system_error',
    roleGroup: 'admin',
    section: 'Moderasi & Operasional Admin',
    category: 'security',
    label: 'Kesalahan Sistem',
    badge: 'Admin: System Error',
    description: 'Alert teknis bagi Admin ketika terjadi galat kritis pada database, webhook, atau server.',
    placeholders: [...COMMON_VARS, '{{errorModule}}', '{{errorCode}}', '{{errorMessage}}', '{{occurredAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.security,
    primaryColor: '#7f1d1d',
    defaultCtaText: 'Buka System Diagnostics',
    defaultCtaPath: '/admin/dashboard',
  },
  {
    key: 'admin_important_activity',
    roleGroup: 'admin',
    section: 'Moderasi & Operasional Admin',
    category: 'announcement',
    label: 'Aktivitas Penting Website',
    badge: 'Admin: Activity',
    description: 'Ringkasan aktivitas kritis website (perubahan pengaturan, backup, atau lonjakan trafik).',
    placeholders: [...COMMON_VARS, '{{activityTitle}}', '{{actorInfo}}', '{{activityDetail}}', '{{occurredAt}}', '{{ctaText}}', '{{ctaUrl}}'],
    bannerFile: EMAIL_BANNER_FILES.announcement,
    primaryColor: '#0f172a',
    defaultCtaText: 'Buka Admin Panel',
    defaultCtaPath: '/admin/dashboard',
  },
];

export const EMAIL_TEMPLATE_KEYS: EmailTemplateType[] = EMAIL_TEMPLATE_META_LIST.map((m) => m.key);

export const EMAIL_TEMPLATE_META_MAP: Record<EmailTemplateType, EmailTemplateMeta> =
  EMAIL_TEMPLATE_META_LIST.reduce((acc, item) => {
    acc[item.key] = item;
    return acc;
  }, {} as Record<EmailTemplateType, EmailTemplateMeta>);

export const LEGACY_UPGRADED_TEMPLATE_KEYS: EmailTemplateType[] = EMAIL_TEMPLATE_META_LIST
  .filter((m) => m.isLegacyKey)
  .map((m) => m.key);

export function buildSampleTemplateVariables(
  origin = 'https://shortlinku.app',
  siteName = 'SHORTLINKU',
  contactEmail = 'support@shortlinku.app'
): Record<string, string> {
  const base = origin.replace(/\/+$/, '');
  const nowStr = new Date().toLocaleString('id-ID');
  return {
    siteName,
    logoUrl: `${base}/email-assets/${EMAIL_WELCOME_LOGO_FILE}`,
    bannerUrl: `${base}/email-assets/${EMAIL_BANNER_FILES.welcome_publisher}`,
    primaryColor: '#2563eb',
    contactEmail,
    year: String(new Date().getFullYear()),
    helpUrl: `${base}/pusat-bantuan`,
    privacyUrl: `${base}/privacy`,
    termsUrl: `${base}/terms`,
    preferencesUrl: `${base}/dashboard/pengaturan-akun`,
    unsubscribeUrl: `${base}/api/email/unsubscribe?preview=1`,
    fullName: 'Nadia Febriana',
    username: 'nadia_pub',
    email: 'pengguna@shortlinku.app',
    role: 'PUBLISHER',
    loginUrl: `${base}/login`,
    dashboardUrl: `${base}/dashboard`,
    activationUrl: `${base}/verify-email?token=demo-token`,
    resetToken: 'contoh-token-reset-unik-aman',
    resetUrl: `${base}/reset-password?token=contoh-token-reset-unik-aman`,
    securityUrl: `${base}/dashboard/pengaturan-akun`,
    supportUrl: `${base}/contact`,
    billingUrl: `${base}/advertiser/dashboard/saldo-invoice`,
    expiresHours: '24',
    verifiedAt: nowStr,
    requestedAt: nowStr,
    changedAt: nowStr,
    detectedAt: nowStr,
    loginAt: nowStr,
    submittedAt: nowStr,
    processedAt: nowStr,
    paidAt: nowStr,
    rejectedAt: nowStr,
    refundedAt: nowStr,
    createdAt: nowStr,
    approvedAt: nowStr,
    startedAt: nowStr,
    pausedAt: nowStr,
    resumedAt: nowStr,
    completedAt: nowStr,
    stoppedAt: nowStr,
    updatedAt: nowStr,
    creditedAt: nowStr,
    confirmedAt: nowStr,
    registeredAt: nowStr,
    reportedAt: nowStr,
    failedAt: nowStr,
    occurredAt: nowStr,
    deviceInfo: 'Desktop · Windows 11',
    deviceName: 'Desktop · Chrome 131',
    browser: 'Chrome 131',
    os: 'Windows 11',
    country: 'Indonesia (ID)',
    ipMasked: '103.24.112.xxx',
    changeType: 'Kata Sandi & Email',
    newEmail: 'baru@shortlinku.app',
    accountStatus: 'SUSPENDED (7 Hari)',
    suspendDays: '7',
    suspendedUntil: new Date(Date.now() + 7 * 86400000).toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    }),
    reason: 'Contoh alasan untuk pratinjau sistem notifikasi otomatis Shortlinku.',
    amountUsd: '$45.00',
    amountIdr: 'Rp 720.000',
    newBalanceUsd: '$145.00',
    availableBalanceUsd: '$85.00',
    currentBalanceUsd: '$4.50',
    thresholdUsd: '$10.00',
    requiredAmountUsd: '$15.00',
    remainingBalanceUsd: '$112.40',
    remainingBudgetUsd: '$64.20',
    promoCreditUsd: '$25.00',
    creditAmountUsd: '$25.00',
    newPromoBalanceUsd: '$25.00',
    refundAmountUsd: '$20.00',
    refundAmountIdr: 'Rp 320.000',
    earningsUsd: '$18.40',
    earningsIdr: 'Rp 294.400',
    estimatedEarningsUsd: '$36.80',
    totalPaidUsd: '$420.00',
    spentBudgetUsd: '$120.00',
    totalSpendUsd: '$185.50',
    totalBudgetUsd: '$200.00',
    dailyBudgetUsd: '$25.00',
    avgCpm: '$4.20',
    avgCpmUsd: '$4.20',
    avgCpcUsd: '$0.04',
    bidRate: '$2.50 / 1000 Impresi',
    sourceDetail: 'Pendapatan klik valid shortlink & ad unit',
    periodLabel: 'Periode Minggu Ini',
    validClicks: '4.380',
    totalClicks: '4.612',
    invalidClicks: '232',
    impressions: '88.400',
    validImpressions: '85.120',
    ctr: '4.95%',
    conversions: '142',
    activeLinksCount: '28',
    activeCampaignsCount: '4',
    topLinkSlug: 'promo-ramadan',
    topCountry: 'Indonesia (ID)',
    topPlacement: 'Banner Responsive 728x90',
    withdrawalId: 'WD-2026-0891',
    method: 'Bank Transfer BCA',
    accountName: 'Nadia Febriana',
    accountNumber: '1234567890',
    receiptUrl: `${base}/dashboard/withdraw`,
    adminNote: 'Pembayaran telah diverifikasi tim keuangan Shortlinku.',
    shortUrl: `${base}/promo-2026`,
    originalUrl: 'https://example.com/artikel-panduan-terbaru',
    slug: 'promo-2026',
    redirectMode: 'Monetized Gate',
    milestoneLabel: '10.000 Klik Valid',
    announcementTitle: 'Optimasi Smart Monetization & Statistik Real-Time',
    announcementBody: 'Sekarang tersedia laporan analitik geo-CPM dan manajemen link massal dengan konversi lebih cepat.',
    highlightPoints: 'Peningkatan tarif CPM Tier-1 · Pencairan lebih cepat · Dashboard anti-fraud terbaru',
    policyTitle: 'Pembaruan Kebijakan Trafik & Kualitas Klik 2026',
    effectiveDate: '1 Desember 2026',
    policySummary: 'Dilarang menggunakan auto-surf, traffic bot, atau incentivized click pada seluruh tautan monetisasi.',
    campaignId: 'CMP-2026-114',
    campaignName: 'Kampanye Promo Produk Digital',
    pricingModel: 'CPM',
    campaignStatus: 'Menunggu Persetujuan',
    previousStatus: 'PENDING_REVIEW',
    newStatus: 'ACTIVE',
    pauseReason: 'Anggaran harian tercapai / dijeda sementara oleh Advertiser.',
    invoiceId: 'INV-ADV-2026-441',
    transactionId: 'CRD-2026-009',
    channel: 'BCA Virtual Account',
    paymentCode: '8008123498765432',
    referenceCode: 'REF-MID-998811',
    note: 'Bonus kredit iklan resmi dari Admin Shortlinku',
    promoTitle: 'Bonus Saldo Iklan 15% Akhir Bulan',
    promoCode: 'ADS15BONUS',
    promoSummary: 'Dapatkan tambahan kredit iklan 15% untuk top-up minimal Rp 500.000.',
    validUntil: '31 Desember 2026',
    targetName: 'Budi Santoso',
    targetUsername: 'budi_partner',
    targetEmail: 'budi@example.com',
    targetUid: 'usr_9821abc',
    publisherName: 'Nadia Febriana',
    publisherEmail: 'nadia@example.com',
    advertiserName: 'PT Media Digital Nusantara',
    advertiserEmail: 'ads@medianusantara.co.id',
    kycStatus: 'Terverifikasi (KTP + Liveness)',
    priorityReason: 'Nominal penarikan di atas ambang batas verifikasi manual.',
    paymentStatus: 'AWAITING_VERIFICATION',
    destinationUrl: 'https://produk-digital.example.com',
    reportId: 'RPT-2026-031',
    reportCategory: 'Konten Menyesatkan',
    reportReason: 'Pengunjung melaporkan halaman landing tidak sesuai deskripsi iklan.',
    reporterInfo: 'Pengunjung (IP 114.79.xxx)',
    ticketId: 'TKT-2026-508',
    senderName: 'Rina Kusuma',
    senderEmail: 'rina@example.com',
    subject: 'Bantuan verifikasi domain website',
    category: 'Teknis & Verifikasi',
    messageSummary: 'Mohon bantuan pengecekan meta tag domain blog saya yang belum terverifikasi.',
    severity: 'HIGH',
    failedTemplateKey: 'publisher_payout_proof',
    failedRecipient: 'tujuan@invalid-domain.test',
    errorDetail: 'SMTP Connection Timeout (ETIMEDOUT)',
    smtpHost: 'smtp.gmail.com:587',
    errorModule: 'Payment Webhook Processor',
    errorCode: 'ERR_DB_TX_CONFLICT',
    errorMessage: 'Terjadi keterlambatan respons saat sinkronisasi status transaksi.',
    activityTitle: 'Pengaturan Sistem Email Templates Diperbarui',
    actorInfo: 'Super Admin',
    activityDetail: 'Seluruh 65 template email SMTP berhasil disinkronkan ke Neon PostgreSQL.',
  };
}

export function isPasswordResetTemplateKey(key: string): boolean {
  return key === 'password_reset' || key === 'adv_password_reset';
}

export function isPasswordChangedTemplateKey(key: string): boolean {
  return key === 'pub_password_changed' || key === 'adv_password_changed';
}

export function isLoginRedirectUrl(rawUrl: string | undefined): boolean {
  const s = String(rawUrl || '').trim();
  if (!s) return false;
  if (/^\/(login|admin\/login|admin\/log-in)(\?|#|\/|$)/i.test(s)) return true;
  try {
    const parsed = new URL(s.replace(/\{\{\s*[a-zA-Z0-9_]+\s*\}\}/g, 'placeholder'));
    const path = parsed.pathname.replace(/\/+$/, '').toLowerCase();
    return path === '/login' || path === '/admin/login' || path === '/admin/log-in';
  } catch {
    return /\/(login|admin\/login|admin\/log-in)(\?|#|\/|$)/i.test(s);
  }
}

export function getDefaultPasswordResetCtaUrl(baseUrl = 'https://shortlinku.app'): string {
  const cleanBase = String(baseUrl || 'https://shortlinku.app').trim().replace(/\/+$/, '');
  return `${cleanBase}/reset-password?token={{resetToken}}`;
}

export function extractResetTokenFromUrl(rawUrl: string | undefined): string {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    const parsed = new URL(s, 'https://shortlinku.app');
    return String(parsed.searchParams.get('token') || '').trim();
  } catch {
    const m = s.match(/[?&]token=([^&#]+)/i);
    return m ? decodeURIComponent(m[1]) : '';
  }
}

export function ensurePasswordResetCtaTemplate(
  rawUrl: string | undefined,
  baseUrl = 'https://shortlinku.app'
): string {
  const defaultTemplate = getDefaultPasswordResetCtaUrl(baseUrl);
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || isLoginRedirectUrl(trimmed)) {
    return defaultTemplate;
  }
  if (/^(data:|javascript:|vbscript:)/i.test(trimmed)) {
    return defaultTemplate;
  }
  if (trimmed === '{{resetUrl}}' || trimmed === '{{ctaUrl}}') {
    return defaultTemplate;
  }
  const cleanBase = String(baseUrl || 'https://shortlinku.app').trim().replace(/\/+$/, '');
  let candidate = trimmed;
  if (/^\//.test(candidate) && !candidate.startsWith('//')) {
    candidate = `${cleanBase}${candidate}`;
  }
  if (!/^https?:\/\//i.test(candidate) && !candidate.includes('{{resetUrl}}')) {
    return defaultTemplate;
  }
  if (candidate.includes('{{resetUrl}}') || candidate.includes('{{resetToken}}')) {
    return candidate;
  }
  // If Admin entered a static URL without a token placeholder, append ?token={{resetToken}}
  if (!/[?&]token=/i.test(candidate)) {
    return candidate.includes('?') ? `${candidate}&token={{resetToken}}` : `${candidate}?token={{resetToken}}`;
  }
  // Normalize static token value to {{resetToken}} if it's a static literal (preserving base path)
  return candidate.replace(/([?&]token=)([^&#]*)/i, '$1{{resetToken}}');
}

export function resolvePasswordResetCtaWithToken(
  configuredCtaUrl: string | undefined,
  baseUrl: string,
  tokenValue?: string,
  fallbackResetUrl?: string
): string {
  const cleanBase = String(baseUrl || 'https://shortlinku.app').trim().replace(/\/+$/, '');
  const rawToken = String(tokenValue || extractResetTokenFromUrl(fallbackResetUrl) || '').trim();
  const templateUrl = ensurePasswordResetCtaTemplate(configuredCtaUrl, cleanBase);
  const effectiveResetUrl =
    fallbackResetUrl && !isLoginRedirectUrl(fallbackResetUrl)
      ? fallbackResetUrl
      : rawToken
      ? `${cleanBase}/reset-password?token=${encodeURIComponent(rawToken)}`
      : `${cleanBase}/reset-password?token={{resetToken}}`;

  if (!rawToken) {
    return templateUrl.includes('{{resetUrl}}')
      ? templateUrl.replace(/\{\{\s*resetUrl\s*\}\}/g, effectiveResetUrl)
      : templateUrl;
  }

  let resolved = templateUrl
    .replace(/\{\{\s*resetUrl\s*\}\}/g, effectiveResetUrl)
    .replace(/\{\{\s*resetToken\s*\}\}/g, encodeURIComponent(rawToken));

  try {
    const parsed = new URL(resolved);
    if (!parsed.searchParams.get('token')) {
      parsed.searchParams.set('token', rawToken);
    }
    return parsed.toString();
  } catch {
    return effectiveResetUrl;
  }
}

const DEFAULT_CATALOG_ASSET_FILENAMES = new Set<string>([
  EMAIL_LOGO_FILE.toLowerCase(),
  EMAIL_WELCOME_LOGO_FILE.toLowerCase(),
  'banner-welcome-publisher.png',
  'banner-welcome-publisher.jpg',
  'banner-welcome-advertiser.jpg',
  'banner-payment.jpg',
  'banner-balance-earnings.jpg',
  'banner-withdraw.jpg',
  'banner-campaign.jpg',
  'banner-security.jpg',
  'banner-announcement.jpg',
]);

export function isDefaultCatalogEmailAssetUrl(rawUrl: string | undefined): boolean {
  const s = String(rawUrl || '').trim();
  if (!s) return true;
  if (s.includes('{{')) return true;
  const clean = s.split('?')[0].split('#')[0].toLowerCase();
  const match = clean.match(/\/email-assets\/([^/]+)$/);
  if (!match) return false;
  return DEFAULT_CATALOG_ASSET_FILENAMES.has(match[1]);
}
