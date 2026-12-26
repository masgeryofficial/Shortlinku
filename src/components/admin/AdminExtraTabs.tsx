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
  Search,
  Image as ImageIcon,
  Upload,
  RotateCcw,
  Ban,
  ShieldCheck,
  Server,
  Code,
  FileCode2,
  History,
  RefreshCw,
  Monitor,
  Smartphone,
  Palette,
  Power,
  Database,
  MoreVertical,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { writeAuditLog } from '../../lib/dbService';
import { AdminNeonAuditSection } from './AdminNeonAuditSection';
import { AdminFirestoreBackupSection } from './AdminFirestoreBackupSection';
import { AdminSettingsCenter } from './settings/AdminSettingsCenter';
import { mergeTestimonialSlotsNonDestructively } from '../../lib/testimonialsModel';
import {
  DEFAULT_BANK_TRANSFER_ACCOUNTS,
  DEFAULT_PLATFORM_SETTINGS,
  formatIdr,
  formatUsdClean,
  generateId,
} from '../../lib/defaults';
import {
  EMAIL_TEMPLATE_KEYS,
  EMAIL_TEMPLATE_META_LIST,
  EMAIL_TEMPLATE_META_MAP,
  OFFICIAL_GLOBAL_EMAIL_BANNER_PATH,
  OFFICIAL_GLOBAL_EMAIL_LOGO_PATH,
  buildSampleTemplateVariables,
  ensurePasswordResetCtaTemplate,
  getDefaultPasswordResetCtaUrl,
  isDefaultCatalogEmailAssetUrl,
  isLegacyFirebaseStorageEmailAssetUrl,
  isLoginRedirectUrl,
  isPasswordChangedTemplateKey,
  isPasswordResetTemplateKey,
  isRetiredEmailAssetUrl,
  resolvePasswordResetCtaWithToken,
  type EmailTemplateRoleGroup,
} from '../../lib/emailTemplateMeta';
import { VerificationBadge } from '../VerificationBadge';
import { AdminSupportWorkspaces } from './AdminSupportWorkspaces';
import { AdminNotificationsTab } from './AdminNotificationsTab';
import {
  AdCampaign,
  AdvertiserTopup,
  AuditLog,
  BankTransferAccount,
  CountryCpmRate,
  LinkClick,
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
  IdentityVerification,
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
  isSuperAdmin?: boolean;
  identityVerifications?: IdentityVerification[];
  onNavigateTab?: (tab: string) => void;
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
  isSuperAdmin = false,
  identityVerifications = [],
  onNavigateTab,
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
  const [activeWdMenuId, setActiveWdMenuId] = useState<string | null>(null);
  const [activeTopupMenuId, setActiveTopupMenuId] = useState<string | null>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.admin-action-dropdown')) {
        setActiveWdMenuId(null);
        setActiveTopupMenuId(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveWdMenuId(null);
        setActiveTopupMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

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

  // Global SEO & testimonials saving state + server RBAC flag
  const [savingSeo, setSavingSeo] = useState(false);
  const [savingTestimonials, setSavingTestimonials] = useState(false);
  const [serverIsSuperAdmin, setServerIsSuperAdmin] = useState(false);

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
      businessEmail: '',
    },
  });
  const [gatewaysLoaded, setGatewaysLoaded] = useState(false);
  const [gatewaysLoadError, setGatewaysLoadError] = useState<string | null>(null);
  const [savingGateways, setSavingGateways] = useState(false);
  const [showGatewaySecrets, setShowGatewaySecrets] = useState({
    midtrans: false,
    xendit: false,
    paypal: false,
  });

  const buildFallbackEmailTemplates = (): AdminEmailTemplatesConfig => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return EMAIL_TEMPLATE_META_LIST.reduce((acc, meta) => {
      acc[meta.key] = {
        subject: `${meta.label} — {{siteName}}`,
        html: `<table data-shortlinku-template-v2="1" data-template-key="${meta.key}" role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;"><tr><td data-global-brand-header="1" data-welcome-brand-header="1" style="background:#ffffff;padding:16px 24px;border-bottom:1px solid #e2e8f0;"><img src="{{logoUrl}}" alt="{{siteName}}" width="168" border="0" style="display:block;max-height:40px;width:auto;max-width:176px;height:auto;border:0;outline:none;text-decoration:none;" /></td></tr><tr><td data-global-hero-banner="1" style="background:#0f172a;padding:0;line-height:0;"><img src="{{bannerUrl}}" alt="${meta.label}" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;outline:none;text-decoration:none;" /></td></tr><tr><td style="padding:24px;color:#0f172a;font-size:14px;line-height:1.6;"><h2 style="margin:0 0 10px;">${meta.label}</h2><p style="margin:0 0 14px;">${meta.description}</p><a href="{{ctaUrl}}" style="display:inline-block;background:{{primaryColor}};color:#ffffff;padding:11px 22px;border-radius:8px;text-decoration:none;font-weight:700;">{{ctaText}}</a></td></tr></table>`,
        enabled: true,
        designConfig: {
          logoUrl: '',
          bannerUrl: '',
          showBanner: true,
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
    typeof window !== 'undefined' ? window.location.origin : ''
  );
  const [serverPreview, setServerPreview] = useState<{
    key: EmailTemplateType;
    subject: string;
    html: string;
    logoUrl: string;
    bannerUrl: string;
  } | null>(null);
  const [previewAssetDataUrls, setPreviewAssetDataUrls] = useState<Record<string, string>>({});
  const [assetPreloadNonce, setAssetPreloadNonce] = useState(0);
  const [emailBranding, setEmailBranding] = useState<EmailBrandingConfig>({
    id: 'global',
    logoUrl: OFFICIAL_GLOBAL_EMAIL_LOGO_PATH,
    bannerUrl: OFFICIAL_GLOBAL_EMAIL_BANNER_PATH,
    primaryColor: '#2563eb',
    headerBgColor: '#ffffff',
    footerText: '© {{year}} {{siteName}} · Platform Shortlink & Jaringan Iklan Digital',
    applyGlobally: true,
  });
  const [savingBranding, setSavingBranding] = useState(false);
  const [uploadingGlobalAsset, setUploadingGlobalAsset] = useState<'logo' | 'banner' | null>(null);
  const [syncingInternalAssets, setSyncingInternalAssets] = useState(false);
  const [verifyingAssets, setVerifyingAssets] = useState(false);
  const [assetVerifyResult, setAssetVerifyResult] = useState<{
    ok: boolean;
    internalHostingOk?: boolean;
    smtpInlineCidReady?: boolean;
    externalOk?: boolean;
    activePublicBaseUrl?: string;
    isPreviewRuntime?: boolean;
    internalProbes?: {
      logo?: { path?: string; ok?: boolean; status?: number | null; contentType?: string; error?: string | null };
      banner?: { path?: string; ok?: boolean; status?: number | null; contentType?: string; error?: string | null };
    };
    logoProbe?: { url?: string; ok?: boolean; status?: number | null; contentType?: string; isPreviewCookieGate?: boolean; error?: string | null };
    bannerProbe?: { url?: string; ok?: boolean; status?: number | null; contentType?: string; isPreviewCookieGate?: boolean; error?: string | null };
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
        const raw = window.sessionStorage.getItem('shortlinku_local_auth_session');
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

  const reloadGatewaysConfig = React.useCallback(async () => {
    setGatewaysLoadError(null);
    try {
      const baseHeaders = await getAdminAuthHeaders();
      const headers = { ...baseHeaders, 'Cache-Control': 'no-store', 'X-Requested-With': 'XMLHttpRequest' };
      const integResp = await fetch('/api/admin/integrations-config', { headers, cache: 'no-store' });
      const data = await integResp.json().catch(() => null);
      if (!integResp.ok) {
        const msg = data?.error || `Gagal memuat konfigurasi integrasi (${integResp.status}).`;
        setGatewaysLoadError(msg);
        return;
      }
      setServerIsSuperAdmin(Boolean(data?.isSuperAdmin));
      if (data?.smtp) {
        const loadedSecurity =
          data.smtp.security ||
          (data.smtp.secure || Number(data.smtp.port) === 465 ? 'ssl' : 'tls');
        setSmtpHasSavedPass(Boolean(data.smtp.hasSavedPass));
        setSmtpConfig({ ...data.smtp, pass: '', security: loadedSecurity });
      }
      if (data?.paymentGateways) {
        setPaymentGateways(data.paymentGateways);
      }
      if (data?.smtpStatus) setSmtpStatus(data.smtpStatus);
      if (data?.emailBranding) {
        setEmailBranding((prev) => ({ ...prev, ...data.emailBranding }));
      }
      setGatewaysLoaded(true);
    } catch (err: any) {
      setGatewaysLoadError(err?.message || 'Gagal terhubung ke server untuk memuat Payment Gateway.');
    }
  }, [adminToken, isFirebaseAdmin]);

  useEffect(() => {
    if (tab !== 'website_settings' && tab !== 'system') return;
    let cancelled = false;
    (async () => {
      try {
        const baseHeaders = await getAdminAuthHeaders();
        const headers = { ...baseHeaders, 'Cache-Control': 'no-store', 'X-Requested-With': 'XMLHttpRequest' };
        const [integResp, tplResp] = await Promise.all([
          fetch('/api/admin/integrations-config', { headers, cache: 'no-store' }),
          fetch('/api/admin/email-templates', { headers, cache: 'no-store' }),
        ]);
        if (cancelled) return;
        const integData = await integResp.json().catch(() => null);
        if (integResp.ok && integData) {
          if (!cancelled) {
            setGatewaysLoadError(null);
            setServerIsSuperAdmin(Boolean(integData?.isSuperAdmin));
            if (integData?.smtp) {
              const loadedSecurity =
                integData.smtp.security ||
                (integData.smtp.secure || Number(integData.smtp.port) === 465 ? 'ssl' : 'tls');
              setSmtpHasSavedPass(Boolean(integData.smtp.hasSavedPass));
              setSmtpConfig({ ...integData.smtp, pass: '', security: loadedSecurity });
            }
            if (integData?.paymentGateways) setPaymentGateways(integData.paymentGateways);
            if (integData?.smtpStatus) setSmtpStatus(integData.smtpStatus);
            if (integData?.emailBranding) {
              setEmailBranding((prev) => ({ ...prev, ...integData.emailBranding }));
            }
            setGatewaysLoaded(true);
          }
        } else if (!cancelled) {
          setGatewaysLoadError(
            integData?.error || `Gagal memuat konfigurasi Payment Gateway (${integResp.status}).`
          );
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
      } catch (err: any) {
        if (!cancelled) {
          setGatewaysLoadError(err?.message || 'Gagal memuat konfigurasi dari database.');
        }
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
    activeDraftForPreview?.designConfig?.showBanner,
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

  const extractInternalEmailAssetPath = (rawUrl: string | undefined): string | null => {
    const clean = String(rawUrl || '').trim();
    if (!clean || isRetiredEmailAssetUrl(clean) || isLegacyFirebaseStorageEmailAssetUrl(clean)) {
      return null;
    }
    if (/^\/email-assets\/[A-Za-z0-9._-]+$/i.test(clean)) {
      return clean;
    }
    try {
      const parsed = new URL(clean);
      const h = parsed.hostname.toLowerCase();
      const browserHost = typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : '';
      let activeHost = '';
      try {
        activeHost = activePublicBaseUrl ? new URL(activePublicBaseUrl).hostname.toLowerCase() : '';
      } catch {
        activeHost = '';
      }
      const isAppHost =
        h === 'localhost' ||
        h === '127.0.0.1' ||
        h === '0.0.0.0' ||
        h === 'shortlinku.app' ||
        h === 'www.shortlinku.app' ||
        h.startsWith('ais-dev-') ||
        h.startsWith('ais-pre-') ||
        (browserHost && h === browserHost) ||
        (activeHost && h === activeHost);
      if (isAppHost && /^\/email-assets\/[A-Za-z0-9._-]+$/i.test(parsed.pathname)) {
        return parsed.pathname;
      }
    } catch {
      return null;
    }
    return null;
  };

  useEffect(() => {
    if (tab !== 'website_settings' && tab !== 'system') return;
    if (typeof window === 'undefined') return;
    let cancelled = false;
    const candidates = new Set<string>([
      OFFICIAL_GLOBAL_EMAIL_LOGO_PATH,
      OFFICIAL_GLOBAL_EMAIL_BANNER_PATH,
    ]);
    const maybeAdd = (raw: string | undefined) => {
      const p = extractInternalEmailAssetPath(raw);
      if (p) candidates.add(p);
    };
    maybeAdd(emailBranding.logoUrl);
    maybeAdd(emailBranding.bannerUrl);
    maybeAdd(activeDraftForPreview?.designConfig?.logoUrl);
    maybeAdd(activeDraftForPreview?.designConfig?.bannerUrl);
    maybeAdd(serverPreview?.logoUrl);
    maybeAdd(serverPreview?.bannerUrl);

    for (const relPath of candidates) {
      if (previewAssetDataUrls[relPath] && assetPreloadNonce === 0) continue;
      (async () => {
        try {
          const sameOriginUrl = `${window.location.origin.replace(/\/+$/, '')}${relPath}`;
          const resp = await fetch(sameOriginUrl, { credentials: 'include', cache: 'no-cache' });
          if (!resp.ok || cancelled) return;
          const ct = resp.headers.get('content-type') || '';
          if (!ct.toLowerCase().startsWith('image/')) return;
          const blob = await resp.blob();
          if (cancelled || blob.size === 0) return;
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('Failed to read image blob'));
            reader.onload = () => resolve(String(reader.result || ''));
            reader.readAsDataURL(blob);
          });
          if (!cancelled && dataUrl.startsWith('data:image/')) {
            setPreviewAssetDataUrls((prev) => (prev[relPath] === dataUrl ? prev : { ...prev, [relPath]: dataUrl }));
          }
        } catch {
          // Keep same-origin URL fallback if offline
        }
      })();
    }
    return () => {
      cancelled = true;
    };
  }, [
    tab,
    assetPreloadNonce,
    emailBranding.logoUrl,
    emailBranding.bannerUrl,
    activeDraftForPreview?.designConfig?.logoUrl,
    activeDraftForPreview?.designConfig?.bannerUrl,
    serverPreview?.logoUrl,
    serverPreview?.bannerUrl,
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
    return mergeTestimonialSlotsNonDestructively(raw);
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
                        <td className="py-3 px-4 text-right relative admin-action-dropdown">
                          {(w.status === 'pending' || w.status === 'approved') && (
                            <div>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveWdMenuId(activeWdMenuId === w.id ? null : w.id);
                                  setActiveTopupMenuId(null);
                                }}
                                className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                                aria-label="Aksi Admin"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>
                              {activeWdMenuId === w.id && (
                                <div className="absolute right-4 mt-1 w-48 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-30 py-1 text-left">
                                  {w.status === 'pending' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveWdMenuId(null);
                                        processWithdrawal(w, 'approved', '', 'Penarikan disetujui & dijadwalkan untuk transfer.');
                                      }}
                                      className="w-full px-4 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 font-medium flex items-center gap-2 cursor-pointer"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
                                      <span>Approve</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveWdMenuId(null);
                                      setWdActionModal({ wd: w, action: 'paid' });
                                      setReceiptUrl('');
                                      setAdminNote('Transfer berhasil diproses ke rekening tujuan.');
                                    }}
                                    className="w-full px-4 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 font-medium flex items-center gap-2 cursor-pointer"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                    <span>Mark Paid</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveWdMenuId(null);
                                      setWdActionModal({ wd: w, action: 'refunded' });
                                      setReceiptUrl('');
                                      setAdminNote('Dana dikembalikan ke saldo tersedia Publisher.');
                                    }}
                                    className="w-full px-4 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 font-medium flex items-center gap-2 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
                                    <span>Kembalikan</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveWdMenuId(null);
                                      setWdActionModal({ wd: w, action: 'rejected' });
                                      setReceiptUrl('');
                                      setAdminNote('Penarikan ditolak karena tidak memenuhi syarat verifikasi.');
                                    }}
                                    className="w-full px-4 py-2 text-xs text-red-600 dark:text-red-400 hover:bg-slate-50 dark:hover:bg-slate-700/60 font-medium flex items-center gap-2 cursor-pointer"
                                  >
                                    <Ban className="w-3.5 h-3.5 text-red-600" />
                                    <span>Reject</span>
                                  </button>
                                </div>
                              )}
                            </div>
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
                          <td className="py-3 px-4 text-right relative admin-action-dropdown">
                            {(tp.status === 'pending' || tp.status === 'awaiting_verification') && (
                              <div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveTopupMenuId(activeTopupMenuId === tp.id ? null : tp.id);
                                    setActiveWdMenuId(null);
                                  }}
                                  className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                                  aria-label="Aksi Admin Top-up"
                                >
                                  <MoreVertical className="w-4 h-4" />
                                </button>
                                {activeTopupMenuId === tp.id && (
                                  <div className="absolute right-4 mt-1 w-52 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-30 py-1 text-left">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveTopupMenuId(null);
                                        processTopup(tp, 'paid');
                                      }}
                                      className="w-full px-4 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 font-medium flex items-center gap-2 cursor-pointer"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                      <span>Approve &amp; Kredit Saldo</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveTopupMenuId(null);
                                        processTopup(tp, 'rejected');
                                      }}
                                      className="w-full px-4 py-2 text-xs text-red-600 dark:text-red-400 hover:bg-slate-50 dark:hover:bg-slate-700/60 font-medium flex items-center gap-2 cursor-pointer"
                                    >
                                      <Ban className="w-3.5 h-3.5 text-red-600" />
                                      <span>Reject</span>
                                    </button>
                                  </div>
                                )}
                              </div>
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
                    {isSuperAdmin && (
                                <div className="w-full basis-full mt-3 p-3 rounded-lg border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/20 space-y-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-bold text-slate-700 dark:text-slate-200">Monetisasi:</span>
                                    <span className="font-bold text-indigo-700 dark:text-indigo-300">
                                      {(w.monetizationStatus || 'pending').toUpperCase()}
                                    </span>
                                    {w.monetizationReason && (
                                      <span className="text-slate-500 dark:text-slate-400">
                                        Catatan: {w.monetizationReason}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                    <button type="button" onClick={async () => {
                                      if (!requireFirebaseAdmin()) return;
                                      try {
                                        await onRunServerAction?.('website_monetization_status', {
                                          id: w.id, monetizationStatus: 'approved', reason: ''
                                        });
                                        await onRefresh();
                                        onNotify('success', `Monetisasi ${w.domain} disetujui.`);
                                      } catch (err: any) {
                                        onNotify('error', err?.message || 'Gagal menyetujui monetisasi.');
                                      }
                                    }} className="px-2.5 py-1.5 rounded-md bg-indigo-700 text-white font-semibold">
                                      Approve Monetisasi
                                    </button>
                                    <button type="button" onClick={async () => {
                                      if (!requireFirebaseAdmin()) return;
                                      const reason = (siteRejectReasons[w.id] ?? '').trim();
                                      if (!reason) {
                                        onNotify('error', 'Isi alasan pada kolom alasan moderasi terlebih dahulu.');
                                        return;
                                      }
                                      try {
                                        await onRunServerAction?.('website_monetization_status', {
                                          id: w.id, monetizationStatus: 'needs_improvement', reason
                                        });
                                        await onRefresh();
                                        onNotify('info', `Website ${w.domain} perlu diperbaiki.`);
                                      } catch (err: any) {
                                        onNotify('error', err?.message || 'Gagal memperbarui status monetisasi.');
                                      }
                                    }} className="px-2.5 py-1.5 rounded-md border border-amber-300 text-amber-800 dark:text-amber-300 font-semibold">
                                      Perlu Perbaikan
                                    </button>
                                    <button type="button" onClick={async () => {
                                      if (!requireFirebaseAdmin()) return;
                                      const reason = (siteRejectReasons[w.id] ?? '').trim();
                                      if (!reason) {
                                        onNotify('error', 'Isi alasan penolakan pada kolom alasan moderasi terlebih dahulu.');
                                        return;
                                      }
                                      try {
                                        await onRunServerAction?.('website_monetization_status', {
                                          id: w.id, monetizationStatus: 'rejected', reason
                                        });
                                        await onRefresh();
                                        onNotify('info', `Monetisasi ${w.domain} ditolak.`);
                                      } catch (err: any) {
                                        onNotify('error', err?.message || 'Gagal menolak monetisasi.');
                                      }
                                    }} className="px-2.5 py-1.5 rounded-md border border-red-300 text-red-700 dark:text-red-400 font-semibold">
                                      Tolak Monetisasi
                                    </button>
                                  </div>
                                </div>
                              )}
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
      <AdminNotificationsTab
        adminToken={adminToken}
        users={users}
        onNotify={onNotify}
      />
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
      {(() => {
        const providerIsVision = (formSettings.kycProvider || 'gemini_vision') === 'gemini_vision';
        const autoKycActive = providerIsVision && Boolean(formSettings.autoKycApprovalEnabled ?? true);
        return (
          <div className="border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/30 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-blue-950 dark:text-blue-200">Persetujuan Verifikasi Identitas (KYC) Otomatis oleh Sistem</p>
              <p className="text-[11px] text-blue-900/80 dark:text-blue-300/90 mt-0.5">
                {providerIsVision
                  ? 'Jika aktif, sistem otomatis menyetujui atau menolak pengajuan KTP + scan wajah saat lolos validasi; jika nonaktif, seluruh permintaan masuk antrean review Admin.'
                  : 'Provider KYC saat ini diatur ke Manual / Eksternal belum dikonfigurasi, sehingga persetujuan otomatis tidak diaktifkan.'}
              </p>
            </div>
            <label
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-xs font-semibold text-blue-950 dark:text-blue-200 shrink-0 ${
                providerIsVision ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'
              }`}
            >
              <input
                type="checkbox"
                disabled={!providerIsVision}
                checked={autoKycActive}
                onChange={(e) => setFormSettings({ ...formSettings, autoKycApprovalEnabled: e.target.checked })}
              />
              <span>{autoKycActive ? 'Otomatis Sistem Aktif' : 'Manual Admin Saja'}</span>
            </label>
          </div>
        );
      })()}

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

  const getBrowserSameOriginBase = () => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return window.location.origin.replace(/\/+$/, '');
    }
    return toPublicClientEmailOrigin(activePublicBaseUrl || '');
  };

  const toPublicClientEmailOrigin = (rawUrl: string) => {
    const clean = String(rawUrl || '').trim().replace(/\/+$/, '');
    if (!clean) return typeof window !== 'undefined' ? window.location.origin.replace(/\/+$/, '') : '';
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
    const sameOriginBase = getBrowserSameOriginBase();
    const fallbackInternal = extractInternalEmailAssetPath(fallbackPath) || OFFICIAL_GLOBAL_EMAIL_LOGO_PATH;
    const clean = String(u || '').trim();
    if (!clean || isRetiredEmailAssetUrl(clean) || isLegacyFirebaseStorageEmailAssetUrl(clean)) {
      return previewAssetDataUrls[fallbackInternal] || `${sameOriginBase}${fallbackInternal}`;
    }
    const internalPath = extractInternalEmailAssetPath(clean);
    if (internalPath) {
      return previewAssetDataUrls[internalPath] || `${sameOriginBase}${internalPath}`;
    }
    if (/^\//.test(clean) && !clean.startsWith('//')) {
      return `${sameOriginBase}${clean}`;
    }
    try {
      const parsed = new URL(clean);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return previewAssetDataUrls[fallbackInternal] || `${sameOriginBase}${fallbackInternal}`;
      }
      return parsed.toString();
    } catch {
      return previewAssetDataUrls[fallbackInternal] || `${sameOriginBase}${fallbackInternal}`;
    }
  };

  const rewritePreviewHtmlAssetsForSandbox = (rawHtml: string) => {
    const sameOriginBase = getBrowserSameOriginBase();
    return String(rawHtml || '').replace(/(<img\b[^>]*\bsrc=)(["'])([^"']+)\2/gi, (_m, prefix, quote, rawSrc) => {
      const decodedSrc = String(rawSrc || '').replace(/&amp;/g, '&').trim();
      const internalPath = extractInternalEmailAssetPath(decodedSrc);
      if (internalPath) {
        const nextSrc = previewAssetDataUrls[internalPath] || `${sameOriginBase}${internalPath}`;
        return `${prefix}${quote}${nextSrc}${quote}`;
      }
      return `${prefix}${quote}${rawSrc}${quote}`;
    });
  };

  const renderEmailTemplatePreviewHtml = (type: EmailTemplateType) => {
    if (serverPreview && serverPreview.key === type && serverPreview.html) {
      return {
        renderedSubject: serverPreview.subject,
        srcDoc: rewritePreviewHtmlAssetsForSandbox(serverPreview.html),
      };
    }
    const meta = EMAIL_TEMPLATE_META_MAP[type];
    const tpl = emailTemplates[type] || defaultEmailTemplates[type] || FALLBACK_EMAIL_TEMPLATES[type];
    const origin = toPublicClientEmailOrigin(
      activePublicBaseUrl || (typeof window !== 'undefined' ? window.location.origin : '')
    );
    const sameOriginBase = getBrowserSameOriginBase();
    const baseVars = buildSampleTemplateVariables(
      origin,
      formSettings.siteName || 'SHORTLINKU',
      formSettings.contactEmail || 'support@shortlinku.app'
    );
    const design = tpl?.designConfig || {};
    const showBanner = design.showBanner !== false;
    const defaultCtaForType = isPasswordResetTemplateKey(type)
      ? resolvePasswordResetCtaWithToken(design.ctaUrl, origin, baseVars.resetToken, baseVars.resetUrl)
      : isPasswordChangedTemplateKey(type)
      ? design.ctaUrl && !/\/(reset-password|pengaturan-akun|login)\b/i.test(design.ctaUrl)
        ? design.ctaUrl
        : `${origin}/contact`
      : design.ctaUrl || `${origin}${meta.defaultCtaPath}`;
    const useGlobalBranding = emailBranding.applyGlobally !== false;
    const cleanGlobalLogo =
      isRetiredEmailAssetUrl(emailBranding.logoUrl) || isLegacyFirebaseStorageEmailAssetUrl(emailBranding.logoUrl)
        ? OFFICIAL_GLOBAL_EMAIL_LOGO_PATH
        : String(emailBranding.logoUrl || '').trim() || OFFICIAL_GLOBAL_EMAIL_LOGO_PATH;
    const cleanGlobalBanner =
      isRetiredEmailAssetUrl(emailBranding.bannerUrl) || isLegacyFirebaseStorageEmailAssetUrl(emailBranding.bannerUrl)
        ? OFFICIAL_GLOBAL_EMAIL_BANNER_PATH
        : String(emailBranding.bannerUrl || '').trim() || OFFICIAL_GLOBAL_EMAIL_BANNER_PATH;
    const cleanDesignLogo =
      isRetiredEmailAssetUrl(design.logoUrl) || isLegacyFirebaseStorageEmailAssetUrl(design.logoUrl)
        ? ''
        : String(design.logoUrl || '').trim();
    const cleanDesignBanner =
      isRetiredEmailAssetUrl(design.bannerUrl) || isLegacyFirebaseStorageEmailAssetUrl(design.bannerUrl)
        ? ''
        : String(design.bannerUrl || '').trim();
    const hasLogoOverride = Boolean(cleanDesignLogo) && !isDefaultCatalogEmailAssetUrl(cleanDesignLogo);
    const hasBannerOverride = Boolean(cleanDesignBanner) && !isDefaultCatalogEmailAssetUrl(cleanDesignBanner);
    const effectiveLogoCandidate = useGlobalBranding
      ? hasLogoOverride
        ? cleanDesignLogo
        : cleanGlobalLogo
      : cleanDesignLogo || cleanGlobalLogo;
    const effectiveBannerCandidate = useGlobalBranding
      ? hasBannerOverride
        ? cleanDesignBanner
        : cleanGlobalBanner
      : cleanDesignBanner || cleanGlobalBanner;
    const rawFooter = design.footerText || emailBranding.footerText || baseVars.footerText;
    const yearStr = String(new Date().getFullYear());
    const resolvedSite = formSettings.siteName || 'SHORTLINKU';
    const sampleVars: Record<string, string> = {
      ...baseVars,
      role: meta.roleGroup.toUpperCase(),
      logoUrl: resolveEditorAssetUrl(effectiveLogoCandidate, OFFICIAL_GLOBAL_EMAIL_LOGO_PATH),
      bannerUrl: resolveEditorAssetUrl(effectiveBannerCandidate, OFFICIAL_GLOBAL_EMAIL_BANNER_PATH),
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
      if (!clean) return sameOriginBase;
      if (clean.startsWith('data:image/')) return clean;
      const internalPath = extractInternalEmailAssetPath(clean);
      if (internalPath) {
        return previewAssetDataUrls[internalPath] || `${sameOriginBase}${internalPath}`;
      }
      if (/^\//.test(clean) && !clean.startsWith('//')) return `${sameOriginBase}${clean}`;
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
    const rawRenderedBody = String(tpl?.html || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k) => {
      const val = sampleVars[k] ?? '';
      if (urlKeys.has(k)) {
        const resolved = resolveAssetUrl(val);
        return resolved.startsWith('data:image/') ? resolved : escapeHtml(resolved);
      }
      if (k === 'primaryColor') return /^#[0-9a-fA-F]{6}$/.test(val) ? val : '#2563eb';
      return escapeHtml(val);
    });
    const renderedBody = showBanner
      ? rawRenderedBody
      : rawRenderedBody.replace(
          /\s*(?:<!--\s*Banner Hero Resmi Shortlinku \(GlobalEmailHeroBanner\)\s*-->\s*)?<tr>\s*<td[^>]*data-global-hero-banner="1"[^>]*>[\s\S]*?<\/td>\s*<\/tr>/gi,
          ''
        );
    const srcDoc = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><style>body{margin:0;padding:14px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;}@media only screen and (max-width:620px){body{padding:6px!important;}table[data-shortlinku-template-v2="1"]{width:100%!important;max-width:100%!important;}}</style></head><body>${renderedBody}</body></html>`;
    return { renderedSubject, srcDoc };
  };

  const validateClientHttpsAssetUrl = (rawVal: string, label: string): string | null => {
    const trimmed = String(rawVal || '').trim();
    if (!trimmed) return null;
    if (isRetiredEmailAssetUrl(trimmed)) {
      return `${label} menggunakan file aset lama yang telah dihentikan. Gunakan ${OFFICIAL_GLOBAL_EMAIL_LOGO_PATH}, ${OFFICIAL_GLOBAL_EMAIL_BANNER_PATH}, atau unggah gambar baru.`;
    }
    if (isLegacyFirebaseStorageEmailAssetUrl(trimmed)) {
      return `${label} menggunakan URL Firebase Storage yang sudah tidak dipakai. Gunakan aset internal ${OFFICIAL_GLOBAL_EMAIL_LOGO_PATH}, ${OFFICIAL_GLOBAL_EMAIL_BANNER_PATH}, atau Upload Gambar internal.`;
    }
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
    return String(data.relativePath || data.assetUrl || data.url || '');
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
        throw new Error(data?.error || 'Gagal memverifikasi akses aset email.');
      }
      setAssetVerifyResult(data);
      if (data.ok) {
        onNotify('success', 'Hosting internal, lampiran inline CID SMTP, dan URL HTTPS publik siap penuh untuk Gmail.');
      } else if (data.internalHostingOk && (data.logoProbe?.isPreviewCookieGate || data.bannerProbe?.isPreviewCookieGate)) {
        onNotify(
          'success',
          'Hosting internal aktif (200 image/png) dan pengiriman SMTP otomatis menyematkan gambar inline CID agar tetap tampil sempurna di Gmail meski proxy Preview aktif.'
        );
      } else {
        onNotify('info', 'Hosting internal diverifikasi; periksa detail hasil probe akses publik pada panel di bawah.');
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menguji akses aset email.');
    } finally {
      setVerifyingAssets(false);
    }
  };

  const handleSyncInternalEmailAssets = async () => {
    setSyncingInternalAssets(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/email-templates/sync-internal-assets', {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || 'Gagal menyinkronkan aset internal email.');
      }
      if (data?.emailBranding) setEmailBranding(data.emailBranding);
      if (data?.emailTemplates) setEmailTemplates(data.emailTemplates);
      if (data?.activePublicBaseUrl) setActivePublicBaseUrl(String(data.activePublicBaseUrl));
      setServerPreview(null);
      setPreviewAssetDataUrls({});
      setAssetPreloadNonce((n) => n + 1);
      onNotify(
        'success',
        `Aset internal & URL Global resmi (/email-assets/) disinkronkan ke seluruh ${data?.syncedCount || EMAIL_TEMPLATE_KEYS.length} template.`
      );
      await handleVerifyEmailAssetsAnonymous(
        data?.emailBranding?.logoUrl || OFFICIAL_GLOBAL_EMAIL_LOGO_PATH,
        data?.emailBranding?.bannerUrl || OFFICIAL_GLOBAL_EMAIL_BANNER_PATH
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyinkronkan aset internal email.');
    } finally {
      setSyncingInternalAssets(false);
    }
  };

  const syncAssetValueInEditorState = (
    targetKey: EmailTemplateType,
    assetType: 'logo' | 'banner',
    nextUrl: string
  ) => {
    setEmailTemplates((prev) => {
      const curr = prev[targetKey] || defaultEmailTemplates[targetKey] || FALLBACK_EMAIL_TEMPLATES[targetKey];
      return {
        ...prev,
        [targetKey]: {
          ...curr,
          designConfig: {
            ...(curr.designConfig || {}),
            ...(assetType === 'logo' ? { logoUrl: nextUrl } : { bannerUrl: nextUrl }),
          },
        },
      };
    });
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
        `${assetType === 'logo' ? 'Logo' : 'Banner'} override untuk template ini berhasil diunggah. Klik Simpan Semua untuk menerapkan ke template ini.`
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
      setServerPreview(null);
      onNotify(
        'success',
        `${assetType === 'logo' ? 'Logo Global' : 'Banner Global'} berhasil diunggah. Klik "Terapkan ke Semua ${EMAIL_TEMPLATE_KEYS.length} Template" untuk menyimpan permanen.`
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
                Email Templates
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
                disabled={syncingInternalAssets}
                onClick={() => void handleSyncInternalEmailAssets()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-300 dark:border-blue-800 bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 text-[11px] font-semibold hover:border-blue-500 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{syncingInternalAssets ? 'Menyinkronkan...' : 'Sinkronkan Aset Internal & Reset URL'}</span>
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
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 text-[11px] space-y-1.5">
              <div className="font-semibold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                <span>Hasil Uji Hosting Internal &amp; Pengiriman Email:</span>
                <span className={assetVerifyResult.internalHostingOk ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>
                  Internal &amp; Inline CID SMTP: {assetVerifyResult.internalHostingOk ? 'PASS (Siap Gmail)' : 'FAIL'}
                </span>
                <span className="text-slate-400">·</span>
                <span
                  className={
                    assetVerifyResult.ok
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : assetVerifyResult.isPreviewRuntime
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-red-700 dark:text-red-400'
                  }
                >
                  Probe URL Eksternal:{' '}
                  {assetVerifyResult.ok
                    ? 'PASS (Publik)'
                    : assetVerifyResult.isPreviewRuntime
                    ? 'PREVIEW PROXY (__cookie_check, tertutup aman oleh Inline CID)'
                    : 'FAIL'}
                </span>
              </div>
              {assetVerifyResult.internalProbes && (
                <div className="font-mono text-slate-600 dark:text-slate-300 break-all">
                  Server Internal: logo={assetVerifyResult.internalProbes.logo?.status ?? '-'} ({assetVerifyResult.internalProbes.logo?.contentType || '-'}) · banner={assetVerifyResult.internalProbes.banner?.status ?? '-'} ({assetVerifyResult.internalProbes.banner?.contentType || '-'})
                </div>
              )}
              <div className="font-mono text-slate-600 dark:text-slate-300 break-all">
                Logo HTTPS ({assetVerifyResult.logoProbe?.url || '-'}): status={assetVerifyResult.logoProbe?.status ?? '-'} · ct={assetVerifyResult.logoProbe?.contentType || '-'} {assetVerifyResult.logoProbe?.error ? `· ${assetVerifyResult.logoProbe.error}` : ''}
              </div>
              <div className="font-mono text-slate-600 dark:text-slate-300 break-all">
                Banner HTTPS ({assetVerifyResult.bannerProbe?.url || '-'}): status={assetVerifyResult.bannerProbe?.status ?? '-'} · ct={assetVerifyResult.bannerProbe?.contentType || '-'} {assetVerifyResult.bannerProbe?.error ? `· ${assetVerifyResult.bannerProbe.error}` : ''}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1.5 min-w-0">
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                URL Logo Header Email Global
              </label>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <img
                  src={resolveEditorAssetUrl(emailBranding.logoUrl, OFFICIAL_GLOBAL_EMAIL_LOGO_PATH)}
                  alt="Logo Global"
                  className="w-24 sm:w-28 h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white p-1.5 object-contain shrink-0"
                />
                <input
                  type="text"
                  value={emailBranding.logoUrl || ''}
                  placeholder={OFFICIAL_GLOBAL_EMAIL_LOGO_PATH}
                  onChange={(e) => {
                    setServerPreview(null);
                    setEmailBranding((prev) => ({ ...prev, logoUrl: e.target.value }));
                  }}
                  className="flex-1 min-w-[130px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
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

            <div className="space-y-1.5 min-w-0">
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                URL Banner Hero Email Global
              </label>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <img
                  src={resolveEditorAssetUrl(emailBranding.bannerUrl, OFFICIAL_GLOBAL_EMAIL_BANNER_PATH)}
                  alt="Banner Global"
                  className="w-20 sm:w-24 h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-900 object-cover shrink-0"
                />
                <input
                  type="text"
                  value={emailBranding.bannerUrl || ''}
                  placeholder={OFFICIAL_GLOBAL_EMAIL_BANNER_PATH}
                  onChange={(e) => {
                    setServerPreview(null);
                    setEmailBranding((prev) => ({ ...prev, bannerUrl: e.target.value }));
                  }}
                  className="flex-1 min-w-[130px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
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

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer py-1">
              <input
                type="checkbox"
                checked={design.showBanner !== false}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setServerPreview(null);
                  setEmailTemplates((prev) => ({
                    ...prev,
                    [activeTemplateTab]: {
                      ...(prev[activeTemplateTab] || defaultForActive),
                      designConfig: {
                        ...(prev[activeTemplateTab]?.designConfig || {}),
                        showBanner: checked,
                      },
                    },
                  }));
                }}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>Tampilkan Banner Hero pada template ini</span>
            </label>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {design.showBanner === false
                ? 'Banner Hero disembunyikan di HTML email & preview'
                : 'Kosongkan kolom URL di bawah untuk mengikuti Branding Global secara otomatis'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  URL Logo Header Email
                  <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">
                    · {String(design.logoUrl || '').trim() ? 'Override Template' : 'Mengikuti Global'}
                  </span>
                </label>
                {String(design.logoUrl || '').trim() && (
                  <button
                    type="button"
                    onClick={() => syncAssetValueInEditorState(activeTemplateTab, 'logo', '')}
                    className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Gunakan Global
                  </button>
                )}
              </div>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <img
                  src={resolveEditorAssetUrl(
                    String(design.logoUrl || '').trim() || emailBranding.logoUrl,
                    OFFICIAL_GLOBAL_EMAIL_LOGO_PATH
                  )}
                  alt="Logo Email"
                  className="w-24 sm:w-28 h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white p-1.5 object-contain shrink-0"
                />
                <input
                  type="text"
                  value={design.logoUrl ?? ''}
                  placeholder={`Mengikuti Global (${emailBranding.logoUrl || OFFICIAL_GLOBAL_EMAIL_LOGO_PATH})`}
                  onChange={(e) => syncAssetValueInEditorState(activeTemplateTab, 'logo', e.target.value)}
                  className="flex-1 min-w-[130px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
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
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  URL Banner Hero Email
                  <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">
                    ·{' '}
                    {design.showBanner === false
                      ? 'Disembunyikan'
                      : String(design.bannerUrl || '').trim()
                      ? 'Override Template'
                      : 'Mengikuti Global'}
                  </span>
                </label>
                {String(design.bannerUrl || '').trim() && (
                  <button
                    type="button"
                    onClick={() => syncAssetValueInEditorState(activeTemplateTab, 'banner', '')}
                    className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Gunakan Global
                  </button>
                )}
              </div>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <img
                  src={resolveEditorAssetUrl(
                    String(design.bannerUrl || '').trim() || emailBranding.bannerUrl,
                    OFFICIAL_GLOBAL_EMAIL_BANNER_PATH
                  )}
                  alt="Banner Email"
                  className={`w-20 sm:w-24 h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-900 object-cover shrink-0 ${
                    design.showBanner === false ? 'opacity-40' : ''
                  }`}
                />
                <input
                  type="text"
                  disabled={design.showBanner === false}
                  value={design.bannerUrl ?? ''}
                  placeholder={`Mengikuti Global (${emailBranding.bannerUrl || OFFICIAL_GLOBAL_EMAIL_BANNER_PATH})`}
                  onChange={(e) => syncAssetValueInEditorState(activeTemplateTab, 'banner', e.target.value)}
                  className="flex-1 min-w-[130px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100 disabled:opacity-50"
                />
                <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer shrink-0">
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>{uploadingAsset === 'banner' ? 'Mengunggah...' : 'Upload Banner'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploadingAsset !== null || design.showBanner === false}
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
              Mode Global Default aktif: template tanpa override otomatis memakai URL Logo &amp; Banner Header Global di atas.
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
    return (
      <AdminSettingsCenter
        formSettings={formSettings}
        setFormSettings={setFormSettings}
        persistSettings={persistSettings}
        getAdminAuthHeaders={getAdminAuthHeaders}
        onRefresh={onRefresh}
        onNotify={onNotify}
        onRunServerAction={onRunServerAction}
        isSuperAdmin={Boolean(isSuperAdmin || serverIsSuperAdmin)}
        adminToken={adminToken}
        savingSeo={savingSeo}
        onSaveSeoOnly={handleSaveSeoOnly}
        compressSeoImageFile={compressSeoImageFile}
        savingAuthSettings={savingAuthSettings}
        authConfirmModalOpen={authConfirmModalOpen}
        setAuthConfirmModalOpen={setAuthConfirmModalOpen}
        authSaveFeedback={authSaveFeedback}
        setAuthSaveFeedback={setAuthSaveFeedback}
        onRequestSaveAuthSettings={handleRequestSaveAuthSettings}
        onExecuteSaveAuthSettings={executeSaveAuthSettings}
        smtpConfig={smtpConfig}
        setSmtpConfig={setSmtpConfig}
        smtpStatus={smtpStatus}
        setSmtpStatus={setSmtpStatus}
        smtpHasSavedPass={smtpHasSavedPass}
        setSmtpHasSavedPass={setSmtpHasSavedPass}
        smtpTestEmail={smtpTestEmail}
        setSmtpTestEmail={setSmtpTestEmail}
        smtpTestResult={smtpTestResult}
        setSmtpTestResult={setSmtpTestResult}
        testingSmtp={testingSmtp}
        setTestingSmtp={setTestingSmtp}
        verifyingSmtp={verifyingSmtp}
        setVerifyingSmtp={setVerifyingSmtp}
        savingSmtpReg={savingSmtpReg}
        setSavingSmtpReg={setSavingSmtpReg}
        showSmtpPass={showSmtpPass}
        setShowSmtpPass={setShowSmtpPass}
        loadEmailLogs={loadEmailLogs}
        renderEmailTemplatesSection={renderEmailTemplatesSection}
        renderEmailLogsSection={renderEmailLogsSection}
        paymentGateways={paymentGateways}
        setPaymentGateways={setPaymentGateways}
        savingGateways={savingGateways}
        setSavingGateways={setSavingGateways}
        showGatewaySecrets={showGatewaySecrets}
        setShowGatewaySecrets={setShowGatewaySecrets}
        gatewaysLoaded={gatewaysLoaded}
        gatewaysLoadError={gatewaysLoadError}
        reloadGatewaysConfig={reloadGatewaysConfig}
        currentBankAccounts={currentBankAccounts}
        newBankName={newBankName}
        setNewBankName={setNewBankName}
        newBankAccountNumber={newBankAccountNumber}
        setNewBankAccountNumber={setNewBankAccountNumber}
        newBankAccountHolder={newBankAccountHolder}
        setNewBankAccountHolder={setNewBankAccountHolder}
        editingBankId={editingBankId}
        setEditingBankId={setEditingBankId}
        editBankName={editBankName}
        setEditBankName={setEditBankName}
        editBankAccountNumber={editBankAccountNumber}
        setEditBankAccountNumber={setEditBankAccountNumber}
        editBankAccountHolder={editBankAccountHolder}
        setEditBankAccountHolder={setEditBankAccountHolder}
        savingBankAccounts={savingBankAccounts}
        onSaveBankAccountsOnly={handleSaveBankAccountsOnly}
        onAddBankAccount={handleAddBankAccount}
        topups={topups}
        campaigns={campaigns}
        getTestimonialSlots={getTestimonialSlots}
        compressTestimonialAvatarFile={compressTestimonialAvatarFile}
        savingTestimonials={savingTestimonials}
        setSavingTestimonials={setSavingTestimonials}
        renderAutoModerationCard={renderAutoModerationCard}
        auditLogs={auditLogs}
        emailBranding={emailBranding}
        setEmailBranding={setEmailBranding}
        onExportBackup={handleExportBackup}
        users={users}
        identityVerifications={identityVerifications}
        onNavigateTab={onNavigateTab}
      />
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
      <AdminFirestoreBackupSection getAdminAuthHeaders={getAdminAuthHeaders} onNotify={onNotify} />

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
                  : (paymentGateways.midtrans as any).isPlaceholder
                  ? 'Not Configured (Placeholder)'
                  : 'API Key Tersimpan'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span>Xendit Gateway ({paymentGateways.xendit.environment})</span>
              <span className={`font-semibold ${paymentGateways.xendit.enabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}`}>
                {!paymentGateways.xendit.enabled
                  ? 'Dinonaktifkan'
                  : (paymentGateways.xendit as any).isPlaceholder
                  ? 'Not Configured (Placeholder)'
                  : 'API Key Tersimpan'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span>PayPal Checkout ({paymentGateways.paypal.environment})</span>
              <span className={`font-semibold ${paymentGateways.paypal.enabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}`}>
                {!paymentGateways.paypal.enabled
                  ? 'Dinonaktifkan'
                  : (paymentGateways.paypal as any).isPlaceholder
                  ? 'Not Configured (Placeholder)'
                  : 'API Key Tersimpan'}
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
