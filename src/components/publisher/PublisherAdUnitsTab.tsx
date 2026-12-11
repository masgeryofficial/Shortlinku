import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Edit3,
  Eye,
  Monitor,
  Play,
  Pause,
  Plus,
  Radio,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Terminal,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { useCurrency } from '../../context/CurrencyContext';
import { useRealtimeSocket } from '../../lib/useRealtimeSocket';
import {
  AdSdkDiagnosticResult,
  SdkDiagnosticLogLine,
  buildTestPlacementSnippet,
  buildUniversalAdEmbedSnippet,
  downloadSdkErrorLogsJson,
  getCachedPublicRuntimeConfig,
  loadPublicRuntimeConfig,
  runAdSdkDiagnostics,
} from '../../lib/debug_ad_sdk';
import { PublisherAdFormat, PublisherAdSize, PublisherAdUnit, Website } from '../../types';

interface PublisherAdUnitsTabProps {
  websites: Website[];
  onGoToWebsites: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

interface UnitLiveStatus {
  unitId: string;
  activeLast60s: boolean;
  impressionsLast60s: number;
  lastImpressionAt: number;
  lastError?: string;
}

const AD_FORMATS: Array<{ value: PublisherAdFormat; label: string }> = [
  { value: 'display_banner', label: 'Display Ads / Banner Ads' },
  { value: 'responsive_banner', label: 'Responsive Ads (Otomatis)' },
  { value: 'native', label: 'Native Ads (Editorial / Kartu Sponsor)' },
  { value: 'in_article', label: 'In-Article Ads' },
  { value: 'in_feed', label: 'In-Feed Ads' },
  { value: 'interstitial', label: 'Interstitial Ads (Fullscreen Overlay)' },
  { value: 'popup', label: 'Pop-up Ads (Terkontrol & Izin Admin)' },
  { value: 'video', label: 'Video Ads (Fullscreen Portrait 9:16)' },
  { value: 'sticky', label: 'Sticky Ads' },
  { value: 'anchor', label: 'Anchor Ads' },
  { value: 'multiplex', label: 'Multiplex Ads' },
  { value: 'mobile', label: 'Mobile Ads' },
];

const AD_SIZES: Array<{ value: PublisherAdSize; label: string }> = [
  { value: '300x250', label: '300x250 (Medium Rectangle)' },
  { value: '336x280', label: '336x280 (Large Rectangle)' },
  { value: '728x90', label: '728x90 (Leaderboard)' },
  { value: '970x90', label: '970x90 (Large Leaderboard)' },
  { value: '970x250', label: '970x250 (Billboard)' },
  { value: '320x50', label: '320x50 (Mobile Banner)' },
  { value: '320x100', label: '320x100 (Large Mobile Banner)' },
  { value: '300x600', label: '300x600 (Half Page / Skyscraper)' },
  { value: 'responsive', label: 'Responsive (Otomatis)' },
];

export function PublisherAdUnitsTab({ websites, onGoToWebsites, onNotify }: PublisherAdUnitsTabProps) {
  const { formatMoney } = useCurrency();
  const verifiedSites = websites.filter((w) => w.verificationStatus === 'verified');
  const selectableSites = verifiedSites.length > 0 ? verifiedSites : websites;

  const [units, setUnits] = useState<PublisherAdUnit[]>([]);
  const [deliveryBreakdown, setDeliveryBreakdown] = useState<
    Array<{
      unitId: string;
      websiteDomain: string;
      campaignId: string;
      validImpressions: number;
      validClicks: number;
      earningsUsd: number;
      lastServedAt?: string;
    }>
  >([]);
  const [unitLiveStatus, setUnitLiveStatus] = useState<Record<string, UnitLiveStatus>>({});
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const [websiteId, setWebsiteId] = useState('');
  const [name, setName] = useState('');
  const [format, setFormat] = useState<PublisherAdFormat>('display_banner');
  const [size, setSize] = useState<PublisherAdSize>('300x250');

  const [codeModalUnit, setCodeModalUnit] = useState<PublisherAdUnit | null>(null);
  const [editModalUnit, setEditModalUnit] = useState<PublisherAdUnit | null>(null);
  const [previewUnit, setPreviewUnit] = useState<PublisherAdUnit | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewLogs, setPreviewLogs] = useState<SdkDiagnosticLogLine[]>([]);
  const [previewResult, setPreviewResult] = useState<AdSdkDiagnosticResult | null>(null);
  const previewMountRef = useRef<HTMLDivElement | null>(null);

  // Diagnostic Console state
  const [diagTargetUrl, setDiagTargetUrl] = useState('');
  const [diagUnitId, setDiagUnitId] = useState('');
  const [diagBusy, setDiagBusy] = useState(false);
  const [diagResult, setDiagResult] = useState<AdSdkDiagnosticResult | null>(null);
  const [diagLogs, setDiagLogs] = useState<SdkDiagnosticLogLine[]>([]);
  const [downloadingLogs, setDownloadingLogs] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [embedPlatform, setEmbedPlatform] = useState<'html' | 'blogger' | 'php'>('html');
  const [embedTestMode, setEmbedTestMode] = useState(false);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [previewSimMode, setPreviewSimMode] = useState<'desktop' | 'mobile'>('desktop');
  const [previewMuted, setPreviewMuted] = useState(true);
  const [previewPlaying, setPreviewPlaying] = useState(true);
  const [runtimeConfig, setRuntimeConfig] = useState(() => getCachedPublicRuntimeConfig());

