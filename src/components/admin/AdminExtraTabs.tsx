import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Download,
  Send,
  Save,
  Trash2,
  Plus,
  ExternalLink,
  Building2,
  Pencil,
  Check,
  X,
  Search,
  Globe,
  Image as ImageIcon,
  Upload,
  RotateCcw,
  Share2,
  Link2,
  Ban,
  Mail,
  KeyRound,
  Eye,
  EyeOff,
  ShieldCheck,
  CreditCard,
  Server,
  Code,
  FileCode2,
  History,
  RefreshCw,
  Star,
  MessageSquareQuote,
  Monitor,
  Smartphone,
  Palette,
  Power,
  Database,
  LogIn,
  UserPlus,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import { auth, uploadPublicEmailAssetToFirebaseStorage } from '../../lib/firebase';
import { writeAuditLog } from '../../lib/dbService';
import { AdminNeonAuditSection } from './AdminNeonAuditSection';
import {
  DEFAULT_BANK_TRANSFER_ACCOUNTS,
  DEFAULT_OG_IMAGE_URL,
  DEFAULT_PLATFORM_SETTINGS,
  formatIdr,
  formatUsdClean,
  generateId,
} from '../../lib/defaults';
import {
  EMAIL_LOGO_FILE,
  EMAIL_WELCOME_LOGO_FILE,
  EMAIL_TEMPLATE_KEYS,
  EMAIL_TEMPLATE_META_LIST,
  EMAIL_TEMPLATE_META_MAP,
  buildSampleTemplateVariables,
  ensurePasswordResetCtaTemplate,
  getDefaultPasswordResetCtaUrl,
  isDefaultCatalogEmailAssetUrl,
  isLoginRedirectUrl,
  isPasswordChangedTemplateKey,
  isPasswordResetTemplateKey,
  resolvePasswordResetCtaWithToken,
  type EmailTemplateRoleGroup,
} from '../../lib/emailTemplateMeta';
import { VerificationBadge } from '../VerificationBadge';
import { AdminSupportWorkspaces } from './AdminSupportWorkspaces';
import {
  AdCampaign,
  AdvertiserTopup,
  AuditLog,
  BankTransferAccount,
  CountryCpmRate,
  LinkClick,
  NotificationItem,
  PlatformSettings,
  SupportTicket,
  UserProfile,
  Website,
  Withdrawal,
  AdminSmtpIntegrationConfig,
  AdminPaymentGatewaysConfig,
  SmtpStatusSummary,
  AdminEmailTemplatesConfig,
  EmailBrandingConfig,
  EmailTemplateType,
  SystemEmailLog,
  PublicTestimonial,
} from '../../types';

interface AdminExtraProps {
  tab: string;
  adminUid: string;
  adminToken?: string;
  isFirebaseAdmin: boolean;
  users: UserProfile[];
  websites: Website[];
  campaigns: AdCampaign[];
  withdrawals: Withdrawal[];
  topups: AdvertiserTopup[];
  clicks: LinkClick[];
  tickets: SupportTicket[];
  auditLogs: AuditLog[];
  cpmRates: CountryCpmRate[];
  settings: PlatformSettings;
  onSaveSettingsServer?: (next: PlatformSettings) => Promise<boolean>;
  onRunServerAction?: (action: string, payload: Record<string, any>) => Promise<boolean>;
  onRefresh: () => Promise<void>;
  onTicketUpdated?: (ticket: SupportTicket) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function AdminExtraTabs({
  tab,
  adminUid,
  adminToken,
  isFirebaseAdmin,
  users,
  websites,
  campaigns,
  withdrawals,
  topups,
  clicks,
  tickets,
  auditLogs,
  cpmRates,
  settings,
  onSaveSettingsServer,
  onRunServerAction,
  onRefresh,
  onTicketUpdated,
  onNotify,
}: AdminExtraProps) {
  const requireFirebaseAdmin = () => {
    if (!isFirebaseAdmin && !adminToken && !onRunServerAction) {
      onNotify(
        'error',
        'Sesi Admin tidak ditemukan. Masuk ulang ke Admin Panel atau hubungkan Google Super Admin.'
      );
      return false;
    }
    return true;
  };

  // CPM state
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newCpm, setNewCpm] = useState('1.50');
  const [editingRate, setEditingRate] = useState<CountryCpmRate | null>(null);

  // Settings local form (selalu tergabung dengan default agar tidak pernah undefined)
  const [formSettings, setFormSettings] = useState<PlatformSettings>(() => ({
    ...DEFAULT_PLATFORM_SETTINGS,
    ...settings,
  }));
  useEffect(() => {
    setFormSettings({
      ...DEFAULT_PLATFORM_SETTINGS,
      ...settings,
    });
  }, [settings]);

  // Withdrawal receipt state
  const [wdActionModal, setWdActionModal] = useState<{ wd: Withdrawal; action: 'paid' | 'rejected' | 'refunded' } | null>(null);
  const [receiptUrl, setReceiptUrl] = useState('');
  const [adminNote, setAdminNote] = useState('');

  // Notification broadcast state
  const [notifTarget, setNotifTarget] = useState('all');
  const [notifType, setNotifType] = useState<NotificationItem['type']>('announcement');
  const [notifTitle, setNotifTitle] = useState('');
  const [notifMessage, setNotifMessage] = useState('');

  // Support ticket reply & metadata state
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [ticketPriorities, setTicketPriorities] = useState<Record<string, NonNullable<SupportTicket['priority']>>>({});
  const [ticketAssignees, setTicketAssignees] = useState<Record<string, string>>({});
  const [ticketInternalNotes, setTicketInternalNotes] = useState<Record<string, string>>({});
  const [ticketFilter, setTicketFilter] = useState<'all' | 'needs_reply' | 'answered' | 'closed'>('all');
  const [ticketBusyId, setTicketBusyId] = useState<string | null>(null);
  const [siteRejectReasons, setSiteRejectReasons] = useState<Record<string, string>>({});

  // Bank transfer account state (Admin & Super Admin - Top Up Advertiser)
  const [newBankName, setNewBankName] = useState('');
  const [newBankAccountNumber, setNewBankAccountNumber] = useState('');
  const [newBankAccountHolder, setNewBankAccountHolder] = useState('');
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [editBankName, setEditBankName] = useState('');
  const [editBankAccountNumber, setEditBankAccountNumber] = useState('');
  const [editBankAccountHolder, setEditBankAccountHolder] = useState('');
  const [savingBankAccounts, setSavingBankAccounts] = useState(false);

  // Global SEO metadata state
  const [savingSeo, setSavingSeo] = useState(false);
  const [seoPreviewTab, setSeoPreviewTab] = useState<'google' | 'social'>('google');
  const [ogPreviewBroken, setOgPreviewBroken] = useState(false);
  const [twitterPreviewBroken, setTwitterPreviewBroken] = useState(false);
  const [savingTestimonials, setSavingTestimonials] = useState(false);

