import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, MessageSquareQuote, Star } from 'lucide-react';
import { PublicTestimonial } from '../types';

export interface TestimonialCarouselSettings {
  autoplayEnabled?: boolean;
  autoplayIntervalMs?: number;
  animationMs?: number;
  swipeEnabled?: boolean;
  showArrows?: boolean;
  cardsDesktop?: 1 | 2 | 3;
}

interface PublicTestimonialsCarouselProps {
  testimonials?: PublicTestimonial[];
  carouselSettings?: TestimonialCarouselSettings;
  isAdmin?: boolean;
  onOpenAdminSettings?: () => void;
}

function getInitials(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'SL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function PublicTestimonialsCarousel({
  testimonials,
  carouselSettings,
  isAdmin = false,
  onOpenAdminSettings,
}: PublicTestimonialsCarouselProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  }>({
    active: false,
    startX: 0,
    startScrollLeft: 0,
    moved: false,
  });

  const [isDragging, setIsDragging] = useState(false);
  const [isHovering, setIsHovering] = useState(false);
  const [brokenAvatarIds, setBrokenAvatarIds] = useState<Record<string, boolean>>({});
  const [fetchedConfig, setFetchedConfig] = useState<TestimonialCarouselSettings | null>(null);
  const [fetchedItems, setFetchedItems] = useState<PublicTestimonial[] | null>(null);

  const hasPopulatedPropTestimonials = useMemo(() => {
    return (
      Array.isArray(testimonials) &&
      testimonials.some(
        (item) =>
          item &&
          item.enabled !== false &&
          (String(item.name || '').trim().length > 0 || String(item.quote || '').trim().length > 0)
      )
    );
  }, [testimonials]);

  useEffect(() => {
    if (carouselSettings && hasPopulatedPropTestimonials) return;
    let active = true;
    fetch('/api/public/testimonials', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (data.carouselSettings) setFetchedConfig(data.carouselSettings);
        if (Array.isArray(data.items)) setFetchedItems(data.items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [carouselSettings, hasPopulatedPropTestimonials]);

  const effectiveConfig: Required<TestimonialCarouselSettings> = {
    autoplayEnabled: Boolean(carouselSettings?.autoplayEnabled ?? fetchedConfig?.autoplayEnabled),
    autoplayIntervalMs: Math.max(
      2000,
      Math.min(20000, Number(carouselSettings?.autoplayIntervalMs ?? fetchedConfig?.autoplayIntervalMs ?? 5000) || 5000)
    ),
    animationMs: Math.max(
      150,
      Math.min(1500, Number(carouselSettings?.animationMs ?? fetchedConfig?.animationMs ?? 450) || 450)
    ),
    swipeEnabled: (carouselSettings?.swipeEnabled ?? fetchedConfig?.swipeEnabled) !== false,
    showArrows: Boolean(carouselSettings?.showArrows ?? fetchedConfig?.showArrows),
    cardsDesktop: ([1, 2, 3].includes(Number(carouselSettings?.cardsDesktop ?? fetchedConfig?.cardsDesktop))
      ? Number(carouselSettings?.cardsDesktop ?? fetchedConfig?.cardsDesktop)
      : 3) as 1 | 2 | 3,
  };

  const sourceList = useMemo(() => {
    if (hasPopulatedPropTestimonials && Array.isArray(testimonials)) return testimonials;
    if (Array.isArray(fetchedItems) && fetchedItems.length > 0) return fetchedItems;
    return Array.isArray(testimonials) ? testimonials : [];
  }, [testimonials, fetchedItems, hasPopulatedPropTestimonials]);

  const activeItems = useMemo(() => {
    return sourceList
      .filter(
        (item) =>
          item &&
          item.enabled !== false &&
          (String(item.name || '').trim().length > 0 || String(item.quote || '').trim().length > 0)
      )
      .slice(0, 5);
  }, [sourceList]);

  const scrollTrackByStep = (direction: 1 | -1) => {
    const track = trackRef.current;
    if (!track) return;
    const step = Math.max(280, Math.round(track.clientWidth / Math.max(1, effectiveConfig.cardsDesktop)));
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
    if (maxScroll <= 4) return;
    if (direction > 0 && track.scrollLeft >= maxScroll - 8) {
      track.scrollTo({ left: 0, behavior: 'smooth' });
    } else if (direction < 0 && track.scrollLeft <= 8) {
      track.scrollTo({ left: maxScroll, behavior: 'smooth' });
    } else {
      track.scrollBy({ left: direction * step, behavior: 'smooth' });
    }
  };

  useEffect(() => {
    if (!effectiveConfig.autoplayEnabled || activeItems.length <= 1 || isDragging || isHovering) {
      return;
    }
    const id = window.setInterval(() => {
      scrollTrackByStep(1);
    }, effectiveConfig.autoplayIntervalMs);
    return () => window.clearInterval(id);
  }, [
    effectiveConfig.autoplayEnabled,
    effectiveConfig.autoplayIntervalMs,
    effectiveConfig.cardsDesktop,
    activeItems.length,
    isDragging,
    isHovering,
  ]);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!effectiveConfig.swipeEnabled || e.button !== 0 || !trackRef.current) return;
    dragStateRef.current = {
      active: true,
      startX: e.pageX,
      startScrollLeft: trackRef.current.scrollLeft,
      moved: false,
    };
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    const track = trackRef.current;
    if (!effectiveConfig.swipeEnabled || !st.active || !track) return;
    const deltaX = e.pageX - st.startX;
    if (Math.abs(deltaX) > 4) {
      st.moved = true;
    }
    e.preventDefault();
    track.scrollLeft = st.startScrollLeft - deltaX;
  };

  const stopDragging = () => {
    if (!dragStateRef.current.active) return;
    dragStateRef.current.active = false;
    setIsDragging(false);
  };

  const cardWidthClass =
    effectiveConfig.cardsDesktop === 1
      ? 'w-[92%] sm:w-[82%] md:w-full max-w-2xl'
      : effectiveConfig.cardsDesktop === 2
      ? 'w-[86%] sm:w-[70%] md:w-[calc(50%-10px)]'
      : 'w-[84%] sm:w-[70%] md:w-[348px] lg:w-[calc(33.333%-14px)]';

  return (
    <section
      id="testimonials"
      aria-labelledby="testimonials-heading"
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => {
        setIsHovering(false);
        stopDragging();
      }}
      className="max-w-7xl mx-auto px-4 sm:px-6 py-16 space-y-7 overflow-x-clip"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
            Testimoni Pengguna
          </p>
          <h2
            id="testimonials-heading"
            className="text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white tracking-tight mt-1"
          >
            Dipercaya Publisher &amp; Pengiklan
          </h2>
          <p className="text-sm text-[#64748B] dark:text-slate-300 mt-1.5">
            Pengalaman pengguna yang memanfaatkan SHORTLINKU untuk pengelolaan tautan dan kampanye digital.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {activeItems.length > 1 && effectiveConfig.swipeEnabled && (
            <p className="text-xs font-medium text-[#64748B] dark:text-slate-400 select-none">
              Geser atau seret kartu ke samping untuk membaca ulasan lainnya
            </p>
          )}
          {effectiveConfig.showArrows && activeItems.length > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Testimoni sebelumnya"
                onClick={() => scrollTrackByStep(-1)}
                className="w-8 h-8 rounded-full border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Testimoni berikutnya"
                onClick={() => scrollTrackByStep(1)}
                className="w-8 h-8 rounded-full border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {activeItems.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 border-t-[3px] border-t-[#2563EB] rounded-2xl p-6 sm:p-8 shadow-[0_10px_28px_rgba(15,23,42,0.05)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#2563EB] dark:text-blue-400 flex items-center justify-center shrink-0">
              <MessageSquareQuote className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
                Belum Ada Testimoni yang Diterbitkan
              </h3>
              <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 leading-relaxed max-w-2xl">
                Ulasan resmi dari Publisher dan Advertiser dapat ditambahkan serta dikelola secara dinamis melalui Admin Panel (Website Settings → Homepage &amp; Testimonials).
              </p>
            </div>
          </div>
          {isAdmin && onOpenAdminSettings && (
            <button
              type="button"
              onClick={onOpenAdminSettings}
              className="px-4 py-2 bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold rounded-xl shrink-0 cursor-pointer transition-colors"
            >
              Kelola di Admin Panel
            </button>
          )}
        </div>
      ) : (
        <div
          ref={trackRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={stopDragging}
          role="region"
          aria-label="Daftar testimoni pengguna"
          className={`flex items-stretch gap-4 sm:gap-5 overflow-x-auto pb-3 pt-1 overscroll-x-contain scroll-smooth [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden ${
            effectiveConfig.swipeEnabled
              ? isDragging
                ? 'cursor-grabbing select-none snap-none touch-pan-x'
                : 'cursor-grab snap-x snap-mandatory touch-pan-x'
              : 'snap-x snap-mandatory'
          }`}
        >
          {activeItems.map((item) => {
            const rating = Math.min(5, Math.max(1, Math.round(Number(item.rating) || 5)));
            const avatarUrl = String(item.avatarUrl || '').trim();
            const avatarKey = `${item.id}:${avatarUrl}`;
            const showImage = Boolean(avatarUrl) && !brokenAvatarIds[avatarKey];
            const subtitle = [String(item.role || '').trim(), String(item.company || '').trim()]
              .filter(Boolean)
              .join(' · ');

            return (
              <article
                key={item.id}
                style={{ transitionDuration: `${effectiveConfig.animationMs}ms` }}
                className={`${cardWidthClass} shrink-0 snap-start bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 border-t-[3px] border-t-[#2563EB] rounded-2xl p-6 shadow-[0_10px_28px_rgba(15,23,42,0.06)] dark:shadow-[0_12px_28px_rgba(2,6,23,0.45)] flex flex-col justify-between gap-5 transition-all hover:shadow-[0_14px_34px_rgba(37,99,235,0.10)]`}
              >
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1" aria-label={`Rating ${rating} dari 5 bintang`}>
                      {Array.from({ length: 5 }).map((_, starIdx) => {
                        const filled = starIdx < rating;
                        return (
                          <Star
                            key={starIdx}
                            className={`w-4 h-4 ${
                              filled
                                ? 'text-amber-400 fill-amber-400'
                                : 'text-slate-200 dark:text-slate-700'
                            }`}
                          />
                        );
                      })}
                    </div>
                    <span className="w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-[#2563EB] dark:text-blue-400 flex items-center justify-center shrink-0">
                      <MessageSquareQuote className="w-3.5 h-3.5" />
                    </span>
                  </div>

                  <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                    &ldquo;{item.quote.trim()}&rdquo;
                  </p>
                </div>

                <div className="flex items-center gap-3.5 pt-4 border-t border-slate-100 dark:border-slate-800">
                  {showImage ? (
                    <img
                      src={avatarUrl}
                      alt={item.name}
                      draggable={false}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setBrokenAvatarIds((prev) => ({
                          ...prev,
                          [avatarKey]: true,
                        }))
                      }
                      className="w-12 h-12 rounded-full object-cover ring-2 ring-[#2563EB]/20 border border-[#E2E8F0] dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-800"
                    />
                  ) : (
                    <div
                      aria-hidden="true"
                      className="w-12 h-12 rounded-full bg-gradient-to-br from-[#2563EB] to-[#4F46E5] text-white font-bold text-sm flex items-center justify-center ring-2 ring-[#2563EB]/20 shrink-0"
                    >
                      {getInitials(item.name)}
                    </div>
                  )}

                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0F172A] dark:text-white leading-snug">
                      {item.name}
                    </p>
                    {subtitle && (
                      <p className="text-xs text-[#64748B] dark:text-slate-400 leading-snug mt-0.5">
                        {subtitle}
                      </p>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