  useEffect(() => {
    void loadPublicRuntimeConfig().then((cfg) => {
      if (cfg) setRuntimeConfig(cfg);
    });
  }, []);

  useEffect(() => {
    if (!websiteId && selectableSites.length > 0) {
      setWebsiteId(selectableSites[0].id);
    }
  }, [websiteId, selectableSites]);

  useEffect(() => {
    if (!diagTargetUrl && selectableSites.length > 0) {
      setDiagTargetUrl(selectableSites[0].url || `https://${selectableSites[0].domain}`);
    }
  }, [diagTargetUrl, selectableSites]);

  useEffect(() => {
    if (!diagUnitId && units.length > 0) {
      setDiagUnitId(units[0].id);
    }
  }, [diagUnitId, units]);

  const liveSigRef = useRef<string>('');
  const fetchingUnitsRef = useRef(false);

  const fetchUnits = useCallback(async (opts?: { silent?: boolean }) => {
    const currentUser = auth.currentUser;
    if (!currentUser || fetchingUnitsRef.current) return;
    fetchingUnitsRef.current = true;
    const isSilent = Boolean(opts?.silent);
    if (!isSilent) setLoading(true);
    try {
      const idToken = await currentUser.getIdToken();
      const [apiResult, deliveryResult] = await Promise.all([
        fetch('/api/publisher/ad-units', {
          headers: { Authorization: `Bearer ${idToken}` },
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch('/api/publisher/delivery-insights', {
          headers: { Authorization: `Bearer ${idToken}` },
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);

      const apiItems: PublisherAdUnit[] = Array.isArray(apiResult?.items) ? apiResult.items : [];
      const sorted = [...apiItems].sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );
      setUnits(sorted);
      if (Array.isArray(deliveryResult?.slots)) {
        setDeliveryBreakdown(deliveryResult.slots);
      }
    } catch {
      // ignore transient errors
    } finally {
      fetchingUnitsRef.current = false;
      if (!isSilent) setLoading(false);
    }
  }, []);

  const fetchUnitLiveStatuses = useCallback(async () => {
    if (!auth.currentUser) return;
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/sdk/unit-status', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.units && typeof data.units === 'object') {
          setUnitLiveStatus(data.units);
          const nextSig = Object.entries(data.units)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(
              ([uid, st]: [string, any]) =>
                `${uid}:${st?.impressionsLast60s || 0}:${st?.clicksLast60s || 0}:${st?.lastImpressionAt || ''}:${st?.lastClickAt || ''}`
            )
            .join('|');
          if (liveSigRef.current && nextSig !== liveSigRef.current) {
            void fetchUnits({ silent: true });
          }
          liveSigRef.current = nextSig;
        }
      }
    } catch {
      // ignore transient polling error
    }
  }, [fetchUnits]);

  useEffect(() => {
    void (async () => {
      await fetchUnits();
      await fetchUnitLiveStatuses();
    })();
  }, [fetchUnits, fetchUnitLiveStatuses]);

  // Periodically refresh 60s active status window & units every 12s and on tab focus
  useEffect(() => {
    const syncNow = () => {
      if (document.visibilityState === 'visible') {
        void fetchUnitLiveStatuses();
        void fetchUnits({ silent: true });
      }
    };
    const id = window.setInterval(syncNow, 12000);
    const onVis = () => {
      if (document.visibilityState === 'visible') syncNow();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', syncNow);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', syncNow);
    };
  }, [fetchUnitLiveStatuses, fetchUnits]);

