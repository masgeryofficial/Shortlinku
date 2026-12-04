import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  Radio,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { downloadSdkErrorLogsJson } from '../../lib/debug_ad_sdk';
import { useRealtimeSocket } from '../../lib/useRealtimeSocket';

interface AdTrafficHealthTabProps {
  adminToken?: string;
  firebaseIdToken?: string;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

interface HealthSummary {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  successImpressions: number;
  successClicks: number;
  fillRatePct: number;
  pingsCount: number;
}

interface HealthPayload {
  summary: HealthSummary;
  errorBreakdown: Array<{ code: string; count: number }>;
  recentRequests: Array<{
    id: string;
    status: 'success' | 'failed';
    eventType: string;
    unitId: string;
    campaignId?: string;
    websiteDomain?: string;
    origin?: string;
    reason?: string;
    message?: string;
    country?: string;
    device?: string;
    createdAt: string;
  }>;
  recentErrors: Array<{
    id: string;
    unitId: string;
    websiteDomain?: string;
    origin?: string;
    code: string;
    message: string;
    createdAt: string;
  }>;
  recentPings: Array<{
    id: string;
    unitId: string;
    origin: string;
    sdkVersion: string;
    status: string;
    createdAt: string;
  }>;
}

interface AdServerOverviewPayload {
  ok: boolean;
  adServerStatus: string;
  neonPostgresStatus: string;
  adSourceConfig?: {
    adsenseGlobalEnabled: boolean;
    adSourcePriority: string;
    googleReady: boolean;
  };
  overview: {
    pgConnected: boolean;
    totalAdvertisers: number;
    totalPublishers: number;
    activeCampaigns: number;
    approvedWebsites: number;
    activeSlots: number;
    totalValidImpressions: number;
    totalValidClicks: number;
    totalInvalidEvents: number;
    recentLogs: Array<{
      id: string;
      sourceType: string;
      unitId?: string;
      websiteDomain?: string;
      campaignId?: string;
      decision: string;
      reason?: string;
      createdAt: string;
    }>;
  };
}

interface SlotDiagnosticResult {
  ok: boolean;
  summary?: { passed: number; warnings: number; failed: number; total: number };
  steps: Array<{
    stepNumber?: number;
    key: string;
    label: string;
    status: 'pass' | 'warn' | 'fail';
    detail: string;
  }>;
  matchedCampaign: { id: string; title: string; adType: string; pricingModel: string } | null;
  testServeEndpoint?: string | null;
  adSourceConfig?: { adsenseGlobalEnabled: boolean; adSourcePriority: string; googleReady: boolean };
  checkedAt?: string;
}

export function AdTrafficHealthTab({ adminToken, firebaseIdToken, onNotify }: AdTrafficHealthTabProps) {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [serverOverview, setServerOverview] = useState<AdServerOverviewPayload | null>(null);
  const [diagUnitId, setDiagUnitId] = useState('');
  const [diagDomain, setDiagDomain] = useState('');
  const [diagSlug, setDiagSlug] = useState('');
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagResult, setDiagResult] = useState<SlotDiagnosticResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const loadHealth = useCallback(async () => {
    const headers: Record<string, string> = {};
    if (adminToken) headers['x-admin-token'] = adminToken;
    if (firebaseIdToken) headers.Authorization = `Bearer ${firebaseIdToken}`;
    if (!headers['x-admin-token'] && !headers.Authorization) {
      setLoading(false);
      return;
    }
    try {
      const [healthResp, overviewResp] = await Promise.all([
        fetch('/api/admin/ad-traffic-health', { headers }),
        fetch('/api/admin/ad-server-overview', { headers }),
      ]);
      if (healthResp.ok) {
        const data = (await healthResp.json()) as HealthPayload;
        setHealth(data);
      }
      if (overviewResp.ok) {
        const ov = (await overviewResp.json()) as AdServerOverviewPayload;
        setServerOverview(ov);
      }
    } catch {
      // ignore transient errors
    } finally {
      setLoading(false);
    }
  }, [adminToken, firebaseIdToken]);

