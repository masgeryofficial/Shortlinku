import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Home,
  LayoutDashboard,
  Link2,
  Monitor,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tablet,
  X,
} from 'lucide-react';
import {
  buildThemeCssVariables,
  getContrastTextForHex,
  getRadiusValues,
  getShadowValues,
  mergeThemeTokens,
} from '../../lib/themePresets';
import { ThemeDesignTokens, WebsiteTheme } from '../../types';

export type PreviewPageKey = 'beranda' | 'dashboard' | 'artikel' | 'direct_link';
export type PreviewDeviceKey = 'desktop' | 'tablet' | 'mobile';

interface ThemeLivePreviewModalProps {
  theme: WebsiteTheme;
  activeThemeId: string;
  customTokensOverride?: Partial<ThemeDesignTokens> | null;
  applying?: boolean;
  onClose: () => void;
  onCancelPreview: () => void;
  onApplyTheme: (themeId: string) => Promise<void>;
}

const PAGE_OPTIONS: { id: PreviewPageKey; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'beranda', label: 'Halaman Beranda', icon: Home },
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'artikel', label: 'Halaman Artikel', icon: BookOpen },
  { id: 'direct_link', label: 'Direct Link Monetisasi', icon: Link2 },
];

const DEVICE_OPTIONS: { id: PreviewDeviceKey; label: string; widthClass: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'desktop', label: 'Desktop', widthClass: 'w-full', icon: Monitor },
  { id: 'tablet', label: 'Tablet', widthClass: 'max-w-[768px] w-full mx-auto', icon: Tablet },
  { id: 'mobile', label: 'Mobile', widthClass: 'max-w-[390px] w-full mx-auto', icon: Smartphone },
];

