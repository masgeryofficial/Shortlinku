import React, { useEffect, useState } from 'react';
import {
  Activity,
  Code,
  Copy,
  Layers,
  Megaphone,
  RefreshCw,
  Save,
  SlidersHorizontal,
} from 'lucide-react';
import { Cat06Props } from './settingsTypes';

interface Props extends Cat06Props {
  activeSubTab: string;
}

export function Cat06AdvertisingSection({
  activeSubTab,
  formSettings,
  setFormSettings,
  persistSettings,
  getAdminAuthHeaders,
  onRefresh,
  onNotify,
  campaigns,
  onNavigateTab,
}: Props) {
  const [saving, setSaving] = useState(false);
  const [adUnits, setAdUnits] = useState<any[]>([]);
  const [unitsLoading, setUnitsLoading] = useState(false);
  const [health, setHealth] = useState<any | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const loadAdUnits = async () => {
    setUnitsLoading(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/ad-units', { headers });
      if (resp.ok) {
        const data = await resp.json();
        setAdUnits(Array.isArray(data?.items) ? data.items : []);
      }
    } catch {
      // ignore
    } finally {
      setUnitsLoading(false);
    }
  };

  const loadHealth = async () => {
    setHealthLoading(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/ad-settings/health', { headers });
      if (resp.ok) {
        setHealth(await resp.json());
      }
    } catch {
      // ignore
    } finally {
      setHealthLoading(false);
    }
  };

  useEffect(() => {
    if (activeSubTab === 'ad_units') void loadAdUnits();
    if (activeSubTab === 'ad_health') void loadHealth();
  }, [activeSubTab]);

  const handleSaveAdSettings = async (msg = 'Pengaturan Global Advertising berhasil disimpan.') => {
    setSaving(true);
    try {
      const saved = await persistSettings(
        formSettings,
        'AD_SETTINGS_UPDATED',
        `adsJs=${formSettings.adsScriptEnabled !== false} priority=${formSettings.adSourcePriority || 'shortlinku_first'}`
      );
      if (saved) {
        await onRefresh();
        onNotify('success', msg);
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan pengaturan iklan.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleUnitStatus = async (unit: any) => {
    try {
      const headers = await getAdminAuthHeaders();
      const nextStatus = unit.status === 'active' ? 'paused' : 'active';
      const resp = await fetch(`/api/admin/ad-units/${encodeURIComponent(unit.id)}/status`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!resp.ok) throw new Error('Gagal mengubah status unit iklan.');
      setAdUnits((prev) => prev.map((u) => (u.id === unit.id ? { ...u, status: nextStatus } : u)));
      onNotify('success', `Ad Unit "${unit.name}" diubah menjadi ${nextStatus}.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memperbarui Ad Unit.');
    }
  };

  if (activeSubTab === 'ads_script') {
    const snippet = `<script async src="${origin}/ads.js?v=${encodeURIComponent(formSettings.adsScriptVersion || 'v3.0.0')}"></script>`;
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Code className="w-4.5 h-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Global Advertising Script (/ads.js) &amp; Mode Redirect</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Mengatur status pengiriman skrip <code className="font-mono">/ads.js</code>, cache TTL header, serta mode redirect global.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label className="flex items-center gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 cursor-pointer">
            <input
              type="checkbox"
              checked={formSettings.adsScriptEnabled !== false}
              onChange={(e) => setFormSettings({ ...formSettings, adsScriptEnabled: e.target.checked })}
            />
            <span className="font-semibold">Aktifkan Endpoint Publik /ads.js &amp; /sdk/adnetwork.js</span>
          </label>
          <label className="flex items-center gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(formSettings.directModeEnabled)}
              onChange={(e) => setFormSettings({ ...formSettings, directModeEnabled: e.target.checked })}
            />
            <span>Aktifkan Mode Direct Redirect</span>
          </label>
          <label className="flex items-center gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(formSettings.monetizedModeEnabled)}
              onChange={(e) => setFormSettings({ ...formSettings, monetizedModeEnabled: e.target.checked })}
            />
            <span>Aktifkan Mode Monetized Redirect</span>
          </label>
          <label className="flex items-center gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(formSettings.popupAdsEnabled)}
              onChange={(e) => setFormSettings({ ...formSettings, popupAdsEnabled: e.target.checked })}
            />
            <span>Izinkan Pop-up Ads (Dengan Batas Jeda)</span>
          </label>
          <label className="flex items-center gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 cursor-pointer">
            <input
              type="checkbox"
              checked={formSettings.interstitialAdsEnabled !== false}
              onChange={(e) => setFormSettings({ ...formSettings, interstitialAdsEnabled: e.target.checked })}
            />
            <span>Izinkan Interstitial Ads (Dengan Batas Jeda)</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Versi / Cache-Bust /ads.js</label>
            <input
              type="text"
              value={formSettings.adsScriptVersion ?? 'v3.0.0'}
              onChange={(e) => setFormSettings({ ...formSettings, adsScriptVersion: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Cache-Control Max-Age (Detik)</label>
            <input
              type="number"
              min={0}
              max={86400}
              value={formSettings.adsScriptCacheSeconds ?? 60}
              onChange={(e) => setFormSettings({ ...formSettings, adsScriptCacheSeconds: Math.max(0, Number(e.target.value) || 0) })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
        </div>

        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200">Snippet Global /ads.js</span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(snippet).catch(() => {});
                onNotify('info', 'Snippet /ads.js disalin.');
              }}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-400 cursor-pointer"
            >
              <Copy className="w-3 h-3" /> Salin
            </button>
          </div>
          <code className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 break-all">{snippet}</code>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveAdSettings('Konfigurasi skrip /ads.js berhasil disimpan.')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan /ads.js'}</span>
          </button>
        </div>
      </div>
    );
  }

  if (activeSubTab === 'adsense_fallback') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Google AdSense, Dual Ad Source &amp; Fallback Ad</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Atur prioritas iklan Shortlinku vs AdSense serta iklan cadangan jika seluruh kampanye berbayar kosong.
          </p>
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(formSettings.adsenseGlobalEnabled)}
            onChange={(e) => setFormSettings({ ...formSettings, adsenseGlobalEnabled: e.target.checked })}
          />
          <span>Aktifkan Integrasi Google AdSense Global</span>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Prioritas Sumber Iklan</label>
            <select
              value={formSettings.adSourcePriority || 'shortlinku_first'}
              onChange={(e) => setFormSettings({ ...formSettings, adSourcePriority: e.target.value as any })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
            >
              <option value="shortlinku_first">Shortlinku Ads Utama (Fallback AdSense)</option>
              <option value="google_first">Google AdSense Utama (Fallback Shortlinku)</option>
              <option value="shortlinku_only">Hanya Shortlinku Advertiser Ads</option>
              <option value="google_only">Hanya Google AdSense</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Google AdSense Publisher ID</label>
            <input
              type="text"
              value={formSettings.googleAdSensePublisherId || ''}
              onChange={(e) => setFormSettings({ ...formSettings, googleAdSensePublisherId: e.target.value })}
              placeholder="ca-pub-0000000000000000"
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Default AdSense Slot ID</label>
            <input
              type="text"
              value={formSettings.googleAdSenseDefaultSlotId || ''}
              onChange={(e) => setFormSettings({ ...formSettings, googleAdSenseDefaultSlotId: e.target.value })}
              placeholder="1234567890"
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(formSettings.googleAdSenseVerified)}
            onChange={(e) => setFormSettings({ ...formSettings, googleAdSenseVerified: e.target.checked })}
          />
          <span>Konfirmasi akun Google AdSense aktif &amp; slot ID resmi terverifikasi</span>
        </label>

        {/* Fallback Ad */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(formSettings.fallbackAdEnabled)}
              onChange={(e) => setFormSettings({ ...formSettings, fallbackAdEnabled: e.target.checked })}
            />
            <span>Aktifkan Fallback Ad (Ditampilkan saat kampanye berbayar kosong)</span>
          </label>
          {formSettings.fallbackAdEnabled && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={formSettings.fallbackAdTitle ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, fallbackAdTitle: e.target.value })}
                placeholder="Judul Fallback Ad"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
              />
              <input
                type="text"
                value={formSettings.fallbackAdUrl ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, fallbackAdUrl: e.target.value })}
                placeholder="https://domain-anda.com"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
              />
              <input
                type="text"
                value={formSettings.fallbackAdImageUrl ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, fallbackAdImageUrl: e.target.value })}
                placeholder="URL Gambar Fallback Ad (opsional)"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs sm:col-span-2"
              />
              <input
                type="text"
                value={formSettings.fallbackAdDescription ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, fallbackAdDescription: e.target.value })}
                placeholder="Deskripsi Fallback Ad"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs sm:col-span-2"
              />
            </div>
          )}
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveAdSettings('Pengaturan AdSense & Fallback Ad berhasil disimpan.')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Menyimpan...' : 'Simpan AdSense & Fallback'}</span>
          </button>
        </div>
      </div>
    );
  }

  if (activeSubTab === 'ad_units') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Ad Units &amp; Placements ({adUnits.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Unit iklan Publisher terdaftar pada Neon PostgreSQL ({campaigns.filter((c) => c.status === 'active').length} kampanye aktif).
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('direct_link_ads')}
                className="px-3 py-1.5 bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
              >
                Buka Direct Link Slots
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadAdUnits()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${unitsLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>
        <div className="max-h-96 overflow-x-auto overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
                <th className="py-2.5 px-4">Unit</th>
                <th className="py-2.5 px-4">Format &amp; Ukuran</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Kontrol</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {adUnits.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-500">
                    {unitsLoading ? 'Memuat daftar ad units...' : 'Belum ada ad unit Publisher dibuat.'}
                  </td>
                </tr>
              ) : (
                adUnits.slice(0, 60).map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 px-4">
                      <div className="font-bold text-slate-900 dark:text-white">{u.name}</div>
                      <div className="font-mono text-[11px] text-slate-500">{u.id} · {u.websiteDomain || '-'}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px]">{u.format} · {u.size || 'responsive'}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          u.status === 'active'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600'
                        }`}
                      >
                        {u.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => void handleToggleUnitStatus(u)}
                        className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 rounded text-[11px] font-semibold cursor-pointer"
                      >
                        {u.status === 'active' ? 'Pause' : 'Aktifkan'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (activeSubTab === 'ad_health') {
    return (
      <div className="space-y-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Ad Health &amp; Fill Rate Monitor (24 Jam)</h3>
            </div>
            <button
              type="button"
              onClick={() => void loadHealth()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${healthLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Request Iklan (24j)</p>
              <p className="text-lg font-bold font-mono mt-1">{health?.stats24h?.totalRequests ?? 0}</p>
            </div>
            <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900">
              <p className="text-emerald-700 dark:text-emerald-400">Filled / Served</p>
              <p className="text-lg font-bold font-mono mt-1">{health?.stats24h?.filled ?? 0}</p>
            </div>
            <div className="p-3.5 rounded-lg border border-blue-200 dark:border-blue-900">
              <p className="text-blue-700 dark:text-blue-400">Fill Rate</p>
              <p className="text-lg font-bold font-mono mt-1">{health?.stats24h?.fillRatePct ?? 0}%</p>
            </div>
            <div className="p-3.5 rounded-lg border border-amber-200 dark:border-amber-900">
              <p className="text-amber-700 dark:text-amber-400">Unfilled / Invalid</p>
              <p className="text-lg font-bold font-mono mt-1">
                {(health?.stats24h?.unfilled ?? 0) + (health?.stats24h?.invalid ?? 0) + (health?.stats24h?.failed ?? 0)}
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // activeSubTab === 'delivery_rules'
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex items-start gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
        <SlidersHorizontal className="w-4 h-4 text-blue-700 dark:text-blue-400 mt-0.5" />
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Aturan Pengiriman, Timer, Cap &amp; Targeting Default</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Mengatur rev-share publisher, floor CPM/CPC, cooldown iklan, frekuensi sesi, serta geo &amp; device targeting default.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div>
          <label className="block text-xs font-medium mb-1">Rev Share Publisher (%)</label>
          <input
            type="number"
            value={formSettings.publisherRevenueSharePct ?? 70}
            onChange={(e) => setFormSettings({ ...formSettings, publisherRevenueSharePct: Number(e.target.value) })}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Min. CPM Floor (USD)</label>
          <input
            type="number"
            step="0.05"
            value={formSettings.minCpmFloorUsd ?? 0.25}
            onChange={(e) => setFormSettings({ ...formSettings, minCpmFloorUsd: Number(e.target.value) })}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Min. CPC Floor (USD)</label>
          <input
            type="number"
            step="0.01"
            value={formSettings.minCpcFloorUsd ?? 0.02}
            onChange={(e) => setFormSettings({ ...formSettings, minCpcFloorUsd: Number(e.target.value) })}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Frequency Cap / Jam</label>
          <input
            type="number"
            value={formSettings.frequencyCapPerHour ?? 5}
            onChange={(e) => setFormSettings({ ...formSettings, frequencyCapPerHour: Number(e.target.value) })}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Skip Video Interstitial (detik)</label>
          <input
            type="number"
            value={formSettings.skipAdAfterSeconds ?? 5}
            onChange={(e) => setFormSettings({ ...formSettings, skipAdAfterSeconds: Number(e.target.value) })}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Close Video / Interstitial (detik)</label>
          <input
            type="number"
            value={formSettings.interstitialCloseAfterSeconds ?? 5}
            onChange={(e) => setFormSettings({ ...formSettings, interstitialCloseAfterSeconds: Number(e.target.value) })}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Cooldown Iklan (detik)</label>
          <input
            type="number"
            value={formSettings.adCooldownSeconds ?? 30}
            onChange={(e) => setFormSettings({ ...formSettings, adCooldownSeconds: Number(e.target.value) })}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Max Ads / Visitor / Jam</label>
          <input
            type="number"
            value={formSettings.maxAdsPerVisitorHour ?? 6}
            onChange={(e) => setFormSettings({ ...formSettings, maxAdsPerVisitorHour: Number(e.target.value) })}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Jeda Trigger Pop-up (detik)</label>
          <input
            type="number"
            min={1}
            max={90}
            value={formSettings.popupTriggerDelaySeconds ?? 7}
            onChange={(e) => setFormSettings({ ...formSettings, popupTriggerDelaySeconds: Math.max(1, Math.min(90, Number(e.target.value) || 7)) })}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Jeda Trigger Interstitial (detik)</label>
          <input
            type="number"
            min={0}
            max={60}
            value={formSettings.interstitialTriggerDelaySeconds ?? 4}
            onChange={(e) => setFormSettings({ ...formSettings, interstitialTriggerDelaySeconds: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Max Pop-up / Sesi</label>
          <input
            type="number"
            min={1}
            max={10}
            value={formSettings.popupFreqCapPerSession ?? 1}
            onChange={(e) => setFormSettings({ ...formSettings, popupFreqCapPerSession: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium mb-1">Geo Targeting Default (Kode Negara / GLOBAL)</label>
          <input
            type="text"
            value={formSettings.adsGeoTargetingDefault ?? 'GLOBAL'}
            onChange={(e) => setFormSettings({ ...formSettings, adsGeoTargetingDefault: e.target.value })}
            placeholder="GLOBAL atau ID,MY,SG,US"
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Device Targeting Default</label>
          <select
            value={formSettings.adsDeviceTargetingDefault ?? 'all'}
            onChange={(e) =>
              setFormSettings({
                ...formSettings,
                adsDeviceTargetingDefault: e.target.value as 'all' | 'desktop' | 'mobile',
              })
            }
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
          >
            <option value="all">Semua Perangkat (Desktop + Mobile + Tablet)</option>
            <option value="mobile">Prioritas Mobile Saja</option>
            <option value="desktop">Prioritas Desktop Saja</option>
          </select>
        </div>
      </div>

      <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
        <button
          type="button"
          disabled={saving}
          onClick={() => handleSaveAdSettings('Aturan pengiriman & frekuensi iklan berhasil disimpan.')}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{saving ? 'Menyimpan...' : 'Simpan Aturan Pengiriman Iklan'}</span>
        </button>
      </div>
    </div>
  );
}
