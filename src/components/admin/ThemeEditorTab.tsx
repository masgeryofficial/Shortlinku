import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Code2,
  Copy,
  Edit3,
  Eye,
  Globe,
  ImagePlus,
  Layers,
  Moon,
  Palette,
  Plus,
  Power,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sun,
  Trash2,
} from 'lucide-react';
import { doc, setDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { writeAuditLog } from '../../lib/dbService';
import { DEFAULT_PLATFORM_SETTINGS } from '../../lib/defaults';
import {
  AVAILABLE_THEME_FONTS,
  buildThemeCssVariables,
  DEFAULT_THEME_ID,
  getContrastTextForHex,
  mergeThemeTokens,
} from '../../lib/themePresets';
import { useTheme } from '../../context/ThemeContext';
import {
  PlatformSettings,
  ThemeDesignTokens,
  ThemeNavbarStyle,
  ThemePresetId,
  ThemeRadiusScale,
  ThemeShadowScale,
  ThemeSidebarStyle,
  WebsiteTheme,
  WebsiteThemeCategory,
} from '../../types';
import { ThemeLivePreviewModal } from './ThemeLivePreviewModal';
import { ThemeFormModal } from './ThemeFormModal';

interface ThemeEditorTabProps {
  adminUid: string;
  isFirebaseAdmin: boolean;
  settings: PlatformSettings;
  onSaveSettingsServer: (next: PlatformSettings) => Promise<boolean>;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

type EditorSectionTab = 'gallery' | 'customize' | 'html_favicon';

const FILTER_CATEGORIES: ('Semua' | WebsiteThemeCategory)[] = [
  'Semua',
  'Minimalist',
  'Dark Mode',
  'Corporate',
  'Futuristic',
  'Creative',
  'Luxury',
  'Custom',
];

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
  const {
    themes,
    activeTheme,
    activeThemeId,
    customOverrides,
    resolvedTokens,
    refreshGlobalTheme,
    applyGlobalTheme,
    saveCustomOverrides,
    resetCustomOverrides,
    restoreDefaultTheme,
    createWebsiteTheme,
    updateWebsiteTheme,
    duplicateWebsiteTheme,
    setDefaultWebsiteTheme,
    deleteWebsiteTheme,
    uploadWebsiteThemeThumbnail,
  } = useTheme();

  const [sectionTab, setSectionTab] = useState<EditorSectionTab>('gallery');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'Semua' | WebsiteThemeCategory>('Semua');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Live preview modal state
  const [previewTheme, setPreviewTheme] = useState<WebsiteTheme | null>(null);
  const [previewWithDraftTokens, setPreviewWithDraftTokens] = useState<Partial<ThemeDesignTokens> | null>(null);

  // Create / Edit theme modal state
  const [formModalState, setFormModalState] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    theme: WebsiteTheme | null;
  }>({ open: false, mode: 'create', theme: null });

  // Delete confirmation modal state (no native window.confirm)
  const [deleteTarget, setDeleteTarget] = useState<WebsiteTheme | null>(null);

  // Global Theme Customization draft state
  const [draftTokens, setDraftTokens] = useState<ThemeDesignTokens>(() => ({ ...resolvedTokens }));

  // HTML Front/Footer & Favicon state (preserved cleanly)
  const [themeFrontHtml, setThemeFrontHtml] = useState(settings.themeFrontHtml || '');
  const [themeFooterHtml, setThemeFooterHtml] = useState(settings.themeFooterHtml || '');
  const [faviconUrl, setFaviconUrl] = useState(settings.faviconUrl || '');
  const [siteName, setSiteName] = useState(settings.siteName || 'Shortlinku');
  const [savingHtmlFavicon, setSavingHtmlFavicon] = useState(false);
  const [showHtmlPreview, setShowHtmlPreview] = useState(false);
  const faviconInputRef = useRef<HTMLInputElement>(null);

  // Load full admin view (including disabled custom themes) on mount
  useEffect(() => {
    void refreshGlobalTheme({ adminView: true });
  }, [refreshGlobalTheme]);

  // Sync customization draft whenever global active theme or saved overrides change
  useEffect(() => {
    setDraftTokens({ ...resolvedTokens });
  }, [activeThemeId, resolvedTokens]);

  useEffect(() => {
    setThemeFrontHtml(settings.themeFrontHtml || '');
    setThemeFooterHtml(settings.themeFooterHtml || '');
    setFaviconUrl(settings.faviconUrl || '');
    setSiteName(settings.siteName || 'Shortlinku');
  }, [settings]);

  const filteredThemes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return themes.filter((t) => {
      if (categoryFilter !== 'Semua' && t.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q)
      );
    });
  }, [themes, searchQuery, categoryFilter]);

  const customThemesCount = useMemo(
    () => themes.filter((t) => !t.isBuiltIn).length,
    [themes]
  );

  const enabledThemesCount = useMemo(
    () => themes.filter((t) => t.enabled).length,
    [themes]
  );

  const handleApplyThemeGlobal = async (themeId: string) => {
    const target = themes.find((t) => t.id === themeId);
    if (target && !target.enabled) {
      onNotify('error', `Tema "${target.name}" sedang berstatus Tidak Aktif. Aktifkan terlebih dahulu sebelum menerapkannya.`);
      return;
    }
    setBusyAction(`apply:${themeId}`);
    try {
      await applyGlobalTheme(themeId);
      setPreviewTheme(null);
      setPreviewWithDraftTokens(null);
      await onRefresh();
      onNotify(
        'success',
        `Tema "${target?.name || themeId}" berhasil diterapkan secara global ke seluruh halaman Shortlinku!`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menerapkan tema ke database.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDuplicateTheme = async (theme: WebsiteTheme) => {
    setBusyAction(`dup:${theme.id}`);
    try {
      const res = await duplicateWebsiteTheme(theme.id);
      await refreshGlobalTheme({ adminView: true });
      onNotify('success', `Tema "${res.theme.name}" berhasil diduplikasi.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menduplikasi tema.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleEnabled = async (theme: WebsiteTheme) => {
    if (theme.id === DEFAULT_THEME_ID && theme.enabled) {
      onNotify('error', 'Tema bawaan Shortlinku Default tidak boleh dinonaktifkan.');
      return;
    }
    if (theme.id === activeThemeId && theme.enabled) {
      onNotify('error', 'Tema yang sedang aktif dipakai website tidak boleh dinonaktifkan. Terapkan tema lain terlebih dahulu.');
      return;
    }
    setBusyAction(`toggle:${theme.id}`);
    try {
      await updateWebsiteTheme(theme.id, { enabled: !theme.enabled });
      await refreshGlobalTheme({ adminView: true });
      onNotify(
        'success',
        `Tema "${theme.name}" sekarang berstatus ${!theme.enabled ? 'Aktif' : 'Tidak Aktif'}.`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memperbarui status tema.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSetDefaultTheme = async (theme: WebsiteTheme) => {
    setBusyAction(`default:${theme.id}`);
    try {
      await setDefaultWebsiteTheme(theme.id);
      await refreshGlobalTheme({ adminView: true });
      onNotify('success', `"${theme.name}" kini ditetapkan sebagai Tema Default website.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menetapkan tema default.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmDeleteTheme = async () => {
    if (!deleteTarget) return;
    setBusyAction(`delete:${deleteTarget.id}`);
    try {
      await deleteWebsiteTheme(deleteTarget.id);
      await refreshGlobalTheme({ adminView: true });
      onNotify('success', `Tema kustom "${deleteTarget.name}" berhasil dihapus.`);
      setDeleteTarget(null);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus tema.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSubmitThemeModal = async (payload: {
    name: string;
    description: string;
    category: WebsiteThemeCategory;
    thumbnailUrl: string;
    thumbnailDataUrl?: string;
    enabled: boolean;
    duplicateFromId?: string;
    tokens: ThemeDesignTokens;
  }) => {
    setBusyAction('modal_save');
    try {
      if (formModalState.mode === 'create') {
        const res = await createWebsiteTheme({
          name: payload.name,
          description: payload.description,
          category: payload.category,
          thumbnailUrl: payload.thumbnailUrl,
          thumbnailDataUrl: payload.thumbnailDataUrl,
          enabled: payload.enabled,
          duplicateFromId: payload.duplicateFromId,
          tokens: payload.tokens,
        });
        await refreshGlobalTheme({ adminView: true });
        onNotify('success', `Tema baru "${res.theme.name}" berhasil dibuat & disimpan ke database.`);
      } else if (formModalState.theme) {
        const res = await updateWebsiteTheme(formModalState.theme.id, {
          name: payload.name,
          description: payload.description,
          category: payload.category,
          thumbnailUrl: payload.thumbnailUrl,
          thumbnailDataUrl: payload.thumbnailDataUrl,
          enabled: payload.enabled,
          tokens: payload.tokens,
        });
        await refreshGlobalTheme({ adminView: true });
        onNotify('success', `Perubahan pada tema "${res.theme.name}" berhasil disimpan.`);
      }
      setFormModalState({ open: false, mode: 'create', theme: null });
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan tema.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDraftColorModeSwitch = (nextMode: 'light' | 'dark') => {
    setDraftTokens((prev) => mergeThemeTokens(prev, { colorMode: nextMode }));
  };

  const handleSaveCustomThemeChanges = async () => {
    setBusyAction('save_overrides');
    try {
      await saveCustomOverrides({
        primaryColor: draftTokens.primaryColor,
        secondaryColor: draftTokens.secondaryColor,
        accentColor: draftTokens.accentColor,
        backgroundColor: draftTokens.backgroundColor,
        surfaceColor: draftTokens.surfaceColor,
        surfaceMutedColor: draftTokens.surfaceMutedColor,
        textColor: draftTokens.textColor,
        textMutedColor: draftTokens.textMutedColor,
        borderColor: draftTokens.borderColor,
        navbarBg: draftTokens.navbarBg,
        navbarText: draftTokens.navbarText,
        heroBg: draftTokens.heroBg,
        fontFamily: draftTokens.fontFamily,
        displayFontFamily: draftTokens.displayFontFamily,
        radiusScale: draftTokens.radiusScale,
        shadowScale: draftTokens.shadowScale,
        sidebarStyle: draftTokens.sidebarStyle,
        navbarStyle: draftTokens.navbarStyle,
        colorMode: draftTokens.colorMode,
      });
      await onRefresh();
      onNotify('success', 'Pengaturan tema kustom berhasil disimpan dan diterapkan secara global!');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan pengaturan tema kustom.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetCustomOverrides = async () => {
    setBusyAction('reset_overrides');
    try {
      await resetCustomOverrides();
      await onRefresh();
      onNotify('success', `Pengaturan kustom di-reset ke konfigurasi asli tema "${activeTheme.name}".`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mereset pengaturan tema.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreDefault = async () => {
    setBusyAction('restore_default');
    try {
      await restoreDefaultTheme();
      await onRefresh();
      onNotify('success', 'Tema website berhasil dikembalikan ke Shortlinku Default.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengembalikan ke tema default.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveHtmlAndFavicon = async () => {
    setSavingHtmlFavicon(true);
    try {
      const nextSettings: PlatformSettings = {
        ...DEFAULT_PLATFORM_SETTINGS,
        ...settings,
        siteName: siteName.trim() || settings.siteName || 'Shortlinku',
        themePreset: activeThemeId as ThemePresetId,
        themeFrontHtml,
        themeFooterHtml,
        faviconUrl,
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
          `theme=${activeThemeId} hasFront=${Boolean(themeFrontHtml)} hasFooter=${Boolean(themeFooterHtml)} hasFavicon=${Boolean(faviconUrl)}`
        );
      }
      const ok = await onSaveSettingsServer(nextSettings);
      if (!isFirebaseAdmin && !ok) {
        onNotify('error', 'Hubungkan Google Super Admin atau gunakan sesi Admin valid untuk menyimpan perubahan.');
        return;
      }
      await onRefresh();
      onNotify('success', 'HTML Front/Footer & Ikon Favicon website berhasil disimpan.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan HTML Front/Footer & Favicon.');
    } finally {
      setSavingHtmlFavicon(false);
    }
  };

  const handleFaviconUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await resizeFaviconFile(file);
      setFaviconUrl(dataUrl);
      onNotify('info', 'Ikon website siap disimpan. Klik "Simpan HTML & Favicon" untuk menerapkan permanen.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memproses file ikon website.');
    }
  };

  const draftCssVars = useMemo(() => buildThemeCssVariables(draftTokens), [draftTokens]);
  const draftPrimaryContrast = getContrastTextForHex(draftTokens.primaryColor);
  const hasActiveOverrides = Object.keys(customOverrides || {}).length > 0;

  return (
    <div className="space-y-6 max-w-7xl">
      {/* Breadcrumb & Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <nav
            aria-label="Breadcrumb Theme Editor"
            className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
          >
            <span>Admin Panel</span>
            <ChevronRight className="w-3.5 h-3.5" />
            <span>Theme Editor</span>
            <ChevronRight className="w-3.5 h-3.5" />
            <span className="font-semibold text-blue-700 dark:text-blue-400">Model Theme Website</span>
          </nav>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Palette className="w-6 h-6 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Model Theme Website</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-3xl">
            Atur, preview, kelola, dan terapkan desain website Shortlinku secara global. Perubahan tema berlaku otomatis untuk semua halaman, dashboard, pengunjung, dan tersimpan di database.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setPreviewWithDraftTokens(null);
              setPreviewTheme(activeTheme);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[42px] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-lg text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Eye className="w-4 h-4" />
            <span>Preview Tema Aktif</span>
          </button>
          <button
            type="button"
            onClick={() => setFormModalState({ open: true, mode: 'create', theme: null })}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Tema Baru</span>
          </button>
        </div>
      </div>

      {/* SaaS KPI Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Total Model Tema
          </p>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
            {themes.length}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            {enabledThemesCount} aktif · {customThemesCount} tema kustom
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Tema Aktif Global
          </p>
          <p className="text-base sm:text-lg font-extrabold text-blue-700 dark:text-blue-400 mt-1 truncate">
            {activeTheme.name}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Kategori: {activeTheme.category}
            {hasActiveOverrides ? ' · Kustomisasi Aktif' : ''}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Mode &amp; Tipografi
          </p>
          <p className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white mt-1 truncate">
            {resolvedTokens.colorMode === 'dark' ? 'Dark Mode' : 'Light Mode'}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
            Font: {resolvedTokens.fontFamily}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Token Tata Letak
          </p>
          <p className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white mt-1 capitalize truncate">
            {resolvedTokens.radiusScale} · {resolvedTokens.shadowScale}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
            Sidebar {resolvedTokens.sidebarStyle} · Navbar {resolvedTokens.navbarStyle}
          </p>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1.5 flex flex-wrap gap-1.5">
        {[
          {
            id: 'gallery' as const,
            label: 'Model Theme Website',
            icon: Layers,
          },
          {
            id: 'customize' as const,
            label: 'Pengaturan Tema',
            icon: SlidersHorizontal,
          },
          {
            id: 'html_favicon' as const,
            label: 'HTML Front/Footer & Favicon',
            icon: Code2,
          },
        ].map((item) => {
          const Icon = item.icon;
          const active = sectionTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSectionTab(item.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: MODEL THEME WEBSITE GALLERY */}
      {sectionTab === 'gallery' && (
        <section className="space-y-5">
          {/* Search & Category Filter */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative w-full lg:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari model tema, warna, atau gaya..."
                className="w-full pl-9 pr-3 py-2.5 min-h-[42px] border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
              {FILTER_CATEGORIES.map((cat) => {
                const active = categoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-3 py-2 min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-slate-900 dark:bg-blue-700 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Theme Gallery Grid */}
          {filteredThemes.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Tidak ada tema yang cocok dengan pencarian Anda.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setCategoryFilter('Semua');
                }}
                className="px-4 py-2 bg-slate-900 dark:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Tampilkan Semua Tema
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {filteredThemes.map((themeItem) => {
                const isCurrentlyActive = themeItem.id === activeThemeId;
                const isProtectedBuiltIn = themeItem.id === DEFAULT_THEME_ID || themeItem.isBuiltIn;
                const isApplyingThis = busyAction === `apply:${themeItem.id}`;

                return (
                  <article
                    key={themeItem.id}
                    className={`bg-white dark:bg-slate-900 rounded-xl overflow-hidden border transition-all flex flex-col ${
                      isCurrentlyActive
                        ? 'border-blue-600 ring-2 ring-blue-600/20'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600'
                    }`}
                  >
                    {/* Thumbnail Preview Image */}
                    <div className="relative aspect-video bg-slate-100 dark:bg-slate-800 overflow-hidden border-b border-slate-200 dark:border-slate-800">
                      <img
                        src={themeItem.thumbnailUrl}
                        alt={`Thumbnail preview tema ${themeItem.name}`}
                        className="w-full h-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                      />
                      <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
                        {themeItem.isDefault ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-950/85 text-amber-300 text-[11px] font-bold backdrop-blur-sm">
                            <Star className="w-3 h-3 fill-amber-300" />
                            <span>Tema Default</span>
                          </span>
                        ) : (
                          <span />
                        )}

                        {isCurrentlyActive && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-700 text-white text-[11px] font-bold shadow">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Sedang Dipakai</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Theme Details */}
                    <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                              {themeItem.name}
                            </h3>
                            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                              Kategori: {themeItem.category} ·{' '}
                              {themeItem.tokens.colorMode === 'dark' ? 'Dark' : 'Light'}
                            </p>
                          </div>

                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold border shrink-0 ${
                              themeItem.enabled
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {themeItem.enabled ? 'Aktif' : 'Tidak Aktif'}
                          </span>
                        </div>

                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3">
                          {themeItem.description}
                        </p>

                        {/* Palette Swatches & Specs */}
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <div className="flex items-center gap-1.5">
                            {[
                              { color: themeItem.tokens.backgroundColor, label: 'Background' },
                              { color: themeItem.tokens.primaryColor, label: 'Utama' },
                              { color: themeItem.tokens.secondaryColor, label: 'Sekunder' },
                              { color: themeItem.tokens.textColor, label: 'Teks' },
                            ].map((sw, idx) => (
                              <span
                                key={idx}
                                title={`${sw.label}: ${sw.color}`}
                                className="w-5 h-5 rounded-md border border-slate-300 dark:border-slate-600 inline-block"
                                style={{ backgroundColor: sw.color }}
                              />
                            ))}
                          </div>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[150px]">
                            {themeItem.tokens.displayFontFamily}
                          </span>
                        </div>
                      </div>

                      {/* Primary Buttons: Preview & Terapkan Tema */}
                      <div className="space-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewWithDraftTokens(null);
                              setPreviewTheme(themeItem);
                            }}
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                          >
                            <Eye className="w-4 h-4" />
                            <span>Preview</span>
                          </button>

                          <button
                            type="button"
                            disabled={
                              !themeItem.enabled ||
                              isApplyingThis ||
                              (isCurrentlyActive && !hasActiveOverrides)
                            }
                            onClick={() => void handleApplyThemeGlobal(themeItem.id)}
                            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap disabled:cursor-not-allowed ${
                              isCurrentlyActive && !hasActiveOverrides
                                ? 'bg-emerald-600 text-white opacity-90'
                                : 'bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50'
                            }`}
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>
                              {isApplyingThis
                                ? 'Menerapkan...'
                                : isCurrentlyActive && !hasActiveOverrides
                                  ? 'Tema Aktif'
                                  : 'Terapkan Tema'}
                            </span>
                          </button>
                        </div>

                        {/* Secondary Management Toolbar */}
                        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 text-[11px]">
                          <div className="flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setFormModalState({ open: true, mode: 'edit', theme: themeItem })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                              title="Edit tema"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>

                            <button
                              type="button"
                              disabled={busyAction === `dup:${themeItem.id}`}
                              onClick={() => void handleDuplicateTheme(themeItem)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer disabled:opacity-50"
                              title="Duplikat tema"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>Duplikat</span>
                            </button>

                            {themeItem.id !== DEFAULT_THEME_ID && (
                              <button
                                type="button"
                                disabled={
                                  busyAction === `toggle:${themeItem.id}` ||
                                  (isCurrentlyActive && themeItem.enabled)
                                }
                                onClick={() => void handleToggleEnabled(themeItem)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer disabled:opacity-40"
                                title={
                                  themeItem.enabled ? 'Nonaktifkan tema' : 'Aktifkan tema'
                                }
                              >
                                <Power className="w-3.5 h-3.5" />
                                <span>{themeItem.enabled ? 'Nonaktifkan' : 'Aktifkan'}</span>
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-1">
                            {!themeItem.isDefault && themeItem.enabled && (
                              <button
                                type="button"
                                disabled={busyAction === `default:${themeItem.id}`}
                                onClick={() => void handleSetDefaultTheme(themeItem)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 font-semibold cursor-pointer"
                                title="Atur sebagai Tema Default"
                              >
                                <Star className="w-3.5 h-3.5" />
                                <span>Default</span>
                              </button>
                            )}

                            {!isProtectedBuiltIn && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(themeItem)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 font-semibold cursor-pointer"
                                title="Hapus tema kustom"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Hapus</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: PENGATURAN TEMA GLOBAL */}
      {sectionTab === 'customize' && (
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Controls Column */}
          <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Pengaturan Tema Global — {activeTheme.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Sesuaikan warna, font, border radius, shadow, sidebar, navbar, serta mode terang/gelap. Perubahan diterapkan ke seluruh halaman website setelah disimpan.
                </p>
              </div>
              {hasActiveOverrides && (
                <span className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                  Kustomisasi Aktif
                </span>
              )}
            </div>

            {/* Color Pickers */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                1. Skema Warna Global
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {[
                  { label: 'Warna Utama (Primary)', key: 'primaryColor' as const },
                  { label: 'Warna Sekunder (Secondary)', key: 'secondaryColor' as const },
                  { label: 'Warna Background Halaman', key: 'backgroundColor' as const },
                  { label: 'Warna Teks Utama', key: 'textColor' as const },
                ].map((field) => (
                  <div key={field.key} className="space-y-1">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {field.label}
                    </label>
                    <div className="flex items-center gap-2 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-800">
                      <input
                        type="color"
                        aria-label={field.label}
                        value={draftTokens[field.key]}
                        onChange={(e) =>
                          setDraftTokens((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent p-0 shrink-0"
                      />
                      <input
                        type="text"
                        value={draftTokens[field.key]}
                        onChange={(e) =>
                          setDraftTokens((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className="w-full text-xs font-mono bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Mode Terang & Gelap */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                2. Mode Tampilan Website
              </h4>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => handleDraftColorModeSwitch('light')}
                  className={`flex items-center justify-center gap-2 py-3 px-4 min-h-[44px] rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                    draftTokens.colorMode === 'light'
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Sun className="w-4 h-4" />
                  <span>Mode Terang (Light)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDraftColorModeSwitch('dark')}
                  className={`flex items-center justify-center gap-2 py-3 px-4 min-h-[44px] rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                    draftTokens.colorMode === 'dark'
                      ? 'bg-slate-900 dark:bg-blue-700 text-white border-slate-900 dark:border-blue-700'
                      : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Moon className="w-4 h-4" />
                  <span>Mode Gelap (Dark)</span>
                </button>
              </div>
            </div>

            {/* Fonts & Geometry */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                3. Tipografi, Border Radius &amp; Shadow
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Pengaturan Font Utama
                  </label>
                  <select
                    value={draftTokens.fontFamily}
                    onChange={(e) =>
                      setDraftTokens((prev) => ({ ...prev, fontFamily: e.target.value }))
                    }
                    className="w-full px-3 py-2.5 min-h-[42px] border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    {AVAILABLE_THEME_FONTS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Font Judul (Display)
                  </label>
                  <select
                    value={draftTokens.displayFontFamily}
                    onChange={(e) =>
                      setDraftTokens((prev) => ({ ...prev, displayFontFamily: e.target.value }))
                    }
                    className="w-full px-3 py-2.5 min-h-[42px] border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    {AVAILABLE_THEME_FONTS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Ukuran Border Radius
                  </label>
                  <select
                    value={draftTokens.radiusScale}
                    onChange={(e) =>
                      setDraftTokens((prev) => ({
                        ...prev,
                        radiusScale: e.target.value as ThemeRadiusScale,
                      }))
                    }
                    className="w-full px-3 py-2.5 min-h-[42px] border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="sharp">Sharp (4px - 10px · Presisi Tegas)</option>
                    <option value="rounded">Rounded (6px - 18px · Standar Modern)</option>
                    <option value="soft">Soft (10px - 24px · Lembut Kreatif)</option>
                    <option value="pill">Pill (12px - 28px · Ekspresif)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Pengaturan Shadow
                  </label>
                  <select
                    value={draftTokens.shadowScale}
                    onChange={(e) =>
                      setDraftTokens((prev) => ({
                        ...prev,
                        shadowScale: e.target.value as ThemeShadowScale,
                      }))
                    }
                    className="w-full px-3 py-2.5 min-h-[42px] border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="none">None (Flat Bordered)</option>
                    <option value="subtle">Subtle (Tipis Minimalis)</option>
                    <option value="elevated">Elevated (Dalam Berdimensi)</option>
                    <option value="glow">Glow (Pendar Futuristik)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Sidebar & Navbar Style */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                4. Tampilan Sidebar &amp; Navbar
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tampilan Sidebar Dashboard
                  </label>
                  <select
                    value={draftTokens.sidebarStyle}
                    onChange={(e) =>
                      setDraftTokens((prev) => ({
                        ...prev,
                        sidebarStyle: e.target.value as ThemeSidebarStyle,
                      }))
                    }
                    className="w-full px-3 py-2.5 min-h-[42px] border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="dark-accent">Dark Accent (Navy Gelap)</option>
                    <option value="solid">Solid (Warna Penuh)</option>
                    <option value="bordered">Bordered (Garis Bersih)</option>
                    <option value="translucent">Translucent (Efek Kaca Blur)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tampilan Navbar Atas
                  </label>
                  <select
                    value={draftTokens.navbarStyle}
                    onChange={(e) =>
                      setDraftTokens((prev) => ({
                        ...prev,
                        navbarStyle: e.target.value as ThemeNavbarStyle,
                      }))
                    }
                    className="w-full px-3 py-2.5 min-h-[42px] border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="glass">Glass (Transparan Blur)</option>
                    <option value="solid">Solid (Permukaan Tegas)</option>
                    <option value="minimal">Minimal (Ringkas Bersih)</option>
                    <option value="gradient">Gradient (Gradasi Halus)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={busyAction === 'save_overrides'}
                onClick={() => void handleSaveCustomThemeChanges()}
                className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                <span>{busyAction === 'save_overrides' ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
              </button>

              <button
                type="button"
                disabled={busyAction === 'reset_overrides'}
                onClick={() => void handleResetCustomOverrides()}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Reset Pengaturan</span>
              </button>

              <button
                type="button"
                disabled={busyAction === 'restore_default'}
                onClick={() => void handleRestoreDefault()}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 rounded-lg text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/50 cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4" />
                <span>Kembalikan ke Default</span>
              </button>
            </div>
          </div>

          {/* Real-time Isolated Preview Sidebar Card */}
          <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 xl:sticky xl:top-20">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Simulasi Langsung Pengaturan
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Mencerminkan pilihan warna, font, radius, dan mode sebelum disimpan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPreviewWithDraftTokens(draftTokens);
                  setPreviewTheme(activeTheme);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Preview Penuh</span>
              </button>
            </div>

            <div
              className="theme-preview-isolated rounded-xl overflow-hidden border"
              style={{
                ...draftCssVars,
                backgroundColor: draftTokens.backgroundColor,
                color: draftTokens.textColor,
                borderColor: draftTokens.borderColor,
                fontFamily: `"${draftTokens.fontFamily}", sans-serif`,
              }}
            >
              {/* Simulated Header */}
              <div
                className="px-4 py-3 border-b flex items-center justify-between"
                style={{
                  background: draftTokens.navbarBg,
                  color: draftTokens.navbarText,
                  borderColor: draftTokens.borderColor,
                }}
              >
                <span
                  className="text-sm font-extrabold"
                  style={{
                    fontFamily:
                      draftTokens.displayFontFamily === 'Playfair Display'
                        ? `"Playfair Display", serif`
                        : `"${draftTokens.displayFontFamily}", sans-serif`,
                  }}
                >
                  Shortlinku
                </span>
                <span
                  className="px-2.5 py-1 text-[11px] font-bold"
                  style={{
                    backgroundColor: draftTokens.primaryColor,
                    color: draftPrimaryContrast,
                    borderRadius: 'var(--sl-radius-sm)',
                  }}
                >
                  Mulai Sekarang
                </span>
              </div>

              <div className="p-4 flex gap-3">
                {/* Mini Sidebar Preview */}
                <div
                  className="w-24 p-2.5 rounded-lg shrink-0 space-y-1.5 text-[10px]"
                  style={{
                    background: draftTokens.sidebarBg,
                    color: draftTokens.sidebarText,
                    borderRadius: 'var(--sl-radius-md)',
                  }}
                >
                  <div
                    className="px-2 py-1 font-bold"
                    style={{
                      backgroundColor: draftTokens.primaryColor,
                      color: draftPrimaryContrast,
                      borderRadius: 'var(--sl-radius-sm)',
                    }}
                  >
                    Ringkasan
                  </div>
                  <div className="px-2 py-1 opacity-80">Link Saya</div>
                  <div className="px-2 py-1 opacity-80">Pembayaran</div>
                </div>

                {/* Mini Main Surface */}
                <div className="flex-1 space-y-3">
                  <div
                    className="p-3 border"
                    style={{
                      backgroundColor: draftTokens.surfaceColor,
                      borderColor: draftTokens.borderColor,
                      borderRadius: 'var(--sl-radius-md)',
                      boxShadow: 'var(--sl-shadow-card)',
                    }}
                  >
                    <p className="text-[11px] font-bold">Contoh Kartu &amp; Tipografi</p>
                    <p className="text-[11px] mt-1" style={{ color: draftTokens.textMutedColor }}>
                      Font {draftTokens.fontFamily}, radius {draftTokens.radiusScale}, shadow {draftTokens.shadowScale}.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="px-3 py-1.5 text-[11px] font-bold"
                      style={{
                        backgroundColor: draftTokens.primaryColor,
                        color: draftPrimaryContrast,
                        borderRadius: 'var(--sl-radius-sm)',
                      }}
                    >
                      Tombol Utama
                    </button>
                    <button
                      type="button"
                      className="px-3 py-1.5 text-[11px] font-bold"
                      style={{
                        backgroundColor: draftTokens.secondaryColor,
                        color: getContrastTextForHex(draftTokens.secondaryColor),
                        borderRadius: 'var(--sl-radius-sm)',
                      }}
                    >
                      Sekunder
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* TAB 3: PRESERVED HTML FRONT/FOOTER & BROWSER FAVICON */}
      {sectionTab === 'html_favicon' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Kode HTML Bagian Front/Footer &amp; Ikon Browser (Favicon)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Fitur HTML kustom dan favicon browser tetap aktif penuh dan terhubung dengan tema global yang sedang dipilih.
              </p>
            </div>
            <button
              type="button"
              disabled={savingHtmlFavicon}
              onClick={() => void handleSaveHtmlAndFavicon()}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer shrink-0 disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{savingHtmlFavicon ? 'Menyimpan...' : 'Simpan HTML & Favicon'}</span>
            </button>
          </div>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center shrink-0">
                  <Code2 className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    1. Edit Kode HTML Theme (Bagian Front &amp; Footer)
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tambahkan elemen HTML, banner promo, badge verifikasi, atau blok pengumuman di Front dan Footer.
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
                  rows={8}
                  spellCheck={false}
                  value={themeFrontHtml}
                  onChange={(e) => setThemeFrontHtml(e.target.value)}
                  placeholder="<!-- Tempel atau tulis kode HTML bagian Front di sini -->"
                  className="w-full px-3.5 py-3 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono leading-relaxed bg-slate-950 text-emerald-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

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
                  rows={8}
                  spellCheck={false}
                  value={themeFooterHtml}
                  onChange={(e) => setThemeFooterHtml(e.target.value)}
                  placeholder="<!-- Tempel atau tulis kode HTML bagian Footer di sini -->"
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
                      __html:
                        themeFrontHtml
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
                      __html:
                        themeFooterHtml
                          .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
                          .replace(/\son\w+="[^"]*"/gi, '') || '<span class="text-slate-400">Belum ada HTML Footer.</span>',
                    }}
                  />
                </div>
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="w-9 h-9 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
                <Globe className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  2. Upload Ikon Website (Favicon Bar Atas Browser)
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Ikon ini tampil langsung di tab browser pengunjung bersama nama situs.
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
                    placeholder="https://domainanda.com/favicon.png"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
                  />
                </div>
              </div>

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
        </div>
      )}

      {/* LIVE THEME PREVIEW MODAL */}
      {previewTheme && (
        <ThemeLivePreviewModal
          theme={previewTheme}
          activeThemeId={activeThemeId}
          customTokensOverride={previewWithDraftTokens}
          applying={busyAction === `apply:${previewTheme.id}`}
          onClose={() => {
            setPreviewTheme(null);
            setPreviewWithDraftTokens(null);
          }}
          onCancelPreview={() => {
            setPreviewTheme(null);
            setPreviewWithDraftTokens(null);
            onNotify('info', 'Preview dibatalkan. Tema aktif website tidak berubah.');
          }}
          onApplyTheme={handleApplyThemeGlobal}
        />
      )}

      {/* CREATE / EDIT THEME MODAL */}
      {formModalState.open && (
        <ThemeFormModal
          mode={formModalState.mode}
          initialTheme={formModalState.theme}
          saving={busyAction === 'modal_save'}
          onClose={() => setFormModalState({ open: false, mode: 'create', theme: null })}
          onUploadThumbnail={uploadWebsiteThemeThumbnail}
          onSubmit={handleSubmitThemeModal}
        />
      )}

      {/* DELETE CUSTOM THEME CONFIRM MODAL */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Konfirmasi Hapus Tema"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Hapus Tema Kustom?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Anda akan menghapus tema <strong>{deleteTarget.name}</strong> secara permanen dari database. Jika tema ini sedang aktif, website akan otomatis kembali ke tema default.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 min-h-[40px] border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busyAction === `delete:${deleteTarget.id}`}
                onClick={() => void handleConfirmDeleteTheme()}
                className="px-4 py-2 min-h-[40px] bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {busyAction === `delete:${deleteTarget.id}` ? 'Menghapus...' : 'Ya, Hapus Tema'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
