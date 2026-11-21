import React, { useEffect, useRef, useState } from 'react';
import {
  Code2,
  Eye,
  Globe,
  ImagePlus,
  Palette,
  RotateCcw,
  Save,
  Trash2,
  CheckCircle2,
} from 'lucide-react';
import { doc, setDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { writeAuditLog } from '../../lib/dbService';
import { DEFAULT_PLATFORM_SETTINGS } from '../../lib/defaults';
import { THEME_PRESETS } from '../../lib/themePresets';
import { PlatformSettings, ThemePresetId } from '../../types';

interface ThemeEditorTabProps {
  adminUid: string;
  isFirebaseAdmin: boolean;
  settings: PlatformSettings;
  onSaveSettingsServer: (next: PlatformSettings) => Promise<boolean>;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const SAMPLE_FRONT_HTML = `<div class="rounded-xl border border-blue-200 bg-blue-50/90 px-4 py-3 text-xs text-blue-950 flex flex-wrap items-center justify-between gap-2">
  <span><strong>Info Promo Publisher:</strong> Tarif CPM Premium Indonesia & Tier-1 aktif otomatis bulan ini.</span>
  <a href="#pricing" class="font-bold underline text-blue-700">Lihat Tarif CPM</a>
</div>`;

const SAMPLE_FOOTER_HTML = `<div class="mt-4 pt-4 border-t border-slate-700/60 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
  <span>Terverifikasi Keamanan SSL &amp; Anti-Bot Realtime</span>
  <span>Layanan Bantuan Publisher &amp; Pengiklan 24/7</span>
</div>`;

function resizeFaviconFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file ikon.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format ikon tidak didukung. Gunakan PNG, JPG, ICO, atau WebP.'));
      img.onload = () => {
        const size = 96;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas tidak tersedia.'));
        ctx.clearRect(0, 0, size, size);
        const scale = Math.min(size / img.width, size / img.height);
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function ThemeEditorTab({
  adminUid,
  isFirebaseAdmin,
  settings,
  onSaveSettingsServer,
  onRefresh,
  onNotify,
}: ThemeEditorTabProps) {
  const [themePreset, setThemePreset] = useState<ThemePresetId>(settings.themePreset || 'classic_cobalt');
  const [themeFrontHtml, setThemeFrontHtml] = useState(settings.themeFrontHtml || '');
  const [themeFooterHtml, setThemeFooterHtml] = useState(settings.themeFooterHtml || '');
  const [faviconUrl, setFaviconUrl] = useState(settings.faviconUrl || '');
  const [siteName, setSiteName] = useState(settings.siteName || 'Shortlinku');
  const [saving, setSaving] = useState(false);
  const [showHtmlPreview, setShowHtmlPreview] = useState(false);
  const faviconInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setThemePreset(settings.themePreset || 'classic_cobalt');
    setThemeFrontHtml(settings.themeFrontHtml || '');
    setThemeFooterHtml(settings.themeFooterHtml || '');
    setFaviconUrl(settings.faviconUrl || '');
    setSiteName(settings.siteName || 'Shortlinku');
  }, [settings]);

  const handleSaveTheme = async (override?: Partial<PlatformSettings>, toastMsg?: string) => {
    setSaving(true);
    try {
      const nextSettings: PlatformSettings = {
        ...DEFAULT_PLATFORM_SETTINGS,
        ...settings,
        siteName: siteName.trim() || settings.siteName || 'Shortlinku',
        themePreset: override?.themePreset ?? themePreset,
        themeFrontHtml: override?.themeFrontHtml !== undefined ? override.themeFrontHtml : themeFrontHtml,
        themeFooterHtml: override?.themeFooterHtml !== undefined ? override.themeFooterHtml : themeFooterHtml,
        faviconUrl: override?.faviconUrl !== undefined ? override.faviconUrl : faviconUrl,
        updatedAt: new Date().toISOString(),
      };

      if (isFirebaseAdmin) {
        await setDoc(doc(db, 'admin_settings', 'public'), nextSettings);
        await writeAuditLog(
          adminUid,
          'admin',
          'THEME_SETTINGS_UPDATED',
          'admin_settings',
          'public',
          `preset=${nextSettings.themePreset} hasFront=${Boolean(nextSettings.themeFrontHtml)} hasFooter=${Boolean(nextSettings.themeFooterHtml)} hasFavicon=${Boolean(nextSettings.faviconUrl)}`
        );
      }
      const ok = await onSaveSettingsServer(nextSettings);
      if (!isFirebaseAdmin && !ok) {
        onNotify('error', 'Hubungkan Google Super Admin atau gunakan sesi Admin valid untuk menyimpan perubahan tema.');
        return;
      }
      await onRefresh();
      onNotify('success', toastMsg || 'Perubahan Theme Editor (HTML Front/Footer, Ikon Website & Model Tema) disimpan.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan pengaturan Theme Editor.');
    } finally {
      setSaving(false);
    }
  };

  const handleFaviconUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await resizeFaviconFile(file);
      setFaviconUrl(dataUrl);
      onNotify('info', 'Ikon website siap diterapkan. Klik "Simpan Semua Perubahan Theme" untuk menyimpan permanen.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memproses file ikon website.');
    }
  };

  return (
    <div className="space-y-8 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Palette className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <span>Theme Editor — HTML Front/Footer, Ikon Browser &amp; Model Tema</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Kelola kode HTML kustom pada bagian Front (Beranda) dan Footer, unggah ikon website (favicon) di tab browser, serta pilih model tampilan tema platform.
          </p>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSaveTheme()}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer shrink-0 disabled:opacity-60"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Menyimpan...' : 'Simpan Semua Perubahan Theme'}</span>
        </button>
      </div>

      {/* BAGIAN 1: EDITOR KODE HTML FRONT & FOOTER */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center shrink-0">
              <Code2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                1. Edit Kode HTML Theme (Bagian Front &amp; Footer)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Tambahkan elemen HTML, banner, script embed aman, badge verifikasi, atau teks kustom langsung di area Front dan Footer.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowHtmlPreview((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{showHtmlPreview ? 'Sembunyikan Preview HTML' : 'Lihat Preview HTML'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Front HTML */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Kode HTML Bagian Front (Beranda Atas / Hero)
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setThemeFrontHtml(SAMPLE_FRONT_HTML)}
                  className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Sisipkan Contoh HTML
                </button>
                {themeFrontHtml && (
                  <button
                    type="button"
                    onClick={() => setThemeFrontHtml('')}
                    className="text-[11px] text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Kosongkan
                  </button>
                )}
              </div>
            </div>
            <textarea
              rows={9}
              spellCheck={false}
              value={themeFrontHtml}
              onChange={(e) => setThemeFrontHtml(e.target.value)}
              placeholder="<!-- Tempel atau tulis kode HTML bagian Front di sini -->&#10;<div class='p-4 rounded-xl bg-blue-50 text-blue-900'>...</div>"
              className="w-full px-3.5 py-3 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono leading-relaxed bg-slate-950 text-emerald-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {/* Footer HTML */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Kode HTML Bagian Footer (Bawah Halaman)
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setThemeFooterHtml(SAMPLE_FOOTER_HTML)}
                  className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Sisipkan Contoh HTML
                </button>
                {themeFooterHtml && (
                  <button
                    type="button"
                    onClick={() => setThemeFooterHtml('')}
                    className="text-[11px] text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Kosongkan
                  </button>
                )}
              </div>
            </div>
            <textarea
              rows={9}
              spellCheck={false}
              value={themeFooterHtml}
              onChange={(e) => setThemeFooterHtml(e.target.value)}
              placeholder="<!-- Tempel atau tulis kode HTML bagian Footer di sini -->&#10;<div class='text-xs text-slate-300'>...</div>"
              className="w-full px-3.5 py-3 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono leading-relaxed bg-slate-950 text-sky-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        {showHtmlPreview && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Pratinjau Front HTML:</p>
              <div
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs overflow-auto"
                dangerouslySetInnerHTML={{
                  __html: themeFrontHtml
                    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
                    .replace(/\son\w+="[^"]*"/gi, '') || '<span class="text-slate-400">Belum ada HTML Front.</span>',
                }}
              />
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Pratinjau Footer HTML:</p>
              <div
                className="p-3 rounded-lg border border-slate-800 bg-slate-900 text-slate-200 text-xs overflow-auto"
                dangerouslySetInnerHTML={{
                  __html: themeFooterHtml
                    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
                    .replace(/\son\w+="[^"]*"/gi, '') || '<span class="text-slate-400">Belum ada HTML Footer.</span>',
                }}
              />
            </div>
          </div>
        )}
      </section>

      {/* BAGIAN 2: UPLOAD IKON WEBSITE (BROWSER TAB FAVICON) */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="w-9 h-9 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
            <Globe className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              2. Upload Ikon Website (Favicon Bar Atas Browser)
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Ikon ini akan langsung muncul di tab browser pengunjung (di sebelah judul website pada bar atas browser).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center overflow-hidden shrink-0">
                {faviconUrl ? (
                  <img src={faviconUrl} alt="Favicon Website" className="w-12 h-12 object-contain" />
                ) : (
                  <Globe className="w-7 h-7 text-slate-400" />
                )}
              </div>
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => faviconInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>Upload Ikon Website</span>
                  </button>
                  {faviconUrl && (
                    <button
                      type="button"
                      onClick={() => setFaviconUrl('')}
                      className="inline-flex items-center gap-1 px-3 py-2 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
                <input
                  ref={faviconInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/x-icon,image/svg+xml"
                  className="hidden"
                  onChange={handleFaviconUpload}
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Disarankan PNG atau ICO rasio 1:1 (otomatis dioptimasi menjadi 96x96px).
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Atau Tempel URL Gambar Ikon (Opsional)
              </label>
              <input
                type="text"
                value={faviconUrl}
                onChange={(e) => setFaviconUrl(e.target.value)}
                placeholder="https://domainanda.com/favicon.png atau data:image/..."
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
              />
            </div>
          </div>

          {/* Browser Tab Bar Preview Mockup */}
          <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800">
            <div className="px-3 py-2 bg-slate-200 dark:bg-slate-950 flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-red-400" />
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
              <div className="ml-2 flex items-center gap-2 bg-white dark:bg-slate-800 px-3 py-1 rounded-t-lg border border-b-0 border-slate-300 dark:border-slate-700 max-w-[230px]">
                {faviconUrl ? (
                  <img src={faviconUrl} alt="Tab Icon" className="w-4 h-4 object-contain shrink-0" />
                ) : (
                  <Globe className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                )}
                <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                  {siteName} — URL Shortener
                </span>
              </div>
            </div>
            <div className="px-4 py-2.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-500 dark:text-slate-400">
              https://{typeof window !== 'undefined' ? window.location.host : 'shortlinku.app'}/
            </div>
          </div>
        </div>
      </section>

      {/* BAGIAN 3: PILIH & GANTI MODEL THEME DENGAN GAMBAR PRATINJAU */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              3. Model Theme Website (Pilih Tampilan Visual)
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Pilih model theme di bawah ini dengan melihat tampilan gambar pratinjau untuk mengubah nuansa halaman publik website.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setThemePreset('classic_cobalt')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset ke Default</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {THEME_PRESETS.map((preset) => {
            const isSelected = themePreset === preset.id;
            return (
              <div
                key={preset.id}
                onClick={() => setThemePreset(preset.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setThemePreset(preset.id);
                  }
                }}
                className={`rounded-xl overflow-hidden border-2 transition-all cursor-pointer flex flex-col ${
                  isSelected
                    ? 'border-blue-600 ring-2 ring-blue-600/20 bg-blue-50/30 dark:bg-blue-950/20'
                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 bg-white dark:bg-slate-900'
                }`}
              >
                <div className="relative aspect-video bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <img
                    src={preset.previewImage}
                    alt={`Pratinjau tema ${preset.name}`}
                    className="w-full h-full object-cover"
                  />
                  {isSelected && (
                    <span className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-700 text-white text-[11px] font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Theme Dipilih</span>
                    </span>
                  )}
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">{preset.name}</h4>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {preset.id}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                      {preset.description}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Aksen Utama · Gaya Halaman Beranda
                    </span>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={(e) => {
                        e.stopPropagation();
                        setThemePreset(preset.id);
                        void handleSaveTheme(
                          { themePreset: preset.id },
                          `Model Theme "${preset.name}" berhasil diterapkan ke halaman publik!`
                        );
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        isSelected
                          ? 'bg-blue-700 text-white'
                          : 'bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-700'
                      }`}
                    >
                      {isSelected ? 'Terapkan Theme Ini' : 'Ganti ke Theme Ini'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
