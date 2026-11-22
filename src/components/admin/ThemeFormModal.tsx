import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Palette, Save, Sparkles, X } from 'lucide-react';
import {
  AVAILABLE_THEME_FONTS,
  BUILT_IN_WEBSITE_THEMES,
  buildThemeCssVariables,
  getContrastTextForHex,
} from '../../lib/themePresets';
import {
  ThemeDesignTokens,
  ThemeNavbarStyle,
  ThemeRadiusScale,
  ThemeShadowScale,
  ThemeSidebarStyle,
  WebsiteTheme,
  WebsiteThemeCategory,
} from '../../types';

interface ThemeFormModalProps {
  mode: 'create' | 'edit';
  initialTheme?: WebsiteTheme | null;
  saving?: boolean;
  onClose: () => void;
  onUploadThumbnail: (dataUrl: string) => Promise<{ thumbnailUrl: string; thumbnailDataUrl?: string }>;
  onSubmit: (payload: {
    name: string;
    description: string;
    category: WebsiteThemeCategory;
    thumbnailUrl: string;
    thumbnailDataUrl?: string;
    enabled: boolean;
    duplicateFromId?: string;
    tokens: ThemeDesignTokens;
  }) => Promise<void>;
}

const CATEGORIES: WebsiteThemeCategory[] = [
  'Minimalist',
  'Dark Mode',
  'Corporate',
  'Futuristic',
  'Creative',
  'Luxury',
  'Custom',
];

function compressThumbnailFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar thumbnail.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak valid. Gunakan JPG, PNG, atau WebP.'));
      img.onload = () => {
        const maxWidth = 960;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(320, Math.round(img.width * scale));
        const h = Math.max(180, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas browser tidak tersedia.'));
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function ThemeFormModal({
  mode,
  initialTheme,
  saving = false,
  onClose,
  onUploadThumbnail,
  onSubmit,
}: ThemeFormModalProps) {
  const defaultBase = initialTheme || BUILT_IN_WEBSITE_THEMES[0];
  const [name, setName] = useState(
    mode === 'edit' && initialTheme ? initialTheme.name : ''
  );
  const [description, setDescription] = useState(
    mode === 'edit' && initialTheme ? initialTheme.description : ''
  );
  const [category, setCategory] = useState<WebsiteThemeCategory>(
    mode === 'edit' && initialTheme ? initialTheme.category : 'Custom'
  );
  const [basePresetId, setBasePresetId] = useState<string>(defaultBase.id);
  const [thumbnailUrl, setThumbnailUrl] = useState<string>(
    initialTheme?.thumbnailUrl || BUILT_IN_WEBSITE_THEMES[0].thumbnailUrl
  );
  const [thumbnailDataUrl, setThumbnailDataUrl] = useState<string | undefined>(undefined);
  const [enabled, setEnabled] = useState<boolean>(
    initialTheme ? initialTheme.enabled : true
  );
  const [tokens, setTokens] = useState<ThemeDesignTokens>(() => ({ ...defaultBase.tokens }));
  const [uploadingThumb, setUploadingThumb] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (mode === 'edit' && initialTheme) {
      setName(initialTheme.name);
      setDescription(initialTheme.description);
      setCategory(initialTheme.category);
      setThumbnailUrl(initialTheme.thumbnailUrl);
      setEnabled(initialTheme.enabled);
      setTokens({ ...initialTheme.tokens });
    }
  }, [mode, initialTheme]);

  const handleBaseTemplateChange = (presetId: string) => {
    setBasePresetId(presetId);
    const chosen = BUILT_IN_WEBSITE_THEMES.find((t) => t.id === presetId);
    if (!chosen) return;
    setTokens({ ...chosen.tokens });
    if (!thumbnailDataUrl && (!thumbnailUrl || BUILT_IN_WEBSITE_THEMES.some((t) => t.thumbnailUrl === thumbnailUrl))) {
      setThumbnailUrl(chosen.thumbnailUrl);
    }
  };

  const handleThumbnailUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingThumb(true);
    setFormError(null);
    try {
      const compressed = await compressThumbnailFile(file);
      const uploaded = await onUploadThumbnail(compressed);
      setThumbnailUrl(uploaded.thumbnailUrl || compressed);
      setThumbnailDataUrl(uploaded.thumbnailDataUrl || compressed);
    } catch (err: any) {
      setFormError(err?.message || 'Gagal mengunggah thumbnail tema.');
    } finally {
      setUploadingThumb(false);
    }
  };

  const handleColorModeFlip = (nextMode: 'light' | 'dark') => {
    setTokens((prev) => ({
      ...prev,
      colorMode: nextMode,
      backgroundColor: nextMode === 'dark' ? '#090D16' : '#F8FAFC',
      surfaceColor: nextMode === 'dark' ? '#0F172A' : '#FFFFFF',
      surfaceMutedColor: nextMode === 'dark' ? '#1E293B' : '#F1F5F9',
      textColor: nextMode === 'dark' ? '#F8FAFC' : '#0F172A',
      textMutedColor: nextMode === 'dark' ? '#94A3B8' : '#475569',
      borderColor: nextMode === 'dark' ? '#1E293B' : '#E2E8F0',
      navbarBg: nextMode === 'dark' ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.94)',
      navbarText: nextMode === 'dark' ? '#F8FAFC' : '#0F172A',
      heroBg: nextMode === 'dark' ? '#0F172A' : '#FFFFFF',
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Nama tema wajib diisi.');
      return;
    }
    setFormError(null);
    await onSubmit({
      name: name.trim(),
      description:
        description.trim() ||
        `Tema kustom ${name.trim()} untuk tampilan website Shortlinku.`,
      category,
      thumbnailUrl: thumbnailUrl.trim() || BUILT_IN_WEBSITE_THEMES[0].thumbnailUrl,
      thumbnailDataUrl,
      enabled,
      duplicateFromId: mode === 'create' ? basePresetId : undefined,
      tokens,
    });
  };

  const previewVars = buildThemeCssVariables(tokens);
  const primaryContrast = getContrastTextForHex(tokens.primaryColor);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'create' ? 'Tambah Tema Baru' : 'Edit Tema'}
    >
      <div className="w-full max-w-3xl max-h-[90vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
              <Palette className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {mode === 'create' ? 'Tambah Model Tema Baru' : `Edit Tema: ${initialTheme?.name}`}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Atur identitas, gambar thumbnail preview, kategori, serta konfigurasi token desain tema.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
          {formError && (
            <div className="p-3 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Nama Tema *
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Ocean Indigo Pro"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Kategori Tema
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as WebsiteThemeCategory)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Deskripsi Singkat Tema
            </label>
            <textarea
              rows={2}
              maxLength={360}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Jelaskan gaya visual, warna utama, dan karakter tema ini..."
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>

          {mode === 'create' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Basis Model Desain Awal
              </label>
              <select
                value={basePresetId}
                onChange={(e) => handleBaseTemplateChange(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                {BUILT_IN_WEBSITE_THEMES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.category})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Thumbnail Upload & Live Mini Card */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50">
            <div className="space-y-2.5">
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                Gambar Thumbnail Preview Tema
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={uploadingThumb}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 dark:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {uploadingThumb ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5" />
                  )}
                  <span>{uploadingThumb ? 'Mengunggah...' : 'Upload Thumbnail'}</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={handleThumbnailUpload}
                />
              </div>
              <input
                type="text"
                value={thumbnailUrl}
                onChange={(e) => setThumbnailUrl(e.target.value)}
                placeholder="Atau tempel URL gambar preview..."
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-[11px] font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-2">
              <div className="aspect-video rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-200 dark:bg-slate-900">
                <img
                  src={thumbnailUrl || BUILT_IN_WEBSITE_THEMES[0].thumbnailUrl}
                  alt="Preview thumbnail tema"
                  className="w-full h-full object-cover"
                />
              </div>
              <div
                className="theme-preview-isolated px-3 py-2 rounded-lg border flex items-center justify-between text-[11px]"
                style={{
                  ...previewVars,
                  backgroundColor: tokens.backgroundColor,
                  color: tokens.textColor,
                  borderColor: tokens.borderColor,
                }}
              >
                <span className="font-semibold flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" style={{ color: tokens.primaryColor }} />
                  <span>Simulasi Tombol Tema</span>
                </span>
                <span
                  className="px-2.5 py-1 rounded text-[10px] font-bold"
                  style={{ backgroundColor: tokens.primaryColor, color: primaryContrast }}
                >
                  Terapkan
                </span>
              </div>
            </div>
          </div>

          {/* Color & Layout Tokens */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Warna Utama', key: 'primaryColor' as const },
              { label: 'Warna Sekunder', key: 'secondaryColor' as const },
              { label: 'Background', key: 'backgroundColor' as const },
              { label: 'Warna Teks', key: 'textColor' as const },
            ].map((field) => (
              <div key={field.key}>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {field.label}
                </label>
                <div className="flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 bg-white dark:bg-slate-800">
                  <input
                    type="color"
                    value={tokens[field.key]}
                    onChange={(e) => setTokens((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
                  />
                  <input
                    type="text"
                    value={tokens[field.key]}
                    onChange={(e) => setTokens((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    className="w-full text-[11px] font-mono bg-transparent focus:outline-none text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Font Utama
              </label>
              <select
                value={tokens.fontFamily}
                onChange={(e) => setTokens((prev) => ({ ...prev, fontFamily: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                {AVAILABLE_THEME_FONTS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Border Radius
              </label>
              <select
                value={tokens.radiusScale}
                onChange={(e) =>
                  setTokens((prev) => ({ ...prev, radiusScale: e.target.value as ThemeRadiusScale }))
                }
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                <option value="sharp">Sharp (Tegas / Korporat)</option>
                <option value="rounded">Rounded (Standar SaaS)</option>
                <option value="soft">Soft (Modern Halus)</option>
                <option value="pill">Pill (Ekspresif)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Shadow &amp; Kedalaman
              </label>
              <select
                value={tokens.shadowScale}
                onChange={(e) =>
                  setTokens((prev) => ({ ...prev, shadowScale: e.target.value as ThemeShadowScale }))
                }
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                <option value="none">None (Flat)</option>
                <option value="subtle">Subtle (Minimalis)</option>
                <option value="elevated">Elevated (Dalam)</option>
                <option value="glow">Glow (Futuristik)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Tampilan Sidebar
              </label>
              <select
                value={tokens.sidebarStyle}
                onChange={(e) =>
                  setTokens((prev) => ({ ...prev, sidebarStyle: e.target.value as ThemeSidebarStyle }))
                }
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                <option value="dark-accent">Dark Accent</option>
                <option value="solid">Solid</option>
                <option value="bordered">Bordered Clean</option>
                <option value="translucent">Translucent Glass</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Tampilan Navbar
              </label>
              <select
                value={tokens.navbarStyle}
                onChange={(e) =>
                  setTokens((prev) => ({ ...prev, navbarStyle: e.target.value as ThemeNavbarStyle }))
                }
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                <option value="glass">Glass Blur</option>
                <option value="solid">Solid</option>
                <option value="minimal">Minimal</option>
                <option value="gradient">Gradient</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleColorModeFlip('light')}
                className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold border cursor-pointer ${
                  tokens.colorMode === 'light'
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                Mode Terang
              </button>
              <button
                type="button"
                onClick={() => handleColorModeFlip('dark')}
                className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold border cursor-pointer ${
                  tokens.colorMode === 'dark'
                    ? 'bg-slate-900 dark:bg-blue-700 text-white border-slate-900 dark:border-blue-700'
                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                Mode Gelap
              </button>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              disabled={initialTheme?.id === 'shortlinku-default'}
              onChange={(e) => setEnabled(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Tema Aktif (Tersedia di galeri model theme untuk dipilih)</span>
          </label>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 min-h-[42px] border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white rounded-lg text-xs font-semibold cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Menyimpan...' : mode === 'create' ? 'Simpan Tema Baru' : 'Simpan Perubahan Tema'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
