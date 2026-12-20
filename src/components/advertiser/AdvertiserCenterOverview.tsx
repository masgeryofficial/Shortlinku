import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Clock,
  DollarSign,
  Eye,
  Megaphone,
  MousePointerClick,
  Plus,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AdCampaign, AdvertiserTopup } from '../../types';
import { useCurrency } from '../../context/CurrencyContext';

type DateRangePreset = 'today' | 'yesterday' | '7d' | '30d' | '90d' | 'custom';
type ChartGranularity = 'daily' | 'weekly' | 'monthly';

interface AdvertiserCenterOverviewProps {
  campaigns: AdCampaign[];
  topups: AdvertiserTopup[];
  availableBalanceUsd: number;
  loading: boolean;
  onCreateCampaign: () => void;
  onOpenCampaigns: () => void;
  onOpenCampaignDetail: (campaignId: string) => void;
  onOpenTopUp: () => void;
  onOpenAnalytics: () => void;
}

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function getDateWindow(preset: DateRangePreset, customFrom: string, customTo: string) {
  const now = new Date();
  const todayStart = startOfDay(now);
  if (preset === 'today') {
    return { from: todayStart, to: now, days: 1 };
  }
  if (preset === 'yesterday') {
    const yStart = new Date(todayStart);
    yStart.setDate(yStart.getDate() - 1);
    const yEnd = new Date(todayStart.getTime() - 1);
    return { from: yStart, to: yEnd, days: 1 };
  }
  if (preset === '7d') {
    const d = new Date(todayStart);
    d.setDate(d.getDate() - 6);
    return { from: d, to: now, days: 7 };
  }
  if (preset === '90d') {
    const d = new Date(todayStart);
    d.setDate(d.getDate() - 89);
    return { from: d, to: now, days: 90 };
  }
  if (preset === 'custom' && customFrom && customTo) {
    const f = new Date(customFrom);
    const t = new Date(customTo);
    t.setHours(23, 59, 59, 999);
    if (!Number.isNaN(f.getTime()) && !Number.isNaN(t.getTime()) && f <= t) {
      const diffDays = Math.max(1, Math.round((t.getTime() - f.getTime()) / 86400000) + 1);
      return { from: f, to: t, days: diffDays };
    }
  }
  const d30 = new Date(todayStart);
  d30.setDate(d30.getDate() - 29);
  return { from: d30, to: now, days: 30 };
}

