import React, { useState, useEffect, useCallback } from 'react';
import {
  Database,
  RefreshCw,
  CheckCircle2,
  Clock,
  ArrowRightLeft,
  Server,
  Layers,
  ShieldCheck,
  AlertOctagon,
  Activity,
  History,
  KeyRound,
  Cpu,
  RotateCcw,
  Table2,
} from 'lucide-react';
import { getAdminAuthHeaders } from '../../lib/dbService';

interface DatabaseHealthMetric {
  provider: 'NEON' | 'SUPABASE' | 'PRISMA_POSTGRES';
  label: string;
  projectName: string;
  branchOrTier: string;
  envVarUsed: string;
  configured: boolean;
  connected: boolean;
  status: 'HEALTHY' | 'UNCONFIGURED' | 'DEGRADED' | 'DISCONNECTED' | 'QUOTA_EXCEEDED' | 'BLOCKED';
  latencyMs: number;
  error: string | null;
  maskedHost: string;
  database: string | null;
  pgVersion: string | null;
  tableCount: number | null;
  sslEnabled: boolean;
  pooled: boolean;
  lastCheckedAt: string | null;
  consecutiveFailures: number;
}

interface SecretStatusItem {
  key: string;
  group: 'NEON' | 'SUPABASE' | 'PRISMA_POSTGRES' | 'CONTROL';
  requiredFor: string;
  configured: boolean;
  maskedValue: string;
  notes: string;
}

interface OutboxEventItem {
  id: string;
  tableName: string;
  aggregateId: string;
  eventType: string;
  idempotencyKey: string;
  supabaseStatus: string;
  prismaStatus: string;
  retryCount: number;
  lastError: string | null;
  createdAt: string;
}

interface DeadLetterItem {
  id: string;
  targetDatabase: 'SUPABASE' | 'PRISMA_POSTGRES';
  tableName: string;
  aggregateId: string;
  eventType: string;
  idempotencyKey: string;
  errorMessage: string;
  retryCount: number;
  status: string;
  createdAt: string;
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

interface TableParityRow {
  tableName: string;
  neonRows: number;
  supabaseRows: number;
  prismaRows: number;
  parityStatus: 'MATCHED' | 'DRIFT' | 'TARGET_UNCONFIGURED' | 'SOURCE_UNCONFIGURED';
}

interface DatabaseManagementData {
  primaryStatus: 'HEALTHY' | 'DEGRADED' | 'DISCONNECTED' | 'QUOTA_EXCEEDED';
  secondaryStatus: 'HEALTHY' | 'UNCONFIGURED' | 'DISCONNECTED';
  activeDatabase: string;
  activeProvider: 'NEON' | 'SUPABASE' | 'PRISMA_POSTGRES';
  replicationStatus: 'HEALTHY' | 'REPLICATING' | 'LAGGING' | 'ERROR' | 'PAUSED' | 'STANDBY';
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
    neon: DatabaseHealthMetric;
    supabase: DatabaseHealthMetric;
    prismaPostgres: DatabaseHealthMetric;
  };
  prismaOrm: {
    version: string;
    modelCount: number;
    connected: boolean;
    adapter: string;
    error: string | null;
  };
  outboxTelemetry: {
    syncWritesEnabled: boolean;
    pendingCount: number;
    appliedCount: number;
    failedCount: number;
    deadLetterCount: number;
    recentEvents: OutboxEventItem[];
    openDeadLetters: DeadLetterItem[];
  };
  secretsChecklist: SecretStatusItem[];
  neonPreviewOptimization: {
    runtimeEnvironment: string;
    activeEnvVar: string;
    usesPoolerEndpoint: boolean;
    isolatedFromProduction: boolean;
    poolMaxConnections: number;
    poolIdleTimeoutMs: number;
    allowExitOnIdle: boolean;
    backgroundProbesEnabled: boolean;
    recommendations: string[];
  };
  config: {
    failoverThreshold: number;
    consecutiveFailures: number;
    failoverEnabled: boolean;
    replicationEnabled: boolean;
    syncWritesEnabled: boolean;
    activeHealthProbeEnabled: boolean;
  };
  actorContext?: {
    uid: string;
    username: string;
    role: string;
    isSuperAdmin: boolean;
    permissions: string[];
  };
}

function StatusBadge({ status }: { status: string }) {
  const cls =
    status === 'HEALTHY' || status === 'MATCHED' || status === 'COMPLETED' || status === 'APPLIED'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60'
      : status === 'QUOTA_EXCEEDED' || status === 'RECONCILIATION_REQUIRED' || status === 'STANDBY' || status === 'PENDING'
      ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60'
      : status === 'UNCONFIGURED' || status === 'TARGET_UNCONFIGURED' || status === 'SOURCE_UNCONFIGURED'
      ? 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700'
      : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60';

  return (
    <span className={`px-2 py-0.5 text-[11px] font-semibold font-mono border rounded ${cls}`}>
      {status}
    </span>
  );
}

