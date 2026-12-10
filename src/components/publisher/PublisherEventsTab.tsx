import React, { useState } from 'react';
import {
  Award,
  CalendarDays,
  ChevronRight,
  Clock,
  Info,
  Search,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import type { EventEffectiveStatus, EventType, PublisherEvent } from '../../types';

export function formatEventPeriod(startAt: string, endAt: string): string {
  const opts: Intl.DateTimeFormatOptions = {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  };
  const s = startAt ? new Date(startAt) : null;
  const e = endAt ? new Date(endAt) : null;
  const sText = s && !Number.isNaN(s.getTime()) ? s.toLocaleDateString('id-ID', opts) : '-';
  const eText = e && !Number.isNaN(e.getTime()) ? e.toLocaleDateString('id-ID', opts) : '-';
  return `${sText} – ${eText}`;
}

export function getEventTypeLabel(type: EventType): string {
  if (type === 'rank_prize') return 'Hadiah Peringkat';
  if (type === 'cpm_booster') return 'Booster CPM';
  return 'Event Umum';
}

export function getEventStatusLabel(status: EventEffectiveStatus): string {
  if (status === 'ongoing') return 'Berlangsung';
  if (status === 'upcoming') return 'Segera Dimulai';
  return 'Selesai';
}

export function getEventStatusTone(status: EventEffectiveStatus): string {
  if (status === 'ongoing') {
    return 'text-emerald-700 dark:text-emerald-400';
  }
  if (status === 'upcoming') {
    return 'text-[#1967D2] dark:text-blue-400';
  }
  return 'text-slate-500 dark:text-slate-400';
}

export function PublisherEventDetailModal({
  event,
  onClose,
}: {
  event: PublisherEvent | null;
  onClose: () => void;
}) {
  const [bannerBroken, setBannerBroken] = useState(false);

  if (!event) return null;

  const hasBanner = Boolean(event.bannerUrl && !bannerBroken);
  const rankPrizes = Array.isArray(event.rankPrizes) ? event.rankPrizes.filter((r) => r.rank || r.prize) : [];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="publisher-event-detail-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl"
      >
        {event.bannerUrl && (
          hasBanner ? (
            <div className="relative h-44 sm:h-52 w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <img
                src={event.bannerUrl}
                alt={event.title}
                referrerPolicy="no-referrer"
                onError={() => setBannerBroken(true)}
                className="w-full h-full object-cover"
              />
            </div>
          ) : (
            <div className="h-32 w-full bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800 flex items-center justify-center gap-2 text-slate-500 dark:text-slate-400 text-xs">
              <Trophy className="w-4 h-4 text-[#1967D2] dark:text-blue-400" />
              <span className="font-medium truncate max-w-md">{event.title}</span>
            </div>
          )
        )}

        <div className="p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className={`font-semibold ${getEventStatusTone(event.effectiveStatus)}`}>
                  {getEventStatusLabel(event.effectiveStatus)}
                </span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {getEventTypeLabel(event.eventType)}
                </span>
              </div>
              <h3
                id="publisher-event-detail-title"
                className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-snug"
              >
                {event.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 tabular-nums">
                <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                <span>Periode: {formatEventPeriod(event.startAt, event.endAt)}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup detail event"
              className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {event.description && (
            <div className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">
              {event.description}
            </div>
          )}

          {event.rewardSummary && (
            <div className="rounded-xl border border-blue-200/80 dark:border-blue-800/60 bg-blue-50/70 dark:bg-blue-950/30 p-4">
              <p className="text-xs font-semibold text-[#1967D2] dark:text-blue-300">
                {event.effectiveStatus === 'ended' ? 'Hasil & Hadiah Resmi' : 'Hadiah & Keuntungan Resmi'}
              </p>
              <p className="text-sm font-semibold text-slate-900 dark:text-white mt-1">
                {event.rewardSummary}
              </p>
            </div>
          )}

          {(event.cpmBoosterValue || event.cpmBoosterRules) && (
            <div className="rounded-xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/25 p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
                <Zap className="w-4 h-4" />
                <span>Booster CPM Resmi</span>
              </div>
              {event.cpmBoosterValue && (
                <p className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
                  {event.cpmBoosterValue}
                </p>
              )}
              {event.cpmBoosterRules && (
                <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line">
                  {event.cpmBoosterRules}
                </p>
              )}
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Masa berlaku: {formatEventPeriod(event.startAt, event.endAt)}
              </p>
            </div>
          )}

          {rankPrizes.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-500" />
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  Rincian Hadiah Peringkat
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-sm">
                {rankPrizes.map((row, idx) => (
                  <div
                    key={`${row.rank}-${idx}`}
                    className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono font-bold text-[#1967D2] dark:text-blue-400">
                        {row.rank}
                      </span>
                      {row.minRequirement && (
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          · {row.minRequirement}
                        </span>
                      )}
                    </div>
                    <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                      {row.prize}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {event.terms && (
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                Syarat &amp; Ketentuan
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 rounded-xl p-3.5">
                {event.terms}
              </p>
            </div>
          )}

          {event.additionalInfo && (
            <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 p-3.5 text-xs text-slate-600 dark:text-slate-300">
              <Info className="w-4 h-4 text-[#1967D2] dark:text-blue-400 shrink-0 mt-0.5" />
              <p className="whitespace-pre-line leading-relaxed">{event.additionalInfo}</p>
            </div>
          )}

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 min-h-[40px] rounded-xl bg-slate-900 dark:bg-[#1967D2] text-white text-xs font-semibold hover:opacity-95 cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface PublisherEventsTabProps {
  events: PublisherEvent[];
  loading: boolean;
  onRefresh: () => void;
}

export function PublisherEventsTab({ events, loading, onRefresh }: PublisherEventsTabProps) {
  const [activeCategory, setActiveCategory] = useState<EventEffectiveStatus>('ongoing');
  const [search, setSearch] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<PublisherEvent | null>(null);
  const [brokenBanners, setBrokenBanners] = useState<Record<string, boolean>>({});

  const ongoingCount = events.filter((e) => e.effectiveStatus === 'ongoing').length;
  const upcomingCount = events.filter((e) => e.effectiveStatus === 'upcoming').length;
  const endedCount = events.filter((e) => e.effectiveStatus === 'ended').length;

  const filtered = events.filter((ev) => {
    const matchCategory = ev.effectiveStatus === activeCategory;
    const q = search.trim().toLowerCase();
    const matchQuery =
      !q ||
      ev.title.toLowerCase().includes(q) ||
      (ev.description || '').toLowerCase().includes(q) ||
      (ev.rewardSummary || '').toLowerCase().includes(q) ||
      (ev.cpmBoosterValue || '').toLowerCase().includes(q);
    return matchCategory && matchQuery;
  });

  const categories: Array<{
    key: EventEffectiveStatus;
    label: string;
    count: number;
  }> = [
    { key: 'ongoing', label: 'Berlangsung', count: ongoingCount },
    { key: 'upcoming', label: 'Mendatang', count: upcomingCount },
    { key: 'ended', label: 'Riwayat Event', count: endedCount },
  ];

  const getEmptyCopy = (): { title: string; subtitle: string } => {
    if (search.trim()) {
      return {
        title: 'Event tidak ditemukan',
        subtitle: `Tidak ada event pada kategori ${
          activeCategory === 'ongoing'
            ? 'Berlangsung'
            : activeCategory === 'upcoming'
            ? 'Mendatang'
            : 'Riwayat Event'
        } yang cocok dengan kata kunci "${search.trim()}".`,
      };
    }
    if (activeCategory === 'ongoing') {
      return {
        title: 'Belum ada event berlangsung',
        subtitle: 'Saat ini belum ada event aktif untuk akun Anda. Periksa kategori Mendatang atau Riwayat Event.',
      };
    }
    if (activeCategory === 'upcoming') {
      return {
        title: 'Belum ada event mendatang',
        subtitle: 'Jadwal event baru yang belum dimulai akan muncul otomatis setelah dipublikasikan oleh Admin.',
      };
    }
    return {
      title: 'Belum ada riwayat event',
      subtitle: 'Event yang telah selesai beserta hasil Hadiah Peringkat dan Booster CPM akan tercatat di sini.',
    };
  };

  const emptyState = getEmptyCopy();

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Event Publisher
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Pusat informasi resmi event Shortlinku, termasuk Booster CPM, Hadiah Peringkat, dan riwayat pelaksanaan.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] sm:min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer self-start sm:self-auto whitespace-nowrap shrink-0"
        >
          <Clock className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Muat Ulang</span>
        </button>
      </div>

      {/* 3 Category Tabs & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
        <div role="tablist" aria-label="Kategori Event Publisher" className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-lg">
          {categories.map((cat) => {
            const active = activeCategory === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveCategory(cat.key)}
                className={`px-3.5 py-2 min-h-[40px] rounded-md text-xs font-semibold transition-colors cursor-pointer tabular-nums whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#1967D2] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {cat.label} ({cat.count})
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari event atau hadiah..."
            aria-label="Cari event"
            className="w-full pl-8 pr-3 py-2 min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1967D2]"
          />
        </div>
      </div>

      {loading && events.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-56 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
          <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#1967D2] dark:text-blue-400 flex items-center justify-center mx-auto">
            <Trophy className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {emptyState.title}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {emptyState.subtitle}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((ev) => {
            const hasBanner = Boolean(ev.bannerUrl && !brokenBanners[ev.id]);
            const allRanks = Array.isArray(ev.rankPrizes) ? ev.rankPrizes.filter((r) => r.rank || r.prize) : [];
            const visibleRanks = activeCategory === 'ended' ? allRanks.slice(0, 5) : allRanks.slice(0, 3);
            const isHistory = ev.effectiveStatus === 'ended';

            return (
              <article
                key={ev.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between transition-colors hover:border-blue-300 dark:hover:border-blue-700"
              >
                <div>
                  {ev.bannerUrl && (
                    hasBanner ? (
                      <div className="h-36 w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <img
                          src={ev.bannerUrl}
                          alt={ev.title}
                          referrerPolicy="no-referrer"
                          onError={() => setBrokenBanners((prev) => ({ ...prev, [ev.id]: true }))}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="h-24 w-full bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <Trophy className="w-4 h-4 text-[#1967D2] dark:text-blue-400" />
                        <span className="truncate max-w-xs">{ev.title}</span>
                      </div>
                    )
                  )}
                  <div className="p-5 space-y-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={`font-semibold ${getEventStatusTone(ev.effectiveStatus)}`}>
                        {getEventStatusLabel(ev.effectiveStatus)}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {getEventTypeLabel(ev.eventType)}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatEventPeriod(ev.startAt, ev.endAt)}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                        {ev.title}
                      </h3>
                      {ev.description && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2 leading-relaxed">
                          {ev.description}
                        </p>
                      )}
                    </div>

                    {(ev.rewardSummary || ev.cpmBoosterValue || ev.cpmBoosterRules) && (
                      <div className="border-t border-slate-100 dark:border-slate-800 pt-3 text-xs space-y-1.5">
                        {ev.cpmBoosterValue && (
                          <p className="font-bold text-amber-700 dark:text-amber-300 flex items-start gap-1.5 tabular-nums">
                            <Zap className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>
                              Booster CPM: {ev.cpmBoosterValue}
                              {isHistory && ev.cpmBoosterRules ? ` — ${ev.cpmBoosterRules}` : ''}
                            </span>
                          </p>
                        )}
                        {ev.rewardSummary && (
                          <p className="font-medium text-slate-800 dark:text-slate-200 flex items-start gap-1.5">
                            <Award className="w-3.5 h-3.5 text-[#1967D2] dark:text-blue-400 shrink-0 mt-0.5" />
                            <span>
                              {isHistory ? 'Hasil & Hadiah: ' : 'Hadiah: '}
                              {ev.rewardSummary}
                            </span>
                          </p>
                        )}
                      </div>
                    )}

                    {visibleRanks.length > 0 && (
                      <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-1.5">
                        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          {isHistory ? 'Hasil Hadiah Peringkat' : 'Rincian Hadiah Peringkat'}
                        </p>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                          {visibleRanks.map((r, i) => (
                            <div
                              key={`${ev.id}-rank-${i}`}
                              className="py-1.5 flex items-center justify-between gap-2"
                            >
                              <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                                {r.rank}
                                {r.minRequirement ? ` (${r.minRequirement})` : ''}
                              </span>
                              <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                                {r.prize}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isHistory ? 'Periode telah berakhir' : 'Lihat syarat & rincian'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedEvent(ev)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold text-[#1967D2] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>Detail Event</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <PublisherEventDetailModal event={selectedEvent} onClose={() => setSelectedEvent(null)} />
    </div>
  );
}