  const handleRunSlotDiagnostic = async (e: React.FormEvent) => {
    e.preventDefault();
    const headers: Record<string, string> = {};
    if (adminToken) headers['x-admin-token'] = adminToken;
    if (firebaseIdToken) headers.Authorization = `Bearer ${firebaseIdToken}`;
    if (!headers['x-admin-token'] && !headers.Authorization) {
      onNotify('error', 'Sesi admin belum aktif.');
      return;
    }
    setDiagLoading(true);
    try {
      const params = new URLSearchParams();
      if (diagUnitId.trim()) params.set('unitId', diagUnitId.trim());
      if (diagDomain.trim()) params.set('domain', diagDomain.trim());
      if (diagSlug.trim()) params.set('slugOrCode', diagSlug.trim());
      const resp = await fetch(`/api/admin/ad-slot-diagnostic?${params.toString()}`, { headers });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !Array.isArray(data?.steps)) {
        onNotify('error', data?.error || 'Gagal menjalankan diagnostik slot iklan.');
        return;
      }
      setDiagResult(data as SlotDiagnosticResult);
    } catch {
      onNotify('error', 'Gagal menghubungi endpoint diagnostik.');
    } finally {
      setDiagLoading(false);
    }
  };

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const { connected: wsConnected } = useRealtimeSocket('admin', (evt) => {
    if (
      evt.type === 'ad:request_health' ||
      evt.type === 'ad:impression' ||
      evt.type === 'ad:click' ||
      evt.type === 'sdk:diagnostic'
    ) {
      void loadHealth();
    }
  });

  const summary = health?.summary || {
    totalRequests: 0,
    successfulRequests: 0,
    failedRequests: 0,
    successImpressions: 0,
    successClicks: 0,
    fillRatePct: 100,
    pingsCount: 0,
  };

  const chartData = [
    {
      name: 'Ad Requests',
      Sukses: summary.successfulRequests,
      Gagal: summary.failedRequests,
    },
    {
      name: 'Impressions',
      Sukses: summary.successImpressions,
      Gagal: 0,
    },
    {
      name: 'Clicks',
      Sukses: summary.successClicks,
      Gagal: 0,
    },
    {
      name: 'SDK Pings',
      Sukses: summary.pingsCount,
      Gagal: 0,
    },
  ];

  const handleExportLogs = async () => {
    setExporting(true);
    try {
      const headers: Record<string, string> = {};
      if (adminToken) headers['x-admin-token'] = adminToken;
      if (firebaseIdToken) headers.Authorization = `Bearer ${firebaseIdToken}`;
      const count = await downloadSdkErrorLogsJson(headers);
      onNotify('success', `Berhasil mengekspor ${count} log error Ad SDK terbaru (.json).`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengunduh log error SDK.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Activity className="w-6 h-6 text-blue-600 dark:text-blue-400" />
            <span>Ad Traffic Health Monitor</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Pemantauan real-time status request Ad SDK lintas domain (sukses vs gagal), diagnostik CORS, fill rate, dan deteksi error situs pihak ketiga.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold ${
              wsConnected
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400'
                : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${wsConnected ? 'animate-pulse' : ''}`} />
            <span>{wsConnected ? 'Live Stream' : 'Manual Sync'}</span>
          </span>
          <button
            type="button"
            onClick={() => void loadHealth()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportLogs()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-gradient-to-r from-blue-600 to-violet-600 text-white rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting ? 'Mengunduh...' : 'Export 50 Error Logs (.json)'}</span>
          </button>
        </div>
      </div>

      {/* Top 4 Colored Health KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-gradient-to-br from-blue-600 to-blue-700 text-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-blue-100">Successful Loads</span>
            <CheckCircle2 className="w-4 h-4 text-blue-100" />
          </div>
          <p className="text-2xl font-extrabold font-mono tabular-nums mt-2">
            {summary.successfulRequests.toLocaleString('id-ID')}
          </p>
          <p className="text-[11px] text-blue-100/90 mt-1">
            {summary.successImpressions} impresi · {summary.successClicks} klik
          </p>
        </div>

        <div className="rounded-2xl bg-gradient-to-br from-rose-600 to-red-600 text-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-rose-100">Failed Ad Requests</span>
            <XCircle className="w-4 h-4 text-rose-100" />
          </div>
          <p className="text-2xl font-extrabold font-mono tabular-nums mt-2">
            {summary.failedRequests.toLocaleString('id-ID')}
          </p>
          <p className="text-[11px] text-rose-100/90 mt-1">
            CORS, domain mismatch, atau unfilled
          </p>
        </div>

        <div className="rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-600 text-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-emerald-100">Live Fill Rate</span>
            <Activity className="w-4 h-4 text-emerald-100" />
          </div>
          <p className="text-2xl font-extrabold font-mono tabular-nums mt-2">
            {summary.fillRatePct}%
          </p>
          <p className="text-[11px] text-emerald-100/90 mt-1">
            Dari {summary.totalRequests} total event SDK
          </p>
        </div>

        <div className="rounded-2xl bg-gradient-to-br from-violet-600 to-purple-700 text-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-violet-100">Diagnostic Pings</span>
            <Radio className="w-4 h-4 text-violet-100" />
          </div>
          <p className="text-2xl font-extrabold font-mono tabular-nums mt-2">
            {summary.pingsCount.toLocaleString('id-ID')}
          </p>
          <p className="text-[11px] text-violet-100/90 mt-1">
            Heartbeat debug_ad_sdk aktif
          </p>
        </div>
      </div>

      {/* Ad Server & Neon PostgreSQL Overview + Slot Diagnostic Tool */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Server className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Status Ad Server &amp; Neon PostgreSQL</span>
            </h2>
            <span
              className={`text-[11px] font-bold uppercase ${
                serverOverview?.overview?.pgConnected
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {serverOverview?.overview?.pgConnected ? 'PG Connected' : 'Standby'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <p className="text-slate-500 dark:text-slate-400">Kampanye Aktif</p>
              <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                {(serverOverview?.overview?.activeCampaigns ?? 0).toLocaleString('id-ID')}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <p className="text-slate-500 dark:text-slate-400">Website Disetujui</p>
              <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                {(serverOverview?.overview?.approvedWebsites ?? 0).toLocaleString('id-ID')}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <p className="text-slate-500 dark:text-slate-400">Slot Unit Approved</p>
              <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                {(serverOverview?.overview?.activeSlots ?? 0).toLocaleString('id-ID')}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <p className="text-slate-500 dark:text-slate-400">Advertiser / Publisher</p>
              <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                {serverOverview?.overview?.totalAdvertisers ?? 0} / {serverOverview?.overview?.totalPublishers ?? 0}
              </p>
            </div>
          </div>

          {serverOverview?.adSourceConfig && (
            <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs space-y-1">
              <p className="font-semibold text-blue-900 dark:text-blue-200">
                Prioritas Sumber Iklan: {serverOverview.adSourceConfig.adSourcePriority}
              </p>
              <p className="text-blue-800 dark:text-blue-300">
                Google AdSense: {serverOverview.adSourceConfig.googleReady ? 'Verified & Ready' : 'Disabled / Unverified'}
              </p>
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Search className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Slot Diagnostic Inspector</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Uji kesiapan penayangan slot Ad Unit Publisher, domain origin, atau Direct Link Gate secara real-time.
            </p>
          </div>

          <form onSubmit={handleRunSlotDiagnostic} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Ad Unit ID</label>
              <input
                type="text"
                value={diagUnitId}
                onChange={(e) => setDiagUnitId(e.target.value)}
                placeholder="unit_..."
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Domain Origin</label>
              <input
                type="text"
                value={diagDomain}
                onChange={(e) => setDiagDomain(e.target.value)}
                placeholder="blog.blogspot.com"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Gate Slug / Kode</label>
              <input
                type="text"
                value={diagSlug}
                onChange={(e) => setDiagSlug(e.target.value)}
                placeholder="opsional"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={diagLoading}
              className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
            >
              {diagLoading ? 'Menguji...' : 'Periksa Slot'}
            </button>
          </form>

          {diagResult && (
            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              {diagResult.summary && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                  <span className="font-bold text-slate-700 dark:text-slate-200">
                    Pipeline Diagnostik {diagResult.summary.total} Langkah
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                      PASS: {diagResult.summary.passed}
                    </span>
                    <span className="text-amber-600 dark:text-amber-400 font-bold">
                      WARN: {diagResult.summary.warnings}
                    </span>
                    <span className="text-red-600 dark:text-red-400 font-bold">
                      FAIL: {diagResult.summary.failed}
                    </span>
                  </div>
                </div>
              )}
              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {diagResult.steps.map((st, idx) => (
                  <div
                    key={st.key}
                    className={`p-2.5 rounded-xl border text-xs flex items-start justify-between gap-3 ${
                      st.status === 'pass'
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                        : st.status === 'warn'
                        ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                        : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="font-mono font-bold text-[11px] opacity-80 shrink-0 mt-0.5">
                        {String(st.stepNumber ?? idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <p className="font-bold">{st.label}</p>
                        <p className="opacity-90 mt-0.5 break-words">{st.detail}</p>
                      </div>
                    </div>
                    <span className="font-mono font-bold uppercase text-[10px] shrink-0">
                      {st.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Chart & Error Reason Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Perbandingan Ad Loads Sukses vs Gagal
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Real-Time Telemetry</span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" opacity={0.4} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '12px',
                    borderColor: '#E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="Sukses" fill="#2563EB" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Gagal" fill="#EF4444" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Distribusi Penyebab Kegagalan
            </h2>
            <AlertTriangle className="w-4 h-4 text-amber-500" />
          </div>
          {!health || health.errorBreakdown.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              Belum ada error SDK yang tercatat. Semua penayangan berjalan normal.
            </div>
          ) : (
            <div className="space-y-2.5">
              {health.errorBreakdown.map((item) => (
                <div
                  key={item.code}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs"
                >
                  <span className="font-mono font-semibold text-red-600 dark:text-red-400">
                    {item.code}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                    {item.count} kejadian
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent SDK Errors & Diagnostic Logs Table */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-red-500" />
              <span>Log Error Ad SDK Terbaru ({health?.recentErrors.length || 0})</span>
            </h2>
          </div>
          {!health || health.recentErrors.length === 0 ? (
            <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
              Belum ada error integrasi eksternal terbaru.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
              {health.recentErrors.map((err) => (
                <div key={err.id} className="px-5 py-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-red-600 dark:text-red-400">
                      {err.code}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {new Date(err.createdAt).toLocaleTimeString('id-ID')}
                    </span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-200">{err.message}</p>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    Unit: {err.unitId} · Origin: {err.origin || err.websiteDomain || '-'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Aliran Request &amp; Diagnostik Terbaru ({health?.recentRequests.length || 0})
            </h2>
          </div>
          {!health || health.recentRequests.length === 0 ? (
            <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
              Belum ada request iklan yang terekam.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
              {health.recentRequests.map((req) => (
                <div key={req.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">
                      {req.eventType.toUpperCase()} · Unit {req.unitId}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      Origin: {req.origin || req.websiteDomain || 'direct'} {req.reason ? `· ${req.reason}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className={`font-bold text-[11px] uppercase ${
                        req.status === 'success'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {req.status}
                    </span>
                    <p className="text-[10px] font-mono text-slate-400">
                      {new Date(req.createdAt).toLocaleTimeString('id-ID')}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
