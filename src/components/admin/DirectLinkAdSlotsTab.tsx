import React, { useCallback, useEffect, useState } from 'react';
import {
  Layers,
  Monitor,
  Smartphone,
  RefreshCw,
  Save,
  RotateCcw,
  CheckCircle2,
  ShieldCheck,
  AlertCircle,
  Clock,
  SlidersHorizontal,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { DirectLinkAdFormatKey, DirectLinkAdSlotsConfig } from '../../types';

interface DirectLinkAdSlotsTabProps {
  adminToken?: string;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

interface FormatMetricsRow {
  activeCampaigns: number;
  totalCampaigns: number;
  impressions: number;
  validImpressions: number;
  clicks: number;
  ctrPct: number;
}

interface SlotMetricsRow {
  impressions: number;
  validImpressions: number;
  clicks: number;
  ctrPct: number;
}

const FORMAT_ORDER: DirectLinkAdFormatKey[] = [
  'display_banner',
  'responsive',
  'interstitial',
  'native',
  'in_article',
  'in_feed',
  'popup',
];

const DEFAULT_CLIENT_CONFIG: DirectLinkAdSlotsConfig = {
  enabled: true,
  rotationStrategy: 'fair',
  allowFallbackFormat: true,
  preventInterstitialPopupOverlap: true,
  globalSessionCap: 10,
  interstitialTriggerDelaySeconds: 4,
  popupTriggerDelaySeconds: 7,
  timerSeconds: 5,
  formats: {
    display_banner: {
      enabled: true,
      label: 'Display / Banner Ads',
      description: 'Banner ukuran kreatif Advertiser (728x90, 300x250, 320x100, dll) tanpa pemotongan gambar.',
      maxPerSession: 4,
      cooldownSeconds: 15,
      priority: 1,
    },
    responsive: {
      enabled: true,
      label: 'Responsive Ads',
      description: 'Menyesuaikan lebar layar & ruang slot secara otomatis tanpa pergeseran tata letak (CLS).',
      maxPerSession: 3,
      cooldownSeconds: 20,
      priority: 2,
    },
    interstitial: {
      enabled: true,
      label: 'Interstitial Ads',
      description: 'Layar penuh dengan tombol tutup (X) jelas, jeda frekuensi, dan memulihkan posisi scroll.',
      maxPerSession: 1,
      cooldownSeconds: 180,
      priority: 3,
    },
    native: {
      enabled: true,
      label: 'Native Ads',
      description: 'Konten rekomendasi berlabel Iklan / Sponsored yang menyatu dengan tema artikel Shortlinku.',
      maxPerSession: 3,
      cooldownSeconds: 20,
      priority: 4,
    },
    in_article: {
      enabled: true,
      label: 'In-Article Ads',
      description: 'Disisipkan alami di antara paragraf artikel Publisher apabila jumlah paragraf mencukupi.',
      maxPerSession: 2,
      cooldownSeconds: 30,
      priority: 5,
      minParagraphs: 3,
    },
    in_feed: {
      enabled: true,
      label: 'In-Feed Ads',
      description: 'Tampil di antara daftar artikel terkait dengan label Sponsored dan kepadatan terkendali.',
      maxPerSession: 2,
      cooldownSeconds: 30,
      priority: 6,
      feedInterval: 2,
    },
    popup: {
      enabled: true,
      label: 'Pop-Up Ads',
      description: 'Modal mengambang terkontrol, tidak menumpuk Interstitial, dan tidak menghalangi timer/CTA.',
      maxPerSession: 1,
      cooldownSeconds: 240,
      priority: 7,
    },
  },
  slots: {
    slot_above_timer: {
      slotId: 'slot_above_timer',
      format: 'display_banner',
      label: 'Banner Atas Timer',
      positionLabel: 'Area Atas Timer Safelink',
      enabled: true,
      priority: 1,
      rotationMode: 'fair',
      maxImpressionsPerSession: 3,
      cooldownSeconds: 15,
      allowFallbackFormat: true,
    },
    slot_below_timer: {
      slotId: 'slot_below_timer',
      format: 'display_banner',
      label: 'Banner Bawah Timer',
      positionLabel: 'Area Bawah Timer Safelink',
      enabled: true,
      priority: 2,
      rotationMode: 'fair',
      maxImpressionsPerSession: 3,
      cooldownSeconds: 15,
      allowFallbackFormat: true,
    },
    slot_responsive_mid: {
      slotId: 'slot_responsive_mid',
      format: 'responsive',
      label: 'Slot Responsive Adaptif',
      positionLabel: 'Area Iklan Responsif Desktop & Mobile',
      enabled: true,
      priority: 3,
      rotationMode: 'fair',
      maxImpressionsPerSession: 3,
      cooldownSeconds: 20,
      allowFallbackFormat: true,
    },
    slot_in_article: {
      slotId: 'slot_in_article',
      format: 'in_article',
      label: 'In-Article Di Tengah Paragraf',
      positionLabel: 'Di Antara Paragraf Artikel Publisher',
      enabled: true,
      priority: 4,
      rotationMode: 'fair',
      maxImpressionsPerSession: 2,
      cooldownSeconds: 30,
      minParagraphs: 3,
      allowFallbackFormat: true,
    },
    slot_native_companion: {
      slotId: 'slot_native_companion',
      format: 'native',
      label: 'Native Rekomendasi Artikel',
      positionLabel: 'Konten Pendamping Artikel',
      enabled: true,
      priority: 5,
      rotationMode: 'fair',
      maxImpressionsPerSession: 3,
      cooldownSeconds: 20,
      allowFallbackFormat: true,
    },
    slot_pre_cta: {
      slotId: 'slot_pre_cta',
      format: 'display_banner',
      label: 'Slot Iklan Atas Lanjutkan',
      positionLabel: 'Tepat Di Atas Tombol Lanjutkan',
      enabled: true,
      priority: 6,
      rotationMode: 'ecpm',
      maxImpressionsPerSession: 3,
      cooldownSeconds: 15,
      allowFallbackFormat: true,
    },
    slot_post_cta: {
      slotId: 'slot_post_cta',
      format: 'responsive',
      label: 'Slot Iklan Bawah Lanjutkan',
      positionLabel: 'Tepat Di Bawah Tombol Lanjutkan',
      enabled: true,
      priority: 7,
      rotationMode: 'fair',
      maxImpressionsPerSession: 3,
      cooldownSeconds: 15,
      allowFallbackFormat: true,
    },
    slot_in_feed: {
      slotId: 'slot_in_feed',
      format: 'in_feed',
      label: 'In-Feed Artikel Terkait',
      positionLabel: 'Di Antara Daftar Artikel Terkait',
      enabled: true,
      priority: 8,
      rotationMode: 'fair',
      maxImpressionsPerSession: 2,
      cooldownSeconds: 30,
      feedInterval: 2,
      allowFallbackFormat: true,
    },
    slot_interstitial_overlay: {
      slotId: 'slot_interstitial_overlay',
      format: 'interstitial',
      label: 'Interstitial Layar Penuh',
      positionLabel: 'Overlay Layar Penuh (Eksklusif Terkontrol)',
      enabled: true,
      priority: 9,
      rotationMode: 'ecpm',
      maxImpressionsPerSession: 1,
      cooldownSeconds: 180,
      allowFallbackFormat: false,
    },
    slot_popup_floating: {
      slotId: 'slot_popup_floating',
      format: 'popup',
      label: 'Pop-Up Terkontrol',
      positionLabel: 'Modal Mengambang (Anti-Tabrak Interstitial)',
      enabled: true,
      priority: 10,
      rotationMode: 'fair',
      maxImpressionsPerSession: 1,
      cooldownSeconds: 240,
      allowFallbackFormat: false,
    },
  },
};

export function DirectLinkAdSlotsTab({ adminToken, onNotify }: DirectLinkAdSlotsTabProps) {
  const [config, setConfig] = useState<DirectLinkAdSlotsConfig>(DEFAULT_CLIENT_CONFIG);
  const [formatStats, setFormatStats] = useState<Record<string, FormatMetricsRow>>({});
  const [slotStats, setSlotStats] = useState<Record<string, SlotMetricsRow>>({});
  const [totalActiveCampaigns, setTotalActiveCampaigns] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [loadError, setLoadError] = useState<string | null>(null);

  const buildAuthHeaders = useCallback(async () => {
    const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (idToken) headers['Authorization'] = `Bearer ${idToken}`;
    if (adminToken) headers['x-admin-token'] = adminToken;
    return headers;
  }, [adminToken]);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const headers = await buildAuthHeaders();
      const resp = await fetch('/api/admin/direct-link-ad-slots', { headers });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setLoadError(data.error || 'Gagal memuat pengaturan Ad Units Direct Link.');
        return;
      }
      if (data.config) setConfig(data.config);
      if (data.stats?.formats) setFormatStats(data.stats.formats);
      if (data.stats?.slots) setSlotStats(data.stats.slots);
      setTotalActiveCampaigns(Number(data.stats?.totalActiveCampaigns || 0));
    } catch {
      setLoadError('Koneksi ke server Ad Slot Manager terputus.');
    } finally {
      setLoading(false);
    }
  }, [buildAuthHeaders]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const headers = await buildAuthHeaders();
      const resp = await fetch('/api/admin/direct-link-ad-slots', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ config }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        onNotify('error', data.error || 'Gagal menyimpan konfigurasi Ad Slots Direct Link.');
        return;
      }
      if (data.config) setConfig(data.config);
      onNotify('success', 'Pengaturan Ad Units & Ad Slots Direct Link berhasil disimpan dan langsung aktif.');
    } catch {
      onNotify('error', 'Terjadi kesalahan jaringan saat menyimpan konfigurasi Ad Slots.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setConfig(DEFAULT_CLIENT_CONFIG);
    onNotify('info', 'Nilai default Ad Slots diterapkan ke formulir. Klik Simpan Perubahan untuk memberlakukan.');
  };

  const updateFormatField = <K extends keyof DirectLinkAdSlotsConfig['formats'][DirectLinkAdFormatKey]>(
    formatKey: DirectLinkAdFormatKey,
    field: K,
    value: DirectLinkAdSlotsConfig['formats'][DirectLinkAdFormatKey][K]
  ) => {
    setConfig((prev) => ({
      ...prev,
      formats: {
        ...prev.formats,
        [formatKey]: {
          ...prev.formats[formatKey],
          [field]: value,
        },
      },
    }));
  };

  const updateSlotField = <K extends keyof DirectLinkAdSlotsConfig['slots'][string]>(
    slotId: string,
    field: K,
    value: DirectLinkAdSlotsConfig['slots'][string][K]
  ) => {
    setConfig((prev) => ({
      ...prev,
      slots: {
        ...prev.slots,
        [slotId]: {
          ...prev.slots[slotId],
          [field]: value,
        },
      },
    }));
  };

  const activeFormatsCount = FORMAT_ORDER.filter((f) => config.formats[f]?.enabled).length;
  const orderedSlots = Object.values(config.slots).sort((a, b) => a.priority - b.priority);
  const activeSlotsCount = orderedSlots.filter((s) => s.enabled && config.formats[s.format]?.enabled).length;

  return (
    <div className="space-y-6">
      {/* Top Header & Actions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>Direct Link Ad Slot Manager</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{activeFormatsCount}/7 Format Aktif</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{activeSlotsCount}/{orderedSlots.length} Slot Aktif</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{totalActiveCampaigns} Kampanye Advertiser Aktif</span>
          </div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Pengelolaan Ad Units &amp; Ad Slots Direct Link Monetisasi
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 max-w-3xl">
            Seluruh slot hanya menayangkan materi kreatif aktif dari Advertiser Shortlinku secara otomatis dengan rotasi adil, pembatasan frekuensi per sesi, dan deduplikasi impresi/klik tunggal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadConfig()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Default</span>
          </button>
          <button
            type="button"
            disabled={saving || loading}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Konfigurasi'}</span>
          </button>
        </div>
      </div>

      {loadError && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-xl p-4 flex items-center gap-2.5 text-xs text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Global Policy Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <SlidersHorizontal className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Kebijakan Global Ad Slot Manager &amp; Frequency Capping
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="flex items-start gap-2.5 p-3 border border-slate-200 dark:border-slate-800 rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => setConfig((p) => ({ ...p, enabled: e.target.checked }))}
              className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <div className="text-xs">
              <p className="font-semibold text-slate-900 dark:text-white">Aktifkan Ad Slots Direct Link</p>
              <p className="text-slate-500 dark:text-slate-400 mt-0.5">Menampilkan iklan Advertiser di seluruh halaman Safelink &amp; Direct Link.</p>
            </div>
          </label>

          <label className="flex items-start gap-2.5 p-3 border border-slate-200 dark:border-slate-800 rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={config.allowFallbackFormat}
              onChange={(e) => setConfig((p) => ({ ...p, allowFallbackFormat: e.target.checked }))}
              className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <div className="text-xs">
              <p className="font-semibold text-slate-900 dark:text-white">Fallback Kampanye Aktif</p>
              <p className="text-slate-500 dark:text-slate-400 mt-0.5">Jika format persis kosong, gunakan kampanye aktif lain yang kompatibel.</p>
            </div>
          </label>

          <label className="flex items-start gap-2.5 p-3 border border-slate-200 dark:border-slate-800 rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={config.preventInterstitialPopupOverlap}
              onChange={(e) => setConfig((p) => ({ ...p, preventInterstitialPopupOverlap: e.target.checked }))}
              className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <div className="text-xs">
              <p className="font-semibold text-slate-900 dark:text-white">Anti-Tabrak Interstitial &amp; Pop-Up</p>
              <p className="text-slate-500 dark:text-slate-400 mt-0.5">Menjamin Interstitial dan Pop-Up tidak pernah tampil bersamaan.</p>
            </div>
          </label>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Strategi Rotasi Iklan
            </label>
            <select
              value={config.rotationStrategy}
              onChange={(e) =>
                setConfig((p) => ({ ...p, rotationStrategy: e.target.value as 'fair' | 'ecpm' | 'weighted' }))
              }
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
            >
              <option value="fair">Fair Rotation (Rotasi Merata)</option>
              <option value="ecpm">Prioritas Bid / eCPM Tertinggi</option>
              <option value="weighted">Weighted Priority Score</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Timer Verifikasi Safelink (detik)
            </label>
            <input
              type="number"
              min={0}
              max={30}
              value={config.timerSeconds}
              onChange={(e) => setConfig((p) => ({ ...p, timerSeconds: Math.max(0, Math.min(30, Number(e.target.value || 0))) }))}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Global Session Cap (slot/sesi)
            </label>
            <input
              type="number"
              min={1}
              max={30}
              value={config.globalSessionCap}
              onChange={(e) => setConfig((p) => ({ ...p, globalSessionCap: Math.max(1, Math.min(30, Number(e.target.value || 1))) }))}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Jeda Muncul Interstitial (detik)
            </label>
            <input
              type="number"
              min={0}
              max={60}
              value={config.interstitialTriggerDelaySeconds}
              onChange={(e) =>
                setConfig((p) => ({ ...p, interstitialTriggerDelaySeconds: Math.max(0, Math.min(60, Number(e.target.value || 0))) }))
              }
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Jeda Muncul Pop-Up (detik)
            </label>
            <input
              type="number"
              min={0}
              max={90}
              value={config.popupTriggerDelaySeconds}
              onChange={(e) =>
                setConfig((p) => ({ ...p, popupTriggerDelaySeconds: Math.max(0, Math.min(90, Number(e.target.value || 0))) }))
              }
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono tabular-nums"
            />
          </div>
        </div>
      </div>

      {/* 7 Ad Formats Grid */}
      <div className="space-y-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Konfigurasi 7 Format Iklan Direct Link
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Atur status aktif, prioritas penayangan, batas frekuensi per pengunjung, dan aturan penempatan tiap format.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {FORMAT_ORDER.map((fmtKey) => {
            const fmt = config.formats[fmtKey];
            const stat = formatStats[fmtKey] || {
              activeCampaigns: 0,
              totalCampaigns: 0,
              impressions: 0,
              validImpressions: 0,
              clicks: 0,
              ctrPct: 0,
            };
            return (
              <div
                key={fmtKey}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">{fmt.label}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                        {fmt.description}
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={fmt.enabled}
                        onChange={(e) => updateFormatField(fmtKey, 'enabled', e.target.checked)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                      />
                      <span className={fmt.enabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'}>
                        {fmt.enabled ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </label>
                  </div>

                  {/* Live Format Telemetry */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-100 dark:border-slate-800 font-mono tabular-nums">
                    <span>Kampanye: {stat.activeCampaigns}/{stat.totalCampaigns}</span>
                    <span aria-hidden="true">·</span>
                    <span>Impresi: {stat.validImpressions.toLocaleString('id-ID')}</span>
                    <span aria-hidden="true">·</span>
                    <span>Klik: {stat.clicks.toLocaleString('id-ID')}</span>
                    <span aria-hidden="true">·</span>
                    <span>CTR: {stat.ctrPct}%</span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Max / Sesi
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      value={fmt.maxPerSession}
                      onChange={(e) => updateFormatField(fmtKey, 'maxPerSession', Number(e.target.value || 0))}
                      className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Jeda (detik)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={86400}
                      value={fmt.cooldownSeconds}
                      onChange={(e) => updateFormatField(fmtKey, 'cooldownSeconds', Number(e.target.value || 0))}
                      className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded text-xs font-mono tabular-nums"
                    />
                  </div>
                  {fmtKey === 'in_article' ? (
                    <div>
                      <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                        Min Paragraf
                      </label>
                      <input
                        type="number"
                        min={2}
                        max={12}
                        value={fmt.minParagraphs ?? 3}
                        onChange={(e) => updateFormatField(fmtKey, 'minParagraphs', Number(e.target.value || 3))}
                        className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded text-xs font-mono tabular-nums"
                      />
                    </div>
                  ) : fmtKey === 'in_feed' ? (
                    <div>
                      <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                        Interval Feed
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={8}
                        value={fmt.feedInterval ?? 2}
                        onChange={(e) => updateFormatField(fmtKey, 'feedInterval', Number(e.target.value || 2))}
                        className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded text-xs font-mono tabular-nums"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                        Prioritas
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={fmt.priority}
                        onChange={(e) => updateFormatField(fmtKey, 'priority', Number(e.target.value || 1))}
                        className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded text-xs font-mono tabular-nums"
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Slot Placement Table + Live Layout Wireframe Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Unique Slots Table */}
        <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Daftar Ad Slots Unik Halaman Direct Link
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Setiap slot hanya menampilkan 1 iklan aktif pada satu waktu dan memelihara struktur Safelink Publisher.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-3 font-semibold">Slot &amp; ID Unik</th>
                  <th className="py-2.5 px-3 font-semibold">Format</th>
                  <th className="py-2.5 px-3 font-semibold">Rotasi</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Prioritas</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Impresi / Klik</th>
                  <th className="py-2.5 px-3 font-semibold text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {orderedSlots.map((slot) => {
                  const sStat = slotStats[slot.slotId] || { impressions: 0, validImpressions: 0, clicks: 0, ctrPct: 0 };
                  return (
                    <tr key={slot.slotId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-slate-900 dark:text-white">{slot.label}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-mono">{slot.slotId}</span> · {slot.positionLabel}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {config.formats[slot.format]?.label || slot.format}
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={slot.rotationMode}
                          onChange={(e) =>
                            updateSlotField(slot.slotId, 'rotationMode', e.target.value as 'fair' | 'ecpm' | 'weighted')
                          }
                          className="px-2 py-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded text-[11px]"
                        >
                          <option value="fair">Fair</option>
                          <option value="ecpm">eCPM</option>
                          <option value="weighted">Weighted</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={slot.priority}
                          onChange={(e) => updateSlotField(slot.slotId, 'priority', Number(e.target.value || 1))}
                          className="w-14 px-2 py-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded text-right font-mono tabular-nums text-[11px]"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {sStat.validImpressions.toLocaleString('id-ID')} / {sStat.clicks.toLocaleString('id-ID')} ({sStat.ctrPct}%)
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={slot.enabled}
                            onChange={(e) => updateSlotField(slot.slotId, 'enabled', e.target.checked)}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                          />
                          <span className={slot.enabled ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-slate-400'}>
                            {slot.enabled ? 'Aktif' : 'Off'}
                          </span>
                        </label>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Live Layout Wireframe Preview (Desktop / Mobile) */}
        <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Pratinjau Susunan Slot</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Urutan tampil halaman Direct Link</p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setPreviewDevice('desktop')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded cursor-pointer ${
                  previewDevice === 'desktop'
                    ? 'bg-white dark:bg-slate-900 font-bold text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                <Monitor className="w-3 h-3" />
                <span>Desktop</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewDevice('mobile')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded cursor-pointer ${
                  previewDevice === 'mobile'
                    ? 'bg-white dark:bg-slate-900 font-bold text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                <Smartphone className="w-3 h-3" />
                <span>Mobile</span>
              </button>
            </div>
          </div>

          <div className="bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex justify-center">
            <div
              className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2 text-[11px] transition-all ${
                previewDevice === 'mobile' ? 'w-full max-w-[270px]' : 'w-full'
              }`}
            >
              <div className="flex items-center justify-between text-[10px] text-slate-500 border-b border-slate-100 dark:border-slate-800 pb-1.5">
                <span className="font-bold text-slate-800 dark:text-slate-200">Shortlinku</span>
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                  <ShieldCheck className="w-3 h-3" />
                  Protected Redirect
                </span>
              </div>

              {config.slots.slot_above_timer?.enabled && config.formats.display_banner?.enabled && (
                <div className="border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 rounded p-2 text-center font-medium text-blue-800 dark:text-blue-300">
                  DISPLAY BANNER · Atas Timer ({previewDevice === 'mobile' ? '320x100' : '728x90'})
                </div>
              )}

              <div className="border border-slate-200 dark:border-slate-700 rounded p-2 flex items-center justify-between text-slate-700 dark:text-slate-200">
                <span className="inline-flex items-center gap-1 font-semibold">
                  <Clock className="w-3.5 h-3.5 text-blue-600" />
                  Timer Safelink
                </span>
                <span className="font-mono tabular-nums font-bold">{config.timerSeconds}d</span>
              </div>

              {config.slots.slot_below_timer?.enabled && config.formats.display_banner?.enabled && (
                <div className="border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 rounded p-2 text-center font-medium text-blue-800 dark:text-blue-300">
                  DISPLAY BANNER · Bawah Timer
                </div>
              )}

              {config.slots.slot_responsive_mid?.enabled && config.formats.responsive?.enabled && (
                <div className="border border-indigo-200 dark:border-indigo-900 bg-indigo-50/60 dark:bg-indigo-950/30 rounded p-2 text-center font-medium text-indigo-800 dark:text-indigo-300">
                  RESPONSIVE AD · Adaptif ({previewDevice})
                </div>
              )}

              <div className="border border-slate-200 dark:border-slate-800 rounded p-2 space-y-1.5">
                <p className="font-bold text-slate-800 dark:text-slate-200">Artikel Publisher</p>
                <p className="text-[10px] text-slate-500">Paragraf 1 – Paragraf 2</p>
                {config.slots.slot_in_article?.enabled && config.formats.in_article?.enabled && (
                  <div className="border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 rounded p-1.5 text-center text-[10px] font-medium text-amber-800 dark:text-amber-300">
                    IN-ARTICLE AD (Min {config.formats.in_article.minParagraphs ?? 3} paragraf)
                  </div>
                )}
                <p className="text-[10px] text-slate-500">Paragraf lanjutan...</p>
              </div>

              {config.slots.slot_native_companion?.enabled && config.formats.native?.enabled && (
                <div className="border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/30 rounded p-2 text-center font-medium text-emerald-800 dark:text-emerald-300">
                  NATIVE AD · Pendamping Artikel (Sponsored)
                </div>
              )}

              {config.slots.slot_pre_cta?.enabled && (
                <div className="border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 rounded p-2 text-center font-medium text-blue-800 dark:text-blue-300">
                  SLOT IKLAN ATAS LANJUTKAN
                </div>
              )}

              <div className="bg-blue-700 text-white rounded-lg py-2 text-center font-bold">
                TOMBOL LANJUTKAN KE WEBSITE TUJUAN
              </div>

              {config.slots.slot_post_cta?.enabled && (
                <div className="border border-indigo-200 dark:border-indigo-900 bg-indigo-50/60 dark:bg-indigo-950/30 rounded p-2 text-center font-medium text-indigo-800 dark:text-indigo-300">
                  SLOT IKLAN BAWAH LANJUTKAN
                </div>
              )}

              {config.slots.slot_in_feed?.enabled && config.formats.in_feed?.enabled && (
                <div className="border border-slate-200 dark:border-slate-700 rounded p-2 text-center text-[10px] text-slate-600 dark:text-slate-300">
                  Artikel Terkait + IN-FEED AD (Interval {config.formats.in_feed.feedInterval ?? 2})
                </div>
              )}

              <div className="pt-1 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                <div className="flex items-center justify-between">
                  <span>Interstitial Overlay</span>
                  <span className="font-mono">
                    {config.slots.slot_interstitial_overlay?.enabled && config.formats.interstitial?.enabled
                      ? `Aktif (+${config.interstitialTriggerDelaySeconds}d)`
                      : 'Nonaktif'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Pop-Up Terkontrol</span>
                  <span className="font-mono">
                    {config.slots.slot_popup_floating?.enabled && config.formats.popup?.enabled
                      ? `Aktif (+${config.popupTriggerDelaySeconds}d)`
                      : 'Nonaktif'}
                  </span>
                </div>
                {config.preventInterstitialPopupOverlap && (
                  <p className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Eksklusif: Interstitial &amp; Pop-Up tidak bertumpuk</span>
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