export function AdvertiserCenterOverview({
  campaigns,
  topups,
  availableBalanceUsd,
  loading,
  onCreateCampaign,
  onOpenCampaigns,
  onOpenCampaignDetail,
  onOpenTopUp,
  onOpenAnalytics,
}: AdvertiserCenterOverviewProps) {
  const { formatMoney } = useCurrency();
  const [rangePreset, setRangePreset] = useState<DateRangePreset>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [granularity, setGranularity] = useState<ChartGranularity>('daily');

  const windowInfo = useMemo(
    () => getDateWindow(rangePreset, customFrom, customTo),
    [rangePreset, customFrom, customTo]
  );

  // Filter campaigns active/created within selected window for period KPIs
  const filteredCampaigns = useMemo(() => {
    const { from, to } = windowInfo;
    return campaigns.filter((c) => {
      const ts = new Date(c.updatedAt || c.createdAt || Date.now()).getTime();
      if (Number.isNaN(ts)) return true;
      return ts >= from.getTime() && ts <= to.getTime();
    });
  }, [campaigns, windowInfo]);

  const metricsSource = filteredCampaigns.length > 0 ? filteredCampaigns : [];

  const totals = useMemo(() => {
    let impressions = 0;
    let totalClicks = 0;
    let validClicks = 0;
    let invalidClicks = 0;
    let totalSpentUsd = 0;
    let activeCount = 0;
    let pendingCount = 0;

    for (const c of campaigns) {
      const st = String(c.status || '').toLowerCase();
      if (st === 'active') activeCount += 1;
      if (st === 'pending' || st === 'pending_review') pendingCount += 1;
    }

    for (const c of metricsSource) {
      impressions += Math.max(0, Number(c.impressions || 0));
      const vClicks = Math.max(0, Number(c.validClicks || 0));
      const invClicks = Math.max(0, Number(c.invalidClicks || 0));
      totalClicks += vClicks + invClicks;
      validClicks += vClicks;
      invalidClicks += invClicks;
      totalSpentUsd += Math.max(0, Number(c.spentBudget || 0));
    }

    const pendingBalanceUsd = topups
      .filter((t) => String(t.status || '').toLowerCase() === 'pending')
      .reduce((acc, t) => acc + Math.max(0, Number(t.amountUsd || 0)), 0);

    const ctr = impressions > 0 ? (validClicks / impressions) * 100 : 0;
    const cpc = validClicks > 0 ? totalSpentUsd / validClicks : 0;
    const cpm = impressions > 0 ? (totalSpentUsd / impressions) * 1000 : 0;

    return {
      impressions,
      totalClicks,
      validClicks,
      invalidClicks,
      ctr,
      cpc,
      cpm,
      totalSpentUsd,
      pendingBalanceUsd,
      activeCount,
      pendingCount,
    };
  }, [campaigns, metricsSource, topups]);

  // Build real aggregated series grouped by campaign created/updated date
  const chartSeries = useMemo(() => {
    const bucketMap = new Map<
      string,
      { label: string; impressions: number; clicks: number; validClicks: number; spend: number; sortKey: number }
    >();

    for (const c of metricsSource) {
      const dt = new Date(c.updatedAt || c.createdAt || Date.now());
      if (Number.isNaN(dt.getTime())) continue;
      let key = '';
      let label = '';
      let sortKey = dt.getTime();
      if (granularity === 'monthly') {
        key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
        label = dt.toLocaleDateString('id-ID', { month: 'short', year: '2-digit' });
        sortKey = new Date(dt.getFullYear(), dt.getMonth(), 1).getTime();
      } else if (granularity === 'weekly') {
        const weekStart = new Date(dt);
        weekStart.setDate(dt.getDate() - dt.getDay());
        weekStart.setHours(0, 0, 0, 0);
        key = weekStart.toISOString().slice(0, 10);
        label = `Mgg ${weekStart.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })}`;
        sortKey = weekStart.getTime();
      } else {
        key = dt.toISOString().slice(0, 10);
        label = dt.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
        sortKey = startOfDay(dt).getTime();
      }
      const prev = bucketMap.get(key) || {
        label,
        impressions: 0,
        clicks: 0,
        validClicks: 0,
        spend: 0,
        sortKey,
      };
      const vClicks = Math.max(0, Number(c.validClicks || 0));
      const invClicks = Math.max(0, Number(c.invalidClicks || 0));
      prev.impressions += Math.max(0, Number(c.impressions || 0));
      prev.clicks += vClicks + invClicks;
      prev.validClicks += vClicks;
      prev.spend += Math.max(0, Number(c.spentBudget || 0));
      bucketMap.set(key, prev);
    }

    return Array.from(bucketMap.values())
      .sort((a, b) => a.sortKey - b.sortKey)
      .slice(-24);
  }, [metricsSource, granularity]);

  const campaignComparisonData = useMemo(() => {
    return [...campaigns]
      .sort((a, b) => Number(b.impressions || 0) - Number(a.impressions || 0))
      .slice(0, 6)
      .map((c) => ({
        name: String(c.name || c.id).slice(0, 18),
        impressions: Math.max(0, Number(c.impressions || 0)),
        validClicks: Math.max(0, Number(c.validClicks || 0)),
        spend: Number(c.spentBudget || 0),
      }));
  }, [campaigns]);

  const kpiCards = [
    { label: 'Total Impression', value: totals.impressions.toLocaleString('id-ID'), icon: Eye, tone: 'text-blue-600 dark:text-blue-400' },
    { label: 'Total Clicks', value: totals.totalClicks.toLocaleString('id-ID'), icon: MousePointerClick, tone: 'text-indigo-600 dark:text-indigo-400' },
    { label: 'Valid Clicks', value: totals.validClicks.toLocaleString('id-ID'), icon: ShieldCheck, tone: 'text-emerald-600 dark:text-emerald-400' },
    { label: 'Invalid Clicks', value: totals.invalidClicks.toLocaleString('id-ID'), icon: ShieldAlert, tone: 'text-red-600 dark:text-red-400' },
    { label: 'CTR', value: `${totals.ctr.toFixed(2)}%`, icon: TrendingUp, tone: 'text-blue-600 dark:text-blue-400' },
    { label: 'CPC Rata-rata', value: formatMoney(totals.cpc), icon: DollarSign, tone: 'text-slate-900 dark:text-white' },
    { label: 'CPM Rata-rata', value: formatMoney(totals.cpm), icon: BarChart3, tone: 'text-slate-900 dark:text-white' },
    { label: 'Total Pengeluaran', value: formatMoney(totals.totalSpentUsd), icon: Activity, tone: 'text-violet-600 dark:text-violet-400' },
    { label: 'Available Balance', value: formatMoney(availableBalanceUsd), icon: Wallet, tone: 'text-emerald-700 dark:text-emerald-400' },
    { label: 'Pending Balance', value: formatMoney(totals.pendingBalanceUsd), icon: Clock, tone: 'text-amber-600 dark:text-amber-400' },
    { label: 'Active Campaign', value: totals.activeCount.toLocaleString('id-ID'), icon: Megaphone, tone: 'text-emerald-600 dark:text-emerald-400' },
    { label: 'Pending Campaign', value: totals.pendingCount.toLocaleString('id-ID'), icon: Clock, tone: 'text-amber-600 dark:text-amber-400' },
  ];

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Dashboard Advertiser
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Kelola kampanye iklan Anda dengan lebih cerdas. Pantau performa, jangkauan, kualitas trafik, dan anggaran iklan dalam satu dashboard terpadu.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenTopUp}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-lg text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>Top-Up Saldo</span>
          </button>
          <button
            type="button"
            onClick={onCreateCampaign}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Campaign</span>
          </button>
        </div>
      </div>

      {/* Time Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-1 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg w-fit">
          {(
            [
              { id: 'today', label: 'Hari Ini' },
              { id: 'yesterday', label: 'Kemarin' },
              { id: '7d', label: '7 Hari' },
              { id: '30d', label: '30 Hari' },
              { id: '90d', label: '90 Hari' },
              { id: 'custom', label: 'Custom' },
            ] as { id: DateRangePreset; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setRangePreset(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                rangePreset === item.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {rangePreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg font-mono"
            />
            <span className="text-slate-400">s/d</span>
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg font-mono"
            />
          </div>
        )}
      </div>

      {/* 12 KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                  {card.label}
                </span>
                <Icon className={`w-4 h-4 shrink-0 ${card.tone}`} />
              </div>
              {loading ? (
                <div className="h-7 w-24 bg-slate-100 dark:bg-slate-800 rounded animate-pulse mt-2.5" />
              ) : (
                <p className={`text-xl font-bold font-mono tabular-nums mt-2 ${card.tone}`}>
                  {card.value}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Time-series Area Chart */}
        <div className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Tren Performa &amp; Pengeluaran
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Impression, Valid Clicks, dan Spending berdasarkan periode terpilih
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
              {(['daily', 'weekly', 'monthly'] as ChartGranularity[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGranularity(g)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    granularity === g
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {g === 'daily' ? 'Harian' : g === 'weekly' ? 'Mingguan' : 'Bulanan'}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="h-64 bg-slate-50 dark:bg-slate-800/50 rounded-lg animate-pulse" />
          ) : chartSeries.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-6">
              <BarChart3 className="w-8 h-8 text-slate-300 dark:text-slate-600 mb-2" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Belum ada data performa pada periode ini
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm">
                Buat atau aktifkan campaign untuk mulai melihat grafik impression, valid clicks, dan pengeluaran aktual.
              </p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="advImpGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563EB" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="advClickGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#16A34A" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#16A34A" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" opacity={0.35} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid #E2E8F0',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="impressions"
                    name="Impression"
                    stroke="#2563EB"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#advImpGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="validClicks"
                    name="Valid Clicks"
                    stroke="#16A34A"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#advClickGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Campaign Comparison Bar Chart */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Perbandingan Campaign
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Top 6 berdasarkan impression
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenAnalytics}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              Detail
            </button>
          </div>

          {loading ? (
            <div className="h-64 bg-slate-50 dark:bg-slate-800/50 rounded-lg animate-pulse" />
          ) : campaignComparisonData.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Belum ada campaign untuk dibandingkan.
              </p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={campaignComparisonData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" opacity={0.35} />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid #E2E8F0',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="impressions" name="Impression" fill="#2563EB" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="validClicks" name="Valid Clicks" fill="#4F46E5" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Recent Campaigns Preview Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Campaign Terbaru
          </h2>
          <button
            type="button"
            onClick={onOpenCampaigns}
            className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            Lihat Semua Campaign
          </button>
        </div>

        {loading ? (
          <div className="p-5 space-y-2.5">
            <div className="h-9 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
            <div className="h-9 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
          </div>
        ) : campaigns.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              Belum ada campaign iklan
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Mulai kampanye Video Ads 9:16 / 16:9, Native, Banner, Interstitial, atau Pop-up pertama Anda.
            </p>
            <button
              type="button"
              onClick={onCreateCampaign}
              className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Buat Campaign Pertama</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[680px]">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                  <th className="py-2.5 px-4">Campaign</th>
                  <th className="py-2.5 px-4">Format</th>
                  <th className="py-2.5 px-4 text-right">Impression</th>
                  <th className="py-2.5 px-4 text-right">Valid Clicks</th>
                  <th className="py-2.5 px-4 text-right">Terpakai</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {campaigns.slice(0, 6).map((c) => {
                  const st = String(c.status || 'draft').toLowerCase();
                  const statusColor =
                    st === 'active'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : st === 'pending' || st === 'pending_review'
                      ? 'text-amber-700 dark:text-amber-400'
                      : st === 'rejected'
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-slate-600 dark:text-slate-400';
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4">
                        <button
                          type="button"
                          onClick={() => onOpenCampaignDetail(c.id)}
                          className="font-semibold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 text-left cursor-pointer"
                        >
                          {c.name}
                        </button>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 uppercase font-mono">
                        {String(c.adType || 'banner')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {Number(c.impressions || 0).toLocaleString('id-ID')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {Number(c.validClicks || 0).toLocaleString('id-ID')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {formatMoney(Number(c.spentBudget || 0))}
                      </td>
                      <td className={`py-2.5 px-4 font-semibold capitalize ${statusColor}`}>
                        {st.replace('_', ' ')}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenCampaignDetail(c.id)}
                          className="text-blue-600 dark:text-blue-400 hover:underline font-semibold cursor-pointer"
                        >
                          Detail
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
  );
}
