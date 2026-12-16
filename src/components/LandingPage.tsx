import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  ChevronDown,
  Copy,
  DollarSign,
  ExternalLink,
  Globe,
  Link2,
  Menu,
  Moon,
  MousePointerClick,
  QrCode,
  Send,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { BrandMark } from './BrandMark';
import { LanguageMenu } from './LanguageMenu';
import { CurrencyMenu } from './CurrencyMenu';
import { MobileBottomNav } from './MobileBottomNav';
import { PublicFooter } from './PublicFooter';
import { PublicTestimonialsCarousel, TestimonialCarouselSettings } from './PublicTestimonialsCarousel';
import { createShortLinkDoc, getCountryCpmRates } from '../lib/dbService';
import { DEFAULT_CPM_RATES, PAYMENT_METHODS, formatIdr, isSafeHttpUrl } from '../lib/defaults';
import { CountryCpmRate, PublicTestimonial } from '../types';
import heroWomanImg from '../assets/images/hero_analytics_woman_1794903506400.jpg';

interface LandingPageProps {
  onNavigate: (view: any, subPath?: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const FAQ_ITEMS = [
  {
    q: 'Bagaimana cara kerja monetisasi tautan di SHORTLINKU?',
    a: 'Saat Anda memperpendek URL atau membuat Direct Link dalam mode Monetized, pengunjung melewati halaman verifikasi aman sebelum menuju tautan tujuan. Setiap kunjungan manusia yang valid dihitung berdasarkan tarif CPM negara pengunjung dan dibagikan sesuai persentase pendapatan publisher.',
  },
  {
    q: 'Apa perbedaan Direct Redirect dan Monetized Redirect?',
    a: 'Direct Redirect mengarahkan pengunjung langsung (HTTP 302) ke URL tujuan sambil mencatat analitik negara, perangkat, dan referrer. Monetized Redirect menampilkan halaman bacaan singkat sebelum meneruskan pengunjung agar publisher memperoleh pendapatan CPM.',
  },
  {
    q: 'Berapa batas minimum penarikan dana dan jadwal pembayarannya?',
    a: 'Batas minimum penarikan awal adalah Rp50.000 (atau setara USD) melalui transfer bank BCA, BRI, BNI, Mandiri, SeaBank, e-wallet DANA, OVO, GoPay, serta PayPal. Pembayaran diproses terjadwal setiap tanggal 1 dan 15.',
  },
  {
    q: 'Apakah saya bisa memasang Ad Units & Google AdSense di website saya?',
    a: 'Ya. Setelah Anda menambahkan dan memverifikasi kepemilikan domain website eksternal Anda, Anda dapat membuat unit iklan AdNetwork SDK lintas-domain maupun menautkan unit Google AdSense beserta file ads.txt resmi.',
  },
  {
    q: 'Bagaimana SHORTLINKU melindungi dari bot traffic dan klik palsu?',
    a: 'Setiap klik diperiksa melalui filter User-Agent bot/crawler, pembatasan IP hash SHA-256 cooldown untuk mencegah klik berulang, serta pemeriksaan reputasi domain tujuan terhadap phishing dan malware.',
  },
];

function sanitizeCustomThemeHtml(raw?: string): string {
  if (!raw || !raw.trim()) return '';
  return raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<(iframe|object|embed|form)[\s\S]*?>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(iframe|object|embed)\b[^>]*\/?>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(['"])\s*(javascript:|data:text\/html)[^'"]*\2/gi, '$1="#"');
}

export function LandingPage({ onNavigate, onNotify }: LandingPageProps) {
  const { firebaseUser, profile, isAdmin, platformSettings } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { formatMoney } = useCurrency();
  const customFrontHtml = sanitizeCustomThemeHtml(platformSettings.themeFrontHtml);
  const customFooterHtml = sanitizeCustomThemeHtml(platformSettings.themeFooterHtml);

  const [cpmRates, setCpmRates] = useState<CountryCpmRate[]>(DEFAULT_CPM_RATES);
  const [publicStats, setPublicStats] = useState<{
    totalClicks: number;
    totalUsers: number;
    totalCountries: number;
    totalEarningsUsd: number;
  } | null>(null);
  const [serverTestimonials, setServerTestimonials] = useState<PublicTestimonial[] | null>(null);
  const [heroBannerBroken, setHeroBannerBroken] = useState(false);

  const [activeNav, setActiveNav] = useState<'home' | 'features' | 'publisher' | 'advertiser' | 'pricing' | 'articles' | 'api' | 'faq' | 'payment-proofs' | 'help'>('home');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [longUrl, setLongUrl] = useState('');
  const [customAlias, setCustomAlias] = useState('');
  const [redirectMode, setRedirectMode] = useState<'direct' | 'monetized'>('monetized');
  const [shortening, setShortening] = useState(false);
  const [shortResult, setShortResult] = useState<{ slug: string; shortUrl: string; originalUrl: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [legalModal, setLegalModal] = useState<'tos' | 'privacy' | 'cookies' | null>(null);

  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSent, setContactSent] = useState(false);

  const urlInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setHeroBannerBroken(false);
  }, [platformSettings.heroBannerDesktopUrl, platformSettings.heroBannerMobileUrl]);

  useEffect(() => {
    let active = true;
    getCountryCpmRates().then((rates) => {
      if (active) setCpmRates(rates);
    }).catch(() => {});
    fetch('/api/public/stats', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active) return;
        if (data?.stats) {
          const nextStats = {
            totalClicks: Number(data.stats.totalClicks || 0),
            totalUsers: Number(data.stats.totalUsers || 0),
            totalCountries: Number(data.stats.totalCountries || 0),
            totalEarningsUsd: Number(data.stats.totalEarningsUsd || 0),
          };
          setPublicStats(nextStats);
        }
        if (Array.isArray(data?.settings?.testimonials)) {
          setServerTestimonials(data.settings.testimonials);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleShortenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const safety = isSafeHttpUrl(longUrl, platformSettings.blockedDomains);
    if (!safety.valid || !safety.normalized) {
      onNotify('error', safety.reason || 'URL tidak valid.');
      return;
    }

    setShortening(true);
    try {
      if (firebaseUser && firebaseUser.emailVerified) {
        const created = await createShortLinkDoc(firebaseUser.uid, {
          originalUrl: safety.normalized,
          slug: customAlias || undefined,
          redirectMode,
        });
        const fullShort = `${window.location.origin}/${created.slug}`;
        setShortResult({ slug: created.slug, shortUrl: fullShort, originalUrl: created.originalUrl });
        onNotify('success', 'Short URL tersimpan ke akun Anda dan siap digunakan.');
      } else {
        const resp = await fetch('/api/public/shorten', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: safety.normalized,
            customAlias: customAlias || undefined,
            mode: redirectMode,
          }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || 'Gagal memperpendek URL.');
        const fullShort = `${window.location.origin}/${data.slug}`;
        setShortResult({ slug: data.slug, shortUrl: fullShort, originalUrl: data.originalUrl });
        onNotify('success', 'Short URL berhasil dibuat! Masuk untuk menyimpan riwayat permanen.');
      }
      setLongUrl('');
      setCustomAlias('');
    } catch (err: any) {
      onNotify('error', err.message || 'Gagal memperpendek URL.');
    } finally {
      setShortening(false);
    }
  };

  const handleCopyShort = async () => {
    if (!shortResult) return;
    await navigator.clipboard.writeText(shortResult.shortUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await fetch('/api/public/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: contactName.trim(),
          email: contactEmail.trim(),
          subject: 'Pesan Halaman Beranda',
          message: contactMessage.trim(),
        }),
      });
    } catch {
      // non-fatal
    }
    setContactSent(true);
    setContactName('');
    setContactEmail('');
    setContactMessage('');
    onNotify('success', 'Pesan Anda telah dicatat. Tim support akan merespons melalui email.');
  };

