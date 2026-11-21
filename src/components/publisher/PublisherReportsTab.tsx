import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { useCurrency } from '../../context/CurrencyContext';
import { downloadCsvFile, downloadExcelFile, exportPrintablePdfReport } from '../../lib/exportUtils';
import { DirectLink, LinkClick, PublisherAdUnit, ShortLink, UserProfile, Website } from '../../types';

interface PublisherReportsTabProps {
  profile: UserProfile;
  clicks: LinkClick[];
  shortLinks: ShortLink[];
  directLinks: DirectLink[];
  websites: Website[];
  adUnits: PublisherAdUnit[];
}

type ReportDimension =
  | 'overview'
  | 'earnings'
  | 'impressions'
  | 'clicks'
  | 'ctr'
  | 'cpc'
  | 'rpm'
  | 'website'
  | 'ad_unit'
  | 'country'
  | 'device'
  | 'traffic_source';

const DIMENSIONS: Array<{ id: ReportDimension; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'earnings', label: 'Earnings' },
  { id: 'impressions', label: 'Impressions' },
  { id: 'clicks', label: 'Clicks' },
  { id: 'ctr', label: 'CTR' },
  { id: 'cpc', label: 'CPC' },
  { id: 'rpm', label: 'RPM' },
  { id: 'website', label: 'Website' },
  { id: 'ad_unit', label: 'Ad Unit' },
  { id: 'country', label: 'Country' },
  { id: 'device', label: 'Device' },
  { id: 'traffic_source', label: 'Traffic Source' },
];

