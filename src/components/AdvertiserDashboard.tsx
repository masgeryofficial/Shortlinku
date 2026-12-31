import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Megaphone,
  Plus,
  Trash2,
  Printer,
  BarChart3,
  Wallet,
  ShieldCheck,
  LogOut,
  Image as ImageIcon,
  Copy,
  CheckCircle2,
  CheckCheck,
  Clock,
  ExternalLink,
  CreditCard,
  QrCode,
  Building2,
  Globe,
  Sun,
  Moon,
  Menu,
  X,
  Settings,
  LayoutDashboard,
  AlertTriangle,
  Download,
  History,
  Bell,
  Eye,
  SlidersHorizontal,
  CopyPlus,
  Pencil,
  Search,
  Upload,
  Crosshair,
  Activity,
  FileBarChart2,
  Crown,
  LifeBuoy,
  ArrowLeftRight,
  Monitor,
  Smartphone,
  Tablet,
  Webhook,
  HelpCircle,
  MousePointerClick,
  Target,
  ChartNoAxesCombined,
  ArrowUpDown,
  ChevronDown,
  ArrowUpRight,
  Play,
  Pause,
  Headphones,
  Paperclip,
  FileText,
  RefreshCw,
  Film,
  XCircle,
  Users,
  UserRound,
  ArrowLeft,
  ChevronRight,
  FolderOpen,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { auth } from '../lib/firebase';
import { useRealtimeSocket } from '../lib/useRealtimeSocket';
import {
  bulkOptimizeCampaignCpc,
  confirmAdvertiserTopupPaymentDoc,
  createAdCampaignDoc,
  createAdvertiserTopupDoc,
  createSupportTicketDoc,
  deleteAdCampaignDoc,
  fetchUserCampaigns,
  fetchUserNotifications,
  fetchUserTickets,
  fetchUserTopups,
  markAllNotificationsRead,
  markNotificationsRead,
  reportUserViolation,
  stripUndefined,
  updateAdCampaignDoc,
  updateSupportTicketStatus,
  updateUserProfileDoc,
  uploadSupportAttachment,
  upsertClientNotification,
  writeAuditLog,
} from '../lib/dbService';
import {
  DEFAULT_BANK_TRANSFER_ACCOUNTS,
  formatBankTransferChannel,
  formatBankTransferPaymentCode,
  formatIdr,
  formatUsdClean,
  isSafeHttpUrl,
  parseBankTransferPaymentCode,
  TOPUP_METHODS,
  TOPUP_PRESETS_IDR,
} from '../lib/defaults';
import {
  AdCampaign,
  AdType,
  AdvertiserActivityType,
  AdvertiserLowBalanceAlertConfig,
  AdvertiserTopup,
  BankTransferAccount,
  BannerSize,
  BiddingStrategy,
  CampaignObjective,
  GeoTargetingMode,
  NotificationItem,
  PricingModel,
  PublicPaymentMethodsStatus,
  SmtpStatusSummary,
  SupportAttachment,
  SupportTicket,
  TopupMethod,
  WalletTransaction,
} from '../types';
import { BrandMark } from './BrandMark';
import { LanguageMenu } from './LanguageMenu';
import { CurrencyMenu } from './CurrencyMenu';
import { VerificationBadge } from './VerificationBadge';
import { AdvertiserAccountSettingsTab } from './advertiser/AdvertiserAccountSettingsTab';
import {
  NotificationPopover,
  formatRelativeNotificationTime,
  getNotificationVisualMeta,
} from './NotificationPopover';
import { formatUserDateTime } from '../lib/dateFormat';
import { LowBalanceAlertCard } from './advertiser/LowBalanceAlertCard';
import { AdvertiserPerformanceCharts } from './advertiser/AdvertiserPerformanceCharts';
import { QuickTopUpWidget } from './advertiser/QuickTopUpWidget';
import { AdvertiserActivityLogTab } from './advertiser/AdvertiserActivityLogTab';
import { WeeklyImpressionsHeatmap } from './advertiser/WeeklyImpressionsHeatmap';
import {
  CampaignDailyBudgetWarning,
  estimateDailyBudgetUsage,
} from './advertiser/CampaignDailyBudgetWarning';
import { CampaignPreviewModal } from './advertiser/CampaignPreviewModal';
import { GeoTargetingSelector } from './advertiser/GeoTargetingSelector';
import { AdConversionTrackingTab } from './advertiser/AdConversionTrackingTab';
import { BulkCsvCampaignModal } from './advertiser/BulkCsvCampaignModal';
import { AdvertiserReportsTab } from './advertiser/AdvertiserReportsTab';
import { AdvertiserTrafficQualityTab } from './advertiser/AdvertiserTrafficQualityTab';
import { PublisherPremiumTab } from './publisher/PublisherPremiumTab';
import { SupportLiveChatPanel } from './SupportLiveChatPanel';
import { LiveChatWorkspace } from './LiveChatWorkspace';
import { BottomNavigation } from './advertiser/BottomNavigation';
import { AdvertiserDashboardSkeleton } from './DashboardSkeleton';
import { CampaignAnalyticsD3 } from './advertiser/CampaignAnalyticsD3';
import { AdvertiserWebhooksTab } from './advertiser/AdvertiserWebhooksTab';
import { QuickHelpWidget } from './QuickHelpWidget';
import { SEEDED_HELP_ARTICLES } from '../lib/helpCenterSeeds';
import { downloadCsvFile, downloadExcelFile, exportPrintablePdfReport } from '../lib/exportUtils';
import {
  AdSdkDiagnosticResult,
  SdkDiagnosticLogLine,
  downloadSdkErrorLogsJson,
  runAdSdkDiagnostics,
} from '../lib/debug_ad_sdk';
import {
  ADVERTISER_TAB_SUBPATHS,
  AdvertiserTab,
  getAdvertiserTabFullPath,
  parseAdvertiserRoute,
  resolveAdvertiserTabFromSubPath,
} from '../lib/advertiserRoutes';
import { AdvertiserCenterOverview } from './advertiser/AdvertiserCenterOverview';
import { AdvertiserCenterMediaLibrary } from './advertiser/AdvertiserCenterMediaLibrary';
import { AdvertiserCenterAudience } from './advertiser/AdvertiserCenterAudience';
import { AdvertiserCenterCampaignDetail } from './advertiser/AdvertiserCenterCampaignDetail';

function formatAdvertiserAdTypeLabel(adType?: string): string {
  switch (String(adType || '').toLowerCase()) {
    case 'native':
      return 'Native Ads';
    case 'interstitial':
      return 'Interstitial Ads';
    case 'popup':
      return 'Pop-up Ads';
    case 'video':
      return 'Video Ads';
    case 'banner':
      return 'Display / Banner Ads';
    case 'display':
      return 'Display Ads';
    case 'responsive':
      return 'Responsive Ads';
    case 'in_article':
      return 'In-Article Ads';
    case 'in_feed':
      return 'In-Feed Ads';
    case 'image':
      return 'Image Ads';
    case 'text':
      return 'Text Ads';
    case 'sponsored_link':
      return 'Sponsored Link';
    default:
      return String(adType || 'banner');
  }
}

const ADV_MENU_ITEMS: {
  id: AdvertiserTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'campaigns', label: 'Campaign Saya', icon: Megaphone },
  { id: 'create', label: 'Buat Campaign', icon: Plus },
  { id: 'analytics', label: 'Statistik & Analytics', icon: ChartNoAxesCombined },
  { id: 'wallet', label: 'Saldo & Wallet', icon: Wallet },
  { id: 'topup', label: 'Top-Up Saldo', icon: CreditCard },
  { id: 'transactions', label: 'Riwayat Transaksi', icon: History },
  { id: 'media', label: 'Media Library', icon: FolderOpen },
  { id: 'audience', label: 'Target Audiens', icon: Users },
  { id: 'profile', label: 'Profil', icon: UserRound },
  { id: 'settings', label: 'Pengaturan', icon: Settings },
  { id: 'notifications', label: 'Notifikasi', icon: Bell },
  { id: 'help', label: 'Bantuan', icon: LifeBuoy },
];

