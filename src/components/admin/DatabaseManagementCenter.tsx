import React, { useState, useEffect } from 'react';
import {
  Database,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ArrowRightLeft,
  Server,
  Layers,
  ShieldCheck,
  AlertOctagon,
  Activity,
  History,
  FileCheck,
  Lock,
} from 'lucide-react';

interface DatabaseHealthMetric {
  configured: boolean;
  connected: boolean;
  latencyMs: number;
  error: string | null;
  maskedHost: string;
  database: string | null;
  lastCheckedAt: string | null;
  consecutiveFailures: number;
}

interface FailoverEventItem {
  id: string;
  eventType: string;
  fromDatabase: string;
  toDatabase: string;
  reason: string;
  reconciledRows: number;
  status: string;
  triggeredBy: string;
  createdAt: string;
}

interface DatabaseManagementData {
  primaryStatus: 'HEALTHY' | 'DEGRADED' | 'DISCONNECTED' | 'QUOTA_EXCEEDED';
  secondaryStatus: 'HEALTHY' | 'UNCONFIGURED' | 'DISCONNECTED';
  activeDatabase: 'PRIMARY' | 'SECONDARY';
  replicationStatus: 'HEALTHY' | 'REPLICATING' | 'LAGGING' | 'ERROR' | 'PAUSED';
  replicationLagMs: number;
  lastSuccessfulSync: string | null;
  totalSyncedTables: number;
  totalSyncedRecords: number;
  failedReplicationEvents: number;
  failoverState: 'IDLE' | 'FAILOVER_ACTIVE' | 'RECONCILIATION_REQUIRED' | 'FAILBACK_IN_PROGRESS';
  failoverHistory: FailoverEventItem[];
  lastHealthCheck: string | null;
  healthMetrics: {
    primary: DatabaseHealthMetric;
    secondary: DatabaseHealthMetric;
  };
  config: {
    failoverThreshold: number;
    consecutiveFailures: number;
    failoverEnabled: boolean;
    replicationEnabled: boolean;
  };
}

