import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Link2,
  Zap,
  ListChecks,
  Globe,
  Code2,
  BadgeDollarSign,
  BarChart3,
  Wallet,
  History,
  ArrowUpRight,
  Users,
  KeyRound,
  Bell,
  Settings,
  LifeBuoy,
  Copy,
  Check,
  QrCode,
  Trash2,
  Edit3,
  Power,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  Menu,
  X,
  LogOut,
  Megaphone,
  ShieldCheck,
  Share2,
  RotateCcw,
  ScanFace,
  Sun,
  Moon,
  BookOpen,
  LayoutGrid,
  FileBarChart2,
  Shield,
  Crown,
  Download,
  Search,
  AlertTriangle,
  HelpCircle,
  TrendingUp,
  TrendingDown,
  ArrowRight,
  CheckCircle2,
  Mail,
  Send,
  ChevronDown,
  ArrowLeftRight,
  UserPlus,
  PanelsTopLeft,
  CalendarDays,
  Trophy,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { QRCodeSVG } from 'qrcode.react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { HelpCenterPortal } from './HelpCenterPortal';
import { useRealtimeSocket } from '../lib/useRealtimeSocket';
import {
  cancelAccountDeletion,
  createAdSenseDoc,
  createDirectLinkDoc,
  createShortLinkDoc,
  createWebsiteDoc,
  deleteAdSenseDoc,
  deleteDirectLinkDoc,
  deleteShortLinkDoc,
  deleteWebsiteDoc,
  fetchUserAdSense,
  fetchUserApiKeys,
  fetchUserClicks,
  fetchUserDirectLinks,
  fetchUserNotifications,
  fetchPublisherMonetizationData,
  fetchUserShortLinks,
  fetchUserTickets,
  fetchUserWebsites,
  fetchUserWithdrawals,
  getCountryCpmRates,
  invalidatePublisherOverviewCache,
  markAllNotificationsRead,
  markNotificationsRead,
  reportUserViolation,
  syncPublisherClicksAndEarnings,
  toggleAdSenseStatus,
  updateDirectLinkDoc,
  updateShortLinkDoc,
  updateUserProfileDoc,
  updateWebsiteDoc,
  upsertClientNotification,
  writeAuditLog,
} from '../lib/dbService';
import { formatIdr, formatUsdClean, isSafeHttpUrl } from '../lib/defaults';
import { formatUserDateTime, saveLocalDateTimePrefs } from '../lib/dateFormat';
import {
  AdSenseIntegration,
  ApiKey,
  CountryCpmRate,
  DirectLink,
  LinkClick,
  NotificationItem,
  PublisherAdUnit,
  PublisherEvent,
  PublisherMonetizationSummary,
  RevenueValidationItem,
  ShortLink,
  SupportTicket,
  Website,
  Withdrawal,
} from '../types';
import {
  fetchPublisherEventsAndReferral,
  type PublisherReferralSummary,
} from '../lib/eventsService';
import { BrandMark } from './BrandMark';
import { LanguageMenu } from './LanguageMenu';
import { CurrencyMenu } from './CurrencyMenu';
import { PublisherAnalyticsAndMonetization } from './publisher/PublisherAnalyticsAndMonetization';
import { PublisherAdUnitsTab } from './publisher/PublisherAdUnitsTab';
import { PublisherWebsiteIntegrationTab } from './publisher/PublisherWebsiteIntegrationTab';
import { PublisherReportsTab } from './publisher/PublisherReportsTab';
import { PublisherFraudAppealsTab } from './publisher/PublisherFraudAppealsTab';
import { PublisherTrafficQualityTab } from './publisher/PublisherTrafficQualityTab';
import { PublisherPremiumTab } from './publisher/PublisherPremiumTab';
import { IdentityVerificationTab } from './publisher/IdentityVerificationTab';
import { PublisherOverviewTab } from './publisher/PublisherOverviewTab';
import { PublisherEventsTab } from './publisher/PublisherEventsTab';
import { PublisherSummaryCards } from './publisher/PublisherSummaryCards';
import { TrafficSourcesWidget } from './publisher/TrafficSourcesWidget';
import { BulkShortenerTool } from './publisher/BulkShortenerAndSeoTools';
import { PublisherDashboardSkeleton } from './DashboardSkeleton';
import { QuickHelpWidget } from './QuickHelpWidget';
import { SEEDED_HELP_ARTICLES } from '../lib/helpCenterSeeds';
import { VerificationBadge } from './VerificationBadge';
import { NotificationPopover } from './NotificationPopover';
import { MobileBottomNav } from './MobileBottomNav';
import {
  getPublisherTabFullPath,
  PUBLISHER_TAB_SUBPATHS,
  PubTab,
  resolvePublisherTabFromSubPath,
} from '../lib/publisherRoutes';

interface SidebarChildItem {
  id: PubTab;
  label: string;
}

interface SidebarNavGroup {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  id?: PubTab;
  isLogout?: boolean;
  matchTabs?: PubTab[];
  children?: SidebarChildItem[];
}

const PUBLISHER_SIDEBAR_NAV: SidebarNavGroup[] = [
  { key: 'dashboard', id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'overview', id: 'overview', label: 'Ringkasan', icon: PanelsTopLeft },
  { key: 'events', id: 'events', label: 'Event', icon: Trophy },
  {
    key: 'create_short_link_group',
    label: 'Create Short Link',
    icon: Link2,
    matchTabs: ['create_link', 'direct_links', 'my_links'],
    children: [
      { id: 'create_link', label: 'Buat Short Link & Smart Redirect' },
      { id: 'direct_links', label: 'Direct Link' },
      { id: 'my_links', label: 'My Links' },
    ],
  },
  {
    key: 'my_websites_group',
    label: 'Create Websites',
    icon: Globe,
    matchTabs: ['my_websites', 'ad_units', 'website_integration', 'adsense'],
    children: [
      { id: 'my_websites', label: 'My Website' },
      { id: 'ad_units', label: 'Ad Units' },
      { id: 'website_integration', label: 'Website Integration' },
      { id: 'adsense', label: 'Ad Slots (BYO)' },
    ],
  },
  {
    key: 'analytics_group',
    label: 'Analytics',
    icon: BarChart3,
    matchTabs: ['analytics', 'reports'],
    children: [
      { id: 'analytics', label: 'Traffic & Performance Analytics' },
    ],
  },
  {
    key: 'earnings_group',
    label: 'Earning',
    icon: Wallet,
    matchTabs: ['earnings', 'payment_history', 'withdrawals'],
    children: [
      { id: 'earnings', label: 'Publisher Earnings & Taxes' },
      { id: 'payment_history', label: 'Payment History' },
      { id: 'withdrawals', label: 'Withdraw Funds' },
    ],
  },
  {
    key: 'traffic_banding_group',
    label: 'Traffic & Compliance',
    icon: Shield,
    matchTabs: ['traffic_quality', 'fraud_appeals', 'api'],
    children: [
      { id: 'traffic_quality', label: 'Traffic Quality' },
      { id: 'fraud_appeals', label: 'Kualitas Trafik & Pengajuan Banding' },
      { id: 'api', label: 'API Management' },
    ],
  },
  { key: 'referrals', id: 'referrals', label: 'Referral Program', icon: Users },
  { key: 'premium', id: 'premium', label: 'Premium', icon: Crown },
  { key: 'notifications', id: 'notifications', label: 'Notification', icon: Bell },
  {
    key: 'setting_akun_group',
    label: 'Pengaturan',
    icon: Settings,
    matchTabs: ['settings', 'identity_verification'],
    children: [
      { id: 'settings', label: 'Pengaturan Akun' },
      { id: 'identity_verification', label: 'Permintaan Verifikasi Identitas' },
    ],
  },
  { key: 'logout', label: 'Keluar', icon: LogOut, isLogout: true },
];

const MENU_ITEMS: { id: PubTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'overview', label: 'Ringkasan', icon: PanelsTopLeft },
  { id: 'events', label: 'Event', icon: Trophy },
  { id: 'create_link', label: 'Create Short Link', icon: Link2 },
  { id: 'direct_links', label: 'Direct Link', icon: Zap },
  { id: 'my_links', label: 'My Links', icon: ListChecks },
  { id: 'my_websites', label: 'My Website', icon: Globe },
  { id: 'ad_units', label: 'Ad Units', icon: LayoutGrid },
  { id: 'website_integration', label: 'Website Integration', icon: Code2 },
  { id: 'adsense', label: 'Ad Slots (BYO)', icon: BadgeDollarSign },
  { id: 'analytics', label: 'Publisher Analytics Dashboard', icon: BarChart3 },
  { id: 'reports', label: 'Laporan Performa', icon: FileBarChart2 },
  { id: 'earnings', label: 'Publisher Earnings & Taxes', icon: Wallet },
  { id: 'payment_history', label: 'Payment History', icon: History },
  { id: 'withdrawals', label: 'Withdraw Funds', icon: ArrowUpRight },
  { id: 'fraud_appeals', label: 'Traffic & Compliance', icon: Shield },
  { id: 'traffic_quality', label: 'Traffic Quality', icon: Shield },
  { id: 'referrals', label: 'Referral Program', icon: Users },
  { id: 'premium', label: 'Premium', icon: Crown },
  { id: 'api', label: 'API Management', icon: KeyRound },
  { id: 'notifications', label: 'Notification', icon: Bell },
  { id: 'settings', label: 'Pengaturan Akun', icon: Settings },
  { id: 'identity_verification', label: 'Permintaan Verifikasi Identitas', icon: ScanFace },
  { id: 'support', label: 'Support Center', icon: LifeBuoy },
  { id: 'help_center', label: 'Pusat Bantuan', icon: BookOpen },
];

