import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Edit3,
  Eye,
  Maximize2,
  Monitor,
  MoreVertical,
  Play,
  Pause,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { useCurrency } from '../../context/CurrencyContext';
import { useRealtimeSocket } from '../../lib/useRealtimeSocket';
import { AdUnitVisualPreviewModal } from './AdUnitVisualPreviewModal';
import {
  buildUniversalAdEmbedSnippet,
  getCachedPublicRuntimeConfig,
  loadPublicRuntimeConfig,
} from '../../lib/debug_ad_sdk';
import { PublisherAdFormat, PublisherAdSize, PublisherAdUnit, Website } from '../../types';

interface PublisherAdUnitsTabProps {
  websites: Website[];
  onGoToWebsites: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const AD_FORMATS: Array<{ value: PublisherAdFormat; label: string }> = [
  { value: 'display_banner', label: 'Display Ads / Banner Ads' },
  { value: 'responsive_banner', label: 'Responsive Ads (Otomatis)' },
  { value: 'native', label: 'Native Ads' },
  { value: 'in_article', label: 'In-Article Ads' },
  { value: 'in_feed', label: 'In-Feed Ads' },
  { value: 'interstitial', label: 'Interstitial Ads' },
  { value: 'popup', label: 'Pop-up Ads' },
  { value: 'video', label: 'Video Interstitial Ads' },
  { value: 'video_in_slot', label: 'Video Ads In-Slot' },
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
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const [websiteId, setWebsiteId] = useState('');
  const [name, setName] = useState('');
  const [format, setFormat] = useState<PublisherAdFormat>('display_banner');
  const [size, setSize] = useState<PublisherAdSize>('300x250');

  const [codeModalUnit, setCodeModalUnit] = useState<PublisherAdUnit | null>(null);
  const [editModalUnit, setEditModalUnit] = useState<PublisherAdUnit | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteConfirmUnit, setDeleteConfirmUnit] = useState<PublisherAdUnit | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [openMenu, setOpenMenu] = useState<{
    unit: PublisherAdUnit;
    top: number;
    left: number;
    openUpward: boolean;
  } | null>(null);

  const [previewUnit, setPreviewUnit] = useState<PublisherAdUnit | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [embedPlatform, setEmbedPlatform] = useState<'html' | 'blogger' | 'php'>('html');
  const [embedTestMode, setEmbedTestMode] = useState(false);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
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
    if (!openMenu) return;
    const close = () => setOpenMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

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

  useEffect(() => {
    void fetchUnits();
  }, [fetchUnits]);

