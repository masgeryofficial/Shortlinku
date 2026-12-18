import React, { useCallback, useEffect, useState } from 'react';
import {
  Copy,
  Check,
  CheckCheck,
  KeyRound,
  Trash2,
  Printer,
  Send,
  Bell,
  Plus,
  ExternalLink,
  ScanFace,
  ShieldAlert,
  Webhook,
  Headphones,
  LifeBuoy,
  Paperclip,
  X,
  FileText,
  BarChart3,
  Globe,
  Eye,
  MousePointerClick,
  DollarSign,
  ArrowUpRight,
  History,
  FileBarChart2,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import {
  createApiKeyDoc,
  createSupportTicketDoc,
  createWithdrawalDoc,
  markAllNotificationsRead,
  markNotificationsRead,
  revokeApiKeyDoc,
  updateSupportTicketStatus,
  updateUserProfileDoc,
  uploadSupportAttachment,
  writeAuditLog,
} from '../../lib/dbService';
import { PAYMENT_METHODS, formatIdr, formatUsdClean } from '../../lib/defaults';
import { formatUserDateTime } from '../../lib/dateFormat';
import { useAuth } from '../../context/AuthContext';
import { useCurrency } from '../../context/CurrencyContext';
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
import { TrafficSourcesWidget } from './TrafficSourcesWidget';
import { PublisherAccountSettingsTab } from './PublisherAccountSettingsTab';
import { PublisherReportsTab } from './PublisherReportsTab';
import { WorldClickHeatmap } from './WorldClickHeatmap';
import { PayoutHistorySection } from './PayoutHistorySection';
import { PublisherReferralProgramTab } from './PublisherReferralProgramTab';
import { SupportLiveChatPanel } from '../SupportLiveChatPanel';
import { LiveChatWorkspace } from '../LiveChatWorkspace';
import { VerificationBadge } from '../VerificationBadge';
import { PubTab } from '../../lib/publisherRoutes';
import {
  ApiKey,
  CountryCpmRate,
  DirectLink,
  LinkClick,
  NotificationItem,
  PlatformSettings,
  PublisherAdUnit,
  PublisherMonetizationSummary,
  RevenueValidationItem,
  ShortLink,
  SupportAttachment,
  SupportTicket,
  UserPrivate,
  UserProfile,
  WebhookDeliveryLog,
  Website,
  Withdrawal,
} from '../../types';

interface SubViewProps {
  tab: string;
  profile: UserProfile;
  privateInfo: UserPrivate | null;
  platformSettings: PlatformSettings;
  cpmRates: CountryCpmRate[];
  clicks: LinkClick[];
  withdrawals: Withdrawal[];
  apiKeys: ApiKey[];
  notifications: NotificationItem[];
  tickets: SupportTicket[];
  websites?: Website[];
  adUnits?: PublisherAdUnit[];
  shortLinks?: ShortLink[];
  directLinks?: DirectLink[];
  monetizationSummary?: PublisherMonetizationSummary | null;
  revenueValidations?: RevenueValidationItem[];
  onOpenTab?: (tab: PubTab) => void;
  onRefresh: (opts?: { keepInDashboard?: boolean }) => Promise<void>;
  onTicketUpdated?: (ticket: SupportTicket) => void;
  onOpenIdentityVerification?: () => void;
  onMarkNotificationRead?: (item: NotificationItem) => void | Promise<void>;
  onMarkAllNotificationsRead?: () => void | Promise<void>;
  onSelectNotification?: (item: NotificationItem) => void | Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onLogoutAll: () => Promise<void>;
}

export function PublisherAnalyticsAndMonetization({
  tab,
  profile,
  privateInfo,
  platformSettings,
  cpmRates,
  clicks,
  withdrawals,
  apiKeys,
  notifications,
  tickets,
  websites = [],
  adUnits = [],
  shortLinks = [],
  directLinks = [],
  monetizationSummary = null,
  revenueValidations = [],
  onOpenTab,
  onRefresh,
  onTicketUpdated,
  onOpenIdentityVerification,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onSelectNotification,
  onNotify,
  onLogoutAll,
}: SubViewProps) {
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread' | 'withdrawal' | 'kyc' | 'system'>('all');
  const [analyticsTimeframe, setAnalyticsTimeframe] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [analyticsSectionMode, setAnalyticsSectionMode] = useState<'overview' | 'reports'>('overview');
  const [validationStatusFilter, setValidationStatusFilter] = useState<string>('all');
  const [validationSearch, setValidationSearch] = useState<string>('');
  const { isAdmin } = useAuth();
  const { formatMoney } = useCurrency();
  const isPrivilegedAdmin = Boolean(
    isAdmin || profile.role === 'admin' || profile.role === 'super_admin'
  );
  const isKycVerified = Boolean(
    profile.identityVerified || profile.identityVerificationStatus === 'approved'
  );
  const canConfigureAutoPayout = isPrivilegedAdmin || isKycVerified;

  // Withdraw & Auto-Payout & Tax state
  const [wdMethod, setWdMethod] = useState(PAYMENT_METHODS[0].id);
  const [wdAccountName, setWdAccountName] = useState(profile.fullName || '');
  const [wdAccountNumber, setWdAccountNumber] = useState('');
  const [wdAmountUsd, setWdAmountUsd] = useState('');
  const [wdIdentityConfirmed, setWdIdentityConfirmed] = useState(false);
  const [wdBusy, setWdBusy] = useState(false);
  const [receiptModal, setReceiptModal] = useState<Withdrawal | null>(null);

  const [autoPayoutEnabled, setAutoPayoutEnabled] = useState(
    Boolean(profile.autoPayoutEnabled && canConfigureAutoPayout)
  );
  const [autoPayoutMethod, setAutoPayoutMethod] = useState(profile.autoPayoutMethod || PAYMENT_METHODS[0].id);
  const [autoPayoutAccountName, setAutoPayoutAccountName] = useState(profile.autoPayoutAccountName || profile.fullName || '');
  const [autoPayoutAccountNumber, setAutoPayoutAccountNumber] = useState(profile.autoPayoutAccountNumber || '');
  const [taxId, setTaxId] = useState(profile.taxId || '');
  const [taxCountry, setTaxCountry] = useState(profile.taxCountry || 'Indonesia');
  const [savingTaxPayout, setSavingTaxPayout] = useState(false);

  useEffect(() => {
    if (!canConfigureAutoPayout && autoPayoutEnabled) {
      setAutoPayoutEnabled(false);
    }
  }, [canConfigureAutoPayout, autoPayoutEnabled]);

  // API Key & Webhook state
  const [keyName, setKeyName] = useState('');
  const [newKeyReveal, setNewKeyReveal] = useState<{ rawKey: string; rawSecret: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [webhookLogs, setWebhookLogs] = useState<WebhookDeliveryLog[]>([]);
  const [testWebhookUrl, setTestWebhookUrl] = useState('');
  const [testingWebhook, setTestingWebhook] = useState(false);

  // Support Center separated state (Support Tickets vs Live Chat)
  const [supportChannel, setSupportChannel] = useState<'tickets' | 'live_chat'>('tickets');
  const [tktSubject, setTktSubject] = useState('');
  const [tktCategory, setTktCategory] = useState('Teknis & Redirect');
  const [tktPriority, setTktPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [tktMessage, setTktMessage] = useState('');
  const [tktAttachments, setTktAttachments] = useState<SupportAttachment[]>([]);
  const [tktUploadingAtt, setTktUploadingAtt] = useState(false);
  const [tktBusy, setTktBusy] = useState(false);
  const [tktStatusBusyId, setTktStatusBusyId] = useState<string | null>(null);

  const loadWebhooks = useCallback(async () => {
    if (!auth.currentUser) return;
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/publisher/webhooks', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        setWebhookLogs(Array.isArray(data?.logs) ? data.logs : []);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (tab === 'api') {
      void loadWebhooks();
    }
  }, [tab, loadWebhooks]);

  const copyText = async (val: string, label: string) => {
    await navigator.clipboard.writeText(val);
    setCopiedId(label);
    setTimeout(() => setCopiedId(null), 1800);
  };

  // --- ANALYTICS TAB (Publisher Analytics Dashboard — /publisher/analytics/) ---
  if (tab === 'analytics') {
    const groupBy = (key: keyof LinkClick) => {
      const map = new Map<string, { total: number; valid: number; earned: number }>();
      for (const c of clicks) {
        const k = String(c[key] || 'Unknown');
        const prev = map.get(k) || { total: 0, valid: 0, earned: 0 };
        prev.total += 1;
        if (c.isValid) prev.valid += 1;
        prev.earned += c.earnedAmount || 0;
        map.set(k, prev);
      }
      return Array.from(map.entries())
        .map(([name, v]) => ({ name, ...v }))
        .sort((a, b) => b.total - a.total);
    };

    const byCountry = groupBy('country');
    const byDevice = groupBy('device');
    const byBrowser = groupBy('browser');
    const byReferrer = groupBy('referrer');
    const validLinkClicks = clicks.filter((c) => c.isValid).length;
    const botCount = clicks.filter((c) => c.isBot).length;
    const duplicateCount = Math.max(0, clicks.length - validLinkClicks - botCount);

    const funnel = monetizationSummary?.funnel;
    const adUnitImpressions = funnel
      ? funnel.billableImpressions
      : adUnits.reduce((s, u) => s + Number(u.validImpressions || u.impressions || 0), 0);
    const adUnitClicks = funnel
      ? funnel.validAdClicks
      : adUnits.reduce((s, u) => s + Number(u.validClicks ?? u.clicks ?? 0), 0);
    const adUnitEarnings = monetizationSummary?.financials
      ? monetizationSummary.financials.adUnitEarningsUsd
      : adUnits.reduce((s, u) => s + Number(u.earningsUsd || 0), 0);
    const clickEarnings = clicks.reduce((s, c) => s + Number(c.earnedAmount || 0), 0);

    const totalImpressions = funnel ? funnel.totalImpressions + clicks.length : adUnitImpressions + clicks.length;
    const totalClicks = funnel ? funnel.totalClicks : adUnitClicks + validLinkClicks;
    const overallCtr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;
    const estimatedRevenueUsd = monetizationSummary?.financials
      ? Number((monetizationSummary.financials.finalizedEarningsUsd + monetizationSummary.financials.pendingValidationUsd).toFixed(6))
      : Math.max(Number(profile.totalEarnings || 0), adUnitEarnings + clickEarnings);

    // Daily (14 hari), Weekly (8 minggu), Monthly (6 bulan) real performance series from clicks
    const perfSeries = (() => {
      if (analyticsTimeframe === 'weekly') {
        const now = new Date();
        return Array.from({ length: 8 }).map((_, i) => {
          const endMs = now.getTime() - (7 - i) * 7 * 86400000;
          const startMs = endMs - 7 * 86400000;
          const bucketClicks = clicks.filter((c) => {
            const t = new Date(c.createdAt).getTime();
            return t >= startMs && t < endMs;
          });
          const valid = bucketClicks.filter((c) => c.isValid).length;
          const earned = bucketClicks.reduce((s, c) => s + Number(c.earnedAmount || 0), 0);
          const ctrPct = bucketClicks.length > 0 ? Number(((valid / bucketClicks.length) * 100).toFixed(1)) : 0;
          const dLabel = new Date(startMs).toISOString().slice(5, 10);
          return {
            label: `Mgg ${dLabel}`,
            impressions: bucketClicks.length,
            validClicks: valid,
            ctrPct,
            earningsUsd: Number(earned.toFixed(4)),
          };
        });
      }

      if (analyticsTimeframe === 'monthly') {
        const now = new Date();
        return Array.from({ length: 6 }).map((_, i) => {
          const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (5 - i), 1));
          const prefix = target.toISOString().slice(0, 7);
          const monthClicks = clicks.filter((c) => c.createdAt.startsWith(prefix));
          const valid = monthClicks.filter((c) => c.isValid).length;
          const earned = monthClicks.reduce((s, c) => s + Number(c.earnedAmount || 0), 0);
          const ctrPct = monthClicks.length > 0 ? Number(((valid / monthClicks.length) * 100).toFixed(1)) : 0;
          return {
            label: prefix,
            impressions: monthClicks.length,
            validClicks: valid,
            ctrPct,
            earningsUsd: Number(earned.toFixed(4)),
          };
        });
      }

      const serverByDay = new Map((monetizationSummary?.dailySeries || []).map((row) => [row.date, row]));
      return Array.from({ length: 14 }).map((_, i) => {
        const d = new Date(Date.now() - (13 - i) * 86400000).toISOString().slice(0, 10);
        const dayClicks = clicks.filter((c) => c.createdAt.startsWith(d));
        const srv = serverByDay.get(d);
        const dayValid = Math.max(dayClicks.filter((c) => c.isValid).length, Number(srv?.linkClicks || 0)) + Number(srv?.adImpressions || 0);
        const dayTotal = Math.max(dayClicks.length, Number(srv?.linkClicks || 0) + Number(srv?.invalidLinkClicks || 0)) + Number(srv?.adImpressions || 0) + Number(srv?.invalidImpressions || 0);
        const dayEarned = Math.max(
          dayClicks.reduce((s, c) => s + Number(c.earnedAmount || 0), 0),
          Number(srv?.totalEarningsUsd || 0)
        );
        const dayCtr = dayTotal > 0 ? Number(((dayValid / dayTotal) * 100).toFixed(1)) : 0;
        return {
          label: d.slice(5),
          impressions: dayTotal,
          validClicks: dayValid,
          ctrPct: dayCtr,
          earningsUsd: Number(dayEarned.toFixed(4)),
        };
      });
    })();

    const periodImpressions = perfSeries.reduce((s, p) => s + p.impressions, 0);
    const periodValid = perfSeries.reduce((s, p) => s + p.validClicks, 0);
    const periodEarned = perfSeries.reduce((s, p) => s + p.earningsUsd, 0);

    const claimedSiteIds = new Set(websites.map((site) => site.id));
    const normDomain = (raw?: string) =>
      String(raw || '')
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .split('/')[0]
        .split('?')[0]
        .split(':')[0]
        .replace(/^www\./, '');

    const websitePerfRows = websites.map((w) => {
      const wDomain = normDomain(w.domain || w.url);
      const wUnits = adUnits.filter(
        (u) =>
          u.websiteId === w.id ||
          (!claimedSiteIds.has(u.websiteId) && Boolean(wDomain) && normDomain(u.websiteDomain) === wDomain)
      );
      const wDirect = directLinks.filter(
        (d) =>
          d.websiteId === w.id ||
          (!claimedSiteIds.has(d.websiteId || '') && Boolean(wDomain) && normDomain(d.websiteUrl) === wDomain)
      );
      const imp =
        wUnits.reduce((s, u) => s + Number(u.impressions || 0), 0) +
        wDirect.reduce((s, d) => s + Number(d.totalClicks || 0), 0);
      const clk =
        wUnits.reduce((s, u) => s + Number(u.clicks || 0), 0) +
        wDirect.reduce((s, d) => s + Number(d.validClicks || 0), 0);
      const rev =
        wUnits.reduce((s, u) => s + Number(u.earningsUsd || 0), 0) +
        wDirect.reduce((s, d) => s + Number(d.earnings || 0), 0);
      const ctr = imp > 0 ? (clk / imp) * 100 : 0;
      return {
        id: w.id,
        name: w.name,
        domain: w.domain,
        status: w.verificationStatus,
        unitsCount: wUnits.length,
        impressions: imp,
        clicks: clk,
        ctr,
        revenueUsd: rev,
      };
    });

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              Publisher Analytics Dashboard
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Traffic Overview, Total Impressions, Click Through Rate (CTR), Estimated Revenue, Performa Website, dan Traffic Sources berbasis data nyata.
            </p>
          </div>
          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 self-start sm:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setAnalyticsSectionMode('overview')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                analyticsSectionMode === 'overview'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Traffic &amp; Performance</span>
            </button>
            <button
              type="button"
              onClick={() => setAnalyticsSectionMode('reports')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                analyticsSectionMode === 'reports'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <FileBarChart2 className="w-3.5 h-3.5" />
              <span>Laporan 12 Dimensi</span>
            </button>
          </div>
        </div>

        {analyticsSectionMode === 'reports' ? (
          <PublisherReportsTab
            profile={profile}
            clicks={clicks}
            shortLinks={shortLinks}
            directLinks={directLinks}
            websites={websites}
            adUnits={adUnits}
          />
        ) : (
          <>
            {/* Traffic Overview KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Total Impressions</span>
                  <Eye className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                </div>
                <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1.5 font-mono tabular-nums">
                  {totalImpressions.toLocaleString('id-ID')}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Ad Units + Shortlink &amp; Direct Traffic
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Total Clicks</span>
                  <MousePointerClick className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1.5 font-mono tabular-nums">
                  {totalClicks.toLocaleString('id-ID')}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Klik manusia valid terverifikasi
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Click Through Rate (CTR)</span>
                  <BarChart3 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                </div>
                <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1.5 font-mono tabular-nums">
                  {overallCtr.toFixed(2)}%
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Rasio klik dibanding tayangan
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Estimated Revenue</span>
                  <DollarSign className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                </div>
                <p className="text-2xl font-bold text-blue-700 dark:text-blue-400 mt-1.5 font-mono tabular-nums">
                  {formatMoney(estimatedRevenueUsd)}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Estimasi komisi bersih publisher
                </p>
              </div>
              <div className="col-span-2 lg:col-span-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Invalid / Bot Filtered</span>
                  <ShieldAlert className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                </div>
                <p className="text-2xl font-bold text-red-700 dark:text-red-400 mt-1.5 font-mono tabular-nums">
                  {(botCount + duplicateCount + Number(funnel?.invalidImpressions || 0) + Number(funnel?.invalidAdClicks || 0)).toLocaleString('id-ID')}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                  Imp: {funnel?.invalidImpressions ?? 0} · Klik: {botCount + duplicateCount + Number(funnel?.invalidAdClicks || 0)}
                </p>
              </div>
            </div>

            {funnel && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Ad Delivery Funnel &amp; Yield (Pageviews → Billable Impressions → eCPM / RPM)
                  </h2>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    eCPM: {formatMoney(funnel.eCPM)} · Page RPM: {formatMoney(funnel.pageRPM)} · Impr RPM: {formatMoney(funnel.impressionRPM)}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
                  {[
                    { label: 'Pageviews', value: funnel.pageviews },
                    { label: 'Ad Requests', value: funnel.adRequests },
                    { label: 'Ad Served', value: funnel.adServed },
                    { label: 'Ad Rendered', value: funnel.adRendered },
                    { label: 'Viewable Impr.', value: funnel.viewableImpressions },
                    { label: 'Billable Impr.', value: funnel.billableImpressions },
                    { label: 'Valid Ad Clicks', value: funnel.validAdClicks },
                  ].map((step) => (
                    <div key={step.label} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/70 dark:bg-slate-800/40">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{step.label}</p>
                      <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                        {Number(step.value || 0).toLocaleString('id-ID')}
                      </p>
                    </div>
                  ))}
                </div>
                {monetizationSummary?.videoMetrics && (monetizationSummary.videoMetrics.starts > 0 || adUnits.some((u) => u.format === 'video')) && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-4 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    <span className="font-sans font-semibold text-slate-700 dark:text-slate-200">Video Interstitial Telemetry:</span>
                    <span>Starts {monetizationSummary.videoMetrics.starts}</span>
                    <span>25% {monetizationSummary.videoMetrics.quartile25}</span>
                    <span>50% {monetizationSummary.videoMetrics.quartile50}</span>
                    <span>75% {monetizationSummary.videoMetrics.quartile75}</span>
                    <span className="text-emerald-700 dark:text-emerald-400">Complete {monetizationSummary.videoMetrics.completes}</span>
                    <span>Skip {monetizationSummary.videoMetrics.skips}</span>
                    <span>Close {monetizationSummary.videoMetrics.closes}</span>
                  </div>
                )}
              </div>
            )}

            {/* Daily / Weekly / Monthly Performance Chart */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    {analyticsTimeframe === 'daily'
                      ? 'Daily Performance (14 Hari Terakhir)'
                      : analyticsTimeframe === 'weekly'
                      ? 'Weekly Performance (8 Minggu Terakhir)'
                      : 'Monthly Performance (6 Bulan Terakhir)'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    Trafik periode ini: {periodImpressions.toLocaleString('id-ID')} · Klik valid:{' '}
                    {periodValid.toLocaleString('id-ID')} · Pendapatan: {formatMoney(periodEarned)}
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 self-start sm:self-auto">
                  {(
                    [
                      { id: 'daily', label: 'Daily' },
                      { id: 'weekly', label: 'Weekly' },
                      { id: 'monthly', label: 'Monthly' },
                    ] as const
                  ).map((tf) => (
                    <button
                      key={tf.id}
                      type="button"
                      onClick={() => setAnalyticsTimeframe(tf.id)}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                        analyticsTimeframe === tf.id
                          ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {tf.label}
                    </button>
                  ))}
                </div>
              </div>

              {clicks.length === 0 && periodImpressions === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-8 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    Belum Ada Aktivitas Trafik pada Periode Ini
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    Grafik Daily, Weekly, dan Monthly akan terisi otomatis begitu tautan shortlink, direct link, atau unit iklan website Anda menerima kunjungan.
                  </p>
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={perfSeries} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" opacity={0.45} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis yAxisId="left" allowDecimals={false} tick={{ fontSize: 11 }} />
                      <YAxis yAxisId="right" orientation="right" domain={[0, 100]} tick={{ fontSize: 11 }} unit="%" />
                      <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '10px' }} />
                      <Area
                        yAxisId="left"
                        type="monotone"
                        dataKey="impressions"
                        name="Total Trafik"
                        fill="#93C5FD"
                        fillOpacity={0.3}
                        stroke="#2563EB"
                        strokeWidth={2}
                      />
                      <Line
                        yAxisId="left"
                        type="monotone"
                        dataKey="validClicks"
                        name="Klik Valid"
                        stroke="#16A34A"
                        strokeWidth={2}
                        dot={false}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="ctrPct"
                        name="Rasio Valid / CTR (%)"
                        stroke="#F59E0B"
                        strokeWidth={2}
                        dot={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Website Performance Table & Mobile Cards */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <h2 className="font-semibold text-sm text-slate-900 dark:text-white">
                    Website Performance ({websitePerfRows.length})
                  </h2>
                </div>
                {onOpenTab && (
                  <button
                    type="button"
                    onClick={() => onOpenTab('my_websites')}
                    className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Kelola My Website →
                  </button>
                )}
              </div>

              {websitePerfRows.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-400 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p>
                    Belum ada website terdaftar. Tambahkan domain Anda di menu{' '}
                    <strong className="text-slate-700 dark:text-slate-200">Create Websites → My Website</strong> untuk memantau tayangan, klik, CTR, dan revenue per website.
                  </p>
                  {onOpenTab && (
                    <button
                      type="button"
                      onClick={() => onOpenTab('my_websites')}
                      className="px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer shrink-0 self-start sm:self-auto"
                    >
                      Buka My Website
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                    {websitePerfRows.map((row) => (
                      <div key={row.id} className="p-4 space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 dark:text-white truncate">{row.name}</p>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                              {row.domain}
                            </p>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase shrink-0 ${
                              row.status === 'verified'
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                : row.status === 'rejected' || row.status === 'suspended'
                                ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                                : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {row.status}
                          </span>
                        </div>
                        <div className="grid grid-cols-4 gap-2 pt-1 text-[11px]">
                          <div>
                            <p className="text-slate-500 dark:text-slate-400">Impr.</p>
                            <p className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                              {row.impressions.toLocaleString('id-ID')}
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-500 dark:text-slate-400">Clicks</p>
                            <p className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                              {row.clicks.toLocaleString('id-ID')}
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-500 dark:text-slate-400">CTR</p>
                            <p className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                              {row.ctr.toFixed(2)}%
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-500 dark:text-slate-400">Revenue</p>
                            <p className="font-mono font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                              {formatMoney(row.revenueUsd)}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                          <th className="py-2.5 px-4">Website / Domain</th>
                          <th className="py-2.5 px-4">Status</th>
                          <th className="py-2.5 px-4 text-right">Ad Units</th>
                          <th className="py-2.5 px-4 text-right">Impressions</th>
                          <th className="py-2.5 px-4 text-right">Clicks</th>
                          <th className="py-2.5 px-4 text-right">CTR</th>
                          <th className="py-2.5 px-4 text-right">Estimated Revenue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {websitePerfRows.map((row) => (
                          <tr key={row.id}>
                            <td className="py-2.5 px-4">
                              <p className="font-semibold text-slate-900 dark:text-white">{row.name}</p>
                              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{row.domain}</p>
                            </td>
                            <td className="py-2.5 px-4">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                                  row.status === 'verified'
                                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                    : row.status === 'rejected' || row.status === 'suspended'
                                    ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                                    : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                {row.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {row.unitsCount}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                              {row.impressions.toLocaleString('id-ID')}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                              {row.clicks.toLocaleString('id-ID')}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {row.ctr.toFixed(2)}%
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-400">
                              {formatMoney(row.revenueUsd)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            <WorldClickHeatmap clicks={clicks} />

            <TrafficSourcesWidget clicks={clicks} />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {[
                { title: 'Statistik Negara', rows: byCountry },
                { title: 'Statistik Perangkat', rows: byDevice },
                { title: 'Statistik Browser', rows: byBrowser },
                { title: 'Statistik Referrer / Traffic Sources', rows: byReferrer },
              ].map((panel) => (
                <div key={panel.title} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm text-slate-900 dark:text-white">
                    {panel.title}
                  </div>
                  {panel.rows.length === 0 ? (
                    <p className="p-5 text-xs text-slate-500 dark:text-slate-400">Belum ada data klik tercatat.</p>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                          <th className="py-2.5 px-4">Sumber</th>
                          <th className="py-2.5 px-4 text-right">Total</th>
                          <th className="py-2.5 px-4 text-right">Valid</th>
                          <th className="py-2.5 px-4 text-right">Pendapatan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {panel.rows.slice(0, 8).map((r) => (
                          <tr key={r.name}>
                            <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100 truncate max-w-[160px]">{r.name}</td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums dark:text-slate-300">{r.total}</td>
                            <td className="py-2.5 px-4 text-right font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">{r.valid}</td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums dark:text-slate-200">{formatUsdClean(r.earned)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    );
  }

  // --- EARNINGS TAB (Publisher Earnings & Taxes — /publisher/earning) ---
  if (tab === 'earnings') {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const yesterdayPrefix = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const monthPrefix = new Date().toISOString().slice(0, 7);

    const fin = monetizationSummary?.financials;
    const fun = monetizationSummary?.funnel;

    const estimatedToday = fin
      ? fin.estimatedToday
      : clicks.filter((c) => c.createdAt.startsWith(todayPrefix)).reduce((s, c) => s + (c.earnedAmount || 0), 0);
    const estimatedYesterday = fin
      ? fin.estimatedYesterday
      : clicks.filter((c) => c.createdAt.startsWith(yesterdayPrefix)).reduce((s, c) => s + (c.earnedAmount || 0), 0);
    const estimatedThisMonth = fin
      ? fin.estimatedThisMonth
      : clicks.filter((c) => c.createdAt.startsWith(monthPrefix)).reduce((s, c) => s + (c.earnedAmount || 0), 0);
    const finalizedEarnings = fin ? fin.finalizedEarningsUsd : Number(profile.totalEarnings || 0);
    const pendingValidationUsd = fin ? fin.pendingValidationUsd : Number(profile.escrowBalance || 0);
    const invalidTrafficAdjustments = fin ? fin.invalidTrafficAdjustmentsUsd : 0;
    const availableBalanceUsd = fin ? fin.availableBalanceUsd : Number(profile.availableBalance || 0);
    const pendingWithdrawalUsd = fin ? fin.pendingWithdrawalUsd : Number(profile.pendingBalance || 0);
    const paidEarningsUsd = fin
      ? fin.paidEarningsUsd
      : withdrawals.filter((w) => w.status === 'paid' || w.status === 'approved').reduce((s, w) => s + w.amount, 0);

    const validationsList =
      revenueValidations.length > 0
        ? revenueValidations
        : monetizationSummary?.revenueValidations || [];

    const filteredValidations = validationsList.filter((rv) => {
      if (validationStatusFilter !== 'all' && rv.status !== validationStatusFilter) return false;
      if (validationSearch.trim()) {
        const q = validationSearch.trim().toLowerCase();
        const hay = `${rv.id} ${rv.reconciliationId || ''} ${rv.adUnitId || ''} ${rv.campaignId || ''} ${rv.sourceType} ${rv.reason || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const handleSaveAutoPayoutTax = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!canConfigureAutoPayout) {
        onNotify(
          'error',
          'Verifikasi identitas wajib diselesaikan dan disetujui terlebih dahulu sebelum mengaktifkan Automatic Payout atau mengisi form ini.'
        );
        return;
      }
      setSavingTaxPayout(true);
      try {
        await updateUserProfileDoc({
          autoPayoutEnabled,
          autoPayoutMethod,
          autoPayoutAccountName: autoPayoutAccountName.trim(),
          autoPayoutAccountNumber: autoPayoutAccountNumber.trim(),
          taxId: taxId.trim(),
          taxCountry: taxCountry.trim(),
        });
        await onRefresh({ keepInDashboard: true });
        onNotify('success', 'Pengaturan Automatic Payout & Informasi Pajak berhasil disimpan.');
      } catch (err: any) {
        onNotify('error', err?.message || 'Gagal menyimpan pengaturan payout & pajak.');
      } finally {
        setSavingTaxPayout(false);
      }
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">Publisher Earnings &amp; Taxes</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Monetisasi AdSense-grade: pemisahan Estimated Earnings, Escrow Pending Validation, Finalized Earnings, penyesuaian Invalid Traffic terverifikasi, eCPM, dan RPM ({platformSettings.publisherRevenueSharePct}% bagi hasil Publisher).
            </p>
          </div>
          {onOpenTab && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onOpenTab('withdrawals')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>Tarik Dana (Withdraw)</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenTab('payment_history')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-lg cursor-pointer"
              >
                <History className="w-3.5 h-3.5" />
                <span>Riwayat Pembayaran</span>
              </button>
            </div>
          )}
        </div>

        {/* AdSense-Style Financial States */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Estimated Earnings (Today)</p>
            <p className="text-xl font-bold text-slate-900 dark:text-white mt-1 font-mono tabular-nums">{formatMoney(estimatedToday)}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
              Kemarin: {formatMoney(estimatedYesterday)}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Estimated This Month ({monthPrefix})</p>
            <p className="text-xl font-bold text-slate-900 dark:text-white mt-1 font-mono tabular-nums">{formatMoney(estimatedThisMonth)}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
              Ad Units: {formatMoney(fin?.adUnitEarningsUsd ?? 0)}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Finalized Earnings</p>
            <p className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 font-mono tabular-nums">{formatMoney(finalizedEarnings)}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Traffic tervalidasi buku besar</p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Available Balance (Siap Tarik)</p>
            <p className="text-xl font-bold text-blue-700 dark:text-blue-400 mt-1 font-mono tabular-nums">{formatMoney(availableBalanceUsd)}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
              Pending WD: {formatMoney(pendingWithdrawalUsd)} · Paid: {formatMoney(paidEarningsUsd)}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">Pending Validation (Escrow Suspicious Traffic)</p>
            <p className="text-lg font-bold text-amber-700 dark:text-amber-400 mt-1 font-mono tabular-nums">
              {formatMoney(pendingValidationUsd)}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
              {fin?.pendingValidationCount ?? 0} event menunggu rekonsiliasi
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">Invalid Traffic Adjustments (Ditolak / Ditarik)</p>
            <p className="text-lg font-bold text-red-700 dark:text-red-400 mt-1 font-mono tabular-nums">
              -{formatMoney(invalidTrafficAdjustments)}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
              {fin?.rejectedValidationCount ?? 0} transaksi tercatat resmi
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">Yield Benchmark (eCPM / Page RPM / Impr RPM)</p>
            <p className="text-lg font-bold text-slate-900 dark:text-white mt-1 font-mono tabular-nums">
              {formatMoney(fun?.eCPM ?? 0)} / {formatMoney(fun?.pageRPM ?? 0)}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
              Impr RPM: {formatMoney(fun?.impressionRPM ?? 0)} · CTR: {(fun?.ctrPct ?? 0).toFixed(2)}%
            </p>
          </div>
        </div>

        {/* AdSense Funnel & Per-Ad-Unit Monetization Performance */}
        {monetizationSummary && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Performa Monetisasi per Ad Unit ({monetizationSummary.unitPerformance.length})
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Pemisahan Ad Requests → Served → Rendered → Viewable → Billable Impressions → Valid Clicks → eCPM.
                </p>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Pageviews: {fun?.pageviews.toLocaleString('id-ID')} · Billable: {fun?.billableImpressions.toLocaleString('id-ID')}
              </span>
            </div>
            {monetizationSummary.unitPerformance.length === 0 ? (
              <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
                Belum ada unit iklan aktif yang mencatat tayangan atau klik.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="py-2.5 px-4">Ad Unit</th>
                      <th className="py-2.5 px-3 text-right">Requests</th>
                      <th className="py-2.5 px-3 text-right">Rendered</th>
                      <th className="py-2.5 px-3 text-right">Billable Impr.</th>
                      <th className="py-2.5 px-3 text-right">Valid Clicks</th>
                      <th className="py-2.5 px-3 text-right">CTR</th>
                      <th className="py-2.5 px-3 text-right">eCPM</th>
                      <th className="py-2.5 px-4 text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {monetizationSummary.unitPerformance.map((u) => (
                      <tr key={u.id}>
                        <td className="py-2.5 px-4">
                          <p className="font-semibold text-slate-900 dark:text-white">{u.name}</p>
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {u.format} · {u.size} · {u.websiteDomain}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{u.requestsCount.toLocaleString('id-ID')}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{u.renderedCount.toLocaleString('id-ID')}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{u.validImpressions.toLocaleString('id-ID')}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{u.validClicks.toLocaleString('id-ID')}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{u.ctrPct.toFixed(2)}%</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatMoney(u.eCPM)}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-blue-700 dark:text-blue-400">
                          {formatMoney(u.earningsUsd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Revenue Validation & Escrow Ledger */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Revenue Validation &amp; Escrow Ledger ({filteredValidations.length})
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Audit setiap transaksi CPM, CPC, Shortlink, status escrow, dan penyesuaian invalid traffic dengan Reconciliation ID.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={validationSearch}
                onChange={(e) => setValidationSearch(e.target.value)}
                placeholder="Cari ID / Reconciliation ID..."
                className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
              />
              <select
                value={validationStatusFilter}
                onChange={(e) => setValidationStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
              >
                <option value="all">Semua Status</option>
                <option value="validated">Validated</option>
                <option value="pending_validation">Pending Validation</option>
                <option value="rejected">Rejected</option>
                <option value="reversed">Reversed</option>
              </select>
            </div>
          </div>
          {filteredValidations.length === 0 ? (
            <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
              Belum ada catatan validasi pendapatan untuk filter ini.
            </p>
          ) : (
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="py-2.5 px-4">Waktu &amp; Reconciliation ID</th>
                    <th className="py-2.5 px-3">Sumber Event</th>
                    <th className="py-2.5 px-3 text-right">Publisher Net</th>
                    <th className="py-2.5 px-3 text-right">Risk</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-4">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredValidations.slice(0, 50).map((rv) => (
                    <tr key={rv.id}>
                      <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                        <div className="text-slate-700 dark:text-slate-300">
                          {rv.createdAt ? new Date(rv.createdAt).toLocaleString('id-ID') : '-'}
                        </div>
                        <div className="text-[10px] text-slate-400">{rv.reconciliationId || rv.id}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] uppercase">{rv.sourceType}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {formatMoney(rv.publisherAmountUsd)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{rv.riskScore}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] uppercase font-bold">
                        <span
                          className={
                            rv.status === 'validated'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : rv.status === 'pending_validation' || rv.status === 'under_review'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                          }
                        >
                          {rv.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 max-w-[260px] truncate text-slate-600 dark:text-slate-300">
                        {rv.reason || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Auto Payout & Tax Info Form */}
        <form onSubmit={handleSaveAutoPayoutTax} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Automatic Payout &amp; Informasi Pajak</h3>
                {isPrivilegedAdmin && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-[10.5px] font-semibold">
                    {profile.role === 'super_admin' ? 'Super Admin' : 'Admin'} · Akses Langsung
                  </span>
                )}
                {!isPrivilegedAdmin && isKycVerified && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[10.5px] font-semibold">
                    <VerificationBadge user={profile} size="sm" alwaysShow />
                    <span>Identitas Disetujui</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Jadwal pencairan otomatis ketika saldo melewati ambang minimum ({formatIdr(platformSettings.minWithdrawalIdr)}).
              </p>
            </div>
            <label
              className={`inline-flex items-center gap-2 text-xs font-semibold ${
                canConfigureAutoPayout
                  ? 'text-slate-800 dark:text-slate-200 cursor-pointer'
                  : 'text-slate-400 dark:text-slate-500 cursor-not-allowed select-none'
              }`}
              title={
                canConfigureAutoPayout
                  ? 'Aktifkan atau nonaktifkan Automatic Payout'
                  : 'Harus menyelesaikan dan mendapat persetujuan Verifikasi Identitas terlebih dahulu'
              }
            >
              <input
                type="checkbox"
                checked={canConfigureAutoPayout && autoPayoutEnabled}
                disabled={!canConfigureAutoPayout}
                onChange={(e) => {
                  if (!canConfigureAutoPayout) return;
                  setAutoPayoutEnabled(e.target.checked);
                }}
                className="disabled:cursor-not-allowed disabled:opacity-60"
              />
              <span>Aktifkan Automatic Payout</span>
            </label>
          </div>

          {!canConfigureAutoPayout && (
            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-100">
                <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">
                    Verifikasi Identitas Diperlukan untuk Mengaktifkan Automatic Payout &amp; Mengisi Form
                  </p>
                  <p>
                    Status saat ini:{' '}
                    <strong className="uppercase">
                      {profile.identityVerificationStatus === 'pending'
                        ? 'Menunggu Persetujuan Admin'
                        : profile.identityVerificationStatus === 'rejected'
                        ? 'Ditolak (Perlu Verifikasi Ulang)'
                        : 'Belum Verifikasi Identitas'}
                    </strong>
                    . Selesaikan verifikasi identitas dan tunggu persetujuan sebelum mencentang{' '}
                    <strong>Aktifkan Automatic Payout</strong> atau mengisi form ini.
                  </p>
                  {profile.identityVerificationStatus === 'rejected' && profile.identityRejectionReason && (
                    <p className="text-red-700 dark:text-red-300 font-medium">
                      Alasan penolakan: {profile.identityRejectionReason}
                    </p>
                  )}
                </div>
              </div>
              {onOpenIdentityVerification && (
                <button
                  type="button"
                  onClick={onOpenIdentityVerification}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 text-white text-xs font-semibold rounded-lg cursor-pointer shrink-0 self-start sm:self-center"
                >
                  <ScanFace className="w-4 h-4" />
                  <span>Verifikasi Identitas</span>
                </button>
              )}
            </div>
          )}

          <div className={`grid grid-cols-1 sm:grid-cols-3 gap-4 ${!canConfigureAutoPayout ? 'opacity-60' : ''}`}>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Metode Pencairan Bawaan</label>
              <select
                value={autoPayoutMethod}
                disabled={!canConfigureAutoPayout}
                onChange={(e) => setAutoPayoutMethod(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100 disabled:bg-slate-100 dark:disabled:bg-slate-800/60 disabled:text-slate-400 disabled:cursor-not-allowed"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm.id} value={pm.id}>{pm.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Pemilik Rekening</label>
              <input
                type="text"
                value={autoPayoutAccountName}
                disabled={!canConfigureAutoPayout}
                onChange={(e) => setAutoPayoutAccountName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100 disabled:bg-slate-100 dark:disabled:bg-slate-800/60 disabled:text-slate-400 disabled:cursor-not-allowed"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nomor Rekening / E-Wallet / PayPal</label>
              <input
                type="text"
                value={autoPayoutAccountNumber}
                disabled={!canConfigureAutoPayout}
                onChange={(e) => setAutoPayoutAccountNumber(e.target.value)}
                placeholder="No. rekening atau email PayPal"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-mono bg-white dark:bg-slate-800 dark:text-slate-100 disabled:bg-slate-100 dark:disabled:bg-slate-800/60 disabled:text-slate-400 disabled:cursor-not-allowed"
              />
            </div>
          </div>

          <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${!canConfigureAutoPayout ? 'opacity-60' : ''}`}>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">NPWP / Tax ID (Opsional)</label>
              <input
                type="text"
                value={taxId}
                disabled={!canConfigureAutoPayout}
                onChange={(e) => setTaxId(e.target.value)}
                placeholder="Contoh: 09.254.294.3-407.000"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-mono bg-white dark:bg-slate-800 dark:text-slate-100 disabled:bg-slate-100 dark:disabled:bg-slate-800/60 disabled:text-slate-400 disabled:cursor-not-allowed"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Negara Domisili Pajak</label>
              <input
                type="text"
                value={taxCountry}
                disabled={!canConfigureAutoPayout}
                onChange={(e) => setTaxCountry(e.target.value)}
                placeholder="Indonesia"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100 disabled:bg-slate-100 dark:disabled:bg-slate-800/60 disabled:text-slate-400 disabled:cursor-not-allowed"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={!canConfigureAutoPayout || savingTaxPayout}
            className="px-5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-blue-700"
          >
            {savingTaxPayout ? 'Menyimpan...' : 'Simpan Pengaturan Payout & Pajak'}
          </button>
        </form>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm text-slate-900 dark:text-white">
            Tarif CPM Negara Aktif (Ditetapkan Admin)
          </div>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                <th className="py-2.5 px-4">Negara</th>
                <th className="py-2.5 px-4 text-right">CPM Rate</th>
                <th className="py-2.5 px-4 text-right">CPC Rate</th>
                <th className="py-2.5 px-4 text-right">Mobile Mult.</th>
                <th className="py-2.5 px-4 text-right">Desktop Mult.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {cpmRates.map((r) => (
                <tr key={r.countryCode}>
                  <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">{r.countryName} ({r.countryCode})</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums dark:text-slate-200">{formatMoney(Number(r.cpmRate))}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums dark:text-slate-200">{formatMoney(Number(r.cpcRate || 0))}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums dark:text-slate-200">{Number(r.mobileMultiplier || 1).toFixed(2)}x</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums dark:text-slate-200">{Number(r.desktopMultiplier || 1).toFixed(2)}x</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Riwayat Penghasilan & Pembayaran Terintegrasi di Publisher Earnings & Taxes */}
        <PayoutHistorySection
          clicks={clicks}
          withdrawals={withdrawals}
          publisherName={profile.fullName || profile.username}
          publisherEmail={profile.email || ''}
        />

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <span className="font-semibold text-sm text-slate-900 dark:text-white">
              Riwayat Pembayaran Terbaru ({withdrawals.length})
            </span>
            {onOpenTab && (
              <button
                type="button"
                onClick={() => onOpenTab('payment_history')}
                className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Lihat Semua &amp; Kwitansi →
              </button>
            )}
          </div>
          {withdrawals.length === 0 ? (
            <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
              Belum ada riwayat penarikan dana tercatat pada akun Anda.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <th className="py-2.5 px-4">ID Transaksi</th>
                    <th className="py-2.5 px-4">Metode</th>
                    <th className="py-2.5 px-4 text-right">Nominal</th>
                    <th className="py-2.5 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {withdrawals.slice(0, 5).map((w) => (
                    <tr key={w.id}>
                      <td className="py-2.5 px-4 font-mono text-slate-700 dark:text-slate-300">{w.id}</td>
                      <td className="py-2.5 px-4 text-slate-900 dark:text-slate-100">{w.method}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums dark:text-slate-200">
                        {formatUsdClean(w.amount)} ({formatIdr(w.amountIdr)})
                      </td>
                      <td className="py-2.5 px-4 uppercase font-semibold">{w.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // --- WITHDRAW FUNDS TAB ---
  if (tab === 'withdrawals') {
    const minUsd = platformSettings.minWithdrawalIdr / platformSettings.usdToIdrRate;
    const isKycVerified = Boolean(profile.identityVerified || profile.identityVerificationStatus === 'approved');
    const handleWithdraw = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!isKycVerified) {
        onNotify(
          'error',
          'Penarikan pembayaran wajib melakukan Verifikasi Identitas (KTP & Scan Wajah) terlebih dahulu.'
        );
        return;
      }
      if (!wdIdentityConfirmed) {
        onNotify('error', 'Centang konfirmasi Verifikasi Identitas Penarikan sebelum mengajukan pencairan.');
        return;
      }
      const amount = Number(wdAmountUsd);
      if (!Number.isFinite(amount) || amount <= 0) {
        onNotify('error', 'Masukkan nominal penarikan yang valid.');
        return;
      }
      if (amount < minUsd) {
        onNotify('error', `Minimum penarikan adalah ${formatIdr(platformSettings.minWithdrawalIdr)} (${formatUsdClean(minUsd)}).`);
        return;
      }
      if (amount > (profile.availableBalance || 0)) {
        onNotify('error', 'Nominal melebihi saldo tersedia Anda.');
        return;
      }
      setWdBusy(true);
      try {
        const wd = await createWithdrawalDoc(profile.uid, {
          amountUsd: amount,
          amountIdr: Math.round(amount * platformSettings.usdToIdrRate),
          method: wdMethod,
          accountName: wdAccountName.trim(),
          accountNumber: wdAccountNumber.trim(),
        });
        await writeAuditLog(profile.uid, profile.role, 'WITHDRAWAL_REQUESTED', 'withdrawal', wd.id, `${wd.method} ${formatUsdClean(wd.amount)}`);
        setWdAmountUsd('');
        setWdAccountNumber('');
        setWdIdentityConfirmed(false);
        await onRefresh();
        onNotify('success', 'Permintaan penarikan berhasil diajukan dan sedang menunggu verifikasi Admin.');
      } catch (err: any) {
        onNotify('error', err.message || 'Gagal mengajukan penarikan.');
      } finally {
        setWdBusy(false);
      }
    };

    return (
      <div className="space-y-6 max-w-2xl">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Tarik Dana (Withdraw Funds)</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Minimum: {formatIdr(platformSettings.minWithdrawalIdr)} ({formatUsdClean(minUsd)}) · Jadwal Pembayaran: {platformSettings.payoutScheduleDays}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Saldo Tersedia</p>
            <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">{formatUsdClean(profile.availableBalance)}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              Saldo Anda : {formatIdr((profile.availableBalance || 0) * platformSettings.usdToIdrRate)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Escrow Validasi Trafik</p>
            <p className="text-2xl font-bold text-blue-700 dark:text-blue-400 mt-1 tabular-nums">{formatUsdClean(profile.escrowBalance || 0)}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Belum dapat ditarik sebelum lolos validasi
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Saldo Pending Penarikan</p>
            <p className="text-2xl font-bold text-amber-700 dark:text-amber-400 mt-1 tabular-nums">{formatUsdClean(profile.pendingBalance)}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              Total Dibayar: {formatUsdClean(profile.totalPaid)}
            </p>
          </div>
        </div>

        {!isKycVerified ? (
          <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-6 h-6 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs text-amber-950 dark:text-amber-100">
                <p className="text-sm font-bold">
                  Verifikasi Identitas Diperlukan untuk Setiap Penarikan Pembayaran
                </p>
                <p>
                  Status saat ini:{' '}
                  <strong className="uppercase">
                    {profile.identityVerificationStatus === 'pending'
                      ? 'Menunggu Persetujuan Admin'
                      : profile.identityVerificationStatus === 'rejected'
                      ? 'Ditolak (Perlu Foto KTP & Scan Wajah Ulang)'
                      : 'Belum Verifikasi Identitas'}
                  </strong>
                  .
                </p>
                {profile.identityVerificationStatus === 'rejected' && profile.identityRejectionReason && (
                  <p className="text-red-800 dark:text-red-300 font-medium">Alasan: {profile.identityRejectionReason}</p>
                )}
                <p>
                  Anda wajib menyelesaikan verifikasi foto KTP (deteksi NIK, Nama Lengkap, Tanggal Lahir, Alamat) dan Verifikasi Wajah sebelum dapat menarik saldo.
                </p>
              </div>
            </div>
            {onOpenIdentityVerification && (
              <button
                type="button"
                onClick={onOpenIdentityVerification}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <ScanFace className="w-4 h-4" />
                <span>Buka Permintaan Verifikasi Identitas</span>
              </button>
            )}
          </div>
        ) : (
          <form onSubmit={handleWithdraw} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-emerald-950 dark:text-emerald-100">
                <VerificationBadge user={profile} size="md" alwaysShow />
                <div>
                  <p className="font-bold">Identitas Publisher Terverifikasi</p>
                  <p className="text-[11px] font-mono text-emerald-800 dark:text-emerald-300">
                    ID KYC: {profile.identityVerificationId || 'Verified'} · Disetujui oleh:{' '}
                    {profile.identityReviewedByType === 'admin' ? 'Admin' : 'Sistem'}
                  </p>
                </div>
              </div>
              {onOpenIdentityVerification && (
                <button
                  type="button"
                  onClick={onOpenIdentityVerification}
                  className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                >
                  Perbarui Verifikasi
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Metode Pembayaran</label>
              <select
                value={wdMethod}
                onChange={(e) => setWdMethod(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm.id} value={pm.id}>
                    {pm.name} ({pm.category})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Pemilik Rekening / Akun</label>
                <input
                  type="text"
                  required
                  value={wdAccountName}
                  onChange={(e) => setWdAccountName(e.target.value)}
                  className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">No. Rekening / E-Wallet / Email PayPal</label>
                <input
                  type="text"
                  required
                  value={wdAccountNumber}
                  onChange={(e) => setWdAccountNumber(e.target.value)}
                  placeholder="Contoh: 1234567890"
                  className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-mono bg-white dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nominal Penarikan (USD) · Min {formatUsdClean(minUsd)}
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={wdAmountUsd}
                onChange={(e) => setWdAmountUsd(e.target.value)}
                placeholder={minUsd.toFixed(2)}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-mono bg-white dark:bg-slate-800 dark:text-slate-100"
              />
              {wdAmountUsd && Number(wdAmountUsd) > 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                  Estimasi diterima: {formatIdr(Number(wdAmountUsd) * platformSettings.usdToIdrRate)}
                </p>
              )}
            </div>
            <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={wdIdentityConfirmed}
                onChange={(e) => setWdIdentityConfirmed(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Saya menyatakan identitas KTP &amp; wajah terverifikasi milik saya ({profile.fullName}) sah untuk pencairan pembayaran ini.
              </span>
            </label>
            <button
              type="submit"
              disabled={wdBusy || !wdIdentityConfirmed}
              className="px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              {wdBusy ? 'Mengirim Permintaan...' : 'Ajukan Penarikan Dana'}
            </button>
          </form>
        )}
      </div>
    );
  }

  // --- PAYMENT HISTORY TAB ---
  if (tab === 'payment_history') {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Riwayat Pembayaran &amp; Laporan PDF Bulanan</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Visualisasi pertumbuhan pendapatan, ekspor laporan bulanan PDF, serta unduh struk penarikan dana.
          </p>
        </div>

        <PayoutHistorySection
          clicks={clicks}
          withdrawals={withdrawals}
          publisherName={profile.fullName || profile.username}
          publisherEmail={profile.email || ''}
        />

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {withdrawals.length === 0 ? (
            <p className="p-6 text-sm text-slate-500 dark:text-slate-400">Belum ada riwayat penarikan dana.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <th className="py-3 px-4">ID Transaksi</th>
                    <th className="py-3 px-4">Metode</th>
                    <th className="py-3 px-4">Tujuan</th>
                    <th className="py-3 px-4 text-right">Nominal</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Struk</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {withdrawals.map((w) => (
                    <tr key={w.id}>
                      <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">{w.id}</td>
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{w.method}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{w.accountName} · {w.accountNumber}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums dark:text-slate-200">
                        {formatUsdClean(w.amount)} ({formatIdr(w.amountIdr)})
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-semibold ${
                            w.status === 'paid'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : w.status === 'refunded' ||
                                w.balanceReturned ||
                                /\[dikembalikan\]|dikembalikan ke saldo/i.test(w.adminNote || '')
                              ? 'text-amber-700 dark:text-amber-400'
                              : w.status === 'rejected'
                              ? 'text-red-700 dark:text-red-400'
                              : w.status === 'approved'
                              ? 'text-blue-700 dark:text-blue-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {w.status === 'refunded' ||
                          w.balanceReturned ||
                          /\[dikembalikan\]|dikembalikan ke saldo/i.test(w.adminNote || '')
                            ? 'DIKEMBALIKAN'
                            : w.status === 'paid'
                            ? 'DIBAYARKAN'
                            : w.status === 'approved'
                            ? 'DISETUJUI'
                            : w.status === 'rejected'
                            ? 'DITOLAK'
                            : w.status.toUpperCase()}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setReceiptModal(w)}
                          className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Kwitansi</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {receiptModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/70 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-md w-full p-6 space-y-4">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">Kwitansi Pembayaran Shortlinku</h3>
              <div className="text-xs space-y-2 border-y border-slate-200 dark:border-slate-700 py-4 font-mono dark:text-slate-300">
                <p>ID: {receiptModal.id}</p>
                <p>Tanggal: {formatUserDateTime(receiptModal.createdAt, { timezone: privateInfo?.timezone || profile.timezone, preferredDateFormat: profile.preferredDateFormat || privateInfo?.preferredDateFormat, preferredTimeFormat: profile.preferredTimeFormat || privateInfo?.preferredTimeFormat })}</p>
                <p>Metode: {receiptModal.method}</p>
                <p>Penerima: {receiptModal.accountName} ({receiptModal.accountNumber})</p>
                <p>Nominal: {formatUsdClean(receiptModal.amount)} / {formatIdr(receiptModal.amountIdr)}</p>
                <p>Status: {receiptModal.status.toUpperCase()}</p>
                {receiptModal.adminNote && <p>Catatan Admin: {receiptModal.adminNote}</p>}
              </div>
              {receiptModal.receiptUrl && (
                <a
                  href={receiptModal.receiptUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-blue-700 dark:text-blue-400 hover:underline"
                >
                  <span>Lihat Bukti Transfer</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Cetak
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptModal(null)}
                  className="px-4 py-2 bg-slate-900 dark:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // --- REFERRAL PROGRAM TAB ---
  if (tab === 'referrals') {
    return (
      <PublisherReferralProgramTab
        profile={profile}
        platformSettings={platformSettings}
        onNotify={onNotify}
      />
    );
  }

  // --- API MANAGEMENT TAB ---
  if (tab === 'api') {
    const handleCreateKey = async (e: React.FormEvent) => {
      e.preventDefault();
      try {
        const res = await createApiKeyDoc(profile.uid, keyName.trim() || 'Production Key');
        setNewKeyReveal({ rawKey: res.rawKey, rawSecret: res.rawSecret });
        setKeyName('');
        await onRefresh();
        onNotify('success', 'API Key & Secret baru berhasil dibuat.');
      } catch (err: any) {
        onNotify('error', err.message || 'Gagal membuat API Key.');
      }
    };

    const origin = window.location.origin;

    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">API &amp; Developer System</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Kelola API Key, API Secret, Rate Limits (120 req/menit), dan integrasi REST API Shortlinku.
          </p>
        </div>

        <form onSubmit={handleCreateKey} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="Nama aplikasi / website (contoh: WordPress Auto Shortener)"
            className="flex-1 px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Generate API Token</span>
          </button>
        </form>

        {newKeyReveal && (
          <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-xl p-5 space-y-2">
            <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
              Simpan Kredensial Ini Sekarang (API Secret hanya ditampilkan satu kali):
            </p>
            <div className="text-xs font-mono bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 rounded-lg p-3 space-y-1.5 break-all dark:text-slate-200">
              <p>x-api-key: {newKeyReveal.rawKey}</p>
              <p>x-api-secret: {newKeyReveal.rawSecret}</p>
            </div>
            <button
              type="button"
              onClick={() => copyText(`x-api-key: ${newKeyReveal.rawKey}\nx-api-secret: ${newKeyReveal.rawSecret}`, 'newkey')}
              className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 underline cursor-pointer"
            >
              {copiedId === 'newkey' ? 'Tersalin ke clipboard' : 'Salin Kedua Kredensial'}
            </button>
          </div>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm text-slate-900 dark:text-white">
            Daftar API Keys
          </div>
          {apiKeys.length === 0 ? (
            <p className="p-5 text-xs text-slate-500 dark:text-slate-400">Belum ada API Key aktif.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <th className="py-2.5 px-4">Nama</th>
                  <th className="py-2.5 px-4">Prefix</th>
                  <th className="py-2.5 px-4">Rate Limit</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {apiKeys.map((k) => (
                  <tr key={k.id}>
                    <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">{k.name}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-400">{k.keyPrefix}</td>
                    <td className="py-2.5 px-4 font-mono dark:text-slate-300">{k.rateLimitPerMin}/min</td>
                    <td className="py-2.5 px-4 font-semibold dark:text-slate-200">{k.status.toUpperCase()}</td>
                    <td className="py-2.5 px-4 text-right">
                      {k.status === 'active' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await revokeApiKeyDoc(k.id);
                            await onRefresh();
                            onNotify('info', 'API Token dicabut.');
                          }}
                          className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Revoke</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Dokumentasi REST API v1</h3>
          </div>
          <pre className="bg-slate-900 text-slate-100 rounded-lg p-4 text-xs overflow-x-auto font-mono leading-relaxed">{`# 1. Buat Short Link via REST API
curl -X POST ${origin}/api/v1/shorten \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_API_KEY" \\
  -H "x-api-secret: YOUR_API_SECRET" \\
  -d '{"url": "https://websiteanda.com/artikel-terbaru", "alias": "promo1", "mode": "monetized"}'

# 2. Ringkasan Saldo & Unit Iklan Publisher
curl ${origin}/api/v1/publisher/summary \\
  -H "x-api-key: YOUR_API_KEY" \\
  -H "x-api-secret: YOUR_API_SECRET"

# 3. Laporan Ledger Transaksi & Statistik
curl ${origin}/api/v1/reports/overview \\
  -H "x-api-key: YOUR_API_KEY" \\
  -H "x-api-secret: YOUR_API_SECRET"`}</pre>
        </div>

        {/* WordPress Shortcode / PHP Plugin Snippet */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Snippet Plugin WordPress (Auto-Embed Ad Unit &amp; Shortcode)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tempelkan ke <code className="font-mono">functions.php</code> tema WordPress Anda untuk memanggil shortcode <code className="font-mono">[shortlinku_ad unit="adu_..." size="300x250"]</code>:
          </p>
          <pre className="bg-slate-900 text-slate-100 rounded-lg p-4 text-xs overflow-x-auto font-mono leading-relaxed">{`<?php
function shortlinku_ad_shortcode($atts) {
  $a = shortcode_atts(array('unit' => '', 'size' => 'responsive'), $atts);
  return '<div class="shortlinku-ad" data-unit="' . esc_attr($a['unit']) . '" data-size="' . esc_attr($a['size']) . '"></div>'
       . '<script async src="${origin}/sdk/adnetwork.js"></script>';
}
add_shortcode('shortlinku_ad', 'shortlinku_ad_shortcode');`}</pre>
        </div>

        {/* Webhook Delivery Monitor & Tester */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Webhook className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Webhook Event Monitor &amp; Test Pengiriman</h3>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!auth.currentUser || !testWebhookUrl.trim()) return;
              setTestingWebhook(true);
              try {
                const idToken = await auth.currentUser.getIdToken();
                const resp = await fetch('/api/publisher/webhooks/test', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${idToken}`,
                  },
                  body: JSON.stringify({ webhookUrl: testWebhookUrl.trim() }),
                });
                const data = await resp.json();
                if (!resp.ok) throw new Error(data?.error || 'Gagal menguji webhook.');
                await loadWebhooks();
                onNotify(
                  data?.log?.success ? 'success' : 'info',
                  data?.log?.success
                    ? `Webhook test terkirim (HTTP ${data.log.statusCode}, ${data.log.responseTimeMs}ms).`
                    : `Webhook selesai dengan status HTTP ${data?.log?.statusCode || 0}.`
                );
              } catch (err: any) {
                onNotify('error', err?.message || 'Gagal menguji webhook.');
              } finally {
                setTestingWebhook(false);
              }
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              type="url"
              required
              value={testWebhookUrl}
              onChange={(e) => setTestWebhookUrl(e.target.value)}
              placeholder="https://websiteanda.com/api/shortlinku-webhook"
              className="flex-1 px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono bg-white dark:bg-slate-800 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={testingWebhook}
              className="px-4 py-2 bg-slate-900 dark:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
            >
              {testingWebhook ? 'Mengirim...' : 'Test Webhook'}
            </button>
          </form>

          {webhookLogs.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Belum ada log pengiriman webhook. Event akan dikirim otomatis setiap kali ada tayangan/klik tervalidasi pada website dengan URL webhook.
            </p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <th className="py-2 px-3">Waktu</th>
                    <th className="py-2 px-3">Event</th>
                    <th className="py-2 px-3">Target</th>
                    <th className="py-2 px-3 text-right">HTTP</th>
                    <th className="py-2 px-3 text-right">Latensi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {webhookLogs.slice(0, 12).map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 px-3 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatUserDateTime(l.createdAt, {
                          timezone: privateInfo?.timezone || profile.timezone,
                          preferredDateFormat: profile.preferredDateFormat || privateInfo?.preferredDateFormat,
                          preferredTimeFormat: profile.preferredTimeFormat || privateInfo?.preferredTimeFormat,
                        })}
                      </td>
                      <td className="py-2 px-3 font-mono font-semibold text-slate-900 dark:text-white">{l.event}</td>
                      <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300 truncate max-w-[200px]">{l.targetUrl}</td>
                      <td className={`py-2 px-3 text-right font-mono font-bold tabular-nums ${l.success ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
                        {l.statusCode || 'ERR'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums dark:text-slate-300">{l.responseTimeMs}ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // --- NOTIFICATIONS TAB ---
  if (tab === 'notifications') {
    const unreadNotifs = notifications.filter((n) => !n.isRead);
    const filteredNotifs = notifications.filter((n) => {
      if (notifFilter === 'unread') return !n.isRead;
      const hay = `${n.category || ''} ${n.type} ${n.title} ${n.message}`.toLowerCase();
      if (notifFilter === 'withdrawal') return n.type === 'withdrawal' || hay.includes('penarikan') || hay.includes('penghasilan') || hay.includes('earning');
      if (notifFilter === 'kyc') return hay.includes('kyc') || hay.includes('verifikasi');
      if (notifFilter === 'system') return n.type === 'announcement' || n.type === 'maintenance' || n.type === 'system' || n.type === 'warning';
      return true;
    });

    return (
      <div className="space-y-6 max-w-3xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Notifikasi &amp; Pengumuman</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Informasi pencairan dana, verifikasi identitas (KYC), website, penghasilan, dan pembaruan platform.
            </p>
          </div>
          {unreadNotifs.length > 0 && (
            <button
              type="button"
              onClick={async () => {
                if (onMarkAllNotificationsRead) {
                  await onMarkAllNotificationsRead();
                } else {
                  await markAllNotificationsRead(profile.uid, notifications, 'publisher');
                  await onRefresh({ keepInDashboard: true });
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-950 text-blue-700 dark:text-blue-300 text-xs font-semibold cursor-pointer self-start sm:self-auto"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Tandai Semua Dibaca ({unreadNotifs.length})</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: `Semua (${notifications.length})` },
              { id: 'unread', label: `Belum Dibaca (${unreadNotifs.length})` },
              { id: 'withdrawal', label: 'Penghasilan & Payout' },
              { id: 'kyc', label: 'KYC & Website' },
              { id: 'system', label: 'Sistem & Pengumuman' },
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

        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-amber-950 dark:text-amber-200 uppercase tracking-wide">
              Pemberitahuan Kebijakan Suspend &amp; Banned Akun
            </p>
            {(profile.violationCount || 0) > 0 && (
              <span className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-300 text-[11px] font-mono font-bold">
                Pelanggaran Tercatat: {profile.violationCount}x
              </span>
            )}
          </div>
          <ul className="text-xs text-amber-900 dark:text-amber-200/90 space-y-1 list-disc list-inside leading-relaxed">
            <li>
              <strong>Akun Suspend (7, 14, atau 30 Hari):</strong> Selama masa suspend berlangsung, pengguna <strong>tidak dapat masuk/login ke akun</strong> sebelum masa suspend berakhir. Akun akan otomatis aktif kembali setelah jangka waktu selesai.
            </li>
            <li>
              <strong>Akun Banned Sementara &amp; Banned Permanen:</strong> Akun yang dibanned tidak dapat masuk ke sistem dan <strong>wajib menghubungi Admin</strong> ({platformSettings.contactEmail}) untuk verifikasi serta pengaktifan kembali.
            </li>
            <li>
              <strong>Deteksi Otomatis:</strong> Sistem otomatis mencatat pelanggaran (bot traffic, klik palsu, domain phishing/malware terlarang) dan dapat menerapkan suspend atau banned secara otomatis sesuai batas pelanggaran aktif.
            </li>
          </ul>
        </div>

        <div className="space-y-3">
          {filteredNotifs.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-sm text-slate-500 dark:text-slate-400">
              {notifFilter === 'unread' ? 'Semua notifikasi telah dibaca.' : 'Belum ada notifikasi pada kategori ini.'}
            </div>
          ) : (
            filteredNotifs.map((n) => (
              <div
                key={n.id}
                className={`border rounded-xl p-5 flex items-start justify-between gap-4 transition-colors ${
                  !n.isRead
                    ? 'bg-blue-50/45 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900/60'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                }`}
              >
                <button
                  type="button"
                  onClick={async () => {
                    if (!n.isRead) {
                      if (onMarkNotificationRead) {
                        await onMarkNotificationRead(n);
                      } else {
                        await markNotificationsRead(profile.uid, [n], 'publisher');
                        await onRefresh({ keepInDashboard: true });
                      }
                    }
                    await onSelectNotification?.(n);
                  }}
                  className="text-left space-y-1 flex-1 min-w-0 cursor-pointer"
                >
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <Bell className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0" />
                    <span className="font-semibold text-slate-700 dark:text-slate-300 uppercase">{n.type}</span>
                    <span>·</span>
                    <span>
                      {formatUserDateTime(n.createdAt, {
                        timezone: privateInfo?.timezone || profile.timezone,
                        preferredDateFormat: profile.preferredDateFormat || privateInfo?.preferredDateFormat,
                        preferredTimeFormat: profile.preferredTimeFormat || privateInfo?.preferredTimeFormat,
                      })}
                    </span>
                    {!n.isRead && <span className="w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0" />}
                  </div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{n.title}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{n.message}</p>
                </button>
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (onMarkNotificationRead) {
                        await onMarkNotificationRead(n);
                      } else {
                        await markNotificationsRead(profile.uid, [n], 'publisher');
                        await onRefresh({ keepInDashboard: true });
                      }
                    }}
                    className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer shrink-0"
                  >
                    Tandai Dibaca
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  // --- ACCOUNT SETTINGS TAB (3 TABS) ---
  if (tab === 'settings') {
    return (
      <PublisherAccountSettingsTab
        profile={profile}
        privateInfo={privateInfo}
        onRefresh={onRefresh}
        onNotify={onNotify}
        onLogoutAll={onLogoutAll}
      />
    );
  }

  // --- SUPPORT CENTER TAB (SEPARATED: SUPPORT TICKETS vs LIVE CHAT) ---
  const handleAttachTicketFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setTktUploadingAtt(true);
    try {
      const att = await uploadSupportAttachment(file);
      setTktAttachments((prev) => [...prev.slice(0, 4), att]);
      onNotify('info', `Lampiran "${att.name}" siap disertakan pada tiket.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengunggah lampiran tiket.');
    } finally {
      setTktUploadingAtt(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setTktBusy(true);
    try {
      await createSupportTicketDoc(profile.uid, {
        subject: tktSubject.trim(),
        category: tktCategory,
        priority: tktPriority,
        message: tktMessage.trim(),
        attachments: tktAttachments,
      });
      setTktSubject('');
      setTktMessage('');
      setTktAttachments([]);
      await onRefresh();
      onNotify('success', 'Tiket bantuan berhasil dikirim ke tim Admin.');
    } catch (err: any) {
      onNotify('error', err.message || 'Gagal membuat tiket.');
    } finally {
      setTktBusy(false);
    }
  };

  const handleToggleTicketStatus = async (t: SupportTicket) => {
    setTktStatusBusyId(t.id);
    try {
      const nextStatus = t.status === 'closed' || t.status === 'resolved' ? 'open' : 'closed';
      const updated = await updateSupportTicketStatus(t.id, nextStatus);
      onTicketUpdated?.(updated);
      await onRefresh({ keepInDashboard: true });
      onNotify(
        'info',
        nextStatus === 'closed'
          ? `Tiket ${t.ticketCode || t.id} telah ditutup.`
          : `Tiket ${t.ticketCode || t.id} dibuka kembali.`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengubah status tiket.');
    } finally {
      setTktStatusBusyId(null);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Support Center Publisher
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Pilih Tiket Bantuan untuk laporan formal atau Live Chat untuk komunikasi langsung real-time dengan Customer Support.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 self-start">
          <button
            type="button"
            onClick={() => setSupportChannel('tickets')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              supportChannel === 'tickets'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <LifeBuoy className="w-3.5 h-3.5" />
            <span>Support Tickets ({tickets.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSupportChannel('live_chat')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              supportChannel === 'live_chat'
                ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Headphones className="w-3.5 h-3.5" />
            <span>Live Chat Support</span>
          </button>
        </div>
      </div>

      {supportChannel === 'live_chat' ? (
        <LiveChatWorkspace profile={profile} roleLabel="Publisher" onNotify={onNotify} />
      ) : (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateTicket}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Buat Support Ticket Baru</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Subjek</label>
                <input
                  type="text"
                  required
                  value={tktSubject}
                  onChange={(e) => setTktSubject(e.target.value)}
                  placeholder="Contoh: Verifikasi domain DNS"
                  className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kategori</label>
                <select
                  value={tktCategory}
                  onChange={(e) => setTktCategory(e.target.value)}
                  className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="Teknis & Redirect">Teknis &amp; Redirect</option>
                  <option value="Verifikasi Website & Ad Unit">Verifikasi Website &amp; Ad Unit</option>
                  <option value="Pembayaran & Withdrawal">Pembayaran &amp; Withdrawal</option>
                  <option value="API & Webhook">API &amp; Webhook</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Prioritas</label>
                <select
                  value={tktPriority}
                  onChange={(e) => setTktPriority(e.target.value as any)}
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
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Pesan</label>
              <textarea
                rows={3}
                required
                value={tktMessage}
                onChange={(e) => setTktMessage(e.target.value)}
                placeholder="Jelaskan detail kendala atau pertanyaan Anda..."
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>{tktUploadingAtt ? 'Mengunggah...' : 'Lampirkan Screenshot / PDF (Maks 3 MB)'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,application/pdf,text/plain"
                    disabled={tktUploadingAtt}
                    onChange={(e) => void handleAttachTicketFile(e)}
                    className="hidden"
                  />
                </label>
                {tktAttachments.map((att) => (
                  <span
                    key={att.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200"
                  >
                    <span className="truncate max-w-[160px]">{att.name}</span>
                    <button
                      type="button"
                      onClick={() => setTktAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                      className="hover:text-red-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={tktBusy}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{tktBusy ? 'Mengirim...' : 'Kirim Tiket'}</span>
            </button>
          </form>

          <div className="space-y-4">
            {tickets.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-xs text-slate-500">
                Belum ada Support Ticket yang dikirim.
              </div>
            ) : (
              tickets.map((t) => {
                const hasAdminReply = Boolean(t.adminReply || t.lastChatRole === 'admin');
                const isClosed = t.status === 'closed' || t.status === 'resolved';
                return (
                  <div
                    key={t.id}
                    className={`bg-white dark:bg-slate-900 border rounded-xl p-5 space-y-3 ${
                      hasAdminReply
                        ? 'border-blue-300 dark:border-blue-800'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono font-bold text-slate-700 dark:text-slate-300">
                          {t.ticketCode || t.id.slice(-6).toUpperCase()}
                        </span>
                        <p className="text-sm font-bold text-slate-900 dark:text-white">{t.subject}</p>
                        {hasAdminReply && (
                          <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 text-[10px] font-semibold">
                            Ada Balasan Admin
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-semibold text-blue-700 dark:text-blue-400 uppercase">
                          {t.status} · {(t.priority || 'medium').toUpperCase()}
                        </span>
                        <button
                          type="button"
                          disabled={tktStatusBusyId === t.id}
                          onClick={() => void handleToggleTicketStatus(t)}
                          className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                        >
                          {isClosed ? 'Buka Kembali' : 'Tutup Tiket'}
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{t.message}</p>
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
                      <div className="mt-2 p-3 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-lg text-xs text-blue-950 dark:text-blue-100">
                        <p className="font-bold mb-0.5">Balasan Resmi Admin:</p>
                        <p className="whitespace-pre-wrap">{t.adminReply}</p>
                      </div>
                    )}
                    <SupportLiveChatPanel
                      ticket={t}
                      targetUserId={profile.uid}
                      onRefresh={onRefresh}
                      onTicketUpdated={onTicketUpdated}
                      onNotify={onNotify}
                    />
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
