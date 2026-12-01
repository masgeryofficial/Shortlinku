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
          className="inline-flex items-center gap-1.5 sm:gap-2 px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-full bg-[#172554] hover:bg-[#1E3A8A] text-white text-xs font-semibold shadow-xl shadow-slate-950/40 border border-blue-400/35 cursor-pointer transition-all"
          title="Bantuan Cepat Kontekstual"
        >
          <HelpCircle className="w-4 h-4 text-[#BFDBFE]" />
          <span>Bantuan Cepat</span>
        </button>
      ) : (
        <div className="w-[min(calc(100vw-1.5rem),320px)] sm:w-[340px] max-h-[min(360px,calc(100dvh-11rem))] md:max-h-[min(430px,calc(100dvh-6.5rem))] flex flex-col bg-[#172554] text-white border border-blue-400/30 rounded-2xl shadow-2xl shadow-slate-950/60 overflow-hidden">
          <div className="flex items-center justify-between px-3.5 py-2.5 bg-[#0F1B44] border-b border-blue-400/20 text-white shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              {selectedArticle ? (
                <button
                  type="button"
                  onClick={() => setSelectedArticle(null)}
                  className="p-1 rounded-md hover:bg-[#1E3A8A] text-[#BFDBFE] hover:text-white cursor-pointer"
                  title="Kembali ke daftar panduan"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              ) : (
                <BookOpen className="w-4 h-4 text-[#BFDBFE] shrink-0" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">
                  {selectedArticle ? selectedArticle.category : 'Bantuan Cepat'}
                </p>
                <p className="text-[10px] text-[#BFDBFE] truncate">
                  {selectedArticle
                    ? `${selectedArticle.readMinutes || 4} mnt baca`
                    : `Panduan tab: ${activeTab.replace(/_/g, ' ')}`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1 rounded-lg hover:bg-[#1E3A8A] text-[#BFDBFE] hover:text-white cursor-pointer shrink-0"
              aria-label="Tutup Bantuan Cepat"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {selectedArticle ? (
            <div className="p-3.5 flex-1 overflow-y-auto space-y-2.5 text-xs text-[#E0F2FE] bg-[#172554]">
              <h4 className="font-bold text-sm text-white leading-snug">{selectedArticle.title}</h4>
              <p className="text-[11px] text-[#BFDBFE]">{selectedArticle.excerpt}</p>
              <div className="border-t border-blue-400/20 pt-2.5 space-y-2 text-xs text-white/95 leading-relaxed whitespace-pre-line">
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
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#1E3A8A] hover:bg-blue-700 border border-blue-300/30 text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  <span>Baca Lengkap di Pusat Panduan</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="p-2.5 bg-[#172554] border-b border-blue-400/20 shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#BFDBFE] absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Cari panduan, pembayaran, CPM..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-blue-400/35 bg-[#1E3A8A] text-xs text-white placeholder:text-[#BFDBFE]/75 focus:outline-none focus:ring-2 focus:ring-blue-400"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-blue-400/15 bg-[#172554]">
                {suggestions.length === 0 ? (
                  <div className="p-4 text-center text-xs text-[#BFDBFE]">
                    Tidak ada artikel panduan yang cocok dengan pencarian Anda.
                  </div>
                ) : (
                  suggestions.map((art) => (
                    <button
                      key={art.id}
                      type="button"
                      onClick={() => setSelectedArticle(art)}
                      className="w-full text-left px-3 py-2.5 hover:bg-[#1E3A8A]/85 transition-colors cursor-pointer flex items-start gap-2"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[#93C5FD] mb-0.5">
                          <span className="truncate">{art.category}</span>
                          <span className="inline-flex items-center gap-0.5 text-[#BFDBFE]/80 shrink-0 tabular-nums">
                            <Clock className="w-2.5 h-2.5" /> {art.readMinutes || 4}m
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-white line-clamp-1">{art.title}</p>
                        <p className="text-[11px] text-[#BFDBFE] line-clamp-1 mt-0.5">{art.excerpt}</p>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-[#BFDBFE] shrink-0 mt-1" />
                    </button>
                  ))
                )}
              </div>

              {onOpenFullHelp && (
                <div className="p-2.5 bg-[#0F1B44] border-t border-blue-400/20 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenFullHelp();
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#1E3A8A] hover:bg-blue-700 border border-blue-300/30 text-xs font-semibold text-white cursor-pointer transition-colors"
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