  const scrollToSection = (id: string, navKey: typeof activeNav) => {
    setActiveNav(navKey);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const openAccountWorkspace = () => {
    if (isAdmin) onNavigate('admin');
    else if (profile?.role === 'advertiser' || (profile?.role === 'both' && profile?.activeWorkspace === 'advertiser')) {
      onNavigate('advertiser');
    } else {
      onNavigate('dashboard');
    }
  };

  const desktopNavItems: Array<{
    key: typeof activeNav;
    label: string;
    action: () => void;
  }> = [
    {
      key: 'home',
      label: 'Home',
      action: () => {
        setActiveNav('home');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    { key: 'features', label: 'Features', action: () => scrollToSection('features', 'features') },
    { key: 'publisher', label: 'Publisher', action: () => onNavigate('publisher') },
    { key: 'advertiser', label: 'Advertiser', action: () => onNavigate('advertiser_public') },
    { key: 'pricing', label: 'Pricing', action: () => scrollToSection('pricing', 'pricing') },
    { key: 'articles', label: 'Artikel', action: () => onNavigate('articles') },
  ];

  const mobileNavItems: Array<{
    key: typeof activeNav;
    label: string;
    action: () => void;
  }> = [
    {
      key: 'home',
      label: 'Home',
      action: () => {
        setActiveNav('home');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    { key: 'features', label: 'Features', action: () => scrollToSection('features', 'features') },
    { key: 'publisher', label: 'Publisher', action: () => onNavigate('publisher') },
    { key: 'advertiser', label: 'Advertiser', action: () => onNavigate('advertiser_public') },
    { key: 'pricing', label: 'Pricing', action: () => scrollToSection('pricing', 'pricing') },
    { key: 'articles', label: 'Artikel', action: () => onNavigate('articles') },
    { key: 'help', label: 'Pusat Bantuan', action: () => onNavigate('help') },
    { key: 'api', label: 'Docs & API', action: () => onNavigate('docs') },
    { key: 'faq', label: 'FAQ', action: () => scrollToSection('faq', 'faq') },
  ];

  return (
    <div className="sl-app-shell min-h-screen bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-0">
      {/* Sticky Modern SaaS Header */}
      <header className="sl-navbar sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-[#E2E8F0] dark:border-slate-800 shadow-[0_2px_16px_rgba(15,23,42,0.03)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <BrandMark
            onClick={() => {
              setActiveNav('home');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />

          {/* Desktop Navigation: 5 tabs */}
          <nav className="hidden lg:flex items-center gap-6" aria-label="Navigasi Utama">
            {desktopNavItems.map((item) => {
              const isActive = activeNav === item.key;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={item.action}
                  className={`relative py-5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'text-[#2563EB] dark:text-blue-400'
                      : 'text-[#64748B] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  <span>{item.label}</span>
                  {isActive && (
                    <span className="absolute bottom-0 left-0 right-0 h-[3px] rounded-t-full bg-gradient-to-r from-[#2563EB] to-[#3B82F6]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Desktop Right Utilities */}
          <div className="hidden lg:flex items-center gap-2.5 shrink-0">
            <CurrencyMenu variant="header" />
            <LanguageMenu variant="header" />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle Dark Mode"
              title={theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
              className="p-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
            {firebaseUser ? (
              <button
                type="button"
                onClick={openAccountWorkspace}
                className="px-4 py-2 bg-gradient-to-r from-[#2563EB] to-[#3B82F6] hover:from-blue-700 hover:to-blue-600 text-white text-xs font-bold rounded-xl shadow-[0_6px_18px_rgba(37,99,235,0.28)] cursor-pointer whitespace-nowrap shrink-0"
              >
                {isAdmin ? 'Admin Panel' : 'Dashboard'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="px-4 py-2 bg-gradient-to-r from-[#2563EB] via-[#3B82F6] to-[#7C3AED] hover:opacity-95 text-white text-xs font-bold rounded-xl shadow-[0_6px_18px_rgba(37,99,235,0.3)] cursor-pointer whitespace-nowrap shrink-0"
              >
                Masuk / Daftar
              </button>
            )}
          </div>

          {/* Mobile Header Controls: Dark mode + Hamburger */}
          <div className="flex lg:hidden items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle Dark Mode"
              className="p-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Buka Menu"
              className="p-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Hamburger Slide-Down Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex justify-end">
          <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs" onClick={() => setMobileDrawerOpen(false)} />
          <div className="relative w-80 max-w-[85vw] bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-[#E2E8F0] dark:border-slate-800 z-10 flex flex-col p-5 space-y-5">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-slate-800 pb-4">
              <BrandMark />
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto">
              {mobileNavItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    item.action();
                  }}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer ${
                    activeNav === item.key
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-[#2563EB] dark:text-blue-400'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  onNavigate('payment-proofs');
                }}
                className="w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Bukti Pembayaran
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  onNavigate('help');
                }}
                className="w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Pusat Bantuan
              </button>
            </nav>
            <div className="pt-3 border-t border-[#E2E8F0] dark:border-slate-800 space-y-2.5">
              <div className="flex items-center gap-2">
                <CurrencyMenu variant="header" />
                <LanguageMenu variant="header" compact />
              </div>
              {firebaseUser ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    openAccountWorkspace();
                  }}
                  className="w-full py-2.5 bg-gradient-to-r from-[#2563EB] to-[#3B82F6] text-white text-sm font-bold rounded-xl cursor-pointer"
                >
                  Buka Dashboard
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onNavigate('login');
                    }}
                    className="py-2.5 border border-[#E2E8F0] dark:border-slate-700 rounded-xl text-xs font-bold text-[#0F172A] dark:text-white cursor-pointer"
                  >
                    Login
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onNavigate('register');
                    }}
                    className="py-2.5 bg-gradient-to-r from-[#2563EB] to-[#7C3AED] text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Register
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Hero Section (Soft SaaS Gradient Ambient Background) */}
      <section
        id="shortener"
        className="sl-hero relative overflow-hidden bg-gradient-to-br from-white via-[#F8FAFC] to-blue-50/70 dark:from-slate-950 dark:via-slate-900 dark:to-blue-950/25 border-b border-[#E2E8F0] dark:border-slate-800"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 -right-28 w-[460px] h-[460px] rounded-full bg-gradient-to-br from-blue-400/20 to-violet-500/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-24 w-[380px] h-[380px] rounded-full bg-blue-500/10 blur-3xl"
        />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 lg:py-16 relative">
          {customFrontHtml && (
            <div className="mb-8" dangerouslySetInnerHTML={{ __html: customFrontHtml }} />
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
            {/* Left Hero Column */}
            <div className="lg:col-span-6 space-y-6">
              <div className="space-y-3.5">
                <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
                  <Sparkles className="w-3.5 h-3.5 text-[#7C3AED]" />
                  <span>Shorten, Track &amp; Earn</span>
                </p>

                <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.12] text-[#0F172A] dark:text-white">
                  Perpendek Link, Maksimalkan{' '}
                  <span className="bg-gradient-to-r from-[#2563EB] via-[#3B82F6] to-[#7C3AED] bg-clip-text text-transparent">
                    Penghasilan!
                  </span>
                </h1>

                <p className="text-sm sm:text-base text-[#64748B] dark:text-slate-300 leading-relaxed max-w-xl">
                  Ubah URL panjang menjadi link pendek yang praktis, mudah dibagikan, dan berpotensi menghasilkan uang.
                </p>
              </div>

              {/* Rounded URL Shortener Card */}
              <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-[0_14px_40px_rgba(37,99,235,0.08)] space-y-3.5">
                <form onSubmit={handleShortenSubmit} className="space-y-3">
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <div className="relative flex-1">
                      <Link2 className="w-4 h-4 text-[#3B82F6] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        ref={urlInputRef}
                        type="text"
                        required
                        value={longUrl}
                        onChange={(e) => setLongUrl(e.target.value)}
                        placeholder="Tempelkan URL panjang Anda (https://...)"
                        className="w-full pl-10 pr-4 py-3 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white border border-[#E2E8F0] dark:border-slate-700 rounded-2xl text-sm focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={shortening}
                      className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-gradient-to-r from-[#2563EB] to-[#3B82F6] hover:from-blue-700 hover:to-blue-600 text-white text-sm font-bold rounded-2xl shadow-[0_8px_22px_rgba(37,99,235,0.35)] transition-all cursor-pointer whitespace-nowrap disabled:opacity-60"
                    >
                      <span>{shortening ? 'Memproses...' : 'Shorten Link'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={customAlias}
                      onChange={(e) => setCustomAlias(e.target.value)}
                      placeholder="Custom alias opsional (mis: promo26)"
                      className="px-3.5 py-2 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white border border-[#E2E8F0] dark:border-slate-700 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
                    />
                    <div className="flex items-center gap-1 p-1 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setRedirectMode('monetized')}
                        className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                          redirectMode === 'monetized'
                            ? 'bg-gradient-to-r from-[#2563EB] to-[#3B82F6] text-white shadow-xs'
                            : 'text-[#64748B] dark:text-slate-300 hover:text-[#0F172A]'
                        }`}
                      >
                        Monetized Link
                      </button>
                      <button
                        type="button"
                        onClick={() => setRedirectMode('direct')}
                        className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                          redirectMode === 'direct'
                            ? 'bg-gradient-to-r from-[#2563EB] to-[#3B82F6] text-white shadow-xs'
                            : 'text-[#64748B] dark:text-slate-300 hover:text-[#0F172A]'
                        }`}
                      >
                        Direct Redirect
                      </button>
                    </div>
                  </div>
                </form>

                {shortResult && (
                  <div className="bg-blue-50/70 dark:bg-slate-800/80 border border-blue-200 dark:border-blue-800 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">Short URL Aktif &amp; Siap Bagikan</p>
                        <a
                          href={shortResult.shortUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-mono font-bold text-[#2563EB] dark:text-blue-400 hover:underline break-all"
                        >
                          {shortResult.shortUrl}
                        </a>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={handleCopyShort}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-xs font-semibold text-[#0F172A] dark:text-white cursor-pointer"
                        >
                          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copied ? 'Disalin' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowQr((s) => !s)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-xs font-semibold text-[#0F172A] dark:text-white cursor-pointer"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          <span>QR</span>
                        </button>
                        <a
                          href={shortResult.shortUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F172A] text-white rounded-lg text-xs font-semibold"
                        >
                          <span>Test</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                    {showQr && (
                      <div className="pt-2 border-t border-blue-100 dark:border-slate-700 flex items-center gap-4">
                        <QRCodeSVG value={shortResult.shortUrl} size={84} />
                        <p className="text-xs text-[#64748B] dark:text-slate-300">
                          Pindai QR Code ini langsung dari HP Anda untuk menguji redirect tautan.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* 3 Trust Indicators + Optional Brand Hero CTA */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-semibold text-[#64748B] dark:text-slate-300">
                    <span className="inline-flex items-center gap-1.5">
                      <Check className="w-4 h-4 text-[#2563EB]" />
                      <span>Gratis</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      <span>Aman &amp; Terpercaya</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <BarChart3 className="w-4 h-4 text-[#7C3AED]" />
                      <span>Analytics Lengkap</span>
                    </span>
                  </div>
                  {platformSettings.heroCtaText?.trim() && (() => {
                    const ctaHref = String(platformSettings.heroCtaUrl || '').trim();
                    const isRelative = ctaHref.startsWith('/');
                    const safeHref = isRelative ? ctaHref : isSafeHttpUrl(ctaHref).valid ? ctaHref : '';
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          if (!safeHref || safeHref === '/register') {
                            onNavigate('register');
                          } else if (safeHref === '/login') {
                            onNavigate('login');
                          } else if (isRelative) {
                            window.history.pushState({}, '', safeHref);
                            window.dispatchEvent(new PopStateEvent('popstate'));
                          } else {
                            window.location.assign(safeHref);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2563EB] dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        <span>{platformSettings.heroCtaText.trim()}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    );
                  })()}
                </div>
              </div>
            </div>

            {/* Right Hero Column: 3D Illustration + Floating SaaS Glass Cards */}
            <div className="lg:col-span-6 relative">
              <div className="relative rounded-3xl p-3 bg-gradient-to-br from-blue-600/15 via-blue-500/10 to-violet-600/20 border border-white/80 dark:border-slate-700 shadow-[0_24px_60px_rgba(37,99,235,0.16)] backdrop-blur-sm">
                <div className="rounded-2xl overflow-hidden bg-white dark:bg-slate-900 aspect-[4/3]">
                  {(() => {
                    const desktopBanner = String(platformSettings.heroBannerDesktopUrl || '').trim();
                    const mobileBanner = String(platformSettings.heroBannerMobileUrl || '').trim();
                    const canDesktop = !heroBannerBroken && /^(https?:\/\/|\/)/i.test(desktopBanner);
                    const canMobile = !heroBannerBroken && /^(https?:\/\/|\/)/i.test(mobileBanner);
                    const fallbackDesktop = canDesktop ? desktopBanner : heroWomanImg;
                    const fallbackMobile = canMobile ? mobileBanner : fallbackDesktop;
                    return (
                      <picture>
                        {canMobile && <source media="(max-width: 639px)" srcSet={fallbackMobile} />}
                        <img
                          src={fallbackDesktop}
                          alt="Profesional SHORTLINKU menunjuk ke statistik klik dan pertumbuhan penghasilan"
                          referrerPolicy="no-referrer"
                          onError={() => setHeroBannerBroken(true)}
                          className="w-full h-full object-cover"
                        />
                      </picture>
                    );
                  })()}
                </div>

                {/* Top-Left Floating Shortlink Card */}
                <div className="hidden sm:flex items-center gap-3 absolute -top-4 -left-4 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border border-[#E2E8F0] dark:border-slate-700 rounded-2xl px-4 py-3 shadow-[0_14px_30px_rgba(15,23,42,0.1)]">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#3B82F6] text-white flex items-center justify-center shrink-0">
                    <Link2 className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Active Shortlink</p>
                    <p className="text-xs font-mono font-bold text-[#0F172A] dark:text-white">
                      shortlinku.app/promo-vip
                    </p>
                  </div>
                </div>

                {/* Bottom-Right Floating Click & Growth Glass Card */}
                <div className="hidden sm:flex items-center gap-3 absolute -bottom-4 -right-3 bg-white/92 dark:bg-slate-900/92 backdrop-blur-md border border-[#E2E8F0] dark:border-slate-700 rounded-2xl px-4 py-3 shadow-[0_16px_36px_rgba(124,58,237,0.18)]">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#3B82F6] to-[#7C3AED] text-white flex items-center justify-center shrink-0">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Live CPM &amp; Analytics</p>
                    <p className="text-sm font-extrabold font-mono tabular-nums text-[#0F172A] dark:text-white">
                      {publicStats ? publicStats.totalClicks.toLocaleString('id-ID') : '—'} Klik · Real-Time
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Statistics Section: 4 Horizontal White Cards */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 -mt-6 relative z-10">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          {[
            {
              label: 'Total Klik',
              val: publicStats ? publicStats.totalClicks.toLocaleString('id-ID') : '—',
              desc: 'Kunjungan valid tercatat',
              icon: MousePointerClick,
            },
            {
              label: 'Total Pengguna',
              val: publicStats ? publicStats.totalUsers.toLocaleString('id-ID') : '—',
              desc: 'Publisher & Advertiser aktif',
              icon: Users,
            },
            {
              label: 'Total Negara',
              val: publicStats ? publicStats.totalCountries.toLocaleString('id-ID') : '—',
              desc: 'Negara dari data & traffic valid',
              icon: Globe,
            },
            {
              label: 'Total Penghasilan',
              val: publicStats ? formatMoney(publicStats.totalEarningsUsd) : '—',
              desc: 'Akumulasi komisi Publisher',
              icon: DollarSign,
            },
          ].map((stat) => (
            <div
              key={stat.label}
              className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-5 shadow-[0_10px_30px_rgba(15,23,42,0.05)] flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#4F46E5] text-white shadow-sm flex items-center justify-center shrink-0">
                  <stat.icon className="w-5 h-5 text-white opacity-100" strokeWidth={2.25} />
                </div>
                <span className="text-xs font-semibold text-[#64748B] dark:text-slate-400">{stat.label}</span>
              </div>
              <div>
                <p className="text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white font-mono tabular-nums">
                  {stat.val}
                </p>
                <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">{stat.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Features Section: "Mengapa Memilih SHORTLINKU?" */}
      <section id="features" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          <div className="lg:col-span-4 space-y-4">
            <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
              Keunggulan Platform
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white tracking-tight">
              Mengapa Memilih SHORTLINKU?
            </h2>
            <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
              Dibangun untuk kecepatan redirect optimal, pencatatan statistik akurat anti-bot, serta dukungan Ad Exchange lintas website yang langsung terhubung dengan pencairan dana terjadwal.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <button
                type="button"
                onClick={() => onNavigate(firebaseUser ? 'dashboard' : 'register')}
                className="px-5 py-2.5 bg-gradient-to-r from-[#2563EB] to-[#3B82F6] text-white text-xs font-bold rounded-xl shadow-sm cursor-pointer"
              >
                Mulai Gratis Sekarang
              </button>
              <button
                type="button"
                onClick={() => onNavigate('help')}
                className="px-4 py-2.5 border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                Pusat Bantuan
              </button>
            </div>
          </div>

          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-5">
            {[
              {
                title: 'URL Shortener',
                desc: 'Buat link pendek kustom, atur password, masa berlaku, QR Code instan, dan aturan Smart Redirect berbasis negara maupun perangkat.',
                icon: Link2,
              },
              {
                title: 'Analytics Lengkap',
                desc: 'Pantau jumlah klik valid vs bot, sebaran negara, sistem operasi, browser, dan sumber referrer real-time dengan fitur ekspor CSV/JSON.',
                icon: BarChart3,
              },
              {
                title: 'Monetisasi Link',
                desc: 'Hasilkan pendapatan CPM dari Monetized Link, Direct Link, serta unit iklan JavaScript SDK di website pribadi Anda secara transparan.',
                icon: Zap,
              },
            ].map((feat) => (
              <div
                key={feat.title}
                className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-6 shadow-[0_12px_32px_rgba(15,23,42,0.05)] hover:border-[#3B82F6] transition-all space-y-4"
              >
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#4F46E5] text-white shadow-md flex items-center justify-center shrink-0">
                  <feat.icon className="w-6 h-6 text-white opacity-100" strokeWidth={2.25} />
                </div>
                <h3 className="text-lg font-bold text-[#0F172A] dark:text-white">{feat.title}</h3>
                <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
                  {feat.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing & CPM Table */}
      <section id="pricing" className="bg-white dark:bg-slate-900/60 border-y border-[#E2E8F0] dark:border-slate-800 py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="max-w-2xl">
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white tracking-tight">
                Tarif CPM Publisher &amp; Metode Pembayaran
              </h2>
              <p className="text-sm text-[#64748B] dark:text-slate-300 mt-1.5">
                Tarif referensi per 1.000 kunjungan valid sesuai negara pengunjung dan dikelola transparan.
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-[#2563EB] dark:text-blue-400">
              1 USD = {formatIdr(platformSettings.usdToIdrRate)}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
              <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
                  Daftar Tarif CPM per Negara (Per 1.000 Klik Valid)
                </h3>
                <span className="text-xs text-[#64748B] dark:text-slate-400">Real-Time Rate</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/60 text-xs font-semibold text-[#64748B] dark:text-slate-300">
                      <th className="py-3 px-4">Negara</th>
                      <th className="py-3 px-4 text-right">CPM (USD)</th>
                      <th className="py-3 px-4 text-right">Estimasi IDR</th>
                      <th className="py-3 px-4 text-right">Desktop Mult.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {cpmRates.map((rate) => (
                      <tr key={rate.countryCode} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-semibold text-[#0F172A] dark:text-white">
                          {rate.countryName}{' '}
                          <span className="text-xs font-mono text-slate-400">({rate.countryCode})</span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-[#2563EB] dark:text-blue-400 tabular-nums">
                          ${Number(rate.cpmRate).toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-[#64748B] dark:text-slate-300 tabular-nums">
                          {formatIdr(rate.cpmRate * platformSettings.usdToIdrRate)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-500 tabular-nums">
                          {Number(rate.desktopMultiplier || 1).toFixed(2)}x
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-4">
              <div>
                <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">Metode Pencairan Dana Didukung</h3>
                <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
                  Minimum {formatIdr(platformSettings.minWithdrawalIdr)} · Jadwal: {platformSettings.payoutScheduleDays}
                </p>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {PAYMENT_METHODS.map((pm) => (
                  <div key={pm.id} className="py-2.5 flex items-center justify-between text-sm">
                    <div>
                      <p className="font-semibold text-[#0F172A] dark:text-white">{pm.name}</p>
                      <p className="text-xs text-[#64748B] dark:text-slate-400">{pm.category}</p>
                    </div>
                    <span className="text-xs font-mono font-semibold text-[#2563EB] dark:text-blue-400 tabular-nums">
                      Min. {formatIdr(pm.minIdr)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Testimonials */}
      <PublicTestimonialsCarousel
        testimonials={
          Array.isArray(platformSettings.testimonials) &&
          platformSettings.testimonials.some(
            (t) => t && (String(t.name || '').trim().length > 0 || String(t.quote || '').trim().length > 0)
          )
            ? platformSettings.testimonials
            : serverTestimonials || []
        }
        carouselSettings={
          {
            autoplayEnabled: Boolean(platformSettings.testimonialAutoplayEnabled),
            autoplayIntervalMs: platformSettings.testimonialAutoplayIntervalMs,
            animationMs: platformSettings.testimonialAnimationMs,
            swipeEnabled: platformSettings.testimonialSwipeEnabled,
            showArrows: Boolean(platformSettings.testimonialShowArrows),
            cardsDesktop: platformSettings.testimonialCardsDesktop,
          } satisfies TestimonialCarouselSettings
        }
        isAdmin={isAdmin}
        onOpenAdminSettings={() => onNavigate('admin', 'settings')}
      />

      {/* FAQ & Contact */}
      <section id="faq" className="max-w-7xl mx-auto px-4 sm:px-6 pb-16 grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-7 space-y-5">
          <div>
            <h2 className="text-2xl font-extrabold text-[#0F172A] dark:text-white tracking-tight">Pertanyaan Umum (FAQ)</h2>
            <p className="text-sm text-[#64748B] dark:text-slate-300 mt-1">
              Informasi lengkap mengenai monetisasi, Ad Units, Direct Link, dan pembayaran.
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 shadow-sm">
            {FAQ_ITEMS.map((item, idx) => (
              <div key={idx} className="p-5">
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full flex items-center justify-between gap-4 text-left cursor-pointer"
                >
                  <span className="text-sm font-bold text-[#0F172A] dark:text-white">{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#2563EB] shrink-0 transition-transform ${
                      openFaq === idx ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {openFaq === idx && (
                  <p className="mt-3 text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">{item.a}</p>
                )}
              </div>
            ))}
          </div>
        </div>

        <div id="contact" className="lg:col-span-5">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-5">
            <div>
              <h2 className="text-xl font-bold text-[#0F172A] dark:text-white">Hubungi Kami</h2>
              <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
                Butuh bantuan integrasi API, verifikasi website, atau kerjasama pengiklan?
              </p>
            </div>
            <form onSubmit={handleContactSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Nama</label>
                <input
                  type="text"
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Nama lengkap Anda"
                  className="w-full px-3.5 py-2.5 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white border border-[#E2E8F0] dark:border-slate-700 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="email@domain.com"
                  className="w-full px-3.5 py-2.5 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white border border-[#E2E8F0] dark:border-slate-700 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Pesan</label>
                <textarea
                  rows={4}
                  required
                  value={contactMessage}
                  onChange={(e) => setContactMessage(e.target.value)}
                  placeholder="Tuliskan pertanyaan atau kebutuhan Anda..."
                  className="w-full px-3.5 py-2.5 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white border border-[#E2E8F0] dark:border-slate-700 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
                />
              </div>
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-r from-[#2563EB] to-[#3B82F6] hover:from-blue-700 hover:to-blue-600 text-white text-sm font-bold rounded-xl transition-all cursor-pointer shadow-sm"
              >
                <Send className="w-4 h-4" />
                <span>Kirim Pesan</span>
              </button>
              {contactSent && (
                <p className="text-xs text-emerald-600 dark:text-emerald-400">
                  Terima kasih, pesan Anda telah diterima ({platformSettings.contactEmail}).
                </p>
              )}
            </form>
          </div>
        </div>
      </section>

      {/* Footer */}
      <PublicFooter
        siteName={platformSettings.siteName}
        contactEmail={platformSettings.contactEmail}
        activeView="landing"
        customFooterHtml={customFooterHtml}
        onNavigate={onNavigate}
      />

      {/* Legal Policy Modal */}
      {legalModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#0F172A] dark:text-white">
                {legalModal === 'tos'
                  ? 'Syarat & Ketentuan Layanan'
                  : legalModal === 'privacy'
                  ? 'Kebijakan Privasi'
                  : 'Kebijakan Cookie'}
              </h3>
              <button type="button" onClick={() => setLegalModal(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
              {legalModal === 'tos' &&
                'Publisher dan Advertiser dilarang menggunakan SHORTLINKU untuk tautan phishing, malware, spam, bot traffic, atau memaksa klik iklan.'}
              {legalModal === 'privacy' &&
                'SHORTLINKU menyimpan data profil dan analitik klik (IP yang di-hash SHA-256, negara, perangkat, browser) secara terenkripsi untuk validasi traffic dan pencairan dana publisher.'}
              {legalModal === 'cookies' &&
                'Cookie fungsional digunakan untuk menjaga sesi autentikasi pengguna, proteksi CSRF, serta filter anti-duplicate click.'}
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="px-4 py-2 bg-[#2563EB] text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <MobileBottomNav
        activeKey="home"
        onSelect={(key) => {
          if (key === 'home') {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } else if (key === 'links') {
            onNavigate(firebaseUser ? 'dashboard' : 'login', firebaseUser ? 'links' : undefined);
          } else if (key === 'create') {
            if (firebaseUser) {
              onNavigate('dashboard', 'create');
            } else {
              document.getElementById('shortener')?.scrollIntoView({ behavior: 'smooth' });
              window.setTimeout(() => urlInputRef.current?.focus(), 350);
            }
          } else if (key === 'earnings') {
            if (firebaseUser) {
              onNavigate('dashboard', 'earnings');
            } else {
              scrollToSection('pricing', 'pricing');
            }
          } else if (key === 'account') {
            if (firebaseUser) openAccountWorkspace();
            else onNavigate('login');
          }
        }}
      />
    </div>
  );
}