export function DatabaseManagementCenter() {
  const [data, setData] = useState<DatabaseManagementData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchOverview = async (showRefreshing = false) => {
    if (showRefreshing) setRefreshing(true);
    try {
      const token = localStorage.getItem('shortlinku_admin_token') || '';
      const res = await fetch('/api/admin/database-management/overview', {
        headers: {
          'x-admin-token': token,
          'Cache-Control': 'no-store',
        },
      });
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch (err) {
      console.warn('Failed to fetch database management overview:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchOverview();
    const interval = setInterval(() => fetchOverview(false), 6000);
    return () => clearInterval(interval);
  }, []);

  const handleRunHealthCheck = async () => {
    setActionLoading('health-check');
    setActionMessage(null);
    try {
      const token = localStorage.getItem('shortlinku_admin_token') || '';
      const res = await fetch('/api/admin/database-management/health-check', {
        method: 'POST',
        headers: {
          'x-admin-token': token,
          'Content-Type': 'application/json',
        },
      });
      const result = await res.json();
      if (res.ok) {
        setActionMessage({
          type: 'success',
          text: `Health check probe selesai. Primary: ${result.primary?.connected ? 'CONNECTED' : 'DISCONNECTED'} (${result.primary?.latencyMs}ms), Secondary: ${result.secondary?.connected ? 'CONNECTED' : 'DISCONNECTED'} (${result.secondary?.latencyMs}ms)`,
        });
        await fetchOverview(false);
      } else {
        setActionMessage({ type: 'error', text: result.error || 'Gagal menjalankan health check.' });
      }
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err?.message || 'Network error' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleTriggerFailover = async () => {
    if (!confirm('Apakah Anda yakin ingin memicu simulasi failover ke database sekunder?')) return;
    setActionLoading('failover');
    setActionMessage(null);
    try {
      const token = localStorage.getItem('shortlinku_admin_token') || '';
      const res = await fetch('/api/admin/database-management/failover', {
        method: 'POST',
        headers: {
          'x-admin-token': token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ reason: 'Manual failover trigger from Database Management Center' }),
      });
      const result = await res.json();
      if (res.ok) {
        setActionMessage({ type: 'success', text: 'Perintah failover berhasil dijalankan. Target aktif dialihkan.' });
        await fetchOverview(false);
      } else {
        setActionMessage({ type: 'error', text: result.error || 'Gagal menjalankan failover.' });
      }
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err?.message || 'Network error' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleControlledFailback = async () => {
    if (!confirm('Jalankan rekonsiliasi data dan kembalikan writer aktif ke Primary Database?')) return;
    setActionLoading('failback');
    setActionMessage(null);
    try {
      const token = localStorage.getItem('shortlinku_admin_token') || '';
      const res = await fetch('/api/admin/database-management/failback', {
        method: 'POST',
        headers: {
          'x-admin-token': token,
          'Content-Type': 'application/json',
        },
      });
      const result = await res.json();
      if (res.ok && result.ok) {
        setActionMessage({ type: 'success', text: result.message || 'Controlled Failback berhasil diselesaikan.' });
        await fetchOverview(false);
      } else {
        setActionMessage({ type: 'error', text: result.message || result.error || 'Gagal menjalankan failback.' });
      }
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err?.message || 'Network error' });
    } finally {
      setActionLoading(null);
    }
  };

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[400px]">
        <RefreshCw className="w-8 h-8 text-blue-500 animate-spin" />
        <span className="ml-3 text-sm text-slate-500 dark:text-slate-400 font-medium">
          Memuat Database Management Center...
        </span>
      </div>
    );
  }

  const primaryStatus = data?.primaryStatus || 'DISCONNECTED';
  const secondaryStatus = data?.secondaryStatus || 'UNCONFIGURED';
  const activeDatabase = data?.activeDatabase || 'PRIMARY';
  const replicationStatus = data?.replicationStatus || 'HEALTHY';
  const failoverState = data?.failoverState || 'IDLE';

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <Database className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              Database Management Center
            </h1>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Dual Database Architecture (Neon Primary + Prisma Secondary) dengan Continuous Replication & Failover Otomatis.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => fetchOverview(true)}
            disabled={refreshing}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-750 transition-colors whitespace-nowrap shadow-sm"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh Telemetri
          </button>
          <button
            onClick={handleRunHealthCheck}
            disabled={Boolean(actionLoading)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap shadow-sm"
          >
            <Activity className="w-3.5 h-3.5" />
            Uji Probe Sekarang
          </button>
        </div>
      </div>

      {/* Action Notification Alert */}
      {actionMessage && (
        <div
          className={`p-3 rounded-lg text-xs flex items-center gap-2 border ${
            actionMessage.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
              : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800'
          }`}
        >
          {actionMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertOctagon className="w-4 h-4 shrink-0" />
          )}
          <span>{actionMessage.text}</span>
        </div>
      )}

      {/* Top Telemetry KPI Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Active Writer */}
        <div className="p-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 rounded-xl shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1">
            <span>ACTIVE DATABASE WRITER</span>
            <Server className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-xl font-bold font-mono tracking-tight text-slate-900 dark:text-white">
            {activeDatabase}
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <span
              className={`inline-block w-2 h-2 rounded-full ${
                activeDatabase === 'PRIMARY' ? 'bg-indigo-500' : 'bg-emerald-500'
              }`}
            />
            <span>
              {activeDatabase === 'PRIMARY' ? 'Neon PostgreSQL (Legacy)' : 'Prisma PostgreSQL (Secondary)'}
            </span>
          </div>
        </div>

        {/* Card 2: Failover Status */}
        <div className="p-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 rounded-xl shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1">
            <span>FAILOVER STATE</span>
            <ArrowRightLeft className="w-4 h-4 text-slate-400" />
          </div>
          <div
            className={`text-xl font-bold tracking-tight font-mono ${
              failoverState === 'IDLE'
                ? 'text-emerald-600 dark:text-emerald-400'
                : failoverState === 'RECONCILIATION_REQUIRED'
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {failoverState}
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Ambang batas: <span className="font-mono">{data?.config.failoverThreshold || 3}x timeout berturut-turut</span>
          </div>
        </div>

        {/* Card 3: Continuous Replication Status */}
        <div className="p-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 rounded-xl shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1">
            <span>REPLICATION ENGINE</span>
            <Layers className="w-4 h-4 text-slate-400" />
          </div>
          <div
            className={`text-xl font-bold tracking-tight font-mono ${
              replicationStatus === 'HEALTHY'
                ? 'text-emerald-600 dark:text-emerald-400'
                : replicationStatus === 'REPLICATING'
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {replicationStatus}
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between font-mono tabular-nums">
            <span>Lag: {data?.replicationLagMs || 0}ms</span>
            <span>{data?.totalSyncedTables || 55} Tabel</span>
          </div>
        </div>

        {/* Card 4: Last Health Check */}
        <div className="p-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 rounded-xl shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1">
            <span>LAST HEALTH CHECK</span>
            <Clock className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-sm font-semibold text-slate-800 dark:text-slate-200 font-mono tabular-nums truncate">
            {data?.lastHealthCheck ? new Date(data.lastHealthCheck).toLocaleTimeString() : 'N/A'}
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400 truncate font-mono">
            Sync: {data?.lastSuccessfulSync ? new Date(data.lastSuccessfulSync).toLocaleTimeString() : 'Standby'}
          </div>
        </div>
      </div>

      {/* Dual Database Endpoint Comparison Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Primary DB Card */}
        <div className="p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 rounded-xl shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-700">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 flex items-center justify-center text-indigo-600 dark:text-indigo-400 font-bold text-xs">
                PRI
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Primary Database (Neon PostgreSQL)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                  {data?.healthMetrics.primary.maskedHost || 'ep-***.neon.tech'}
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 text-xs font-semibold rounded-md font-mono ${
                primaryStatus === 'HEALTHY'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  : primaryStatus === 'QUOTA_EXCEEDED'
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
              }`}
            >
              {primaryStatus}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
              <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Koneksi Saat Ini</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {data?.healthMetrics.primary.connected ? 'CONNECTED (SELECT 1 OK)' : 'DISCONNECTED'}
              </span>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
              <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Latensi Respons</span>
              <span className="font-semibold font-mono text-slate-900 dark:text-white">
                {data?.healthMetrics.primary.latencyMs || 0} ms
              </span>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
              <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Database Target</span>
              <span className="font-mono text-slate-900 dark:text-white">
                {data?.healthMetrics.primary.database || 'neondb'}
              </span>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
              <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Kegagalan Beruntun</span>
              <span className="font-mono text-slate-900 dark:text-white">
                {data?.healthMetrics.primary.consecutiveFailures || 0} / {data?.config.failoverThreshold || 3}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <span>Proteksi Neon Lama: 100% Read-Only Safety Freeze Aktif</span>
          </div>
        </div>

        {/* Secondary DB Card */}
        <div className="p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 rounded-xl shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-700">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center text-emerald-600 dark:text-emerald-400 font-bold text-xs">
                SEC
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Secondary Database (Prisma PostgreSQL)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                  {data?.healthMetrics.secondary.maskedHost || 'db.prisma.io / isolated'}
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 text-xs font-semibold rounded-md font-mono ${
                secondaryStatus === 'HEALTHY'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  : secondaryStatus === 'UNCONFIGURED'
                  ? 'bg-slate-100 text-slate-800 dark:bg-slate-900 dark:text-slate-400'
                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
              }`}
            >
              {secondaryStatus}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
              <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Koneksi Cadangan</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {data?.healthMetrics.secondary.connected ? 'CONNECTED (STANDBY READY)' : 'UNCONFIGURED / STANDBY'}
              </span>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
              <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Latensi Respons</span>
              <span className="font-semibold font-mono text-slate-900 dark:text-white">
                {data?.healthMetrics.secondary.latencyMs || 0} ms
              </span>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
              <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Status Replikasi</span>
              <span className="font-mono text-slate-900 dark:text-white">
                {data?.replicationStatus || 'HEALTHY'}
              </span>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
              <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Total Record Tersinkron</span>
              <span className="font-mono text-slate-900 dark:text-white">
                {data?.totalSyncedRecords || 0} Events
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1 text-xs text-slate-500 dark:text-slate-400">
            <Lock className="w-4 h-4 text-indigo-500" />
            <span>Lapisan Prisma ORM & Checkpoint Engine Aktif</span>
          </div>
        </div>
      </div>

      {/* Manual Control Actions Panel */}
      <div className="p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 rounded-xl shadow-sm space-y-4">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <ArrowRightLeft className="w-4 h-4 text-slate-500" />
          Kontrol Transisi Failover & Rekonsiliasi
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Gunakan tombol di bawah untuk menguji transisi failover atau mengembalikan akses penulisan ke Primary Database secara terkontrol.
        </p>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            onClick={handleTriggerFailover}
            disabled={Boolean(actionLoading)}
            className="px-4 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 rounded-lg hover:bg-rose-100 transition-colors whitespace-nowrap"
          >
            {actionLoading === 'failover' ? 'Memproses...' : 'Simulasikan Failover ke Secondary'}
          </button>

          <button
            onClick={handleControlledFailback}
            disabled={Boolean(actionLoading) || activeDatabase === 'PRIMARY'}
            className="px-4 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap disabled:opacity-50"
          >
            {actionLoading === 'failback' ? 'Merekonsiliasi...' : 'Jalankan Controlled Failback ke Primary'}
          </button>
        </div>
      </div>

      {/* Failover History Table */}
      <div className="p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 rounded-xl shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <History className="w-4 h-4 text-slate-500" />
            Riwayat Peristiwa Failover & Recovery
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
            {data?.failoverHistory?.length || 0} Peristiwa Tercatat
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 font-mono">
                <th className="py-2.5 px-3">WAKTU (UTC)</th>
                <th className="py-2.5 px-3">TIPE PERISTIWA</th>
                <th className="py-2.5 px-3">TRANSISI</th>
                <th className="py-2.5 px-3">ALASAN / DETAIL</th>
                <th className="py-2.5 px-3">STATUS</th>
                <th className="py-2.5 px-3">PEMICU</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-slate-700 dark:text-slate-300">
              {data?.failoverHistory && data.failoverHistory.length > 0 ? (
                data.failoverHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-750/50">
                    <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {new Date(item.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                      {item.eventType}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {item.fromDatabase} &rarr; {item.toDatabase}
                    </td>
                    <td className="py-2.5 px-3 max-w-xs truncate" title={item.reason}>
                      {item.reason}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 text-[11px] font-semibold rounded ${
                          item.status === 'COMPLETED'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                      {item.triggeredBy}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400 font-sans">
                    Belum ada peristiwa failover yang tercatat. Sistem beroperasi stabil.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
