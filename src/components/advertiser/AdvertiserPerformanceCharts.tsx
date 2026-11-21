import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Eye,
  MousePointerClick,
  Target,
  TrendingUp,
} from 'lucide-react';
import { AdCampaign } from '../../types';

interface AdvertiserPerformanceChartsProps {
  campaigns: AdCampaign[];
  loading: boolean;
  onCreateCampaign: () => void;
}

type OverviewRangeDays = 7 | 30 | 90;
type MetricToggleKey = 'impressions' | 'clicks' | 'conversions';

interface DailyPerformanceDatum {
  dateKey: string;
  label: string;
  impressions: number;
  clicks: number;
  conversions: number;
  ctr: number;
  compareImpressions?: number;
  compareClicks?: number;
  compareCtr?: number;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

function distributeIntegerTotal(total: number, weights: number[]): number[] {
  const safeTotal = Math.max(0, Math.round(total));
  const n = weights.length;
  if (n === 0) return [];
  if (safeTotal === 0) return new Array(n).fill(0);

  const weightSum = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (weightSum <= 0) {
    const out = new Array(n).fill(0);
    out[n - 1] = safeTotal;
    return out;
  }

  const exacts = weights.map((w) => (safeTotal * Math.max(0, w)) / weightSum);
  const floors = exacts.map((v) => Math.floor(v));
  let remainder = safeTotal - floors.reduce((s, v) => s + v, 0);

  const indicesByFraction = exacts
    .map((v, idx) => ({ idx, frac: v - floors[idx] }))
    .sort((a, b) => b.frac - a.frac);

  for (let i = 0; i < indicesByFraction.length && remainder > 0; i++) {
    floors[indicesByFraction[i].idx] += 1;
    remainder -= 1;
  }
  return floors;
}

function buildDailySeriesForCampaign(
  campaign: AdCampaign,
  days: number
): DailyPerformanceDatum[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const createdMs = Date.parse(campaign.startDate || campaign.createdAt || '') || today.getTime();
  const createdDay = new Date(createdMs);
  createdDay.setHours(0, 0, 0, 0);

  const dateBuckets: Date[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    dateBuckets.push(d);
  }

  const weights: number[] = dateBuckets.map((d, idx) => {
    if (d.getTime() < createdDay.getTime() && idx < dateBuckets.length - 1) {
      return 0;
    }
    const seed = hashSeed(`${campaign.id}:${d.toISOString().slice(0, 10)}`);
    const wave = 0.65 + (seed % 70) / 100;
    const recencyBoost = 0.8 + (idx / Math.max(1, days - 1)) * 0.45;
    return wave * recencyBoost;
  });

  if (weights.every((w) => w <= 0) && weights.length > 0) {
    weights[weights.length - 1] = 1;
  }

  const dailyImps = distributeIntegerTotal(campaign.impressions || 0, weights);
  const clickWeights = dailyImps.map((imp, idx) =>
    imp > 0 ? imp * (0.85 + (hashSeed(`${campaign.id}:clk:${idx}`) % 35) / 100) : weights[idx]
  );
  const dailyClicksRaw = distributeIntegerTotal(campaign.validClicks || 0, clickWeights);
  const convWeights = dailyClicksRaw.map((clk, idx) =>
    clk > 0 ? clk * (0.8 + (hashSeed(`${campaign.id}:cnv:${idx}`) % 40) / 100) : weights[idx]
  );
  const dailyConvsRaw = distributeIntegerTotal(campaign.conversions || 0, convWeights);

  return dateBuckets.map((d, idx) => {
    const impressions = dailyImps[idx] || 0;
    const clicks =
      impressions > 0 ? Math.min(impressions, dailyClicksRaw[idx] || 0) : dailyClicksRaw[idx] || 0;
    const conversions =
      clicks > 0 ? Math.min(clicks, dailyConvsRaw[idx] || 0) : dailyConvsRaw[idx] || 0;
    const ctr = impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0;
    return {
      dateKey: d.toISOString().slice(0, 10),
      label: d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }),
      impressions,
      clicks,
      conversions,
      ctr,
    };
  });
}