interface PublisherDashboardProps {
  subPath?: string;
  onSubPathChange?: (subPath: string) => void;
  onNavigate: (view: 'landing' | 'login' | 'advertiser' | 'admin') => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function PublisherDashboard({ subPath, onSubPathChange, onNavigate, onNotify }: PublisherDashboardProps) {
  const {
    firebaseUser,
    profile,
    privateInfo,
    platformSettings,
    isAdmin,
    logout,
    resendVerification,
    refreshAccount,
    emailVerificationDelivery,
    userSyncDiagnostics,
    verificationSyncError,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { formatMoney } = useCurrency();
  const [tab, setTabState] = useState<PubTab>(() => resolvePublisherTabFromSubPath(subPath));
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [advertiserActivationModalOpen, setAdvertiserActivationModalOpen] = useState(false);
  const [activatingAdvertiser, setActivatingAdvertiser] = useState(false);
  const profileDropdownRef = React.useRef<HTMLDivElement | null>(null);
  const [openSidebarGroups, setOpenSidebarGroups] = useState<Record<string, boolean>>(() => {
    const initialTab = resolvePublisherTabFromSubPath(subPath);
    const initial: Record<string, boolean> = {};
    for (const g of PUBLISHER_SIDEBAR_NAV) {
      if (g.children && g.matchTabs?.includes(initialTab)) {
        initial[g.key] = true;
      }
    }
    return initial;
  });

  const [resendVerifyBusy, setResendVerifyBusy] = useState(false);
  const [checkingVerifyBusy, setCheckingVerifyBusy] = useState(false);
  const [verifyInlineFeedback, setVerifyInlineFeedback] = useState<{
    ok: boolean;
    text: string;
    previewUrl?: string;
  } | null>(null);

  useEffect(() => {
    setTabState(resolvePublisherTabFromSubPath(subPath));
  }, [subPath]);

  useEffect(() => {
    for (const g of PUBLISHER_SIDEBAR_NAV) {
      if (g.children && g.matchTabs?.includes(tab)) {
        setOpenSidebarGroups((prev) => (prev[g.key] ? prev : { ...prev, [g.key]: true }));
      }
    }
    if (tab === 'analytics' && typeof window !== 'undefined' && window.location.pathname === '/publisher/analytics') {
      window.history.replaceState({}, '', `/publisher/analytics/${window.location.search}${window.location.hash}`);
    }
  }, [tab]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (profileDropdownRef.current && !profileDropdownRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileMenuOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    if (!profile && !privateInfo) return;
    saveLocalDateTimePrefs({
      timezone: privateInfo?.timezone || profile?.timezone || 'Asia/Jakarta',
      preferredDateFormat: profile?.preferredDateFormat || privateInfo?.preferredDateFormat || 'DD/MM/YYYY',
      preferredTimeFormat: profile?.preferredTimeFormat || privateInfo?.preferredTimeFormat || '24h',
      language: privateInfo?.language || profile?.language || 'id',
    });
  }, [
    profile?.timezone,
    privateInfo?.timezone,
    profile?.preferredDateFormat,
    privateInfo?.preferredDateFormat,
    profile?.preferredTimeFormat,
    privateInfo?.preferredTimeFormat,
    profile?.language,
    privateInfo?.language,
    profile,
    privateInfo,
  ]);

  const setTab = useCallback(
    (nextTab: PubTab) => {
      setTabState(nextTab);
      const nextSub = PUBLISHER_TAB_SUBPATHS[nextTab] || '';
      onSubPathChange?.(nextSub);
    },
    [onSubPathChange]
  );
  const [loadingData, setLoadingData] = useState(true);
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [dismissedCpmAlert, setDismissedCpmAlert] = useState(false);
  const [analyticsPeriod, setAnalyticsPeriod] = useState<
    'today' | 'yesterday' | '7d' | '30d' | 'this_month' | 'last_month'
  >('7d');

  const [shortLinks, setShortLinks] = useState<ShortLink[]>([]);
  const [directLinks, setDirectLinks] = useState<DirectLink[]>([]);
  const [websites, setWebsites] = useState<Website[]>([]);
  const [adUnits, setAdUnits] = useState<PublisherAdUnit[]>([]);
  const [monetizationSummary, setMonetizationSummary] = useState<PublisherMonetizationSummary | null>(null);
  const [revenueValidations, setRevenueValidations] = useState<RevenueValidationItem[]>([]);
  const [adsenseList, setAdsenseList] = useState<AdSenseIntegration[]>([]);
  const [clicks, setClicks] = useState<LinkClick[]>([]);
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifPopoverOpen, setNotifPopoverOpen] = useState(false);
  const emittedPubMilestonesRef = useRef<Set<string>>(new Set());
  const readNotifMapRef = useRef<Record<string, boolean>>({});
  const optimisticReadIdsRef = useRef<Record<string, string>>({});
  const notificationsLoadedRef = useRef<boolean>(false);
  const firebaseUserRef = useRef(firebaseUser);
  firebaseUserRef.current = firebaseUser;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const notificationsRef = useRef(notifications);
  notificationsRef.current = notifications;
  const loadAllInFlightRef = useRef<Promise<void> | null>(null);
  const wsRefreshTimerRef = useRef<number | null>(null);
  const [appealSyncNonce, setAppealSyncNonce] = useState(0);

  useEffect(() => {
    notificationsLoadedRef.current = false;
    readNotifMapRef.current = {};
    optimisticReadIdsRef.current = {};
    emittedPubMilestonesRef.current = new Set();
  }, [firebaseUser?.uid]);

  useEffect(() => {
    return () => {
      if (wsRefreshTimerRef.current) {
        window.clearTimeout(wsRefreshTimerRef.current);
        wsRefreshTimerRef.current = null;
      }
    };
  }, []);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [cpmRates, setCpmRates] = useState<CountryCpmRate[]>([]);
  const [publisherEvents, setPublisherEvents] = useState<PublisherEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [referralSummary, setReferralSummary] = useState<PublisherReferralSummary | null>(null);

  // Create Short Link form
  const [originalUrl, setOriginalUrl] = useState('');
  const [customSlug, setCustomSlug] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [redirectMode, setRedirectMode] = useState<'direct' | 'monetized' | 'smart'>('monetized');
  const [linkPassword, setLinkPassword] = useState('');
  const [linkExpires, setLinkExpires] = useState('');
  const [countryRuleId, setCountryRuleId] = useState('');
  const [countryRuleUs, setCountryRuleUs] = useState('');
  const [deviceRuleMobile, setDeviceRuleMobile] = useState('');
  const [creatingLink, setCreatingLink] = useState(false);

  // Direct Link form
  const [dlWebsiteId, setDlWebsiteId] = useState('');
  const [dlWebsiteName, setDlWebsiteName] = useState('');
  const [dlWebsiteUrl, setDlWebsiteUrl] = useState('');
  const [dlTrackingId, setDlTrackingId] = useState('');
  const [dlDestinationUrl, setDlDestinationUrl] = useState('');
  const [dlCode, setDlCode] = useState('');
  const [dlMode, setDlMode] = useState<'direct' | 'monetized'>('direct');
  const [dlCampaign, setDlCampaign] = useState('');
  const [dlExpires, setDlExpires] = useState('');
  const [creatingDirect, setCreatingDirect] = useState(false);

  // My Links filter & modals
  const [linkSearch, setLinkSearch] = useState('');
  const [linkStatusFilter, setLinkStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [qrModalUrl, setQrModalUrl] = useState<string | null>(null);
  const [editLink, setEditLink] = useState<ShortLink | null>(null);
  const [analyticsLink, setAnalyticsLink] = useState<ShortLink | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Websites form & edit modal
  const [siteName, setSiteName] = useState('');
  const [siteUrl, setSiteUrl] = useState('');
  const [siteCategory, setSiteCategory] = useState('Teknologi & SaaS');
  const [siteMethod, setSiteMethod] = useState<'meta' | 'dns' | 'html_file' | 'js' | 'api'>('meta');
  const [siteWebhook, setSiteWebhook] = useState('');
  const [sitePolicyAccepted, setSitePolicyAccepted] = useState(false);
  const [verifyingSiteId, setVerifyingSiteId] = useState<string | null>(null);
  const [selectedGuideSiteId, setSelectedGuideSiteId] = useState<string>('');
  const [editSite, setEditSite] = useState<Website | null>(null);

  // AdSense form
  const [asWebsiteId, setAsWebsiteId] = useState('');
  const [asPublisherId, setAsPublisherId] = useState('');
  const [asClientId, setAsClientId] = useState('');
  const [asSlotId, setAsSlotId] = useState('');
  const [asUnitName, setAsUnitName] = useState('');
  const [asPlacement, setAsPlacement] = useState<AdSenseIntegration['adPlacement']>('responsive');
  const [asAdCode, setAsAdCode] = useState('');
  const [asAutoAds, setAsAutoAds] = useState(false);

  const loadAll = useCallback(
    async (opts?: { silent?: boolean; force?: boolean }) => {
      const activeUser = firebaseUserRef.current;
      const uid = activeUser?.uid;
      if (!uid) return;
      if (loadAllInFlightRef.current && !opts?.force) {
        return loadAllInFlightRef.current;
      }

      const task = (async () => {
        if (!opts?.silent) setLoadingData(true);
        const forceRefresh = Boolean(opts?.force);
        try {
          if (forceRefresh) {
            invalidatePublisherOverviewCache(uid);
          }
          const activeProf = profileRef.current;
          if (activeUser.emailVerified || activeProf?.smtpEmailVerified || activeProf?.emailVerified) {
            await syncPublisherClicksAndEarnings(uid);
          }
          const [sl, dl, ws, as, cl, wd, ak, nf, tk, rates, monetizationResp, eventsPayload] = await Promise.all([
            fetchUserShortLinks(uid, forceRefresh),
            fetchUserDirectLinks(uid, forceRefresh),
            fetchUserWebsites(uid, forceRefresh),
            fetchUserAdSense(uid, forceRefresh),
            fetchUserClicks(uid, forceRefresh),
            fetchUserWithdrawals(uid, forceRefresh),
            fetchUserApiKeys(uid),
            fetchUserNotifications(uid, 'publisher'),
            fetchUserTickets(uid),
            getCountryCpmRates(forceRefresh),
            fetchPublisherMonetizationData(uid, forceRefresh).catch(() => ({
              adUnits: [],
              monetizationSummary: null,
              revenueValidations: [],
              adPageviewsCount: 0,
            })),
            fetchPublisherEventsAndReferral().catch(() => ({ events: [], referralSummary: null })),
          ]);
          setShortLinks(sl);
          setDirectLinks(dl);
          setWebsites(ws);
          setAdsenseList(as);
          setClicks(cl);
          setWithdrawals(wd);
          setApiKeys(ak);
          const nextReadMap: Record<string, boolean> = {};
          const syncedNotifs = nf.map((n) => {
            const optReadAt = n?.id ? optimisticReadIdsRef.current[n.id] : undefined;
            const isRead = Boolean(n?.isRead || optReadAt);
            if (n?.id && isRead) nextReadMap[n.id] = true;
            return {
              ...n,
              isRead,
              ...(isRead ? { readAt: n.readAt || optReadAt } : {}),
            };
          });
          readNotifMapRef.current = nextReadMap;
          notificationsLoadedRef.current = true;
          setNotifications(syncedNotifs);
          setTickets(tk);
          setCpmRates(rates);
          setAdUnits(Array.isArray(monetizationResp?.adUnits) ? monetizationResp.adUnits : []);
          setMonetizationSummary(monetizationResp?.monetizationSummary || null);
          setRevenueValidations(
            Array.isArray(monetizationResp?.revenueValidations)
              ? monetizationResp.revenueValidations
              : []
          );
          setPublisherEvents(Array.isArray(eventsPayload?.events) ? eventsPayload.events : []);
          setReferralSummary(eventsPayload?.referralSummary || null);
          if (ws.length > 0) {
            setSelectedGuideSiteId((prev) => prev || ws[0].id);
          }
          const firstVerified = ws.find((w) => w.verificationStatus === 'verified');
          if (firstVerified) {
            setAsWebsiteId((prev) => prev || firstVerified.id);
          }
        } catch (err) {
          console.error('Error loading publisher data:', err);
        } finally {
          if (!opts?.silent) setLoadingData(false);
        }
      })();

      loadAllInFlightRef.current = task;
      try {
        await task;
      } finally {
        if (loadAllInFlightRef.current === task) {
          loadAllInFlightRef.current = null;
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [firebaseUser?.uid]
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useRealtimeSocket('user', (evt) => {
    if (evt.type === 'support:ticket_updated' && evt.data?.id) {
      setTickets((prev) => {
        const exists = prev.some((t) => t.id === evt.data.id);
        if (!exists) return [evt.data as SupportTicket, ...prev];
        return prev.map((t) => (t.id === evt.data.id ? { ...t, ...evt.data } : t));
      });
      if (evt.data.adminReply || evt.data.lastChatRole === 'admin') {
        onNotify('info', `Ada balasan baru dari Admin pada tiket "${String(evt.data.subject || '')}".`);
      }
      return;
    }
    if (evt.type === 'chat:message' && evt.data?.ticketId) {
      if (evt.data.senderRole === 'admin' && !evt.data.isInternalNote) {
        onNotify('info', `Balasan Live Chat baru dari Admin: "${String(evt.data.message || '').slice(0, 60)}"`);
        setTickets((prev) =>
          prev.map((t) =>
            t.id === evt.data.ticketId
              ? {
                  ...t,
                  lastChatMessage: String(evt.data.message || '').slice(0, 200),
                  lastChatRole: 'admin',
                  lastChatAt: evt.data.createdAt || new Date().toISOString(),
                  status: t.status === 'open' ? 'answered' : t.status,
                  updatedAt: evt.data.createdAt || t.updatedAt,
                }
              : t
          )
        );
      }
      return;
    }
    if (evt.type === 'live_chat:message' && evt.data?.message?.senderRole === 'admin') {
      onNotify(
        'info',
        `Pesan Live Chat baru dari Customer Support: "${String(evt.data.message.message || '[Lampiran]').slice(0, 60)}"`
      );
      return;
    }
    if (evt.type === 'notification:created' && evt.data?.id) {
      const incoming = evt.data as NotificationItem;
      const roleCtx = incoming.roleContext;
      if (!roleCtx || roleCtx === 'publisher' || roleCtx === 'both') {
        setNotifications((prev) => {
          const exists = prev.some((n) => n.id === incoming.id);
          const mergedItem: NotificationItem = {
            ...incoming,
            isRead: Boolean(
              incoming.isRead || readNotifMapRef.current[incoming.id] || optimisticReadIdsRef.current[incoming.id]
            ),
            ...(incoming.readAt || optimisticReadIdsRef.current[incoming.id]
              ? { readAt: incoming.readAt || optimisticReadIdsRef.current[incoming.id] }
              : {}),
          };
          if (exists) {
            return prev.map((n) => (n.id === incoming.id ? { ...n, ...mergedItem } : n));
          }
          return [mergedItem, ...prev];
        });
      }
      return;
    }
    if (evt.type === 'notification:read') {
      const eventRole = evt.data?.roleContext;
      if (eventRole && eventRole !== 'publisher') return;
      const eventReadAt = typeof evt.data?.readAt === 'string' ? evt.data.readAt : new Date().toISOString();
      const ids: string[] = Array.isArray(evt.data?.ids) ? evt.data.ids : [];
      if (evt.data?.all) {
        setNotifications((prev) =>
          prev.map((n) => {
            if (n.roleContext && n.roleContext !== 'publisher' && n.roleContext !== 'both') return n;
            readNotifMapRef.current[n.id] = true;
            optimisticReadIdsRef.current[n.id] = n.readAt || eventReadAt;
            return { ...n, isRead: true, readAt: n.readAt || eventReadAt };
          })
        );
      } else if (ids.length > 0) {
        for (const id of ids) {
          readNotifMapRef.current[id] = true;
          optimisticReadIdsRef.current[id] = eventReadAt;
        }
        const idSet = new Set(ids);
        setNotifications((prev) =>
          prev.map((n) => (idSet.has(n.id) ? { ...n, isRead: true, readAt: n.readAt || eventReadAt } : n))
        );
      }
      return;
    }
    if (evt.type === 'notification:deleted' && evt.data?.id) {
      const deletedId = String(evt.data.id);
      setNotifications((prev) => prev.filter((n) => n.id !== deletedId));
      return;
    }
    if (evt.type === 'event:updated' || evt.type === 'event:deleted') {
      void reloadPublisherEvents();
      return;
    }
    if (evt.type === 'ad:impression' || evt.type === 'ad:click' || evt.type === 'wallet:updated' || evt.type === 'fraud:alert') {
      if (wsRefreshTimerRef.current) {
        window.clearTimeout(wsRefreshTimerRef.current);
      }
      wsRefreshTimerRef.current = window.setTimeout(() => {
        wsRefreshTimerRef.current = null;
        void refreshAccount({ keepInDashboard: true });
        void loadAll({ silent: true, force: true });
        if (evt.type === 'fraud:alert' || evt.type === 'wallet:updated') {
          setAppealSyncNonce((n) => n + 1);
        }
      }, 1500);
    }
  });

  const reloadPublisherEvents = useCallback(async () => {
    setEventsLoading(true);
    try {
      const res = await fetchPublisherEventsAndReferral();
      setPublisherEvents(res.events);
      if (res.referralSummary) setReferralSummary(res.referralSummary);
    } catch {
      // ignore transient reload error
    } finally {
      setEventsLoading(false);
    }
  }, []);

  // Deterministic Publisher Earnings & Traffic Milestone Notifications
  useEffect(() => {
    if (!firebaseUser?.uid || !profile || loadingData || !notificationsLoadedRef.current) return;
    const totalEarn = Number(profile.totalEarnings || 0);
    const earnTiers = [100, 50, 10, 5, 1];
    const reachedEarn = earnTiers.find((t) => totalEarn >= t);
    if (reachedEarn) {
      const mId = `pub_earn_${reachedEarn}`;
      if (!emittedPubMilestonesRef.current.has(mId) && !notificationsRef.current.some((n) => n.id === mId)) {
        emittedPubMilestonesRef.current.add(mId);
        void upsertClientNotification({
          id: mId,
          userId: profile.uid,
          type: 'system',
          title: `Target Penghasilan $${reachedEarn} Tercapai`,
          message: `Selamat! Total penghasilan Publisher Anda telah mencapai ${formatUsdClean(totalEarn)} (target $${reachedEarn}).`,
          roleContext: 'publisher',
          category: 'earnings',
          targetTab: 'earnings',
          emitRealtime: false,
        }).then((item) => {
          if (item) {
            setNotifications((prev) => (prev.some((n) => n.id === item.id) ? prev : [item, ...prev]));
          }
        });
      }
    }

    const totalValid =
      clicks.filter((c) => c.isValid).length +
      adUnits.reduce((s, u) => s + Number(u.clicks || 0), 0);
    const clickTiers = [1000, 100, 10];
    const reachedClicks = clickTiers.find((t) => totalValid >= t);
    if (reachedClicks) {
      const cId = `pub_clicks_${reachedClicks}`;
      if (!emittedPubMilestonesRef.current.has(cId) && !notificationsRef.current.some((n) => n.id === cId)) {
        emittedPubMilestonesRef.current.add(cId);
        void upsertClientNotification({
          id: cId,
          userId: profile.uid,
          type: 'system',
          title: `Pencapaian ${reachedClicks} Klik Valid Publisher`,
          message: `Tautan & unit iklan Anda telah mengumpulkan ${totalValid.toLocaleString('id-ID')} klik valid.`,
          roleContext: 'publisher',
          category: 'traffic',
          targetTab: 'analytics',
          emitRealtime: false,
        }).then((item) => {
          if (item) {
            setNotifications((prev) => (prev.some((n) => n.id === item.id) ? prev : [item, ...prev]));
          }
        });
      }
    }
  }, [firebaseUser?.uid, profile, loadingData, clicks, adUnits]);

  const handleStableBalanceRefresh = useCallback(() => {
    void refreshAccount({ keepInDashboard: true });
  }, [refreshAccount]);

  const handleOpenWithdrawalsTab = useCallback(() => {
    setTab('withdrawals');
  }, [setTab]);

  const handleOpenAppealsTab = useCallback(() => {
    setTab('fraud_appeals');
  }, [setTab]);

  const handlePremiumRefresh = useCallback(async () => {
    await refreshAccount({ keepInDashboard: true });
    await loadAll();
  }, [refreshAccount, loadAll]);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [profile?.avatarUrl]);

  if (!firebaseUser || !profile) return null;

  const handleLogout = async () => {
    try {
      await logout();
      onNotify('info', 'Anda telah keluar dari akun.');
      onNavigate('login');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal keluar dari akun.');
    }
  };

  const hasAdvertiserAccess = ['advertiser', 'both', 'admin', 'super_admin'].includes(profile.role);

  const handleOpenAdvertiserWorkspace = async () => {
    setProfileMenuOpen(false);
    if (!hasAdvertiserAccess) {
      setAdvertiserActivationModalOpen(true);
      return;
    }
    try {
      await updateUserProfileDoc({
        activeWorkspace: 'advertiser',
      }).catch(() => {});
    } catch {
      // non-fatal
    }
    onNavigate('advertiser');
  };

  const handleActivateAdvertiserRole = async () => {
    setActivatingAdvertiser(true);
    try {
      const idToken = await firebaseUser.getIdToken();
      const resp = await fetch('/api/user/activate-advertiser', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error || 'Gagal mengaktifkan akses akun Advertiser.');
      }
      await updateUserProfileDoc({
        activeWorkspace: 'advertiser',
      }).catch(() => {});
      await refreshAccount({ keepInDashboard: false });
      setAdvertiserActivationModalOpen(false);
      onNotify('success', 'Akses Advertiser aktif! Mengarahkan ke Dashboard Advertiser.');
      onNavigate('advertiser');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengaktifkan akses Advertiser.');
    } finally {
      setActivatingAdvertiser(false);
    }
  };

  const userDateTimePrefs = {
    timezone: privateInfo?.timezone || profile.timezone || 'Asia/Jakarta',
    preferredDateFormat: profile.preferredDateFormat || privateInfo?.preferredDateFormat || 'DD/MM/YYYY',
    preferredTimeFormat: profile.preferredTimeFormat || privateInfo?.preferredTimeFormat || '24h',
  };

  const copyText = async (text: string, id: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const shareUrl = async (url: string, title: string) => {
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    await copyText(url, url);
    onNotify('success', 'URL disalin ke clipboard untuk dibagikan.');
  };

  // --- Compute Full AdSense-grade Publisher Metrics from actual Firestore & Ad Unit data ---
  const todayStr = new Date().toISOString().slice(0, 10);
  const yesterdayDate = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const monthStr = new Date().toISOString().slice(0, 7);

  const clickTodayUsd = clicks.filter((c) => c.createdAt.startsWith(todayStr)).reduce((s, c) => s + (c.earnedAmount || 0), 0);
  const clickYesterdayUsd = clicks.filter((c) => c.createdAt.startsWith(yesterdayDate)).reduce((s, c) => s + (c.earnedAmount || 0), 0);
  const clickMonthUsd = clicks.filter((c) => c.createdAt.startsWith(monthStr)).reduce((s, c) => s + (c.earnedAmount || 0), 0);

  const todaysEarnings = monetizationSummary ? Number(monetizationSummary.financials.estimatedToday || 0) : clickTodayUsd;
  const yesterdaysEarnings = monetizationSummary ? Number(monetizationSummary.financials.estimatedYesterday || 0) : clickYesterdayUsd;
  const monthlyEarnings = monetizationSummary ? Number(monetizationSummary.financials.estimatedThisMonth || 0) : clickMonthUsd;
  const pendingValidationAmount = monetizationSummary
    ? Number(monetizationSummary.financials.pendingValidationUsd || 0)
    : Number(profile.escrowBalance || 0);

  const totalUnitImpressions = adUnits.reduce((s, u) => s + Number(u.impressions || 0), 0);
  const totalValidUnitImpressions = adUnits.reduce((s, u) => s + Number(u.validImpressions || 0), 0);
  const totalUnitClicks = adUnits.reduce((s, u) => s + Number(u.validClicks ?? u.clicks ?? 0), 0);
  const totalImpressions = monetizationSummary
    ? Number(monetizationSummary.funnel.totalImpressions || 0) + clicks.length
    : totalUnitImpressions + clicks.length;
  const validImpressions = monetizationSummary
    ? Number(monetizationSummary.funnel.billableImpressions || 0) + clicks.filter((c) => c.isValid).length
    : totalValidUnitImpressions + clicks.filter((c) => c.isValid).length;
  const totalClicks = monetizationSummary
    ? Number(monetizationSummary.funnel.totalClicks || 0)
    : totalUnitClicks + clicks.filter((c) => c.isValid).length;
  const ctrPct = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;
  const effectiveCpc = totalClicks > 0 ? (profile.totalEarnings || 0) / totalClicks : 0;
  const effectiveCpm = monetizationSummary
    ? Number(monetizationSummary.funnel.eCPM || 0)
    : validImpressions > 0
    ? ((profile.totalEarnings || 0) / validImpressions) * 1000
    : 0;
  const effectiveRpm = monetizationSummary
    ? Number(monetizationSummary.funnel.pageRPM || 0)
    : totalImpressions > 0
    ? ((profile.totalEarnings || 0) / totalImpressions) * 1000
    : 0;
  const avgFillRate = adUnits.length > 0 ? adUnits.reduce((s, u) => s + Number(u.fillRatePct || 98), 0) / adUnits.length : 98.5;
  const activeAdsCount = adUnits.filter((u) => u.status === 'active').length + adsenseList.filter((a) => a.status === 'active').length;
  const activeLinksCount =
    shortLinks.filter((l) => l.status === 'active').length + directLinks.filter((d) => d.status === 'active').length;
  const totalLinksCount = shortLinks.length + directLinks.length;

  // 7-day & 14-day revenue/CPM performance chart buckets
  const last7Days = Array.from({ length: 7 }).map((_, idx) => {
    const d = new Date(Date.now() - (6 - idx) * 86400000).toISOString().slice(0, 10);
    const dayClicks = clicks.filter((c) => c.createdAt.startsWith(d));
    const valid = dayClicks.filter((c) => c.isValid).length;
    const earned = dayClicks.reduce((s, c) => s + Number(c.earnedAmount || 0), 0);
    const dayCpm = valid > 0 ? (earned / valid) * 1000 : 0;
    return {
      date: d.slice(5),
      valid,
      invalid: dayClicks.filter((c) => !c.isValid).length,
      impressions: dayClicks.length,
      validImpressions: valid,
      clicks: valid,
      earningsUsd: Number(earned.toFixed(4)),
      cpmUsd: Number(dayCpm.toFixed(3)),
    };
  });
  const prev7Days = Array.from({ length: 7 }).map((_, idx) => {
    const d = new Date(Date.now() - (13 - idx) * 86400000).toISOString().slice(0, 10);
    const dayClicks = clicks.filter((c) => c.createdAt.startsWith(d));
    const valid = dayClicks.filter((c) => c.isValid).length;
    const earned = dayClicks.reduce((s, c) => s + Number(c.earnedAmount || 0), 0);
    return {
      impressions: dayClicks.length,
      valid,
      earned,
    };
  });
  const maxDayClicks = Math.max(1, ...last7Days.map((d) => d.valid + d.invalid));

  const calcDeltaPct = (curr: number, prev: number) => {
    if (prev <= 0 && curr <= 0) return 0;
    if (prev <= 0) return 100;
    return ((curr - prev) / prev) * 100;
  };

  const cur7Imp = last7Days.reduce((s, d) => s + d.impressions, 0);
  const prv7Imp = prev7Days.reduce((s, d) => s + d.impressions, 0);
  const cur7Val = last7Days.reduce((s, d) => s + d.valid, 0);
  const prv7Val = prev7Days.reduce((s, d) => s + d.valid, 0);
  const cur7Earn = last7Days.reduce((s, d) => s + d.earningsUsd, 0);
  const prv7Earn = prev7Days.reduce((s, d) => s + d.earned, 0);
  const cur7Ctr = cur7Imp > 0 ? (cur7Val / cur7Imp) * 100 : 0;
  const prv7Ctr = prv7Imp > 0 ? (prv7Val / prv7Imp) * 100 : 0;
  const cur7Cpc = cur7Val > 0 ? cur7Earn / cur7Val : 0;
  const prv7Cpc = prv7Val > 0 ? prv7Earn / prv7Val : 0;
  const cur7Cpm = cur7Val > 0 ? (cur7Earn / cur7Val) * 1000 : 0;
  const prv7Cpm = prv7Val > 0 ? (prv7Earn / prv7Val) * 1000 : 0;
  const cur7Rpm = cur7Imp > 0 ? (cur7Earn / cur7Imp) * 1000 : 0;
  const prv7Rpm = prv7Imp > 0 ? (prv7Earn / prv7Imp) * 1000 : 0;

  const sparkImpressions = last7Days.map((d) => d.impressions + Math.round(totalUnitImpressions / 7));
  const sparkValidImpressions = last7Days.map((d) => d.valid + Math.round(totalValidUnitImpressions / 7));
  const sparkClicks = last7Days.map((d) => d.valid + Math.round(totalUnitClicks / 7));
  const sparkCtr = last7Days.map((d) => (d.impressions > 0 ? (d.valid / d.impressions) * 100 : ctrPct));
  const sparkCpc = last7Days.map((d) => (d.valid > 0 ? d.earningsUsd / d.valid : effectiveCpc));
  const sparkCpm = last7Days.map((d) => (d.valid > 0 ? (d.earningsUsd / d.valid) * 1000 : effectiveCpm));
  const sparkRpm = last7Days.map((d) => (d.impressions > 0 ? (d.earningsUsd / d.impressions) * 1000 : effectiveRpm));
  const sparkFill = last7Days.map(() => avgFillRate);
  const sparkUnits = last7Days.map(() => activeAdsCount + activeLinksCount);

  const lastPaidWithdrawal = withdrawals.find((w) => w.status === 'paid' || w.status === 'approved') || null;
  const minWithdrawalUsd =
    Number(platformSettings?.minWithdrawalIdr || 50000) /
    Math.max(1, Number(platformSettings?.usdToIdrRate || 16000));

  const analyticsSeries = (() => {
    const now = new Date();
    const buildRangeDays = (dates: string[]) =>
      dates.map((iso) => {
        const dayClicks = clicks.filter((c) => c.createdAt.startsWith(iso));
        const valid = dayClicks.filter((c) => c.isValid).length;
        const earned = dayClicks.reduce((s, c) => s + Number(c.earnedAmount || 0), 0);
        return {
          label: iso.slice(5),
          impressions: dayClicks.length,
          validImpressions: valid,
          validClicks: valid,
          earningsUsd: Number(earned.toFixed(4)),
        };
      });

    if (analyticsPeriod === 'today' || analyticsPeriod === 'yesterday') {
      const targetIso = analyticsPeriod === 'today' ? todayStr : yesterdayDate;
      const dayClicks = clicks.filter((c) => c.createdAt.startsWith(targetIso));
      return Array.from({ length: 6 }).map((_, slotIdx) => {
        const startHour = slotIdx * 4;
        const endHour = startHour + 4;
        const slotClicks = dayClicks.filter((c) => {
          const hr = Number((c.createdAt || '').slice(11, 13));
          return Number.isFinite(hr) ? hr >= startHour && hr < endHour : slotIdx === 0;
        });
        const valid = slotClicks.filter((c) => c.isValid).length;
        const earned = slotClicks.reduce((s, c) => s + Number(c.earnedAmount || 0), 0);
        return {
          label: `${String(startHour).padStart(2, '0')}:00`,
          impressions: slotClicks.length,
          validImpressions: valid,
          validClicks: valid,
          earningsUsd: Number(earned.toFixed(4)),
        };
      });
    }

    if (analyticsPeriod === '30d') {
      const dates = Array.from({ length: 30 }).map((_, idx) =>
        new Date(Date.now() - (29 - idx) * 86400000).toISOString().slice(0, 10)
      );
      return buildRangeDays(dates);
    }

    if (analyticsPeriod === 'this_month') {
      const dayCount = Math.max(1, now.getUTCDate());
      const prefix = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
      const dates = Array.from({ length: dayCount }).map(
        (_, i) => `${prefix}-${String(i + 1).padStart(2, '0')}`
      );
      return buildRangeDays(dates);
    }

    if (analyticsPeriod === 'last_month') {
      const prevMonthDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
      const daysInPrev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).getUTCDate();
      const prefix = `${prevMonthDate.getUTCFullYear()}-${String(prevMonthDate.getUTCMonth() + 1).padStart(2, '0')}`;
      const dates = Array.from({ length: daysInPrev }).map(
        (_, i) => `${prefix}-${String(i + 1).padStart(2, '0')}`
      );
      return buildRangeDays(dates);
    }

    return last7Days.map((d) => ({
      label: d.date,
      impressions: d.impressions,
      validImpressions: d.validImpressions,
      validClicks: d.clicks,
      earningsUsd: d.earningsUsd,
    }));
  })();

  const underperformingUnits = adUnits.filter(
    (u) => u.status === 'active' && u.impressions >= 25 && (Number(u.fillRatePct || 100) < 60 || (u.impressions > 50 && u.clicks === 0))
  );
  const hasLowCpmWarning = !dismissedCpmAlert && ((validImpressions >= 20 && effectiveCpm < 0.3) || underperformingUnits.length > 0);

  const globalSearchResults = globalSearch.trim()
    ? [
        ...shortLinks
          .filter(
            (l) =>
              l.slug.toLowerCase().includes(globalSearch.toLowerCase()) ||
              l.originalUrl.toLowerCase().includes(globalSearch.toLowerCase()) ||
              (l.title || '').toLowerCase().includes(globalSearch.toLowerCase())
          )
          .slice(0, 3)
          .map((l) => ({
            id: `sl_${l.id}`,
            label: `/${l.slug}`,
            sub: l.title || l.originalUrl,
            kind: 'Short Link',
            onSelect: () => {
              setLinkSearch(l.slug);
              setTab('my_links');
            },
          })),
        ...websites
          .filter(
            (w) =>
              w.domain.toLowerCase().includes(globalSearch.toLowerCase()) ||
              w.name.toLowerCase().includes(globalSearch.toLowerCase())
          )
          .slice(0, 2)
          .map((w) => ({
            id: `ws_${w.id}`,
            label: w.domain,
            sub: `${w.name} (${w.verificationStatus})`,
            kind: 'Website',
            onSelect: () => setTab('my_websites'),
          })),
        ...SEEDED_HELP_ARTICLES.filter(
          (a) =>
            a.title.toLowerCase().includes(globalSearch.toLowerCase()) ||
            a.excerpt.toLowerCase().includes(globalSearch.toLowerCase())
        )
          .slice(0, 3)
          .map((a) => ({
            id: `hlp_${a.id}`,
            label: a.title,
            sub: a.category,
            kind: 'Panduan',
            onSelect: () => setTab('help_center'),
          })),
      ]
    : [];

  // Handlers
  const handleCreateShortLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const safety = isSafeHttpUrl(originalUrl, platformSettings.blockedDomains);
    if (!safety.valid || !safety.normalized) {
      onNotify('error', safety.reason || 'URL tujuan tidak valid.');
      void reportUserViolation(
        firebaseUser,
        safety.reason || 'Mencoba membuat Short Link dengan domain terlarang/phishing.',
        true
      ).then((res) => {
        if (res?.status === 'suspended' || res?.status === 'banned') void refreshAccount();
        else void loadAll();
      });
      return;
    }
    setCreatingLink(true);
    try {
      const countryRulesObj: Record<string, string> = {};
      if (countryRuleId.trim()) countryRulesObj['ID'] = countryRuleId.trim();
      if (countryRuleUs.trim()) countryRulesObj['US'] = countryRuleUs.trim();
      const deviceRulesObj: Record<string, string> = {};
      if (deviceRuleMobile.trim()) deviceRulesObj['mobile'] = deviceRuleMobile.trim();

      const created = await createShortLinkDoc(profile.uid, {
        originalUrl: safety.normalized,
        slug: customSlug.trim() || undefined,
        title: linkTitle.trim() || undefined,
        redirectMode,
        countryRules: Object.keys(countryRulesObj).length ? JSON.stringify(countryRulesObj) : undefined,
        deviceRules: Object.keys(deviceRulesObj).length ? JSON.stringify(deviceRulesObj) : undefined,
        password: linkPassword.trim() || undefined,
        expiresAt: linkExpires ? new Date(linkExpires).toISOString() : undefined,
      });
      await writeAuditLog(profile.uid, profile.role, 'SHORT_LINK_CREATED', 'short_link', created.id, created.slug);
      setOriginalUrl('');
      setCustomSlug('');
      setLinkTitle('');
      setLinkPassword('');
      setLinkExpires('');
      setCountryRuleId('');
      setCountryRuleUs('');
      setDeviceRuleMobile('');
      await loadAll();
      setTab('my_links');
      onNotify('success', `Short link /${created.slug} berhasil dibuat!`);
    } catch (err: any) {
      onNotify('error', err.message || 'Gagal membuat short link.');
    } finally {
      setCreatingLink(false);
    }
  };

  const handleCreateDirectLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const safety = isSafeHttpUrl(dlDestinationUrl, platformSettings.blockedDomains);
    if (!safety.valid || !safety.normalized) {
      onNotify('error', safety.reason || 'Destination URL tidak valid.');
      void reportUserViolation(
        firebaseUser,
        safety.reason || 'Mencoba membuat Direct Link dengan domain terlarang/phishing.',
        true
      ).then((res) => {
        if (res?.status === 'suspended' || res?.status === 'banned') void refreshAccount();
        else void loadAll();
      });
      return;
    }
    setCreatingDirect(true);
    try {
      const selectedSite = websites.find((w) => w.id === dlWebsiteId);
      const created = await createDirectLinkDoc(profile.uid, {
        websiteId: selectedSite?.id,
        websiteName: selectedSite?.name || dlWebsiteName.trim() || 'Website Eksternal',
        websiteUrl: selectedSite?.url || dlWebsiteUrl.trim() || undefined,
        trackingId: dlTrackingId.trim() || undefined,
        destinationUrl: safety.normalized,
        code: dlCode.trim() || undefined,
        mode: dlMode,
        campaignName: dlCampaign.trim() || undefined,
        expiresAt: dlExpires ? new Date(dlExpires).toISOString() : undefined,
      });
      setDlWebsiteName('');
      setDlWebsiteUrl('');
      setDlTrackingId('');
      setDlDestinationUrl('');
      setDlCode('');
      setDlCampaign('');
      setDlExpires('');
      await loadAll();
      onNotify('success', `Direct link /direct/${created.code} berhasil dibuat!`);
    } catch (err: any) {
      onNotify('error', err.message || 'Gagal membuat Direct Link.');
    } finally {
      setCreatingDirect(false);
    }
  };

  const handleAddWebsite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sitePolicyAccepted) {
      onNotify('error', 'Anda wajib menyetujui Kebijakan Monetisasi Shortlinku.');
      return;
    }
    const safety = isSafeHttpUrl(siteUrl, platformSettings.blockedDomains);
    if (!safety.valid || !safety.normalized) {
      onNotify('error', safety.reason || 'URL website tidak valid.');
      void reportUserViolation(
        firebaseUser,
        safety.reason || 'Mencoba mendaftarkan Website dengan domain terlarang/phishing.',
        true
      ).then((res) => {
        if (res?.status === 'suspended' || res?.status === 'banned') void refreshAccount();
        else void loadAll();
      });
      return;
    }
    try {
      const site = await createWebsiteDoc(profile.uid, {
        name: siteName.trim(),
        url: safety.normalized,
        category: siteCategory,
        verificationMethod: siteMethod,
        webhookUrl: siteWebhook.trim() || undefined,
        policyAccepted: true,
      });
      setSiteName('');
      setSiteUrl('');
      setSiteWebhook('');
      setSitePolicyAccepted(false);
      setSelectedGuideSiteId(site.id);
      await loadAll();
      onNotify('success', `Website ${site.domain} ditambahkan. Lanjutkan verifikasi kepemilikan.`);
    } catch (err: any) {
      onNotify('error', err.message || 'Gagal menambahkan website.');
    }
  };

