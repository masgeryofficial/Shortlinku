import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Home,
  Menu,
  Moon,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sun,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/CurrencyContext';
import { useTheme } from '../context/ThemeContext';
import { BrandMark } from './BrandMark';
import { CurrencyMenu } from './CurrencyMenu';
import { LanguageMenu } from './LanguageMenu';
import { MobileBottomNav } from './MobileBottomNav';
import { PublicFooter } from './PublicFooter';
import { formatIdr, formatUsdClean } from '../lib/defaults';

export type ProofStatusFilter = 'all' | 'paid' | 'approved' | 'rejected' | 'refunded';

export interface PublicPaymentProofItem {
  id: string;
  referenceCode: string;
  publisherMasked: string;
  accountHolderMasked: string;
  accountMasked: string;
  method: string;
  amountUsd: number;
  amountIdr: number;
  proofStatus: 'paid' | 'approved' | 'rejected' | 'refunded';
  rawStatus: string;
  balanceReturned: boolean;
  adminNote: string;
  receiptUrl: string;
  hasReceipt: boolean;
  kycVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

interface PaymentProofsSummary {
  totalPaidUsd: number;
  totalPaidIdr: number;
  totalApprovedUsd: number;
  totalApprovedIdr: number;
  totalRejectedUsd: number;
  totalRejectedIdr: number;
  totalRefundedUsd: number;
  totalRefundedIdr: number;
  counts: {
    all: number;
    paid: number;
    approved: number;
    rejected: number;
    refunded: number;
  };
  lastUpdatedAt: string | null;
}

interface PaymentProofsPageProps {
  onNavigate: (view: any, subPath?: string) => void;
}

const EMPTY_SUMMARY: PaymentProofsSummary = {
  totalPaidUsd: 0,
  totalPaidIdr: 0,
  totalApprovedUsd: 0,
  totalApprovedIdr: 0,
  totalRejectedUsd: 0,
  totalRejectedIdr: 0,
  totalRefundedUsd: 0,
  totalRefundedIdr: 0,
  counts: { all: 0, paid: 0, approved: 0, rejected: 0, refunded: 0 },
  lastUpdatedAt: null,
};

function formatDateId(iso?: string) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function StatusDisplay({ status }: { status: PublicPaymentProofItem['proofStatus'] }) {
  if (status === 'paid') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Dibayarkan</span>
      </span>
    );
  }
  if (status === 'approved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>Disetujui</span>
      </span>
    );
  }
  if (status === 'refunded') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
        <span>Dikembalikan</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-400">
      <XCircle className="w-3.5 h-3.5 shrink-0" />
      <span>Ditolak</span>
    </span>
  );
}

