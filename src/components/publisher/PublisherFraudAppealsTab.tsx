import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  MoreVertical,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Wallet,
  X,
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
  AppealRefundRecord,
  FraudAlert,
  TrafficAppeal,
  Website,
} from '../../types';

interface PublisherFraudAppealsTabProps {
  websites: Website[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onBalanceRefresh?: () => void;
  syncNonce?: number;
}

function getSafeHttpUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function formatDateTimeId(value?: string): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getAlertStatusMeta(alert: FraudAlert): {
  label: string;
  colorClass: string;
  icon: React.ReactNode;
} {
  if (alert.activeAppealStatus === 'pending' || alert.status === 'appealed') {
    return {
      label: 'Menunggu Peninjauan Admin',
      colorClass: 'text-amber-700 dark:text-amber-400',
      icon: <Clock className="w-3.5 h-3.5 shrink-0" />,
    };
  }
  if (alert.status === 'partially_approved' && Number(alert.remainingHeldUsd ?? alert.heldAmountUsd ?? 0) > 0) {
    return {
      label: 'Disetujui Sebagian',
      colorClass: 'text-blue-700 dark:text-blue-400',
      icon: <Clock className="w-3.5 h-3.5 shrink-0" />,
    };
  }
  if (alert.activeAppealStatus === 'approved' || alert.status === 'approved' || alert.status === 'resolved') {
    return {
      label: 'Banding Disetujui',
      colorClass: 'text-emerald-700 dark:text-emerald-400',
      icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
    };
  }
  if (alert.activeAppealStatus === 'rejected' || alert.status === 'rejected') {
    return {
      label: 'Banding Ditolak',
      colorClass: 'text-red-700 dark:text-red-400',
      icon: <XCircle className="w-3.5 h-3.5 shrink-0" />,
    };
  }
  if (alert.status === 'investigating') {
    return {
      label: 'Dalam Pemeriksaan',
      colorClass: 'text-amber-700 dark:text-amber-400',
      icon: <Clock className="w-3.5 h-3.5 shrink-0" />,
    };
  }
  return {
    label: 'Perlu Peninjauan',
    colorClass: 'text-red-700 dark:text-red-400',
    icon: <AlertTriangle className="w-3.5 h-3.5 shrink-0" />,
  };
}

function getAppealStatusMeta(status: TrafficAppeal['status']): {
  label: string;
  colorClass: string;
  icon: React.ReactNode;
} {
  if (status === 'approved') {
    return {
      label: 'Banding Disetujui',
      colorClass: 'text-emerald-700 dark:text-emerald-400',
      icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
    };
  }
  if (status === 'rejected') {
    return {
      label: 'Banding Ditolak',
      colorClass: 'text-red-700 dark:text-red-400',
      icon: <XCircle className="w-3.5 h-3.5 shrink-0" />,
    };
  }
  return {
    label: 'Menunggu Peninjauan',
    colorClass: 'text-amber-700 dark:text-amber-400',
    icon: <Clock className="w-3.5 h-3.5 shrink-0" />,
  };
}

export function PublisherFraudAppealsTab({
  websites: _websites,
  onNotify,
  onBalanceRefresh,
  syncNonce = 0,
}: PublisherFraudAppealsTabProps) {
  const { formatMoney } = useCurrency();
  const [qualityScore, setQualityScore] = useState<number>(100);
  const [shortlinkScore, setShortlinkScore] = useState<number>(100);
  const [websiteScore, setWebsiteScore] = useState<number>(100);
  const [availableBalanceUsd, setAvailableBalanceUsd] = useState<number | null>(null);
  const [lastApprovedDelta, setLastApprovedDelta] = useState<number>(0);
  const [scoreStatus, setScoreStatus] = useState<string>('Stabil');
  const [trafficStatus, setTrafficStatus] = useState<string>('Aman');
  const [restoredPointsTotal, setRestoredPointsTotal] = useState<number>(0);
  const [scoreSaturated, setScoreSaturated] = useState<boolean>(false);
  const [totalHeldUsd, setTotalHeldUsd] = useState<number>(0);
  const [totalRefundedUsd, setTotalRefundedUsd] = useState<number>(0);
  const [alerts, setAlerts] = useState<FraudAlert[]>([]);
  const [appeals, setAppeals] = useState<TrafficAppeal[]>([]);
  const [refunds, setRefunds] = useState<AppealRefundRecord[]>([]);
  const [scoreRecoveryHistory, setScoreRecoveryHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);

  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const onBalanceRefreshRef = useRef(onBalanceRefresh);
  onBalanceRefreshRef.current = onBalanceRefresh;
  const mountedRef = useRef(true);
  const activeAbortRef = useRef<AbortController | null>(null);

  // Dropdown action menu state
  const [openMenuAlertId, setOpenMenuAlertId] = useState<string | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  // Modal state
  const [selectedAlert, setSelectedAlert] = useState<FraudAlert | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [evidenceNote, setEvidenceNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async (opts?: { manual?: boolean }) => {
    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;

    if (opts?.manual) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setLoadError(null);

    try {
      const data = await resilientFetchJson<any>('/api/publisher/fraud-appeals', {
        withUserAuth: true,
        dedupe: true,
        dedupeKey: 'GET:/api/publisher/fraud-appeals',
        maxRetries: 2,
        signal: controller.signal,
        fallbackErrorMessage: 'Gagal memuat data kualitas trafik.',
      });
      if (!mountedRef.current || controller.signal.aborted) return;

      setQualityScore(Number(data?.combinedScore ?? data?.qualityScore ?? 100));
      setShortlinkScore(Number(data?.shortlinkScore ?? 100));
      setWebsiteScore(Number(data?.websiteScore ?? 100));
      setAvailableBalanceUsd(
        data?.availableBalanceUsd !== undefined ? Number(data.availableBalanceUsd) : null
      );
      setLastApprovedDelta(Number(data?.lastApprovedDelta ?? 0));
      setScoreStatus(String(data?.scoreStatus || 'Stabil'));
      setTrafficStatus(String(data?.trafficStatus || 'Aman'));
      setRestoredPointsTotal(Number(data?.restoredPointsTotal ?? 0));
      setScoreSaturated(Boolean(data?.scoreSaturated));
      setTotalHeldUsd(Number(data?.totalHeldUsd ?? 0));
      setTotalRefundedUsd(Number(data?.totalRefundedUsd ?? 0));
      setAlerts(Array.isArray(data?.alerts) ? data.alerts : []);
      setAppeals(Array.isArray(data?.appeals) ? data.appeals : []);
      setRefunds(Array.isArray(data?.refunds) ? data.refunds : []);
      setScoreRecoveryHistory(
        Array.isArray(data?.scoreRecoveryHistory) ? data.scoreRecoveryHistory : []
      );
      setHasLoadedOnce(true);
    } catch (err: any) {
      if (isAbortError(err) || !mountedRef.current) return;
      const errMsg =
        err instanceof ResilientHttpError && err.isSessionExpired
          ? err.message
          : err?.message || 'Gagal memuat data kualitas trafik.';
      setLoadError(errMsg);
    } finally {
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadData();
    return () => {
      mountedRef.current = false;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
    };
  }, [loadData]);

  // Single debounced refresh only when server pushes a fraud/wallet approval update
  const prevSyncNonceRef = useRef(syncNonce);
  useEffect(() => {
    if (syncNonce !== prevSyncNonceRef.current) {
      prevSyncNonceRef.current = syncNonce;
      if (hasLoadedOnce) {
        void loadData({ manual: true });
      }
    }
  }, [syncNonce, hasLoadedOnce, loadData]);

  // Close 3-dot dropdown on outside click or Escape key
  useEffect(() => {
    if (!openMenuAlertId) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuAlertId(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuAlertId(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [openMenuAlertId]);

  const openAppealModal = (alert: FraudAlert) => {
    setOpenMenuAlertId(null);
    setSelectedAlert(alert);
    setReasonText('');
    setEvidenceUrl('');
    setEvidenceNote('');
    setFormError(null);
    setConfirming(false);
  };

  const closeModal = useCallback(() => {
    if (submitting) return;
    setSelectedAlert(null);
    setFormError(null);
    setConfirming(false);
  }, [submitting]);

  // Close modal on Escape key when not submitting
  useEffect(() => {
    if (!selectedAlert) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        closeModal();
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [selectedAlert, submitting, closeModal]);

  const handlePrepareConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedReason = reasonText.trim();
    if (trimmedReason.length < 10) {
      setFormError('Alasan pengajuan banding minimal 10 karakter.');
      return;
    }

    const trimmedUrl = evidenceUrl.trim();
    if (trimmedUrl && !getSafeHttpUrl(trimmedUrl)) {
      setFormError('URL bukti pendukung harus diawali http:// atau https://.');
      return;
    }

    setConfirming(true);
  };

  const handleConfirmSubmit = async () => {
    if (!selectedAlert) return;
    setSubmitting(true);
    setFormError(null);
    try {
      const idToken = await resolveClientAuthToken(false);
      if (!idToken) {
        throw new Error('Sesi autentikasi berakhir. Silakan muat ulang atau masuk kembali.');
      }
      const resp = await fetch('/api/publisher/appeals', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          fraudAlertId: selectedAlert.id,
          websiteDomain: selectedAlert.websiteDomain || undefined,
          message: reasonText.trim(),
          evidenceUrl: evidenceUrl.trim() || undefined,
          evidenceNote: evidenceNote.trim() || undefined,
        }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) {
        throw new Error(json?.error || 'Gagal mengirim pengajuan banding.');
      }

      setSelectedAlert(null);
      setConfirming(false);
      await loadData({ manual: true });
      onBalanceRefreshRef.current?.();
      onNotifyRef.current(
        'success',
        'Pengajuan banding berhasil dikirim dan berstatus Menunggu Peninjauan Admin.'
      );
    } catch (err: any) {
      setFormError(err?.message || 'Gagal mengirim pengajuan banding.');
      setConfirming(false);
    } finally {
      setSubmitting(false);
    }
  };

  const scoreToneClass = useMemo(() => {
    const st = scoreStatus.toLowerCase();
    if (
      st === 'pulih' ||
      st === 'meningkat' ||
      lastApprovedDelta > 0 ||
      qualityScore >= 80
    ) {
      return 'text-emerald-700 dark:text-emerald-400';
    }
    if (qualityScore >= 55) {
      return 'text-amber-700 dark:text-amber-400';
    }
    return 'text-red-700 dark:text-red-400';
  }, [scoreStatus, lastApprovedDelta, qualityScore]);

  const trafficStatusMeta = useMemo(() => {
    const normalized = trafficStatus.toLowerCase();
    if (normalized.includes('aman') || normalized.includes('pulih')) {
      return {
        label:
          scoreStatus.toLowerCase() === 'pulih' ||
          lastApprovedDelta > 0 ||
          restoredPointsTotal > 0
            ? 'Trafik Aman (Pulih)'
            : 'Trafik Aman',
        colorClass: 'text-emerald-700 dark:text-emerald-400',
        icon: <ShieldCheck className="w-5 h-5 shrink-0" />,
      };
    }
    if (normalized.includes('menunggu') || normalized.includes('peninjauan')) {
      return {
        label: 'Menunggu Peninjauan',
        colorClass: 'text-amber-700 dark:text-amber-400',
        icon: <Clock className="w-5 h-5 shrink-0" />,
      };
    }
    return {
      label: trafficStatus || 'Perlu Perhatian',
      colorClass: 'text-red-700 dark:text-red-400',
      icon: <ShieldAlert className="w-5 h-5 shrink-0" />,
    };
  }, [trafficStatus, scoreStatus, lastApprovedDelta, restoredPointsTotal]);

  const isInitialSkeleton = loading && !hasLoadedOnce;

  return (
    <div className="space-y-6">
      {/* 1. Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Kualitas Trafik &amp; Pengajuan Banding
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Pantau skor kualitas trafik akun Anda, dana yang sedang ditahan, riwayat pengajuan banding, serta pengembalian dana yang disetujui Admin.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData({ manual: true })}
          disabled={loading || refreshing}
          className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading || refreshing ? 'animate-spin' : ''}`} />
          <span>Perbarui</span>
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
            onClick={() => void loadData({ manual: true })}
            disabled={loading || refreshing}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* 2, 3, 4. Three Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Card: Traffic Quality Score */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Traffic Quality Score
            </p>
            {lastApprovedDelta > 0 && (
              <span className="inline-flex items-center gap-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                <TrendingUp className="w-3.5 h-3.5" />
                +{lastApprovedDelta}
              </span>
            )}
          </div>
          {isInitialSkeleton ? (
            <div className="h-8 w-28 bg-slate-100 dark:bg-slate-800 rounded animate-pulse mt-2" />
          ) : (
            <div className="mt-2">
              <p className={`text-2xl font-bold font-mono tabular-nums ${scoreToneClass}`}>
                {qualityScore}/100
              </p>
              <p className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 mt-1">
                Shortlink: {shortlinkScore}/100 · Website: {websiteScore}/100
              </p>
              <p
                className={`text-xs font-medium mt-0.5 ${
                  lastApprovedDelta > 0 ||
                  restoredPointsTotal > 0 ||
                  scoreStatus === 'Pulih' ||
                  scoreStatus === 'Meningkat'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : scoreStatus === 'Stabil'
                    ? 'text-slate-600 dark:text-slate-300'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                Status: {scoreStatus}
                {restoredPointsTotal > 0 ? ` · +${restoredPointsTotal} poin dipulihkan` : ''}
              </p>
              {scoreSaturated && qualityScore === 0 && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
                  Skor tertahan di batas 0 karena akumulasi penalti aktif &gt; 100. Pulihkan alert lain untuk menaikkan skor.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Card: Dana Ditahan */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Dana Ditahan
            </p>
            <Wallet className="w-4 h-4 text-slate-400 dark:text-slate-500" />
          </div>
          {isInitialSkeleton ? (
            <div className="h-8 w-32 bg-slate-100 dark:bg-slate-800 rounded animate-pulse mt-2" />
          ) : (
            <div className="mt-2">
              <p
                className={`text-2xl font-bold font-mono tabular-nums ${
                  totalHeldUsd > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {totalHeldUsd > 0 && totalHeldUsd < 0.01
                  ? `$${totalHeldUsd.toFixed(6).replace(/0+$/, '')}`
                  : formatMoney(totalHeldUsd)}
              </p>
              {availableBalanceUsd !== null && (
                <p className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 mt-1">
                  Available Balance: {formatMoney(availableBalanceUsd)}
                </p>
              )}
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {totalRefundedUsd > 0 ? (
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                    Dana Dikembalikan:{' '}
                    {totalRefundedUsd < 0.01
                      ? `$${totalRefundedUsd.toFixed(6).replace(/0+$/, '')}`
                      : formatMoney(totalRefundedUsd)}{' '}
                    (masuk Available Balance)
                  </span>
                ) : totalHeldUsd > 0 ? (
                  'Menunggu validasi atau hasil banding'
                ) : (
                  'Tidak ada saldo yang ditahan'
                )}
              </p>
            </div>
          )}
        </div>

        {/* Card: Status Trafik */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Status Trafik
          </p>
          {isInitialSkeleton ? (
            <div className="h-8 w-36 bg-slate-100 dark:bg-slate-800 rounded animate-pulse mt-2" />
          ) : (
            <div className="mt-2">
              <div className={`flex items-center gap-2 text-lg font-bold ${trafficStatusMeta.colorClass}`}>
                {trafficStatusMeta.icon}
                <span>{trafficStatusMeta.label}</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {alerts.filter((a) => a.activeAppealStatus === 'pending').length > 0
                  ? `${alerts.filter((a) => a.activeAppealStatus === 'pending').length} kasus sedang ditinjau Admin`
                  : totalHeldUsd > 0
                  ? 'Ajukan banding pada log jika terjadi false positive'
                  : 'Seluruh trafik terpantau sesuai kebijakan'}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* 5. Tabel Log Deteksi Invalid Traffic */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-visible">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-white">
          <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <h2>Log Deteksi Invalid Traffic</h2>
        </div>

        {loading ? (
          <div className="p-5 space-y-3">
            <div className="h-9 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
            <div className="h-9 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
          </div>
        ) : alerts.length === 0 ? (
          <div className="p-6 text-center space-y-1">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Tidak ada deteksi invalid traffic
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Akun Anda bersih dari peringatan invalid traffic atau penahanan saldo.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[680px]">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                  <th className="py-3 px-4">Waktu</th>
                  <th className="py-3 px-4">ID &amp; Jenis Pelanggaran</th>
                  <th className="py-3 px-4">Negara / IP</th>
                  <th className="py-3 px-4 text-right">Dana Ditahan</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {alerts.map((alert) => {
                  const statusMeta = getAlertStatusMeta(alert);
                  const heldValue = Number(alert.remainingHeldUsd ?? alert.heldAmountUsd ?? 0);
                  const isPendingReview = alert.activeAppealStatus === 'pending' || alert.status === 'appealed';
                  const isFullyResolved =
                    (alert.activeAppealStatus === 'approved' || alert.status === 'approved' || alert.status === 'resolved') &&
                    heldValue <= 1e-6;
                  const canAppeal = !isPendingReview && !isFullyResolved;
                  const disabledReason = isPendingReview
                    ? 'Menunggu Peninjauan Admin'
                    : isFullyResolved
                    ? 'Sudah Disetujui Penuh'
                    : null;
                  const isMenuOpen = openMenuAlertId === alert.id;

                  return (
                    <tr
                      key={alert.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatDateTimeId(alert.createdAt)}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {alert.reason}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          <span className="font-sans font-semibold text-slate-700 dark:text-slate-200">
                            {alert.monetizationSource === 'shortlink' ? 'Shortlink' : 'Website'}
                          </span>
                          {' · '}
                          {alert.id}
                          {alert.websiteDomain ? ` · ${alert.websiteDomain}` : ''}
                          {alert.severity ? ` · ${alert.severity.toUpperCase()}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {alert.country || '-'} · {alert.ipMasked || '-'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <p
                          className={`font-mono font-semibold tabular-nums ${
                            heldValue > 0
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {formatMoney(heldValue)}
                        </p>
                        {Number(alert.refundedAmountUsd || 0) > 0 && (
                          <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                            +{formatMoney(Number(alert.refundedAmountUsd || 0))} dikembalikan
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 font-semibold ${statusMeta.colorClass}`}
                        >
                          {statusMeta.icon}
                          <span>{statusMeta.label}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div
                          className="relative inline-block text-left"
                          ref={isMenuOpen ? menuContainerRef : undefined}
                        >
                          <button
                            type="button"
                            aria-label={`Menu aksi untuk ${alert.id}`}
                            aria-expanded={isMenuOpen}
                            aria-haspopup="menu"
                            onClick={() =>
                              setOpenMenuAlertId(isMenuOpen ? null : alert.id)
                            }
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40 cursor-pointer"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>

                          {isMenuOpen && (
                            <div
                              role="menu"
                              className="absolute right-0 mt-1 w-52 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg py-1.5 z-30"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                disabled={!canAppeal}
                                onClick={() => {
                                  if (canAppeal) openAppealModal(alert);
                                }}
                                className={`w-full text-left px-3.5 py-2.5 text-xs flex flex-col gap-0.5 transition-colors ${
                                  canAppeal
                                    ? 'text-slate-800 dark:text-slate-100 hover:bg-blue-50 dark:hover:bg-slate-800 cursor-pointer'
                                    : 'text-slate-400 dark:text-slate-500 cursor-not-allowed'
                                }`}
                              >
                                <span className="font-semibold">
                                  {alert.status === 'partially_approved' && heldValue > 0
                                    ? 'Ajukan Banding Sisa Dana'
                                    : 'Banding Alert'}
                                </span>
                                {disabledReason && (
                                  <span className="text-[11px] font-normal">
                                    {disabledReason}
                                  </span>
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 6. Riwayat Pengajuan Banding */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-white">
          <Clock className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
          <h2>Riwayat Pengajuan Banding</h2>
        </div>

        {loading ? (
          <div className="p-5">
            <div className="h-12 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
          </div>
        ) : appeals.length === 0 ? (
          <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
            Belum ada riwayat pengajuan banding trafik. Gunakan tombol aksi (⋮) pada log deteksi jika ingin mengajukan banding.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {appeals.map((appeal) => {
              const stMeta = getAppealStatusMeta(appeal.status);
              const safeEvidenceUrl = getSafeHttpUrl(appeal.evidenceUrl);
              const hasScoreChange =
                typeof appeal.scoreDelta === 'number' && appeal.scoreDelta > 0;

              return (
                <div key={appeal.id} className="p-5 space-y-3 text-xs">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {appeal.violationType || 'Invalid Traffic'}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-sans font-semibold text-slate-700 dark:text-slate-200">
                          {appeal.monetizationSource === 'shortlink' ? 'Shortlink Monetization' : 'Website Monetization'}
                        </span>
                        {' · '}
                        Banding: {appeal.id}
                        {appeal.fraudAlertId ? ` · Deteksi: ${appeal.fraudAlertId}` : ''}
                        {appeal.websiteDomain ? ` · ${appeal.websiteDomain}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-col sm:items-end gap-0.5 shrink-0">
                      <span
                        className={`inline-flex items-center gap-1.5 font-semibold ${stMeta.colorClass}`}
                      >
                        {stMeta.icon}
                        <span>{stMeta.label}</span>
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        Diajukan: {formatDateTimeId(appeal.createdAt)}
                      </span>
                    </div>
                  </div>

                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                    {appeal.message}
                  </p>

                  {(safeEvidenceUrl || appeal.evidenceNote) && (
                    <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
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
                      {appeal.evidenceNote && (
                        <p className="text-slate-600 dark:text-slate-400">
                          Catatan bukti: {appeal.evidenceNote}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Score & Refund Summary on Approved */}
                  {appeal.status === 'approved' && (
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-1 text-[11px]">
                      {hasScoreChange && (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          Skor: {appeal.scoreBefore ?? '-'} → {appeal.scoreAfter ?? '-'} (+
                          {appeal.scoreDelta})
                        </span>
                      )}
                      {Number(appeal.refundedUsd || 0) > 0 && (
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                          Dana Dikembalikan: {formatMoney(Number(appeal.refundedUsd || 0))}
                        </span>
                      )}
                      {Number(appeal.remainingHeldUsd || 0) > 0 && (
                        <span className="text-amber-700 dark:text-amber-400 font-mono tabular-nums">
                          Sisa Ditahan: {formatMoney(Number(appeal.remainingHeldUsd || 0))}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Admin Decision Note / Rejection Reason */}
                  {appeal.adminNote && (
                    <div
                      className={`pt-2 border-t border-slate-100 dark:border-slate-800 ${
                        appeal.status === 'rejected'
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span className="font-semibold">
                        {appeal.status === 'rejected'
                          ? 'Alasan Penolakan Admin'
                          : 'Keputusan Admin'}
                        {appeal.reviewedBy ? ` (${appeal.reviewedBy})` : ''}:{' '}
                      </span>
                      <span>{appeal.adminNote}</span>
                      {appeal.reviewedAt && (
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                          Ditinjau: {formatDateTimeId(appeal.reviewedAt)}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Status History Timeline */}
                  {Array.isArray(appeal.statusHistory) && appeal.statusHistory.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Riwayat Status
                      </p>
                      <ol className="space-y-1">
                        {appeal.statusHistory.map((ev, idx) => (
                          <li
                            key={`${appeal.id}-hist-${idx}`}
                            className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 text-[11px]"
                          >
                            <span
                              className={
                                ev.status === 'approved'
                                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                  : ev.status === 'rejected'
                                  ? 'text-red-700 dark:text-red-400 font-medium'
                                  : 'text-amber-700 dark:text-amber-400 font-medium'
                              }
                            >
                              {ev.label}
                              {ev.note ? ` — ${ev.note}` : ''}
                            </span>
                            <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                              {formatDateTimeId(ev.at)}
                            </span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 7. Rincian Pengembalian Dana */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-white">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <h2>Rincian Pengembalian Dana</h2>
        </div>

        {refunds.length > 0 && (
          <div className="px-5 py-3 bg-emerald-50/70 dark:bg-emerald-950/30 border-b border-emerald-200/70 dark:border-emerald-900/50 text-xs font-medium text-emerald-800 dark:text-emerald-300">
            Dana yang ditahan telah dikembalikan ke saldo Anda.
          </div>
        )}

        {loading ? (
          <div className="p-5">
            <div className="h-10 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
          </div>
        ) : refunds.length === 0 ? (
          <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
            Belum ada pengembalian dana dari banding trafik yang disetujui Admin.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[640px]">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                  <th className="py-3 px-4">ID Transaksi</th>
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Keterangan</th>
                  <th className="py-3 px-4 text-right">Dana Dikembalikan</th>
                  <th className="py-3 px-4 text-right">Sisa Ditahan</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {refunds.map((ref) => (
                  <tr key={ref.id}>
                    <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-200 whitespace-nowrap">
                      {ref.id}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatDateTimeId(ref.refundedAt)}
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                      {ref.description ||
                        'Pengembalian dana dari banding trafik yang disetujui Admin.'}
                      {ref.appealId && (
                        <span className="block font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {ref.monetizationSource === 'shortlink' ? 'Shortlink Monetization' : 'Website Monetization'}
                          {' · '}
                          Banding: {ref.appealId}
                          {ref.fraudAlertId ? ` · Deteksi: ${ref.fraudAlertId}` : ''}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      {formatMoney(ref.amountUsd)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatMoney(ref.remainingHeldUsd)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Berhasil</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 8. Riwayat Pemulihan Traffic Quality Score */}
      {scoreRecoveryHistory.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-white">
            <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <h2>Riwayat Pemulihan Skor Kualitas Trafik</h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {scoreRecoveryHistory.map((rec: any, idx: number) => (
              <div key={`${rec.appealId || idx}`} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="font-semibold text-slate-900 dark:text-white">
                    {rec.monetizationSource === 'shortlink' ? 'Shortlink Monetization' : 'Website Monetization'} · Banding {rec.appealId}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {rec.reason || 'Penalti dibatalkan setelah banding disetujui Admin'} ({rec.reviewedBy || 'Admin'} · {formatDateTimeId(rec.at)})
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums shrink-0">
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    Skor Gabungan: {rec.scoreBefore ?? '-'} → {rec.scoreAfter ?? '-'}
                    {Number(rec.scoreDelta || 0) > 0 ? ` (+${rec.scoreDelta})` : ''}
                  </span>
                  {Number(rec.refundedUsd || 0) > 0 && (
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      +{formatMoney(Number(rec.refundedUsd || 0))}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal: Ajukan Banding Trafik ke Admin */}
      {selectedAlert && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="appeal-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div className="w-full max-w-lg max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <h3
                id="appeal-modal-title"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                Ajukan Banding Trafik ke Admin
              </h3>
              <button
                type="button"
                aria-label="Tutup modal"
                disabled={submitting}
                onClick={closeModal}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <form
              onSubmit={handlePrepareConfirm}
              className="flex flex-col flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs"
            >
              {/* Detection Snapshot */}
              <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">
                    ID Deteksi Invalid Traffic
                  </span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white text-right">
                    {selectedAlert.id}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">
                    Jenis Pelanggaran
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-white text-right">
                    {selectedAlert.reason} ({selectedAlert.severity.toUpperCase()})
                  </span>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">
                    Tanggal &amp; Waktu Kejadian
                  </span>
                  <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200 text-right">
                    {formatDateTimeId(selectedAlert.createdAt)}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-2 pt-1 border-t border-slate-200/80 dark:border-slate-700">
                  <span className="text-slate-500 dark:text-slate-400">
                    Nominal Dana Ditahan
                  </span>
                  <span className="font-mono font-bold tabular-nums text-amber-700 dark:text-amber-400 text-right">
                    {formatMoney(
                      Number(selectedAlert.remainingHeldUsd ?? selectedAlert.heldAmountUsd ?? 0)
                    )}
                  </span>
                </div>
              </div>

              {formError && (
                <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-lg px-3 py-2.5 text-red-700 dark:text-red-300 font-medium">
                  {formError}
                </div>
              )}

              {confirming ? (
                <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl p-4 space-y-2 text-amber-900 dark:text-amber-200">
                  <p className="font-semibold text-sm">Konfirmasi Pengiriman Banding</p>
                  <p className="leading-relaxed">
                    Pengajuan banding ini akan diteruskan kepada Admin Shortlinku untuk ditinjau. Selama proses peninjauan berlangsung, Anda tidak dapat mengajukan banding ulang untuk kasus yang sama.
                  </p>
                </div>
              ) : (
                <>
                  <div>
                    <label
                      htmlFor="appeal-reason-input"
                      className="block font-semibold text-slate-700 dark:text-slate-200 mb-1.5"
                    >
                      Alasan Pengajuan Banding *
                    </label>
                    <textarea
                      id="appeal-reason-input"
                      rows={3}
                      required
                      minLength={10}
                      value={reasonText}
                      onChange={(e) => setReasonText(e.target.value)}
                      placeholder="Jelaskan sumber trafik sebenarnya atau alasan Anda menilai deteksi ini adalah false positive..."
                      className="w-full px-3 py-2.5 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="appeal-evidence-url"
                      className="block font-semibold text-slate-700 dark:text-slate-200 mb-1.5"
                    >
                      Tautan Bukti Pendukung (Opsional)
                    </label>
                    <input
                      id="appeal-evidence-url"
                      type="url"
                      value={evidenceUrl}
                      onChange={(e) => setEvidenceUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full px-3 py-2.5 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                    />
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Contoh: tautan Google Analytics, Search Console, atau laporan kampanye yang dapat diakses.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="appeal-evidence-note"
                      className="block font-semibold text-slate-700 dark:text-slate-200 mb-1.5"
                    >
                      Catatan Bukti Pendukung (Opsional)
                    </label>
                    <textarea
                      id="appeal-evidence-note"
                      rows={2}
                      value={evidenceNote}
                      onChange={(e) => setEvidenceNote(e.target.value)}
                      placeholder="Ringkasan tambahan mengenai bukti yang Anda lampirkan..."
                      className="w-full px-3 py-2.5 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                    />
                  </div>
                </>
              )}

              {/* Modal Actions */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2">
                {confirming ? (
                  <>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setConfirming(false)}
                      className="min-h-[44px] sm:min-h-[38px] px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                    >
                      Kembali
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleConfirmSubmit()}
                      className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-60"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{submitting ? 'Mengirim...' : 'Ya, Kirim Banding'}</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={closeModal}
                      className="min-h-[44px] sm:min-h-[38px] px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg font-semibold cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Ajukan Banding</span>
                    </button>
                  </>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
