import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Gift,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Webhook,
  XCircle,
} from 'lucide-react';
import {
  isAbortError,
  resilientFetchJson,
  ResilientHttpError,
  resolveClientAuthToken,
} from '../../lib/resilientFetch';
import { useCurrency } from '../../context/CurrencyContext';
import {
  downloadCsvFile,
  downloadExcelFile,
  exportPrintablePdfReport,
} from '../../lib/exportUtils';
import {
  fetchAdminAdPipelineLogs,
  fetchAdminPostgresErrors,
  fetchAdminRevenueReconciliation,
  resolveAdminRevenueValidation,
  triggerAdminDailySettle,
} from '../../lib/dbService';
import {
  AdminRoleDefinition,
  FraudAlert,
  PremiumPlan,
  PremiumSubscription,
  PublisherAdUnit,
  RevenueReconciliationReport,
  TrafficAppeal,
  UserProfile,
  WalletTransaction,
  WebhookDeliveryLog,
} from '../../types';

interface ContactMessageItem {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: string;
  createdAt: string;
}

interface NetworkOverviewResponse {
  financialSummary: {
    totalPlatformProfit: number;
    totalAdSpend: number;
    totalPublisherEarnings: number;
    totalPromoGranted: number;
    pendingRefundsCount: number;
  };
  ledger: WalletTransaction[];
  adUnits: PublisherAdUnit[];
  fraudAlerts: FraudAlert[];
  appeals: TrafficAppeal[];
  roles: AdminRoleDefinition[];
  premiumPlans: PremiumPlan[];
  premiumSubscriptions: PremiumSubscription[];
  webhookLogs: WebhookDeliveryLog[];
  contactMessages: ContactMessageItem[];
}

