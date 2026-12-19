import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, ShieldAlert, ShieldCheck, Wallet } from 'lucide-react';
import {
  isAbortError,
  resilientFetchJson,
  ResilientHttpError,
} from '../../lib/resilientFetch';
import { formatUsdClean } from '../../lib/defaults';

interface PublisherTrafficQualityTabProps {
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onOpenWithdrawals?: () => void;
  onOpenAppeals?: () => void;
  onBalanceRefresh?: () => void;
  syncNonce?: number;
}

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

function revStatusMeta(status?: string): { label: string; cls: string } {
  switch (status) {
    case 'validated':
      return { label: 'Validated (Masuk Available)', cls: 'text-emerald-700 dark:text-emerald-400' };
    case 'pending_validation':
      return { label: 'Escrow Hold', cls: 'text-amber-700 dark:text-amber-400' };
    case 'under_review':
      return { label: 'Under Review', cls: 'text-blue-700 dark:text-blue-400' };
    case 'rejected':
      return { label: 'Ditolak', cls: 'text-red-700 dark:text-red-400' };
    case 'reversed':
      return { label: 'Dibatalkan', cls: 'text-rose-700 dark:text-rose-400' };
    default:
      return { label: status || '-', cls: 'text-slate-600 dark:text-slate-400' };
  }
}

