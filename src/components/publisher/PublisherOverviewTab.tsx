import React, { useState } from 'react';
import {
  ArrowRight,
  Award,
  CalendarDays,
  Check,
  ChevronRight,
  Copy,
  Globe,
  History,
  LayoutDashboard,
  Link2,
  ListChecks,
  PlusCircle,
  Sparkles,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import { useCurrency } from '../../context/CurrencyContext';
import type { PublisherReferralSummary } from '../../lib/eventsService';
import { getPublisherTabFullPath, type PubTab } from '../../lib/publisherRoutes';
import type { PlatformSettings, PublisherEvent, UserProfile } from '../../types';
import {
  formatEventPeriod,
  getEventStatusLabel,
  getEventStatusTone,
  getEventTypeLabel,
  PublisherEventDetailModal,
} from './PublisherEventsTab';

interface PublisherOverviewTabProps {
  profile: UserProfile;
  platformSettings: PlatformSettings;
  events: PublisherEvent[];
  eventsLoading: boolean;
  referralSummary: PublisherReferralSummary | null;
  onOpenTab: (tab: PubTab) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function PublisherOverviewTab({
  profile,
  platformSettings,
  events,
  eventsLoading,
  referralSummary,
  onOpenTab,
  onNotify,
}: PublisherOverviewTabProps) {
  const { formatMoney } = useCurrency();
  const [copiedRef, setCopiedRef] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<PublisherEvent | null>(null);
  const [brokenBanners, setBrokenBanners] = useState<Record<string, boolean>>({});

  // Section 1: Event (currently running or upcoming published events for this Publisher)
  const highlightedEvents = events.filter(
    (e) => e.effectiveStatus === 'ongoing' || e.effectiveStatus === 'upcoming'
  );

  // Section 4: Riwayat Event (all integrated events ordered latest first, including Booster CPM, Hadiah Peringkat, & ended)
  const historyEvents = events;

  const referralCode = String(profile.referralCode || referralSummary?.referralCode || '').trim();
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://shortlinku.com';
  const refLink = referralCode ? `${origin}/?ref=${encodeURIComponent(referralCode)}` : origin;
  const commissionPct = Number(
    referralSummary?.commissionPct ?? platformSettings.referralCommissionPct ?? 10
  );
  const referredCount = Number(referralSummary?.referredCount ?? 0);
  const referralEarningsUsd = Number(referralSummary?.referralEarningsUsd ?? 0);

  const shareText = encodeURIComponent(
    `Gabung Shortlinku dan hasilkan komisi dari setiap tautan pendekmu! Daftar melalui link saya:`
  );
  const encodedUrl = encodeURIComponent(refLink);
  const facebookShareUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`;
  const xShareUrl = `https://twitter.com/intent/tweet?url=${encodedUrl}&text=${shareText}`;
  const whatsappShareUrl = `https://wa.me/?text=${shareText}%20${encodedUrl}`;

  const handleCopyRefLink = async () => {
    try {
      await navigator.clipboard.writeText(refLink);
      setCopiedRef(true);
      onNotify('success', 'Link referral berhasil disalin.');
      window.setTimeout(() => setCopiedRef(false), 2000);
    } catch {
      onNotify('error', 'Gagal menyalin link referral. Silakan salin manual.');
    }
  };

  const quickActions: Array<{
    id: PubTab;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    accentClass: string;
  }> = [
    {
      id: 'create_link',
      label: 'Buat Shortlink Baru',
      subtitle: 'Perpendek tautan & atur smart redirect',
      icon: PlusCircle,
      accentClass: 'bg-blue-50 dark:bg-blue-950/60 text-[#1967D2] dark:text-blue-400',
    },
    {
      id: 'dashboard',
      label: 'Dashboard',
      subtitle: 'Pantau statistik klik & pendapatan',
      icon: LayoutDashboard,
      accentClass: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400',
    },
    {
      id: 'my_websites',
      label: 'My Websites',
      subtitle: 'Kelola domain & verifikasi publisher',
      icon: Globe,
      accentClass: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400',
    },
    {
      id: 'my_links',
      label: 'My Links',
      subtitle: 'Lihat performa seluruh shortlink aktif',
      icon: ListChecks,
      accentClass: 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400',
    },
  ];

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Page Title */}
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          Ringkasan Publisher
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
          Pusat informasi event aktif, akses cepat fitur utama, program referral, dan riwayat event Publisher Shortlinku.
        </p>
      </div>

      {/* A. EVENT */}
      <section aria-labelledby="ringkasan-event-heading" className="space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2
              id="ringkasan-event-heading"
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2"
            >
              <Sparkles className="w-4 h-4 text-[#1967D2] dark:text-blue-400" />
              <span>Event</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Event berlangsung dan mendatang yang tersedia untuk akun Anda.
            </p>
          </div>
          <a
            href={getPublisherTabFullPath('events')}
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onOpenTab('events');
              }
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#1967D2] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 shrink-0"
          >
            <span>Lihat Semuanya</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </a>
        </div>

        {eventsLoading && events.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="h-44 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              />
            ))}
          </div>
        ) : highlightedEvents.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-2">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#1967D2] dark:text-blue-400 flex items-center justify-center mx-auto">
              <CalendarDays className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Belum ada event tersedia
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Event baru yang dipublikasikan Admin untuk kelompok Publisher Anda akan muncul otomatis di sini.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {highlightedEvents.slice(0, 4).map((ev) => {
              const hasBanner = Boolean(ev.bannerUrl && !brokenBanners[ev.id]);
              return (
                <article
                  key={ev.id}
                  onClick={() => setSelectedEvent(ev)}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between cursor-pointer hover:border-blue-300 dark:hover:border-blue-700 transition-colors"
                >
                  <div>
                    {hasBanner && (
                      <div className="h-32 w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <img
                          src={ev.bannerUrl}
                          alt={ev.title}
                          onError={() => setBrokenBanners((prev) => ({ ...prev, [ev.id]: true }))}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                    <div className="p-4 sm:p-5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[11px] font-semibold ${getEventStatusTone(
                            ev.effectiveStatus
                          )}`}
                        >
                          {getEventStatusLabel(ev.effectiveStatus)}
                        </span>
                        <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                          {getEventTypeLabel(ev.eventType)}
                        </span>
                      </div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug">
                        {ev.title}
                      </h3>
                      {ev.description && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                          {ev.description}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays className="w-3.5 h-3.5" />
                          <span>{formatEventPeriod(ev.startAt, ev.endAt)}</span>
                        </span>
                        {ev.cpmBoosterValue && (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
                            <Zap className="w-3.5 h-3.5" />
                            <span>{ev.cpmBoosterValue}</span>
                          </span>
                        )}
                      </div>
                      {ev.rewardSummary && (
                        <div className="rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 flex items-start gap-2">
                          <Award className="w-3.5 h-3.5 text-[#1967D2] dark:text-blue-400 shrink-0 mt-0.5" />
                          <span className="line-clamp-2">{ev.rewardSummary}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* B. AKSI CEPAT */}
      <section aria-labelledby="ringkasan-aksi-cepat-heading" className="space-y-3.5">
        <h2
          id="ringkasan-aksi-cepat-heading"
          className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2"
        >
          <Zap className="w-4 h-4 text-[#1967D2] dark:text-blue-400" />
          <span>Aksi Cepat</span>
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {quickActions.map((action) => {
            const Icon = action.icon;
            const href = getPublisherTabFullPath(action.id);
            return (
              <a
                key={action.id}
                href={href}
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    onOpenTab(action.id);
                  }
                }}
                className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-700 rounded-xl p-4 flex items-center gap-3.5 min-h-[76px] transition-colors"
              >
                <div
                  className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${action.accentClass}`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 dark:text-white truncate group-hover:text-[#1967D2] dark:group-hover:text-blue-400 transition-colors">
                    {action.label}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                    {action.subtitle}
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#1967D2] dark:group-hover:text-blue-400 shrink-0 transition-transform group-hover:translate-x-0.5" />
              </a>
            );
          })}
        </div>
      </section>

      {/* C. REFERRAL */}
      <section
        aria-labelledby="ringkasan-referral-heading"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2
              id="ringkasan-referral-heading"
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-white"
            >
              🎁 Hasilkan Lebih Banyak dengan Referral!
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              Dapatkan komisi {commissionPct}% dari pendapatan teman Anda.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm tabular-nums bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70 rounded-xl px-4 py-2.5 shrink-0">
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Teman Bergabung</p>
              <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1 mt-0.5">
                <Users className="w-3.5 h-3.5 text-[#1967D2] dark:text-blue-400" />
                <span>{referredCount}</span>
              </p>
            </div>
            <div className="h-7 w-px bg-slate-200 dark:bg-slate-700" />
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Komisi Referral</p>
              <p className="font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                {formatMoney(referralEarningsUsd)}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="flex-1 flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                readOnly
                aria-label="Link Referral Publisher"
                value={refLink}
                className="w-full pl-9 pr-3 py-2.5 min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-800 dark:text-slate-100 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handleCopyRefLink}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] bg-[#1967D2] hover:bg-[#1557B0] text-white text-xs font-semibold rounded-xl cursor-pointer shrink-0 transition-colors"
            >
              {copiedRef ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedRef ? 'Tersalin' : 'Salin Link'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Facebook Circular Share Button */}
            <a
              href={facebookShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Bagikan ke Facebook"
              title="Bagikan ke Facebook"
              className="w-11 h-11 rounded-full bg-[#1877F2] hover:opacity-90 text-white flex items-center justify-center transition-opacity shrink-0"
            >
              <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M13.5 9H16V6h-2.5C11.57 6 10 7.57 10 9.5V11H8v3h2v7h3v-7h2.35l.4-3H13V9.5c0-.28.22-.5.5-.5Z" />
              </svg>
            </a>

            {/* X (Twitter) Circular Share Button */}
            <a
              href={xShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Bagikan ke X"
              title="Bagikan ke X"
              className="w-11 h-11 rounded-full bg-slate-900 dark:bg-slate-800 border border-slate-800 dark:border-slate-700 hover:opacity-90 text-white flex items-center justify-center transition-opacity shrink-0"
            >
              <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
            </a>

            {/* WhatsApp Circular Share Button */}
            <a
              href={whatsappShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Bagikan ke WhatsApp"
              title="Bagikan ke WhatsApp"
              className="w-11 h-11 rounded-full bg-[#25D366] hover:opacity-90 text-white flex items-center justify-center transition-opacity shrink-0"
            >
              <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12.04 2a9.92 9.92 0 0 0-8.57 14.9L2 22l5.26-1.38A9.93 9.93 0 1 0 12.04 2Zm5.78 14.08c-.24.68-1.42 1.3-1.96 1.38-.5.07-1.15.1-1.86-.12-.43-.14-.98-.32-1.69-.62-2.97-1.28-4.91-4.29-5.06-4.49-.15-.2-1.21-1.61-1.21-3.07 0-1.46.77-2.18 1.04-2.48.27-.3.59-.38.79-.38h.57c.18 0 .43-.07.67.51.24.59.84 2.04.91 2.19.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.39-.44.52-.15.15-.3.31-.13.61.17.3.77 1.27 1.65 2.05 1.14 1.01 2.09 1.33 2.39 1.48.3.15.47.12.64-.08.17-.2.74-.86.94-1.16.2-.3.4-.25.67-.15.27.1 1.73.82 2.03.97.3.15.5.22.57.34.08.12.08.7-.16 1.38Z" />
              </svg>
            </a>
          </div>
        </div>
      </section>

      {/* D. RIWAYAT EVENT */}
      <section aria-labelledby="ringkasan-riwayat-event-heading" className="space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2
              id="ringkasan-riwayat-event-heading"
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2"
            >
              <History className="w-4 h-4 text-[#1967D2] dark:text-blue-400" />
              <span>Riwayat Event</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Catatan event Shortlinku: Hadiah Peringkat, Booster CPM, serta event yang telah selesai atau sedang berlangsung.
            </p>
          </div>
          {historyEvents.length > 0 && (
            <button
              type="button"
              onClick={() => onOpenTab('events')}
              className="text-xs font-semibold text-[#1967D2] dark:text-blue-400 hover:underline cursor-pointer shrink-0"
            >
              Buka Semua ({historyEvents.length})
            </button>
          )}
        </div>

        {historyEvents.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-1.5">
            <Trophy className="w-7 h-7 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Belum ada riwayat event
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Riwayat event Booster CPM, Hadiah Peringkat, dan event resmi lainnya akan tercatat di sini secara otomatis.
            </p>
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {historyEvents.map((ev) => {
              const rankPrizes = Array.isArray(ev.rankPrizes) ? ev.rankPrizes : [];
              return (
                <div
                  key={`hist-${ev.id}`}
                  className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${getEventStatusTone(
                          ev.effectiveStatus
                        )}`}
                      >
                        {getEventStatusLabel(ev.effectiveStatus)}
                      </span>
                      <span className="font-semibold text-blue-700 dark:text-blue-400">
                        {getEventTypeLabel(ev.eventType)}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatEventPeriod(ev.startAt, ev.endAt)}
                      </span>
                    </div>

                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {ev.title}
                    </h3>

                    {ev.cpmBoosterValue && (
                      <p className="text-xs font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Booster CPM: {ev.cpmBoosterValue}
                          {ev.cpmBoosterRules ? ` — ${ev.cpmBoosterRules}` : ''}
                        </span>
                      </p>
                    )}

                    {ev.rewardSummary && (
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Hadiah: {ev.rewardSummary}
                      </p>
                    )}

                    {rankPrizes.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {rankPrizes.slice(0, 3).map((rp, idx) => (
                          <span
                            key={`rp-${ev.id}-${idx}`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-800 dark:text-slate-200 tabular-nums"
                          >
                            <Trophy className="w-3 h-3 text-amber-500" />
                            <strong>{rp.rank}:</strong>
                            <span>{rp.prize}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-end shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedEvent(ev)}
                      className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <span>Lihat Rincian</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <PublisherEventDetailModal event={selectedEvent} onClose={() => setSelectedEvent(null)} />
    </div>
  );
}
