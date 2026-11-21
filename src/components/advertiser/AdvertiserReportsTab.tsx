import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from 'recharts';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { useCurrency } from '../../context/CurrencyContext';
import { downloadCsvFile, downloadExcelFile, exportPrintablePdfReport } from '../../lib/exportUtils';
import { AdCampaign, AdvertiserTopup, UserProfile, WalletTransaction } from '../../types';

interface AdvertiserReportsTabProps {
  profile: UserProfile;
  campaigns: AdCampaign[];
  topups: AdvertiserTopup[];
  ledger: WalletTransaction[];
  initialCampaignId?: string;
}

export function AdvertiserReportsTab({
  profile,
  campaigns,
  topups,
  ledger,
  initialCampaignId,
}: AdvertiserReportsTabProps) {
  const { formatMoney } = useCurrency();
  const [dateRange, setDateRange] = useState<'7d' | '30d' | '90d' | 'all'>('30d');
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(initialCampaignId || 'all');

  React.useEffect(() => {
    if (initialCampaignId) {
      setSelectedCampaignId(initialCampaignId);
    }
  }, [initialCampaignId]);

  const filteredCampaigns = useMemo(() => {
    const cutoff =
      dateRange === 'all'
        ? 0
        : Date.now() - (dateRange === '7d' ? 7 : dateRange === '30d' ? 30 : 90) * 86400000;
    return campaigns.filter((c) => {
      if (selectedCampaignId !== 'all' && c.id !== selectedCampaignId) return false;
      if (cutoff > 0) {
        const ts = Date.parse(c.updatedAt || c.createdAt || '');
        if (Number.isFinite(ts) && ts < cutoff) return false;
      }
      return true;
    });
  }, [campaigns, dateRange, selectedCampaignId]);

  const metrics = useMemo(() => {
    const totalSpend = filteredCampaigns.reduce((s, c) => s + Number(c.spentBudget || 0), 0);
    const totalImpressions = filteredCampaigns.reduce((s, c) => s + Number(c.impressions || 0), 0);
    const totalClicks = filteredCampaigns.reduce((s, c) => s + Number(c.validClicks || 0), 0);
    const totalConversions = filteredCampaigns.reduce((s, c) => s + Number(c.conversions || 0), 0);
    const avgCtr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;
    const avgCpc = totalClicks > 0 ? totalSpend / totalClicks : 0;
    const avgCpm = totalImpressions > 0 ? (totalSpend / totalImpressions) * 1000 : 0;
    const convRate = totalClicks > 0 ? (totalConversions / totalClicks) * 100 : 0;
    return {
      totalSpend,
      totalImpressions,
      totalClicks,
      totalConversions,
      avgCtr,
      avgCpc,
      avgCpm,
      convRate,
    };
  }, [filteredCampaigns]);

  const chartData = useMemo(
    () =>
      filteredCampaigns.slice(0, 12).map((c) => ({
        name: c.name.length > 18 ? `${c.name.slice(0, 16)}…` : c.name,
        Impressions: Number(c.impressions || 0),
        Clicks: Number(c.validClicks || 0),
        SpendUsd: Number(Number(c.spentBudget || 0).toFixed(2)),
      })),
    [filteredCampaigns]
  );

  const geoRows = useMemo(() => {
    const map = new Map<string, { campaigns: number; impressions: number; clicks: number; spendUsd: number }>();
    for (const c of filteredCampaigns) {
      const mode = c.geoTargetingMode || 'all';
      const countries = Array.isArray(c.geoTargetCountries) && c.geoTargetCountries.length > 0
        ? c.geoTargetCountries
        : ['Global (Semua Negara)'];
      const labelPrefix = mode === 'exclude' ? 'Kecuali: ' : '';
      for (const country of countries) {
        const key = `${labelPrefix}${country}`;
        const prev = map.get(key) || { campaigns: 0, impressions: 0, clicks: 0, spendUsd: 0 };
        prev.campaigns += 1;
        prev.impressions += Number(c.impressions || 0);
        prev.clicks += Number(c.validClicks || 0);
        prev.spendUsd += Number(c.spentBudget || 0);
        map.set(key, prev);
      }
    }
    return Array.from(map.entries())
      .map(([country, v]) => ({ country, ...v }))
      .sort((a, b) => b.impressions - a.impressions);
  }, [filteredCampaigns]);

  const deviceCoverageRows = useMemo(() => {
    const deviceMap = new Map<string, { campaigns: number; impressions: number; clicks: number; spendUsd: number }>();
    for (const c of filteredCampaigns) {
      const devs = Array.isArray(c.targetDevices) && c.targetDevices.length > 0
        ? c.targetDevices
        : ['desktop', 'mobile', 'tablet'];
      const osText = Array.isArray(c.targetOS) && c.targetOS.length > 0 ? c.targetOS.join(', ') : 'Semua OS';
      const brText = Array.isArray(c.targetBrowsers) && c.targetBrowsers.length > 0 ? c.targetBrowsers.join(', ') : 'Semua Browser';
      for (const dev of devs) {
        const key = `${dev.toUpperCase()} · ${osText} · ${brText}`;
        const prev = deviceMap.get(key) || { campaigns: 0, impressions: 0, clicks: 0, spendUsd: 0 };
        prev.campaigns += 1;
        prev.impressions += Number(c.impressions || 0);
        prev.clicks += Number(c.validClicks || 0);
        prev.spendUsd += Number(c.spentBudget || 0);
        deviceMap.set(key, prev);
      }
    }
    return Array.from(deviceMap.entries())
      .map(([segment, v]) => ({ segment, ...v }))
      .sort((a, b) => b.impressions - a.impressions);
  }, [filteredCampaigns]);

  const EXPORT_HEADERS = [
    'Campaign ID',
    'Nama Kampanye',
    'Objective',
    'Pricing',
    'Impressions',
    'Valid Clicks',
    'CTR (%)',
    'Conversions',
    'Spend (USD)',
    'Total Budget (USD)',
    'Status',
  ];

  const buildExportRows = (): (string | number)[][] =>
    filteredCampaigns.map((c) => {
      const imps = Number(c.impressions || 0);
      const clks = Number(c.validClicks || 0);
      const ctr = imps > 0 ? (clks / imps) * 100 : 0;
      return [
        c.id,
        c.name,
        c.campaignObjective || 'traffic',
        c.pricingModel.toUpperCase(),
        imps,
        clks,
        Number(ctr.toFixed(2)),
        Number(c.conversions || 0),
        Number(Number(c.spentBudget || 0).toFixed(4)),
        Number(Number(c.totalBudget || 0).toFixed(2)),
        c.status,
      ];
    });

  const paidTopupUsd = topups
    .filter((t) => t.status === 'paid')
    .reduce((s, t) => s + Number(t.amountUsd || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Laporan Performa &amp; Analisis Advertiser
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Analisis belanja iklan, konversi, sebaran geo-targeting, dan cakupan perangkat. Total top-up lunas:{' '}
            <span className="font-mono font-semibold tabular-nums">{formatMoney(paidTopupUsd)}</span> · Mutasi ledger:{' '}
            <span className="font-mono font-semibold tabular-nums">{ledger.length}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as '7d' | '30d' | '90d' | 'all')}
            aria-label="Filter rentang waktu laporan"
            className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 dark:text-slate-100"
          >
            <option value="7d">7 Hari Terakhir</option>
            <option value="30d">30 Hari Terakhir</option>
            <option value="90d">90 Hari Terakhir</option>
            <option value="all">Semua Waktu</option>
          </select>

          <select
            value={selectedCampaignId}
            onChange={(e) => setSelectedCampaignId(e.target.value)}
            aria-label="Pilih kampanye"
            className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 dark:text-slate-100 max-w-[200px]"
          >
            <option value="all">Semua Kampanye ({campaigns.length})</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() =>
              downloadCsvFile(`advertiser-report-${dateRange}.csv`, EXPORT_HEADERS, buildExportRows())
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={() =>
              downloadExcelFile(
                `advertiser-report-${dateRange}.xls`,
                'Advertiser Report',
                EXPORT_HEADERS,
                buildExportRows()
              )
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
                'Laporan Performa Kampanye Advertiser — Shortlinku',
                `Akun: ${profile.fullName} (@${profile.username}) · Filter: ${dateRange.toUpperCase()}`,
                EXPORT_HEADERS,
                buildExportRows()
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 dark:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Total Spend</p>
          <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {formatMoney(metrics.totalSpend)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Impressions</p>
          <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {metrics.totalImpressions.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Valid Clicks</p>
          <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {metrics.totalClicks.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Avg CTR</p>
          <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {metrics.avgCtr.toFixed(2)}%
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Avg CPC</p>
          <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {formatMoney(metrics.avgCpc)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Avg CPM</p>
          <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {formatMoney(metrics.avgCpm)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Conversions</p>
          <p className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {metrics.totalConversions}{' '}
            <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
              ({metrics.convRate.toFixed(1)}%)
            </span>
          </p>
        </div>
      </div>

      {/* Recharts Comparison Chart */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
          Perbandingan Impresi, Klik &amp; Belanja Kampanye
        </h2>
        {chartData.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
            Belum ada kampanye pada filter periode/kampanye saat ini.
          </p>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#33415533" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="left" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar yAxisId="left" dataKey="Impressions" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                <Bar yAxisId="left" dataKey="Clicks" fill="#059669" radius={[4, 4, 0, 0]} />
                <Bar yAxisId="right" dataKey="SpendUsd" name="Spend ($)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Campaign Performance Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Rincian Performa Kampanye ({filteredCampaigns.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                <th className="py-3 px-4">Kampanye</th>
                <th className="py-3 px-4">Objective / Model</th>
                <th className="py-3 px-4 text-right">Impressions</th>
                <th className="py-3 px-4 text-right">Clicks</th>
                <th className="py-3 px-4 text-right">CTR</th>
                <th className="py-3 px-4 text-right">Conversions</th>
                <th className="py-3 px-4 text-right">Spend</th>
                <th className="py-3 px-4 text-right">Budget</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredCampaigns.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-6 px-4 text-center text-slate-500 dark:text-slate-400">
                    Tidak ada data kampanye untuk rentang ini.
                  </td>
                </tr>
              ) : (
                filteredCampaigns.map((c) => {
                  const imps = Number(c.impressions || 0);
                  const clks = Number(c.validClicks || 0);
                  const ctr = imps > 0 ? (clks / imps) * 100 : 0;
                  return (
                    <tr key={c.id}>
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{c.name}</td>
                      <td className="py-3 px-4 font-mono uppercase text-slate-600 dark:text-slate-300">
                        {c.campaignObjective || 'traffic'} · {c.pricingModel}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums dark:text-slate-300">
                        {imps.toLocaleString('id-ID')}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums dark:text-slate-300">
                        {clks.toLocaleString('id-ID')}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums dark:text-slate-300">
                        {ctr.toFixed(2)}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums dark:text-slate-300">
                        {Number(c.conversions || 0)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                        {formatMoney(Number(c.spentBudget || 0))}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {formatMoney(Number(c.totalBudget || 0))}
                      </td>
                      <td className="py-3 px-4 font-mono uppercase text-slate-700 dark:text-slate-300">
                        {c.status}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Geo-Targeting & Device/OS Coverage Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Segmentasi Geo-Targeting
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <th className="py-2.5 px-4">Target Negara / Wilayah</th>
                  <th className="py-2.5 px-4 text-right">Kampanye</th>
                  <th className="py-2.5 px-4 text-right">Impresi</th>
                  <th className="py-2.5 px-4 text-right">Spend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {geoRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-5 px-4 text-center text-slate-500">
                      Belum ada data geo-targeting.
                    </td>
                  </tr>
                ) : (
                  geoRows.slice(0, 12).map((row) => (
                    <tr key={row.country}>
                      <td className="py-2.5 px-4 font-medium text-slate-800 dark:text-slate-200">{row.country}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{row.campaigns}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {row.impressions.toLocaleString('id-ID')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatMoney(row.spendUsd)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Cakupan Target Perangkat / OS / Browser
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <th className="py-2.5 px-4">Segmen Perangkat</th>
                  <th className="py-2.5 px-4 text-right">Kampanye</th>
                  <th className="py-2.5 px-4 text-right">Klik Valid</th>
                  <th className="py-2.5 px-4 text-right">Spend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {deviceCoverageRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-5 px-4 text-center text-slate-500">
                      Belum ada data segmentasi perangkat.
                    </td>
                  </tr>
                ) : (
                  deviceCoverageRows.slice(0, 12).map((row) => (
                    <tr key={row.segment}>
                      <td className="py-2.5 px-4 font-medium text-slate-800 dark:text-slate-200">{row.segment}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{row.campaigns}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {row.clicks.toLocaleString('id-ID')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatMoney(row.spendUsd)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
