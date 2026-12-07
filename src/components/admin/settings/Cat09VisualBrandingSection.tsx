import React, { useState } from 'react';
import {
  CheckCircle2,
  Image as ImageIcon,
  Palette,
  Save,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Cat09Props } from './settingsTypes';

interface Props extends Cat09Props {
  activeSubTab: string;
}

export function Cat09VisualBrandingSection({
  activeSubTab,
  formSettings,
  setFormSettings,
  persistSettings,
  getAdminAuthHeaders,
  onRefresh,
  onNotify,
  emailBranding,
  setEmailBranding,
  onNavigateTab,
}: Props) {
  const [saving, setSaving] = useState(false);
  const [probingField, setProbingField] = useState<string | null>(null);
  const [probeInfo, setProbeInfo] = useState<Record<string, { ok: boolean; detail: string }>>({});

  const verifyAssetUrl = async (key: string, url?: string) => {
    const clean = String(url || '').trim();
    if (!clean) {
      onNotify('error', 'Masukkan URL aset terlebih dahulu sebelum memeriksa.');
      return;
    }
    setProbingField(key);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/visual-branding/verify-asset', {
        method: 'POST',
        headers,
        body: JSON.stringify({ url: clean }),
      });
      const data = await resp.json().catch(() => null);
      setProbeInfo((prev) => ({
        ...prev,
        [key]: { ok: Boolean(data?.ok), detail: String(data?.detail || data?.error || 'Selesai') },
      }));
      onNotify(data?.ok ? 'success' : 'error', data?.detail || data?.error || 'Probe aset selesai.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memeriksa URL aset.');
    } finally {
      setProbingField(null);
    }
  };

  const handleSaveVisual = async () => {
    setSaving(true);
    try {
      const saved = await persistSettings(
        formSettings,
        'VISUAL_BRANDING_UPDATED',
        `accent=${formSettings.brandAccentColor || '#2563eb'}`
      );
      if (saved) {
        await onRefresh();
        onNotify('success', 'Pengaturan branding visual, logo, hero banner & warna aksen berhasil disimpan.');
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan branding visual.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveWelcomeEmailBranding = async () => {
    setSaving(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/email-branding', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ ...emailBranding, applyToAllTemplates: emailBranding.applyGlobally !== false }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) throw new Error(data?.error || 'Gagal menyimpan branding email.');
      if (data?.emailBranding) setEmailBranding(data.emailBranding);
      onNotify('success', 'Branding Email Global berhasil disimpan ke Neon PostgreSQL.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan branding email.');
    } finally {
      setSaving(false);
    }
  };

  if (activeSubTab === 'welcome_email_brand') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Welcome Email Branding (Header Logo, Hero Banner &amp; Footer)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Sinkron dengan Single Source of Truth pada semua 65 template email HTML SMTP.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">URL Logo Header Email Global</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={emailBranding.logoUrl}
                onChange={(e) => setEmailBranding({ ...emailBranding, logoUrl: e.target.value })}
                placeholder="/email-assets/shortlinku-email-logo.png"
                className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
              />
              <button
                type="button"
                disabled={probingField === 'emailLogo'}
                onClick={() => void verifyAssetUrl('emailLogo', emailBranding.logoUrl)}
                className="px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Uji
              </button>
            </div>
            {probeInfo.emailLogo && (
              <p className={`text-[11px] mt-1 ${probeInfo.emailLogo.ok ? 'text-emerald-600' : 'text-red-600'}`}>
                {probeInfo.emailLogo.detail}
              </p>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">URL Banner Hero Email Global</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={emailBranding.bannerUrl}
                onChange={(e) => setEmailBranding({ ...emailBranding, bannerUrl: e.target.value })}
                placeholder="/email-assets/banner-welcome-publisher.png"
                className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
              />
              <button
                type="button"
                disabled={probingField === 'emailBanner'}
                onClick={() => void verifyAssetUrl('emailBanner', emailBranding.bannerUrl)}
                className="px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Uji
              </button>
            </div>
            {probeInfo.emailBanner && (
              <p className={`text-[11px] mt-1 ${probeInfo.emailBanner.ok ? 'text-emerald-600' : 'text-red-600'}`}>
                {probeInfo.emailBanner.detail}
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Warna Utama Tombol Email</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={emailBranding.primaryColor || '#2563eb'}
                onChange={(e) => setEmailBranding({ ...emailBranding, primaryColor: e.target.value })}
                className="w-10 h-9 p-0.5 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
              />
              <input
                type="text"
                value={emailBranding.primaryColor || '#2563eb'}
                onChange={(e) => setEmailBranding({ ...emailBranding, primaryColor: e.target.value })}
                className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Teks Footer Email</label>
            <input
              type="text"
              value={emailBranding.footerText || ''}
              onChange={(e) => setEmailBranding({ ...emailBranding, footerText: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveWelcomeEmailBranding()}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Menyimpan...' : 'Simpan & Sinkronkan Branding Email'}</span>
          </button>
        </div>
      </div>
    );
  }

  // activeSubTab === 'brand_assets'
  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Palette className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Logo Light/Dark, Favicon, Hero Banner &amp; Warna Aksen
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Kosongkan URL logo untuk mempertahankan logo vektor asli SHORTLINKU. Mendukung uji keterjangkauan aset HTTPS.
              </p>
            </div>
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('theme_editor')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-indigo-300 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 rounded-lg text-xs font-semibold cursor-pointer shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Buka Theme Editor</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Logo Light Mode URL</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={formSettings.logoLightUrl ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, logoLightUrl: e.target.value })}
                placeholder="/email-assets/logo.png atau https://..."
                className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
              />
              <button
                type="button"
                onClick={() => void verifyAssetUrl('logoLight', formSettings.logoLightUrl)}
                className="px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
              </button>
            </div>
            {probeInfo.logoLight && (
              <p className={`text-[11px] mt-1 ${probeInfo.logoLight.ok ? 'text-emerald-600' : 'text-red-600'}`}>
                {probeInfo.logoLight.detail}
              </p>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Logo Dark Mode URL</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={formSettings.logoDarkUrl ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, logoDarkUrl: e.target.value })}
                placeholder="https://..."
                className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
              />
              <button
                type="button"
                onClick={() => void verifyAssetUrl('logoDark', formSettings.logoDarkUrl)}
                className="px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Favicon URL</label>
            <input
              type="text"
              value={formSettings.faviconUrl ?? ''}
              onChange={(e) => setFormSettings({ ...formSettings, faviconUrl: e.target.value })}
              placeholder="/favicon.ico atau https://..."
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Warna Aksen Brand (--sl-accent)</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={formSettings.brandAccentColor || '#2563eb'}
                onChange={(e) => setFormSettings({ ...formSettings, brandAccentColor: e.target.value })}
                className="w-10 h-9 p-0.5 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
              />
              <input
                type="text"
                value={formSettings.brandAccentColor || '#2563eb'}
                onChange={(e) => setFormSettings({ ...formSettings, brandAccentColor: e.target.value })}
                className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
              />
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Hero Banner Desktop URL</label>
            <input
              type="text"
              value={formSettings.heroBannerDesktopUrl ?? ''}
              onChange={(e) => setFormSettings({ ...formSettings, heroBannerDesktopUrl: e.target.value })}
              placeholder="https://... (opsional)"
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Hero Banner Mobile URL</label>
            <input
              type="text"
              value={formSettings.heroBannerMobileUrl ?? ''}
              onChange={(e) => setFormSettings({ ...formSettings, heroBannerMobileUrl: e.target.value })}
              placeholder="https://... (opsional)"
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Hero CTA Button Label</label>
            <input
              type="text"
              value={formSettings.heroCtaText ?? 'Mulai Gratis'}
              onChange={(e) => setFormSettings({ ...formSettings, heroCtaText: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Hero CTA Destination URL</label>
            <input
              type="text"
              value={formSettings.heroCtaUrl ?? '/register'}
              onChange={(e) => setFormSettings({ ...formSettings, heroCtaUrl: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveVisual()}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Branding Visual'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