  // Auth Login & Register toggle settings state
  const [savingAuthSettings, setSavingAuthSettings] = useState(false);
  const [authConfirmModalOpen, setAuthConfirmModalOpen] = useState(false);
  const [authSaveFeedback, setAuthSaveFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // SMTP Hosting Integration & Payment Gateway API Keys state
  const [smtpConfig, setSmtpConfig] = useState<AdminSmtpIntegrationConfig>({
    mode: 'auto',
    host: '',
    port: 587,
    secure: false,
    security: 'tls',
    user: '',
    pass: '',
    fromName: 'Shortlinku',
    fromEmail: '',
  });
  const [smtpStatus, setSmtpStatus] = useState<SmtpStatusSummary | null>(null);
  const [smtpTestEmail, setSmtpTestEmail] = useState('');
  const [smtpTestResult, setSmtpTestResult] = useState<{
    ok: boolean;
    detail: string;
    previewUrl?: string;
    smtpMode?: string;
  } | null>(null);
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [verifyingSmtp, setVerifyingSmtp] = useState(false);
  const [savingSmtpReg, setSavingSmtpReg] = useState(false);
  const [showSmtpPass, setShowSmtpPass] = useState(false);
  const [smtpHasSavedPass, setSmtpHasSavedPass] = useState(false);

  const [paymentGateways, setPaymentGateways] = useState<AdminPaymentGatewaysConfig>({
    midtrans: {
      enabled: true,
      environment: 'sandbox',
      merchantId: 'G-SHORTLINKU-DEMO',
      clientKey: 'SB-Mid-client-ShortlinkuDemoKey01',
      serverKey: 'SB-Mid-server-ShortlinkuDemoKey01',
    },
    xendit: {
      enabled: true,
      environment: 'sandbox',
      publicKey: 'xnd_public_development_shortlinku_demo_01',
      secretKey: 'xnd_development_shortlinku_demo_01',
      webhookToken: 'xnd_webhook_shortlinku_demo_01',
    },
    paypal: {
      enabled: true,
      environment: 'sandbox',
      clientId: 'AZ-Shortlinku-PayPal-Sandbox-ClientId-Demo01',
      clientSecret: 'EL-Shortlinku-PayPal-Sandbox-Secret-Demo01',
      businessEmail: 'billing@shortlinku.app',
    },
  });
  const [savingGateways, setSavingGateways] = useState(false);
  const [showGatewaySecrets, setShowGatewaySecrets] = useState({
    midtrans: false,
    xendit: false,
    paypal: false,
  });

  // Email Templates & Email Logs state (65 Templates across Publisher, Advertiser, Admin)
  const getDefaultLogoFile = (_type: EmailTemplateType) => EMAIL_WELCOME_LOGO_FILE;

  const buildFallbackEmailTemplates = (): AdminEmailTemplatesConfig => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://shortlinku.app';
    return EMAIL_TEMPLATE_META_LIST.reduce((acc, meta) => {
      acc[meta.key] = {
        subject: `${meta.label} — {{siteName}}`,
        html: `<table data-shortlinku-template-v2="1" data-template-key="${meta.key}" role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;"><tr><td data-global-brand-header="1" data-welcome-brand-header="1" style="background:#ffffff;padding:16px 24px;border-bottom:1px solid #e2e8f0;"><img src="{{logoUrl}}" alt="{{siteName}}" style="display:block;max-height:42px;width:auto;max-width:180px;height:auto;border:0;outline:none;text-decoration:none;" /></td></tr><tr><td data-global-hero-banner="1" style="background:#0f172a;padding:0;line-height:0;"><img src="{{bannerUrl}}" alt="${meta.label}" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;outline:none;text-decoration:none;" /></td></tr><tr><td style="padding:24px;color:#0f172a;font-size:14px;line-height:1.6;"><h2 style="margin:0 0 10px;">${meta.label}</h2><p style="margin:0 0 14px;">${meta.description}</p><a href="{{ctaUrl}}" style="display:inline-block;background:{{primaryColor}};color:#ffffff;padding:11px 22px;border-radius:8px;text-decoration:none;font-weight:700;">{{ctaText}}</a></td></tr></table>`,
        enabled: true,
        designConfig: {
          logoUrl: `${origin}/email-assets/${EMAIL_WELCOME_LOGO_FILE}`,
          bannerUrl: `${origin}/email-assets/banner-welcome-publisher.png`,
          primaryColor: meta.primaryColor,
          ctaText: meta.defaultCtaText,
          ctaUrl: `${origin}${meta.defaultCtaPath}`,
        },
      };
      return acc;
    }, {} as AdminEmailTemplatesConfig);
  };
  const FALLBACK_EMAIL_TEMPLATES = React.useMemo(() => buildFallbackEmailTemplates(), []);
  const [emailTemplates, setEmailTemplates] = useState<AdminEmailTemplatesConfig>(FALLBACK_EMAIL_TEMPLATES);
  const [defaultEmailTemplates, setDefaultEmailTemplates] = useState<AdminEmailTemplatesConfig>(FALLBACK_EMAIL_TEMPLATES);
  const [activeTemplateTab, setActiveTemplateTab] = useState<EmailTemplateType>('welcome');
  const [templateRoleFilter, setTemplateRoleFilter] = useState<'all' | EmailTemplateRoleGroup>('all');
  const [templateSearch, setTemplateSearch] = useState('');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [templateEditorView, setTemplateEditorView] = useState<'split' | 'code' | 'preview'>('split');
  const [savingTemplates, setSavingTemplates] = useState(false);
  const [testingTemplate, setTestingTemplate] = useState(false);
  const [resettingTemplates, setResettingTemplates] = useState(false);
  const [triggeringReport, setTriggeringReport] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState<'logo' | 'banner' | null>(null);
  const [activePublicBaseUrl, setActivePublicBaseUrl] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.origin : 'https://shortlinku.app'
  );
  const [serverPreview, setServerPreview] = useState<{
    key: EmailTemplateType;
    subject: string;
    html: string;
    logoUrl: string;
    bannerUrl: string;
  } | null>(null);
  const [emailBranding, setEmailBranding] = useState<EmailBrandingConfig>({
    id: 'global',
    logoUrl: '',
    bannerUrl: '',
    primaryColor: '#2563eb',
    headerBgColor: '#ffffff',
    footerText: '© {{year}} {{siteName}} · Platform Shortlink & Jaringan Iklan Digital',
    applyGlobally: true,
  });
  const [savingBranding, setSavingBranding] = useState(false);
  const [uploadingGlobalAsset, setUploadingGlobalAsset] = useState<'logo' | 'banner' | null>(null);
  const [syncingFirebaseAssets, setSyncingFirebaseAssets] = useState(false);
  const [verifyingAssets, setVerifyingAssets] = useState(false);
  const [assetVerifyResult, setAssetVerifyResult] = useState<{
    ok: boolean;
    logoProbe?: { url?: string; ok?: boolean; status?: number | null; contentType?: string; isPreviewCookieGate?: boolean; isFirebaseStorage?: boolean; error?: string | null };
    bannerProbe?: { url?: string; ok?: boolean; status?: number | null; contentType?: string; isPreviewCookieGate?: boolean; isFirebaseStorage?: boolean; error?: string | null };
    urlConfig?: { emailAssetBaseUrl?: string; publicAppUrl?: string; sdkBaseUrl?: string };
  } | null>(null);
  const [templateTestEmail, setTemplateTestEmail] = useState('');
  const [templateTestResult, setTemplateTestResult] = useState<{
    ok: boolean;
    detail: string;
    previewUrl?: string;
  } | null>(null);

  const [emailLogs, setEmailLogs] = useState<SystemEmailLog[]>([]);
  const [emailLogsSummary, setEmailLogsSummary] = useState({ total: 0, successCount: 0, failedCount: 0 });
  const [emailLogsLoading, setEmailLogsLoading] = useState(false);
  const [emailLogsStatusFilter, setEmailLogsStatusFilter] = useState<'all' | 'success' | 'failed'>('all');
  const [emailLogsSearch, setEmailLogsSearch] = useState('');
  const [clearingEmailLogs, setClearingEmailLogs] = useState(false);

  const getAdminAuthHeaders = async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (adminToken) headers['x-admin-token'] = adminToken;
    let idToken = await auth.currentUser?.getIdToken().catch(() => '');
    if (!idToken && typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('shortlinku_local_auth_session');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.token) idToken = String(parsed.token);
        }
      } catch {
        // ignore storage errors
      }
    }
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    return headers;
  };

  const loadEmailLogs = async (
    statusOverride?: 'all' | 'success' | 'failed',
    searchOverride?: string
  ) => {
    setEmailLogsLoading(true);
    try {
      const headers = await getAdminAuthHeaders();
      const statusVal = statusOverride ?? emailLogsStatusFilter;
      const searchVal = (searchOverride ?? emailLogsSearch).trim();
      const qs = new URLSearchParams({ status: statusVal, limit: '200' });
      if (searchVal) qs.set('q', searchVal);
      const resp = await fetch(`/api/admin/email-logs?${qs.toString()}`, { headers });
      if (!resp.ok) return;
      const data = await resp.json();
      setEmailLogs(Array.isArray(data?.logs) ? data.logs : []);
      setEmailLogsSummary({
        total: Number(data?.total || 0),
        successCount: Number(data?.successCount || 0),
        failedCount: Number(data?.failedCount || 0),
      });
    } catch {
      // ignore offline
    } finally {
      setEmailLogsLoading(false);
    }
  };

  useEffect(() => {
    if (tab !== 'website_settings' && tab !== 'system') return;
    let cancelled = false;
    (async () => {
      try {
        const headers = await getAdminAuthHeaders();
        const [integResp, tplResp] = await Promise.all([
          fetch('/api/admin/integrations-config', { headers }),
          fetch('/api/admin/email-templates', { headers }),
        ]);
        if (cancelled) return;
        if (integResp.ok) {
          const data = await integResp.json();
          if (!cancelled) {
            if (data?.smtp) {
              const loadedSecurity =
                data.smtp.security ||
                (data.smtp.secure || Number(data.smtp.port) === 465 ? 'ssl' : 'tls');
              setSmtpHasSavedPass(Boolean(data.smtp.hasSavedPass));
              setSmtpConfig({ ...data.smtp, pass: '', security: loadedSecurity });
            }
            if (data?.paymentGateways) setPaymentGateways(data.paymentGateways);
            if (data?.smtpStatus) setSmtpStatus(data.smtpStatus);
            if (data?.emailBranding) {
              setEmailBranding((prev) => ({ ...prev, ...data.emailBranding }));
            }
          }
        }
        if (tplResp.ok) {
          const tplData = await tplResp.json();
          if (!cancelled) {
            if (tplData?.activePublicBaseUrl) {
              setActivePublicBaseUrl(String(tplData.activePublicBaseUrl));
            }
            if (tplData?.emailBranding) {
              setEmailBranding((prev) => ({ ...prev, ...tplData.emailBranding }));
            }
            if (tplData?.defaults) {
              setDefaultEmailTemplates((prev) => ({ ...prev, ...tplData.defaults }));
            }
            if (tplData?.emailTemplates) {
              setEmailTemplates((prev) => ({
                ...prev,
                ...(tplData.defaults || {}),
                ...tplData.emailTemplates,
              }));
            }
          }
        } else {
          const errBody = await tplResp.json().catch(() => null);
          if (!cancelled && errBody?.error) {
            onNotify('error', String(errBody.error));
          }
        }
        if (!cancelled) {
          await loadEmailLogs();
        }
      } catch {
        // ignore if offline
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, adminToken, isFirebaseAdmin]);

  const activeDraftForPreview = emailTemplates[activeTemplateTab] || defaultEmailTemplates[activeTemplateTab];
  useEffect(() => {
    if (tab !== 'website_settings' && tab !== 'system') return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const headers = await getAdminAuthHeaders();
        const resp = await fetch('/api/admin/email-templates/preview', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            templateType: activeTemplateTab,
            draftTemplate: activeDraftForPreview,
          }),
        });
        if (!resp.ok || cancelled) return;
        const data = await resp.json().catch(() => null);
        if (!cancelled && data?.ok && data?.html) {
          setServerPreview({
            key: activeTemplateTab,
            subject: String(data.subject || ''),
            html: String(data.html || ''),
            logoUrl: String(data.logoUrl || ''),
            bannerUrl: String(data.bannerUrl || ''),
          });
        }
      } catch {
        // Keep local fallback preview if offline
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    tab,
    activeTemplateTab,
    activeDraftForPreview?.subject,
    activeDraftForPreview?.html,
    activeDraftForPreview?.designConfig?.logoUrl,
    activeDraftForPreview?.designConfig?.bannerUrl,
    activeDraftForPreview?.designConfig?.primaryColor,
    activeDraftForPreview?.designConfig?.ctaText,
    activeDraftForPreview?.designConfig?.ctaUrl,
    activeDraftForPreview?.designConfig?.footerText,
    emailBranding.logoUrl,
    emailBranding.bannerUrl,
    emailBranding.applyGlobally,
    adminToken,
    isFirebaseAdmin,
  ]);

  const compressSeoImageFile = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      if (!file.type.startsWith('image/')) {
        reject(new Error('Pilih file gambar (JPG, PNG, atau WebP).'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      reader.onload = () => {
        const img = new window.Image();
        img.onerror = () => reject(new Error('Gambar tidak valid atau rusak.'));
        img.onload = () => {
          const maxW = 1200;
          const maxH = 630;
          const ratio = Math.min(maxW / img.width, maxH / img.height, 1);
          const targetW = Math.max(1, Math.round(img.width * ratio));
          const targetH = Math.max(1, Math.round(img.height * ratio));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context tidak tersedia.'));
            return;
          }
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
          if (dataUrl.length > 350000) {
            resolve(canvas.toDataURL('image/jpeg', 0.68));
          } else {
            resolve(dataUrl);
          }
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });

  const compressTestimonialAvatarFile = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      if (!file.type.startsWith('image/')) {
        reject(new Error('Pilih file gambar (JPG, PNG, atau WebP).'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Gagal membaca file foto profil.'));
      reader.onload = () => {
        const img = new window.Image();
        img.onerror = () => reject(new Error('Gambar tidak valid atau rusak.'));
        img.onload = () => {
          const size = 240;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context tidak tersedia.'));
            return;
          }
          const minSide = Math.min(img.width, img.height);
          const sx = Math.max(0, (img.width - minSide) / 2);
          const sy = Math.max(0, (img.height - minSide) / 2);
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(0, 0, size, size);
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
          let dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          if (dataUrl.length > 60000) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.65);
          }
          resolve(dataUrl);
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });

  const getTestimonialSlots = (raw?: PublicTestimonial[]): PublicTestimonial[] => {
    const existing = Array.isArray(raw) ? raw : [];
    return Array.from({ length: 5 }, (_, idx) => {
      const found = existing[idx];
      return {
        id: found?.id || `tst_slot_${idx + 1}`,
        name: found?.name || '',
        role: found?.role || '',
        company: found?.company || '',
        quote: found?.quote || '',
        avatarUrl: found?.avatarUrl || '',
        rating: Math.min(5, Math.max(1, Math.round(Number(found?.rating) || 5))),
        enabled: found ? found.enabled !== false : true,
        updatedAt: found?.updatedAt || '',
      };
    });
  };

  // --- G. CPM & REVENUE MANAGEMENT ---
  if (tab === 'cpm') {
    const grossEarnings = clicks.reduce((s, c) => s + (c.earnedAmount || 0), 0);
    const totalPaid = withdrawals.filter((w) => w.status === 'paid').reduce((s, w) => s + w.amount, 0);
    const adRevenue = campaigns.reduce((s, c) => s + (c.spentBudget || 0), 0);
    const netProfit = adRevenue - grossEarnings;

    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">CPM &amp; Revenue Management</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Atur tarif CPM/CPC per negara, multiplier perangkat, pembagian pendapatan, dan laporan laba bersih.
          </p>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">Advertising Revenue</p>
            <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1 tabular-nums">{formatUsdClean(adRevenue)}</p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">Publisher Earnings Accrued</p>
            <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1 tabular-nums">{formatUsdClean(grossEarnings)}</p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">Publisher Paid Out</p>
            <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1 tabular-nums">{formatUsdClean(totalPaid)}</p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">Net Margin</p>
            <p className={`text-xl font-bold font-mono mt-1 tabular-nums ${netProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
              {formatUsdClean(netProfit)}
            </p>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Tambah / Perbarui Tarif Negara</h3>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!requireFirebaseAdmin()) return;
              const code = newCode.trim().toUpperCase();
              if (!code) return;
              try {
                const rateObj: CountryCpmRate = {
                  countryCode: code,
                  countryName: newName.trim() || code,
                  cpmRate: Number(newCpm) || 0.5,
                  cpcRate: Number(((Number(newCpm) || 0.5) / 50).toFixed(3)),
                  mobileMultiplier: 1.0,
                  desktopMultiplier: 1.1,
                  updatedAt: new Date().toISOString(),
                };
                const headers = await getAdminAuthHeaders();
                if (adminToken && !headers['x-admin-token']) headers['x-admin-token'] = adminToken;
                const resp = await fetch('/api/admin/cpm-rates', {
                  method: 'PUT',
                  headers,
                  body: JSON.stringify({ rates: [rateObj] }),
                });
                const json = await resp.json().catch(() => null);
                if (!resp.ok) throw new Error(json?.error || 'Gagal menyimpan tarif CPM.');
                await writeAuditLog(adminUid, 'admin', 'CPM_RATE_UPSERT', 'country_cpm_rate', code, `$${rateObj.cpmRate}`).catch(() => {});
                setNewCode('');
                setNewName('');
                await onRefresh();
                onNotify('success', `Tarif CPM ${code} disimpan.`);
              } catch (err: any) {
                onNotify('error', err?.message || 'Gagal menyimpan tarif CPM.');
              }
            }}
            className="grid grid-cols-1 sm:grid-cols-4 gap-3"
          >
            <input type="text" required value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="Kode (mis: JP)" className="px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs font-mono uppercase" />
            <input type="text" required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nama Negara (mis: Japan)" className="px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs" />
            <input type="number" step="0.01" required value={newCpm} onChange={(e) => setNewCpm(e.target.value)} placeholder="CPM USD" className="px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs font-mono" />
            <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
              <Plus className="w-3.5 h-3.5" />
              <span>Simpan Tarif</span>
            </button>
          </form>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                <th className="py-3 px-4">Negara</th>
                <th className="py-3 px-4 text-right">CPM (USD)</th>
                <th className="py-3 px-4 text-right">CPC (USD)</th>
                <th className="py-3 px-4 text-right">Mobile Mult.</th>
                <th className="py-3 px-4 text-right">Desktop Mult.</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {cpmRates.map((r) => (
                <tr key={r.countryCode} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                  <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">{r.countryName} ({r.countryCode})</td>
                  <td className="py-3 px-4 text-right font-mono">${Number(r.cpmRate).toFixed(2)}</td>
                  <td className="py-3 px-4 text-right font-mono">${Number(r.cpcRate || 0).toFixed(3)}</td>
                  <td className="py-3 px-4 text-right font-mono">{Number(r.mobileMultiplier || 1).toFixed(2)}x</td>
                  <td className="py-3 px-4 text-right font-mono">{Number(r.desktopMultiplier || 1).toFixed(2)}x</td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingRate({
                          ...r,
                          cpmRate: Number.isFinite(Number(r.cpmRate)) ? Number(r.cpmRate) : 0,
                          cpcRate: Number.isFinite(Number(r.cpcRate)) ? Number(r.cpcRate) : 0,
                          mobileMultiplier: Number.isFinite(Number(r.mobileMultiplier)) ? Number(r.mobileMultiplier) : 1,
                          desktopMultiplier: Number.isFinite(Number(r.desktopMultiplier)) ? Number(r.desktopMultiplier) : 1,
                        })
                      }
                      className="text-blue-700 dark:text-blue-400 hover:underline font-semibold cursor-pointer"
                    >
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {editingRate && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!requireFirebaseAdmin()) return;
                try {
                  const rateObj: CountryCpmRate = {
                    ...editingRate,
                    updatedAt: new Date().toISOString(),
                  };
                  const headers = await getAdminAuthHeaders();
                  if (adminToken && !headers['x-admin-token']) headers['x-admin-token'] = adminToken;
                  const resp = await fetch('/api/admin/cpm-rates', {
                    method: 'PUT',
                    headers,
                    body: JSON.stringify({ rates: [rateObj] }),
                  });
                  const json = await resp.json().catch(() => null);
                  if (!resp.ok) throw new Error(json?.error || 'Gagal memperbarui tarif CPM.');
                  await writeAuditLog(adminUid, 'admin', 'CPM_RATE_UPDATED', 'country_cpm_rate', editingRate.countryCode, `$${editingRate.cpmRate}`).catch(() => {});
                  setEditingRate(null);
                  await onRefresh();
                  onNotify('success', 'Tarif CPM diperbarui.');
                } catch (err: any) {
                  onNotify('error', err?.message || 'Gagal memperbarui tarif CPM.');
                }
              }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-sm w-full p-6 space-y-4"
            >
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Edit Tarif {editingRate.countryName}</h3>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">CPM Rate (USD)</label>
                <input type="number" step="0.01" value={editingRate.cpmRate ?? 0} onChange={(e) => setEditingRate({ ...editingRate, cpmRate: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">CPC Rate (USD)</label>
                <input type="number" step="0.001" value={editingRate.cpcRate ?? 0} onChange={(e) => setEditingRate({ ...editingRate, cpcRate: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Mobile Mult.</label>
                  <input type="number" step="0.05" value={editingRate.mobileMultiplier ?? 1} onChange={(e) => setEditingRate({ ...editingRate, mobileMultiplier: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Desktop Mult.</label>
                  <input type="number" step="0.05" value={editingRate.desktopMultiplier ?? 1} onChange={(e) => setEditingRate({ ...editingRate, desktopMultiplier: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono" />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditingRate(null)} className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">Batal</button>
                <button type="submit" className="px-4 py-2 bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer">Simpan</button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // --- H. WITHDRAWAL MANAGEMENT ---
  if (tab === 'withdrawals') {
    const processWithdrawal = async (
      wd: Withdrawal,
      nextStatus: 'approved' | 'paid' | 'rejected' | 'refunded',
      rUrl = '',
      note = ''
    ) => {
      if (!requireFirebaseAdmin()) return;
      try {
        const now = new Date().toISOString();
        const cleanNote = note.trim();
        const ok = await onRunServerAction?.('withdrawal_status', {
          id: wd.id,
          withdrawal: {
            ...wd,
            status: nextStatus,
            ...(rUrl ? { receiptUrl: rUrl } : {}),
            ...(cleanNote ? { adminNote: cleanNote } : {}),
            balanceReturned: nextStatus === 'refunded',
            updatedAt: now,
          },
          status: nextStatus,
          receiptUrl: rUrl,
          adminNote: cleanNote,
          balanceReturned: nextStatus === 'refunded',
        });
        if (ok === false) {
          throw new Error('Gagal memperbarui status penarikan di server.');
        }

        await onRefresh();
        const label =
          nextStatus === 'paid'
            ? 'DIBAYARKAN'
            : nextStatus === 'approved'
            ? 'DISETUJUI'
            : nextStatus === 'refunded'
            ? 'DIKEMBALIKAN KE SALDO'
            : 'DITOLAK';
        onNotify('success', `Penarikan ${wd.id} diperbarui menjadi ${label}.`);
      } catch (err: any) {
        onNotify('error', err?.message || 'Gagal memproses penarikan.');
      }
    };

    const processTopup = async (tp: AdvertiserTopup, nextStatus: 'paid' | 'rejected') => {
      if (!requireFirebaseAdmin()) return;
      try {
        const now = new Date().toISOString();
        const adminNoteVal =
          nextStatus === 'paid'
            ? 'Pembayaran terverifikasi & saldo iklan dikreditkan.'
            : 'Pembayaran top-up ditolak oleh Admin.';
        const ownerUser = users.find((u) => u.uid === tp.userId);
        const ok = await onRunServerAction?.('topup_status', {
          id: tp.id,
          status: nextStatus,
          adminNote: adminNoteVal,
          topup: {
            ...tp,
            status: nextStatus,
            adminNote: adminNoteVal,
            email: (tp as any).email || ownerUser?.email || '',
            fullName: (tp as any).fullName || ownerUser?.fullName || '',
            username: (tp as any).username || ownerUser?.username || '',
            updatedAt: now,
          },
        });
        if (ok === false) {
          throw new Error('Gagal memperbarui top-up advertiser di server.');
        }

        await onRefresh();
        onNotify(
          nextStatus === 'paid' ? 'success' : 'info',
          nextStatus === 'paid'
            ? `Top-up ${tp.id} disetujui. Saldo iklan +${formatUsdClean(tp.amountUsd)} dikreditkan.`
            : `Top-up ${tp.id} ditolak.`
        );
      } catch (err: any) {
        onNotify('error', err?.message || 'Gagal memproses top-up advertiser.');
      }
    };

    return (
      <div className="space-y-8">
        <div className="space-y-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Withdrawal Management</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Minimum: {formatIdr(settings.minWithdrawalIdr)} · Jadwal: {settings.payoutScheduleDays}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {withdrawals.length === 0 ? (
              <p className="p-6 text-sm text-slate-500 dark:text-slate-400">Belum ada permintaan penarikan dana.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                      <th className="py-3 px-4">ID / User</th>
                      <th className="py-3 px-4">Metode &amp; Rekening</th>
                      <th className="py-3 px-4 text-right">Nominal</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Aksi Admin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {withdrawals.map((w) => {
                      const wdOwner = users.find((u) => u.uid === w.userId);
                      const ownerKycVerified = Boolean(
                        wdOwner?.identityVerified || wdOwner?.identityVerificationStatus === 'approved' || w.kycVerificationId
                      );
                      return (
                      <tr key={w.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                        <td className="py-3 px-4 font-mono">
                          <p className="font-semibold text-slate-900 dark:text-white flex items-center gap-1">
                            <span>{w.id}</span>
                            {ownerKycVerified && (
                              <VerificationBadge
                                user={wdOwner || { fullName: w.accountName, role: 'publisher', identityVerified: true }}
                                alwaysShow
                                size="xs"
                              />
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {wdOwner ? `@${wdOwner.username}` : `${w.userId.slice(0, 12)}...`} ·{' '}
                            <span className={ownerKycVerified ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-red-700 dark:text-red-400 font-semibold'}>
                              {ownerKycVerified ? 'KYC Terverifikasi' : 'Belum KYC'}
                            </span>
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900 dark:text-white">{w.method}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">{w.accountName} · {w.accountNumber}</p>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {formatUsdClean(w.amount)}
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">{formatIdr(w.amountIdr)}</p>
                        </td>
                        <td className="py-3 px-4 font-semibold uppercase text-slate-800 dark:text-slate-200">
                          {w.status === 'refunded' || w.balanceReturned
                            ? 'DIKEMBALIKAN'
                            : w.status === 'paid'
                            ? 'DIBAYARKAN'
                            : w.status === 'approved'
                            ? 'DISETUJUI'
                            : w.status === 'rejected'
                            ? 'DITOLAK'
                            : w.status}
                        </td>
                        <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                          {(w.status === 'pending' || w.status === 'approved') && (
                            <>
                              {w.status === 'pending' && (
                                <button
                                  type="button"
                                  onClick={() => processWithdrawal(w, 'approved', '', 'Penarikan disetujui & dijadwalkan untuk transfer.')}
                                  className="text-blue-700 dark:text-blue-400 hover:underline font-semibold cursor-pointer"
                                >
                                  Approve
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setWdActionModal({ wd: w, action: 'paid' });
                                  setReceiptUrl('');
                                  setAdminNote('Transfer berhasil diproses ke rekening tujuan.');
                                }}
                                className="text-emerald-700 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                              >
                                Mark Paid
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setWdActionModal({ wd: w, action: 'refunded' });
                                  setReceiptUrl('');
                                  setAdminNote('Dana dikembalikan ke saldo tersedia Publisher.');
                                }}
                                className="text-amber-700 dark:text-amber-400 hover:underline font-semibold cursor-pointer"
                              >
                                Kembalikan
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setWdActionModal({ wd: w, action: 'rejected' });
                                  setReceiptUrl('');
                                  setAdminNote('Penarikan ditolak karena tidak memenuhi syarat verifikasi.');
                                }}
                                className="text-red-700 dark:text-red-400 hover:underline font-semibold cursor-pointer"
                              >
                                Reject
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Advertiser Top-Up Balance Queue */}
        <div className="space-y-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Antrean Top-Up Saldo Advertiser ({topups.length})</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Verifikasi pembayaran top-up Midtrans, Xendit, Transfer Bank, atau PayPal untuk mengkreditkan Saldo Iklan pengguna.
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {topups.length === 0 ? (
              <p className="p-6 text-sm text-slate-500 dark:text-slate-400">Belum ada permintaan top-up saldo advertiser.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                      <th className="py-3 px-4">Invoice / Advertiser</th>
                      <th className="py-3 px-4">Metode &amp; Kanal</th>
                      <th className="py-3 px-4 text-right">Nominal</th>
                      <th className="py-3 px-4">Referensi Bayar</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Aksi Admin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {topups.map((tp) => {
                      const owner = users.find((u) => u.uid === tp.userId);
                      return (
                        <tr key={tp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                          <td className="py-3 px-4">
                            <p className="font-mono font-semibold text-slate-900 dark:text-white">{tp.id}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {owner ? owner.fullName : tp.userId.slice(0, 12)}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900 dark:text-white uppercase">{tp.method}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">{tp.channel}</p>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            <p className="font-semibold text-slate-900 dark:text-white">{formatIdr(tp.amountIdr)}</p>
                            <p className="text-[11px] text-emerald-700 dark:text-emerald-400">+{formatUsdClean(tp.amountUsd)}</p>
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                            {tp.referenceCode || '-'}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`font-semibold uppercase ${
                                tp.status === 'paid'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : tp.status === 'rejected'
                                  ? 'text-red-700 dark:text-red-400'
                                  : tp.status === 'awaiting_verification'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-blue-700 dark:text-blue-400'
                              }`}
                            >
                              {tp.status.replace('_', ' ')}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                            {(tp.status === 'pending' || tp.status === 'awaiting_verification') && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => processTopup(tp, 'paid')}
                                  className="text-emerald-700 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                                >
                                  Approve &amp; Kredit Saldo
                                </button>
                                <button
                                  type="button"
                                  onClick={() => processTopup(tp, 'rejected')}
                                  className="text-red-700 dark:text-red-400 hover:underline font-semibold cursor-pointer"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {wdActionModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await processWithdrawal(wdActionModal.wd, wdActionModal.action, receiptUrl.trim(), adminNote.trim());
                setWdActionModal(null);
              }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-md w-full p-6 space-y-4"
            >
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {wdActionModal.action === 'paid'
                  ? 'Tandai Pembayaran Selesai'
                  : wdActionModal.action === 'refunded'
                  ? 'Kembalikan Dana ke Saldo Publisher'
                  : 'Tolak Permintaan Penarikan'}
              </h3>
              {wdActionModal.action === 'paid' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">URL Bukti Transfer (Opsional)</label>
                  <input type="url" value={receiptUrl} onChange={(e) => setReceiptUrl(e.target.value)} placeholder="https://..." className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm" />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Catatan Admin (tampil di Bukti Pembayaran)</label>
                <input type="text" required value={adminNote} onChange={(e) => setAdminNote(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm" />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setWdActionModal(null)} className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">Batal</button>
                <button type="submit" className="px-4 py-2 bg-slate-900 dark:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer">Konfirmasi</button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // --- I. WEBSITE MANAGEMENT ---
  if (tab === 'websites') {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Website Management ({websites.length})</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Verifikasi, tolak, atau hapus website publisher serta kelola domain terlarang.</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {websites.length === 0 ? (
            <p className="p-6 text-sm text-slate-500 dark:text-slate-400">Belum ada website terdaftar.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {websites.map((w) => (
                <div key={w.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
                  <div className="space-y-1 flex-1">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{w.name} ({w.domain})</p>
                    <p className="font-mono text-slate-500 dark:text-slate-400">
                      {w.url} · Owner: {w.userId.slice(0, 10)}... · Status:{' '}
                      <span
                        className={
                          w.verificationStatus === 'verified'
                            ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                            : w.verificationStatus === 'suspended' || w.verificationStatus === 'rejected'
                            ? 'text-red-600 dark:text-red-400 font-bold'
                            : 'text-amber-600 dark:text-amber-400 font-bold'
                        }
                      >
                        {w.verificationStatus === 'verified' ? 'APPROVED' : w.verificationStatus.toUpperCase()}
                      </span>
                      {w.category ? ` · Kategori: ${w.category}` : ''}
                    </p>
                    {w.rejectionReason && (
                      <p className="text-red-700 dark:text-red-400 font-medium">
                        Catatan Moderasi: {w.rejectionReason}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <input
                      type="text"
                      value={String(siteRejectReasons[w.id] ?? w.rejectionReason ?? '')}
                      onChange={(e) => setSiteRejectReasons({ ...siteRejectReasons, [w.id]: e.target.value })}
                      placeholder="Alasan penolakan / suspend..."
                      className="w-56 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-md text-xs"
                    />
                    <a href={w.url} target="_blank" rel="noopener noreferrer" className="p-1.5 border border-slate-200 dark:border-slate-700 rounded-md text-slate-600 dark:text-slate-300">
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!requireFirebaseAdmin()) return;
                        try {
                          await onRunServerAction?.('website_status', {
                            id: w.id,
                            verificationStatus: 'verified',
                            rejectionReason: '',
                          });
                          await onRefresh();
                          onNotify('success', `Domain ${w.domain} disetujui (Approved).`);
                        } catch (err: any) {
                          onNotify('error', err?.message || 'Gagal memverifikasi domain.');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-700 text-white rounded-md font-semibold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!requireFirebaseAdmin()) return;
                        const reason =
                          (siteRejectReasons[w.id] ?? w.rejectionReason ?? '').trim() ||
                          'Konten atau verifikasi kepemilikan domain belum memenuhi ketentuan jaringan.';
                        try {
                          await onRunServerAction?.('website_status', {
                            id: w.id,
                            verificationStatus: 'rejected',
                            rejectionReason: reason,
                          });
                          await onRefresh();
                          onNotify('info', `Domain ${w.domain} ditolak.`);
                        } catch (err: any) {
                          onNotify('error', err?.message || 'Gagal menolak domain.');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 rounded-md font-semibold cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!requireFirebaseAdmin()) return;
                        const reason =
                          (siteRejectReasons[w.id] ?? w.rejectionReason ?? '').trim() ||
                          'Domain ditangguhkan sementara oleh Admin karena pelanggaran kebijakan.';
                        try {
                          await onRunServerAction?.('website_status', {
                            id: w.id,
                            verificationStatus: 'suspended',
                            rejectionReason: reason,
                          });
                          await onRefresh();
                          onNotify('info', `Domain ${w.domain} ditangguhkan (Suspended).`);
                        } catch (err: any) {
                          onNotify('error', err?.message || 'Gagal menangguhkan domain.');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 rounded-md font-semibold cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Suspend</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!requireFirebaseAdmin()) return;
                        try {
                          await onRunServerAction?.('delete_website', { id: w.id });
                          await onRefresh();
                        } catch (err: any) {
                          onNotify('error', err?.message || 'Gagal menghapus domain.');
                        }
                      }}
                      className="p-1.5 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 rounded-md cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // --- J. ANALYTICS, SUPPORT TICKETS & LIVE CHAT INBOX ---
  if (tab === 'analytics') {
    return (
      <AdminSupportWorkspaces
        clicks={clicks}
        users={users}
        tickets={tickets}
        isFirebaseAdmin={isFirebaseAdmin}
        adminToken={adminToken}
        onRefresh={onRefresh}
        onTicketUpdated={onTicketUpdated}
        onNotify={onNotify}
      />
    );
  }

  // --- K. NOTIFICATION MANAGEMENT ---
  if (tab === 'notifications') {
    return (
      <div className="space-y-6 max-w-2xl">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Notification Management</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Kirim pengumuman global, maintenance notice, atau peringatan akun spesifik.</p>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const id = generateId('ntf');
              const targetUid = notifTarget.trim() || 'all';
              const createdAt = new Date().toISOString();
              const cleanTitle = notifTitle.trim();
              const cleanMessage = notifMessage.trim();

              const serverOk = await onRunServerAction?.('send_notification', {
                id,
                userId: targetUid,
                type: notifType,
                title: cleanTitle,
                message: cleanMessage,
                createdAt,
              });

              if (!serverOk) {
                requireFirebaseAdmin();
                return;
              }

              setNotifTitle('');
              setNotifMessage('');
              onNotify('success', 'Notifikasi berhasil dikirim secara real-time.');
            } catch (err: any) {
              onNotify('error', err?.message || 'Gagal mengirim notifikasi.');
            }
          }}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Target Penerima (all atau UID)</label>
              <input type="text" value={notifTarget} onChange={(e) => setNotifTarget(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Jenis Notifikasi</label>
              <select value={notifType} onChange={(e) => setNotifType(e.target.value as any)} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100">
                <option value="announcement">Announcement</option>
                <option value="maintenance">Maintenance Notice</option>
                <option value="payment">Payment Notification</option>
                <option value="withdrawal">Withdrawal Notification</option>
                <option value="campaign">Campaign Notification</option>
                <option value="warning">Account Warning</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Judul</label>
            <input type="text" required value={notifTitle} onChange={(e) => setNotifTitle(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Isi Pesan</label>
            <textarea rows={3} required value={notifMessage} onChange={(e) => setNotifMessage(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm" />
          </div>
          <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
            <Send className="w-3.5 h-3.5" />
            <span>Kirim Notifikasi</span>
          </button>
        </form>
      </div>
    );
  }

  // --- L & M: WEBSITE SETTINGS & SYSTEM SETTINGS ---
  const persistSettings = async (next: PlatformSettings, auditAction = 'PLATFORM_SETTINGS_UPDATED', details = 'Updated global settings') => {
    const updated: PlatformSettings = { ...next, id: 'public', updatedAt: new Date().toISOString() };
    if (onSaveSettingsServer) {
      const ok = await onSaveSettingsServer(updated);
      if (ok) {
        await writeAuditLog(adminUid, 'admin', auditAction, 'admin_settings', 'public', details).catch(() => {});
        return true;
      }
    }
    requireFirebaseAdmin();
    return false;
  };

  const currentBankAccounts: BankTransferAccount[] = Array.isArray(formSettings.advertiserBankAccounts)
    ? formSettings.advertiserBankAccounts
    : DEFAULT_BANK_TRANSFER_ACCOUNTS;

  const handleSaveBankAccountsOnly = async (
    nextAccounts: BankTransferAccount[],
    nextEnabled = formSettings.bankTransferEnabled ?? true,
    successMsg = 'Pengaturan rekening Transfer Bank untuk Top-Up Advertiser berhasil disimpan.'
  ) => {
    setSavingBankAccounts(true);
    try {
      const nextSettings: PlatformSettings = {
        ...formSettings,
        bankTransferEnabled: nextEnabled,
        advertiserBankAccounts: nextAccounts,
      };
      setFormSettings(nextSettings);
      const saved = await persistSettings(
        nextSettings,
        'BANK_TRANSFER_SETTINGS_UPDATED',
        `enabled=${nextEnabled} accounts=${nextAccounts.length}`
      );
      if (!saved) return false;
      await onRefresh();
      onNotify('success', successMsg);
      return true;
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan rekening Transfer Bank.');
      return false;
    } finally {
      setSavingBankAccounts(false);
    }
  };

  const handleAddBankAccount = async () => {
    const bankName = newBankName.trim();
    const accountNumber = newBankAccountNumber.trim();
    const accountHolder = newBankAccountHolder.trim();
    if (!bankName || !accountNumber || !accountHolder) {
      onNotify('error', 'Harap lengkapi Nama Bank, Nomor Rekening Bank, dan Nama Penerima.');
      return;
    }
    const newEntry: BankTransferAccount = {
      id: generateId('bank'),
      bankName,
      accountNumber,
      accountHolder,
      enabled: true,
    };
    const nextAccounts = [...currentBankAccounts, newEntry];
    const ok = await handleSaveBankAccountsOnly(
      nextAccounts,
      formSettings.bankTransferEnabled ?? true,
      `Rekening ${bankName} (${accountNumber}) a.n. ${accountHolder} ditambahkan & disimpan.`
    );
    if (ok) {
      setNewBankName('');
      setNewBankAccountNumber('');
      setNewBankAccountHolder('');
    }
  };

  const handleSaveSeoOnly = async () => {
    setSavingSeo(true);
    try {
      const saved = await persistSettings(
        formSettings,
        'SEO_METADATA_UPDATED',
        `seoTitle="${formSettings.seoTitle}" canonical="${formSettings.canonicalUrl || formSettings.siteUrl}"`
      );
      if (!saved) return;
      await onRefresh();
      onNotify('success', 'Metadata SEO Global, Canonical URL, OpenGraph & Twitter Card berhasil disimpan.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan pengaturan SEO global.');
    } finally {
      setSavingSeo(false);
    }
  };

  const executeSaveAuthSettings = async () => {
    setAuthConfirmModalOpen(false);
    setSavingAuthSettings(true);
    setAuthSaveFeedback(null);
    try {
      const nextSettings: PlatformSettings = {
        ...formSettings,
        authGoogleLoginEnabled: formSettings.authGoogleLoginEnabled !== false,
        authGoogleRegisterEnabled: formSettings.authGoogleRegisterEnabled !== false,
        authEmailLoginEnabled: formSettings.authEmailLoginEnabled !== false,
        authEmailRegisterEnabled: formSettings.authEmailRegisterEnabled !== false,
      };
      setFormSettings(nextSettings);
      const saved = await persistSettings(
        nextSettings,
        'AUTH_METHODS_SETTINGS_UPDATED',
        `googleLogin=${nextSettings.authGoogleLoginEnabled} googleRegister=${nextSettings.authGoogleRegisterEnabled} emailLogin=${nextSettings.authEmailLoginEnabled} emailRegister=${nextSettings.authEmailRegisterEnabled}`
      );
      if (!saved) {
        setAuthSaveFeedback({
          type: 'error',
          text: 'Gagal menyimpan pengaturan metode autentikasi. Pastikan sesi Admin masih aktif.',
        });
        return;
      }
      await onRefresh();
      const msg = 'Pengaturan metode autentikasi Login & Register berhasil disimpan dan langsung aktif.';
      setAuthSaveFeedback({ type: 'success', text: msg });
      onNotify('success', msg);
    } catch (err: any) {
      const msg = err?.message || 'Gagal menyimpan pengaturan metode autentikasi.';
      setAuthSaveFeedback({ type: 'error', text: msg });
      onNotify('error', msg);
    } finally {
      setSavingAuthSettings(false);
    }
  };

  const handleRequestSaveAuthSettings = () => {
    const googleLoginOn = formSettings.authGoogleLoginEnabled !== false;
    const googleRegisterOn = formSettings.authGoogleRegisterEnabled !== false;
    const emailLoginOn = formSettings.authEmailLoginEnabled !== false;
    const emailRegisterOn = formSettings.authEmailRegisterEnabled !== false;
    if ((!googleLoginOn && !emailLoginOn) || (!googleRegisterOn && !emailRegisterOn)) {
      setAuthConfirmModalOpen(true);
      return;
    }
    void executeSaveAuthSettings();
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      let nextSettings: PlatformSettings = { ...formSettings };
      const hasDraft = Boolean(
        newBankName.trim() || newBankAccountNumber.trim() || newBankAccountHolder.trim()
      );
      if (hasDraft) {
        if (!newBankName.trim() || !newBankAccountNumber.trim() || !newBankAccountHolder.trim()) {
          onNotify('error', 'Lengkapi Nama Bank, Nomor Rekening, dan Nama Penerima sebelum menyimpan, atau kosongkan input draf bank.');
          return;
        }
        const draftEntry: BankTransferAccount = {
          id: generateId('bank'),
          bankName: newBankName.trim(),
          accountNumber: newBankAccountNumber.trim(),
          accountHolder: newBankAccountHolder.trim(),
          enabled: true,
        };
        nextSettings = {
          ...nextSettings,
          advertiserBankAccounts: [...currentBankAccounts, draftEntry],
        };
        setFormSettings(nextSettings);
        setNewBankName('');
        setNewBankAccountNumber('');
        setNewBankAccountHolder('');
      }
      const saved = await persistSettings(nextSettings);
      if (!saved) return;
      await onRefresh();
      onNotify('success', 'Pengaturan website, pembayaran Transfer Bank, & sistem berhasil disimpan.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan pengaturan website.');
    }
  };

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      settings: formSettings,
      cpmRates,
      usersCount: users.length,
      campaigns,
      withdrawals,
      websites,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shortlinku-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderAutoModerationCard = (standaloneSave = false) => (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Sistem Suspend &amp; Banned Otomatis (Anti-Pelanggaran)</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Otomatis menangguhkan atau memblokir akun jika terbukti melakukan pelanggaran (bot traffic, klik palsu, atau URL phishing/terlarang).
          </p>
        </div>
        <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={Boolean(formSettings.autoModerationEnabled)}
            onChange={(e) => setFormSettings({ ...formSettings, autoModerationEnabled: e.target.checked })}
          />
          <span>{formSettings.autoModerationEnabled ? 'Sistem Aktif' : 'Sistem Nonaktif'}</span>
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Auto Suspend */}
        <div className="border border-amber-200 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/30 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-amber-900 dark:text-amber-300">Auto-Suspend Otomatis</span>
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(formSettings.autoSuspendEnabled)}
                onChange={(e) => setFormSettings({ ...formSettings, autoSuspendEnabled: e.target.checked })}
              />
              <span>{formSettings.autoSuspendEnabled ? 'Aktif' : 'Nonaktif'}</span>
            </label>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Masa Suspend Otomatis</label>
            <div className="grid grid-cols-3 gap-1.5">
              {([7, 14, 30] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setFormSettings({ ...formSettings, autoSuspendDays: d })}
                  className={`py-1.5 rounded-md text-xs font-semibold border cursor-pointer ${
                    formSettings.autoSuspendDays === d
                      ? 'bg-amber-600 border-amber-700 text-white'
                      : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {d} Hari
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
              Ambang Pelanggaran Suspend (x pelanggaran)
            </label>
            <input
              type="number"
              min={1}
              max={100}
              value={formSettings.autoSuspendViolationThreshold ?? 5}
              onChange={(e) =>
                setFormSettings({ ...formSettings, autoSuspendViolationThreshold: Math.max(1, Number(e.target.value) || 1) })
              }
              className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        {/* Auto Ban */}
        <div className="border border-red-200 dark:border-red-800 bg-red-50/40 dark:bg-red-950/30 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-red-900 dark:text-red-300">Auto-Banned Otomatis</span>
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-900 dark:text-red-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(formSettings.autoBanEnabled)}
                onChange={(e) => setFormSettings({ ...formSettings, autoBanEnabled: e.target.checked })}
              />
              <span>{formSettings.autoBanEnabled ? 'Aktif' : 'Nonaktif'}</span>
            </label>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Mode Banned Otomatis</label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setFormSettings({ ...formSettings, autoBanMode: 'temporary' })}
                className={`py-1.5 rounded-md text-xs font-semibold border cursor-pointer ${
                  formSettings.autoBanMode === 'temporary'
                    ? 'bg-red-600 border-red-700 text-white'
                    : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                Banned Sementara
              </button>
              <button
                type="button"
                onClick={() => setFormSettings({ ...formSettings, autoBanMode: 'permanent' })}
                className={`py-1.5 rounded-md text-xs font-semibold border cursor-pointer ${
                  formSettings.autoBanMode === 'permanent'
                    ? 'bg-red-800 border-red-900 text-white'
                    : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                Banned Permanen
              </button>
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
              Ambang Pelanggaran Banned (x pelanggaran)
            </label>
            <input
              type="number"
              min={2}
              max={200}
              value={formSettings.autoBanViolationThreshold ?? 12}
              onChange={(e) =>
                setFormSettings({ ...formSettings, autoBanViolationThreshold: Math.max(2, Number(e.target.value) || 2) })
              }
              className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
      </div>

      {/* Persetujuan Verifikasi Identitas (KYC) Otomatis oleh Sistem */}
      <div className="border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/30 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold text-blue-950 dark:text-blue-200">Persetujuan Verifikasi Identitas (KYC) Otomatis oleh Sistem</p>
          <p className="text-[11px] text-blue-900/80 dark:text-blue-300/90 mt-0.5">
            Jika aktif, sistem otomatis menyetujui atau menolak pengajuan KTP + scan wajah saat lolos validasi; jika nonaktif, seluruh permintaan masuk antrean review Admin. Admin tetap dapat meninjau atau mengubah keputusan kapan saja.
          </p>
        </div>
        <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-xs font-semibold text-blue-950 dark:text-blue-200 cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={Boolean(formSettings.autoKycApprovalEnabled ?? true)}
            onChange={(e) => setFormSettings({ ...formSettings, autoKycApprovalEnabled: e.target.checked })}
          />
          <span>{(formSettings.autoKycApprovalEnabled ?? true) ? 'Otomatis Sistem Aktif' : 'Manual Admin Saja'}</span>
        </label>
      </div>

      {standaloneSave && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={async () => {
              try {
                const saved = await persistSettings(
                  formSettings,
                  'AUTO_MODERATION_UPDATED',
                  `autoMod=${formSettings.autoModerationEnabled} suspend=${formSettings.autoSuspendEnabled}(${formSettings.autoSuspendDays}d) ban=${formSettings.autoBanEnabled}(${formSettings.autoBanMode})`
                );
                if (!saved) return;
                await onRefresh();
                onNotify('success', 'Pengaturan sistem Suspend & Banned otomatis disimpan.');
              } catch (err: any) {
                onNotify('error', err?.message || 'Gagal menyimpan pengaturan moderasi.');
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Simpan Aturan Moderasi Otomatis</span>
          </button>
        </div>
      )}
    </div>
  );

  const toPublicClientEmailOrigin = (rawUrl: string) => {
    const clean = String(rawUrl || '').trim().replace(/\/+$/, '');
    if (!clean) return 'https://shortlinku.app';
    try {
      const parsed = new URL(clean);
      if (parsed.hostname.toLowerCase().startsWith('ais-dev-')) {
        parsed.protocol = 'https:';
        parsed.hostname = parsed.hostname.replace(/^ais-dev-/i, 'ais-pre-');
        return parsed.toString().replace(/\/+$/, '');
      }
      return parsed.toString().replace(/\/+$/, '');
    } catch {
      return clean;
    }
  };

  const resolveEditorAssetUrl = (u: string | undefined, fallbackPath: string) => {
    const rawOrigin = activePublicBaseUrl || (typeof window !== 'undefined' ? window.location.origin : 'https://shortlinku.app');
    const cleanBase = toPublicClientEmailOrigin(rawOrigin);
    const clean = String(u || '').trim();
    if (!clean) return `${cleanBase}${fallbackPath}`;
    if (/^\//.test(clean) && !clean.startsWith('//')) return `${cleanBase}${clean}`;
    try {
      const parsed = new URL(clean);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return `${cleanBase}${fallbackPath}`;
      const h = parsed.hostname.toLowerCase();
      if (
        (h === 'localhost' ||
          h === '127.0.0.1' ||
          h === '0.0.0.0' ||
          h === 'shortlinku.app' ||
          h === 'www.shortlinku.app' ||
          h.startsWith('ais-dev-')) &&
        parsed.pathname.startsWith('/email-assets/')
      ) {
        return `${cleanBase}${parsed.pathname}${parsed.search}`;
      }
      if (h.startsWith('ais-dev-')) {
        parsed.protocol = 'https:';
        parsed.hostname = parsed.hostname.replace(/^ais-dev-/i, 'ais-pre-');
      }
      return parsed.toString();
    } catch {
      return `${cleanBase}${fallbackPath}`;
    }
  };

  const renderEmailTemplatePreviewHtml = (type: EmailTemplateType) => {
    if (serverPreview && serverPreview.key === type && serverPreview.html) {
      return { renderedSubject: serverPreview.subject, srcDoc: serverPreview.html };
    }
    const meta = EMAIL_TEMPLATE_META_MAP[type];
    const tpl = emailTemplates[type] || defaultEmailTemplates[type] || FALLBACK_EMAIL_TEMPLATES[type];
    const origin = toPublicClientEmailOrigin(
      activePublicBaseUrl || (typeof window !== 'undefined' ? window.location.origin : 'https://shortlinku.app')
    );
    const baseVars = buildSampleTemplateVariables(
      origin,
      formSettings.siteName || 'SHORTLINKU',
      formSettings.contactEmail || 'support@shortlinku.app'
    );
    const design = tpl?.designConfig || {};
    const defaultCtaForType = isPasswordResetTemplateKey(type)
      ? resolvePasswordResetCtaWithToken(design.ctaUrl, origin, baseVars.resetToken, baseVars.resetUrl)
      : isPasswordChangedTemplateKey(type)
      ? design.ctaUrl && !/\/(reset-password|pengaturan-akun|login)\b/i.test(design.ctaUrl)
        ? design.ctaUrl
        : `${origin}/contact`
      : design.ctaUrl || `${origin}${meta.defaultCtaPath}`;
    const useGlobalBranding = emailBranding.applyGlobally !== false;
    const effectiveLogoCandidate = useGlobalBranding
      ? emailBranding.logoUrl || design.logoUrl
      : design.logoUrl || emailBranding.logoUrl;
    const effectiveBannerCandidate = useGlobalBranding
      ? emailBranding.bannerUrl || design.bannerUrl
      : design.bannerUrl || emailBranding.bannerUrl;
    const rawFooter = design.footerText || emailBranding.footerText || baseVars.footerText;
    const yearStr = String(new Date().getFullYear());
    const resolvedSite = formSettings.siteName || 'SHORTLINKU';
    const sampleVars: Record<string, string> = {
      ...baseVars,
      role: meta.roleGroup.toUpperCase(),
      logoUrl: resolveEditorAssetUrl(effectiveLogoCandidate, `/email-assets/${EMAIL_WELCOME_LOGO_FILE}`),
      bannerUrl: resolveEditorAssetUrl(effectiveBannerCandidate, '/email-assets/banner-welcome-publisher.png'),
      primaryColor: design.primaryColor || emailBranding.primaryColor || meta.primaryColor || '#2563eb',
      footerText: String(rawFooter)
        .replace(/\{\{\s*year\s*\}\}/g, yearStr)
        .replace(/\{\{\s*siteName\s*\}\}/g, resolvedSite),
      ctaText: design.ctaText || meta.defaultCtaText,
      ctaUrl: defaultCtaForType,
      ...(isPasswordResetTemplateKey(type) ? { resetUrl: defaultCtaForType } : {}),
      loginUrl: design.ctaUrl && type === 'welcome' ? design.ctaUrl : baseVars.loginUrl,
      dashboardUrl: design.ctaUrl || baseVars.dashboardUrl,
    };
    const escapeHtml = (v: string) =>
      String(v || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    const resolveAssetUrl = (u: string) => {
      const clean = String(u || '').trim();
      if (!clean) return origin;
      if (/^\//.test(clean) && !clean.startsWith('//')) return `${origin}${clean}`;
      if (/^(https?:|mailto:)/i.test(clean)) return clean;
      return origin;
    };
    const urlKeys = new Set([
      'logoUrl',
      'bannerUrl',
      'ctaUrl',
      'loginUrl',
      'dashboardUrl',
      'activationUrl',
      'resetUrl',
      'securityUrl',
      'billingUrl',
      'receiptUrl',
      'helpUrl',
      'privacyUrl',
      'termsUrl',
      'preferencesUrl',
      'unsubscribeUrl',
      'destinationUrl',
      'shortUrl',
      'originalUrl',
    ]);
    const renderedSubject = String(tpl?.subject || '').replace(
      /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g,
      (_, k) => sampleVars[k] ?? ''
    );
    const renderedBody = String(tpl?.html || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k) => {
      const val = sampleVars[k] ?? '';
      if (urlKeys.has(k)) return escapeHtml(resolveAssetUrl(val));
      if (k === 'primaryColor') return /^#[0-9a-fA-F]{6}$/.test(val) ? val : '#2563eb';
      return escapeHtml(val);
    });
    const srcDoc = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><style>body{margin:0;padding:14px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;}@media only screen and (max-width:620px){body{padding:6px!important;}table[data-shortlinku-template-v2="1"]{width:100%!important;max-width:100%!important;}}</style></head><body>${renderedBody}</body></html>`;
    return { renderedSubject, srcDoc };
  };

  const validateClientHttpsAssetUrl = (rawVal: string, label: string): string | null => {
    const trimmed = String(rawVal || '').trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('/email-assets/')) return null;
    if (/^(data:|javascript:|vbscript:)/i.test(trimmed)) {
      return `${label} tidak boleh memakai data URI atau script. Gunakan URL HTTPS publik atau Upload Gambar.`;
    }
    try {
      const parsed = new URL(trimmed);
      const isLocalOrigin =
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
      if (parsed.protocol !== 'https:' && !isLocalOrigin) {
        return `${label} wajib menggunakan protokol HTTPS (https://...) agar tampil di inbox email.`;
      }
      return null;
    } catch {
      return `${label} harus berupa URL HTTPS yang valid (contoh: https://domain.com/logo.png).`;
    }
  };

  const uploadEmailImageFile = async (assetType: 'logo' | 'banner', file: File): Promise<string> => {
    if (!file.type.startsWith('image/')) {
      throw new Error('Pilih file gambar PNG, JPG, JPEG, atau WebP.');
    }
    if (file.size > 2 * 1024 * 1024) {
      throw new Error('Ukuran gambar maksimal 2 MB.');
    }
    if (auth.currentUser) {
      try {
        const fbRes = await uploadPublicEmailAssetToFirebaseStorage(assetType, file, file.type);
        if (fbRes?.url) {
          return fbRes.url;
        }
      } catch {
        // Fallback to server upload endpoint if Firebase Storage rules or network fail
      }
    }
    const imageData = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(file);
    });
    const headers = await getAdminAuthHeaders();
    const resp = await fetch('/api/admin/email-templates/upload-asset', {
      method: 'POST',
      headers,
      body: JSON.stringify({ assetType, imageData }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) {
      throw new Error(data?.error || 'Gagal mengunggah aset gambar.');
    }
    return String(data.assetUrl || data.url || '');
  };

  const handleVerifyEmailAssetsAnonymous = async (logoOverride?: string, bannerOverride?: string) => {
    setVerifyingAssets(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/email-templates/verify-assets', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          logoUrl: logoOverride ?? emailBranding.logoUrl,
          bannerUrl: bannerOverride ?? emailBranding.bannerUrl,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data) {
        throw new Error(data?.error || 'Gagal memverifikasi akses publik aset email.');
      }
      setAssetVerifyResult(data);
      if (data.ok) {
        onNotify('success', 'Logo dan Banner email lolos uji akses anonim HTTPS (200 OK tanpa cookie) dan siap dimuat Gmail.');
      } else {
        onNotify('info', 'Sebagian atau seluruh aset masih mengarah ke origin Preview yang memerlukan cookie. Gunakan Firebase Storage Publik atau EMAIL_ASSET_BASE_URL Production.');
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menguji akses anonim aset email.');
    } finally {
      setVerifyingAssets(false);
    }
  };

  const handleSyncAssetsToFirebaseStorage = async () => {
    if (!auth.currentUser) {
      onNotify('error', 'Login menggunakan Google/Firebase Super Admin terlebih dahulu untuk menyinkronkan aset ke Firebase Storage publik.');
      return;
    }
    setSyncingFirebaseAssets(true);
    try {
      const fetchBlobFromSameOrigin = async (pathOrUrl: string, fallbackPath: string): Promise<Blob> => {
        const tryPath = pathOrUrl.startsWith('/') ? pathOrUrl : fallbackPath;
        const resp = await fetch(tryPath, { cache: 'no-store' });
        if (!resp.ok) throw new Error(`Gagal membaca aset lokal ${tryPath}`);
        return await resp.blob();
      };
      const logoBlob = await fetchBlobFromSameOrigin(
        `/email-assets/${EMAIL_WELCOME_LOGO_FILE}`,
        `/email-assets/${EMAIL_WELCOME_LOGO_FILE}`
      );
      const bannerBlob = await fetchBlobFromSameOrigin(
        '/email-assets/banner-welcome-publisher.png',
        '/email-assets/banner-welcome-publisher.png'
      );
      const [logoUploaded, bannerUploaded] = await Promise.all([
        uploadPublicEmailAssetToFirebaseStorage('logo', logoBlob, logoBlob.type || 'image/png', EMAIL_WELCOME_LOGO_FILE),
        uploadPublicEmailAssetToFirebaseStorage('banner', bannerBlob, bannerBlob.type || 'image/png', 'banner-welcome-publisher.png'),
      ]);
      const nextBranding: EmailBrandingConfig = {
        ...emailBranding,
        logoUrl: logoUploaded.url,
        bannerUrl: bannerUploaded.url,
        applyGlobally: true,
      };
      setEmailBranding(nextBranding);
      const headers = await getAdminAuthHeaders();
      const saveResp = await fetch('/api/admin/email-branding', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ ...nextBranding, applyToAllTemplates: true }),
      });
      const saveData = await saveResp.json().catch(() => null);
      if (!saveResp.ok || !saveData?.ok) {
        throw new Error(saveData?.error || 'Aset berhasil diunggah ke Firebase Storage, tetapi gagal disimpan ke Neon PostgreSQL.');
      }
      if (saveData?.emailBranding) setEmailBranding(saveData.emailBranding);
      if (saveData?.emailTemplates) setEmailTemplates(saveData.emailTemplates);
      setServerPreview(null);
      await handleVerifyEmailAssetsAnonymous(logoUploaded.url, bannerUploaded.url);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyinkronkan aset ke Firebase Storage publik.');
    } finally {
      setSyncingFirebaseAssets(false);
    }
  };

  const syncAssetValueInEditorState = (
    targetKey: EmailTemplateType,
    assetType: 'logo' | 'banner',
    nextUrl: string
  ) => {
    const syncGlobal = targetKey === 'welcome' || emailBranding.applyGlobally !== false;
    setEmailTemplates((prev) => {
      const nextMap = { ...prev } as AdminEmailTemplatesConfig;
      const keysToUpdate = syncGlobal ? EMAIL_TEMPLATE_KEYS : [targetKey];
      for (const k of keysToUpdate) {
        const curr = nextMap[k] || defaultEmailTemplates[k] || FALLBACK_EMAIL_TEMPLATES[k];
        const metaK = EMAIL_TEMPLATE_META_MAP[k];
        nextMap[k] = {
          ...curr,
          designConfig: {
            ...(curr.designConfig || {}),
            logoUrl:
              assetType === 'logo'
                ? nextUrl
                : curr.designConfig?.logoUrl || resolveEditorAssetUrl('', `/email-assets/${getDefaultLogoFile(k)}`),
            bannerUrl:
              assetType === 'banner'
                ? nextUrl
                : curr.designConfig?.bannerUrl || resolveEditorAssetUrl('', `/email-assets/${metaK.bannerFile}`),
          },
        };
      }
      return nextMap;
    });
    if (syncGlobal) {
      setEmailBranding((prev) => ({
        ...prev,
        ...(assetType === 'logo' ? { logoUrl: nextUrl } : { bannerUrl: nextUrl }),
      }));
    }
    setServerPreview(null);
  };

  const handleUploadTemplateAsset = async (assetType: 'logo' | 'banner', file: File | undefined) => {
    if (!file) return;
    setUploadingAsset(assetType);
    try {
      const nextUrl = await uploadEmailImageFile(assetType, file);
      syncAssetValueInEditorState(activeTemplateTab, assetType, nextUrl);
      onNotify(
        'success',
        activeTemplateTab === 'welcome'
          ? `${assetType === 'logo' ? 'Logo' : 'Banner'} Welcome Email Publisher berhasil diunggah & disinkronkan ke Branding Global. Klik Simpan Semua untuk menerapkan ke seluruh ${EMAIL_TEMPLATE_KEYS.length} template.`
          : `${assetType === 'logo' ? 'Logo' : 'Banner'} email berhasil diunggah ke URL publik HTTPS & Neon PostgreSQL. Klik Simpan Semua untuk menerapkan ke template.`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengunggah gambar email.');
    } finally {
      setUploadingAsset(null);
    }
  };

  const handleUploadGlobalBrandingAsset = async (assetType: 'logo' | 'banner', file: File | undefined) => {
    if (!file) return;
    setUploadingGlobalAsset(assetType);
    try {
      const nextUrl = await uploadEmailImageFile(assetType, file);
      setEmailBranding((prev) => ({
        ...prev,
        ...(assetType === 'logo' ? { logoUrl: nextUrl } : { bannerUrl: nextUrl }),
      }));
      if (emailBranding.applyGlobally !== false) {
        setEmailTemplates((prev) => {
          const nextMap = { ...prev } as AdminEmailTemplatesConfig;
          for (const k of EMAIL_TEMPLATE_KEYS) {
            const curr = nextMap[k] || defaultEmailTemplates[k] || FALLBACK_EMAIL_TEMPLATES[k];
            nextMap[k] = {
              ...curr,
              designConfig: {
                ...(curr.designConfig || {}),
                ...(assetType === 'logo' ? { logoUrl: nextUrl } : { bannerUrl: nextUrl }),
              },
            };
          }
          return nextMap;
        });
      }
      setServerPreview(null);
      onNotify(
        'success',
        `${assetType === 'logo' ? 'Logo Global' : 'Banner Global'} berhasil diunggah ke Neon PostgreSQL. Klik "Terapkan ke Semua ${EMAIL_TEMPLATE_KEYS.length} Template" untuk menyimpan permanen.`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengunggah aset branding global.');
    } finally {
      setUploadingGlobalAsset(null);
    }
  };

  const handleSaveGlobalEmailBranding = async (applyToAllTemplates: boolean) => {
    const logoErr = validateClientHttpsAssetUrl(emailBranding.logoUrl, 'URL Logo Header Global');
    if (logoErr) {
      onNotify('error', logoErr);
      return;
    }
    const bannerErr = validateClientHttpsAssetUrl(emailBranding.bannerUrl, 'URL Banner Hero Global');
    if (bannerErr) {
      onNotify('error', bannerErr);
      return;
    }
    setSavingBranding(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/email-branding', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          ...emailBranding,
          applyToAllTemplates,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || 'Gagal menyimpan pengaturan branding email ke Neon PostgreSQL.');
      }
      if (data?.emailBranding) setEmailBranding(data.emailBranding);
      if (data?.emailTemplates) setEmailTemplates(data.emailTemplates);
      if (data?.activePublicBaseUrl) setActivePublicBaseUrl(String(data.activePublicBaseUrl));
      setServerPreview(null);
      onNotify(
        'success',
        applyToAllTemplates
          ? `Logo, Banner & Branding Global berhasil disimpan dan diterapkan ke seluruh ${data?.appliedToAllCount || EMAIL_TEMPLATE_KEYS.length} template di Neon PostgreSQL.`
          : 'Pengaturan Branding Email Global berhasil disimpan ke Neon PostgreSQL.'
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan branding email.');
    } finally {
      setSavingBranding(false);
    }
  };

  const renderEmailTemplatesSection = () => {
    const activeMeta = EMAIL_TEMPLATE_META_MAP[activeTemplateTab] || EMAIL_TEMPLATE_META_LIST[0];
    const defaultForActive =
      defaultEmailTemplates[activeTemplateTab] || FALLBACK_EMAIL_TEMPLATES[activeTemplateTab];
    const currentTpl = emailTemplates[activeTemplateTab] || defaultForActive;
    const preview = renderEmailTemplatePreviewHtml(activeTemplateTab);
    const design = currentTpl.designConfig || {};
    const isEnabled = currentTpl.enabled !== false;

    const searchQ = templateSearch.trim().toLowerCase();
    const filteredMeta = EMAIL_TEMPLATE_META_LIST.filter((m) => {
      if (templateRoleFilter !== 'all' && m.roleGroup !== templateRoleFilter) return false;
      if (!searchQ) return true;
      return (
        m.label.toLowerCase().includes(searchQ) ||
        m.key.toLowerCase().includes(searchQ) ||
        m.section.toLowerCase().includes(searchQ) ||
        m.badge.toLowerCase().includes(searchQ) ||
        m.description.toLowerCase().includes(searchQ)
      );
    });

    const roleCounts = {
      all: EMAIL_TEMPLATE_META_LIST.length,
      publisher: EMAIL_TEMPLATE_META_LIST.filter((m) => m.roleGroup === 'publisher').length,
      advertiser: EMAIL_TEMPLATE_META_LIST.filter((m) => m.roleGroup === 'advertiser').length,
      admin: EMAIL_TEMPLATE_META_LIST.filter((m) => m.roleGroup === 'admin').length,
    };

    const roleBadgeClasses: Record<EmailTemplateRoleGroup, string> = {
      publisher: 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800',
      advertiser: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
      admin: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
    };

    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://shortlinku.app';

    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        {/* Header Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <FileCode2 className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Email Templates ({EMAIL_TEMPLATE_KEYS.length} Template HTML Otomatis SMTP — Publisher, Advertiser &amp; Admin)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Sistem email SaaS profesional lengkap tersinkron ke Neon PostgreSQL. Kelola desain visual, banner, CTA, subjek, HTML, &amp; uji kirim SMTP.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
              {(['split', 'code', 'preview'] as const).map((viewMode) => (
                <button
                  key={viewMode}
                  type="button"
                  onClick={() => setTemplateEditorView(viewMode)}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                    templateEditorView === viewMode
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {viewMode === 'split' ? 'Split' : viewMode === 'code' ? 'HTML' : 'Preview'}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
              <button
                type="button"
                onClick={() => setPreviewDevice('desktop')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                  previewDevice === 'desktop'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>Desktop</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewDevice('mobile')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                  previewDevice === 'mobile'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Mobile</span>
              </button>
            </div>
          </div>
        </div>

        {/* Global Email Branding (Neon PostgreSQL SSOT) */}
        <div className="p-4 rounded-xl border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                Branding Email Global (Logo Header &amp; Banner Hero Resmi Shortlinku — Single Source of Truth)
              </h4>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Seluruh {EMAIL_TEMPLATE_KEYS.length} email Shortlinku menggunakan desain header putih &amp; banner global yang sama dengan Welcome Email Publisher. Perubahan di sini atau di Welcome Email Publisher tersinkron otomatis ke Neon PostgreSQL, Live Preview, dan SMTP.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={syncingFirebaseAssets}
                onClick={() => void handleSyncAssetsToFirebaseStorage()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-300 dark:border-blue-800 bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 text-[11px] font-semibold hover:border-blue-500 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{syncingFirebaseAssets ? 'Menyinkronkan...' : 'Sinkronkan ke Firebase Storage'}</span>
              </button>
              <button
                type="button"
                disabled={verifyingAssets}
                onClick={() => void handleVerifyEmailAssetsAnonymous()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-[11px] font-semibold hover:border-indigo-500 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{verifyingAssets ? 'Menguji...' : 'Uji Akses Anonim'}</span>
              </button>
              <button
                type="button"
                disabled={savingBranding}
                onClick={() => void handleSaveGlobalEmailBranding(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-[11px] font-semibold hover:border-indigo-500 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                Simpan Config Global
              </button>
              <button
                type="button"
                disabled={savingBranding}
                onClick={() => void handleSaveGlobalEmailBranding(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingBranding ? 'Menerapkan...' : `Terapkan ke Semua ${EMAIL_TEMPLATE_KEYS.length} Template`}</span>
              </button>
            </div>
          </div>

          {assetVerifyResult && (
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 text-[11px] space-y-1">
              <div className="font-semibold text-slate-900 dark:text-white">
                Hasil Probe HTTP Anonim (Tanpa Cookie / Simulasi Gmail Image Proxy):{' '}
                <span className={assetVerifyResult.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>
                  {assetVerifyResult.ok ? 'PASS (Siap Gmail)' : 'FAIL / NOT CONFIGURED'}
                </span>
              </div>
              <div className="font-mono text-slate-600 dark:text-slate-300 break-all">
                Logo: status={assetVerifyResult.logoProbe?.status ?? 'NOT CONFIGURED'} · ct={assetVerifyResult.logoProbe?.contentType || '-'} · firebase={String(Boolean(assetVerifyResult.logoProbe?.isFirebaseStorage))} {assetVerifyResult.logoProbe?.error ? `· ${assetVerifyResult.logoProbe.error}` : ''}
              </div>
              <div className="font-mono text-slate-600 dark:text-slate-300 break-all">
                Banner: status={assetVerifyResult.bannerProbe?.status ?? 'NOT CONFIGURED'} · ct={assetVerifyResult.bannerProbe?.contentType || '-'} · firebase={String(Boolean(assetVerifyResult.bannerProbe?.isFirebaseStorage))} {assetVerifyResult.bannerProbe?.error ? `· ${assetVerifyResult.bannerProbe.error}` : ''}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                URL Logo Header Email Global (Publik HTTPS)
              </label>
              <div className="flex items-center gap-2">
                <img
                  src={resolveEditorAssetUrl(emailBranding.logoUrl, `/email-assets/${EMAIL_WELCOME_LOGO_FILE}`)}
                  alt="Logo Global"
                  className="w-10 h-8 rounded border border-slate-300 dark:border-slate-700 bg-white object-contain shrink-0"
                />
                <input
                  type="url"
                  value={emailBranding.logoUrl || ''}
                  placeholder={resolveEditorAssetUrl('', `/email-assets/${EMAIL_WELCOME_LOGO_FILE}`)}
                  onChange={(e) => {
                    setServerPreview(null);
                    setEmailBranding((prev) => ({ ...prev, logoUrl: e.target.value }));
                  }}
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
                <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingGlobalAsset === 'logo' ? 'Mengunggah...' : 'Upload'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploadingGlobalAsset !== null}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      void handleUploadGlobalBrandingAsset('logo', f);
                    }}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                URL Banner Hero Email Global (Publik HTTPS)
              </label>
              <div className="flex items-center gap-2">
                <img
                  src={resolveEditorAssetUrl(emailBranding.bannerUrl, '/email-assets/banner-welcome-publisher.png')}
                  alt="Banner Global"
                  className="w-14 h-8 rounded border border-slate-300 dark:border-slate-700 bg-slate-900 object-cover shrink-0"
                />
                <input
                  type="url"
                  value={emailBranding.bannerUrl || ''}
                  placeholder={resolveEditorAssetUrl('', '/email-assets/banner-welcome-publisher.png')}
                  onChange={(e) => {
                    setServerPreview(null);
                    setEmailBranding((prev) => ({ ...prev, bannerUrl: e.target.value }));
                  }}
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
                <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer shrink-0">
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>{uploadingGlobalAsset === 'banner' ? 'Mengunggah...' : 'Upload'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploadingGlobalAsset !== null}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      void handleUploadGlobalBrandingAsset('banner', f);
                    }}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Teks Footer Email Global
              </label>
              <input
                type="text"
                value={emailBranding.footerText || ''}
                onChange={(e) => setEmailBranding((prev) => ({ ...prev, footerText: e.target.value }))}
                placeholder="© {{year}} {{siteName}} · Platform Shortlink & Jaringan Iklan Digital"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex items-end">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer py-1.5">
                <input
                  type="checkbox"
                  checked={emailBranding.applyGlobally !== false}
                  onChange={(e) => setEmailBranding((prev) => ({ ...prev, applyGlobally: e.target.checked }))}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Sinkronkan Logo &amp; Banner Global secara otomatis ke seluruh {EMAIL_TEMPLATE_KEYS.length} email Shortlinku</span>
              </label>
            </div>
          </div>
        </div>

        {/* Role Filter + Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `Semua (${roleCounts.all})` },
                { id: 'publisher', label: `Publisher (${roleCounts.publisher})` },
                { id: 'advertiser', label: `Advertiser (${roleCounts.advertiser})` },
                { id: 'admin', label: `Admin (${roleCounts.admin})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setTemplateRoleFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                  templateRoleFilter === f.id
                    ? 'bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600'
                    : 'bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="relative w-full md:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={templateSearch}
              onChange={(e) => setTemplateSearch(e.target.value)}
              placeholder="Cari nama, key, kategori..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
            />
          </div>
        </div>

        {/* Scrollable 65-Template Grid Selector */}
        <div className="max-h-[290px] overflow-y-auto pr-1 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
          {filteredMeta.length === 0 ? (
            <div className="col-span-full py-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">
              Tidak ada template yang cocok dengan kata kunci pencarian.
            </div>
          ) : (
            filteredMeta.map((meta) => {
              const isSelected = activeTemplateTab === meta.key;
              const tplItem = emailTemplates[meta.key] || defaultEmailTemplates[meta.key];
              const itemActive = tplItem?.enabled !== false;
              return (
                <button
                  key={meta.key}
                  type="button"
                  onClick={() => {
                    setActiveTemplateTab(meta.key);
                    setTemplateTestResult(null);
                  }}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    isSelected
                      ? 'border-blue-600 dark:border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 ring-1 ring-blue-500/30'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 mb-1">
                    <span
                      className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${roleBadgeClasses[meta.roleGroup]}`}
                    >
                      {meta.roleGroup}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className={`text-[9px] font-semibold px-1.5 py-0.5 rounded ${
                          itemActive
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {itemActive ? 'Aktif' : 'Off'}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                        {meta.badge}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{meta.label}</p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {meta.section} · <span className="font-mono">{meta.key}</span>
                  </p>
                </button>
              );
            })
          )}
        </div>

        {/* Active Template Controls + Reset Actions */}
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${roleBadgeClasses[activeMeta.roleGroup]}`}
              >
                {activeMeta.roleGroup}
              </span>
              <span className="text-xs font-bold text-slate-900 dark:text-white">{activeMeta.label}</span>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">({activeMeta.key})</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{activeMeta.description}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setEmailTemplates((prev) => ({
                  ...prev,
                  [activeTemplateTab]: {
                    ...(prev[activeTemplateTab] || defaultForActive),
                    enabled: !isEnabled,
                  },
                }))
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                isEnabled
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                  : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{isEnabled ? 'Status: Aktif' : 'Status: Nonaktif'}</span>
            </button>
            <button
              type="button"
              disabled={resettingTemplates}
              onClick={async () => {
                setResettingTemplates(true);
                try {
                  const headers = await getAdminAuthHeaders();
                  const resp = await fetch('/api/admin/email-templates/reset', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ templateType: activeTemplateTab }),
                  });
                  const data = await resp.json().catch(() => null);
                  if (!resp.ok || !data?.ok) {
                    throw new Error(data?.error || 'Gagal mereset template.');
                  }
                  if (data?.emailTemplates) setEmailTemplates(data.emailTemplates);
                  if (data?.emailBranding) setEmailBranding(data.emailBranding);
                  setServerPreview(null);
                  onNotify('success', `Template ${activeMeta.label} dikembalikan ke desain SaaS default (dengan Logo & Banner Global aktif).`);
                } catch (err: any) {
                  onNotify('error', err?.message || 'Gagal mereset template.');
                } finally {
                  setResettingTemplates(false);
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Template Ini</span>
            </button>
            <button
              type="button"
              disabled={resettingTemplates}
              onClick={async () => {
                setResettingTemplates(true);
                try {
                  const headers = await getAdminAuthHeaders();
                  const resp = await fetch('/api/admin/email-templates/reset', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ all: true }),
                  });
                  const data = await resp.json().catch(() => null);
                  if (!resp.ok || !data?.ok) {
                    throw new Error(data?.error || 'Gagal mereset seluruh template.');
                  }
                  if (data?.emailTemplates) setEmailTemplates(data.emailTemplates);
                  if (data?.emailBranding) setEmailBranding(data.emailBranding);
                  setServerPreview(null);
                  onNotify('success', `Seluruh ${EMAIL_TEMPLATE_KEYS.length} template telah direset ke default v2 dengan Logo & Banner Global aktif di Neon PostgreSQL.`);
                } catch (err: any) {
                  onNotify('error', err?.message || 'Gagal mereset seluruh template.');
                } finally {
                  setResettingTemplates(false);
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Semua ({EMAIL_TEMPLATE_KEYS.length})</span>
            </button>
          </div>
        </div>

        {/* Visual Brand & Asset Customizer */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
            <Palette className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Kustomisasi Visual, Banner, Logo &amp; Tombol CTA ({activeMeta.label})</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Warna Utama Brand (Hex)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={design.primaryColor || activeMeta.primaryColor || '#2563eb'}
                  onChange={(e) =>
                    setEmailTemplates((prev) => ({
                      ...prev,
                      [activeTemplateTab]: {
                        ...(prev[activeTemplateTab] || defaultForActive),
                        designConfig: {
                          ...(prev[activeTemplateTab]?.designConfig || {}),
                          primaryColor: e.target.value,
                        },
                      },
                    }))
                  }
                  className="w-9 h-9 rounded border border-slate-300 dark:border-slate-700 bg-white cursor-pointer"
                />
                <input
                  type="text"
                  value={design.primaryColor || activeMeta.primaryColor || '#2563eb'}
                  onChange={(e) =>
                    setEmailTemplates((prev) => ({
                      ...prev,
                      [activeTemplateTab]: {
                        ...(prev[activeTemplateTab] || defaultForActive),
                        designConfig: {
                          ...(prev[activeTemplateTab]?.designConfig || {}),
                          primaryColor: e.target.value,
                        },
                      },
                    }))
                  }
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Teks Tombol CTA
              </label>
              <input
                type="text"
                value={design.ctaText ?? activeMeta.defaultCtaText}
                onChange={(e) =>
                  setEmailTemplates((prev) => ({
                    ...prev,
                    [activeTemplateTab]: {
                      ...(prev[activeTemplateTab] || defaultForActive),
                      designConfig: {
                        ...(prev[activeTemplateTab]?.designConfig || {}),
                        ctaText: e.target.value,
                      },
                    },
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                URL Tujuan Tombol CTA
              </label>
              {(() => {
                const isResetTpl = isPasswordResetTemplateKey(activeTemplateTab);
                const isChangedTpl = isPasswordChangedTemplateKey(activeTemplateTab);
                const defaultCtaVal = isResetTpl
                  ? getDefaultPasswordResetCtaUrl(origin)
                  : `${origin}${activeMeta.defaultCtaPath}`;
                const ctaVal = design.ctaUrl ?? defaultCtaVal;
                const invalidLoginForReset = isResetTpl && isLoginRedirectUrl(ctaVal);
                return (
                  <div className="space-y-1">
                    <input
                      type="text"
                      value={ctaVal}
                      onChange={(e) => {
                        setServerPreview(null);
                        setEmailTemplates((prev) => ({
                          ...prev,
                          [activeTemplateTab]: {
                            ...(prev[activeTemplateTab] || defaultForActive),
                            designConfig: {
                              ...(prev[activeTemplateTab]?.designConfig || {}),
                              ctaUrl: e.target.value,
                            },
                          },
                        }));
                      }}
                      className={`w-full px-2.5 py-1.5 rounded-lg border bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100 ${
                        invalidLoginForReset
                          ? 'border-red-500 dark:border-red-500'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    />
                    {isResetTpl && (
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                        <span className={invalidLoginForReset ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-slate-500 dark:text-slate-400'}>
                          {invalidLoginForReset
                            ? 'Tidak boleh mengarah ke /login. Harus ke /reset-password dengan token unik.'
                            : 'Wajib menyertakan {{resetToken}} atau {{resetUrl}} untuk tautan token sekali pakai.'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setServerPreview(null);
                            setEmailTemplates((prev) => ({
                              ...prev,
                              [activeTemplateTab]: {
                                ...(prev[activeTemplateTab] || defaultForActive),
                                designConfig: {
                                  ...(prev[activeTemplateTab]?.designConfig || {}),
                                  ctaUrl: getDefaultPasswordResetCtaUrl(origin),
                                },
                              },
                            }));
                          }}
                          className="text-blue-700 dark:text-blue-400 font-semibold hover:underline cursor-pointer"
                        >
                          Default Reset URL
                        </button>
                      </div>
                    )}
                    {isChangedTpl && (
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        Email ini hanya bersifat informasi keamanan (dilarang memuat tautan ubah/reset password).
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                URL Logo Header Email (Publik HTTPS){activeTemplateTab === 'welcome' ? ' · Sumber Logo Global' : ''}
              </label>
              <div className="flex items-center gap-2">
                <img
                  src={resolveEditorAssetUrl(
                    emailBranding.applyGlobally !== false ? emailBranding.logoUrl || design.logoUrl : design.logoUrl,
                    `/email-assets/${EMAIL_WELCOME_LOGO_FILE}`
                  )}
                  alt="Logo Email"
                  className="w-10 h-8 rounded border border-slate-300 dark:border-slate-700 bg-white object-contain shrink-0"
                />
                <input
                  type="url"
                  value={design.logoUrl ?? ''}
                  placeholder={resolveEditorAssetUrl('', `/email-assets/${EMAIL_WELCOME_LOGO_FILE}`)}
                  onChange={(e) => syncAssetValueInEditorState(activeTemplateTab, 'logo', e.target.value)}
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
                <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingAsset === 'logo' ? 'Mengunggah...' : 'Upload Logo'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploadingAsset !== null}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      void handleUploadTemplateAsset('logo', f);
                    }}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                URL Banner Hero Email (Publik HTTPS){activeTemplateTab === 'welcome' ? ' · Sumber Banner Global' : ''}
              </label>
              <div className="flex items-center gap-2">
                <img
                  src={resolveEditorAssetUrl(
                    emailBranding.applyGlobally !== false ? emailBranding.bannerUrl || design.bannerUrl : design.bannerUrl,
                    '/email-assets/banner-welcome-publisher.png'
                  )}
                  alt="Banner Email"
                  className="w-12 h-8 rounded border border-slate-300 dark:border-slate-700 bg-slate-900 object-cover shrink-0"
                />
                <input
                  type="url"
                  value={design.bannerUrl ?? ''}
                  placeholder={resolveEditorAssetUrl('', '/email-assets/banner-welcome-publisher.png')}
                  onChange={(e) => syncAssetValueInEditorState(activeTemplateTab, 'banner', e.target.value)}
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
                <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer shrink-0">
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>{uploadingAsset === 'banner' ? 'Mengunggah...' : 'Upload Banner'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploadingAsset !== null}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      void handleUploadTemplateAsset('banner', f);
                    }}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>
          {emailBranding.applyGlobally !== false && (
            <p className="text-[10.5px] text-indigo-700 dark:text-indigo-300 font-medium">
              Sinkronisasi Global Aktif: Logo &amp; Banner pada Welcome Email Publisher dan Branding Email Global otomatis berlaku untuk seluruh {EMAIL_TEMPLATE_KEYS.length} template email Shortlinku.
            </p>
          )}
        </div>

        {/* Subject + Placeholder Tokens */}
        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Subjek Email ({activeMeta.label})
            </label>
            <input
              type="text"
              value={currentTpl.subject}
              onChange={(e) =>
                setEmailTemplates((prev) => ({
                  ...prev,
                  [activeTemplateTab]: {
                    ...(prev[activeTemplateTab] || defaultForActive),
                    subject: e.target.value,
                  },
                }))
              }
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-medium"
            />
          </div>

          <div>
            <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
              Variabel Dinamis (klik untuk menyisipkan ke HTML):
            </p>
            <div className="flex flex-wrap gap-1.5">
              {activeMeta.placeholders.map((token) => (
                <button
                  key={token}
                  type="button"
                  onClick={() =>
                    setEmailTemplates((prev) => {
                      const curr = prev[activeTemplateTab] || defaultForActive;
                      return {
                        ...prev,
                        [activeTemplateTab]: {
                          ...curr,
                          html: `${curr.html}\n${token}`,
                        },
                      };
                    })
                  }
                  className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-100 dark:hover:bg-blue-900/50 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {token}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* HTML Editor & Responsive Desktop/Mobile Live Preview */}
        <div
          className={`grid gap-4 ${
            templateEditorView === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {templateEditorView !== 'preview' && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                <Code className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>Konten HTML Template (Inline CSS Email)</span>
              </div>
              <textarea
                rows={18}
                value={currentTpl.html}
                onChange={(e) =>
                  setEmailTemplates((prev) => ({
                    ...prev,
                    [activeTemplateTab]: {
                      ...(prev[activeTemplateTab] || defaultForActive),
                      html: e.target.value,
                    },
                  }))
                }
                spellCheck={false}
                className="w-full px-3 py-2.5 border border-slate-300 dark:border-slate-700 bg-slate-950 text-emerald-300 rounded-lg text-[11px] font-mono leading-relaxed"
              />
            </div>
          )}

          {templateEditorView !== 'code' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                <span>
                  Live Preview ({previewDevice === 'mobile' ? 'Mobile 375px' : 'Desktop 600px'} — {activeMeta.label})
                </span>
                <span className="font-normal text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                  Subjek: {preview.renderedSubject}
                </span>
              </div>
              <div className="rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden bg-slate-200/70 dark:bg-slate-950 p-2">
                <iframe
                  title={`Preview ${activeMeta.label}`}
                  srcDoc={preview.srcDoc}
                  sandbox=""
                  className={`${
                    previewDevice === 'mobile'
                      ? 'w-full max-w-[375px] mx-auto block rounded-xl shadow-md border border-slate-300'
                      : 'w-full'
                  } h-[460px] border-0 bg-slate-100`}
                />
              </div>
            </div>
          )}
        </div>

        {/* Test Template Send + Trigger Scheduled Report */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p className="text-xs font-bold text-slate-900 dark:text-white">
              Uji Kirim Template HTML via SMTP ({activeMeta.label})
            </p>
            <button
              type="button"
              disabled={triggeringReport}
              onClick={async () => {
                setTriggeringReport(true);
                try {
                  const headers = await getAdminAuthHeaders();
                  const period =
                    activeTemplateTab === 'pub_weekly_earnings'
                      ? 'weekly'
                      : activeTemplateTab === 'pub_monthly_earnings'
                        ? 'monthly'
                        : 'daily';
                  const resp = await fetch('/api/admin/email-templates/trigger-reports', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ period }),
                  });
                  const data = await resp.json().catch(() => null);
                  await loadEmailLogs();
                  if (!resp.ok || !data?.ok) {
                    throw new Error(data?.error || 'Gagal menjalankan laporan statistik email.');
                  }
                  onNotify(
                    'success',
                    `Laporan ${period} selesai: ${data.publisherSent || 0} Publisher & ${data.advertiserSent || 0} Advertiser terkirim.`
                  );
                } catch (err: any) {
                  onNotify('error', err?.message || 'Gagal menjalankan trigger laporan email.');
                } finally {
                  setTriggeringReport(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-500 cursor-pointer self-start"
            >
              <RefreshCw className={`w-3 h-3 ${triggeringReport ? 'animate-spin' : ''}`} />
              <span>{triggeringReport ? 'Memproses Laporan...' : 'Jalankan Laporan Berkala Sekarang'}</span>
            </button>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="email"
              value={templateTestEmail}
              onChange={(e) => setTemplateTestEmail(e.target.value)}
              placeholder={formSettings.contactEmail || 'email-tujuan@domain.com'}
              className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
            />
            <button
              type="button"
              disabled={testingTemplate}
              onClick={async () => {
                const target = (templateTestEmail || formSettings.contactEmail || '').trim();
                if (!target) {
                  onNotify('error', 'Masukkan email tujuan uji coba terlebih dahulu.');
                  return;
                }
                setTestingTemplate(true);
                setTemplateTestResult(null);
                try {
                  const headers = await getAdminAuthHeaders();
                  const resp = await fetch('/api/admin/email-templates/test', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                      templateType: activeTemplateTab,
                      toEmail: target,
                      draftTemplate: currentTpl,
                    }),
                  });
                  const data = await resp.json().catch(() => null);
                  await loadEmailLogs();
                  if (resp.ok && data?.ok) {
                    setTemplateTestResult({
                      ok: true,
                      detail: data.detail || 'Email template berhasil dikirim.',
                      previewUrl: data.previewUrl,
                    });
                    onNotify('success', data.detail || 'Email uji template berhasil dikirim!');
                  } else {
                    const errMsg = data?.detail || data?.error || 'Gagal mengirim email uji template.';
                    setTemplateTestResult({ ok: false, detail: errMsg });
                    onNotify('error', errMsg);
                  }
                } catch (err: any) {
                  setTemplateTestResult({ ok: false, detail: err?.message || 'Gagal menghubungi server.' });
                  onNotify('error', err?.message || 'Gagal menghubungi server.');
                } finally {
                  setTestingTemplate(false);
                }
              }}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-indigo-700 hover:bg-slate-800 dark:hover:bg-indigo-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{testingTemplate ? 'Mengirim...' : 'Kirim Email Uji Template'}</span>
            </button>
          </div>
          {templateTestResult && (
            <div
              className={`p-2.5 rounded-lg border text-xs space-y-1 ${
                templateTestResult.ok
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
              }`}
            >
              <p className="font-semibold">{templateTestResult.detail}</p>
              {templateTestResult.previewUrl && (
                <a
                  href={templateTestResult.previewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 underline font-mono text-[11px]"
                >
                  <span>Lihat Pratinjau Email Terkirim</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Menampilkan {filteredMeta.length} dari {EMAIL_TEMPLATE_KEYS.length} template (tersimpan persisten di Neon PostgreSQL).
          </p>
          <button
            type="button"
            disabled={savingTemplates}
            onClick={async () => {
              const activeLogoErr = validateClientHttpsAssetUrl(
                currentTpl.designConfig?.logoUrl || '',
                `Logo Header (${activeMeta.label})`
              );
              if (activeLogoErr) {
                onNotify('error', activeLogoErr);
                return;
              }
              const activeBannerErr = validateClientHttpsAssetUrl(
                currentTpl.designConfig?.bannerUrl || '',
                `Banner Hero (${activeMeta.label})`
              );
              if (activeBannerErr) {
                onNotify('error', activeBannerErr);
                return;
              }
              const resetKeys: Array<'password_reset' | 'adv_password_reset'> = ['password_reset', 'adv_password_reset'];
              const payloadToSave: AdminEmailTemplatesConfig = { ...emailTemplates };
              for (const rk of resetKeys) {
                const candidateTpl = payloadToSave[rk];
                const rawResetCta = String(candidateTpl?.designConfig?.ctaUrl || '').trim();
                if (rawResetCta && isLoginRedirectUrl(rawResetCta)) {
                  onNotify(
                    'error',
                    `URL Tujuan Tombol CTA untuk ${EMAIL_TEMPLATE_META_MAP[rk].label} tidak boleh mengarah ke halaman Login.`
                  );
                  return;
                }
                if (candidateTpl) {
                  payloadToSave[rk] = {
                    ...candidateTpl,
                    designConfig: {
                      ...(candidateTpl.designConfig || {}),
                      ctaUrl: ensurePasswordResetCtaTemplate(rawResetCta, origin),
                    },
                  };
                }
              }
              setSavingTemplates(true);
              try {
                const headers = await getAdminAuthHeaders();
                const resp = await fetch('/api/admin/email-templates', {
                  method: 'PUT',
                  headers,
                  body: JSON.stringify({ emailTemplates: payloadToSave }),
                });
                const data = await resp.json().catch(() => null);
                if (!resp.ok) {
                  throw new Error(data?.error || 'Gagal menyimpan email templates.');
                }
                if (data?.activePublicBaseUrl) setActivePublicBaseUrl(String(data.activePublicBaseUrl));
                if (data?.emailBranding) setEmailBranding(data.emailBranding);
                if (data?.emailTemplates) setEmailTemplates(data.emailTemplates);
                setServerPreview(null);
                onNotify(
                  'success',
                  `Seluruh ${data?.updatedCount || EMAIL_TEMPLATE_KEYS.length} Email Templates SMTP berhasil disimpan permanen ke ${
                    data?.persistenceBackend === 'neon_postgresql' ? 'Neon PostgreSQL' : 'Penyimpanan Server'
                  }.`
                );
              } catch (err: any) {
                onNotify('error', err?.message || 'Gagal menyimpan email templates.');
              } finally {
                setSavingTemplates(false);
              }
            }}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingTemplates ? 'Menyimpan...' : `Simpan Semua (${EMAIL_TEMPLATE_KEYS.length}) Email Templates`}</span>
          </button>
        </div>
      </div>
    );
  };

  const renderEmailLogsSection = () => (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0">
            <History className="w-4.5 h-4.5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Email Logs (Riwayat Pengiriman SMTP)
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                Total: {emailLogsSummary.total}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                Success: {emailLogsSummary.successCount}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                Failed: {emailLogsSummary.failedCount}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Catatan audit seluruh email keluar (status keberhasilan, penerima, subjek, jenis template, dan waktu pengiriman).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={emailLogsSearch}
              onChange={(e) => setEmailLogsSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  loadEmailLogs(emailLogsStatusFilter, emailLogsSearch);
                }
              }}
              placeholder="Cari penerima / subjek..."
              className="pl-8 pr-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs w-44 sm:w-52"
            />
          </div>
          <select
            value={emailLogsStatusFilter}
            onChange={(e) => {
              const nextStatus = (e.target.value as 'all' | 'success' | 'failed') || 'all';
              setEmailLogsStatusFilter(nextStatus);
              loadEmailLogs(nextStatus, emailLogsSearch);
            }}
            className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
          >
            <option value="all">Semua Status</option>
            <option value="success">Success Only</option>
            <option value="failed">Failed Only</option>
          </select>
          <button
            type="button"
            disabled={emailLogsLoading}
            onClick={() => loadEmailLogs(emailLogsStatusFilter, emailLogsSearch)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${emailLogsLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {emailLogsSummary.total > 0 && (
            <button
              type="button"
              disabled={clearingEmailLogs}
              onClick={async () => {
                setClearingEmailLogs(true);
                try {
                  const headers = await getAdminAuthHeaders();
                  const resp = await fetch('/api/admin/email-logs', {
                    method: 'DELETE',
                    headers,
                  });
                  if (!resp.ok) throw new Error('Gagal menghapus riwayat email logs.');
                  await loadEmailLogs();
                  onNotify('info', 'Riwayat Email Logs telah dibersihkan.');
                } catch (err: any) {
                  onNotify('error', err?.message || 'Gagal membersihkan Email Logs.');
                } finally {
                  setClearingEmailLogs(false);
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 hover:bg-red-100 text-red-700 dark:text-red-300 rounded-lg text-xs font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      <div className="max-h-96 overflow-x-auto overflow-y-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
              <th className="py-2.5 px-4 whitespace-nowrap">Timestamp</th>
              <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
              <th className="py-2.5 px-4">Recipient</th>
              <th className="py-2.5 px-4">Subject &amp; Type</th>
              <th className="py-2.5 px-4">SMTP Detail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
            {emailLogs.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  {emailLogsLoading
                    ? 'Memuat riwayat pengiriman email...'
                    : 'Belum ada riwayat email SMTP tercatat. Kirim email aktivasi, reset sandi, suspend, atau uji template untuk mencatat log.'}
                </td>
              </tr>
            ) : (
              emailLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 align-top">
                  <td className="py-2.5 px-4 whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {new Date(log.timestamp).toLocaleString('id-ID')}
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    {log.status === 'success' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Success</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-red-50 dark:bg-red-950/70 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                        <XCircle className="w-3 h-3" />
                        <span>Failed</span>
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-slate-900 dark:text-white break-all">
                    {log.recipient}
                  </td>
                  <td className="py-2.5 px-4">
                    <p className="font-semibold text-slate-900 dark:text-white">{log.subject}</p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      {log.templateType && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                          {log.templateType}
                        </span>
                      )}
                      {log.smtpMode && (
                        <span className="text-[10px] font-mono text-slate-400">
                          {log.smtpMode}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-[11px] text-slate-600 dark:text-slate-400 max-w-xs">
                    <p className="break-words">{log.detail}</p>
                    {log.previewUrl && (
                      <a
                        href={log.previewUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline font-mono mt-1"
                      >
                        <span>Preview</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  if (tab === 'website_settings') {
    const seoTitleLen = (formSettings.seoTitle || '').trim().length;
    const seoDescLen = (formSettings.seoDescription || '').trim().length;
    const effectiveCanonicalBase = (
      formSettings.canonicalUrl ||
      formSettings.siteUrl ||
      (typeof window !== 'undefined' ? window.location.origin : 'https://shortlinku.app')
    )
      .trim()
      .replace(/\/+$/, '');
    const effectiveOgImage = (formSettings.ogImageUrl || DEFAULT_OG_IMAGE_URL).trim();
    const effectiveTwitterImage = (formSettings.twitterImageUrl || effectiveOgImage).trim();
    const previewOgTitle = (formSettings.ogTitle || formSettings.seoTitle || formSettings.siteName || 'Shortlinku').trim();
    const previewOgDesc = (formSettings.ogDescription || formSettings.seoDescription || '').trim();
    const previewHost = (() => {
      try {
        return new URL(effectiveCanonicalBase || 'https://shortlinku.app').host;
      } catch {
        return effectiveCanonicalBase.replace(/^https?:\/\//, '') || 'shortlinku.app';
      }
    })();

    return (
      <form onSubmit={handleSaveSettings} className="space-y-6 max-w-4xl">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Website, Global SEO &amp; Redirect Settings</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Kelola kontrol metode Login &amp; Register, identitas situs, metadata SEO global (meta tags, canonical URL, OpenGraph &amp; Twitter Card), metode transfer bank, kebijakan redirect, dan moderasi otomatis.
          </p>
        </div>

        {/* 0. Pengaturan Autentikasi (Login & Register) */}
        {(() => {
          const googleLoginOn = formSettings.authGoogleLoginEnabled !== false;
          const googleRegisterOn = formSettings.authGoogleRegisterEnabled !== false;
          const emailLoginOn = formSettings.authEmailLoginEnabled !== false;
          const emailRegisterOn = formSettings.authEmailRegisterEnabled !== false;
          const loginAllOff = !googleLoginOn && !emailLoginOn;
          const registerAllOff = !googleRegisterOn && !emailRegisterOn;

          const loginSummaryLabel =
            googleLoginOn && emailLoginOn
              ? 'Google & Email/Password'
              : googleLoginOn
                ? 'Hanya Google (Google Only)'
                : emailLoginOn
                  ? 'Hanya Email & Password'
                  : 'Semua Metode Login Nonaktif';

          const registerSummaryLabel =
            googleRegisterOn && emailRegisterOn
              ? 'Google & Email/Password'
              : googleRegisterOn
                ? 'Hanya Google (Google Only)'
                : emailRegisterOn
                  ? 'Hanya Email & Password'
                  : 'Semua Metode Register Nonaktif';

          const authToggleItems: Array<{
            key:
              | 'authGoogleLoginEnabled'
              | 'authGoogleRegisterEnabled'
              | 'authEmailLoginEnabled'
              | 'authEmailRegisterEnabled';
            title: string;
            category: 'Login' | 'Register';
            enabled: boolean;
            description: string;
          }> = [
            {
              key: 'authGoogleLoginEnabled',
              title: 'Google Login',
              category: 'Login',
              enabled: googleLoginOn,
              description:
                'ON: Tombol "Lanjutkan dengan Google" tampil di halaman Login. OFF: Disembunyikan dan login Google ditolak server.',
            },
            {
              key: 'authGoogleRegisterEnabled',
              title: 'Google Register',
              category: 'Register',
              enabled: googleRegisterOn,
              description:
                'ON: Tombol "Lanjutkan dengan Google" tampil di halaman Register. OFF: Disembunyikan dan daftar baru Google ditolak server.',
            },
            {
              key: 'authEmailLoginEnabled',
              title: 'Formulir Login Email & Password',
              category: 'Login',
              enabled: emailLoginOn,
              description:
                'ON: Formulir masuk Email & Password tampil dan aktif. OFF: Formulir disembunyikan dan ditolak oleh server.',
            },
            {
              key: 'authEmailRegisterEnabled',
              title: 'Formulir Register Email & Password',
              category: 'Register',
              enabled: emailRegisterOn,
              description:
                'ON: Formulir pendaftaran Email & Password tampil dan aktif. OFF: Pendaftaran email baru ditutup sementara.',
            },
          ];

          return (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Pengaturan Metode Autentikasi
                      </h3>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        Login &amp; Register
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Atur metode Login dan Registrasi yang tersedia bagi pengguna Shortlinku.
                    </p>
                  </div>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 shrink-0">
                  Admin login (<span className="font-mono font-semibold text-slate-700 dark:text-slate-200">/admin/login</span>) tetap aktif
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {authToggleItems.map((item) => {
                  const toggleValue = () => {
                    setAuthSaveFeedback(null);
                    setFormSettings((prev) => ({
                      ...prev,
                      [item.key]: !item.enabled,
                    }));
                  };

                  return (
                    <div
                      key={item.key}
                      className={`rounded-xl border p-4 transition-colors ${
                        item.enabled
                          ? 'border-blue-200 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            {item.category === 'Login' ? (
                              <LogIn className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                            ) : (
                              <UserPlus className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                            )}
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              {item.title}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${
                                item.enabled
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                                  : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {item.enabled ? 'ON' : 'OFF'}
                            </span>
                          </div>
                          <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                            {item.description}
                          </p>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={item.enabled}
                          aria-label={item.title}
                          onClick={toggleValue}
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${
                            item.enabled
                              ? 'bg-blue-600 border-blue-600'
                              : 'bg-slate-300 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                              item.enabled ? 'translate-x-5' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Ringkasan Status Metode Aktif */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 space-y-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Ringkasan Metode Aktif Saat Ini
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
                    <span className="text-slate-600 dark:text-slate-400 font-medium">Halaman Login:</span>
                    <span
                      className={`font-semibold text-right ${
                        loginAllOff
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {loginSummaryLabel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
                    <span className="text-slate-600 dark:text-slate-400 font-medium">Halaman Register:</span>
                    <span
                      className={`font-semibold text-right ${
                        registerAllOff
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {registerSummaryLabel}
                    </span>
                  </div>
                </div>

                {(loginAllOff || registerAllOff) && (
                  <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">Perhatian: </span>
                      {loginAllOff && registerAllOff
                        ? 'Seluruh metode Login dan Register pengguna sedang OFF. Pengguna tidak dapat masuk atau mendaftar sementara.'
                        : loginAllOff
                          ? 'Seluruh metode Login pengguna sedang OFF. Pengguna tidak dapat masuk melalui halaman Login.'
                          : 'Seluruh metode Register pengguna sedang OFF. Pendaftaran akun baru ditutup sementara.'}
                    </div>
                  </div>
                )}
              </div>

              {authSaveFeedback && (
                <div
                  className={`flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
                    authSaveFeedback.type === 'success'
                      ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                      : 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                  }`}
                >
                  {authSaveFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{authSaveFeedback.text}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Perubahan diterapkan langsung pada halaman Login, Register, dan validasi server API.
                </span>
                <button
                  type="button"
                  disabled={savingAuthSettings}
                  onClick={handleRequestSaveAuthSettings}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer transition-colors"
                >
                  {savingAuthSettings ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>{savingAuthSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
                </button>
              </div>
            </div>
          );
        })()}

        {authConfirmModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="auth-disable-confirm-title"
              className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-6 space-y-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h4
                    id="auth-disable-confirm-title"
                    className="text-sm font-bold text-slate-900 dark:text-white"
                  >
                    Konfirmasi Menonaktifkan Semua Metode Autentikasi
                  </h4>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    Anda menonaktifkan seluruh metode untuk{' '}
                    {formSettings.authGoogleLoginEnabled === false &&
                    formSettings.authEmailLoginEnabled === false &&
                    formSettings.authGoogleRegisterEnabled === false &&
                    formSettings.authEmailRegisterEnabled === false
                      ? 'Login dan Register'
                      : formSettings.authGoogleLoginEnabled === false &&
                          formSettings.authEmailLoginEnabled === false
                        ? 'Login'
                        : 'Register'}
                    . Pengguna akan melihat pesan bahwa metode autentikasi sementara tidak tersedia. Admin tetap dapat login melalui <span className="font-mono font-semibold">/admin/login</span>.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setAuthConfirmModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => void executeSaveAuthSettings()}
                  className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Ya, Simpan Pengaturan
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 1. Website Identity, Monetization & Redirect Rules */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white pb-2 border-b border-slate-100 dark:border-slate-800">
            Identitas Situs, Tarif &amp; Kebijakan Redirect
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Website Name</label>
              <input type="text" value={formSettings.siteName ?? ''} onChange={(e) => setFormSettings({ ...formSettings, siteName: e.target.value })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Site URL Utama</label>
              <input type="url" value={formSettings.siteUrl ?? ''} onChange={(e) => setFormSettings({ ...formSettings, siteUrl: e.target.value })} placeholder="https://shortlinku.app" className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Contact Email</label>
              <input type="email" value={formSettings.contactEmail ?? ''} onChange={(e) => setFormSettings({ ...formSettings, contactEmail: e.target.value })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm" />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Min. Withdraw (IDR)</label>
              <input type="number" value={formSettings.minWithdrawalIdr ?? 50000} onChange={(e) => setFormSettings({ ...formSettings, minWithdrawalIdr: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kurs USD/IDR</label>
              <input type="number" value={formSettings.usdToIdrRate ?? 16000} onChange={(e) => setFormSettings({ ...formSettings, usdToIdrRate: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Rev Share (%)</label>
              <input type="number" value={formSettings.publisherRevenueSharePct ?? 70} onChange={(e) => setFormSettings({ ...formSettings, publisherRevenueSharePct: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Komisi Ref (%)</label>
              <input type="number" value={formSettings.referralCommissionPct ?? 10} onChange={(e) => setFormSettings({ ...formSettings, referralCommissionPct: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Jadwal Pembayaran</label>
            <input type="text" value={formSettings.payoutScheduleDays ?? ''} onChange={(e) => setFormSettings({ ...formSettings, payoutScheduleDays: e.target.value })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm" />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Daftar Domain Diblokir (pisahkan dengan koma)</label>
            <textarea rows={2} value={formSettings.blockedDomains ?? ''} onChange={(e) => setFormSettings({ ...formSettings, blockedDomains: e.target.value })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono" />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Min. Deposit (USD)</label>
              <input type="number" step="1" min="1" value={formSettings.minDepositUsd ?? 10} onChange={(e) => setFormSettings({ ...formSettings, minDepositUsd: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Platform Fee (%)</label>
              <input type="number" step="0.5" min="0" max="80" value={formSettings.platformFeePct ?? 30} onChange={(e) => setFormSettings({ ...formSettings, platformFeePct: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Min. CPM Floor (USD)</label>
              <input type="number" step="0.05" min="0" value={formSettings.minCpmFloorUsd ?? 0.25} onChange={(e) => setFormSettings({ ...formSettings, minCpmFloorUsd: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Min. CPC Floor (USD)</label>
              <input type="number" step="0.01" min="0" value={formSettings.minCpcFloorUsd ?? 0.02} onChange={(e) => setFormSettings({ ...formSettings, minCpcFloorUsd: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kurs USD → EUR</label>
              <input type="number" step="0.01" value={formSettings.usdToEurRate ?? 0.92} onChange={(e) => setFormSettings({ ...formSettings, usdToEurRate: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kurs USD → GBP</label>
              <input type="number" step="0.01" value={formSettings.usdToGbpRate ?? 0.79} onChange={(e) => setFormSettings({ ...formSettings, usdToGbpRate: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kurs USD → SGD</label>
              <input type="number" step="0.01" value={formSettings.usdToSgdRate ?? 1.34} onChange={(e) => setFormSettings({ ...formSettings, usdToSgdRate: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Frequency Cap / Jam</label>
              <input type="number" step="1" min="1" value={formSettings.frequencyCapPerHour ?? 5} onChange={(e) => setFormSettings({ ...formSettings, frequencyCapPerHour: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kategori Website yang Diizinkan (pisahkan koma)</label>
            <input type="text" value={formSettings.allowedWebsiteCategories ?? 'Teknologi, Berita, Bisnis, Pendidikan, Gaya Hidup, Hiburan, Gaming, E-Commerce'} onChange={(e) => setFormSettings({ ...formSettings, allowedWebsiteCategories: e.target.value })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs" />
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={Boolean(formSettings.directModeEnabled)} onChange={(e) => setFormSettings({ ...formSettings, directModeEnabled: e.target.checked })} />
              <span>Aktifkan Mode Direct Redirect</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={Boolean(formSettings.monetizedModeEnabled)} onChange={(e) => setFormSettings({ ...formSettings, monetizedModeEnabled: e.target.checked })} />
              <span>Aktifkan Mode Monetized Redirect</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={Boolean(formSettings.popupAdsEnabled)} onChange={(e) => setFormSettings({ ...formSettings, popupAdsEnabled: e.target.checked })} />
              <span>Izinkan Pop-up Ads</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={Boolean(formSettings.adsenseGlobalEnabled)} onChange={(e) => setFormSettings({ ...formSettings, adsenseGlobalEnabled: e.target.checked })} />
              <span>Aktifkan Integrasi Google AdSense Global</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer sm:col-span-2">
              <input
                type="checkbox"
                checked={Boolean(formSettings.advertiserBalanceWithdrawEnabled ?? true)}
                onChange={(e) => setFormSettings({ ...formSettings, advertiserBalanceWithdrawEnabled: e.target.checked })}
              />
              <span>Izinkan Pengajuan Refund / Penarikan Sisa Saldo Advertiser</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer sm:col-span-2">
              <input
                type="checkbox"
                checked={Boolean(formSettings.autoKycApprovalEnabled ?? true)}
                onChange={(e) => setFormSettings({ ...formSettings, autoKycApprovalEnabled: e.target.checked })}
              />
              <span>Aktifkan Persetujuan / Penolakan Verifikasi Identitas (KYC) Otomatis oleh Sistem</span>
            </label>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <div>
              <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                Pengaturan Dual Ad Source (Shortlinku Ads &amp; Google AdSense)
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Script Google AdSense resmi hanya dirender jika Publisher ID valid (format ca-pub-...) dan diverifikasi.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Prioritas Sumber Iklan</label>
                <select
                  value={formSettings.adSourcePriority || 'shortlinku_first'}
                  onChange={(e) => setFormSettings({ ...formSettings, adSourcePriority: e.target.value as any })}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
                >
                  <option value="shortlinku_first">Shortlinku Ads Utama (Fallback AdSense)</option>
                  <option value="google_first">Google AdSense Utama (Fallback Shortlinku)</option>
                  <option value="shortlinku_only">Hanya Shortlinku Advertiser Ads</option>
                  <option value="google_only">Hanya Google AdSense</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Google AdSense Publisher ID</label>
                <input
                  type="text"
                  value={formSettings.googleAdSensePublisherId || ''}
                  onChange={(e) => setFormSettings({ ...formSettings, googleAdSensePublisherId: e.target.value })}
                  placeholder="ca-pub-0000000000000000"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Default AdSense Slot ID</label>
                <input
                  type="text"
                  value={formSettings.googleAdSenseDefaultSlotId || ''}
                  onChange={(e) => setFormSettings({ ...formSettings, googleAdSenseDefaultSlotId: e.target.value })}
                  placeholder="1234567890"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(formSettings.googleAdSenseVerified)}
                onChange={(e) => setFormSettings({ ...formSettings, googleAdSenseVerified: e.target.checked })}
              />
              <span>Konfirmasi akun Google AdSense aktif &amp; slot ID resmi terverifikasi (siap render script AdSense)</span>
            </label>
          </div>
        </div>

        {/* 2. Dedicated Global SEO Metadata, Canonical URL & Social Cards */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Globe className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Global SEO Metadata, Canonical URL &amp; Social Cards
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Kelola meta tag seluruh situs, Canonical URL, OpenGraph, Twitter Card, serta Schema.org agar pengindeksan mesin pencari Shortlinku lebih optimal.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 text-[11px]">
              <a
                href="/robots.txt"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg font-mono text-slate-700 dark:text-slate-300"
              >
                <span>robots.txt</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href="/sitemap.xml"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg font-mono text-slate-700 dark:text-slate-300"
              >
                <span>sitemap.xml</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          {/* 2A. Site-wide Meta Tags */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
              <Search className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
              <span>Site-Wide Meta Tags &amp; Indexing</span>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Global SEO Title (&lt;title&gt;)
                </label>
                <span
                  className={`text-[11px] font-mono tabular-nums ${
                    seoTitleLen >= 30 && seoTitleLen <= 60
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {seoTitleLen} / 60 karakter (Ideal: 30–60)
                </span>
              </div>
              <input
                type="text"
                value={formSettings.seoTitle ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, seoTitle: e.target.value })}
                placeholder="Shortlinku — URL Shortener & Link Monetization Platform"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Global Meta Description (&lt;meta name=&quot;description&quot;&gt;)
                </label>
                <span
                  className={`text-[11px] font-mono tabular-nums ${
                    seoDescLen >= 120 && seoDescLen <= 160
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {seoDescLen} / 160 karakter (Ideal: 120–160)
                </span>
              </div>
              <textarea
                rows={2}
                value={formSettings.seoDescription ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, seoDescription: e.target.value })}
                placeholder="Shortlinku adalah platform URL Shortener, Direct Link, Link Monetization, dan Advertising Network dengan analitik real-time."
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Meta Keywords (pisahkan dengan koma)
              </label>
              <input
                type="text"
                value={formSettings.seoKeywords ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, seoKeywords: e.target.value })}
                placeholder="shortlinku, url shortener, link monetization, direct link, cpm publisher"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Meta Author / Publisher
                </label>
                <input
                  type="text"
                  value={formSettings.seoAuthor ?? ''}
                  onChange={(e) => setFormSettings({ ...formSettings, seoAuthor: e.target.value })}
                  placeholder="Shortlinku Digital"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Robots Directive (&lt;meta name=&quot;robots&quot;&gt;)
                </label>
                <select
                  value={formSettings.seoRobots ?? 'index, follow'}
                  onChange={(e) =>
                    setFormSettings({
                      ...formSettings,
                      seoRobots: e.target.value as PlatformSettings['seoRobots'],
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
                >
                  <option value="index, follow">index, follow (Izinkan Indeks &amp; Tautan — Direkomendasikan)</option>
                  <option value="noindex, follow">noindex, follow (Jangan Indeks, Ikuti Tautan)</option>
                  <option value="index, nofollow">index, nofollow (Indeks Halaman, Jangan Ikuti Tautan)</option>
                  <option value="noindex, nofollow">noindex, nofollow (Blokir Pengindeksan Mesin Pencari)</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={formSettings.seoSchemaEnabled !== false}
                onChange={(e) => setFormSettings({ ...formSettings, seoSchemaEnabled: e.target.checked })}
              />
              <span>Aktifkan Schema.org JSON-LD (WebApplication Rich Snippet untuk Google Search)</span>
            </label>
          </div>

          {/* 2B. Canonical URL Settings */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                <Link2 className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                <span>Canonical URL Settings</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setFormSettings({
                    ...formSettings,
                    canonicalUrl:
                      formSettings.siteUrl ||
                      (typeof window !== 'undefined' ? window.location.origin : 'https://shortlinku.app'),
                  })
                }
                className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Samakan dengan Site URL
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Primary Canonical Base URL (&lt;link rel=&quot;canonical&quot;&gt;)
              </label>
              <input
                type="url"
                value={formSettings.canonicalUrl ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, canonicalUrl: e.target.value })}
                placeholder="https://shortlinku.app"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={formSettings.seoAutoCanonical !== false}
                onChange={(e) => setFormSettings({ ...formSettings, seoAutoCanonical: e.target.checked })}
              />
              <span>
                Auto-Canonical per rute aktif (otomatis menggabungkan Base URL dengan path halaman seperti{' '}
                <code className="font-mono text-[11px] text-blue-700 dark:text-blue-400">/help</code> atau{' '}
                <code className="font-mono text-[11px] text-blue-700 dark:text-blue-400">/register</code>)
              </span>
            </label>

            <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-600 dark:text-slate-300 break-all">
              Output Canonical Aktif:{' '}
              <span className="text-blue-700 dark:text-blue-400 font-semibold">
                {effectiveCanonicalBase || 'https://shortlinku.app'}
                {formSettings.seoAutoCanonical !== false ? '/help' : '/'}
              </span>
            </div>
          </div>

          {/* 2C. OpenGraph & Twitter Card Metadata + Images */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
              <Share2 className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
              <span>OpenGraph (Facebook, WhatsApp, LinkedIn) &amp; Twitter / X Card</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  OpenGraph Title (og:title)
                </label>
                <input
                  type="text"
                  value={formSettings.ogTitle ?? ''}
                  onChange={(e) => setFormSettings({ ...formSettings, ogTitle: e.target.value })}
                  placeholder={formSettings.seoTitle || 'Shortlinku — URL Shortener & Link Monetization'}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Twitter Card Type &amp; @Handle
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={formSettings.twitterCardType ?? 'summary_large_image'}
                    onChange={(e) =>
                      setFormSettings({
                        ...formSettings,
                        twitterCardType: e.target.value as PlatformSettings['twitterCardType'],
                      })
                    }
                    className="w-full px-2.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
                  >
                    <option value="summary_large_image">Summary Large Image</option>
                    <option value="summary">Summary Compact</option>
                  </select>
                  <input
                    type="text"
                    value={formSettings.twitterHandle ?? ''}
                    onChange={(e) => setFormSettings({ ...formSettings, twitterHandle: e.target.value })}
                    placeholder="@shortlinku"
                    className="w-full px-2.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                OpenGraph &amp; Twitter Description (og:description)
              </label>
              <textarea
                rows={2}
                value={formSettings.ogDescription ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, ogDescription: e.target.value })}
                placeholder={formSettings.seoDescription || 'Platform monetisasi tautan, direct link, dan jaringan periklanan profesional.'}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
              />
            </div>

            {/* OG & Twitter Image Inputs + Upload */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    OpenGraph Image (og:image — 1200×630)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setOgPreviewBroken(false);
                      setFormSettings({ ...formSettings, ogImageUrl: DEFAULT_OG_IMAGE_URL });
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Default</span>
                  </button>
                </div>

                <input
                  type="text"
                  value={formSettings.ogImageUrl ?? ''}
                  onChange={(e) => {
                    setOgPreviewBroken(false);
                    setFormSettings({ ...formSettings, ogImageUrl: e.target.value });
                  }}
                  placeholder="https://domain.com/og-banner.jpg atau upload gambar"
                  className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-lg text-[11px] font-mono"
                />

                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <Upload className="w-3 h-3" />
                    <span>Upload Gambar OG</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          const dataUrl = await compressSeoImageFile(file);
                          setOgPreviewBroken(false);
                          setFormSettings((prev) => ({ ...prev, ogImageUrl: dataUrl }));
                          onNotify('info', 'Gambar OpenGraph berhasil diproses. Klik Simpan untuk menerapkan.');
                        } catch (err: any) {
                          onNotify('error', err?.message || 'Gagal mengunggah gambar OpenGraph.');
                        }
                      }}
                    />
                  </label>
                </div>

                <div className="aspect-video w-full rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-900 flex items-center justify-center">
                  {effectiveOgImage && !ogPreviewBroken ? (
                    <img
                      src={effectiveOgImage}
                      alt="OpenGraph preview"
                      referrerPolicy="no-referrer"
                      onError={() => setOgPreviewBroken(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-1 text-slate-400 text-[11px]">
                      <ImageIcon className="w-5 h-5" />
                      <span>Pratinjau OG Image tidak tersedia</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Twitter Card Image (twitter:image)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setTwitterPreviewBroken(false);
                      setFormSettings({
                        ...formSettings,
                        twitterImageUrl: formSettings.ogImageUrl || DEFAULT_OG_IMAGE_URL,
                      });
                    }}
                    className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Samakan OG
                  </button>
                </div>

                <input
                  type="text"
                  value={formSettings.twitterImageUrl ?? ''}
                  onChange={(e) => {
                    setTwitterPreviewBroken(false);
                    setFormSettings({ ...formSettings, twitterImageUrl: e.target.value });
                  }}
                  placeholder="Kosongkan untuk mengikuti OG Image atau upload khusus"
                  className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-lg text-[11px] font-mono"
                />

                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <Upload className="w-3 h-3" />
                    <span>Upload Gambar Twitter</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          const dataUrl = await compressSeoImageFile(file);
                          setTwitterPreviewBroken(false);
                          setFormSettings((prev) => ({ ...prev, twitterImageUrl: dataUrl }));
                          onNotify('info', 'Gambar Twitter Card berhasil diproses. Klik Simpan untuk menerapkan.');
                        } catch (err: any) {
                          onNotify('error', err?.message || 'Gagal mengunggah gambar Twitter Card.');
                        }
                      }}
                    />
                  </label>
                </div>

                <div className="aspect-video w-full rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-900 flex items-center justify-center">
                  {effectiveTwitterImage && !twitterPreviewBroken ? (
                    <img
                      src={effectiveTwitterImage}
                      alt="Twitter card preview"
                      referrerPolicy="no-referrer"
                      onError={() => setTwitterPreviewBroken(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-1 text-slate-400 text-[11px]">
                      <ImageIcon className="w-5 h-5" />
                      <span>Pratinjau Twitter Image tidak tersedia</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* 2D. Live SERP & Social Card Preview */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Pratinjau Indeks Mesin Pencari &amp; Media Sosial
              </span>
              <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSeoPreviewTab('google')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    seoPreviewTab === 'google'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Google SERP
                </button>
                <button
                  type="button"
                  onClick={() => setSeoPreviewTab('social')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    seoPreviewTab === 'social'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  OpenGraph / X Card
                </button>
              </div>
            </div>

            {seoPreviewTab === 'google' ? (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 space-y-1">
                <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {formSettings.siteName || 'Shortlinku'}
                  </span>
                  <span>›</span>
                  <span className="font-mono text-[11px] truncate">{effectiveCanonicalBase || 'https://shortlinku.app'}</span>
                </div>
                <p className="text-base font-semibold text-blue-700 dark:text-blue-400 leading-snug">
                  {formSettings.seoTitle || 'Shortlinku — URL Shortener & Link Monetization Platform'}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2">
                  {formSettings.seoDescription ||
                    'Shorten Links, Monetize Traffic, Earn Money. Platform monetisasi tautan, direct link, dan jaringan periklanan.'}
                </p>
              </div>
            ) : (
              <div className="max-w-md rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-950">
                <div className="aspect-video w-full bg-slate-900 overflow-hidden flex items-center justify-center">
                  {effectiveOgImage && !ogPreviewBroken ? (
                    <img
                      src={effectiveOgImage}
                      alt="Social share preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <ImageIcon className="w-6 h-6 text-slate-500" />
                  )}
                </div>
                <div className="p-3.5 space-y-1">
                  <p className="text-[11px] font-mono uppercase text-slate-500 dark:text-slate-400">
                    {previewHost} {formSettings.twitterHandle ? `· ${formSettings.twitterHandle}` : ''}
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white line-clamp-1">
                    {previewOgTitle}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                    {previewOgDesc}
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={savingSeo}
              onClick={handleSaveSeoOnly}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingSeo ? 'Menyimpan...' : 'Simpan Pengaturan SEO Global'}</span>
            </button>
          </div>
        </div>

        {/* 2b. SMTP Settings (Integrasi Hosting) & Persetujuan Pendaftaran Akun Baru */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Mail className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  SMTP Configuration, Email Service Provider &amp; Verifikasi Pendaftaran
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Konfigurasikan kredensial SMTP (host, port, security, user, password) untuk layanan email sistem global, email aktivasi pendaftaran pengguna, serta notifikasi persetujuan akun.
                </p>
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border shrink-0 ${
                smtpStatus?.mode === 'custom_hosting'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  : 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
              }`}
            >
              <Server className="w-3.5 h-3.5" />
              <span>
                {smtpStatus?.mode === 'custom_hosting'
                  ? `Custom SMTP (${smtpStatus.host}:${smtpStatus.port} · ${(smtpStatus.security || 'tls').toUpperCase()})`
                  : smtpStatus?.configured
                  ? `Auto-SMTP Aktif (${smtpStatus.host || 'Relay'})`
                  : 'Auto-SMTP Bawaan Siap'}
              </span>
            </span>
          </div>

          {/* Mode Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setSmtpConfig((prev) => ({ ...prev, mode: 'auto' }))}
              className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                smtpConfig.mode === 'auto'
                  ? 'border-blue-700 bg-blue-50/70 dark:bg-blue-950/40 ring-1 ring-blue-700'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 hover:border-slate-300'
              }`}
            >
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                Auto-SMTP Bawaan (Zero-Config)
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Berjalan otomatis tanpa memerlukan secret hosting. Cocok untuk pengujian langsung &amp; preview tautan aktivasi.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setSmtpConfig((prev) => ({ ...prev, mode: 'custom' }))}
              className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                smtpConfig.mode === 'custom'
                  ? 'border-blue-700 bg-blue-50/70 dark:bg-blue-950/40 ring-1 ring-blue-700'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 hover:border-slate-300'
              }`}
            >
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                Custom Hosting SMTP (Domain / cPanel / Mail Server)
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Simpan Host, Port, Security (SSL/TLS), User &amp; Password server SMTP produksi Anda untuk mengirim seluruh email sistem.
              </p>
            </button>
          </div>

          {smtpConfig.mode === 'custom' && (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/40 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    SMTP Host (Server Email)
                  </label>
                  <input
                    type="text"
                    value={smtpConfig.host}
                    onChange={(e) => setSmtpConfig((p) => ({ ...p, host: e.target.value }))}
                    placeholder="mail.domainanda.com atau smtp.gmail.com"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    SMTP Port
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={smtpConfig.port}
                    onChange={(e) => {
                      const port = Number(e.target.value) || 587;
                      setSmtpConfig((p) => ({
                        ...p,
                        port,
                        secure: port === 465 ? true : p.security === 'ssl',
                        security: port === 465 ? 'ssl' : port === 587 ? 'tls' : p.security || 'tls',
                      }));
                    }}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    SMTP Security (Enkripsi)
                  </label>
                  <select
                    value={smtpConfig.security || (smtpConfig.secure ? 'ssl' : 'tls')}
                    onChange={(e) => {
                      const nextSec = e.target.value as 'ssl' | 'tls' | 'none';
                      setSmtpConfig((p) => ({
                        ...p,
                        security: nextSec,
                        secure: nextSec === 'ssl',
                        port:
                          nextSec === 'ssl' && (p.port === 587 || p.port === 25)
                            ? 465
                            : nextSec === 'tls' && (p.port === 465 || p.port === 25)
                            ? 587
                            : nextSec === 'none' && (p.port === 465 || p.port === 587)
                            ? 25
                            : p.port,
                      }));
                    }}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                  >
                    <option value="tls">STARTTLS / TLS (Port 587 — Disarankan)</option>
                    <option value="ssl">SSL / Implicit TLS (Port 465)</option>
                    <option value="none">None / Tanpa Enkripsi (Port 25)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    SMTP User / Email Akun
                  </label>
                  <input
                    type="text"
                    value={smtpConfig.user}
                    onChange={(e) => setSmtpConfig((p) => ({ ...p, user: e.target.value }))}
                    placeholder="noreply@domainanda.com"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    SMTP Password / App Password
                  </label>
                  <div className="relative">
                    <input
                      type={showSmtpPass ? 'text' : 'password'}
                      value={smtpConfig.pass}
                      onChange={(e) => setSmtpConfig((p) => ({ ...p, pass: e.target.value }))}
                      placeholder={
                        smtpHasSavedPass
                          ? 'Password tersimpan aman di server (isi jika ingin mengganti)'
                          : 'Masukkan password email SMTP hosting'
                      }
                      className="w-full pl-3 pr-9 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSmtpPass((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      aria-label="Tampilkan atau sembunyikan password SMTP"
                    >
                      {showSmtpPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Nama Pengirim (From Name)
                  </label>
                  <input
                    type="text"
                    value={smtpConfig.fromName}
                    onChange={(e) => setSmtpConfig((p) => ({ ...p, fromName: e.target.value }))}
                    placeholder="Shortlinku"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Email Pengirim (From Email)
                  </label>
                  <input
                    type="email"
                    value={smtpConfig.fromEmail}
                    onChange={(e) => setSmtpConfig((p) => ({ ...p, fromEmail: e.target.value }))}
                    placeholder="noreply@domainanda.com"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Verifikasi Pendaftaran via SMTP & Persetujuan Akun Baru */}
          <div className="p-4 rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Verifikasi Pendaftaran &amp; Persetujuan Akun Baru (Terintegrasi SMTP)
                </p>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  formSettings.requireEmailSmtpVerification
                    ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                    : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {formSettings.requireEmailSmtpVerification ? 'Verifikasi SMTP Aktif' : 'Verifikasi SMTP Nonaktif'}
              </span>
            </div>

            <div className="p-3 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900/70 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Aktifkan Verifikasi Pendaftaran Pengguna via Email Aktivasi SMTP
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Jika diaktifkan, setiap pendaftaran akun baru (email &amp; password) wajib mengklik tautan aktivasi yang dikirim menggunakan kredensial SMTP di atas sebelum diizinkan masuk ke dashboard.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(formSettings.requireEmailSmtpVerification)}
                onClick={() =>
                  setFormSettings({
                    ...formSettings,
                    requireEmailSmtpVerification: !formSettings.requireEmailSmtpVerification,
                  })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  formSettings.requireEmailSmtpVerification
                    ? 'bg-blue-700'
                    : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    formSettings.requireEmailSmtpVerification ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={Boolean(formSettings.requireRegistrationApproval)}
                onChange={(e) => setFormSettings({ ...formSettings, requireRegistrationApproval: e.target.checked })}
              />
              <div>
                <p className="font-semibold">Wajibkan Persetujuan Admin untuk Pendaftar Baru</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Jika aktif, pendaftar baru (Publisher/Advertiser) akan berstatus <span className="font-mono font-bold">pending</span> dan tidak dapat masuk ke dashboard sebelum disetujui Admin di menu User Management.
                </p>
              </div>
            </label>
            <label className="flex items-start gap-2.5 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={formSettings.registrationSmtpNotifyEnabled !== false}
                onChange={(e) => setFormSettings({ ...formSettings, registrationSmtpNotifyEnabled: e.target.checked })}
              />
              <div>
                <p className="font-semibold">Kirim Email Pemberitahuan Otomatis via SMTP (Daftar, Disetujui, &amp; Ditolak)</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Mengirim notifikasi otomatis ke Admin saat ada pendaftar baru dan ke pendaftar saat akunnya disetujui atau ditolak.
                </p>
              </div>
            </label>
          </div>

          {/* Test & Verify SMTP Box */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Verifikasi Koneksi &amp; Uji Coba Pengiriman Email SMTP
              </p>
              <button
                type="button"
                disabled={verifyingSmtp || testingSmtp}
                onClick={async () => {
                  setVerifyingSmtp(true);
                  setSmtpTestResult(null);
                  try {
                    const headers = await getAdminAuthHeaders();
                    const resp = await fetch('/api/admin/integrations-config/verify-smtp', {
                      method: 'POST',
                      headers,
                      body: JSON.stringify({ draftSmtp: smtpConfig }),
                    });
                    const data = await resp.json().catch(() => null);
                    if (resp.ok && data?.ok) {
                      setSmtpTestResult({
                        ok: true,
                        detail: data.detail || 'Koneksi SMTP terverifikasi.',
                        smtpMode: data.smtpMode,
                      });
                      onNotify('success', data.detail || 'Koneksi server SMTP berhasil diverifikasi!');
                    } else {
                      const errMsg = data?.detail || data?.error || 'Koneksi SMTP gagal diverifikasi.';
                      setSmtpTestResult({ ok: false, detail: errMsg });
                      onNotify('error', errMsg);
                    }
                  } catch (err: any) {
                    const msg = err?.message || 'Gagal menghubungi endpoint verifikasi SMTP.';
                    setSmtpTestResult({ ok: false, detail: msg });
                    onNotify('error', msg);
                  } finally {
                    setVerifyingSmtp(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-60 text-slate-800 dark:text-slate-200 text-[11px] font-semibold rounded-lg cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                <span>{verifyingSmtp ? 'Memeriksa Koneksi...' : 'Verifikasi Koneksi SMTP'}</span>
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                value={smtpTestEmail}
                onChange={(e) => setSmtpTestEmail(e.target.value)}
                placeholder={formSettings.contactEmail || 'admin@domainanda.com'}
                className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
              />
              <button
                type="button"
                disabled={testingSmtp || verifyingSmtp}
                onClick={async () => {
                  const target = (smtpTestEmail || formSettings.contactEmail || '').trim();
                  if (!target) {
                    onNotify('error', 'Masukkan alamat email tujuan uji coba SMTP.');
                    return;
                  }
                  setTestingSmtp(true);
                  setSmtpTestResult(null);
                  try {
                    const headers = await getAdminAuthHeaders();
                    const resp = await fetch('/api/admin/integrations-config/test-smtp', {
                      method: 'POST',
                      headers,
                      body: JSON.stringify({ toEmail: target, draftSmtp: smtpConfig }),
                    });
                    const data = await resp.json().catch(() => null);
                    await loadEmailLogs();
                    if (resp.ok && data?.ok) {
                      setSmtpTestResult({
                        ok: true,
                        detail: data.detail || 'Email uji coba berhasil dikirim.',
                        previewUrl: data.previewUrl,
                        smtpMode: data.smtpMode,
                      });
                      onNotify('success', data.detail || 'Email uji coba SMTP berhasil dikirim!');
                    } else {
                      const errMsg = data?.detail || data?.error || 'Gagal mengirim email uji coba SMTP.';
                      setSmtpTestResult({ ok: false, detail: errMsg });
                      onNotify('error', errMsg);
                    }
                  } catch (err: any) {
                    const msg = err?.message || 'Gagal menghubungi server SMTP.';
                    setSmtpTestResult({ ok: false, detail: msg });
                    onNotify('error', msg);
                  } finally {
                    setTestingSmtp(false);
                  }
                }}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{testingSmtp ? 'Mengirim Uji Coba...' : 'Kirim Email Uji Coba'}</span>
              </button>
            </div>
            {smtpTestResult && (
              <div
                className={`p-3 rounded-lg border text-xs space-y-1 ${
                  smtpTestResult.ok
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                    : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                }`}
              >
                <p className="font-semibold">{smtpTestResult.detail}</p>
                {smtpTestResult.previewUrl && (
                  <a
                    href={smtpTestResult.previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 underline font-mono text-[11px]"
                  >
                    <span>Lihat Pratinjau Email (Auto-SMTP Preview)</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={savingSmtpReg}
              onClick={async () => {
                setSavingSmtpReg(true);
                try {
                  const headers = await getAdminAuthHeaders();
                  const resp = await fetch('/api/admin/integrations-config', {
                    method: 'PUT',
                    headers,
                    body: JSON.stringify({ smtp: smtpConfig }),
                  });
                  const data = await resp.json().catch(() => null);
                  if (!resp.ok) {
                    throw new Error(data?.error || 'Gagal menyimpan konfigurasi SMTP.');
                  }
                  if (data?.smtp) {
                    const loadedSecurity =
                      data.smtp.security ||
                      (data.smtp.secure || Number(data.smtp.port) === 465 ? 'ssl' : 'tls');
                    setSmtpHasSavedPass(Boolean(data.smtp.hasSavedPass));
                    setSmtpConfig({ ...data.smtp, pass: '', security: loadedSecurity });
                  }
                  if (data?.smtpStatus) setSmtpStatus(data.smtpStatus);
                  const saved = await persistSettings(
                    formSettings,
                    'SMTP_AND_REGISTRATION_SETTINGS_UPDATED',
                    `smtpMode=${smtpConfig.mode} smtpSec=${smtpConfig.security || 'tls'} smtpRegVerify=${Boolean(formSettings.requireEmailSmtpVerification)} requireApproval=${Boolean(formSettings.requireRegistrationApproval)}`
                  );
                  if (saved) {
                    await onRefresh();
                    onNotify('success', 'Pengaturan SMTP, Layanan Email & Verifikasi Pendaftaran berhasil disimpan.');
                  }
                } catch (err: any) {
                  onNotify('error', err?.message || 'Gagal menyimpan pengaturan SMTP & persetujuan daftar.');
                } finally {
                  setSavingSmtpReg(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingSmtpReg ? 'Menyimpan...' : 'Simpan Pengaturan SMTP & Verifikasi Daftar'}</span>
            </button>
          </div>
        </div>

        {/* 2b-2. Email Templates (HTML Customizer) */}
        {renderEmailTemplatesSection()}

        {/* 2b-3. Email Logs (Audit Riwayat Email Keluar) */}
        {renderEmailLogsSection()}

        {/* 2c. API Key Payment Gateway (Midtrans, Xendit & PayPal) */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <KeyRound className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  API Key Payment Gateway (Midtrans, Xendit &amp; PayPal)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Tersedia API Key awal (Sandbox/Demo) untuk pengujian. Ganti dengan API Key akun Midtrans, Xendit, atau PayPal milik Anda agar top-up Advertiser langsung terhubung ke gateway resmi.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            {/* Midtrans */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  <span className="text-xs font-bold text-slate-900 dark:text-white">Midtrans (QRIS &amp; Virtual Account)</span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                    {paymentGateways.midtrans.serverKey.toLowerCase().includes('shortlinkudemo') ? 'Sandbox Demo Siap Diisi' : 'API Key Kustom Aktif'}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <select
                    value={paymentGateways.midtrans.environment}
                    onChange={(e) =>
                      setPaymentGateways((p) => ({
                        ...p,
                        midtrans: { ...p.midtrans, environment: e.target.value === 'production' ? 'production' : 'sandbox' },
                      }))
                    }
                    className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded text-[11px] font-mono"
                  >
                    <option value="sandbox">Sandbox</option>
                    <option value="production">Production</option>
                  </select>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paymentGateways.midtrans.enabled}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setPaymentGateways((p) => ({ ...p, midtrans: { ...p.midtrans, enabled: checked } }));
                        setFormSettings((s) => ({ ...s, midtransEnabled: checked }));
                      }}
                    />
                    <span>Aktif</span>
                  </label>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">Merchant ID</label>
                  <input
                    type="text"
                    value={paymentGateways.midtrans.merchantId}
                    onChange={(e) =>
                      setPaymentGateways((p) => ({ ...p, midtrans: { ...p.midtrans, merchantId: e.target.value } }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">Midtrans Client Key</label>
                  <input
                    type="text"
                    value={paymentGateways.midtrans.clientKey}
                    onChange={(e) =>
                      setPaymentGateways((p) => ({ ...p, midtrans: { ...p.midtrans, clientKey: e.target.value } }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">Midtrans Server Key</label>
                  <div className="relative">
                    <input
                      type={showGatewaySecrets.midtrans ? 'text' : 'password'}
                      value={paymentGateways.midtrans.serverKey}
                      onChange={(e) =>
                        setPaymentGateways((p) => ({ ...p, midtrans: { ...p.midtrans, serverKey: e.target.value } }))
                      }
                      className="w-full pl-3 pr-9 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowGatewaySecrets((s) => ({ ...s, midtrans: !s.midtrans }))}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showGatewaySecrets.midtrans ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Xendit */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
                  <span className="text-xs font-bold text-slate-900 dark:text-white">Xendit (Invoice, Virtual Account &amp; E-Wallet)</span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                    {paymentGateways.xendit.secretKey.toLowerCase().includes('shortlinku_demo') ? 'Sandbox Demo Siap Diisi' : 'API Key Kustom Aktif'}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <select
                    value={paymentGateways.xendit.environment}
                    onChange={(e) =>
                      setPaymentGateways((p) => ({
                        ...p,
                        xendit: { ...p.xendit, environment: e.target.value === 'production' ? 'production' : 'sandbox' },
                      }))
                    }
                    className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded text-[11px] font-mono"
                  >
                    <option value="sandbox">Sandbox</option>
                    <option value="production">Production</option>
                  </select>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paymentGateways.xendit.enabled}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setPaymentGateways((p) => ({ ...p, xendit: { ...p.xendit, enabled: checked } }));
                        setFormSettings((s) => ({ ...s, xenditEnabled: checked }));
                      }}
                    />
                    <span>Aktif</span>
                  </label>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">Xendit Public API Key</label>
                  <input
                    type="text"
                    value={paymentGateways.xendit.publicKey}
                    onChange={(e) =>
                      setPaymentGateways((p) => ({ ...p, xendit: { ...p.xendit, publicKey: e.target.value } }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">Xendit Secret API Key</label>
                  <div className="relative">
                    <input
                      type={showGatewaySecrets.xendit ? 'text' : 'password'}
                      value={paymentGateways.xendit.secretKey}
                      onChange={(e) =>
                        setPaymentGateways((p) => ({ ...p, xendit: { ...p.xendit, secretKey: e.target.value } }))
                      }
                      className="w-full pl-3 pr-9 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowGatewaySecrets((s) => ({ ...s, xendit: !s.xendit }))}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showGatewaySecrets.xendit ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">Webhook Verification Token</label>
                  <input
                    type="text"
                    value={paymentGateways.xendit.webhookToken}
                    onChange={(e) =>
                      setPaymentGateways((p) => ({ ...p, xendit: { ...p.xendit, webhookToken: e.target.value } }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                  />
                </div>
              </div>
            </div>

            {/* PayPal */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                  <span className="text-xs font-bold text-slate-900 dark:text-white">PayPal (Pembayaran Internasional USD)</span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                    {paymentGateways.paypal.clientSecret.toLowerCase().includes('shortlinku-paypal-sandbox') ? 'Sandbox Demo Siap Diisi' : 'API Key Kustom Aktif'}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <select
                    value={paymentGateways.paypal.environment}
                    onChange={(e) =>
                      setPaymentGateways((p) => ({
                        ...p,
                        paypal: { ...p.paypal, environment: e.target.value === 'live' ? 'live' : 'sandbox' },
                      }))
                    }
                    className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded text-[11px] font-mono"
                  >
                    <option value="sandbox">Sandbox</option>
                    <option value="live">Live Production</option>
                  </select>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paymentGateways.paypal.enabled}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setPaymentGateways((p) => ({ ...p, paypal: { ...p.paypal, enabled: checked } }));
                        setFormSettings((s) => ({ ...s, paypalEnabled: checked }));
                      }}
                    />
                    <span>Aktif</span>
                  </label>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">PayPal Client ID</label>
                  <input
                    type="text"
                    value={paymentGateways.paypal.clientId}
                    onChange={(e) =>
                      setPaymentGateways((p) => ({ ...p, paypal: { ...p.paypal, clientId: e.target.value } }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">PayPal Client Secret</label>
                  <div className="relative">
                    <input
                      type={showGatewaySecrets.paypal ? 'text' : 'password'}
                      value={paymentGateways.paypal.clientSecret}
                      onChange={(e) =>
                        setPaymentGateways((p) => ({ ...p, paypal: { ...p.paypal, clientSecret: e.target.value } }))
                      }
                      className="w-full pl-3 pr-9 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowGatewaySecrets((s) => ({ ...s, paypal: !s.paypal }))}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showGatewaySecrets.paypal ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">PayPal Business Email</label>
                  <input
                    type="email"
                    value={paymentGateways.paypal.businessEmail}
                    onChange={(e) =>
                      setPaymentGateways((p) => ({ ...p, paypal: { ...p.paypal, businessEmail: e.target.value } }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={savingGateways}
              onClick={async () => {
                setSavingGateways(true);
                try {
                  const headers = await getAdminAuthHeaders();
                  const resp = await fetch('/api/admin/integrations-config', {
                    method: 'PUT',
                    headers,
                    body: JSON.stringify({ paymentGateways }),
                  });
                  const data = await resp.json().catch(() => null);
                  if (!resp.ok) {
                    throw new Error(data?.error || 'Gagal menyimpan API Key Payment Gateway.');
                  }
                  if (data?.paymentGateways) setPaymentGateways(data.paymentGateways);
                  const nextSettings: PlatformSettings = {
                    ...formSettings,
                    midtransEnabled: paymentGateways.midtrans.enabled,
                    xenditEnabled: paymentGateways.xendit.enabled,
                    paypalEnabled: paymentGateways.paypal.enabled,
                  };
                  setFormSettings(nextSettings);
                  await persistSettings(
                    nextSettings,
                    'PAYMENT_GATEWAY_SETTINGS_UPDATED',
                    `midtrans=${paymentGateways.midtrans.enabled} xendit=${paymentGateways.xendit.enabled} paypal=${paymentGateways.paypal.enabled}`
                  );
                  await onRefresh();
                  onNotify('success', 'API Key Midtrans, Xendit & PayPal berhasil disimpan & disinkronkan.');
                } catch (err: any) {
                  onNotify('error', err?.message || 'Gagal menyimpan API Key Payment Gateway.');
                } finally {
                  setSavingGateways(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingGateways ? 'Menyimpan...' : 'Simpan API Key Payment Gateway'}</span>
            </button>
          </div>
        </div>

        {/* Transfer Bank Payment Method Settings for Advertiser Top-Up */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Building2 className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Metode Pembayaran Transfer Bank (Top-Up Advertiser)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Diisi oleh Admin &amp; Super Admin untuk menerima pembayaran atau top up saldo iklan Advertiser melalui transfer bank.
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={formSettings.bankTransferEnabled !== false}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setFormSettings({ ...formSettings, bankTransferEnabled: checked });
                }}
              />
              <span>Aktifkan Transfer Bank</span>
            </label>
          </div>

          {/* Add Bank Account Form */}
          <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Tambah Rekening Bank Penerima
              </p>
              <div className="flex flex-wrap gap-1.5">
                {['Bank BCA', 'Bank BRI', 'Bank BNI', 'Bank Mandiri', 'SeaBank', 'Bank Jago'].map((presetBank) => (
                  <button
                    key={presetBank}
                    type="button"
                    onClick={() => setNewBankName(presetBank)}
                    className={`px-2 py-0.5 rounded text-[11px] font-medium border cursor-pointer transition-colors ${
                      newBankName === presetBank
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    {presetBank}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nama Bank
                </label>
                <input
                  type="text"
                  value={newBankName}
                  onChange={(e) => setNewBankName(e.target.value)}
                  placeholder="Contoh: Bank BCA / BRI / Mandiri"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nomor Rekening Bank
                </label>
                <input
                  type="text"
                  value={newBankAccountNumber}
                  onChange={(e) => setNewBankAccountNumber(e.target.value)}
                  placeholder="Contoh: 8820194810"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nama Penerima (Atas Nama)
                </label>
                <input
                  type="text"
                  value={newBankAccountHolder}
                  onChange={(e) => setNewBankAccountHolder(e.target.value)}
                  placeholder="Contoh: PT Shortlinku Digital"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Rekening aktif otomatis tampil di halaman Top Up Saldo Advertiser.
              </p>
              <button
                type="button"
                disabled={savingBankAccounts}
                onClick={handleAddBankAccount}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{savingBankAccounts ? 'Menyimpan...' : 'Tambah & Simpan Rekening'}</span>
              </button>
            </div>
          </div>

          {/* Configured Bank Accounts List */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Daftar Rekening Penerima Terdaftar ({currentBankAccounts.length})
              </p>
              {currentBankAccounts.length === 0 && (
                <button
                  type="button"
                  onClick={() => handleSaveBankAccountsOnly(DEFAULT_BANK_TRANSFER_ACCOUNTS)}
                  className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Muat Rekening Default
                </button>
              )}
            </div>

            {currentBankAccounts.length === 0 ? (
              <div className="p-4 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada rekening Transfer Bank terdaftar. Isi formulir di atas untuk menambahkan rekening bank penerima.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                {currentBankAccounts.map((acc) => {
                  const isEditing = editingBankId === acc.id;
                  return (
                    <div
                      key={acc.id}
                      className="p-3.5 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      {isEditing ? (
                        <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={editBankName}
                            onChange={(e) => setEditBankName(e.target.value)}
                            placeholder="Nama Bank"
                            className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded text-xs"
                          />
                          <input
                            type="text"
                            value={editBankAccountNumber}
                            onChange={(e) => setEditBankAccountNumber(e.target.value)}
                            placeholder="Nomor Rekening"
                            className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded text-xs font-mono tabular-nums"
                          />
                          <input
                            type="text"
                            value={editBankAccountHolder}
                            onChange={(e) => setEditBankAccountHolder(e.target.value)}
                            placeholder="Nama Penerima"
                            className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded text-xs"
                          />
                        </div>
                      ) : (
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              {acc.bankName}
                            </span>
                            <span className="text-xs font-mono font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
                              {acc.accountNumber}
                            </span>
                            <span
                              className={`text-[10px] font-bold uppercase ${
                                acc.enabled !== false
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              · {acc.enabled !== false ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400">
                            Penerima: <span className="font-medium text-slate-800 dark:text-slate-200">{acc.accountHolder}</span>
                          </p>
                        </div>
                      )}

                      <div className="flex items-center gap-2 shrink-0">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              disabled={savingBankAccounts}
                              onClick={async () => {
                                if (!editBankName.trim() || !editBankAccountNumber.trim() || !editBankAccountHolder.trim()) {
                                  onNotify('error', 'Semua kolom rekening bank wajib diisi.');
                                  return;
                                }
                                const nextAccounts = currentBankAccounts.map((item) =>
                                  item.id === acc.id
                                    ? {
                                        ...item,
                                        bankName: editBankName.trim(),
                                        accountNumber: editBankAccountNumber.trim(),
                                        accountHolder: editBankAccountHolder.trim(),
                                      }
                                    : item
                                );
                                const ok = await handleSaveBankAccountsOnly(
                                  nextAccounts,
                                  formSettings.bankTransferEnabled ?? true,
                                  `Rekening ${editBankName.trim()} diperbarui.`
                                );
                                if (ok) setEditingBankId(null);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-[11px] font-semibold cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              <span>Simpan</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingBankId(null)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded text-[11px] font-semibold cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                              <span>Batal</span>
                            </button>
                          </>
                        ) : (
                          <>
                            <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={acc.enabled !== false}
                                onChange={(e) => {
                                  const nextAccounts = currentBankAccounts.map((item) =>
                                    item.id === acc.id ? { ...item, enabled: e.target.checked } : item
                                  );
                                  setFormSettings({ ...formSettings, advertiserBankAccounts: nextAccounts });
                                }}
                              />
                              <span>Aktif</span>
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBankId(acc.id);
                                setEditBankName(acc.bankName);
                                setEditBankAccountNumber(acc.accountNumber);
                                setEditBankAccountHolder(acc.accountHolder);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              disabled={savingBankAccounts}
                              onClick={async () => {
                                const nextAccounts = currentBankAccounts.filter((item) => item.id !== acc.id);
                                await handleSaveBankAccountsOnly(
                                  nextAccounts,
                                  formSettings.bankTransferEnabled ?? true,
                                  `Rekening ${acc.bankName} (${acc.accountNumber}) dihapus.`
                                );
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/50 rounded text-[11px] font-semibold text-red-700 dark:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Hapus</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={savingBankAccounts}
              onClick={() =>
                handleSaveBankAccountsOnly(
                  currentBankAccounts,
                  formSettings.bankTransferEnabled !== false
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingBankAccounts ? 'Menyimpan...' : 'Simpan Pengaturan Transfer Bank'}</span>
            </button>
          </div>
        </div>

        {/* Global Ad Network Controls & Fallback Ad */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white pb-2 border-b border-slate-100 dark:border-slate-800">
              Kontrol Jaringan Iklan Global (/ads.js) &amp; Fallback Ad
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Atur timer skip video, timer tutup interstitial, batas frekuensi iklan per sesi/jam, serta iklan cadangan jika kampanye utama kosong.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Skip Video (detik)
              </label>
              <input
                type="number"
                min="0"
                max="60"
                value={formSettings.skipAdAfterSeconds ?? 5}
                onChange={(e) => setFormSettings({ ...formSettings, skipAdAfterSeconds: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Close Interstitial (detik)
              </label>
              <input
                type="number"
                min="0"
                max="60"
                value={formSettings.interstitialCloseAfterSeconds ?? 5}
                onChange={(e) => setFormSettings({ ...formSettings, interstitialCloseAfterSeconds: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Durasi Native (detik)
              </label>
              <input
                type="number"
                min="1"
                max="120"
                value={formSettings.nativeDisplaySeconds ?? 8}
                onChange={(e) => setFormSettings({ ...formSettings, nativeDisplaySeconds: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Cooldown Iklan (detik)
              </label>
              <input
                type="number"
                min="0"
                max="3600"
                value={formSettings.adCooldownSeconds ?? 30}
                onChange={(e) => setFormSettings({ ...formSettings, adCooldownSeconds: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Max Ads / Visitor / Jam
              </label>
              <input
                type="number"
                min="1"
                max="100"
                value={formSettings.maxAdsPerVisitorHour ?? 6}
                onChange={(e) => setFormSettings({ ...formSettings, maxAdsPerVisitorHour: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Max Fullscreen / Sesi
              </label>
              <input
                type="number"
                min="1"
                max="50"
                value={formSettings.maxFullscreenPerSession ?? 3}
                onChange={(e) => setFormSettings({ ...formSettings, maxFullscreenPerSession: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Cap Video / Sesi
              </label>
              <input
                type="number"
                min="1"
                max="50"
                value={formSettings.videoFreqCapPerSession ?? 2}
                onChange={(e) => setFormSettings({ ...formSettings, videoFreqCapPerSession: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Cap Interstitial / Sesi
              </label>
              <input
                type="number"
                min="1"
                max="50"
                value={formSettings.interstitialFreqCapPerSession ?? 2}
                onChange={(e) => setFormSettings({ ...formSettings, interstitialFreqCapPerSession: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Cap Native / Sesi
              </label>
              <input
                type="number"
                min="1"
                max="50"
                value={formSettings.nativeFreqCapPerSession ?? 3}
                onChange={(e) => setFormSettings({ ...formSettings, nativeFreqCapPerSession: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm font-mono"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(formSettings.fallbackAdEnabled)}
                onChange={(e) => setFormSettings({ ...formSettings, fallbackAdEnabled: e.target.checked })}
              />
              <span>Aktifkan Fallback Ad (Ditampilkan otomatis saat tidak ada kampanye berbayar yang cocok)</span>
            </label>

            {formSettings.fallbackAdEnabled && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Judul Fallback Ad</label>
                  <input
                    type="text"
                    value={formSettings.fallbackAdTitle ?? ''}
                    onChange={(e) => setFormSettings({ ...formSettings, fallbackAdTitle: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Destination URL Fallback Ad</label>
                  <input
                    type="text"
                    value={formSettings.fallbackAdUrl ?? ''}
                    onChange={(e) => setFormSettings({ ...formSettings, fallbackAdUrl: e.target.value })}
                    placeholder="https://shortlinku.app"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">URL Gambar Fallback Ad (Opsional)</label>
                  <input
                    type="text"
                    value={formSettings.fallbackAdImageUrl ?? ''}
                    onChange={(e) => setFormSettings({ ...formSettings, fallbackAdImageUrl: e.target.value })}
                    placeholder="https://..."
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Deskripsi Fallback Ad</label>
                  <input
                    type="text"
                    value={formSettings.fallbackAdDescription ?? ''}
                    onChange={(e) => setFormSettings({ ...formSettings, fallbackAdDescription: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Public Landing Page Testimonials Management (5 Dynamic Slots) */}
        {(() => {
          const slots = getTestimonialSlots(formSettings.testimonials);
          const updateSlot = (slotIdx: number, patch: Partial<PublicTestimonial>) => {
            const nextSlots = slots.map((slot, idx) =>
              idx === slotIdx ? { ...slot, ...patch, updatedAt: new Date().toISOString() } : slot
            );
            setFormSettings({ ...formSettings, testimonials: nextSlots });
          };
          const activeCount = slots.filter(
            (s) => s.enabled !== false && s.name.trim().length > 0 && s.quote.trim().length > 0
          ).length;

          return (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-start gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <MessageSquareQuote className="w-4.5 h-4.5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Testimoni Pengguna — Halaman Beranda Publik (5 Slot)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Kelola hingga 5 testimoni asli Publisher/Advertiser yang tampil dalam carousel geser pada halaman depan. Slot yang kosong atau nonaktif tidak akan ditampilkan.
                    </p>
                  </div>
                </div>
                <span className="text-[11px] font-mono font-semibold text-blue-700 dark:text-blue-400 shrink-0">
                  {activeCount} / 5 Tayang
                </span>
              </div>

              <div className="space-y-4">
                {slots.map((slot, idx) => {
                  const initials = String(slot.name || '')
                    .trim()
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase())
                    .join('') || `T${idx + 1}`;
                  return (
                    <div
                      key={slot.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-slate-700/70">
                        <div className="flex items-center gap-2.5">
                          <span className="text-xs font-bold text-slate-900 dark:text-white">
                            Slot Testimoni #{idx + 1}
                          </span>
                          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={slot.enabled !== false}
                              onChange={(e) => updateSlot(idx, { enabled: e.target.checked })}
                            />
                            <span>Tampilkan jika terisi</span>
                          </label>
                        </div>

                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-0.5" title="Rating Bintang">
                            {[1, 2, 3, 4, 5].map((starVal) => (
                              <button
                                key={starVal}
                                type="button"
                                onClick={() => updateSlot(idx, { rating: starVal })}
                                className="p-0.5 cursor-pointer"
                                aria-label={`Beri ${starVal} bintang`}
                              >
                                <Star
                                  className={`w-4 h-4 ${
                                    starVal <= (slot.rating || 5)
                                      ? 'text-amber-400 fill-amber-400'
                                      : 'text-slate-300 dark:text-slate-600'
                                  }`}
                                />
                              </button>
                            ))}
                          </div>
                          {(slot.name || slot.quote || slot.avatarUrl) && (
                            <button
                              type="button"
                              onClick={() =>
                                updateSlot(idx, {
                                  name: '',
                                  role: '',
                                  company: '',
                                  quote: '',
                                  avatarUrl: '',
                                  rating: 5,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded border border-red-200 dark:border-red-900/50 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Kosongkan</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                        <div className="md:col-span-4 space-y-2">
                          <div className="flex items-center gap-3">
                            {slot.avatarUrl ? (
                              <img
                                src={slot.avatarUrl}
                                alt={slot.name || `Avatar ${idx + 1}`}
                                referrerPolicy="no-referrer"
                                className="w-12 h-12 rounded-full object-cover border border-slate-300 dark:border-slate-700 shrink-0 bg-white"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                                {initials}
                              </div>
                            )}
                            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                              <Upload className="w-3 h-3" />
                              <span>Upload Foto</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                className="hidden"
                                onChange={async (e) => {
                                  const file = e.target.files?.[0];
                                  e.target.value = '';
                                  if (!file) return;
                                  try {
                                    const dataUrl = await compressTestimonialAvatarFile(file);
                                    updateSlot(idx, { avatarUrl: dataUrl });
                                    onNotify('info', `Foto profil slot #${idx + 1} berhasil diproses.`);
                                  } catch (err: any) {
                                    onNotify('error', err?.message || 'Gagal mengunggah foto profil.');
                                  }
                                }}
                              />
                            </label>
                          </div>
                          <input
                            type="text"
                            value={slot.avatarUrl ?? ''}
                            onChange={(e) => updateSlot(idx, { avatarUrl: e.target.value })}
                            placeholder="Atau tempel URL foto profil (opsional)"
                            className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-lg text-[11px] font-mono"
                          />
                        </div>

                        <div className="md:col-span-8 space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <input
                              type="text"
                              value={slot.name}
                              onChange={(e) => updateSlot(idx, { name: e.target.value })}
                              placeholder="Nama Lengkap Pengguna"
                              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
                            />
                            <input
                              type="text"
                              value={slot.role}
                              onChange={(e) => updateSlot(idx, { role: e.target.value })}
                              placeholder="Jabatan / Profesi (mis: Publisher)"
                              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
                            />
                            <input
                              type="text"
                              value={slot.company ?? ''}
                              onChange={(e) => updateSlot(idx, { company: e.target.value })}
                              placeholder="Perusahaan / Media (opsional)"
                              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
                            />
                          </div>
                          <textarea
                            rows={2}
                            value={slot.quote}
                            onChange={(e) => updateSlot(idx, { quote: e.target.value })}
                            placeholder="Isi ulasan atau pengalaman pengguna menggunakan SHORTLINKU..."
                            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={savingTestimonials}
                  onClick={async () => {
                    setSavingTestimonials(true);
                    try {
                      const nextSettings: PlatformSettings = {
                        ...formSettings,
                        testimonials: slots,
                      };
                      const saved = await persistSettings(
                        nextSettings,
                        'TESTIMONIALS_UPDATED',
                        `active=${activeCount}/5`
                      );
                      if (!saved) return;
                      await onRefresh();
                      onNotify('success', `Testimoni pengguna (${activeCount} aktif dari 5 slot) berhasil disimpan.`);
                    } catch (err: any) {
                      onNotify('error', err?.message || 'Gagal menyimpan testimoni pengguna.');
                    } finally {
                      setSavingTestimonials(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingTestimonials ? 'Menyimpan...' : 'Simpan Testimoni Pengguna'}</span>
                </button>
              </div>
            </div>
          );
        })()}

        {renderAutoModerationCard(false)}

        <button type="submit" className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer">
          <Save className="w-3.5 h-3.5" />
          <span>Simpan Pengaturan Website &amp; Moderasi</span>
        </button>
      </form>
    );
  }

  // --- M. SYSTEM SETTINGS & AUDIT LOGS ---
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">System Settings, Integrations &amp; Audit Logs</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Audit 50 tabel Neon PostgreSQL, mode pemeliharaan, aturan suspend/banned otomatis, kesiapan gateway eksternal, backup database, dan catatan audit keamanan.</p>
      </div>

      <AdminNeonAuditSection getAdminAuthHeaders={getAdminAuthHeaders} onNotify={onNotify} />

      {renderAutoModerationCard(true)}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Kontrol Sistem &amp; Backup</h3>
            <span
              className={`text-[11px] font-mono font-bold uppercase ${
                formSettings.maintenanceMode
                  ? 'text-red-700 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {formSettings.maintenanceMode ? 'Maintenance Aktif' : 'Situs Normal'}
            </span>
          </div>

          <div className="p-4 border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 rounded-xl space-y-3.5">
            <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
              <div>
                <p className="font-bold text-slate-900 dark:text-white">
                  Maintenance Mode (Tutup Akses Redirect Sementara)
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Menampilkan pemberitahuan &amp; durasi perbaikan untuk Pengunjung, Publisher, dan Advertiser, serta mengeluarkan akun Publisher &amp; Advertiser secara otomatis.
                </p>
              </div>
              <input
                type="checkbox"
                checked={Boolean(formSettings.maintenanceMode)}
                onChange={(e) => setFormSettings({ ...formSettings, maintenanceMode: e.target.checked })}
                className="w-4 h-4 shrink-0"
              />
            </label>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Pemberitahuan Maintenance (Untuk Pengunjung, Publisher &amp; Advertiser)
              </label>
              <textarea
                rows={2}
                value={formSettings.maintenanceMessage ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, maintenanceMessage: e.target.value })}
                placeholder="Contoh: Situs sedang dalam peningkatan server & keamanan rutin. Silakan tunggu hingga hitung mundur selesai."
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                Durasi Waktu Maintenance (Menit)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {[15, 30, 60, 120, 240].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setFormSettings({ ...formSettings, maintenanceDurationMinutes: mins })}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                      Number(formSettings.maintenanceDurationMinutes || 60) === mins
                        ? 'bg-slate-900 dark:bg-blue-700 border-slate-900 dark:border-blue-700 text-white'
                        : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {mins >= 60 ? `${mins / 60} Jam` : `${mins} Menit`}
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={1}
                max={10080}
                value={formSettings.maintenanceDurationMinutes ?? 60}
                onChange={(e) =>
                  setFormSettings({
                    ...formSettings,
                    maintenanceDurationMinutes: Math.max(1, Number(e.target.value) || 30),
                  })
                }
                className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
              />
              {formSettings.maintenanceMode && formSettings.maintenanceEndsAt && (
                <p className="text-[11px] font-mono text-amber-800 dark:text-amber-300">
                  Estimasi selesai: {new Date(formSettings.maintenanceEndsAt).toLocaleString('id-ID')}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={async () => {
                try {
                  const nowMs = Date.now();
                  const mins = Math.max(1, Number(formSettings.maintenanceDurationMinutes || 60));
                  const active = Boolean(formSettings.maintenanceMode);
                  const next: PlatformSettings = {
                    ...formSettings,
                    maintenanceMode: active,
                    maintenanceDurationMinutes: mins,
                    maintenanceStartedAt: active ? new Date(nowMs).toISOString() : '',
                    maintenanceEndsAt: active ? new Date(nowMs + mins * 60000).toISOString() : '',
                    updatedAt: new Date(nowMs).toISOString(),
                  };
                  setFormSettings(next);
                  const saved = await persistSettings(
                    next,
                    'MAINTENANCE_MODE_TOGGLE',
                    `active=${active} duration=${mins}m`
                  );
                  if (!saved) return;
                  if (active) {
                    const nId = generateId('ntf');
                    await onRunServerAction?.('send_notification', {
                      id: nId,
                      userId: 'all',
                      type: 'maintenance',
                      title: `Pemberitahuan Maintenance (${mins} Menit)`,
                      message:
                        next.maintenanceMessage ||
                        `Situs dalam perbaikan selama ${mins} menit. Publisher & Advertiser dikeluarkan sementara.`,
                      createdAt: new Date(nowMs).toISOString(),
                    }).catch(() => false);
                  }
                  await onRefresh();
                  onNotify(
                    'info',
                    active
                      ? `Maintenance Mode AKTIF (${mins} menit). Publisher & Advertiser otomatis dikeluarkan.`
                      : 'Maintenance Mode DINONAKTIFKAN. Situs kembali normal.'
                  );
                } catch (err: any) {
                  onNotify('error', err?.message || 'Gagal menyimpan pengaturan Maintenance Mode.');
                }
              }}
              className={`w-full py-2 px-4 rounded-lg text-xs font-semibold text-white cursor-pointer ${
                formSettings.maintenanceMode
                  ? 'bg-red-700 hover:bg-red-800'
                  : 'bg-blue-700 hover:bg-blue-800'
              }`}
            >
              {formSettings.maintenanceMode
                ? 'Terapkan & Aktifkan Maintenance (+ Keluarkan Publisher/Advertiser)'
                : 'Simpan Status Normal (Nonaktifkan Maintenance)'}
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Ekspor Backup Database (JSON)</span>
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Status Layanan Eksternal &amp; API Key</h3>
          <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span>Firebase Auth &amp; Cloud Firestore</span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">Terhubung &amp; Aktif</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span>Midtrans Gateway ({paymentGateways.midtrans.environment})</span>
              <span className={`font-semibold ${paymentGateways.midtrans.enabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}`}>
                {!paymentGateways.midtrans.enabled
                  ? 'Dinonaktifkan'
                  : paymentGateways.midtrans.serverKey.toLowerCase().includes('shortlinkudemo')
                  ? 'Sandbox Demo Siap Diisi'
                  : 'API Key Aktif'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span>Xendit Gateway ({paymentGateways.xendit.environment})</span>
              <span className={`font-semibold ${paymentGateways.xendit.enabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}`}>
                {!paymentGateways.xendit.enabled
                  ? 'Dinonaktifkan'
                  : paymentGateways.xendit.secretKey.toLowerCase().includes('shortlinku_demo')
                  ? 'Sandbox Demo Siap Diisi'
                  : 'API Key Aktif'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span>PayPal Checkout ({paymentGateways.paypal.environment})</span>
              <span className={`font-semibold ${paymentGateways.paypal.enabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}`}>
                {!paymentGateways.paypal.enabled
                  ? 'Dinonaktifkan'
                  : paymentGateways.paypal.clientSecret.toLowerCase().includes('shortlinku-paypal-sandbox')
                  ? 'Sandbox Demo Siap Diisi'
                  : 'API Key Aktif'}
              </span>
            </div>
            <div className="flex justify-between py-1.5">
              <span>SMTP Email &amp; Verifikasi Daftar</span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {smtpStatus?.mode === 'custom_hosting'
                  ? `Custom Hosting (${smtpStatus.host} · ${(smtpStatus.security || 'tls').toUpperCase()})`
                  : 'Auto-SMTP Relay Aktif'}{' '}
                · {settings.requireEmailSmtpVerification ? 'Verifikasi SMTP Wajib' : 'Verifikasi Opsional'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {renderEmailLogsSection()}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm text-slate-900 dark:text-white">
          Audit Logs ({auditLogs.length})
        </div>
        <div className="max-h-80 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                <th className="py-2.5 px-4">Waktu</th>
                <th className="py-2.5 px-4">Aktor</th>
                <th className="py-2.5 px-4">Aksi</th>
                <th className="py-2.5 px-4">Target</th>
                <th className="py-2.5 px-4">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-slate-700 dark:text-slate-300">
              {auditLogs.slice(0, 50).map((a) => (
                <tr key={a.id}>
                  <td className="py-2 px-4 text-slate-500 dark:text-slate-400">{new Date(a.createdAt).toLocaleString('id-ID')}</td>
                  <td className="py-2 px-4">{a.actorId.slice(0, 10)}...</td>
                  <td className="py-2 px-4 font-semibold text-slate-900 dark:text-white">{a.action}</td>
                  <td className="py-2 px-4">{a.targetType}:{a.targetId.slice(0, 10)}</td>
                  <td className="py-2 px-4 text-slate-600 dark:text-slate-400">{a.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
