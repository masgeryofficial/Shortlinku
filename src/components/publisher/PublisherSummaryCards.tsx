import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, MoreVertical } from 'lucide-react';

interface PublisherSummaryCardsProps {
  todaysEarnings: number;
  yesterdaysEarnings: number;
  monthlyEarnings: number;
  availableBalance: number;
  lastPaymentAmount: number;
  minWithdrawalAmount: number;
  pendingBalance: number;
  pendingValidationAmount?: number;
  totalPaid: number;
  formatMoney: (amountUsd: number) => string;
  onOpenEarnings: () => void;
  onOpenWithdraw: () => void;
}

export function PublisherSummaryCards({
  todaysEarnings,
  yesterdaysEarnings,
  monthlyEarnings,
  availableBalance,
  lastPaymentAmount,
  minWithdrawalAmount,
  pendingBalance,
  pendingValidationAmount = 0,
  totalPaid,
  formatMoney,
  onOpenEarnings,
  onOpenWithdraw,
}: PublisherSummaryCardsProps) {
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const [activeSlide, setActiveSlide] = useState(0);
  const activeSlideRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);

  const earningsSlides = [
    { key: 'today', label: "Today's Earnings", value: todaysEarnings },
    { key: 'yesterday', label: "Yesterday's Earnings", value: yesterdaysEarnings },
    { key: 'monthly', label: 'Monthly Earnings', value: monthlyEarnings },
  ] as const;

  const balanceMetrics = [
    { key: 'last_payment', label: 'Last Payment', value: lastPaymentAmount },
    { key: 'min_withdrawal', label: 'Min. Withdrawal', value: minWithdrawalAmount },
    { key: 'pending_balance', label: 'Pending Balance', value: pendingBalance },
    { key: 'total_paid', label: 'Total Paid', value: totalPaid },
  ] as const;

  const goToSlide = useCallback((targetIndex: number) => {
    const total = earningsSlides.length;
    const normalized = ((targetIndex % total) + total) % total;
    activeSlideRef.current = normalized;
    setActiveSlide(normalized);
    const el = carouselRef.current;
    if (!el) return;
    const width = el.clientWidth;
    if (width > 0) {
      el.scrollTo({
        left: normalized * width,
        behavior: 'smooth',
      });
    }
  }, [earningsSlides.length]);

  const handleCarouselScroll = useCallback(() => {
    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
    }
    scrollRafRef.current = requestAnimationFrame(() => {
      const el = carouselRef.current;
      if (!el || el.clientWidth <= 0) return;
      const idx = Math.max(
        0,
        Math.min(earningsSlides.length - 1, Math.round(el.scrollLeft / el.clientWidth))
      );
      if (idx !== activeSlideRef.current) {
        activeSlideRef.current = idx;
        setActiveSlide(idx);
      }
    });
  }, [earningsSlides.length]);

  useEffect(() => {
    const el = carouselRef.current;
    if (!el) return;

    const syncSlideOnResize = () => {
      const width = el.clientWidth;
      if (width > 0) {
        el.scrollTo({
          left: activeSlideRef.current * width,
          behavior: 'auto',
        });
      }
    };

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(syncSlideOnResize);
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', syncSlideOnResize);
    return () => window.removeEventListener('resize', syncSlideOnResize);
  }, []);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const handleCarouselKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      goToSlide(activeSlide + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goToSlide(activeSlide - 1);
    }
  };

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipeMovedRef = useRef(false);

  const handleCardTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    swipeMovedRef.current = false;
  };

  const handleCardTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    const touch = e.touches[0];
    if (!start || !touch) return;
    if (Math.abs(touch.clientX - start.x) > 10 || Math.abs(touch.clientY - start.y) > 10) {
      swipeMovedRef.current = true;
    }
  };

  const handleEarningsCardClick = (e: React.MouseEvent<HTMLElement>) => {
    if (swipeMovedRef.current) {
      swipeMovedRef.current = false;
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-carousel-control="true"]')) {
      return;
    }
    onOpenEarnings();
  };

  const handleEarningsCardKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpenEarnings();
    }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 items-stretch">
      {/* CARD 1: ESTIMATED EARNINGS (Clickable -> /publisher/earning + 3-item Swipeable Carousel) */}
      <section
        data-sl-preserve-bg="true"
        role="link"
        tabIndex={0}
        aria-label="Estimated Earnings — Buka halaman Publisher Earnings & Taxes"
        onClick={handleEarningsCardClick}
        onKeyDown={handleEarningsCardKeyDown}
        onTouchStart={handleCardTouchStart}
        onTouchMove={handleCardTouchMove}
        className="group h-full rounded-2xl bg-gradient-to-br from-[#1967D2] via-[#1967D2] to-[#1557B0] hover:from-[#175EC2] hover:to-[#134FA2] text-white border border-blue-400/25 dark:border-blue-400/20 p-4 sm:p-5 lg:p-6 shadow-[0_6px_24px_rgba(25,103,210,0.20)] hover:shadow-[0_10px_28px_rgba(25,103,210,0.32)] dark:shadow-[0_8px_28px_rgba(0,0,0,0.38)] flex flex-col justify-between gap-4 min-w-0 cursor-pointer transition-all duration-150 focus-visible:outline-2 focus-visible:outline-white"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm sm:text-base font-bold tracking-tight text-white">
              Estimated Earnings
            </h2>
            <span className="hidden sm:inline-flex items-center gap-0.5 text-[11px] font-semibold text-blue-100/90 group-hover:text-white transition-colors">
              <span>Detail &amp; Pajak</span>
              <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
            </span>
          </div>
          <button
            type="button"
            data-carousel-control="true"
            onClick={(e) => {
              e.stopPropagation();
              onOpenEarnings();
            }}
            aria-label="Buka halaman Publisher Earnings & Taxes"
            title="Publisher Earnings & Taxes"
            className="w-9 h-9 -mr-1.5 rounded-full inline-flex items-center justify-center text-blue-100 hover:text-white hover:bg-white/15 active:bg-white/25 transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-white"
          >
            <MoreVertical className="w-5 h-5" />
          </button>
        </div>

        {/* Horizontal Touch-Swipeable Carousel */}
        <div
          ref={carouselRef}
          role="region"
          aria-roledescription="carousel"
          aria-label="Rincian Estimated Earnings"
          tabIndex={0}
          onScroll={handleCarouselScroll}
          onKeyDown={handleCarouselKeyDown}
          className="flex overflow-x-auto snap-x snap-mandatory scroll-smooth touch-pan-x [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden rounded-xl bg-white/12 group-hover:bg-white/16 border border-white/15 transition-colors focus-visible:outline-2 focus-visible:outline-white/80"
        >
          {earningsSlides.map((slide) => (
            <div
              key={slide.key}
              className="w-full shrink-0 snap-center snap-always px-4 py-4 sm:px-5 sm:py-5 flex flex-col justify-center gap-1.5 min-w-0"
            >
              <p className="text-xs sm:text-sm font-semibold text-blue-100/95 leading-snug">
                {slide.label}
              </p>
              <p className="text-2xl sm:text-3xl lg:text-[32px] font-extrabold font-mono tabular-nums tracking-tight leading-tight text-white break-words">
                {formatMoney(slide.value)}
              </p>
            </div>
          ))}
        </div>

        {/* Carousel Navigation & Dot Indicators */}
        <div className="flex items-center justify-between gap-3 pt-0.5">
          <div className="flex items-center gap-1" role="tablist" aria-label="Indikator slide Estimated Earnings">
            {earningsSlides.map((slide, idx) => {
              const isActive = idx === activeSlide;
              return (
                <button
                  key={slide.key}
                  type="button"
                  role="tab"
                  data-carousel-control="true"
                  aria-selected={isActive}
                  aria-label={`Tampilkan ${slide.label}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    goToSlide(idx);
                  }}
                  className="py-2 px-1 flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-white rounded"
                >
                  <span
                    className={`block h-2 rounded-full transition-all duration-200 ${
                      isActive ? 'w-6 bg-white' : 'w-2 bg-white/45 hover:bg-white/75'
                    }`}
                  />
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-carousel-control="true"
              onClick={(e) => {
                e.stopPropagation();
                goToSlide(activeSlide - 1);
              }}
              aria-label="Slide pendapatan sebelumnya"
              title="Sebelumnya"
              className="w-9 h-9 rounded-lg bg-white/15 hover:bg-white/25 active:bg-white/30 text-white inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              data-carousel-control="true"
              onClick={(e) => {
                e.stopPropagation();
                goToSlide(activeSlide + 1);
              }}
              aria-label="Slide pendapatan berikutnya"
              title="Berikutnya"
              className="w-9 h-9 rounded-lg bg-white/15 hover:bg-white/25 active:bg-white/30 text-white inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* CARD 2: AVAILABLE BALANCE */}
      <section
        data-sl-preserve-bg="true"
        aria-label="Available Balance"
        className="h-full rounded-2xl bg-gradient-to-br from-[#1967D2] via-[#2563EB] to-[#3B82F6] text-white border border-blue-400/25 dark:border-blue-400/20 p-4 sm:p-5 lg:p-6 shadow-[0_6px_24px_rgba(37,99,235,0.22)] dark:shadow-[0_8px_28px_rgba(0,0,0,0.38)] flex flex-col justify-between gap-4 min-w-0"
      >
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm sm:text-base font-bold tracking-tight text-white">
              Available Balance
            </h2>
            <button
              type="button"
              onClick={onOpenWithdraw}
              aria-label="Buka halaman Tarik Dana (Withdraw Funds)"
              title="Tarik Dana (Withdraw Funds)"
              className="w-9 h-9 -mr-1.5 rounded-full inline-flex items-center justify-center text-blue-100 hover:text-white hover:bg-white/15 active:bg-white/25 transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-white"
            >
              <MoreVertical className="w-5 h-5" />
            </button>
          </div>

          <p className="text-3xl sm:text-[34px] lg:text-[36px] font-extrabold font-mono tabular-nums tracking-tight leading-none text-white break-words">
            {formatMoney(availableBalance)}
          </p>
          {pendingValidationAmount > 0 && (
            <p className="text-xs font-mono tabular-nums text-blue-100/95">
              Pending Validation (Escrow): {formatMoney(pendingValidationAmount)}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 pt-3 border-t border-white/20">
          {balanceMetrics.map((item) => (
            <div
              key={item.key}
              className="rounded-xl bg-white/12 border border-white/10 px-3 py-2.5 min-w-0"
            >
              <p className="text-[11px] sm:text-xs font-medium text-blue-100/95 leading-snug">
                {item.label}
              </p>
              <p className="text-sm sm:text-[15px] font-bold font-mono tabular-nums text-white mt-0.5 leading-snug break-words">
                {formatMoney(item.value)}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