interface DirectPooledProbeItem {
  id: string;
  provider: string;
  envVar: string;
  mode: string;
  role: string;
  configured: boolean;
  connected: boolean;
  status: string;
  latencyMs: number;
  maskedHost: string;
  database: string | null;
  pgVersion: string | null;
  tlsVerification?: string;
  tlsCaSource?: string | null;
  keyFormatDetected?: string | null;
  error: string | null;
}

interface PrismaTargetProbeItem {
  target: string;
  configured: boolean;
  connected: boolean;
  adapterMode: string;
  database: string | null;
  pgVersion: string | null;
  latencyMs: number;
  error: string | null;
}

interface PrismaModelCompatItem {
  targetKey: string;
  label: string;
  connected: boolean;
  pgVersion: string | null;
  totalModelsChecked: number;
  presentModelsCount: number;
  missingCoreModels: string[];
  missingReplicationModels: string[];
  columnMismatchesCount: number;
  crudCompatibleOnExistingTables: boolean;
}

interface AdvertiserVideoAssetsDiagnosisItem {
  expectedTableIndex: number;
  expectedSchemaVersion: string;
  neonDevelopmentConnected: boolean;
  neonDevelopmentSchemaVersion: string | null;
  neonDevelopmentTableCount: number;
  presentInNeonDev: boolean;
  presentInPrismaSchema: boolean;
  presentInDbMigrations: boolean;
  reason: string;
}

interface SecretValidationItem {
  key: string;
  provider: string;
  present: boolean;
  validFormat: boolean;
  scheme: string | null;
  maskedHost: string;
  severity: 'OK' | 'WARNING' | 'ERROR';
  issue: string | null;
  fixGuidance: string | null;
}

interface ComprehensiveAuditData {
  auditedAt: string;
  secretValidation?: {
    previewIsolatedFromProduction: boolean;
    summary: { ok: number; warnings: number; errors: number };
    items: SecretValidationItem[];
  };
  directAndPooledProbes?: DirectPooledProbeItem[];
  prismaOrmAudit?: {
    prismaVersion: string;
    modelCount: number;
    coreModelCount?: number;
    replicationModelCount?: number;
    adapter: string;
    targets: PrismaTargetProbeItem[];
    modelCompatibility?: PrismaModelCompatItem[];
  };
  advertiserVideoAssetsDiagnosis?: AdvertiserVideoAssetsDiagnosisItem;
  schemaComparison?: {
    pgVersionCompatibility: {
      neonProd: string | null;
      neonDev?: string | null;
      supabase: string | null;
      prismaPostgres: string | null;
      compatible: boolean;
    };
    columnCompatibilityIssues: Array<{
      tableName: string;
      missingInSupabase: string[];
      missingInPrisma: string[];
      typeMismatches: string[];
    }>;
  };
  previewMigrationReadiness?: {
    readyForPreviewDryRun: boolean;
    readyForPreviewExecute: boolean;
    blockers: string[];
    warnings: string[];
    remediationSteps: Array<{ secretKey: string; issue: string; fixAction: string }>;
  };
}