  const handleVerifyWebsite = async (site: Website) => {
    setVerifyingSiteId(site.id);
    try {
      const resp = await fetch('/api/websites/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: site.url,
          domain: site.domain,
          verificationMethod: site.verificationMethod,
          verificationToken: site.verificationToken,
        }),
      });
      const data = await resp.json();
      if (data.verified) {
        onNotify('success', `${data.detail} (Catatan: status verifikasi final disinkronkan oleh Admin / sistem).`);
      } else {
        onNotify('info', data.detail || 'Token belum terdeteksi pada domain target.');
      }
    } catch {
      onNotify('error', 'Gagal menjalankan pemeriksaan verifikasi domain.');
    } finally {
      setVerifyingSiteId(null);
    }
  };

  const handleCreateAdSense = async (e: React.FormEvent) => {
    e.preventDefault();
    const site = websites.find((w) => w.id === asWebsiteId);
    if (!site || site.verificationStatus !== 'verified') {
      onNotify('error', 'AdSense hanya dapat dihubungkan ke domain yang sudah terverifikasi.');
      return;
    }
    try {
      await createAdSenseDoc(profile.uid, {
        websiteId: site.id,
        websiteUrl: site.url,
        publisherId: asPublisherId.trim(),
        clientId: asClientId.trim(),
        adSlotId: asSlotId.trim(),
        adUnitName: asUnitName.trim(),
        adPlacement: asPlacement,
        adCode: asAdCode.trim(),
        autoAds: asAutoAds,
        adsTxtContent: `google.com, ${asPublisherId.trim()}, DIRECT, f08c47fec0942fa0`,
        status: 'active',
      });
      setAsUnitName('');
      setAsSlotId('');
      setAsAdCode('');
      await loadAll();
      onNotify('success', 'Konfigurasi unit iklan Google AdSense berhasil disimpan.');
    } catch (err: any) {
      onNotify('error', err.message || 'Gagal menyimpan konfigurasi AdSense.');
    }
  };

  const verifiedWebsites = websites.filter((w) => w.verificationStatus === 'verified');
  const filteredShortLinks = shortLinks.filter((l) => {
    const matchesSearch =
      !linkSearch ||
      l.slug.toLowerCase().includes(linkSearch.toLowerCase()) ||
      l.originalUrl.toLowerCase().includes(linkSearch.toLowerCase()) ||
      (l.title || '').toLowerCase().includes(linkSearch.toLowerCase());
    const matchesStatus = linkStatusFilter === 'all' || l.status === linkStatusFilter;
    return matchesSearch && matchesStatus;
  });

  const publisherVisibleNotifications = notifications.filter(
    (n) => !n.roleContext || n.roleContext === 'publisher' || n.roleContext === 'both'
  );
  const unreadNotifCount = publisherVisibleNotifications.filter((n) => !n.isRead).length;

  const handleMarkPublisherNotifRead = async (item: NotificationItem) => {
    const nowIso = item.readAt || new Date().toISOString();
    readNotifMapRef.current[item.id] = true;
    optimisticReadIdsRef.current[item.id] = nowIso;
    setNotifications((prev) =>
      prev.map((n) => (n.id === item.id ? { ...n, isRead: true, readAt: n.readAt || nowIso } : n))
    );
    await markNotificationsRead(profile.uid, [item], 'publisher');
  };

  const handleMarkAllPublisherNotifsRead = async () => {
    const unread = publisherVisibleNotifications.filter((n) => !n.isRead);
    if (unread.length === 0) return;
    const nowIso = new Date().toISOString();
    for (const n of unread) {
      readNotifMapRef.current[n.id] = true;
      optimisticReadIdsRef.current[n.id] = n.readAt || nowIso;
    }
    const idSet = new Set(unread.map((n) => n.id));
    setNotifications((prev) =>
      prev.map((n) => (idSet.has(n.id) ? { ...n, isRead: true, readAt: n.readAt || nowIso } : n))
    );
    await markAllNotificationsRead(profile.uid, unread, 'publisher');
  };

  const handleSelectPublisherNotification = (item: NotificationItem) => {
    const allowedTabs: PubTab[] = [
      'dashboard',
      'overview',
      'events',
      'my_links',
      'my_websites',
      'identity_verification',
      'analytics',
      'earnings',
      'payment_history',
      'withdrawals',
      'traffic_quality',
      'fraud_appeals',
      'referrals',
      'notifications',
      'settings',
      'support',
    ];
    if (item.targetTab && allowedTabs.includes(item.targetTab as PubTab)) {
      setTab(item.targetTab as PubTab);
      return;
    }
    const hay = `${item.category || ''} ${item.title || ''} ${item.message || ''}`.toLowerCase();
    if (
      item.category === 'event' ||
      Boolean(item.eventId) ||
      String(item.relatedId || '').startsWith('evt_') ||
      hay.includes('event')
    ) {
      setTab('events');
    } else if (hay.includes('kyc') || hay.includes('verifikasi identitas') || hay.includes('ktp')) {
      setTab('identity_verification');
    } else if (item.type === 'withdrawal' || hay.includes('penarikan') || hay.includes('payout')) {
      setTab('withdrawals');
    } else if (hay.includes('website') || hay.includes('domain')) {
      setTab('my_websites');
    } else if (hay.includes('penghasilan') || hay.includes('cpm') || hay.includes('earning')) {
      setTab('earnings');
    } else if (hay.includes('tiket') || hay.includes('support')) {
      setTab('support');
    } else {
      setTab('notifications');
    }
  };

  const handleOpenPublisherNotifSettings = () => {
    setTab('settings');
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('shortlinku:open-notif-settings'));
    }, 80);
  };

  return (
    <div className="sl-app-shell min-h-screen bg-[#F7F8FA] dark:bg-slate-950 dark:text-slate-100 flex transition-colors overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className="sl-sidebar-native hidden lg:flex lg:flex-col w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 shrink-0">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <BrandMark onClick={() => onNavigate('landing')} />
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={() => setTab('settings')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setTab('settings');
            }
          }}
          className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
          title="Lihat atau ubah foto profil di Pengaturan Akun"
        >
          {profile.avatarUrl && !avatarLoadError ? (
            <img
              src={profile.avatarUrl}
              alt={profile.fullName}
              onError={() => setAvatarLoadError(true)}
              className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-800"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-blue-700 text-white text-sm font-bold flex items-center justify-center shrink-0">
              {(profile.fullName || profile.username || 'U').charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 min-w-0">
              <p data-no-translate="true" className="text-xs font-bold text-slate-900 dark:text-white truncate">{profile.fullName}</p>
              <VerificationBadge user={profile} />
            </div>
            <p data-no-translate="true" className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono">@{profile.username}</p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label="Menu Publisher">
          {PUBLISHER_SIDEBAR_NAV.map((group) => {
            const Icon = group.icon;
            if (group.isLogout) {
              return (
                <button
                  key={group.key}
                  type="button"
                  onClick={() => void handleLogout()}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{group.label}</span>
                </button>
              );
            }

            if (group.children && group.children.length > 0) {
              const isOpen = Boolean(openSidebarGroups[group.key]);
              const isGroupActive = Boolean(group.matchTabs?.includes(tab));
              return (
                <div key={group.key} className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenSidebarGroups((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                    }
                    aria-expanded={isOpen}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                      isGroupActive
                        ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{group.label}</span>
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="pl-5 pr-1 py-0.5 space-y-0.5">
                      {group.children.map((child) => {
                        const childActive = tab === child.id;
                        const href = getPublisherTabFullPath(child.id);
                        return (
                          <a
                            key={child.id}
                            href={href}
                            aria-current={childActive ? 'page' : undefined}
                            onClick={(e) => {
                              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                                e.preventDefault();
                                setTab(child.id);
                              }
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs leading-snug transition-colors cursor-pointer ${
                              childActive
                                ? 'bg-gradient-to-r from-blue-600 to-blue-500 text-white font-semibold shadow-[0_3px_10px_rgba(37,99,235,0.25)]'
                                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            <span className="break-words">{child.label}</span>
                          </a>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            }

            const itemId = group.id!;
            const active = tab === itemId;
            const href = getPublisherTabFullPath(itemId);
            return (
              <a
                key={group.key}
                href={href}
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    setTab(itemId);
                  }
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-blue-600 to-blue-500 text-white shadow-[0_4px_14px_rgba(37,99,235,0.28)]'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{group.label}</span>
                </span>
                {itemId === 'notifications' && unreadNotifCount > 0 && (
                  <span className="font-mono text-[11px] font-bold tabular-nums">{unreadNotifCount}</span>
                )}
              </a>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
          <CurrencyMenu variant="sidebar" />
          <LanguageMenu variant="sidebar" />
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Malam'}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100/80 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
              <span>{theme === 'dark' ? 'Mode Terang' : 'Mode Malam'}</span>
            </span>
            <span className="text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400">
              {theme === 'dark' ? 'DARK' : 'LIGHT'}
            </span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Admin Panel (Full Control)</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="sl-sidebar-native relative w-72 max-w-[80vw] bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800 z-10">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <BrandMark onClick={() => onNavigate('landing')} />
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="text-slate-500 dark:text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                setTab('settings');
                setMobileMenuOpen(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setTab('settings');
                  setMobileMenuOpen(false);
                }
              }}
              className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              {profile.avatarUrl && !avatarLoadError ? (
                <img
                  src={profile.avatarUrl}
                  alt={profile.fullName}
                  onError={() => setAvatarLoadError(true)}
                  className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-800"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-blue-700 text-white text-sm font-bold flex items-center justify-center shrink-0">
                  {(profile.fullName || profile.username || 'U').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1 min-w-0">
                  <p data-no-translate="true" className="text-xs font-bold text-slate-900 dark:text-white truncate">{profile.fullName}</p>
                  <VerificationBadge user={profile} />
                </div>
                <p data-no-translate="true" className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono">@{profile.username}</p>
              </div>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {PUBLISHER_SIDEBAR_NAV.map((group) => {
                const Icon = group.icon;
                if (group.isLogout) {
                  return (
                    <button
                      key={group.key}
                      type="button"
                      onClick={async () => {
                        setMobileMenuOpen(false);
                        await handleLogout();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{group.label}</span>
                    </button>
                  );
                }
                if (group.children && group.children.length > 0) {
                  const isOpen = Boolean(openSidebarGroups[group.key]);
                  const isGroupActive = Boolean(group.matchTabs?.includes(tab));
                  return (
                    <div key={group.key} className="space-y-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenSidebarGroups((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                        }
                        aria-expanded={isOpen}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-medium cursor-pointer ${
                          isGroupActive
                            ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{group.label}</span>
                        </span>
                        <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                      </button>
                      {isOpen && (
                        <div className="pl-5 pr-1 py-0.5 space-y-0.5">
                          {group.children.map((child) => {
                            const childActive = tab === child.id;
                            const href = getPublisherTabFullPath(child.id);
                            return (
                              <a
                                key={child.id}
                                href={href}
                                aria-current={childActive ? 'page' : undefined}
                                onClick={(e) => {
                                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                                    e.preventDefault();
                                    setTab(child.id);
                                    setMobileMenuOpen(false);
                                  }
                                }}
                                className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs leading-snug ${
                                  childActive
                                    ? 'bg-gradient-to-r from-blue-600 to-blue-500 text-white font-semibold shadow-sm'
                                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                <span className="break-words">{child.label}</span>
                              </a>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                }
                const itemId = group.id!;
                const href = getPublisherTabFullPath(itemId);
                return (
                  <a
                    key={group.key}
                    href={href}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                        e.preventDefault();
                        setTab(itemId);
                        setMobileMenuOpen(false);
                      }
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium ${
                      tab === itemId
                        ? 'bg-gradient-to-r from-blue-600 to-blue-500 text-white shadow-sm'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{group.label}</span>
                    </span>
                    {itemId === 'notifications' && unreadNotifCount > 0 && (
                      <span className="font-mono text-[11px] font-bold">{unreadNotifCount}</span>
                    )}
                  </a>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1">
              <CurrencyMenu variant="sidebar" />
              <LanguageMenu variant="sidebar" onSelectComplete={() => setMobileMenuOpen(false)} />
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Malam'}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100/80 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  {theme === 'dark' ? (
                    <Sun className="w-4 h-4 text-amber-400" />
                  ) : (
                    <Moon className="w-4 h-4 text-slate-700" />
                  )}
                  <span>{theme === 'dark' ? 'Mode Terang' : 'Mode Malam'}</span>
                </span>
                <span className="text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400">
                  {theme === 'dark' ? 'DARK' : 'LIGHT'}
                </span>
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className="w-full text-left px-3 py-2 text-xs font-semibold text-blue-800 dark:text-blue-400"
                >
                  Buka Admin Panel
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sl-navbar sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-3.5 sm:px-8 py-3 flex items-center justify-between gap-2.5 sm:gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shrink-0"
              aria-label="Buka menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="lg:hidden shrink-0 scale-90 sm:scale-100 origin-left">
              <BrandMark onClick={() => setTab('dashboard')} />
            </div>
            <p className="hidden sm:block text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
              Publisher /{' '}
              <span className="text-slate-900 dark:text-white font-semibold">
                {tab === 'dashboard' ? 'Home' : MENU_ITEMS.find((m) => m.id === tab)?.label}
              </span>
            </p>
          </div>

          {/* Global Search Bar */}
          <div className="hidden md:block relative flex-1 max-w-xs lg:max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={globalSearch}
              onFocus={() => setGlobalSearchOpen(true)}
              onBlur={() => window.setTimeout(() => setGlobalSearchOpen(false), 180)}
              onChange={(e) => {
                setGlobalSearch(e.target.value);
                setGlobalSearchOpen(true);
              }}
              placeholder="Cari shortlink, website, atau panduan..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1967D2]"
            />
            {globalSearchOpen && globalSearch.trim().length > 0 && (
              <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-50 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {globalSearchResults.length === 0 ? (
                  <p className="p-3 text-xs text-slate-500">Tidak ada hasil untuk &ldquo;{globalSearch}&rdquo;</p>
                ) : (
                  globalSearchResults.map((res) => (
                    <button
                      key={res.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        res.onSelect();
                        setGlobalSearch('');
                        setGlobalSearchOpen(false);
                      }}
                      className="w-full text-left px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{res.label}</p>
                        <p className="text-[11px] text-slate-500 truncate">{res.sub}</p>
                      </div>
                      <span className="text-[10px] font-mono uppercase text-blue-600 dark:text-blue-400 shrink-0">
                        {res.kind}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setTab('help_center')}
              title="Pusat Bantuan"
              aria-label="Pusat Bantuan"
              className="p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <HelpCircle className="w-4 h-4" />
            </button>
            <NotificationPopover
              roleContext="publisher"
              notifications={publisherVisibleNotifications}
              unreadCount={unreadNotifCount}
              dateTimePrefs={userDateTimePrefs}
              open={notifPopoverOpen}
              onOpenChange={setNotifPopoverOpen}
              onMarkOneRead={handleMarkPublisherNotifRead}
              onMarkAllRead={handleMarkAllPublisherNotifsRead}
              onSelectNotification={handleSelectPublisherNotification}
              onOpenSettings={handleOpenPublisherNotifSettings}
              onViewAll={() => setTab('notifications')}
              buttonClassName="relative p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              iconClassName="w-4 h-4"
            />
            <button
              type="button"
              onClick={() => void loadAll({ force: true })}
              title="Sinkronkan data"
              aria-label="Sinkronkan data"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span>Sinkronkan</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('create_link')}
              className="hidden sm:inline-flex items-center px-3.5 py-1.5 bg-[#1967D2] hover:bg-[#1557B0] text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer shadow-xs"
            >
              + Short Link
            </button>

            {/* Publisher Navbar Capsule Profile Trigger & Floating Dropdown */}
            <div ref={profileDropdownRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
                aria-label="Menu Profil Akun"
                className="flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-[#F1F3F5] hover:bg-[#E7EAEE] dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200/70 dark:border-slate-700 transition-colors cursor-pointer"
              >
                {profile.avatarUrl && !avatarLoadError ? (
                  <img
                    src={profile.avatarUrl}
                    alt={profile.fullName}
                    onError={() => setAvatarLoadError(true)}
                    className="w-8 h-8 rounded-full object-cover shrink-0 border border-white dark:border-slate-700"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-[#2563EB] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    {(profile.fullName || profile.username || 'U').charAt(0).toUpperCase()}
                  </div>
                )}
                <ChevronDown
                  className={`w-4 h-4 text-slate-600 dark:text-slate-300 transition-transform duration-150 ${
                    profileMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {profileMenuOpen && (
                <div
                  role="menu"
                  aria-label="Menu Profil Publisher"
                  className="absolute right-0 mt-2.5 w-[min(calc(100vw-1.5rem),288px)] bg-white dark:bg-slate-900 rounded-2xl shadow-[0_14px_38px_rgba(15,23,42,0.14)] border border-slate-200/90 dark:border-slate-700 overflow-hidden z-50"
                >
                  {/* Header Account Info */}
                  <div className="px-4 py-4 flex items-start gap-3">
                    {profile.avatarUrl && !avatarLoadError ? (
                      <img
                        src={profile.avatarUrl}
                        alt={profile.fullName}
                        onError={() => setAvatarLoadError(true)}
                        className="w-11 h-11 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-full bg-[#2563EB] text-white text-sm font-bold flex items-center justify-center shrink-0">
                        {(profile.fullName || profile.username || 'U').charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 min-w-0">
                        <p data-no-translate="true" className="text-sm font-bold text-[#0F172A] dark:text-white truncate">
                          {profile.fullName}
                        </p>
                        <VerificationBadge user={profile} size="xs" />
                      </div>
                      <p data-no-translate="true" className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                        @{profile.username}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5">
                        Saldo:{' '}
                        <span className="font-bold text-[#2563EB] dark:text-blue-400 tabular-nums">
                          {formatMoney(profile.availableBalance || 0)}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="border-t border-slate-100 dark:border-slate-800" />

                  {/* Menu Items 1 - 4 */}
                  <div className="py-1.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setTab('settings');
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm font-medium text-[#0F172A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors cursor-pointer text-left"
                    >
                      <Settings className="w-4 h-4 text-[#64748B] dark:text-slate-400 shrink-0" />
                      <span>Pengaturan Akun</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setTab('payment_history');
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm font-medium text-[#0F172A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors cursor-pointer text-left"
                    >
                      <Wallet className="w-4 h-4 text-[#64748B] dark:text-slate-400 shrink-0" />
                      <span>Saldo &amp; Invoice</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setTab('reports');
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm font-medium text-[#0F172A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors cursor-pointer text-left"
                    >
                      <FileBarChart2 className="w-4 h-4 text-[#64748B] dark:text-slate-400 shrink-0" />
                      <span>Laporan Performa</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleOpenAdvertiserWorkspace()}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm font-semibold text-[#2563EB] dark:text-blue-400 hover:bg-blue-50/70 dark:hover:bg-blue-950/40 transition-colors cursor-pointer text-left"
                    >
                      <ArrowLeftRight className="w-4 h-4 text-[#2563EB] dark:text-blue-400 shrink-0" />
                      <span>Advertiser</span>
                    </button>
                  </div>

                  <div className="border-t border-slate-100 dark:border-slate-800" />

                  {/* Menu Item 5: Keluar */}
                  <div className="py-1.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={async () => {
                        setProfileMenuOpen(false);
                        await handleLogout();
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm font-semibold text-[#DC2626] dark:text-red-400 hover:bg-red-50/70 dark:hover:bg-red-950/40 transition-colors cursor-pointer text-left"
                    >
                      <LogOut className="w-4 h-4 text-[#DC2626] dark:text-red-400 shrink-0" />
                      <span>Keluar</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:pb-8 max-w-6xl w-full mx-auto space-y-6">
          {loadingData && shortLinks.length === 0 && directLinks.length === 0 && websites.length === 0 ? (
            <PublisherDashboardSkeleton />
          ) : (
            <>
          {hasLowCpmWarning && (
            <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Peringatan Optimasi CPM &amp; Performa Unit Iklan</p>
                  <p className="mt-0.5">
                    {validImpressions >= 20 && effectiveCpm < 0.3
                      ? `eCPM efektif Anda saat ini (${formatMoney(effectiveCpm)}) berada di bawah ambang optimal ($0.30). `
                      : ''}
                    {underperformingUnits.length > 0
                      ? `Terdapat ${underperformingUnits.length} Ad Unit dengan fill rate / CTR rendah. Pertimbangkan penempatan di atas fold atau aktifkan format Responsive.`
                      : 'Tinjau penempatan tautan & optimalkan trafik negara Tier-1 untuk meningkatkan CPM.'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setTab('ad_units')}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Tinjau Ad Units
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedCpmAlert(true)}
                  className="p-1.5 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 rounded cursor-pointer"
                  aria-label="Tutup peringatan"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
          {!(
            firebaseUser.emailVerified ||
            profile.smtpEmailVerified ||
            privateInfo?.emailVerified ||
            emailVerificationDelivery?.smtpEmailVerified
          ) && (() => {
            const deliveryStatus = emailVerificationDelivery?.status || 'idle';
            const deliveryMode = emailVerificationDelivery?.smtpMode;
            const activePreviewUrl = verifyInlineFeedback?.previewUrl || emailVerificationDelivery?.previewUrl;
            const activeSyncError =
              verificationSyncError ||
              (userSyncDiagnostics && !userSyncDiagnostics.ok ? userSyncDiagnostics.error : null);
            const targetRecipient =
              emailVerificationDelivery?.recipient || firebaseUser.email || privateInfo?.email || '-';

            return (
              <div className="bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 rounded-xl p-4 sm:p-5 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                  <div className="flex items-start gap-3 text-xs text-amber-950 dark:text-amber-100">
                    <div className="w-9 h-9 rounded-lg bg-amber-100 dark:bg-amber-900/60 border border-amber-300 dark:border-amber-700 flex items-center justify-center shrink-0 mt-0.5">
                      <Mail className="w-4.5 h-4.5 text-amber-800 dark:text-amber-300" />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-amber-950 dark:text-amber-100">
                          Verifikasi Email Diperlukan
                        </span>
                        {deliveryStatus === 'failed' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-red-100 dark:bg-red-900/60 text-red-800 dark:text-red-200 border border-red-200 dark:border-red-800">
                            <AlertTriangle className="w-3 h-3" />
                            <span>Pengiriman Email Gagal</span>
                          </span>
                        ) : deliveryStatus === 'sent' && deliveryMode === 'custom_hosting' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Terkirim via Custom SMTP</span>
                          </span>
                        ) : deliveryStatus === 'sent' && deliveryMode === 'auto_ethereal' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-200 border border-blue-200 dark:border-blue-800">
                            <Mail className="w-3 h-3" />
                            <span>Terkirim (Mode Uji Auto-SMTP Ethereal)</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                            <span>Menunggu Aktivasi Email</span>
                          </span>
                        )}
                      </div>

                      <p className="leading-relaxed">
                        Email Anda (<strong className="font-mono">{targetRecipient}</strong>) belum terverifikasi.
                        Verifikasi email diperlukan sebelum membuat link permanen atau mengajukan penarikan dana.
                      </p>

                      {emailVerificationDelivery?.detail && (
                        <p className="text-[11px] text-amber-900/90 dark:text-amber-200/90">
                          Status pengiriman: {emailVerificationDelivery.detail}
                          {emailVerificationDelivery.lastSentAt
                            ? ` (${formatUserDateTime(emailVerificationDelivery.lastSentAt, userDateTimePrefs)})`
                            : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={resendVerifyBusy}
                      onClick={async () => {
                        setResendVerifyBusy(true);
                        setVerifyInlineFeedback(null);
                        try {
                          const res = await resendVerification();
                          const okText =
                            (res && typeof res === 'object' && res.detail) ||
                            `Email aktivasi verifikasi berhasil dikirim ulang ke ${targetRecipient}.`;
                          const pUrl = res && typeof res === 'object' ? res.previewUrl : undefined;
                          setVerifyInlineFeedback({ ok: true, text: okText, previewUrl: pUrl });
                          onNotify('success', okText);
                        } catch (err: any) {
                          const errText =
                            err?.message ||
                            'Gagal mengirim ulang email verifikasi. Periksa konfigurasi SMTP di Admin Settings atau coba lagi sebentar.';
                          setVerifyInlineFeedback({ ok: false, text: errText });
                          onNotify('error', errText);
                        } finally {
                          setResendVerifyBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-900 hover:bg-amber-950 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      {resendVerifyBusy ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      <span>{resendVerifyBusy ? 'Mengirim...' : 'Kirim Ulang Verifikasi'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={checkingVerifyBusy}
                      onClick={async () => {
                        setCheckingVerifyBusy(true);
                        setVerifyInlineFeedback(null);
                        try {
                          const syncRes = await refreshAccount({ keepInDashboard: true });
                          if (syncRes && syncRes.syncError) {
                            const msg = `Sinkronisasi Firebase/SMTP bermasalah: ${syncRes.syncError}`;
                            setVerifyInlineFeedback({ ok: false, text: msg });
                            onNotify('error', msg);
                          } else if (syncRes && (syncRes.emailVerified || syncRes.smtpEmailVerified)) {
                            onNotify('success', 'Email Anda berhasil diverifikasi dan tersinkronisasi!');
                          } else {
                            const msg =
                              'Status email masih belum terverifikasi di Firebase Auth maupun tautan SMTP Shortlinku. Buka email aktivasi di kotak masuk/spam Anda (atau klik pratinjau Ethereal jika Mode Uji aktif), klik tautan aktivasi, lalu tekan Sudah Verifikasi.';
                            setVerifyInlineFeedback({ ok: false, text: msg });
                            onNotify('info', 'Email belum terverifikasi. Cek inbox atau klik Kirim Ulang Verifikasi.');
                          }
                        } catch (err: any) {
                          const msg =
                            err?.message || 'Gagal memeriksa status verifikasi email dengan Firebase/SMTP.';
                          setVerifyInlineFeedback({ ok: false, text: msg });
                          onNotify('error', msg);
                        } finally {
                          setCheckingVerifyBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-amber-400 dark:border-amber-700 bg-white/80 dark:bg-amber-900/40 hover:bg-white dark:hover:bg-amber-900/60 disabled:opacity-60 text-amber-950 dark:text-amber-100 text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${checkingVerifyBusy ? 'animate-spin' : ''}`} />
                      <span>{checkingVerifyBusy ? 'Memeriksa...' : 'Sudah Verifikasi'}</span>
                    </button>
                  </div>
                </div>

                {activePreviewUrl && (
                  <div className="p-2.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/80 dark:bg-blue-950/40 text-[11px] flex flex-wrap items-center justify-between gap-2">
                    <span className="text-blue-950 dark:text-blue-200 font-medium">
                      SMTP hosting kustom belum diisi — tautan aktivasi tersedia di kotak uji Ethereal:
                    </span>
                    <a
                      href={activePreviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono font-semibold text-blue-700 dark:text-blue-300 underline"
                    >
                      <span>Buka Email Aktivasi</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}

                {activeSyncError && (
                  <div className="p-2.5 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-[11px] text-red-900 dark:text-red-200 flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-700 dark:text-red-400" />
                    <span>
                      <strong>Kendala Sinkronisasi Firebase/SMTP:</strong> {activeSyncError}
                    </span>
                  </div>
                )}

                {verifyInlineFeedback && (
                  <div
                    className={`p-2.5 rounded-lg border text-[11px] flex items-start gap-2 ${
                      verifyInlineFeedback.ok
                        ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                        : 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
                    }`}
                  >
                    {verifyInlineFeedback.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-700 dark:text-red-400" />
                    )}
                    <span>{verifyInlineFeedback.text}</span>
                  </div>
                )}
              </div>
            );
          })()}

          {profile.deletionStatus === 'pending_deletion' && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-red-950">
                <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                <span>
                  <strong>Akun dalam proses penghapusan (30 hari).</strong> Seluruh penghasilan dan data akan dihapus permanen pada{' '}
                  <strong>
                    {profile.scheduledDeletionAt
                      ? formatUserDateTime(profile.scheduledDeletionAt, userDateTimePrefs, { dateOnly: true })
                      : 'akhir masa tenggang 30 hari'}
                  </strong>
                  . Batalkan sekarang jika Anda masih ingin menggunakan akun ini.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await cancelAccountDeletion(firebaseUser);
                      await refreshAccount({ keepInDashboard: true });
                      await loadAll();
                      onNotify('success', 'Penghapusan akun dibatalkan. Akun Anda aktif kembali.');
                    } catch (err: any) {
                      onNotify('error', err?.message || 'Gagal membatalkan penghapusan akun.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-md cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Batalkan Penghapusan</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 0: RINGKASAN PUBLISHER (/publisher/overview) */}
          {tab === 'overview' && (
            <PublisherOverviewTab
              profile={profile}
              platformSettings={platformSettings}
              events={publisherEvents}
              eventsLoading={eventsLoading || loadingData}
              referralSummary={referralSummary}
              onOpenTab={setTab}
              onNotify={onNotify}
            />
          )}

          {/* TAB 0B: DAFTAR EVENT PUBLISHER (/publisher/events) */}
          {tab === 'events' && (
            <PublisherEventsTab
              events={publisherEvents}
              loading={eventsLoading || loadingData}
              onRefresh={() => void reloadPublisherEvents()}
            />
          )}

          {/* TAB 1: DASHBOARD (13 Metrics + Chart + Recent Links) */}
          {tab === 'dashboard' && (
            <div className="space-y-6">
              {/* TOP SECTION: Two Separate Cards — Estimated Earnings (3-item Carousel) & Available Balance */}
              <PublisherSummaryCards
                todaysEarnings={todaysEarnings}
                yesterdaysEarnings={yesterdaysEarnings}
                monthlyEarnings={monthlyEarnings}
                availableBalance={profile.availableBalance}
                lastPaymentAmount={lastPaidWithdrawal ? lastPaidWithdrawal.amount || 0 : 0}
                minWithdrawalAmount={minWithdrawalUsd}
                pendingBalance={profile.pendingBalance}
                pendingValidationAmount={pendingValidationAmount}
                totalPaid={profile.totalPaid}
                formatMoney={formatMoney}
                onOpenEarnings={() => setTab('earnings')}
                onOpenWithdraw={() => setTab('withdrawals')}
              />

              {/* MIDDLE SECTION: Performance Panel (9 Metrics + Deltas + Sparklines) & Sites / Shortlinks Performance */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                {/* Performance White Panel */}
                <section className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                        Performance
                      </h2>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Last 7 days vs Previous 7 days
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('reports')}
                      className="text-xs font-semibold text-[#1967D2] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Laporan Lengkap →
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {[
                      {
                        label: 'Total Impressions',
                        val: totalImpressions.toLocaleString('id-ID'),
                        delta: calcDeltaPct(cur7Imp, prv7Imp),
                        series: sparkImpressions,
                      },
                      {
                        label: 'Valid Impressions',
                        val: validImpressions.toLocaleString('id-ID'),
                        delta: calcDeltaPct(cur7Val, prv7Val),
                        series: sparkValidImpressions,
                      },
                      {
                        label: 'Valid Clicks',
                        val: totalClicks.toLocaleString('id-ID'),
                        delta: calcDeltaPct(cur7Val, prv7Val),
                        series: sparkClicks,
                      },
                      {
                        label: 'CTR',
                        val: `${ctrPct.toFixed(2)}%`,
                        delta: calcDeltaPct(cur7Ctr, prv7Ctr),
                        series: sparkCtr,
                      },
                      {
                        label: 'Effective CPC',
                        val: formatMoney(effectiveCpc),
                        delta: calcDeltaPct(cur7Cpc, prv7Cpc),
                        series: sparkCpc,
                      },
                      {
                        label: 'Effective CPM',
                        val: formatMoney(effectiveCpm),
                        delta: calcDeltaPct(cur7Cpm, prv7Cpm),
                        series: sparkCpm,
                      },
                      {
                        label: 'Page RPM',
                        val: formatMoney(effectiveRpm),
                        delta: calcDeltaPct(cur7Rpm, prv7Rpm),
                        series: sparkRpm,
                      },
                      {
                        label: 'Fill Rate',
                        val: `${avgFillRate.toFixed(1)}%`,
                        delta: 0,
                        series: sparkFill,
                      },
                      {
                        label: 'Active Ad Units / Links',
                        val: `${activeAdsCount} / ${activeLinksCount}`,
                        delta: 0,
                        series: sparkUnits,
                      },
                    ].map((m) => {
                      const maxS = Math.max(1, ...m.series);
                      const minS = Math.min(0, ...m.series);
                      const spanS = Math.max(1e-6, maxS - minS);
                      const pts = m.series
                        .map((v, i) => {
                          const x = m.series.length > 1 ? (i / (m.series.length - 1)) * 64 : 32;
                          const y = 20 - ((v - minS) / spanS) * 16;
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join(' ');
                      const isPositive = m.delta >= 0;
                      const isZero = Math.abs(m.delta) < 0.05;
                      return (
                        <div
                          key={m.label}
                          className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 p-3.5 flex flex-col justify-between gap-2"
                        >
                          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                            {m.label}
                          </p>
                          <p className="text-base sm:text-lg font-bold text-slate-900 dark:text-white font-mono tabular-nums truncate">
                            {m.val}
                          </p>
                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <span
                              className={`inline-flex items-center gap-0.5 text-[10px] font-semibold font-mono tabular-nums ${
                                isZero
                                  ? 'text-slate-500 dark:text-slate-400'
                                  : isPositive
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {!isZero &&
                                (isPositive ? (
                                  <TrendingUp className="w-3 h-3 shrink-0" />
                                ) : (
                                  <TrendingDown className="w-3 h-3 shrink-0" />
                                ))}
                              <span>
                                {isZero
                                  ? '0.0%'
                                  : `${isPositive ? '+' : ''}${m.delta.toFixed(1)}%`}
                              </span>
                            </span>
                            <svg
                              viewBox="0 0 64 24"
                              className="w-14 h-5 shrink-0 overflow-visible"
                              aria-hidden="true"
                            >
                              <polyline
                                fill="none"
                                stroke="#1967D2"
                                strokeWidth="1.75"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                points={pts}
                              />
                            </svg>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Sites / Shortlinks Performance White Panel */}
                <section className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
                  <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                        Sites &amp; Shortlinks
                      </h2>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Performa domain publisher &amp; tautan aktif
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab(websites.length > 0 ? 'ad_units' : 'my_links')}
                      className="text-xs font-semibold text-[#1967D2] dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                    >
                      {websites.length > 0 ? 'Ad Units →' : 'My Links →'}
                    </button>
                  </div>

                  {websites.length === 0 && shortLinks.length === 0 && directLinks.length === 0 ? (
                    <div className="p-5 text-xs text-slate-500 dark:text-slate-400 space-y-2">
                      <p>
                        Belum ada website atau shortlink aktif. Tambahkan domain di menu Create Websites → My Website atau buat Short Link pertama Anda.
                      </p>
                      <button
                        type="button"
                        onClick={() => setTab('create_link')}
                        className="inline-flex items-center gap-1 text-[#1967D2] dark:text-blue-400 font-semibold hover:underline cursor-pointer"
                      >
                        <span>+ Buat Short Link</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* Mobile Readable Cards (never squeezed) */}
                      <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                        {(websites.length > 0
                          ? websites.slice(0, 5).map((w) => {
                              const claimedIds = new Set(websites.map((item) => item.id));
                              const normHost = (raw?: string) =>
                                String(raw || '')
                                  .toLowerCase()
                                  .replace(/^https?:\/\//, '')
                                  .split('/')[0]
                                  .split('?')[0]
                                  .split(':')[0]
                                  .replace(/^www\./, '');
                              const wHost = normHost(w.domain || w.url);
                              const wUnits = adUnits.filter(
                                (u) =>
                                  u.websiteId === w.id ||
                                  (!claimedIds.has(u.websiteId) && Boolean(wHost) && normHost(u.websiteDomain) === wHost)
                              );
                              const wDirect = directLinks.filter(
                                (d) =>
                                  d.websiteId === w.id ||
                                  (!claimedIds.has(d.websiteId || '') && Boolean(wHost) && normHost(d.websiteUrl) === wHost)
                              );
                              const wImp =
                                wUnits.reduce((s, u) => s + Number(u.impressions || 0), 0) +
                                wDirect.reduce((s, d) => s + Number(d.totalClicks || 0), 0);
                              const wClk =
                                wUnits.reduce((s, u) => s + Number(u.clicks || 0), 0) +
                                wDirect.reduce((s, d) => s + Number(d.validClicks || 0), 0);
                              const wEarn =
                                wUnits.reduce((s, u) => s + Number(u.earningsUsd || 0), 0) +
                                wDirect.reduce((s, d) => s + Number(d.earnings || 0), 0);
                              const pageCtr = wImp > 0 ? (wClk / wImp) * 100 : 0;
                              return {
                                id: w.id,
                                title: w.domain,
                                sub: `${w.category || 'Umum'} · ${w.verificationStatus}`,
                                pageViews: wImp,
                                pageCtr,
                                adCtr: pageCtr,
                                impressions: wImp,
                                clicks: wClk,
                                earnings: wEarn,
                              };
                            })
                          : [
                              ...shortLinks.slice(0, 4).map((l) => ({
                                id: l.id,
                                title: `/${l.slug}`,
                                sub: l.title || l.originalUrl,
                                pageViews: Number(l.totalClicks || 0),
                                pageCtr:
                                  Number(l.totalClicks || 0) > 0
                                    ? (Number(l.validClicks || 0) / Number(l.totalClicks || 1)) * 100
                                    : 0,
                                adCtr:
                                  Number(l.totalClicks || 0) > 0
                                    ? (Number(l.validClicks || 0) / Number(l.totalClicks || 1)) * 100
                                    : 0,
                                impressions: Number(l.totalClicks || 0),
                                clicks: Number(l.validClicks || 0),
                                earnings: Number(l.earnings || 0),
                              })),
                            ]
                        ).map((row) => (
                          <div key={row.id} className="p-4 space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                  {row.title}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {row.sub}
                                </p>
                              </div>
                              <span className="text-xs font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 shrink-0">
                                {formatMoney(row.earnings)}
                              </span>
                            </div>
                            <div className="grid grid-cols-3 gap-2 text-[11px]">
                              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg px-2.5 py-1.5">
                                <p className="text-slate-500 dark:text-slate-400">Views / Imp</p>
                                <p className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                                  {row.impressions.toLocaleString('id-ID')}
                                </p>
                              </div>
                              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg px-2.5 py-1.5">
                                <p className="text-slate-500 dark:text-slate-400">Clicks</p>
                                <p className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                                  {row.clicks.toLocaleString('id-ID')}
                                </p>
                              </div>
                              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg px-2.5 py-1.5">
                                <p className="text-slate-500 dark:text-slate-400">Page / Ad CTR</p>
                                <p className="font-mono font-semibold text-[#1967D2] dark:text-blue-400 tabular-nums">
                                  {row.adCtr.toFixed(1)}%
                                </p>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Desktop/Tablet Scrollable Table */}
                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                              <th className="py-2.5 px-3.5">{websites.length > 0 ? 'Site / Domain' : 'Shortlink'}</th>
                              <th className="py-2.5 px-2.5 text-right">Page CTR</th>
                              <th className="py-2.5 px-2.5 text-right">Ad CTR</th>
                              <th className="py-2.5 px-2.5 text-right">Clicks</th>
                              <th className="py-2.5 px-2.5 text-right">Imp.</th>
                              <th className="py-2.5 px-3.5 text-right">Earnings</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {(websites.length > 0
                              ? websites.map((w) => {
                                  const claimedIds = new Set(websites.map((item) => item.id));
                                  const normHost = (raw?: string) =>
                                    String(raw || '')
                                      .toLowerCase()
                                      .replace(/^https?:\/\//, '')
                                      .split('/')[0]
                                      .split('?')[0]
                                      .split(':')[0]
                                      .replace(/^www\./, '');
                                  const wHost = normHost(w.domain || w.url);
                                  const wUnits = adUnits.filter(
                                    (u) =>
                                      u.websiteId === w.id ||
                                      (!claimedIds.has(u.websiteId) && Boolean(wHost) && normHost(u.websiteDomain) === wHost)
                                  );
                                  const wDirect = directLinks.filter(
                                    (d) =>
                                      d.websiteId === w.id ||
                                      (!claimedIds.has(d.websiteId || '') && Boolean(wHost) && normHost(d.websiteUrl) === wHost)
                                  );
                                  const wImp =
                                    wUnits.reduce((s, u) => s + Number(u.impressions || 0), 0) +
                                    wDirect.reduce((s, d) => s + Number(d.totalClicks || 0), 0);
                                  const wClk =
                                    wUnits.reduce((s, u) => s + Number(u.clicks || 0), 0) +
                                    wDirect.reduce((s, d) => s + Number(d.validClicks || 0), 0);
                                  const wEarn =
                                    wUnits.reduce((s, u) => s + Number(u.earningsUsd || 0), 0) +
                                    wDirect.reduce((s, d) => s + Number(d.earnings || 0), 0);
                                  const ctrVal = wImp > 0 ? (wClk / wImp) * 100 : 0;
                                  return {
                                    id: w.id,
                                    name: w.domain,
                                    sub: `${w.category || 'Umum'} · ${w.verificationStatus}`,
                                    pageCtr: ctrVal,
                                    adCtr: ctrVal,
                                    clicks: wClk,
                                    impressions: wImp,
                                    earnings: wEarn,
                                  };
                                })
                              : shortLinks.slice(0, 6).map((l) => {
                                  const imp = Number(l.totalClicks || 0);
                                  const clk = Number(l.validClicks || 0);
                                  const ctrVal = imp > 0 ? (clk / imp) * 100 : 0;
                                  return {
                                    id: l.id,
                                    name: `/${l.slug}`,
                                    sub: l.title || l.originalUrl,
                                    pageCtr: ctrVal,
                                    adCtr: ctrVal,
                                    clicks: clk,
                                    impressions: imp,
                                    earnings: Number(l.earnings || 0),
                                  };
                                })
                            ).map((r) => (
                              <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                <td className="py-2.5 px-3.5 max-w-[160px]">
                                  <p className="font-bold text-slate-900 dark:text-white truncate">{r.name}</p>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{r.sub}</p>
                                </td>
                                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                                  {r.pageCtr.toFixed(1)}%
                                </td>
                                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-[#1967D2] dark:text-blue-400 font-semibold">
                                  {r.adCtr.toFixed(1)}%
                                </td>
                                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums dark:text-slate-200">
                                  {r.clicks.toLocaleString('id-ID')}
                                </td>
                                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums dark:text-slate-200">
                                  {r.impressions.toLocaleString('id-ID')}
                                </td>
                                <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                                  {formatMoney(r.earnings)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </section>
              </div>

              {/* BOTTOM SECTION: Responsive Statistics & Analytics Line Chart with Horizontally Scrollable Period Filters */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                      Statistics Overview
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Impressions, Valid Impressions, Valid Clicks, dan Earnings berdasarkan periode
                    </p>
                  </div>

                  {/* Horizontally Scrollable Period Filter Pills */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                    {(
                      [
                        { id: 'today', label: 'Today' },
                        { id: 'yesterday', label: 'Yesterday' },
                        { id: '7d', label: '7 Days' },
                        { id: '30d', label: '30 Days' },
                        { id: 'this_month', label: 'This Month' },
                        { id: 'last_month', label: 'Last Month' },
                      ] as const
                    ).map((p) => {
                      const active = analyticsPeriod === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setAnalyticsPeriod(p.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#1967D2] text-white shadow-xs'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={analyticsSeries} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" opacity={0.45} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis yAxisId="left" tick={{ fontSize: 11 }} />
                      <YAxis yAxisId="right" orientation="right" allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip
                        contentStyle={{ fontSize: '12px', borderRadius: '12px' }}
                        formatter={(val: any, name: any) =>
                          name === 'Earnings'
                            ? [formatMoney(Number(val || 0)), name]
                            : [`${Number(val || 0).toLocaleString('id-ID')}`, name]
                        }
                      />
                      <Area
                        yAxisId="left"
                        type="monotone"
                        dataKey="earningsUsd"
                        name="Earnings"
                        fill="#10B981"
                        fillOpacity={0.18}
                        stroke="#059669"
                        strokeWidth={2}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="impressions"
                        name="Impressions"
                        stroke="#1967D2"
                        strokeWidth={2.2}
                        dot={false}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="validImpressions"
                        name="Valid Impressions"
                        stroke="#4285F4"
                        strokeWidth={2}
                        strokeDasharray="4 2"
                        dot={false}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="validClicks"
                        name="Valid Clicks"
                        stroke="#F59E0B"
                        strokeWidth={2}
                        dot={{ r: 2.5 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">Grafik Trafik 7 Hari Terakhir (Valid vs Invalid)</h2>
                    <span className="text-xs text-slate-500 dark:text-slate-400">{totalLinksCount} tautan</span>
                  </div>
                  <div className="grid grid-cols-7 gap-3 items-end h-44 pt-4">
                    {last7Days.map((d) => {
                      const total = d.valid + d.invalid;
                      const pct = Math.round((total / maxDayClicks) * 100);
                      return (
                        <div key={d.date} className="flex flex-col items-center gap-2 h-full justify-end">
                          <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 tabular-nums">{total}</span>
                          <div className="w-full max-w-[36px] bg-slate-100 dark:bg-slate-800 rounded-md h-28 flex items-end overflow-hidden">
                            <div
                              className="w-full bg-[#1967D2] rounded-t-md transition-all"
                              style={{ height: `${Math.max(pct, total > 0 ? 8 : 0)}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{d.date}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="lg:col-span-6 flex">
                  <div className="w-full flex [&>section]:w-full">
                    <TrafficSourcesWidget
                      clicks={clicks}
                      loading={loadingData}
                      onCreateLink={() => setTab('create_link')}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: CREATE SHORT LINK */}
          {tab === 'create_link' && (
            <div className="max-w-3xl space-y-6">
              <div>
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">Buat Short Link &amp; Smart Redirect</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Atur URL tujuan, alias kustom, proteksi kata sandi, tanggal kedaluwarsa, serta aturan redirect berbasis negara dan perangkat.
                </p>
              </div>

              <form onSubmit={handleCreateShortLink} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Original URL *</label>
                  <input
                    type="text"
                    required
                    value={originalUrl}
                    onChange={(e) => setOriginalUrl(e.target.value)}
                    placeholder="https://contohwebsite.com/artikel/berita-terbaru"
                    className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Custom Alias / Slug (Opsional)</label>
                    <input
                      type="text"
                      value={customSlug}
                      onChange={(e) => setCustomSlug(e.target.value)}
                      placeholder="AbC123"
                      className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Judul Tautan (Opsional)</label>
                    <input
                      type="text"
                      value={linkTitle}
                      onChange={(e) => setLinkTitle(e.target.value)}
                      placeholder="Artikel Berita Terbaru"
                      className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Metode Smart Link Redirect</label>
                  <div className="grid grid-cols-3 gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                    {(['monetized', 'direct', 'smart'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setRedirectMode(m)}
                        className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                          redirectMode === m ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {m === 'monetized' ? 'Monetized Link' : m === 'direct' ? 'Direct Link' : 'Smart Geo/Device'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kata Sandi Tautan (Opsional)</label>
                    <input
                      type="password"
                      value={linkPassword}
                      onChange={(e) => setLinkPassword(e.target.value)}
                      placeholder="Kosongkan jika publik"
                      className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Tanggal Kedaluwarsa (Opsional)</label>
                    <input
                      type="datetime-local"
                      value={linkExpires}
                      onChange={(e) => setLinkExpires(e.target.value)}
                      className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Aturan Redirect Cerdas (Opsional)</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="url"
                      value={countryRuleId}
                      onChange={(e) => setCountryRuleId(e.target.value)}
                      placeholder="Target Negara ID (https://...)"
                      className="px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs"
                    />
                    <input
                      type="url"
                      value={countryRuleUs}
                      onChange={(e) => setCountryRuleUs(e.target.value)}
                      placeholder="Target Negara US (https://...)"
                      className="px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs"
                    />
                    <input
                      type="url"
                      value={deviceRuleMobile}
                      onChange={(e) => setDeviceRuleMobile(e.target.value)}
                      placeholder="Target Mobile (https://...)"
                      className="px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={creatingLink}
                  className="px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {creatingLink ? 'Menyimpan...' : 'Generate Short URL'}
                </button>
              </form>

              <BulkShortenerTool onCreated={loadAll} onNotify={onNotify} />
            </div>
          )}

          {/* TAB 3: DIRECT LINK SYSTEM */}
          {tab === 'direct_links' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">Direct Link System</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Hubungkan website eksternal dengan tautan /direct/kode dalam mode Direct Redirect atau Monetized Redirect.
                </p>
              </div>

              <form onSubmit={handleCreateDirectLink} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Pilih Website Terdaftar</label>
                    <select
                      value={dlWebsiteId}
                      onChange={(e) => setDlWebsiteId(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm bg-white"
                    >
                      <option value="">Input Website Manual</option>
                      {websites.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name} ({w.domain})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Website</label>
                    <input
                      type="text"
                      value={dlWebsiteName}
                      onChange={(e) => setDlWebsiteName(e.target.value)}
                      placeholder="Portal Artikel"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Custom Tracking ID</label>
                    <input
                      type="text"
                      value={dlTrackingId}
                      onChange={(e) => setDlTrackingId(e.target.value)}
                      placeholder="TRK_ARTIKEL_01"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Destination URL *</label>
                    <input
                      type="text"
                      required
                      value={dlDestinationUrl}
                      onChange={(e) => setDlDestinationUrl(e.target.value)}
                      placeholder="https://websiteanda.com/artikel"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Custom Code (/direct/kode)</label>
                    <input
                      type="text"
                      value={dlCode}
                      onChange={(e) => setDlCode(e.target.value)}
                      placeholder="abc123"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Mode Redirect</label>
                    <select
                      value={dlMode}
                      onChange={(e) => setDlMode(e.target.value as 'direct' | 'monetized')}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm bg-white"
                    >
                      <option value="direct">Mode A: Direct Redirect (Langsung)</option>
                      <option value="monetized">Mode B: Monetized Redirect (Halaman Iklan)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Kampanye</label>
                    <input
                      type="text"
                      value={dlCampaign}
                      onChange={(e) => setDlCampaign(e.target.value)}
                      placeholder="Campaign November"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kedaluwarsa</label>
                    <input
                      type="datetime-local"
                      value={dlExpires}
                      onChange={(e) => setDlExpires(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={creatingDirect}
                  className="px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  {creatingDirect ? 'Membuat...' : 'Generate Direct Link'}
                </button>
              </form>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm text-slate-900 dark:text-white">
                  Daftar Direct Links ({directLinks.length})
                </div>
                {directLinks.length === 0 ? (
                  <p className="p-5 text-xs text-slate-500 dark:text-slate-400">Belum ada Direct Link.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                          <th className="py-3 px-4">Direct URL</th>
                          <th className="py-3 px-4">Website / Tujuan</th>
                          <th className="py-3 px-4">Mode</th>
                          <th className="py-3 px-4 text-right">Klik Valid</th>
                          <th className="py-3 px-4 text-right">Pendapatan</th>
                          <th className="py-3 px-4 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {directLinks.map((d) => {
                          const fullUrl = `${window.location.origin}/direct/${d.code}`;
                          return (
                            <tr key={d.id}>
                              <td className="py-3 px-4 font-mono">
                                <a href={fullUrl} target="_blank" rel="noopener noreferrer" className="text-blue-700 dark:text-blue-400 hover:underline font-semibold">
                                  /direct/{d.code}
                                </a>
                                <p className="text-[11px] text-slate-400">{d.trackingId}</p>
                              </td>
                              <td className="py-3 px-4 max-w-[220px] truncate">
                                <p className="font-medium text-slate-900 dark:text-white">{d.websiteName}</p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{d.destinationUrl}</p>
                              </td>
                              <td className="py-3 px-4 font-semibold uppercase">{d.mode}</td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums">
                                {d.validClicks} / {d.totalClicks}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums">{formatUsdClean(d.earnings)}</td>
                              <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => copyText(fullUrl, d.id)}
                                  className="text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                                  title="Salin"
                                >
                                  {copiedId === d.id ? <Check className="w-3.5 h-3.5 inline text-emerald-600" /> : <Copy className="w-3.5 h-3.5 inline" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await updateDirectLinkDoc(d, { mode: d.mode === 'direct' ? 'monetized' : 'direct' });
                                    await loadAll();
                                  }}
                                  className="text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  Switch Mode
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await deleteDirectLinkDoc(d);
                                    await loadAll();
                                  }}
                                  className="text-red-700 dark:text-red-400 hover:underline cursor-pointer"
                                >
                                  Hapus
                                </button>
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
          )}

          {/* TAB 4: MY LINKS */}
          {tab === 'my_links' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white">Kelola Short Links ({shortLinks.length})</h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Edit, aktifkan/nonaktifkan, cetak QR Code, dan lihat analitik per tautan.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={linkSearch}
                    onChange={(e) => setLinkSearch(e.target.value)}
                    placeholder="Cari slug atau URL..."
                    className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 dark:text-slate-100"
                  />
                  <select
                    value={linkStatusFilter}
                    onChange={(e) => setLinkStatusFilter(e.target.value as any)}
                    className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="all">Semua</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setTab('create_link')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Buat Short Link Baru</span>
                  </button>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {filteredShortLinks.length === 0 ? (
                  <div className="p-8 text-center space-y-3">
                    <p className="text-sm text-slate-600 dark:text-slate-400">Belum ada short link ditemukan.</p>
                    <button
                      type="button"
                      onClick={() => setTab('create_link')}
                      className="px-4 py-2 bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      Buat Short Link Pertama
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                          <th className="py-3 px-4">Short URL</th>
                          <th className="py-3 px-4">Original URL</th>
                          <th className="py-3 px-4">Mode</th>
                          <th className="py-3 px-4 text-right">Klik (Valid)</th>
                          <th className="py-3 px-4 text-right">Pendapatan</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredShortLinks.map((l) => {
                          const fullUrl = `${window.location.origin}/${l.slug}`;
                          return (
                            <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                              <td className="py-3 px-4 font-mono">
                                <a href={fullUrl} target="_blank" rel="noopener noreferrer" className="text-blue-700 dark:text-blue-400 hover:underline font-semibold">
                                  /{l.slug}
                                </a>
                                {l.hasPassword && <span className="ml-1.5 text-[10px] text-amber-700 dark:text-amber-400">[PW]</span>}
                              </td>
                              <td className="py-3 px-4 max-w-[220px] truncate text-slate-600 dark:text-slate-300" title={l.originalUrl}>
                                {l.originalUrl}
                              </td>
                              <td className="py-3 px-4 font-medium uppercase">{l.redirectMode}</td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums">
                                {l.totalClicks} ({l.validClicks})
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums">{formatUsdClean(l.earnings)}</td>
                              <td className="py-3 px-4">
                                <span className={`font-semibold ${l.status === 'active' ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
                                  {l.status.toUpperCase()}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                                <button type="button" onClick={() => copyText(fullUrl, l.id)} title="Copy" className="text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                                  {copiedId === l.id ? <Check className="w-3.5 h-3.5 inline text-emerald-600" /> : <Copy className="w-3.5 h-3.5 inline" />}
                                </button>
                                <button type="button" onClick={() => shareUrl(fullUrl, l.title || l.slug)} title="Share" className="text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                                  <Share2 className="w-3.5 h-3.5 inline" />
                                </button>
                                <button type="button" onClick={() => setQrModalUrl(fullUrl)} title="QR Code" className="text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                                  <QrCode className="w-3.5 h-3.5 inline" />
                                </button>
                                <button type="button" onClick={() => setAnalyticsLink(l)} title="Analitik" className="text-blue-700 dark:text-blue-400 hover:text-blue-900 cursor-pointer">
                                  <BarChart3 className="w-3.5 h-3.5 inline" />
                                </button>
                                <button type="button" onClick={() => setEditLink(l)} title="Edit" className="text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                                  <Edit3 className="w-3.5 h-3.5 inline" />
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await updateShortLinkDoc(l, { status: l.status === 'active' ? 'inactive' : 'active' });
                                    await loadAll();
                                  }}
                                  title="Toggle Active"
                                  className="text-amber-700 dark:text-amber-400 hover:text-amber-900 cursor-pointer"
                                >
                                  <Power className="w-3.5 h-3.5 inline" />
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await deleteShortLinkDoc(l);
                                    await loadAll();
                                    onNotify('info', `Short link /${l.slug} dihapus.`);
                                  }}
                                  title="Hapus"
                                  className="text-red-700 dark:text-red-400 hover:text-red-900 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5 inline" />
                                </button>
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
          )}

          {/* TAB 5: MY WEBSITE */}
          {tab === 'my_websites' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">My Website</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Tambahkan dan verifikasi kepemilikan domain Anda sebelum mengaktifkan integrasi Google AdSense atau JS tracking.
                </p>
              </div>

              <form onSubmit={handleAddWebsite} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Website</label>
                    <input
                      type="text"
                      required
                      value={siteName}
                      onChange={(e) => setSiteName(e.target.value)}
                      placeholder="Blog Teknologi"
                      className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">URL Website</label>
                    <input
                      type="text"
                      required
                      value={siteUrl}
                      onChange={(e) => setSiteUrl(e.target.value)}
                      placeholder="https://bloganda.com"
                      className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kategori Niche</label>
                    <select
                      value={siteCategory}
                      onChange={(e) => setSiteCategory(e.target.value)}
                      className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm bg-white"
                    >
                      <option value="Teknologi & SaaS">Teknologi &amp; SaaS</option>
                      <option value="Berita & Media">Berita &amp; Media</option>
                      <option value="Bisnis & Keuangan">Bisnis &amp; Keuangan</option>
                      <option value="Hiburan & Gaya Hidup">Hiburan &amp; Gaya Hidup</option>
                      <option value="Edukasi & Tutorial">Edukasi &amp; Tutorial</option>
                      <option value="E-Commerce">E-Commerce</option>
                      <option value="Gaming">Gaming</option>
                      <option value="Blog Umum">Blog Umum</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Metode Verifikasi</label>
                    <select
                      value={siteMethod}
                      onChange={(e) => setSiteMethod(e.target.value as any)}
                      className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm bg-white"
                    >
                      <option value="meta">Website Verification Meta Tag</option>
                      <option value="dns">DNS TXT Record</option>
                      <option value="html_file">Upload File Verifikasi HTML</option>
                      <option value="js">JavaScript Tracking Code</option>
                      <option value="api">API Integration</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Webhook URL (Opsional)</label>
                  <input
                    type="url"
                    value={siteWebhook}
                    onChange={(e) => setSiteWebhook(e.target.value)}
                    placeholder="https://bloganda.com/api/shortlinku-webhook"
                    className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                  />
                </div>
                  <label className="flex items-start gap-3 text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={sitePolicyAccepted}
                      onChange={(e) => setSitePolicyAccepted(e.target.checked)}
                      required
                      className="mt-0.5"
                    />
                    <span>
                      Saya menyatakan memiliki hak untuk memonetisasi website ini dan menyetujui
                      Kebijakan Monetisasi Shortlinku. Website tidak boleh mengandung konten
                      duplikat atau hasil plagiarisme, pornografi, perjudian, penipuan,
                      phishing, malware, aktivitas ilegal, atau konten menyesatkan.
                      Saya memahami bahwa website dapat diperiksa, ditolak, atau ditangguhkan
                      jika melanggar kebijakan.
                    </span>
                  </label>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  Tambahkan Domain
                </button>
              </form>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {websites.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500 dark:text-slate-400">Belum ada website eksternal yang ditambahkan.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {websites.map((w) => (
                      <div key={w.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white flex-wrap">
                            <span>{w.name}</span>
                            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">({w.domain})</span>
                            {w.category && (
                              <span className="text-[11px] font-medium text-blue-700 dark:text-blue-400">· {w.category}</span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                            Metode: {w.verificationMethod.toUpperCase()} · Token: {w.verificationToken}
                          </p>
                          <p className="text-xs font-semibold">
                            Status:{' '}
                            <span
                              className={
                                w.verificationStatus === 'verified'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : w.verificationStatus === 'rejected' || w.verificationStatus === 'suspended'
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }
                            >
                              {w.verificationStatus === 'verified'
                                ? 'APPROVED (VERIFIED)'
                                : w.verificationStatus === 'suspended'
                                ? 'SUSPENDED'
                                : w.verificationStatus === 'rejected'
                                ? 'REJECTED'
                                : 'PENDING'}
                            </span>
                            {w.verificationStatus !== 'verified' && (
                              <span className="ml-2 font-normal text-[11px] text-slate-500 dark:text-slate-400">
                                (Hanya domain Approved yang menayangkan iklan eksternal)
                              </span>
                            )}
                          </p>
                          {(w.verificationStatus === 'rejected' || w.verificationStatus === 'suspended') && w.rejectionReason && (
                            <p className="text-xs text-red-700 dark:text-red-400">
                              Catatan Admin: {w.rejectionReason}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {w.verificationMethod === 'html_file' && (
                            <button
                              type="button"
                              onClick={() => {
                                const content = `shortlinku-site-verification: ${w.verificationToken}\n`;
                                const blob = new Blob([content], { type: 'text/html' });
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement('a');
                                a.href = url;
                                a.download = `shortlinku-verify-${w.verificationToken}.html`;
                                a.click();
                                URL.revokeObjectURL(url);
                                onNotify('info', `File shortlinku-verify-${w.verificationToken}.html diunduh. Unggah ke root domain ${w.domain}.`);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-lg cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Unduh HTML</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={verifyingSiteId === w.id}
                            onClick={() => handleVerifyWebsite(w)}
                            className="px-3 py-1.5 bg-slate-900 dark:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            {verifyingSiteId === w.id ? 'Memeriksa...' : 'Cek Verifikasi Live'}
                          </button>
                          {w.verificationStatus === 'rejected' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await updateWebsiteDoc(w.id, { verificationStatus: 'pending', rejectionReason: '' });
                                await loadAll();
                                onNotify('success', `Website ${w.domain} diajukan kembali untuk review Admin.`);
                              }}
                              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                            >
                              Ajukan Review Ulang
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setEditSite({ ...w })}
                            className="p-1.5 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg cursor-pointer"
                            title="Edit Website"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedGuideSiteId(w.id);
                              setTab('website_integration');
                            }}
                            className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            Panduan Kode
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteWebsiteDoc(w.id);
                              await loadAll();
                            }}
                            className="p-1.5 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 6: WEBSITE INTEGRATION GUIDE */}
          {tab === 'website_integration' && (
            <PublisherWebsiteIntegrationTab
              websites={websites}
              adUnits={adUnits}
              publisherUid={profile.uid}
              selectedSiteId={selectedGuideSiteId}
              onSelectSiteId={setSelectedGuideSiteId}
              verifyingSiteId={verifyingSiteId}
              onVerifyWebsite={handleVerifyWebsite}
              onGoToWebsites={() => setTab('my_websites')}
              onGoToAdUnits={() => setTab('ad_units')}
              onGoToHelpCenter={() => setTab('help_center')}
              onNotify={onNotify}
            />
          )}

          {/* TAB: AD UNITS (ADSENSE-STYLE PUBLISHER MONETIZATION) */}
          {tab === 'ad_units' && (
            <PublisherAdUnitsTab
              websites={websites}
              onGoToWebsites={() => setTab('my_websites')}
              onNotify={onNotify}
            />
          )}

          {/* TAB: REPORTS (12 DIMENSIONS + CSV/EXCEL/PDF) */}
          {tab === 'reports' && (
            <PublisherReportsTab
              profile={profile}
              clicks={clicks}
              shortLinks={shortLinks}
              directLinks={directLinks}
              websites={websites}
              adUnits={adUnits}
            />
          )}

          {/* TAB: FRAUD & APPEALS */}
          {tab === 'fraud_appeals' && (
            <PublisherFraudAppealsTab
              websites={websites}
              onNotify={onNotify}
              onBalanceRefresh={handleStableBalanceRefresh}
              syncNonce={appealSyncNonce}
            />
          )}

          {/* TAB: TRAFFIC QUALITY & ESCROW */}
          {tab === 'traffic_quality' && (
            <PublisherTrafficQualityTab
              onNotify={onNotify}
              onOpenWithdrawals={handleOpenWithdrawalsTab}
              onOpenAppeals={handleOpenAppealsTab}
              onBalanceRefresh={handleStableBalanceRefresh}
              syncNonce={appealSyncNonce}
            />
          )}

          {/* TAB: PREMIUM MEMBERSHIP */}
          {tab === 'premium' && (
            <PublisherPremiumTab
              roleContext="publisher"
              profile={profile}
              onRefresh={handlePremiumRefresh}
              onNotify={onNotify}
            />
          )}

          {/* TAB 7: BYO AD SLOTS / LEGACY COMPATIBILITY */}
          {tab === 'adsense' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">BYO External Ad Slots (Publisher)</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Kelola konfigurasi slot iklan eksternal tambahan atau ads.txt pada website terverifikasi milik Anda. Untuk unit iklan otomatis Shortlinku Ad Exchange, gunakan menu <strong>Ad Units</strong>.
                </p>
              </div>

              <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-xl p-4 text-xs text-blue-900 dark:text-blue-200 space-y-1">
                <p className="font-bold">Kebijakan Penempatan Iklan Publisher:</p>
                <p>
                  Dilarang memaksa pengunjung mengklik iklan, membuat traffic buatan, atau menempatkan iklan secara menyesatkan. Konfigurasi slot hanya aktif pada domain yang terverifikasi.
                </p>
              </div>

              {verifiedWebsites.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-sm text-slate-600 dark:text-slate-300 space-y-3">
                  <p>
                    Anda belum memiliki domain dengan status <strong>VERIFIED</strong>. Tambahkan domain di menu <strong>Create Websites → My Website</strong> dan lakukan verifikasi terlebih dahulu (atau minta Admin menyetujui domain Anda).
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab('my_websites')}
                    className="px-4 py-2 bg-slate-900 dark:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    Kelola My Website
                  </button>
                </div>
              ) : (
                <form onSubmit={handleCreateAdSense} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Website Terverifikasi *</label>
                      <select
                        value={asWebsiteId || verifiedWebsites[0]?.id || ''}
                        onChange={(e) => setAsWebsiteId(e.target.value)}
                        className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm bg-white"
                      >
                        {verifiedWebsites.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name} ({w.url})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Ad Unit Name *</label>
                      <input
                        type="text"
                        required
                        value={asUnitName}
                        onChange={(e) => setAsUnitName(e.target.value)}
                        placeholder="Header Responsive Unit"
                        className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Google AdSense Publisher ID *</label>
                      <input
                        type="text"
                        required
                        value={asPublisherId}
                        onChange={(e) => setAsPublisherId(e.target.value)}
                        placeholder="pub-1234567890123456"
                        className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">AdSense Client ID</label>
                      <input
                        type="text"
                        value={asClientId}
                        onChange={(e) => setAsClientId(e.target.value)}
                        placeholder="ca-pub-1234567890123456"
                        className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Ad Slot ID</label>
                      <input
                        type="text"
                        value={asSlotId}
                        onChange={(e) => setAsSlotId(e.target.value)}
                        placeholder="9876543210"
                        className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Ad Placement</label>
                      <select
                        value={asPlacement}
                        onChange={(e) => setAsPlacement(e.target.value as any)}
                        className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm bg-white"
                      >
                        <option value="header">Header Ads</option>
                        <option value="footer">Footer Ads</option>
                        <option value="sidebar">Sidebar Ads</option>
                        <option value="in_content">In-Content Ads</option>
                        <option value="responsive">Responsive Ads</option>
                        <option value="display">Display Ads</option>
                        <option value="auto">Auto Ads</option>
                      </select>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 pt-4 cursor-pointer">
                      <input type="checkbox" checked={asAutoAds} onChange={(e) => setAsAutoAds(e.target.checked)} />
                      <span>Aktifkan Google Auto Ads Script</span>
                    </label>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kode Iklan Resmi Google AdSense</label>
                    <textarea
                      rows={4}
                      value={asAdCode}
                      onChange={(e) => setAsAdCode(e.target.value)}
                      placeholder='<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-..." crossorigin="anonymous"></script>'
                      className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs font-mono"
                    />
                  </div>


                  <button
                    type="submit"
                    className="px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                  >
                    Simpan Konfigurasi AdSense
                  </button>
                </form>
              )}

              {adsenseList.length > 0 && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm text-slate-900 dark:text-white">
                    Unit Iklan AdSense Terpasang
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {adsenseList.map((a) => (
                      <div key={a.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="space-y-1">
                          <p className="text-sm font-bold text-slate-900 dark:text-white">
                            {a.adUnitName} · <span className="text-xs font-mono text-slate-500 dark:text-slate-400">{a.adPlacement}</span>
                          </p>
                          <p className="text-xs font-mono text-slate-600 dark:text-slate-300">
                            {a.websiteUrl} · {a.publisherId} · Slot: {a.adSlotId || '-'}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            ads.txt: {a.adsTxtContent}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await toggleAdSenseStatus(a);
                              await loadAll();
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                              a.status === 'active'
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {a.status === 'active' ? 'ACTIVE' : 'INACTIVE'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteAdSenseDoc(a.id);
                              await loadAll();
                            }}
                            className="p-1.5 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'identity_verification' && (
            <IdentityVerificationTab
              profile={profile}
              onRefresh={async (opts) => {
                await refreshAccount(opts);
                await loadAll();
              }}
              onNotify={onNotify}
            />
          )}

          {/* TABS 8 - 16 DELEGATED TO SUBCOMPONENT */}
          {(['analytics', 'earnings', 'payment_history', 'withdrawals', 'referrals', 'api', 'notifications', 'settings', 'support'] as string[]).includes(tab) && (
            <PublisherAnalyticsAndMonetization
              tab={tab}
              profile={profile}
              privateInfo={privateInfo}
              platformSettings={platformSettings}
              cpmRates={cpmRates}
              clicks={clicks}
              withdrawals={withdrawals}
              apiKeys={apiKeys}
              notifications={publisherVisibleNotifications}
              tickets={tickets}
              websites={websites}
              adUnits={adUnits}
              shortLinks={shortLinks}
              directLinks={directLinks}
              monetizationSummary={monetizationSummary}
              revenueValidations={revenueValidations}
              onOpenTab={setTab}
              onRefresh={async (opts) => {
                await refreshAccount(opts);
                await loadAll();
              }}
              onTicketUpdated={(updated) => {
                setTickets((prev) => prev.map((tk) => (tk.id === updated.id ? { ...tk, ...updated } : tk)));
              }}
              onOpenIdentityVerification={() => setTab('identity_verification')}
              onMarkNotificationRead={handleMarkPublisherNotifRead}
              onMarkAllNotificationsRead={handleMarkAllPublisherNotifsRead}
              onSelectNotification={handleSelectPublisherNotification}
              onNotify={onNotify}
              onLogoutAll={async () => {
                if (firebaseUser) {
                  try {
                    const idToken = await firebaseUser.getIdToken();
                    await fetch('/api/user/sessions/revoke', {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${idToken}`,
                      },
                      body: JSON.stringify({ revokeAll: true }),
                    });
                  } catch {
                    // Non-fatal
                  }
                }
                await logout();
                onNavigate('login');
              }}
            />
          )}

          {tab === 'help_center' && (
            <HelpCenterPortal embedded defaultAudienceFilter="Semua" onNotify={onNotify} />
          )}
            </>
          )}
        </main>
      </div>

      {/* Advertiser Access Activation Modal (Role-guarded switch for Publisher-only accounts) */}
      {advertiserActivationModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setAdvertiserActivationModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="adv-activation-title"
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center shrink-0">
                  <Megaphone className="w-5 h-5 text-[#2563EB] dark:text-blue-400" />
                </div>
                <div>
                  <h3 id="adv-activation-title" className="text-base font-bold text-slate-900 dark:text-white">
                    Aktifkan Akun Advertiser
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Beralih antara Dashboard Publisher &amp; Advertiser dengan satu akun
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdvertiserActivationModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Tutup dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-4 space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              <p>
                Akun Anda (<strong>@{profile.username}</strong>) saat ini terdaftar hanya sebagai <strong>Publisher</strong> dan belum memiliki akses ke <strong>Dashboard Advertiser</strong>.
              </p>
              <p>
                Dengan mengaktifkan fitur Advertiser, Anda dapat membuat kampanye iklan CPM/CPC, mengatur targeting geografis, dan mengelola saldo iklan menggunakan akun yang sama tanpa perlu keluar atau membuat akun baru.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdvertiserActivationModalOpen(false)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={activatingAdvertiser}
                onClick={() => void handleActivateAdvertiserRole()}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#2563EB] hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{activatingAdvertiser ? 'Mengaktifkan...' : 'Aktifkan Akses Advertiser'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QR Code Modal */}
      {qrModalUrl && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-sm w-full p-6 text-center space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">QR Code Tautan</h3>
            <div className="flex justify-center py-2 bg-white rounded-lg p-3 inline-block mx-auto">
              <QRCodeSVG value={qrModalUrl} size={180} />
            </div>
            <p className="text-xs font-mono text-slate-600 dark:text-slate-300 break-all">{qrModalUrl}</p>
            <div className="flex justify-center gap-2">
              <button
                type="button"
                onClick={() => copyText(qrModalUrl, 'qrmodal')}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                Salin URL
              </button>
              <button
                type="button"
                onClick={() => setQrModalUrl(null)}
                className="px-4 py-2 bg-slate-900 dark:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Link Modal */}
      {editLink && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await updateShortLinkDoc(editLink, {
                originalUrl: editLink.originalUrl,
                title: editLink.title,
                redirectMode: editLink.redirectMode,
              });
              setEditLink(null);
              await loadAll();
              onNotify('success', 'Tautan berhasil diperbarui.');
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Edit Short Link /{editLink.slug}</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Original URL</label>
              <input
                type="url"
                required
                value={editLink.originalUrl || ''}
                onChange={(e) => setEditLink({ ...editLink, originalUrl: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Judul</label>
              <input
                type="text"
                value={editLink.title || ''}
                onChange={(e) => setEditLink({ ...editLink, title: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Mode Redirect</label>
              <select
                value={editLink.redirectMode || 'monetized'}
                onChange={(e) => setEditLink({ ...editLink, redirectMode: e.target.value as any })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm bg-white"
              >
                <option value="monetized">Monetized</option>
                <option value="direct">Direct</option>
                <option value="smart">Smart Geo/Device</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditLink(null)} className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                Batal
              </button>
              <button type="submit" className="px-4 py-2 bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer">
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Per-Link Analytics Modal */}
      {analyticsLink && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Analitik Link /{analyticsLink.slug}</h3>
              <button type="button" onClick={() => setAnalyticsLink(null)} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {(() => {
              const lc = clicks.filter((c) => c.linkId === analyticsLink.id);
              return (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-lg">
                      <p className="text-slate-500 dark:text-slate-400">Total Klik</p>
                      <p className="text-lg font-bold font-mono">{lc.length}</p>
                    </div>
                    <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-lg">
                      <p className="text-slate-500 dark:text-slate-400">Valid</p>
                      <p className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400">{lc.filter((c) => c.isValid).length}</p>
                    </div>
                    <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-lg">
                      <p className="text-slate-500 dark:text-slate-400">Pendapatan</p>
                      <p className="text-lg font-bold font-mono">{formatUsdClean(analyticsLink.earnings)}</p>
                    </div>
                  </div>
                  <div className="max-h-56 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                    {lc.length === 0 ? (
                      <p className="p-4 text-slate-500 dark:text-slate-400">Belum ada klik tercatat untuk tautan ini.</p>
                    ) : (
                      lc.slice(0, 20).map((c) => (
                        <div key={c.id} className="p-2.5 flex items-center justify-between">
                          <span>{c.country} · {c.device} · {c.browser}</span>
                          <span className={c.isValid ? 'text-emerald-700 dark:text-emerald-400 font-mono' : 'text-red-700 dark:text-red-400 font-mono'}>
                            {c.isValid ? `+${formatUsdClean(c.earnedAmount)}` : c.fraudReason || 'Invalid'}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
      {/* Edit Website Modal */}
      {editSite && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const rawUrl = (editSite.url || '').trim();
                const normalized = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
                let parsed: URL;
                try {
                  parsed = new URL(normalized);
                } catch {
                  onNotify('error', 'URL website tidak valid. Contoh: https://bloganda.com');
                  return;
                }
                const cleanUrl = parsed.origin;
                const cleanDomain = parsed.hostname.toLowerCase();
                await updateWebsiteDoc(editSite.id, {
                  name: (editSite.name || cleanDomain).trim(),
                  url: cleanUrl,
                  domain: cleanDomain,
                  category: editSite.category || 'Teknologi & SaaS',
                  webhookUrl: (editSite.webhookUrl || '').trim(),
                });
                setEditSite(null);
                await loadAll();
                onNotify('success', `Website ${cleanDomain} berhasil diperbarui.`);
              } catch (err: any) {
                onNotify('error', err?.message || 'Gagal memperbarui website.');
              }
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Edit Website ({editSite.domain})
              </h3>
              <button
                type="button"
                onClick={() => setEditSite(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nama Website *
              </label>
              <input
                type="text"
                required
                value={editSite.name || ''}
                onChange={(e) => setEditSite({ ...editSite, name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                URL Website *
              </label>
              <input
                type="text"
                required
                value={editSite.url || ''}
                onChange={(e) => setEditSite({ ...editSite, url: e.target.value })}
                placeholder="https://example.com"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Kategori Website
              </label>
              <select
                value={editSite.category || 'Teknologi & SaaS'}
                onChange={(e) => setEditSite({ ...editSite, category: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm bg-white"
              >
                {[
                  'Teknologi & SaaS',
                  'Berita & Media',
                  'Keuangan & Bisnis',
                  'Edukasi & Tutorial',
                  'Gaya Hidup & Belanja',
                  'Olahraga & Hiburan',
                  'Lainnya',
                ].map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Webhook URL Event (Opsional)
              </label>
              <input
                type="url"
                value={editSite.webhookUrl || ''}
                onChange={(e) => setEditSite({ ...editSite, webhookUrl: e.target.value })}
                placeholder="https://domainanda.com/webhook"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditSite(null)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold cursor-pointer"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        </div>
      )}
      <MobileBottomNav
        activeKey={
          tab === 'my_links' || tab === 'direct_links'
            ? 'links'
            : tab === 'create_link'
            ? 'create'
            : tab === 'earnings' || tab === 'withdrawals' || tab === 'payment_history'
            ? 'earnings'
            : tab === 'settings' || tab === 'identity_verification'
            ? 'account'
            : 'home'
        }
        onSelect={(k) => {
          if (k === 'home') setTab('dashboard');
          else if (k === 'links') setTab('my_links');
          else if (k === 'create') setTab('create_link');
          else if (k === 'earnings') setTab('earnings');
          else if (k === 'account') setTab('settings');
        }}
      />
      <QuickHelpWidget
        role="publisher"
        activeTab={tab}
        onOpenFullHelp={() => setTab('help_center')}
      />
    </div>
  );
}
