import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  LayoutDashboard,
  Users,
  UserCheck,
  Megaphone,
  Link2,
  Layers,
  DollarSign,
  Wallet,
  Globe,
  BarChart3,
  Bell,
  Sliders,
  ShieldCheck,
  RefreshCw,
  LogOut,
  ArrowLeft,
  Menu,
  X,
  Trash2,
  CheckCircle2,
  XCircle,
  Ban,
  Eye,
  Settings,
  Camera,
  BadgeCheck,
  ScanFace,
  ShieldAlert,
  Sun,
  Moon,
  Palette,
  FileText,
  BookOpen,
  Landmark,
  ShieldBan,
  UserCog,
  Search,
  ChevronDown,
  TrendingUp,
  Flag,
  Pause,
  Play,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { signOut } from 'firebase/auth';
import { collection, deleteDoc, doc, getDoc, onSnapshot, setDoc, updateDoc } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useRealtimeSocket } from '../lib/useRealtimeSocket';
import { auth, db } from '../lib/firebase';
import {
  adminFetchAllData,
  adminReviewIdentityVerificationDoc,
  createAdCampaignDoc,
  deleteDirectLinkDoc,
  deleteShortLinkDoc,
  fetchArticles,
  fetchHelpArticles,
  getCountryCpmRates,
  getPlatformSettings,
  syncCurrentUserSnapshotToServer,
  updateDirectLinkDoc,
  updateShortLinkDoc,
  writeAuditLog,
} from '../lib/dbService';
import { SEEDED_ARTICLES } from '../lib/articleSeeds';
import { SEEDED_HELP_ARTICLES } from '../lib/helpCenterSeeds';
import { DEFAULT_CPM_RATES, DEFAULT_PLATFORM_SETTINGS, formatUsdClean, generateId, hasVerifiedBadge } from '../lib/defaults';
import { resolveKycImageSrc } from '../lib/imageUtils';
import {
  ADMIN_TAB_SUBPATHS,
  AdminTab,
  resolveAdminTabFromSubPath,
} from '../lib/adminRoutes';
import {
  AdCampaign,
  AdSenseIntegration,
  AdminSubRole,
  AdvertiserTopup,
  Article,
  AuditLog,
  CountryCpmRate,
  DirectLink,
  HelpArticle,
  IdentityVerification,
  LinkClick,
  PlatformSettings,
  PublisherAdUnit,
  ShortLink,
  SupportTicket,
  UserProfile,
  Website,
  Withdrawal,
} from '../types';
import { BrandMark } from './BrandMark';
import { VerificationBadge } from './VerificationBadge';
import { CampaignPreviewModal } from './advertiser/CampaignPreviewModal';
import { AdminExtraTabs } from './admin/AdminExtraTabs';
import { AdminNetworkControlTabs } from './admin/AdminNetworkControlTabs';
import { ThemeEditorTab } from './admin/ThemeEditorTab';
import { ArticlesTab } from './admin/ArticlesTab';
import { HelpCenterTab } from './admin/HelpCenterTab';
import { AdTrafficHealthTab } from './admin/AdTrafficHealthTab';
import { FraudDetectionTab } from './admin/FraudDetectionTab';
import { AdReportsManagementPanel } from './admin/AdReportsManagementPanel';
import { QuickHelpWidget } from './QuickHelpWidget';
import {
  AdminLoginLogItem,
  AdminProfileData,
  AdminProfileSettingsTab,
} from './admin/AdminProfileSettingsTab';

const ADMIN_MENU: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'users', label: 'Users', icon: Users },
  { id: 'publishers', label: 'Publishers', icon: UserCheck },
  { id: 'advertisers', label: 'Advertisers', icon: Megaphone },
  { id: 'links', label: 'Shortlinks', icon: Link2 },
  { id: 'ads', label: 'Ads Management', icon: Layers },
  { id: 'ad_traffic_health', label: 'Ad Traffic Health', icon: Activity },
  { id: 'fraud_detection', label: 'Fraud Detection', icon: ShieldAlert },
  { id: 'ad_reports', label: 'Ad Reports', icon: Flag },
  { id: 'cpm', label: 'Campaigns & CPM', icon: DollarSign },
  { id: 'finance_ledger', label: 'Finance & Ledger', icon: Landmark },
  { id: 'withdrawals', label: 'Withdrawals', icon: Wallet },
  { id: 'websites', label: 'Websites', icon: Globe },
  { id: 'fraud_appeals', label: 'Fraud & Banding', icon: ShieldBan },
  { id: 'rbac_premium', label: 'RBAC & Paket Premium', icon: UserCog },
  { id: 'analytics', label: 'Analytics & Reports', icon: BarChart3 },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'articles', label: 'Artikel', icon: FileText },
  { id: 'help_center', label: 'Pusat Bantuan', icon: BookOpen },
  { id: 'website_settings', label: 'Settings', icon: Sliders },
  { id: 'profile_settings', label: 'Profile Settings', icon: Settings },
  { id: 'identity_verifications', label: 'Verifikasi Identitas', icon: ScanFace },
  { id: 'theme_editor', label: 'Theme Editor', icon: Palette },
  { id: 'system', label: 'System & Audit', icon: ShieldCheck },
];

interface AdminPanelProps {
  subPath?: string;
  forceLoginView?: boolean;
  onSubPathChange?: (subPath: string) => void;
  onLoginSuccess?: () => void;
  onNavigate: (view: 'landing' | 'dashboard' | 'advertiser' | 'admin' | 'admin-login') => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function AdminPanel({
  subPath,
  forceLoginView = false,
  onSubPathChange,
  onLoginSuccess,
  onNavigate,
  onNotify,
}: AdminPanelProps) {
  const {
    firebaseUser,
    profile,
    privateInfo,
    isAdmin,
    isFirebaseAdmin,
    adminPanelSession,
    loginAdminPanel,
    logoutAdminPanel,
    loginWithEmail,
    signInWithGoogle,
    logout,
    refreshAccount,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [tab, setTabState] = useState<AdminTab>(() => resolveAdminTabFromSubPath(subPath));
  const [mobileMenu, setMobileMenu] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setTabState(resolveAdminTabFromSubPath(subPath));
  }, [subPath]);

  const setTab = useCallback(
    (nextTab: AdminTab) => {
      setTabState(nextTab);
      const nextSub = ADMIN_TAB_SUBPATHS[nextTab] || '';
      onSubPathChange?.(nextSub);
    },
    [onSubPathChange]
  );

