import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  ChevronRight,
  CreditCard,
  Globe,
  Lock,
  Mail,
  Megaphone,
  MessageSquareQuote,
  Palette,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { DEFAULT_PLATFORM_SETTINGS } from '../../../lib/defaults';
import {
  AdCampaign,
  AdminPaymentGatewaysConfig,
  AdminSmtpIntegrationConfig,
  AdvertiserTopup,
  AuditLog,
  BankTransferAccount,
  EmailBrandingConfig,
  IdentityVerification,
  PlatformSettings,
  PublicTestimonial,
  SmtpStatusSummary,
  UserProfile,
} from '../../../types';
import { Cat01SeoRedirectsSection } from './Cat01SeoRedirectsSection';
import { Cat02AuthSecuritySection } from './Cat02AuthSecuritySection';
import { Cat03EmailSmtpSection } from './Cat03EmailSmtpSection';
import { Cat04PaymentGatewaySection } from './Cat04PaymentGatewaySection';
import { Cat05BankTopupSection } from './Cat05BankTopupSection';
import { Cat06AdvertisingSection } from './Cat06AdvertisingSection';
import { Cat07HomepageTestimonialsSection } from './Cat07HomepageTestimonialsSection';
import { Cat08ModerationControlSection } from './Cat08ModerationControlSection';
import { Cat09VisualBrandingSection } from './Cat09VisualBrandingSection';
import { Cat10GeneralSystemSection } from './Cat10GeneralSystemSection';
import { Cat11KycManagementSection } from './Cat11KycManagementSection';
import {
  IntegrationsEncryptionStatus,
  SettingsCategoryId,
  SettingsCategoryMeta,
  SettingsStatusLevel,
  isMaskedOrPlaceholderSecret,
} from './settingsTypes';