  // Periodically refresh units & performance metrics every 12s and on tab focus
  useEffect(() => {
    const syncNow = () => {
      if (document.visibilityState === 'visible') {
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
  }, [fetchUnits]);

  // Real-time WebSocket updates for ad impressions & clicks
  useRealtimeSocket('user', (evt) => {
    if (evt.type === 'ad:unit_status' || evt.type === 'ad:impression' || evt.type === 'ad:click') {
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
    if (!auth.currentUser || togglingId) return;
    setTogglingId(unit.id);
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
      onNotify(
        'success',
        nextStatus === 'paused'
          ? `Ad Unit "${unit.name}" berhasil dijeda (Paused).`
          : `Ad Unit "${unit.name}" berhasil diaktifkan kembali (Active).`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memperbarui status.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModalUnit || !auth.currentUser || savingEdit) return;
    setSavingEdit(true);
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
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async (unit: PublisherAdUnit) => {
    if (!auth.currentUser || deletingId) return;
    setDeletingId(unit.id);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch(`/api/publisher/ad-units/${encodeURIComponent(unit.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!resp.ok) throw new Error('Gagal menghapus unit iklan.');
      setDeleteConfirmUnit(null);
      await fetchUnits();
      onNotify('success', `Ad Unit "${unit.name}" berhasil dihapus.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus unit iklan.');
    } finally {
      setDeletingId(null);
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

  const handleOpenAdPreview = (unit: PublisherAdUnit) => {
    setPreviewUnit(unit);
  };

  const handleOpenActionMenu = (e: React.MouseEvent<HTMLButtonElement>, unit: PublisherAdUnit) => {
    e.stopPropagation();
    if (openMenu?.unit.id === unit.id) {
      setOpenMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 192;
    const menuHeight = 232;
    const left = Math.min(Math.max(12, rect.right - menuWidth), window.innerWidth - menuWidth - 12);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < menuHeight && rect.top > menuHeight;
    const top = openUpward ? rect.top - 6 : rect.bottom + 6;
    setOpenMenu({ unit, top, left, openUpward });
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
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          Ad Unit Management
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Kelola unit iklan lintas-domain Shortlinku Ad Exchange, pantau performa tayangan dan klik, serta ambil kode embed untuk website Anda.
        </p>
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
                onChange={(e) => {
                  const nextFmt = e.target.value as PublisherAdFormat;
                  setFormat(nextFmt);
                  if (nextFmt === 'video' || nextFmt === 'video_in_slot' || nextFmt === 'responsive_banner') {
                    setSize('responsive');
                  }
                }}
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

      {/* Ad Units List (Desktop Table & Mobile Responsive Cards) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-semibold text-sm text-slate-900 dark:text-white">
            Daftar Ad Units
          </h2>
        </div>

        {loading ? (
          <p className="p-6 text-xs text-slate-500 dark:text-slate-400">Memuat unit iklan...</p>
        ) : units.length === 0 ? (
          <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
            Belum ada unit iklan. Buat unit iklan pertama Anda menggunakan formulir di atas.
          </p>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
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
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {units.map((u) => {
                    const ctr = u.impressions > 0 ? ((u.clicks / u.impressions) * 100).toFixed(2) : '0.00';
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
                    const formatLabel = AD_FORMATS.find((f) => f.value === u.format)?.label || u.format;
                    const isMenuOpen = openMenu?.unit.id === u.id;

                    return (
                      <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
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
                          <p>{formatLabel}</p>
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
                            {u.status === 'active' ? 'Active' : 'Paused'}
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
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            aria-label={`Menu aksi untuk ${u.name}`}
                            aria-haspopup="menu"
                            aria-expanded={isMenuOpen}
                            onClick={(e) => handleOpenActionMenu(e, u)}
                            className={`inline-flex items-center justify-center w-9 h-9 rounded-lg border transition-colors cursor-pointer ${
                              isMenuOpen
                                ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-900 dark:text-white'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile & Tablet Responsive Cards */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {units.map((u) => {
                const ctr = u.impressions > 0 ? ((u.clicks / u.impressions) * 100).toFixed(2) : '0.00';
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
                const formatLabel = AD_FORMATS.find((f) => f.value === u.format)?.label || u.format;
                const isMenuOpen = openMenu?.unit.id === u.id;

                return (
                  <div key={u.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-bold text-sm text-slate-900 dark:text-white truncate">{u.name}</p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 break-all">
                          {u.id} · v{u.codeVersion || 1}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-[11px] font-bold uppercase ${
                            u.status === 'active'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {u.status === 'active' ? 'Active' : 'Paused'}
                        </span>
                        <button
                          type="button"
                          aria-label={`Menu aksi untuk ${u.name}`}
                          aria-haspopup="menu"
                          aria-expanded={isMenuOpen}
                          onClick={(e) => handleOpenActionMenu(e, u)}
                          className={`inline-flex items-center justify-center w-10 h-10 rounded-lg border transition-colors cursor-pointer ${
                            isMenuOpen
                              ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-900 dark:text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{u.websiteDomain}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold ${
                          domainStatus === 'verified'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : domainStatus === 'suspended' || domainStatus === 'rejected'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        Domain: {domainLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{formatLabel} ({u.size})</span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Impressions</p>
                        <p className="text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                          {u.impressions.toLocaleString('id-ID')}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Clicks (CTR)</p>
                        <p className="text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                          {u.clicks.toLocaleString('id-ID')} ({ctr}%)
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Est. Earnings</p>
                        <p className="text-xs font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                          {formatMoney(u.earningsUsd)}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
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

      {/* Floating Three-Dot Dropdown Menu */}
      {openMenu && (
        <div
          role="menu"
          aria-label={`Aksi untuk ${openMenu.unit.name}`}
          onClick={(e) => e.stopPropagation()}
          style={{
            top: `${openMenu.top}px`,
            left: `${openMenu.left}px`,
          }}
          className={`fixed z-50 w-48 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1.5 text-xs ${
            openMenu.openUpward ? '-translate-y-full' : ''
          }`}
        >
          <button
            type="button"
            role="menuitem"
            disabled={togglingId === openMenu.unit.id}
            onClick={() => {
              const target = openMenu.unit;
              setOpenMenu(null);
              void handleToggleStatus(target);
            }}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {openMenu.unit.status === 'active' ? (
              <Pause className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            ) : (
              <Play className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
            <span>{openMenu.unit.status === 'active' ? 'Pause' : 'Resume'}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = openMenu.unit;
              setOpenMenu(null);
              setEditModalUnit({ ...target });
            }}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Edit3 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
            <span>Edit</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = openMenu.unit;
              setOpenMenu(null);
              void handleOpenAdPreview(target);
            }}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Eye className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Preview</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = openMenu.unit;
              setOpenMenu(null);
              openCodeModal(target);
            }}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Code2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>Kode Iklan</span>
          </button>

          <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = openMenu.unit;
              setOpenMenu(null);
              setDeleteConfirmUnit(target);
            }}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span>Delete</span>
          </button>
        </div>
      )}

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
                <span>
                  {codeModalUnit.format === 'video'
                    ? 'Mode Uji (Preview Video Aktif, 0 Biaya)'
                    : 'Mode Uji (Preview Slot, 0 Biaya)'}
                </span>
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
                  <p>3. Pastikan domain blog Anda (<code>{codeModalUnit.websiteDomain}</code>) terdaftar di <strong>My Website</strong>. Untuk unit <strong>Video Ads</strong>, hanya kampanye Video aktif dengan URL video valid yang dapat tayang (Strict No Fill tanpa fallback banner).</p>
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
                  <p>Kode embed memuat materi iklan Advertiser aktif sesuai format unit secara lintas-domain dan mencatat tayangan &amp; klik valid secara real-time. Untuk unit <strong>Video Ads</strong>, hanya inventory video valid yang ditayangkan (Strict No Fill tanpa fallback banner).</p>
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
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => setEditModalUnit(null)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold dark:text-slate-200 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 bg-gradient-to-r from-blue-600 to-blue-500 text-white rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {savingEdit ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmUnit && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-ad-unit-title"
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onClick={() => {
            if (!deletingId) setDeleteConfirmUnit(null);
          }}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 id="delete-ad-unit-title" className="text-base font-bold text-slate-900 dark:text-white">
                  Hapus Ad Unit?
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Anda yakin ingin menghapus unit iklan{' '}
                  <strong className="text-slate-900 dark:text-white">{deleteConfirmUnit.name}</strong>{' '}
                  ({deleteConfirmUnit.websiteDomain})? Kode embed yang sudah terpasang tidak akan lagi menayangkan iklan setelah unit ini dihapus.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => setDeleteConfirmUnit(null)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => void handleConfirmDelete(deleteConfirmUnit)}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {deletingId === deleteConfirmUnit.id ? 'Menghapus...' : 'Hapus Ad Unit'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Visual Ad Preview Modal */}
      {previewUnit && (
        <AdUnitVisualPreviewModal unit={previewUnit} onClose={() => setPreviewUnit(null)} />
      )}
    </div>
  );
}
