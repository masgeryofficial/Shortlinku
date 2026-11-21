import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Eye,
  Flag,
  Globe,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AdCampaign, AdReport, AdReportStatus } from '../../types';
import { fetchWhyThisAdDisclosure } from '../../lib/adFeedback';
import { auth } from '../../lib/firebase';

export interface MostReportedAdSummary {
  campaignId: string;
  campaignTitle: string;
  advertiserId: string;
  advertiserName: string;
  adStatus: string;
  reportCount: number;
  openCount: number;
  latestReportAt: string;
  topReason: string;
}

interface AdReportsManagementPanelProps {
  campaigns?: AdCampaign[];
  initialReports?: AdReport[];
  onCampaignUpdated?: (campaignId: string, nextStatus: AdCampaign['status']) => void;
  compact?: boolean;
}

function getAdminHeaders(idToken?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  try {
    const raw =
      window.sessionStorage.getItem('shortlinku_admin_session') ||
      window.localStorage.getItem('shortlinku_admin_session');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.token) headers['x-admin-token'] = String(parsed.token);
    }
  } catch {
    // ignore storage parse error
  }
  return headers;
}

const STATUS_LABELS: Record<AdReportStatus | string, { label: string; colorClass: string }> = {
  open: {
    label: 'Menunggu Tinjauan',
    colorClass: 'text-amber-600 dark:text-amber-400',
  },
  reviewed: {
    label: 'Sudah Ditinjau',
    colorClass: 'text-blue-600 dark:text-blue-400',
  },
  warned_advertiser: {
    label: 'Advertiser Diperingatkan',
    colorClass: 'text-orange-600 dark:text-orange-400',
  },
  ad_disabled: {
    label: 'Iklan Dinonaktifkan',
    colorClass: 'text-red-600 dark:text-red-400',
  },
  actioned_paused: {
    label: 'Iklan Dinonaktifkan',
    colorClass: 'text-red-600 dark:text-red-400',
  },
  dismissed: {
    label: 'Diabaikan',
    colorClass: 'text-slate-500 dark:text-slate-400',
  },
};