  // Real-time WebSocket updates for ad impressions & 60s Status Badge
  const { connected: wsConnected } = useRealtimeSocket('user', (evt) => {
    if (evt.type === 'ad:unit_status' && evt.data?.unitId) {
      setUnitLiveStatus((prev) => ({
        ...prev,
        [evt.data.unitId]: evt.data as UnitLiveStatus,
      }));
      void fetchUnits({ silent: true });
    } else if (evt.type === 'ad:impression' || evt.type === 'ad:click') {
      void fetchUnits({ silent: true });
    }
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;
    const site = selectableSites.find((s) => s.id === websiteId);
    if (!site) {
      onNotify('error', 'Pilih website terlebih dahulu.');
      return;
    }
    setCreating(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/publisher/ad-units', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          websiteId: site.id,
          websiteName: site.name,
          websiteDomain: site.domain,
          name: name.trim(),
          format,
          size,
          category: site.category || '',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || 'Gagal membuat unit iklan.');

      setName('');
      await fetchUnits();
      if (data?.unit) setCodeModalUnit(data.unit);
      onNotify('success', `Unit iklan "${data?.unit?.name}" berhasil dibuat & tersimpan permanen.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal membuat unit iklan.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleStatus = async (unit: PublisherAdUnit) => {
    if (!auth.currentUser) return;
    try {
      const idToken = await auth.currentUser.getIdToken();
      const nextStatus = unit.status === 'active' ? 'paused' : 'active';
      const resp = await fetch(`/api/publisher/ad-units/${encodeURIComponent(unit.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!resp.ok) throw new Error('Gagal mengubah status unit iklan.');
      await fetchUnits({ silent: true });
      onNotify('info', `Unit "${unit.name}" sekarang ${nextStatus.toUpperCase()}.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memperbarui status.');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModalUnit || !auth.currentUser) return;
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch(`/api/publisher/ad-units/${encodeURIComponent(editModalUnit.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          name: editModalUnit.name,
          format: editModalUnit.format,
          size: editModalUnit.size,
        }),
      });
      if (!resp.ok) throw new Error('Gagal memperbarui unit iklan.');
      setEditModalUnit(null);
      await fetchUnits({ silent: true });
      onNotify('success', 'Konfigurasi unit iklan berhasil diperbarui.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan perubahan.');
    }
  };

  const handleDelete = async (unit: PublisherAdUnit) => {
    if (!auth.currentUser) return;
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch(`/api/publisher/ad-units/${encodeURIComponent(unit.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!resp.ok) throw new Error('Gagal menghapus unit iklan.');
      await fetchUnits();
      onNotify('info', `Unit iklan "${unit.name}" dihapus.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus unit iklan.');
    }
  };

  const handleRegenerateCode = async (unit: PublisherAdUnit) => {
    if (!auth.currentUser) return;
    setRegeneratingId(unit.id);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch(`/api/publisher/ad-units/${encodeURIComponent(unit.id)}/regenerate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.unit) throw new Error(data?.error || 'Gagal memperbarui kode iklan.');
      const updated = data.unit as PublisherAdUnit;
      setUnits((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      setCodeModalUnit(updated);
      onNotify('success', `Kode embed unit "${updated.name}" diperbarui ke v${updated.codeVersion || 2}.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal regenerate kode iklan.');
    } finally {
      setRegeneratingId(null);
    }
  };

  const handleOpenAdPreview = async (unit: PublisherAdUnit) => {
    setPreviewUnit(unit);
    setPreviewBusy(true);
    setPreviewLogs([]);
    setPreviewResult(null);

    // Wait one animation frame for previewMountRef container to mount
    window.setTimeout(async () => {
      try {
        const result = await runAdSdkDiagnostics({
          targetUrl: `https://${unit.websiteDomain || 'preview.shortlinku.local'}`,
          unitId: unit.id,
          size: unit.size,
          mountContainer: previewMountRef.current,
          onLog: (line) => setPreviewLogs((prev) => [...prev.slice(-24), line]),
        });
        setPreviewResult(result);
        await fetchUnitLiveStatuses();
      } catch (err: any) {
        onNotify('error', err?.message || 'Gagal menjalankan Ad Preview.');
      } finally {
        setPreviewBusy(false);
      }
    }, 80);
  };

  const handleRunDiagnostics = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!diagTargetUrl.trim()) {
      onNotify('error', 'Masukkan URL website tujuan untuk pengujian.');
      return;
    }
    setDiagBusy(true);
    setDiagLogs([]);
    setDiagResult(null);
    try {
      const selectedUnit = units.find((u) => u.id === diagUnitId);
      const res = await runAdSdkDiagnostics({
        targetUrl: diagTargetUrl.trim(),
        unitId: diagUnitId.trim(),
        size: selectedUnit?.size || '300x250',
        onLog: (line) => setDiagLogs((prev) => [...prev.slice(-29), line]),
      });
      setDiagResult(res);
      if (res.ok) {
        onNotify('success', 'Konfigurasi Ad SDK & konektivitas lintas-domain tervalidasi sehat.');
      } else {
        onNotify('info', 'Pemeriksaan diagnostik selesai. Periksa detail hasil di bawah.');
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menjalankan Diagnostic Console.');
    } finally {
      setDiagBusy(false);
    }
  };

