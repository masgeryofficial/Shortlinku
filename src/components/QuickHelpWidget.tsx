import React, { useMemo, useState, useEffect } from 'react';
import {
  HelpCircle,
  X,
  Search,
  BookOpen,
  Clock,
  ChevronRight,
  ExternalLink,
  ArrowLeft,
} from 'lucide-react';
import { HelpArticle } from '../types';
import { SEEDED_HELP_ARTICLES } from '../lib/helpCenterSeeds';
import { fetchHelpArticles } from '../lib/dbService';

interface QuickHelpWidgetProps {
  role: 'publisher' | 'advertiser' | 'admin';
  activeTab: string;
  onOpenFullHelp?: () => void;
}

const TAB_KEYWORDS: Record<string, string[]> = {
  // Publisher tabs
  overview: ['dashboard', 'cpm', 'monetisasi', 'statistik'],
  create_link: ['memperpendek', 'slug', 'qr code', 'direct redirect', 'shortlink'],
  my_links: ['tautan', 'direct redirect', 'qr code', 'seo', 'bulk'],
  direct_link: ['direct link', '15 detik', 'monetisasi', 'smartlink'],
  websites: ['verifikasi domain', 'website', 'sdk', 'ad unit'],
  ad_units: ['unit iklan', 'sdk', 'banner', 'native', 'cpm'],
  analytics: ['analitik', 'ctr', 'cpm', 'geografis', 'trafik'],
  earnings: ['pendapatan', 'pencairan', 'cpm', 'revshare'],
  withdraw: ['pencairan', 'penarikan', 'kyc', 'pembayaran'],
  payment_history: ['pembayaran', 'pencairan', 'struk', 'pajak'],
  referrals: ['referral', 'komisi', 'referensi'],
  developer_api: ['api', 'webhook', 'integrasi'],
  support: ['bantuan', 'tiket', 'fraud'],
  kyc: ['kyc', 'verifikasi', 'identitas', 'keamanan'],
  settings: ['keamanan', '2fa', 'profil', 'akun'],

  // Advertiser tabs
  campaigns: ['kampanye', 'iklan', 'banner', 'native', 'bid'],
  create: ['buat kampanye', 'targeting', 'creative', 'anggaran'],
  create_campaign: ['buat kampanye', 'targeting', 'creative', 'anggaran'],
  billing: ['top up', 'saldo', 'deposit', 'pembayaran', 'invoice'],
  topup: ['top up', 'saldo', 'deposit', 'pembayaran'],
  reports: ['analitik', 'ctr', 'konversi', 'pixel'],
  webhooks: ['webhook', 'pixel', 'konversi', 'api'],
  conversion_tracking: ['pixel', 'konversi', 'pelacakan'],
  pixel: ['pixel', 'konversi', 'pelacakan'],

  // Admin tabs
  fraud_detection: ['fraud', 'bot', 'keamanan', 'invalid traffic'],
  users: ['pengguna', 'kyc', 'moderasi'],
  ad_traffic_health: ['sdk', 'traffic', 'iklan', 'health'],
  ad_health: ['sdk', 'traffic', 'iklan', 'health'],
  help_center: ['pusat panduan', 'artikel', 'tutorial'],
};