export function PaymentProofsPage({ onNavigate }: PaymentProofsPageProps) {
  const { firebaseUser, profile, isAdmin, platformSettings } = useAuth();
  const { formatMoney } = useCurrency();
  const { theme, toggleTheme } = useTheme();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<ProofStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [items, setItems] = useState<PublicPaymentProofItem[]>([]);
  const [summary, setSummary] = useState<PaymentProofsSummary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState('');
  const [selectedProof, setSelectedProof] = useState<PublicPaymentProofItem | null>(null);
  const [imgPreviewFailed, setImgPreviewFailed] = useState(false);

  const loadProofs = useCallback(async () => {
    setLoading(true);
    setErrorText('');
    try {
      const params = new URLSearchParams({
        status: statusFilter,
        q: searchQuery.trim(),
        limit: '150',
      });
      const resp = await fetch(`/api/public/payment-proofs?${params.toString()}`);
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json) {
        throw new Error(json?.error || 'Gagal memuat data bukti pembayaran.');
      }
      setItems(Array.isArray(json.items) ? json.items : []);
      setSummary(json.summary || EMPTY_SUMMARY);
    } catch (err: any) {
      setErrorText(err?.message || 'Tidak dapat memuat bukti pembayaran saat ini.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, searchQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadProofs();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadProofs]);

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

  const filterTabs: { id: ProofStatusFilter; label: string; count: number }[] = [
    { id: 'all', label: 'Semua', count: summary.counts.all },
    { id: 'paid', label: 'Dibayarkan', count: summary.counts.paid },
    { id: 'approved', label: 'Disetujui', count: summary.counts.approved },
    { id: 'rejected', label: 'Ditolak', count: summary.counts.rejected },
    { id: 'refunded', label: 'Dikembalikan', count: summary.counts.refunded },
  ];

  return (
    <div className="sl-app-shell min-h-screen bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100 flex flex-col overflow-x-clip pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-0">
      {/* Header */}
      <header className="sl-navbar sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-[#E2E8F0] dark:border-slate-800 shadow-[0_2px_16px_rgba(15,23,42,0.03)]">
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <BrandMark onClick={() => onNavigate('landing')} />

          <nav className="hidden lg:flex items-center gap-6 text-sm font-semibold text-[#64748B] dark:text-slate-300" aria-label="Navigasi Utama">
            <button type="button" onClick={() => onNavigate('landing')} className="hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer">
              Home
            </button>
            <button type="button" onClick={() => onNavigate('features')} className="hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer">
              Features
            </button>
            <button type="button" onClick={() => onNavigate('publisher')} className="hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer">
              Publisher
            </button>
            <button type="button" onClick={() => onNavigate('advertiser_public')} className="hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer">
              Advertiser
            </button>
            <button type="button" onClick={() => onNavigate('pricing')} className="hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer">
              Pricing
            </button>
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

        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-4 space-y-4">
            <div className="flex items-center justify-between gap-2 sm:hidden pb-3 border-b border-slate-100 dark:border-slate-800">
              <CurrencyMenu variant="header" />
              <LanguageMenu variant="header" compact onSelectComplete={() => setMobileMenuOpen(false)} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { route: 'publisher', label: 'Publisher' },
                { route: 'advertiser_public', label: 'Advertiser' },
                { route: 'features', label: 'Features' },
                { route: 'pricing', label: 'Pricing' },
                { route: 'payment-proofs', label: 'Bukti Pembayaran', active: true },
                { route: 'docs', label: 'Docs & API' },
                { route: 'help', label: 'Pusat Bantuan' },
                { route: 'contact', label: 'Contact' },
              ].map((item) => (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigate(item.route);
                  }}
                  className={`text-left px-3.5 min-h-[44px] rounded-xl text-xs font-semibold cursor-pointer ${
                    item.active
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                      : 'text-slate-700 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="sm:hidden flex gap-2">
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
                className="flex-1 min-h-[44px] bg-gradient-to-r from-[#2563EB] to-[#3B82F6] text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                {firebaseUser ? 'Buka Dashboard' : 'Daftar Sekarang'}
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-3.5 sm:px-6 py-6 sm:py-10 space-y-6 sm:space-y-8 overflow-x-hidden">
        {/* Page Heading */}
        <section className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-5 sm:p-7 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-semibold text-[#2563EB] dark:text-blue-400 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>Transparansi Pencairan Publisher {platformSettings.siteName}</span>
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-balance">
              Bukti Pembayaran &amp; Status Penarikan Dana
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Seluruh riwayat di bawah bersumber langsung dari keputusan penarikan dana Publisher yang telah{' '}
              <strong>dibayarkan, disetujui, ditolak, maupun dikembalikan ke saldo</strong> oleh tim Admin.
              Identitas dan nomor rekening disamarkan untuk melindungi privasi pengguna.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadProofs()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Perbarui Data</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate(firebaseUser ? 'dashboard' : 'register', firebaseUser ? 'withdraw-funds' : undefined)}
              className="inline-flex items-center justify-center px-4 min-h-[40px] bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              {firebaseUser ? 'Ajukan Penarikan' : 'Gabung Publisher'}
            </button>
          </div>
        </section>

        {/* Summary KPI Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 tabular-nums">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Telah Dibayarkan</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            </div>
            <p className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
              {formatMoney(summary.totalPaidUsd)}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {summary.counts.paid} transaksi · {formatIdr(summary.totalPaidIdr)}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Disetujui Admin</span>
              <Clock className="w-4 h-4 text-blue-600 shrink-0" />
            </div>
            <p className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
              {formatMoney(summary.totalApprovedUsd)}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {summary.counts.approved} transaksi · {formatIdr(summary.totalApprovedIdr)}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Ditolak</span>
              <XCircle className="w-4 h-4 text-red-600 shrink-0" />
            </div>
            <p className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
              {formatMoney(summary.totalRejectedUsd)}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {summary.counts.rejected} transaksi · {formatIdr(summary.totalRejectedIdr)}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Dikembalikan ke Saldo</span>
              <RotateCcw className="w-4 h-4 text-amber-600 shrink-0" />
            </div>
            <p className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
              {formatMoney(summary.totalRefundedUsd)}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {summary.counts.refunded} transaksi · {formatIdr(summary.totalRefundedIdr)}
            </p>
          </div>
        </section>

        {/* Filter & Search Toolbar */}
        <section className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-1 overflow-x-auto pb-1 md:pb-0">
              {filterTabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setStatusFilter(t.id)}
                  className={`px-3 min-h-[36px] rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors tabular-nums ${
                    statusFilter === t.id
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {t.label} ({t.count})
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari metode, ID referensi, atau catatan..."
                className="w-full pl-9 pr-3 min-h-[40px] border border-[#E2E8F0] dark:border-slate-700 bg-slate-50 dark:bg-slate-800 rounded-xl text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>
          </div>

          {errorText ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-red-700 dark:text-red-400">{errorText}</p>
              <button
                type="button"
                onClick={() => void loadProofs()}
                className="px-4 py-2 bg-[#2563EB] text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                Coba Lagi
              </button>
            </div>
          ) : loading && items.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Memuat catatan bukti pembayaran dari Admin Panel...
            </div>
          ) : items.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <FileText className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                Belum ada catatan transaksi untuk filter ini
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Bukti pembayaran akan muncul otomatis setelah Admin menyetujui, membayarkan, menolak, atau mengembalikan permintaan penarikan Publisher.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                {items.map((item) => (
                  <div key={item.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-bold text-slate-900 dark:text-white truncate">
                          {item.referenceCode} · {item.publisherMasked}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {formatDateId(item.updatedAt || item.createdAt)}
                        </p>
                      </div>
                      <StatusDisplay status={item.proofStatus} />
                    </div>

                    <div className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/60 rounded-xl p-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">{item.method}</p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          {item.accountHolderMasked} · {item.accountMasked}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                          {formatMoney(item.amountUsd)}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {formatIdr(item.amountIdr)}
                        </p>
                      </div>
                    </div>

                    {item.adminNote && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {item.adminNote}
                      </p>
                    )}

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setImgPreviewFailed(false);
                          setSelectedProof(item);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 min-h-[36px] border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>{item.hasReceipt ? 'Lihat Bukti Transfer' : 'Detail Keputusan'}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4 font-semibold">Tanggal Diproses</th>
                      <th className="py-3 px-4 font-semibold">Referensi &amp; Publisher</th>
                      <th className="py-3 px-4 font-semibold">Metode &amp; Rekening</th>
                      <th className="py-3 px-4 text-right font-semibold">Nominal</th>
                      <th className="py-3 px-4 font-semibold">Status Admin</th>
                      <th className="py-3 px-4 font-semibold">Keterangan</th>
                      <th className="py-3 px-4 text-right font-semibold">Bukti</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {items.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatDateId(item.updatedAt || item.createdAt)}
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-mono font-bold text-slate-900 dark:text-white">{item.referenceCode}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {item.publisherMasked}
                            {item.kycVerified ? ' · KYC Terverifikasi' : ''}
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-slate-900 dark:text-white">{item.method}</p>
                          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {item.accountHolderMasked} · {item.accountMasked}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <p className="font-bold text-slate-900 dark:text-white">{formatMoney(item.amountUsd)}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {formatUsdClean(item.amountUsd)} · {formatIdr(item.amountIdr)}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <StatusDisplay status={item.proofStatus} />
                        </td>
                        <td className="py-3.5 px-4 max-w-[240px] text-slate-600 dark:text-slate-300">
                          <p className="line-clamp-2">{item.adminNote || '-'}</p>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setImgPreviewFailed(false);
                              setSelectedProof(item);
                            }}
                            className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline font-semibold cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>{item.hasReceipt ? 'Lihat Struk' : 'Detail'}</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </main>

      {/* Proof Detail Modal */}
      {selectedProof && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 my-auto">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  REF: {selectedProof.referenceCode}
                </p>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                  Rincian Bukti Keputusan Admin
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProof(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Tutup modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs tabular-nums bg-slate-50 dark:bg-slate-800/60 rounded-xl p-4">
              <div>
                <p className="text-slate-500 dark:text-slate-400">Status</p>
                <div className="mt-1">
                  <StatusDisplay status={selectedProof.proofStatus} />
                </div>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Nominal Penarikan</p>
                <p className="font-bold text-slate-900 dark:text-white mt-1">
                  {formatMoney(selectedProof.amountUsd)} ({formatIdr(selectedProof.amountIdr)})
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Publisher</p>
                <p className="font-mono font-semibold text-slate-900 dark:text-white mt-1">
                  {selectedProof.publisherMasked}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Metode &amp; Rekening</p>
                <p className="font-semibold text-slate-900 dark:text-white mt-1">
                  {selectedProof.method} · {selectedProof.accountMasked}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Diajukan</p>
                <p className="text-slate-700 dark:text-slate-300 mt-1">{formatDateId(selectedProof.createdAt)}</p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Diproses Admin</p>
                <p className="text-slate-700 dark:text-slate-300 mt-1">{formatDateId(selectedProof.updatedAt)}</p>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <p className="font-semibold text-slate-700 dark:text-slate-300">Catatan / Keterangan Admin</p>
              <p className="text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl p-3 leading-relaxed">
                {selectedProof.adminNote ||
                  (selectedProof.proofStatus === 'paid'
                    ? 'Pembayaran telah dikirimkan oleh tim Finance Admin.'
                    : selectedProof.proofStatus === 'approved'
                    ? 'Permintaan penarikan telah disetujui dan masuk jadwal transfer.'
                    : selectedProof.proofStatus === 'refunded'
                    ? 'Dana penarikan dikembalikan ke saldo tersedia Publisher.'
                    : 'Permintaan penarikan ditolak oleh tim Admin.')}
              </p>
            </div>

            {selectedProof.receiptUrl && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Lampiran Bukti Transfer</p>
                {!imgPreviewFailed && (
                  <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-950 max-h-64 flex items-center justify-center">
                    <img
                      src={selectedProof.receiptUrl}
                      alt={`Bukti transfer ${selectedProof.referenceCode}`}
                      onError={() => setImgPreviewFailed(true)}
                      className="max-h-64 w-auto object-contain"
                    />
                  </div>
                )}
                <a
                  href={selectedProof.receiptUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka Tautan Bukti Transfer</span>
                </a>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setSelectedProof(null)}
                className="px-4 py-2 bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <PublicFooter
        siteName={platformSettings.siteName}
        contactEmail={platformSettings.contactEmail}
        activeView="payment-proofs"
        onNavigate={onNavigate}
      />

      <MobileBottomNav
        activeKey="earnings"
        onSelect={(key) => {
          if (key === 'home') onNavigate('landing');
          else if (key === 'links') onNavigate(firebaseUser ? 'dashboard' : 'login', firebaseUser ? 'links' : undefined);
          else if (key === 'create') onNavigate(firebaseUser ? 'dashboard' : 'landing', firebaseUser ? 'create' : undefined);
          else if (key === 'earnings') onNavigate(firebaseUser ? 'dashboard' : 'payment-proofs', firebaseUser ? 'earnings' : undefined);
          else if (key === 'account') openDashboard();
        }}
      />
    </div>
  );
}