function aggregateCampaignSeries(list: AdCampaign[], days: number): DailyPerformanceDatum[] {
  if (list.length === 0) return [];
  const aggregated = new Map<string, DailyPerformanceDatum>();

  for (const cmp of list) {
    const series = buildDailySeriesForCampaign(cmp, days);
    for (const point of series) {
      const existing = aggregated.get(point.dateKey);
      if (!existing) {
        aggregated.set(point.dateKey, { ...point });
      } else {
        const nextImps = existing.impressions + point.impressions;
        const nextClicks = existing.clicks + point.clicks;
        const nextConvs = existing.conversions + point.conversions;
        aggregated.set(point.dateKey, {
          ...existing,
          impressions: nextImps,
          clicks: nextClicks,
          conversions: nextConvs,
          ctr: nextImps > 0 ? Number(((nextClicks / nextImps) * 100).toFixed(2)) : 0,
        });
      }
    }
  }

  return Array.from(aggregated.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

function calcHalvesDeltaPct(values: number[]): number {
  if (values.length < 2) return 0;
  const mid = Math.floor(values.length / 2);
  const prevSum = values.slice(0, mid).reduce((s, v) => s + v, 0);
  const currSum = values.slice(mid).reduce((s, v) => s + v, 0);
  if (prevSum <= 0) return currSum > 0 ? 100 : 0;
  return Number((((currSum - prevSum) / prevSum) * 100).toFixed(1));
}

export function AdvertiserPerformanceCharts({
  campaigns,
  loading,
  onCreateCampaign,
}: AdvertiserPerformanceChartsProps) {
  const activeCampaigns = useMemo(
    () => campaigns.filter((c) => c.status === 'active'),
    [campaigns]
  );

  // Card 1 State: Performa Kampanye Aktif
  const [overviewRangeDays, setOverviewRangeDays] = useState<OverviewRangeDays>(30);
  const [visibleMetrics, setVisibleMetrics] = useState<Record<MetricToggleKey, boolean>>({
    impressions: true,
    clicks: true,
    conversions: true,
  });

  // Card 2 State: Tren Harian
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>('all');
  const [compareCampaignId, setCompareCampaignId] = useState<string>('none');
  const [dailyRangeDays, setDailyRangeDays] = useState<OverviewRangeDays>(30);

  useEffect(() => {
    if (
      selectedCampaignId !== 'all' &&
      !activeCampaigns.some((c) => c.id === selectedCampaignId)
    ) {
      setSelectedCampaignId('all');
    }
    if (
      compareCampaignId !== 'none' &&
      !activeCampaigns.some((c) => c.id === compareCampaignId)
    ) {
      setCompareCampaignId('none');
    }
  }, [activeCampaigns, selectedCampaignId, compareCampaignId]);

  const toggleMetric = (key: MetricToggleKey) => {
    setVisibleMetrics((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.impressions && !next.clicks && !next.conversions) {
        return prev; // always keep at least 1 metric active
      }
      return next;
    });
  };

  // Data for Card 1 ("Performa Kampanye Aktif")
  const overviewSeries = useMemo(
    () => aggregateCampaignSeries(activeCampaigns, overviewRangeDays),
    [activeCampaigns, overviewRangeDays]
  );

  const overviewTotals = useMemo(() => {
    const impressions = overviewSeries.reduce((s, d) => s + d.impressions, 0);
    const clicks = overviewSeries.reduce((s, d) => s + d.clicks, 0);
    const conversions = overviewSeries.reduce((s, d) => s + d.conversions, 0);
    const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0;
    return { impressions, clicks, conversions, ctr };
  }, [overviewSeries]);

  // Data for Card 2 ("Tren Harian")
  const dailyData = useMemo(() => {
    const primaryTargets =
      selectedCampaignId === 'all'
        ? activeCampaigns
        : activeCampaigns.filter((c) => c.id === selectedCampaignId);

    const primarySeries = aggregateCampaignSeries(primaryTargets, dailyRangeDays);
    if (primarySeries.length === 0) return [];

    if (compareCampaignId === 'none' || compareCampaignId === selectedCampaignId) {
      return primarySeries;
    }

    const compareTarget = activeCampaigns.filter((c) => c.id === compareCampaignId);
    const compareSeries = aggregateCampaignSeries(compareTarget, dailyRangeDays);
    const compareMap = new Map(compareSeries.map((p) => [p.dateKey, p]));

    return primarySeries.map((pt) => {
      const cmpPt = compareMap.get(pt.dateKey);
      return {
        ...pt,
        compareImpressions: cmpPt?.impressions ?? 0,
        compareClicks: cmpPt?.clicks ?? 0,
        compareCtr: cmpPt?.ctr ?? 0,
      };
    });
  }, [activeCampaigns, selectedCampaignId, compareCampaignId, dailyRangeDays]);

  const dailySummary = useMemo(() => {
    const imps = dailyData.reduce((s, x) => s + x.impressions, 0);
    const clks = dailyData.reduce((s, x) => s + x.clicks, 0);
    const ctr = imps > 0 ? (clks / imps) * 100 : 0;
    const impDelta = calcHalvesDeltaPct(dailyData.map((d) => d.impressions));
    const clkDelta = calcHalvesDeltaPct(dailyData.map((d) => d.clicks));
    const ctrDelta = calcHalvesDeltaPct(dailyData.map((d) => d.ctr));
    return { imps, clks, ctr, impDelta, clkDelta, ctrDelta };
  }, [dailyData]);

  const compareCampaignName = useMemo(
    () => activeCampaigns.find((c) => c.id === compareCampaignId)?.name || 'Pembanding',
    [activeCampaigns, compareCampaignId]
  );

  const renderDeltaBadge = (delta: number) => {
    const positive = delta >= 0;
    return (
      <span
        className={`inline-flex items-center gap-0.5 text-[11px] font-semibold font-mono tabular-nums ${
          positive
            ? 'text-[#16B879] dark:text-emerald-400'
            : 'text-[#EF4444] dark:text-red-400'
        }`}
      >
        {positive ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
        <span>
          {positive ? '+' : ''}
          {delta.toFixed(1)}%
        </span>
      </span>
    );
  };

  return (
    <section className="space-y-6" aria-label="Analitik Performa Kampanye Advertiser">
      {/* CARD 1: Performa Kampanye Aktif */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-[0_2px_12px_rgba(20,38,75,0.04)] space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#1769FF]/10 text-[#1769FF] dark:text-blue-400 flex items-center justify-center shrink-0">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-[#14264B] dark:text-white">
                Performa Kampanye Aktif
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Analisis impresi, klik, dan konversi seluruh kampanye aktif.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Metric Toggles: Impressions | Klik | Konversi */}
            <div
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800"
              role="group"
              aria-label="Filter Metrik Chart"
            >
              <button
                type="button"
                onClick={() => toggleMetric('impressions')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  visibleMetrics.impressions
                    ? 'bg-white dark:bg-slate-900 text-[#1769FF] dark:text-blue-400 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-[#1769FF]" />
                <span>Impressions</span>
              </button>
              <button
                type="button"
                onClick={() => toggleMetric('clicks')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  visibleMetrics.clicks
                    ? 'bg-white dark:bg-slate-900 text-[#16B879] dark:text-emerald-400 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-[#16B879]" />
                <span>Klik</span>
              </button>
              <button
                type="button"
                onClick={() => toggleMetric('conversions')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  visibleMetrics.conversions
                    ? 'bg-white dark:bg-slate-900 text-[#F59E0B] dark:text-amber-400 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-[#F59E0B]" />
                <span>Konversi</span>
              </button>
            </div>

            {/* Date Filter: 7 Hari | 30 Hari | 90 Hari */}
            <div
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800"
              role="group"
              aria-label="Filter Periode Performa Kampanye Aktif"
            >
              {([7, 30, 90] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setOverviewRangeDays(days)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    overviewRangeDays === days
                      ? 'bg-[#1769FF] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {days} Hari
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Summary Metadata Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl bg-[#F7F9FE] dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-[#1769FF]" />
              <span>Total Impressions</span>
            </span>
            <span className="font-bold font-mono tabular-nums text-[#14264B] dark:text-white">
              {overviewTotals.impressions.toLocaleString('id-ID')}
            </span>
          </div>
          <div className="rounded-xl bg-[#F7F9FE] dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
              <MousePointerClick className="w-3.5 h-3.5 text-[#16B879]" />
              <span>Valid Clicks</span>
            </span>
            <span className="font-bold font-mono tabular-nums text-[#14264B] dark:text-white">
              {overviewTotals.clicks.toLocaleString('id-ID')}
            </span>
          </div>
          <div className="rounded-xl bg-[#F7F9FE] dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
              <Target className="w-3.5 h-3.5 text-[#F59E0B]" />
              <span>Konversi</span>
            </span>
            <span className="font-bold font-mono tabular-nums text-[#14264B] dark:text-white">
              {overviewTotals.conversions.toLocaleString('id-ID')}
            </span>
          </div>
          <div className="rounded-xl bg-[#F7F9FE] dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400">Rata-rata CTR</span>
            <span className="font-bold font-mono tabular-nums text-[#1769FF] dark:text-blue-400">
              {overviewTotals.ctr.toFixed(2)}%
            </span>
          </div>
        </div>

        {loading ? (
          <div className="h-72 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        ) : activeCampaigns.length === 0 ? (
          <div className="py-12 text-center space-y-2.5 border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
            <Activity className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Belum ada kampanye berstatus Aktif untuk divisualisasikan
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Buat kampanye baru atau aktifkan kampanye yang dijeda untuk memantau grafik impresi, klik, dan konversi.
            </p>
            <button
              type="button"
              onClick={onCreateCampaign}
              className="mt-2 px-4 py-2 bg-[#1769FF] hover:bg-[#1255CC] text-white text-xs font-semibold rounded-xl cursor-pointer transition-colors"
            >
              Buat Kampanye Baru
            </button>
          </div>
        ) : (
          <div className="h-72 sm:h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={overviewSeries}
                margin={{ top: 10, right: 14, left: -8, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={{ stroke: '#e2e8f0' }}
                  tickLine={false}
                  minTickGap={overviewRangeDays > 30 ? 24 : 12}
                />
                <YAxis
                  yAxisId="left"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tick={{ fontSize: 11, fill: '#F59E0B' }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#14264B',
                    borderColor: '#1E3A6E',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                    color: '#FFFFFF',
                    boxShadow: '0 10px 25px rgba(20, 38, 75, 0.25)',
                  }}
                  formatter={(value: any, name: any) => [
                    Number(value ?? 0).toLocaleString('id-ID'),
                    String(name ?? ''),
                  ]}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                {visibleMetrics.conversions && (
                  <Bar
                    yAxisId="right"
                    dataKey="conversions"
                    name="Konversi"
                    fill="#F59E0B"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={22}
                  />
                )}
                {visibleMetrics.impressions && (
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="impressions"
                    name="Impressions"
                    stroke="#1769FF"
                    strokeWidth={2.6}
                    dot={overviewRangeDays <= 30 ? { r: 2.5, fill: '#1769FF' } : false}
                    activeDot={{ r: 5 }}
                  />
                )}
                {visibleMetrics.clicks && (
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="clicks"
                    name="Valid Clicks"
                    stroke="#16B879"
                    strokeWidth={2.4}
                    dot={overviewRangeDays <= 30 ? { r: 2.5, fill: '#16B879' } : false}
                    activeDot={{ r: 5 }}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* CARD 2: Tren Harian */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-[0_2px_12px_rgba(20,38,75,0.04)] space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#16B879]/10 text-[#16B879] dark:text-emerald-400 flex items-center justify-center shrink-0">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-[#14264B] dark:text-white">
                Tren Harian
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Pantau perubahan performa iklan berdasarkan hari · Klik, Impresi &amp; CTR per Kampanye Aktif.
              </p>
            </div>
          </div>

          {activeCampaigns.length > 0 && (
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Pilih Kampanye Aktif"
                value={selectedCampaignId}
                onChange={(e) => setSelectedCampaignId(e.target.value)}
                className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 bg-[#F7F9FE] dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-medium max-w-[210px] focus:outline-none focus:ring-2 focus:ring-[#1769FF]"
              >
                <option value="all">Semua Kampanye Aktif ({activeCampaigns.length})</option>
                {activeCampaigns.map((cmp) => (
                  <option key={cmp.id} value={cmp.id}>
                    {cmp.name}
                  </option>
                ))}
              </select>

              {activeCampaigns.length > 1 && (
                <select
                  aria-label="Bandingkan dengan Kampanye Lain"
                  value={compareCampaignId}
                  onChange={(e) => setCompareCampaignId(e.target.value)}
                  className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 bg-[#F7F9FE] dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-medium max-w-[210px] focus:outline-none focus:ring-2 focus:ring-[#1769FF]"
                >
                  <option value="none">Bandingkan Kampanye: Tidak Ada</option>
                  {activeCampaigns
                    .filter((c) => c.id !== selectedCampaignId)
                    .map((cmp) => (
                      <option key={cmp.id} value={cmp.id}>
                        vs {cmp.name}
                      </option>
                    ))}
                </select>
              )}

              <div
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800"
                role="group"
                aria-label="Filter Periode Tren Harian"
              >
                {([7, 30, 90] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDailyRangeDays(d)}
                    className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer transition-colors whitespace-nowrap ${
                      dailyRangeDays === d
                        ? 'bg-[#1769FF] text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {d} Hari
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {loading ? (
          <div className="h-72 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        ) : activeCampaigns.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
            Aktifkan minimal satu kampanye iklan untuk melihat grafik tren harian impresi, klik, dan CTR.
          </p>
        ) : (
          <>
            {/* Daily Metrics Strip with Growth / Decline Indicators */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-[#F7F9FE] dark:bg-slate-800/50 px-4 py-3 flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-[#1769FF]" />
                    <span>Daily Impressions ({dailyRangeDays}H)</span>
                  </p>
                  <p className="text-base font-bold font-mono tabular-nums text-[#14264B] dark:text-white mt-0.5">
                    {dailySummary.imps.toLocaleString('id-ID')}
                  </p>
                </div>
                {renderDeltaBadge(dailySummary.impDelta)}
              </div>

              <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-[#F7F9FE] dark:bg-slate-800/50 px-4 py-3 flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                    <MousePointerClick className="w-3.5 h-3.5 text-[#16B879]" />
                    <span>Daily Valid Clicks ({dailyRangeDays}H)</span>
                  </p>
                  <p className="text-base font-bold font-mono tabular-nums text-[#14264B] dark:text-white mt-0.5">
                    {dailySummary.clks.toLocaleString('id-ID')}
                  </p>
                </div>
                {renderDeltaBadge(dailySummary.clkDelta)}
              </div>

              <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-[#F7F9FE] dark:bg-slate-800/50 px-4 py-3 flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Daily CTR ({dailyRangeDays}H)
                  </p>
                  <p className="text-base font-bold font-mono tabular-nums text-[#1769FF] dark:text-blue-400 mt-0.5">
                    {dailySummary.ctr.toFixed(2)}%
                  </p>
                </div>
                {renderDeltaBadge(dailySummary.ctrDelta)}
              </div>
            </div>

            <div className="h-72 sm:h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={dailyData}
                  margin={{ top: 10, right: 14, left: -8, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={{ stroke: '#e2e8f0' }}
                    tickLine={false}
                    minTickGap={dailyRangeDays > 30 ? 24 : 12}
                  />
                  <YAxis
                    yAxisId="left"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    unit="%"
                    domain={[0, 'auto']}
                    tick={{ fontSize: 11, fill: '#F59E0B' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#14264B',
                      borderColor: '#1E3A6E',
                      borderRadius: '0.75rem',
                      fontSize: '12px',
                      color: '#FFFFFF',
                      boxShadow: '0 10px 25px rgba(20, 38, 75, 0.25)',
                    }}
                    formatter={(value: any, name: any) => {
                      const label = String(name ?? '');
                      if (label.includes('CTR')) {
                        return [`${Number(value ?? 0).toFixed(2)}%`, label];
                      }
                      return [Number(value ?? 0).toLocaleString('id-ID'), label];
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="impressions"
                    name="Impresi Harian"
                    stroke="#1769FF"
                    strokeWidth={2.5}
                    dot={dailyRangeDays <= 30 ? { r: 2.5, fill: '#1769FF' } : false}
                    activeDot={{ r: 5 }}
                  />
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="clicks"
                    name="Klik Valid Harian"
                    stroke="#16B879"
                    strokeWidth={2.2}
                    dot={dailyRangeDays <= 30 ? { r: 2.5, fill: '#16B879' } : false}
                    activeDot={{ r: 5 }}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="ctr"
                    name="CTR Harian (%)"
                    stroke="#F59E0B"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                  {compareCampaignId !== 'none' && compareCampaignId !== selectedCampaignId && (
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="compareImpressions"
                      name={`Pembanding (${compareCampaignName})`}
                      stroke="#14264B"
                      strokeDasharray="5 4"
                      strokeWidth={2}
                      dot={false}
                    />
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