export function QuickHelpWidget({ role, activeTab, onOpenFullHelp }: QuickHelpWidgetProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [articles, setArticles] = useState<HelpArticle[]>(() => SEEDED_HELP_ARTICLES.filter((a) => a.status === 'published'));
  const [selectedArticle, setSelectedArticle] = useState<HelpArticle | null>(null);

  useEffect(() => {
    let mounted = true;
    fetchHelpArticles()
      .then((list) => {
        if (mounted && Array.isArray(list) && list.length > 0) {
          setArticles(list.filter((a) => a.status === 'published'));
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  const suggestions = useMemo(() => {
    const q = search.trim().toLowerCase();
    const tabTerms = TAB_KEYWORDS[activeTab] || [activeTab.replace(/_/g, ' ')];

    const scored = articles.map((art) => {
      const aud = art.targetAudience || 'Semua';
      const hay = `${art.title} ${art.excerpt} ${art.category} ${aud} ${art.content}`.toLowerCase();
      let score = 0;
      if (role === 'publisher' && (art.category === 'Panduan Publisher' || aud === 'Publisher')) score += 4;
      if (role === 'advertiser' && (art.category === 'Panduan Advertiser' || aud === 'Advertiser')) score += 4;
      if (role === 'admin' && art.category === 'Panduan Keamanan & Pembayaran') score += 3;

      for (const term of tabTerms) {
        if (hay.includes(term.toLowerCase())) score += 5;
      }
      if (q) {
        if (art.title.toLowerCase().includes(q)) score += 12;
        if (hay.includes(q)) score += 6;
        else score -= 100;
      }
      return { art, score };
    });

    return scored
      .filter((item) => (!q ? true : item.score > 0))
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map((item) => item.art);
  }, [articles, activeTab, role, search]);

  const hasBottomNav = role === 'publisher' || role === 'advertiser';

  return (
    <div
      className={`fixed right-3 sm:right-5 ${
        open ? 'z-50' : 'z-40'
      } ${
        hasBottomNav
          ? role === 'advertiser'
            ? 'bottom-[calc(5.25rem+env(safe-area-inset-bottom))] lg:bottom-5'
            : 'bottom-[calc(5.25rem+env(safe-area-inset-bottom))] md:bottom-5'
          : 'bottom-4 sm:bottom-5'
      }`}
    >
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1.5 sm:gap-2 px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-full bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white text-xs font-semibold shadow-lg border border-slate-700/60 dark:border-blue-500 cursor-pointer transition-all"
          title="Bantuan Cepat Kontekstual"
        >
          <HelpCircle className="w-4 h-4 text-blue-300 dark:text-white" />
          <span>Bantuan Cepat</span>
        </button>
      ) : (
        <div className="w-[min(calc(100vw-1.5rem),308px)] sm:w-[328px] max-h-[min(340px,calc(100dvh-11rem))] md:max-h-[min(410px,calc(100dvh-6.5rem))] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden">
          <div className="flex items-center justify-between px-3.5 py-2.5 bg-slate-900 dark:bg-slate-950 text-white shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              {selectedArticle ? (
                <button
                  type="button"
                  onClick={() => setSelectedArticle(null)}
                  className="p-1 rounded-md hover:bg-slate-800 cursor-pointer"
                  title="Kembali ke daftar panduan"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              ) : (
                <BookOpen className="w-4 h-4 text-blue-400 shrink-0" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">
                  {selectedArticle ? selectedArticle.category : 'Bantuan Cepat'}
                </p>
                <p className="text-[10px] text-slate-300 truncate">
                  {selectedArticle
                    ? `${selectedArticle.readMinutes || 4} mnt baca`
                    : `Panduan tab: ${activeTab.replace(/_/g, ' ')}`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-white cursor-pointer shrink-0"
              aria-label="Tutup Bantuan Cepat"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {selectedArticle ? (
            <div className="p-3.5 flex-1 overflow-y-auto space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
              <h4 className="font-bold text-sm text-slate-900 dark:text-white leading-snug">{selectedArticle.title}</h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{selectedArticle.excerpt}</p>
              <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 space-y-2 text-xs leading-relaxed whitespace-pre-line">
                {selectedArticle.content.slice(0, 1400)}
                {selectedArticle.content.length > 1400 ? '...' : ''}
              </div>
              {onOpenFullHelp && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenFullHelp();
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <span>Baca Lengkap di Pusat Panduan</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="p-2.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Cari panduan, pembayaran, CPM..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {suggestions.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                    Tidak ada artikel panduan yang cocok dengan pencarian Anda.
                  </div>
                ) : (
                  suggestions.map((art) => (
                    <button
                      key={art.id}
                      type="button"
                      onClick={() => setSelectedArticle(art)}
                      className="w-full text-left px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer flex items-start gap-2"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-blue-600 dark:text-blue-400 mb-0.5">
                          <span className="truncate">{art.category}</span>
                          <span className="inline-flex items-center gap-0.5 text-slate-400 shrink-0">
                            <Clock className="w-2.5 h-2.5" /> {art.readMinutes || 4}m
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-slate-900 dark:text-white line-clamp-1">{art.title}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">{art.excerpt}</p>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-1" />
                    </button>
                  ))
                )}
              </div>

              {onOpenFullHelp && (
                <div className="p-2.5 bg-slate-50 dark:bg-slate-950/70 border-t border-slate-200 dark:border-slate-800 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenFullHelp();
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <span>Buka Halaman Pusat Panduan</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