export function DatabaseManagementCenter() {
  const [data, setData] = useState<DatabaseManagementData | null>(null);
  const [tableParity, setTableParity] = useState<TableParityRow[] | null>(null);
  const [comprehensiveAudit, setComprehensiveAudit] = useState<ComprehensiveAuditData | null>(null);
  const [auditBlockers, setAuditBlockers] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [confirmFailoverTarget, setConfirmFailoverTarget] = useState<'SUPABASE' | 'PRISMA_POSTGRES' | null>(null);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const buildAdminHeaders = useCallback(async () => {
    const authHeaders = await getAdminAuthHeaders();
    return {
      ...authHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Requested-With': 'XMLHttpRequest',
    };
  }, []);

  const canControlDbCenter =
    data?.actorContext?.isSuperAdmin ||
    Boolean(data?.actorContext?.permissions?.includes('db_center:control'));

  const fetchOverview = useCallback(
    async (showRefreshing = false) => {
      if (showRefreshing) setRefreshing(true);
      try {
        const headers = await buildAdminHeaders();
        const res = await fetch('/api/admin/database-management/overview', {
          headers,
          cache: 'no-store',
        });
        const json = await res.json().catch(() => null);
        if (res.ok && json) {
          setData(json);
        } else {
          setActionMessage({
            type: 'error',
            text:
              json?.error ||
              (res.status === 401
                ? 'Sesi Admin tidak ditemukan atau telah berakhir. Silakan login ulang.'
                : res.status === 403
                ? 'Akses Database Management Center ditolak oleh RBAC.'
                : `Gagal memuat overview (${res.status}).`),
          });
        }
      } catch (err: any) {
        setActionMessage({
          type: 'error',
          text: err?.message || 'Gagal terhubung ke endpoint Database Management Center.',
        });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [buildAdminHeaders]
  );

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => fetchOverview(false), 30_000);
    return () => clearInterval(interval);
  }, [autoRefresh, fetchOverview]);

  const handleRunHealthCheck = async () => {
    setActionLoading('health-check');
    setActionMessage(null);
    try {
      const headers = await buildAdminHeaders();
      const res = await fetch('/api/admin/database-management/health-check', {
        method: 'POST',
        headers,
      });
      const result = await res.json().catch(() => ({}));
      if (res.ok) {
        setActionMessage({
          type: 'success',
          text: `Probe selesai — Neon: ${result.neon?.status}, Supabase: ${result.supabase?.status}, Prisma Postgres: ${result.prismaPostgres?.status}`,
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

  const handleRunThreeDbAudit = async () => {
    setActionLoading('audit-3db');
    setActionMessage(null);
    try {
      const headers = await buildAdminHeaders();
      const res = await fetch('/api/admin/database-management/audit-3db', {
        headers,
        cache: 'no-store',
      });
      const result = await res.json().catch(() => ({}));
      if (res.ok) {
        setTableParity(result.tableParity || []);
        setComprehensiveAudit(result);
        const blockers = result.previewMigrationReadiness?.blockers || result.blockers || [];
        setAuditBlockers(blockers);
        setActionMessage({
          type: blockers.length ? 'error' : 'success',
          text: blockers.length
            ? `Audit 3-DB selesai dengan ${blockers.length} temuan/blocker yang perlu diperhatikan.`
            : `Audit 3-DB selesai — seluruh koneksi Direct/Pooled, Prisma ORM, dan ${(result.tableParity || []).length} tabel terverifikasi read-only.`,
        });
      } else {
        setActionMessage({ type: 'error', text: result.error || 'Gagal menjalankan audit 3-DB.' });
      }
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err?.message || 'Network error' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleReconcile = async () => {
    setActionLoading('reconcile');
    setActionMessage(null);
    try {
      const headers = await buildAdminHeaders();
      const res = await fetch('/api/admin/database-management/reconcile', {
        method: 'POST',
        headers,
      });
      const result = await res.json().catch(() => ({}));
      if (res.ok) {
        setActionMessage({
          type: 'success',
          text: `Rekonsiliasi selesai — ${result.syncedTables}/${result.totalTables} tabel sinkron, ${result.driftedTables?.length || 0} tabel drift.`,
        });
        await fetchOverview(false);
      } else {
        setActionMessage({ type: 'error', text: result.error || 'Gagal menjalankan rekonsiliasi.' });
      }
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err?.message || 'Network error' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleFlushOutbox = async () => {
    setActionLoading('flush-outbox');
    setActionMessage(null);
    try {
      const headers = await buildAdminHeaders();
      const res = await fetch('/api/admin/database-management/outbox/flush', {
        method: 'POST',
        headers,
      });
      const result = await res.json().catch(() => ({}));
      if (res.ok) {
        setActionMessage({
          type: 'success',
          text: result.syncWritesEnabled
            ? `Outbox diproses — Supabase: ${result.appliedSupabase}, Prisma: ${result.appliedPrisma}, Pending: ${result.pending}`
            : `SHORTLINKU_SYNC_WRITES_ENABLED=false (${result.pending} event menunggu di antrean aman).`,
        });
        await fetchOverview(false);
      } else {
        setActionMessage({ type: 'error', text: result.error || 'Gagal memproses outbox.' });
      }
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err?.message || 'Network error' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleRetryDlq = async (dlqId: string) => {
    setActionLoading(`dlq-${dlqId}`);
    setActionMessage(null);
    try {
      const headers = await buildAdminHeaders();
      const res = await fetch(`/api/admin/database-management/dlq/${encodeURIComponent(dlqId)}/retry`, {
        method: 'POST',
        headers,
      });
      const result = await res.json().catch(() => ({}));
      setActionMessage({
        type: res.ok && result.ok ? 'success' : 'error',
        text: result.message || result.error || 'Retry DLQ selesai.',
      });
      await fetchOverview(false);
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err?.message || 'Network error' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleTriggerFailover = async (targetProvider: 'SUPABASE' | 'PRISMA_POSTGRES') => {
    setActionLoading('failover');
    setConfirmFailoverTarget(null);
    setActionMessage(null);
    try {
      const headers = await buildAdminHeaders();
      const res = await fetch('/api/admin/database-management/failover', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          targetProvider,
          reason: `Manual failover simulation to ${targetProvider} from Database Management Center`,
        }),
      });
      const result = await res.json().catch(() => ({}));
      if (res.ok) {
        setActionMessage({ type: 'success', text: `Target aktif sementara dialihkan ke ${targetProvider}.` });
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
    setActionLoading('failback');
    setActionMessage(null);
    try {
      const headers = await buildAdminHeaders();
      const res = await fetch('/api/admin/database-management/failback', {
        method: 'POST',
        headers,
      });
      const result = await res.json().catch(() => ({}));
      if (res.ok && result.ok) {
        setActionMessage({ type: 'success', text: result.message || 'Controlled Failback selesai.' });
        await fetchOverview(false);
      } else {
        setActionMessage({
          type: 'error',
          text: result.message || result.error || 'Failback ditolak oleh safety check atau RBAC.',
        });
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
        <RefreshCw className="w-6 h-6 text-indigo-500 animate-spin" />
        <span className="ml-3 text-sm text-slate-500 dark:text-slate-400 font-medium">
          Memuat Database Management Center (3-Database Architecture)...
        </span>
      </div>
    );
  }

  const endpoints = [
    data?.healthMetrics.neon,
    data?.healthMetrics.supabase,
    data?.healthMetrics.prismaPostgres,
  ].filter(Boolean) as DatabaseHealthMetric[];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2.5">
            <Database className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
              Database Management Center
            </h1>
            <span className="px-2 py-0.5 text-[11px] font-mono font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800 rounded">
              3-DB ARCHITECTURE
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Neon Primary (<span className="font-mono">shortlinku_production</span>) + Supabase Replica (
            <span className="font-mono">shortlinku-production</span>) + Vercel Prisma Postgres (
            <span className="font-mono">prisma-postgres-emerald-compass</span>)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setAutoRefresh((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap ${
              autoRefresh
                ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                : 'bg-white text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
            }`}
            title="Matikan auto-refresh di Preview agar Neon compute dapat auto-suspend"
          >
            Auto-Poll 30s: {autoRefresh ? 'ON' : 'OFF'}
          </button>
          <button
            onClick={() => fetchOverview(true)}
            disabled={refreshing}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-750 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={handleRunThreeDbAudit}
            disabled={Boolean(actionLoading)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Table2 className="w-3.5 h-3.5" />
            {actionLoading === 'audit-3db' ? 'Mengaudit...' : 'Audit 3-DB & Tabel'}
          </button>
          <button
            onClick={handleRunHealthCheck}
            disabled={Boolean(actionLoading)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <Activity className="w-3.5 h-3.5" />
            {actionLoading === 'health-check' ? 'Memeriksa...' : 'Uji Probe Sekarang'}
          </button>
        </div>
      </div>

      {/* Action Message */}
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

      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/70 rounded-xl">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>ACTIVE WRITER</span>
            <Server className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-1 text-lg font-bold font-mono text-slate-900 dark:text-white">
            {data?.activeProvider || 'NEON'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono">
            Failover: {data?.config.failoverEnabled ? 'ARMED' : 'SAFE_LOCKED (false)'}
          </div>
        </div>

        <div className="p-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/70 rounded-xl">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>OUTBOX & SYNC</span>
            <Layers className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-1 text-lg font-bold font-mono text-slate-900 dark:text-white">
            {data?.replicationStatus || 'STANDBY'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Pending: {data?.outboxTelemetry.pendingCount || 0} | DLQ: {data?.outboxTelemetry.deadLetterCount || 0}
          </div>
        </div>

        <div className="p-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/70 rounded-xl">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>PRISMA ORM 7</span>
            <ShieldCheck className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-1 text-lg font-bold font-mono text-slate-900 dark:text-white">
            v{data?.prismaOrm.version || '7.10.1'} ({data?.prismaOrm.modelCount || 63} Model)
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono">
            Client: {data?.prismaOrm.connected ? 'CONNECTED' : 'STANDBY / UNCONFIGURED'}
          </div>
        </div>

        <div className="p-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/70 rounded-xl">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>LAST HEALTH PROBE</span>
            <Clock className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-1 text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {data?.lastHealthCheck ? new Date(data.lastHealthCheck).toLocaleTimeString() : 'N/A'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
            Last Sync: {data?.lastSuccessfulSync ? new Date(data.lastSuccessfulSync).toLocaleTimeString() : 'Menunggu migrasi'}
          </div>
        </div>
      </div>

      {/* 3-Database Topology Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {endpoints.map((ep) => (
          <div
            key={ep.provider}
            className="p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/70 rounded-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-700/80">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">{ep.label}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                  {ep.projectName} ({ep.branchOrTier})
                </p>
              </div>
              <StatusBadge status={ep.status} />
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-2.5 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
                <span className="text-slate-500 dark:text-slate-400 block text-[11px]">Env Variable</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white truncate block">
                  {ep.envVarUsed}
                </span>
              </div>
              <div className="p-2.5 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
                <span className="text-slate-500 dark:text-slate-400 block text-[11px]">Latensi / Tabel</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                  {ep.connected ? `${ep.latencyMs}ms • ${ep.tableCount ?? 0} tbl` : 'Disconnected'}
                </span>
              </div>
              <div className="p-2.5 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
                <span className="text-slate-500 dark:text-slate-400 block text-[11px]">Masked Host</span>
                <span className="font-mono text-slate-800 dark:text-slate-200 truncate block" title={ep.maskedHost}>
                  {ep.maskedHost}
                </span>
              </div>
              <div className="p-2.5 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
                <span className="text-slate-500 dark:text-slate-400 block text-[11px]">Mode & SSL</span>
                <span className="font-mono text-slate-800 dark:text-slate-200">
                  {ep.pooled ? 'Pooled' : 'Direct'} • {ep.sslEnabled ? 'SSL' : 'Local'}
                </span>
              </div>
            </div>

            {ep.error && (
              <div className="p-2.5 text-[11px] font-mono bg-rose-50/70 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/50 rounded-lg break-words">
                {ep.error}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Neon Preview Compute Conservation & Transactional Outbox / DLQ */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Neon Preview Optimization */}
        <div className="p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/70 rounded-xl space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Cpu className="w-4 h-4 text-indigo-500" />
              Optimasi Compute Neon Preview (Anti-Quota Exhaustion)
            </h3>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300">
              env: {data?.neonPreviewOptimization.runtimeEnvironment}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums">
            <div className="p-2.5 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
              <span className="text-[10px] text-slate-500 block">Isolasi Prod</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                {data?.neonPreviewOptimization.isolatedFromProduction ? 'TERISOLASI' : 'BAHAYA'}
              </span>
            </div>
            <div className="p-2.5 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
              <span className="text-[10px] text-slate-500 block">Pool Max</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {data?.neonPreviewOptimization.poolMaxConnections ?? 5} conn
              </span>
            </div>
            <div className="p-2.5 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
              <span className="text-[10px] text-slate-500 block">Idle Timeout</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {data?.neonPreviewOptimization.poolIdleTimeoutMs ?? 8000} ms
              </span>
            </div>
            <div className="p-2.5 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
              <span className="text-[10px] text-slate-500 block">Bg Interval</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {data?.neonPreviewOptimization.backgroundProbesEnabled ? 'ACTIVE' : 'PAUSED'}
              </span>
            </div>
          </div>
          <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 list-disc pl-4">
            {(data?.neonPreviewOptimization.recommendations || []).map((rec, i) => (
              <li key={i}>{rec}</li>
            ))}
          </ul>
        </div>

        {/* Transactional Outbox & DLQ Controls */}
        <div className="p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/70 rounded-xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-emerald-500" />
              Transactional Outbox & Dead-Letter Queue
            </h3>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
              Sync Writes: {data?.outboxTelemetry.syncWritesEnabled ? 'ENABLED' : 'LOCKED (false)'}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-2 text-xs font-mono tabular-nums">
            <div className="p-2.5 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
              <span className="text-[10px] text-slate-500 block">Pending</span>
              <span className="font-bold text-slate-900 dark:text-white">{data?.outboxTelemetry.pendingCount ?? 0}</span>
            </div>
            <div className="p-2.5 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
              <span className="text-[10px] text-slate-500 block">Applied</span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400">{data?.outboxTelemetry.appliedCount ?? 0}</span>
            </div>
            <div className="p-2.5 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
              <span className="text-[10px] text-slate-500 block">Failed</span>
              <span className="font-bold text-amber-600 dark:text-amber-400">{data?.outboxTelemetry.failedCount ?? 0}</span>
            </div>
            <div className="p-2.5 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
              <span className="text-[10px] text-slate-500 block">Open DLQ</span>
              <span className="font-bold text-rose-600 dark:text-rose-400">{data?.outboxTelemetry.deadLetterCount ?? 0}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              onClick={handleFlushOutbox}
              disabled={Boolean(actionLoading) || (Boolean(data?.actorContext) && !canControlDbCenter)}
              title={!canControlDbCenter ? 'Memerlukan izin RBAC db_center:control (Super Admin)' : undefined}
              className="px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 transition-colors disabled:opacity-50"
            >
              {actionLoading === 'flush-outbox' ? 'Memproses...' : 'Flush Outbox'}
            </button>
            <button
              onClick={handleReconcile}
              disabled={Boolean(actionLoading) || (Boolean(data?.actorContext) && !canControlDbCenter)}
              title={!canControlDbCenter ? 'Memerlukan izin RBAC db_center:control (Super Admin)' : undefined}
              className="px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 transition-colors disabled:opacity-50"
            >
              {actionLoading === 'reconcile' ? 'Merekonsiliasi...' : 'Jalankan Rekonsiliasi 3-DB'}
            </button>
          </div>

          {(data?.outboxTelemetry.openDeadLetters || []).length > 0 && (
            <div className="pt-2 space-y-1.5 max-h-36 overflow-y-auto">
              {data?.outboxTelemetry.openDeadLetters.map((dlq) => (
                <div
                  key={dlq.id}
                  className="flex items-center justify-between gap-2 p-2 text-[11px] font-mono bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 rounded"
                >
                  <span className="truncate text-rose-800 dark:text-rose-200">
                    [{dlq.targetDatabase}] {dlq.tableName}:{dlq.aggregateId} — {dlq.errorMessage}
                  </span>
                  <button
                    onClick={() => handleRetryDlq(dlq.id)}
                    disabled={Boolean(actionLoading)}
                    className="flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-white dark:bg-slate-800 border border-rose-300 dark:border-rose-700 rounded hover:bg-rose-100 shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Retry
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Secrets Readiness Checklist */}
      <div className="p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/70 rounded-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-slate-500" />
            Daftar Secret Koneksi 3-Database (AI Studio & Vercel)
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Nilai kredensial tidak pernah ditampilkan penuh di browser.
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 font-mono">
                <th className="py-2 px-3">ENV VARIABLE</th>
                <th className="py-2 px-3">GRUP</th>
                <th className="py-2 px-3">STATUS</th>
                <th className="py-2 px-3">HOST / NILAI AMAN</th>
                <th className="py-2 px-3">FUNGSI & PANDUAN</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.secretsChecklist || []).map((s) => (
                <tr key={s.key} className="hover:bg-slate-50/60 dark:hover:bg-slate-750/40">
                  <td className="py-2 px-3 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                    {s.key}
                  </td>
                  <td className="py-2 px-3 font-mono text-slate-500">{s.group}</td>
                  <td className="py-2 px-3">
                    <StatusBadge status={s.configured ? 'SET' : 'UNSET'} />
                  </td>
                  <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300">{s.maskedValue}</td>
                  <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{s.requiredFor}.</span>{' '}
                    <span className="text-slate-500 dark:text-slate-400">{s.notes}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Controlled Failover & Failback Controls */}
      <div className="p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/70 rounded-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ArrowRightLeft className="w-4 h-4 text-slate-500" />
            Kontrol Failover &amp; Controlled Failback (Strict Safety Lock)
          </h3>
          <div className="flex items-center gap-2">
            {data?.actorContext && (
              <span className="px-2 py-0.5 text-[11px] font-mono rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                RBAC: {data.actorContext.role} ({canControlDbCenter ? 'Full Control' : 'Read & Probe Only'})
              </span>
            )}
            <StatusBadge status={data?.failoverState || 'IDLE'} />
          </div>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Neon Production tidak pernah dimodifikasi selama migrasi. Gunakan tombol di bawah hanya untuk simulasi Preview/Staging atau mengembalikan writer ke Neon setelah pulih.
          {data?.actorContext && !canControlDbCenter && (
            <span className="block mt-1 text-amber-700 dark:text-amber-300 font-medium">
              Izin khusus <code>db_center:control</code> (Super Admin) diperlukan untuk menjalankan simulasi Failover, Controlled Failback, Flush Outbox, dan Rekonsiliasi 3-DB.
            </span>
          )}
        </p>

        <div className="flex flex-wrap items-center gap-3">
          {confirmFailoverTarget === 'SUPABASE' ? (
            <div className="flex items-center gap-2">
              <button
                onClick={() => handleTriggerFailover('SUPABASE')}
                disabled={Boolean(actionLoading) || (Boolean(data?.actorContext) && !canControlDbCenter)}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 rounded-lg hover:bg-rose-700 disabled:opacity-50"
              >
                Konfirmasi Failover ke Supabase
              </button>
              <button
                onClick={() => setConfirmFailoverTarget(null)}
                className="px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                Batal
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirmFailoverTarget('SUPABASE')}
              disabled={Boolean(actionLoading) || (Boolean(data?.actorContext) && !canControlDbCenter)}
              className="px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 rounded-lg hover:bg-rose-100 transition-colors disabled:opacity-50"
            >
              Simulasi Failover → Supabase
            </button>
          )}

          {confirmFailoverTarget === 'PRISMA_POSTGRES' ? (
            <div className="flex items-center gap-2">
              <button
                onClick={() => handleTriggerFailover('PRISMA_POSTGRES')}
                disabled={Boolean(actionLoading) || (Boolean(data?.actorContext) && !canControlDbCenter)}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 rounded-lg hover:bg-rose-700 disabled:opacity-50"
              >
                Konfirmasi Failover ke Prisma Postgres
              </button>
              <button
                onClick={() => setConfirmFailoverTarget(null)}
                className="px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                Batal
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirmFailoverTarget('PRISMA_POSTGRES')}
              disabled={Boolean(actionLoading) || (Boolean(data?.actorContext) && !canControlDbCenter)}
              className="px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 rounded-lg hover:bg-rose-100 transition-colors disabled:opacity-50"
            >
              Simulasi Failover → Prisma Postgres
            </button>
          )}

          <button
            onClick={handleControlledFailback}
            disabled={
              Boolean(actionLoading) ||
              data?.activeProvider === 'NEON' ||
              (Boolean(data?.actorContext) && !canControlDbCenter)
            }
            title={
              data?.activeProvider === 'NEON'
                ? 'Writer aktif sudah berada di Neon Primary'
                : !canControlDbCenter
                ? 'Memerlukan izin RBAC db_center:control'
                : 'Jalankan Controlled Failback ke Neon Primary'
            }
            className="px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 transition-colors disabled:opacity-50"
          >
            {actionLoading === 'failback'
              ? 'Merekonsiliasi...'
              : data?.activeProvider === 'NEON'
              ? 'Neon Primary Aktif (Failback Standby)'
              : 'Controlled Failback → Neon Primary'}
          </button>
        </div>
      </div>

      {/* Comprehensive Direct vs Pooled & Prisma ORM Audit Panel */}
      {comprehensiveAudit && (
        <div className="space-y-6">
          {/* Direct & Pooled Endpoints Matrix */}
          {comprehensiveAudit.directAndPooledProbes && (
            <div className="p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/70 rounded-xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Audit Koneksi Direct &amp; Pooled (Neon · Supabase · Prisma Postgres)
                </h3>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {comprehensiveAudit.directAndPooledProbes.filter((p) => p.connected).length}/
                  {comprehensiveAudit.directAndPooledProbes.length} Terhubung
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500">
                      <th className="py-2 px-3">ENV VARIABLE</th>
                      <th className="py-2 px-3">MODE</th>
                      <th className="py-2 px-3">HOST</th>
                      <th className="py-2 px-3">TLS / KEY</th>
                      <th className="py-2 px-3">STATUS</th>
                      <th className="py-2 px-3 text-right">LATENSI</th>
                      <th className="py-2 px-3">DETAIL / ERROR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {comprehensiveAudit.directAndPooledProbes.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2 px-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {p.envVar}
                        </td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{p.mode}</td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{p.maskedHost}</td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {p.keyFormatDetected
                            ? `key:${p.keyFormatDetected}`
                            : p.tlsVerification || 'system_ca_strict'}
                        </td>
                        <td className="py-2 px-3">
                          <StatusBadge status={p.status} />
                        </td>
                        <td className="py-2 px-3 text-right">{p.connected ? `${p.latencyMs}ms` : '—'}</td>
                        <td className="py-2 px-3 font-sans text-slate-600 dark:text-slate-300 max-w-xs truncate" title={p.error || p.pgVersion || ''}>
                          {p.error || `${p.database || ''} · ${p.pgVersion || 'OK'}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 55-Table & advertiser_video_assets Diagnosis + 63-Model Prisma Compatibility */}
          {(comprehensiveAudit.advertiserVideoAssetsDiagnosis ||
            comprehensiveAudit.prismaOrmAudit?.modelCompatibility) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {comprehensiveAudit.advertiserVideoAssetsDiagnosis && (
                <div className="p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/70 rounded-xl space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Audit Tabel Ke-55 (advertiser_video_assets)
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      {comprehensiveAudit.advertiserVideoAssetsDiagnosis.neonDevelopmentTableCount}/55 tabel · v
                      {comprehensiveAudit.advertiserVideoAssetsDiagnosis.neonDevelopmentSchemaVersion || 'legacy'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {comprehensiveAudit.advertiserVideoAssetsDiagnosis.reason}
                  </p>
                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-700/70">
                    Prisma Schema:{' '}
                    {comprehensiveAudit.advertiserVideoAssetsDiagnosis.presentInPrismaSchema ? 'TERDEFINISI' : 'TIDAK'} ·
                    DDL Migration:{' '}
                    {comprehensiveAudit.advertiserVideoAssetsDiagnosis.presentInDbMigrations ? 'TERDEFINISI' : 'TIDAK'} ·
                    Target Schema: {comprehensiveAudit.advertiserVideoAssetsDiagnosis.expectedSchemaVersion}
                  </div>
                </div>
              )}

              {comprehensiveAudit.prismaOrmAudit?.modelCompatibility && (
                <div className="p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/70 rounded-xl space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Kompatibilitas 63 Model Prisma ORM (Read-Only)
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      {comprehensiveAudit.prismaOrmAudit.coreModelCount || 55} inti ·{' '}
                      {comprehensiveAudit.prismaOrmAudit.replicationModelCount || 8} replikasi
                    </span>
                  </div>
                  <div className="space-y-2 text-xs font-mono tabular-nums">
                    {comprehensiveAudit.prismaOrmAudit.modelCompatibility.map((mc) => (
                      <div
                        key={mc.targetKey}
                        className="flex items-center justify-between gap-2 py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0"
                      >
                        <div className="min-w-0">
                          <div className="text-slate-800 dark:text-slate-200 truncate">{mc.label}</div>
                          <div className="text-[11px] text-slate-500">
                            {mc.connected
                              ? `${mc.presentModelsCount}/${mc.totalModelsChecked} model ada · selisih kolom: ${mc.columnMismatchesCount}`
                              : 'Belum terhubung'}
                          </div>
                        </div>
                        <StatusBadge
                          status={
                            !mc.connected
                              ? 'DISCONNECTED'
                              : mc.crudCompatibleOnExistingTables
                              ? 'MATCHED'
                              : 'DRIFT'
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Prisma ORM Multi-Target & Remediation Steps */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {comprehensiveAudit.prismaOrmAudit && (
              <div className="p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/70 rounded-xl space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Uji Prisma ORM v{comprehensiveAudit.prismaOrmAudit.prismaVersion} ({comprehensiveAudit.prismaOrmAudit.modelCount} Model)
                </h3>
                <div className="space-y-2 text-xs font-mono">
                  {comprehensiveAudit.prismaOrmAudit.targets.map((t) => (
                    <div
                      key={t.target}
                      className="flex items-center justify-between gap-2 py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0"
                    >
                      <span className="truncate text-slate-800 dark:text-slate-200">{t.target}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-slate-500">{t.adapterMode}</span>
                        <StatusBadge status={t.connected ? 'HEALTHY' : t.configured ? 'ERROR' : 'UNCONFIGURED'} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {comprehensiveAudit.previewMigrationReadiness && (
              <div className="p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/70 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Kesiapan Migrasi Preview &amp; Perbaikan Secret
                  </h3>
                  <StatusBadge
                    status={comprehensiveAudit.previewMigrationReadiness.readyForPreviewExecute ? 'HEALTHY' : 'RECONCILIATION_REQUIRED'}
                  />
                </div>
                {comprehensiveAudit.previewMigrationReadiness.remediationSteps.length === 0 ? (
                  <p className="text-xs text-emerald-700 dark:text-emerald-300">
                    Seluruh Secret valid, terisolasi, dan siap untuk simulasi migrasi Preview non-destruktif.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto text-xs">
                    {comprehensiveAudit.previewMigrationReadiness.remediationSteps.map((r, idx) => (
                      <div key={idx} className="py-2.5 space-y-1">
                        <div className="font-mono font-semibold text-rose-700 dark:text-rose-300">{r.secretKey}</div>
                        <div className="text-slate-700 dark:text-slate-300">{r.issue}</div>
                        <div className="text-slate-500 dark:text-slate-400">Perbaikan: {r.fixAction}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* On-Demand 3-DB Table Parity Audit Grid */}
      {tableParity && (
        <div className="p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/70 rounded-xl space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Table2 className="w-4 h-4 text-slate-500" />
              Perbandingan Jumlah Record 3 Database ({tableParity.length} Tabel)
            </h3>
            <span className="text-xs font-mono text-slate-500">
              {auditBlockers.length > 0 ? `${auditBlockers.length} temuan koneksi` : 'READ-ONLY AUDIT'}
            </span>
          </div>
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left text-xs border-collapse font-mono tabular-nums">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900">
                <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500">
                  <th className="py-2 px-3">TABEL</th>
                  <th className="py-2 px-3 text-right">NEON</th>
                  <th className="py-2 px-3 text-right">SUPABASE</th>
                  <th className="py-2 px-3 text-right">PRISMA</th>
                  <th className="py-2 px-3">PARITAS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {tableParity.map((row) => (
                  <tr key={row.tableName}>
                    <td className="py-1.5 px-3 text-slate-900 dark:text-white">{row.tableName}</td>
                    <td className="py-1.5 px-3 text-right">{row.neonRows >= 0 ? row.neonRows : 'N/A'}</td>
                    <td className="py-1.5 px-3 text-right">{row.supabaseRows >= 0 ? row.supabaseRows : 'N/A'}</td>
                    <td className="py-1.5 px-3 text-right">{row.prismaRows >= 0 ? row.prismaRows : 'N/A'}</td>
                    <td className="py-1.5 px-3">
                      <StatusBadge status={row.parityStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Failover History Table */}
      <div className="p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/70 rounded-xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <History className="w-4 h-4 text-slate-500" />
            Riwayat Peristiwa Failover & Recovery
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {data?.failoverHistory?.length || 0} Peristiwa
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 font-mono">
                <th className="py-2 px-3">WAKTU</th>
                <th className="py-2 px-3">TIPE</th>
                <th className="py-2 px-3">TRANSISI</th>
                <th className="py-2 px-3">ALASAN / DETAIL</th>
                <th className="py-2 px-3">STATUS</th>
                <th className="py-2 px-3">PEMICU</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-slate-700 dark:text-slate-300">
              {data?.failoverHistory && data.failoverHistory.length > 0 ? (
                data.failoverHistory.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2 px-3 text-slate-500 whitespace-nowrap">
                      {new Date(item.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 px-3 font-semibold text-slate-900 dark:text-white">
                      {item.eventType}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {item.fromDatabase} &rarr; {item.toDatabase}
                    </td>
                    <td className="py-2 px-3 max-w-xs truncate" title={item.reason}>
                      {item.reason}
                    </td>
                    <td className="py-2 px-3">
                      <StatusBadge status={item.status} />
                    </td>
                    <td className="py-2 px-3 text-slate-500 whitespace-nowrap">{item.triggeredBy}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400 font-sans">
                    Belum ada peristiwa failover yang tercatat.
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