  // Dedicated Admin login form state
  const [adminUserInput, setAdminUserInput] = useState('');
  const [adminPassInput, setAdminPassInput] = useState('');
  const [adminOtpInput, setAdminOtpInput] = useState('');
  const [requires2FA, setRequires2FA] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [adminProfile, setAdminProfile] = useState<AdminProfileData>({
    username: 'Admin',
    fullName: 'Administrator Shortlinku',
    email: 'nadiafebriana310@gmail.com',
    role: 'admin',
    avatarUrl: '',
    twoFactorEnabled: false,
    googleLinked: false,
    googleEmail: '',
    updatedAt: '',
  });
  const [adminLoginLogs, setAdminLoginLogs] = useState<AdminLoginLogItem[]>([]);
  const [adminAvatarModalOpen, setAdminAvatarModalOpen] = useState(false);
  const [sidebarAvatarError, setSidebarAvatarError] = useState(false);

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [shortLinks, setShortLinks] = useState<ShortLink[]>([]);
  const [directLinks, setDirectLinks] = useState<DirectLink[]>([]);
  const [websites, setWebsites] = useState<Website[]>([]);
  const [adsenseConfigs, setAdsenseConfigs] = useState<AdSenseIntegration[]>([]);
  const [campaigns, setCampaigns] = useState<AdCampaign[]>([]);
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [topups, setTopups] = useState<AdvertiserTopup[]>([]);
  const [clicks, setClicks] = useState<LinkClick[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [cpmRates, setCpmRates] = useState<CountryCpmRate[]>(DEFAULT_CPM_RATES);
  const [settings, setSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);
  const [guestLinks, setGuestLinks] = useState<{ slug: string; originalUrl: string; redirectMode: string; clicks: number; createdAt: string }[]>([]);
  const [identityVerifications, setIdentityVerifications] = useState<IdentityVerification[]>([]);
  const [articles, setArticles] = useState<Article[]>(SEEDED_ARTICLES);
  const [helpArticles, setHelpArticles] = useState<HelpArticle[]>(SEEDED_HELP_ARTICLES);
  const [kycFilter, setKycFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [kycNoteMap, setKycNoteMap] = useState<Record<string, string>>({});
  const [kycBusyId, setKycBusyId] = useState<string | null>(null);
  const [firebaseIdToken, setFirebaseIdToken] = useState<string>('');

  const [userSearch, setUserSearch] = useState('');
  const [adminGlobalSearch, setAdminGlobalSearch] = useState('');
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const [adHealthSummary, setAdHealthSummary] = useState<{
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    fillRatePct: number;
  } | null>(null);
  const [liveFraudAlerts, setLiveFraudAlerts] = useState<{ id: string; reason: string; severity?: string; createdAt: string }[]>([]);
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | UserProfile['status']>('all');
  const [editUser, setEditUser] = useState<UserProfile | null>(null);
  const [resetViolations, setResetViolations] = useState(false);
  const [inspectUser, setInspectUser] = useState<UserProfile | null>(null);
  const [regActionBusyUid, setRegActionBusyUid] = useState<string | null>(null);
  const [pendingRejectTarget, setPendingRejectTarget] = useState<UserProfile | null>(null);
  const [pendingRejectReason, setPendingRejectReason] = useState('');

  // Admin create platform ad & campaign review controls
  const [adTitle, setAdTitle] = useState('');
  const [adDesc, setAdDesc] = useState('');
  const [adDest, setAdDest] = useState('');
  const [adSize, setAdSize] = useState<AdCampaign['bannerSize']>('300x250');
  const [campaignRejectReasons, setCampaignRejectReasons] = useState<Record<string, string>>({});
  const [campaignWeights, setCampaignWeights] = useState<
    Record<string, { priorityWeight: number; qualityScore: number }>
  >({});
  const [adminAdUnits, setAdminAdUnits] = useState<PublisherAdUnit[]>([]);
  const [previewAdminCampaign, setPreviewAdminCampaign] = useState<AdCampaign | null>(null);

  const loadAdminProfile = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const headers: Record<string, string> = {};
      if (adminPanelSession?.token) headers['x-admin-token'] = adminPanelSession.token;
      if (firebaseUser) {
        const idToken = await firebaseUser.getIdToken().catch(() => '');
        if (idToken) {
          headers['Authorization'] = `Bearer ${idToken}`;
          setFirebaseIdToken(idToken);
        }
      }

      let serverProfile: AdminProfileData | null = null;
      if (headers['x-admin-token'] || headers['Authorization']) {
        const resp = await fetch('/api/admin/profile', { headers }).catch(() => null);
        if (resp?.ok) {
          const data = await resp.json().catch(() => null);
          if (data?.adminProfile) serverProfile = data.adminProfile;
          if (Array.isArray(data?.adminLoginLogs)) setAdminLoginLogs(data.adminLoginLogs);
        }
      }

      let fsAvatar = '';
      let fsName = '';
      if (firebaseUser) {
        const snap = await getDoc(doc(db, 'admin_profile', 'default')).catch(() => null);
        if (snap?.exists()) {
          const d = snap.data() as { avatarUrl?: string; fullName?: string };
          fsAvatar = d.avatarUrl || '';
          fsName = d.fullName || '';
        }
      }

      const bestAvatar =
        (serverProfile?.avatarUrl?.startsWith('data:image/') ? serverProfile.avatarUrl : '') ||
        (fsAvatar.startsWith('data:image/') ? fsAvatar : '') ||
        serverProfile?.avatarUrl ||
        fsAvatar ||
        profile?.avatarUrl ||
        '';

      setAdminProfile((prev) => ({
        ...prev,
        ...(serverProfile || {}),
        fullName: serverProfile?.fullName || fsName || profile?.fullName || prev.fullName,
        avatarUrl: bestAvatar,
      }));
      setSidebarAvatarError(false);
    } catch {
      // ignore non-fatal profile load error
    }
  }, [isAdmin, adminPanelSession, firebaseUser, profile?.avatarUrl, profile?.fullName]);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      void loadAdminProfile();
      const fbToken = firebaseUser ? await firebaseUser.getIdToken().catch(() => '') : '';
      if (fbToken) setFirebaseIdToken(fbToken);
      const summaryHeaders: Record<string, string> = {};
      if (adminPanelSession?.token) summaryHeaders['x-admin-token'] = adminPanelSession.token;
      if (fbToken) summaryHeaders['Authorization'] = `Bearer ${fbToken}`;

      if (isFirebaseAdmin) {
        const [data, sum] = await Promise.all([
          adminFetchAllData(),
          Object.keys(summaryHeaders).length > 0
            ? fetch('/api/admin/summary', { headers: summaryHeaders })
                .then((r) => (r.ok ? r.json() : null))
                .catch(() => null)
            : Promise.resolve(null),
        ]);
        const userMap = new Map<string, UserProfile>();
        for (const fu of data.users || []) {
          if (fu?.uid) userMap.set(fu.uid, fu);
        }
        for (const su of (sum?.users || []) as UserProfile[]) {
          if (!su?.uid) continue;
          const prev = userMap.get(su.uid);
          if (!prev) {
            userMap.set(su.uid, su);
          } else {
            const srvNewer = String(su.updatedAt || '') > String(prev.updatedAt || '');
            const base = srvNewer ? prev : su;
            const newer = srvNewer ? su : prev;
            userMap.set(su.uid, {
              ...base,
              ...newer,
              email: newer.email || prev.email || su.email || '',
              phone: newer.phone || prev.phone || su.phone || '',
              country: newer.country || prev.country || su.country || 'Indonesia',
              emailVerified: Boolean(prev.emailVerified || su.emailVerified),
              smtpEmailVerified: Boolean(prev.smtpEmailVerified || su.smtpEmailVerified),
              emailVerifiedAt: prev.emailVerifiedAt || su.emailVerifiedAt,
            });
          }
        }
        setUsers(
          Array.from(userMap.values()).sort((a, b) =>
            String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
          )
        );
        setShortLinks(data.shortLinks);
        setDirectLinks(data.directLinks);
        setWebsites(data.websites);
        setAdsenseConfigs(data.adsenseConfigs);
        setCampaigns(data.campaigns);
        setWithdrawals(data.withdrawals);
        setTopups(data.topups || []);
        setClicks(data.clicks);
        const ticketMap = new Map<string, SupportTicket>();
        for (const ft of data.tickets || []) {
          if (ft?.id) ticketMap.set(ft.id, ft);
        }
        for (const st of (sum?.tickets || []) as SupportTicket[]) {
          if (!st?.id) continue;
          const prev = ticketMap.get(st.id);
          if (!prev) {
            ticketMap.set(st.id, st);
          } else {
            const srvNewer = String(st.updatedAt || '') > String(prev.updatedAt || '');
            const base = srvNewer ? prev : st;
            const newer = srvNewer ? st : prev;
            ticketMap.set(st.id, {
              ...base,
              ...newer,
              adminReply: newer.adminReply || prev.adminReply || st.adminReply,
              messageCount: st.messageCount ?? prev.messageCount,
              lastChatMessage: st.lastChatMessage || prev.lastChatMessage,
              lastChatRole: st.lastChatRole || prev.lastChatRole,
              lastChatAt: st.lastChatAt || prev.lastChatAt,
              hasUnreadUserReply: st.hasUnreadUserReply ?? prev.hasUnreadUserReply,
            });
          }
        }
        setTickets(
          Array.from(ticketMap.values()).sort((a, b) =>
            String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
          )
        );
        setAuditLogs(data.auditLogs);
        setCpmRates(data.cpmRates);
        setSettings({ ...DEFAULT_PLATFORM_SETTINGS, ...data.settings });
        if (sum?.guestLinks) setGuestLinks(sum.guestLinks);
        // Gabungkan permintaan verifikasi dari Firestore dan mirror server, sambil menjaga data gambar inline
        const kycMap = new Map<string, IdentityVerification>();
        for (const srvKyc of (sum?.identityVerifications || []) as IdentityVerification[]) {
          kycMap.set(srvKyc.id, srvKyc);
        }
        for (const fsKyc of data.identityVerifications || []) {
          const prev = kycMap.get(fsKyc.id);
          kycMap.set(fsKyc.id, {
            ...(prev || {}),
            ...fsKyc,
            ktpImageUrl: fsKyc.ktpImageUrl || prev?.ktpImageUrl || '',
            selfieImageUrl: fsKyc.selfieImageUrl || prev?.selfieImageUrl || '',
            ktpImageData: fsKyc.ktpImageData || prev?.ktpImageData || '',
            selfieImageData: fsKyc.selfieImageData || prev?.selfieImageData || '',
          });
        }
        setIdentityVerifications(
          Array.from(kycMap.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
        );
        const [loadedArts, loadedHelp] = await Promise.all([
          fetchArticles(true).catch(() => SEEDED_ARTICLES),
          fetchHelpArticles(true).catch(() => SEEDED_HELP_ARTICLES),
        ]);
        setArticles(loadedArts.length > 0 ? loadedArts : SEEDED_ARTICLES);
        setHelpArticles(loadedHelp.length > 0 ? loadedHelp : SEEDED_HELP_ARTICLES);
      } else if (adminPanelSession?.token) {
        if (firebaseUser && profile && privateInfo) {
          await syncCurrentUserSnapshotToServer(firebaseUser, profile, privateInfo).catch(() => {});
        }
        const [summaryResp, rates, platSettings, loadedArts, loadedHelp] = await Promise.all([
          fetch('/api/admin/summary', { headers: { 'x-admin-token': adminPanelSession.token } }).then((r) =>
            r.ok ? r.json() : null
          ),
          getCountryCpmRates(),
          getPlatformSettings(),
          fetchArticles(true).catch(() => SEEDED_ARTICLES),
          fetchHelpArticles(true).catch(() => SEEDED_HELP_ARTICLES),
        ]);
        setUsers(summaryResp?.users || []);
        setShortLinks(summaryResp?.shortLinks || []);
        setDirectLinks(summaryResp?.directLinks || []);
        setWebsites(summaryResp?.websites || []);
        setAdsenseConfigs(summaryResp?.adsenseConfigs || []);
        setCampaigns(summaryResp?.campaigns || []);
        setWithdrawals(summaryResp?.withdrawals || []);
        setTopups(summaryResp?.topups || []);
        setClicks(summaryResp?.clicks || []);
        setTickets(summaryResp?.tickets || []);
        setAuditLogs(summaryResp?.auditLogs || []);
        setGuestLinks(summaryResp?.guestLinks || []);
        setIdentityVerifications(summaryResp?.identityVerifications || []);
        setArticles(
          Array.isArray(summaryResp?.articles) && summaryResp.articles.length > 0
            ? summaryResp.articles
            : loadedArts.length > 0
            ? loadedArts
            : SEEDED_ARTICLES
        );
        setHelpArticles(
          Array.isArray(summaryResp?.helpArticles) && summaryResp.helpArticles.length > 0
            ? summaryResp.helpArticles
            : loadedHelp.length > 0
            ? loadedHelp
            : SEEDED_HELP_ARTICLES
        );
        setCpmRates(summaryResp?.cpmRates?.length ? summaryResp.cpmRates : rates);
        setSettings({ ...DEFAULT_PLATFORM_SETTINGS, ...(summaryResp?.settings || platSettings) });
      }
      if (Object.keys(summaryHeaders).length > 0) {
        fetch('/api/admin/ad-units', { headers: summaryHeaders })
          .then((r) => (r.ok ? r.json() : null))
          .then((res) => {
            if (Array.isArray(res?.items)) {
              setAdminAdUnits(res.items as PublisherAdUnit[]);
            }
          })
          .catch(() => {});
        fetch('/api/admin/ad-traffic-health', { headers: summaryHeaders })
          .then((r) => (r.ok ? r.json() : null))
          .then((health) => {
            if (health?.summary) setAdHealthSummary(health.summary);
          })
          .catch(() => {});
      }
    } catch (err: any) {
      onNotify('error', err.message || 'Gagal memuat data Admin Panel.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, isFirebaseAdmin, adminPanelSession, firebaseUser, profile, privateInfo, onNotify, loadAdminProfile]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  // Real-time Firestore listener for all Support Tickets when signed in as Firebase Admin
  useEffect(() => {
    if (!isAdmin || !isFirebaseAdmin) return;
    const unsub = onSnapshot(
      collection(db, 'support_tickets'),
      (snap) => {
        const fsTickets = snap.docs.map((d) => d.data() as SupportTicket);
        setTickets((prev) => {
          const map = new Map<string, SupportTicket>();
          for (const pt of prev) {
            if (pt?.id) map.set(pt.id, pt);
          }
          for (const ft of fsTickets) {
            if (!ft?.id) continue;
            const old = map.get(ft.id);
            if (!old) {
              map.set(ft.id, ft);
            } else {
              const fsNewer = String(ft.updatedAt || '') >= String(old.updatedAt || '');
              map.set(ft.id, {
                ...(fsNewer ? old : ft),
                ...(fsNewer ? ft : old),
                adminReply: ft.adminReply || old.adminReply,
                lastChatMessage:
                  String(ft.lastChatAt || '') >= String(old.lastChatAt || '')
                    ? ft.lastChatMessage || old.lastChatMessage
                    : old.lastChatMessage || ft.lastChatMessage,
                lastChatRole:
                  String(ft.lastChatAt || '') >= String(old.lastChatAt || '')
                    ? ft.lastChatRole || old.lastChatRole
                    : old.lastChatRole || ft.lastChatRole,
                lastChatAt:
                  String(ft.lastChatAt || '') >= String(old.lastChatAt || '')
                    ? ft.lastChatAt || old.lastChatAt
                    : old.lastChatAt || ft.lastChatAt,
              });
            }
          }
          return Array.from(map.values()).sort((a, b) =>
            String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
          );
        });
      },
      (err) => {
        console.warn('Admin support_tickets listener error:', err?.code || err?.message || err);
      }
    );
    return () => unsub();
  }, [isAdmin, isFirebaseAdmin]);

  useRealtimeSocket('admin', (evt) => {
    if (!isAdmin) return;
    if (evt.type === 'support:ticket_created' && evt.data?.id) {
      setTickets((prev) => {
        if (prev.some((t) => t.id === evt.data.id)) return prev;
        return [evt.data as SupportTicket, ...prev];
      });
      onNotify('info', `Tiket Bantuan Baru Masuk: ${String(evt.data.subject || '')}`);
      return;
    }
    if (evt.type === 'support:ticket_updated' && evt.data?.id) {
      setTickets((prev) => {
        const exists = prev.some((t) => t.id === evt.data.id);
        if (!exists) return [evt.data as SupportTicket, ...prev];
        return prev.map((t) => (t.id === evt.data.id ? { ...t, ...evt.data } : t));
      });
      return;
    }
    if (evt.type === 'chat:message' && evt.data?.ticketId) {
      if (evt.data?.senderRole === 'user') {
        onNotify(
          'info',
          `Balasan Live Chat baru dari ${String(evt.data.senderName || 'Publisher')}: "${String(evt.data.message || '').slice(0, 60)}"`
        );
      }
      setTickets((prev) =>
        prev.map((t) =>
          t.id === evt.data.ticketId
            ? {
                ...t,
                lastChatMessage: String(evt.data.message || '').slice(0, 200),
                lastChatRole: evt.data.senderRole,
                lastChatAt: evt.data.createdAt || new Date().toISOString(),
                hasUnreadUserReply: evt.data.senderRole === 'user',
                messageCount: Number(t.messageCount || 0) + (evt.data.isInternalNote ? 0 : 1),
                updatedAt: evt.data.createdAt || t.updatedAt,
              }
            : t
        )
      );
      return;
    }
    if (evt.type === 'fraud:alert' || evt.type === 'notification:new') {
      if (evt.type === 'fraud:alert' && evt.data?.reason) {
        onNotify('info', `Peringatan Fraud Baru: ${evt.data.reason}`);
        setLiveFraudAlerts((prev) => [
          {
            id: String(evt.data.id || Date.now()),
            reason: String(evt.data.reason),
            severity: String(evt.data.severity || 'high'),
            createdAt: String(evt.data.createdAt || new Date().toISOString()),
          },
          ...prev.slice(0, 4),
        ]);
      } else if (evt.type === 'notification:new' && evt.data?.title) {
        onNotify('info', String(evt.data.title));
      }
      void loadAdminData();
    }
  });

  useEffect(() => {
    setSidebarAvatarError(false);
  }, [adminProfile.avatarUrl, profile?.avatarUrl]);

  const verifyServerAdminAccess = async () => {
    const idToken = auth.currentUser ? await auth.currentUser.getIdToken(true).catch(() => '') : '';
    const resp = await fetch('/api/admin/verify-access', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        ...(adminPanelSession?.token ? { 'x-admin-token': adminPanelSession.token } : {}),
      },
      body: JSON.stringify({}),
    });
    const data = await resp.json().catch(() => null);
    return Boolean(resp.ok && data?.allowed);
  };

  const handleAdminCredLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginBusy(true);
    setLoginError(null);
    const inputUser = adminUserInput.trim();
    try {
      // Jika memasukkan email Firebase Admin / Super Admin
      if (inputUser.includes('@')) {
        const res = await loginWithEmail(inputUser, adminPassInput);
        if (res.restricted) {
          setLoginError('Akun Admin ini sedang dalam status ditangguhkan atau diblokir.');
          return;
        }
        const serverAllowed = await verifyServerAdminAccess();
        if (!res.isAdmin || !serverAllowed) {
          await logout();
          setLoginError(
            'Akses ditolak. Hanya akun dengan role Admin atau Super Admin yang dapat masuk ke Dasbor Admin Panel.'
          );
          return;
        }
        onNotify('success', 'Berhasil masuk ke Dasbor Admin Panel.');
        onLoginSuccess?.();
        return;
      }

      const res = await loginAdminPanel(
        inputUser,
        adminPassInput,
        requires2FA ? adminOtpInput.trim() : undefined
      );
      if (res?.requires2FA) {
        setRequires2FA(true);
        setLoginError(null);
        onNotify('info', res.message || 'Masukkan kode Autentikasi Dua Faktor (2FA) 6 digit.');
        return;
      }
      setRequires2FA(false);
      setAdminOtpInput('');
      window.dispatchEvent(new Event('shortlinku:admin-session-changed'));
      onNotify('success', 'Berhasil masuk ke Dasbor Admin Panel.');
      onLoginSuccess?.();
    } catch (err: any) {
      setLoginError(err.message || 'Username atau Password tidak sesuai, atau akun tidak memiliki akses Admin.');
    } finally {
      setLoginBusy(false);
    }
  };

  // Jika pengguna biasa (publisher/advertiser) yang sudah login mencoba membuka /admin, blokir total!
  if (!isAdmin && firebaseUser && profile) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
        <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-4">
          <div className="max-w-5xl mx-auto flex items-center justify-between">
            <BrandMark onClick={() => onNavigate('landing')} />
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
                title={theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('landing')}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Kembali ke Beranda</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-xl max-w-md w-full p-6 sm:p-8 space-y-5">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-red-50 dark:bg-red-950/60 text-xs font-bold text-red-700 dark:text-red-300">
                <Ban className="w-4 h-4" />
                <span>Akses Ditolak (Khusus Admin &amp; Super Admin)</span>
              </div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">Anda Tidak Memiliki Akses Admin Panel</h1>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Akun Anda saat ini masuk sebagai <strong className="uppercase">{profile.role}</strong> (@{profile.username}).
                Hanya akun dengan hak akses <strong>Admin</strong> dan <strong>Super Admin</strong> yang dapat mengakses maupun masuk ke Dasbor Admin Panel. Pengguna biasa dan pengunjung tidak diizinkan masuk.
              </p>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate(profile.role === 'advertiser' ? 'advertiser' : 'dashboard')}
                className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Kembali ke Dasbor Saya ({profile.role === 'advertiser' ? 'Advertiser' : 'Publisher'})
              </button>
              <button
                type="button"
                onClick={() => onNavigate('landing')}
                className="w-full py-2.5 px-4 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Kembali ke Beranda
              </button>
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  onNotify('info', 'Anda telah keluar dari akun pengguna.');
                }}
                className="w-full py-2 text-xs font-medium text-red-700 dark:text-red-400 hover:underline cursor-pointer"
              >
                Keluar dari akun pengguna (@{profile.username})
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (forceLoginView || !isAdmin) {
    return (
      <div className="sl-app-shell min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
        <header className="sl-navbar bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-4">
          <div className="max-w-5xl mx-auto flex items-center justify-between">
            <BrandMark onClick={() => onNavigate('landing')} />
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
                title={theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('landing')}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Kembali ke Beranda</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 sm:p-8 space-y-6">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
                <ShieldCheck className="w-4 h-4" />
                <span>Admin Control Center · Terbatas</span>
              </div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Masuk ke Dasbor Admin Panel</h1>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Hanya untuk <strong>Admin</strong> dan <strong>Super Admin</strong> terverifikasi. Pengguna biasa (Publisher/Advertiser) dan pengunjung tidak dapat mengakses maupun masuk ke halaman ini.
              </p>
            </div>

            {isAdmin && (
              <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 space-y-2.5">
                <p className="text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed">
                  Sesi Admin aktif saat ini. Anda dapat langsung membuka Dasbor Admin Panel atau masuk ulang di bawah.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
                >
                  Buka Dasbor Admin Panel
                </button>
              </div>
            )}

            {loginError && (
              <div className="p-3 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-xs text-red-800 dark:text-red-300">
                {loginError}
              </div>
            )}

            <form onSubmit={handleAdminCredLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Username</label>
                <input
                  type="text"
                  required
                  value={adminUserInput}
                  onChange={(e) => setAdminUserInput(e.target.value)}
                  placeholder="Username"
                  className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Password</label>
                <input
                  type="password"
                  required
                  value={adminPassInput}
                  onChange={(e) => setAdminPassInput(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              {requires2FA && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Kode Autentikasi Dua Faktor (2FA)
                  </label>
                  <input
                    type="text"
                    required
                    value={adminOtpInput}
                    onChange={(e) => setAdminOtpInput(e.target.value)}
                    placeholder="Masukkan 6 digit OTP atau kode cadangan"
                    className="w-full px-3.5 py-2.5 border border-blue-400 dark:border-blue-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}
              <button
                type="submit"
                disabled={loginBusy}
                className="w-full py-2.5 px-4 bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                {loginBusy ? 'Memverifikasi...' : requires2FA ? 'Verifikasi 2FA & Masuk' : 'Masuk ke Admin Panel'}
              </button>
            </form>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-slate-200 dark:border-slate-700" />
              <span className="shrink-0 mx-3 text-xs text-slate-400 dark:text-slate-500">atau Google Admin / Super Admin</span>
              <div className="flex-grow border-t border-slate-200 dark:border-slate-700" />
            </div>

            <button
              type="button"
              onClick={async () => {
                setLoginError(null);
                try {
                  const res = await signInWithGoogle();
                  if (res.restricted) {
                    setLoginError('Akun Admin ini sedang dalam status ditangguhkan atau diblokir.');
                    return;
                  }
                  const serverAllowed = await verifyServerAdminAccess();
                  if (!res.isAdmin || !serverAllowed) {
                    await logout();
                    setLoginError(
                      'Akses ditolak. Akun Google tersebut tidak memiliki hak akses Admin atau Super Admin.'
                    );
                    return;
                  }
                  onNotify('success', 'Berhasil masuk sebagai Admin / Super Admin.');
                  onLoginSuccess?.();
                } catch (err: any) {
                  setLoginError(err?.message || 'Gagal masuk dengan Google.');
                }
              }}
              className="w-full py-2.5 px-4 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              Masuk dengan Google Admin / Super Admin
            </button>
          </div>
        </main>
      </div>
    );
  }

  const actorUid = firebaseUser?.uid || 'admin_panel';
  const requireFirebaseAdmin = () => {
    if (!isFirebaseAdmin) {
      onNotify(
        'error',
        'Klik tombol "Hubungkan Google Super Admin" di atas untuk menyimpan perubahan langsung ke database Firestore.'
      );
      return false;
    }
    return true;
  };

  const runServerAdminAction = async (action: string, payload: Record<string, any>) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (adminPanelSession?.token) headers['x-admin-token'] = adminPanelSession.token;
    if (firebaseUser) {
      const idToken = await firebaseUser.getIdToken().catch(() => '');
      if (idToken) headers['Authorization'] = `Bearer ${idToken}`;
    }
    if (!headers['x-admin-token'] && !headers['Authorization']) return false;
    const resp = await fetch('/api/admin/action', {
      method: 'POST',
      headers,
      body: JSON.stringify({ action, payload }),
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => null);
      throw new Error(err?.error || 'Gagal menjalankan aksi Admin.');
    }
    return true;
  };

  const dispatchRegistrationDecisionEmail = async (
    targetUser: UserProfile,
    decision: 'approve' | 'reject',
    customReason?: string
  ) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (adminPanelSession?.token) headers['x-admin-token'] = adminPanelSession.token;
    if (firebaseUser) {
      const idToken = await firebaseUser.getIdToken().catch(() => '');
      if (idToken) headers['Authorization'] = `Bearer ${idToken}`;
    }
    if (!headers['x-admin-token'] && !headers['Authorization']) return null;
    const resp = await fetch('/api/admin/registration-decision', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        uid: targetUser.uid,
        decision,
        reason: customReason || '',
        userSnapshot: targetUser,
      }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok) {
      throw new Error(data?.error || 'Gagal memproses keputusan persetujuan pendaftaran.');
    }
    return data;
  };

  const handleRegistrationDecision = async (
    targetUser: UserProfile,
    decision: 'approve' | 'reject',
    customReason?: string
  ) => {
    setRegActionBusyUid(targetUser.uid);
    const nowIso = new Date().toISOString();
    const isApprove = decision === 'approve';
    const rejectReason =
      (customReason || '').trim() ||
      'Pendaftaran akun Anda ditolak oleh Admin karena tidak memenuhi persyaratan verifikasi.';

    const fsPayload = isApprove
      ? {
          status: 'active' as const,
          suspendDays: 0,
          suspendedAt: '',
          suspendedUntil: '',
          suspendedUntilMs: 0,
          banType: '' as const,
          bannedAt: '',
          moderationReason: '',
          moderationSource: '' as const,
          updatedAt: nowIso,
        }
      : {
          status: 'banned' as const,
          banType: 'permanent' as const,
          bannedAt: nowIso,
          moderationReason: rejectReason,
          moderationSource: 'admin' as const,
          updatedAt: nowIso,
        };

    try {
      if (isFirebaseAdmin) {
        await updateDoc(doc(db, 'users', targetUser.uid), fsPayload);
        const notifId = generateId('ntf');
        await setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: targetUser.uid,
          type: isApprove ? 'system' : 'warning',
          title: isApprove ? 'Pendaftaran Akun Disetujui' : 'Pendaftaran Akun Ditolak',
          message: isApprove
            ? 'Akun Anda telah disetujui Admin dan kini aktif sepenuhnya.'
            : rejectReason,
          isRead: false,
          createdAt: nowIso,
        }).catch(() => {});
        await writeAuditLog(
          actorUid,
          'admin',
          isApprove ? 'REGISTRATION_APPROVED' : 'REGISTRATION_REJECTED',
          'user',
          targetUser.uid,
          isApprove ? targetUser.email || targetUser.username : rejectReason
        );
      }

      const srvRes = await dispatchRegistrationDecisionEmail(targetUser, decision, rejectReason).catch(() => null);
      await loadAdminData();
      setPendingRejectTarget(null);
      setPendingRejectReason('');
      onNotify(
        isApprove ? 'success' : 'info',
        isApprove
          ? `Pendaftaran ${targetUser.fullName} disetujui.${srvRes?.emailSent ? ' Email notifikasi SMTP terkirim.' : ''}`
          : `Pendaftaran ${targetUser.fullName} ditolak.${srvRes?.emailSent ? ' Email pemberitahuan SMTP terkirim.' : ''}`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memperbarui status persetujuan pendaftaran.');
    } finally {
      setRegActionBusyUid(null);
    }
  };

  const handleTogglePublisherBadge = async (targetUser: UserProfile) => {
    if (targetUser.role === 'admin' || targetUser.role === 'super_admin') {
      onNotify('info', 'Akun Admin dan Super Admin otomatis memiliki Badge Terverifikasi.');
      return;
    }
    if (targetUser.role !== 'publisher' && targetUser.role !== 'both') {
      onNotify('error', 'Hanya akun Publisher (selain Admin/Super Admin) yang dapat diberikan Badge Verifikasi.');
      return;
    }
    if (targetUser.deletionStatus === 'deleted') {
      onNotify('error', 'Akun yang sudah dihapus permanen tidak dapat diubah.');
      return;
    }
    const currentlyVerified = hasVerifiedBadge(targetUser);
    const nextVerified = !currentlyVerified;
    const nowIso = new Date().toISOString();
    const badgePatch = {
      identityVerified: nextVerified,
      identityVerificationStatus: (nextVerified ? 'approved' : 'unverified') as 'approved' | 'unverified',
      identityVerifiedAt: nextVerified ? targetUser.identityVerifiedAt || nowIso : '',
      identityReviewedByType: 'admin' as const,
      identityRejectionReason: nextVerified ? '' : 'Badge verifikasi dicabut oleh Admin.',
    };

    try {
      if (isFirebaseAdmin) {
        await updateDoc(doc(db, 'users', targetUser.uid), {
          ...badgePatch,
          updatedAt: nowIso,
        });
        const notifId = generateId('ntf');
        await setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: targetUser.uid,
          type: nextVerified ? 'system' : 'warning',
          title: nextVerified ? 'Badge Terverifikasi Diaktifkan' : 'Badge Terverifikasi Dicabut',
          message: nextVerified
            ? 'Admin telah mengaktifkan Badge Terverifikasi pada akun Publisher Anda.'
            : 'Badge Terverifikasi pada akun Anda telah dinonaktifkan oleh Admin.',
          isRead: false,
          createdAt: nowIso,
        }).catch(() => {});
        await writeAuditLog(
          actorUid,
          'admin',
          nextVerified ? 'PUBLISHER_BADGE_GRANTED' : 'PUBLISHER_BADGE_REVOKED',
          'user',
          targetUser.uid,
          `badge=${nextVerified}`
        );
      }
      await runServerAdminAction('toggle_user_badge', {
        uid: targetUser.uid,
        verified: nextVerified,
        identityVerified: nextVerified,
        note: nextVerified ? '' : 'Badge verifikasi dicabut oleh Admin.',
      }).catch(() => {});
      await loadAdminData();
      onNotify(
        'success',
        nextVerified
          ? `Badge Terverifikasi untuk ${targetUser.fullName} berhasil diaktifkan.`
          : `Badge Terverifikasi untuk ${targetUser.fullName} berhasil dicabut.`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memperbarui status badge pengguna.');
    }
  };

  // Per-user links, traffic, and earnings aggregator
  const getUserMetrics = (uid: string) => {
    const uShorts = shortLinks.filter((l) => l.userId === uid);
    const uDirects = directLinks.filter((d) => d.userId === uid);
    const uClicks = clicks.filter((c) => c.ownerId === uid);
    const uWebs = websites.filter((w) => w.userId === uid);
    const uCmps = campaigns.filter((c) => c.advertiserId === uid);
    const uTopups = topups.filter((t) => t.userId === uid);
    const uWithdrawals = withdrawals.filter((w) => w.userId === uid);

    const linkClicksSum = uShorts.reduce((s, l) => s + (l.totalClicks || 0), 0) + uDirects.reduce((s, d) => s + (d.totalClicks || 0), 0);
    const linkValidSum = uShorts.reduce((s, l) => s + (l.validClicks || 0), 0) + uDirects.reduce((s, d) => s + (d.validClicks || 0), 0);
    const totalTraffic = Math.max(uClicks.length, linkClicksSum);
    const validTraffic = Math.max(uClicks.filter((c) => c.isValid).length, linkValidSum);
    const invalidTraffic = Math.max(0, uClicks.filter((c) => !c.isValid).length || totalTraffic - validTraffic);

    const countryCounts = new Map<string, number>();
    const deviceCounts = new Map<string, number>();
    for (const c of uClicks) {
      countryCounts.set(c.country || 'ID', (countryCounts.get(c.country || 'ID') || 0) + 1);
      deviceCounts.set(c.device || 'desktop', (deviceCounts.get(c.device || 'desktop') || 0) + 1);
    }
    const topCountry = Array.from(countryCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '-';
    const topDevice = Array.from(deviceCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '-';

    return {
      uShorts,
      uDirects,
      uClicks,
      uWebs,
      uCmps,
      uTopups,
      uWithdrawals,
      totalTraffic,
      validTraffic,
      invalidTraffic,
      topCountry,
      topDevice,
      countryCounts,
      deviceCounts,
    };
  };

  // 16 Admin Overview Metrics
  const now24h = Date.now() - 86400000;
  const totalUsers = users.length;
  const totalPublishers = users.filter((u) => u.role === 'publisher' || shortLinks.some((l) => l.userId === u.uid) || directLinks.some((d) => d.userId === u.uid)).length;
  const totalAdvertisers = users.filter((u) => u.role === 'advertiser' || campaigns.some((c) => c.advertiserId === u.uid) || topups.some((t) => t.userId === u.uid) || (u.advertiserBalance || 0) > 0).length;
  const activeUsers = users.filter((u) => u.status === 'active').length;
  const newUsers = users.filter((u) => new Date(u.createdAt).getTime() >= now24h).length;
  const totalLinks = shortLinks.length + directLinks.length + guestLinks.length;
  const linkTotalClicksFallback = shortLinks.reduce((s, l) => s + (l.totalClicks || 0), 0) + directLinks.reduce((s, d) => s + (d.totalClicks || 0), 0) + guestLinks.reduce((s, g) => s + (g.clicks || 0), 0);
  const totalClicks = Math.max(clicks.length, linkTotalClicksFallback);
  const validClicks = clicks.length > 0 ? clicks.filter((c) => c.isValid).length : shortLinks.reduce((s, l) => s + (l.validClicks || 0), 0);
  const invalidClicks = Math.max(0, totalClicks - validClicks);
  const totalEarnings = users.reduce((s, u) => s + (u.totalEarnings || 0), 0);
  const advertisingRevenue = campaigns.reduce((s, c) => s + (c.spentBudget || 0), 0);
  const totalRevenue = advertisingRevenue;
  const publisherPayments = withdrawals.filter((w) => w.status === 'paid').reduce((s, w) => s + w.amount, 0);
  const pendingWithdrawals = withdrawals.filter((w) => w.status === 'pending' || w.status === 'approved').length;
  const activeCampaigns = campaigns.filter((c) => c.status === 'active').length;
  const totalWebsites = websites.length;

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    const matchesQuery =
      !q ||
      u.fullName.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q) ||
      u.uid.toLowerCase().includes(q);
    const matchesStatus = userStatusFilter === 'all' || u.status === userStatusFilter;
    return matchesQuery && matchesStatus;
  });

  const effectiveAdminAvatar = adminProfile.avatarUrl || profile?.avatarUrl || '';
  const effectiveAdminName = adminProfile.fullName || profile?.fullName || 'Administrator';
  const effectiveIsSuperAdmin = Boolean(
    isFirebaseAdmin && (profile?.role === 'super_admin' || firebaseUser?.email === 'nadiafebriana310@gmail.com')
  );

  // Real 7-day Revenue & Clicks chart data built from platform clicks & payouts
  const revenueChartData = (() => {
    const days: { key: string; label: string; revenue: number; clicks: number }[] = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(Date.now() - i * 86400000);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
      days.push({ key, label, revenue: 0, clicks: 0 });
    }
    const dayMap = new Map(days.map((d) => [d.key, d]));
    for (const c of clicks) {
      const k = (c.createdAt || '').slice(0, 10);
      const row = dayMap.get(k);
      if (row) {
        row.clicks += 1;
        row.revenue += Number(c.earnedAmount || 0);
      }
    }
    for (const cmp of campaigns) {
      const k = (cmp.createdAt || '').slice(0, 10);
      const row = dayMap.get(k);
      if (row) {
        row.revenue += Number(cmp.spentBudget || 0);
      }
    }
    return days.map((d) => ({
      ...d,
      revenue: Number(d.revenue.toFixed(4)),
    }));
  })();

  const pendingKycCount = identityVerifications.filter((v) => v.status === 'pending').length;
  const pendingCampaignsCount = campaigns.filter((c) => c.status === 'pending_review').length;
  const totalAlertCount = pendingWithdrawals + pendingKycCount + pendingCampaignsCount;

  return (
    <div className="sl-app-shell min-h-screen bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100 flex transition-colors">
      {/* Admin Original Dark Sidebar */}
      <aside className="sl-sidebar-native hidden lg:flex lg:flex-col w-64 bg-[#0F172A] text-slate-300 border-r border-slate-800/80 shrink-0">
        <div className="px-5 py-4 border-b border-slate-800/90 flex items-center justify-between">
          <BrandMark inverted onClick={() => onNavigate('landing')} />
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-blue-600/20 text-blue-300 border border-blue-500/30">
            Admin
          </span>
        </div>
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            setTab('profile_settings');
            setAdminAvatarModalOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setTab('profile_settings');
              setAdminAvatarModalOpen(true);
            }
          }}
          className="px-4 py-3.5 border-b border-slate-800/90 flex items-center gap-3 text-left hover:bg-slate-800/60 transition-colors cursor-pointer group"
          title="Klik untuk melihat atau mengubah foto profil Admin"
        >
          <div className="relative w-10 h-10 shrink-0">
            {effectiveAdminAvatar && !sidebarAvatarError ? (
              <img
                src={effectiveAdminAvatar}
                alt={effectiveAdminName}
                onError={() => setSidebarAvatarError(true)}
                className="w-10 h-10 rounded-full object-cover border border-slate-700 bg-slate-800"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#2563EB] to-[#7C3AED] text-white text-sm font-bold flex items-center justify-center shadow-md">
                {effectiveAdminName.charAt(0).toUpperCase()}
              </div>
            )}
            <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#0F172A] border border-slate-700 text-slate-200 flex items-center justify-center group-hover:bg-[#2563EB]">
              <Camera className="w-2.5 h-2.5" />
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-white truncate flex items-center gap-1">
              <span className="truncate">{effectiveAdminName}</span>
              <VerificationBadge
                user={{
                  fullName: effectiveAdminName,
                  username: adminProfile.username,
                  role: effectiveIsSuperAdmin ? 'super_admin' : 'admin',
                }}
                size="xs"
                darkBg
                alwaysShow
              />
            </p>
            <p className="text-[11px] font-mono text-slate-400 truncate">
              @{adminProfile.username} · {effectiveIsSuperAdmin ? 'super_admin' : 'admin'}
            </p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label="Menu Admin">
          {ADMIN_MENU.map((m) => {
            const Icon = m.icon;
            const active = tab === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setTab(m.id)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-[#2563EB] to-[#3B82F6] text-white shadow-[0_6px_18px_rgba(37,99,235,0.35)]'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{m.label}</span>
                </span>
                {m.id === 'withdrawals' && pendingWithdrawals > 0 && (
                  <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold ${active ? 'bg-white/20 text-white' : 'bg-amber-500/20 text-amber-300'}`}>
                    {pendingWithdrawals}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800/90 space-y-1.5">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Malam'}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-200 bg-slate-800/70 hover:bg-slate-800 transition-colors cursor-pointer"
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
            onClick={() => onNavigate('dashboard')}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs text-slate-300 hover:bg-slate-800/80 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Publisher Dashboard</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              logoutAdminPanel();
              if (firebaseUser) await logout();
              onNavigate('landing');
            }}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-red-400 hover:bg-slate-800/80 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenu && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-[#0F172A]/70 backdrop-blur-xs" onClick={() => setMobileMenu(false)} />
          <aside className="sl-sidebar-native relative w-72 max-w-[82vw] bg-[#0F172A] text-slate-200 h-full flex flex-col border-r border-slate-800 z-10">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <BrandMark inverted />
              <button type="button" onClick={() => setMobileMenu(false)} className="text-slate-400 hover:text-white p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                setTab('profile_settings');
                setAdminAvatarModalOpen(true);
                setMobileMenu(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setTab('profile_settings');
                  setAdminAvatarModalOpen(true);
                  setMobileMenu(false);
                }
              }}
              className="px-4 py-3.5 border-b border-slate-800 flex items-center gap-3 text-left hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              {effectiveAdminAvatar && !sidebarAvatarError ? (
                <img
                  src={effectiveAdminAvatar}
                  alt={effectiveAdminName}
                  onError={() => setSidebarAvatarError(true)}
                  className="w-10 h-10 rounded-full object-cover border border-slate-700 shrink-0 bg-slate-800"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#2563EB] to-[#7C3AED] text-white text-sm font-bold flex items-center justify-center shrink-0">
                  {effectiveAdminName.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-white truncate flex items-center gap-1">
                  <span className="truncate">{effectiveAdminName}</span>
                  <VerificationBadge
                    user={{
                      fullName: effectiveAdminName,
                      username: adminProfile.username,
                      role: effectiveIsSuperAdmin ? 'super_admin' : 'admin',
                    }}
                    size="xs"
                    darkBg
                    alwaysShow
                  />
                </p>
                <p className="text-[11px] font-mono text-slate-400 truncate">
                  @{adminProfile.username} · {effectiveIsSuperAdmin ? 'super_admin' : 'admin'}
                </p>
              </div>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {ADMIN_MENU.map((m) => {
                const Icon = m.icon;
                const active = tab === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setTab(m.id);
                      setMobileMenu(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold ${
                      active
                        ? 'bg-gradient-to-r from-[#2563EB] to-[#3B82F6] text-white shadow-[0_6px_18px_rgba(37,99,235,0.35)]'
                        : 'text-slate-300 hover:bg-slate-800/80'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-800 space-y-1.5">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Malam'}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-200 bg-slate-800/80 hover:bg-slate-800 cursor-pointer"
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
                  setMobileMenu(false);
                  onNavigate('dashboard');
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Publisher Dashboard</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  setMobileMenu(false);
                  logoutAdminPanel();
                  if (firebaseUser) await logout();
                  onNavigate('landing');
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-red-400 hover:bg-slate-800 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Keluar</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        {/* Modern Admin Topbar with Search, Notifications Bell & Profile Dropdown */}
        <header className="sl-navbar sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-[#E2E8F0] dark:border-slate-800 px-4 sm:px-8 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenu(true)}
              aria-label="Buka menu Admin"
              className="lg:hidden p-2 border border-[#E2E8F0] dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#64748B] dark:text-slate-400 truncate">
                Admin Panel /{' '}
                {tab === 'theme_editor' ? (
                  <>
                    Theme Editor / <span className="text-[#0F172A] dark:text-white font-bold">Model Theme Website</span>
                  </>
                ) : (
                  <span className="text-[#0F172A] dark:text-white font-bold">
                    {ADMIN_MENU.find((m) => m.id === tab)?.label}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Global Search Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setUserSearch(adminGlobalSearch);
              setTab('users');
            }}
            className="hidden md:flex items-center flex-1 max-w-xs lg:max-w-sm relative"
          >
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              type="search"
              value={adminGlobalSearch}
              onChange={(e) => setAdminGlobalSearch(e.target.value)}
              placeholder="Cari user, email, username..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl text-[#0F172A] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30 focus:border-[#2563EB]"
            />
          </form>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadAdminData}
              title="Refresh Data"
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#E2E8F0] dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden xl:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Ubah tema"
              className="hidden sm:inline-flex p-2 border border-[#E2E8F0] dark:border-slate-700 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Notifications Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifMenuOpen((prev) => !prev);
                  setProfileDropdownOpen(false);
                }}
                aria-label="Notifikasi Admin"
                className="relative p-2 border border-[#E2E8F0] dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {totalAlertCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-mono font-bold flex items-center justify-center">
                    {totalAlertCount > 99 ? '99+' : totalAlertCount}
                  </span>
                )}
              </button>
              {notifMenuOpen && (
                <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-2xl shadow-xl p-3 space-y-2 z-50">
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white">Antrian Aksi Admin</p>
                    <button
                      type="button"
                      onClick={() => setNotifMenuOpen(false)}
                      className="text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('withdrawals');
                      setNotifMenuOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 text-xs cursor-pointer"
                  >
                    <span className="text-slate-700 dark:text-slate-300">Withdrawal Menunggu</span>
                    <span className="font-mono font-bold text-amber-600 dark:text-amber-400">{pendingWithdrawals}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('identity_verifications');
                      setNotifMenuOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 text-xs cursor-pointer"
                  >
                    <span className="text-slate-700 dark:text-slate-300">Verifikasi KYC Pending</span>
                    <span className="font-mono font-bold text-blue-600 dark:text-blue-400">{pendingKycCount}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('ads');
                      setNotifMenuOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 text-xs cursor-pointer"
                  >
                    <span className="text-slate-700 dark:text-slate-300">Kampanye Review</span>
                    <span className="font-mono font-bold text-purple-600 dark:text-purple-400">{pendingCampaignsCount}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('ad_traffic_health');
                      setNotifMenuOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 text-xs cursor-pointer"
                  >
                    <span className="text-slate-700 dark:text-slate-300">Ad Traffic Fill Rate</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {adHealthSummary ? `${adHealthSummary.fillRatePct}%` : 'Monitor'}
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileDropdownOpen((prev) => !prev);
                  setNotifMenuOpen(false);
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-700/80 cursor-pointer"
              >
                {effectiveAdminAvatar && !sidebarAvatarError ? (
                  <img
                    src={effectiveAdminAvatar}
                    alt={effectiveAdminName}
                    className="w-6 h-6 rounded-full object-cover"
                  />
                ) : (
                  <div className="w-6 h-6 rounded-full bg-gradient-to-br from-[#2563EB] to-[#7C3AED] text-white text-[11px] font-bold flex items-center justify-center">
                    {effectiveAdminName.charAt(0).toUpperCase()}
                  </div>
                )}
                <span className="hidden md:inline font-semibold text-[#0F172A] dark:text-white max-w-[120px] truncate">
                  {effectiveAdminName}
                </span>
                <VerificationBadge
                  user={{
                    fullName: effectiveAdminName,
                    username: adminProfile.username,
                    role: effectiveIsSuperAdmin ? 'super_admin' : 'admin',
                  }}
                  alwaysShow
                />
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>
              {profileDropdownOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-2xl shadow-xl p-2 space-y-1 z-50">
                  <button
                    type="button"
                    onClick={() => {
                      setTab('profile_settings');
                      setProfileDropdownOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Pengaturan Profil Admin
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('ad_traffic_health');
                      setProfileDropdownOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Ad Traffic Health Monitor
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileDropdownOpen(false);
                      onNavigate('dashboard');
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Masuk Publisher Dashboard
                  </button>
                  <hr className="border-slate-100 dark:border-slate-800 my-1" />
                  <button
                    type="button"
                    onClick={async () => {
                      setProfileDropdownOpen(false);
                      logoutAdminPanel();
                      if (firebaseUser) await logout();
                      onNavigate('landing');
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    Keluar Admin
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto space-y-6">
          {liveFraudAlerts.length > 0 && (
            <div className="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-red-900 dark:text-red-200">
                <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">
                    Monitoring Fraud Real-Time ({liveFraudAlerts.length} peringatan baru)
                  </p>
                  <p className="mt-0.5">{liveFraudAlerts[0].reason}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setTab('fraud_detection')}
                  className="px-3 py-1.5 bg-red-700 hover:bg-red-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Buka Fraud Detection
                </button>
                <button
                  type="button"
                  onClick={() => setLiveFraudAlerts([])}
                  className="px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 hover:underline cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          )}

          {!isFirebaseAdmin && (
            <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-amber-900 dark:text-amber-200">
                Anda masuk sebagai <strong>{adminPanelSession?.username || 'Admin'}</strong>. Untuk sinkronisasi penuh &amp; perubahan seluruh koleksi pengguna di Firestore, hubungkan akun Google Super Admin.
              </p>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await signInWithGoogle();
                    if (res.isAdmin) {
                      onNotify('success', 'Akses penuh Firestore Super Admin aktif.');
                    } else {
                      onNotify('info', 'Akun Google ini belum memiliki hak Super Admin di Firestore.');
                    }
                  } catch (err: any) {
                    onNotify('error', err?.message || 'Gagal menghubungkan Google Super Admin.');
                  }
                }}
                className="px-4 py-2 bg-amber-900 text-white text-xs font-semibold rounded-xl shrink-0 cursor-pointer"
              >
                Hubungkan Google Super Admin
              </button>
            </div>
          )}

          {/* OVERVIEW (4 COLORED KPI CARDS + GRADIENT REVENUE CHART + FULL METRICS + LIVE TRAFFIC) */}
          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-extrabold tracking-tight text-[#0F172A] dark:text-white">
                    Master Admin Dashboard
                  </h1>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
                    Statistik real-time pengguna, shortlinks, traffic klik valid, pendapatan jaringan iklan, dan kesehatan SDK.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('ad_traffic_health')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#7C3AED] text-white text-xs font-bold shadow-[0_6px_18px_rgba(37,99,235,0.28)] hover:opacity-95 transition-opacity self-start cursor-pointer"
                >
                  <Activity className="w-4 h-4" />
                  <span>Buka Ad Traffic Health</span>
                </button>
              </div>

              {/* 4 Colored Hero KPI Cards (Blue, Purple, Green, Orange) */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-gradient-to-br from-[#2563EB] to-blue-700 text-white rounded-2xl p-5 shadow-lg shadow-blue-600/20">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-blue-100">Total Users</p>
                    <Users className="w-4 h-4 text-blue-200" />
                  </div>
                  <p className="text-2xl sm:text-3xl font-extrabold mt-2 font-mono tabular-nums">{totalUsers.toLocaleString()}</p>
                  <p className="text-[11px] text-blue-100 mt-1.5">
                    {activeUsers} aktif · +{newUsers} baru (24j)
                  </p>
                </div>

                <div className="bg-gradient-to-br from-[#7C3AED] to-purple-700 text-white rounded-2xl p-5 shadow-lg shadow-purple-600/20">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-purple-100">Total Clicks</p>
                    <Link2 className="w-4 h-4 text-purple-200" />
                  </div>
                  <p className="text-2xl sm:text-3xl font-extrabold mt-2 font-mono tabular-nums">{totalClicks.toLocaleString()}</p>
                  <p className="text-[11px] text-purple-100 mt-1.5">
                    {validClicks.toLocaleString()} valid · {invalidClicks.toLocaleString()} invalid
                  </p>
                </div>

                <div className="bg-gradient-to-br from-emerald-500 to-emerald-600 text-white rounded-2xl p-5 shadow-lg shadow-emerald-600/20">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-emerald-100">Total Revenue</p>
                    <DollarSign className="w-4 h-4 text-emerald-100" />
                  </div>
                  <p className="text-2xl sm:text-3xl font-extrabold mt-2 font-mono tabular-nums">{formatUsdClean(totalRevenue)}</p>
                  <p className="text-[11px] text-emerald-100 mt-1.5">
                    Dibayar: {formatUsdClean(publisherPayments)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setTab('withdrawals')}
                  className="text-left bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-2xl p-5 shadow-lg shadow-orange-600/20 hover:brightness-105 transition-all cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-amber-100">Pending Withdrawals</p>
                    <Wallet className="w-4 h-4 text-amber-100" />
                  </div>
                  <p className="text-2xl sm:text-3xl font-extrabold mt-2 font-mono tabular-nums">{pendingWithdrawals}</p>
                  <p className="text-[11px] text-amber-100 mt-1.5">
                    Klik untuk proses antrian pencairan
                  </p>
                </button>
              </div>

              {/* Revenue Overview Chart + Platform Operational Snapshot */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-5 shadow-sm">
                  <div className="flex items-center justify-between gap-3 mb-4">
                    <div>
                      <h2 className="text-sm font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                        <TrendingUp className="w-4 h-4 text-[#2563EB]" />
                        <span>Revenue &amp; Traffic Overview (7 Hari Terakhir)</span>
                      </h2>
                      <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
                        Akumulasi nilai klik valid &amp; belanja iklan harian dihitung langsung dari transaksi aktif.
                      </p>
                    </div>
                    <span className="text-xs font-mono font-bold text-[#2563EB] dark:text-blue-400">
                      {formatUsdClean(totalEarnings)} Publisher Earnings
                    </span>
                  </div>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={revenueChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                        <defs>
                          <linearGradient id="adminRevenueGrad" x1="0" y1="0" x2="1" y2="0">
                            <stop offset="0%" stopColor="#2563EB" />
                            <stop offset="100%" stopColor="#7C3AED" />
                          </linearGradient>
                          <linearGradient id="adminRevenueFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#3B82F6" stopOpacity={0.32} />
                            <stop offset="100%" stopColor="#7C3AED" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" opacity={0.45} />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0F172A',
                            border: '1px solid #334155',
                            borderRadius: '12px',
                            fontSize: '12px',
                            color: '#F8FAFC',
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="revenue"
                          name="Revenue ($)"
                          stroke="url(#adminRevenueGrad)"
                          strokeWidth={3}
                          fill="url(#adminRevenueFill)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Operational & Ad Traffic Health Quick Card */}
                <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-col justify-between space-y-4">
                  <div>
                    <h2 className="text-sm font-bold text-[#0F172A] dark:text-white">Ringkasan Ekosistem</h2>
                    <div className="grid grid-cols-2 gap-2.5 mt-3">
                      {[
                        { label: 'Publishers', val: totalPublishers },
                        { label: 'Advertisers', val: totalAdvertisers },
                        { label: 'Total Links', val: totalLinks },
                        { label: 'Campaign Aktif', val: activeCampaigns },
                        { label: 'Total Websites', val: totalWebsites },
                        { label: 'Ad Revenue', val: formatUsdClean(advertisingRevenue) },
                      ].map((item) => (
                        <div
                          key={item.label}
                          className="bg-[#F8FAFC] dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-700/70 rounded-xl p-2.5"
                        >
                          <p className="text-[11px] text-[#64748B] dark:text-slate-400">{item.label}</p>
                          <p className="text-sm font-bold text-[#0F172A] dark:text-white font-mono tabular-nums mt-0.5">
                            {item.val}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#0F172A] text-white p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold flex items-center gap-1.5">
                        <Activity className="w-3.5 h-3.5 text-emerald-400" />
                        Ad SDK Health Monitor
                      </span>
                      <span className="text-[11px] font-mono font-bold text-emerald-400">
                        {adHealthSummary ? `${adHealthSummary.fillRatePct}% Fill` : 'Live'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300">
                      {adHealthSummary
                        ? `${adHealthSummary.successfulRequests} muatan sukses · ${adHealthSummary.failedRequests} gagal terpantau.`
                        : 'Pantau CORS, domain website, dan log error SDK secara real-time.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setTab('ad_traffic_health')}
                      className="w-full py-2 rounded-lg bg-[#2563EB] hover:bg-[#3B82F6] text-xs font-bold text-white transition-colors cursor-pointer"
                    >
                      Lihat Diagnostik Ad Traffic
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Summary of Users & Their Traffic */}
                <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
                  <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-[#0F172A] dark:text-white">Data Pengguna &amp; Performa Traffic ({users.length})</h2>
                    <button
                      type="button"
                      onClick={() => setTab('users')}
                      className="text-xs font-semibold text-[#2563EB] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Lihat Semua
                    </button>
                  </div>
                  {users.length === 0 ? (
                    <p className="p-5 text-xs text-[#64748B] dark:text-slate-400">
                      Belum ada pengguna yang tersinkron. Pengguna otomatis muncul saat mendaftar, masuk, atau setelah Super Admin menghubungkan Google.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                      {users.slice(0, 10).map((u) => {
                        const m = getUserMetrics(u.uid);
                        return (
                          <div key={u.uid} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <p className="font-bold text-[#0F172A] dark:text-white truncate flex items-center gap-1">
                                <span className="truncate">{u.fullName}</span>
                                <VerificationBadge user={u} size="xs" />
                                <span className="font-mono font-normal text-[#64748B] dark:text-slate-400">@{u.username}</span>
                              </p>
                              <p className="text-[11px] text-[#64748B] dark:text-slate-400 truncate">
                                <span className="uppercase font-semibold">{u.role}</span> · {u.email || u.uid.slice(0, 14)} · {m.uShorts.length + m.uDirects.length} Link
                              </p>
                            </div>
                            <div className="text-right shrink-0 flex items-center gap-3">
                              <div className="font-mono">
                                <p className="font-bold text-[#0F172A] dark:text-white">{m.totalTraffic} klik</p>
                                <p className="text-[11px] text-emerald-700 dark:text-emerald-400">{formatUsdClean(u.totalEarnings || 0)}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => setInspectUser(u)}
                                className="px-2.5 py-1 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-[11px] font-semibold text-[#2563EB] dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                Detail
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Live Visitor Traffic Stream */}
                <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
                  <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-[#0F172A] dark:text-white">Traffic Pengunjung Terbaru ({clicks.length})</h2>
                    <button
                      type="button"
                      onClick={() => setTab('analytics')}
                      className="text-xs font-semibold text-[#2563EB] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Analitik Lengkap
                    </button>
                  </div>
                  {clicks.length === 0 ? (
                    <p className="p-5 text-xs text-[#64748B] dark:text-slate-400">
                      Belum ada log klik/traffic pengunjung yang tercatat.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                      {clicks.slice(0, 12).map((c) => {
                        const owner = users.find((u) => u.uid === c.ownerId);
                        return (
                          <div key={c.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <p className="font-semibold text-[#0F172A] dark:text-white truncate">
                                {c.country || 'ID'} · {c.device} ({c.browser || 'Browser'})
                              </p>
                              <p className="text-[11px] text-[#64748B] dark:text-slate-400 font-mono truncate">
                                Owner: {owner ? `@${owner.username}` : c.ownerId.slice(0, 12)} · Ref: {c.referrer || 'Direct'}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${c.isValid ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400' : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-400'}`}>
                                {c.isValid ? 'VALID' : c.isBot ? 'BOT' : 'DUPLICATE'}
                              </span>
                              <p className="text-[11px] font-mono text-[#64748B] dark:text-slate-400 mt-0.5">
                                {new Date(c.createdAt).toLocaleTimeString('id-ID')}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* USERS / PUBLISHERS / ADVERTISERS */}
          {(tab === 'users' || tab === 'publishers' || tab === 'advertisers') && (() => {
            const segmentedUsers = filteredUsers.filter((u) => {
              if (tab === 'publishers') {
                return (
                  u.role === 'publisher' ||
                  u.role === 'super_admin' ||
                  u.role === 'admin' ||
                  shortLinks.some((l) => l.userId === u.uid) ||
                  directLinks.some((d) => d.userId === u.uid)
                );
              }
              if (tab === 'advertisers') {
                return (
                  u.role === 'advertiser' ||
                  campaigns.some((c) => c.advertiserId === u.uid) ||
                  topups.some((t) => t.userId === u.uid) ||
                  (u.advertiserBalance || 0) > 0
                );
              }
              return true;
            });

            const segTraffic = segmentedUsers.reduce((s, u) => s + getUserMetrics(u.uid).totalTraffic, 0);
            const segLinks = segmentedUsers.reduce(
              (s, u) => s + getUserMetrics(u.uid).uShorts.length + getUserMetrics(u.uid).uDirects.length,
              0
            );
            const segBalance = segmentedUsers.reduce(
              (s, u) => s + (tab === 'advertisers' ? (u.advertiserBalance || 0) : (u.availableBalance || 0)),
              0
            );

            return (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                      {tab === 'users'
                        ? `User Management (${segmentedUsers.length})`
                        : tab === 'publishers'
                        ? `Publisher Management (${segmentedUsers.length})`
                        : `Advertiser Management (${segmentedUsers.length})`}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Semua data pengguna, detail akun, link aktif, traffic klik valid/bot, saldo, dan kontrol status.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={userStatusFilter}
                      onChange={(e) => setUserStatusFilter(e.target.value as any)}
                      className="px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="all">Semua Status</option>
                      <option value="pending">Pending Approval</option>
                      <option value="active">Active</option>
                      <option value="suspended">Suspended</option>
                      <option value="banned">Banned</option>
                    </select>
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Cari nama, email, username, UID..."
                      className="px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 dark:text-slate-100 w-full sm:w-64"
                    />
                  </div>
                </div>

                {(() => {
                  const pendingCount = users.filter((u) => u.status === 'pending').length;
                  if (pendingCount === 0) return null;
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70">
                      <div className="text-xs text-amber-900 dark:text-amber-200">
                        <span className="font-bold">{pendingCount} pendaftaran akun baru</span> sedang menunggu persetujuan Admin (email notifikasi SMTP otomatis dikirim saat disetujui atau ditolak).
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setUserStatusFilter(userStatusFilter === 'pending' ? 'all' : 'pending')
                        }
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        {userStatusFilter === 'pending'
                          ? 'Tampilkan Semua Status'
                          : `Filter Pending (${pendingCount})`}
                      </button>
                    </div>
                  );
                })()}

                {/* Segment Summary Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Total Akun</p>
                    <p className="text-lg font-bold font-mono text-slate-900 dark:text-white">{segmentedUsers.length}</p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Total Link</p>
                    <p className="text-lg font-bold font-mono text-slate-900 dark:text-white">{segLinks}</p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Total Traffic (Klik)</p>
                    <p className="text-lg font-bold font-mono text-blue-700 dark:text-blue-400">{segTraffic}</p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {tab === 'advertisers' ? 'Total Saldo Iklan' : 'Total Saldo Publisher'}
                    </p>
                    <p className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400">{formatUsdClean(segBalance)}</p>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  {segmentedUsers.length === 0 ? (
                    <div className="p-8 text-center space-y-2">
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                        Belum ada data pengguna untuk kategori {tab === 'publishers' ? 'Publisher' : tab === 'advertisers' ? 'Advertiser' : 'User'} ini.
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
                        {users.length === 0
                          ? 'Data pengguna akan otomatis tersinkron saat pengguna masuk/mendaftar atau setelah akun Google Super Admin dihubungkan.'
                          : `Terdapat ${users.length} pengguna terdaftar secara keseluruhan, namun belum ada yang cocok dengan filter atau peran ini.`}
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                            <th className="py-3 px-4">Pengguna &amp; Kontak</th>
                            <th className="py-3 px-4">Role &amp; Status</th>
                            <th className="py-3 px-4">Link / Aset</th>
                            <th className="py-3 px-4">Traffic Pengguna</th>
                            <th className="py-3 px-4 text-right">Keuangan (USD)</th>
                            <th className="py-3 px-4 text-right">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {segmentedUsers.map((u) => {
                            const m = getUserMetrics(u.uid);
                            return (
                              <tr key={u.uid} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                                <td className="py-3 px-4">
                                  <div className="flex items-center gap-2.5">
                                    <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden shrink-0 flex items-center justify-center text-[11px] font-bold text-slate-700 dark:text-slate-200">
                                      {u.avatarUrl ? (
                                        <img src={u.avatarUrl} alt={u.fullName} className="w-full h-full object-cover" />
                                      ) : (
                                        u.fullName.charAt(0).toUpperCase()
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <p className="font-bold text-slate-900 dark:text-white truncate flex items-center gap-1">
                                        <span className="truncate">{u.fullName}</span>
                                        <VerificationBadge user={u} />
                                      </p>
                                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                        @{u.username} {u.email ? `· ${u.email}` : `· ${u.uid.slice(0, 10)}...`}
                                      </p>
                                      {u.country && (
                                        <p className="text-[10px] text-slate-400">
                                          {u.country} · Ref: {u.referralCode}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3 px-4">
                                  <p className="font-mono font-semibold uppercase text-slate-800 dark:text-slate-200">{u.role}</p>
                                  {u.role === 'admin' || u.role === 'super_admin' ? (
                                    <div className="mt-0.5">
                                      <VerificationBadge user={u} size="xs" label="Badge Otomatis Admin" />
                                    </div>
                                  ) : hasVerifiedBadge(u) ? (
                                    <div className="mt-0.5">
                                      <VerificationBadge user={u} size="xs" label="Badge Terverifikasi" />
                                    </div>
                                  ) : u.role === 'publisher' ? (
                                    <p className="text-[10px] text-slate-400 mt-0.5">Belum Verifikasi Badge</p>
                                  ) : null}
                                  {u.deletionStatus === 'deleted' ? (
                                    <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-red-100 text-red-900 border border-red-300">
                                      DIHAPUS PERMANEN
                                    </span>
                                  ) : (
                                    <>
                                      <span
                                        className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                          u.status === 'active'
                                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                                            : u.status === 'pending'
                                            ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                                            : u.status === 'suspended'
                                            ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                                            : u.status === 'banned'
                                            ? 'bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-800'
                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                        }`}
                                      >
                                        {u.status === 'pending'
                                          ? 'MENUNGGU PERSETUJUAN'
                                          : u.status === 'suspended'
                                          ? `SUSPENDED · ${u.suspendDays || 7} HARI`
                                          : u.status === 'banned'
                                          ? u.banType === 'permanent'
                                            ? 'BANNED PERMANEN'
                                            : 'BANNED SEMENTARA'
                                          : u.status}
                                      </span>
                                      {u.deletionStatus === 'pending_deletion' && (
                                        <p className="text-[10px] font-mono font-bold text-red-700 dark:text-red-400 mt-0.5">
                                          PROSES HAPUS 30 HARI
                                        </p>
                                      )}
                                    </>
                                  )}
                                  {u.status === 'suspended' && u.suspendedUntil && (
                                    <p className="text-[10px] font-mono text-amber-700 dark:text-amber-400 mt-0.5">
                                      s/d {new Date(u.suspendedUntil).toLocaleDateString('id-ID')}
                                    </p>
                                  )}
                                  {(u.violationCount || 0) > 0 && (
                                    <p className="text-[10px] font-mono text-red-700 dark:text-red-400 mt-0.5">
                                      Pelanggaran: {u.violationCount}x
                                    </p>
                                  )}
                                </td>
                                <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                                  <p>{m.uShorts.length} Short · {m.uDirects.length} Direct</p>
                                  <p className="text-slate-400">{m.uWebs.length} Site · {m.uCmps.length} Iklan</p>
                                </td>
                                <td className="py-3 px-4 font-mono text-[11px]">
                                  <p className="font-bold text-slate-900 dark:text-white">{m.totalTraffic} Total Klik</p>
                                  <p className="text-emerald-700 dark:text-emerald-400">
                                    {m.validTraffic} valid · <span className="text-red-600 dark:text-red-400">{m.invalidTraffic} bot</span>
                                  </p>
                                  {m.totalTraffic > 0 && (
                                    <p className="text-slate-400">Top: {m.topCountry} / {m.topDevice}</p>
                                  )}
                                </td>
                                <td className="py-3 px-4 text-right font-mono tabular-nums">
                                  <p className="font-bold text-slate-900 dark:text-white">Pub: {formatUsdClean(u.availableBalance)}</p>
                                  <p className="text-[11px] text-blue-700 dark:text-blue-400">Adv: {formatUsdClean(u.advertiserBalance)}</p>
                                  <p className="text-[10px] text-slate-400">Earn: {formatUsdClean(u.totalEarnings)}</p>
                                </td>
                                <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => setInspectUser(u)}
                                    className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white font-semibold cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>Detail &amp; Traffic</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setResetViolations(false);
                                      setEditUser({
                                        ...u,
                                        role: u.role || 'publisher',
                                        status: u.status || 'active',
                                        availableBalance: Number.isFinite(Number(u.availableBalance)) ? Number(u.availableBalance) : 0,
                                        advertiserBalance: Number.isFinite(Number(u.advertiserBalance)) ? Number(u.advertiserBalance) : 0,
                                        customCpmOverride: Number.isFinite(Number(u.customCpmOverride)) ? Number(u.customCpmOverride) : 0,
                                        suspendDays: u.suspendDays || 7,
                                        banType: u.banType || 'temporary',
                                        moderationReason: u.moderationReason || '',
                                      });
                                    }}
                                    className="text-blue-700 dark:text-blue-400 hover:underline font-semibold cursor-pointer"
                                  >
                                    Edit / Saldo
                                  </button>
                                  {u.role === 'publisher' && u.deletionStatus !== 'deleted' && (
                                    <button
                                      type="button"
                                      onClick={() => void handleTogglePublisherBadge(u)}
                                      className={`font-semibold hover:underline cursor-pointer ${
                                        hasVerifiedBadge(u) ? 'text-slate-600 dark:text-slate-300' : 'text-emerald-700 dark:text-emerald-400'
                                      }`}
                                      title="Ubah status Badge Terverifikasi Publisher"
                                    >
                                      {hasVerifiedBadge(u) ? 'Cabut Badge' : 'Beri Badge'}
                                    </button>
                                  )}
                                  {(() => {
                                    const rowIsSuperAdmin = u.role === 'super_admin' || u.email === 'nadiafebriana310@gmail.com';
                                    const rowOwnedByCurrentSuperAdmin = Boolean(effectiveIsSuperAdmin && firebaseUser?.uid === u.uid);
                                    if (rowIsSuperAdmin && !rowOwnedByCurrentSuperAdmin) {
                                      return (
                                        <span className="inline-block px-2 py-0.5 bg-blue-50 text-blue-800 rounded text-[10px] font-bold uppercase">
                                          Dilindungi
                                        </span>
                                      );
                                    }
                                    return (
                                      <>
                                        {u.status === 'pending' ? (
                                          <>
                                            <button
                                              type="button"
                                              disabled={regActionBusyUid === u.uid}
                                              onClick={() => void handleRegistrationDecision(u, 'approve')}
                                              className="px-2 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                                            >
                                              {regActionBusyUid === u.uid ? 'Memproses...' : 'Setujui Daftar'}
                                            </button>
                                            <button
                                              type="button"
                                              disabled={regActionBusyUid === u.uid}
                                              onClick={() => {
                                                setPendingRejectTarget(u);
                                                setPendingRejectReason('');
                                              }}
                                              className="px-2 py-1 rounded border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                                            >
                                              Tolak
                                            </button>
                                          </>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={async () => {
                                              const next = u.status === 'active' ? 'suspended' : 'active';
                                              const nowIso = new Date().toISOString();
                                              const days = settings.autoSuspendDays || 7;
                                              const untilMs = next === 'suspended' ? Date.now() + days * 86400000 : 0;
                                              const modPayload =
                                                next === 'suspended'
                                                  ? {
                                                      status: 'suspended' as const,
                                                      suspendDays: days,
                                                      suspendedAt: nowIso,
                                                      suspendedUntil: new Date(untilMs).toISOString(),
                                                      suspendedUntilMs: untilMs,
                                                      banType: '' as const,
                                                      bannedAt: '',
                                                      moderationSource: 'admin' as const,
                                                      moderationReason: u.moderationReason || 'Ditangguhkan sementara oleh Admin.',
                                                    }
                                                  : {
                                                      status: 'active' as const,
                                                      suspendDays: 0,
                                                      suspendedAt: '',
                                                      suspendedUntil: '',
                                                      suspendedUntilMs: 0,
                                                      banType: '' as const,
                                                      bannedAt: '',
                                                      moderationReason: '',
                                                      moderationSource: '' as const,
                                                    };
                                              try {
                                                if (isFirebaseAdmin) {
                                                  await updateDoc(doc(db, 'users', u.uid), {
                                                    ...modPayload,
                                                    updatedAt: nowIso,
                                                  });
                                                  await writeAuditLog(
                                                    actorUid,
                                                    'admin',
                                                    `USER_${next.toUpperCase()}`,
                                                    'user',
                                                    u.uid,
                                                    next === 'suspended' ? `${days} hari` : 'Reactivated'
                                                  );
                                                  await runServerAdminAction('update_user', {
                                                    uid: u.uid,
                                                    ...modPayload,
                                                  }).catch(() => {});
                                                } else {
                                                  await runServerAdminAction('update_user', { uid: u.uid, ...modPayload });
                                                }
                                                await loadAdminData();
                                                onNotify(
                                                  'info',
                                                  next === 'suspended'
                                                    ? `Akun ${u.username} disuspend selama ${days} hari.`
                                                    : `Akun ${u.username} diaktifkan kembali.`
                                                );
                                              } catch (err: any) {
                                                onNotify('error', err?.message || 'Gagal memperbarui status pengguna.');
                                              }
                                            }}
                                            className="text-amber-700 hover:underline cursor-pointer"
                                          >
                                            {u.status === 'active' ? 'Suspend' : 'Activate'}
                                          </button>
                                        )}
                                        {!rowIsSuperAdmin && (
                                          <button
                                            type="button"
                                            onClick={async () => {
                                              try {
                                                if (isFirebaseAdmin) {
                                                  await deleteDoc(doc(db, 'users', u.uid));
                                                  await writeAuditLog(actorUid, 'admin', 'USER_DELETED', 'user', u.uid);
                                                } else {
                                                  await runServerAdminAction('delete_user', { uid: u.uid });
                                                }
                                                await loadAdminData();
                                                onNotify('info', `Pengguna ${u.username} dihapus.`);
                                              } catch (err: any) {
                                                onNotify('error', err?.message || 'Gagal menghapus pengguna.');
                                              }
                                            }}
                                            className="text-red-700 hover:underline cursor-pointer"
                                          >
                                            Hapus
                                          </button>
                                        )}
                                      </>
                                    );
                                  })()}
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
            );
          })()}

          {/* LINK MANAGEMENT */}
          {tab === 'links' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">Link Management ({shortLinks.length} Short · {directLinks.length} Direct)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Inspeksi destination URL, aktifkan/nonaktifkan, atau blokir tautan berbahaya.</p>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm text-slate-900 dark:text-white">Semua Short Links</div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                        <th className="py-3 px-4">Slug</th>
                        <th className="py-3 px-4">Destination URL</th>
                        <th className="py-3 px-4">Mode</th>
                        <th className="py-3 px-4 text-right">Klik</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {shortLinks.map((l) => (
                        <tr key={l.id}>
                          <td className="py-3 px-4 font-mono font-semibold text-blue-700 dark:text-blue-400">/{l.slug}</td>
                          <td className="py-3 px-4 max-w-[260px] truncate">{l.originalUrl}</td>
                          <td className="py-3 px-4 uppercase font-mono">{l.redirectMode}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">{l.totalClicks}</td>
                          <td className="py-3 px-4 font-semibold uppercase">{l.status}</td>
                          <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const next = l.status === 'active' ? 'blocked' : 'active';
                                  if (isFirebaseAdmin) {
                                    await updateShortLinkDoc(l, { status: next });
                                    await writeAuditLog(actorUid, 'admin', `LINK_${next.toUpperCase()}`, 'short_link', l.id);
                                  } else {
                                    await runServerAdminAction('toggle_short_link', { id: l.id, status: next });
                                  }
                                  await loadAdminData();
                                } catch (err: any) {
                                  onNotify('error', err?.message || 'Gagal mengubah status tautan.');
                                }
                              }}
                              className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>{l.status === 'active' ? 'Block' : 'Unblock'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  if (isFirebaseAdmin) {
                                    await deleteShortLinkDoc(l);
                                  } else {
                                    await runServerAdminAction('delete_short_link', { id: l.id });
                                  }
                                  await loadAdminData();
                                } catch (err: any) {
                                  onNotify('error', err?.message || 'Gagal menghapus tautan.');
                                }
                              }}
                              className="text-red-700 dark:text-red-400 hover:underline cursor-pointer"
                            >
                              Hapus
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {directLinks.length > 0 && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm text-slate-900 dark:text-white">Semua Direct Links</div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                          <th className="py-3 px-4">Code</th>
                          <th className="py-3 px-4">Website / Destination</th>
                          <th className="py-3 px-4">Mode</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {directLinks.map((d) => (
                          <tr key={d.id}>
                            <td className="py-3 px-4 font-mono">/direct/{d.code}</td>
                            <td className="py-3 px-4 max-w-[260px] truncate">{d.websiteName} · {d.destinationUrl}</td>
                            <td className="py-3 px-4 uppercase font-mono">{d.mode}</td>
                            <td className="py-3 px-4 font-semibold uppercase">{d.status}</td>
                            <td className="py-3 px-4 text-right space-x-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    const next = d.status === 'active' ? 'inactive' : 'active';
                                    if (isFirebaseAdmin) {
                                      await updateDirectLinkDoc(d, { status: next });
                                    } else {
                                      await runServerAdminAction('toggle_direct_link', { id: d.id, status: next });
                                    }
                                    await loadAdminData();
                                  } catch (err: any) {
                                    onNotify('error', err?.message || 'Gagal mengubah status direct link.');
                                  }
                                }}
                                className="text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                              >
                                Toggle
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    if (isFirebaseAdmin) {
                                      await deleteDirectLinkDoc(d);
                                    } else {
                                      await runServerAdminAction('delete_direct_link', { id: d.id });
                                    }
                                    await loadAdminData();
                                  } catch (err: any) {
                                    onNotify('error', err?.message || 'Gagal menghapus direct link.');
                                  }
                                }}
                                className="text-red-700 dark:text-red-400 hover:underline cursor-pointer"
                              >
                                Hapus
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ADS MANAGEMENT */}
          {tab === 'ads' && (() => {
            const totalImprAll = campaigns.reduce((s, c) => s + Number(c.impressions || 0), 0);
            const totalVideoStarts = campaigns.reduce((s, c) => s + Number(c.videoStarts || 0), 0);
            const totalVideoComp = campaigns.reduce((s, c) => s + Number(c.videoCompletions || 0), 0);
            const totalVideoSkips = campaigns.reduce((s, c) => s + Number(c.videoSkips || 0), 0);
            const totalInterCloses = campaigns.reduce((s, c) => s + Number(c.interstitialCloses || 0), 0);
            const totalNativeEng = campaigns.reduce((s, c) => s + Number(c.nativeEngagements || 0), 0);
            const totalInvalidAll = campaigns.reduce(
              (s, c) => s + Number(c.invalidImpressions || 0) + Number(c.invalidClicks || 0),
              0
            );
            const adminApiHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
            if (adminPanelSession?.token) adminApiHeaders['x-admin-token'] = adminPanelSession.token;
            if (firebaseIdToken) adminApiHeaders.Authorization = `Bearer ${firebaseIdToken}`;

            return (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">Ads Management &amp; Campaign Moderation</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Setujui, jeda, pratinjau, atau tolak kampanye iklan pengiklan, pantau telemetri per format, serta kelola slot Ad Unit Publisher ({adminAdUnits.length || adsenseConfigs.length} unit).
                </p>
              </div>

              {/* Format & Quality Telemetry Overview */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Total Impresi Valid</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {totalImprAll.toLocaleString('id-ID')}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Video 9:16 (Play / Fin / Skip)</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-0.5">
                    {totalVideoStarts} / {totalVideoComp} / {totalVideoSkips}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Interstitial Closes</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {totalInterCloses.toLocaleString('id-ID')}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Native Engagements</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {totalNativeEng.toLocaleString('id-ID')}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Traffic Tidak Valid</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
                    {totalInvalidAll.toLocaleString('id-ID')}
                  </p>
                </div>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!requireFirebaseAdmin()) return;
                  try {
                    await createAdCampaignDoc(
                      actorUid,
                      {
                        name: `Platform Ad: ${adTitle}`,
                        adType: 'banner',
                        bannerSize: adSize,
                        title: adTitle.trim(),
                        description: adDesc.trim(),
                        destinationUrl: adDest.trim(),
                        pricingModel: 'cpm',
                        bidRate: 1.0,
                        dailyBudget: 50,
                        totalBudget: 500,
                      },
                      true
                    );
                    setAdTitle('');
                    setAdDesc('');
                    setAdDest('');
                    await loadAdminData();
                    onNotify('success', 'Iklan platform langsung aktif.');
                  } catch (err: any) {
                    onNotify('error', err?.message || 'Gagal menerbitkan iklan.');
                  }
                }}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-5 gap-3"
              >
                <input type="text" required value={adTitle} onChange={(e) => setAdTitle(e.target.value)} placeholder="Judul Iklan Platform" className="px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs" />
                <input type="text" value={adDesc} onChange={(e) => setAdDesc(e.target.value)} placeholder="Deskripsi singkat" className="px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs" />
                <input type="url" required value={adDest} onChange={(e) => setAdDest(e.target.value)} placeholder="https://tujuan.com" className="px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs" />
                <select value={adSize} onChange={(e) => setAdSize(e.target.value as any)} className="px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs bg-white">
                  <option value="300x250">300x250</option>
                  <option value="728x90">728x90</option>
                  <option value="970x90">970x90</option>
                  <option value="300x600">300x600</option>
                  <option value="320x50">320x50</option>
                  <option value="responsive">Responsive</option>
                </select>
                <button type="submit" className="px-4 py-2 bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                  Publish Ad
                </button>
              </form>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm text-slate-900 dark:text-white">Semua Kampanye Iklan ({campaigns.length})</div>
                {campaigns.length === 0 ? (
                  <p className="p-6 text-xs text-slate-500 dark:text-slate-400">Belum ada kampanye iklan.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {campaigns.map((c) => {
                      const weightDraft = campaignWeights[c.id] || {
                        priorityWeight: Number(c.priorityWeight ?? 1),
                        qualityScore: Number(c.qualityScore ?? 80),
                      };
                      const rejectReasonDraft = campaignRejectReasons[c.id] ?? c.rejectionReason ?? '';
                      const isActive = c.status === 'active';
                      return (
                        <div key={c.id} className="p-4 space-y-3 text-xs">
                          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            <div className="space-y-1">
                              <p className="text-sm font-bold text-slate-900 dark:text-white">{c.name} — {c.title}</p>
                              <p className="font-mono text-slate-500 dark:text-slate-400">
                                {c.adType} ({c.bannerSize || 'responsive'}) · {c.pricingModel.toUpperCase()} ${c.bidRate} · Budget ${c.totalBudget} · Status: {c.status.toUpperCase()} · Priority: {c.priorityWeight ?? 1} · Quality: {c.qualityScore ?? 80}/100
                              </p>
                              <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                Impr: {(c.impressions || 0).toLocaleString('id-ID')} · Valid Clicks: {(c.validClicks || 0).toLocaleString('id-ID')}
                                {(c.videoStarts || 0) > 0 ? ` · Video Play ${c.videoStarts} / Fin ${c.videoCompletions || 0}` : ''}
                                {(c.interstitialCloses || 0) > 0 ? ` · Interstitial Close ${c.interstitialCloses}` : ''}
                                {(c.nativeEngagements || 0) > 0 ? ` · Native Engage ${c.nativeEngagements}` : ''}
                                {((c.invalidImpressions || 0) + (c.invalidClicks || 0)) > 0
                                  ? ` · Invalid ${(c.invalidImpressions || 0) + (c.invalidClicks || 0)}`
                                  : ''}
                              </p>
                              {c.rejectionReason && (
                                <p className="text-red-700 dark:text-red-400 font-medium">
                                  Alasan Penolakan: {c.rejectionReason}
                                </p>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setPreviewAdminCampaign(c)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md font-semibold cursor-pointer whitespace-nowrap"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Preview</span>
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    if (isFirebaseAdmin) {
                                      await updateDoc(doc(db, 'ad_campaigns', c.id), {
                                        status: 'active',
                                        rejectionReason: '',
                                        priorityWeight: weightDraft.priorityWeight,
                                        qualityScore: weightDraft.qualityScore,
                                        updatedAt: new Date().toISOString(),
                                      });
                                      await writeAuditLog(actorUid, 'admin', 'CAMPAIGN_APPROVED', 'ad_campaign', c.id);
                                    }
                                    await runServerAdminAction('campaign_status', {
                                      id: c.id,
                                      status: 'active',
                                      rejectionReason: '',
                                      priorityWeight: weightDraft.priorityWeight,
                                      qualityScore: weightDraft.qualityScore,
                                    }).catch(() => {});
                                    await loadAdminData();
                                    onNotify('success', 'Kampanye disetujui & aktif.');
                                  } catch (err: any) {
                                    onNotify('error', err?.message || 'Gagal menyetujui kampanye.');
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-700 text-white rounded-md font-semibold cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Approve</span>
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextStatus = isActive ? 'paused' : 'active';
                                  try {
                                    if (isFirebaseAdmin) {
                                      await updateDoc(doc(db, 'ad_campaigns', c.id), {
                                        status: nextStatus,
                                        updatedAt: new Date().toISOString(),
                                      });
                                      await writeAuditLog(
                                        actorUid,
                                        'admin',
                                        nextStatus === 'paused' ? 'CAMPAIGN_PAUSED' : 'CAMPAIGN_RESUMED',
                                        'ad_campaign',
                                        c.id
                                      );
                                    }
                                    await runServerAdminAction('campaign_status', {
                                      id: c.id,
                                      status: nextStatus,
                                    }).catch(() => {});
                                    await loadAdminData();
                                    onNotify('info', `Kampanye sekarang ${nextStatus.toUpperCase()}.`);
                                  } catch (err: any) {
                                    onNotify('error', err?.message || 'Gagal mengubah status kampanye.');
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 rounded-md font-semibold cursor-pointer whitespace-nowrap"
                              >
                                {isActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                                <span>{isActive ? 'Pause' : 'Resume'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const finalReason =
                                    rejectReasonDraft.trim() ||
                                    'Materi iklan atau URL tujuan belum sesuai kebijakan kualitas Shortlinku.';
                                  try {
                                    if (isFirebaseAdmin) {
                                      await updateDoc(doc(db, 'ad_campaigns', c.id), {
                                        status: 'rejected',
                                        rejectionReason: finalReason,
                                        updatedAt: new Date().toISOString(),
                                      });
                                      await writeAuditLog(actorUid, 'admin', 'CAMPAIGN_REJECTED', 'ad_campaign', c.id, finalReason);
                                    }
                                    await runServerAdminAction('campaign_status', {
                                      id: c.id,
                                      status: 'rejected',
                                      rejectionReason: finalReason,
                                    }).catch(() => {});
                                    await loadAdminData();
                                    onNotify('info', 'Kampanye ditolak.');
                                  } catch (err: any) {
                                    onNotify('error', err?.message || 'Gagal menolak kampanye.');
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 rounded-md font-semibold cursor-pointer whitespace-nowrap"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    if (isFirebaseAdmin) {
                                      await deleteDoc(doc(db, 'ad_campaigns', c.id));
                                    } else {
                                      await runServerAdminAction('delete_campaign', { id: c.id });
                                    }
                                    await loadAdminData();
                                  } catch (err: any) {
                                    onNotify('error', err?.message || 'Gagal menghapus kampanye.');
                                  }
                                }}
                                className="p-1.5 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-md cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                            <input
                              type="text"
                              value={rejectReasonDraft}
                              onChange={(e) => setCampaignRejectReasons({ ...campaignRejectReasons, [c.id]: e.target.value })}
                              placeholder="Alasan penolakan (jika ditolak)..."
                              className="sm:col-span-2 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-md"
                            />
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] text-slate-500 shrink-0">Priority:</span>
                              <input
                                type="number"
                                min="0.1"
                                step="0.1"
                                value={weightDraft.priorityWeight}
                                onChange={(e) =>
                                  setCampaignWeights({
                                    ...campaignWeights,
                                    [c.id]: { ...weightDraft, priorityWeight: Number(e.target.value) || 1 },
                                  })
                                }
                                className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-md font-mono"
                              />
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] text-slate-500 shrink-0">Quality:</span>
                              <input
                                type="number"
                                min="1"
                                max="100"
                                value={weightDraft.qualityScore}
                                onChange={(e) =>
                                  setCampaignWeights({
                                    ...campaignWeights,
                                    [c.id]: { ...weightDraft, qualityScore: Number(e.target.value) || 80 },
                                  })
                                }
                                className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-md font-mono"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    if (isFirebaseAdmin) {
                                      await updateDoc(doc(db, 'ad_campaigns', c.id), {
                                        priorityWeight: weightDraft.priorityWeight,
                                        qualityScore: weightDraft.qualityScore,
                                        updatedAt: new Date().toISOString(),
                                      });
                                    }
                                    await runServerAdminAction('campaign_status', {
                                      id: c.id,
                                      priorityWeight: weightDraft.priorityWeight,
                                      qualityScore: weightDraft.qualityScore,
                                    }).catch(() => {});
                                    await loadAdminData();
                                    onNotify('success', 'Skor kualitas & prioritas lelang kampanye disimpan.');
                                  } catch (err: any) {
                                    onNotify('error', err?.message || 'Gagal memperbarui skor kampanye.');
                                  }
                                }}
                                className="px-2.5 py-1.5 bg-slate-900 dark:bg-blue-700 text-white rounded-md font-semibold cursor-pointer shrink-0"
                              >
                                Simpan
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Publisher Ad Units Oversight */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-slate-900 dark:text-white">
                    Slot Ad Unit Publisher ({adminAdUnits.length})
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Moderasi unit iklan website eksternal (/ads.js)
                  </span>
                </div>
                {adminAdUnits.length === 0 ? (
                  <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
                    Belum ada unit iklan publisher yang tercatat di server.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                          <th className="py-2.5 px-4">Unit &amp; Publisher</th>
                          <th className="py-2.5 px-4">Domain</th>
                          <th className="py-2.5 px-4">Format &amp; Ukuran</th>
                          <th className="py-2.5 px-4 text-right">Impr / Click</th>
                          <th className="py-2.5 px-4">Status</th>
                          <th className="py-2.5 px-4 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {adminAdUnits.map((u) => (
                          <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="py-2.5 px-4">
                              <p className="font-bold text-slate-900 dark:text-white">{u.name}</p>
                              <p className="font-mono text-[11px] text-slate-400">{u.id} · Pub {u.userId.slice(0, 10)}</p>
                            </td>
                            <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300">
                              {u.websiteDomain}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-slate-700 dark:text-slate-200">
                              {u.format} ({u.size})
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                              {(u.impressions || 0).toLocaleString('id-ID')} / {(u.clicks || 0).toLocaleString('id-ID')}
                            </td>
                            <td className="py-2.5 px-4 font-semibold uppercase">
                              <span
                                className={
                                  u.status === 'active'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }
                              >
                                {u.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1.5">
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextSt = u.status === 'active' ? 'paused' : 'active';
                                  const resp = await fetch(`/api/admin/ad-units/${encodeURIComponent(u.id)}`, {
                                    method: 'PATCH',
                                    headers: adminApiHeaders,
                                    body: JSON.stringify({ status: nextSt }),
                                  });
                                  if (resp.ok) {
                                    setAdminAdUnits((prev) =>
                                      prev.map((it) => (it.id === u.id ? { ...it, status: nextSt } : it))
                                    );
                                    onNotify('info', `Ad Unit "${u.name}" diset ke ${nextSt.toUpperCase()}.`);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 border border-slate-300 dark:border-slate-700 rounded text-[11px] font-semibold cursor-pointer"
                              >
                                {u.status === 'active' ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                                <span>{u.status === 'active' ? 'Pause' : 'Resume'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const resp = await fetch(`/api/admin/ad-units/${encodeURIComponent(u.id)}`, {
                                    method: 'DELETE',
                                    headers: adminApiHeaders,
                                  });
                                  if (resp.ok) {
                                    setAdminAdUnits((prev) => prev.filter((it) => it.id !== u.id));
                                    onNotify('info', `Ad Unit "${u.name}" dihapus.`);
                                  }
                                }}
                                className="p-1 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5 inline" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
            );
          })()}

          {/* PROFILE SETTINGS TAB */}
          {tab === 'profile_settings' && (
            <AdminProfileSettingsTab
              firebaseUser={firebaseUser}
              userProfile={profile}
              isSuperAdmin={effectiveIsSuperAdmin}
              adminToken={adminPanelSession?.token}
              adminProfile={adminProfile}
              loginLogs={adminLoginLogs}
              avatarModalOpen={adminAvatarModalOpen}
              onCloseAvatarModal={() => setAdminAvatarModalOpen(false)}
              onOpenAvatarModal={() => setAdminAvatarModalOpen(true)}
              onRefreshProfile={loadAdminProfile}
              onGoogleUnlinked={async () => {
                await signOut(auth);
                await loadAdminProfile();
              }}
              onNotify={onNotify}
            />
          )}

          {/* IDENTITY VERIFICATION (KYC) TAB */}
          {tab === 'identity_verifications' && (() => {
            const handleAdminReviewKyc = async (v: IdentityVerification, decision: 'approved' | 'rejected') => {
              const rawNote = (kycNoteMap[v.id] ?? '').trim();
              const finalNote =
                rawNote ||
                (decision === 'approved'
                  ? 'Identitas & wajah disetujui oleh Admin.'
                  : 'Ditolak oleh Admin. Pastikan foto e-KTP jelas dan wajah sesuai KTP.');
              setKycBusyId(v.id);
              try {
                if (isFirebaseAdmin) {
                  await adminReviewIdentityVerificationDoc(v, decision, actorUid, finalNote);
                }
                await runServerAdminAction(decision === 'approved' ? 'kyc_approve' : 'kyc_reject', {
                  id: v.id,
                  userId: v.userId,
                  note: finalNote,
                  verification: v,
                }).catch((err) => {
                  if (!isFirebaseAdmin) throw err;
                });
                await loadAdminData();
                await refreshAccount();
                onNotify(
                  decision === 'approved' ? 'success' : 'info',
                  decision === 'approved'
                    ? `Verifikasi identitas @${v.username} DISETUJUI. Badge Terverifikasi & fitur penarikan aktif.`
                    : `Verifikasi identitas @${v.username} DITOLAK oleh Admin.`
                );
              } catch (err: any) {
                onNotify('error', err?.message || 'Gagal memperbarui status verifikasi identitas.');
              } finally {
                setKycBusyId(null);
              }
            };

            const pendingKycCount = identityVerifications.filter((v) => v.status === 'pending').length;
            const approvedKycCount = identityVerifications.filter((v) => v.status === 'approved').length;
            const rejectedKycCount = identityVerifications.filter((v) => v.status === 'rejected').length;
            const visibleKycs = identityVerifications.filter((v) => kycFilter === 'all' || v.status === kycFilter);

            return (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                      Permintaan Verifikasi Identitas (KYC) ({identityVerifications.length})
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Persetujuan dan penolakan dapat diproses otomatis oleh Sistem maupun secara manual (atau override) oleh Admin untuk pemberian Badge Terverifikasi Publisher &amp; syarat penarikan pembayaran.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Total Pengajuan</p>
                    <p className="text-lg font-bold font-mono text-slate-900 dark:text-white">{identityVerifications.length}</p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 rounded-xl p-3.5">
                    <p className="text-[11px] text-amber-700 dark:text-amber-400">Menunggu Review Admin</p>
                    <p className="text-lg font-bold font-mono text-amber-800 dark:text-amber-300">{pendingKycCount}</p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 rounded-xl p-3.5">
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-400">Disetujui (Verified)</p>
                    <p className="text-lg font-bold font-mono text-emerald-800 dark:text-emerald-300">{approvedKycCount}</p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 rounded-xl p-3.5">
                    <p className="text-[11px] text-red-700 dark:text-red-400">Ditolak</p>
                    <p className="text-lg font-bold font-mono text-red-800 dark:text-red-300">{rejectedKycCount}</p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {([
                    { id: 'all', label: `Semua (${identityVerifications.length})` },
                    { id: 'pending', label: `Menunggu Review (${pendingKycCount})` },
                    { id: 'approved', label: `Disetujui (${approvedKycCount})` },
                    { id: 'rejected', label: `Ditolak (${rejectedKycCount})` },
                  ] as const).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setKycFilter(f.id)}
                      className={`px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                        kycFilter === f.id
                          ? 'bg-slate-900 dark:bg-blue-700 border-slate-900 dark:border-blue-700 text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {visibleKycs.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    Belum ada permintaan verifikasi identitas pada kategori ini.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {visibleKycs.map((v) => {
                      const ktpSrc = resolveKycImageSrc(v.ktpImageUrl, v.ktpImageData, {
                        token: firebaseIdToken,
                        adminToken: adminPanelSession?.token,
                      });
                      const selfieSrc = resolveKycImageSrc(v.selfieImageUrl, v.selfieImageData, {
                        token: firebaseIdToken,
                        adminToken: adminPanelSession?.token,
                      });
                      return (
                        <div key={v.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-bold text-slate-900 dark:text-white">{v.fullName || v.username}</span>
                                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">@{v.username}</span>
                                {v.status === 'approved' && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                                    <BadgeCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                                    DISETUJUI
                                  </span>
                                )}
                                {v.status === 'rejected' && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-[11px] font-bold text-red-800 dark:text-red-300">
                                    <XCircle className="w-3.5 h-3.5" />
                                    DITOLAK
                                  </span>
                                )}
                                {v.status === 'pending' && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                                    <ShieldAlert className="w-3.5 h-3.5" />
                                    MENUNGGU REVIEW
                                  </span>
                                )}
                                {v.reviewedByType && (
                                  <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono uppercase text-slate-700 dark:text-slate-300">
                                    Keputusan: {v.reviewedByType}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                                ID: {v.id} · UID: {v.userId} · {v.email || '-'} · Dikirim:{' '}
                                {new Date(v.createdAt).toLocaleString('id-ID')}
                              </p>
                            </div>
                            <div className="text-right font-mono text-xs shrink-0">
                              <p className="text-slate-500 dark:text-slate-400">Kecocokan Wajah Sistem</p>
                              <p
                                className={`font-bold ${
                                  (v.systemScore || 0) >= 65 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                                }`}
                              >
                                {v.systemScore ?? 0}% · {v.faceMatched ? 'Wajah Cocok & Terdeteksi' : 'Perlu Cek Manual'}
                              </p>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                            {/* Data KTP */}
                            <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg p-3.5 space-y-2 text-xs">
                              <p className="font-bold text-slate-900 dark:text-white">Data e-KTP Terdeteksi</p>
                              <div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">NIK</p>
                                <p className="font-mono font-bold text-slate-900 dark:text-white">{v.nik || '-'}</p>
                              </div>
                              <div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">Nama Lengkap</p>
                                <p className="font-semibold text-slate-900 dark:text-white">{v.fullName || '-'}</p>
                              </div>
                              <div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">Tanggal Lahir</p>
                                <p className="font-mono text-slate-900 dark:text-white">{v.birthDate || '-'}</p>
                              </div>
                              <div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">Alamat Lengkap</p>
                                <p className="text-slate-800 dark:text-slate-200 leading-relaxed">{v.address || '-'}</p>
                              </div>
                              {v.systemDetectedSummary && (
                                <div className="pt-2 border-t border-slate-200 dark:border-slate-700">
                                  <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">Analisis Sistem:</p>
                                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">{v.systemDetectedSummary}</p>
                                </div>
                              )}
                            </div>

                            {/* Foto e-KTP */}
                            <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-3 space-y-2">
                              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Foto e-KTP</p>
                              {ktpSrc ? (
                                <img
                                  src={ktpSrc}
                                  alt={`KTP ${v.fullName}`}
                                  onError={(e) => {
                                    if (v.ktpImageData && e.currentTarget.src !== v.ktpImageData) {
                                      e.currentTarget.src = v.ktpImageData;
                                    }
                                  }}
                                  className="w-full h-44 object-contain bg-slate-900 rounded-md"
                                />
                              ) : (
                                <div className="h-44 bg-slate-100 dark:bg-slate-800 rounded-md flex items-center justify-center text-xs text-slate-400">
                                  Foto e-KTP tidak tersedia
                                </div>
                              )}
                            </div>

                            {/* Foto Scan Wajah */}
                            <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-3 space-y-2">
                              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Foto Scan Wajah (Kamera)</p>
                              {selfieSrc ? (
                                <img
                                  src={selfieSrc}
                                  alt={`Wajah ${v.fullName}`}
                                  onError={(e) => {
                                    if (v.selfieImageData && e.currentTarget.src !== v.selfieImageData) {
                                      e.currentTarget.src = v.selfieImageData;
                                    }
                                  }}
                                  className="w-full h-44 object-contain bg-slate-900 rounded-md"
                                />
                              ) : (
                                <div className="h-44 bg-slate-100 dark:bg-slate-800 rounded-md flex items-center justify-center text-xs text-slate-400">
                                  Foto wajah tidak tersedia
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Admin Action Bar */}
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                            <input
                              type="text"
                              value={String(kycNoteMap[v.id] ?? v.reviewNote ?? '')}
                              onChange={(e) => setKycNoteMap({ ...kycNoteMap, [v.id]: e.target.value })}
                              placeholder="Catatan Admin atau alasan penolakan (opsional saat setujui, disarankan saat tolak)..."
                              className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs"
                            />
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={kycBusyId === v.id}
                                onClick={() => handleAdminReviewKyc(v, 'approved')}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{kycBusyId === v.id ? 'Memproses...' : 'Setujui (Approve)'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={kycBusyId === v.id}
                                onClick={() => handleAdminReviewKyc(v, 'rejected')}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-950 text-red-800 dark:text-red-300 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Tolak (Reject)</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {/* ARTICLES TAB (DI BAWAH NOTIFIKASI) */}
          {tab === 'articles' && (
            <ArticlesTab
              adminUid={actorUid}
              isFirebaseAdmin={isFirebaseAdmin}
              articles={articles}
              onRunServerAction={runServerAdminAction}
              onRefresh={async () => {
                await loadAdminData();
              }}
              onNotify={onNotify}
            />
          )}

          {/* PUSAT BANTUAN TAB (TUTORIAL, PELATIHAN & PANDUAN) */}
          {tab === 'help_center' && (
            <HelpCenterTab
              adminUid={actorUid}
              isFirebaseAdmin={isFirebaseAdmin}
              helpArticles={helpArticles}
              onRunServerAction={runServerAdminAction}
              onRefresh={async () => {
                await loadAdminData();
              }}
              onNotify={onNotify}
            />
          )}

          {/* THEME EDITOR TAB (DI BAWAH PROFILE SETTINGS -> VERIFIKASI IDENTITAS) */}
          {tab === 'theme_editor' && (
            <ThemeEditorTab
              adminUid={actorUid}
              isFirebaseAdmin={isFirebaseAdmin}
              settings={settings}
              onSaveSettingsServer={(nextSettings) => runServerAdminAction('update_settings', nextSettings)}
              onRefresh={async () => {
                await refreshAccount();
                await loadAdminData();
              }}
              onNotify={onNotify}
            />
          )}

          {/* AD NETWORK CONTROL CENTER TABS */}
          {(tab === 'finance_ledger' || tab === 'fraud_appeals' || tab === 'rbac_premium') && (
            <AdminNetworkControlTabs
              tab={tab}
              adminToken={adminPanelSession?.token}
              users={users}
              onRefresh={async () => {
                await refreshAccount();
                await loadAdminData();
              }}
              onNotify={onNotify}
            />
          )}

          {/* AD TRAFFIC HEALTH MONITOR */}
          {tab === 'ad_traffic_health' && (
            <AdTrafficHealthTab
              adminToken={adminPanelSession?.token}
              firebaseIdToken={firebaseIdToken}
              onNotify={onNotify}
            />
          )}

          {/* FRAUD DETECTION, IP BLACKLIST & SECURITY AUDIT */}
          {tab === 'fraud_detection' && (
            <FraudDetectionTab
              adminToken={adminPanelSession?.token}
              firebaseIdToken={firebaseIdToken}
              campaigns={campaigns}
              onRefreshParent={loadAdminData}
              onNotify={onNotify}
            />
          )}

          {/* AD REPORTS MANAGEMENT */}
          {tab === 'ad_reports' && (
            <AdReportsManagementPanel
              campaigns={campaigns}
              onCampaignUpdated={(cid, nextStatus) => {
                setCampaigns((prev) =>
                  prev.map((c) => (c.id === cid ? { ...c, status: nextStatus } : c))
                );
                void loadAdminData();
              }}
            />
          )}

          {/* EXTRA TABS */}
          {(['cpm', 'withdrawals', 'websites', 'analytics', 'notifications', 'website_settings', 'system'] as string[]).includes(tab) && (
            <AdminExtraTabs
              tab={tab}
              adminUid={actorUid}
              adminToken={adminPanelSession?.token}
              isFirebaseAdmin={isFirebaseAdmin}
              users={users}
              websites={websites}
              campaigns={campaigns}
              withdrawals={withdrawals}
              topups={topups}
              clicks={clicks}
              tickets={tickets}
              auditLogs={auditLogs}
              cpmRates={cpmRates}
              settings={settings}
              onSaveSettingsServer={(nextSettings) => runServerAdminAction('update_settings', nextSettings)}
              onRunServerAction={runServerAdminAction}
              onRefresh={async () => {
                await refreshAccount();
                await loadAdminData();
              }}
              onTicketUpdated={(updated) => {
                setTickets((prev) => prev.map((tk) => (tk.id === updated.id ? { ...tk, ...updated } : tk)));
              }}
              onNotify={onNotify}
            />
          )}
        </main>
      </div>

      <CampaignPreviewModal
        campaign={previewAdminCampaign}
        onClose={() => setPreviewAdminCampaign(null)}
      />

      {/* Inspect User Data & Traffic Modal */}
      {inspectUser && (() => {
        const m = getUserMetrics(inspectUser.uid);
        const countries = Array.from(m.countryCounts.entries()).sort((a, b) => b[1] - a[1]);
        const devices = Array.from(m.deviceCounts.entries()).sort((a, b) => b[1] - a[1]);
        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-3xl w-full p-6 space-y-5 my-auto max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden shrink-0 flex items-center justify-center text-sm font-bold text-slate-700 dark:text-slate-200">
                    {inspectUser.avatarUrl ? (
                      <img src={inspectUser.avatarUrl} alt={inspectUser.fullName} className="w-full h-full object-cover" />
                    ) : (
                      inspectUser.fullName.charAt(0).toUpperCase()
                    )}
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                      <span>{inspectUser.fullName}</span>
                      <VerificationBadge
                        user={inspectUser}
                        size="sm"
                        label={
                          inspectUser.role === 'admin' || inspectUser.role === 'super_admin'
                            ? 'Admin Terverifikasi'
                            : 'Verified Publisher'
                        }
                        className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-[11px] font-bold text-blue-800 dark:text-blue-300"
                      />
                    </h3>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      @{inspectUser.username} · {inspectUser.email || '-'} · UID: {inspectUser.uid}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectUser(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Account & Financial Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3">
                  <p className="text-slate-500 dark:text-slate-400">Role / Status</p>
                  <p className="font-bold uppercase text-slate-900 dark:text-white mt-0.5">
                    {inspectUser.role} ·{' '}
                    {inspectUser.status === 'suspended'
                      ? `SUSPENDED (${inspectUser.suspendDays || 7} HARI)`
                      : inspectUser.status === 'banned'
                      ? inspectUser.banType === 'permanent'
                        ? 'BANNED PERMANEN'
                        : 'BANNED SEMENTARA'
                      : inspectUser.status}
                  </p>
                  {(inspectUser.violationCount || 0) > 0 && (
                    <p className="text-[10px] text-red-700 dark:text-red-400 font-mono mt-0.5">
                      Pelanggaran: {inspectUser.violationCount}x
                    </p>
                  )}
                </div>
                <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3">
                  <p className="text-slate-500 dark:text-slate-400">Saldo Publisher</p>
                  <p className="font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-0.5">{formatUsdClean(inspectUser.availableBalance)}</p>
                </div>
                <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3">
                  <p className="text-slate-500 dark:text-slate-400">Total Earnings</p>
                  <p className="font-bold font-mono text-slate-900 dark:text-white mt-0.5">{formatUsdClean(inspectUser.totalEarnings)}</p>
                </div>
                <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3">
                  <p className="text-slate-500 dark:text-slate-400">Saldo Advertiser</p>
                  <p className="font-bold font-mono text-blue-700 dark:text-blue-400 mt-0.5">{formatUsdClean(inspectUser.advertiserBalance)}</p>
                </div>
              </div>
              {inspectUser.status !== 'active' && inspectUser.moderationReason && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                  <strong>Catatan Moderasi:</strong> {inspectUser.moderationReason}
                  {inspectUser.status === 'suspended' && inspectUser.suspendedUntil && (
                    <span className="ml-2 font-mono">
                      (Aktif kembali: {new Date(inspectUser.suspendedUntil).toLocaleString('id-ID')})
                    </span>
                  )}
                </div>
              )}

              {/* Traffic Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-700 dark:text-slate-300">
                <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-3.5 space-y-1">
                  <p className="font-bold text-slate-900 dark:text-white">Ringkasan Traffic</p>
                  <p>Total Klik: <span className="font-mono font-bold text-slate-900 dark:text-white">{m.totalTraffic}</span></p>
                  <p>Klik Valid: <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">{m.validTraffic}</span></p>
                  <p>Bot / Invalid: <span className="font-mono font-bold text-red-700 dark:text-red-400">{m.invalidTraffic}</span></p>
                </div>
                <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-3.5 space-y-1">
                  <p className="font-bold text-slate-900 dark:text-white">Traffic Negara</p>
                  {countries.length === 0 ? (
                    <p className="text-slate-400 dark:text-slate-500">Belum ada klik tercatat</p>
                  ) : (
                    countries.slice(0, 4).map(([code, cnt]) => (
                      <p key={code} className="font-mono">{code}: <span className="font-bold text-slate-900 dark:text-white">{cnt}</span></p>
                    ))
                  )}
                </div>
                <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-3.5 space-y-1">
                  <p className="font-bold text-slate-900 dark:text-white">Perangkat &amp; Aset</p>
                  {devices.map(([dev, cnt]) => (
                    <p key={dev} className="font-mono uppercase">{dev}: <span className="font-bold text-slate-900 dark:text-white">{cnt}</span></p>
                  ))}
                  <p className="text-slate-500 dark:text-slate-400 pt-1">
                    {m.uShorts.length} Short · {m.uDirects.length} Direct · {m.uWebs.length} Site · {m.uCmps.length} Iklan
                  </p>
                </div>
              </div>

              {/* User Short Links */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">Tautan Milik Pengguna ({m.uShorts.length} Short Links · {m.uDirects.length} Direct Links)</h4>
                {m.uShorts.length === 0 && m.uDirects.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">Pengguna ini belum membuat tautan.</p>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden max-h-44 overflow-y-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="py-2 px-3">Slug / Code</th>
                          <th className="py-2 px-3">Tujuan</th>
                          <th className="py-2 px-3 text-right">Klik</th>
                          <th className="py-2 px-3 text-right">Earnings</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                        {m.uShorts.map((l) => (
                          <tr key={l.id}>
                            <td className="py-2 px-3 font-mono font-semibold text-blue-700 dark:text-blue-400">/{l.slug}</td>
                            <td className="py-2 px-3 max-w-[260px] truncate">{l.originalUrl}</td>
                            <td className="py-2 px-3 text-right font-mono">{l.totalClicks} ({l.validClicks} valid)</td>
                            <td className="py-2 px-3 text-right font-mono">{formatUsdClean(l.earnings)}</td>
                          </tr>
                        ))}
                        {m.uDirects.map((d) => (
                          <tr key={d.id}>
                            <td className="py-2 px-3 font-mono font-semibold text-emerald-700 dark:text-emerald-400">/direct/{d.code}</td>
                            <td className="py-2 px-3 max-w-[260px] truncate">{d.destinationUrl}</td>
                            <td className="py-2 px-3 text-right font-mono">{d.totalClicks} ({d.validClicks} valid)</td>
                            <td className="py-2 px-3 text-right font-mono">{formatUsdClean(d.earnings)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Latest Clicks */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">Log Traffic Klik Terakhir ({m.uClicks.length})</h4>
                {m.uClicks.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">Belum ada klik tercatat pada log traffic.</p>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden max-h-44 overflow-y-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="py-2 px-3">Waktu</th>
                          <th className="py-2 px-3">Negara / Device</th>
                          <th className="py-2 px-3">Referrer</th>
                          <th className="py-2 px-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                        {m.uClicks.slice(0, 15).map((c) => (
                          <tr key={c.id}>
                            <td className="py-2 px-3 font-mono">{new Date(c.createdAt).toLocaleString('id-ID')}</td>
                            <td className="py-2 px-3">{c.country} · {c.device} ({c.browser || '-'})</td>
                            <td className="py-2 px-3 max-w-[160px] truncate">{c.referrer || 'Direct'}</td>
                            <td className="py-2 px-3 font-bold uppercase">{c.isValid ? 'VALID' : 'INVALID'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Edit User Modal */}
      {editUser && (() => {
        const originalTarget = users.find((x) => x.uid === editUser.uid) || editUser;
        const targetIsSuperAdmin =
          originalTarget.role === 'super_admin' || originalTarget.email === 'nadiafebriana310@gmail.com';
        const isSuperAdminAccountOwner = Boolean(effectiveIsSuperAdmin && firebaseUser?.uid === editUser.uid);
        const canChangeTargetRole = targetIsSuperAdmin ? isSuperAdminAccountOwner : true;
        const targetPermanentlyDeleted = originalTarget.deletionStatus === 'deleted';
        const statusLocked = targetPermanentlyDeleted || (targetIsSuperAdmin && !isSuperAdminAccountOwner);
        const effectiveStatus = statusLocked ? originalTarget.status : editUser.status;
        const activeSuspendDays = ([7, 14, 30].includes(Number(editUser.suspendDays))
          ? Number(editUser.suspendDays)
          : 7) as 7 | 14 | 30;
        const activeBanType = editUser.banType === 'permanent' ? 'permanent' : 'temporary';

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (targetPermanentlyDeleted) {
                  onNotify('error', 'Akun yang telah dihapus permanen tidak dapat diubah atau diaktifkan kembali.');
                  return;
                }
                if (!canChangeTargetRole && editUser.role !== originalTarget.role) {
                  onNotify('error', 'Role akun super_admin hanya dapat diubah oleh pemilik akun super_admin itu sendiri.');
                  return;
                }
                try {
                  const nowIso = new Date().toISOString();
                  const finalRole = canChangeTargetRole ? editUser.role : originalTarget.role;
                  const finalStatus = effectiveStatus;
                  const moderationFields: Record<string, any> = {};

                  if (finalStatus === 'suspended') {
                    const days = activeSuspendDays;
                    const untilMs = Date.now() + days * 86400000;
                    moderationFields.suspendDays = days;
                    moderationFields.suspendedAt = nowIso;
                    moderationFields.suspendedUntil = new Date(untilMs).toISOString();
                    moderationFields.suspendedUntilMs = untilMs;
                    moderationFields.banType = '';
                    moderationFields.bannedAt = '';
                    moderationFields.moderationSource = 'admin';
                    moderationFields.moderationReason =
                      (editUser.moderationReason || '').trim() ||
                      `Akun ditangguhkan (Suspend) selama ${days} hari oleh Admin.`;
                  } else if (finalStatus === 'banned') {
                    moderationFields.suspendDays = 0;
                    moderationFields.suspendedAt = '';
                    moderationFields.suspendedUntil = '';
                    moderationFields.suspendedUntilMs = 0;
                    moderationFields.banType = activeBanType;
                    moderationFields.bannedAt = nowIso;
                    moderationFields.moderationSource = 'admin';
                    moderationFields.moderationReason =
                      (editUser.moderationReason || '').trim() ||
                      (activeBanType === 'permanent'
                        ? 'Akun dibanned permanen oleh Admin karena pelanggaran berat. Hubungi Admin untuk pengajuan banding/aktivasi.'
                        : 'Akun dibanned sementara oleh Admin. Hubungi Admin untuk verifikasi dan aktivasi kembali.');
                  } else {
                    moderationFields.suspendDays = 0;
                    moderationFields.suspendedAt = '';
                    moderationFields.suspendedUntil = '';
                    moderationFields.suspendedUntilMs = 0;
                    moderationFields.banType = '';
                    moderationFields.bannedAt = '';
                    moderationFields.moderationReason = '';
                    moderationFields.moderationSource = '';
                    if (resetViolations) {
                      moderationFields.violationCount = 0;
                    }
                  }

                  const badgeUpdates: Record<string, any> =
                    finalRole === 'admin' || finalRole === 'super_admin'
                      ? {}
                      : {
                          identityVerified: Boolean(editUser.identityVerified),
                          identityVerificationStatus: editUser.identityVerified ? 'approved' : 'unverified',
                          identityVerifiedAt: editUser.identityVerified
                            ? originalTarget.identityVerifiedAt || nowIso
                            : '',
                          identityReviewedByType:
                            Boolean(editUser.identityVerified) !== Boolean(originalTarget.identityVerified)
                              ? 'admin'
                              : originalTarget.identityReviewedByType || '',
                          identityRejectionReason: editUser.identityVerified
                            ? ''
                            : Boolean(originalTarget.identityVerified)
                            ? 'Badge verifikasi dinonaktifkan oleh Admin.'
                            : originalTarget.identityRejectionReason || '',
                        };

                  const updates: Record<string, any> = {
                    role: finalRole,
                    adminSubRole:
                      finalRole === 'admin' || finalRole === 'super_admin'
                        ? editUser.adminSubRole || (finalRole === 'super_admin' ? 'super_admin' : 'support_admin')
                        : '',
                    status: finalStatus,
                    availableBalance: Number(editUser.availableBalance) || 0,
                    advertiserBalance: Number(editUser.advertiserBalance) || 0,
                    customCpmOverride: Number(editUser.customCpmOverride) || 0,
                    ...moderationFields,
                    ...badgeUpdates,
                  };

                  if (isFirebaseAdmin) {
                    await updateDoc(doc(db, 'users', editUser.uid), {
                      ...updates,
                      updatedAt: nowIso,
                    });

                    // Sinkronkan koleksi /admins/{uid} agar akses Admin/Super Admin langsung berlaku di Firestore Rules
                    if (finalRole === 'admin' || finalRole === 'super_admin') {
                      await setDoc(doc(db, 'admins', editUser.uid), {
                        uid: editUser.uid,
                        email: originalTarget.email || '',
                        role: finalRole,
                        updatedAt: nowIso,
                      });
                    } else if (!targetIsSuperAdmin && (originalTarget.role === 'admin' || originalTarget.role === 'super_admin')) {
                      await deleteDoc(doc(db, 'admins', editUser.uid)).catch(() => {});
                    }

                    // Kirim notifikasi akun ke pengguna bila status moderasi berubah
                    if (finalStatus !== originalTarget.status || finalStatus === 'suspended' || finalStatus === 'banned') {
                      const notifId = generateId('ntf');
                      await setDoc(doc(db, 'notifications', notifId), {
                        id: notifId,
                        userId: editUser.uid,
                        type: finalStatus === 'active' ? 'system' : 'warning',
                        title:
                          finalStatus === 'suspended'
                            ? `Akun Disuspend ${activeSuspendDays} Hari`
                            : finalStatus === 'banned'
                            ? activeBanType === 'permanent'
                              ? 'Akun Dibanned Permanen'
                              : 'Akun Dibanned Sementara'
                            : 'Akun Diaktifkan Kembali',
                        message:
                          finalStatus === 'active'
                            ? 'Status akun Anda telah diaktifkan kembali oleh Admin dan dapat login seperti biasa.'
                            : moderationFields.moderationReason,
                        isRead: false,
                        createdAt: nowIso,
                      }).catch(() => {});
                    }

                    await writeAuditLog(
                      actorUid,
                      'admin',
                      'USER_EDITED_BY_ADMIN',
                      'user',
                      editUser.uid,
                      `role=${updates.role} status=${updates.status} suspendDays=${updates.suspendDays || 0} banType=${updates.banType || '-'} bal=${updates.availableBalance}`
                    );
                    await runServerAdminAction('update_user', { uid: editUser.uid, ...updates }).catch(() => {});
                  } else {
                    await runServerAdminAction('update_user', { uid: editUser.uid, ...updates });
                  }
                  if (originalTarget.status === 'pending' && (finalStatus === 'active' || finalStatus === 'banned')) {
                    await dispatchRegistrationDecisionEmail(
                      originalTarget,
                      finalStatus === 'active' ? 'approve' : 'reject',
                      moderationFields.moderationReason
                    ).catch(() => null);
                  }
                  setEditUser(null);
                  await loadAdminData();
                  onNotify('success', 'Data, status moderasi & saldo pengguna diperbarui.');
                } catch (err: any) {
                  onNotify('error', err?.message || 'Gagal memperbarui data pengguna.');
                }
              }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-lg w-full p-6 space-y-4 my-auto max-h-[92vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <span>Edit Pengguna: {editUser.fullName}</span>
                  <VerificationBadge user={editUser} />
                </h3>
                <button
                  type="button"
                  onClick={() => setEditUser(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {targetPermanentlyDeleted && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-900 dark:text-red-200">
                  <strong>Akun Dihapus Permanen:</strong> Akun ini telah dihapus secara permanen setelah melewati masa 30 hari dan tidak dapat diaktifkan kembali maupun digunakan lagi.
                </div>
              )}
              {targetIsSuperAdmin && !isSuperAdminAccountOwner && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                  <strong>Akun super_admin Dilindungi:</strong> Role dan status akun super_admin tidak dapat diubah menjadi admin, advertiser, atau publisher oleh akun lain. Hanya pemilik akun super_admin itu sendiri yang dapat mengubah role ini.
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Role</label>
                  <select
                    disabled={!canChangeTargetRole}
                    value={(canChangeTargetRole ? editUser.role : originalTarget.role) || 'publisher'}
                    onChange={(e) => setEditUser({ ...editUser, role: e.target.value as any })}
                    className={`w-full px-3 py-2 border rounded-lg text-sm ${
                      canChangeTargetRole
                        ? 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-slate-100'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <option value="publisher">publisher</option>
                    <option value="advertiser">advertiser</option>
                    <option value="both">both (Publisher + Advertiser)</option>
                    <option value="admin">admin</option>
                    {(effectiveIsSuperAdmin || originalTarget.role === 'super_admin') && (
                      <option value="super_admin">super_admin</option>
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Status</label>
                  <select
                    disabled={statusLocked}
                    value={effectiveStatus || 'active'}
                    onChange={(e) => {
                      const nextStatus = e.target.value as UserProfile['status'];
                      setEditUser({
                        ...editUser,
                        status: nextStatus,
                        suspendDays: nextStatus === 'suspended' ? activeSuspendDays : editUser.suspendDays,
                        banType: nextStatus === 'banned' ? activeBanType : editUser.banType,
                      });
                    }}
                    className={`w-full px-3 py-2 border rounded-lg text-sm ${
                      statusLocked
                        ? 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-500 cursor-not-allowed'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <option value="active">active</option>
                    <option value="pending">pending</option>
                    <option value="suspended">suspended</option>
                    <option value="banned">banned</option>
                  </select>
                </div>
              </div>

              {(editUser.role === 'admin' || editUser.role === 'super_admin') && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Sub-Role Administrator (RBAC Matrix)
                  </label>
                  <select
                    value={editUser.adminSubRole || (editUser.role === 'super_admin' ? 'super_admin' : 'support_admin')}
                    onChange={(e) =>
                      setEditUser({ ...editUser, adminSubRole: e.target.value as AdminSubRole })
                    }
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                  >
                    <option value="super_admin">super_admin — Kendali Penuh Sistem</option>
                    <option value="finance_admin">finance_admin — Keuangan &amp; Ledger</option>
                    <option value="publisher_manager">publisher_manager — Publisher &amp; Domain</option>
                    <option value="advertiser_manager">advertiser_manager — Pengiklan &amp; Paket</option>
                    <option value="campaign_reviewer">campaign_reviewer — Moderasi Iklan</option>
                    <option value="support_admin">support_admin — Tiket &amp; Live Chat</option>
                    <option value="technical_admin">technical_admin — SEO, API &amp; Webhook</option>
                    <option value="analyst">analyst — Data &amp; Laporan</option>
                  </select>
                </div>
              )}

              {/* Di bawah Status: Mode Suspend (7/14/30 Hari) & Mode Banned (Sementara/Permanen) */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white">Mode Suspend &amp; Banned Akun</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Pelanggaran tercatat: <span className="font-mono font-bold text-slate-800 dark:text-slate-200">{originalTarget.violationCount || 0}x</span>
                    </p>
                  </div>
                  {effectiveStatus !== 'active' && !statusLocked && (
                    <button
                      type="button"
                      onClick={() => setEditUser({ ...editUser, status: 'active' })}
                      className="px-2.5 py-1 bg-emerald-700 text-white rounded-md text-[11px] font-semibold cursor-pointer"
                    >
                      Nonaktifkan Pembatasan (Aktifkan)
                    </button>
                  )}
                </div>

                {/* Mode Suspend & Hari (7, 14, 30 hari) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-semibold text-amber-900 dark:text-amber-300">
                      Mode Suspend (7 – 30 Hari · Tidak bisa masuk sebelum berakhir)
                    </label>
                    <span className="text-[10px] font-mono font-bold uppercase text-amber-800 dark:text-amber-400">
                      {effectiveStatus === 'suspended' ? 'AKTIF' : 'NONAKTIF'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {([7, 14, 30] as const).map((days) => {
                      const selected = effectiveStatus === 'suspended' && activeSuspendDays === days;
                      return (
                        <button
                          key={days}
                          type="button"
                          disabled={statusLocked}
                          onClick={() =>
                            setEditUser({
                              ...editUser,
                              status: 'suspended',
                              suspendDays: days,
                            })
                          }
                          className={`py-1.5 px-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                            selected
                              ? 'bg-amber-600 border-amber-700 text-white'
                              : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-950/50'
                          }`}
                        >
                          {days} Hari
                        </button>
                      );
                    })}
                  </div>
                  {effectiveStatus === 'suspended' && (
                    <p className="text-[11px] text-amber-800 dark:text-amber-300">
                      Akun akan otomatis aktif kembali pada:{' '}
                      <span className="font-mono font-semibold">
                        {new Date(Date.now() + activeSuspendDays * 86400000).toLocaleString('id-ID')}
                      </span>
                    </p>
                  )}
                </div>

                {/* Mode Banned (Sementara / Permanen) */}
                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-semibold text-red-900 dark:text-red-300">
                      Mode Banned (Wajib hubungi Admin untuk aktivasi ulang)
                    </label>
                    <span className="text-[10px] font-mono font-bold uppercase text-red-800 dark:text-red-400">
                      {effectiveStatus === 'banned' ? 'AKTIF' : 'NONAKTIF'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={statusLocked}
                      onClick={() =>
                        setEditUser({
                          ...editUser,
                          status: 'banned',
                          banType: 'temporary',
                        })
                      }
                      className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                        effectiveStatus === 'banned' && activeBanType === 'temporary'
                          ? 'bg-red-600 border-red-700 text-white'
                          : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-red-50 dark:hover:bg-red-950/50'
                      }`}
                    >
                      Banned Sementara
                    </button>
                    <button
                      type="button"
                      disabled={statusLocked}
                      onClick={() =>
                        setEditUser({
                          ...editUser,
                          status: 'banned',
                          banType: 'permanent',
                        })
                      }
                      className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                        effectiveStatus === 'banned' && activeBanType === 'permanent'
                          ? 'bg-red-800 border-red-900 text-white'
                          : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-red-50 dark:hover:bg-red-950/50'
                      }`}
                    >
                      Banned Permanen
                    </button>
                  </div>
                </div>

                {/* Alasan & Reset Pelanggaran */}
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Alasan Suspend / Banned (ditampilkan ke pengguna)
                  </label>
                  <input
                    type="text"
                    disabled={statusLocked}
                    value={editUser.moderationReason || ''}
                    onChange={(e) => setEditUser({ ...editUser, moderationReason: e.target.value })}
                    placeholder="Contoh: Aktivitas bot traffic atau URL phishing terdeteksi"
                    className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                {effectiveStatus === 'active' && (originalTarget.violationCount || 0) > 0 && (
                  <label className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={resetViolations}
                      onChange={(e) => setResetViolations(e.target.checked)}
                    />
                    <span>Reset hitungan pelanggaran menjadi 0 saat mengaktifkan akun</span>
                  </label>
                )}
              </div>

              {/* Badge Verifikasi Publisher (Admin/Super Admin otomatis; Publisher melalui KYC/Admin) */}
              <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/40 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <BadgeCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>Badge Verifikasi Pengguna</span>
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                      {(editUser.role === 'admin' || editUser.role === 'super_admin')
                        ? 'Akun Admin dan Super Admin otomatis memiliki Badge Terverifikasi tanpa perlu verifikasi identitas.'
                        : (editUser.role === 'publisher' || editUser.role === 'both')
                        ? 'Publisher wajib melakukan verifikasi identitas untuk mendapatkan badge, atau Admin & Super Admin dapat mengubah status badge di sini.'
                        : 'Akun Advertiser tidak menggunakan Badge Verifikasi Publisher.'}
                    </p>
                  </div>
                </div>
                {(editUser.role === 'publisher' || editUser.role === 'both') && !targetPermanentlyDeleted && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setEditUser({
                          ...editUser,
                          identityVerified: true,
                          identityVerificationStatus: 'approved',
                        })
                      }
                      className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                        editUser.identityVerified || editUser.identityVerificationStatus === 'approved'
                          ? 'bg-blue-700 border-blue-800 text-white'
                          : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/50'
                      }`}
                    >
                      Aktifkan Badge Verifikasi
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditUser({
                          ...editUser,
                          identityVerified: false,
                          identityVerificationStatus: 'unverified',
                        })
                      }
                      className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                        !editUser.identityVerified && editUser.identityVerificationStatus !== 'approved'
                          ? 'bg-slate-800 dark:bg-slate-700 border-slate-900 dark:border-slate-600 text-white'
                          : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      Nonaktifkan / Cabut Badge
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Saldo Publisher (USD)</label>
                  <input type="number" step="0.01" value={Number.isFinite(Number(editUser.availableBalance)) ? Number(editUser.availableBalance) : 0} onChange={(e) => setEditUser({ ...editUser, availableBalance: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Saldo Advertiser (USD)</label>
                  <input type="number" step="0.01" value={Number.isFinite(Number(editUser.advertiserBalance)) ? Number(editUser.advertiserBalance) : 0} onChange={(e) => setEditUser({ ...editUser, advertiserBalance: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Custom CPM Override (USD, 0 = default)</label>
                <input type="number" step="0.1" value={Number.isFinite(Number(editUser.customCpmOverride)) ? Number(editUser.customCpmOverride) : 0} onChange={(e) => setEditUser({ ...editUser, customCpmOverride: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono" />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditUser(null)} className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">Batal</button>
                <button type="submit" className="px-4 py-2 bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer">Simpan</button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Reject Pending Registration Modal */}
      {pendingRejectTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await handleRegistrationDecision(pendingRejectTarget, 'reject', pendingRejectReason);
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-md w-full p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Tolak Pendaftaran: {pendingRejectTarget.fullName}
              </h3>
              <button
                type="button"
                onClick={() => setPendingRejectTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Email pemberitahuan penolakan akan dikirim otomatis via SMTP ke{' '}
              <span className="font-mono font-semibold">{pendingRejectTarget.email || pendingRejectTarget.username}</span>.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Alasan Penolakan (Opsional)
              </label>
              <textarea
                rows={3}
                value={pendingRejectReason}
                onChange={(e) => setPendingRejectReason(e.target.value)}
                placeholder="Contoh: Data akun atau domain belum memenuhi standar verifikasi platform."
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingRejectTarget(null)}
                className="px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={regActionBusyUid === pendingRejectTarget.uid}
                className="px-4 py-2 bg-red-700 hover:bg-red-800 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {regActionBusyUid === pendingRejectTarget.uid ? 'Memproses...' : 'Tolak & Kirim Email'}
              </button>
            </div>
          </form>
        </div>
      )}
      <QuickHelpWidget role="admin" activeTab={tab} />
    </div>
  );
}
