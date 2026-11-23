import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  ChartNoAxesCombined,
  CheckCircle2,
  Code2,
  Globe,
  Home,
  Layers,
  LayoutGrid,
  Lock,
  Mail,
  MonitorSmartphone,
  PanelsTopLeft,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Moon,
  Target,
  Wallet,
  WalletCards,
  Zap,
  Menu,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/CurrencyContext';
import { useTheme } from '../context/ThemeContext';
import { BrandMark } from './BrandMark';
import { LanguageMenu } from './LanguageMenu';
import { CurrencyMenu } from './CurrencyMenu';
import { MobileBottomNav } from './MobileBottomNav';
import { PublicFooter } from './PublicFooter';
import { getCountryCpmRates } from '../lib/dbService';
import { DEFAULT_CPM_RATES } from '../lib/defaults';
import { CountryCpmRate, PremiumPlan } from '../types';

export type PublicPageSlug =
  | 'about'
  | 'publisher'
  | 'advertiser'
  | 'pricing'
  | 'how-it-works'
  | 'features'
  | 'docs'
  | 'contact'
  | 'terms'
  | 'privacy';

interface PublicPagesViewProps {
  page: PublicPageSlug;
  onNavigate: (view: any, subPath?: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const DESKTOP_NAV_LINKS: Array<{ slug?: PublicPageSlug; route: string; label: string }> = [
  { route: 'landing', label: 'Home' },
  { slug: 'features', route: 'features', label: 'Features' },
  { slug: 'publisher', route: 'publisher', label: 'Publisher' },
  { slug: 'advertiser', route: 'advertiser_public', label: 'Advertiser' },
  { slug: 'pricing', route: 'pricing', label: 'Pricing' },
  { route: 'articles', label: 'Artikel' },
];

const PUBLIC_NAV_LINKS: { slug?: PublicPageSlug; route: string; label: string }[] = [
  { slug: 'publisher', route: 'publisher', label: 'Publisher' },
  { slug: 'advertiser', route: 'advertiser_public', label: 'Advertiser' },
  { slug: 'features', route: 'features', label: 'Features' },
  { slug: 'pricing', route: 'pricing', label: 'Pricing' },
  { route: 'articles', label: 'Artikel' },
  { route: 'help', label: 'Pusat Bantuan' },
  { slug: 'how-it-works', route: 'how-it-works', label: 'How It Works' },
  { slug: 'docs', route: 'docs', label: 'Docs' },
  { slug: 'about', route: 'about', label: 'About' },
];

export function PublicPagesView({ page, onNavigate, onNotify }: PublicPagesViewProps) {
  const { firebaseUser, profile, isAdmin, platformSettings } = useAuth();
  const { formatMoney } = useCurrency();
  const { theme, toggleTheme } = useTheme();
  const [cpmRates, setCpmRates] = useState<CountryCpmRate[]>(DEFAULT_CPM_RATES);
  const [premiumPlans, setPremiumPlans] = useState<PremiumPlan[]>([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [howItWorksTab, setHowItWorksTab] = useState<'all' | 'publisher' | 'advertiser'>('all');

  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactSubject, setContactSubject] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [sendingContact, setSendingContact] = useState(false);

  useEffect(() => {
    getCountryCpmRates().then(setCpmRates).catch(() => {});
    fetch('/api/public/premium-plans')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.items)) setPremiumPlans(d.items);
      })
      .catch(() => {});
  }, []);

  const openDashboard = () => {
    if (!firebaseUser) {
      onNavigate('register');
      return;
    }
    if (isAdmin) {
      onNavigate('admin');
      return;
    }
    if (profile?.role === 'advertiser') {
      onNavigate('advertiser');
      return;
    }
    onNavigate('dashboard');
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingContact(true);
    try {
      const resp = await fetch('/api/public/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: contactName.trim(),
          email: contactEmail.trim(),
          subject: contactSubject.trim() || 'Pertanyaan Umum Platform',
          message: contactMessage.trim(),
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || 'Gagal mengirim pesan.');
      setContactName('');
      setContactEmail('');
      setContactSubject('');
      setContactMessage('');
      onNotify('success', 'Pesan berhasil dikirim ke tim support platform.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengirim pesan.');
    } finally {
      setSendingContact(false);
    }
  };

  return (
    <div className="sl-app-shell min-h-screen bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100 flex flex-col overflow-x-clip pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-0">
      <header className="sl-navbar sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-[#E2E8F0] dark:border-slate-800 shadow-[0_2px_16px_rgba(15,23,42,0.03)]">
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <BrandMark onClick={() => onNavigate('landing')} />

          <nav className="hidden lg:flex items-center gap-6 text-sm font-semibold text-[#64748B] dark:text-slate-300" aria-label="Navigasi Utama">
            {DESKTOP_NAV_LINKS.map((item) => {
              const active = Boolean(item.slug && page === item.slug);
              return (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => onNavigate(item.route)}
                  className={`relative py-5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'text-[#2563EB] dark:text-blue-400'
                      : 'hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  <span>{item.label}</span>
                  {active && (
                    <span className="absolute bottom-0 left-0 right-0 h-[3px] rounded-t-full bg-gradient-to-r from-[#2563EB] to-[#3B82F6]" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden sm:flex items-center gap-1.5">
              <CurrencyMenu variant="header" />
              <LanguageMenu variant="header" compact />
            </div>
            <button
              type="button"
              onClick={() => onNavigate('landing')}
              aria-label="Beranda"
              title="Beranda"
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-xl border border-[#E2E8F0] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Home className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="inline-flex items-center justify-center w-10 h-10 rounded-xl border border-[#E2E8F0] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => (firebaseUser ? openDashboard() : onNavigate('login'))}
              className="hidden sm:inline-flex items-center justify-center px-4 min-h-[40px] bg-gradient-to-r from-[#2563EB] to-[#3B82F6] hover:from-blue-700 hover:to-blue-600 text-white text-xs font-bold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
            >
              {firebaseUser ? 'Dashboard' : 'Masuk / Daftar'}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Buka menu navigasi"
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-xl border border-[#E2E8F0] dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer Navigation */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-4 space-y-4">
            <div className="flex items-center justify-between gap-2 sm:hidden pb-3 border-b border-slate-100 dark:border-slate-800">
              <CurrencyMenu variant="header" />
              <LanguageMenu variant="header" compact onSelectComplete={() => setMobileMenuOpen(false)} />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {PUBLIC_NAV_LINKS.map((item) => (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigate(item.route);
                  }}
                  className={`text-left px-3.5 min-h-[44px] rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                    item.slug && page === item.slug
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                      : 'text-slate-700 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate('payment-proofs');
                }}
                className="text-left px-3.5 min-h-[44px] rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Bukti Pembayaran
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate('help');
                }}
                className="text-left px-3.5 min-h-[44px] rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Pusat Bantuan
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate('contact');
                }}
                className={`text-left px-3.5 min-h-[44px] rounded-xl text-xs font-semibold cursor-pointer ${
                  page === 'contact'
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                    : 'text-slate-700 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Contact
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate('terms');
                }}
                className={`text-left px-3.5 min-h-[44px] rounded-xl text-xs font-semibold cursor-pointer ${
                  page === 'terms'
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                    : 'text-slate-700 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Terms
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate('privacy');
                }}
                className={`text-left px-3.5 min-h-[44px] rounded-xl text-xs font-semibold cursor-pointer ${
                  page === 'privacy'
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                    : 'text-slate-700 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Privacy
              </button>
            </div>

            <div className="sm:hidden pt-1 flex gap-2">
              {!firebaseUser && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigate('login');
                  }}
                  className="flex-1 min-h-[44px] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl cursor-pointer"
                >
                  Login
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openDashboard();
                }}
                className="flex-1 min-h-[44px] bg-gradient-to-r from-[#2563EB] to-[#3B82F6] text-white text-xs font-bold rounded-xl cursor-pointer shadow-sm"
              >
                {firebaseUser ? 'Buka Dashboard' : 'Daftar Sekarang'}
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-3.5 sm:px-6 py-6 sm:py-12 space-y-8 sm:space-y-12 overflow-x-hidden">
        {page === 'about' && (
          <section className="space-y-8">
            <div className="max-w-3xl space-y-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                Tentang {platformSettings.siteName}
              </p>
              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
                Ekosistem Jaringan Periklanan Digital &amp; Monetisasi Website Terpadu
              </h1>
              <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                {platformSettings.siteName} menghubungkan pemilik website dan kreator konten (Publisher) dengan
                pengiklan global (Advertiser) melalui mesin Ad Exchange real-time, pelaporan transparan, dan
                perlindungan anti-fraud berlapis.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                {
                  icon: Globe,
                  title: 'Publisher Monetization',
                  desc: 'Monetisasi website eksternal dengan unit iklan Display, Native, In-Article, Sticky, Anchor, Interstitial, Video, hingga Short Link & Direct Link.',
                },
                {
                  icon: Layers,
                  title: 'Advertiser Ad Engine',
                  desc: 'Jangkau audiens yang tepat dengan targeting negara, wilayah, bahasa, perangkat, OS, browser, kategori website, dan strategi bidding fleksibel.',
                },
                {
                  icon: ShieldCheck,
                  title: 'Keamanan & Transparansi',
                  desc: 'Skor kualitas trafik otomatis, deteksi bot/anomali CTR real-time, KYC verifikasi identitas, dan buku besar transaksi yang diaudit.',
                },
              ].map((card) => (
                <div
                  key={card.title}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3"
                >
                  <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#4F46E5] text-white shadow-sm flex items-center justify-center shrink-0">
                    <card.icon className="w-5 h-5 text-white opacity-100" strokeWidth={2.25} />
                  </div>
                  <h2 className="text-lg font-bold">{card.title}</h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{card.desc}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {page === 'publisher' && (
          <section className="space-y-6 sm:space-y-8">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-8 flex flex-col md:flex-row md:items-end justify-between gap-5 sm:gap-6">
              <div className="max-w-2xl space-y-2.5 sm:space-y-3">
                <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                  Publisher Platform · Monetisasi Website &amp; Short Link
                </p>
                <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-balance leading-tight">
                  Monetisasi Website &amp; Tautan dengan Bagi Hasil hingga {platformSettings.publisherRevenueSharePct}%
                </h1>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Verifikasi kepemilikan domain via DNS, HTML File, Meta Tag, JS, atau API, buat Ad Unit kustom,
                  dan pantau RPM, CTR, Fill Rate, serta pencairan saldo secara real-time.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5 w-full md:w-auto shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigate(firebaseUser ? 'dashboard' : 'register')}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 min-h-[44px] bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <span>{firebaseUser ? 'Buka Publisher Dashboard' : 'Daftar sebagai Publisher'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('pricing')}
                  className="w-full sm:w-auto inline-flex items-center justify-center px-4 min-h-[44px] border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
                >
                  Lihat Tarif CPM
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 tabular-nums">
              {[
                { label: 'Bagi Hasil Publisher', value: `${platformSettings.publisherRevenueSharePct}%` },
                { label: 'Format Unit Iklan', value: '11 Format' },
                { label: 'Minimum Payout', value: formatMoney(platformSettings.minWithdrawalIdr / (platformSettings.usdToIdrRate || 16000)) },
                { label: 'Laporan Analitik', value: 'Real-Time' },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1"
                >
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">{stat.label}</p>
                  <p className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">{stat.value}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
              {[
                {
                  icon: LayoutGrid,
                  title: '01. 11 Format Unit Iklan',
                  desc: 'Display Banner, Responsive Banner, In-Article, In-Feed, Native, Sticky, Anchor, Multiplex, Interstitial, Video, dan Mobile Ads.',
                },
                {
                  icon: Code2,
                  title: '02. Generator Kode JavaScript Otomatis',
                  desc: 'Salin tag script asinkron yang ringan untuk langsung dipasang pada header, artikel, maupun sidebar website Anda.',
                },
                {
                  icon: ChartNoAxesCombined,
                  title: '03. Laporan & Ekspor Lengkap',
                  desc: 'Analisis pendapatan harian/bulanan per website, ad unit, negara, perangkat, dan sumber trafik dengan ekspor CSV, Excel, dan PDF.',
                },
                {
                  icon: ShieldCheck,
                  title: '04. Verifikasi Domain Multi-Metode',
                  desc: 'Mendukung Meta Tag, DNS TXT, File HTML, JavaScript snippet, dan API endpoint lengkap dengan alur review ulang.',
                },
                {
                  icon: Wallet,
                  title: '05. Pembayaran Fleksibel & Otomatis',
                  desc: 'Dukungan Bank Transfer lokal, E-Wallet, PayPal, pengaturan informasi pajak, dan opsi pencairan otomatis atau manual.',
                },
                {
                  icon: ShieldAlert,
                  title: '06. Perlindungan Invalid Traffic & Banding',
                  desc: 'Dashboard Traffic Quality Score transparan lengkap dengan pengajuan banding resmi ke tim review admin.',
                },
              ].map((f) => {
                const FeatureIcon = f.icon;
                return (
                  <div
                    key={f.title}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-3"
                  >
                    <div className="w-11 h-11 md:w-[52px] md:h-[52px] rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#4F46E5] text-white shadow-md flex items-center justify-center shrink-0">
                      <FeatureIcon className="w-5 h-5 md:w-6 md:h-6 text-white opacity-100" strokeWidth={2.2} />
                    </div>
                    <h3 className="text-sm sm:text-base font-bold">{f.title}</h3>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{f.desc}</p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {page === 'advertiser' && (
          <section className="space-y-6 sm:space-y-8">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-8 flex flex-col md:flex-row md:items-end justify-between gap-5 sm:gap-6">
              <div className="max-w-2xl space-y-2.5 sm:space-y-3">
                <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                  Advertiser Platform · Performa &amp; Targeting Presisi
                </p>
                <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-balance leading-tight">
                  Jalankan Kampanye Iklan Terukur di Ribuan Website &amp; Tautan Terverifikasi
                </h1>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Kontrol penuh anggaran harian &amp; total, pilih model CPC, CPM, vCPM, CPA, atau Fixed,
                  serta lacak konversi pasca-klik lewat Conversion Pixel resmi.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5 w-full md:w-auto shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigate(firebaseUser ? 'advertiser' : 'register')}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 min-h-[44px] bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <span>{firebaseUser ? 'Buka Advertiser Dashboard' : 'Mulai Pasang Iklan'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('how-it-works')}
                  className="w-full sm:w-auto inline-flex items-center justify-center px-4 min-h-[44px] border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
                >
                  Alur Kampanye
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {[
                { label: 'Model Bidding', value: 'CPC · CPM · CPA' },
                { label: 'Targeting Audien', value: 'Geo · Device · OS' },
                { label: 'Pelacakan Konversi', value: 'Conversion Pixel' },
                { label: 'Keamanan Anggaran', value: 'Anti-Fraud Filter' },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1"
                >
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">{stat.label}</p>
                  <p className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">{stat.value}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
              {[
                {
                  icon: Target,
                  title: '01. Targeting Presisi Tinggi',
                  desc: 'Filter berdasarkan negara, wilayah, bahasa pengunjung, desktop/mobile/tablet, OS, browser, kategori website, hingga jadwal tayang.',
                },
                {
                  icon: PanelsTopLeft,
                  title: '02. Creative Builder & Live Preview',
                  desc: 'Pratinjau materi banner, gambar, native, dan video dalam tampilan Desktop dan Mobile sebelum kampanye dipublikasikan.',
                },
                {
                  icon: ChartNoAxesCombined,
                  title: '03. Bidding & Anggaran Terkendali',
                  desc: 'Atur Max Bid Cap, Bid Adjustment, batas anggaran harian, peringatan penggunaan 80% budget, dan notifikasi email saldo rendah.',
                },
              ].map((item) => {
                const FeatureIcon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-3"
                  >
                    <div className="w-11 h-11 md:w-[52px] md:h-[52px] rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#4F46E5] text-white shadow-md flex items-center justify-center shrink-0">
                      <FeatureIcon className="w-5 h-5 md:w-6 md:h-6 text-white opacity-100" strokeWidth={2.2} />
                    </div>
                    <h3 className="text-sm sm:text-base font-bold">{item.title}</h3>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{item.desc}</p>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
              {[
                {
                  icon: MonitorSmartphone,
                  title: 'Format Iklan yang Mendukung Mobile & Desktop',
                  desc: 'Banner Display, Native Content, Interstitial Fullscreen, Direct & Sponsored Link, serta Video Ads responsif dengan pelacakan tayangan dan klik valid per perangkat.',
                },
                {
                  icon: WalletCards,
                  title: 'Integrasi Top-Up & Webhook Otomatis',
                  desc: 'Isi saldo iklan via QRIS, Virtual Account, Transfer Bank, atau PayPal, serta hubungkan event konversi langsung ke sistem internal lewat HMAC-SHA256 Webhook.',
                },
              ].map((item) => {
                const FeatureIcon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-3"
                  >
                    <div className="w-11 h-11 md:w-[52px] md:h-[52px] rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#4F46E5] text-white shadow-md flex items-center justify-center shrink-0">
                      <FeatureIcon className="w-5 h-5 md:w-6 md:h-6 text-white opacity-100" strokeWidth={2.2} />
                    </div>
                    <h2 className="text-sm sm:text-base font-bold">{item.title}</h2>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{item.desc}</p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {page === 'pricing' && (
          <section className="space-y-6 sm:space-y-8">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                  Transparansi Tarif &amp; Paket Keanggotaan
                </p>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-balance">
                  Tarif CPM / CPC per Negara &amp; Paket Keanggotaan
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  Seluruh angka dikonversi otomatis sesuai mata uang pilihan Anda ({formatMoney(1).replace(/[0-9.,\s]+/g, '') || 'USD'}).
                </p>
              </div>
              <div className="grid grid-cols-2 sm:inline-flex gap-2.5 sm:gap-4 text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:px-4 sm:py-2.5 tabular-nums">
                <div>
                  <span className="block sm:inline text-[11px] sm:text-xs text-slate-500">Bagi Hasil Publisher</span>
                  <span className="hidden sm:inline">: </span>
                  <strong className="text-slate-900 dark:text-white text-sm sm:text-xs">
                    {platformSettings.publisherRevenueSharePct}%
                  </strong>
                </div>
                <span className="hidden sm:inline text-slate-300 dark:text-slate-700">·</span>
                <div>
                  <span className="block sm:inline text-[11px] sm:text-xs text-slate-500">Minimum Payout</span>
                  <span className="hidden sm:inline">: </span>
                  <strong className="text-slate-900 dark:text-white text-sm sm:text-xs">
                    {formatMoney(platformSettings.minWithdrawalIdr / (platformSettings.usdToIdrRate || 16000))}
                  </strong>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold">Daftar Tarif CPM &amp; CPC Wilayah</h2>
                <span className="text-xs text-slate-500">Per 1.000 tayangan / per klik valid</span>
              </div>

              {/* Mobile Rate Cards (Zero horizontal table overflow on mobile) */}
              <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                {cpmRates.map((rate) => (
                  <div key={rate.countryCode} className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        {rate.countryName}{' '}
                        <span className="text-xs font-mono font-normal text-slate-500">({rate.countryCode})</span>
                      </p>
                      <span className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                        {formatMoney(rate.cpmRate)}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs bg-slate-50 dark:bg-slate-950/60 rounded-xl p-2.5">
                      <div>
                        <p className="text-[10px] text-slate-500">CPC Rate</p>
                        <p className="font-semibold text-slate-800 dark:text-slate-200">{formatMoney(rate.cpcRate)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500">Desktop</p>
                        <p className="font-semibold text-slate-800 dark:text-slate-200">{rate.desktopMultiplier.toFixed(2)}x</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500">Mobile</p>
                        <p className="font-semibold text-slate-800 dark:text-slate-200">{rate.mobileMultiplier.toFixed(2)}x</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop / Tablet Rate Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 uppercase">
                      <th className="px-5 py-3 text-left font-semibold">Negara</th>
                      <th className="px-5 py-3 text-right font-semibold">CPM Rate</th>
                      <th className="px-5 py-3 text-right font-semibold">CPC Rate</th>
                      <th className="px-5 py-3 text-right font-semibold">Desktop Multiplier</th>
                      <th className="px-5 py-3 text-right font-semibold">Mobile Multiplier</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                    {cpmRates.map((rate) => (
                      <tr key={rate.countryCode} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-5 py-3 font-medium">
                          {rate.countryName} <span className="text-xs text-slate-400 font-mono">({rate.countryCode})</span>
                        </td>
                        <td className="px-5 py-3 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                          {formatMoney(rate.cpmRate)}
                        </td>
                        <td className="px-5 py-3 text-right">{formatMoney(rate.cpcRate)}</td>
                        <td className="px-5 py-3 text-right">{rate.desktopMultiplier.toFixed(2)}x</td>
                        <td className="px-5 py-3 text-right">{rate.mobileMultiplier.toFixed(2)}x</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {premiumPlans.length > 0 && (
              <div className="space-y-4">
                <h2 className="text-lg sm:text-xl font-bold">Paket Premium Membership</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                  {premiumPlans.map((plan) => (
                    <div
                      key={plan.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col justify-between space-y-4"
                    >
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                          {plan.targetRole === 'publisher' ? 'Publisher Plan' : 'Advertiser Plan'}
                        </p>
                        <h3 className="text-lg font-bold">{plan.name}</h3>
                        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">{plan.description}</p>
                        <div className="pt-2 text-2xl font-extrabold tabular-nums">
                          {formatMoney(plan.priceUsd)}
                          <span className="text-xs font-normal text-slate-500"> / {plan.durationDays} hari</span>
                        </div>
                        <ul className="pt-2 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                          {plan.features.map((feat, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <button
                        type="button"
                        onClick={openDashboard}
                        className="w-full min-h-[44px] bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
                      >
                        Aktifkan di Dashboard
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {page === 'how-it-works' && (
          <section className="space-y-6 sm:space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="max-w-2xl space-y-2">
                <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                  Alur Ekosistem
                </p>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-balance">
                  Bagaimana {platformSettings.siteName} Bekerja
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  Panduan langkah demi langkah bagi Publisher pemilik trafik maupun Advertiser pemasang iklan.
                </p>
              </div>

              <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl self-start sm:self-auto">
                {(
                  [
                    { id: 'all', label: 'Semua' },
                    { id: 'publisher', label: 'Publisher' },
                    { id: 'advertiser', label: 'Advertiser' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setHowItWorksTab(t.id)}
                    className={`px-3 min-h-[36px] text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      howItWorksTab === t.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className={`grid grid-cols-1 ${howItWorksTab === 'all' ? 'lg:grid-cols-2' : 'max-w-3xl'} gap-5 sm:gap-6`}>
              {(howItWorksTab === 'all' || howItWorksTab === 'publisher') && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
                      <Wallet className="w-5 h-5 text-emerald-600 shrink-0" />
                      <span>Untuk Publisher Website &amp; Tautan</span>
                    </h2>
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      5 Langkah
                    </span>
                  </div>
                  <div className="space-y-3.5">
                    {[
                      { step: '01', title: 'Buat & Verifikasi Akun', desc: 'Daftar akun Publisher (atau Keduanya) lalu selesaikan verifikasi email dan KYC identitas.' },
                      { step: '02', title: 'Daftarkan Website / Short Link', desc: 'Verifikasi kepemilikan domain via DNS, Meta Tag, File HTML, atau JS, atau langsung buat Short Link monetisasi.' },
                      { step: '03', title: 'Pilih Format Unit Iklan', desc: 'Buat Ad Unit (Display, Native, In-Article, Sticky, Video, dll) dan salin snippet JavaScript ringan.' },
                      { step: '04', title: 'Tayangkan Iklan Otomatis', desc: 'Mesin Ad Exchange menayangkan iklan relevan sesuai negara, bahasa, dan perangkat pengunjung secara otomatis.' },
                      { step: '05', title: 'Pantau & Cairkan Saldo', desc: 'Pantau pendapatan CPM/CPC real-time dan cairkan dana via Bank Transfer, E-Wallet, atau PayPal.' },
                    ].map((s) => (
                      <div key={s.step} className="flex items-start gap-3">
                        <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 rounded-lg px-2 py-1 shrink-0 tabular-nums">
                          {s.step}
                        </span>
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{s.title}</h3>
                          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed mt-0.5">{s.desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(howItWorksTab === 'all' || howItWorksTab === 'advertiser') && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
                      <BarChart3 className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0" />
                      <span>Untuk Advertiser</span>
                    </h2>
                    <span className="text-xs font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
                      5 Langkah
                    </span>
                  </div>
                  <div className="space-y-3.5">
                    {[
                      { step: '01', title: 'Top-Up Saldo Iklan', desc: 'Isi saldo kampanye melalui QRIS, Virtual Account, Transfer Bank, atau PayPal dengan konfirmasi cepat.' },
                      { step: '02', title: 'Buat Kampanye & Materi Kreatif', desc: 'Pilih objektif, format iklan (Banner, Native, Interstitial, Video), serta unggah gambar atau video kreatif.' },
                      { step: '03', title: 'Atur Targeting & Budget', desc: 'Tetapkan negara, bahasa, perangkat, OS, browser, kategori situs, jadwal tayang, serta batas anggaran harian.' },
                      { step: '04', title: 'Pasang Conversion Pixel / Webhook', desc: 'Lacak pendaftaran atau pembelian pasca-klik lewat Conversion Pixel dan terima notifikasi webhook real-time.' },
                      { step: '05', title: 'Optimalkan CTR & Konversi', desc: 'Evaluasi laporan klik valid, CTR, dan biaya per konversi lalu sesuaikan bid secara langsung.' },
                    ].map((s) => (
                      <div key={s.step} className="flex items-start gap-3">
                        <span className="font-mono text-xs font-bold text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 rounded-lg px-2 py-1 shrink-0 tabular-nums">
                          {s.step}
                        </span>
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{s.title}</h3>
                          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed mt-0.5">{s.desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate(firebaseUser ? 'dashboard' : 'register')}
                className="inline-flex items-center justify-center gap-2 px-5 min-h-[44px] bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
              >
                <span>{firebaseUser ? 'Buka Dashboard' : 'Mulai Sekarang'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('help')}
                className="inline-flex items-center justify-center gap-2 px-5 min-h-[44px] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-semibold rounded-xl cursor-pointer"
              >
                <BookOpen className="w-4 h-4" />
                <span>Baca Panduan Lengkap</span>
              </button>
            </div>
          </section>
        )}

        {page === 'features' && (
          <section className="space-y-6 sm:space-y-8">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                Kapabilitas Platform
              </p>
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-balance">
                Fitur Lengkap Standar Ad Network Global
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Infrastruktur monetisasi dan periklanan yang siap berjalan mulus pada perangkat mobile maupun desktop.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
              {[
                {
                  icon: Sparkles,
                  title: 'Real-Time Ad Exchange',
                  desc: 'Pencocokan iklan tertimbang berdasarkan bid, Quality Score, Geo, Device, OS, Browser, Kategori, dan Frequency Capping.',
                },
                {
                  icon: ShieldCheck,
                  title: 'Anti-Fraud & Quality Score',
                  desc: 'Deteksi IP velocity, bot crawler, dan anomali CTR otomatis dengan penahanan saldo mencurigakan & panel banding.',
                },
                {
                  icon: BarChart3,
                  title: 'WebSocket Real-Time Stream',
                  desc: 'Pembaruan tayangan, klik, saldo dompet, dan obrolan Live Support langsung tanpa perlu refresh browser.',
                },
                {
                  icon: Globe,
                  title: 'Multi-Bahasa & Multi-Mata Uang',
                  desc: 'Mendukung puluhan bahasa (termasuk RTL) serta konversi USD, IDR, EUR, GBP, SGD, dan mata uang lokal otomatis.',
                },
                {
                  icon: Code2,
                  title: 'Developer API & Webhooks',
                  desc: 'Endpoint REST API v1 dengan autentikasi key/secret, pelacakan webhook delivery log, dan generator plugin WordPress.',
                },
                {
                  icon: Lock,
                  title: '2FA & Manajemen Sesi Perangkat',
                  desc: 'Autentikasi dua faktor (TOTP), riwayat login IP, kontrol sesi browser aktif, serta pencabutan akses jarak jauh.',
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-2.5"
                >
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#4F46E5] text-white shadow-md flex items-center justify-center shrink-0">
                    <item.icon className="w-6 h-6 text-white opacity-100" strokeWidth={2.25} />
                  </div>
                  <h3 className="text-sm sm:text-base font-bold">{item.title}</h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-3">
                <h2 className="text-base font-bold">Keunggulan untuk Publisher</h2>
                <ul className="space-y-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>Bulk URL Shortener, Audit SEO tautan, dan ekspor laporan penghasilan PDF bulanan.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>Peta sebaran klik global (Heatmap) dan Leaderboard Top Referrers real-time.</span>
                  </li>
                </ul>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-3">
                <h2 className="text-base font-bold">Keunggulan untuk Advertiser</h2>
                <ul className="space-y-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <span>Live Ad Preview untuk layar mobile/desktop dan Bulk Import kampanye via CSV.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <span>Analitik tren CTR &amp; konversi interaktif serta Webhooks event real-time.</span>
                  </li>
                </ul>
              </div>
            </div>
          </section>
        )}

        {page === 'docs' && (
          <section className="space-y-8">
            <div className="max-w-3xl space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                Developer &amp; Integration Docs
              </p>
              <h1 className="text-3xl font-extrabold tracking-tight">Dokumentasi Integrasi SDK, REST API &amp; Webhook</h1>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Gunakan dokumentasi ini untuk memasang unit iklan pada website HTML, CMS, WordPress, maupun otomasi via REST API v1.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
                <h2 className="text-base font-bold">1. Pemasangan Tag Iklan JavaScript Publisher</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Tempelkan snippet berikut di posisi HTML tempat unit iklan ingin ditampilkan:
                </p>
                <pre className="bg-slate-950 text-slate-100 p-4 rounded-lg text-xs font-mono overflow-x-auto">{`<div class="shortlinku-ad" data-unit="UNIT_ID_ANDA" data-size="300x250"></div>
<script async src="${window.location.origin}/sdk/adnetwork.js" data-publisher="UID_ANDA"></script>`}</pre>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
                <h2 className="text-base font-bold">2. REST API v1 Endpoints</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Kirim header <code className="font-mono">x-api-key</code> dan <code className="font-mono">x-api-secret</code> untuk autentikasi:
                </p>
                <pre className="bg-slate-950 text-slate-100 p-4 rounded-lg text-xs font-mono overflow-x-auto">{`GET  ${window.location.origin}/api/v1/publisher/summary
GET  ${window.location.origin}/api/v1/publisher/ad-units
GET  ${window.location.origin}/api/v1/advertiser/campaigns
POST ${window.location.origin}/api/v1/campaigns
GET  ${window.location.origin}/api/v1/reports/overview
POST ${window.location.origin}/api/v1/shorten`}</pre>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
                <h2 className="text-base font-bold">3. Verifikasi Kepemilikan Website via File HTML</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Unduh file verifikasi dari menu <strong>My Websites</strong> lalu unggah ke root domain Anda (contoh:{' '}
                  <code className="font-mono">https://domainanda.com/shortlinku-verify-xxxx.html</code>), lalu klik Verifikasi.
                </p>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
                <h2 className="text-base font-bold">4. WordPress &amp; Conversion Pixel</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Generator shortcode WordPress (PHP snippet) dan Pixel Pelacakan Konversi tersedia langsung di menu{' '}
                  <strong>API Management</strong> (Publisher) dan <strong>Tracking Konversi</strong> (Advertiser).
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('help')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Buka Pusat Bantuan Lengkap</span>
                </button>
              </div>
            </div>
          </section>
        )}

        {page === 'contact' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 space-y-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                Hubungi Kami
              </p>
              <h1 className="text-3xl font-extrabold tracking-tight">Dukungan Publisher, Advertiser &amp; Integrasi</h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Kirim pesan langsung ke tim operasional {platformSettings.siteName}. Untuk keluhan akun atau tiket
                teknis terikat akun, gunakan menu Support Center di dalam dashboard.
              </p>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2 text-xs">
                <p className="font-semibold flex items-center gap-2">
                  <Mail className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  <span>{platformSettings.contactEmail}</span>
                </p>
                <p className="text-slate-500 dark:text-slate-400">
                  Jam operasional tim review kampanye &amp; kepatuhan: Senin – Minggu, 24 jam pemantauan anti-fraud.
                </p>
              </div>
            </div>

            <form
              onSubmit={handleContactSubmit}
              className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Nama Lengkap</label>
                  <input
                    type="text"
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Nama Anda"
                    className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="nama@domain.com"
                    className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Subjek</label>
                <input
                  type="text"
                  required
                  value={contactSubject}
                  onChange={(e) => setContactSubject(e.target.value)}
                  placeholder="Contoh: Kerja sama pengiklan / Verifikasi domain"
                  className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Pesan</label>
                <textarea
                  rows={5}
                  required
                  value={contactMessage}
                  onChange={(e) => setContactMessage(e.target.value)}
                  placeholder="Jelaskan kebutuhan Anda secara detail..."
                  className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={sendingContact}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer disabled:opacity-60"
              >
                <Send className="w-4 h-4" />
                <span>{sendingContact ? 'Mengirim...' : 'Kirim Pesan'}</span>
              </button>
            </form>
          </section>
        )}

        {page === 'terms' && (
          <article className="max-w-4xl mx-auto space-y-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-8">
            <header className="space-y-2 border-b border-slate-100 dark:border-slate-800 pb-5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-blue-700 dark:text-blue-400">Dokumen Hukum</span>
                <span aria-hidden="true">·</span>
                <span>Berlaku untuk Publisher, Advertiser &amp; API</span>
              </div>
              <h1 className="text-xl sm:text-3xl font-extrabold text-balance">
                Syarat &amp; Ketentuan Layanan ({platformSettings.siteName})
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Dengan mendaftar atau menggunakan layanan Publisher, Advertiser, maupun API {platformSettings.siteName},
                Anda menyatakan telah membaca dan menyetujui seluruh ketentuan kepatuhan operasional berikut.
              </p>
            </header>

            <div className="space-y-5">
              {[
                {
                  title: '1. Kelayakan & Keamanan Akun',
                  body: 'Pengguna wajib mendaftarkan identitas yang sah, menjaga kerahasiaan kata sandi maupun API key/secret, dan disarankan mengaktifkan autentikasi dua faktor (2FA) untuk perlindungan akun.',
                },
                {
                  title: '2. Kepatuhan Publisher & Trafik Valid',
                  body: 'Dilarang keras memanipulasi klik atau tayangan memakai bot, headless browser, traffic exchange, auto-refresh tersembunyi, atau self-click. Website Publisher harus lolos verifikasi kepemilikan dan bebas dari konten ilegal, phishing, atau malware.',
                },
                {
                  title: '3. Kebijakan Materi Iklan Advertiser',
                  body: 'Seluruh materi banner, teks, native, direct link, dan video iklan harus akurat, tidak menyesatkan, aman bagi pengunjung, serta melewati proses peninjauan kepatuhan sebelum aktif di jaringan.',
                },
                {
                  title: '4. Pencairan Dana, KYC & Kepatuhan Pajak',
                  body: 'Penarikan saldo Publisher tunduk pada verifikasi identitas (KYC), kelengkapan informasi metode pembayaran/pajak, serta pencapaian ambang batas minimum payout yang berlaku.',
                },
                {
                  title: '5. Penangguhan & Mekanisme Banding',
                  body: 'Pelanggaran terhadap kebijakan trafik tidak valid atau konten terlarang dapat mengakibatkan pemotongan saldo tidak valid, pembatasan sementara, atau penonaktifan akun dengan hak pengajuan banding resmi.',
                },
              ].map((sec) => (
                <section key={sec.title} className="space-y-1.5">
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">{sec.title}</h2>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{sec.body}</p>
                </section>
              ))}
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Ada pertanyaan mengenai kepatuhan atau pelaporan pelanggaran?
              </p>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate('privacy')}
                  className="px-3.5 min-h-[40px] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Baca Kebijakan Privasi
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('contact')}
                  className="px-3.5 min-h-[40px] bg-blue-700 hover:bg-blue-800 text-white rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Hubungi Tim Support
                </button>
              </div>
            </div>
          </article>
        )}

        {page === 'privacy' && (
          <article className="max-w-4xl mx-auto space-y-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-8">
            <header className="space-y-2 border-b border-slate-100 dark:border-slate-800 pb-5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-blue-700 dark:text-blue-400">Perlindungan Data</span>
                <span aria-hidden="true">·</span>
                <span>Prinsip Minimasi Data &amp; Enkripsi</span>
              </div>
              <h1 className="text-xl sm:text-3xl font-extrabold text-balance">
                Kebijakan Privasi ({platformSettings.siteName})
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Kami menjaga kerahasiaan data pribadi Publisher, Advertiser, serta privasi pengunjung tautan dan website mitra dengan standar keamanan berlapis.
              </p>
            </header>

            <div className="space-y-5">
              {[
                {
                  title: '1. Informasi yang Kami Kumpulkan',
                  body: 'Kami hanya mengumpulkan informasi akun yang diperlukan untuk operasional (nama, email, peran akun, preferensi mata uang/bahasa), data penagihan/pencairan, serta log teknis agregat untuk performa iklan.',
                },
                {
                  title: '2. Hashing Alamat IP & Perlindungan Anti-Fraud',
                  body: 'Alamat IP pengunjung di-hash satu arah (SHA-256) sebelum disimpan guna mendeteksi klik duplikat, pola bot, dan frequency capping tanpa mengekspos identitas mentah pengunjung.',
                },
                {
                  title: '3. Data KYC & Transaksi Keuangan',
                  body: 'Dokumen atau informasi verifikasi identitas (KYC) dan rincian rekening/e-wallet hanya diproses untuk validasi pencairan dana, kepatuhan pajak, serta pencegahan penyalahgunaan akun.',
                },
                {
                  title: '4. Keamanan Sesi, Perangkat & 2FA',
                  body: 'Sesi login dilindungi token terenkripsi, pemantauan perangkat aktif, dan opsi autentikasi dua faktor (TOTP) agar pengguna dapat mencabut akses sesi jarak jauh kapan saja.',
                },
                {
                  title: '5. Hak Akses, Pembaruan & Penghapusan Data',
                  body: 'Pengguna berhak meninjau, memperbarui profil, mengekspor riwayat transaksi, atau mengajukan penghapusan akun langsung melalui Pengaturan Akun maupun tim dukungan resmi kami.',
                },
              ].map((sec) => (
                <section key={sec.title} className="space-y-1.5">
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">{sec.title}</h2>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{sec.body}</p>
                </section>
              ))}
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pelajari juga ketentuan penggunaan layanan dan pusat panduan keamanan akun.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate('terms')}
                  className="px-3.5 min-h-[40px] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Syarat &amp; Ketentuan
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('help')}
                  className="px-3.5 min-h-[40px] bg-blue-700 hover:bg-blue-800 text-white rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Pusat Bantuan
                </button>
              </div>
            </div>
          </article>
        )}
      </main>

      <PublicFooter
        siteName={platformSettings.siteName}
        contactEmail={platformSettings.contactEmail}
        activeView={page === 'advertiser' ? 'advertiser_public' : page}
        onNavigate={onNavigate}
      />
      <MobileBottomNav
        activeKey="home"
        onSelect={(key) => {
          if (key === 'home') onNavigate('landing');
          else if (key === 'links') onNavigate(firebaseUser ? 'dashboard' : 'login', firebaseUser ? 'links' : undefined);
          else if (key === 'create') onNavigate(firebaseUser ? 'dashboard' : 'landing', firebaseUser ? 'create' : undefined);
          else if (key === 'earnings') onNavigate(firebaseUser ? 'dashboard' : 'pricing', firebaseUser ? 'earnings' : undefined);
          else if (key === 'account') openDashboard();
        }}
      />
    </div>
  );
}