interface AdvertiserDashboardProps {
  subPath?: string;
  onSubPathChange?: (subPath: string) => void;
  onNavigate: (view: 'landing' | 'dashboard' | 'admin') => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function AdvertiserDashboard({ subPath, onSubPathChange, onNavigate, onNotify }: AdvertiserDashboardProps) {
  const { firebaseUser, profile, privateInfo, platformSettings, isAdmin, logout, refreshAccount } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { formatMoney } = useCurrency();
  const [campaigns, setCampaigns] = useState<AdCampaign[]>([]);
  const [deliveryBreakdown, setDeliveryBreakdown] = useState<
    Array<{
      websiteDomain: string;
      sourceType: string;
      validImpressions: number;
      invalidImpressions: number;
      validClicks: number;
      invalidClicks: number;
      spentUsd: number;
      lastServedAt?: string;
    }>
  >([]);
  const [topups, setTopups] = useState<AdvertiserTopup[]>([]);
  const [ledger, setLedger] = useState<WalletTransaction[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [readNotifIds, setReadNotifIds] = useState<Record<string, boolean>>({});
  const readNotifMapRef = useRef<Record<string, boolean>>({});
  const optimisticReadIdsRef = useRef<Record<string, string>>({});
  const notificationsLoadedRef = useRef<boolean>(false);
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread' | 'campaign' | 'payment' | 'warning'>('all');
  const [lowBalanceNotifRead, setLowBalanceNotifRead] = useState<boolean>(false);
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [dashboardAlertEnabled, setDashboardAlertEnabled] = useState<boolean>(true);
  const [reportFocusCampaignId, setReportFocusCampaignId] = useState<string>('all');
  const [sortField, setSortField] = useState<
    | 'name'
    | 'impressions'
    | 'validClicks'
    | 'ctr'
    | 'cpm'
    | 'conversions'
    | 'spentBudget'
    | 'remainingBudget'
    | 'status'
  >('impressions');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const parsedRoute = useMemo(() => parseAdvertiserRoute(subPath), [subPath]);
  const [tab, setTabState] = useState<AdvertiserTab>(() => resolveAdvertiserTabFromSubPath(subPath));
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const autoEditedCampaignIdRef = useRef<string | null>(null);

  useEffect(() => {
    setTabState(parsedRoute.activeNav);
  }, [parsedRoute.activeNav]);

  const goSubPath = useCallback(
    (nextSub: string) => {
      const parsed = parseAdvertiserRoute(nextSub);
      setTabState(parsed.activeNav);
      onSubPathChange?.(nextSub);
    },
    [onSubPathChange]
  );

  const setTab = useCallback(
    (nextTab: AdvertiserTab) => {
      setTabState(nextTab);
      const nextSub = ADVERTISER_TAB_SUBPATHS[nextTab] || '';
      onSubPathChange?.(nextSub);
    },
    [onSubPathChange]
  );
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [invoiceCampaign, setInvoiceCampaign] = useState<AdCampaign | null>(null);
  const [lowBalanceAlertConfig, setLowBalanceAlertConfig] =
    useState<AdvertiserLowBalanceAlertConfig | null>(null);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [smtpStatus, setSmtpStatus] = useState<SmtpStatusSummary | null>(null);
  const [gatewayStatus, setGatewayStatus] = useState<PublicPaymentMethodsStatus | null>(null);
  const [downloadingSdkErrors, setDownloadingSdkErrors] = useState(false);
  const [diagModalOpen, setDiagModalOpen] = useState(false);
  const [diagTargetUrl, setDiagTargetUrl] = useState('');
  const [diagUnitId, setDiagUnitId] = useState('');
  const [diagBusy, setDiagBusy] = useState(false);
  const [diagResult, setDiagResult] = useState<AdSdkDiagnosticResult | null>(null);
  const [diagLogs, setDiagLogs] = useState<SdkDiagnosticLogLine[]>([]);
  const diagMountRef = useRef<HTMLDivElement | null>(null);
  const [loadingAlertConfig, setLoadingAlertConfig] = useState(true);
  const lastEvaluatedBalanceRef = useRef<number | null>(null);
  const notified80CampaignIdsRef = useRef<Set<string>>(new Set());
  const notifiedHealthCampaignIdsRef = useRef<Set<string>>(new Set());
  const [acknowledgedAlertIds, setAcknowledgedAlertIds] = useState<Record<string, boolean>>({});
  const [dismissedHealthIds, setDismissedHealthIds] = useState<Record<string, boolean>>({});
  const [browserPushPermission, setBrowserPushPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const [previewCampaign, setPreviewCampaign] = useState<AdCampaign | null>(null);
  const [togglingCampaignId, setTogglingCampaignId] = useState<string | null>(null);
  const [updatingBiddingId, setUpdatingBiddingId] = useState<string | null>(null);
  const [bulkCsvOpen, setBulkCsvOpen] = useState(false);

  // Global search & filter state
  const [topbarSearch, setTopbarSearch] = useState('');
  const [topbarSearchOpen, setTopbarSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AdCampaign['status']>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  useEffect(() => {
    notificationsLoadedRef.current = false;
    readNotifMapRef.current = {};
    optimisticReadIdsRef.current = {};
    notified80CampaignIdsRef.current = new Set();
    notifiedHealthCampaignIdsRef.current = new Set();
    lastEvaluatedBalanceRef.current = null;
    setReadNotifIds({});
    setLowBalanceNotifRead(false);
  }, [firebaseUser?.uid]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/public/payment-methods-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: PublicPaymentMethodsStatus | null) => {
        if (!cancelled && data) {
          setGatewayStatus(data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tab]);

  // Self-service Top-Up & Refund state
  const [topupAmountIdr, setTopupAmountIdr] = useState<number>(100000);
  const [topupCustomInput, setTopupCustomInput] = useState<string>('100000');
  const [topupMethod, setTopupMethod] = useState<TopupMethod>('midtrans');
  const [topupChannel, setTopupChannel] = useState<string>(TOPUP_METHODS[0].channels[0]);
  const [topupCreating, setTopupCreating] = useState(false);
  const [activeTopupModal, setActiveTopupModal] = useState<AdvertiserTopup | null>(null);
  const [confirmRefCode, setConfirmRefCode] = useState('');
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundMethod, setRefundMethod] = useState('Bank Transfer');
  const [refundAccount, setRefundAccount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundBusy, setRefundBusy] = useState(false);

  // Support Center separated state (Support Tickets vs Live Chat)
  const [advSupportChannel, setAdvSupportChannel] = useState<'tickets' | 'live_chat'>('tickets');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketCategory, setTicketCategory] = useState('Kampanye & Iklan');
  const [ticketPriority, setTicketPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [ticketMessage, setTicketMessage] = useState('');
  const [ticketAttachments, setTicketAttachments] = useState<SupportAttachment[]>([]);
  const [uploadingTicketAtt, setUploadingTicketAtt] = useState(false);
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [advTicketStatusBusyId, setAdvTicketStatusBusyId] = useState<string | null>(null);

  // Create / Clone / Edit campaign form + live preview
  const [editingCampaignId, setEditingCampaignId] = useState<string | null>(null);
  const [optimizingCpcCampaignId, setOptimizingCpcCampaignId] = useState<string | null>(null);
  const [selectedHealthCampaignIds, setSelectedHealthCampaignIds] = useState<Record<string, boolean>>({});
  const [bulkHealthBids, setBulkHealthBids] = useState<Record<string, string>>({});
  const [bulkPercentDelta, setBulkPercentDelta] = useState<string>('10');
  const [bulkOptimizingBusy, setBulkOptimizingBusy] = useState(false);
  const [bulkHealthRowResults, setBulkHealthRowResults] = useState<
    Record<string, { ok: boolean; message: string }>
  >({});
  const bidOptimizationSectionRef = useRef<HTMLDivElement | null>(null);
  const [cloningFromName, setCloningFromName] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [campaignObjective, setCampaignObjective] = useState<CampaignObjective>('traffic');
  const [adType, setAdType] = useState<AdType>('banner');
  const [bannerSize, setBannerSize] = useState<BannerSize>('300x250');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [callToAction, setCallToAction] = useState('Kunjungi Sekarang');
  const [destinationUrl, setDestinationUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoOrientation, setVideoOrientation] = useState<'auto' | 'portrait' | 'landscape'>('auto');
  const [videoWidth, setVideoWidth] = useState<number>(0);
  const [videoHeight, setVideoHeight] = useState<number>(0);
  const [videoDurationSec, setVideoDurationSec] = useState<number>(0);
  const [allowCloseButton, setAllowCloseButton] = useState<boolean>(true);
  const [skipAfterSeconds, setSkipAfterSeconds] = useState('5');
  const [closeAfterSeconds, setCloseAfterSeconds] = useState('5');
  const [displayDurationSeconds, setDisplayDurationSeconds] = useState('8');
  const [uploadingCreative, setUploadingCreative] = useState<'image' | 'video' | null>(null);
  const [uploadedVideos, setUploadedVideos] = useState<
    Array<{
      id: string;
      blobUrl: string;
      pathname: string;
      originalFilename: string;
      contentType: string;
      sizeBytes: number;
      campaignId?: string;
      createdAt: string;
    }>
  >([]);
  const [videoUploadState, setVideoUploadState] = useState<{
    status: 'idle' | 'uploading' | 'done' | 'canceled' | 'error';
    progress: number;
    filename: string;
    sizeBytes: number;
    error: string;
    previewUrl: string;
  }>({
    status: 'idle',
    progress: 0,
    filename: '',
    sizeBytes: 0,
    error: '',
    previewUrl: '',
  });
  const videoUploadAbortRef = useRef<AbortController | null>(null);
  const lastVideoFileRef = useRef<File | null>(null);
  const videoObjectUrlRef = useRef<string | null>(null);
  const [pricingModel, setPricingModel] = useState<PricingModel>('cpm');
  const [biddingStrategy, setBiddingStrategy] = useState<BiddingStrategy>('manual_cpc');
  const [bidRate, setBidRate] = useState('2.50');
  const [maxBidCap, setMaxBidCap] = useState('');
  const [bidAdjustmentPct, setBidAdjustmentPct] = useState('0');
  const [dailyBudget, setDailyBudget] = useState('10');
  const [totalBudget, setTotalBudget] = useState('50');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [geoTargetingMode, setGeoTargetingMode] = useState<GeoTargetingMode>('all');
  const [geoTargetCountries, setGeoTargetCountries] = useState<string[]>([]);
  const [targetRegionsText, setTargetRegionsText] = useState('');
  const [targetLanguagesText, setTargetLanguagesText] = useState('');
  const [targetDevices, setTargetDevices] = useState<('desktop' | 'mobile' | 'tablet')[]>(['desktop', 'mobile', 'tablet']);
  const [targetOSText, setTargetOSText] = useState('');
  const [targetBrowsersText, setTargetBrowsersText] = useState('');
  const [targetCategoriesText, setTargetCategoriesText] = useState('');
  const [audienceSegmentsText, setAudienceSegmentsText] = useState('');
  const [adSchedule, setAdSchedule] = useState('24/7');
  const [livePreviewDevice, setLivePreviewDevice] = useState<'desktop' | 'mobile' | 'responsive'>('desktop');
  const [submitting, setSubmitting] = useState(false);

  const loadCampaigns = useCallback(async (opts?: { silent?: boolean }) => {
    if (!firebaseUser) return;
    if (!opts?.silent) setLoading(true);
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => '');
      const [list, topupList, ticketList, notifList, ledgerResp, deliveryResp, uploadedVideosResp] = await Promise.all([
        fetchUserCampaigns(firebaseUser.uid),
        fetchUserTopups(firebaseUser.uid),
        fetchUserTickets(firebaseUser.uid).catch(() => []),
        fetchUserNotifications(firebaseUser.uid, 'advertiser').catch(() => []),
        idToken
          ? fetch('/api/wallet/ledger?roleContext=advertiser', {
              headers: { Authorization: `Bearer ${idToken}` },
            })
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
          : Promise.resolve(null),
        idToken
          ? fetch('/api/advertiser/delivery-insights', {
              headers: { Authorization: `Bearer ${idToken}` },
            })
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
          : Promise.resolve(null),
        idToken
          ? fetch('/api/advertiser/upload-creative', {
              headers: { Authorization: `Bearer ${idToken}` },
              cache: 'no-store',
            })
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
          : Promise.resolve(null),
      ]);
      if (Array.isArray(deliveryResp?.websites)) {
        setDeliveryBreakdown(deliveryResp.websites);
      }
      if (Array.isArray(uploadedVideosResp?.items)) {
        setUploadedVideos(uploadedVideosResp.items);
      }
      setCampaigns((prev) => {
        if (!prev || prev.length === 0) return list;
        const prevMap = new Map(prev.map((c) => [c.id, c]));
        return list.map((c) => {
          const old = prevMap.get(c.id);
          if (!old) return c;
          const serverUpdatedMs = Date.parse(String(c.updatedAt || '')) || 0;
          const localUpdatedMs = Date.parse(String(old.updatedAt || '')) || 0;
          const preferLocal = localUpdatedMs > serverUpdatedMs;
          const serverCpcMs = Date.parse(String(c.cpcLastUpdatedAt || '')) || 0;
          const localCpcMs = Date.parse(String(old.cpcLastUpdatedAt || '')) || 0;
          const authoritativeCpc =
            localCpcMs > serverCpcMs ? old.cpcLastUpdatedAt : c.cpcLastUpdatedAt;
          return {
            ...(preferLocal ? { ...c, ...old } : { ...old, ...c }),
            ...(authoritativeCpc ? { cpcLastUpdatedAt: authoritativeCpc } : {}),
            impressions: Math.max(Number(old.impressions || 0), Number(c.impressions || 0)),
            validClicks: Math.max(Number(old.validClicks || 0), Number(c.validClicks || 0)),
            invalidClicks: Math.max(Number(old.invalidClicks || 0), Number(c.invalidClicks || 0)),
            conversions: Math.max(Number(old.conversions || 0), Number(c.conversions || 0)),
            spentBudget: Math.max(Number(old.spentBudget || 0), Number(c.spentBudget || 0)),
          };
        });
      });
      setTopups(topupList);
      setTickets(ticketList);
      const nextReadMap: Record<string, boolean> = {};
      const syncedNotifs = notifList
        .filter((n) => (n as any)?.status !== 'archived' && !(n as any)?.resolvedAt)
        .map((n) => {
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
      if (Array.isArray(ledgerResp?.items)) {
        setLedger(ledgerResp.items);
      }
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, [firebaseUser]);

  const isSuperAdminAccount = Boolean(
    profile?.role === 'super_admin' ||
      firebaseUser?.email?.trim().toLowerCase() === 'nadiafebriana310@gmail.com'
  );

  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  useEffect(() => {
    if (!firebaseUser) return;
    const syncFresh = () => {
      if (document.visibilityState === 'visible') {
        void refreshAccount({ keepInDashboard: true });
        void loadCampaigns({ silent: true });
      }
    };
    const intervalId = window.setInterval(syncFresh, 12000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncFresh();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', syncFresh);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', syncFresh);
    };
  }, [firebaseUser, loadCampaigns, refreshAccount]);

  useRealtimeSocket('user', (evt) => {
    if (evt.type === 'ad:impression' || evt.type === 'ad:click') {
      const p = evt.data || {};
      if (p.campaignId) {
        setCampaigns((prev) =>
          prev.map((c) =>
            c.id === p.campaignId
              ? {
                  ...c,
                  impressions: Math.max(Number(c.impressions || 0), Number(p.impressions || 0)),
                  validClicks: Math.max(Number(c.validClicks || 0), Number(p.validClicks || 0)),
                  invalidClicks: Math.max(Number(c.invalidClicks || 0), Number(p.invalidClicks || 0)),
                  conversions: Math.max(Number(c.conversions || 0), Number(p.conversions || 0)),
                  spentBudget: Math.max(Number(c.spentBudget || 0), Number(p.spentBudget || 0)),
                  status: p.status || c.status,
                  updatedAt: p.updatedAt || c.updatedAt,
                }
              : c
          )
        );
      }
      void refreshAccount({ keepInDashboard: true });
      void loadCampaigns({ silent: true });
    } else if (evt.type === 'campaign:updated' && evt.data?.campaignId) {
      setCampaigns((prev) =>
        prev.map((c) =>
          c.id === evt.data.campaignId
            ? {
                ...c,
                status: evt.data.status || c.status,
                ...(evt.data.rejectionReason ? { rejectionReason: evt.data.rejectionReason } : {}),
                updatedAt: evt.data.updatedAt || new Date().toISOString(),
              }
            : c
        )
      );
      if (evt.data.status === 'paused') {
        onNotify('info', 'Salah satu kampanye Anda dinonaktifkan sementara oleh Admin untuk ditinjau.');
      }
    } else if (evt.type === 'wallet:updated') {
      void refreshAccount({ keepInDashboard: true });
      void loadCampaigns({ silent: true });
    } else if (evt.type === 'support:ticket_updated' && evt.data?.id) {
      setTickets((prev) => {
        const exists = prev.some((t) => t.id === evt.data.id);
        if (!exists) return [evt.data as SupportTicket, ...prev];
        return prev.map((t) => (t.id === evt.data.id ? { ...t, ...evt.data } : t));
      });
    } else if (evt.type === 'chat:message' && evt.data?.ticketId && evt.data?.senderRole === 'admin' && !evt.data?.isInternalNote) {
      onNotify('info', `Balasan Tiket baru dari Admin: "${String(evt.data.message || '').slice(0, 60)}"`);
    } else if (evt.type === 'live_chat:message' && evt.data?.message?.senderRole === 'admin') {
      onNotify('info', `Pesan Live Chat baru dari Customer Support: "${String(evt.data.message.message || '[Lampiran]').slice(0, 60)}"`);
    } else if (evt.type === 'notification:created' && evt.data?.id) {
      const incoming = evt.data as NotificationItem;
      const roleCtx = incoming.roleContext;
      if (!roleCtx || roleCtx === 'advertiser' || roleCtx === 'both') {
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
    } else if (evt.type === 'notification:read') {
      const eventRole = evt.data?.roleContext;
      if (eventRole && eventRole !== 'advertiser') return;
      const eventReadAt = typeof evt.data?.readAt === 'string' ? evt.data.readAt : new Date().toISOString();
      const ids: string[] = Array.isArray(evt.data?.ids) ? evt.data.ids : [];
      if (evt.data?.all) {
        setNotifications((prev) =>
          prev.map((n) => {
            if (n.roleContext && n.roleContext !== 'advertiser' && n.roleContext !== 'both') return n;
            readNotifMapRef.current[n.id] = true;
            optimisticReadIdsRef.current[n.id] = n.readAt || eventReadAt;
            return { ...n, isRead: true, readAt: n.readAt || eventReadAt };
          })
        );
        setLowBalanceNotifRead(true);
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
    }
  });

  const recordActivityLog = useCallback(
    async (payload: {
      type: AdvertiserActivityType;
      title: string;
      description: string;
      status?: string;
      amountUsd?: number;
      relatedId?: string;
    }) => {
      try {
        const idToken = await auth.currentUser?.getIdToken();
        if (!idToken) return;
        await fetch('/api/advertiser/activity-logs', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(payload),
        });
      } catch {
        // non-blocking activity log recording
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    const loadAlertConfig = async () => {
      if (!firebaseUser) return;
      setLoadingAlertConfig(true);
      try {
        const idToken = await auth.currentUser?.getIdToken();
        if (!idToken) return;
        const resp = await fetch('/api/advertiser/low-balance-alert', {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        const data = await resp.json().catch(() => null);
        if (!cancelled && resp.ok && data?.ok) {
          setLowBalanceAlertConfig(data.config || null);
          if (data.config?.alertReadWhileBelow === true) {
            setLowBalanceNotifRead(true);
          } else if (data.config?.alertReadWhileBelow === false) {
            setLowBalanceNotifRead(false);
          }
          setSmtpConfigured(Boolean(data.smtpConfigured));
          if (data.smtpStatus) setSmtpStatus(data.smtpStatus);
        }
      } catch {
        // ignore network errors
      } finally {
        if (!cancelled) setLoadingAlertConfig(false);
      }
    };
    void loadAlertConfig();
    return () => {
      cancelled = true;
    };
  }, [firebaseUser]);

  useEffect(() => {
    if (!firebaseUser || !profile) return;
    const balance = Number(profile.advertiserBalance || 0);
    if (lastEvaluatedBalanceRef.current === balance) return;
    lastEvaluatedBalanceRef.current = balance;

    let cancelled = false;
    const evaluateBalance = async () => {
      try {
        const idToken = await auth.currentUser?.getIdToken();
        if (!idToken) return;
        const resp = await fetch('/api/advertiser/low-balance-alert/check', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ currentBalanceUsd: balance }),
        });
        const data = await resp.json().catch(() => null);
        if (!cancelled && resp.ok && data?.ok) {
          if (data.config) {
            setLowBalanceAlertConfig(data.config);
            if (data.config.alertReadWhileBelow === true) {
              setLowBalanceNotifRead(true);
            } else if (data.triggered) {
              setLowBalanceNotifRead(false);
            }
          }
          setSmtpConfigured(Boolean(data.smtpConfigured));
          if (data.smtpStatus) setSmtpStatus(data.smtpStatus);
          if (data.triggered && data.log) {
            const notifId = `lba_${String(data.log.id || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '_')}`.slice(0, 120);
            void upsertClientNotification({
              id: notifId,
              userId: profile.uid,
              type: 'warning',
              title: 'Peringatan Saldo Iklan Rendah',
              message: `Advertising Balance Anda (${formatUsdClean(balance)}) berada di bawah ambang batas alert (${formatUsdClean(data.log.thresholdUsd)}). Segera top up saldo iklan Anda.`,
              roleContext: 'advertiser',
              category: 'balance',
              targetTab: 'billing',
              createdAt: data.log.triggeredAt || new Date().toISOString(),
            }).then((item) => {
              if (item) {
                setNotifications((prev) => (prev.some((n) => n.id === item.id) ? prev : [item, ...prev]));
              }
            });

            onNotify(
              'info',
              data.log.status === 'sent'
                ? `Peringatan saldo rendah (${formatUsdClean(balance)}) telah dikirim via SMTP ke ${data.log.recipientEmail}.`
                : `Saldo iklan (${formatUsdClean(balance)}) turun di bawah batas alert (${formatUsdClean(data.log.thresholdUsd)}).`
            );
          }
        }
      } catch {
        // ignore evaluation error
      }
    };
    void evaluateBalance();
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, profile?.advertiserBalance, onNotify]);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [profile?.avatarUrl]);

  // Automated 80% Campaign Total Budget Alert Sync + Push Notification Dispatch
  useEffect(() => {
    if (!firebaseUser || !profile || loading || !notificationsLoadedRef.current) return;
    let cancelled = false;

    const evaluate80BudgetAlerts = async () => {
      const triggered80 = campaigns.filter((c) => {
        const total = Number(c.totalBudget || 0);
        const spent = Number(c.spentBudget || 0);
        return c.status === 'active' && total > 0 && spent / total >= 0.8;
      });

      const ackedOnServer = new Set<string>();
      try {
        const idToken = await auth.currentUser?.getIdToken();
        if (idToken) {
          const resp = await fetch('/api/advertiser/budget-alerts', {
            headers: { Authorization: `Bearer ${idToken}` },
          });
          const data = await resp.json().catch(() => null);
          if (!cancelled && resp.ok && data?.ok && Array.isArray(data.items)) {
            const serverAckMap: Record<string, boolean> = {};
            const activeIds = new Set(data.items.map((item: { campaignId: string }) => item.campaignId));
            for (const c of triggered80) {
              if (!activeIds.has(c.id)) {
                serverAckMap[c.id] = true;
                ackedOnServer.add(c.id);
              }
            }
            if (Object.keys(serverAckMap).length > 0) {
              setAcknowledgedAlertIds((prev) => ({ ...serverAckMap, ...prev }));
            }
          }
        }
      } catch {
        // fallback cleanly to local detection
      }

      for (const cmp of triggered80) {
        if (cancelled) break;
        if (notified80CampaignIdsRef.current.has(cmp.id)) continue;
        notified80CampaignIdsRef.current.add(cmp.id);

        const pct = Math.min(100, Math.round((Number(cmp.spentBudget || 0) / Number(cmp.totalBudget)) * 100));
        const notifId = `cmp80_${cmp.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`.slice(0, 120);
        const alreadyInNotifications = notifications.some((n) => n.id === notifId);
        if (alreadyInNotifications || ackedOnServer.has(cmp.id)) {
          continue;
        }

        void upsertClientNotification({
          id: notifId,
          userId: profile.uid,
          type: 'warning',
          title: `Anggaran Kampanye Mencapai ${pct}%`,
          message: `Kampanye "${cmp.name}" telah memakai ${formatUsdClean(cmp.spentBudget)} dari ${formatUsdClean(cmp.totalBudget)} (${pct}%). Segera top up atau jeda kampanye bila diperlukan.`,
          roleContext: 'advertiser',
          category: 'budget',
          targetTab: 'campaigns',
          relatedId: cmp.id,
          createdAt: new Date().toISOString(),
        }).then((item) => {
          if (item) {
            setNotifications((prev) => (prev.some((n) => n.id === item.id) ? prev : [item, ...prev]));
          }
        });

        onNotify(
          'info',
          `Peringatan 80% Budget: Kampanye "${cmp.name}" telah menggunakan ${pct}% dari total anggarannya.`
        );

        if (
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          try {
            new Notification(`Shortlinku Ads: Budget Kampanye ${pct}%`, {
              body: `"${cmp.name}" telah menggunakan ${formatUsdClean(cmp.spentBudget)} dari ${formatUsdClean(cmp.totalBudget)}.`,
              tag: `shortlinku-cmp80-${cmp.id}`,
            });
          } catch {
            // ignore restricted iframe notification environments
          }
        }
      }
    };

    void evaluate80BudgetAlerts();
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, profile?.uid, loading, campaigns, notifications, onNotify]);

  // Campaign Health Alert: notify once per 7-day bucket when an active campaign's CPC/bid is unchanged > 7 days
  useEffect(() => {
    if (!firebaseUser || !profile?.uid || loading || !notificationsLoadedRef.current || campaigns.length === 0) return;
    const nowMs = Date.now();
    for (const cmp of campaigns) {
      if (cmp.status !== 'active') continue;
      const refIso = cmp.cpcLastUpdatedAt || cmp.createdAt;
      const refMs = refIso ? Date.parse(refIso) : NaN;
      if (!Number.isFinite(refMs)) continue;
      const daysSince = Math.floor((nowMs - refMs) / 86400000);
      if (daysSince > 7 && !notifiedHealthCampaignIdsRef.current.has(cmp.id)) {
        notifiedHealthCampaignIdsRef.current.add(cmp.id);
        const healthNotifId = `hlt_${cmp.id.replace(/[^a-zA-Z0-9_-]/g, '_')}_w${Math.floor(daysSince / 7)}`.slice(0, 120);
        if (notifications.some((n) => n.id === healthNotifId)) {
          continue;
        }
        void upsertClientNotification({
          id: healthNotifId,
          userId: profile.uid,
          type: 'warning',
          title: `Campaign Health Alert: CPC "${cmp.name}"`,
          message: `CPC/Bid kampanye "${cmp.name}" tidak berubah selama ${daysSince} hari. Pertimbangkan optimasi manual bid rate.`,
          roleContext: 'advertiser',
          category: 'campaign',
          targetTab: 'campaigns',
          relatedId: cmp.id,
          emitRealtime: false,
        }).then((item) => {
          if (item) {
            setNotifications((prev) => (prev.some((n) => n.id === item.id) ? prev : [item, ...prev]));
          }
        });
        onNotify(
          'info',
          `Campaign Health Alert: CPC/Bid kampanye "${cmp.name}" tidak berubah selama ${daysSince} hari. Pertimbangkan optimasi manual bid rate.`
        );
      }
    }
  }, [firebaseUser, profile?.uid, loading, campaigns, notifications, onNotify]);

  const configuredBankAccounts: BankTransferAccount[] = (
    Array.isArray(platformSettings.advertiserBankAccounts)
      ? platformSettings.advertiserBankAccounts
      : DEFAULT_BANK_TRANSFER_ACCOUNTS
  ).filter(
    (acc) =>
      acc &&
      acc.enabled !== false &&
      acc.bankName?.trim() &&
      acc.accountNumber?.trim() &&
      acc.accountHolder?.trim()
  );

  const isBankTransferAvailable =
    platformSettings.bankTransferEnabled !== false && configuredBankAccounts.length > 0;

  const isMidtransAvailable = gatewayStatus
    ? gatewayStatus.midtrans.enabled
    : platformSettings.midtransEnabled !== false;
  const isXenditAvailable = gatewayStatus
    ? gatewayStatus.xendit.enabled
    : platformSettings.xenditEnabled !== false;
  const isPaypalAvailable = gatewayStatus
    ? gatewayStatus.paypal.enabled
    : platformSettings.paypalEnabled !== false;

  const availableTopupMethods = TOPUP_METHODS.map((m) => {
    if (m.id === 'bank_transfer') {
      return {
        ...m,
        channels: configuredBankAccounts.map(formatBankTransferChannel),
      };
    }
    if (m.id === 'paypal' && gatewayStatus?.paypal?.businessEmail) {
      return {
        ...m,
        channels: [
          `PayPal Checkout (${gatewayStatus.paypal.businessEmail})`,
          'PayPal Balance / Credit Card',
        ],
      };
    }
    return m;
  }).filter((m) => {
    if (m.id === 'bank_transfer') return isBankTransferAvailable;
    if (m.id === 'midtrans') return isMidtransAvailable;
    if (m.id === 'xendit') return isXenditAvailable;
    if (m.id === 'paypal') return isPaypalAvailable;
    return true;
  });

  const selectedBankAccount: BankTransferAccount | null =
    topupMethod === 'bank_transfer'
      ? configuredBankAccounts.find((acc) => formatBankTransferChannel(acc) === topupChannel) ||
        configuredBankAccounts[0] ||
        null
      : null;

  useEffect(() => {
    const activeAvailable = availableTopupMethods.find((m) => m.id === topupMethod);
    if (!activeAvailable && availableTopupMethods[0]) {
      setTopupMethod(availableTopupMethods[0].id);
      setTopupChannel(availableTopupMethods[0].channels[0] || '');
      return;
    }
    if (topupMethod === 'bank_transfer') {
      if (!isBankTransferAvailable) {
        const fallback = availableTopupMethods[0];
        if (fallback) {
          setTopupMethod(fallback.id);
          setTopupChannel(fallback.channels[0] || '');
        }
      } else if (
        configuredBankAccounts.length > 0 &&
        !configuredBankAccounts.some((acc) => formatBankTransferChannel(acc) === topupChannel)
      ) {
        setTopupChannel(formatBankTransferChannel(configuredBankAccounts[0]));
      }
    } else if (
      activeAvailable &&
      activeAvailable.channels.length > 0 &&
      !activeAvailable.channels.includes(topupChannel)
    ) {
      setTopupChannel(activeAvailable.channels[0]);
    }
  }, [isBankTransferAvailable, configuredBankAccounts, availableTopupMethods, topupMethod, topupChannel]);

  useEffect(() => {
    return () => {
      if (videoObjectUrlRef.current) {
        URL.revokeObjectURL(videoObjectUrlRef.current);
        videoObjectUrlRef.current = null;
      }
    };
  }, []);

  const isLowBalanceWarningActive = Boolean(
    profile &&
      (lowBalanceAlertConfig?.enabled ?? profile.lowBalanceAlertEnabled ?? true) &&
      (profile.advertiserBalance || 0) <
        (lowBalanceAlertConfig?.thresholdUsd ?? profile.lowBalanceThreshold ?? 10)
  );

  useEffect(() => {
    if (!profile?.uid || isLowBalanceWarningActive) return;
    setLowBalanceNotifRead(false);
  }, [isLowBalanceWarningActive, profile?.uid]);

  if (!firebaseUser || !profile) return null;

  const usdRate = platformSettings.usdToIdrRate || 16000;
  const minTopupIdr = Math.max(10000, Number(platformSettings.minTopupIdr ?? 50000) || 50000);
  const maxTopupIdr = Math.max(minTopupIdr, Number(platformSettings.maxTopupIdr ?? 100000000) || 100000000);
  const topupAdminFeePct = Math.max(0, Math.min(25, Number(platformSettings.topupAdminFeePct ?? 0) || 0));
  const topupPaymentDeadlineHours = Math.max(1, Number(platformSettings.topupPaymentDeadlineHours ?? 24) || 24);
  const topupTransferInstructions = String(platformSettings.topupTransferInstructions || '').trim();
  const activeMethodConfig =
    availableTopupMethods.find((m) => m.id === topupMethod) || availableTopupMethods[0] || TOPUP_METHODS[0];
  const computedTopupUsd = Number((Math.max(0, topupAmountIdr) / usdRate).toFixed(4));

  const handleSelectTopupMethod = (nextMethod: TopupMethod) => {
    setTopupMethod(nextMethod);
    const found = availableTopupMethods.find((m) => m.id === nextMethod);
    if (found && found.channels.length > 0) {
      setTopupChannel(found.channels[0]);
    }
  };

  const executeTopUp = async (
    numericIdr: number,
    methodToUse: TopupMethod,
    channelToUse: string
  ) => {
    if (!Number.isFinite(numericIdr) || numericIdr < minTopupIdr) {
      onNotify('error', `Nominal top up minimal adalah ${formatIdr(minTopupIdr)}.`);
      return;
    }
    if (numericIdr > maxTopupIdr) {
      onNotify('error', `Nominal top up maksimal adalah ${formatIdr(maxTopupIdr)}.`);
      return;
    }

    const bankAcc =
      methodToUse === 'bank_transfer'
        ? configuredBankAccounts.find(
            (acc) => formatBankTransferChannel(acc) === channelToUse
          ) ||
          configuredBankAccounts[0] ||
          null
        : null;

    if (methodToUse === 'bank_transfer' && (!isBankTransferAvailable || !bankAcc)) {
      onNotify('error', 'Metode Transfer Bank sedang tidak tersedia atau belum memiliki rekening aktif.');
      return;
    }

    const effectiveChannel =
      methodToUse === 'bank_transfer' && bankAcc
        ? formatBankTransferChannel(bankAcc)
        : channelToUse;

    setTopupCreating(true);
    try {
      const amountUsd = Number((numericIdr / usdRate).toFixed(4));
      const orderId = `top_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      let paymentCode =
        methodToUse === 'bank_transfer' && bankAcc
          ? formatBankTransferPaymentCode(bankAcc)
          : '';

      const idToken = await auth.currentUser?.getIdToken();
      if (idToken) {
        const resp = await fetch('/api/topup/checkout', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            orderId,
            amountIdr: numericIdr,
            amountUsd,
            method: methodToUse,
            channel: effectiveChannel,
            bankAccountId: bankAcc?.id || '',
            bankAccount: bankAcc || undefined,
            email: firebaseUser.email || '',
            fullName: profile.fullName,
          }),
        });
        if (resp.ok) {
          const data = await resp.json();
          paymentCode = data.paymentCode || data.redirectUrl || paymentCode;
        } else {
          const errJson = await resp.json().catch(() => null);
          throw new Error(errJson?.error || 'Gagal membuat sesi pembayaran top up.');
        }
      }

      const created = await createAdvertiserTopupDoc(profile.uid, {
        id: orderId,
        amountIdr: numericIdr,
        amountUsd,
        method: methodToUse,
        channel: effectiveChannel,
        paymentCode,
      });

      if (idToken) {
        void fetch('/api/advertiser/topup-invoice-notify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            id: created.id,
            amountIdr: numericIdr,
            amountUsd,
            method: methodToUse,
            channel: effectiveChannel,
            paymentCode,
            createdAt: created.createdAt,
            email: firebaseUser.email || '',
            fullName: profile.fullName,
          }),
        }).catch(() => {});
      }

      await writeAuditLog(
        profile.uid,
        profile.role,
        'ADVERTISER_TOPUP_CREATED',
        'advertiser_topup',
        created.id,
        `${methodToUse}:${effectiveChannel} ${formatIdr(numericIdr)}`
      );

      void recordActivityLog({
        type: 'topup',
        title: `Invoice Top Up ${methodToUse.toUpperCase()} (${effectiveChannel})`,
        description: `Permintaan top up sebesar ${formatIdr(numericIdr)} (+${formatUsdClean(amountUsd)}) dibuat.`,
        status: 'pending',
        amountUsd,
        relatedId: created.id,
      });

      await loadCampaigns();
      setConfirmRefCode('');
      setActiveTopupModal(created);
      onNotify('success', `Invoice top-up ${formatIdr(numericIdr)} dibuat. Silakan selesaikan pembayaran.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memproses permintaan top-up.');
    } finally {
      setTopupCreating(false);
    }
  };

  const handleCreateTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericIdr = Math.round(Number(topupCustomInput || topupAmountIdr));
    await executeTopUp(numericIdr, topupMethod, topupChannel);
  };

  const handleConfirmTopupPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTopupModal) return;
    const cleanRef = confirmRefCode.trim();
    if (cleanRef.length < 3) {
      onNotify('error', 'Masukkan nomor referensi, ID transaksi, atau nama pengirim transfer.');
      return;
    }

    setConfirmingPayment(true);
    try {
      await confirmAdvertiserTopupPaymentDoc(activeTopupModal.id, cleanRef);
      await writeAuditLog(
        profile.uid,
        profile.role,
        'ADVERTISER_TOPUP_CONFIRMED',
        'advertiser_topup',
        activeTopupModal.id,
        cleanRef
      );
      void recordActivityLog({
        type: 'topup',
        title: `Konfirmasi Top Up ${activeTopupModal.method.toUpperCase()}`,
        description: `Bukti/referensi pembayaran (${cleanRef}) dikirim untuk verifikasi (+${formatUsdClean(activeTopupModal.amountUsd)}).`,
        status: 'awaiting_verification',
        amountUsd: activeTopupModal.amountUsd,
        relatedId: activeTopupModal.id,
      });
      const updatedModal: AdvertiserTopup = {
        ...activeTopupModal,
        status: 'awaiting_verification',
        referenceCode: cleanRef,
        updatedAt: new Date().toISOString(),
      };
      setActiveTopupModal(updatedModal);
      await loadCampaigns();
      await refreshAccount();
      onNotify('success', 'Konfirmasi pembayaran dikirim. Saldo iklan akan dikreditkan setelah verifikasi.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengirim konfirmasi pembayaran.');
    } finally {
      setConfirmingPayment(false);
    }
  };

  const handleExportCampaignsCsv = () => {
    if (campaigns.length === 0) {
      onNotify('info', 'Belum ada data kampanye untuk diekspor ke CSV.');
      return;
    }

    const csvEscape = (val: unknown): string => {
      const s = String(val ?? '');
      if (/[",\n\r]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const headers = [
      'Campaign ID',
      'Campaign Name',
      'Ad Title',
      'Ad Type',
      'Banner Size',
      'Pricing Model',
      'Bidding Strategy',
      'Bid Rate (USD)',
      'Daily Budget (USD)',
      'Impressions',
      'Valid Clicks',
      'CTR / Conversion Rate (%)',
      'Spent Budget (USD)',
      'Total Budget (USD)',
      'Status',
      'Start Date',
      'End Date',
      'Destination URL',
      'Created At',
    ];

    const rows = campaigns.map((c) => {
      const imps = Number(c.impressions || 0);
      const clks = Number(c.validClicks || 0);
      const ctr = imps > 0 ? ((clks / imps) * 100).toFixed(2) : '0.00';
      return [
        c.id,
        c.name,
        c.title,
        c.adType,
        c.bannerSize || 'responsive',
        c.pricingModel.toUpperCase(),
        c.biddingStrategy === 'auto_optimize_conversions'
          ? 'Auto-Optimize for Conversions'
          : 'Manual CPC',
        Number(c.bidRate || 0).toFixed(2),
        Number(c.dailyBudget || 0).toFixed(2),
        imps,
        clks,
        ctr,
        Number(c.spentBudget || 0).toFixed(4),
        Number(c.totalBudget || 0).toFixed(2),
        c.status,
        c.startDate || '',
        c.endDate || '',
        c.destinationUrl,
        c.createdAt,
      ]
        .map(csvEscape)
        .join(',');
    });

    const csvContent = '\uFEFF' + [headers.map(csvEscape).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `shortlinku-campaigns-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onNotify('success', `Laporan ${campaigns.length} kampanye berhasil diekspor ke CSV.`);
  };

  const handleToggleCampaignStatus = async (campaign: AdCampaign) => {
    if (campaign.status !== 'active' && campaign.status !== 'paused') return;
    const nextStatus = campaign.status === 'active' ? 'paused' : 'active';
    const now = new Date().toISOString();
    setTogglingCampaignId(campaign.id);
    try {
      await updateAdCampaignDoc(
        campaign.id,
        {
          status: nextStatus,
          updatedAt: now,
        },
        {
          syncedCampaign: {
            ...campaign,
            status: nextStatus,
            updatedAt: now,
          },
        }
      );
      void recordActivityLog({
        type: 'campaign_status',
        title: `Status Kampanye: ${campaign.name}`,
        description: `Kampanye diubah dari ${campaign.status} menjadi ${nextStatus}.`,
        status: nextStatus,
        relatedId: campaign.id,
      });
      await loadCampaigns();
      onNotify(
        'info',
        nextStatus === 'paused'
          ? `Kampanye "${campaign.name}" dijeda.`
          : `Kampanye "${campaign.name}" diaktifkan kembali.`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memperbarui status kampanye.');
    } finally {
      setTogglingCampaignId(null);
    }
  };

  const handleChangeBiddingStrategy = async (
    campaign: AdCampaign,
    nextStrategy: BiddingStrategy
  ) => {
    const currentStrategy: BiddingStrategy =
      campaign.biddingStrategy || 'manual_cpc';
    if (currentStrategy === nextStrategy) return;
    if (campaign.status === 'rejected' || campaign.status === 'completed') {
      onNotify('error', 'Strategi bidding tidak dapat diubah pada kampanye yang telah selesai atau ditolak.');
      return;
    }
    const now = new Date().toISOString();
    setUpdatingBiddingId(campaign.id);
    try {
      const savedCampaign = await updateAdCampaignDoc(
        campaign.id,
        {
          biddingStrategy: nextStrategy,
          cpcLastUpdatedAt: now,
          updatedAt: now,
        },
        {
          optimizeCpc: true,
          syncedCampaign: {
            ...campaign,
            biddingStrategy: nextStrategy,
            cpcLastUpdatedAt: now,
            updatedAt: now,
          },
        }
      );
      if (savedCampaign) {
        setCampaigns((prev) =>
          prev.map((c) => (c.id === campaign.id ? savedCampaign : c))
        );
      }
      notifiedHealthCampaignIdsRef.current.delete(campaign.id);
      setNotifications((prev) =>
        prev.filter(
          (n) =>
            !(
              n.relatedId === campaign.id &&
              (String(n.id || '').startsWith('hlt_') ||
                String(n.title || '').startsWith('Campaign Health Alert:'))
            )
        )
      );
      const label =
        nextStrategy === 'auto_optimize_conversions'
          ? 'Auto-Optimize for Conversions'
          : 'Manual CPC';
      void recordActivityLog({
        type: 'campaign_status',
        title: `Strategi Bidding: ${campaign.name}`,
        description: `Strategi bidding diubah ke ${label}.`,
        status: campaign.status,
        relatedId: campaign.id,
      });
      await loadCampaigns({ silent: true });
      onNotify('success', `Strategi bidding "${campaign.name}" diubah ke ${label}.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengubah strategi bidding.');
    } finally {
      setUpdatingBiddingId(null);
    }
  };

  const handleRequestBrowserPush = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBrowserPushPermission('unsupported');
      onNotify('info', 'Browser ini tidak mendukung Web Push Notification.');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setBrowserPushPermission(perm);
      if (perm === 'granted') {
        onNotify('success', 'Push notifikasi browser diaktifkan untuk peringatan 80% budget.');
        try {
          new Notification('Shortlinku Advertiser Alerts Aktif', {
            body: 'Anda akan menerima notifikasi otomatis saat kampanye mencapai 80% total anggaran.',
          });
        } catch {
          // ignore sandbox notification error
        }
      } else {
        onNotify('info', 'Izin push browser belum diberikan. Peringatan tetap tampil di dashboard.');
      }
    } catch {
      onNotify('info', 'Browser membatasi izin push notification. Peringatan dashboard tetap aktif.');
    }
  };

  const handleAcknowledgeBudgetAlert = async (campaignId: string) => {
    setAcknowledgedAlertIds((prev) => ({ ...prev, [campaignId]: true }));
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (idToken) {
        await fetch(`/api/advertiser/budget-alerts/${encodeURIComponent(campaignId)}/acknowledge`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}` },
        });
      }
    } catch {
      // keep local dismissal active
    }
  };

  const copyText = (value: string, label = 'Disalin ke clipboard') => {
    navigator.clipboard?.writeText(value);
    onNotify('success', label);
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 350 * 1024) {
      void handleCreativeFileUpload(file, 'image');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setImageUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const MAX_ADVERTISER_VIDEO_BYTES = 500 * 1024 * 1024; // 500 MB

  const formatVideoFileSize = (bytes: number): string => {
    const val = Number(bytes || 0);
    if (!Number.isFinite(val) || val <= 0) return '0 MB';
    if (val < 1024 * 1024) return `${(val / 1024).toFixed(1)} KB`;
    return `${(val / (1024 * 1024)).toFixed(2)} MB`;
  };

  const resolveVideoMimeType = (file: File): 'video/mp4' | 'video/webm' | 'video/quicktime' | null => {
    const typeLower = String(file.type || '').toLowerCase().trim();
    if (typeLower === 'video/mp4') return 'video/mp4';
    if (typeLower === 'video/webm') return 'video/webm';
    if (typeLower === 'video/quicktime') return 'video/quicktime';
    const extMatch = file.name.toLowerCase().match(/\.(mp4|webm|mov)$/);
    if (extMatch?.[1] === 'mp4') return 'video/mp4';
    if (extMatch?.[1] === 'webm') return 'video/webm';
    if (extMatch?.[1] === 'mov') return 'video/quicktime';
    return null;
  };

  const uploadVideoToR2 = async (file: File) => {
    if (!auth.currentUser) {
      onNotify('error', 'Sesi login tidak ditemukan. Silakan login kembali.');
      return;
    }
    const resolvedMime = resolveVideoMimeType(file);
    if (!resolvedMime) {
      const msg = 'Format video tidak didukung. Gunakan file MP4, WebM, atau MOV.';
      setVideoUploadState({ status: 'error', filename: file.name, sizeBytes: file.size, progress: 0, error: msg, previewUrl: '' });
      onNotify('error', msg);
      return;
    }
    if (file.size <= 0 || file.size > MAX_ADVERTISER_VIDEO_BYTES) {
      const msg = file.size <= 0
        ? 'File video kosong dan tidak dapat diunggah.'
        : `Ukuran video (${formatVideoFileSize(file.size)}) melebihi batas maksimal 500 MB.`;
      setVideoUploadState({ status: 'error', filename: file.name, sizeBytes: file.size, progress: 0, error: msg, previewUrl: '' });
      onNotify('error', msg);
      return;
    }

    lastVideoFileRef.current = file;
    if (videoUploadAbortRef.current) videoUploadAbortRef.current.abort();
    const controller = new AbortController();
    videoUploadAbortRef.current = controller;

    if (videoObjectUrlRef.current) URL.revokeObjectURL(videoObjectUrlRef.current);
    const localPreview = URL.createObjectURL(file);
    videoObjectUrlRef.current = localPreview;

    setUploadingCreative('video');
    setVideoUploadState({
      status: 'uploading',
      progress: 0,
      filename: file.name,
      sizeBytes: file.size,
      error: '',
      previewUrl: localPreview,
    });

    try {
      const idToken = await auth.currentUser.getIdToken();
      const createResp = await fetch('/api/advertiser/upload-creative', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'create_r2_upload',
          originalFilename: file.name,
          contentType: resolvedMime,
          sizeBytes: file.size,
          campaignId: editingCampaignId || '',
        }),
      });
      const createData = await createResp.json().catch(() => ({}));
      if (!createResp.ok || !createData?.uploadUrl || !createData?.url || !createData?.pathname) {
        throw new Error(createData?.error || 'Gagal mendapatkan alamat upload Cloudflare R2.');
      }

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const abortXhr = () => xhr.abort();
        controller.signal.addEventListener('abort', abortXhr, { once: true });
        xhr.open('PUT', createData.uploadUrl, true);
        xhr.setRequestHeader('Content-Type', resolvedMime);
        xhr.upload.onprogress = (event) => {
          if (!event.lengthComputable) return;
          const pct = Math.max(0, Math.min(99, Math.round((event.loaded / event.total) * 100)));
          setVideoUploadState((prev) => prev.status === 'uploading' ? { ...prev, progress: pct } : prev);
        };
        xhr.onload = () => {
          controller.signal.removeEventListener('abort', abortXhr);
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(`Cloudflare R2 menolak upload (HTTP ${xhr.status}). Periksa konfigurasi CORS bucket R2.`));
        };
        xhr.onerror = () => {
          controller.signal.removeEventListener('abort', abortXhr);
          reject(new Error('Koneksi upload ke Cloudflare R2 gagal. Periksa koneksi dan CORS bucket.'));
        };
        xhr.onabort = () => {
          controller.signal.removeEventListener('abort', abortXhr);
          reject(new DOMException('Upload dibatalkan.', 'AbortError'));
        };
        xhr.send(file);
      });

      if (controller.signal.aborted) throw new DOMException('Upload dibatalkan.', 'AbortError');

      const confirmResp = await fetch('/api/advertiser/upload-creative', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'confirm_r2_video',
          url: createData.url,
          pathname: createData.pathname,
          originalFilename: file.name,
          contentType: resolvedMime,
          sizeBytes: file.size,
          campaignId: editingCampaignId || '',
        }),
      });
      const confirmData = await confirmResp.json().catch(() => ({}));
      if (!confirmResp.ok) {
        throw new Error(confirmData?.error || 'Gagal memverifikasi video di Cloudflare R2.');
      }

      const savedAsset = confirmData?.asset || {
        id: `vid_${Date.now().toString(36)}`,
        blobUrl: createData.url,
        pathname: createData.pathname,
        originalFilename: file.name,
        contentType: resolvedMime,
        sizeBytes: file.size,
        campaignId: editingCampaignId || '',
        storageProvider: 'r2',
        createdAt: new Date().toISOString(),
      };
      setVideoUrl(createData.url);
      setUploadedVideos((prev) => [
        savedAsset,
        ...prev.filter((item) => item.blobUrl !== createData.url),
      ]);
      setVideoUploadState({
        status: 'done',
        progress: 100,
        filename: file.name,
        sizeBytes: file.size,
        error: '',
        previewUrl: localPreview,
      });
      onNotify('success', 'Video berhasil diunggah ke Cloudflare R2 dan URL otomatis terpasang.');
    } catch (err: any) {
      const isAborted = controller.signal.aborted || err?.name === 'AbortError';
      if (isAborted) {
        setVideoUploadState((prev) => ({
          ...prev,
          status: 'canceled',
          error: 'Upload video dibatalkan. Video kampanye sebelumnya tetap aman.',
        }));
        onNotify('info', 'Upload video dibatalkan.');
      } else {
        const rawMessage = String(err?.message || '');
        let friendlyError = rawMessage || 'Gagal mengunggah video ke Cloudflare R2.';
        if (rawMessage.toLowerCase().includes('failed to fetch') || rawMessage.toLowerCase().includes('network')) {
          friendlyError = 'Koneksi internet terganggu saat mengunggah video ke Cloudflare R2. Silakan coba lagi.';
        }
        setVideoUploadState((prev) => ({ ...prev, status: 'error', error: friendlyError }));
        onNotify('error', friendlyError);
      }
    } finally {
      if (videoUploadAbortRef.current === controller) videoUploadAbortRef.current = null;
      setUploadingCreative((curr) => curr === 'video' ? null : curr);
    }
  };

  const handleCancelVideoUpload = () => {
    if (videoUploadAbortRef.current) {
      videoUploadAbortRef.current.abort();
    }
  };

  const handleRetryVideoUpload = () => {
    if (lastVideoFileRef.current) {
      void uploadVideoToR2(lastVideoFileRef.current);
    }
  };

  const handleCreativeFileUpload = async (file: File, kind: 'image' | 'video') => {
    if (kind === 'video') {
      await uploadVideoToR2(file);
      return;
    }
    if (!auth.currentUser) {
      onNotify('error', 'Sesi login tidak ditemukan.');
      return;
    }
    if (file.size > 80 * 1024 * 1024) {
      onNotify('error', 'Ukuran file gambar maksimal 80MB.');
      return;
    }
    setUploadingCreative('image');
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/advertiser/upload-creative', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': file.type || 'image/png',
          'x-file-name': encodeURIComponent(file.name),
        },
        body: file,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.url) {
        throw new Error(data?.error || 'Gagal mengunggah file gambar kreatif.');
      }
      const absoluteUrl =
        String(data.url).startsWith('http')
          ? String(data.url)
          : `${window.location.origin}${data.url}`;
      setImageUrl(absoluteUrl);
      onNotify('success', 'Gambar kreatif berhasil diunggah ke server Shortlinku.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengunggah media kreatif.');
    } finally {
      setUploadingCreative(null);
    }
  };

  const parseCsvList = (val: string) =>
    val
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const resetCampaignForm = () => {
    setEditingCampaignId(null);
    setOptimizingCpcCampaignId(null);
    setCloningFromName(null);
    setName('');
    setCampaignObjective('traffic');
    setAdType('banner');
    setBannerSize('300x250');
    setTitle('');
    setDescription('');
    setCallToAction('Kunjungi Sekarang');
    setDestinationUrl('');
    setImageUrl('');
    setVideoUrl('');
    setVideoOrientation('auto');
    setVideoWidth(0);
    setVideoHeight(0);
    setVideoDurationSec(0);
    setAllowCloseButton(true);
    setSkipAfterSeconds('5');
    setCloseAfterSeconds('5');
    setDisplayDurationSeconds('8');
    setPricingModel('cpm');
    setBiddingStrategy('manual_cpc');
    setBidRate('2.50');
    setMaxBidCap('');
    setBidAdjustmentPct('0');
    setDailyBudget('10');
    setTotalBudget('50');
    setStartDate(new Date().toISOString().slice(0, 10));
    setEndDate('');
    setGeoTargetingMode('all');
    setGeoTargetCountries([]);
    setTargetRegionsText('');
    setTargetLanguagesText('');
    setTargetDevices(['desktop', 'mobile', 'tablet']);
    setTargetOSText('');
    setTargetBrowsersText('');
    setTargetCategoriesText('');
    setAudienceSegmentsText('');
    setAdSchedule('24/7');
    setVideoUploadState({
      status: 'idle',
      progress: 0,
      filename: '',
      sizeBytes: 0,
      error: '',
      previewUrl: '',
    });
    lastVideoFileRef.current = null;
  };

  const populateCampaignFormFrom = (
    cmp: AdCampaign,
    mode: 'clone' | 'edit',
    opts?: { focusCpc?: boolean }
  ) => {
    if (mode === 'clone') {
      setEditingCampaignId(null);
      setOptimizingCpcCampaignId(null);
      setCloningFromName(cmp.name);
      setName(`${cmp.name} (Copy A/B)`);
    } else {
      setEditingCampaignId(cmp.id);
      setOptimizingCpcCampaignId(opts?.focusCpc ? cmp.id : null);
      setCloningFromName(null);
      setName(cmp.name);
    }
    setCampaignObjective(cmp.campaignObjective || 'traffic');
    setAdType(cmp.adType || 'banner');
    setBannerSize(cmp.bannerSize || '300x250');
    setTitle(cmp.title || '');
    setDescription(cmp.description || '');
    setCallToAction(cmp.callToAction || 'Kunjungi Sekarang');
    setDestinationUrl(cmp.destinationUrl || '');
    setImageUrl(cmp.imageUrl || '');
    setVideoUrl(cmp.videoUrl || '');
    setVideoUploadState({
      status: 'idle',
      progress: 0,
      filename: '',
      sizeBytes: 0,
      error: '',
      previewUrl: cmp.videoUrl || '',
    });
    lastVideoFileRef.current = null;
    setVideoOrientation(cmp.videoOrientation || 'auto');
    setVideoWidth(Number(cmp.videoWidth || 0));
    setVideoHeight(Number(cmp.videoHeight || 0));
    setVideoDurationSec(Number(cmp.videoDurationSec || 0));
    setAllowCloseButton(cmp.allowCloseButton !== false);
    setSkipAfterSeconds(String(cmp.skipAfterSeconds ?? 5));
    setCloseAfterSeconds(String(cmp.closeAfterSeconds ?? 5));
    setDisplayDurationSeconds(String(cmp.displayDurationSeconds ?? 8));
    setPricingModel(cmp.pricingModel || 'cpm');
    setBiddingStrategy(cmp.biddingStrategy || 'manual_cpc');
    setBidRate(
      cmp.bidRate !== undefined && cmp.bidRate !== null && Number.isFinite(Number(cmp.bidRate))
        ? String(cmp.bidRate)
        : '2.50'
    );
    setMaxBidCap(
      cmp.maxBidCap !== undefined && cmp.maxBidCap !== null && Number.isFinite(Number(cmp.maxBidCap))
        ? String(cmp.maxBidCap)
        : ''
    );
    setBidAdjustmentPct(
      cmp.bidAdjustmentPct !== undefined &&
        cmp.bidAdjustmentPct !== null &&
        Number.isFinite(Number(cmp.bidAdjustmentPct))
        ? String(cmp.bidAdjustmentPct)
        : '0'
    );
    setDailyBudget(
      cmp.dailyBudget !== undefined && cmp.dailyBudget !== null && Number.isFinite(Number(cmp.dailyBudget))
        ? String(cmp.dailyBudget)
        : '10'
    );
    setTotalBudget(
      cmp.totalBudget !== undefined && cmp.totalBudget !== null && Number.isFinite(Number(cmp.totalBudget))
        ? String(cmp.totalBudget)
        : '50'
    );
    setStartDate(cmp.startDate || new Date().toISOString().slice(0, 10));
    setEndDate(cmp.endDate || '');
    setGeoTargetingMode(cmp.geoTargetingMode || 'all');
    setGeoTargetCountries(Array.isArray(cmp.geoTargetCountries) ? [...cmp.geoTargetCountries] : []);
    setTargetRegionsText((cmp.targetRegions || []).join(', '));
    setTargetLanguagesText((cmp.targetLanguages || []).join(', '));
    setTargetDevices(
      Array.isArray(cmp.targetDevices) && cmp.targetDevices.length > 0
        ? [...cmp.targetDevices]
        : ['desktop', 'mobile', 'tablet']
    );
    setTargetOSText((cmp.targetOS || []).join(', '));
    setTargetBrowsersText((cmp.targetBrowsers || []).join(', '));
    setTargetCategoriesText((cmp.targetCategories || []).join(', '));
    setAudienceSegmentsText((cmp.audienceSegments || []).join(', '));
    setAdSchedule(cmp.adSchedule || '24/7');
    setTab('create');
    if (mode === 'edit' && opts?.focusCpc) {
      window.setTimeout(() => {
        bidOptimizationSectionRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      }, 90);
    }
  };

  const handleCloneCampaign = (cmp: AdCampaign) => {
    populateCampaignFormFrom(cmp, 'clone');
    onNotify(
      'info',
      `Pengaturan kampanye "${cmp.name}" disalin untuk A/B testing. Ubah variasi iklan lalu ajukan.`
    );
  };

  const handleEditCampaign = (cmp: AdCampaign, opts?: { focusCpc?: boolean }) => {
    populateCampaignFormFrom(cmp, 'edit', opts);
    onSubPathChange?.(`campaigns/${encodeURIComponent(cmp.id)}/edit`);
  };

  const handleDuplicateCampaign = async (cmp: AdCampaign) => {
    if (!auth.currentUser) {
      handleCloneCampaign(cmp);
      return;
    }
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch(`/api/advertiser/campaigns/${encodeURIComponent(cmp.id)}/duplicate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) {
        throw new Error(json?.error || 'Gagal menduplikasi campaign.');
      }
      await loadCampaigns();
      onNotify('success', `Campaign "${cmp.name}" berhasil diduplikasi sebagai Draft.`);
      if (json?.campaign?.id) {
        goSubPath(`campaigns/${encodeURIComponent(String(json.campaign.id))}`);
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menduplikasi campaign.');
    }
  };

  useEffect(() => {
    if (parsedRoute.section !== 'campaign_edit' || !parsedRoute.entityId) {
      autoEditedCampaignIdRef.current = null;
      return;
    }
    if (autoEditedCampaignIdRef.current === parsedRoute.entityId) return;
    const found = campaigns.find((c) => c.id === parsedRoute.entityId);
    if (found) {
      autoEditedCampaignIdRef.current = found.id;
      populateCampaignFormFrom(found, 'edit');
    }
  }, [parsedRoute.section, parsedRoute.entityId, campaigns]);

  const getMinBidFloor = (model: PricingModel): number => {
    if (model === 'cpc') {
      return Math.max(0.01, Number(platformSettings.minCpcFloorUsd ?? 0.01));
    }
    if (model === 'cpm' || model === 'vcpm') {
      return Math.max(1.43, Number(platformSettings.minCpmFloorUsd ?? 0.4));
    }
    return 0.01;
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adType === 'popup' && !platformSettings.popupAdsEnabled) {
      onNotify('error', 'Pop-up Ads saat ini dinonaktifkan oleh kebijakan platform Admin.');
      return;
    }
    const safety = isSafeHttpUrl(destinationUrl, platformSettings.blockedDomains);
    if (!safety.valid || !safety.normalized) {
      onNotify('error', safety.reason || 'Destination URL tidak valid.');
      void reportUserViolation(
        firebaseUser,
        safety.reason || 'Mencoba membuat kampanye iklan dengan domain terlarang/phishing.',
        true
      ).then((res) => {
        if (res?.status === 'suspended' || res?.status === 'banned') void refreshAccount();
      });
      return;
    }

    const existingCmp = editingCampaignId
      ? campaigns.find((c) => c.id === editingCampaignId)
      : undefined;

    const rawBidStr = bidRate.trim();
    const numericBid = Number(rawBidStr);
    if (!rawBidStr || !Number.isFinite(numericBid) || numericBid <= 0) {
      onNotify('error', 'Bid Rate harus berupa angka valid lebih besar dari $0.00.');
      return;
    }

    const minBidFloor = getMinBidFloor(pricingModel);
    const isNewOrBidUpdated =
      !existingCmp ||
      Number(existingCmp.bidRate ?? 0) !== numericBid ||
      existingCmp.pricingModel !== pricingModel;
    if (isNewOrBidUpdated && numericBid < minBidFloor) {
      onNotify(
        'error',
        `Minimum Bid Rate untuk model ${pricingModel.toUpperCase()} adalah $${minBidFloor.toFixed(2)}.`
      );
      return;
    }

    const rawDailyStr = dailyBudget.trim();
    const numericDaily = Number(rawDailyStr);
    if (!rawDailyStr || !Number.isFinite(numericDaily) || numericDaily <= 0) {
      onNotify('error', 'Daily Budget harus berupa angka valid lebih besar dari 0.');
      return;
    }

    const rawTotalStr = totalBudget.trim();
    const numericTotal = Number(rawTotalStr);
    if (!rawTotalStr || !Number.isFinite(numericTotal) || numericTotal <= 0) {
      onNotify('error', 'Total Budget harus berupa angka valid lebih besar dari 0.');
      return;
    }

    const rawMaxBidCap = maxBidCap.trim();
    let validMaxBidCap: number | undefined;
    if (rawMaxBidCap !== '') {
      const parsedCap = Number(rawMaxBidCap);
      if (!Number.isFinite(parsedCap) || parsedCap <= 0) {
        onNotify(
          'error',
          'Max Bid Cap harus berupa angka valid lebih besar dari 0, atau kosongkan jika opsional.'
        );
        return;
      }
      if (parsedCap < numericBid) {
        onNotify(
          'error',
          `Max Bid Cap ($${parsedCap.toFixed(2)}) tidak boleh lebih kecil dari Bid Rate ($${numericBid.toFixed(2)}), atau kosongkan kolom Max Bid Cap.`
        );
        return;
      }
      validMaxBidCap = parsedCap;
    }

    const rawBidAdjStr = bidAdjustmentPct.trim();
    const numericBidAdj = rawBidAdjStr === '' ? 0 : Number(rawBidAdjStr);
    if (!Number.isFinite(numericBidAdj) || numericBidAdj < -90 || numericBidAdj > 500) {
      onNotify('error', 'Bid Adjustment harus berada di antara -90% sampai +500%.');
      return;
    }

    const normalizedCountries =
      geoTargetingMode === 'all' ? [] : geoTargetCountries.slice(0, 250);
    const numSkipSec = Math.max(0, Math.min(60, Math.round(Number(skipAfterSeconds) || 5)));
    const numCloseSec = Math.max(0, Math.min(60, Math.round(Number(closeAfterSeconds) || 5)));
    const numDisplaySec = Math.max(1, Math.min(120, Math.round(Number(displayDurationSeconds) || 8)));
    const trimmedVideoUrl = videoUrl.trim();
    const trimmedImageUrl = imageUrl.trim();

    const extendedTargetPayload = stripUndefined({
      campaignObjective,
      callToAction: callToAction.trim() || 'Kunjungi Sekarang',
      ...(trimmedVideoUrl ? { videoUrl: trimmedVideoUrl } : {}),
      videoOrientation,
      ...(videoWidth > 0 ? { videoWidth } : {}),
      ...(videoHeight > 0 ? { videoHeight } : {}),
      ...(videoDurationSec > 0 ? { videoDurationSec } : {}),
      allowCloseButton,
      skipAfterSeconds: numSkipSec,
      closeAfterSeconds: numCloseSec,
      displayDurationSeconds: numDisplaySec,
      ...(validMaxBidCap !== undefined ? { maxBidCap: validMaxBidCap } : {}),
      bidAdjustmentPct: numericBidAdj,
      targetRegions: parseCsvList(targetRegionsText),
      targetLanguages: parseCsvList(targetLanguagesText),
      targetDevices: targetDevices.length > 0 ? targetDevices : (['desktop', 'mobile', 'tablet'] as ('desktop' | 'mobile' | 'tablet')[]),
      targetOS: parseCsvList(targetOSText),
      targetBrowsers: parseCsvList(targetBrowsersText),
      targetCategories: parseCsvList(targetCategoriesText),
      audienceSegments: parseCsvList(audienceSegmentsText),
      adSchedule: adSchedule.trim() || '24/7',
    });

    setSubmitting(true);
    try {
      if (editingCampaignId) {
        const now = new Date().toISOString();
        const prevMaxCap =
          existingCmp?.maxBidCap !== undefined &&
          existingCmp?.maxBidCap !== null &&
          Number.isFinite(Number(existingCmp.maxBidCap))
            ? Number(existingCmp.maxBidCap)
            : undefined;
        const bidChanged =
          !existingCmp ||
          Number(existingCmp.bidRate ?? 0) !== numericBid ||
          existingCmp.pricingModel !== pricingModel ||
          prevMaxCap !== validMaxBidCap ||
          Number(existingCmp.bidAdjustmentPct ?? 0) !== numericBidAdj ||
          (existingCmp.biddingStrategy || 'manual_cpc') !== biddingStrategy ||
          optimizingCpcCampaignId === editingCampaignId;

        const updatePayload = stripUndefined({
          name: name.trim(),
          adType,
          bannerSize,
          title: title.trim(),
          description: description.trim(),
          destinationUrl: safety.normalized,
          imageUrl: trimmedImageUrl,
          pricingModel,
          biddingStrategy,
          bidRate: numericBid,
          dailyBudget: numericDaily,
          totalBudget: numericTotal,
          startDate,
          endDate: endDate || '',
          geoTargetingMode,
          geoTargetCountries: normalizedCountries,
          ...extendedTargetPayload,
          videoUrl: trimmedVideoUrl,
          ...(validMaxBidCap !== undefined ? { maxBidCap: validMaxBidCap } : {}),
          ...(bidChanged ? { cpcLastUpdatedAt: now } : {}),
          updatedAt: now,
        });

        const clearMaxBidCap =
          validMaxBidCap === undefined && existingCmp?.maxBidCap !== undefined;

        const syncedCampaign: AdCampaign | undefined = existingCmp
          ? {
              ...existingCmp,
              ...updatePayload,
              updatedAt: now,
            }
          : undefined;
        if (syncedCampaign && clearMaxBidCap) {
          delete syncedCampaign.maxBidCap;
        }

        const serverCampaign = await updateAdCampaignDoc(editingCampaignId, updatePayload, {
          clearMaxBidCap,
          syncedCampaign,
          optimizeCpc: bidChanged,
        });

        const authoritativeCampaign = serverCampaign || syncedCampaign;
        if (authoritativeCampaign) {
          setCampaigns((prev) =>
            prev.map((c) => (c.id === editingCampaignId ? authoritativeCampaign : c))
          );
        }
        if (bidChanged) {
          notifiedHealthCampaignIdsRef.current.delete(editingCampaignId);
          setDismissedHealthIds((prev) => {
            if (!prev[editingCampaignId]) return prev;
            const next = { ...prev };
            delete next[editingCampaignId];
            return next;
          });
          setSelectedHealthCampaignIds((prev) => {
            if (!prev[editingCampaignId]) return prev;
            const next = { ...prev };
            delete next[editingCampaignId];
            return next;
          });
          setBulkHealthBids((prev) => {
            if (!(editingCampaignId in prev)) return prev;
            const next = { ...prev };
            delete next[editingCampaignId];
            return next;
          });
          setBulkHealthRowResults((prev) => {
            if (!(editingCampaignId in prev)) return prev;
            const next = { ...prev };
            delete next[editingCampaignId];
            return next;
          });
          setNotifications((prev) =>
            prev.filter(
              (n) =>
                !(
                  n.relatedId === editingCampaignId &&
                  (String(n.id || '').startsWith('hlt_') ||
                    String(n.title || '').startsWith('Campaign Health Alert:'))
                )
            )
          );
        }

        await writeAuditLog(
          profile.uid,
          profile.role,
          'CAMPAIGN_UPDATED',
          'ad_campaign',
          editingCampaignId,
          `${name.trim()} (${pricingModel.toUpperCase()} $${numericBid.toFixed(2)}, ${geoTargetingMode})`
        );
        void recordActivityLog({
          type: 'campaign_status',
          title: `Kampanye Diperbarui: ${name.trim()}`,
          description: bidChanged
            ? `Pengaturan & CPC/Bid diperbarui ke ${pricingModel.toUpperCase()} $${numericBid.toFixed(2)}${validMaxBidCap !== undefined ? ` (Max Cap $${validMaxBidCap.toFixed(2)})` : ''}.`
            : `Pengaturan & targeting kampanye diperbarui.`,
          status: existingCmp?.status || 'active',
          relatedId: editingCampaignId,
        });
        if (bidChanged) {
          void upsertClientNotification({
            id: `cpc_upd_${editingCampaignId}_${Date.now().toString(36)}`,
            userId: profile.uid,
            type: 'campaign',
            title: `CPC/Bid Diperbarui: ${name.trim()}`,
            message: `Tarif ${pricingModel.toUpperCase()} diperbarui menjadi $${numericBid.toFixed(2)}${validMaxBidCap !== undefined ? ` (Max Bid Cap $${validMaxBidCap.toFixed(2)})` : ''}.`,
            roleContext: 'advertiser',
            category: 'campaign',
            targetTab: 'campaigns',
            relatedId: editingCampaignId,
            createdAt: authoritativeCampaign?.cpcLastUpdatedAt || now,
          });
        }
        resetCampaignForm();
        await loadCampaigns({ silent: true });
        setTab('campaigns');
        onNotify(
          'success',
          bidChanged
            ? `CPC/Bid (${pricingModel.toUpperCase()} $${numericBid.toFixed(2)}) & perubahan kampanye berhasil disimpan ke database.`
            : 'Perubahan kampanye iklan berhasil disimpan.'
        );
      } else {
        const wasCloneSource = cloningFromName;
        const cmp = await createAdCampaignDoc(
          profile.uid,
          stripUndefined({
            name: name.trim(),
            adType,
            bannerSize,
            title: title.trim(),
            description: description.trim(),
            destinationUrl: safety.normalized,
            ...(trimmedImageUrl ? { imageUrl: trimmedImageUrl } : {}),
            pricingModel,
            biddingStrategy,
            bidRate: numericBid,
            dailyBudget: numericDaily,
            totalBudget: numericTotal,
            geoTargetingMode,
            geoTargetCountries: normalizedCountries,
            startDate,
            ...(endDate ? { endDate } : {}),
            ...extendedTargetPayload,
          }),
          isSuperAdminAccount || isAdmin
        );
        await writeAuditLog(
          profile.uid,
          profile.role,
          wasCloneSource ? 'CAMPAIGN_CLONED' : 'CAMPAIGN_CREATED',
          'ad_campaign',
          cmp.id,
          wasCloneSource ? `Clone from ${wasCloneSource} -> ${cmp.name}` : cmp.name
        );
        void recordActivityLog({
          type: 'campaign_status',
          title: wasCloneSource ? `Clone A/B Dibuat: ${cmp.name}` : `Kampanye Dibuat: ${cmp.name}`,
          description: `Kampanye baru diajukan (${biddingStrategy === 'auto_optimize_conversions' ? 'Auto-Optimize for Conversions' : 'Manual CPC'}, Budget $${Number(cmp.totalBudget || 0).toFixed(2)}).`,
          status: cmp.status,
          relatedId: cmp.id,
        });
        resetCampaignForm();
        await loadCampaigns();
        setTab('campaigns');
        onNotify(
          'success',
          cmp.status === 'active'
            ? 'Kampanye iklan dibuat dan langsung aktif tayang di jaringan Shortlinku.'
            : wasCloneSource
            ? 'Kampanye A/B hasil clone dibuat dan menunggu persetujuan Admin.'
            : 'Kampanye iklan dibuat dan menunggu persetujuan Admin sebelum dipublikasikan.'
        );
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan kampanye iklan.');
    } finally {
      setSubmitting(false);
    }
  };

  const campaignsAt80Pct = campaigns
    .filter((c) => {
      const total = Number(c.totalBudget || 0);
      const spent = Number(c.spentBudget || 0);
      return c.status === 'active' && total > 0 && spent / total >= 0.8 && !acknowledgedAlertIds[c.id];
    })
    .map((c) => ({
      campaign: c,
      pct: Math.min(100, Math.round((Number(c.spentBudget || 0) / Number(c.totalBudget)) * 100)),
    }));

  const staleCpcCampaigns = campaigns
    .filter((c) => c.status === 'active')
    .map((c) => {
      const refIso = c.cpcLastUpdatedAt || c.createdAt;
      const refMs = refIso ? Date.parse(refIso) : NaN;
      const daysSince = Number.isFinite(refMs) ? Math.max(0, Math.floor((Date.now() - refMs) / 86400000)) : 0;
      return { campaign: c, daysSince };
    })
    .filter((item) => item.daysSince > 7);

  const visibleHealthCampaigns = staleCpcCampaigns.filter(
    (item) => !dismissedHealthIds[item.campaign.id]
  );

  const selectedVisibleHealthIds = visibleHealthCampaigns
    .map((item) => item.campaign.id)
    .filter((id) => Boolean(selectedHealthCampaignIds[id]));

  const allVisibleHealthSelected =
    visibleHealthCampaigns.length > 0 &&
    selectedVisibleHealthIds.length === visibleHealthCampaigns.length;

  const handleToggleSelectAllHealth = () => {
    if (allVisibleHealthSelected) {
      setSelectedHealthCampaignIds({});
      return;
    }
    const nextSel: Record<string, boolean> = {};
    const nextBids: Record<string, string> = { ...bulkHealthBids };
    for (const { campaign: c } of visibleHealthCampaigns) {
      nextSel[c.id] = true;
      if (!(c.id in nextBids)) {
        nextBids[c.id] = Number(c.bidRate || 0).toFixed(2);
      }
    }
    setSelectedHealthCampaignIds(nextSel);
    setBulkHealthBids(nextBids);
  };

  const handleApplyBatchPercentageToSelected = () => {
    const pct = Number(bulkPercentDelta);
    if (!Number.isFinite(pct) || pct <= -99 || pct > 1000) {
      onNotify('error', 'Masukkan persentase penyesuaian yang valid (misalnya +10 atau -5).');
      return;
    }
    const targetIds =
      selectedVisibleHealthIds.length > 0
        ? selectedVisibleHealthIds
        : visibleHealthCampaigns.map((item) => item.campaign.id);
    if (targetIds.length === 0) return;

    const nextSel: Record<string, boolean> = { ...selectedHealthCampaignIds };
    const nextBids: Record<string, string> = { ...bulkHealthBids };
    const nextRes: Record<string, { ok: boolean; message: string }> = { ...bulkHealthRowResults };

    for (const cid of targetIds) {
      const found = visibleHealthCampaigns.find((item) => item.campaign.id === cid)?.campaign;
      if (!found) continue;
      const baseVal = Number(found.bidRate || 0);
      const minFloor = getMinBidFloor(found.pricingModel);
      const adjusted = Math.max(minFloor, Math.round(baseVal * (1 + pct / 100) * 10000) / 10000);
      nextSel[cid] = true;
      nextBids[cid] = adjusted.toFixed(4).replace(/\.?0+$/, (m) => (m.includes('.') ? '' : m));
      if (!nextBids[cid].includes('.')) nextBids[cid] = adjusted.toFixed(2);
      delete nextRes[cid];
    }
    setSelectedHealthCampaignIds(nextSel);
    setBulkHealthBids(nextBids);
    setBulkHealthRowResults(nextRes);
    onNotify(
      'info',
      `Pratinjau penyesuaian ${pct >= 0 ? `+${pct}` : pct}% diterapkan pada ${targetIds.length} kampanye. Klik "Simpan Optimasi Massal" untuk menyimpan ke database.`
    );
  };

  const handleBulkOptimizeHealthCampaigns = async () => {
    if (selectedVisibleHealthIds.length === 0) {
      onNotify('error', 'Pilih minimal 1 kampanye yang ingin dioptimalkan.');
      return;
    }

    const updatesPayload: Array<{ campaignId: string; bidRate: number }> = [];
    const clientErrors: Record<string, { ok: boolean; message: string }> = {};

    for (const cid of selectedVisibleHealthIds) {
      const cmp = visibleHealthCampaigns.find((x) => x.campaign.id === cid)?.campaign;
      if (!cmp) continue;
      const rawVal = bulkHealthBids[cid] ?? String(cmp.bidRate ?? '');
      const parsed = Number(String(rawVal).trim());
      const minFloor = getMinBidFloor(cmp.pricingModel);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        clientErrors[cid] = { ok: false, message: 'Bid harus berupa angka > $0.00' };
        continue;
      }
      if (parsed < minFloor) {
        clientErrors[cid] = {
          ok: false,
          message: `Minimal ${cmp.pricingModel.toUpperCase()} adalah $${minFloor.toFixed(2)}`,
        };
        continue;
      }
      updatesPayload.push({
        campaignId: cid,
        bidRate: Math.round(parsed * 10000) / 10000,
      });
    }

    if (Object.keys(clientErrors).length > 0 && updatesPayload.length === 0) {
      setBulkHealthRowResults((prev) => ({ ...prev, ...clientErrors }));
      onNotify('error', 'Periksa kembali nilai CPC/Bid yang berwarna merah sebelum menyimpan.');
      return;
    }

    setBulkOptimizingBusy(true);
    try {
      const resp = await bulkOptimizeCampaignCpc(updatesPayload, 'bulk_optimize_cpc');
      const nextRowResults: Record<string, { ok: boolean; message: string }> = {
        ...clientErrors,
      };
      const succeededMap = new Map<string, AdCampaign>();
      const succeededIds = new Set<string>();

      for (const item of resp.results || []) {
        if (item.ok && item.campaign) {
          succeededMap.set(item.campaignId, item.campaign);
          succeededIds.add(item.campaignId);
          notifiedHealthCampaignIdsRef.current.delete(item.campaignId);
        } else if (!item.ok && item.campaignId) {
          nextRowResults[item.campaignId] = {
            ok: false,
            message: item.error || 'Gagal menyimpan ke database.',
          };
        }
      }

      if (succeededMap.size > 0) {
        setCampaigns((prev) =>
          prev.map((c) => succeededMap.get(c.id) || c)
        );
        setSelectedHealthCampaignIds((prev) => {
          const next = { ...prev };
          for (const cid of succeededIds) delete next[cid];
          return next;
        });
        setBulkHealthBids((prev) => {
          const next = { ...prev };
          for (const cid of succeededIds) delete next[cid];
          return next;
        });
        setNotifications((prev) =>
          prev.filter(
            (n) =>
              !(
                n.relatedId &&
                succeededIds.has(n.relatedId) &&
                (String(n.id || '').startsWith('hlt_') ||
                  String(n.title || '').startsWith('Campaign Health Alert:'))
              )
          )
        );
        void recordActivityLog({
          type: 'campaign_status',
          title: `Optimasi CPC Massal (${succeededMap.size} Kampanye)`,
          description: `${succeededMap.size} kampanye berhasil diperbarui CPC/Bid dan disimpan ke database.`,
          status: 'active',
          relatedId: Array.from(succeededIds)[0],
        });
      }

      setBulkHealthRowResults(nextRowResults);
      await loadCampaigns({ silent: true });

      const failedCount = (resp.failedCount || 0) + Object.keys(clientErrors).length;
      if (failedCount > 0) {
        onNotify(
          succeededMap.size > 0 ? 'info' : 'error',
          `${succeededMap.size} kampanye berhasil disimpan, ${failedCount} kampanye gagal. Periksa pesan di tiap baris.`
        );
      } else {
        onNotify(
          'success',
          `${succeededMap.size} kampanye berhasil dioptimalkan CPC-nya dan tersimpan permanen di database.`
        );
      }
    } catch (err: any) {
      const respResults = err?.response?.results;
      if (Array.isArray(respResults)) {
        const mappedErrs: Record<string, { ok: boolean; message: string }> = { ...clientErrors };
        for (const r of respResults) {
          if (!r.ok && r.campaignId) {
            mappedErrs[r.campaignId] = { ok: false, message: r.error || 'Gagal disimpan.' };
          }
        }
        setBulkHealthRowResults(mappedErrs);
      }
      onNotify('error', err?.message || 'Gagal menyimpan optimasi CPC massal ke database.');
    } finally {
      setBulkOptimizingBusy(false);
    }
  };

  const hasActiveSearchFilter = Boolean(
    searchQuery.trim() || statusFilter !== 'all' || dateFrom || dateTo
  );

  const filteredCampaigns = campaigns.filter((c) => {
    if (statusFilter !== 'all' && c.status !== statusFilter) return false;
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      const hay = `${c.name} ${c.title} ${c.id} ${c.destinationUrl} ${c.adType}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    const cmpDate = (c.startDate || c.createdAt || '').slice(0, 10);
    if (dateFrom && cmpDate && cmpDate < dateFrom) return false;
    if (dateTo && cmpDate && cmpDate > dateTo) return false;
    return true;
  });

  const totalImpressions = campaigns.reduce((s, c) => s + (c.impressions || 0), 0);
  const totalClicks = campaigns.reduce((s, c) => s + (c.validClicks || 0), 0);
  const totalSpent = campaigns.reduce((s, c) => s + (c.spentBudget || 0), 0);
  const totalBudgetPool = campaigns.reduce((s, c) => s + Number(c.totalBudget || 0), 0);
  const remainingBudgetPool = Math.max(0, totalBudgetPool - totalSpent);
  const budgetUtilizationPct =
    totalBudgetPool > 0 ? Math.min(100, (totalSpent / totalBudgetPool) * 100) : 0;
  const totalConversions = campaigns.reduce((s, c) => s + (c.conversions || 0), 0);
  const activeCampaignsCount = campaigns.filter((c) => c.status === 'active').length;
  const pendingCampaignsCount = campaigns.filter((c) => c.status === 'pending_review').length;
  const pausedCampaignsCount = campaigns.filter((c) => c.status === 'paused').length;
  const avgCtr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;
  const avgCpc = totalClicks > 0 ? totalSpent / totalClicks : 0;
  const avgCpm = totalImpressions > 0 ? (totalSpent / totalImpressions) * 1000 : 0;
  const conversionRatePct = totalClicks > 0 ? (totalConversions / totalClicks) * 100 : 0;

  const sortedCampaigns = [...filteredCampaigns].sort((a, b) => {
    const dir = sortDir === 'asc' ? 1 : -1;
    const ctrA = a.impressions > 0 ? (a.validClicks / a.impressions) * 100 : 0;
    const ctrB = b.impressions > 0 ? (b.validClicks / b.impressions) * 100 : 0;
    const cpmA = a.impressions > 0 ? (a.spentBudget / a.impressions) * 1000 : 0;
    const cpmB = b.impressions > 0 ? (b.spentBudget / b.impressions) * 1000 : 0;
    const remA = Math.max(0, Number(a.totalBudget || 0) - Number(a.spentBudget || 0));
    const remB = Math.max(0, Number(b.totalBudget || 0) - Number(b.spentBudget || 0));

    switch (sortField) {
      case 'name':
        return a.name.localeCompare(b.name) * dir;
      case 'status':
        return a.status.localeCompare(b.status) * dir;
      case 'impressions':
        return ((a.impressions || 0) - (b.impressions || 0)) * dir;
      case 'validClicks':
        return ((a.validClicks || 0) - (b.validClicks || 0)) * dir;
      case 'ctr':
        return (ctrA - ctrB) * dir;
      case 'cpm':
        return (cpmA - cpmB) * dir;
      case 'conversions':
        return (Number(a.conversions || 0) - Number(b.conversions || 0)) * dir;
      case 'spentBudget':
        return (Number(a.spentBudget || 0) - Number(b.spentBudget || 0)) * dir;
      case 'remainingBudget':
        return (remA - remB) * dir;
      default:
        return 0;
    }
  });

  const handleSortColumn = (field: typeof sortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'name' || field === 'status' ? 'asc' : 'desc');
    }
  };

  const advertiserBaseNotifications = notifications
    .filter((n) => !n.roleContext || n.roleContext === 'advertiser' || n.roleContext === 'both')
    .map((n) => {
      const optReadAt = optimisticReadIdsRef.current[n.id];
      const isRead = Boolean(n.isRead || readNotifIds[n.id] || readNotifMapRef.current[n.id] || optReadAt);
      return {
        ...n,
        isRead,
        ...(isRead && (n.readAt || optReadAt) ? { readAt: n.readAt || optReadAt } : {}),
      };
    });

  const hasUnreadLowBalance =
    isLowBalanceWarningActive && !lowBalanceNotifRead && !lowBalanceAlertConfig?.alertReadWhileBelow;
  const syntheticAdvertiserNotifications: NotificationItem[] = [];

  if (
    hasUnreadLowBalance &&
    !advertiserBaseNotifications.some((n) => n.id.startsWith('lba_'))
  ) {
    syntheticAdvertiserNotifications.push({
      id: 'synth_lba_active',
      userId: profile.uid,
      type: 'warning',
      title: 'Saldo Iklan di Bawah Threshold',
      message: `Saldo saat ini ${formatMoney(profile.advertiserBalance || 0)}. Klik untuk top up saldo iklan Anda.`,
      isRead: false,
      createdAt: new Date().toISOString(),
      roleContext: 'advertiser',
      category: 'balance',
      targetTab: 'billing',
    });
  }

  for (const { campaign: c, pct } of campaignsAt80Pct) {
    const expectedPrefix = `cmp80_${c.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    if (!advertiserBaseNotifications.some((n) => n.id.startsWith(expectedPrefix))) {
      syntheticAdvertiserNotifications.push({
        id: `synth_cmp80_${c.id}`,
        userId: profile.uid,
        type: 'warning',
        title: `Budget Kampanye ${pct}% · ${c.name}`,
        message: `Terpakai ${formatMoney(Number(c.spentBudget || 0))} dari ${formatMoney(Number(c.totalBudget || 0))}.`,
        isRead: false,
        createdAt: c.updatedAt || c.createdAt || new Date().toISOString(),
        roleContext: 'advertiser',
        category: 'budget',
        targetTab: 'campaigns',
        relatedId: c.id,
      });
    }
  }

  const allAdvertiserNotifications = [
    ...syntheticAdvertiserNotifications,
    ...advertiserBaseNotifications,
  ].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  const unreadNotifCount = allAdvertiserNotifications.filter((n) => !n.isRead).length;

  const advDateTimePrefs = {
    timezone: privateInfo?.timezone || profile.timezone || 'Asia/Jakarta',
    preferredDateFormat: profile.preferredDateFormat || privateInfo?.preferredDateFormat || 'DD/MM/YYYY',
    preferredTimeFormat: profile.preferredTimeFormat || privateInfo?.preferredTimeFormat || '24h',
  };

  const persistReadNotifIds = (ids: string[], readAtIso?: string) => {
    if (ids.length === 0) return;
    const nowIso = readAtIso || new Date().toISOString();
    for (const id of ids) {
      readNotifMapRef.current[id] = true;
      optimisticReadIdsRef.current[id] = optimisticReadIdsRef.current[id] || nowIso;
    }
    setReadNotifIds((prev) => {
      const next = { ...prev };
      for (const id of ids) next[id] = true;
      return next;
    });
  };

  const handleDashboardAlertToggle = (enabled: boolean) => {
    setDashboardAlertEnabled(enabled);
  };

  const handleMarkLowBalanceNotifRead = async () => {
    const nowIso = new Date().toISOString();
    setLowBalanceNotifRead(true);
    setLowBalanceAlertConfig((prev) =>
      prev ? { ...prev, alertReadWhileBelow: true, lastAlertReadAt: nowIso } : prev
    );
    setNotifications((prev) =>
      prev.map((item) => {
        if (!item.id.startsWith('lba_')) return item;
        readNotifMapRef.current[item.id] = true;
        optimisticReadIdsRef.current[item.id] = item.readAt || nowIso;
        return { ...item, isRead: true, readAt: item.readAt || nowIso };
      })
    );
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => '');
      if (idToken) {
        await fetch('/api/advertiser/low-balance-alert/acknowledge', {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}` },
        });
      }
    } catch {
      // keep local acknowledgment
    }
  };

  const handleMarkNotificationRead = async (notif: NotificationItem) => {
    const nowIso = notif.readAt || new Date().toISOString();
    if (notif.id === 'synth_lba_active' || notif.id.startsWith('lba_')) {
      if (!notif.id.startsWith('synth_')) {
        persistReadNotifIds([notif.id], nowIso);
        setNotifications((prev) =>
          prev.map((item) => (item.id === notif.id ? { ...item, isRead: true, readAt: item.readAt || nowIso } : item))
        );
        await markNotificationsRead(profile.uid, [notif], 'advertiser');
      }
      await handleMarkLowBalanceNotifRead();
      return;
    }
    if ((notif.id.startsWith('synth_cmp80_') || notif.id.startsWith('cmp80_')) && notif.relatedId) {
      if (!notif.id.startsWith('synth_')) {
        persistReadNotifIds([notif.id], nowIso);
        setNotifications((prev) =>
          prev.map((item) => (item.id === notif.id ? { ...item, isRead: true, readAt: item.readAt || nowIso } : item))
        );
        await markNotificationsRead(profile.uid, [notif], 'advertiser');
      }
      await handleAcknowledgeBudgetAlert(notif.relatedId);
      return;
    }
    persistReadNotifIds([notif.id], nowIso);
    setNotifications((prev) =>
      prev.map((item) => (item.id === notif.id ? { ...item, isRead: true, readAt: item.readAt || nowIso } : item))
    );
    await markNotificationsRead(profile.uid, [notif], 'advertiser');
  };

  const handleMarkAllNotificationsRead = async () => {
    const nowIso = new Date().toISOString();
    const realUnread = advertiserBaseNotifications.filter((n) => !n.isRead);
    const idsToMark = realUnread.map((n) => n.id);
    const tasks: Promise<any>[] = [];
    if (idsToMark.length > 0) {
      persistReadNotifIds(idsToMark, nowIso);
      setNotifications((prev) =>
        prev.map((item) => (idsToMark.includes(item.id) ? { ...item, isRead: true, readAt: item.readAt || nowIso } : item))
      );
      tasks.push(markAllNotificationsRead(profile.uid, realUnread, 'advertiser'));
    }

    if (isLowBalanceWarningActive || advertiserBaseNotifications.some((n) => !n.isRead && n.id.startsWith('lba_'))) {
      tasks.push(handleMarkLowBalanceNotifRead());
    }

    if (campaignsAt80Pct.length > 0) {
      for (const { campaign } of campaignsAt80Pct) {
        tasks.push(handleAcknowledgeBudgetAlert(campaign.id));
      }
    }

    await Promise.allSettled(tasks);
  };

  const handleSelectAdvertiserNotification = (notif: NotificationItem) => {
    const allowedTabs: AdvertiserTab[] = [
      'dashboard',
      'campaigns',
      'create',
      'analytics',
      'wallet',
      'topup',
      'transactions',
      'media',
      'audience',
      'profile',
      'settings',
      'notifications',
      'help',
      'reports',
      'traffic_quality',
      'conversion_tracking',
      'webhooks',
      'billing',
      'activity_log',
      'premium',
      'support',
      'account_settings',
    ];
    if (notif.targetTab && allowedTabs.includes(notif.targetTab as AdvertiserTab)) {
      setTab(notif.targetTab as AdvertiserTab);
      return;
    }
    const hay = `${notif.category || ''} ${notif.title || ''} ${notif.message || ''}`.toLowerCase();
    if (notif.type === 'payment' || hay.includes('top up') || hay.includes('top-up') || hay.includes('saldo') || hay.includes('invoice')) {
      setTab('wallet');
    } else if (notif.type === 'campaign' || hay.includes('kampanye') || hay.includes('cpc') || hay.includes('bid') || hay.includes('budget')) {
      setTab('campaigns');
    } else if (hay.includes('tiket') || hay.includes('support')) {
      setTab('help');
    } else {
      setTab('notifications');
    }
  };

  const handleOpenAdvertiserNotifSettings = () => {
    setTab('settings');
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('shortlinku:open-notif-settings'));
    }, 80);
  };

  const handleSwitchWorkspaceToPublisher = async () => {
    try {
      await updateUserProfileDoc({
        activeWorkspace: 'publisher',
      });
    } catch {
      // non-fatal workspace preference update
    }
    onNavigate('dashboard');
  };

  const handleLogout = async () => {
    try {
      await logout();
      onNotify('info', 'Anda telah keluar dari akun.');
      onNavigate('landing');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal keluar dari akun.');
    }
  };

  const topbarSearchResults = (() => {
    const q = topbarSearch.trim().toLowerCase();
    if (!q) return [];
    const results: { id: string; label: string; sub: string; kind: string; onSelect: () => void }[] = [];
    for (const c of campaigns) {
      if (`${c.name} ${c.title} ${c.destinationUrl} ${c.adType}`.toLowerCase().includes(q)) {
        results.push({
          id: `cmp-${c.id}`,
          label: c.name,
          sub: `${c.adType.toUpperCase()} · ${c.status} · ${c.title}`,
          kind: 'Kampanye',
          onSelect: () => {
            setSearchQuery(c.name);
            setTab('campaigns');
          },
        });
      }
      if (results.length >= 4) break;
    }
    for (const tp of topups) {
      if (`${tp.id} ${tp.channel} ${tp.method} ${tp.referenceCode || ''}`.toLowerCase().includes(q)) {
        results.push({
          id: `tp-${tp.id}`,
          label: `Invoice ${tp.method.toUpperCase()} (${formatIdr(tp.amountIdr)})`,
          sub: `${tp.channel} · ${tp.status}`,
          kind: 'Invoice',
          onSelect: () => {
            setActiveTopupModal(tp);
            setTab('billing');
          },
        });
      }
      if (results.length >= 6) break;
    }
    for (const art of SEEDED_HELP_ARTICLES) {
      if (`${art.title} ${art.excerpt} ${art.category}`.toLowerCase().includes(q)) {
        results.push({
          id: `help-${art.id}`,
          label: art.title,
          sub: art.category,
          kind: 'Panduan',
          onSelect: () => setTab('support'),
        });
      }
      if (results.length >= 8) break;
    }
    return results.slice(0, 8);
  })();

  return (
    <div className="sl-app-shell min-h-screen bg-[#F7F9FE] dark:bg-slate-950 dark:text-slate-100 flex transition-colors">
      {/* Desktop Sidebar (Dark Navy Advertiser Center) */}
      <aside className="dark sl-sidebar-native hidden lg:flex lg:flex-col w-64 bg-[#0F172A] text-slate-200 border-r border-slate-800 shrink-0">
        <div className="px-5 py-4 border-b border-slate-800/90 flex items-center justify-between">
          <div className="flex flex-col">
            <BrandMark inverted onClick={() => onNavigate('landing')} />
            <span className="mt-1 text-[10px] font-mono uppercase tracking-widest text-blue-400">
              Advertiser Center
            </span>
          </div>
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={() => setTab('profile')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setTab('profile');
            }
          }}
          className="px-4 py-3.5 border-b border-slate-800/90 flex items-center gap-3 text-left hover:bg-slate-800/60 transition-colors cursor-pointer"
          title="Buka Profil Advertiser"
        >
          {profile.avatarUrl && !avatarLoadError ? (
            <img
              src={profile.avatarUrl}
              alt={profile.fullName}
              referrerPolicy="no-referrer"
              onError={() => setAvatarLoadError(true)}
              className="w-10 h-10 rounded-full object-cover border border-slate-700 shrink-0 bg-slate-800"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-blue-600 text-white text-sm font-bold flex items-center justify-center shrink-0">
              {(profile.fullName || profile.username || 'A').charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 min-w-0">
              <p data-no-translate="true" className="text-xs font-bold text-white truncate">
                {profile.fullName}
              </p>
              <VerificationBadge user={profile} size="sm" />
            </div>
            <p data-no-translate="true" className="text-[11px] text-slate-400 truncate font-mono">
              @{profile.username}
            </p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-0.5" aria-label="Menu Advertiser Center">
          {ADV_MENU_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = parsedRoute.activeNav === item.id;
            const href = getAdvertiserTabFullPath(item.id);
            return (
              <a
                key={item.id}
                href={href}
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    if (item.id === 'create') resetCampaignForm();
                    setTab(item.id);
                  }
                }}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-600 text-white shadow-[0_4px_14px_rgba(37,99,235,0.35)]'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
                {item.id === 'notifications' && unreadNotifCount > 0 && (
                  <span className="ml-auto text-[10px] font-mono tabular-nums font-bold px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-200">
                    {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                  </span>
                )}
              </a>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800/90 space-y-1.5">
          <CurrencyMenu variant="sidebar" />
          <LanguageMenu variant="sidebar" />
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Malam'}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-300" />
              )}
              <span>{theme === 'dark' ? 'Mode Terang' : 'Mode Malam'}</span>
            </span>
            <span className="text-[10px] font-mono uppercase text-slate-400">
              {theme === 'dark' ? 'DARK' : 'LIGHT'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void handleSwitchWorkspaceToPublisher()}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            {profile.role === 'both' ? (
              <ArrowLeftRight className="w-4 h-4 text-blue-400 shrink-0" />
            ) : (
              <LayoutDashboard className="w-4 h-4 text-blue-400 shrink-0" />
            )}
            <span>{profile.role === 'both' ? 'Pindah ke Publisher' : 'Publisher Dashboard'}</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-blue-400 hover:bg-blue-950/60 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Admin Panel</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-red-400 hover:bg-red-950/40 cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer (Dark Navy) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs" onClick={() => setMobileMenuOpen(false)} />
          <aside className="dark sl-sidebar-native relative w-72 max-w-[82vw] bg-[#0F172A] text-slate-200 h-full flex flex-col border-r border-slate-800 z-10">
            <div className="px-5 py-4 border-b border-slate-800/90 flex items-center justify-between">
              <div className="flex flex-col">
                <BrandMark inverted onClick={() => onNavigate('landing')} />
                <span className="mt-1 text-[10px] font-mono uppercase tracking-widest text-blue-400">
                  Advertiser Center
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
                aria-label="Tutup menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                setTab('profile');
                setMobileMenuOpen(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setTab('profile');
                  setMobileMenuOpen(false);
                }
              }}
              className="px-4 py-3.5 border-b border-slate-800/90 flex items-center gap-3 text-left hover:bg-slate-800/60 transition-colors cursor-pointer"
            >
              {profile.avatarUrl && !avatarLoadError ? (
                <img
                  src={profile.avatarUrl}
                  alt={profile.fullName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarLoadError(true)}
                  className="w-10 h-10 rounded-full object-cover border border-slate-700 shrink-0 bg-slate-800"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-blue-600 text-white text-sm font-bold flex items-center justify-center shrink-0">
                  {(profile.fullName || profile.username || 'A').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1 min-w-0">
                  <p data-no-translate="true" className="text-xs font-bold text-white truncate">
                    {profile.fullName}
                  </p>
                  <VerificationBadge user={profile} size="sm" />
                </div>
                <p data-no-translate="true" className="text-[11px] text-slate-400 truncate font-mono">
                  @{profile.username}
                </p>
              </div>
            </div>

            <nav className="flex-1 overflow-y-auto p-3 space-y-0.5" aria-label="Menu Mobile Advertiser Center">
              {ADV_MENU_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = parsedRoute.activeNav === item.id;
                const href = getAdvertiserTabFullPath(item.id);
                return (
                  <a
                    key={item.id}
                    href={href}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                        e.preventDefault();
                        if (item.id === 'create') resetCampaignForm();
                        setTab(item.id);
                        setMobileMenuOpen(false);
                      }
                    }}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium cursor-pointer ${
                      active
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </a>
                );
              })}
            </nav>

            <div className="p-3 border-t border-slate-800/90 space-y-1.5">
              <CurrencyMenu variant="sidebar" />
              <LanguageMenu variant="sidebar" onSelectComplete={() => setMobileMenuOpen(false)} />
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Malam'}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  {theme === 'dark' ? (
                    <Sun className="w-4 h-4 text-amber-400" />
                  ) : (
                    <Moon className="w-4 h-4 text-slate-300" />
                  )}
                  <span>{theme === 'dark' ? 'Mode Terang' : 'Mode Malam'}</span>
                </span>
                <span className="text-[10px] font-mono uppercase text-slate-400">
                  {theme === 'dark' ? 'DARK' : 'LIGHT'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void handleSwitchWorkspaceToPublisher();
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <LayoutDashboard className="w-4 h-4 text-blue-400 shrink-0" />
                <span>{profile.role === 'both' ? 'Pindah ke Publisher' : 'Publisher Dashboard'}</span>
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigate('admin');
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-blue-400 hover:bg-blue-950/60 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Admin Panel</span>
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  setMobileMenuOpen(false);
                  await handleLogout();
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-red-400 hover:bg-red-950/40 cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Logout</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sl-navbar sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-3 sm:px-6 lg:px-8 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 lg:flex-initial">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 sm:p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              aria-label="Buka menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="lg:hidden min-w-0 shrink-0">
              <BrandMark compactOnMobile onClick={() => onNavigate('landing')} />
            </div>
            <nav aria-label="Breadcrumb Advertiser Center" className="hidden lg:flex items-center gap-1.5 text-xs min-w-0">
              {parsedRoute.breadcrumbs.map((bc, idx) => {
                const isLast = idx === parsedRoute.breadcrumbs.length - 1;
                return (
                  <React.Fragment key={`${bc.subPath}-${idx}`}>
                    {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                    {isLast ? (
                      <span className="font-bold text-slate-900 dark:text-white truncate">
                        {bc.label}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => goSubPath(bc.subPath)}
                        className="text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 truncate cursor-pointer"
                      >
                        {bc.label}
                      </button>
                    )}
                  </React.Fragment>
                );
              })}
            </nav>
          </div>

          {/* Global Navigation Search Bar */}
          <div className="hidden md:block relative flex-1 max-w-xs lg:max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={topbarSearch}
              onFocus={() => setTopbarSearchOpen(true)}
              onBlur={() => window.setTimeout(() => setTopbarSearchOpen(false), 180)}
              onChange={(e) => {
                setTopbarSearch(e.target.value);
                setTopbarSearchOpen(true);
              }}
              placeholder="Cari kampanye, invoice, atau panduan..."
              aria-label="Pencarian cepat dashboard advertiser"
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F7F9FE] dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1769FF]"
            />
            {topbarSearchOpen && topbarSearch.trim().length > 0 && (
              <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-50 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {topbarSearchResults.length === 0 ? (
                  <p className="p-3 text-xs text-slate-500">Tidak ada hasil untuk &ldquo;{topbarSearch}&rdquo;</p>
                ) : (
                  topbarSearchResults.map((res) => (
                    <button
                      key={res.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        res.onSelect();
                        setTopbarSearch('');
                        setTopbarSearchOpen(false);
                      }}
                      className="w-full text-left px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{res.label}</p>
                        <p className="text-[11px] text-slate-500 truncate">{res.sub}</p>
                      </div>
                      <span className="text-[10px] font-mono uppercase text-[#1769FF] dark:text-blue-400 shrink-0">
                        {res.kind}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0 justify-end">
            <div className="hidden sm:block">
              <CurrencyMenu variant="header" />
            </div>

            {/* Help Center Icon */}
            <button
              type="button"
              onClick={() => setTab('support')}
              title="Pusat Bantuan Advertiser"
              aria-label="Pusat Bantuan"
              className="p-1.5 sm:p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-[#1769FF]/10 hover:text-[#1769FF] dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            >
              <HelpCircle className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
            </button>

            {/* Notification Bell with Facebook-style Popover */}
            <NotificationPopover
              roleContext="advertiser"
              notifications={allAdvertiserNotifications}
              unreadCount={unreadNotifCount}
              dateTimePrefs={advDateTimePrefs}
              open={notifMenuOpen}
              onOpenChange={(nextOpen) => {
                setNotifMenuOpen(nextOpen);
                if (nextOpen) setProfileMenuOpen(false);
              }}
              onMarkOneRead={handleMarkNotificationRead}
              onMarkAllRead={handleMarkAllNotificationsRead}
              onSelectNotification={handleSelectAdvertiserNotification}
              onOpenSettings={handleOpenAdvertiserNotifSettings}
              onViewAll={() => setTab('notifications')}
              buttonClassName="relative p-1.5 sm:p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-[#1769FF]/10 hover:text-[#1769FF] dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              iconClassName="w-4 h-4 sm:w-[18px] sm:h-[18px]"
            />

            {/* Balance Chip */}
            <button
              type="button"
              onClick={() => setTab('billing')}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F7F9FE] dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 text-xs hover:border-[#1769FF]/50 transition-colors cursor-pointer"
              title="Kelola Saldo & Invoice"
            >
              <Wallet className="w-3.5 h-3.5 text-[#1769FF]" />
              <span className="font-bold font-mono tabular-nums text-[#14264B] dark:text-white">
                {formatMoney(profile.advertiserBalance || 0)}
              </span>
            </button>

            {/* Advertiser Profile Avatar & Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen((prev) => !prev);
                  setNotifMenuOpen(false);
                }}
                aria-expanded={profileMenuOpen}
                aria-label="Menu Profil Advertiser"
                className="flex items-center gap-1.5 sm:gap-2 pl-1 pr-1.5 sm:pr-2 py-1 rounded-full border border-slate-200/90 dark:border-slate-700 bg-[#F7F9FE] dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer shrink-0"
              >
                {profile.avatarUrl && !avatarLoadError ? (
                  <img
                    src={profile.avatarUrl}
                    alt={profile.fullName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarLoadError(true)}
                    className="w-7 h-7 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-[#1769FF] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    {(profile.fullName || profile.username || 'A').charAt(0).toUpperCase()}
                  </div>
                )}
                <span data-no-translate="true" className="hidden xl:inline text-xs font-semibold text-[#14264B] dark:text-white max-w-[120px] truncate">
                  {profile.fullName}
                </span>
                <span className="hidden sm:inline-flex">
                  <VerificationBadge user={profile} size="sm" />
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>

              {profileMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setProfileMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute right-0 mt-2 w-60 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl z-50 overflow-hidden py-1.5 text-xs">
                  <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800">
                    <p data-no-translate="true" className="font-bold text-[#14264B] dark:text-white truncate">
                      {profile.fullName}
                    </p>
                    <p data-no-translate="true" className="text-[11px] font-mono text-slate-500 truncate">
                      @{profile.username}
                    </p>
                    <p className="text-[11px] font-mono font-bold text-[#1769FF] dark:text-blue-400 mt-1">
                      Saldo: {formatMoney(profile.advertiserBalance || 0)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setTab('settings');
                    }}
                    className="w-full text-left px-4 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5 text-slate-400" />
                    <span>Pengaturan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setTab('wallet');
                    }}
                    className="w-full text-left px-4 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                  >
                    <Wallet className="w-3.5 h-3.5 text-slate-400" />
                    <span>Saldo &amp; Wallet</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setTab('analytics');
                    }}
                    className="w-full text-left px-4 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                  >
                    <FileBarChart2 className="w-3.5 h-3.5 text-slate-400" />
                    <span>Statistik &amp; Analytics</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      void handleSwitchWorkspaceToPublisher();
                    }}
                    className="w-full text-left px-4 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5 text-[#1769FF]" />
                    <span>{profile.role === 'both' ? 'Pindah ke Publisher' : 'Publisher Dashboard'}</span>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onNavigate('admin');
                      }}
                      className="w-full text-left px-4 py-2 text-[#1769FF] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 flex items-center gap-2 font-semibold cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Admin Panel</span>
                    </button>
                  )}
                  <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                  <button
                    type="button"
                    onClick={async () => {
                      setProfileMenuOpen(false);
                      await handleLogout();
                    }}
                    className="w-full text-left px-4 py-2 text-[#EF4444] hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-2 font-semibold cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Keluar</span>
                  </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-[calc(7rem+env(safe-area-inset-bottom,0px))] lg:pb-8 max-w-7xl w-full mx-auto space-y-6">
          {loading && campaigns.length === 0 && topups.length === 0 ? (
            <AdvertiserDashboardSkeleton />
          ) : (
            <>
          {parsedRoute.section === 'dashboard' && (
            <AdvertiserCenterOverview
              campaigns={campaigns}
              topups={topups}
              availableBalanceUsd={profile.advertiserBalance || 0}
              loading={loading}
              onCreateCampaign={() => {
                resetCampaignForm();
                setTab('create');
              }}
              onOpenCampaigns={() => setTab('campaigns')}
              onOpenCampaignDetail={(campaignId) => goSubPath(`campaigns/${encodeURIComponent(campaignId)}`)}
              onOpenTopUp={() => setTab('topup')}
              onOpenAnalytics={() => goSubPath('analytics')}
            />
          )}

          {parsedRoute.section === 'campaign_detail' && (
            <AdvertiserCenterCampaignDetail
              campaign={campaigns.find((c) => c.id === parsedRoute.entityId)}
              onBack={() => setTab('campaigns')}
              onEdit={(c) => handleEditCampaign(c)}
              onToggleStatus={(c) => void handleToggleCampaignStatus(c)}
              onDuplicate={(c) => void handleDuplicateCampaign(c)}
              onDelete={async (c) => {
                try {
                  await deleteAdCampaignDoc(c.id);
                  await loadCampaigns();
                  onNotify('info', 'Campaign dihapus.');
                  setTab('campaigns');
                } catch (err: any) {
                  onNotify('error', err?.message || 'Gagal menghapus campaign.');
                }
              }}
            />
          )}

          {parsedRoute.section === 'campaigns' && (
            <>
              {/* Electric Blue Welcome Banner with Inline Vector Analytics Illustration */}
              <section
                aria-label="Sambutan Dashboard Advertiser"
                className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1769FF] via-[#155EE8] to-[#14264B] text-white p-5 sm:p-7 shadow-[0_12px_32px_rgba(23,105,255,0.22)]"
              >
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                  <div className="lg:col-span-7 space-y-4">
                    <div>
                      <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                        Halo, Advertiser! 👋
                      </h2>
                      <p className="text-xs sm:text-sm text-blue-100/95 mt-1.5 max-w-xl leading-relaxed">
                        Pantau performa kampanye dan optimalkan anggaran iklan Anda.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          resetCampaignForm();
                          setTab('create');
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-blue-50 text-[#1769FF] text-xs font-bold rounded-xl cursor-pointer shadow-sm transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Buat Kampanye Baru</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiagModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-white/15 hover:bg-white/25 text-white text-xs font-semibold rounded-xl cursor-pointer transition-colors"
                      >
                        <Activity className="w-3.5 h-3.5" />
                        <span>Test Ad Placement</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkCsvOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-white/15 hover:bg-white/25 text-white text-xs font-semibold rounded-xl cursor-pointer transition-colors"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Import CSV</span>
                      </button>
                      <button
                        type="button"
                        disabled={downloadingSdkErrors}
                        onClick={async () => {
                          setDownloadingSdkErrors(true);
                          try {
                            const count = await downloadSdkErrorLogsJson();
                            onNotify('success', `Berhasil mengekspor ${count} log error SDK terbaru (.json).`);
                          } catch (err: any) {
                            onNotify('error', err?.message || 'Gagal mengunduh log error SDK.');
                          } finally {
                            setDownloadingSdkErrors(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-white/10 hover:bg-white/20 text-blue-50 text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-60 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{downloadingSdkErrors ? 'Mengunduh...' : 'Error Logs (.json)'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Modern Inline SVG Advertising Analytics Illustration */}
                  <div className="lg:col-span-5 hidden sm:flex justify-end">
                    <svg
                      viewBox="0 0 360 175"
                      className="w-full max-w-[340px] h-auto"
                      role="img"
                      aria-label="Ilustrasi Analitik Periklanan Digital dan Targeting Kampanye"
                    >
                      <defs>
                        <linearGradient id="advHeroCard" x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22" />
                          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.06" />
                        </linearGradient>
                        <linearGradient id="advGrowthLine" x1="0" y1="0" x2="1" y2="0">
                          <stop offset="0%" stopColor="#93C5FD" />
                          <stop offset="100%" stopColor="#16B879" />
                        </linearGradient>
                      </defs>

                      <rect
                        x="18"
                        y="14"
                        width="270"
                        height="146"
                        rx="16"
                        fill="url(#advHeroCard)"
                        stroke="rgba(255,255,255,0.24)"
                      />
                      <circle cx="40" cy="34" r="4" fill="#93C5FD" />
                      <rect x="52" y="30" width="76" height="8" rx="4" fill="rgba(255,255,255,0.45)" />
                      <rect x="210" y="28" width="58" height="12" rx="6" fill="#16B879" fillOpacity="0.88" />

                      {/* Growth Bars */}
                      <rect x="42" y="102" width="18" height="40" rx="5" fill="rgba(255,255,255,0.28)" />
                      <rect x="70" y="88" width="18" height="54" rx="5" fill="rgba(255,255,255,0.38)" />
                      <rect x="98" y="94" width="18" height="48" rx="5" fill="rgba(255,255,255,0.34)" />
                      <rect x="126" y="72" width="18" height="70" rx="5" fill="rgba(255,255,255,0.52)" />
                      <rect x="154" y="58" width="18" height="84" rx="5" fill="#93C5FD" />
                      <rect x="182" y="48" width="18" height="94" rx="5" fill="#FFFFFF" />

                      {/* Trend Line */}
                      <path
                        d="M46 96 L80 78 L112 82 L144 58 L174 44 L214 34"
                        fill="none"
                        stroke="url(#advGrowthLine)"
                        strokeWidth="3.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <circle cx="214" cy="34" r="5" fill="#16B879" stroke="#FFFFFF" strokeWidth="2" />

                      {/* Campaign Targeting Reticle */}
                      <g transform="translate(292, 92)">
                        <circle cx="0" cy="0" r="44" fill="#14264B" fillOpacity="0.65" stroke="rgba(255,255,255,0.25)" />
                        <circle cx="0" cy="0" r="29" fill="none" stroke="#60A5FA" strokeWidth="2.5" strokeDasharray="5 4" />
                        <circle cx="0" cy="0" r="15" fill="#1769FF" stroke="#FFFFFF" strokeWidth="2" />
                        <circle cx="0" cy="0" r="5" fill="#F59E0B" />
                      </g>
                    </svg>
                  </div>
                </div>
              </section>

              {/* TOP STATISTICS SECTION — 6 Responsive KPI Cards */}
              <section aria-label="Statistik Utama Advertiser">
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
                  {/* CARD 1: Advertising Balance */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_2px_12px_rgba(20,38,75,0.04)] flex flex-col justify-between gap-3 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Advertising Balance
                      </span>
                      <span className="w-8 h-8 rounded-xl bg-[#1769FF]/10 text-[#1769FF] dark:text-blue-400 flex items-center justify-center shrink-0">
                        <Wallet className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p className="text-lg sm:text-xl font-extrabold text-[#14264B] dark:text-white font-mono tabular-nums truncate">
                        {formatMoney(profile.advertiserBalance || 0)}
                      </p>
                      <div className="flex items-center justify-between gap-1 mt-1 text-[11px]">
                        <span
                          className={`font-semibold ${
                            isLowBalanceWarningActive
                              ? 'text-[#EF4444]'
                              : 'text-[#16B879]'
                          }`}
                        >
                          {isLowBalanceWarningActive ? 'Saldo Menipis' : 'Status Sehat'}
                        </span>
                        <span className="font-mono tabular-nums text-slate-400 truncate">
                          Promo {formatMoney(profile.promoCreditBalance || 0)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* CARD 2: Kampanye Aktif */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_2px_12px_rgba(20,38,75,0.04)] flex flex-col justify-between gap-3 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Kampanye Aktif
                      </span>
                      <span className="w-8 h-8 rounded-xl bg-[#1769FF]/10 text-[#1769FF] dark:text-blue-400 flex items-center justify-center shrink-0">
                        <Megaphone className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p className="text-lg sm:text-xl font-extrabold text-[#14264B] dark:text-white font-mono tabular-nums">
                        {activeCampaignsCount} <span className="text-xs font-medium text-slate-400">/ {campaigns.length}</span>
                      </p>
                      <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-1 truncate font-mono tabular-nums">
                        {activeCampaignsCount} Run · {pendingCampaignsCount} Pend · {pausedCampaignsCount} Pause
                      </p>
                    </div>
                  </div>

                  {/* CARD 3: Impressions & CPM */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_2px_12px_rgba(20,38,75,0.04)] flex flex-col justify-between gap-3 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Impressions &amp; CPM
                      </span>
                      <span className="w-8 h-8 rounded-xl bg-[#1769FF]/10 text-[#1769FF] dark:text-blue-400 flex items-center justify-center shrink-0">
                        <Eye className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="flex items-end justify-between gap-2 min-w-0">
                      <div className="min-w-0">
                        <p className="text-lg sm:text-xl font-extrabold text-[#14264B] dark:text-white font-mono tabular-nums truncate">
                          {totalImpressions.toLocaleString('id-ID')}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1 truncate">
                          CPM {formatMoney(avgCpm)}
                        </p>
                      </div>
                      <svg viewBox="0 0 56 22" className="w-14 h-6 shrink-0" aria-hidden="true">
                        <polyline
                          fill="none"
                          stroke="#1769FF"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={
                            totalImpressions > 0
                              ? '2,18 12,15 22,16 32,10 42,11 54,4'
                              : '2,18 54,18'
                          }
                        />
                      </svg>
                    </div>
                  </div>

                  {/* CARD 4: Valid Clicks & CTR */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_2px_12px_rgba(20,38,75,0.04)] flex flex-col justify-between gap-3 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Valid Clicks &amp; CTR
                      </span>
                      <span className="w-8 h-8 rounded-xl bg-[#16B879]/10 text-[#16B879] dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <MousePointerClick className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="flex items-end justify-between gap-2 min-w-0">
                      <div className="min-w-0">
                        <p className="text-lg sm:text-xl font-extrabold text-[#14264B] dark:text-white font-mono tabular-nums truncate">
                          {totalClicks.toLocaleString('id-ID')}{' '}
                          <span className="text-xs font-semibold text-[#16B879]">
                            ({avgCtr.toFixed(2)}%)
                          </span>
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1 truncate">
                          CPC {formatMoney(avgCpc)}
                        </p>
                      </div>
                      <svg viewBox="0 0 56 22" className="w-14 h-6 shrink-0" aria-hidden="true">
                        <polyline
                          fill="none"
                          stroke="#16B879"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={
                            totalClicks > 0
                              ? '2,17 12,16 22,12 32,13 42,7 54,3'
                              : '2,18 54,18'
                          }
                        />
                      </svg>
                    </div>
                  </div>

                  {/* CARD 5: Konversi & Rate */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_2px_12px_rgba(20,38,75,0.04)] flex flex-col justify-between gap-3 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Konversi &amp; Rate
                      </span>
                      <span className="w-8 h-8 rounded-xl bg-[#F59E0B]/10 text-[#F59E0B] dark:text-amber-400 flex items-center justify-center shrink-0">
                        <Target className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="flex items-end justify-between gap-2 min-w-0">
                      <div className="min-w-0">
                        <p className="text-lg sm:text-xl font-extrabold text-[#16B879] dark:text-emerald-400 font-mono tabular-nums truncate">
                          {totalConversions.toLocaleString('id-ID')}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1 truncate">
                          Rate {conversionRatePct.toFixed(2)}%
                        </p>
                      </div>
                      <svg viewBox="0 0 56 22" className="w-14 h-6 shrink-0" aria-hidden="true">
                        <polyline
                          fill="none"
                          stroke="#F59E0B"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={
                            totalConversions > 0
                              ? '2,18 14,15 24,11 36,12 46,6 54,4'
                              : '2,18 54,18'
                          }
                        />
                      </svg>
                    </div>
                  </div>

                  {/* CARD 6: Total Anggaran Terpakai */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_2px_12px_rgba(20,38,75,0.04)] flex flex-col justify-between gap-3 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Total Anggaran Terpakai
                      </span>
                      <span className="w-8 h-8 rounded-xl bg-[#1769FF]/10 text-[#1769FF] dark:text-blue-400 flex items-center justify-center shrink-0">
                        <ChartNoAxesCombined className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <p className="text-lg sm:text-xl font-extrabold text-[#14264B] dark:text-white font-mono tabular-nums truncate">
                        {formatMoney(totalSpent)}
                      </p>
                      <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            budgetUtilizationPct >= 85 ? 'bg-[#F59E0B]' : 'bg-[#1769FF]'
                          }`}
                          style={{ width: `${Math.max(totalSpent > 0 ? 4 : 0, Math.round(budgetUtilizationPct))}%` }}
                        />
                      </div>
                      <p className="text-[10.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                        Sisa {formatMoney(remainingBudgetPool)} ({budgetUtilizationPct.toFixed(0)}%)
                      </p>
                    </div>
                  </div>
                </div>
              </section>

              {dashboardAlertEnabled &&
                lowBalanceAlertConfig?.enabled &&
                (profile.advertiserBalance || 0) < lowBalanceAlertConfig.thresholdUsd && (
                  <div className="bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-2xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-200">
                      <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">Saldo Iklan di Bawah Batas Peringatan</p>
                        <p className="mt-0.5 opacity-90">
                          Advertising Balance Anda saat ini{' '}
                          <span className="font-mono font-bold tabular-nums">
                            {formatMoney(profile.advertiserBalance || 0)}
                          </span>{' '}
                          (batas alert:{' '}
                          <span className="font-mono font-bold tabular-nums">
                            {formatMoney(lowBalanceAlertConfig.thresholdUsd)}
                          </span>
                          ). Segera isi saldo agar kampanye tetap berjalan.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('billing')}
                      className="px-3.5 py-2 bg-[#F59E0B] hover:bg-amber-600 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
                    >
                      Top Up &amp; Atur Alert
                    </button>
                  </div>
                )}
              {campaignsAt80Pct.length > 0 && (
                <div className="bg-[#1769FF]/5 dark:bg-blue-950/35 border border-[#1769FF]/25 dark:border-blue-800 rounded-2xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-[#14264B] dark:text-blue-100">
                      <Bell className="w-4 h-4 text-[#1769FF] dark:text-blue-400 shrink-0" />
                      <span className="font-bold">
                        Peringatan Otomatis 80% Total Budget ({campaignsAt80Pct.length} Kampanye Aktif)
                      </span>
                    </div>
                    {browserPushPermission === 'default' && (
                      <button
                        type="button"
                        onClick={handleRequestBrowserPush}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white dark:bg-slate-900 border border-[#1769FF]/30 text-[#1769FF] dark:text-blue-300 text-[11px] font-semibold rounded-lg cursor-pointer"
                      >
                        <Bell className="w-3 h-3" />
                        <span>Aktifkan Push Browser</span>
                      </button>
                    )}
                    {browserPushPermission === 'granted' && (
                      <span className="text-[11px] font-medium text-[#16B879] dark:text-emerald-400">
                        Push Browser Aktif
                      </span>
                    )}
                  </div>

                  <div className="space-y-2">
                    {campaignsAt80Pct.map(({ campaign: c, pct }) => (
                      <div
                        key={c.id}
                        className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-[#14264B] dark:text-white truncate">
                            {c.name}{' '}
                            <span className="font-mono tabular-nums text-[#F59E0B]">
                              ({pct}% terpakai)
                            </span>
                          </p>
                          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                            Anggaran terpakai: {formatMoney(Number(c.spentBudget || 0))} / {formatMoney(Number(c.totalBudget || 0))}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={togglingCampaignId === c.id}
                            onClick={() => void handleToggleCampaignStatus(c)}
                            className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold rounded-lg cursor-pointer"
                          >
                            Jeda Kampanye
                          </button>
                          <button
                            type="button"
                            onClick={() => setTab('billing')}
                            className="px-2.5 py-1.5 bg-[#1769FF] hover:bg-[#1255CC] text-white text-[11px] font-semibold rounded-lg cursor-pointer"
                          >
                            Top Up
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleAcknowledgeBudgetAlert(c.id)}
                            aria-label={`Tutup alert ${c.name}`}
                            className="px-2 py-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white text-[11px] font-medium cursor-pointer"
                          >
                            Tutup
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {visibleHealthCampaigns.length > 0 && (
                <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 space-y-3">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-amber-950 dark:text-amber-100">
                      <Activity className="w-4 h-4 text-[#F59E0B] shrink-0" />
                      <span className="font-bold">
                        Campaign Health Alert: Bid / CPC Tidak Berubah &gt; 7 Hari ({visibleHealthCampaigns.length} Kampanye)
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-lg cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={allVisibleHealthSelected}
                          onChange={handleToggleSelectAllHealth}
                          className="accent-amber-600"
                        />
                        <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          Pilih Semua ({visibleHealthCampaigns.length})
                        </span>
                      </label>

                      <div className="inline-flex items-center gap-1 bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-lg px-2 py-1">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">Ubah %:</span>
                        <input
                          type="number"
                          step="1"
                          min={-90}
                          max={500}
                          value={bulkPercentDelta}
                          onChange={(e) => setBulkPercentDelta(e.target.value)}
                          aria-label="Persentase penyesuaian CPC massal"
                          className="w-14 px-1.5 py-0.5 text-[11px] font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={handleApplyBatchPercentageToSelected}
                          disabled={bulkOptimizingBusy}
                          className="px-2 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-semibold rounded cursor-pointer whitespace-nowrap"
                        >
                          Terapkan %
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={bulkOptimizingBusy || selectedVisibleHealthIds.length === 0}
                        onClick={handleBulkOptimizeHealthCampaigns}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-semibold rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        <span>
                          {bulkOptimizingBusy
                            ? 'Menyimpan...'
                            : `Simpan Optimasi Massal (${selectedVisibleHealthIds.length})`}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {visibleHealthCampaigns.map(({ campaign: c, daysSince }) => {
                      const isSelected = Boolean(selectedHealthCampaignIds[c.id]);
                      const rowBidValue =
                        bulkHealthBids[c.id] !== undefined
                          ? bulkHealthBids[c.id]
                          : Number(c.bidRate || 0).toFixed(2);
                      const rowResult = bulkHealthRowResults[c.id];
                      const minFloor = getMinBidFloor(c.pricingModel);
                      return (
                        <div
                          key={c.id}
                          className={`bg-white dark:bg-slate-900 border rounded-xl px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs transition-colors ${
                            rowResult && !rowResult.ok
                              ? 'border-red-300 dark:border-red-800'
                              : isSelected
                              ? 'border-blue-400 dark:border-blue-700'
                              : 'border-amber-200/80 dark:border-slate-800'
                          }`}
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setSelectedHealthCampaignIds((prev) => ({
                                  ...prev,
                                  [c.id]: checked,
                                }));
                                if (checked && bulkHealthBids[c.id] === undefined) {
                                  setBulkHealthBids((prev) => ({
                                    ...prev,
                                    [c.id]: Number(c.bidRate || 0).toFixed(2),
                                  }));
                                }
                              }}
                              aria-label={`Pilih kampanye ${c.name}`}
                              className="mt-1 accent-blue-600 shrink-0 cursor-pointer"
                            />
                            <div className="min-w-0">
                              <p className="font-bold text-[#14264B] dark:text-white truncate">
                                {c.name}{' '}
                                <span className="font-mono tabular-nums text-[#F59E0B]">
                                  ({daysSince} hari tanpa perubahan CPC)
                                </span>
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                                Bid saat ini: {c.pricingModel.toUpperCase()} {formatMoney(Number(c.bidRate || 0))} · Min ${minFloor.toFixed(2)}
                              </p>
                              {rowResult && !rowResult.ok && (
                                <p className="text-[11px] font-medium text-red-600 dark:text-red-400 mt-1">
                                  {rowResult.message}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0 pl-6 lg:pl-0">
                            <div className="inline-flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1">
                              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                {c.pricingModel.toUpperCase()} $
                              </span>
                              <input
                                type="number"
                                step="0.01"
                                min={minFloor}
                                value={rowBidValue}
                                disabled={bulkOptimizingBusy}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  setBulkHealthBids((prev) => ({ ...prev, [c.id]: nextVal }));
                                  setSelectedHealthCampaignIds((prev) =>
                                    prev[c.id] ? prev : { ...prev, [c.id]: true }
                                  );
                                  setBulkHealthRowResults((prev) => {
                                    if (!(c.id in prev)) return prev;
                                    const next = { ...prev };
                                    delete next[c.id];
                                    return next;
                                  });
                                }}
                                aria-label={`Bid CPC baru untuk ${c.name}`}
                                className="w-20 px-1.5 py-0.5 text-[11px] font-mono tabular-nums bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded text-slate-900 dark:text-white"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => handleEditCampaign(c, { focusCpc: true })}
                              className="px-3 py-1.5 bg-[#F59E0B] hover:bg-amber-600 text-white text-[11px] font-semibold rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              Optimalkan CPC
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDismissedHealthIds((prev) => ({ ...prev, [c.id]: true }))
                              }
                              className="px-2 py-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white text-[11px] font-medium cursor-pointer"
                            >
                              Tutup
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}

        {/* Campaigns Homepage View */}
        {parsedRoute.section === 'campaigns' && (
          <div className="space-y-6">
            {/* Campaign Performance Analytics & Daily Trends */}
            <AdvertiserPerformanceCharts
              campaigns={campaigns}
              loading={loading}
              onCreateCampaign={() => setTab('create')}
            />

            {/* Weekly Activity Heatmap (7 Days x 24 Hours) */}
            <WeeklyImpressionsHeatmap campaigns={campaigns} loading={loading} />

            {/* Advertiser Balance Management: Low Balance Threshold (Card A) + Quick Top Up Saldo (Card B) */}
            <QuickTopUpWidget
              userUid={profile.uid}
              currentBalanceUsd={profile.advertiserBalance || 0}
              usdRate={usdRate}
              recipientEmail={privateInfo?.email || firebaseUser.email || profile.email || ''}
              profileThreshold={profile.lowBalanceThreshold}
              profileAlertEnabled={profile.lowBalanceAlertEnabled}
              availableMethods={availableTopupMethods}
              alertConfig={lowBalanceAlertConfig}
              latestTopup={topups[0] || null}
              dashboardAlertEnabled={dashboardAlertEnabled}
              onDashboardAlertToggle={handleDashboardAlertToggle}
              topupCreating={topupCreating}
              onQuickTopUp={executeTopUp}
              onOpenFullBilling={() => setTab('billing')}
              onThresholdSaved={(cfg, smtpReady, nextSmtpStatus) => {
                setLowBalanceAlertConfig(cfg);
                setSmtpConfigured(smtpReady);
                if (nextSmtpStatus !== undefined) setSmtpStatus(nextSmtpStatus);
              }}
              onProfileRefreshed={async () => {
                await refreshAccount();
              }}
              onNotify={onNotify}
            />

            {/* ACTIVE CAMPAIGN OVERVIEW TABLE */}
            <section
              aria-label="Tabel Kampanye Aktif"
              className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-[0_2px_12px_rgba(20,38,75,0.04)] overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-[#14264B] dark:text-white">
                    Kampanye Aktif ({filteredCampaigns.length}
                    {hasActiveSearchFilter ? ` / ${campaigns.length}` : ''})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Daftar ringkas performa seluruh kampanye dengan pengurutan kolom &amp; kontrol cepat.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBulkCsvOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl cursor-pointer transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCampaignsCsv}
                    disabled={campaigns.length === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl cursor-pointer transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Ekspor CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      resetCampaignForm();
                      setTab('create');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#1769FF] hover:bg-[#1255CC] text-white text-xs font-semibold rounded-xl cursor-pointer shadow-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Buat Kampanye</span>
                  </button>
                </div>
              </div>

              {/* Search, Status & Date Range Controls */}
              <div className="px-5 py-3 bg-[#F7F9FE] dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                  <div className="md:col-span-5 relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari kampanye (nama, judul, URL, ID)..."
                      aria-label="Pencarian global kampanye"
                      className="w-full pl-9 pr-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 dark:text-slate-100 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1769FF]"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <select
                      value={statusFilter}
                      onChange={(e) =>
                        setStatusFilter(e.target.value as 'all' | AdCampaign['status'])
                      }
                      aria-label="Filter status kampanye"
                      className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 dark:text-slate-100 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1769FF]"
                    >
                      <option value="all">Semua Status</option>
                      <option value="active">Active</option>
                      <option value="paused">Paused</option>
                      <option value="pending_review">Pending Review</option>
                      <option value="completed">Completed</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </div>
                  <div className="md:col-span-2">
                    <input
                      type="date"
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                      title="Dari tanggal mulai"
                      aria-label="Dari tanggal"
                      className="w-full px-2.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 dark:text-slate-100 rounded-xl text-xs"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <input
                      type="date"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                      title="Sampai tanggal mulai"
                      aria-label="Sampai tanggal"
                      className="w-full px-2.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 dark:text-slate-100 rounded-xl text-xs"
                    />
                  </div>
                </div>
                {hasActiveSearchFilter && (
                  <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                      Menampilkan <strong>{filteredCampaigns.length}</strong> dari {campaigns.length} kampanye
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setStatusFilter('all');
                        setDateFrom('');
                        setDateTo('');
                      }}
                      className="font-semibold text-[#1769FF] hover:underline cursor-pointer"
                    >
                      Reset Filter
                    </button>
                  </div>
                )}
              </div>

              {!loading && (
                <CampaignDailyBudgetWarning
                  campaigns={campaigns}
                  togglingCampaignId={togglingCampaignId}
                  onTogglePauseResume={handleToggleCampaignStatus}
                />
              )}

              {loading ? (
                <div className="p-6">
                  <AdvertiserDashboardSkeleton />
                </div>
              ) : campaigns.length === 0 ? (
                <div className="p-10 text-center space-y-3">
                  <Megaphone className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                    Anda belum memiliki kampanye iklan.
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setBulkCsvOpen(true)}
                      className="px-4 py-2 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl cursor-pointer"
                    >
                      Import Massal CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        resetCampaignForm();
                        setTab('create');
                      }}
                      className="px-4 py-2 bg-[#1769FF] hover:bg-[#1255CC] text-white text-xs font-semibold rounded-xl cursor-pointer"
                    >
                      Buat Kampanye Pertama
                    </button>
                  </div>
                </div>
              ) : sortedCampaigns.length === 0 ? (
                <div className="p-10 text-center space-y-3">
                  <Search className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Tidak ada kampanye yang cocok dengan filter pencarian saat ini.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setStatusFilter('all');
                      setDateFrom('');
                      setDateTo('');
                    }}
                    className="px-4 py-2 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl cursor-pointer"
                  >
                    Reset Filter Pencarian
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs min-w-[1080px]">
                    <thead>
                      <tr className="bg-[#F7F9FE] dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                        <th className="py-3 px-4 font-semibold">
                          <button
                            type="button"
                            onClick={() => handleSortColumn('name')}
                            className="inline-flex items-center gap-1 hover:text-[#1769FF] cursor-pointer whitespace-nowrap"
                          >
                            <span>Campaign Name</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-3 px-3 font-semibold whitespace-nowrap">Campaign ID</th>
                        <th className="py-3 px-3 font-semibold whitespace-nowrap">Destination URL</th>
                        <th className="py-3 px-3 font-semibold">
                          <button
                            type="button"
                            onClick={() => handleSortColumn('status')}
                            className="inline-flex items-center gap-1 hover:text-[#1769FF] cursor-pointer whitespace-nowrap"
                          >
                            <span>Campaign Status</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-3 px-3 font-semibold text-right">
                          <button
                            type="button"
                            onClick={() => handleSortColumn('impressions')}
                            className="inline-flex items-center gap-1 hover:text-[#1769FF] cursor-pointer whitespace-nowrap"
                          >
                            <span>Impressions</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-3 px-3 font-semibold text-right">
                          <button
                            type="button"
                            onClick={() => handleSortColumn('validClicks')}
                            className="inline-flex items-center gap-1 hover:text-[#1769FF] cursor-pointer whitespace-nowrap"
                          >
                            <span>Valid Clicks</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-3 px-3 font-semibold text-right">
                          <button
                            type="button"
                            onClick={() => handleSortColumn('ctr')}
                            className="inline-flex items-center gap-1 hover:text-[#1769FF] cursor-pointer whitespace-nowrap"
                          >
                            <span>CTR</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-3 px-3 font-semibold text-right">
                          <button
                            type="button"
                            onClick={() => handleSortColumn('cpm')}
                            className="inline-flex items-center gap-1 hover:text-[#1769FF] cursor-pointer whitespace-nowrap"
                          >
                            <span>CPM</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-3 px-3 font-semibold text-right">
                          <button
                            type="button"
                            onClick={() => handleSortColumn('conversions')}
                            className="inline-flex items-center gap-1 hover:text-[#1769FF] cursor-pointer whitespace-nowrap"
                          >
                            <span>Conversions</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-3 px-3 font-semibold text-right">
                          <button
                            type="button"
                            onClick={() => handleSortColumn('spentBudget')}
                            className="inline-flex items-center gap-1 hover:text-[#1769FF] cursor-pointer whitespace-nowrap"
                          >
                            <span>Budget Spent</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-3 px-3 font-semibold text-right">
                          <button
                            type="button"
                            onClick={() => handleSortColumn('remainingBudget')}
                            className="inline-flex items-center gap-1 hover:text-[#1769FF] cursor-pointer whitespace-nowrap"
                          >
                            <span>Remaining Budget</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {sortedCampaigns.map((c) => {
                        const impressions = Number(c.impressions || 0);
                        const clicks = Number(c.validClicks || 0);
                        const conversions = Number(c.conversions || 0);
                        const ctr = impressions > 0 ? ((clicks / impressions) * 100).toFixed(2) : '0.00';
                        const spent = Number(c.spentBudget || 0);
                        const totalB = Number(c.totalBudget || 0);
                        const remainingB = Math.max(0, totalB - spent);
                        const cpm = impressions > 0 ? (spent / impressions) * 1000 : Number(c.bidRate || 0);
                        const totalPct = totalB > 0 ? Math.min(100, Math.round((spent / totalB) * 100)) : 0;
                        const dailyMetrics = estimateDailyBudgetUsage(c);
                        const canEditBidding = c.status !== 'rejected' && c.status !== 'completed';
                        const canToggleStatus = c.status === 'active' || c.status === 'paused';
                        const isActive = c.status === 'active';
                        const isToggling = togglingCampaignId === c.id;

                        return (
                          <tr
                            key={c.id}
                            className="hover:bg-[#F7F9FE]/80 dark:hover:bg-slate-800/60 transition-colors"
                          >
                            {/* Campaign Name */}
                            <td className="py-3 px-4 max-w-[230px]">
                              <div className="flex items-center gap-2.5 min-w-0">
                                {c.imageUrl ? (
                                  <img
                                    src={c.imageUrl}
                                    alt={c.title}
                                    referrerPolicy="no-referrer"
                                    className="w-10 h-8 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-800"
                                  />
                                ) : (
                                  <div className="w-10 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                                    <ImageIcon className="w-3.5 h-3.5 text-slate-400" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <p className="font-bold text-[#14264B] dark:text-white truncate">
                                    {c.name}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    {formatAdvertiserAdTypeLabel(c.adType)} · {c.pricingModel.toUpperCase()} {formatMoney(Number(c.bidRate || 0))}
                                    {c.maxBidCap !== undefined && c.maxBidCap !== null
                                      ? ` · Cap ${formatMoney(Number(c.maxBidCap))}`
                                      : ''}
                                  </p>
                                </div>
                              </div>
                            </td>

                            {/* Campaign ID */}
                            <td className="py-3 px-3 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => copyText(c.id, `ID ${c.id} disalin.`)}
                                title="Salin Campaign ID"
                                className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600 dark:text-slate-300 hover:text-[#1769FF] cursor-pointer"
                              >
                                <span>{c.id.length > 14 ? `${c.id.slice(0, 14)}…` : c.id}</span>
                                <Copy className="w-3 h-3 text-slate-400" />
                              </button>
                            </td>

                            {/* Destination URL */}
                            <td className="py-3 px-3 max-w-[175px]">
                              {c.destinationUrl ? (
                                <a
                                  href={c.destinationUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-mono text-[#1769FF] dark:text-blue-400 hover:underline max-w-full"
                                >
                                  <span className="truncate">{c.destinationUrl}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>

                            {/* Campaign Status */}
                            <td className="py-3 px-3 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                                    c.status === 'active'
                                      ? 'bg-[#16B879]/10 text-[#16B879] dark:text-emerald-400'
                                      : c.status === 'paused'
                                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                      : c.status === 'rejected'
                                      ? 'bg-[#EF4444]/10 text-[#EF4444]'
                                      : 'bg-[#F59E0B]/10 text-[#F59E0B]'
                                  }`}
                                >
                                  {c.status === 'active'
                                    ? 'Active'
                                    : c.status === 'paused'
                                    ? 'Paused'
                                    : c.status.replace('_', ' ')}
                                </span>
                                {canToggleStatus && (
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={isActive}
                                    aria-label={`Toggle status kampanye ${c.name}`}
                                    disabled={isToggling}
                                    onClick={() => void handleToggleCampaignStatus(c)}
                                    className={`relative inline-flex h-4.5 w-8 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                                      isActive ? 'bg-[#16B879]' : 'bg-slate-300 dark:bg-slate-700'
                                    }`}
                                  >
                                    <span
                                      className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                                        isActive ? 'translate-x-4' : 'translate-x-1'
                                      }`}
                                    />
                                  </button>
                                )}
                              </div>
                              {c.rejectionReason && (c.status === 'paused' || c.status === 'rejected') && (
                                <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-1 max-w-[180px] truncate" title={c.rejectionReason}>
                                  {c.rejectionReason}
                                </p>
                              )}
                            </td>

                            {/* Impressions */}
                            <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#14264B] dark:text-slate-100 whitespace-nowrap">
                              <p>{impressions.toLocaleString('id-ID')}</p>
                              {(Number(c.videoStarts || 0) > 0 || Number(c.interstitialCloses || 0) > 0 || Number(c.nativeEngagements || 0) > 0) && (
                                <p className="text-[10px] font-normal text-slate-400">
                                  {c.adType === 'video'
                                    ? `Play ${c.videoStarts || 0} · 25% ${c.quartile25Count || 0} · 50% ${c.quartile50Count || 0} · 75% ${c.quartile75Count || 0} · Fin ${c.videoCompletions || 0} · Skip ${c.videoSkips || 0}`
                                    : c.adType === 'interstitial'
                                    ? `Close ${c.interstitialCloses || 0}`
                                    : `Engage ${c.nativeEngagements || 0}`}
                                </p>
                              )}
                            </td>

                            {/* Valid Clicks */}
                            <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#14264B] dark:text-slate-100 whitespace-nowrap">
                              <p>{clicks.toLocaleString('id-ID')}</p>
                              {Number(c.invalidClicks || 0) > 0 && (
                                <p className="text-[10px] font-normal text-amber-600 dark:text-amber-400">
                                  Invalid {c.invalidClicks}
                                </p>
                              )}
                            </td>

                            {/* CTR */}
                            <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#16B879] dark:text-emerald-400 whitespace-nowrap">
                              {ctr}%
                            </td>

                            {/* CPM */}
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {formatMoney(cpm)}
                            </td>

                            {/* Conversions */}
                            <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#14264B] dark:text-slate-100 whitespace-nowrap">
                              {conversions.toLocaleString('id-ID')}
                            </td>

                            {/* Budget Spent */}
                            <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <p className="font-semibold text-[#14264B] dark:text-white">
                                {formatMoney(spent)}
                              </p>
                              <p
                                className={`text-[10px] ${
                                  totalPct >= 80
                                    ? 'text-[#F59E0B] font-bold'
                                    : 'text-slate-400 dark:text-slate-500'
                                }`}
                              >
                                {totalPct}% · Harian {dailyMetrics.dailyPct}%
                              </p>
                            </td>

                            {/* Remaining Budget */}
                            <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <p className="font-semibold text-slate-700 dark:text-slate-200">
                                {formatMoney(remainingB)}
                              </p>
                              <p className="text-[10px] text-slate-400">
                                Total {formatMoney(totalB)}
                              </p>
                            </td>

                            {/* Actions */}
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setPreviewCampaign(c)}
                                  title="View details / Pratinjau Iklan"
                                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReportFocusCampaignId(c.id);
                                    setTab('reports');
                                  }}
                                  title="View performance"
                                  className="p-1.5 rounded-lg border border-[#1769FF]/25 hover:bg-[#1769FF]/10 text-[#1769FF] dark:text-blue-400 cursor-pointer"
                                >
                                  <BarChart3 className="w-3.5 h-3.5" />
                                </button>
                                {canToggleStatus && (
                                  <button
                                    type="button"
                                    disabled={isToggling}
                                    onClick={() => void handleToggleCampaignStatus(c)}
                                    title={isActive ? 'Pause Kampanye' : 'Resume Kampanye'}
                                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                                  >
                                    {isActive ? (
                                      <Pause className="w-3.5 h-3.5" />
                                    ) : (
                                      <Play className="w-3.5 h-3.5 text-[#16B879]" />
                                    )}
                                  </button>
                                )}
                                {canEditBidding && (
                                  <button
                                    type="button"
                                    onClick={() => handleEditCampaign(c)}
                                    title="Edit Kampanye"
                                    className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-[#1769FF] cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => goSubPath(`campaigns/${encodeURIComponent(c.id)}`)}
                                  title="Detail Campaign"
                                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDuplicateCampaign(c)}
                                  title="Duplikasi Campaign (Draft)"
                                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-blue-600 cursor-pointer"
                                >
                                  <CopyPlus className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setInvoiceCampaign(c)}
                                  title="Invoice"
                                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-[#1769FF] dark:text-blue-400 cursor-pointer"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await deleteAdCampaignDoc(c.id);
                                      void recordActivityLog({
                                        type: 'campaign_status',
                                        title: `Kampanye Dihapus: ${c.name}`,
                                        description: `Kampanye "${c.name}" dihapus oleh advertiser.`,
                                        status: 'deleted',
                                        relatedId: c.id,
                                      });
                                      await loadCampaigns();
                                      onNotify('info', 'Kampanye dihapus.');
                                    } catch (err: any) {
                                      onNotify('error', err?.message || 'Gagal menghapus kampanye.');
                                    }
                                  }}
                                  title="Hapus"
                                  className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-[#EF4444] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Real Publisher Delivery Breakdown from Neon PostgreSQL */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Website Publisher Penerima Iklan
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Domain publisher nyata dan halaman monetisasi yang menayangkan kampanye aktif Anda (viewable &ge; 1 detik).
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {deliveryBreakdown.length} domain tercatat
                </span>
              </div>
              {deliveryBreakdown.length === 0 ? (
                <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
                  Belum ada penayangan terverifikasi di website publisher. Penayangan tercatat setelah iklan terlihat di viewport minimal 1 detik.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                        <th className="py-2.5 px-4">Domain Publisher / Sumber</th>
                        <th className="py-2.5 px-4">Tipe Penempatan</th>
                        <th className="py-2.5 px-4 text-right">Impressions Valid</th>
                        <th className="py-2.5 px-4 text-right">Clicks Valid</th>
                        <th className="py-2.5 px-4 text-right">Pemakaian Saldo</th>
                        <th className="py-2.5 px-4 text-right">Aktivitas Terakhir</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {deliveryBreakdown.map((row, idx) => (
                        <tr key={`${row.websiteDomain}-${row.sourceType}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-4 font-mono text-slate-800 dark:text-slate-200">
                            {row.websiteDomain || 'direct-link-gate'}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-[11px] uppercase text-slate-600 dark:text-slate-300">
                            {row.sourceType === 'direct_link_gate' ? 'Direct Link Gate' : 'Publisher Website Slot'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {Number(row.validImpressions || 0).toLocaleString('id-ID')}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {Number(row.validClicks || 0).toLocaleString('id-ID')}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                            {formatMoney(Number(row.spentUsd || 0))}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {row.lastServedAt ? new Date(row.lastServedAt).toLocaleString('id-ID') : '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* Create / Clone / Edit Campaign Tab + Live Multi-Device Preview */}
        {(parsedRoute.section === 'create' || parsedRoute.section === 'campaign_edit') && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                {editingCampaignId
                  ? 'Edit & Optimalkan Kampanye Iklan'
                  : cloningFromName
                  ? 'Clone Kampanye untuk A/B Testing'
                  : 'Buat Kampanye'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Konfigurasikan materi kreatif, format iklan, target audiens, serta batas anggaran harian &amp; total kampanye Anda.
              </p>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form onSubmit={handleCreateCampaign} className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    {editingCampaignId
                      ? 'Edit & Optimalkan Kampanye Iklan'
                      : cloningFromName
                      ? 'Clone Kampanye untuk A/B Testing'
                      : 'Buat Kampanye Iklan Baru'}
                  </h2>
                  {cloningFromName && (
                    <p className="text-xs text-blue-700 dark:text-blue-400 mt-0.5">
                      Menyalin konfigurasi dari &ldquo;{cloningFromName}&rdquo; — sesuaikan copy iklan, banner, atau bid untuk A/B testing.
                    </p>
                  )}
                </div>
                {(editingCampaignId || cloningFromName) && (
                  <button
                    type="button"
                    onClick={() => {
                      resetCampaignForm();
                      if (editingCampaignId) setTab('campaigns');
                    }}
                    className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {editingCampaignId ? 'Batal Edit' : 'Reset Form'}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Kampanye *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Promo Produk Q4"
                    className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Objective Kampanye</label>
                  <select
                    value={campaignObjective}
                    onChange={(e) => setCampaignObjective(e.target.value as CampaignObjective)}
                    className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="traffic">Website Traffic</option>
                    <option value="awareness">Brand Awareness</option>
                    <option value="conversions">Conversions / Sales</option>
                    <option value="leads">Lead Generation</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Jenis &amp; Format Iklan</label>
                  <select
                    value={adType}
                    onChange={(e) => setAdType(e.target.value as AdType)}
                    className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="banner">Display / Banner Ads</option>
                    <option value="display">Display Ads</option>
                    <option value="responsive">Responsive Ads (Otomatis Menyesuaikan Ruang)</option>
                    <option value="interstitial">Interstitial Ads</option>
                    <option value="native">Native Ads</option>
                    <option value="in_article">In-Article Ads (Di Antara Paragraf Artikel)</option>
                    <option value="in_feed">In-Feed Ads (Di Antara Daftar Artikel)</option>
                    <option value="video">Video Ads</option>
                    <option value="image">Image Ads</option>
                    <option value="text">Text Ads</option>
                    <option value="sponsored_link">Sponsored Link</option>
                    {platformSettings.popupAdsEnabled && <option value="popup">Pop-up Ads</option>}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Ukuran Banner / Slot</label>
                  <select
                    value={bannerSize}
                    onChange={(e) => setBannerSize(e.target.value as BannerSize)}
                    className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="300x250">300x250 (Medium Rectangle)</option>
                    <option value="336x280">336x280 (Large Rectangle)</option>
                    <option value="728x90">728x90 (Leaderboard)</option>
                    <option value="970x90">970x90 (Large Leaderboard)</option>
                    <option value="970x250">970x250 (Billboard)</option>
                    <option value="320x50">320x50 (Mobile Banner)</option>
                    <option value="320x100">320x100 (Large Mobile Banner)</option>
                    <option value="300x600">300x600 (Half Page)</option>
                    <option value="160x600">160x600 (Wide Skyscraper)</option>
                    <option value="468x60">468x60 (Banner)</option>
                    <option value="responsive">Responsive (Otomatis)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Judul Iklan *</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Diskon Hosting Cloud 50%"
                    className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Destination URL *</label>
                  <input
                    type="text"
                    required
                    value={destinationUrl}
                    onChange={(e) => setDestinationUrl(e.target.value)}
                    placeholder="https://bisnisanda.com/promo"
                    className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Teks Tombol CTA</label>
                  <input
                    type="text"
                    value={callToAction}
                    onChange={(e) => setCallToAction(e.target.value)}
                    placeholder="Kunjungi Sekarang / Daftar Gratis"
                    className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                  />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      URL Video Ads (Auto 9:16 &amp; 16:9 · MP4/WebM/MOV)
                    </label>
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Maks. 500 MB {videoWidth > 0 && videoHeight > 0 ? `· ${videoWidth}×${videoHeight}` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={videoUrl}
                      onChange={(e) => setVideoUrl(e.target.value)}
                      placeholder="https://...blob.vercel-storage.com/video.mp4"
                      className="flex-1 min-w-0 px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                    />
                    <label
                      className={`inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 ${
                        uploadingCreative !== null ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        {uploadingCreative === 'video'
                          ? `Mengunggah ${videoUploadState.progress}%`
                          : 'Upload Video'}
                      </span>
                      <input
                        type="file"
                        accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                        disabled={uploadingCreative !== null}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.currentTarget.value = '';
                          if (f) void handleCreativeFileUpload(f, 'video');
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {videoUploadState.status !== 'idle' && (
                    <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex items-start gap-2">
                          <Film className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                              {videoUploadState.filename || 'Video Iklan'}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {formatVideoFileSize(videoUploadState.sizeBytes)} •{' '}
                              {videoUploadState.status === 'uploading' && (
                                <span className="text-blue-600 dark:text-blue-400 font-semibold">
                                  Mengunggah ({videoUploadState.progress}%)
                                </span>
                              )}
                              {videoUploadState.status === 'done' && (
                                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                  Selesai (100%)
                                </span>
                              )}
                              {videoUploadState.status === 'canceled' && (
                                <span className="text-amber-600 dark:text-amber-400 font-semibold">
                                  Dibatalkan
                                </span>
                              )}
                              {videoUploadState.status === 'error' && (
                                <span className="text-rose-600 dark:text-rose-400 font-semibold">
                                  Gagal
                                </span>
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {videoUploadState.status === 'uploading' && (
                            <button
                              type="button"
                              onClick={handleCancelVideoUpload}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-300 dark:border-rose-700 text-[11px] font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Batalkan
                            </button>
                          )}
                          {(videoUploadState.status === 'error' || videoUploadState.status === 'canceled') &&
                            lastVideoFileRef.current && (
                              <button
                                type="button"
                                onClick={handleRetryVideoUpload}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1769FF] text-white text-[11px] font-semibold hover:bg-blue-700"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                Coba Lagi
                              </button>
                            )}
                        </div>
                      </div>

                      {(videoUploadState.status === 'uploading' || videoUploadState.status === 'done') && (
                        <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                          <div
                            className={`h-full transition-all duration-200 ${
                              videoUploadState.status === 'done' ? 'bg-emerald-500' : 'bg-[#1769FF]'
                            }`}
                            style={{ width: `${Math.max(2, videoUploadState.progress)}%` }}
                          />
                        </div>
                      )}

                      {videoUploadState.error && (
                        <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                          {videoUploadState.error}
                        </p>
                      )}

                      {(videoUploadState.previewUrl || videoUrl.trim()) && (
                        <div className="pt-1">
                          <video
                            src={videoUploadState.previewUrl || videoUrl.trim()}
                            autoPlay
                            playsInline
                            onLoadedMetadata={(e) => {
                              const el = e.currentTarget;
                              if (el.videoWidth > 0) setVideoWidth(el.videoWidth);
                              if (el.videoHeight > 0) setVideoHeight(el.videoHeight);
                              if (Number.isFinite(el.duration) && el.duration > 0) {
                                setVideoDurationSec(Math.round(el.duration));
                              }
                            }}
                            className="w-full max-h-44 rounded-lg bg-black object-contain border border-slate-200 dark:border-slate-700"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {uploadedVideos.length > 0 && (
                    <div className="pt-1">
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Pilih dari Video Terunggah ({uploadedVideos.length})
                      </label>
                      <select
                        value={
                          uploadedVideos.some((v) => v.blobUrl === videoUrl.trim())
                            ? videoUrl.trim()
                            : ''
                        }
                        onChange={(e) => {
                          const selectedUrl = e.target.value;
                          if (!selectedUrl) return;
                          const matched = uploadedVideos.find((v) => v.blobUrl === selectedUrl);
                          setVideoUrl(selectedUrl);
                          if (matched) {
                            setVideoUploadState({
                              status: 'done',
                              progress: 100,
                              filename: matched.originalFilename || matched.pathname.split('/').pop() || 'Video Terunggah',
                              sizeBytes: matched.sizeBytes,
                              error: '',
                              previewUrl: matched.blobUrl,
                            });
                          }
                        }}
                        className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs"
                      >
                        <option value="">-- Pilih video yang pernah diunggah --</option>
                        {uploadedVideos.map((vid) => (
                          <option key={vid.id || vid.blobUrl} value={vid.blobUrl}>
                            {vid.originalFilename || vid.pathname.split('/').pop() || vid.blobUrl} ({formatVideoFileSize(vid.sizeBytes)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>

              {(adType === 'video' || adType === 'interstitial' || adType === 'native') && (
                <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Skip Video (detik)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="60"
                        value={skipAfterSeconds}
                        onChange={(e) => setSkipAfterSeconds(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Tutup / Close (detik)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="60"
                        value={closeAfterSeconds}
                        onChange={(e) => setCloseAfterSeconds(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Orientasi Video Interstitial
                      </label>
                      <select
                        value={videoOrientation}
                        onChange={(e) => setVideoOrientation(e.target.value as 'auto' | 'portrait' | 'landscape')}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                      >
                        <option value="auto">Auto (Deteksi Rasio Video)</option>
                        <option value="portrait">Portrait (9:16)</option>
                        <option value="landscape">Landscape (16:9)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Durasi Native (detik)
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="120"
                        value={displayDurationSeconds}
                        onChange={(e) => setDisplayDurationSeconds(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
                      />
                    </div>
                  </div>
                  {(adType === 'video' || videoUrl.trim()) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1 border-t border-slate-200 dark:border-slate-700">
                      <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={allowCloseButton}
                          onChange={(e) => setAllowCloseButton(e.target.checked)}
                        />
                        <span>Izinkan tombol Close (X) setelah timer selesai (YouTube-Style Interstitial)</span>
                      </label>
                      {videoDurationSec > 0 && (
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          Terdeteksi: {videoWidth}×{videoHeight} · {videoDurationSec}s
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Deskripsi Iklan</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Penawaran singkat dan jelas untuk pengunjung..."
                  className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">URL Gambar / Poster (Opsional)</label>
                  <input
                    type="text"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="https://... atau upload file di samping"
                    className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="inline-flex items-center gap-2 px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                    <ImageIcon className="w-4 h-4" />
                    <span>{uploadingCreative === 'image' ? 'Mengunggah Gambar...' : 'Upload Gambar Kreatif (Max 80MB)'}</span>
                    <input type="file" accept="image/*" disabled={uploadingCreative !== null} onChange={handleImageUpload} className="hidden" />
                  </label>
                </div>
              </div>

              <div ref={bidOptimizationSectionRef} className="space-y-3">
                {optimizingCpcCampaignId && optimizingCpcCampaignId === editingCampaignId && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-950 dark:text-amber-100">
                    <Activity className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
                    <p>
                      <span className="font-bold">Mode Optimasi CPC / Bid:</span>{' '}
                      Sesuaikan Bid Rate, Model Harga, Max Bid Cap, atau strategi bidding di bawah, lalu klik <span className="font-semibold">Simpan Perubahan Kampanye</span>.
                    </p>
                  </div>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Model Harga</label>
                    <select
                      value={pricingModel}
                      onChange={(e) => setPricingModel(e.target.value as PricingModel)}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="cpm">CPM (Per 1K Impresi)</option>
                      <option value="cpc">CPC (Per Klik Valid)</option>
                      <option value="vcpm">vCPM (Viewable CPM)</option>
                      <option value="cpa">CPA (Per Konversi)</option>
                      <option value="fixed">Fixed Placement</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Bid Rate (USD) · Min ${getMinBidFloor(pricingModel).toFixed(2)}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={bidRate}
                      onChange={(e) => setBidRate(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Max Bid Cap (USD)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={maxBidCap}
                      onChange={(e) => setMaxBidCap(e.target.value)}
                      placeholder="Opsional"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Bid Adjustment (%)</label>
                    <input
                      type="number"
                      step="1"
                      min="-90"
                      max="500"
                      value={bidAdjustmentPct}
                      onChange={(e) => setBidAdjustmentPct(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Daily Budget (USD)</label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      required
                      value={dailyBudget}
                      onChange={(e) => setDailyBudget(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Total Budget (USD)</label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      required
                      value={totalBudget}
                      onChange={(e) => setTotalBudget(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Automated Bidding Strategy Setting */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Automated Bidding Strategy
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setBiddingStrategy('manual_cpc')}
                    className={`p-3.5 rounded-lg border text-left transition-all cursor-pointer ${
                      biddingStrategy === 'manual_cpc'
                        ? 'border-blue-700 bg-blue-50/70 dark:bg-blue-950/50 ring-1 ring-blue-700'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <p className="text-xs font-bold text-slate-900 dark:text-white">Manual CPC</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                      Kendalikan batas maksimal biaya bid secara tetap sesuai nominal Bid Rate Anda.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBiddingStrategy('auto_optimize_conversions')}
                    className={`p-3.5 rounded-lg border text-left transition-all cursor-pointer ${
                      biddingStrategy === 'auto_optimize_conversions'
                        ? 'border-blue-700 bg-blue-50/70 dark:bg-blue-950/50 ring-1 ring-blue-700'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <p className="text-xs font-bold text-slate-900 dark:text-white">
                      Auto-Optimize for Conversions
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                      Sesuaikan penawaran otomatis untuk memaksimalkan klik valid dan konversi terbaik.
                    </p>
                  </button>
                </div>
              </div>

              {/* Geo-Targeting Rules */}
              <GeoTargetingSelector
                mode={geoTargetingMode}
                selectedCountries={geoTargetCountries}
                onModeChange={setGeoTargetingMode}
                onCountriesChange={setGeoTargetCountries}
              />

              {/* Advanced Device, OS, Browser, Language & Schedule Targeting */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 bg-slate-50/60 dark:bg-slate-800/30">
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Targeting Lanjutan (Perangkat, Bahasa, Kategori &amp; Jadwal)
                </p>
                <div className="flex flex-wrap gap-3 text-xs">
                  {(['desktop', 'mobile', 'tablet'] as const).map((dev) => {
                    const checked = targetDevices.includes(dev);
                    return (
                      <label key={dev} className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setTargetDevices((prev) =>
                              e.target.checked
                                ? Array.from(new Set([...prev, dev]))
                                : prev.filter((d) => d !== dev)
                            )
                          }
                        />
                        <span className="capitalize font-medium text-slate-700 dark:text-slate-200">{dev}</span>
                      </label>
                    );
                  })}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Target Wilayah / Kota (pisahkan koma)
                    </label>
                    <input
                      type="text"
                      value={targetRegionsText}
                      onChange={(e) => setTargetRegionsText(e.target.value)}
                      placeholder="Jakarta, Surabaya, Singapore"
                      className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Target Bahasa (pisahkan koma)
                    </label>
                    <input
                      type="text"
                      value={targetLanguagesText}
                      onChange={(e) => setTargetLanguagesText(e.target.value)}
                      placeholder="id, en, ms"
                      className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Target OS (pisahkan koma)
                    </label>
                    <input
                      type="text"
                      value={targetOSText}
                      onChange={(e) => setTargetOSText(e.target.value)}
                      placeholder="Android, iOS, Windows, macOS"
                      className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Target Browser (pisahkan koma)
                    </label>
                    <input
                      type="text"
                      value={targetBrowsersText}
                      onChange={(e) => setTargetBrowsersText(e.target.value)}
                      placeholder="Chrome, Safari, Firefox, Edge"
                      className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Kategori Website Publisher (pisahkan koma)
                    </label>
                    <input
                      type="text"
                      value={targetCategoriesText}
                      onChange={(e) => setTargetCategoriesText(e.target.value)}
                      placeholder="Teknologi & SaaS, Keuangan & Bisnis"
                      className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Segmen Audiens &amp; Jadwal Tayang
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={audienceSegmentsText}
                        onChange={(e) => setAudienceSegmentsText(e.target.value)}
                        placeholder="Tech Buyers, SaaS"
                        className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
                      />
                      <input
                        type="text"
                        value={adSchedule}
                        onChange={(e) => setAdSchedule(e.target.value)}
                        placeholder="24/7 atau 08:00-22:00"
                        className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Tanggal Mulai</label>
                  <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Tanggal Berakhir (Opsional)</label>
                  <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm" />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                {submitting
                  ? 'Menyimpan Kampanye...'
                  : editingCampaignId
                  ? 'Simpan Perubahan Kampanye'
                  : cloningFromName
                  ? 'Ajukan Kampanye Clone (A/B Test)'
                  : 'Ajukan Kampanye Iklan'}
              </button>
            </form>

            {/* Live Multi-Device Creative Preview */}
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 lg:sticky lg:top-6">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Pratinjau Kreatif Real-Time
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {formatAdvertiserAdTypeLabel(adType)} · {bannerSize} · {campaignObjective.toUpperCase()}
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setLivePreviewDevice('desktop')}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded cursor-pointer ${
                      livePreviewDevice === 'desktop'
                        ? 'bg-white dark:bg-slate-900 font-bold text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Monitor className="w-3 h-3" />
                    <span>Desktop</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLivePreviewDevice('mobile')}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded cursor-pointer ${
                      livePreviewDevice === 'mobile'
                        ? 'bg-white dark:bg-slate-900 font-bold text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Smartphone className="w-3 h-3" />
                    <span>Mobile</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLivePreviewDevice('responsive')}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded cursor-pointer ${
                      livePreviewDevice === 'responsive'
                        ? 'bg-white dark:bg-slate-900 font-bold text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Tablet className="w-3 h-3" />
                    <span>Resp</span>
                  </button>
                </div>
              </div>

              <div className="bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex justify-center">
                <div
                  className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden shadow-xs transition-all ${
                    livePreviewDevice === 'mobile'
                      ? 'w-full max-w-[300px]'
                      : livePreviewDevice === 'responsive'
                      ? 'w-full max-w-[420px]'
                      : 'w-full'
                  }`}
                >
                  <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-[10px] font-mono text-slate-500">
                    <span>{livePreviewDevice === 'mobile' ? 'm.publisher.site' : 'publisher-network.site'}</span>
                    <span>Shortlinku Ads</span>
                  </div>
                  <div className="p-3 space-y-2.5">
                    {adType === 'video' || videoUrl.trim() ? (() => {
                      const previewLandscape =
                        videoOrientation === 'landscape' ||
                        (videoOrientation === 'auto' && videoWidth > 0 && videoHeight > 0 && videoWidth > videoHeight);
                      return (
                      <div className="relative rounded-xl overflow-hidden bg-slate-950 p-3 flex flex-col items-center">
                        {imageUrl.trim() && (
                          <img
                            src={imageUrl.trim()}
                            alt=""
                            aria-hidden="true"
                            referrerPolicy="no-referrer"
                            className="absolute inset-0 w-full h-full object-cover blur-xl opacity-35 scale-110 pointer-events-none"
                          />
                        )}
                        <div className="relative z-10 w-full flex items-center justify-between text-[10px] font-mono text-slate-200 mb-2">
                          <span>{previewLandscape ? '16:9 Landscape' : '9:16 Portrait'} Video Interstitial</span>
                          <span className="px-2 py-0.5 rounded bg-slate-900/90 border border-white/15">
                            Skip {skipAfterSeconds || 5}d{allowCloseButton ? ` · ✕ ${closeAfterSeconds || 5}d` : ''}
                          </span>
                        </div>
                        <div
                          className={`relative z-10 bg-black rounded-lg overflow-hidden border border-white/15 shadow-xl flex flex-col justify-between ${
                            previewLandscape ? 'w-full aspect-video' : 'aspect-[9/16] w-[180px]'
                          }`}
                        >
                          {videoUrl.trim() ? (
                            <video
                              src={videoUrl.trim()}
                              poster={imageUrl.trim() || undefined}
                              autoPlay
                              playsInline
                              onLoadedMetadata={(e) => {
                                const el = e.currentTarget;
                                if (el.videoWidth > 0) setVideoWidth(el.videoWidth);
                                if (el.videoHeight > 0) setVideoHeight(el.videoHeight);
                                if (Number.isFinite(el.duration) && el.duration > 0) {
                                  setVideoDurationSec(Math.round(el.duration));
                                }
                              }}
                              className="w-full h-full object-contain bg-black"
                            />
                          ) : imageUrl.trim() ? (
                            <img
                              src={imageUrl.trim()}
                              alt={title || 'Video Ad Preview'}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-contain bg-black"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center p-3 text-center bg-gradient-to-b from-slate-900 to-blue-950 text-white">
                              <span className="text-[11px] font-bold line-clamp-3">
                                {title.trim() || (previewLandscape ? 'Video Landscape 16:9' : 'Video Portrait 9:16')}
                              </span>
                            </div>
                          )}
                          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/70 to-transparent p-2.5 text-white space-y-1">
                            <p className="text-[11px] font-bold line-clamp-1">
                              {title.trim() || 'Judul Video Iklan'}
                            </p>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[9px] text-slate-300">Ads by Shortlinku</span>
                              <span className="px-2 py-0.5 bg-[#1769FF] rounded text-[9px] font-semibold shrink-0">
                                {callToAction.trim() || 'Kunjungi'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                      );
                    })() : adType === 'interstitial' ? (
                      <div className="bg-slate-950/90 p-3 rounded-xl text-white space-y-2">
                        <div className="flex items-center justify-between text-[10px] font-mono text-slate-300">
                          <span>FULLSCREEN INTERSTITIAL</span>
                          <span>Tutup {closeAfterSeconds || 5}d</span>
                        </div>
                        <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white rounded-lg overflow-hidden border border-slate-700">
                          {imageUrl.trim() ? (
                            <img
                              src={imageUrl.trim()}
                              alt={title || 'Interstitial Preview'}
                              referrerPolicy="no-referrer"
                              className="w-full h-32 object-cover"
                            />
                          ) : (
                            <div className="w-full h-24 bg-gradient-to-br from-blue-700 to-slate-900 text-white p-3 flex items-end">
                              <p className="text-xs font-bold line-clamp-2">{title.trim() || 'Judul Interstitial'}</p>
                            </div>
                          )}
                          <div className="p-2.5 flex items-center justify-between gap-2">
                            <span className="text-[10px] text-slate-500">Ads by Shortlinku</span>
                            <span className="px-2.5 py-1 bg-[#1769FF] text-white text-[10px] font-semibold rounded">
                              {callToAction.trim() || 'Kunjungi'}
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        {imageUrl.trim() ? (
                          <div className="w-full rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/50 flex items-center justify-center p-2 overflow-hidden">
                            <img
                              src={imageUrl.trim()}
                              alt={title || 'Ad Preview'}
                              referrerPolicy="no-referrer"
                              className="max-w-full max-h-40 object-contain"
                            />
                          </div>
                        ) : (
                          <div className="w-full h-28 rounded bg-gradient-to-br from-slate-900 via-blue-900 to-blue-700 text-white p-3.5 flex flex-col justify-between">
                            <span className="text-[10px] font-mono uppercase text-blue-200">
                              Sponsored · {formatAdvertiserAdTypeLabel(adType)} ({bannerSize})
                            </span>
                            <p className="text-sm font-bold line-clamp-2">
                              {title.trim() || 'Judul Kampanye Iklan Anda'}
                            </p>
                          </div>
                        )}
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                            <span className="font-semibold text-amber-700 dark:text-amber-400">Sponsored</span>
                            <span>·</span>
                            <span>{formatAdvertiserAdTypeLabel(adType)}</span>
                          </div>
                          <p className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">
                            {title.trim() || 'Diskon Layanan & Promo Spesial'}
                          </p>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                            {description.trim() || 'Deskripsi singkat iklan Anda akan muncul di slot publisher terverifikasi.'}
                          </p>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                          <span className="text-[10px] font-mono text-slate-500 truncate">
                            Ads by Shortlinku · {destinationUrl.trim() || 'https://bisnisanda.com'}
                          </span>
                          <span className="px-2.5 py-1 bg-blue-700 text-white text-[11px] font-semibold rounded shrink-0">
                            {callToAction.trim() || 'Kunjungi'}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1 font-mono">
                <p>Model: {pricingModel.toUpperCase()} @ {formatMoney(Number(bidRate || 0))}</p>
                <p>Budget: {formatMoney(Number(dailyBudget || 0))}/hr · Total {formatMoney(Number(totalBudget || 0))}</p>
                <p>Perangkat: {targetDevices.join(', ') || 'all'}</p>
              </div>
            </div>
          </div>
          </div>
        )}

        {/* Analytics Hub Header + Segmented Tabs */}
        {parsedRoute.section === 'analytics' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1.5 inline-flex flex-wrap gap-1">
            {[
              { id: 'overview', label: 'Ringkasan', sub: 'analytics' },
              { id: 'campaigns', label: 'Performa Campaign', sub: 'analytics/campaigns' },
              { id: 'traffic', label: 'Kualitas Trafik', sub: 'analytics/traffic' },
              { id: 'conversions', label: 'Tracking Konversi', sub: 'analytics/conversions' },
            ].map((st) => {
              const active = parsedRoute.subTab === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => goSubPath(st.sub)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Ad Conversion Tracking Tab (inside Analytics hub) */}
        {parsedRoute.section === 'analytics' && parsedRoute.subTab === 'conversions' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Tracking Konversi</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Pasang pixel pelacakan pasca-klik untuk mengukur pembelian, lead, dan registrasi secara akurat.
              </p>
            </div>
            <AdConversionTrackingTab campaigns={campaigns} onNotify={onNotify} />
          </div>
        )}

        {/* Saldo & Wallet / Top-Up Saldo / Riwayat Transaksi */}
        {(parsedRoute.section === 'wallet' || parsedRoute.section === 'topup' || parsedRoute.section === 'transactions') && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                  {parsedRoute.section === 'topup'
                    ? 'Top-Up Saldo Iklan'
                    : parsedRoute.section === 'transactions'
                    ? 'Riwayat Transaksi & Ledger'
                    : 'Saldo & Wallet'}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {parsedRoute.section === 'topup'
                    ? 'Buat invoice top-up saldo iklan melalui metode pembayaran resmi yang aktif.'
                    : parsedRoute.section === 'transactions'
                    ? 'Catatan historis top-up, pemakaian anggaran campaign, dan mutasi saldo Advertiser.'
                    : 'Pantau saldo iklan tersedia, invoice pembayaran, dan peringatan saldo rendah. Saldo iklan digunakan khusus untuk campaign.'}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1 inline-flex gap-1 self-start">
                <button
                  type="button"
                  onClick={() => setTab('wallet')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    parsedRoute.section === 'wallet'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Saldo &amp; Wallet
                </button>
                <button
                  type="button"
                  onClick={() => setTab('topup')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    parsedRoute.section === 'topup'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Top-Up Saldo
                </button>
                <button
                  type="button"
                  onClick={() => setTab('transactions')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    parsedRoute.section === 'transactions'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Riwayat Transaksi
                </button>
              </div>
            </div>
            {parsedRoute.section === 'wallet' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400 font-semibold">
                    Saldo Tersedia
                  </p>
                  <p className="mt-2 text-2xl font-mono font-bold tabular-nums text-blue-600 dark:text-blue-400">
                    {formatMoney(profile.advertiserBalance || 0)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Khusus untuk belanja campaign iklan Shortlinku
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400 font-semibold">
                    Top-Up Menunggu
                  </p>
                  <p className="mt-2 text-2xl font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400">
                    {formatMoney(
                      topups
                        .filter((t) => String(t.status || '').toLowerCase() === 'pending')
                        .reduce((acc, t) => acc + Math.max(0, Number(t.amountUsd || 0)), 0)
                    )}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {topups.filter((t) => String(t.status || '').toLowerCase() === 'pending').length} invoice pending
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400 font-semibold">
                    Total Belanja Iklan
                  </p>
                  <p className="mt-2 text-2xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatMoney(
                      campaigns.reduce((acc, c) => acc + Math.max(0, Number(c.spentBudget || 0)), 0)
                    )}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Akumulasi seluruh campaign Anda
                  </p>
                </div>
              </div>
            )}
            <div className={parsedRoute.section === 'transactions' ? 'hidden' : 'grid grid-cols-1 lg:grid-cols-12 gap-6'}>
              {/* Self-Service Top-Up Card */}
              <form
                onSubmit={handleCreateTopup}
                className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center">
                      <Wallet className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">Top Up Saldo Iklan</h2>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Minimal {formatIdr(minTopupIdr)} · Maks {formatIdr(maxTopupIdr)} · Kurs 1 USD = {formatIdr(usdRate)}
                      </p>
                    </div>
                  </div>
                  <div className="text-right space-y-1">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Saldo Saat Ini</p>
                    <p className="text-lg font-bold font-mono text-slate-900 dark:text-white tabular-nums">
                      {formatMoney(profile.advertiserBalance || 0)}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      Promo Credit: {formatMoney(profile.promoCreditBalance || 0)}
                    </p>
                    {platformSettings.advertiserBalanceWithdrawEnabled !== false && (
                      <button
                        type="button"
                        onClick={() => {
                          setRefundAmount('');
                          setRefundReason('');
                          setRefundModalOpen(true);
                        }}
                        className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 dark:border-slate-700 rounded text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Ajukan Refund Saldo
                      </button>
                    )}
                  </div>
                </div>

                {/* Preset Nominals */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    1. Pilih Nominal Top Up
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    {TOPUP_PRESETS_IDR.map((preset) => {
                      const active = Number(topupCustomInput) === preset.amountIdr;
                      const outOfBounds = preset.amountIdr < minTopupIdr || preset.amountIdr > maxTopupIdr;
                      return (
                        <button
                          key={preset.amountIdr}
                          type="button"
                          disabled={outOfBounds}
                          onClick={() => {
                            setTopupAmountIdr(preset.amountIdr);
                            setTopupCustomInput(String(preset.amountIdr));
                          }}
                          className={`px-3 py-2.5 rounded-lg border text-xs font-bold transition-all text-center ${
                            outOfBounds
                              ? 'border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-slate-400 cursor-not-allowed opacity-50'
                              : active
                              ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 shadow-xs cursor-pointer'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 cursor-pointer'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom Nominal + USD Conversion Preview */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Atau Nominal Custom (IDR, Min {formatIdr(minTopupIdr)})
                    </label>
                    <input
                      type="number"
                      min={minTopupIdr}
                      max={maxTopupIdr}
                      step={1000}
                      required
                      value={topupCustomInput}
                      onChange={(e) => {
                        setTopupCustomInput(e.target.value);
                        setTopupAmountIdr(Number(e.target.value) || 0);
                      }}
                      className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
                    />
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg px-4 py-2.5 flex flex-col justify-center">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Estimasi Saldo Iklan Diterima</span>
                    <span className="text-base font-bold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                      +{formatUsdClean(computedTopupUsd)} USD
                    </span>
                  </div>
                </div>

                {/* Payment Methods */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    2. Pilih Metode Pembayaran
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {availableTopupMethods.map((m) => {
                      const active = topupMethod === m.id;
                      const Icon =
                        m.id === 'midtrans'
                          ? QrCode
                          : m.id === 'xendit'
                          ? CreditCard
                          : m.id === 'bank_transfer'
                          ? Building2
                          : Globe;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => handleSelectTopupMethod(m.id)}
                          className={`p-3 rounded-lg border text-left transition-all cursor-pointer flex items-start gap-2.5 ${
                            active
                              ? 'border-blue-700 bg-blue-50/70 dark:bg-blue-950/50 ring-1 ring-blue-700'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                        >
                          <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${active ? 'text-blue-700 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'}`} />
                          <div>
                            <p className="text-xs font-bold text-slate-900 dark:text-white">{m.name}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">{m.description}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Channel Selection */}
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    3. Pilih Kanal / Rekening Tujuan ({activeMethodConfig.name})
                  </label>
                  {topupMethod === 'bank_transfer' ? (
                    <div className="space-y-2">
                      {configuredBankAccounts.map((acc) => {
                        const channelVal = formatBankTransferChannel(acc);
                        const isSelected = selectedBankAccount?.id === acc.id;
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => setTopupChannel(channelVal)}
                            className={`w-full p-3 rounded-lg border text-left transition-all cursor-pointer flex items-center justify-between gap-3 ${
                              isSelected
                                ? 'border-blue-700 bg-blue-50/70 dark:bg-blue-950/50 ring-1 ring-blue-700'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900 dark:text-white">{acc.bankName}</p>
                              <p className="text-xs font-mono font-semibold text-blue-700 dark:text-blue-400 tabular-nums mt-0.5">
                                {acc.accountNumber}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                Penerima: <span className="font-medium text-slate-700 dark:text-slate-300">{acc.accountHolder}</span>
                              </p>
                            </div>
                            <span
                              className={`shrink-0 text-[11px] font-semibold ${
                                isSelected ? 'text-blue-700 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {isSelected ? 'Dipilih' : 'Pilih'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <select
                      value={topupChannel}
                      onChange={(e) => setTopupChannel(e.target.value)}
                      className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
                    >
                      {activeMethodConfig.channels.map((ch) => (
                        <option key={ch} value={ch}>
                          {ch}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {(topupTransferInstructions || topupAdminFeePct > 0 || topupPaymentDeadlineHours > 0) && (
                  <div className="p-3 rounded-lg border border-blue-200 dark:border-blue-900/70 bg-blue-50/50 dark:bg-blue-950/30 text-[11px] text-slate-700 dark:text-slate-300 space-y-1">
                    {topupTransferInstructions && <p>{topupTransferInstructions}</p>}
                    <p className="font-mono text-slate-600 dark:text-slate-400">
                      Tenggat pembayaran: {topupPaymentDeadlineHours} jam
                      {topupAdminFeePct > 0 ? ` · Biaya admin: ${topupAdminFeePct}%` : ''}
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={topupCreating || Number(topupCustomInput) < minTopupIdr || Number(topupCustomInput) > maxTopupIdr}
                  className="w-full py-2.5 px-5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer transition-colors"
                >
                  {topupCreating
                    ? 'Membuat Invoice Pembayaran...'
                    : `Buat Invoice Top Up (${formatIdr(Number(topupCustomInput || 0))})`}
                </button>
              </form>

              {/* Top-Up & Campaign Invoices Summary */}
              <div className="lg:col-span-5 space-y-6">
                {/* Top-Up History */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <CreditCard className="w-5 h-5 text-blue-700 dark:text-blue-400" />
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">Riwayat Top-Up Saldo ({topups.length})</h2>
                    </div>
                  </div>

                  {topups.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Belum ada transaksi top-up saldo. Pilih nominal &amp; metode di sebelah kiri untuk membuat invoice pembayaran.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto pr-1">
                      {topups.map((tp) => (
                        <div key={tp.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900 dark:text-white font-mono">{formatIdr(tp.amountIdr)}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  tp.status === 'paid'
                                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                    : tp.status === 'rejected'
                                    ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                                    : tp.status === 'awaiting_verification'
                                    ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                                    : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                                }`}
                              >
                                {tp.status.replace('_', ' ')}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {tp.method.toUpperCase()} · {tp.channel}
                            </p>
                            <p className="text-[11px] text-slate-400 dark:text-slate-500 font-mono">
                              +{formatUsdClean(tp.amountUsd)} · {new Date(tp.createdAt).toLocaleDateString('id-ID')}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmRefCode(tp.referenceCode || '');
                              setActiveTopupModal(tp);
                            }}
                            className="shrink-0 px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md text-[11px] font-semibold text-blue-700 dark:text-blue-400 cursor-pointer"
                          >
                            {tp.status === 'pending' ? 'Bayar / Konfirmasi' : 'Invoice'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Campaign Invoices */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="w-5 h-5 text-slate-700 dark:text-slate-300" />
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">Invoice Kampanye</h2>
                  </div>
                  {campaigns.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">Belum ada invoice kampanye.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {campaigns.map((c) => (
                        <div key={c.id} className="py-2.5 flex items-center justify-between text-xs">
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white">{c.name}</p>
                            <p className="text-slate-500 dark:text-slate-400 font-mono">
                              Budget: ${Number(c.totalBudget).toFixed(2)} ({formatIdr(c.totalBudget * usdRate)})
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setInvoiceCampaign(c)}
                            className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline font-semibold cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Invoice</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <LowBalanceAlertCard
              userUid={profile.uid}
              currentBalanceUsd={profile.advertiserBalance || 0}
              defaultEmail={privateInfo?.email || firebaseUser.email || profile.email || ''}
              profileThreshold={profile.lowBalanceThreshold}
              profileAlertEnabled={profile.lowBalanceAlertEnabled}
              alertConfig={lowBalanceAlertConfig}
              smtpConfigured={smtpConfigured}
              smtpStatus={smtpStatus}
              loadingConfig={loadingAlertConfig}
              onConfigUpdated={(cfg, smtpReady, nextSmtpStatus) => {
                setLowBalanceAlertConfig(cfg);
                setSmtpConfigured(smtpReady);
                if (nextSmtpStatus !== undefined) setSmtpStatus(nextSmtpStatus);
              }}
              onProfileSaved={async () => {
                await refreshAccount();
              }}
              onNotify={onNotify}
            />

            {/* Wallet Ledger Mutasi Advertiser */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Buku Besar Wallet Ledger ({ledger.length})
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Catatan historis top-up, belanja iklan, promo credit, dan refund saldo advertiser.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={ledger.length === 0}
                    onClick={() =>
                      downloadCsvFile(
                        'advertiser-wallet-ledger.csv',
                        ['Waktu', 'Tipe', 'Nominal USD', 'Saldo Akhir USD', 'Status', 'Keterangan'],
                        ledger.map((t) => [
                          t.createdAt,
                          t.type,
                          Number(t.amountUsd || 0).toFixed(4),
                          Number(t.balanceAfterUsd || 0).toFixed(4),
                          t.status,
                          t.description,
                        ])
                      )
                    }
                    className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 cursor-pointer"
                  >
                    CSV
                  </button>
                  <button
                    type="button"
                    disabled={ledger.length === 0}
                    onClick={() =>
                      downloadExcelFile(
                        'advertiser-wallet-ledger.xls',
                        'Wallet Ledger',
                        ['Waktu', 'Tipe', 'Nominal USD', 'Saldo Akhir USD', 'Status', 'Keterangan'],
                        ledger.map((t) => [
                          t.createdAt,
                          t.type,
                          Number(t.amountUsd || 0).toFixed(4),
                          Number(t.balanceAfterUsd || 0).toFixed(4),
                          t.status,
                          t.description,
                        ])
                      )
                    }
                    className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 cursor-pointer"
                  >
                    Excel
                  </button>
                  <button
                    type="button"
                    disabled={ledger.length === 0}
                    onClick={() =>
                      exportPrintablePdfReport(
                        'Wallet Ledger Advertiser — Shortlinku',
                        `Akun: ${profile.fullName} (@${profile.username})`,
                        ['Waktu', 'Tipe', 'Nominal', 'Saldo Akhir', 'Status', 'Keterangan'],
                        ledger.map((t) => [
                          new Date(t.createdAt).toLocaleString('id-ID'),
                          t.type,
                          formatMoney(t.amountUsd),
                          formatMoney(t.balanceAfterUsd),
                          t.status,
                          t.description,
                        ])
                      )
                    }
                    className="px-2.5 py-1.5 bg-slate-900 dark:bg-blue-700 text-white rounded-lg text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    PDF
                  </button>
                </div>
              </div>
              {ledger.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
                  Belum ada mutasi ledger tercatat pada akun Advertiser ini.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                        <th className="py-2.5 px-4">Waktu</th>
                        <th className="py-2.5 px-4">Tipe</th>
                        <th className="py-2.5 px-4">Keterangan</th>
                        <th className="py-2.5 px-4 text-right">Nominal</th>
                        <th className="py-2.5 px-4 text-right">Saldo Akhir</th>
                        <th className="py-2.5 px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {ledger.slice(0, 40).map((t) => (
                        <tr key={t.id}>
                          <td className="py-2.5 px-4 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                            {new Date(t.createdAt).toLocaleString('id-ID')}
                          </td>
                          <td className="py-2.5 px-4 font-mono uppercase text-slate-700 dark:text-slate-300">
                            {t.type.replace('_', ' ')}
                          </td>
                          <td className="py-2.5 px-4 text-slate-800 dark:text-slate-200">{t.description}</td>
                          <td
                            className={`py-2.5 px-4 text-right font-mono tabular-nums font-bold ${
                              t.amountUsd >= 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-700 dark:text-red-400'
                            }`}
                          >
                            {t.amountUsd >= 0 ? '+' : ''}
                            {formatMoney(t.amountUsd)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {formatMoney(t.balanceAfterUsd)}
                          </td>
                          <td className="py-2.5 px-4 font-mono uppercase text-slate-600 dark:text-slate-300">
                            {t.status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Reports / Analytics Overview & Campaigns Tab */}
        {parsedRoute.section === 'analytics' && (parsedRoute.subTab === 'overview' || parsedRoute.subTab === 'campaigns') && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                {parsedRoute.subTab === 'campaigns' ? 'Performa Campaign' : 'Statistik & Analytics'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Analisis tren impresi, klik valid, CTR, konversi, dan ekspor data performa campaign Anda.
              </p>
            </div>
            <CampaignAnalyticsD3 campaigns={campaigns} />
            <AdvertiserReportsTab
              profile={profile}
              campaigns={campaigns}
              topups={topups}
              ledger={ledger}
              initialCampaignId={reportFocusCampaignId}
            />
          </div>
        )}

        {/* Traffic Quality & Fraud Protection Report (inside Analytics hub) */}
        {parsedRoute.section === 'analytics' && parsedRoute.subTab === 'traffic' && (
          <AdvertiserTrafficQualityTab onNotify={onNotify} />
        )}

        {/* Media Library & Detail */}
        {(parsedRoute.section === 'media' || parsedRoute.section === 'media_detail') && (
          <AdvertiserCenterMediaLibrary
            campaigns={campaigns}
            selectedMediaId={parsedRoute.section === 'media_detail' ? parsedRoute.entityId : undefined}
            onOpenMediaDetail={(mediaId) => goSubPath(`media/${encodeURIComponent(mediaId)}`)}
            onBackToList={() => goSubPath('media')}
            onNotify={onNotify}
          />
        )}

        {/* Target Audiens Presets */}
        {parsedRoute.section === 'audience' && (
          <AdvertiserCenterAudience onNotify={onNotify} />
        )}

        {/* Profil Advertiser */}
        {parsedRoute.section === 'profile' && (
          <div className="space-y-6 max-w-3xl">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Profil Advertiser</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Identitas akun Advertiser yang terhubung dengan autentikasi Firebase dan Neon PostgreSQL.
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
                {profile.avatarUrl && !avatarLoadError ? (
                  <img
                    src={profile.avatarUrl}
                    alt={profile.fullName}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-blue-600 text-white text-xl font-bold flex items-center justify-center">
                    {(profile.fullName || profile.username || 'A').charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h2 data-no-translate="true" className="text-lg font-bold text-slate-900 dark:text-white truncate">
                      {profile.fullName}
                    </h2>
                    <VerificationBadge user={profile} size="sm" />
                  </div>
                  <p data-no-translate="true" className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    @{profile.username}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('settings')}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer self-start sm:self-center"
                >
                  Ubah Pengaturan
                </button>
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Email Akun</dt>
                  <dd className="mt-1 font-semibold text-slate-900 dark:text-white break-all">
                    {privateInfo?.email || firebaseUser?.email || profile.email || '-'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Peran Workspace</dt>
                  <dd className="mt-1 font-mono uppercase font-semibold text-slate-900 dark:text-white">
                    {profile.role || 'advertiser'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Saldo Iklan Saat Ini</dt>
                  <dd className="mt-1 font-mono tabular-nums font-bold text-blue-600 dark:text-blue-400">
                    {formatMoney(profile.advertiserBalance || 0)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">ID Pengguna (UID)</dt>
                  <dd className="mt-1 font-mono text-[11px] text-slate-700 dark:text-slate-300 break-all">
                    {profile.uid}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}

        {/* Settings Hub Header + Segmented Tabs */}
        {parsedRoute.section === 'settings' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1.5 inline-flex flex-wrap gap-1">
            {[
              { id: 'general', label: 'Umum & Keamanan', sub: 'settings' },
              { id: 'webhooks', label: 'Webhooks', sub: 'settings/webhooks' },
              { id: 'premium', label: 'Premium', sub: 'settings/premium' },
              { id: 'activity-log', label: 'Log Aktivitas', sub: 'settings/activity-log' },
            ].map((st) => {
              const active = parsedRoute.subTab === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => goSubPath(st.sub)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Webhooks Tab (inside Settings hub) */}
        {parsedRoute.section === 'settings' && parsedRoute.subTab === 'webhooks' && (
          <AdvertiserWebhooksTab onNotify={onNotify} />
        )}

        {/* Activity Log Tab (inside Settings hub) */}
        {parsedRoute.section === 'settings' && parsedRoute.subTab === 'activity-log' && (
          <AdvertiserActivityLogTab
            uid={profile.uid}
            campaigns={campaigns}
            topups={topups}
          />
        )}

        {/* Full Notifications Center Tab */}
        {tab === 'notifications' && (
          <div className="space-y-6 max-w-3xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Semua Notifikasi Advertiser</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Status kampanye, Campaign Health Alert, pembaruan CPC/Bid, saldo, top-up, dan pengumuman Admin.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {unreadNotifCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleMarkAllNotificationsRead()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-950 text-blue-700 dark:text-blue-300 text-xs font-semibold cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>Tandai Semua Dibaca ({unreadNotifCount})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleOpenAdvertiserNotifSettings}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>Pengaturan</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: `Semua (${allAdvertiserNotifications.length})` },
                  { id: 'unread', label: `Belum Dibaca (${unreadNotifCount})` },
                  { id: 'campaign', label: 'Kampanye & CPC' },
                  { id: 'payment', label: 'Saldo & Pembayaran' },
                  { id: 'warning', label: 'Peringatan & Sistem' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setNotifFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    notifFilter === f.id
                      ? 'bg-slate-900 dark:bg-blue-600 text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {(() => {
              const filteredAdvNotifs = allAdvertiserNotifications.filter((n) => {
                if (notifFilter === 'unread') return !n.isRead;
                const hay = `${n.category || ''} ${n.type} ${n.title} ${n.message}`.toLowerCase();
                if (notifFilter === 'campaign') return n.type === 'campaign' || hay.includes('kampanye') || hay.includes('cpc') || hay.includes('bid') || hay.includes('budget');
                if (notifFilter === 'payment') return n.type === 'payment' || hay.includes('saldo') || hay.includes('top up') || hay.includes('top-up') || hay.includes('invoice');
                if (notifFilter === 'warning') return n.type === 'warning' || n.type === 'announcement' || n.type === 'maintenance' || n.type === 'system';
                return true;
              });

              if (filteredAdvNotifs.length === 0) {
                return (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    {notifFilter === 'unread' ? 'Semua notifikasi telah dibaca.' : 'Belum ada notifikasi pada kategori ini.'}
                  </div>
                );
              }

              return (
                <div className="space-y-3">
                  {filteredAdvNotifs.map((n) => {
                    const { Icon, badgeClass, label } = getNotificationVisualMeta(n);
                    const fullFormatted = formatUserDateTime(n.createdAt, advDateTimePrefs);
                    return (
                      <div
                        key={n.id}
                        className={`border rounded-xl p-4 sm:p-5 flex items-start justify-between gap-4 transition-colors ${
                          !n.isRead
                            ? 'bg-blue-50/45 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900/60'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={async () => {
                            if (!n.isRead) await handleMarkNotificationRead(n);
                            handleSelectAdvertiserNotification(n);
                          }}
                          className="flex items-start gap-3 text-left flex-1 min-w-0 cursor-pointer"
                        >
                          <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${badgeClass}`}>
                            <Icon className="w-[18px] h-[18px]" />
                          </div>
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex items-center flex-wrap gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="font-semibold text-slate-700 dark:text-slate-300">{label}</span>
                              <span>·</span>
                              <time dateTime={n.createdAt} title={fullFormatted}>
                                {formatRelativeNotificationTime(n.createdAt)}
                              </time>
                              <span>({fullFormatted})</span>
                              {!n.isRead && <span className="w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0" />}
                            </div>
                            <p className="text-sm font-bold text-slate-900 dark:text-white">{n.title}</p>
                            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{n.message}</p>
                          </div>
                        </button>
                        {!n.isRead && (
                          <button
                            type="button"
                            onClick={() => void handleMarkNotificationRead(n)}
                            className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer shrink-0"
                          >
                            Tandai Dibaca
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        )}

        {/* Premium Membership Tab (inside Settings hub) */}
        {parsedRoute.section === 'settings' && parsedRoute.subTab === 'premium' && (
          <PublisherPremiumTab
            roleContext="advertiser"
            profile={profile}
            onRefresh={async () => {
              await refreshAccount({ keepInDashboard: true });
              await loadCampaigns();
            }}
            onNotify={onNotify}
          />
        )}

        {/* Support Center Tab (Help Hub) */}
        {parsedRoute.section === 'help' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                  Support Center Advertiser
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Gunakan Support Tickets untuk kendala kampanye/top-up formal atau Live Chat untuk komunikasi langsung real-time dengan Customer Support.
                </p>
              </div>
              <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 self-start">
                <button
                  type="button"
                  onClick={() => setAdvSupportChannel('tickets')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    advSupportChannel === 'tickets'
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <LifeBuoy className="w-3.5 h-3.5" />
                  <span>Support Tickets ({tickets.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAdvSupportChannel('live_chat')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    advSupportChannel === 'live_chat'
                      ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Headphones className="w-3.5 h-3.5" />
                  <span>Live Chat Support</span>
                </button>
              </div>
            </div>

            {advSupportChannel === 'live_chat' ? (
              <LiveChatWorkspace profile={profile} roleLabel="Advertiser" onNotify={onNotify} />
            ) : (
              <>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!ticketSubject.trim() || !ticketMessage.trim()) return;
                    setSubmittingTicket(true);
                    try {
                      await createSupportTicketDoc(profile.uid, {
                        subject: ticketSubject.trim(),
                        category: ticketCategory,
                        priority: ticketPriority,
                        message: ticketMessage.trim(),
                        attachments: ticketAttachments,
                      });
                      setTicketSubject('');
                      setTicketMessage('');
                      setTicketAttachments([]);
                      setTicketPriority('medium');
                      await loadCampaigns();
                      onNotify('success', 'Tiket dukungan berhasil dikirim. Tim Support akan segera merespons.');
                    } catch (err: any) {
                      onNotify('error', err?.message || 'Gagal mengirim tiket dukungan.');
                    } finally {
                      setSubmittingTicket(false);
                    }
                  }}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-w-2xl"
                >
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">Buat Tiket Bantuan Baru</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Subjek Tiket *</label>
                      <input
                        type="text"
                        required
                        value={ticketSubject}
                        onChange={(e) => setTicketSubject(e.target.value)}
                        placeholder="Contoh: Verifikasi top up atau pertanyaan review iklan"
                        className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Prioritas</label>
                      <select
                        value={ticketPriority}
                        onChange={(e) => setTicketPriority(e.target.value as 'low' | 'medium' | 'high' | 'urgent')}
                        className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="urgent">Urgent</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kategori</label>
                    <select
                      value={ticketCategory}
                      onChange={(e) => setTicketCategory(e.target.value)}
                      className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="Kampanye & Iklan">Kampanye &amp; Iklan</option>
                      <option value="Top Up & Invoice">Top Up &amp; Invoice</option>
                      <option value="Tracking Konversi">Tracking Konversi</option>
                      <option value="Keamanan Akun">Keamanan Akun</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Pesan Detail *</label>
                    <textarea
                      rows={3}
                      required
                      value={ticketMessage}
                      onChange={(e) => setTicketMessage(e.target.value)}
                      placeholder="Jelaskan kendala atau pertanyaan Anda secara rinci..."
                      className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                      <Paperclip className="w-3.5 h-3.5" />
                      <span>{uploadingTicketAtt ? 'Mengunggah...' : 'Lampirkan File / Bukti Transfer'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,application/pdf,text/plain"
                        disabled={uploadingTicketAtt}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          setUploadingTicketAtt(true);
                          try {
                            const att = await uploadSupportAttachment(file);
                            setTicketAttachments((prev) => [...prev.slice(0, 4), att]);
                            onNotify('info', `Lampiran "${att.name}" siap dikirim.`);
                          } catch (err: any) {
                            onNotify('error', err?.message || 'Gagal mengunggah lampiran.');
                          } finally {
                            setUploadingTicketAtt(false);
                          }
                        }}
                        className="hidden"
                      />
                    </label>
                    {ticketAttachments.map((att) => (
                      <span
                        key={att.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200"
                      >
                        <span className="truncate max-w-[160px]">{att.name}</span>
                        <button
                          type="button"
                          onClick={() => setTicketAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                          className="hover:text-red-600 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <button
                    type="submit"
                    disabled={submittingTicket}
                    className="px-5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    {submittingTicket ? 'Mengirim...' : 'Kirim Tiket Bantuan'}
                  </button>
                </form>

                <div className="space-y-4">
                  {tickets.length === 0 ? (
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-xs text-slate-500">
                      Belum ada tiket dukungan yang dibuat.
                    </div>
                  ) : (
                    tickets.map((t) => {
                      const isClosed = t.status === 'closed' || t.status === 'resolved';
                      return (
                        <div
                          key={t.id}
                          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono font-bold text-slate-700 dark:text-slate-300">
                                  {t.ticketCode || t.id.slice(-6).toUpperCase()}
                                </span>
                                <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t.subject}</h3>
                              </div>
                              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                                {t.category || 'Umum'} · {new Date(t.createdAt).toLocaleString('id-ID')}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-xs font-mono font-bold uppercase ${
                                  isClosed
                                    ? 'text-slate-500'
                                    : t.status === 'answered' || t.status === 'waiting_user'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-amber-700 dark:text-amber-400'
                                }`}
                              >
                                {t.status}
                              </span>
                              <button
                                type="button"
                                disabled={advTicketStatusBusyId === t.id}
                                onClick={async () => {
                                  setAdvTicketStatusBusyId(t.id);
                                  try {
                                    const nextStatus = isClosed ? 'open' : 'closed';
                                    const updated = await updateSupportTicketStatus(t.id, nextStatus);
                                    setTickets((prev) =>
                                      prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
                                    );
                                    onNotify(
                                      'info',
                                      nextStatus === 'closed' ? 'Tiket ditutup.' : 'Tiket dibuka kembali.'
                                    );
                                  } catch (err: any) {
                                    onNotify('error', err?.message || 'Gagal memperbarui status tiket.');
                                  } finally {
                                    setAdvTicketStatusBusyId(null);
                                  }
                                }}
                                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                              >
                                {isClosed ? 'Buka Kembali' : 'Tutup Tiket'}
                              </button>
                            </div>
                          </div>
                          <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{t.message}</p>
                          {Array.isArray(t.attachments) && t.attachments.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {t.attachments.map((att) =>
                                att.mimeType?.startsWith('image/') ? (
                                  <a
                                    key={att.id}
                                    href={att.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="block rounded border border-slate-200 dark:border-slate-700 overflow-hidden max-w-[140px]"
                                  >
                                    <img src={att.url} alt={att.name} className="max-h-20 w-auto object-cover" />
                                  </a>
                                ) : (
                                  <a
                                    key={att.id}
                                    href={att.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] hover:underline"
                                  >
                                    <FileText className="w-3 h-3" />
                                    <span>{att.name}</span>
                                  </a>
                                )
                              )}
                            </div>
                          )}
                          {t.adminReply && (
                            <div className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-lg p-3 text-xs text-blue-950 dark:text-blue-100">
                              <p className="font-bold mb-0.5">Balasan Admin:</p>
                              <p>{t.adminReply}</p>
                            </div>
                          )}
                          <SupportLiveChatPanel
                            ticket={t}
                            targetUserId={profile.uid}
                            onRefresh={loadCampaigns}
                            onTicketUpdated={(updated) =>
                              setTickets((prev) =>
                                prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
                              )
                            }
                            onNotify={onNotify}
                          />
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* Pengaturan Akun Advertiser Tab (General & Security inside Settings hub) */}
        {parsedRoute.section === 'settings' && parsedRoute.subTab === 'general' && (
          <AdvertiserAccountSettingsTab
            profile={profile}
            privateInfo={privateInfo}
            onRefresh={async (opts) => {
              await refreshAccount({
                keepInDashboard:
                  opts?.keepInDashboard ?? profile.deletionStatus === 'pending_deletion',
              });
              await loadCampaigns();
            }}
            onNotify={onNotify}
            onLogoutAll={async () => {
              if (auth.currentUser) {
                try {
                  const idToken = await auth.currentUser.getIdToken();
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
              onNavigate('landing');
            }}
          />
        )}
        {/* In-shell 404 Not Found for invalid /advertiser/* routes */}
        {parsedRoute.section === 'not_found' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-4 max-w-lg mx-auto">
            <p className="text-3xl font-mono font-bold text-slate-900 dark:text-white">404</p>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">
              Halaman Advertiser Tidak Ditemukan
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Alamat yang Anda buka tidak tersedia di Advertiser Center atau ID campaign/media tidak valid.
            </p>
            <button
              type="button"
              onClick={() => setTab('dashboard')}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Dashboard</span>
            </button>
          </div>
        )}
            </>
          )}
      </main>
      </div>

      {/* Top-Up Payment Instruction & Invoice Modal */}
      {activeTopupModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-lg w-full p-6 space-y-4 my-auto">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Invoice Top-Up Saldo Shortlinku
                </h3>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  INV-{activeTopupModal.id.toUpperCase()}
                </p>
              </div>
              <span
                className={`px-2 py-1 rounded text-[11px] font-bold uppercase ${
                  activeTopupModal.status === 'paid'
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                    : activeTopupModal.status === 'rejected'
                    ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                    : activeTopupModal.status === 'awaiting_verification'
                    ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                    : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                }`}
              >
                {activeTopupModal.status.replace('_', ' ')}
              </span>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg p-4 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Nominal Pembayaran</span>
                <span className="font-bold font-mono text-slate-900 dark:text-white">{formatIdr(activeTopupModal.amountIdr)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Kredit Saldo Iklan</span>
                <span className="font-bold font-mono text-emerald-700 dark:text-emerald-400">+{formatUsdClean(activeTopupModal.amountUsd)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Metode &amp; Kanal</span>
                <span className="font-semibold text-slate-900 dark:text-white text-right">
                  {activeTopupModal.method.toUpperCase()} · {activeTopupModal.channel}
                </span>
              </div>
            </div>

            {/* QRIS or VA/Account Payment Instructions */}
            {activeTopupModal.paymentCode && (
              <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-4 space-y-3">
                {activeTopupModal.paymentCode.startsWith('000201') ? (
                  <div className="flex flex-col items-center text-center space-y-2">
                    <p className="text-xs font-bold text-slate-900 dark:text-white">Scan QRIS (GoPay, OVO, DANA, ShopeePay, Mobile Banking)</p>
                    <div className="p-3 bg-white border border-slate-200 rounded-lg inline-block">
                      <QRCodeSVG value={activeTopupModal.paymentCode} size={172} />
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText(activeTopupModal.paymentCode || '', 'String QRIS disalin.')}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Salin String QRIS</span>
                    </button>
                  </div>
                ) : activeTopupModal.paymentCode.startsWith('https://') ? (
                  <div className="space-y-2 text-center">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Link pembayaran payment gateway siap dibuka:
                    </p>
                    <a
                      href={activeTopupModal.paymentCode}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 text-white text-xs font-semibold rounded-lg"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Buka Halaman Pembayaran</span>
                    </a>
                  </div>
                ) : activeTopupModal.method === 'bank_transfer' && parseBankTransferPaymentCode(activeTopupModal.paymentCode) ? (
                  (() => {
                    const bankInfo = parseBankTransferPaymentCode(activeTopupModal.paymentCode)!;
                    return (
                      <div className="space-y-2.5 text-xs">
                        <p className="font-bold text-slate-900 dark:text-white">
                          Detail Rekening Tujuan Transfer Bank:
                        </p>
                        <div className="bg-slate-100 dark:bg-slate-800 rounded-lg p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-500 dark:text-slate-400">Nama Bank</span>
                            <span className="font-bold text-slate-900 dark:text-white">{bankInfo.bankName}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-500 dark:text-slate-400">Nomor Rekening</span>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-sm text-blue-700 dark:text-blue-400 tabular-nums">
                                {bankInfo.accountNumber}
                              </span>
                              <button
                                type="button"
                                onClick={() => copyText(bankInfo.accountNumber, 'Nomor rekening bank disalin.')}
                                className="inline-flex items-center gap-1 px-2 py-1 bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded text-[11px] font-semibold text-slate-700 dark:text-slate-100 cursor-pointer"
                              >
                                <Copy className="w-3 h-3" />
                                <span>Salin</span>
                              </button>
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-500 dark:text-slate-400">Nama Penerima</span>
                            <span className="font-semibold text-slate-900 dark:text-white">{bankInfo.accountHolder}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Nomor Virtual Account / Rekening / Tujuan Pembayaran:
                    </p>
                    <div className="flex items-center justify-between gap-2 bg-slate-100 dark:bg-slate-800 rounded-md px-3 py-2">
                      <span className="text-sm font-mono font-bold text-slate-900 dark:text-white break-all">
                        {activeTopupModal.paymentCode}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText(activeTopupModal.paymentCode || '', 'Nomor pembayaran disalin.')}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-1 bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded text-[11px] font-semibold text-slate-700 dark:text-slate-100 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Salin</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Self-service Confirmation State */}
            {activeTopupModal.status === 'pending' && (
              <form onSubmit={handleConfirmTopupPayment} className="bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-lg p-4 space-y-3">
                <p className="text-xs font-bold text-blue-900 dark:text-blue-200">
                  Sudah menyelesaikan transfer / pembayaran?
                </p>
                <input
                  type="text"
                  required
                  value={confirmRefCode}
                  onChange={(e) => setConfirmRefCode(e.target.value)}
                  placeholder="Masukkan No. Referensi / Nama Pengirim / ID PayPal"
                  className="w-full px-3 py-2 border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs font-mono"
                />
                <button
                  type="submit"
                  disabled={confirmingPayment}
                  className="w-full py-2 px-4 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {confirmingPayment ? 'Mengirim Konfirmasi...' : 'Saya Sudah Membayar (Ajukan Verifikasi)'}
                </button>
              </form>
            )}

            {activeTopupModal.status === 'awaiting_verification' && (
              <div className="bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-lg p-3.5 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                <div>
                  <p className="font-bold">Menunggu Verifikasi Pembayaran</p>
                  <p className="mt-0.5">
                    Referensi Anda: <span className="font-mono font-semibold">{activeTopupModal.referenceCode || '-'}</span>. Admin akan memverifikasi dan mengkreditkan saldo iklan Anda.
                  </p>
                </div>
              </div>
            )}

            {activeTopupModal.status === 'paid' && (
              <div className="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg p-3.5 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
                <div>
                  <p className="font-bold">Pembayaran Terverifikasi &amp; Lunas</p>
                  <p className="mt-0.5">
                    Saldo sebesar <span className="font-mono font-semibold">+{formatUsdClean(activeTopupModal.amountUsd)}</span> telah ditambahkan ke Advertising Balance Anda.
                  </p>
                </div>
              </div>
            )}

            {activeTopupModal.status === 'rejected' && (
              <div className="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-lg p-3.5 text-xs text-red-800 dark:text-red-300">
                <p className="font-bold">Pembayaran Ditolak</p>
                <p className="mt-0.5">{activeTopupModal.adminNote || 'Silakan buat invoice top-up baru atau hubungi Support.'}</p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak Invoice</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTopupModal(null)}
                className="px-4 py-2 bg-slate-900 dark:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {invoiceCampaign && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Invoice Kampanye Iklan Shortlinku</h3>
            <div className="text-xs font-mono space-y-2 border-y border-slate-200 dark:border-slate-700 py-4 text-slate-700 dark:text-slate-300">
              <p>Invoice ID: INV-{invoiceCampaign.id.toUpperCase()}</p>
              <p>Kampanye: {invoiceCampaign.name}</p>
              <p>Format: {formatAdvertiserAdTypeLabel(invoiceCampaign.adType)} ({invoiceCampaign.bannerSize})</p>
              <p>Model: {invoiceCampaign.pricingModel.toUpperCase()} @ ${invoiceCampaign.bidRate}</p>
              <p>Total Budget: ${Number(invoiceCampaign.totalBudget).toFixed(2)}</p>
              <p>Terpakai: ${Number(invoiceCampaign.spentBudget).toFixed(2)}</p>
              <p>Status: {invoiceCampaign.status.toUpperCase()}</p>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => window.print()} className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                Cetak PDF
              </button>
              <button type="button" onClick={() => setInvoiceCampaign(null)} className="px-4 py-2 bg-slate-900 dark:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer">
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
      <CampaignPreviewModal
        campaign={previewCampaign}
        onClose={() => setPreviewCampaign(null)}
      />
      <BulkCsvCampaignModal
        open={bulkCsvOpen}
        onClose={() => setBulkCsvOpen(false)}
        advertiserId={profile.uid}
        userRole={profile.role}
        blockedDomains={platformSettings.blockedDomains || ''}
        popupAdsEnabled={Boolean(platformSettings.popupAdsEnabled)}
        onRecordActivity={recordActivityLog}
        onImported={loadCampaigns}
        onNotify={onNotify}
      />

      {/* Advertiser Refund Request Modal */}
      {refundModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const numAmt = Number(refundAmount);
              if (!Number.isFinite(numAmt) || numAmt <= 0) {
                onNotify('error', 'Masukkan nominal refund (USD) yang valid.');
                return;
              }
              if (!auth.currentUser) return;
              setRefundBusy(true);
              try {
                const idToken = await auth.currentUser.getIdToken();
                const resp = await fetch('/api/advertiser/refund-request', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${idToken}`,
                  },
                  body: JSON.stringify({
                    amountUsd: numAmt,
                    method: refundMethod,
                    accountDetails: refundAccount.trim(),
                    reason: refundReason.trim() || 'Penarikan sisa saldo advertiser',
                  }),
                });
                const data = await resp.json();
                if (!resp.ok) throw new Error(data?.error || 'Gagal mengajukan refund saldo.');
                setRefundModalOpen(false);
                await refreshAccount({ keepInDashboard: true });
                await loadCampaigns();
                onNotify('success', 'Permintaan refund saldo dikirim dan sedang menunggu persetujuan Admin Finance.');
              } catch (err: any) {
                onNotify('error', err?.message || 'Gagal mengajukan refund saldo.');
              } finally {
                setRefundBusy(false);
              }
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Ajukan Refund / Tarik Sisa Saldo
              </h3>
              <button
                type="button"
                onClick={() => setRefundModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Saldo tersedia dapat ditarik kembali:{' '}
              <strong className="font-mono text-slate-900 dark:text-white">
                {formatMoney(profile.advertiserBalance || 0)}
              </strong>{' '}
              (Promo Credit tidak dapat diuangkan).
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nominal Refund (USD) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max={Number(profile.advertiserBalance || 0)}
                required
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
                placeholder="10.00"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Metode Pengembalian *
              </label>
              <select
                value={refundMethod}
                onChange={(e) => setRefundMethod(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="PayPal">PayPal</option>
                <option value="E-Wallet">E-Wallet</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Rekening / Email Penerima *
              </label>
              <input
                type="text"
                required
                value={refundAccount}
                onChange={(e) => setRefundAccount(e.target.value)}
                placeholder="Contoh: BCA 1234567890 a/n Nama Anda"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Alasan Refund (Opsional)
              </label>
              <input
                type="text"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Kampanye sudah selesai / penyesuaian anggaran"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRefundModalOpen(false)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={refundBusy}
                className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {refundBusy ? 'Mengirim...' : 'Ajukan Refund'}
              </button>
            </div>
          </form>
        </div>
      )}
      {diagModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" onClick={() => setDiagModalOpen(false)}>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Test Ad Placement &amp; SDK Diagnostic Utility
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Verifikasi kesiapan CORS, domain target, pengiriman sinyal <code>diagnostic-ping</code>, dan pratinjau slot iklan.
                </p>
              </div>
              <button type="button" onClick={() => setDiagModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!diagTargetUrl.trim()) return;
                setDiagBusy(true);
                setDiagLogs([]);
                setDiagResult(null);
                try {
                  const res = await runAdSdkDiagnostics({
                    targetUrl: diagTargetUrl.trim(),
                    unitId: diagUnitId.trim(),
                    mountContainer: diagUnitId.trim() ? diagMountRef.current : null,
                    onLog: (line) => setDiagLogs((prev) => [...prev.slice(-24), line]),
                  });
                  setDiagResult(res);
                } finally {
                  setDiagBusy(false);
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
            >
              <div className="sm:col-span-6">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  URL Website Target *
                </label>
                <input
                  type="text"
                  required
                  value={diagTargetUrl}
                  onChange={(e) => setDiagTargetUrl(e.target.value)}
                  placeholder="https://websitepublisher.com"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs bg-white dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Ad Unit ID (Opsional)
                </label>
                <input
                  type="text"
                  value={diagUnitId}
                  onChange={(e) => setDiagUnitId(e.target.value)}
                  placeholder="adu_xxxx"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono bg-white dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={diagBusy}
                  className="w-full py-2 px-3 bg-gradient-to-r from-blue-600 to-blue-500 text-white rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {diagBusy ? 'Menguji...' : 'Jalankan Test'}
                </button>
              </div>
            </form>

            {diagUnitId.trim() && (
              <div ref={diagMountRef} className="min-h-[90px] flex items-center justify-center bg-slate-50 dark:bg-slate-950 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-3" />
            )}

            {diagResult && (
              <div className="space-y-2">
                {diagResult.checks.map((chk) => (
                  <div
                    key={chk.key}
                    className={`p-2.5 rounded-xl border text-xs ${
                      chk.status === 'pass'
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                        : chk.status === 'warn'
                        ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                        : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
                    }`}
                  >
                    <p className="font-bold">{chk.label}</p>
                    <p className="opacity-90">{chk.detail}</p>
                  </div>
                ))}
              </div>
            )}

            {diagLogs.length > 0 && (
              <div className="bg-slate-950 text-slate-300 rounded-xl p-3 font-mono text-[11px] max-h-40 overflow-y-auto space-y-1">
                {diagLogs.map((l, idx) => (
                  <div key={idx}>
                    <span className="text-blue-400">[{l.step}]</span> {l.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <BottomNavigation
        activeTab={tab}
        onNavigateTab={(nextTab) => {
          if (nextTab === 'create') {
            resetCampaignForm();
          }
          setTab(nextTab);
        }}
      />

      <QuickHelpWidget role="advertiser" activeTab={tab} />
    </div>
  );
}