  const handleDownloadErrors = async () => {
    setDownloadingLogs(true);
    try {
      const count = await downloadSdkErrorLogsJson();
      onNotify('success', `Berhasil mengunduh ${count} log error SDK terbaru (.json).`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengunduh log error SDK.');
    } finally {
      setDownloadingLogs(false);
    }
  };

  const buildAdSnippet = (
    unit: PublisherAdUnit,
    mode: 'html' | 'blogger' | 'php' = 'html',
    testMode = false
  ) => {
    return buildUniversalAdEmbedSnippet(unit, mode, {
      testMode,
      sdkBaseUrl: runtimeConfig?.sdkBaseUrl,
    });
  };

  const openCodeModal = (unit: PublisherAdUnit) => {
    setEmbedTestMode(false);
    setCodeModalUnit(unit);
  };

  const copySnippet = async (text: string, key: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(key);
    onNotify('success', 'Kode iklan berhasil disalin ke clipboard.');
    setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Ad Unit Management &amp; Diagnostic SDK
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Buat unit iklan lintas-domain Shortlinku Ad Exchange, pantau Status Badge real-time 60 detik, dan uji konektivitas di website eksternal Anda.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${
              wsConnected
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400'
                : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${wsConnected ? 'animate-pulse' : ''}`} />
            <span>{wsConnected ? 'WebSocket Live' : 'Polling 15s'}</span>
          </span>
        </div>
      </div>

      {websites.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3 shadow-sm">
          <p className="text-sm text-slate-700 dark:text-slate-300">
            Anda belum memiliki domain terdaftar. Tambahkan website Anda terlebih dahulu di menu <strong>Create Websites → My Website</strong>.
          </p>
          <button
            type="button"
            onClick={onGoToWebsites}
            className="px-4 py-2 bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-700 hover:to-blue-600 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            Buka My Website
          </button>
        </div>
      ) : (
        <form
          onSubmit={handleCreate}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Buat Unit Iklan Baru</h2>
            {verifiedSites.length === 0 && (
              <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                Catatan: Verifikasi domain di My Website memastikan penayangan optimal di website lain.
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Website Tujuan *
              </label>
              <select
                value={websiteId}
                onChange={(e) => setWebsiteId(e.target.value)}
                required
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
              >
                {selectableSites.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.domain}) {w.verificationStatus === 'verified' ? '✓' : `[${w.verificationStatus}]`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nama Unit Iklan *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Sidebar Banner 300x250"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Format Iklan *
              </label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as PublisherAdFormat)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
              >
                {AD_FORMATS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Ukuran Iklan *
              </label>
              <select
                value={size}
                onChange={(e) => setSize(e.target.value as PublisherAdSize)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
              >
                {AD_SIZES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-700 hover:to-blue-600 disabled:opacity-60 text-white text-xs font-semibold rounded-xl cursor-pointer shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>{creating ? 'Membuat Unit...' : 'Generate Ad Unit & Kode JS'}</span>
          </button>
        </form>
      )}

      {/* Units Table with Real-time Status Badge (60s window) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-sm text-slate-900 dark:text-white">
            Daftar Ad Units ({units.length})
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Status Live dihitung dari tayangan nyata dalam 60 detik terakhir
          </span>
        </div>

        {loading ? (
          <p className="p-6 text-xs text-slate-500 dark:text-slate-400">Memuat unit iklan...</p>
        ) : units.length === 0 ? (
          <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
            Belum ada unit iklan. Buat unit iklan pertama Anda menggunakan formulir di atas.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-4">Ad Unit &amp; ID</th>
                  <th className="py-3 px-4">Website Domain</th>
                  <th className="py-3 px-4">Format &amp; Ukuran</th>
                  <th className="py-3 px-4">Dibuat &amp; Status</th>
                  <th className="py-3 px-4 text-right">Impressions</th>
                  <th className="py-3 px-4 text-right">Valid Clicks (CTR)</th>
                  <th className="py-3 px-4 text-right">Est. Earnings</th>
                  <th className="py-3 px-4">Live Status (60s)</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {units.map((u) => {
                  const ctr = u.impressions > 0 ? ((u.clicks / u.impressions) * 100).toFixed(2) : '0.00';
                  const live = unitLiveStatus[u.id];
                  const isLiveActive = Boolean(live?.activeLast60s);
                  const hasLiveErr = Boolean(live?.lastError);
                  const siteObj = websites.find((w) => w.id === u.websiteId);
                  const domainStatus = siteObj?.verificationStatus || 'pending';
                  const domainLabel =
                    domainStatus === 'verified'
                      ? 'Approved'
                      : domainStatus === 'suspended'
                      ? 'Suspended'
                      : domainStatus === 'rejected'
                      ? 'Rejected'
                      : 'Pending';

                  return (
                    <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <p className="font-bold text-slate-900 dark:text-white">{u.name}</p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {u.id} · v{u.codeVersion || 1}
                        </p>
                        <p className="text-[10px] font-mono text-slate-400">
                          Pub: {u.userId.slice(0, 12)}...
                        </p>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        <p className="font-medium">{u.websiteName}</p>
                        <p className="text-[11px] font-mono text-slate-400">{u.websiteDomain}</p>
                        <p
                          className={`text-[10px] font-semibold mt-0.5 ${
                            domainStatus === 'verified'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : domainStatus === 'suspended' || domainStatus === 'rejected'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          Domain: {domainLabel}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-200">
                        <p>{AD_FORMATS.find((f) => f.value === u.format)?.label || u.format}</p>
                        <p className="text-[11px] text-slate-500">{u.size}</p>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p className="text-slate-700 dark:text-slate-300 font-mono text-[11px]">
                          {u.createdAt ? new Date(u.createdAt).toLocaleDateString('id-ID') : '-'}
                        </p>
                        <p
                          className={`text-[11px] font-bold uppercase mt-0.5 ${
                            u.status === 'active'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {u.status}
                        </p>
                        <p
                          className={`text-[10px] font-semibold mt-0.5 ${
                            (u.approvalStatus || 'approved') === 'approved'
                              ? 'text-blue-600 dark:text-blue-400'
                              : u.approvalStatus === 'rejected'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          Review: {(u.approvalStatus || 'approved').toUpperCase()}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums dark:text-slate-200">
                        {u.impressions.toLocaleString('id-ID')}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums dark:text-slate-200">
                        {u.clicks.toLocaleString('id-ID')} ({ctr}%)
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatMoney(u.earningsUsd)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="space-y-0.5">
                          <span
                            title={
                              isLiveActive
                                ? `${live.impressionsLast60s} tayangan ditangkap dalam 60 detik terakhir`
                                : live?.lastError || 'Belum ada tayangan masuk dalam 60 detik terakhir'
                            }
                            className={`inline-flex items-center gap-1.5 font-semibold ${
                              isLiveActive
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full ${
                                isLiveActive ? 'bg-emerald-500 animate-pulse' : 'bg-red-500'
                              }`}
                            />
                            <span>
                              {isLiveActive
                                ? `Active (${live.impressionsLast60s}/60s)`
                                : hasLiveErr
                                ? 'Error'
                                : 'Inactive'}
                            </span>
                          </span>
                          <p className="text-[10px] font-mono uppercase text-slate-400">
                            {hasLiveErr ? live?.lastError : 'Standby'}
                          </p>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openCodeModal(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-900 dark:bg-blue-600 text-white rounded-lg text-[11px] font-semibold cursor-pointer"
                        >
                          <Code2 className="w-3 h-3" />
                          <span>Kode Iklan</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleOpenAdPreview(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 rounded-lg text-[11px] font-semibold cursor-pointer"
                          title="Preview Ad & Format Simulator"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Preview</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleStatus(u)}
                          className="p-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          title={u.status === 'active' ? 'Pause' : 'Resume'}
                        >
                          {u.status === 'active' ? <Pause className="w-3.5 h-3.5 inline" /> : <Play className="w-3.5 h-3.5 inline" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditModalUnit({ ...u })}
                          className="p-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          title="Edit Unit"
                        >
                          <Edit3 className="w-3.5 h-3.5 inline" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(u)}
                          className="p-1 text-red-700 dark:text-red-400 hover:text-red-900 cursor-pointer"
                          title="Hapus Unit"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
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

      {/* Advertiser Campaigns Served in Publisher Slots */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Iklan Advertiser yang Tayang di Slot Anda
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Distribusi nyata kampanye pengiklan pada slot Ad Unit Anda berdasarkan data Neon PostgreSQL.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {deliveryBreakdown.length} kampanye tercatat
          </span>
        </div>
        {deliveryBreakdown.length === 0 ? (
          <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
            Belum ada penayangan iklan advertiser yang tercatat di unit iklan Anda.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <th className="py-2.5 px-4">ID Kampanye Advertiser</th>
                  <th className="py-2.5 px-4">Ad Unit Target</th>
                  <th className="py-2.5 px-4">Domain</th>
                  <th className="py-2.5 px-4 text-right">Impressions Valid</th>
                  <th className="py-2.5 px-4 text-right">Clicks Valid</th>
                  <th className="py-2.5 px-4 text-right">Est. Pendapatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {deliveryBreakdown.map((item, idx) => (
                  <tr key={`${item.campaignId}-${item.unitId}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-mono text-slate-900 dark:text-white">
                      {item.campaignId}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300">
                      {item.unitId}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {item.websiteDomain || '-'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {Number(item.validImpressions || 0).toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {Number(item.validClicks || 0).toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatMoney(Number(item.earningsUsd || 0))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Diagnostic Console (CORS, DB Domain & Ad Unit Validation) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 shrink-0">
              <Terminal className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Diagnostic Console — Uji Penempatan Ad SDK Lintas Website
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Masukkan URL website eksternal tempat Anda memasang kode JS Shortlinku untuk memvalidasi kepemilikan domain DB, header CORS, keberadaan Ad Unit ID, serta mengirim sinyal <code>diagnostic-ping</code>.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={downloadingLogs}
            onClick={() => void handleDownloadErrors()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0 disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloadingLogs ? 'Mengunduh...' : 'Export 50 Error Logs (.json)'}</span>
          </button>
        </div>

        <form onSubmit={handleRunDiagnostics} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              URL Website Eksternal Target *
            </label>
            <input
              type="text"
              required
              value={diagTargetUrl}
              onChange={(e) => setDiagTargetUrl(e.target.value)}
              placeholder="https://websiteanda.com/artikel"
              className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Pilih Ad Unit ID *
            </label>
            <select
              value={diagUnitId}
              onChange={(e) => setDiagUnitId(e.target.value)}
              className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-800 dark:text-slate-100 font-mono"
            >
              <option value="">-- Pilih Ad Unit --</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.id})
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={diagBusy}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-60"
            >
              <Activity className="w-4 h-4" />
              <span>{diagBusy ? 'Menguji Koneksi...' : 'Jalankan Diagnostik SDK'}</span>
            </button>
          </div>
        </form>

        {(diagResult || diagLogs.length > 0) && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="lg:col-span-6 space-y-2.5">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Hasil Validasi Konfigurasi ({diagResult?.targetHost || diagTargetUrl})
              </p>
              {diagResult?.checks.map((chk) => (
                <div
                  key={chk.key}
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                    chk.status === 'pass'
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                      : chk.status === 'warn'
                      ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                      : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
                  }`}
                >
                  {chk.status === 'pass' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                  ) : chk.status === 'warn' ? (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                  )}
                  <div>
                    <p className="font-bold">{chk.label}</p>
                    <p className="opacity-90 mt-0.5 leading-relaxed">{chk.detail}</p>
                  </div>
                </div>
              ))}
              {diagResult && (
                <div className="flex flex-wrap gap-3 text-[11px] text-slate-600 dark:text-slate-400 font-mono pt-1">
                  <span>SDK JS CORS: {diagResult.corsScriptOk ? 'PASS' : 'FAIL'}</span>
                  <span>·</span>
                  <span>Serve API CORS: {diagResult.corsServeOk ? 'PASS' : 'FAIL'}</span>
                  <span>·</span>
                  <span>Heartbeat Ping: {diagResult.pingOk ? 'OK' : 'FAIL'}</span>
                </div>
              )}
            </div>

            <div className="lg:col-span-6 space-y-2">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Console Telemetry Steps
              </p>
              <div className="bg-slate-950 text-slate-200 rounded-xl p-3.5 font-mono text-[11px] max-h-56 overflow-y-auto space-y-1.5">
                {diagLogs.map((l, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <span
                      className={`shrink-0 ${
                        l.level === 'success'
                          ? 'text-emerald-400'
                          : l.level === 'warn'
                          ? 'text-amber-400'
                          : l.level === 'error'
                          ? 'text-red-400'
                          : 'text-blue-400'
                      }`}
                    >
                      [{l.step}]
                    </span>
                    <span className="break-words">{l.message}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Ad Code Modal */}
      {codeModalUnit && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" onClick={() => setCodeModalUnit(null)}>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Kode Embed Iklan — {codeModalUnit.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tempelkan HTML &amp; script di posisi tempat iklan ingin ditampilkan di website Anda ({codeModalUnit.websiteDomain}).
                </p>
              </div>
              <button type="button" onClick={() => setCodeModalUnit(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: 'html', label: 'HTML / WordPress' },
                    { id: 'blogger', label: 'Blogger (Gadget & Tema XML)' },
                    { id: 'php', label: 'Website PHP' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setEmbedPlatform(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border transition-colors ${
                      embedPlatform === tab.id
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={embedTestMode}
                  onChange={(e) => setEmbedTestMode(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>Mode Uji (Tampilkan Banner Test, 0 Biaya)</span>
              </label>
            </div>

            <pre className="bg-slate-950 text-slate-100 p-4 rounded-xl text-[11px] font-mono overflow-x-auto leading-relaxed whitespace-pre-wrap break-all">
              {buildAdSnippet(codeModalUnit, embedPlatform, embedTestMode)}
            </pre>

            {runtimeConfig && !runtimeConfig.sdkUsesPublicDomain && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                <p className="font-bold">Status SDK_BASE_URL: NOT CONFIGURED</p>
                <p>
                  URL Production untuk <code>SDK_BASE_URL</code> belum dikonfigurasi dan fallback Preview (<code>ais-pre</code> / <code>ais-dev</code>) sengaja dinonaktifkan karena terhalang gerbang cookie AI Studio. Setelah hosting Google Cloud Run (<code>*.run.app</code>) atau custom domain tersedia dan Secret <code>SDK_BASE_URL</code> diisi, snippet Blogger di atas akan otomatis terisi dengan URL publik tanpa cookie/login.
                </p>
              </div>
            )}

            <div className="rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 p-3.5 text-xs text-blue-900 dark:text-blue-200 space-y-1.5">
              {embedPlatform === 'blogger' ? (
                <>
                  <p className="font-bold">Cara Pasang di Postingan, Gadget &amp; Tema Blogger:</p>
                  <p>1. <strong>Dalam Postingan Artikel:</strong> Buka Postingan → klik ikon <strong>Pensil</strong> di kiri atas → ganti ke <strong>Tampilan HTML</strong> → tempel kode di posisi yang diinginkan → <strong>Publikasikan</strong>.</p>
                  <p>2. <strong>Sidebar / Tema XML:</strong> Tempel di <strong>Tata Letak → Tambahkan Gadget → HTML/JavaScript</strong> atau di <strong>Tema → Edit HTML</strong> (kode sudah XML-safe tanpa karakter terlarang).</p>
                  <p>3. Pastikan domain blog Anda (<code>{codeModalUnit.websiteDomain}</code>) terdaftar di <strong>My Website</strong>. Untuk memverifikasi tata letak sebelum kampanye aktif penuh, aktifkan sementara <strong>Mode Uji</strong> lalu nonaktifkan kembali untuk traffic live.</p>
                </>
              ) : embedPlatform === 'php' ? (
                <>
                  <p className="font-bold">Cara Pasang di Website PHP:</p>
                  <p>1. Tempelkan snippet di template PHP (mis. <code>header.php</code>, <code>sidebar.php</code>, atau di tengah artikel).</p>
                  <p>2. Pastikan domain website PHP Anda cocok dengan domain yang terdaftar di <strong>My Website</strong>.</p>
                </>
              ) : (
                <>
                  <p className="font-bold">Penayangan Lintas Domain Standalone (Blogger / PHP / WordPress / HTML):</p>
                  <p>Kode embed memuat materi iklan Advertiser aktif langsung secara lintas-domain tanpa terblokir proxy otorisasi, serta mencatat tayangan &amp; klik nyata ke status <strong>Live Status (60s)</strong> secara real-time. Banner uji hanya muncul jika <strong>Mode Uji</strong> diaktifkan.</p>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={regeneratingId === codeModalUnit.id}
                onClick={() => void handleRegenerateCode(codeModalUnit)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${regeneratingId === codeModalUnit.id ? 'animate-spin' : ''}`} />
                <span>{regeneratingId === codeModalUnit.id ? 'Memperbarui...' : 'Regenerate Code'}</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void copySnippet(buildAdSnippet(codeModalUnit, embedPlatform, embedTestMode), codeModalUnit.id)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-blue-600 to-blue-500 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedId === codeModalUnit.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId === codeModalUnit.id ? 'Tersalin!' : 'Salin Kode Iklan'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCodeModalUnit(null)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 text-xs font-semibold rounded-xl dark:text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editModalUnit && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveEdit} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Edit Unit Iklan</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Unit</label>
              <input
                type="text"
                required
                value={editModalUnit.name}
                onChange={(e) => setEditModalUnit({ ...editModalUnit, name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Format</label>
                <select
                  value={editModalUnit.format}
                  onChange={(e) => setEditModalUnit({ ...editModalUnit, format: e.target.value as PublisherAdFormat })}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
                >
                  {AD_FORMATS.map((f) => (
                    <option key={f.value} value={f.value}>{f.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Ukuran</label>
                <select
                  value={editModalUnit.size}
                  onChange={(e) => setEditModalUnit({ ...editModalUnit, size: e.target.value as PublisherAdSize })}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
                >
                  {AD_SIZES.map((s) => (
                    <option key={s.value} value={s.value}>{s.value}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditModalUnit(null)} className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold dark:text-slate-200 cursor-pointer">
                Batal
              </button>
              <button type="submit" className="px-4 py-2 bg-gradient-to-r from-blue-600 to-blue-500 text-white rounded-xl text-xs font-semibold cursor-pointer">
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Live Ad Preview & Format Simulator Modal */}
      {previewUnit && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" onClick={() => setPreviewUnit(null)}>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-3xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Ad Preview &amp; Format Simulator
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {previewUnit.name} · {previewUnit.format} ({previewUnit.size}) · Domain: {previewUnit.websiteDomain}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setPreviewSimMode('desktop')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded cursor-pointer ${
                      previewSimMode === 'desktop'
                        ? 'bg-white dark:bg-slate-900 font-bold text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    <span>Desktop</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewSimMode('mobile')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded cursor-pointer ${
                      previewSimMode === 'mobile'
                        ? 'bg-white dark:bg-slate-900 font-bold text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Mobile</span>
                  </button>
                </div>
                <button type="button" onClick={() => setPreviewUnit(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer p-1">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Interactive Visual Format Preview (9:16 Portrait Video, Interstitial, Pop-up, Native) */}
            {(previewUnit.format === 'video' || previewUnit.format === 'interstitial' || previewUnit.format === 'popup' || previewUnit.format === 'native') && (
              <div className="p-4 bg-slate-950 rounded-xl border border-slate-800 text-white space-y-3">
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-300">
                  <span>
                    Simulasi Tampilan{' '}
                    {previewUnit.format === 'video'
                      ? 'Fullscreen Portrait Video (9:16)'
                      : previewUnit.format === 'interstitial'
                      ? 'Fullscreen Interstitial Overlay'
                      : previewUnit.format === 'popup'
                      ? 'Pop-up Modal Terjadwal (Kebijakan Admin)'
                      : 'Native Editorial Card'}
                  </span>
                  <span>{previewSimMode === 'mobile' ? 'Mobile Viewport' : 'Desktop Viewport'}</span>
                </div>

                {previewUnit.format === 'video' ? (
                  <div className="relative rounded-xl overflow-hidden bg-slate-900/80 border border-white/10 p-4 flex justify-center">
                    <div className="absolute inset-0 bg-gradient-to-br from-blue-900/40 via-slate-950 to-indigo-950/60 blur-2xl opacity-75 pointer-events-none" />
                    <div
                      className={`relative z-10 aspect-[9/16] bg-black rounded-xl overflow-hidden border border-white/15 shadow-2xl flex flex-col justify-between ${
                        previewSimMode === 'mobile' ? 'w-[240px]' : 'w-[220px]'
                      }`}
                    >
                      <div className="flex items-center justify-between p-2.5 text-[10px]">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewPlaying((p) => !p)}
                            className="w-6 h-6 rounded-full bg-slate-900/80 border border-white/20 flex items-center justify-center cursor-pointer"
                            title={previewPlaying ? 'Jeda' : 'Putar'}
                          >
                            {previewPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewMuted((m) => !m)}
                            className="w-6 h-6 rounded-full bg-slate-900/80 border border-white/20 flex items-center justify-center cursor-pointer"
                            title={previewMuted ? 'Unmute' : 'Mute'}
                          >
                            {previewMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                          </button>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-slate-900/85 border border-white/15 font-mono">
                          Lewati dalam 5d
                        </span>
                      </div>
                      <div className="px-4 text-center space-y-1.5">
                        <div className="text-[10px] font-mono uppercase tracking-widest text-blue-300">
                          9:16 Vertical Player
                        </div>
                        <p className="text-xs font-bold">
                          {previewPlaying ? 'Video Iklan Diputar (Muted Autoplay)' : 'Video Dijeda'}
                        </p>
                      </div>
                      <div className="bg-gradient-to-t from-black via-black/80 to-transparent p-3 space-y-2">
                        <div className="h-1 bg-white/20 rounded-full overflow-hidden">
                          <div className="h-full w-2/5 bg-[#1769FF]" />
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] text-slate-400">Ads by Shortlinku</span>
                          <span className="px-2.5 py-1 bg-[#1769FF] rounded-lg text-[10px] font-semibold">
                            Kunjungi Situs
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className={`mx-auto bg-white dark:bg-slate-900 text-slate-900 dark:text-white rounded-xl p-4 border border-slate-700 space-y-2.5 ${previewSimMode === 'mobile' ? 'max-w-[300px]' : 'max-w-md'}`}>
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                      <span>SPONSORED · {previewUnit.format.toUpperCase()}</span>
                      <span>Tutup (✕)</span>
                    </div>
                    <div className="h-28 rounded-lg bg-gradient-to-br from-blue-600 to-slate-900 text-white p-3.5 flex flex-col justify-end">
                      <p className="text-sm font-bold">Contoh Materi Iklan Aktif Shortlinku</p>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[10px] text-slate-500 font-semibold">Ads by Shortlinku · Laporkan</span>
                      <span className="px-3 py-1 bg-[#1769FF] text-white rounded-lg text-[11px] font-semibold">
                        Kunjungi
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Live DOM Container (Rendered by <code>/ads.js</code> &amp; <code>/sdk/adnetwork.js</code>)
                </span>
                {previewBusy && <span className="text-[11px] font-mono text-blue-600 dark:text-blue-400">Loading SDK...</span>}
              </div>
              <div ref={previewMountRef} className="min-h-[120px] flex items-center justify-center bg-white dark:bg-slate-950 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-3" />
              {previewResult && (
                <div className="flex flex-wrap gap-3 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                  <span>CORS: {previewResult.corsServeOk ? 'OK' : 'ERR'}</span>
                  <span>·</span>
                  <span>Ping: {previewResult.pingOk ? 'OK' : 'ERR'}</span>
                  <span>·</span>
                  <span>Render: {previewResult.clickCallbackReady ? 'FILLED' : 'STANDBY'}</span>
                  <span>·</span>
                  <span>Impression Hook: {previewResult.impressionCaptured ? 'CAPTURED' : 'STANDBY'}</span>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Temporary Test Script (Tempel di Website Anda untuk Pengujian Live)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    void copySnippet(
                      buildTestPlacementSnippet(previewUnit.id, previewUnit.size, runtimeConfig?.sdkBaseUrl),
                      `test_${previewUnit.id}`
                    )
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 cursor-pointer"
                >
                  {copiedId === `test_${previewUnit.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>Salin Test Script</span>
                </button>
              </div>
              <pre className="bg-slate-950 text-slate-100 p-3 rounded-xl text-[11px] font-mono overflow-x-auto leading-relaxed">
                {buildTestPlacementSnippet(previewUnit.id, previewUnit.size, runtimeConfig?.sdkBaseUrl)}
              </pre>
            </div>

            {previewLogs.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Diagnostic Execution Log
                </span>
                <div className="bg-slate-950 text-slate-300 rounded-xl p-3 font-mono text-[11px] max-h-40 overflow-y-auto space-y-1">
                  {previewLogs.map((l, idx) => (
                    <div key={idx}>
                      <span className="text-blue-400">[{l.step}]</span> {l.message}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