export interface AdminSettingsCenterProps {
  formSettings: PlatformSettings;
  setFormSettings: React.Dispatch<React.SetStateAction<PlatformSettings>>;
  persistSettings: (
    next: PlatformSettings,
    auditAction?: string,
    details?: string
  ) => Promise<boolean>;
  getAdminAuthHeaders: () => Promise<Record<string, string>>;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onRunServerAction?: (action: string, payload: Record<string, any>) => Promise<boolean>;
  isSuperAdmin: boolean;
  adminToken?: string;
  // Category 1
  savingSeo: boolean;
  onSaveSeoOnly: () => Promise<void>;
  compressSeoImageFile: (file: File) => Promise<string>;
  // Category 2
  savingAuthSettings: boolean;
  authConfirmModalOpen: boolean;
  setAuthConfirmModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  authSaveFeedback: { type: 'success' | 'error'; text: string } | null;
  setAuthSaveFeedback: React.Dispatch<
    React.SetStateAction<{ type: 'success' | 'error'; text: string } | null>
  >;
  onRequestSaveAuthSettings: () => void;
  onExecuteSaveAuthSettings: () => Promise<void>;
  // Category 3
  smtpConfig: AdminSmtpIntegrationConfig;
  setSmtpConfig: React.Dispatch<React.SetStateAction<AdminSmtpIntegrationConfig>>;
  smtpStatus: SmtpStatusSummary | null;
  setSmtpStatus: React.Dispatch<React.SetStateAction<SmtpStatusSummary | null>>;
  smtpHasSavedPass: boolean;
  setSmtpHasSavedPass: React.Dispatch<React.SetStateAction<boolean>>;
  smtpTestEmail: string;
  setSmtpTestEmail: React.Dispatch<React.SetStateAction<string>>;
  smtpTestResult: { ok: boolean; detail: string; previewUrl?: string; smtpMode?: string } | null;
  setSmtpTestResult: React.Dispatch<
    React.SetStateAction<{ ok: boolean; detail: string; previewUrl?: string; smtpMode?: string } | null>
  >;
  testingSmtp: boolean;
  setTestingSmtp: React.Dispatch<React.SetStateAction<boolean>>;
  verifyingSmtp: boolean;
  setVerifyingSmtp: React.Dispatch<React.SetStateAction<boolean>>;
  savingSmtpReg: boolean;
  setSavingSmtpReg: React.Dispatch<React.SetStateAction<boolean>>;
  showSmtpPass: boolean;
  setShowSmtpPass: React.Dispatch<React.SetStateAction<boolean>>;
  loadEmailLogs: (
    statusOverride?: 'all' | 'success' | 'failed',
    searchOverride?: string
  ) => Promise<void>;
  renderEmailTemplatesSection: () => React.ReactNode;
  renderEmailLogsSection: () => React.ReactNode;
  // Category 4
  paymentGateways: AdminPaymentGatewaysConfig;
  setPaymentGateways: React.Dispatch<React.SetStateAction<AdminPaymentGatewaysConfig>>;
  savingGateways: boolean;
  setSavingGateways: React.Dispatch<React.SetStateAction<boolean>>;
  showGatewaySecrets: { midtrans: boolean; xendit: boolean; paypal: boolean };
  setShowGatewaySecrets: React.Dispatch<
    React.SetStateAction<{ midtrans: boolean; xendit: boolean; paypal: boolean }>
  >;
  gatewaysLoaded: boolean;
  gatewaysLoadError: string | null;
  reloadGatewaysConfig: () => Promise<void>;
  encryptionStatus?: IntegrationsEncryptionStatus | null;
  // Category 5
  currentBankAccounts: BankTransferAccount[];
  newBankName: string;
  setNewBankName: React.Dispatch<React.SetStateAction<string>>;
  newBankAccountNumber: string;
  setNewBankAccountNumber: React.Dispatch<React.SetStateAction<string>>;
  newBankAccountHolder: string;
  setNewBankAccountHolder: React.Dispatch<React.SetStateAction<string>>;
  editingBankId: string | null;
  setEditingBankId: React.Dispatch<React.SetStateAction<string | null>>;
  editBankName: string;
  setEditBankName: React.Dispatch<React.SetStateAction<string>>;
  editBankAccountNumber: string;
  setEditBankAccountNumber: React.Dispatch<React.SetStateAction<string>>;
  editBankAccountHolder: string;
  setEditBankAccountHolder: React.Dispatch<React.SetStateAction<string>>;
  savingBankAccounts: boolean;
  onSaveBankAccountsOnly: (
    nextAccounts: BankTransferAccount[],
    nextEnabled?: boolean,
    successMsg?: string
  ) => Promise<boolean>;
  onAddBankAccount: () => Promise<void>;
  topups: AdvertiserTopup[];
  // Category 6-11
  campaigns: AdCampaign[];
  getTestimonialSlots: (raw?: PublicTestimonial[]) => PublicTestimonial[];
  compressTestimonialAvatarFile: (file: File) => Promise<string>;
  savingTestimonials: boolean;
  setSavingTestimonials: React.Dispatch<React.SetStateAction<boolean>>;
  renderAutoModerationCard: (standaloneSave?: boolean) => React.ReactNode;
  auditLogs: AuditLog[];
  emailBranding: EmailBrandingConfig;
  setEmailBranding: React.Dispatch<React.SetStateAction<EmailBrandingConfig>>;
  onExportBackup: () => void;
  users: UserProfile[];
  identityVerifications: IdentityVerification[];
  onNavigateTab?: (tab: string) => void;
}

