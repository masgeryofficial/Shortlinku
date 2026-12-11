import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Gift,
  Link2,
  MinusCircle,
  RefreshCw,
  Share2,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useCurrency } from '../../context/CurrencyContext';
import { formatUserDateTime, loadLocalDateTimePrefs } from '../../lib/dateFormat';
import {
  fetchPublisherReferrals,
  type PublisherReferralsResponse,
  type ReferredUserStatus,
} from '../../lib/eventsService';
import type { PlatformSettings, UserProfile } from '../../types';

interface PublisherReferralProgramTabProps {
  profile: UserProfile;
  platformSettings: PlatformSettings;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

function isOfficialExternalOriginCandidate(raw?: string): string {
  const clean = String(raw || '').trim().replace(/\/+$/, '');
  if (!clean || !/^https:\/\//i.test(clean)) return '';
  try {
    const parsed = new URL(clean);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('ais-dev-') ||
      host.startsWith('ais-pre-')
    ) {
      return '';
    }
    return parsed.origin.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

async function copyToClipboardWithFallback(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for restricted webviews
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function getStatusDisplay(status: ReferredUserStatus) {
  switch (status) {
    case 'active':
      return {
        label: 'Aktif',
        textClass: 'text-emerald-700 dark:text-emerald-400',
        Icon: CheckCircle2,
      };
    case 'pending':
      return {
        label: 'Menunggu Verifikasi',
        textClass: 'text-amber-700 dark:text-amber-400',
        Icon: Clock,
      };
    case 'suspended':
      return {
        label: 'Ditangguhkan',
        textClass: 'text-rose-700 dark:text-rose-400',
        Icon: AlertTriangle,
      };
    case 'banned':
      return {
        label: 'Diblokir',
        textClass: 'text-rose-700 dark:text-rose-400',
        Icon: Ban,
      };
    case 'inactive':
    default:
      return {
        label: 'Nonaktif',
        textClass: 'text-slate-500 dark:text-slate-400',
        Icon: MinusCircle,
      };
  }
}

function buildPaginationWindow(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 5) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push('ellipsis');
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

export function PublisherReferralProgramTab({
  profile,
  platformSettings,
  onNotify,
}: PublisherReferralProgramTabProps) {
  const { firebaseUser } = useAuth();
  const { formatMoney } = useCurrency();
  const datePrefs = useMemo(() => loadLocalDateTimePrefs(), []);

  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [data, setData] = useState<PublisherReferralsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadReferrals = useCallback(
    async (targetPage: number) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchPublisherReferrals(targetPage, pageSize);
        setData(res);
        if (res.pagination?.page && res.pagination.page !== targetPage) {
          setPage(res.pagination.page);
        }
      } catch (err: any) {
        setError(err?.message || 'Gagal memuat daftar referral Anda.');
      } finally {
        setLoading(false);
      }
    },
    [pageSize]
  );

  useEffect(() => {
    void loadReferrals(page);
  }, [page, firebaseUser?.uid, loadReferrals]);

  const referralCode = String(
    data?.summary?.referralCode || profile.referralCode || profile.uid.slice(0, 8).toUpperCase()
  ).trim();

  const fallbackOrigin =
    isOfficialExternalOriginCandidate(platformSettings.siteUrl) ||
    isOfficialExternalOriginCandidate(platformSettings.canonicalUrl) ||
    (typeof window !== 'undefined' ? window.location.origin.replace(/\/+$/, '') : '');

  const resolvedOrigin = (data?.summary?.officialOrigin || fallbackOrigin).replace(/\/+$/, '');
  const referralLink =
    data?.summary?.referralLink ||
    (referralCode && resolvedOrigin
      ? `${resolvedOrigin}/?ref=${encodeURIComponent(referralCode)}`
      : resolvedOrigin);

  const commissionPct = Number(
    data?.summary?.commissionPct ?? platformSettings.referralCommissionPct ?? 10
  );
  const totalReferrals = Number(data?.summary?.totalReferrals ?? 0);
  const totalBonusUsd = Number(data?.summary?.totalBonusUsd ?? 0);

  const items = data?.items ?? [];
  const pagination = data?.pagination ?? {
    page,
    pageSize,
    totalCount: 0,
    totalPages: 1,
  };

  const handleCopyLink = async () => {
    const ok = await copyToClipboardWithFallback(referralLink);
    if (ok) {
      setCopied(true);
      onNotify('success', 'Link referral berhasil disalin.');
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      onNotify('error', 'Gagal menyalin link referral. Silakan salin secara manual.');
    }
  };

  const shareMessage = encodeURIComponent(
    `Gabung Shortlinku dan dapatkan penghasilan dari setiap shortlink Anda! Daftar melalui link referral saya:`
  );
  const encodedShareUrl = encodeURIComponent(referralLink);
  const whatsappShareUrl = `https://wa.me/?text=${shareMessage}%20${encodedShareUrl}`;
  const facebookShareUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodedShareUrl}`;
  const xShareUrl = `https://twitter.com/intent/tweet?url=${encodedShareUrl}&text=${shareMessage}`;

  const rangeStart = pagination.totalCount === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const rangeEnd = Math.min(pagination.totalCount, pagination.page * pagination.pageSize);
  const paginationWindow = buildPaginationWindow(pagination.page, pagination.totalPages);

  return (
    <div className="space-y-6 max-w-5xl">
      {/* 1. Banner / Card Informasi Program Referral */}
      <section
        aria-labelledby="referral-program-heading"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="p-5 sm:p-6 bg-gradient-to-br from-blue-50/90 via-white to-slate-50/70 dark:from-slate-900 dark:via-slate-900 dark:to-blue-950/30">
          <div className="flex flex-col sm:flex-row sm:items-start gap-4">
            <div
              aria-hidden="true"
              className="w-12 h-12 rounded-xl bg-[#1967D2] text-white flex items-center justify-center shrink-0 shadow-sm"
            >
              <Gift className="w-6 h-6" />
            </div>
            <div className="space-y-2 min-w-0 flex-1">
              <h2
                id="referral-program-heading"
                className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight text-balance"
              >
                Program Referral
              </h2>
              <p className="text-sm sm:text-[15px] leading-relaxed text-slate-600 dark:text-slate-300 max-w-3xl">
                Program referral Shortlinku adalah cara yang bagus untuk memperkenalkan layanan hebat ini sekaligus menghasilkan lebih banyak uang dari shortlink Anda! Ajak teman dan dapatkan bonus 10% dari pendapatan mereka seumur hidup!
              </p>
            </div>
          </div>

          <div className="mt-6 pt-5 border-t border-slate-200/80 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-0 sm:divide-x sm:divide-slate-200 dark:sm:divide-slate-800">
            <div className="sm:pr-6">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total Referral
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {loading && !data ? '—' : totalReferrals}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Pengguna terdaftar via link Anda
              </p>
            </div>

            <div className="sm:px-6 pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800/80">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total Bonus Anda
              </p>
              <p className="mt-1 text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {loading && !data ? '—' : formatMoney(totalBonusUsd)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Akumulasi komisi referral valid
              </p>
            </div>

            <div className="sm:pl-6 pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800/80">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Komisi Seumur Hidup
              </p>
              <p className="mt-1 text-2xl font-bold text-[#1967D2] dark:text-blue-400 tabular-nums">
                {commissionPct}%
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Kode referral: <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{referralCode || '-'}</span>
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Bagian Link Referral Anda */}
      <section
        aria-labelledby="referral-link-heading"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3
              id="referral-link-heading"
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-white"
            >
              Link Referral Anda
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Bagikan tautan resmi Shortlinku berikut kepada calon Publisher atau Advertiser baru.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Link2 className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              readOnly
              value={referralLink}
              aria-label="Link Referral Anda"
              onFocus={(e) => e.currentTarget.select()}
              className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 rounded-lg text-xs sm:text-sm font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1967D2]/30"
            />
          </div>
          <button
            type="button"
            onClick={handleCopyLink}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 bg-[#1967D2] hover:bg-[#1557B0] text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            {copied ? <Check className="w-4 h-4 shrink-0" /> : <Copy className="w-4 h-4 shrink-0" />}
            <span>{copied ? 'Tersalin' : 'Salin'}</span>
          </button>
        </div>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 mr-1">
              <Share2 className="w-3.5 h-3.5" />
              <span>Bagikan cepat:</span>
            </span>
            <a
              href={whatsappShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <span>WhatsApp</span>
            </a>
            <a
              href={facebookShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-[#1877F2] hover:opacity-90 text-white text-xs font-semibold transition-opacity whitespace-nowrap shrink-0"
            >
              <span>Facebook</span>
            </a>
            <a
              href={xShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-black dark:hover:bg-slate-700 border border-slate-900 dark:border-slate-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <span>Bagikan X</span>
            </a>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Anti-Fraud aktif: self-referral dan pendaftaran massal dari IP sama diblokir otomatis.
          </p>
        </div>
      </section>

      {/* 3. Bagian Referral Saya */}
      <section
        aria-labelledby="my-referrals-heading"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3
              id="my-referrals-heading"
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-white"
            >
              Referral Saya
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Daftar pengguna yang telah Anda ajak
            </p>
          </div>

          <div className="flex items-center gap-3 self-start sm:self-auto">
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {pagination.totalCount} pengguna terdaftar
            </span>
            <button
              type="button"
              onClick={() => void loadReferrals(page)}
              disabled={loading}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
          </div>
        </div>

        {/* Loading State */}
        {loading && !data ? (
          <div className="p-5 sm:p-6 space-y-3" aria-busy="true" aria-label="Memuat daftar referral">
            {[1, 2, 3, 4, 5].map((idx) => (
              <div
                key={idx}
                className="h-11 rounded-lg bg-slate-100 dark:bg-slate-800/70 animate-pulse"
              />
            ))}
          </div>
        ) : error ? (
          /* Error State */
          <div className="p-8 text-center space-y-3">
            <div className="w-11 h-11 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 mx-auto flex items-center justify-center">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Tidak dapat memuat daftar referral
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {error}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadReferrals(page)}
              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 bg-[#1967D2] hover:bg-[#1557B0] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Coba Lagi</span>
            </button>
          </div>
        ) : items.length === 0 ? (
          /* Empty State */
          <div className="px-6 py-12 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 mx-auto flex items-center justify-center">
              <Users className="w-6 h-6" />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <p className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                Belum ada pengguna yang bergabung
              </p>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                Pengguna yang mendaftar melalui Link Referral Anda akan muncul otomatis di daftar ini beserta bonus {commissionPct}% seumur hidup dari pendapatan mereka.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 bg-[#1967D2] hover:bg-[#1557B0] text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Link Referral Disalin' : 'Salin Link Referral'}</span>
            </button>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th scope="col" className="py-3 px-5 w-16">
                      No
                    </th>
                    <th scope="col" className="py-3 px-4">
                      Nama Pengguna
                    </th>
                    <th scope="col" className="py-3 px-4">
                      Tanggal Bergabung
                    </th>
                    <th scope="col" className="py-3 px-4">
                      Status
                    </th>
                    <th scope="col" className="py-3 px-5 text-right">
                      Bonus Anda
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                  {items.map((item) => {
                    const statusUi = getStatusDisplay(item.status);
                    const StatusIcon = statusUi.Icon;
                    const joinedText = formatUserDateTime(item.joinedAt, datePrefs, { dateOnly: true });
                    return (
                      <tr
                        key={item.uid}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3.5 px-5 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {item.no}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-900 dark:text-slate-100">
                          <span className="truncate block max-w-[240px]">@{item.username.replace(/^@+/, '')}</span>
                        </td>
                        <td className="py-3.5 px-4 text-xs sm:text-sm text-slate-600 dark:text-slate-300 tabular-nums">
                          {joinedText}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className={`inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium ${statusUi.textClass}`}>
                            <StatusIcon className="w-4 h-4 shrink-0" />
                            <span>{statusUi.label}</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-5 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {formatMoney(item.bonusUsd)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Android Adaptive List (Zero horizontal overflow) */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {items.map((item) => {
                const statusUi = getStatusDisplay(item.status);
                const StatusIcon = statusUi.Icon;
                const joinedText = formatUserDateTime(item.joinedAt, datePrefs, { dateOnly: true });
                return (
                  <div key={item.uid} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          <span className="font-mono">#{item.no}</span>
                          <span aria-hidden="true">·</span>
                          <span>{joinedText}</span>
                        </div>
                        <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white truncate">
                          @{item.username.replace(/^@+/, '')}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Bonus Anda</p>
                        <p className="text-sm font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {formatMoney(item.bonusUsd)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Status akun</span>
                      <span className={`inline-flex items-center gap-1.5 font-medium ${statusUi.textClass}`}>
                        <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                        <span>{statusUi.label}</span>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination & Summary Footer */}
            <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Menampilkan <strong className="text-slate-700 dark:text-slate-200">{rangeStart}–{rangeEnd}</strong> dari{' '}
                <strong className="text-slate-700 dark:text-slate-200">{pagination.totalCount}</strong> pengguna
              </p>

              {pagination.totalPages > 1 && (
                <nav
                  aria-label="Navigasi halaman Referral Saya"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  <button
                    type="button"
                    disabled={pagination.page <= 1 || loading}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center justify-center gap-1 min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Sebelumnya</span>
                  </button>

                  {paginationWindow.map((entry, idx) =>
                    entry === 'ellipsis' ? (
                      <span
                        key={`ellipsis-${idx}`}
                        className="px-2 text-xs text-slate-400 dark:text-slate-500 select-none"
                      >
                        …
                      </span>
                    ) : (
                      <button
                        key={entry}
                        type="button"
                        disabled={loading}
                        aria-current={entry === pagination.page ? 'page' : undefined}
                        onClick={() => setPage(entry)}
                        className={`min-w-[40px] min-h-[40px] px-2.5 py-1.5 rounded-lg text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                          entry === pagination.page
                            ? 'bg-[#1967D2] text-white'
                            : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {entry}
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    disabled={pagination.page >= pagination.totalPages || loading}
                    onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                    className="inline-flex items-center justify-center gap-1 min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                  >
                    <span>Berikutnya</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </nav>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