interface AdminNetworkControlTabsProps {
  tab: 'finance_ledger' | 'fraud_appeals' | 'rbac_premium';
  adminToken?: string;
  users: UserProfile[];
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function AdminNetworkControlTabs({
  tab,
  adminToken,
  users,
  onRefresh,
  onNotify,
}: AdminNetworkControlTabsProps) {
  const { formatMoney } = useCurrency();
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [data, setData] = useState<NetworkOverviewResponse | null>(null);
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const mountedRef = useRef(true);
  const activeAbortRef = useRef<AbortController | null>(null);

  // Finance & Promo state
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<string>('all');
  const [promoUserId, setPromoUserId] = useState('');
  const [promoAmountUsd, setPromoAmountUsd] = useState('25');
  const [promoNote, setPromoNote] = useState('Bonus saldo kampanye dari Admin');
  const [promoBusy, setPromoBusy] = useState(false);
  const [refundBusyId, setRefundBusyId] = useState<string | null>(null);
  const [reconciliation, setReconciliation] = useState<RevenueReconciliationReport | null>(null);
  const [pgErrors, setPgErrors] = useState<any[]>([]);
  const [pipelineLogs, setPipelineLogs] = useState<any[]>([]);
  const [settlingDaily, setSettlingDaily] = useState(false);
  const [resolvingRevId, setResolvingRevId] = useState<string | null>(null);

  // Fraud & Appeals state
  const [appealDrafts, setAppealDrafts] = useState<
    Record<string, { adminNote: string; releaseUsd?: string }>
  >({});
  const [appealBusyId, setAppealBusyId] = useState<string | null>(null);
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [reconcilePreview, setReconcilePreview] = useState<{
    dryRun: boolean;
    scannedApprovedAppeals: number;
    affectedPublishers: number;
    staleAlertsCount: number;
    staleRevenueValidationsCount: number;
    stalePublisherScoresCount: number;
  } | null>(null);

  // RBAC Role editor state
  const [roleDrafts, setRoleDrafts] = useState<
    Record<string, { label: string; description: string; permissionsText: string }>
  >({});
  const [savingRoleId, setSavingRoleId] = useState<string | null>(null);

  // Premium Plan form state
  const [editingPlanId, setEditingPlanId] = useState<string>('');
  const [planTargetRole, setPlanTargetRole] = useState<'publisher' | 'advertiser'>('publisher');
  const [planName, setPlanName] = useState('');
  const [planDescription, setPlanDescription] = useState('');
  const [planPriceUsd, setPlanPriceUsd] = useState('19');
  const [planDurationDays, setPlanDurationDays] = useState('30');
  const [planFeaturesText, setPlanFeaturesText] = useState('');
  const [planRevBoost, setPlanRevBoost] = useState('5');
  const [planPriorityBoost, setPlanPriorityBoost] = useState('0');
  const [planEnabled, setPlanEnabled] = useState(true);
  const [savingPlan, setSavingPlan] = useState(false);
  const [deletingPlanId, setDeletingPlanId] = useState<string | null>(null);

  const buildAdminHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = {};
    if (adminToken) headers['x-admin-token'] = adminToken;
    const idToken = await resolveClientAuthToken(false);
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    return headers;
  }, [adminToken]);

  const loadOverview = useCallback(async () => {
    const headers = await buildAdminHeaders();
    if (!headers['x-admin-token'] && !headers.Authorization) {
      setLoadError('Sesi admin belum terautentikasi atau telah kedaluwarsa. Silakan masuk ulang atau klik Coba Lagi.');
      setLoading(false);
      return;
    }
    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;

    setLoading(true);
    setLoadError(null);
    try {
      const [json, recon, errs, pLogs] = await Promise.all([
        resilientFetchJson<NetworkOverviewResponse>('/api/admin/network-overview', {
          headers,
          dedupe: true,
          dedupeKey: `GET:/api/admin/network-overview:${tab}:${adminToken ? 'adm' : 'fb'}`,
          maxRetries: 2,
          signal: controller.signal,
          fallbackErrorMessage: 'Gagal memuat data jaringan admin.',
        }),
        tab === 'finance_ledger' ? fetchAdminRevenueReconciliation(20).catch(() => null) : Promise.resolve(null),
        tab === 'finance_ledger' ? fetchAdminPostgresErrors(25).catch(() => []) : Promise.resolve([]),
        tab === 'finance_ledger' ? fetchAdminAdPipelineLogs(40).catch(() => []) : Promise.resolve([]),
      ]);
      if (!mountedRef.current || controller.signal.aborted) return;
      setData(json);
      if (tab === 'finance_ledger') {
        setReconciliation(recon);
        setPgErrors(Array.isArray(errs) ? errs : []);
        setPipelineLogs(Array.isArray(pLogs) ? pLogs : []);
      }

      if (Array.isArray(json?.roles)) {
        const nextDrafts: Record<
          string,
          { label: string; description: string; permissionsText: string }
        > = {};
        for (const r of json.roles as AdminRoleDefinition[]) {
          nextDrafts[r.role] = {
            label: r.label || r.role,
            description: r.description || '',
            permissionsText: Array.isArray(r.permissions) ? r.permissions.join(', ') : '',
          };
        }
        setRoleDrafts(nextDrafts);
      }
    } catch (err: any) {
      if (isAbortError(err) || !mountedRef.current) return;
      const errMsg =
        err instanceof ResilientHttpError && err.isSessionExpired
          ? err.message
          : err?.message || 'Gagal memuat ringkasan kontrol jaringan.';
      setLoadError(errMsg);
      onNotifyRef.current('error', errMsg);
    } finally {
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [adminToken, buildAdminHeaders, tab]);

  useEffect(() => {
    mountedRef.current = true;
    void loadOverview();
    return () => {
      mountedRef.current = false;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
    };
  }, [loadOverview]);

  const userById = useMemo(() => {
    const m = new Map<string, UserProfile>();
    for (const u of users) m.set(u.uid, u);
    return m;
  }, [users]);

  const ledger = data?.ledger || [];
  const filteredLedger = useMemo(
    () =>
      ledgerTypeFilter === 'all'
        ? ledger
        : ledger.filter((t) => t.type === ledgerTypeFilter),
    [ledger, ledgerTypeFilter]
  );

  const pendingRefunds = useMemo(
    () => ledger.filter((t) => t.type === 'refund' && t.status === 'pending'),
    [ledger]
  );

  const exportLedgerHeaders = [
    'ID',
    'Waktu',
    'User',
    'Konteks',
    'Tipe',
    'Nominal (USD)',
    'Fee Platform (USD)',
    'Saldo Akhir (USD)',
    'Status',
    'Keterangan',
  ];

  const exportLedgerRows = useMemo(
    () =>
      filteredLedger.map((tx) => {
        const u = userById.get(tx.userId);
        return [
          tx.id,
          new Date(tx.createdAt).toLocaleString('id-ID'),
          u ? `@${u.username}` : tx.userId,
          tx.roleContext,
          tx.type,
          Number(tx.amountUsd || 0).toFixed(4),
          Number(tx.platformFeeUsd || 0).toFixed(4),
          Number(tx.balanceAfterUsd || 0).toFixed(4),
          tx.status,
          tx.description,
        ];
      }),
    [filteredLedger, userById]
  );

  const handleGrantPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(promoAmountUsd);
    if (!promoUserId.trim() || !Number.isFinite(num) || num <= 0) {
      onNotify('error', 'Pilih pengguna tujuan dan masukkan nominal kredit promo yang valid.');
      return;
    }
    setPromoBusy(true);
    try {
      const headers = await buildAdminHeaders();
      const resp = await fetch('/api/admin/promo-credit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          userId: promoUserId.trim(),
          amountUsd: num,
          note: promoNote.trim(),
        }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(json?.error || 'Gagal memberikan kredit promo.');
      onNotify('success', `Kredit promo $${num.toFixed(2)} berhasil diberikan.`);
      await Promise.all([loadOverview(), onRefresh()]);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memberikan kredit promo.');
    } finally {
      setPromoBusy(false);
    }
  };

  const handleReviewRefund = async (txId: string, decision: 'approved' | 'rejected') => {
    setRefundBusyId(txId);
    try {
      const headers = await buildAdminHeaders();
      const resp = await fetch(`/api/admin/refunds/${encodeURIComponent(txId)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ decision }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(json?.error || 'Gagal memproses permintaan refund.');
      onNotify(
        'success',
        decision === 'approved'
          ? 'Permintaan refund disetujui & ditandai selesai.'
          : 'Permintaan refund ditolak & saldo dikembalikan ke Advertiser.'
      );
      await Promise.all([loadOverview(), onRefresh()]);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memproses permintaan refund.');
    } finally {
      setRefundBusyId(null);
    }
  };

  const handleRunDailySettle = async () => {
    setSettlingDaily(true);
    try {
      const res = await triggerAdminDailySettle();
      onNotify(
        'success',
        `Daily settlement selesai: ${res?.releasedCount ?? 0} escrow dirilis, ${res?.rejectedCount ?? 0} ditolak.`
      );
      await Promise.all([loadOverview(), onRefresh()]);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menjalankan daily revenue settlement.');
    } finally {
      setSettlingDaily(false);
    }
  };

  const handleResolveEscrow = async (
    id: string,
    decision: 'validated' | 'rejected' | 'reversed'
  ) => {
    setResolvingRevId(id);
    try {
      await resolveAdminRevenueValidation(
        id,
        decision,
        decision === 'validated'
          ? 'Diverifikasi dan dirilis oleh Admin'
          : 'Ditolak / ditarik oleh Admin (Invalid Traffic)'
      );
      onNotify(
        'success',
        decision === 'validated'
          ? 'Pendapatan escrow dirilis ke Available Balance Publisher.'
          : 'Transaksi ditandai invalid & saldo disesuaikan.'
      );
      await Promise.all([loadOverview(), onRefresh()]);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memproses validasi escrow.');
    } finally {
      setResolvingRevId(null);
    }
  };

  const handleReviewAppeal = async (
    appeal: TrafficAppeal,
    decision: 'approved' | 'rejected'
  ) => {
    const heldCap = Math.max(0, Number(appeal.heldAmountUsd || 0));
    const draft = appealDrafts[appeal.id] || {
      adminNote: '',
      releaseUsd: heldCap > 0 ? String(heldCap) : '0',
    };
    const trimmedNote = (draft.adminNote || '').trim();

    if (decision === 'rejected' && trimmedNote.length < 5) {
      onNotify('error', 'Alasan penolakan banding wajib diisi (minimal 5 karakter).');
      return;
    }

    const rawRelease =
      draft.releaseUsd !== undefined ? draft.releaseUsd.trim() : String(heldCap);
    const parsedRelease = rawRelease === '' ? 0 : Number(rawRelease);

    if (decision === 'approved') {
      if (!Number.isFinite(parsedRelease) || parsedRelease < 0) {
        onNotify('error', 'Nominal pengembalian dana tidak valid.');
        return;
      }
      if (parsedRelease > heldCap + 0.000001) {
        onNotify(
          'error',
          `Nominal pengembalian tidak boleh melebihi dana ditahan (${heldCap.toFixed(6)} USD).`
        );
        return;
      }
    }

    setAppealBusyId(appeal.id);
    try {
      const headers = await buildAdminHeaders();
      const resp = await fetch(`/api/admin/appeals/${encodeURIComponent(appeal.id)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          decision,
          adminNote: trimmedNote,
          ...(decision === 'approved' ? { releaseUsd: parsedRelease } : {}),
        }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(json?.error || 'Gagal memproses banding trafik.');
      const refundedAmt = Number(json?.refundedUsd ?? json?.appeal?.refundedUsd ?? 0);
      const scoreGain = Number(json?.scoreDelta ?? json?.appeal?.scoreDelta ?? 0);
      const srcLabel = (json?.monetizationSource || appeal.monetizationSource) === 'shortlink' ? 'Shortlink' : 'Website';
      onNotify(
        'success',
        decision === 'approved'
          ? refundedAmt > 0
            ? `Banding ${srcLabel} disetujui · $${refundedAmt.toFixed(4)} dikembalikan ke saldo Publisher${scoreGain > 0 ? ` (+${scoreGain} skor)` : ''}.`
            : `Banding ${srcLabel} disetujui & skor kualitas trafik Publisher telah diperbarui${scoreGain > 0 ? ` (+${scoreGain})` : ''}.`
          : 'Banding trafik ditolak, dana tetap ditahan, dan alasan penolakan telah dikirim ke Publisher.'
      );
      await Promise.all([loadOverview(), onRefreshRef.current()]);
    } catch (err: any) {
      onNotifyRef.current('error', err?.message || 'Gagal memproses banding trafik.');
    } finally {
      setAppealBusyId(null);
    }
  };

  const handleLegacyReconcile = async (dryRun: boolean) => {
    setReconcileBusy(true);
    try {
      const headers = await buildAdminHeaders();
      const resp = await fetch('/api/admin/appeals/reconcile-legacy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ dryRun }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(json?.error || 'Gagal menjalankan rekonsiliasi banding lama.');
      setReconcilePreview({
        dryRun: Boolean(json?.dryRun),
        scannedApprovedAppeals: Number(json?.scannedApprovedAppeals || 0),
        affectedPublishers: Number(json?.affectedPublishers || 0),
        staleAlertsCount: Number(json?.staleAlertsCount || 0),
        staleRevenueValidationsCount: Number(json?.staleRevenueValidationsCount || 0),
        stalePublisherScoresCount: Number(json?.stalePublisherScoresCount || 0),
      });
      if (dryRun) {
        onNotifyRef.current(
          'info',
          `Preview selesai: ${json?.staleAlertsCount || 0} alert, ${json?.staleRevenueValidationsCount || 0} escrow, ${json?.stalePublisherScoresCount || 0} skor perlu disinkronkan.`
        );
      } else {
        onNotifyRef.current(
          'success',
          `Rekonsiliasi aman selesai: ${json?.staleAlertsCount || 0} alert, ${json?.staleRevenueValidationsCount || 0} escrow, dan ${json?.stalePublisherScoresCount || 0} skor diperbarui (tanpa refund ganda).`
        );
        await Promise.all([loadOverview(), onRefreshRef.current()]);
      }
    } catch (err: any) {
      onNotifyRef.current('error', err?.message || 'Gagal menjalankan rekonsiliasi banding lama.');
    } finally {
      setReconcileBusy(false);
    }
  };

  const handleDownloadExportZip = async () => {
    setDownloadingZip(true);
    try {
      const headers = await buildAdminHeaders();
      const resp = await fetch('/api/admin/export-zip', {
        method: 'GET',
        headers,
      });
      if (!resp.ok) {
        const errJson = await resp.json().catch(() => null);
        throw new Error(errJson?.error || 'Gagal mengunduh file export ZIP.');
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'shortlinku-appeal-recovery-v6-export.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      onNotifyRef.current('success', 'Unduhan shortlinku-appeal-recovery-v6-export.zip dimulai.');
    } catch (err: any) {
      onNotifyRef.current('error', err?.message || 'Gagal mengunduh file export ZIP.');
    } finally {
      setDownloadingZip(false);
    }
  };

  const handleSaveRole = async (roleKey: string) => {
    const draft = roleDrafts[roleKey];
    if (!draft) return;
    setSavingRoleId(roleKey);
    try {
      const headers = await buildAdminHeaders();
      const permissions = draft.permissionsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const resp = await fetch('/api/admin/roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          role: roleKey,
          label: draft.label.trim() || roleKey,
          description: draft.description.trim(),
          permissions,
        }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(json?.error || 'Gagal menyimpan definisi role.');
      onNotify('success', `Matriks permission role ${draft.label} berhasil diperbarui.`);
      await loadOverview();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan role.');
    } finally {
      setSavingRoleId(null);
    }
  };

  const resetPlanForm = () => {
    setEditingPlanId('');
    setPlanTargetRole('publisher');
    setPlanName('');
    setPlanDescription('');
    setPlanPriceUsd('19');
    setPlanDurationDays('30');
    setPlanFeaturesText('');
    setPlanRevBoost('5');
    setPlanPriorityBoost('0');
    setPlanEnabled(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planName.trim()) {
      onNotify('error', 'Nama paket premium wajib diisi.');
      return;
    }
    setSavingPlan(true);
    try {
      const headers = await buildAdminHeaders();
      const features = planFeaturesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const resp = await fetch('/api/admin/premium-plans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          id: editingPlanId || undefined,
          targetRole: planTargetRole,
          name: planName.trim(),
          description: planDescription.trim(),
          priceUsd: Number(planPriceUsd) || 10,
          durationDays: Number(planDurationDays) || 30,
          features,
          revenueShareBoostPct: Number(planRevBoost) || 0,
          adPriorityBoostPct: Number(planPriorityBoost) || 0,
          enabled: planEnabled,
        }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(json?.error || 'Gagal menyimpan paket premium.');
      onNotify('success', `Paket premium "${planName.trim()}" disimpan.`);
      resetPlanForm();
      await loadOverview();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan paket premium.');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleDeletePlan = async (planId: string) => {
    setDeletingPlanId(planId);
    try {
      const headers = await buildAdminHeaders();
      const resp = await fetch(`/api/admin/premium-plans/${encodeURIComponent(planId)}`, {
        method: 'DELETE',
        headers,
      });
      if (!resp.ok) throw new Error('Gagal menghapus paket premium.');
      onNotify('info', 'Paket premium dihapus.');
      await loadOverview();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus paket premium.');
    } finally {
      setDeletingPlanId(null);
    }
  };

  // --- TAB 1: FINANCE, WALLET LEDGER & REFUNDS ---
  if (tab === 'finance_ledger') {
    const sum = data?.financialSummary;
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              Finance, Wallet Ledger &amp; Refund Control
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Pantau profit platform, audit buku besar transaksi immutable, kelola antrean refund pengiklan, serta berikan kredit promo.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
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
              onClick={() => void loadOverview()}
              disabled={loading}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {/* 4 Financial KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">Net Platform Margin / Fee</p>
            <p className="text-xl font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
              {formatMoney(sum?.totalPlatformProfit ?? 0)}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">Total Advertiser Spend</p>
            <p className="text-xl font-bold font-mono text-blue-700 dark:text-blue-400 mt-1 tabular-nums">
              {formatMoney(sum?.totalAdSpend ?? 0)}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">Publisher Earnings Accrued</p>
            <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1 tabular-nums">
              {formatMoney(sum?.totalPublisherEarnings ?? 0)}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Promo Credit Granted · Pending Refunds
            </p>
            <p className="text-xl font-bold font-mono text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
              {formatMoney(sum?.totalPromoGranted ?? 0)} · {sum?.pendingRefundsCount ?? 0}
            </p>
          </div>
        </div>

        {/* Pending Refund Queue + Grant Promo Credit */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Antrean Persetujuan Refund Advertiser ({pendingRefunds.length})
              </h3>
            </div>
            {pendingRefunds.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tidak ada permintaan refund saldo iklan yang menunggu review.
              </p>
            ) : (
              <div className="space-y-3 max-h-80 overflow-y-auto">
                {pendingRefunds.map((tx) => {
                  const u = userById.get(tx.userId);
                  return (
                    <div
                      key={tx.id}
                      className="p-3.5 border border-slate-200 dark:border-slate-700 rounded-lg space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {u ? `${u.fullName} (@${u.username})` : tx.userId}
                        </span>
                        <span className="font-mono font-bold text-red-700 dark:text-red-400 tabular-nums">
                          {formatMoney(Math.abs(tx.amountUsd))}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">{tx.description}</p>
                      <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {tx.id} · {new Date(tx.createdAt).toLocaleString('id-ID')}
                      </p>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={refundBusyId === tx.id}
                          onClick={() => void handleReviewRefund(tx.id, 'approved')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-md font-semibold cursor-pointer disabled:opacity-60"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Setujui Refund</span>
                        </button>
                        <button
                          type="button"
                          disabled={refundBusyId === tx.id}
                          onClick={() => void handleReviewRefund(tx.id, 'rejected')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 rounded-md font-semibold cursor-pointer disabled:opacity-60"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Tolak &amp; Kembalikan Saldo</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <form
            onSubmit={handleGrantPromo}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Gift className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Berikan Kredit Promo / Voucher Iklan
              </h3>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Pilih Akun Advertiser / Publisher
                </label>
                <select
                  required
                  value={promoUserId}
                  onChange={(e) => setPromoUserId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg"
                >
                  <option value="">-- Pilih Pengguna --</option>
                  {users
                    .filter((u) => u.deletionStatus !== 'deleted')
                    .map((u) => (
                      <option key={u.uid} value={u.uid}>
                        @{u.username} · {u.role} ({u.email || u.uid})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nominal Kredit Promo (USD)
                </label>
                <input
                  type="number"
                  min="1"
                  step="0.5"
                  required
                  value={promoAmountUsd}
                  onChange={(e) => setPromoAmountUsd(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Catatan / Alasan Kredit Promo
                </label>
                <input
                  type="text"
                  value={promoNote}
                  onChange={(e) => setPromoNote(e.target.value)}
                  placeholder="Bonus saldo iklan"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={promoBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
              >
                <Gift className="w-3.5 h-3.5" />
                <span>{promoBusy ? 'Mengirim...' : 'Kirim Kredit Promo'}</span>
              </button>
            </div>
          </form>
        </div>

        {/* Immutable Wallet Ledger */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Immutable Wallet Ledger ({filteredLedger.length})
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Catatan transaksi kredit/debit seluruh ekosistem yang dapat diekspor untuk rekonsiliasi keuangan.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={ledgerTypeFilter}
                onChange={(e) => setLedgerTypeFilter(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
              >
                <option value="all">Semua Tipe</option>
                <option value="deposit">Deposit</option>
                <option value="ad_spend">Ad Spend</option>
                <option value="publisher_earning">Publisher Earning</option>
                <option value="payout">Payout</option>
                <option value="promo_credit">Promo Credit</option>
                <option value="refund">Refund</option>
                <option value="premium_purchase">Premium</option>
                <option value="invalid_deduction">Invalid Deduction</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  downloadCsvFile('shortlinku-wallet-ledger', exportLedgerHeaders, exportLedgerRows)
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadExcelFile(
                    'shortlinku-wallet-ledger',
                    'WalletLedger',
                    exportLedgerHeaders,
                    exportLedgerRows
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Excel</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportPrintablePdfReport(
                    'Laporan Wallet Ledger Shortlinku',
                    `Filter: ${ledgerTypeFilter} · Total ${filteredLedger.length} transaksi`,
                    exportLedgerHeaders,
                    exportLedgerRows
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
            </div>
          </div>
          {filteredLedger.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
              Belum ada catatan transaksi ledger untuk filter ini.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="py-2.5 px-4">Waktu &amp; ID</th>
                    <th className="py-2.5 px-4">Pengguna</th>
                    <th className="py-2.5 px-4">Tipe / Konteks</th>
                    <th className="py-2.5 px-4 text-right">Nominal</th>
                    <th className="py-2.5 px-4 text-right">Fee Platform</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Deskripsi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredLedger.slice(0, 120).map((tx) => {
                    const u = userById.get(tx.userId);
                    return (
                      <tr key={tx.id}>
                        <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-400">
                          <div>{new Date(tx.createdAt).toLocaleString('id-ID')}</div>
                          <div className="text-[10px] text-slate-400">{tx.id}</div>
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-white">
                          {u ? `@${u.username}` : tx.userId.slice(0, 12)}
                        </td>
                        <td className="py-2.5 px-4 font-mono uppercase">
                          {tx.type} · {tx.roleContext}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono font-bold tabular-nums ${
                            tx.amountUsd >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {tx.amountUsd >= 0 ? '+' : ''}
                          {formatMoney(tx.amountUsd)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {formatMoney(tx.platformFeeUsd || 0)}
                        </td>
                        <td className="py-2.5 px-4 font-mono uppercase font-semibold">
                          {tx.status}
                        </td>
                        <td className="py-2.5 px-4 max-w-[260px] truncate text-slate-600 dark:text-slate-300">
                          {tx.description}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* AdSense Revenue Reconciliation & Daily Settlement */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Revenue Reconciliation &amp; Daily Settlement Control
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Verifikasi kesesuaian Advertiser Spend = Publisher Net + Platform Fee, antrean escrow mencurigakan, dan batch rekonsiliasi harian.
              </p>
            </div>
            <button
              type="button"
              disabled={settlingDaily}
              onClick={() => void handleRunDailySettle()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${settlingDaily ? 'animate-spin' : ''}`} />
              <span>{settlingDaily ? 'Memproses Settlement...' : 'Run Daily Settlement Now'}</span>
            </button>
          </div>

          {reconciliation && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <p className="text-slate-500 dark:text-slate-400">Advertiser Spend</p>
                  <p className="font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5">
                    {formatMoney(reconciliation.parity.totalAdvertiserSpendUsd)}
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <p className="text-slate-500 dark:text-slate-400">Publisher Net</p>
                  <p className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {formatMoney(reconciliation.parity.totalPublisherNetUsd)}
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <p className="text-slate-500 dark:text-slate-400">Platform Fee</p>
                  <p className="font-mono tabular-nums font-bold text-blue-700 dark:text-blue-400 mt-0.5">
                    {formatMoney(reconciliation.parity.totalPlatformFeeUsd)}
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <p className="text-slate-500 dark:text-slate-400">Ledger Parity Diff</p>
                  <p
                    className={`font-mono tabular-nums font-bold mt-0.5 ${
                      reconciliation.parity.status === 'matched'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {formatMoney(reconciliation.parity.reconciliationDiffUsd)} ({reconciliation.parity.status})
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <p className="text-slate-500 dark:text-slate-400">Escrow Pending</p>
                  <p className="font-mono tabular-nums font-bold text-amber-700 dark:text-amber-400 mt-0.5">
                    {formatMoney(reconciliation.parity.escrowHeldUsd)} ({reconciliation.parity.pendingCount})
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <p className="text-slate-500 dark:text-slate-400">Invalid Reversed</p>
                  <p className="font-mono tabular-nums font-bold text-red-700 dark:text-red-400 mt-0.5">
                    {formatMoney(reconciliation.parity.invalidDeductedUsd)} ({reconciliation.parity.rejectedCount})
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white">
                    Pending Escrow Validations ({reconciliation.pendingEscrowItems.length})
                  </div>
                  {reconciliation.pendingEscrowItems.length === 0 ? (
                    <p className="p-4 text-xs text-slate-500 dark:text-slate-400">
                      Tidak ada transaksi escrow yang menunggu validasi manual.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto text-xs">
                      {reconciliation.pendingEscrowItems.map((rv) => (
                        <div key={rv.id} className="p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              @{rv.publisherUsername || rv.publisherId?.slice(0, 10)} · {rv.sourceType}
                            </span>
                            <span className="font-mono tabular-nums font-bold text-amber-700 dark:text-amber-400">
                              {formatMoney(rv.publisherAmountUsd)} (Risk {rv.riskScore})
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {rv.campaignName || rv.campaignId || '-'} · {rv.reason || 'Suspicious traffic escrow'}
                          </p>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={resolvingRevId === rv.id}
                              onClick={() => void handleResolveEscrow(rv.id, 'validated')}
                              className="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                            >
                              Validate &amp; Release
                            </button>
                            <button
                              type="button"
                              disabled={resolvingRevId === rv.id}
                              onClick={() => void handleResolveEscrow(rv.id, 'rejected')}
                              className="px-2.5 py-1 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 rounded text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                            >
                              Reject / Reverse
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white">
                    Recent Daily Settlement Batches ({reconciliation.batches.length})
                  </div>
                  {reconciliation.batches.length === 0 ? (
                    <p className="p-4 text-xs text-slate-500 dark:text-slate-400">
                      Belum ada batch settlement harian yang dijalankan.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto text-xs">
                      {reconciliation.batches.map((b) => (
                        <div key={b.id} className="p-3.5 flex items-center justify-between gap-2">
                          <div>
                            <p className="font-mono font-bold text-slate-900 dark:text-white">
                              {b.batch_date} · {b.status}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                              Rel: {b.released_count} · Rej: {b.rejected_count} · Val: {b.validated_count}
                            </p>
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            <p className="font-bold text-emerald-700 dark:text-emerald-400">
                              {formatMoney(Number(b.publisher_net_usd || 0))}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              Diff {formatMoney(Number(b.reconciliation_diff_usd || 0))}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Neon Postgres Error Logs & Ad Pipeline Execution Traces */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Ad Pipeline Stage Traces ({pipelineLogs.length})
              </h3>
              <span className="text-[11px] font-mono text-slate-400">Request → Serve → Render → Impression → Credit</span>
            </div>
            {pipelineLogs.length === 0 ? (
              <p className="p-5 text-xs text-slate-500 dark:text-slate-400">Belum ada jejak pipeline tercatat.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto text-xs">
                {pipelineLogs.slice(0, 30).map((log: any) => (
                  <div key={log.id} className="p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono font-semibold text-slate-900 dark:text-white truncate">
                        {log.stage} · {log.status}
                      </p>
                      <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        unit={log.ad_unit_id || '-'} · cmp={log.campaign_id || '-'} · {log.detail || ''}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                      {log.created_at ? new Date(log.created_at).toLocaleTimeString('id-ID') : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Neon PostgreSQL Error Diagnostics ({pgErrors.length})
              </h3>
              <span className="text-[11px] font-mono text-slate-400">Auto-healed &amp; surfaced errors</span>
            </div>
            {pgErrors.length === 0 ? (
              <p className="p-5 text-xs text-emerald-700 dark:text-emerald-400">
                Tidak ada error PostgreSQL tercatat — seluruh tabel dan transaksi berjalan normal.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto text-xs">
                {pgErrors.slice(0, 25).map((er: any) => (
                  <div key={er.id} className="p-3 space-y-1">
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-bold text-red-700 dark:text-red-400">
                        [{er.pg_code || 'ERR'}] {er.operation}
                      </span>
                      <span className="text-[10px] text-slate-400 tabular-nums">
                        {er.created_at ? new Date(er.created_at).toLocaleString('id-ID') : ''}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate">{er.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- TAB 2: FRAUD SHIELD, TRAFFIC APPEALS & PUBLISHER AD UNITS ---
  if (tab === 'fraud_appeals') {
    const fraudAlerts = data?.fraudAlerts || [];
    const appeals = data?.appeals || [];
    const adUnits = data?.adUnits || [];

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              Fraud Shield, Traffic Appeals &amp; Ad Units Monitor
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Tinjau anomali invalid traffic, proses pengajuan banding publisher, dan pantau performa unit iklan jaringan.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadExportZip()}
              disabled={downloadingZip}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 text-xs font-semibold rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-950/50 cursor-pointer disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloadingZip ? 'Menyiapkan ZIP...' : 'Download ZIP'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLegacyReconcile(true)}
              disabled={reconcileBusy || loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 text-xs font-semibold rounded-lg hover:bg-amber-100 dark:hover:bg-amber-950/50 cursor-pointer disabled:opacity-60"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>{reconcileBusy ? 'Memeriksa...' : 'Preview Rekonsiliasi Lama'}</span>
            </button>
            <button
              type="button"
              onClick={() => void loadOverview()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh Data</span>
            </button>
          </div>
        </div>

        {reconcilePreview && (
          <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="font-bold">
                {reconcilePreview.dryRun ? 'Hasil Preview Rekonsiliasi Aman (Dry-Run)' : 'Rekonsiliasi Aman Selesai'}
              </p>
              <p className="font-mono tabular-nums text-[11px]">
                Dipindai: {reconcilePreview.scannedApprovedAppeals} banding disetujui · {reconcilePreview.staleAlertsCount} alert tertahan · {reconcilePreview.staleRevenueValidationsCount} validasi escrow tertunda · {reconcilePreview.stalePublisherScoresCount} skor perlu sinkronisasi
              </p>
            </div>
            {reconcilePreview.dryRun &&
              (reconcilePreview.staleAlertsCount > 0 ||
                reconcilePreview.staleRevenueValidationsCount > 0 ||
                reconcilePreview.stalePublisherScoresCount > 0) && (
                <button
                  type="button"
                  disabled={reconcileBusy}
                  onClick={() => void handleLegacyReconcile(false)}
                  className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {reconcileBusy ? 'Menyinkronkan...' : 'Jalankan Rekonsiliasi Aman'}
                </button>
              )}
          </div>
        )}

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
              onClick={() => void loadOverview()}
              disabled={loading}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {/* Traffic Appeals Queue */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Pengajuan Banding Invalid Traffic ({appeals.length})
              </h3>
            </div>
            <span className="text-xs font-mono text-amber-700 dark:text-amber-400 font-semibold tabular-nums">
              {appeals.filter((a) => a.status === 'pending').length} Menunggu Peninjauan
            </span>
          </div>
          {appeals.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Belum ada banding trafik yang masuk dari publisher.
            </p>
          ) : (
            <div className="space-y-4">
              {appeals.map((a) => {
                const heldCap = Math.max(0, Number(a.heldAmountUsd || 0));
                const draft = appealDrafts[a.id] || {
                  adminNote: a.adminNote || '',
                  releaseUsd: heldCap > 0 ? String(heldCap) : '0',
                };
                const releasePreview =
                  draft.releaseUsd !== undefined && draft.releaseUsd.trim() !== ''
                    ? Number(draft.releaseUsd)
                    : heldCap;
                const remainingPreview =
                  Number.isFinite(releasePreview) && releasePreview >= 0 && releasePreview <= heldCap
                    ? Math.max(0, heldCap - releasePreview)
                    : 0;
                const safeEvidenceUrl = (() => {
                  if (!a.evidenceUrl) return null;
                  try {
                    const parsed = new URL(a.evidenceUrl.trim());
                    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
                      ? parsed.toString()
                      : null;
                  } catch {
                    return null;
                  }
                })();
                const statusMeta =
                  a.status === 'approved'
                    ? {
                        label: 'Banding Disetujui',
                        cls: 'text-emerald-700 dark:text-emerald-400',
                        icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
                      }
                    : a.status === 'rejected'
                    ? {
                        label: 'Banding Ditolak',
                        cls: 'text-red-700 dark:text-red-400',
                        icon: <XCircle className="w-3.5 h-3.5 shrink-0" />,
                      }
                    : {
                        label: 'Menunggu Peninjauan',
                        cls: 'text-amber-700 dark:text-amber-400',
                        icon: <Clock className="w-3.5 h-3.5 shrink-0" />,
                      };

                return (
                  <div
                    key={a.id}
                    className="p-4 border border-slate-200 dark:border-slate-700 rounded-xl space-y-3 text-xs bg-slate-50/40 dark:bg-slate-800/30"
                  >
                    {/* Header: Publisher + Status */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-slate-700/80">
                      <div className="space-y-0.5">
                        <p className="font-bold text-slate-900 dark:text-white text-sm">
                          {a.fullName || a.username || a.userId}
                          {a.username && a.fullName ? (
                            <span className="ml-1.5 text-xs font-normal text-slate-500 dark:text-slate-400">
                              (@{a.username})
                            </span>
                          ) : null}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          Publisher ID: {a.userId}
                          {' · '}
                          <span className="font-sans font-semibold text-slate-700 dark:text-slate-200">
                            {a.monetizationSource === 'shortlink' ? 'Shortlink Monetization' : 'Website Monetization'}
                          </span>
                          {a.fraudAlertId ? ` · Deteksi: ${a.fraudAlertId}` : ''}
                          {a.websiteDomain ? ` · ${a.websiteDomain}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-col sm:items-end gap-0.5 shrink-0">
                        <span className={`inline-flex items-center gap-1.5 font-semibold ${statusMeta.cls}`}>
                          {statusMeta.icon}
                          <span>{statusMeta.label}</span>
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {new Date(a.createdAt).toLocaleString('id-ID')}
                        </span>
                      </div>
                    </div>

                    {/* Incident Metrics */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">
                          Jenis Pelanggaran
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {a.violationType || 'Invalid Traffic'}
                          {a.severity ? ` (${a.severity.toUpperCase()})` : ''}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">
                          Dana Ditahan
                        </span>
                        <span className="font-mono font-bold tabular-nums text-amber-700 dark:text-amber-400">
                          {formatMoney(heldCap)}
                          {heldCap > 0 ? (
                            <span className="ml-1 font-normal text-slate-500 dark:text-slate-400">
                              (${heldCap.toFixed(2)} USD)
                            </span>
                          ) : null}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">
                          Bobot Skor Pelanggaran
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                          {a.penaltyWeight ? `+${a.penaltyWeight} poin saat disetujui` : 'Sesuai bobot alert'}
                        </span>
                      </div>
                    </div>

                    {/* Reason & Supporting Evidence */}
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Alasan Banding Publisher
                      </p>
                      <p className="text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                        {a.message}
                      </p>
                      {(safeEvidenceUrl || a.evidenceNote) && (
                        <div className="pt-1 space-y-1 text-[11px]">
                          {safeEvidenceUrl && (
                            <a
                              href={safeEvidenceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline font-medium break-all"
                            >
                              <ExternalLink className="w-3 h-3 shrink-0" />
                              <span>{safeEvidenceUrl}</span>
                            </a>
                          )}
                          {a.evidenceNote && (
                            <p className="text-slate-600 dark:text-slate-400">
                              Catatan bukti: {a.evidenceNote}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Action Area (Only Pending) vs Recorded Decision */}
                    {a.status === 'pending' ? (
                      <div className="pt-3 border-t border-slate-200/80 dark:border-slate-700/80 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                              Catatan Keputusan / Alasan Penolakan Admin
                            </label>
                            <input
                              type="text"
                              value={draft.adminNote}
                              onChange={(e) =>
                                setAppealDrafts({
                                  ...appealDrafts,
                                  [a.id]: { ...draft, adminNote: e.target.value },
                                })
                              }
                              placeholder="Wajib diisi bila menolak banding (min. 5 karakter)..."
                              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                              Dana Dikembalikan (USD)
                            </label>
                            <input
                              type="number"
                              min="0"
                              max={heldCap > 0 ? heldCap : undefined}
                              step="0.000001"
                              value={draft.releaseUsd ?? (heldCap > 0 ? String(heldCap) : '0')}
                              onChange={(e) =>
                                setAppealDrafts({
                                  ...appealDrafts,
                                  [a.id]: { ...draft, releaseUsd: e.target.value },
                                })
                              }
                              placeholder={heldCap > 0 && heldCap < 0.01 ? heldCap.toFixed(6) : heldCap.toFixed(2)}
                              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg font-mono text-xs tabular-nums"
                            />
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                              Cap ditahan: ${heldCap > 0 && heldCap < 0.01 ? heldCap.toFixed(6) : heldCap.toFixed(4)}
                              {Number((a as any).remainingPenaltyWeight || 0) > 0
                                ? ` · Penalti pulih: +${Number((a as any).remainingPenaltyWeight)}`
                                : ''}
                            </p>
                            {heldCap > 0 && remainingPreview > 0 && (
                              <p className="text-[10px] text-amber-700 dark:text-amber-400 mt-0.5 font-mono tabular-nums">
                                Sisa tetap ditahan: ${remainingPreview < 0.01 ? remainingPreview.toFixed(6) : remainingPreview.toFixed(4)} USD
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={appealBusyId === a.id}
                            onClick={() => void handleReviewAppeal(a, 'approved')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-60"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              {appealBusyId === a.id ? 'Memproses...' : 'Setujui Banding'}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={appealBusyId === a.id}
                            onClick={() => void handleReviewAppeal(a, 'rejected')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-red-300 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg font-semibold cursor-pointer disabled:opacity-60"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Tolak Banding</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="pt-3 border-t border-slate-200/80 dark:border-slate-700/80 space-y-1.5 text-[11px]">
                        <p className="font-semibold text-slate-700 dark:text-slate-200">
                          Keputusan Tercatat ({a.reviewedBy || 'Admin'})
                          {a.reviewedAt ? (
                            <span className="ml-1.5 font-mono font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                              · {new Date(a.reviewedAt).toLocaleString('id-ID')}
                            </span>
                          ) : null}
                        </p>
                        {a.adminNote && (
                          <p
                            className={
                              a.status === 'rejected'
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-slate-600 dark:text-slate-300'
                            }
                          >
                            Catatan: {a.adminNote}
                          </p>
                        )}
                        {a.status === 'approved' && (
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums pt-0.5">
                            {typeof a.scoreDelta === 'number' && a.scoreDelta > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-400 font-semibold">
                                <ArrowUpRight className="w-3.5 h-3.5" />
                                Skor: {a.scoreBefore ?? '-'} → {a.scoreAfter ?? '-'} (+{a.scoreDelta})
                              </span>
                            )}
                            {a.monetizationSource === 'shortlink' &&
                              typeof a.shortlinkScoreAfter === 'number' && (
                                <span className="text-blue-700 dark:text-blue-400">
                                  Shortlink: {a.shortlinkScoreBefore ?? '-'} → {a.shortlinkScoreAfter}
                                </span>
                              )}
                            {a.monetizationSource !== 'shortlink' &&
                              typeof a.websiteScoreAfter === 'number' && (
                                <span className="text-blue-700 dark:text-blue-400">
                                  Website: {a.websiteScoreBefore ?? '-'} → {a.websiteScoreAfter}
                                </span>
                              )}
                            {Number(a.refundedUsd || 0) > 0 && (
                              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                Dikembalikan: {formatMoney(Number(a.refundedUsd || 0))}
                              </span>
                            )}
                            {Number(a.remainingHeldUsd || 0) > 0 && (
                              <span className="text-amber-700 dark:text-amber-400">
                                Sisa Ditahan: {formatMoney(Number(a.remainingHeldUsd || 0))}
                              </span>
                            )}
                            {a.refundTxId && (
                              <span className="text-slate-500 dark:text-slate-400">
                                TX: {a.refundTxId}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Fraud Alerts Table */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-bold text-sm text-slate-900 dark:text-white">
            Peringatan Fraud &amp; Invalid Traffic ({fraudAlerts.length})
          </div>
          {fraudAlerts.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
              Tidak ada insiden invalid traffic / klik bot yang tercatat.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="py-2.5 px-4">Waktu</th>
                    <th className="py-2.5 px-4">User</th>
                    <th className="py-2.5 px-4">Severity / Score</th>
                    <th className="py-2.5 px-4">Alasan</th>
                    <th className="py-2.5 px-4 text-right">Dana Ditahan</th>
                    <th className="py-2.5 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {fraudAlerts.map((f) => (
                    <tr key={f.id}>
                      <td className="py-2.5 px-4 font-mono tabular-nums">
                        {new Date(f.createdAt).toLocaleString('id-ID')}
                      </td>
                      <td className="py-2.5 px-4 font-medium">
                        @{f.targetUsername || f.targetUserId.slice(0, 10)} · {f.country || '-'}
                      </td>
                      <td className="py-2.5 px-4 font-mono uppercase">
                        {f.severity} · {f.qualityScore}/100
                      </td>
                      <td className="py-2.5 px-4 max-w-[260px] truncate">{f.reason}</td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums text-red-700 dark:text-red-400">
                        {formatMoney(f.heldAmountUsd || 0)}
                      </td>
                      <td className="py-2.5 px-4 font-mono uppercase">{f.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Publisher Ad Units Monitor */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-bold text-sm text-slate-900 dark:text-white">
            Monitor Unit Iklan Publisher ({adUnits.length})
          </div>
          {adUnits.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
              Belum ada unit iklan AdSense-style yang dibuat oleh publisher.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="py-2.5 px-4">Nama Unit</th>
                    <th className="py-2.5 px-4">Domain / Owner</th>
                    <th className="py-2.5 px-4">Format &amp; Ukuran</th>
                    <th className="py-2.5 px-4 text-right">Impressions</th>
                    <th className="py-2.5 px-4 text-right">Clicks / Fill</th>
                    <th className="py-2.5 px-4 text-right">Earnings</th>
                    <th className="py-2.5 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {adUnits.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-white">
                        {u.name}
                      </td>
                      <td className="py-2.5 px-4 font-mono">
                        {u.websiteDomain} · {u.userId.slice(0, 8)}
                      </td>
                      <td className="py-2.5 px-4 font-mono uppercase">
                        {u.format} ({u.size})
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {u.impressions.toLocaleString()} ({u.validImpressions.toLocaleString()} valid)
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {u.clicks} · {u.fillRatePct}%
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatMoney(u.earningsUsd || 0)}
                      </td>
                      <td className="py-2.5 px-4 font-mono uppercase">{u.status}</td>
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

  // --- TAB 3: RBAC ROLES, PREMIUM PLANS, WEBHOOK LOGS & CONTACT INBOX ---
  const roles = data?.roles || [];
  const plans = data?.premiumPlans || [];
  const subscriptions = data?.premiumSubscriptions || [];
  const webhookLogs = data?.webhookLogs || [];
  const contactMessages = data?.contactMessages || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            RBAC Roles, Premium Plans, Webhooks &amp; Inbox
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Kelola matriks izin 8 role Admin, paket keanggotaan Premium, log pengiriman Webhook, serta pesan kontak publik.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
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
            onClick={() => void loadOverview()}
            disabled={loading}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* 8-Role RBAC Matrix */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Matriks Hak Akses 8 Role Admin (RBAC)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Atur daftar izin (pisahkan dengan koma) untuk masing-masing sub-role administrator platform.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {roles.map((r) => {
            const draft = roleDrafts[r.role] || {
              label: r.label,
              description: r.description,
              permissionsText: r.permissions.join(', '),
            };
            return (
              <div
                key={r.role}
                className="p-4 border border-slate-200 dark:border-slate-700 rounded-xl space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-blue-700 dark:text-blue-400">
                    {r.role}
                  </span>
                  <button
                    type="button"
                    disabled={savingRoleId === r.role}
                    onClick={() => void handleSaveRole(r.role)}
                    className="px-3 py-1 bg-slate-900 dark:bg-blue-700 text-white rounded-md font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {savingRoleId === r.role ? 'Menyimpan...' : 'Simpan Role'}
                  </button>
                </div>
                <input
                  type="text"
                  value={draft.label}
                  onChange={(e) =>
                    setRoleDrafts({
                      ...roleDrafts,
                      [r.role]: { ...draft, label: e.target.value },
                    })
                  }
                  placeholder="Label Role"
                  className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg font-semibold"
                />
                <input
                  type="text"
                  value={draft.description}
                  onChange={(e) =>
                    setRoleDrafts({
                      ...roleDrafts,
                      [r.role]: { ...draft, description: e.target.value },
                    })
                  }
                  placeholder="Deskripsi tanggung jawab role"
                  className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
                />
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Permissions (pisahkan koma)
                  </label>
                  <input
                    type="text"
                    value={draft.permissionsText}
                    onChange={(e) =>
                      setRoleDrafts({
                        ...roleDrafts,
                        [r.role]: { ...draft, permissionsText: e.target.value },
                      })
                    }
                    className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg font-mono text-[11px]"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Premium Membership Plans CRUD */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <form
          onSubmit={handleSavePlan}
          className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              <span>{editingPlanId ? 'Edit Paket Premium' : 'Tambah Paket Premium'}</span>
            </h3>
            {editingPlanId && (
              <button
                type="button"
                onClick={resetPlanForm}
                className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-medium mb-1">Target Role</label>
              <select
                value={planTargetRole}
                onChange={(e) =>
                  setPlanTargetRole(e.target.value === 'advertiser' ? 'advertiser' : 'publisher')
                }
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              >
                <option value="publisher">Publisher</option>
                <option value="advertiser">Advertiser</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Nama Paket</label>
              <input
                type="text"
                required
                value={planName}
                onChange={(e) => setPlanName(e.target.value)}
                placeholder="Publisher Pro"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1">Deskripsi</label>
            <input
              type="text"
              value={planDescription}
              onChange={(e) => setPlanDescription(e.target.value)}
              placeholder="Manfaat utama paket premium"
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-medium mb-1">Harga (USD)</label>
              <input
                type="number"
                min="1"
                step="0.5"
                value={planPriceUsd}
                onChange={(e) => setPlanPriceUsd(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Durasi (Hari)</label>
              <input
                type="number"
                min="1"
                value={planDurationDays}
                onChange={(e) => setPlanDurationDays(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-medium mb-1">Boost Rev Share (%)</label>
              <input
                type="number"
                min="0"
                step="1"
                value={planRevBoost}
                onChange={(e) => setPlanRevBoost(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Boost Ad Priority (%)</label>
              <input
                type="number"
                min="0"
                step="1"
                value={planPriorityBoost}
                onChange={(e) => setPlanPriorityBoost(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1">Daftar Fitur (1 per baris)</label>
            <textarea
              rows={3}
              value={planFeaturesText}
              onChange={(e) => setPlanFeaturesText(e.target.value)}
              placeholder={'Tambahan +5% Revenue Share\nPrioritas Review Domain'}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            />
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={planEnabled}
              onChange={(e) => setPlanEnabled(e.target.checked)}
            />
            <span>Aktifkan Paket untuk Pembelian Pengguna</span>
          </label>

          <button
            type="submit"
            disabled={savingPlan}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-60"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{savingPlan ? 'Menyimpan...' : editingPlanId ? 'Perbarui Paket' : 'Buat Paket'}</span>
          </button>
        </form>

        <div className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Daftar Paket Premium ({plans.length}) · Pelanggan Aktif ({subscriptions.length})
            </h3>
          </div>
          {plans.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">Belum ada paket premium.</p>
          ) : (
            <div className="space-y-3">
              {plans.map((p) => (
                <div
                  key={p.id}
                  className="p-4 border border-slate-200 dark:border-slate-700 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="font-bold text-slate-900 dark:text-white">
                      {p.name} ·{' '}
                      <span className="font-mono uppercase text-blue-700 dark:text-blue-400">
                        {p.targetRole}
                      </span>{' '}
                      ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatMoney(p.priceUsd)}/{p.durationDays}h
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{p.description}</p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      RevBoost: +{p.revenueShareBoostPct || 0}% · PriorityBoost: +
                      {p.adPriorityBoostPct || 0}% · Status: {p.enabled ? 'AKTIF' : 'NONAKTIF'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPlanId(p.id);
                        setPlanTargetRole(p.targetRole);
                        setPlanName(p.name);
                        setPlanDescription(p.description);
                        setPlanPriceUsd(String(p.priceUsd));
                        setPlanDurationDays(String(p.durationDays));
                        setPlanFeaturesText((p.features || []).join('\n'));
                        setPlanRevBoost(String(p.revenueShareBoostPct || 0));
                        setPlanPriorityBoost(String(p.adPriorityBoostPct || 0));
                        setPlanEnabled(Boolean(p.enabled));
                      }}
                      className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-md font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={deletingPlanId === p.id}
                      onClick={() => void handleDeletePlan(p.id)}
                      className="p-1.5 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 rounded-md cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Webhook Delivery Logs & Public Contact Messages */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
            <Webhook className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <span>Webhook Delivery Logs ({webhookLogs.length})</span>
          </div>
          {webhookLogs.length === 0 ? (
            <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
              Belum ada pengiriman webhook tercatat.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto text-xs">
              {webhookLogs.map((w) => (
                <div key={w.id} className="p-3.5 space-y-1">
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-bold text-slate-900 dark:text-white">{w.event}</span>
                    <span
                      className={
                        w.success
                          ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                          : 'text-red-700 dark:text-red-400 font-bold'
                      }
                    >
                      HTTP {w.statusCode} · {w.responseTimeMs}ms
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {w.targetUrl}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-bold text-sm text-slate-900 dark:text-white">
            Pesan Kontak Publik ({contactMessages.length})
          </div>
          {contactMessages.length === 0 ? (
            <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
              Belum ada pesan masuk dari halaman Contact.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto text-xs">
              {contactMessages.map((m) => (
                <div key={m.id} className="p-3.5 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 dark:text-white">{m.subject}</span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {new Date(m.createdAt).toLocaleString('id-ID')}
                    </span>
                  </div>
                  <p className="text-[11px] text-blue-700 dark:text-blue-400 font-mono">
                    {m.name} · {m.email}
                  </p>
                  <p className="text-slate-600 dark:text-slate-300">{m.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