const CATEGORIES: SettingsCategoryMeta[] = [
  {
    id: 'cat01_seo_redirects',
    shortTitle: 'Website, SEO & Redirects',
    fullTitle: 'Website, Global SEO & Redirect Settings',
    description: 'Identitas situs, Meta/OG/Twitter/GA4/GTM, Sitemap & Robots.txt, URL Redirect Manager 301/302, dan Canonical Policy.',
    keywords: ['seo', 'meta', 'og', 'twitter', 'sitemap', 'robots', 'redirect', '301', '302', 'canonical', 'ga4', 'gtm', '404'],
    subTabs: [
      { id: 'identity', label: 'Identitas & Tarif' },
      { id: 'seo_meta', label: 'Global SEO & Social' },
      { id: 'sitemap_robots', label: 'Sitemap & Robots.txt' },
      { id: 'redirects', label: 'URL Redirect Manager' },
      { id: 'scripts_canonical', label: 'Canonical & Scripts' },
    ],
  },
  {
    id: 'cat02_auth_security',
    shortTitle: 'Auth & Security',
    fullTitle: 'Authentication & Security Settings',
    description: 'Kontrol ON/OFF Login & Register (Google & Email), Validasi Pendaftaran Pengguna, Google OAuth Status, kebijakan password & Auth Logs.',
    keywords: ['login', 'register', 'pendaftaran', 'validasi', 'nama lengkap', 'username', 'telepon', 'google', 'oauth', 'password', 'session', 'lockout', 'csrf', 'security', 'auth'],
    subTabs: [
      { id: 'auth_methods', label: 'Login & Register ON/OFF' },
      { id: 'google_oauth', label: 'Validasi Pendaftaran & Google OAuth' },
      { id: 'security_policy', label: 'Password, Sesi & Lockout' },
      { id: 'auth_logs', label: 'Auth Security Logs' },
    ],
  },
  {
    id: 'cat03_email_smtp',
    shortTitle: 'Email & SMTP',
    fullTitle: 'Email & SMTP Management',
    description: 'Konfigurasi server SMTP, kebijakan tautan aktivasi, seluruh 65 template HTML email, & riwayat Email Logs.',
    keywords: ['smtp', 'email', 'template', 'aktivasi', 'verifikasi', 'log', 'hosting'],
    subTabs: [
      { id: 'smtp_server', label: 'SMTP & Uji Kirim' },
      { id: 'verification_policy', label: 'Verifikasi & TTL' },
      { id: 'email_templates', label: '65 Email Templates' },
      { id: 'email_logs', label: 'Email Logs' },
    ],
  },
  {
    id: 'cat04_payment_gateway',
    shortTitle: 'Payment Gateways',
    fullTitle: 'Payment Gateway & API Settings',
    description: 'Kredensial Midtrans, Xendit & PayPal (masked & Super Admin), tes koneksi langsung, serta Webhook Logs & Retry.',
    keywords: ['midtrans', 'xendit', 'paypal', 'payment', 'api', 'webhook', 'gateway'],
    subTabs: [
      { id: 'credentials', label: 'API Key Gateways' },
      { id: 'webhooks', label: 'Webhook & Retry Logs' },
    ],
  },
  {
    id: 'cat05_bank_topup',
    shortTitle: 'Bank & Top-Up',
    fullTitle: 'Bank Transfer & Advertiser Top-Up',
    description: 'Daftar rekening bank transfer penerima, batas minimal/maksimal top-up, biaya admin & antrean verifikasi transfer.',
    keywords: ['bank', 'bca', 'bri', 'mandiri', 'bni', 'topup', 'transfer', 'advertiser', 'refund'],
    subTabs: [
      { id: 'bank_accounts', label: 'Rekening Bank' },
      { id: 'topup_policy', label: 'Limit & Kebijakan Top-Up' },
      { id: 'topup_queue', label: 'Antrean Top-Up Manual' },
    ],
  },
  {
    id: 'cat06_advertising',
    shortTitle: 'Global Advertising',
    fullTitle: 'Global Advertising Settings',
    description: 'Skrip /ads.js, prioritas AdSense vs Shortlinku, Fallback Ad, Ad Units, aturan frekuensi/targeting, & Ad Health Monitor.',
    keywords: ['ads.js', 'adsense', 'fallback', 'ad unit', 'cpm', 'cpc', 'interstitial', 'targeting', 'fill rate'],
    subTabs: [
      { id: 'ads_script', label: '/ads.js & Mode Redirect' },
      { id: 'adsense_fallback', label: 'AdSense & Fallback Ad' },
      { id: 'ad_units', label: 'Ad Units & Placements' },
      { id: 'delivery_rules', label: 'Timer, Cap & Targeting' },
      { id: 'ad_health', label: 'Ad Health Monitor' },
    ],
  },
  {
    id: 'cat07_homepage_testimonials',
    shortTitle: 'Homepage & Testimonials',
    fullTitle: 'Homepage & Testimonials Settings',
    description: 'Kelola 5 slot testimoni pengguna asli, rating bintang, urutan tampilan, dan konfigurasi carousel halaman depan.',
    keywords: ['testimonial', 'testimoni', 'carousel', 'autoplay', 'swipe', 'homepage', 'landing'],
    subTabs: [
      { id: 'testimonial_slots', label: '5 Slot Testimoni' },
      { id: 'carousel_display', label: 'Carousel & Interaksi' },
    ],
  },
  {
    id: 'cat08_moderation_control',
    shortTitle: 'User Moderation',
    fullTitle: 'User Moderation & Account Control',
    description: 'Aturan suspend/banned otomatis anti-pelanggaran, antrean Banding Akun, dan riwayat tindakan moderasi.',
    keywords: ['suspend', 'ban', 'banned', 'appeal', 'banding', 'moderasi', 'fraud'],
    subTabs: [
      { id: 'auto_sanctions', label: 'Auto-Suspend & Ban' },
      { id: 'appeals_queue', label: 'Antrean Banding Akun' },
      { id: 'moderation_history', label: 'Riwayat Moderasi' },
    ],
  },
  {
    id: 'cat09_visual_branding',
    shortTitle: 'Visual Branding',
    fullTitle: 'Visual Customization Settings',
    description: 'Logo Light/Dark, Favicon, Hero Banner Desktop/Mobile, warna aksen brand, branding Welcome Email, & Theme Editor.',
    keywords: ['logo', 'favicon', 'banner', 'hero', 'accent', 'color', 'theme', 'branding', 'visual'],
    subTabs: [
      { id: 'brand_assets', label: 'Logo, Hero & Warna' },
      { id: 'welcome_email_brand', label: 'Welcome Email Branding' },
    ],
  },
  {
    id: 'cat10_general_system',
    shortTitle: 'General & System',
    fullTitle: 'General & System Settings',
    description: 'Bahasa, zona waktu, format angka/mata uang, Health Monitor server & Neon PG, Clear Cache, Maintenance & Backup.',
    keywords: ['language', 'timezone', 'currency', 'health', 'cache', 'maintenance', 'backup', 'neon', 'audit'],
    subTabs: [
      { id: 'localization', label: 'Lokal & Format' },
      { id: 'health_cache', label: 'System Health & Neon' },
      { id: 'maintenance_backup', label: 'Maintenance & Backup' },
      { id: 'audit_logs', label: 'Audit Logs' },
    ],
  },
  {
    id: 'cat11_kyc_management',
    shortTitle: 'KYC & Identity',
    fullTitle: 'Identity Verification & KYC Management',
    description: 'Metrik verifikasi identitas, provider KYC, ambang OCR/Face Match/Liveness, review manual, & retensi dokumen terenkripsi.',
    keywords: ['kyc', 'ktp', 'ocr', 'face', 'liveness', 'verifikasi', 'identitas', 'retensi', 'purge'],
    subTabs: [
      { id: 'kyc_overview', label: 'Ringkasan & Provider' },
      { id: 'kyc_thresholds', label: 'OCR, Face Match & Liveness' },
      { id: 'kyc_queue', label: 'Antrean Review KYC' },
      { id: 'kyc_retention', label: 'Enkripsi & Retensi' },
    ],
  },
];

