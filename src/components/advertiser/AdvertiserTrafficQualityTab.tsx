import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, ShieldAlert, ShieldCheck, Wallet } from 'lucide-react';
import { isAbortError, resilientFetchJson } from '../../lib/resilientFetch';
import { formatUsdClean } from '../../lib/defaults';

interface AdvertiserTrafficQualityTabProps {
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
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

export function AdvertiserTrafficQualityTab({ onNotify }: AdvertiserTrafficQualityTabProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [data, setData] = useState<any>(null);
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const mountedRef = useRef(true);
  const activeAbortRef = useRef<AbortController | null>(null);

  const loadReport = useCallback(async () => {
    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;
    setLoading(true);
    setLoadError(null);
    try {
      const json = await resilientFetchJson<any>('/api/advertiser/traffic-quality', {
        withUserAuth: true,
        dedupe: true,
        dedupeKey: 'GET:/api/advertiser/traffic-quality',
        maxRetries: 2,
        signal: controller.signal,
        fallbackErrorMessage: 'Gagal memuat laporan proteksi trafik advertiser.',
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      setData(json);
    } catch (err: any) {
      if (isAbortError(err) || !mountedRef.current) return;
      const msg = err?.message || 'Gagal memuat laporan kualitas trafik.';
      setLoadError(msg);
      onNotifyRef.current('error', msg);
    } finally {
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadReport();
    return () => {
      mountedRef.current = false;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
    };
  }, [loadReport]);

  const s = data?.summary || {};
  const campaigns = Array.isArray(data?.campaigns) ? data.campaigns : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Traffic Protection &amp; Quality Report
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Perlindungan anggaran kampanye: trafik invalid &amp; mencurigakan tidak ditagihkan ke saldo Advertiser.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadReport()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Perbarui Laporan</span>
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
            onClick={() => void loadReport()}
            disabled={loading}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500 dark:text-slate-400">Skor Kualitas Trafik</p>
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {Number(s.qualityScorePct ?? 100).toFixed(1)}%
          </p>
          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {Number(s.suspiciousEvents || 0)} event ditahan escrow (tagihan $0)
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500 dark:text-slate-400">Impresi Valid / Diblokir</p>
            <CheckCircle2 className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {Number(s.validImpressions || 0)} / <span className="text-red-700 dark:text-red-400">{Number(s.invalidImpressions || 0)}</span>
          </p>
          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Total impresi diproses: {Number(s.totalImpressions || 0)}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500 dark:text-slate-400">Klik Valid / Diblokir</p>
            <ShieldAlert className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {Number(s.validClicks || 0)} / <span className="text-red-700 dark:text-red-400">{Number(s.invalidClicks || 0)}</span>
          </p>
          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Total klik diproses: {Number(s.totalClicks || 0)}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500 dark:text-slate-400">Anggaran Terselamatkan</p>
            <Wallet className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatUsdClean(Number(s.protectedSavingsUsd || 0) + Number(s.adjustedRefundUsd || 0))}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Dicegah: {formatUsdClean(Number(s.protectedSavingsUsd || 0))} · Refund: {formatUsdClean(Number(s.adjustedRefundUsd || 0))}
          </p>
        </div>
      </div>

      {/* Per-Campaign Breakdown */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Kualitas &amp; Penghematan per Kampanye</h2>
        </div>
        {campaigns.length === 0 ? (
          <p className="p-6 text-xs text-slate-500 dark:text-slate-400">Belum ada kampanye aktif untuk dianalisis.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Kampanye</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Quality</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Imp Valid / Invalid</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Klik Valid / Invalid</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Dana Terselamatkan</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Spent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {campaigns.map((c: any) => (
                  <tr key={c.campaignId}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900 dark:text-white">{c.name}</p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {c.pricingModel?.toUpperCase()} · {c.status}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                      {Number(c.qualityScorePct || 100).toFixed(1)}%
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {c.validImpressions} / <span className="text-red-700 dark:text-red-400">{c.invalidImpressions}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {c.validClicks} / <span className="text-red-700 dark:text-red-400">{c.invalidClicks}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatUsdClean(Number(c.protectedSavingsUsd || 0) + Number(c.adjustedRefundUsd || 0))}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                      {formatUsdClean(Number(c.spentBudgetUsd || 0))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Sinyal Fraud yang Diblokir</h3>
          </div>
          {(data?.reasonBreakdown || []).length === 0 ? (
            <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
              Belum ada aktivitas invalid yang perlu diblokir pada kampanye Anda.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {(data?.reasonBreakdown || []).map((rb: any) => (
                <div key={rb.reasonCode} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">{rb.label}</p>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{rb.reasonCode}</p>
                  </div>
                  <span className="font-mono tabular-nums font-bold text-red-700 dark:text-red-400">
                    {rb.blockedCount}x diblokir
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Riwayat Validasi Event Kampanye</h3>
          </div>
          {(data?.history || []).length === 0 ? (
            <p className="p-6 text-xs text-slate-500 dark:text-slate-400">Belum ada event impresi atau klik yang divalidasi.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {(data?.history || []).slice(0, 15).map((item: any) => (
                <div key={item.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">
                      {item.type === 'click' ? 'Click' : 'Impression'} · {item.reasonLabel}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {formatTs(item.createdAt)} · Risk {Number(item.riskScore || 0)}/100 · {item.status}
                    </p>
                  </div>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white shrink-0">
                    {formatUsdClean(Number(item.billedUsd || 0))}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
