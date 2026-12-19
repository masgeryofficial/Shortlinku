import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  Bot,
  CheckCircle2,
  Database,
  Download,
  FileSearch,
  Filter,
  Globe,
  Layers,
  MousePointerClick,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  UserCheck,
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
import {
  isAbortError,
  resilientFetchJson,
  ResilientHttpError,
  resolveClientAuthToken,
} from '../../lib/resilientFetch';
import { formatUsdClean } from '../../lib/defaults';

export type AntiFraudSubPage =
  | 'overview'
  | 'traffic'
  | 'fraud_events'
  | 'bots'
  | 'ip_intel'
  | 'clicks'
  | 'impressions'
  | 'publishers'
  | 'reports'
  | 'manual_review'
  | 'blacklist'
  | 'rules'
  | 'audit_logs';

interface AntiFraudCenterTabProps {
  adminToken?: string;
  firebaseIdToken?: string;
  onRefreshParent?: () => Promise<void> | void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const SUB_PAGES: Array<{
  id: AntiFraudSubPage;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'traffic', label: 'Traffic Monitoring', icon: Layers },
  { id: 'fraud_events', label: 'Fraud Detection', icon: ShieldAlert },
  { id: 'bots', label: 'Bot Detection', icon: Bot },
  { id: 'ip_intel', label: 'IP Intelligence', icon: Globe },
  { id: 'clicks', label: 'Click Validation', icon: MousePointerClick },
  { id: 'impressions', label: 'Impression Validation', icon: CheckCircle2 },
  { id: 'publishers', label: 'Publisher Risk', icon: UserCheck },
  { id: 'reports', label: 'Fraud Reports', icon: FileSearch },
  { id: 'manual_review', label: 'Manual Review', icon: Scale },
  { id: 'blacklist', label: 'Blacklist', icon: Ban },
  { id: 'rules', label: 'Fraud Rules', icon: Sliders },
  { id: 'audit_logs', label: 'Audit Logs', icon: ShieldCheck },
];