const CATEGORY_ICONS: Record<SettingsCategoryId, React.ComponentType<{ className?: string }>> = {
  cat01_seo_redirects: Globe,
  cat02_auth_security: ShieldCheck,
  cat03_email_smtp: Mail,
  cat04_payment_gateway: CreditCard,
  cat05_bank_topup: Building2,
  cat06_advertising: Megaphone,
  cat07_homepage_testimonials: MessageSquareQuote,
  cat08_moderation_control: ShieldAlert,
  cat09_visual_branding: Palette,
  cat10_general_system: Settings,
  cat11_kyc_management: BadgeCheck,
};

export function AdminSettingsCenter(props: AdminSettingsCenterProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'detail'>('grid');
  const [hasSelectedOnce, setHasSelectedOnce] = useState(false);
  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>('cat01_seo_redirects');
  const [subTabMap, setSubTabMap] = useState<Record<SettingsCategoryId, string>>({
    cat01_seo_redirects: 'identity',
    cat02_auth_security: 'auth_methods',
    cat03_email_smtp: 'smtp_server',
    cat04_payment_gateway: 'credentials',
    cat05_bank_topup: 'bank_accounts',
    cat06_advertising: 'ads_script',
    cat07_homepage_testimonials: 'testimonial_slots',
    cat08_moderation_control: 'auto_sanctions',
    cat09_visual_branding: 'brand_assets',
    cat10_general_system: 'localization',
    cat11_kyc_management: 'kyc_overview',
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const { formSettings, smtpStatus, paymentGateways, currentBankAccounts, identityVerifications, isSuperAdmin } = props;

  // Internal configuration health map preserved silently for backend/diagnostic continuity
  const statusMap = useMemo<Record<SettingsCategoryId, SettingsStatusLevel>>(() => {
    const fs = formSettings;
    const seoConfigured = Boolean(fs.siteName?.trim() && fs.siteUrl?.trim() && fs.seoTitle?.trim());
    const authAllOff =
      (fs.authGoogleLoginEnabled === false && fs.authEmailLoginEnabled === false) ||
      (fs.authGoogleRegisterEnabled === false && fs.authEmailRegisterEnabled === false);
    const smtpCustom = smtpStatus?.mode === 'custom_hosting';
    const anyGatewayReal =
      (paymentGateways.midtrans.enabled && !isMaskedOrPlaceholderSecret(paymentGateways.midtrans.serverKey, (paymentGateways.midtrans as any).isPlaceholder) && Boolean((paymentGateways.midtrans as any).hasServerKey ?? true)) ||
      (paymentGateways.xendit.enabled && !isMaskedOrPlaceholderSecret(paymentGateways.xendit.secretKey, (paymentGateways.xendit as any).isPlaceholder) && Boolean((paymentGateways.xendit as any).hasSecretKey ?? true)) ||
      (paymentGateways.paypal.enabled && !isMaskedOrPlaceholderSecret(paymentGateways.paypal.clientSecret, (paymentGateways.paypal as any).isPlaceholder) && Boolean((paymentGateways.paypal as any).hasClientSecret ?? true));
    const activeBanks = currentBankAccounts.filter((b) => b.enabled !== false).length;
    const activeTestimonials = props
      .getTestimonialSlots(fs.testimonials)
      .filter((t) => t.enabled !== false && t.name.trim() && t.quote.trim()).length;
    const pendingKycs = identityVerifications.filter((v) => v.status === 'pending').length;

    return {
      cat01_seo_redirects: seoConfigured ? 'configured' : 'partial',
      cat02_auth_security: authAllOff ? 'attention' : 'configured',
      cat03_email_smtp: smtpCustom ? 'configured' : 'partial',
      cat04_payment_gateway: anyGatewayReal ? 'configured' : 'not_configured',
      cat05_bank_topup: activeBanks > 0 ? 'configured' : 'not_configured',
      cat06_advertising: fs.adsScriptEnabled === false ? 'attention' : 'configured',
      cat07_homepage_testimonials: activeTestimonials > 0 ? 'configured' : 'partial',
      cat08_moderation_control: fs.autoModerationEnabled ? 'configured' : 'partial',
      cat09_visual_branding: fs.brandAccentColor ? 'configured' : 'partial',
      cat10_general_system: fs.maintenanceMode ? 'attention' : 'configured',
      cat11_kyc_management: pendingKycs > 0 ? 'attention' : 'configured',
    };
  }, [formSettings, smtpStatus, paymentGateways, currentBankAccounts, identityVerifications]);
  void statusMap;

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return CATEGORIES;
    return CATEGORIES.filter(
      (cat) =>
        cat.shortTitle.toLowerCase().includes(q) ||
        cat.fullTitle.toLowerCase().includes(q) ||
        cat.description.toLowerCase().includes(q) ||
        cat.keywords.some((kw) => kw.includes(q)) ||
        cat.subTabs.some((st) => st.label.toLowerCase().includes(q))
    );
  }, [searchQuery]);

  const activeMeta = CATEGORIES.find((c) => c.id === activeCategory) || CATEGORIES[0];
  const activeSubTab = subTabMap[activeCategory] || activeMeta.subTabs[0].id;

  const scrollToSettingsTop = () => {
    containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const openCategoryDetail = (catId: SettingsCategoryId, subId?: string) => {
    setActiveCategory(catId);
    setHasSelectedOnce(true);
    if (subId) {
      setSubTabMap((prev) => ({ ...prev, [catId]: subId }));
    }
    setViewMode('detail');
    scrollToSettingsTop();
  };

  const handleBackToCards = () => {
    setViewMode('grid');
    scrollToSettingsTop();
  };

  const handleResetDefaults = async () => {
    setConfirmResetOpen(false);
    const next: PlatformSettings = {
      ...DEFAULT_PLATFORM_SETTINGS,
      testimonials: props.formSettings.testimonials,
      advertiserBankAccounts: props.formSettings.advertiserBankAccounts,
    };
    props.setFormSettings(next);
    const ok = await props.persistSettings(next, 'SETTINGS_RESET_DEFAULTS', 'Reset platform defaults via Settings Center');
    if (ok) {
      await props.onRefresh();
      props.onNotify('info', 'Pengaturan platform dikembalikan ke nilai default (rekening bank & testimoni tetap dipertahankan).');
    }
  };

  const ActiveIcon = CATEGORY_ICONS[activeCategory];

  return (
    <div ref={containerRef} className="space-y-5">
      {viewMode === 'grid' ? (
        <>
          {/* Top Header & Search Controls */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                  {isSuperAdmin ? <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" /> : <Lock className="w-3.5 h-3.5" />}
                  <span>{isSuperAdmin ? 'Super Admin' : 'Admin'}</span>
                </span>
                <span aria-hidden="true">·</span>
                <span>Pengaturan Platform</span>
              </div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                Admin Settings Center
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pilih salah satu kategori pengaturan untuk mengelola konfigurasi SHORTLINKU secara langsung.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari kategori atau fitur..."
                  aria-label="Cari kategori pengaturan"
                  className="w-full min-h-[40px] pl-9 pr-8 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-600 dark:focus:ring-blue-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setConfirmResetOpen(true)}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Default</span>
              </button>
            </div>
          </div>

          {/* 11 Category Card Tabs Grid: 2 Columns on Mobile, 3 Columns on Desktop */}
          {filteredCategories.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                Kategori tidak ditemukan
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tidak ada kategori pengaturan yang cocok dengan kata kunci &ldquo;{searchQuery}&rdquo;.
              </p>
              <div>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer transition-colors"
                >
                  Tampilkan Semua Kategori
                </button>
              </div>
            </div>
          ) : (
            <div
              role="list"
              aria-label="Kategori Pengaturan Admin"
              className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4"
            >
              {filteredCategories.map((cat) => {
                const Icon = CATEGORY_ICONS[cat.id];
                const isLastSelected = hasSelectedOnce && cat.id === activeCategory;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => openCategoryDetail(cat.id)}
                    className={`group relative flex flex-col justify-between text-left p-4 sm:p-5 rounded-xl border bg-white dark:bg-slate-900 transition-[transform,border-color,background-color,box-shadow] duration-150 ease-out cursor-pointer hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950 ${
                      isLastSelected
                        ? 'border-blue-500 dark:border-blue-500 ring-1 ring-blue-500/20 shadow-sm'
                        : 'border-slate-200 dark:border-slate-800 hover:border-blue-500/60 dark:hover:border-blue-400/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 w-full mb-3.5">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors duration-150 ${
                          isLastSelected
                            ? 'bg-blue-50 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 group-hover:bg-blue-50 dark:group-hover:bg-blue-950/70 group-hover:text-blue-700 dark:group-hover:text-blue-300'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <ChevronRight
                        className={`w-4 h-4 mt-1 shrink-0 transition-[transform,color] duration-150 group-hover:translate-x-0.5 ${
                          isLastSelected
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-slate-300 dark:text-slate-600 group-hover:text-blue-600 dark:group-hover:text-blue-400'
                        }`}
                      />
                    </div>

                    <div className="min-w-0 space-y-1.5">
                      <h3
                        className={`text-[13px] sm:text-sm font-semibold leading-snug transition-colors duration-150 ${
                          isLastSelected
                            ? 'text-blue-700 dark:text-blue-300'
                            : 'text-slate-900 dark:text-white group-hover:text-blue-700 dark:group-hover:text-blue-300'
                        }`}
                      >
                        {cat.shortTitle}
                      </h3>
                      <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-2">
                        {cat.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      ) : (
        /* Category Detail Workspace View */
        <div className="space-y-4 min-w-0">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
            {/* Top Back & Breadcrumb Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={handleBackToCards}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Kembali</span>
                </button>
                <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                  <button
                    type="button"
                    onClick={handleBackToCards}
                    className="hover:text-slate-900 dark:hover:text-white hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Admin Settings Center
                  </button>
                  <span aria-hidden="true">/</span>
                  <span className="font-semibold text-slate-900 dark:text-white truncate">
                    {activeMeta.shortTitle}
                  </span>
                </nav>
              </div>
            </div>

            {/* Active Category Title & Description */}
            <div className="flex items-start gap-3.5 pt-1">
              <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0">
                <ActiveIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                  {activeMeta.fullTitle}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  {activeMeta.description}
                </p>
              </div>
            </div>

            {/* Sub-Tabs Navigation */}
            <div className="flex flex-wrap gap-1.5 pt-3 border-t border-slate-100 dark:border-slate-800">
              {activeMeta.subTabs.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setSubTabMap((prev) => ({ ...prev, [activeCategory]: st.id }))}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    activeSubTab === st.id
                      ? 'bg-slate-900 dark:bg-blue-700 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {/* Active Category Content */}
          {activeCategory === 'cat01_seo_redirects' && (
            <Cat01SeoRedirectsSection activeSubTab={activeSubTab} {...props} />
          )}
          {activeCategory === 'cat02_auth_security' && (
            <Cat02AuthSecuritySection activeSubTab={activeSubTab} {...props} />
          )}
          {activeCategory === 'cat03_email_smtp' && (
            <Cat03EmailSmtpSection activeSubTab={activeSubTab} {...props} />
          )}
          {activeCategory === 'cat04_payment_gateway' && (
            <Cat04PaymentGatewaySection activeSubTab={activeSubTab} {...props} />
          )}
          {activeCategory === 'cat05_bank_topup' && (
            <Cat05BankTopupSection activeSubTab={activeSubTab} {...props} />
          )}
          {activeCategory === 'cat06_advertising' && (
            <Cat06AdvertisingSection activeSubTab={activeSubTab} {...props} />
          )}
          {activeCategory === 'cat07_homepage_testimonials' && (
            <Cat07HomepageTestimonialsSection activeSubTab={activeSubTab} {...props} />
          )}
          {activeCategory === 'cat08_moderation_control' && (
            <Cat08ModerationControlSection activeSubTab={activeSubTab} {...props} />
          )}
          {activeCategory === 'cat09_visual_branding' && (
            <Cat09VisualBrandingSection activeSubTab={activeSubTab} {...props} />
          )}
          {activeCategory === 'cat10_general_system' && (
            <Cat10GeneralSystemSection
              activeSubTab={activeSubTab}
              usersCount={props.users.length}
              {...props}
            />
          )}
          {activeCategory === 'cat11_kyc_management' && (
            <Cat11KycManagementSection activeSubTab={activeSubTab} {...props} />
          )}
        </div>
      )}

      {confirmResetOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">Reset Pengaturan ke Default?</h4>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Ini akan mengembalikan parameter SEO, autentikasi, iklan, moderasi &amp; preferensi umum ke standar bawaan. Kredensial SMTP, Payment Gateway, Rekening Bank, dan Testimoni Anda tidak dihapus.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleResetDefaults()}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
              >
                Ya, Reset ke Default
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