export const AdReportsManagementPanel: React.FC<AdReportsManagementPanelProps> = ({
  campaigns = [],
  initialReports = [],
  onCampaignUpdated,
  compact = false,
}) => {
  const [reports, setReports] = useState<AdReport[]>(initialReports);
  const [mostReportedAds, setMostReportedAds] = useState<MostReportedAdSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [busyId, setBusyId] = useState<string>('');
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modal state for Tinjau Iklan & Peringatan Advertiser
  const [inspectTarget, setInspectTarget] = useState<AdReport | null>(null);
  const [inspectCampaign, setInspectCampaign] = useState<AdCampaign | null>(null);
  const [warnTarget, setWarnTarget] = useState<AdReport | null>(null);
  const [warnNote, setWarnNote] = useState('');

  useEffect(() => {
    if (initialReports.length > 0 && reports.length === 0) {
      setReports(initialReports);
    }
  }, [initialReports, reports.length]);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => '');
      const resp = await fetch('/api/admin/ad-reports', {
        headers: getAdminHeaders(idToken),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data?.items)) setReports(data.items);
        if (Array.isArray(data?.mostReportedAds)) setMostReportedAds(data.mostReportedAds);
      }
    } catch {
      // ignore network error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const computedMostReported = useMemo(() => {
    if (mostReportedAds.length > 0) return mostReportedAds;
    const agg = new Map<string, MostReportedAdSummary & { reasons: Record<string, number> }>();
    for (const r of reports) {
      if (!r.campaignId) continue;
      const cur = agg.get(r.campaignId) || {
        campaignId: r.campaignId,
        campaignTitle: r.campaignTitle || r.campaignId,
        advertiserId: r.advertiserId || '',
        advertiserName: r.advertiserName || 'Pengiklan Shortlinku',
        adStatus: r.adStatus || 'active',
        reportCount: 0,
        openCount: 0,
        latestReportAt: r.createdAt,
        topReason: '',
        reasons: {},
      };
      cur.reportCount += 1;
      if (r.status === 'open') cur.openCount += 1;
      if (String(r.createdAt) > String(cur.latestReportAt)) cur.latestReportAt = r.createdAt;
      const key = r.reason || 'Lainnya';
      cur.reasons[key] = (cur.reasons[key] || 0) + 1;
      agg.set(r.campaignId, cur);
    }
    return Array.from(agg.values())
      .map((row) => ({
        ...row,
        topReason: Object.entries(row.reasons).sort((a, b) => b[1] - a[1])[0]?.[0] || '',
      }))
      .sort((a, b) => b.reportCount - a.reportCount)
      .slice(0, 6);
  }, [mostReportedAds, reports]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      const hay = `${r.campaignId} ${r.campaignTitle || ''} ${r.advertiserName || ''} ${r.advertiserCountry || ''} ${r.reason || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [reports, searchQuery, statusFilter]);

  const stats = useMemo(() => {
    const total = reports.length;
    const open = reports.filter((r) => r.status === 'open').length;
    const disabled = reports.filter(
      (r) => r.adStatus === 'paused' || r.status === 'ad_disabled'
    ).length;
    const warned = reports.filter((r) => r.status === 'warned_advertiser').length;
    return { total, open, disabled, warned };
  }, [reports]);

  const runReportAction = async (
    report: AdReport,
    action: 'review' | 'warn_advertiser' | 'disable_ad' | 'enable_ad' | 'dismiss' | 'suspend_advertiser',
    adminNote?: string
  ) => {
    setBusyId(report.id);
    setFeedbackMsg(null);
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => '');
      const resp = await fetch(`/api/admin/ad-reports/${encodeURIComponent(report.id)}/resolve`, {
        method: 'POST',
        headers: getAdminHeaders(idToken),
        body: JSON.stringify({ action, adminNote }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setFeedbackMsg({ type: 'err', text: data?.error || 'Gagal memproses tindakan laporan.' });
        return;
      }

      if (data?.report) {
        setReports((prev) =>
          prev.map((item) => {
            if (item.id === report.id) return { ...item, ...data.report };
            if (
              (action === 'disable_ad' || action === 'enable_ad' || action === 'suspend_advertiser') &&
              item.campaignId === report.campaignId
            ) {
              return {
                ...item,
                adStatus: action === 'enable_ad' ? 'active' : 'paused',
              };
            }
            return item;
          })
        );
      }

      if ((action === 'disable_ad' || action === 'enable_ad' || action === 'suspend_advertiser') && report.campaignId) {
        onCampaignUpdated?.(report.campaignId, action === 'enable_ad' ? 'active' : 'paused');
      }

      const labelMap = {
        review: 'Laporan ditandai telah ditinjau.',
        warn_advertiser: `Peringatan kepatuhan berhasil dikirim ke Advertiser (${report.advertiserName || report.advertiserId}).`,
        disable_ad: `Iklan "${report.campaignTitle || report.campaignId}" telah dinonaktifkan sementara.`,
        enable_ad: `Iklan "${report.campaignTitle || report.campaignId}" telah diaktifkan kembali.`,
        dismiss: 'Laporan diarsipkan/diabaikan.',
        suspend_advertiser: `Akun Advertiser "${report.advertiserName || report.advertiserId}" disuspend & semua kampanye aktifnya dijeda.`,
      };
      setFeedbackMsg({ type: 'ok', text: labelMap[action] });
      void loadReports();
    } catch {
      setFeedbackMsg({ type: 'err', text: 'Terjadi kesalahan jaringan saat menghubungi server.' });
    } finally {
      setBusyId('');
    }
  };

  const handleOpenInspect = async (report: AdReport) => {
    setInspectTarget(report);
    const localMatch = campaigns.find((c) => c.id === report.campaignId) || null;
    setInspectCampaign(localMatch);
    if (!localMatch && report.campaignId) {
      const disc = await fetchWhyThisAdDisclosure(report.campaignId);
      if (disc) {
        setInspectCampaign({
          id: disc.campaignId,
          advertiserId: disc.advertiserId,
          name: disc.campaignName || disc.title,
          adType: (disc.adType as AdCampaign['adType']) || 'banner',
          title: disc.title,
          description: disc.description,
          destinationUrl: disc.destinationUrl || '',
          imageUrl: disc.imageUrl,
          pricingModel: (disc.targeting.pricingModel as AdCampaign['pricingModel']) || 'cpm',
          bidRate: 0,
          dailyBudget: 0,
          totalBudget: 0,
          spentBudget: 0,
          impressions: 0,
          validClicks: 0,
          status: (disc.adStatus as AdCampaign['status']) || 'active',
          geoTargetCountries: disc.targeting.geoTargetCountries,
          targetCategories: disc.targeting.targetCategories,
          createdAt: report.createdAt,
          updatedAt: report.updatedAt || report.createdAt,
        });
      }
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Flag className="w-4 h-4 text-[#1769FF]" />
            <span>Ad Reports Management</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Pantau laporan iklan pengguna ("Stop seeing this ad"), identifikasi iklan paling sering dilaporkan, tinjau materi, dan ambil tindakan moderasi.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadReports()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Muat Ulang</span>
        </button>
      </div>

      {feedbackMsg && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            feedbackMsg.type === 'ok'
              ? 'border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
              : 'border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{feedbackMsg.text}</span>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            className="p-0.5 hover:opacity-70 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Total Laporan Iklan
          </div>
          <div className="text-xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {stats.total}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Perlu Pemeriksaan
          </div>
          <div className="text-xl font-bold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
            {stats.open}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Peringatan Advertiser
          </div>
          <div className="text-xl font-bold text-orange-600 dark:text-orange-400 mt-1 tabular-nums">
            {stats.warned}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Iklan Dinonaktifkan
          </div>
          <div className="text-xl font-bold text-red-600 dark:text-red-400 mt-1 tabular-nums">
            {stats.disabled}
          </div>
        </div>
      </div>

      {/* Iklan yang Paling Banyak Dilaporkan */}
      {computedMostReported.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <span>Iklan yang Paling Banyak Dilaporkan</span>
            </h4>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Top {computedMostReported.length} kampanye
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {computedMostReported.slice(0, compact ? 3 : 6).map((row) => (
              <div
                key={row.campaignId}
                className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 flex flex-col justify-between gap-2"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {row.campaignTitle}
                    </span>
                    <span className="text-xs font-bold text-red-600 dark:text-red-400 tabular-nums shrink-0">
                      {row.reportCount}x
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {row.advertiserName} · ID {row.campaignId}
                  </div>
                  {row.topReason && (
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 truncate">
                      Alasan utama: {row.topReason}
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                  <span
                    className={`font-semibold ${
                      row.adStatus === 'paused'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {row.adStatus === 'paused' ? 'Nonaktif (Paused)' : 'Aktif'}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                    {row.openCount} terbuka
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search & Status Filter */}
      <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari judul iklan, ID, nama advertiser, negara, atau alasan..."
            className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#1769FF]"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#1769FF]"
        >
          <option value="all">Semua Status Laporan</option>
          <option value="open">Menunggu Tinjauan</option>
          <option value="reviewed">Sudah Ditinjau</option>
          <option value="warned_advertiser">Advertiser Diperingatkan</option>
          <option value="ad_disabled">Iklan Dinonaktifkan</option>
          <option value="dismissed">Diabaikan</option>
        </select>
      </div>

      {/* Reports List Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {filteredReports.length === 0 ? (
          <div className="py-10 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada laporan iklan yang sesuai dengan filter saat ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3.5">Iklan / ID</th>
                  <th className="py-2.5 px-3.5">Alasan Laporan</th>
                  <th className="py-2.5 px-3.5">Advertiser & Negara</th>
                  <th className="py-2.5 px-3.5">Waktu & Status</th>
                  <th className="py-2.5 px-3.5 text-right">Aksi Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filteredReports.map((r) => {
                  const stInfo = STATUS_LABELS[r.status] || {
                    label: r.status,
                    colorClass: 'text-slate-600 dark:text-slate-400',
                  };
                  const liveCmp = campaigns.find((c) => c.id === r.campaignId);
                  const effectiveAdStatus = liveCmp?.status || r.adStatus || 'active';
                  const isPaused = effectiveAdStatus === 'paused';
                  const isBusy = busyId === r.id;

                  return (
                    <tr
                      key={r.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors align-top"
                    >
                      <td className="py-3 px-3.5 min-w-[190px]">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {r.campaignTitle || r.campaignId}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                          {r.campaignId}
                          {r.adType ? ` · ${r.adType}` : ''}
                        </div>
                        {(r.unitId || r.publisherId) && (
                          <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                            {r.unitId ? `Unit: ${r.unitId}` : ''}
                            {r.unitId && r.publisherId ? ' · ' : ''}
                            {r.publisherId ? `Pub: ${r.publisherId.slice(0, 8)}...` : ''}
                          </div>
                        )}
                        <div className="text-[11px] mt-1">
                          Status Iklan:{' '}
                          <span
                            className={`font-semibold ${
                              isPaused
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {isPaused ? 'Nonaktif (Paused)' : effectiveAdStatus}
                          </span>
                        </div>
                      </td>

                      <td className="py-3 px-3.5 min-w-[180px]">
                        <div className="font-medium text-slate-800 dark:text-slate-100">
                          {r.reason}
                        </div>
                        {r.details && (
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                            {r.details}
                          </div>
                        )}
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Pelapor:{' '}
                          {r.reporterUserId && r.reporterUserId !== 'guest'
                            ? `User (${r.reporterUserId.slice(0, 10)}...)`
                            : 'Pengunjung Tamu'}
                        </div>
                        {r.adminNote && (
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 italic">
                            Catatan: {r.adminNote}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3.5 min-w-[165px]">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {r.advertiserName || 'Pengiklan Shortlinku'}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                          <Globe className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{r.advertiserCountry || 'Indonesia'}</span>
                        </div>
                        <div className="flex items-center gap-1 text-[11px] mt-1">
                          {r.advertiserVerified ? (
                            <>
                              <ShieldCheck className="w-3.5 h-3.5 text-[#16B879] shrink-0" />
                              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                Terverifikasi
                              </span>
                            </>
                          ) : (
                            <>
                              <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              <span className="text-amber-600 dark:text-amber-400 font-medium">
                                Belum Verifikasi
                              </span>
                            </>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3.5 min-w-[140px]">
                        <div className={`font-semibold ${stInfo.colorClass}`}>
                          {stInfo.label}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          {r.createdAt ? new Date(r.createdAt).toLocaleString('id-ID') : '-'}
                        </div>
                        {r.reviewedBy && (
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            Oleh: {r.reviewedBy}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3.5 text-right min-w-[260px]">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleOpenInspect(r)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#1769FF] hover:text-[#1769FF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Tinjau Iklan</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setWarnTarget(r);
                              setWarnNote('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 text-[11px] font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <AlertTriangle className="w-3 h-3" />
                            <span>Peringatan Advertiser</span>
                          </button>

                          {!isPaused ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void runReportAction(r, 'disable_ad')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50/80 dark:bg-red-950/30 text-[11px] font-semibold text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Ban className="w-3 h-3" />
                              <span>Nonaktifkan Iklan</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void runReportAction(r, 'enable_ad')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/80 dark:bg-emerald-950/30 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Aktifkan Kembali Iklan</span>
                            </button>
                          )}

                          {r.advertiserId && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void runReportAction(r, 'suspend_advertiser')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                            >
                              <ShieldAlert className="w-3 h-3" />
                              <span>Suspend Advertiser</span>
                            </button>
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

      {/* Modal: Tinjau Iklan */}
      {inspectTarget && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={() => setInspectTarget(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Tinjauan Detail Iklan & Laporan
              </h4>
              <button
                type="button"
                onClick={() => setInspectTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {inspectCampaign?.imageUrl && (
              <img
                src={inspectCampaign.imageUrl}
                alt={inspectCampaign.title}
                referrerPolicy="no-referrer"
                className="w-full max-h-48 object-cover rounded-xl border border-slate-200 dark:border-slate-800"
              />
            )}

            <div className="space-y-2 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400">Judul Iklan:</span>{' '}
                <span className="font-semibold text-slate-900 dark:text-white">
                  {inspectCampaign?.title || inspectTarget.campaignTitle || inspectTarget.campaignId}
                </span>
              </div>
              {inspectCampaign?.description && (
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Deskripsi:</span>{' '}
                  <span className="text-slate-700 dark:text-slate-200">{inspectCampaign.description}</span>
                </div>
              )}
              {inspectCampaign?.destinationUrl && (
                <div>
                  <span className="text-slate-500 dark:text-slate-400">URL Tujuan:</span>{' '}
                  <a
                    href={inspectCampaign.destinationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#1769FF] hover:underline break-all"
                  >
                    {inspectCampaign.destinationUrl}
                  </a>
                </div>
              )}
              <div>
                <span className="text-slate-500 dark:text-slate-400">Alasan Dilaporkan:</span>{' '}
                <span className="font-semibold text-red-600 dark:text-red-400">
                  {inspectTarget.reason}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Pengiklan:</span>{' '}
                <span className="font-medium text-slate-800 dark:text-slate-100">
                  {inspectTarget.advertiserName || 'Pengiklan Shortlinku'} ({inspectTarget.advertiserCountry || 'Indonesia'})
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Verifikasi Identitas:</span>{' '}
                <span className="font-medium">
                  {inspectTarget.advertiserVerified ? 'Terverifikasi' : 'Belum terverifikasi'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  void runReportAction(inspectTarget, 'review');
                  setInspectTarget(null);
                }}
                className="px-3.5 py-2 rounded-lg bg-[#1769FF] text-white text-xs font-semibold hover:bg-blue-700 transition-colors cursor-pointer"
              >
                Tandai Sudah Ditinjau
              </button>
              <button
                type="button"
                onClick={() => setInspectTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Peringatan Advertiser */}
      {warnTarget && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={() => setWarnTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Kirim Peringatan ke Advertiser
              </h4>
              <button
                type="button"
                onClick={() => setWarnTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <div>
                Advertiser: <span className="font-semibold text-slate-900 dark:text-white">{warnTarget.advertiserName}</span>
              </div>
              <div>
                Kampanye: <span className="font-semibold text-slate-900 dark:text-white">{warnTarget.campaignTitle || warnTarget.campaignId}</span>
              </div>
              <div>
                Alasan Laporan: <span className="font-semibold text-amber-600 dark:text-amber-400">{warnTarget.reason}</span>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Pesan Peringatan / Instruksi Perbaikan
              </label>
              <textarea
                rows={3}
                value={warnNote}
                onChange={(e) => setWarnNote(e.target.value)}
                placeholder="Contoh: Mohon perbarui materi gambar/teks iklan agar tidak melanggar kebijakan komunitas Shortlinku."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#1769FF]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setWarnTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = warnTarget;
                  const note = warnNote;
                  setWarnTarget(null);
                  void runReportAction(target, 'warn_advertiser', note);
                }}
                className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Kirim Peringatan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