export function PublisherReportsTab({
  profile,
  clicks,
  shortLinks,
  directLinks,
  websites,
  adUnits,
}: PublisherReportsTabProps) {
  const { formatMoney } = useCurrency();
  const [dimension, setDimension] = useState<ReportDimension>('overview');
  const [daysRange, setDaysRange] = useState<7 | 30 | 90>(30);

  const cutoffMs = Date.now() - daysRange * 86400000;
  const scopedClicks = useMemo(
    () => clicks.filter((c) => new Date(c.createdAt).getTime() >= cutoffMs),
    [clicks, cutoffMs]
  );

  const totalImpressions = useMemo(() => {
    const unitImp = adUnits.reduce((s, u) => s + Number(u.impressions || 0), 0);
    return unitImp + scopedClicks.length;
  }, [adUnits, scopedClicks]);

  const totalClicksCount = useMemo(() => {
    const unitClicks = adUnits.reduce((s, u) => s + Number(u.clicks || 0), 0);
    return unitClicks + scopedClicks.filter((c) => c.isValid).length;
  }, [adUnits, scopedClicks]);

  const totalEarnedUsd = useMemo(() => {
    const clickEarn = scopedClicks.reduce((s, c) => s + Number(c.earnedAmount || 0), 0);
    const unitEarn = adUnits.reduce((s, u) => s + Number(u.earningsUsd || 0), 0);
    return Math.max(clickEarn + unitEarn, Number(profile.totalEarnings || 0) * (daysRange >= 30 ? 1 : 0));
  }, [scopedClicks, adUnits, profile.totalEarnings, daysRange]);

  const reportRows = useMemo(() => {
    if (dimension === 'website') {
      return websites.map((w) => {
        const wUnits = adUnits.filter((u) => u.websiteId === w.id);
        const wDirect = directLinks.filter((d) => d.websiteId === w.id);
        const impressions = wUnits.reduce((s, u) => s + u.impressions, 0) + wDirect.reduce((s, d) => s + d.totalClicks, 0);
        const clk = wUnits.reduce((s, u) => s + u.clicks, 0) + wDirect.reduce((s, d) => s + d.validClicks, 0);
        const earn = wUnits.reduce((s, u) => s + u.earningsUsd, 0) + wDirect.reduce((s, d) => s + d.earnings, 0);
        const ctr = impressions > 0 ? (clk / impressions) * 100 : 0;
        const rpm = impressions > 0 ? (earn / impressions) * 1000 : 0;
        const cpc = clk > 0 ? earn / clk : 0;
        return { key: `${w.name} (${w.domain})`, impressions, clicks: clk, ctr, cpc, rpm, earningsUsd: earn };
      });
    }

    if (dimension === 'ad_unit') {
      return adUnits.map((u) => {
        const ctr = u.impressions > 0 ? (u.clicks / u.impressions) * 100 : 0;
        const rpm = u.impressions > 0 ? (u.earningsUsd / u.impressions) * 1000 : 0;
        const cpc = u.clicks > 0 ? u.earningsUsd / u.clicks : 0;
        return {
          key: `${u.name} (${u.size})`,
          impressions: u.impressions,
          clicks: u.clicks,
          ctr,
          cpc,
          rpm,
          earningsUsd: u.earningsUsd,
        };
      });
    }

    if (dimension === 'country' || dimension === 'device' || dimension === 'traffic_source') {
      const prop: keyof LinkClick =
        dimension === 'country' ? 'country' : dimension === 'device' ? 'device' : 'referrer';
      const map = new Map<string, { impressions: number; clicks: number; earningsUsd: number }>();
      for (const c of scopedClicks) {
        const k = String(c[prop] || 'Direct / Unknown');
        const prev = map.get(k) || { impressions: 0, clicks: 0, earningsUsd: 0 };
        prev.impressions += 1;
        if (c.isValid) prev.clicks += 1;
        prev.earningsUsd += Number(c.earnedAmount || 0);
        map.set(k, prev);
      }
      return Array.from(map.entries())
        .map(([key, v]) => ({
          key,
          impressions: v.impressions,
          clicks: v.clicks,
          ctr: v.impressions > 0 ? (v.clicks / v.impressions) * 100 : 0,
          cpc: v.clicks > 0 ? v.earningsUsd / v.clicks : 0,
          rpm: v.impressions > 0 ? (v.earningsUsd / v.impressions) * 1000 : 0,
          earningsUsd: v.earningsUsd,
        }))
        .sort((a, b) => b.impressions - a.impressions);
    }

    // Time-series daily buckets for Overview / Earnings / Impressions / Clicks / CTR / CPC / RPM
    const buckets = new Map<string, { impressions: number; clicks: number; earningsUsd: number }>();
    const sliceCount = Math.min(daysRange, 14);
    for (let i = sliceCount - 1; i >= 0; i--) {
      const dateStr = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      buckets.set(dateStr, { impressions: 0, clicks: 0, earningsUsd: 0 });
    }
    for (const c of scopedClicks) {
      const day = String(c.createdAt || '').slice(0, 10);
      const cur = buckets.get(day);
      if (cur) {
        cur.impressions += 1;
        if (c.isValid) cur.clicks += 1;
        cur.earningsUsd += Number(c.earnedAmount || 0);
      }
    }
    return Array.from(buckets.entries()).map(([key, v]) => ({
      key,
      impressions: v.impressions,
      clicks: v.clicks,
      ctr: v.impressions > 0 ? (v.clicks / v.impressions) * 100 : 0,
      cpc: v.clicks > 0 ? v.earningsUsd / v.clicks : 0,
      rpm: v.impressions > 0 ? (v.earningsUsd / v.impressions) * 1000 : 0,
      earningsUsd: v.earningsUsd,
    }));
  }, [dimension, websites, adUnits, directLinks, scopedClicks, daysRange]);

  const metricKeyForChart: 'earningsUsd' | 'impressions' | 'clicks' | 'ctr' | 'cpc' | 'rpm' =
    dimension === 'impressions'
      ? 'impressions'
      : dimension === 'clicks'
      ? 'clicks'
      : dimension === 'ctr'
      ? 'ctr'
      : dimension === 'cpc'
      ? 'cpc'
      : dimension === 'rpm'
      ? 'rpm'
      : 'earningsUsd';

  const REPORT_HEADERS = [
    'Dimensi',
    'Impressions',
    'Valid Clicks',
    'CTR (%)',
    'CPC (USD)',
    'RPM (USD)',
    'Earnings (USD)',
  ];

  const exportRows = (): (string | number)[][] =>
    reportRows.map((r) => [
      r.key,
      r.impressions,
      r.clicks,
      Number(r.ctr.toFixed(2)),
      Number(r.cpc.toFixed(4)),
      Number(r.rpm.toFixed(2)),
      Number(r.earningsUsd.toFixed(4)),
    ]);

  const ctrGlobal = totalImpressions > 0 ? (totalClicksCount / totalImpressions) * 100 : 0;
  const cpcGlobal = totalClicksCount > 0 ? totalEarnedUsd / totalClicksCount : 0;
  const rpmGlobal = totalImpressions > 0 ? (totalEarnedUsd / totalImpressions) * 1000 : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Laporan Performa &amp; Ekspor Publisher
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Analisis 12 dimensi monetisasi ({shortLinks.length} short link, {websites.length} website, {adUnits.length} ad unit) dan ekspor CSV, Excel, maupun PDF.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={daysRange}
            onChange={(e) => setDaysRange(Number(e.target.value) as 7 | 30 | 90)}
            className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 dark:text-slate-100"
          >
            <option value={7}>7 Hari Terakhir</option>
            <option value={30}>30 Hari Terakhir</option>
            <option value={90}>90 Hari Terakhir</option>
          </select>
          <button
            type="button"
            onClick={() => downloadCsvFile(`publisher-report-${dimension}.csv`, REPORT_HEADERS, exportRows())}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadExcelFile(`publisher-report-${dimension}.xls`, `Publisher ${dimension}`, REPORT_HEADERS, exportRows())
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() =>
              exportPrintablePdfReport(
                `Laporan Publisher Shortlinku — ${dimension.toUpperCase()}`,
                `Akun: ${profile.fullName} (@${profile.username}) · Rentang ${daysRange} hari terakhir`,
                ['Dimensi', 'Impressions', 'Clicks', 'CTR (%)', 'CPC ($)', 'RPM ($)', 'Earnings ($)'],
                reportRows.map((r) => [
                  r.key,
                  r.impressions,
                  r.clicks,
                  r.ctr.toFixed(2),
                  r.cpc.toFixed(4),
                  r.rpm.toFixed(2),
                  r.earningsUsd.toFixed(4),
                ])
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 dark:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* 12-dimension selector bar */}
      <div className="flex flex-wrap gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2">
        {DIMENSIONS.map((d) => (
          <button
            key={d.id}
            type="button"
            onClick={() => setDimension(d.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              dimension === d.id
                ? 'bg-blue-700 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {d.label}
          </button>
        ))}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Estimasi Pendapatan</p>
          <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400 mt-1 font-mono tabular-nums">
            {formatMoney(totalEarnedUsd)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Impressions</p>
          <p className="text-lg font-bold text-slate-900 dark:text-white mt-1 font-mono tabular-nums">
            {totalImpressions.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Valid Clicks</p>
          <p className="text-lg font-bold text-slate-900 dark:text-white mt-1 font-mono tabular-nums">
            {totalClicksCount.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">CTR</p>
          <p className="text-lg font-bold text-slate-900 dark:text-white mt-1 font-mono tabular-nums">
            {ctrGlobal.toFixed(2)}%
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Avg CPC</p>
          <p className="text-lg font-bold text-slate-900 dark:text-white mt-1 font-mono tabular-nums">
            {formatMoney(cpcGlobal)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Effective RPM</p>
          <p className="text-lg font-bold text-slate-900 dark:text-white mt-1 font-mono tabular-nums">
            {formatMoney(rpmGlobal)}
          </p>
        </div>
      </div>

      {/* Chart */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
          Grafik Dimensi: {DIMENSIONS.find((d) => d.id === dimension)?.label}
        </h2>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={reportRows.slice(0, 14)}>
              <CartesianGrid strokeDasharray="3 3" stroke="#33415533" />
              <XAxis dataKey="key" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Bar dataKey={metricKeyForChart} fill="#1d4ed8" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Breakdown Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                <th className="py-3 px-4">Dimensi ({DIMENSIONS.find((d) => d.id === dimension)?.label})</th>
                <th className="py-3 px-4 text-right">Impressions</th>
                <th className="py-3 px-4 text-right">Clicks</th>
                <th className="py-3 px-4 text-right">CTR</th>
                <th className="py-3 px-4 text-right">CPC</th>
                <th className="py-3 px-4 text-right">RPM</th>
                <th className="py-3 px-4 text-right">Estimasi Pendapatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {reportRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 px-4 text-center text-slate-500 dark:text-slate-400">
                    Belum ada data pada dimensi ini.
                  </td>
                </tr>
              ) : (
                reportRows.map((r) => (
                  <tr key={r.key}>
                    <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{r.key}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums dark:text-slate-300">
                      {r.impressions.toLocaleString('id-ID')}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums dark:text-slate-300">
                      {r.clicks.toLocaleString('id-ID')}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums dark:text-slate-300">
                      {r.ctr.toFixed(2)}%
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums dark:text-slate-300">
                      {formatMoney(r.cpc)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums dark:text-slate-300">
                      {formatMoney(r.rpm)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                      {formatMoney(r.earningsUsd)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
