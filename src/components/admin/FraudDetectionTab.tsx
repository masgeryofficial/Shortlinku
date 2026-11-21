import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldAlert,
  Ban,
  Trash2,
  RefreshCw,
  AlertTriangle,
  ShieldCheck,
  Activity,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { auth } from '../../lib/firebase';
import { AdCampaign, AdReport } from '../../types';
import { AdReportsManagementPanel } from './AdReportsManagementPanel';

interface FraudDetectionTabProps {
  adminToken?: string;
  firebaseIdToken?: string;
  campaigns?: AdCampaign[];
  onRefreshParent: () => Promise<void> | void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

interface SecurityAuditItem {
  linkId: string;
  slug: string;
  title: string;
  totalClicks: number;
  invalidClicks: number;
  botClicks: number;
  invalidRatePct: number;
  topIpHash: string;
  severity: 'high' | 'medium';
  lastAt: string;
}

interface SuspiciousIpItem {
  ipHash: string;
  invalidCount: number;
  botCount: number;
  country: string;
  reasons: string[];
  lastAt: string;
}

interface BlacklistEntry {
  id: string;
  ipOrHash: string;
  ip?: string;
  ipHash: string;
  reason: string;
  addedBy: string;
  active: boolean;
  createdAt: string;
}

interface AdReportItem {
  id: string;
  campaignId: string;
  campaignTitle: string;
  adType: string;
  reason: string;
  details: string;
  sourcePath: string;
  reporterCountry: string;
  status: string;
  resolvedBy?: string;
  createdAt: string;
}

export function FraudDetectionTab({
  adminToken,
  firebaseIdToken,
  campaigns = [],
  onRefreshParent,
  onNotify,
}: FraudDetectionTabProps) {
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState({
    totalClicks: 0,
    invalidClicks: 0,
    botClicks: 0,
    duplicateClicks: 0,
    blacklistedHits: 0,
    activeBlacklistCount: 0,
  });
  const [securityAuditLogs, setSecurityAuditLogs] = useState<SecurityAuditItem[]>([]);
  const [suspiciousIps, setSuspiciousIps] = useState<SuspiciousIpItem[]>([]);
  const [blacklist, setBlacklist] = useState<BlacklistEntry[]>([]);
  const [recentAlerts, setRecentAlerts] = useState<any[]>([]);
  const [adReports, setAdReports] = useState<AdReport[]>([]);

  const [ipInput, setIpInput] = useState('');
  const [reasonInput, setReasonInput] = useState('');
  const [addingBlacklist, setAddingBlacklist] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const buildHeaders = useCallback(async (withJson = false): Promise<Record<string, string>> => {
    const h: Record<string, string> = {};
    if (withJson) h['Content-Type'] = 'application/json';
    if (adminToken) h['x-admin-token'] = adminToken;
    const freshToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
    const bearer = freshToken || firebaseIdToken;
    if (bearer) h['Authorization'] = `Bearer ${bearer}`;
    return h;
  }, [adminToken, firebaseIdToken]);

  const loadInsights = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await buildHeaders();
      const [insightsResp, reportsResp] = await Promise.all([
        fetch('/api/admin/fraud-insights', { headers }),
        fetch('/api/admin/ad-reports', { headers }),
      ]);
      const insightsData = await insightsResp.json().catch(() => null);
      const reportsData = await reportsResp.json().catch(() => null);
      if (insightsResp.ok && insightsData) {
        if (insightsData.summary) setSummary(insightsData.summary);
        setSecurityAuditLogs(Array.isArray(insightsData.securityAuditLogs) ? insightsData.securityAuditLogs : []);
        setSuspiciousIps(Array.isArray(insightsData.suspiciousIps) ? insightsData.suspiciousIps : []);
        setBlacklist(Array.isArray(insightsData.blacklist) ? insightsData.blacklist : []);
        setRecentAlerts(Array.isArray(insightsData.recentAlerts) ? insightsData.recentAlerts : []);
      }
      if (reportsResp.ok && reportsData) {
        setAdReports(Array.isArray(reportsData.items) ? reportsData.items : []);
      }
    } catch {
      onNotify('error', 'Gagal memuat statistik Fraud Detection & Security Audit.');
    } finally {
      setLoading(false);
    }
  }, [buildHeaders, onNotify]);

  useEffect(() => {
    void loadInsights();
  }, [loadInsights]);

  const handleAddBlacklist = async (targetIp: string, reason: string) => {
    const clean = targetIp.trim();
    if (clean.length < 4) {
      onNotify('error', 'Masukkan alamat IP atau IP Hash yang valid (min. 4 karakter).');
      return;
    }
    setAddingBlacklist(true);
    try {
      const headers = await buildHeaders(true);
      const resp = await fetch('/api/admin/fraud-blacklist', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ipOrHash: clean,
          reason: reason.trim() || 'Manual blacklist oleh Admin Fraud Detection',
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(data?.error || 'Gagal memblokir IP.');
      setIpInput('');
      setReasonInput('');
      await loadInsights();
      onNotify('success', `IP/Hash "${clean}" berhasil dimasukkan ke blacklist.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menambahkan ke blacklist.');
    } finally {
      setAddingBlacklist(false);
    }
  };

  const handleRemoveBlacklist = async (id: string) => {
    setBusyId(id);
    try {
      const headers = await buildHeaders();
      const resp = await fetch(`/api/admin/fraud-blacklist/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      if (!resp.ok) throw new Error('Gagal menghapus IP dari blacklist.');
      await loadInsights();
      onNotify('info', 'Entri IP dihapus dari blacklist.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus blacklist.');
    } finally {
      setBusyId(null);
    }
  };

  const reasonChartData = [
    { name: 'Bot / Crawler', total: summary.botClicks },
    { name: 'Duplicate IP', total: summary.duplicateClicks },
    { name: 'Blacklisted IP', total: summary.blacklistedHits },
    { name: 'Other Invalid', total: Math.max(0, summary.invalidClicks - summary.botClicks - summary.duplicateClicks - summary.blacklistedHits) },
  ];

  const openReportsCount = adReports.filter((r) => r.status === 'open').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400" />
            <span>Fraud Detection, IP Blacklist &amp; Security Audit</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Statistik pola klik mencurigakan, audit anomali tautan pendek, moderasi laporan iklan pengunjung, dan pemblokiran IP manual.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadInsights()}
          className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Muat Ulang</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Total Klik Dianalisis</p>
          <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
            {summary.totalClicks.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/60 rounded-xl p-3.5">
          <p className="text-[11px] text-red-600 dark:text-red-400">Klik Invalid / Anomali</p>
          <p className="text-lg font-bold font-mono tabular-nums text-red-700 dark:text-red-300 mt-0.5">
            {summary.invalidClicks.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900/60 rounded-xl p-3.5">
          <p className="text-[11px] text-amber-700 dark:text-amber-400">Traffic Bot</p>
          <p className="text-lg font-bold font-mono tabular-nums text-amber-800 dark:text-amber-300 mt-0.5">
            {summary.botClicks.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Duplicate IP Cooldown</p>
          <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
            {summary.duplicateClicks.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">IP Blacklist Aktif</p>
          <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
            {summary.activeBlacklistCount}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-900/60 rounded-xl p-3.5">
          <p className="text-[11px] text-blue-700 dark:text-blue-400">Laporan Iklan Open</p>
          <p className="text-lg font-bold font-mono tabular-nums text-blue-800 dark:text-blue-300 mt-0.5">
            {openReportsCount}
          </p>
        </div>
      </div>

      {/* Distribution Chart + Real-time Fraud Alert Stream */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Activity className="w-4 h-4 text-blue-600" />
            <span>Distribusi Kategori Traffic Mencurigakan</span>
          </h3>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={reasonChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#33415533" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="total" name="Jumlah Hit" fill="#dc2626" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <span>Stream Peringatan Fraud Real-Time ({recentAlerts.length})</span>
          </h3>
          {recentAlerts.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
              Belum ada anomali fraud yang tercatat saat ini.
            </p>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {recentAlerts.slice(0, 15).map((al, i) => (
                <div
                  key={al.id || i}
                  className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-red-700 dark:text-red-400 uppercase font-mono text-[10px]">
                      {al.severity || 'high'} · {al.type || al.reason}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      {al.createdAt ? new Date(al.createdAt).toLocaleTimeString('id-ID') : ''}
                    </span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-200 mt-0.5 line-clamp-2">
                    {al.reason || al.campaignTitle || 'Aktivitas mencurigakan terdeteksi'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Security Audit Log per Shortlink */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Security Audit Log — Shortlink &amp; Direct Link dengan Aktivitas Mencurigakan ({securityAuditLogs.length})
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Mendeteksi lonjakan klik cepat (velocity) atau pola bot pada tautan tertentu untuk melindungi anggaran Advertiser.
          </p>
        </div>
        {securityAuditLogs.length === 0 ? (
          <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
            Tidak ada shortlink dengan anomali klik atau bot traffic pada log saat ini.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <th className="py-2.5 px-4">Tautan / Slug</th>
                  <th className="py-2.5 px-4 text-right">Total Klik</th>
                  <th className="py-2.5 px-4 text-right">Invalid / Bot</th>
                  <th className="py-2.5 px-4 text-right">Invalid Rate</th>
                  <th className="py-2.5 px-4">Top IP Hash</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {securityAuditLogs.map((row) => (
                  <tr key={row.linkId}>
                    <td className="py-2.5 px-4">
                      <p className="font-mono font-bold text-blue-700 dark:text-blue-400">/{row.slug}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-[240px] truncate">{row.title}</p>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{row.totalClicks}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-red-700 dark:text-red-400 font-semibold">
                      {row.invalidClicks} ({row.botClicks} bot)
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      <span
                        className={`px-2 py-0.5 rounded font-bold ${
                          row.severity === 'high'
                            ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                            : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {row.invalidRatePct}%
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {row.topIpHash ? `${row.topIpHash.slice(0, 14)}…` : '-'}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {row.topIpHash && (
                        <button
                          type="button"
                          disabled={addingBlacklist}
                          onClick={() =>
                            void handleAddBlacklist(
                              row.topIpHash,
                              `Anomali pada tautan /${row.slug} (${row.invalidRatePct}% invalid)`
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-700 hover:bg-red-800 text-white rounded text-[11px] font-semibold cursor-pointer"
                        >
                          <Ban className="w-3 h-3" />
                          <span>Blacklist Hash</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Manual IP Blacklist Management */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Ban className="w-4 h-4 text-red-600" />
            <span>Tambah Manual IP / IP Hash Blacklist</span>
          </h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAddBlacklist(ipInput, reasonInput);
            }}
            className="space-y-3"
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Alamat IP (IPv4/IPv6) atau IP Hash *
              </label>
              <input
                type="text"
                required
                value={ipInput}
                onChange={(e) => setIpInput(e.target.value)}
                placeholder="Contoh: 203.0.113.45 atau SHA256 ipHash"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Alasan Pemblokiran
              </label>
              <input
                type="text"
                value={reasonInput}
                onChange={(e) => setReasonInput(e.target.value)}
                placeholder="Contoh: Automated bot farm / click spamming"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={addingBlacklist}
              className="w-full py-2 px-4 bg-red-700 hover:bg-red-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
            >
              {addingBlacklist ? 'Memblokir...' : 'Blokir IP Sekarang'}
            </button>
          </form>

          {suspiciousIps.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                IP Hash Paling Mencurigakan
              </p>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {suspiciousIps.slice(0, 8).map((sp) => (
                  <div
                    key={sp.ipHash}
                    className="flex items-center justify-between gap-2 text-[11px] bg-slate-50 dark:bg-slate-800/60 px-2.5 py-2 rounded-lg"
                  >
                    <div className="min-w-0">
                      <p className="font-mono font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {sp.ipHash.slice(0, 18)}… ({sp.country})
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 truncate">
                        {sp.invalidCount} invalid · {sp.botCount} bot · {sp.reasons.join(', ') || 'velocity'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleAddBlacklist(
                          sp.ipHash,
                          `Suspicious IP (${sp.invalidCount} invalid hits)`
                        )
                      }
                      className="px-2 py-1 bg-slate-900 dark:bg-red-700 text-white rounded text-[10px] font-semibold cursor-pointer shrink-0"
                    >
                      Blokir
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Daftar Blacklist IP Aktif ({blacklist.length})</span>
            </h3>
          </div>
          {blacklist.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
              Belum ada IP atau IP hash yang diblokir secara manual.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <th className="py-2.5 px-4">IP / Hash</th>
                    <th className="py-2.5 px-4">Alasan</th>
                    <th className="py-2.5 px-4">Admin</th>
                    <th className="py-2.5 px-4 text-right">Hapus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {blacklist.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 dark:text-white">
                        {b.ipOrHash}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{b.reason}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-500 dark:text-slate-400">{b.addedBy}</td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          disabled={busyId === b.id}
                          onClick={() => void handleRemoveBlacklist(b.id)}
                          className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-md cursor-pointer"
                          title="Buka blokir IP ini"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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

      {/* Ad Reports Management Panel */}
      <AdReportsManagementPanel
        campaigns={campaigns}
        initialReports={adReports}
        onCampaignUpdated={() => {
          void loadInsights();
          void onRefreshParent();
        }}
        compact
      />
    </div>
  );
}