function formatTs(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function riskTextClass(score: number): string {
  if (score >= 70) return 'text-red-700 dark:text-red-400 font-semibold';
  if (score >= 30) return 'text-amber-700 dark:text-amber-400 font-semibold';
  return 'text-emerald-700 dark:text-emerald-400 font-semibold';
}

function statusLabel(status?: string): { text: string; cls: string } {
  switch (status) {
    case 'validated':
      return { text: 'Validated', cls: 'text-emerald-700 dark:text-emerald-400' };
    case 'pending_validation':
      return { text: 'Escrow Hold', cls: 'text-amber-700 dark:text-amber-400' };
    case 'under_review':
      return { text: 'Under Review', cls: 'text-blue-700 dark:text-blue-400' };
    case 'rejected':
      return { text: 'Rejected', cls: 'text-red-700 dark:text-red-400' };
    case 'reversed':
      return { text: 'Reversed', cls: 'text-rose-700 dark:text-rose-400' };
    default:
      return { text: status || '-', cls: 'text-slate-600 dark:text-slate-400' };
  }
}

export function AntiFraudCenterTab({
  adminToken,
  firebaseIdToken,
  onRefreshParent,
  onNotify,
}: AntiFraudCenterTabProps) {
  const [subPage, setSubPage] = useState<AntiFraudSubPage>('overview');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const onRefreshParentRef = useRef(onRefreshParent);
  onRefreshParentRef.current = onRefreshParent;
  const mountedRef = useRef(true);
  const activeAbortRef = useRef<AbortController | null>(null);

  const [overview, setOverview] = useState<any>(null);
  const [trafficItems, setTrafficItems] = useState<any[]>([]);
  const [trafficTotal, setTrafficTotal] = useState(0);
  const [publishersRisk, setPublishersRisk] = useState<any[]>([]);
  const [reportsData, setReportsData] = useState<any>(null);
  const [investigations, setInvestigations] = useState<any[]>([]);
  const [manualReviewQueue, setManualReviewQueue] = useState<any[]>([]);
  const [blacklist, setBlacklist] = useState<any[]>([]);
  const [rules, setRules] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  // Filter state
  const [searchFilter, setSearchFilter] = useState('');
  const [riskFilter, setRiskFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [publisherFilter, setPublisherFilter] = useState('');
  const [campaignFilter, setCampaignFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Manual review modal/panel state
  const [reviewTarget, setReviewTarget] = useState<any>(null);
  const [reviewAction, setReviewAction] = useState<string>('release_earnings');
  const [reviewReason, setReviewReason] = useState('');

  // Investigation creation state
  const [invTargetType, setInvTargetType] = useState<'publisher' | 'campaign'>('publisher');
  const [invTargetId, setInvTargetId] = useState('');
  const [invSeverity, setInvSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');
  const [invTitle, setInvTitle] = useState('');
  const [invSummary, setInvSummary] = useState('');

  // Blacklist form state
  const [blType, setBlType] = useState<'ip_hash' | 'session' | 'source_domain' | 'rule'>('source_domain');
  const [blValue, setBlValue] = useState('');
  const [blReason, setBlReason] = useState('');
  const [blSeverity, setBlSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('high');

  // Rule editing draft
  const [editingRuleKey, setEditingRuleKey] = useState<string | null>(null);
  const [ruleDraft, setRuleDraft] = useState<Record<string, any>>({});

  const buildHeaders = useCallback(
    async (withJson = false): Promise<Record<string, string>> => {
      const h: Record<string, string> = {};
      if (withJson) h['Content-Type'] = 'application/json';
      if (adminToken) h['x-admin-token'] = adminToken;
      const freshToken = await resolveClientAuthToken(false);
      const bearer = freshToken || firebaseIdToken;
      if (bearer) h['Authorization'] = `Bearer ${bearer}`;
      return h;
    },
    [adminToken, firebaseIdToken]
  );

  const loadSubPageData = useCallback(async () => {
    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;
    setLoading(true);
    setLoadError(null);
    try {
      const headers = await buildHeaders();
      if (!headers['x-admin-token'] && !headers['Authorization']) {
        setLoadError('Sesi admin belum terautentikasi atau telah kedaluwarsa. Silakan masuk ulang atau klik Coba Lagi.');
        setLoading(false);
        return;
      }

      const fetchGet = <T = any>(endpoint: string, fallbackErrorMessage: string) =>
        resilientFetchJson<T>(endpoint, {
          headers,
          dedupe: true,
          dedupeKey: `GET:${endpoint}:${adminToken ? 'adm' : 'fb'}`,
          maxRetries: 2,
          signal: controller.signal,
          fallbackErrorMessage,
        });

      const buildTrafficQuery = (typeParam: string) => {
        const qs = new URLSearchParams({ type: typeParam, limit: '150' });
        if (searchFilter.trim()) qs.set('search', searchFilter.trim());
        if (riskFilter) qs.set('riskCategory', riskFilter);
        if (statusFilter) qs.set('validationStatus', statusFilter);
        if (publisherFilter.trim()) qs.set('publisherId', publisherFilter.trim());
        if (campaignFilter.trim()) qs.set('campaignId', campaignFilter.trim());
        if (dateFrom) qs.set('dateFrom', dateFrom);
        if (dateTo) qs.set('dateTo', dateTo);
        return `/api/admin/anti-fraud/traffic?${qs.toString()}`;
      };

      if (subPage === 'overview') {
        const json = await fetchGet('/api/admin/anti-fraud/overview', 'Gagal memuat overview anti-fraud.');
        if (!mountedRef.current || controller.signal.aborted) return;
        setOverview(json);
      } else if (
        subPage === 'traffic' ||
        subPage === 'fraud_events' ||
        subPage === 'bots' ||
        subPage === 'ip_intel' ||
        subPage === 'clicks' ||
        subPage === 'impressions'
      ) {
        const typeMap: Record<string, string> = {
          traffic: 'all',
          fraud_events: 'events',
          bots: 'bots',
          ip_intel: 'ip_intel',
          clicks: 'clicks',
          impressions: 'impressions',
        };
        const json = await fetchGet(
          buildTrafficQuery(typeMap[subPage] || 'all'),
          'Gagal memuat data trafik anti-fraud.'
        );
        if (!mountedRef.current || controller.signal.aborted) return;
        setTrafficItems(Array.isArray(json?.items) ? json.items : []);
        setTrafficTotal(Number(json?.totalMatched || 0));
      } else if (subPage === 'publishers') {
        const json = await fetchGet('/api/admin/anti-fraud/publishers-risk', 'Gagal memuat risiko publisher.');
        if (!mountedRef.current || controller.signal.aborted) return;
        setPublishersRisk(Array.isArray(json?.items) ? json.items : []);
      } else if (subPage === 'reports') {
        const qs = new URLSearchParams({ format: 'json' });
        if (dateFrom) qs.set('dateFrom', dateFrom);
        if (dateTo) qs.set('dateTo', dateTo);
        const json = await fetchGet(`/api/admin/anti-fraud/reports?${qs.toString()}`, 'Gagal memuat laporan fraud.');
        if (!mountedRef.current || controller.signal.aborted) return;
        setReportsData(json);
      } else if (subPage === 'manual_review') {
        const [revJson, invJson, ovJson] = await Promise.all([
          fetchGet('/api/admin/anti-fraud/traffic?type=revenue&limit=150', 'Gagal memuat antrean review.'),
          fetchGet('/api/admin/anti-fraud/investigations', 'Gagal memuat investigasi.'),
          fetchGet('/api/admin/anti-fraud/overview', 'Gagal memuat overview.'),
        ]);
        if (!mountedRef.current || controller.signal.aborted) return;
        setManualReviewQueue(Array.isArray(revJson?.items) ? revJson.items : []);
        setInvestigations(Array.isArray(invJson?.items) ? invJson.items : []);
        setOverview(ovJson);
      } else if (subPage === 'blacklist') {
        const json = await fetchGet('/api/admin/anti-fraud/blacklist', 'Gagal memuat daftar blacklist.');
        if (!mountedRef.current || controller.signal.aborted) return;
        setBlacklist(Array.isArray(json?.items) ? json.items : []);
      } else if (subPage === 'rules') {
        const json = await fetchGet('/api/admin/anti-fraud/rules', 'Gagal memuat aturan fraud.');
        if (!mountedRef.current || controller.signal.aborted) return;
        setRules(Array.isArray(json?.items) ? json.items : []);
      } else if (subPage === 'audit_logs') {
        const json = await fetchGet('/api/admin/anti-fraud/audit-logs?limit=200', 'Gagal memuat audit log anti-fraud.');
        if (!mountedRef.current || controller.signal.aborted) return;
        setAuditLogs(Array.isArray(json?.items) ? json.items : []);
      }
    } catch (err: any) {
      if (isAbortError(err) || !mountedRef.current) return;
      const errMsg =
        err instanceof ResilientHttpError && err.isSessionExpired
          ? err.message
          : err?.message || 'Gagal memuat data Anti-Fraud Center.';
      setLoadError(errMsg);
      onNotifyRef.current('error', errMsg);
    } finally {
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
      if (mountedRef.current) setLoading(false);
    }
  }, [
    adminToken,
    buildHeaders,
    campaignFilter,
    dateFrom,
    dateTo,
    publisherFilter,
    riskFilter,
    searchFilter,
    statusFilter,
    subPage,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    void loadSubPageData();
    return () => {
      mountedRef.current = false;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
    };
  }, [loadSubPageData]);

  const handleManualReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    if (reviewReason.trim().length < 5) {
      onNotify('error', 'Alasan tertulis minimal 5 karakter wajib diisi sebelum eksekusi.');
      return;
    }
    setBusyKey('manual_review');
    try {
      const headers = await buildHeaders(true);
      const resp = await fetch('/api/admin/anti-fraud/manual-review', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: reviewAction,
          reason: reviewReason.trim(),
          revenueValidationId: reviewTarget.recordType === 'revenue' ? reviewTarget.id : undefined,
          validationId: reviewTarget.validationId || reviewTarget.id,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json?.error || 'Gagal memproses keputusan review manual.');
      onNotifyRef.current('success', `Keputusan review (${reviewAction}) berhasil diterapkan dan dicatat di Audit Log.`);
      setReviewTarget(null);
      setReviewReason('');
      await Promise.all([loadSubPageData(), onRefreshParentRef.current?.()]);
    } catch (err: any) {
      onNotifyRef.current('error', err?.message || 'Gagal memproses keputusan review manual.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleUnthrottleUnit = async (unitId: string) => {
    const reason = 'Pelepasan throttle unit setelah verifikasi administrator';
    setBusyKey(`unthrottle:${unitId}`);
    try {
      const headers = await buildHeaders(true);
      const resp = await fetch('/api/admin/anti-fraud/manual-review', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'unthrottle_unit', adUnitId: unitId, reason }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json?.error || 'Gagal membuka throttle unit.');
      onNotify('success', `Throttle unit ${unitId} berhasil dilepas.`);
      await loadSubPageData();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal melepas throttle.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateInvestigation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invTargetId.trim() || invSummary.trim().length < 5) {
      onNotify('error', 'Target ID dan ringkasan investigasi minimal 5 karakter wajib diisi.');
      return;
    }
    setBusyKey('create_investigation');
    try {
      const headers = await buildHeaders(true);
      const resp = await fetch('/api/admin/anti-fraud/investigations', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          targetType: invTargetType,
          targetId: invTargetId.trim(),
          severity: invSeverity,
          title: invTitle.trim() || `Investigasi ${invTargetType} ${invTargetId.trim()}`,
          summary: invSummary.trim(),
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json?.error || 'Gagal membuka investigasi.');
      onNotify('success', 'Kasus investigasi anti-fraud berhasil dibuka.');
      setInvTargetId('');
      setInvTitle('');
      setInvSummary('');
      await loadSubPageData();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal membuka investigasi.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddBlacklist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blValue.trim() || blReason.trim().length < 4) {
      onNotify('error', 'Target dan alasan blacklist minimal 4 karakter wajib diisi.');
      return;
    }
    setBusyKey('add_blacklist');
    try {
      const headers = await buildHeaders(true);
      const resp = await fetch('/api/admin/anti-fraud/blacklist', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          entryType: blType,
          value: blValue.trim(),
          reason: blReason.trim(),
          severity: blSeverity,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json?.error || 'Gagal menambahkan blacklist.');
      onNotify('success', 'Entri blacklist berhasil ditambahkan.');
      setBlValue('');
      setBlReason('');
      await loadSubPageData();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menambahkan blacklist.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteBlacklist = async (id: string) => {
    setBusyKey(`del_bl:${id}`);
    try {
      const headers = await buildHeaders();
      const resp = await fetch(`/api/admin/anti-fraud/blacklist/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json?.error || 'Gagal menghapus blacklist.');
      onNotify('success', 'Entri blacklist berhasil dihapus.');
      await loadSubPageData();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus blacklist.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveRule = async (ruleKey: string) => {
    setBusyKey(`rule:${ruleKey}`);
    try {
      const headers = await buildHeaders(true);
      const resp = await fetch(`/api/admin/anti-fraud/rules/${encodeURIComponent(ruleKey)}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          ...ruleDraft,
          reason: `Pembaruan parameter aturan ${ruleKey} oleh admin`,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json?.error || 'Gagal memperbarui aturan fraud.');
      onNotify('success', `Aturan ${ruleKey} berhasil diperbarui.`);
      setEditingRuleKey(null);
      await loadSubPageData();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memperbarui aturan fraud.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleExportReport = async (format: 'csv' | 'json') => {
    setBusyKey(`export:${format}`);
    try {
      const headers = await buildHeaders();
      const qs = new URLSearchParams({ format });
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);
      const resp = await fetch(`/api/admin/anti-fraud/reports?${qs.toString()}`, { headers });
      if (!resp.ok) throw new Error('Gagal mengunduh laporan anti-fraud.');
      const text = await resp.text();
      const blob = new Blob([text], {
        type: format === 'csv' ? 'text/csv;charset=utf-8;' : 'application/json;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `shortlinku-anti-fraud-report-${new Date().toISOString().slice(0, 10)}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify('success', `Laporan ${format.toUpperCase()} berhasil diunduh.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengunduh laporan.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRetentionPrune = async () => {
    setBusyKey('prune');
    try {
      const headers = await buildHeaders(true);
      const resp = await fetch('/api/admin/anti-fraud/retention/prune', { method: 'POST', headers });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json?.error || 'Gagal menjalankan retensi 90 hari.');
      onNotify(
        'success',
        `Pembersihan log >90 hari selesai (${Number(json?.memRemoved || 0) + Number(json?.pgRemoved || 0)} log dihapus).`
      );
      await loadSubPageData();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menjalankan pembersihan retensi.');
    } finally {
      setBusyKey(null);
    }
  };

  const pendingEscrowCount = useMemo(
    () => manualReviewQueue.filter((r) => r.status === 'pending_validation' || r.status === 'under_review').length,
    [manualReviewQueue]
  );

  const kpis = overview?.kpis || {};
  const isFilterableTable =
    subPage === 'traffic' ||
    subPage === 'fraud_events' ||
    subPage === 'bots' ||
    subPage === 'ip_intel' ||
    subPage === 'clicks' ||
    subPage === 'impressions';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Anti-Fraud &amp; Traffic Quality Center
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Validasi trafik terpusat · Perlindungan penagihan Advertiser · Escrow &amp; audit pendapatan Publisher · Retensi 90 hari
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadSubPageData()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Muat Ulang</span>
        </button>
      </div>

      {loadError && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-xl px-4 py-3 text-xs text-red-700 dark:text-red-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadSubPageData()}
            disabled={loading}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* Sub-navigation bar (13 Anti-Fraud modules A–M) */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        {SUB_PAGES.map((sp) => {
          const Icon = sp.icon;
          const active = subPage === sp.id;
          return (
            <button
              key={sp.id}
              type="button"
              onClick={() => setSubPage(sp.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{sp.label}</span>
            </button>
          );
        })}
      </div>

      {/* A. OVERVIEW */}
      {subPage === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500 dark:text-slate-400">Skor Kualitas Trafik Global</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {Number(kpis.qualityScorePct ?? 100).toFixed(1)}%
              </p>
              <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {Number(kpis.validTraffic || 0)} valid · {Number(kpis.suspiciousTraffic || 0)} escrow · {Number(kpis.highRiskTraffic || 0)} ditolak
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500 dark:text-slate-400">Saldo Escrow Tertahan</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                {formatUsdClean(Number(kpis.totalEscrowHeldUsd || 0))}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {Number(kpis.pendingRevCount || 0)} item antrean review manual
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500 dark:text-slate-400">Dana Advertiser Terlindungi</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatUsdClean(Number(kpis.advertiserSavingsUsd || 0) + Number(kpis.advertiserRefundsUsd || 0))}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {Number(kpis.invalidImpressions || 0)} imp · {Number(kpis.invalidClicks || 0)} klik diblokir
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500 dark:text-slate-400">Deteksi Bot &amp; Unit Throttle</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
                {Number(kpis.botsDetected || 0)}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {Number(kpis.throttledUnitsCount || 0)} unit throttle · {Number(kpis.activeBlacklistCount || 0)} blacklist
              </p>
            </div>
          </div>

          {/* 24h Traffic Quality Trend */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Tren Validasi Trafik 24 Jam (UTC)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Dihitung langsung dari log validasi trafik nyata tanpa estimasi simulasi.
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
                <span className="text-emerald-700 dark:text-emerald-400 font-medium">Valid</span>
                <span className="text-amber-700 dark:text-amber-400 font-medium">Suspicious</span>
                <span className="text-red-700 dark:text-red-400 font-medium">High Risk</span>
              </div>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={overview?.hourlyTrend || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.18} />
                  <XAxis dataKey="hour" tick={{ fontSize: 11 }} stroke="#64748b" />
                  <YAxis tick={{ fontSize: 11 }} stroke="#64748b" allowDecimals={false} />
                  <Tooltip />
                  <Area type="monotone" dataKey="valid" name="Valid" stroke="#16a34a" fill="#16a34a" fillOpacity={0.16} />
                  <Area type="monotone" dataKey="suspicious" name="Suspicious" stroke="#d97706" fill="#d97706" fillOpacity={0.18} />
                  <Area type="monotone" dataKey="highRisk" name="High Risk" stroke="#dc2626" fill="#dc2626" fillOpacity={0.18} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Signal Breakdown */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Distribusi Sinyal Fraud Terdeteksi</h3>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {(overview?.signalBreakdown || []).length} jenis
                </span>
              </div>
              {(overview?.signalBreakdown || []).length === 0 ? (
                <p className="p-6 text-xs text-slate-500 dark:text-slate-400">Belum ada sinyal fraud yang tercatat.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(overview?.signalBreakdown || []).slice(0, 10).map((s: any) => (
                    <div key={s.signalType} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">{s.label}</p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{s.signalType}</p>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <span className="font-bold text-slate-900 dark:text-white">{s.count}x</span>
                        {s.highRiskCount > 0 && (
                          <span className="ml-2 text-red-700 dark:text-red-400">({s.highRiskCount} high)</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Active Throttled Units */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Ad Unit Dalam Throttle Otomatis</h3>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {(overview?.throttledUnits || []).length} aktif
                </span>
              </div>
              {(overview?.throttledUnits || []).length === 0 ? (
                <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
                  Tidak ada Ad Unit yang sedang di-throttle saat ini.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(overview?.throttledUnits || []).map((tu: any) => (
                    <div key={tu.unitId} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">
                          {tu.unitName || tu.unitId}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400 truncate">
                          {tu.reason} · hingga {formatTs(tu.throttledUntil)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busyKey === `unthrottle:${tu.unitId}`}
                        onClick={() => void handleUnthrottleUnit(tu.unitId)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Lepas Throttle
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* B–G. FILTERABLE TRAFFIC / EVENTS / BOTS / IP INTEL / CLICKS / IMPRESSIONS TABLES */}
      {isFilterableTable && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <input
              type="text"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Cari ID, IP Hash, Session, Alasan..."
              className="lg:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
            />
            <select
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="">Semua Kategori Risiko</option>
              <option value="valid">Valid (0–29)</option>
              <option value="suspicious">Suspicious (30–69)</option>
              <option value="high_risk">High Risk (70–100)</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="">Semua Status Validasi</option>
              <option value="validated">Validated</option>
              <option value="pending_validation">Escrow Hold</option>
              <option value="under_review">Under Review</option>
              <option value="rejected">Rejected</option>
              <option value="reversed">Reversed</option>
            </select>
            <input
              type="text"
              value={publisherFilter}
              onChange={(e) => setPublisherFilter(e.target.value)}
              placeholder="Filter Publisher ID"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
            />
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                aria-label="Dari tanggal"
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => void loadSubPageData()}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Filter className="w-3.5 h-3.5" />
                <span>Filter</span>
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-900 dark:text-white">
                {SUB_PAGES.find((s) => s.id === subPage)?.label}
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Menampilkan {trafficItems.length} dari {trafficTotal} entri
              </span>
            </div>
            {trafficItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada catatan trafik untuk filter yang dipilih.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Waktu</th>
                      <th className="px-4 py-2.5 font-semibold">Scope / Sumber</th>
                      <th className="px-4 py-2.5 font-semibold">Publisher / Unit / Kampanye</th>
                      <th className="px-4 py-2.5 font-semibold">Pseudonim IP · Negara</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Risk</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                      <th className="px-4 py-2.5 font-semibold">Sinyal / Alasan</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {trafficItems.map((row) => {
                      const st = statusLabel(row.validationStatus || row.status);
                      return (
                        <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {formatTs(row.createdAt)}
                          </td>
                          <td className="px-4 py-2.5">
                            <p className="font-medium text-slate-900 dark:text-white">
                              {row.eventScope || row.clickScope || row.signalType || row.recordType}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {row.trafficSource || row.adFormat || '-'}
                              {row.viewMs ? ` · ${row.viewMs}ms` : ''}
                              {row.clickDelayMs ? ` · klik ${row.clickDelayMs}ms` : ''}
                            </p>
                          </td>
                          <td className="px-4 py-2.5">
                            <p className="text-slate-900 dark:text-white font-medium">{row.publisherName}</p>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {row.unitName !== '-' ? row.unitName : row.linkId || '-'} · {row.campaignName}
                            </p>
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                            <span>{String(row.ipHash || '-').slice(0, 12)}</span>
                            <span className="text-slate-400"> · {row.country || 'ID'}</span>
                            {(row.vpnOrProxyFlag || row.datacenterFlag || row.headlessFlag) && (
                              <span className="block text-[10px] text-amber-700 dark:text-amber-400">
                                {[
                                  row.vpnOrProxyFlag ? 'VPN/Proxy' : '',
                                  row.datacenterFlag ? 'Datacenter' : '',
                                  row.headlessFlag ? 'Headless' : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            )}
                          </td>
                          <td className={`px-4 py-2.5 text-right font-mono tabular-nums ${riskTextClass(Number(row.riskScore || 0))}`}>
                            {Number(row.riskScore || 0)}/100
                          </td>
                          <td className={`px-4 py-2.5 font-semibold whitespace-nowrap ${st.cls}`}>{st.text}</td>
                          <td className="px-4 py-2.5 max-w-xs text-slate-700 dark:text-slate-300">
                            {row.reasonLabel}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setReviewTarget(row);
                                setReviewAction('mark_suspicious');
                                setReviewReason('');
                              }}
                              className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Tinjau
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
      )}

      {/* H. PUBLISHER RISK */}
      {subPage === 'publishers' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Skor Kualitas &amp; Risiko Publisher</h2>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">{publishersRisk.length} publisher</span>
          </div>
          {publishersRisk.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada aktivitas skor kualitas publisher yang tercatat.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Publisher</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Quality Score</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Valid / Susp / Invalid</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Saldo Escrow</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Saldo Tersedia</th>
                    <th className="px-4 py-2.5 font-semibold">Throttle</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {publishersRisk.map((p) => (
                    <tr key={p.publisherId}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900 dark:text-white">{p.username}</p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{p.publisherId}</p>
                      </td>
                      <td className={`px-4 py-3 text-right font-mono tabular-nums font-bold ${p.qualityScore < 60 ? 'text-red-700 dark:text-red-400' : p.qualityScore < 85 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                        {Number(p.qualityScore).toFixed(1)}%
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {p.validEvents} / {p.suspiciousEvents} / {p.invalidEvents}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                        {formatUsdClean(Number(p.escrowBalanceUsd || 0))}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                        {formatUsdClean(Number(p.availableBalanceUsd || 0))}
                      </td>
                      <td className="px-4 py-3">
                        {p.throttled ? (
                          <span className="text-red-700 dark:text-red-400 font-semibold">Throttled</span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium">Normal</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSubPage('manual_review');
                            setInvTargetType('publisher');
                            setInvTargetId(p.publisherId);
                          }}
                          className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Buka Investigasi
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* I. FRAUD REPORTS */}
      {subPage === 'reports' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
              <span className="text-slate-400">s/d</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => void loadSubPageData()}
                className="px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-800 text-white font-semibold cursor-pointer"
              >
                Terapkan Periode
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busyKey === 'export:csv'}
                onClick={() => void handleExportReport('csv')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Ekspor CSV</span>
              </button>
              <button
                type="button"
                disabled={busyKey === 'export:json'}
                onClick={() => void handleExportReport('json')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Ekspor JSON</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Ringkasan per Sumber Trafik</h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {(reportsData?.bySource || []).length === 0 ? (
                  <p className="py-4 text-slate-500 dark:text-slate-400">Belum ada data laporan sumber trafik.</p>
                ) : (
                  (reportsData?.bySource || []).map((row: any) => (
                    <div key={row.source} className="py-2.5 flex items-center justify-between font-mono tabular-nums">
                      <span className="font-semibold text-slate-900 dark:text-white">{row.source}</span>
                      <span className="text-slate-600 dark:text-slate-300">
                        Total {row.total} · Valid {row.valid} · Susp {row.suspicious} · High {row.highRisk}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Ringkasan per Negara</h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {(reportsData?.byCountry || []).length === 0 ? (
                  <p className="py-4 text-slate-500 dark:text-slate-400">Belum ada data laporan negara.</p>
                ) : (
                  (reportsData?.byCountry || []).slice(0, 12).map((row: any) => (
                    <div key={row.country} className="py-2.5 flex items-center justify-between font-mono tabular-nums">
                      <span className="font-semibold text-slate-900 dark:text-white">{row.country}</span>
                      <span className="text-slate-600 dark:text-slate-300">
                        Total {row.total} · Valid {row.valid} · Invalid/Susp {row.invalid}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* J. MANUAL REVIEW & INVESTIGATIONS */}
      {subPage === 'manual_review' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Antrean Validasi Pendapatan &amp; Escrow Manual
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {pendingEscrowCount} item menunggu validasi · Setiap keputusan mewajibkan alasan tertulis.
                  </p>
                </div>
              </div>
              {manualReviewQueue.length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Antrean validasi pendapatan saat ini kosong.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Tanggal</th>
                        <th className="px-4 py-2.5 font-semibold">Publisher</th>
                        <th className="px-4 py-2.5 font-semibold">Sumber</th>
                        <th className="px-4 py-2.5 font-semibold text-right">Nominal</th>
                        <th className="px-4 py-2.5 font-semibold text-right">Risk</th>
                        <th className="px-4 py-2.5 font-semibold">Status</th>
                        <th className="px-4 py-2.5 font-semibold text-right">Keputusan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {manualReviewQueue.map((rv) => {
                        const st = statusLabel(rv.status);
                        const canRelease = rv.status === 'pending_validation' || rv.status === 'under_review';
                        const canReverse = rv.status === 'validated';
                        return (
                          <tr key={rv.id}>
                            <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {formatTs(rv.createdAt)}
                            </td>
                            <td className="px-4 py-2.5">
                              <p className="font-semibold text-slate-900 dark:text-white">{rv.publisherName}</p>
                              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{rv.id}</p>
                            </td>
                            <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">
                              {rv.sourceType} · {rv.reasonLabel}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                              {formatUsdClean(Number(rv.publisherAmountUsd || 0))}
                            </td>
                            <td className={`px-4 py-2.5 text-right font-mono tabular-nums ${riskTextClass(Number(rv.riskScore || 0))}`}>
                              {Number(rv.riskScore || 0)}
                            </td>
                            <td className={`px-4 py-2.5 font-semibold whitespace-nowrap ${st.cls}`}>{st.text}</td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setReviewTarget(rv);
                                  setReviewAction(canRelease ? 'release_earnings' : canReverse ? 'reverse_earnings' : 'mark_suspicious');
                                  setReviewReason('');
                                }}
                                className="px-2.5 py-1 rounded bg-[#2563EB] hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Putuskan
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

            {/* Open Investigation Form */}
            <form
              onSubmit={handleCreateInvestigation}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 h-fit"
            >
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Buka Kasus Investigasi Fraud</h3>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Tipe Target</label>
                <select
                  value={invTargetType}
                  onChange={(e) => setInvTargetType(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="publisher">Publisher UID</option>
                  <option value="campaign">Campaign ID</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Target ID *</label>
                <input
                  type="text"
                  required
                  value={invTargetId}
                  onChange={(e) => setInvTargetId(e.target.value)}
                  placeholder="uid / cmp_..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Tingkat Keparahan</label>
                <select
                  value={invSeverity}
                  onChange={(e) => setInvSeverity(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Judul Kasus</label>
                <input
                  type="text"
                  value={invTitle}
                  onChange={(e) => setInvTitle(e.target.value)}
                  placeholder="Contoh: Investigasi anomali CTR unit iklan"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Ringkasan Bukti *</label>
                <textarea
                  rows={3}
                  required
                  value={invSummary}
                  onChange={(e) => setInvSummary(e.target.value)}
                  placeholder="Jelaskan indikator atau temuan awal..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={busyKey === 'create_investigation'}
                className="w-full py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                {busyKey === 'create_investigation' ? 'Membuka...' : 'Buka Investigasi & Notifikasi'}
              </button>

              {investigations.length > 0 && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">Investigasi Terbaru</p>
                  {investigations.slice(0, 5).map((inv) => (
                    <div key={inv.id} className="text-[11px] text-slate-600 dark:text-slate-300">
                      <p className="font-semibold text-slate-900 dark:text-white">{inv.title}</p>
                      <p>{inv.targetType}:{inv.targetId} · {inv.severity} · {inv.status}</p>
                    </div>
                  ))}
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* K. BLACKLIST MANAGEMENT */}
      {subPage === 'blacklist' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleAddBlacklist}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 h-fit"
          >
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Tambah Entri Blacklist</h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              IP mentah otomatis di-hash menggunakan pseudonym salted HMAC sebelum disimpan.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Tipe Target</label>
              <select
                value={blType}
                onChange={(e) => setBlType(e.target.value as any)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="ip_hash">IP / IP Hash Pseudonim</option>
                <option value="session">Session ID</option>
                <option value="source_domain">Source / Referrer Domain</option>
                <option value="rule">Aturan / Pola UA</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nilai Target *</label>
              <input
                type="text"
                required
                value={blValue}
                onChange={(e) => setBlValue(e.target.value)}
                placeholder="contoh: hitleap.com atau 203.0.113.5"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Severity</label>
              <select
                value={blSeverity}
                onChange={(e) => setBlSeverity(e.target.value as any)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Alasan *</label>
              <input
                type="text"
                required
                value={blReason}
                onChange={(e) => setBlReason(e.target.value)}
                placeholder="Alasan pemblokiran..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={busyKey === 'add_blacklist'}
              className="w-full py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
            >
              {busyKey === 'add_blacklist' ? 'Menyimpan...' : 'Tambahkan ke Blacklist'}
            </button>
          </form>

          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Daftar Blacklist Aktif</h3>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">{blacklist.length} entri</span>
            </div>
            {blacklist.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">Belum ada entri blacklist.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {blacklist.map((b) => (
                  <div key={b.id} className="px-5 py-3 flex items-center justify-between gap-4 text-xs">
                    <div className="min-w-0">
                      <p className="font-mono font-semibold text-slate-900 dark:text-white truncate">
                        [{b.entryType}] {b.value}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 truncate">
                        {b.reason} · Severity: {b.severity} · {b.createdBy}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyKey === `del_bl:${b.id}`}
                      onClick={() => void handleDeleteBlacklist(b.id)}
                      className="p-1.5 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg cursor-pointer shrink-0"
                      aria-label="Hapus blacklist"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* L. FRAUD RULES (20 CONFIGURABLE DETECTION SIGNALS) */}
      {subPage === 'rules' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Konfigurasi Aturan &amp; Bobot Risiko ({rules.length} Aturan Aktif)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sesuaikan bobot skor, ambang batas, rate limit, sensitivitas, dan prioritas eksekusi.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Aturan</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Bobot</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Threshold</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Rate Limit</th>
                  <th className="px-4 py-2.5 font-semibold">Sensitivitas</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rules.map((r) => {
                  const isEditing = editingRuleKey === r.ruleKey;
                  return (
                    <tr key={r.ruleKey}>
                      <td className="px-4 py-3 max-w-xs">
                        <p className="font-semibold text-slate-900 dark:text-white">{r.name}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{r.description}</p>
                      </td>
                      <td className="px-4 py-3">
                        {isEditing ? (
                          <input
                            type="checkbox"
                            checked={Boolean(ruleDraft.enabled)}
                            onChange={(e) => setRuleDraft({ ...ruleDraft, enabled: e.target.checked })}
                          />
                        ) : (
                          <span className={r.enabled ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-slate-400'}>
                            {r.enabled ? 'Aktif' : 'Nonaktif'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {isEditing ? (
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={Number(ruleDraft.weight ?? 0)}
                            onChange={(e) => setRuleDraft({ ...ruleDraft, weight: Number(e.target.value) })}
                            className="w-16 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-right"
                          />
                        ) : (
                          r.weight
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {isEditing ? (
                          <input
                            type="number"
                            min={0}
                            value={Number(ruleDraft.threshold ?? 0)}
                            onChange={(e) => setRuleDraft({ ...ruleDraft, threshold: Number(e.target.value) })}
                            className="w-16 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-right"
                          />
                        ) : (
                          r.threshold
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {isEditing ? (
                          <div className="flex items-center justify-end gap-1">
                            <input
                              type="number"
                              min={1}
                              value={Number(ruleDraft.rateLimitMax ?? 1)}
                              onChange={(e) => setRuleDraft({ ...ruleDraft, rateLimitMax: Number(e.target.value) })}
                              className="w-14 px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-right"
                            />
                            <span>/</span>
                            <input
                              type="number"
                              min={5}
                              value={Number(ruleDraft.rateLimitWindowSec ?? 60)}
                              onChange={(e) => setRuleDraft({ ...ruleDraft, rateLimitWindowSec: Number(e.target.value) })}
                              className="w-14 px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-right"
                            />
                            <span>s</span>
                          </div>
                        ) : (
                          `${r.rateLimitMax}/${r.rateLimitWindowSec}s`
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {isEditing ? (
                          <select
                            value={ruleDraft.sensitivity || 'balanced'}
                            onChange={(e) => setRuleDraft({ ...ruleDraft, sensitivity: e.target.value })}
                            className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                          >
                            <option value="low">Low</option>
                            <option value="balanced">Balanced</option>
                            <option value="strict">Strict</option>
                          </select>
                        ) : (
                          r.sensitivity
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={busyKey === `rule:${r.ruleKey}`}
                              onClick={() => void handleSaveRule(r.ruleKey)}
                              className="px-2.5 py-1 rounded bg-[#2563EB] text-white font-semibold cursor-pointer"
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingRuleKey(null)}
                              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRuleKey(r.ruleKey);
                              setRuleDraft({
                                enabled: r.enabled,
                                weight: r.weight,
                                threshold: r.threshold,
                                rateLimitWindowSec: r.rateLimitWindowSec,
                                rateLimitMax: r.rateLimitMax,
                                sensitivity: r.sensitivity,
                              });
                            }}
                            className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Ubah
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* M. AUDIT LOGS & 90-DAY RETENTION */}
      {subPage === 'audit_logs' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Audit Log Keputusan &amp; Retensi 90 Hari</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Seluruh aksi review manual, perubahan aturan, blacklist, dan pelepasan/pembatalan saldo tercatat permanen.
              </p>
            </div>
            <button
              type="button"
              disabled={busyKey === 'prune'}
              onClick={() => void handleRetentionPrune()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              <span>Jalankan Retensi 90 Hari</span>
            </button>
          </div>
          {auditLogs.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">Belum ada audit log anti-fraud.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {auditLogs.map((log) => (
                <div key={log.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {log.action} · <span className="font-mono">{log.targetType}:{log.targetId}</span>
                    </p>
                    <p className="text-slate-600 dark:text-slate-300">Alasan: {log.reason}</p>
                  </div>
                  <div className="text-right font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                    <p>{log.actorEmail || log.actorId}</p>
                    <p>{formatTs(log.createdAt)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MANUAL REVIEW DECISION MODAL */}
      {reviewTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onClick={() => setReviewTarget(null)}
        >
          <form
            onSubmit={handleManualReviewSubmit}
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Keputusan Review Manual</h3>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                  ID: {reviewTarget.id} · Risk: {Number(reviewTarget.riskScore || 0)}/100
                </p>
              </div>
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Aksi Review</label>
              <select
                value={reviewAction}
                onChange={(e) => setReviewAction(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="release_earnings">Approve &amp; Rilis Saldo Escrow ke Publisher</option>
                <option value="confirm_fraud">Reject &amp; Konfirmasi Fraud (Tolak Escrow)</option>
                <option value="mark_suspicious">Tandai Suspicious / Under Review</option>
                <option value="reverse_earnings">Reverse Saldo Validated &amp; Refund Advertiser</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Alasan Tertulis (Wajib, min 5 karakter) *
              </label>
              <textarea
                rows={3}
                required
                minLength={5}
                value={reviewReason}
                onChange={(e) => setReviewReason(e.target.value)}
                placeholder="Tuliskan dasar keputusan audit..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busyKey === 'manual_review'}
                className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                {busyKey === 'manual_review' ? 'Menyimpan...' : 'Terapkan Keputusan'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