export function ThemeLivePreviewModal({
  theme,
  activeThemeId,
  customTokensOverride,
  applying = false,
  onClose,
  onCancelPreview,
  onApplyTheme,
}: ThemeLivePreviewModalProps) {
  const [page, setPage] = useState<PreviewPageKey>('beranda');
  const [device, setDevice] = useState<PreviewDeviceKey>('desktop');

  const tokens = useMemo(
    () => mergeThemeTokens(theme.tokens, customTokensOverride),
    [theme.tokens, customTokensOverride]
  );

  const cssVars = useMemo(() => buildThemeCssVariables(tokens), [tokens]);
  const radius = useMemo(() => getRadiusValues(tokens.radiusScale), [tokens.radiusScale]);
  const shadows = useMemo(
    () => getShadowValues(tokens.shadowScale, tokens.primaryColor, tokens.colorMode === 'dark'),
    [tokens.shadowScale, tokens.primaryColor, tokens.colorMode]
  );

  const primaryContrast = getContrastTextForHex(tokens.primaryColor);
  const secondaryContrast = getContrastTextForHex(tokens.secondaryColor);
  const isCompactDevice = device === 'mobile';
  const isTabletOrMobile = device !== 'desktop';
  const isActiveAlready = theme.id === activeThemeId;

  const fontSans = `"${tokens.fontFamily}", sans-serif`;
  const fontDisplay =
    tokens.displayFontFamily === 'Playfair Display'
      ? `"Playfair Display", Georgia, serif`
      : `"${tokens.displayFontFamily}", sans-serif`;

  const cardStyle: React.CSSProperties = {
    backgroundColor: tokens.surfaceColor,
    color: tokens.textColor,
    borderColor: tokens.borderColor,
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: radius.lg,
    boxShadow: shadows.card,
  };

  const primaryButtonStyle: React.CSSProperties = {
    backgroundColor: tokens.primaryColor,
    color: primaryContrast,
    borderRadius: radius.md,
  };

  const secondaryButtonStyle: React.CSSProperties = {
    backgroundColor: tokens.secondaryColor,
    color: secondaryContrast,
    borderRadius: radius.md,
  };

  const activeDeviceOption = DEVICE_OPTIONS.find((d) => d.id === device) || DEVICE_OPTIONS[0];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`Live Preview Tema ${theme.name}`}
    >
      <div className="w-full max-w-6xl h-[92vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Top Control Bar */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Kembali</span>
              </button>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                    Live Preview: {theme.name}
                  </h3>
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                    {theme.category}
                  </span>
                  {isActiveAlready && (
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                      Tema Aktif Saat Ini
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  Mode simulasi aman — tema website aktif belum berubah sebelum Anda menekan &quot;Terapkan Tema&quot;.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onCancelPreview}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <X className="w-4 h-4" />
                <span>Batalkan Preview</span>
              </button>
              <button
                type="button"
                disabled={applying}
                onClick={() => void onApplyTheme(theme.id)}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[42px] bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{applying ? 'Menerapkan...' : 'Terapkan Tema'}</span>
              </button>
            </div>
          </div>

          {/* Page & Viewport Switcher Row */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Pilih Halaman Preview">
              {PAGE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = page === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPage(opt.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-slate-900 dark:bg-blue-700 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 self-start lg:self-auto" role="group" aria-label="Pilih Ukuran Layar">
              {DEVICE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = device === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDevice(opt.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-transparent hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Isolated Theme Simulation Canvas */}
        <div className="flex-1 overflow-y-auto bg-slate-100 dark:bg-slate-950 p-3 sm:p-6">
          <div
            className={`theme-preview-isolated transition-all duration-200 border border-slate-300 dark:border-slate-700 overflow-hidden shadow-xl ${activeDeviceOption.widthClass}`}
            style={{
              ...cssVars,
              backgroundColor: tokens.backgroundColor,
              color: tokens.textColor,
              fontFamily: fontSans,
              borderRadius: radius.xl,
            }}
          >
            {/* Browser Chrome Mockup */}
            <div
              className="px-4 py-2.5 border-b flex items-center justify-between gap-3 text-[11px]"
              style={{
                backgroundColor: tokens.surfaceMutedColor,
                borderColor: tokens.borderColor,
                color: tokens.textMutedColor,
              }}
            >
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-400 inline-block" />
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" />
              </div>
              <div
                className="px-3 py-1 border text-[11px] font-mono truncate max-w-[260px] sm:max-w-sm"
                style={{
                  backgroundColor: tokens.surfaceColor,
                  borderColor: tokens.borderColor,
                  borderRadius: radius.sm,
                  color: tokens.textMutedColor,
                }}
              >
                https://shortlinku.app/
                {page === 'beranda'
                  ? ''
                  : page === 'dashboard'
                    ? 'dashboard'
                    : page === 'artikel'
                      ? 'artikel'
                      : 'direct-go/promo'}
              </div>
              <span className="font-semibold hidden sm:inline">
                {tokens.colorMode === 'dark' ? 'Dark Mode' : 'Light Mode'}
              </span>
            </div>

            {/* Simulated Page Content */}
            {page === 'beranda' && (
              <div>
                {/* Simulated Navbar */}
                <header
                  className="px-4 sm:px-6 py-3.5 border-b flex items-center justify-between gap-3"
                  style={{
                    background: tokens.navbarBg,
                    color: tokens.navbarText,
                    borderColor: tokens.borderColor,
                  }}
                >
                  <div className="flex items-center gap-2 font-bold text-sm" style={{ fontFamily: fontDisplay }}>
                    <span
                      className="w-7 h-7 flex items-center justify-center text-xs font-extrabold"
                      style={primaryButtonStyle}
                    >
                      S
                    </span>
                    <span>Shortlinku</span>
                  </div>
                  {!isCompactDevice && (
                    <div className="flex items-center gap-4 text-xs font-semibold" style={{ color: tokens.textMutedColor }}>
                      <span>Beranda</span>
                      <span>Tarif CPM</span>
                      <span>Artikel</span>
                      <span>Bantuan</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <span
                      className="px-3 py-1.5 text-xs font-semibold border"
                      style={{
                        borderColor: tokens.borderColor,
                        borderRadius: radius.sm,
                        color: tokens.navbarText,
                      }}
                    >
                      Masuk
                    </span>
                    <span className="px-3 py-1.5 text-xs font-semibold" style={primaryButtonStyle}>
                      Daftar
                    </span>
                  </div>
                </header>

                {/* Simulated Hero */}
                <section
                  className="px-4 sm:px-8 py-8 sm:py-12 text-center border-b"
                  style={{
                    backgroundColor: tokens.heroBg,
                    borderColor: tokens.borderColor,
                  }}
                >
                  <div
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-bold mb-4 border"
                    style={{
                      backgroundColor: tokens.surfaceMutedColor,
                      borderColor: tokens.borderColor,
                      color: tokens.primaryColor,
                      borderRadius: radius.sm,
                    }}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Platform Shortlink &amp; Ad Exchange Global</span>
                  </div>

                  <h1
                    className={`${isCompactDevice ? 'text-2xl' : 'text-3xl sm:text-4xl'} font-extrabold leading-tight max-w-2xl mx-auto`}
                    style={{ fontFamily: fontDisplay, color: tokens.textColor }}
                  >
                    Perpendek Tautan, Monetisasi Trafik &amp; Pantau Penghasilan Real-Time
                  </h1>
                  <p
                    className="text-xs sm:text-sm max-w-xl mx-auto mt-3 leading-relaxed"
                    style={{ color: tokens.textMutedColor }}
                  >
                    Tingkatkan pendapatan publisher dengan tarif CPM transparan, pengalihan anti-bot akurat, serta pencairan cepat ke bank lokal &amp; e-wallet.
                  </p>

                  {/* Shortener Box */}
                  <div
                    className="max-w-xl mx-auto mt-6 p-2 flex flex-col sm:flex-row gap-2"
                    style={{
                      backgroundColor: tokens.surfaceColor,
                      borderColor: tokens.borderColor,
                      borderWidth: '1px',
                      borderStyle: 'solid',
                      borderRadius: radius.lg,
                      boxShadow: shadows.elevated,
                    }}
                  >
                    <div
                      className="flex-1 px-3 py-2.5 text-left text-xs truncate"
                      style={{
                        backgroundColor: tokens.surfaceMutedColor,
                        color: tokens.textMutedColor,
                        borderRadius: radius.md,
                      }}
                    >
                      https://artikelanda.com/panduan-monetisasi-website
                    </div>
                    <button
                      type="button"
                      className="px-5 py-2.5 text-xs font-bold whitespace-nowrap"
                      style={primaryButtonStyle}
                    >
                      Perpendek Sekarang
                    </button>
                  </div>
                </section>

                {/* Simulated Stats Row */}
                <section className={`p-4 sm:p-8 grid gap-4 ${isCompactDevice ? 'grid-cols-1' : 'grid-cols-3'}`}>
                  {[
                    { title: 'Rata-rata CPM', value: '$6.40', note: '+14.2% minggu ini' },
                    { title: 'Publisher Aktif', value: '18,450', note: 'Terverifikasi KYC & SMTP' },
                    { title: 'Uptime Pengalihan', value: '99.98%', note: 'Anti-Bot Real-Time' },
                  ].map((stat) => (
                    <div key={stat.title} className="p-4" style={cardStyle}>
                      <p className="text-[11px] font-semibold" style={{ color: tokens.textMutedColor }}>
                        {stat.title}
                      </p>
                      <p
                        className="text-2xl font-extrabold mt-1 tabular-nums"
                        style={{ fontFamily: fontDisplay, color: tokens.primaryColor }}
                      >
                        {stat.value}
                      </p>
                      <p className="text-[11px] mt-1" style={{ color: tokens.textMutedColor }}>
                        {stat.note}
                      </p>
                    </div>
                  ))}
                </section>

                {/* Simulated Footer */}
                <footer
                  className="px-6 py-5 border-t flex flex-wrap items-center justify-between gap-3 text-xs"
                  style={{
                    backgroundColor: tokens.footerBg,
                    color: tokens.footerText,
                    borderColor: tokens.borderColor,
                  }}
                >
                  <span className="font-bold" style={{ fontFamily: fontDisplay }}>
                    Shortlinku Platform
                  </span>
                  <span>© 2026 Shortlinku · Seluruh hak cipta dilindungi</span>
                </footer>
              </div>
            )}

            {page === 'dashboard' && (
              <div className={`flex ${isCompactDevice ? 'flex-col' : 'flex-row'} min-h-[460px]`}>
                {/* Sidebar Preview */}
                {!isCompactDevice && (
                  <aside
                    className="w-52 p-4 border-r shrink-0 flex flex-col justify-between"
                    style={{
                      background: tokens.sidebarBg,
                      color: tokens.sidebarText,
                      borderColor: tokens.borderColor,
                    }}
                  >
                    <div className="space-y-4">
                      <div className="flex items-center gap-2 font-bold text-sm" style={{ fontFamily: fontDisplay }}>
                        <span
                          className="w-6 h-6 flex items-center justify-center text-xs font-extrabold"
                          style={primaryButtonStyle}
                        >
                          S
                        </span>
                        <span>Publisher Panel</span>
                      </div>
                      <div className="space-y-1 text-xs">
                        {['Ringkasan', 'Kelola Tautan', 'Statistik CPM', 'Penarikan Dana', 'Pengaturan'].map(
                          (item, idx) => (
                            <div
                              key={item}
                              className="px-3 py-2 font-semibold"
                              style={
                                idx === 0
                                  ? primaryButtonStyle
                                  : { color: tokens.sidebarText, borderRadius: radius.sm }
                              }
                            >
                              {item}
                            </div>
                          )
                        )}
                      </div>
                    </div>
                    <div
                      className="p-3 border text-[11px]"
                      style={{
                        borderColor: tokens.borderColor,
                        borderRadius: radius.md,
                        color: tokens.sidebarText,
                      }}
                    >
                      Saldo Siap Cair: <strong>$142.80</strong>
                    </div>
                  </aside>
                )}

                {/* Dashboard Main Area */}
                <div className="flex-1 p-4 sm:p-6 space-y-5">
                  <div
                    className="p-3.5 border flex flex-wrap items-center justify-between gap-2"
                    style={{
                      backgroundColor: tokens.surfaceColor,
                      borderColor: tokens.borderColor,
                      borderRadius: radius.md,
                    }}
                  >
                    <div>
                      <h2 className="text-sm font-bold" style={{ fontFamily: fontDisplay }}>
                        Dashboard Ringkasan Publisher
                      </h2>
                      <p className="text-[11px]" style={{ color: tokens.textMutedColor }}>
                        Gaya Sidebar: {tokens.sidebarStyle} · Radius: {tokens.radiusScale} · Shadow: {tokens.shadowScale}
                      </p>
                    </div>
                    <button type="button" className="px-3 py-1.5 text-xs font-bold" style={primaryButtonStyle}>
                      + Buat Shortlink
                    </button>
                  </div>

                  <div className={`grid gap-3 ${isCompactDevice ? 'grid-cols-1' : 'grid-cols-3'}`}>
                    {[
                      { label: 'Total Klik Valid', val: '24,810' },
                      { label: 'Pendapatan Bulan Ini', val: '$184.50' },
                      { label: 'eCPM Rata-rata', val: '$7.43' },
                    ].map((kpi) => (
                      <div key={kpi.label} className="p-3.5" style={cardStyle}>
                        <p className="text-[11px]" style={{ color: tokens.textMutedColor }}>
                          {kpi.label}
                        </p>
                        <p
                          className="text-xl font-extrabold mt-1 tabular-nums"
                          style={{ fontFamily: fontDisplay, color: tokens.textColor }}
                        >
                          {kpi.val}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Chart Bars Mockup */}
                  <div className="p-4 space-y-3" style={cardStyle}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold flex items-center gap-1.5">
                        <BarChart3 className="w-4 h-4" style={{ color: tokens.primaryColor }} />
                        <span>Performa Klik &amp; Pendapatan 7 Hari</span>
                      </span>
                      <span className="text-[11px]" style={{ color: tokens.textMutedColor }}>
                        Real-time Sync
                      </span>
                    </div>
                    <div className="h-28 flex items-end gap-2 pt-2">
                      {[42, 65, 58, 84, 72, 95, 88].map((pct, i) => (
                        <div key={i} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                          <div
                            className="w-full"
                            style={{
                              height: `${pct}%`,
                              backgroundColor: i === 5 ? tokens.secondaryColor : tokens.primaryColor,
                              borderRadius: radius.sm,
                            }}
                          />
                          <span className="text-[10px]" style={{ color: tokens.textMutedColor }}>
                            H{i + 1}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {page === 'artikel' && (
              <div>
                <header
                  className="px-4 sm:px-6 py-3.5 border-b flex items-center justify-between gap-3"
                  style={{
                    background: tokens.navbarBg,
                    color: tokens.navbarText,
                    borderColor: tokens.borderColor,
                  }}
                >
                  <span className="font-bold text-sm" style={{ fontFamily: fontDisplay }}>
                    Portal Artikel Shortlinku
                  </span>
                  <span className="px-3 py-1 text-xs font-semibold" style={secondaryButtonStyle}>
                    Semua Kategori
                  </span>
                </header>

                <div className="p-4 sm:p-6 space-y-5">
                  <div className="p-5 space-y-2" style={cardStyle}>
                    <span
                      className="inline-block px-2.5 py-0.5 text-[11px] font-bold"
                      style={primaryButtonStyle}
                    >
                      Artikel Pilihan
                    </span>
                    <h2 className="text-lg sm:text-xl font-extrabold" style={{ fontFamily: fontDisplay }}>
                      Strategi Optimasi Shortlink &amp; Trafik Organik untuk Publisher 2026
                    </h2>
                    <p className="text-xs leading-relaxed" style={{ color: tokens.textMutedColor }}>
                      Pelajari cara menyusun tautan monetisasi yang ramah pengguna, memilih kategori konten bernilai tinggi, dan memaksimalkan konversi advertiser.
                    </p>
                  </div>

                  <div className={`grid gap-4 ${isCompactDevice ? 'grid-cols-1' : 'grid-cols-2'}`}>
                    {[
                      {
                        cat: 'Berita',
                        title: 'Pembaruan Tarif CPM Tier-1 & Asia Tenggara',
                        excerpt: 'Peningkatan komisi publisher hingga 18% untuk trafik desktop dan mobile terverifikasi.',
                      },
                      {
                        cat: 'Sport',
                        title: 'Cara Mengelola Lonjakan Klik Event Olahraga Live',
                        excerpt: 'Tips menjaga kecepatan pengalihan link dan penempatan native banner yang optimal.',
                      },
                    ].map((art) => (
                      <article key={art.title} className="p-4 space-y-2" style={cardStyle}>
                        <span
                          className="inline-block px-2 py-0.5 text-[10px] font-bold border"
                          style={{
                            backgroundColor: tokens.surfaceMutedColor,
                            borderColor: tokens.borderColor,
                            color: tokens.primaryColor,
                            borderRadius: radius.sm,
                          }}
                        >
                          {art.cat}
                        </span>
                        <h3 className="text-sm font-bold" style={{ fontFamily: fontDisplay }}>
                          {art.title}
                        </h3>
                        <p className="text-xs leading-relaxed" style={{ color: tokens.textMutedColor }}>
                          {art.excerpt}
                        </p>
                        <div className="pt-1">
                          <span className="text-xs font-bold inline-flex items-center gap-1" style={{ color: tokens.primaryColor }}>
                            <span>Baca Selengkapnya</span>
                            <ExternalLink className="w-3 h-3" />
                          </span>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {page === 'direct_link' && (
              <div className="min-h-[440px] flex flex-col justify-between">
                <header
                  className="px-4 sm:px-6 py-3.5 border-b flex items-center justify-between gap-3"
                  style={{
                    background: tokens.navbarBg,
                    color: tokens.navbarText,
                    borderColor: tokens.borderColor,
                  }}
                >
                  <span className="font-bold text-sm" style={{ fontFamily: fontDisplay }}>
                    Shortlinku Safe Redirect Gate
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold" style={{ color: tokens.primaryColor }}>
                    <ShieldCheck className="w-4 h-4" />
                    <span>SSL Verified</span>
                  </span>
                </header>

                <div className="p-4 sm:p-8 flex items-center justify-center">
                  <div className={`w-full ${isTabletOrMobile ? 'max-w-md' : 'max-w-lg'} p-5 sm:p-6 space-y-4`} style={cardStyle}>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="px-2.5 py-1 text-[11px] font-bold border"
                        style={{
                          backgroundColor: tokens.surfaceMutedColor,
                          borderColor: tokens.borderColor,
                          color: tokens.primaryColor,
                          borderRadius: radius.sm,
                        }}
                      >
                        Direct Link Monetisasi
                      </span>
                      <span className="text-xs font-mono font-bold tabular-nums" style={{ color: tokens.secondaryColor }}>
                        Tautan Siap (00:00)
                      </span>
                    </div>

                    <div
                      className="p-4 border text-center space-y-1.5"
                      style={{
                        backgroundColor: tokens.surfaceMutedColor,
                        borderColor: tokens.borderColor,
                        borderRadius: radius.md,
                      }}
                    >
                      <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: tokens.textMutedColor }}>
                        Slot Iklan Sponsor Terverifikasi
                      </p>
                      <p className="text-sm font-bold" style={{ fontFamily: fontDisplay }}>
                        Solusi Hosting Cloud &amp; CDN Berkecepatan Tinggi
                      </p>
                      <p className="text-xs" style={{ color: tokens.textMutedColor }}>
                        Tampilan gate monetisasi otomatis menyesuaikan tema aktif website.
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                      <button
                        type="button"
                        className="flex-1 py-2.5 px-4 text-xs font-bold flex items-center justify-center gap-1.5"
                        style={primaryButtonStyle}
                      >
                        <span>Lanjutkan ke Tautan Tujuan</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        className="py-2.5 px-4 text-xs font-bold"
                        style={secondaryButtonStyle}
                      >
                        Info Iklan
                      </button>
                    </div>
                  </div>
                </div>

                <div
                  className="px-5 py-3 border-t text-center text-[11px]"
                  style={{
                    backgroundColor: tokens.surfaceMutedColor,
                    borderColor: tokens.borderColor,
                    color: tokens.textMutedColor,
                  }}
                >
                  Proteksi Anti-Bot &amp; Monetisasi Tautan Aktif
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