export function PublisherTrafficQualityTab({
  onNotify,
  onOpenWithdrawals,
  onOpenAppeals,
  onBalanceRefresh,
  syncNonce = 0,
}: PublisherTrafficQualityTabProps) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [data, setData] = useState<any>(null);

  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const onBalanceRefreshRef = useRef(onBalanceRefresh);
  onBalanceRefreshRef.current = onBalanceRefresh;
  const mountedRef = useRef(true);
  const activeAbortRef = useRef<AbortController | null>(null);

  const loadQuality = useCallback(async (opts?: { manual?: boolean }) => {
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
      const json = await resilientFetchJson<any>('/api/publisher/traffic-quality', {
        withUserAuth: true,
        dedupe: true,
        dedupeKey: 'GET:/api/publisher/traffic-quality',
        maxRetries: 2,
        signal: controller.signal,
        fallbackErrorMessage: 'Gagal memuat laporan kualitas trafik publisher.',
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      setData(json);
      if (opts?.manual) {
        onBalanceRefreshRef.current?.();
      }
    } catch (err: any) {
      if (isAbortError(err) || !mountedRef.current) return;
      const errMsg =
        err instanceof ResilientHttpError && err.isSessionExpired
          ? err.message
          : err?.message || 'Gagal memuat kualitas trafik.';
      setLoadError(errMsg);
      onNotifyRef.current('error', errMsg);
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
    void loadQuality();
    return () => {
      mountedRef.current = false;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
    };
  }, [loadQuality]);

  // Single debounced refresh only when server pushes a fraud/wallet approval update
  const prevSyncNonceRef = useRef(syncNonce);
  useEffect(() => {
    if (syncNonce !== prevSyncNonceRef.current) {
      prevSyncNonceRef.current = syncNonce;
      if (data) {
        void loadQuality({ manual: true });
      }
    }
  }, [syncNonce, data, loadQuality]);

  const s = data?.summary || {};
  const earn = data?.earnings || {};
  const throttledUnits = Array.isArray(s.throttledUnits) ? s.throttledUnits : [];
  const showSkeleton = loading && !data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Traffic Quality &amp; Escrow Validasi
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Ringkasan transparansi validitas trafik, pendapatan tersedia, saldo escrow tertahan, dan alasan proteksi kualitas.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {onOpenAppeals && (
            <button
              type="button"
              onClick={onOpenAppeals}
              className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              Ajukan Banding
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadQuality({ manual: true })}
            disabled={loading || refreshing}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || refreshing ? 'animate-spin' : ''}`} />
            <span>Perbarui</span>
          </button>
        </div>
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
            onClick={() => void loadQuality({ manual: true })}
            disabled={loading || refreshing}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {throttledUnits.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-xl p-4 flex items-start gap-3 text-xs text-amber-950 dark:text-amber-100">
          <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">
              {throttledUnits.length} Ad Unit Sedang dalam Perlindungan Throttle Sementara
            </p>
            <p>
              Sistem mendeteksi lonjakan trafik tidak wajar dan otomatis menayangkan iklan fallback non-tagihan sementara untuk melindungi akun Anda.
              {throttledUnits.map((tu: any) => ` ${tu.unitName || tu.unitId} (${tu.reason})`).join(';')}
            </p>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500 dark:text-slate-400">Traffic Quality Score</p>
            <ShieldCheck
              className={`w-4 h-4 ${
                String(s.scoreStatus || '').toLowerCase() === 'pulih' ||
                String(s.scoreStatus || '').toLowerCase() === 'meningkat' ||
                Number(s.lastApprovedDelta || 0) > 0 ||
                Number(s.combinedScore ?? s.qualityScorePct ?? 100) >= 80
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : Number(s.combinedScore ?? s.qualityScorePct ?? 100) >= 55
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            />
          </div>
          {showSkeleton ? (
            <div className="h-8 w-24 bg-slate-100 dark:bg-slate-800 rounded animate-pulse mt-1" />
          ) : (
            (() => {
              const displayScore = Number(s.combinedScore ?? s.qualityScorePct ?? 100);
              const rawStatus = String(s.scoreStatus || (displayScore >= 85 ? 'Stabil' : 'Perlu Perhatian'));
              const rawTraffic = String(s.trafficStatus || '');
              const isRecovered =
                rawStatus.toLowerCase() === 'pulih' ||
                rawStatus.toLowerCase() === 'meningkat' ||
                Number(s.lastApprovedDelta || 0) > 0 ||
                Number(s.restoredPoints || 0) > 0;
              const scoreColor =
                isRecovered || displayScore >= 80
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : displayScore >= 55
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-red-700 dark:text-red-400';
              const isTrafficSafe =
                rawTraffic.toLowerCase().includes('aman') ||
                rawTraffic.toLowerCase().includes('pulih');
              const isTrafficPending =
                rawTraffic.toLowerCase().includes('menunggu') ||
                rawTraffic.toLowerCase().includes('peninjauan');
              return (
                <>
                  <p className={`text-2xl font-bold font-mono tabular-nums ${scoreColor}`}>
                    {displayScore}/100
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    Shortlink: {Number(s.shortlinkScore ?? 100)}/100 · Website: {Number(s.websiteScore ?? 100)}/100
                  </p>
                  <p
                    className={`text-[11px] font-medium ${
                      isRecovered
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : rawStatus === 'Stabil'
                        ? 'text-slate-600 dark:text-slate-300'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    Status: {rawStatus}
                    {Number(s.restoredPoints || 0) > 0 ? ` · +${Number(s.restoredPoints)} poin dipulihkan` : ''}
                  </p>
                  {rawTraffic && (
                    <p
                      className={`text-[11px] font-semibold ${
                        isTrafficSafe
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : isTrafficPending
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {isTrafficSafe
                        ? isRecovered
                          ? 'Trafik Aman (Pulih)'
                          : 'Trafik Aman'
                        : isTrafficPending
                        ? 'Menunggu Peninjauan'
                        : rawTraffic}
                    </p>
                  )}
                  {Boolean(s.scoreSaturated) && displayScore === 0 && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400">
                      Skor tertahan di batas 0 karena akumulasi penalti aktif &gt; 100.
                    </p>
                  )}
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {Number(s.validTraffic || 0)} valid · {Number(s.suspiciousTraffic || 0)} susp · {Number(s.invalidTraffic || 0)} invalid
                  </p>
                </>
              );
            })()
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500 dark:text-slate-400">Impresi &amp; Klik Valid</p>
            <CheckCircle2 className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {Number(s.validImpressions || 0)} / {Number(s.validClicks || 0)}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Ditolak: {Number(s.invalidImpressions || 0)} imp · {Number(s.invalidClicks || 0)} klik
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500 dark:text-slate-400">Pendapatan Escrow Tertahan</p>
            <ShieldAlert
              className={`w-4 h-4 ${
                Number(earn.escrowPendingUsd || 0) > 0
                  ? 'text-amber-600'
                  : 'text-emerald-600'
              }`}
            />
          </div>
          {showSkeleton ? (
            <div className="h-8 w-28 bg-slate-100 dark:bg-slate-800 rounded animate-pulse mt-1" />
          ) : (
            <>
              <p
                className={`text-2xl font-bold font-mono tabular-nums ${
                  Number(earn.escrowPendingUsd || 0) > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {Number(earn.escrowPendingUsd || 0) > 0 && Number(earn.escrowPendingUsd || 0) < 0.01
                  ? `$${Number(earn.escrowPendingUsd).toFixed(6).replace(/0+$/, '')}`
                  : formatUsdClean(Number(earn.escrowPendingUsd || 0))}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {Number(earn.totalRefundedUsd || 0) > 0 ? (
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                    Dana Dikembalikan:{' '}
                    {Number(earn.totalRefundedUsd) < 0.01
                      ? `$${Number(earn.totalRefundedUsd).toFixed(6).replace(/0+$/, '')}`
                      : formatUsdClean(Number(earn.totalRefundedUsd))}{' '}
                    (masuk Available Balance)
                  </span>
                ) : Number(earn.escrowPendingUsd || 0) > 0 ? (
                  'Menunggu validasi atau hasil banding'
                ) : (
                  'Tidak ada saldo yang ditahan'
                )}
              </p>
            </>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500 dark:text-slate-400">Available vs Rejected</p>
            <Wallet className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatUsdClean(Number(earn.availableBalanceUsd || 0))}
          </p>
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span>Ditolak: {formatUsdClean(Number(earn.rejectedRevenueUsd || 0))}</span>
            {onOpenWithdrawals && (
              <button
                type="button"
                onClick={onOpenWithdrawals}
                className="text-[#2563EB] dark:text-blue-400 font-sans font-semibold hover:underline cursor-pointer"
              >
                Tarik Dana
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Traffic Sources */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Kualitas per Sumber Trafik</h2>
          </div>
          {(data?.trafficSources || []).length === 0 ? (
            <p className="p-6 text-xs text-slate-500 dark:text-slate-400">Belum ada catatan sumber trafik.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {(data?.trafficSources || []).map((row: any, idx: number) => (
                <div key={`${row.source}:${row.domain}:${idx}`} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">{row.domain || 'direct'}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{row.source}</p>
                  </div>
                  <div className="font-mono tabular-nums text-right shrink-0 text-slate-700 dark:text-slate-300">
                    <span className="text-emerald-700 dark:text-emerald-400">{row.valid} valid</span>
                    {' · '}
                    <span className="text-amber-700 dark:text-amber-400">{row.suspicious} susp</span>
                    {' · '}
                    <span className="text-red-700 dark:text-red-400">{row.invalid} inv</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Held / Rejected Reasons */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Penjelasan Penahanan &amp; Penolakan</h2>
          </div>
          {(data?.reasonBreakdown || []).length === 0 ? (
            <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
              Seluruh trafik Anda bersih tanpa sinyal penahanan atau penolakan.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {(data?.reasonBreakdown || []).map((rb: any) => (
                <div key={rb.reasonCode} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white">{rb.label}</p>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{rb.reasonCode}</p>
                  </div>
                  <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white shrink-0">
                    {rb.count}x
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Escrow & Validation Ledger */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Riwayat Validasi Pendapatan &amp; Escrow</h2>
        </div>
        {(data?.revenueHistory || []).length === 0 ? (
          <p className="p-6 text-xs text-slate-500 dark:text-slate-400">Belum ada riwayat validasi pendapatan.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Waktu</th>
                  <th className="px-4 py-2.5 font-semibold">Sumber</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Nominal</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Skor Risiko</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 font-semibold">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data?.revenueHistory || []).map((rh: any) => {
                  const meta = revStatusMeta(rh.status);
                  return (
                    <tr key={rh.id}>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatTs(rh.createdAt)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-900 dark:text-white">
                        {rh.monetizationSource === 'shortlink' ? 'Shortlink' : 'Website'} · {rh.sourceType} · {rh.adUnitId || rh.linkId || '-'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                        {formatUsdClean(Number(rh.amountUsd || 0))}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {Number(rh.riskScore || 0)}/100
                      </td>
                      <td className={`px-4 py-2.5 font-semibold whitespace-nowrap ${meta.cls}`}>{meta.label}</td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{rh.reasonLabel}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Appeal Score & Funds Recovery History */}
      {Array.isArray(data?.recoveryHistory) && data.recoveryHistory.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Riwayat Pemulihan Skor &amp; Banding Disetujui</h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {data.recoveryHistory.map((rec: any, idx: number) => (
              <div key={`${rec.appealId || idx}`} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="font-semibold text-slate-900 dark:text-white">
                    {rec.monetizationSource === 'shortlink' ? 'Shortlink Monetization' : 'Website Monetization'} · Banding {rec.appealId}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {rec.reason || 'Pemulihan dari banding disetujui Admin'} ({rec.reviewedBy || 'Admin'} · {formatTs(rec.at)})
                  </p>
                </div>
                <div className="flex items-center gap-4 font-mono tabular-nums shrink-0">
                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                    Skor: {rec.scoreBefore ?? '-'} → {rec.scoreAfter ?? '-'}
                    {Number(rec.scoreDelta || 0) > 0 ? ` (+${rec.scoreDelta})` : ''}
                  </span>
                  {Number(rec.refundedUsd || 0) > 0 && (
                    <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                      +{formatUsdClean(Number(rec.refundedUsd || 0))}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
