import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  ExternalLink,
  Clock,
  AlertCircle,
  ArrowRight,
  ArrowDown,
  BookOpen,
  Play,
  Film,
  Info,
  X,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  CheckCircle2,
  Volume2,
  VolumeX,
  RotateCcw,
} from 'lucide-react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from './BrandMark';
import { ARTICLE_CATEGORIES, SEEDED_ARTICLES } from '../lib/articleSeeds';
import { fetchArticles } from '../lib/dbService';
import { getArticlePath, getArticleUrlSlug, slugifyText } from '../lib/slugs';
import { AdByShortlinkuFooter, AdFeedbackFlowModal, AdFeedbackStep } from './AdChoiceMenuModal';
import { fetchUserBlockedAdIds, getLocalBlockedAdIds, mergeBlockedIdsIntoLocal } from '../lib/adFeedback';
import { AdCampaign, Article, ArticleCategory } from '../types';

interface MonetizedGateProps {
  mode: 'short' | 'direct';
  slugOrCode: string;
  initialArticleSlug?: string;
  onBackHome: () => void;
}

const AD_TYPE_ORDER: Record<string, number> = {
  banner: 1,
  display: 2,
  text: 3,
  sponsored_link: 4,
  interstitial: 5,
  popup: 6,
  video: 7,
  image: 8,
  native: 9,
};

function normalizeAdUrl(url?: string): string {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '#';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  return `https://${trimmed}`;
}

function buildAdClickUrl(ad: any, sourcePath: string): string {
  const safeDest = normalizeAdUrl(ad?.destinationUrl);
  if (!ad?.id) return safeDest;
  const params = new URLSearchParams();
  if (sourcePath) params.set('source', sourcePath);
  if (ad.adType) params.set('adType', String(ad.adType));
  if (safeDest && safeDest !== '#') params.set('to', safeDest);
  return `/api/public/ad-click/${encodeURIComponent(String(ad.id))}?${params.toString()}`;
}

function getAdHost(url?: string): string {
  try {
    return new URL(normalizeAdUrl(url)).hostname.replace(/^www\./, '');
  } catch {
    return 'sponsor.shortlinku.site';
  }
}

function formatVideoTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function logMonetizedAdEvent(
  ad: any,
  eventType: 'impression' | 'click',
  sourcePath: string
) {
  if (!ad?.id) return;
  try {
    void fetch('/api/public/monetized-ad-event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        campaignId: ad.id,
        eventType,
        adType: ad.adType || 'banner',
        sourcePath,
      }),
    }).catch(() => {});
  } catch {
    // Ignore telemetry network errors
  }
}

/**
 * Custom hook that automatically rotates through an advertisement list at a set interval,
 * exposes countdown & progress percentage for UI transparency, and pauses when page is hidden or paused.
 */
function useAdRotation<T>(items: T[], intervalMs = 8000, pauseRotation = false) {
  const [index, setIndex] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isVisible, setIsVisible] = useState(() =>
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );

  useEffect(() => {
    const handleVisibility = () => {
      setIsVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  useEffect(() => {
    if (items.length <= 0) {
      setIndex(0);
      setElapsedMs(0);
      return;
    }
    if (index >= items.length) {
      setIndex(0);
    }
  }, [items.length, index]);

  useEffect(() => {
    if (items.length <= 1 || !isVisible || pauseRotation) return;
    const stepMs = 250;
    const timer = window.setInterval(() => {
      setElapsedMs((prev) => {
        const next = prev + stepMs;
        if (next >= intervalMs) {
          setIndex((i) => (i + 1) % items.length);
          return 0;
        }
        return next;
      });
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [items.length, intervalMs, isVisible, pauseRotation]);

  const nextAd = useCallback(() => {
    if (items.length <= 1) return;
    setIndex((i) => (i + 1) % items.length);
    setElapsedMs(0);
  }, [items.length]);

  const prevAd = useCallback(() => {
    if (items.length <= 1) return;
    setIndex((i) => (i - 1 + items.length) % items.length);
    setElapsedMs(0);
  }, [items.length]);

  const currentAd = items.length > 0 ? items[index % items.length] : null;
  const secondsLeft = Math.max(1, Math.ceil((intervalMs - elapsedMs) / 1000));
  const progressPct = Math.min(100, Math.round((elapsedMs / intervalMs) * 100));

  return {
    currentAd,
    currentIndex: items.length > 0 ? index % items.length : 0,
    total: items.length,
    secondsLeft,
    progressPct,
    isPaused: !isVisible || pauseRotation,
    nextAd,
    prevAd,
  };
}

/**
 * Visibility-aware lazy-loading wrapper using IntersectionObserver.
 * Defers off-screen ad rendering until near viewport and fires deduplicated real-time impressions.
 */
function LazyAdSlot({
  slotKey,
  ad,
  sourcePath,
  minHeightClass = 'min-h-[88px]',
  children,
}: {
  slotKey: string;
  ad: any;
  sourcePath: string;
  minHeightClass?: string;
  children: React.ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hasEnteredViewport, setHasEnteredViewport] = useState(false);
  const [isInViewport, setIsInViewport] = useState(false);
  const loggedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') {
      setHasEnteredViewport(true);
      setIsInViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setIsInViewport(entry.isIntersecting);
        if (entry.isIntersecting) {
          setHasEnteredViewport(true);
        }
      },
      { rootMargin: '120px 0px', threshold: 0.08 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!hasEnteredViewport || !isInViewport || !ad?.id) return;
    const key = `${slotKey}:${ad.id}`;
    if (loggedIdsRef.current.has(key)) return;
    loggedIdsRef.current.add(key);
    logMonetizedAdEvent(ad, 'impression', sourcePath);
  }, [hasEnteredViewport, isInViewport, ad, slotKey, sourcePath]);

  return (
    <div
      ref={containerRef}
      className={
        hasEnteredViewport
          ? ''
          : `${minHeightClass} rounded-lg bg-white dark:bg-slate-900 border border-[#dadce0] dark:border-slate-800 flex items-center justify-center`
      }
    >
      {hasEnteredViewport ? (
        children
      ) : (
        <span className="text-[11px] text-slate-400">Iklan</span>
      )}
    </div>
  );
}

/**
 * Google AdSense-inspired frame: flat white surface, crisp 1px #dadce0 hairline border,
 * unobtrusive corner AdChoices-style controls (Iklan · ⓘ · ×) without stacked heavy headers.
 */
function AdSenseFrame({
  ad,
  label = 'Iklan',
  progressPct,
  hasMultiple,
  onPrev,
  onNext,
  onClose,
  onReport,
  children,
}: {
  ad: any;
  label?: string;
  progressPct?: number;
  hasMultiple?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onClose: () => void;
  onReport: (ad: any) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="relative bg-white dark:bg-slate-900 border border-[#dadce0] dark:border-slate-800 rounded-lg overflow-hidden">
      {/* Subtle AdChoices-style top-right controls */}
      <div className="flex items-center justify-between gap-2 px-3 py-1 bg-[#f8f9fa] dark:bg-slate-950/60 border-b border-[#eceff1] dark:border-slate-800/80">
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="font-semibold text-slate-600 dark:text-slate-300">{label}</span>
          <span aria-hidden="true">·</span>
          <span>Shortlinku Ads</span>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {hasMultiple && onPrev && onNext && (
            <>
              <button
                type="button"
                onClick={onPrev}
                className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                title="Iklan sebelumnya"
                aria-label="Iklan sebelumnya"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onNext}
                className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                title="Iklan berikutnya"
                aria-label="Iklan berikutnya"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onReport(ad)}
            className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-[#00aecd] hover:text-amber-600 cursor-pointer"
            title="Tentang iklan ini / Laporkan"
            aria-label="Laporkan iklan"
          >
            <Info className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-[#00aecd] hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            title="Tutup iklan ini"
            aria-label="Tutup iklan"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {children}

      {ad?.id && (
        <AdByShortlinkuFooter
          ad={ad}
          onStopSeeingAd={(target) => onReport(target)}
          compact
        />
      )}

      {typeof progressPct === 'number' && hasMultiple && (
        <div className="w-full h-[2px] bg-slate-100 dark:bg-slate-800">
          <div
            className="h-full bg-[#1a73e8] transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Google AdSense-style Horizontal Display Banner (728x90 / 320x100 feel)
 */
function AdSenseBannerContent({
  ad,
  sourcePath,
}: {
  ad: any;
  sourcePath: string;
}) {
  const [imgError, setImgError] = useState(false);
  const host = getAdHost(ad.destinationUrl);

  useEffect(() => {
    setImgError(false);
  }, [ad?.id, ad?.imageUrl]);

  return (
    <a
      href={buildAdClickUrl(ad, sourcePath)}
      target="_blank"
      rel="noopener noreferrer sponsored"
      className="group flex flex-col sm:flex-row sm:items-center gap-3 p-3 sm:px-4 sm:py-2.5 hover:bg-[#f8f9fa] dark:hover:bg-slate-800/40 transition-colors"
    >
      {ad.imageUrl && !imgError ? (
        <img
          src={ad.imageUrl}
          alt={ad.title}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full sm:w-44 h-24 sm:h-[76px] object-cover rounded border border-slate-200 dark:border-slate-700 shrink-0"
        />
      ) : (
        <div className="w-full sm:w-44 h-20 sm:h-[76px] rounded bg-[#1a73e8] text-white px-3 flex items-center justify-center text-center shrink-0">
          <span className="text-xs font-bold line-clamp-2">{ad.title}</span>
        </div>
      )}

      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-[#1a0dab] dark:text-blue-400 group-hover:underline line-clamp-1">
          {ad.title}
        </p>
        {ad.description && (
          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-1 sm:line-clamp-2 mt-0.5">
            {ad.description}
          </p>
        )}
        <p className="text-[11px] text-[#006621] dark:text-emerald-400 mt-0.5 truncate">
          {host}
        </p>
      </div>

      <span className="inline-flex items-center justify-center gap-1 px-4 py-2 min-h-[38px] rounded-full bg-[#1a73e8] group-hover:bg-[#1557b0] text-white text-xs font-semibold shrink-0 self-start sm:self-center transition-colors">
        <span>{ad.callToAction || 'Kunjungi'}</span>
        <ExternalLink className="w-3 h-3" />
      </span>
    </a>
  );
}

/**
 * Google AdSense-style Interstitial / Responsive Display Card
 */
function AdSenseInterstitialContent({
  ad,
  sourcePath,
}: {
  ad: any;
  sourcePath: string;
}) {
  const [imgError, setImgError] = useState(false);
  const host = getAdHost(ad.destinationUrl);

  useEffect(() => {
    setImgError(false);
  }, [ad?.id, ad?.imageUrl]);

  return (
    <a
      href={buildAdClickUrl(ad, sourcePath)}
      target="_blank"
      rel="noopener noreferrer sponsored"
      className="group block hover:bg-[#f8f9fa] dark:hover:bg-slate-800/30 transition-colors"
    >
      {ad.imageUrl && !imgError ? (
        <div className="w-full h-36 sm:h-48 bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <img
            src={ad.imageUrl}
            alt={ad.title}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover"
          />
        </div>
      ) : (
        <div className="w-full h-36 sm:h-44 bg-gradient-to-r from-[#1a73e8] to-[#0d47a1] text-white p-6 flex flex-col justify-center">
          <p className="text-xs text-blue-100">{host}</p>
          <p className="text-base sm:text-lg font-bold mt-1 line-clamp-2">{ad.title}</p>
        </div>
      )}

      <div className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm sm:text-base font-semibold text-[#1a0dab] dark:text-blue-400 group-hover:underline line-clamp-1">
            {ad.title}
          </p>
          {ad.description && (
            <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-0.5">
              {ad.description}
            </p>
          )}
          <p className="text-[11px] text-[#006621] dark:text-emerald-400 mt-1 truncate">
            {host}
          </p>
        </div>
        <span className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 min-h-[40px] rounded-full bg-[#1a73e8] group-hover:bg-[#1557b0] text-white text-xs font-semibold shrink-0 self-start sm:self-center transition-colors">
          <span>{ad.callToAction || 'Buka'}</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </span>
      </div>
    </a>
  );
}

/**
 * Google AdSense-style Text Ads & Sponsored Links In-Article Unit
 */
function AdSenseTextAndSponsoredUnit({
  textAd,
  sponsoredAd,
  sourcePath,
  onReport,
  onClose,
}: {
  textAd: any;
  sponsoredAd: any;
  sourcePath: string;
  onReport: (ad: any) => void;
  onClose: () => void;
}) {
  const showDistinctSponsored = sponsoredAd && (!textAd || sponsoredAd.id !== textAd.id);
  const primaryAd = textAd || sponsoredAd;
  if (!primaryAd) return null;

  return (
    <div className="my-5 bg-white dark:bg-slate-900 border border-[#dadce0] dark:border-slate-800 rounded-lg overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-1 bg-[#f8f9fa] dark:bg-slate-950/60 border-b border-[#eceff1] dark:border-slate-800/80">
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          <strong className="text-slate-600 dark:text-slate-300">Iklan</strong> · Tautan Bersponsor
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onReport(primaryAd)}
            className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-[#00aecd] hover:text-amber-600 cursor-pointer"
            title="Laporkan iklan"
            aria-label="Laporkan iklan"
          >
            <Info className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-[#00aecd] hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            title="Tutup blok iklan teks"
            aria-label="Tutup blok iklan teks"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div
        className={`grid grid-cols-1 ${
          showDistinctSponsored ? 'sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x' : ''
        } divide-[#eceff1] dark:divide-slate-800`}
      >
        {textAd && (
          <LazyAdSlot slotKey="text_slot" ad={textAd} sourcePath={sourcePath} minHeightClass="min-h-[82px]">
            <a
              href={buildAdClickUrl(textAd, sourcePath)}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="group block p-3.5 hover:bg-[#f8f9fa] dark:hover:bg-slate-800/40 transition-colors h-full"
            >
              <p className="text-[11px] text-[#006621] dark:text-emerald-400 truncate">
                Iklan · {getAdHost(textAd.destinationUrl)}
              </p>
              <h3 className="text-sm font-semibold text-[#1a0dab] dark:text-blue-400 group-hover:underline line-clamp-1 mt-0.5">
                {textAd.title}
              </h3>
              {textAd.description && (
                <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-1 leading-relaxed">
                  {textAd.description}
                </p>
              )}
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1a73e8] dark:text-blue-400 mt-2">
                <span>{textAd.callToAction || 'Kunjungi'}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </span>
            </a>
          </LazyAdSlot>
        )}

        {showDistinctSponsored && (
          <LazyAdSlot
            slotKey="sponsored_slot"
            ad={sponsoredAd}
            sourcePath={sourcePath}
            minHeightClass="min-h-[82px]"
          >
            <a
              href={buildAdClickUrl(sponsoredAd, sourcePath)}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="group block p-3.5 hover:bg-[#f8f9fa] dark:hover:bg-slate-800/40 transition-colors h-full"
            >
              <p className="text-[11px] text-[#006621] dark:text-emerald-400 truncate">
                Sponsored Link · {getAdHost(sponsoredAd.destinationUrl)}
              </p>
              <h3 className="text-sm font-semibold text-[#1a0dab] dark:text-blue-400 group-hover:underline line-clamp-1 mt-0.5">
                {sponsoredAd.title}
              </h3>
              {sponsoredAd.description && (
                <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-1 leading-relaxed">
                  {sponsoredAd.description}
                </p>
              )}
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1a73e8] dark:text-blue-400 mt-2">
                <span>{sponsoredAd.callToAction || 'Buka Tautan'}</span>
                <ExternalLink className="w-3 h-3" />
              </span>
            </a>
          </LazyAdSlot>
        )}
      </div>

      {primaryAd?.id && (
        <AdByShortlinkuFooter
          ad={primaryAd}
          onStopSeeingAd={(target) => onReport(target)}
          compact
        />
      )}
    </div>
  );
}

/**
 * Dedicated Google AdSense Outstream Video Ad Player:
 * - Auto-plays when scrolled into view
 * - Full playback to completion (no forced loop) with duration readout & end state
 * - Audible playback support (unmuted when browser allows / on user gesture, plus prominent sound toggle & native controls)
 * - Random close delay unlock (3-6s) and report affordance
 * - Logs clicks ONLY on advertiser CTA/title link (never on play/pause/volume interactions)
 */
function AdSenseVideoPlayerCard({
  ad,
  sourcePath,
  hasMultiple,
  onPrev,
  onNext,
  onClose,
  onReport,
  onPlayingChange,
}: {
  ad: any;
  sourcePath: string;
  hasMultiple?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onClose: () => void;
  onReport: (ad: any) => void;
  onPlayingChange?: (playing: boolean) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const [muted, setMuted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasEnded, setHasEnded] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  // Reveal close button after a randomized 3 to 6 second delay
  const [closeWaitSeconds] = useState<number>(() => Math.floor(Math.random() * 4) + 3);
  const [remainingClose, setRemainingClose] = useState<number>(closeWaitSeconds);

  const host = getAdHost(ad.destinationUrl);
  const hasPlayableVideo = Boolean(ad.videoUrl && String(ad.videoUrl).trim()) && !videoFailed;

  useEffect(() => {
    setVideoFailed(false);
    setHasEnded(false);
    setCurrentTime(0);
    setDuration(0);
  }, [ad?.id, ad?.videoUrl]);

  useEffect(() => {
    if (remainingClose <= 0) return;
    const tid = window.setTimeout(() => setRemainingClose((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(tid);
  }, [remainingClose]);

  // Attempt audible autoplay first; if blocked by browser autoplay policy, fall back to muted autoplay with clear unmute button
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !hasPlayableVideo) return;
    let cancelled = false;

    const tryAutoPlay = async () => {
      try {
        vid.muted = false;
        setMuted(false);
        await vid.play();
      } catch {
        if (cancelled) return;
        try {
          vid.muted = true;
          setMuted(true);
          await vid.play();
        } catch {
          // User can tap play manually
        }
      }
    };

    void tryAutoPlay();
    return () => {
      cancelled = true;
    };
  }, [ad?.id, ad?.videoUrl, hasPlayableVideo]);

  useEffect(() => {
    onPlayingChange?.(isPlaying && !hasEnded);
  }, [isPlaying, hasEnded, onPlayingChange]);

  const toggleAudio = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const nextMuted = !muted;
    vid.muted = nextMuted;
    if (!nextMuted) {
      vid.volume = 1;
      if (vid.paused && !hasEnded) {
        void vid.play().catch(() => {});
      }
    }
    setMuted(nextMuted);
  };

  const replayVideo = () => {
    const vid = videoRef.current;
    if (!vid) return;
    setHasEnded(false);
    vid.currentTime = 0;
    vid.muted = false;
    setMuted(false);
    void vid.play().catch(() => {});
  };

  const progressPct = duration > 0 ? Math.min(100, Math.round((currentTime / duration) * 100)) : 0;

  return (
    <div className="bg-white dark:bg-slate-900 border border-[#dadce0] dark:border-slate-800 rounded-lg overflow-hidden">
      {/* AdSense Top Utility Row */}
      <div className="flex items-center justify-between gap-2 px-3 py-1 bg-[#f8f9fa] dark:bg-slate-950/60 border-b border-[#eceff1] dark:border-slate-800/80">
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <Film className="w-3.5 h-3.5 text-[#1a73e8]" />
          <span className="font-semibold text-slate-600 dark:text-slate-300">Video Iklan</span>
          <span aria-hidden="true">·</span>
          <span>Shortlinku Ads</span>
          {duration > 0 && (
            <span className="font-mono tabular-nums text-[10px] text-slate-400 ml-1">
              ({formatVideoTime(currentTime)} / {formatVideoTime(duration)})
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {hasMultiple && onPrev && onNext && (
            <>
              <button
                type="button"
                onClick={onPrev}
                className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 cursor-pointer"
                title="Video iklan sebelumnya"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onNext}
                className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 cursor-pointer"
                title="Video iklan berikutnya"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onReport(ad)}
            className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-[#00aecd] hover:text-amber-600 cursor-pointer"
            title="Laporkan video iklan"
            aria-label="Laporkan video iklan"
          >
            <Info className="w-3.5 h-3.5" />
          </button>
          {remainingClose > 0 ? (
            <span className="px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-[10px] font-mono text-slate-600 dark:text-slate-300 tabular-nums">
              Tutup {remainingClose}s
            </span>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
              title="Tutup video iklan"
              aria-label="Tutup video iklan"
            >
              <span>Tutup</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Video Canvas */}
      <div className="relative bg-black">
        {hasPlayableVideo ? (
          <>
            <video
              ref={videoRef}
              src={ad.videoUrl}
              poster={ad.imageUrl || undefined}
              controls
              playsInline
              preload="auto"
              onPlay={() => {
                setIsPlaying(true);
                setHasEnded(false);
              }}
              onPause={() => setIsPlaying(false)}
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
              onVolumeChange={(e) => setMuted(e.currentTarget.muted || e.currentTarget.volume === 0)}
              onEnded={() => {
                setIsPlaying(false);
                setHasEnded(true);
              }}
              onError={() => setVideoFailed(true)}
              className="w-full aspect-video max-h-[340px] object-contain bg-black"
            />

            {/* Floating Audio Toggle & Clickable Advertiser Pill inside Video Frame */}
            {!hasEnded && (
              <>
                <button
                  type="button"
                  onClick={toggleAudio}
                  className={`absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold shadow-sm cursor-pointer transition-colors ${
                    muted
                      ? 'bg-[#1a73e8] hover:bg-[#1557b0] text-white'
                      : 'bg-slate-900/75 hover:bg-slate-900 text-white'
                  }`}
                >
                  {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  <span>{muted ? 'Nyalakan Suara' : 'Suara Aktif'}</span>
                </button>
                <a
                  href={buildAdClickUrl(ad, sourcePath)}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  className="absolute bottom-12 right-3 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1a73e8]/95 hover:bg-[#1557b0] text-white text-[11px] font-semibold shadow-md transition-colors"
                >
                  <span>{ad.callToAction || 'Kunjungi Situs'}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </>
            )}

            {/* End-card when video completes playback */}
            {hasEnded && (
              <div className="absolute inset-0 bg-slate-950/80 flex flex-col items-center justify-center p-4 text-center text-white gap-3">
                <p className="text-xs font-medium text-slate-300">Video iklan selesai ditonton</p>
                <p className="text-sm font-bold max-w-md line-clamp-2">{ad.title}</p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={replayVideo}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/15 hover:bg-white/25 text-xs font-semibold text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Putar Ulang</span>
                  </button>
                  <a
                    href={buildAdClickUrl(ad, sourcePath)}
                    target="_blank"
                    rel="noopener noreferrer sponsored"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-xs font-semibold text-white"
                  >
                    <span>{ad.callToAction || 'Kunjungi Situs'}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  {hasMultiple && onNext && (
                    <button
                      type="button"
                      onClick={onNext}
                      className="inline-flex items-center gap-1 px-3.5 py-2 rounded-full bg-white/15 hover:bg-white/25 text-xs font-semibold text-white cursor-pointer"
                    >
                      <span>Video Berikutnya</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        ) : (
          <a
            href={buildAdClickUrl(ad, sourcePath)}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className="block relative group"
          >
            {ad.imageUrl ? (
              <img
                src={ad.imageUrl}
                alt={ad.title}
                referrerPolicy="no-referrer"
                className="w-full aspect-video max-h-[300px] object-cover opacity-90 group-hover:opacity-100 transition-opacity"
              />
            ) : (
              <div className="w-full h-52 bg-slate-900 flex items-center justify-center">
                <Film className="w-10 h-10 text-blue-400" />
              </div>
            )}
            <div className="absolute inset-0 bg-slate-950/30 flex items-center justify-center">
              <span className="w-12 h-12 rounded-full bg-[#1a73e8] text-white flex items-center justify-center shadow-lg">
                <Play className="w-5 h-5 fill-current ml-0.5" />
              </span>
            </div>
          </a>
        )}
      </div>

      {/* Slim Playback Progress Hairline */}
      {hasPlayableVideo && (
        <div className="w-full h-0.5 bg-slate-200 dark:bg-slate-800">
          <div className="h-full bg-[#1a73e8] transition-all duration-200" style={{ width: `${progressPct}%` }} />
        </div>
      )}

      {/* AdSense Video Companion Bar */}
      <div className="p-3 sm:px-4 sm:py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <a
          href={buildAdClickUrl(ad, sourcePath)}
          target="_blank"
          rel="noopener noreferrer sponsored"
          className="min-w-0 group flex-1"
        >
          <p className="text-sm font-semibold text-[#1a0dab] dark:text-blue-400 group-hover:underline line-clamp-1">
            {ad.title}
          </p>
          {ad.description && (
            <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-1 mt-0.5">
              {ad.description}
            </p>
          )}
          <p className="text-[11px] text-[#006621] dark:text-emerald-400 mt-0.5 truncate">{host}</p>
        </a>
        <a
          href={buildAdClickUrl(ad, sourcePath)}
          target="_blank"
          rel="noopener noreferrer sponsored"
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white text-xs font-semibold shrink-0 transition-colors"
        >
          <span>{ad.callToAction || 'Kunjungi'}</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      {ad?.id && (
        <AdByShortlinkuFooter
          ad={ad}
          onStopSeeingAd={(target) => onReport(target)}
          compact
        />
      )}
    </div>
  );
}

/**
 * Unobtrusive Google AdSense Vignette / Corner Pop-up Ad
 * Logs impression once rendered and click when opened.
 */
function AdSensePopupCard({
  ad,
  sourcePath,
  onReport,
  onDismiss,
}: {
  ad: any;
  sourcePath: string;
  onReport: (ad: any) => void;
  onDismiss: () => void;
}) {
  const loggedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!ad?.id || loggedIdRef.current === ad.id) return;
    loggedIdRef.current = ad.id;
    logMonetizedAdEvent(ad, 'impression', sourcePath);
  }, [ad, sourcePath]);

  return (
    <div className="fixed bottom-4 right-4 z-40 w-[calc(100vw-2rem)] max-w-xs sm:max-w-sm bg-white dark:bg-slate-900 border border-[#dadce0] dark:border-slate-700 rounded-lg shadow-xl overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1 bg-[#f8f9fa] dark:bg-slate-950 border-b border-[#eceff1] dark:border-slate-800">
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          <strong className="text-slate-600 dark:text-slate-300">Iklan Pop-up</strong> · Shortlinku
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onReport(ad)}
            className="p-1 text-[#00aecd] hover:text-amber-600 cursor-pointer"
            title="Laporkan Pop-up Iklan"
            aria-label="Laporkan Pop-up Iklan"
          >
            <Info className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="p-1 text-[#00aecd] hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Tutup Pop-up Iklan"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <a
        href={buildAdClickUrl(ad, sourcePath)}
        target="_blank"
        rel="noopener noreferrer sponsored"
        className="group flex items-center gap-3 p-3 hover:bg-[#f8f9fa] dark:hover:bg-slate-800/60 transition-colors"
      >
        {ad.imageUrl && (
          <img
            src={ad.imageUrl}
            alt={ad.title}
            referrerPolicy="no-referrer"
            className="w-14 h-14 rounded object-cover border border-slate-200 dark:border-slate-700 shrink-0"
          />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-[#1a0dab] dark:text-blue-400 group-hover:underline line-clamp-1">
            {ad.title}
          </p>
          {ad.description && (
            <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-1 mt-0.5">
              {ad.description}
            </p>
          )}
          <div className="flex items-center justify-between gap-2 mt-1">
            <span className="text-[10px] text-[#006621] dark:text-emerald-400 truncate">
              {getAdHost(ad.destinationUrl)}
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1a73e8] dark:text-blue-400 shrink-0">
              <span>{ad.callToAction || 'Buka'}</span>
              <ExternalLink className="w-3 h-3" />
            </span>
          </div>
        </div>
      </a>

      {ad?.id && (
        <AdByShortlinkuFooter
          ad={ad}
          onStopSeeingAd={(target) => onReport(target)}
          compact
        />
      )}
    </div>
  );
}

export function MonetizedGatePage({
  mode,
  slugOrCode,
  initialArticleSlug,
  onBackHome,
}: MonetizedGateProps) {
  const { platformSettings } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<any>(null);
  const [firestoreActiveAds, setFirestoreActiveAds] = useState<AdCampaign[]>([]);
  const [password, setPassword] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [unlockToken, setUnlockToken] = useState<string | null>(null);
  const [capturedReferrer] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    const utmSource = (params.get('utm_source') || params.get('ref') || '').trim();
    const docRef = document.referrer || '';
    if (docRef) {
      try {
        const refHost = new URL(docRef).hostname;
        if (refHost && refHost !== window.location.hostname) {
          return docRef;
        }
      } catch {
        // ignore invalid referrer
      }
    }
    if (!utmSource) return '';
    const cleanSource = utmSource.replace(/[^a-zA-Z0-9.-]/g, '').toLowerCase();
    if (!cleanSource) return '';
    const host = cleanSource.includes('.') ? cleanSource : `${cleanSource}.com`;
    return `https://${host}`;
  });

  const [countdown, setCountdown] = useState(15);
  const [redirecting, setRedirecting] = useState(false);
  const [highlightContinue, setHighlightContinue] = useState(false);
  const continueSectionRef = useRef<HTMLDivElement | null>(null);

  const [articles, setArticles] = useState<Article[]>(SEEDED_ARTICLES);
  const [selectedCategory, setSelectedCategory] = useState<'Semua' | ArticleCategory>('Semua');
  const [selectedArticleId, setSelectedArticleId] = useState<string>('');

  const [closedSlots, setClosedSlots] = useState<Record<string, boolean>>({});
  const [adBlockDetected, setAdBlockDetected] = useState(false);
  const [adBlockDismissed, setAdBlockDismissed] = useState(false);

  const [popupReady, setPopupReady] = useState(false);
  const [popupDismissed, setPopupDismissed] = useState(false);
  const [videoPlaying, setVideoPlaying] = useState(false);

  const [blockedCampaignIds, setBlockedCampaignIds] = useState<string[]>(() =>
    getLocalBlockedAdIds()
  );
  const [feedbackAd, setFeedbackAd] = useState<any>(null);
  const [feedbackStep, setFeedbackStep] = useState<AdFeedbackStep>('reasons');

  const sourcePath = `/${mode === 'direct' ? 'direct' : 's'}/${slugOrCode}`;

  // Simple ad-block detection using harmless bait element
  useEffect(() => {
    const bait = document.createElement('div');
    bait.className = 'adsbox ad-banner ad-unit pub_300x250';
    bait.style.position = 'absolute';
    bait.style.left = '-9999px';
    bait.style.top = '-9999px';
    bait.style.width = '10px';
    bait.style.height = '10px';
    bait.innerHTML = '&nbsp;';
    document.body.appendChild(bait);
    const tid = window.setTimeout(() => {
      try {
        const style = window.getComputedStyle(bait);
        const blocked =
          bait.offsetHeight === 0 ||
          bait.offsetParent === null ||
          style.display === 'none' ||
          style.visibility === 'hidden';
        if (blocked) setAdBlockDetected(true);
      } catch {
        // Ignore detection errors
      } finally {
        bait.remove();
      }
    }, 350);
    return () => {
      window.clearTimeout(tid);
      if (bait.parentNode) bait.parentNode.removeChild(bait);
    };
  }, []);

  useEffect(() => {
    let active = true;
    void fetchUserBlockedAdIds().then((ids) => {
      if (active && ids.length > 0) {
        setBlockedCampaignIds(ids);
      }
    });

    const endpoint =
      mode === 'direct'
        ? `/api/public/resolve-direct/${encodeURIComponent(slugOrCode)}`
        : `/api/public/resolve/${encodeURIComponent(slugOrCode)}`;

    const loadGate = async () => {
      const idToken = auth.currentUser
        ? await auth.currentUser.getIdToken().catch(() => '')
        : '';
      const headers: Record<string, string> = idToken
        ? { Authorization: `Bearer ${idToken}` }
        : {};
      return Promise.all([
        fetch(endpoint, { headers }).then(async (r) => ({
          ok: r.ok,
          data: await r.json().catch(() => ({})),
        })),
        fetchArticles(false).catch(() => SEEDED_ARTICLES),
        getDocs(query(collection(db, 'ad_campaigns'), where('status', '==', 'active')))
          .then((snap) => snap.docs.map((d) => d.data() as AdCampaign))
          .catch(() => [] as AdCampaign[]),
      ]);
    };

    void loadGate()
      .then(([{ ok, data }, fsArticles, fsAds]) => {
        if (!active) return;
        if (!ok || !data.found) {
          setError(data.error || 'Tautan tidak ditemukan atau telah kedaluwarsa.');
          return;
        }
        setMeta(data);
        setFirestoreActiveAds(Array.isArray(fsAds) ? fsAds : []);
        if (Array.isArray(data?.blockedCampaignIds) && data.blockedCampaignIds.length > 0) {
          const mergedIds = mergeBlockedIdsIntoLocal(data.blockedCampaignIds);
          setBlockedCampaignIds(mergedIds);
        }

        const mergedMap = new Map<string, Article>();
        for (const seed of SEEDED_ARTICLES) {
          mergedMap.set(seed.id, seed);
        }
        for (const fa of fsArticles) {
          if (!fa?.id) continue;
          const seedFallback = SEEDED_ARTICLES.find((s) => s.id === fa.id || s.slug === fa.slug);
          mergedMap.set(fa.id, {
            ...fa,
            imageUrl: fa.imageUrl || seedFallback?.imageUrl || '',
          });
        }
        const srvArticles: Article[] = Array.isArray(data.articles) ? data.articles : [];
        for (const sa of srvArticles) {
          if (!sa?.id) continue;
          const seedFallback = SEEDED_ARTICLES.find((s) => s.id === sa.id || s.slug === sa.slug);
          mergedMap.set(sa.id, {
            ...sa,
            imageUrl: sa.imageUrl || seedFallback?.imageUrl || '',
          });
        }

        const list = Array.from(mergedMap.values()).filter((a) => a.status === 'published');
        setArticles(list);
        if (list.length > 0) {
          let chosen: Article | undefined;
          if (initialArticleSlug) {
            const norm = slugifyText(initialArticleSlug);
            chosen = list.find(
              (a) =>
                getArticleUrlSlug(a) === norm ||
                slugifyText(a.slug || '') === norm ||
                a.id === initialArticleSlug
            );
          }
          if (!chosen) {
            const randomIdx = Math.floor(Math.random() * list.length);
            chosen = list[randomIdx];
          }
          setSelectedArticleId(chosen.id);
        }
      })
      .catch(() => {
        if (active) setError('Gagal memeriksa keamanan tautan.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [mode, slugOrCode, initialArticleSlug]);

  const needsPassword = Boolean(meta?.hasPassword && !unlockToken);

  // Show unobtrusive pop-up ad after a brief 4s dwell
  useEffect(() => {
    if (loading || error || !meta || needsPassword) return;
    const tid = window.setTimeout(() => setPopupReady(true), 4000);
    return () => window.clearTimeout(tid);
  }, [loading, error, meta, needsPassword]);

  useEffect(() => {
    if (loading || error || !meta || needsPassword) return;
    if (countdown <= 0) return;
    const timer = window.setTimeout(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [loading, error, meta, needsPassword, countdown]);

  const scrollToContinueButton = () => {
    if (countdown > 0) return;
    continueSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightContinue(true);
    window.setTimeout(() => setHighlightContinue(false), 2400);
  };

  const handleVerifyPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    try {
      const resp = await fetch(`/api/public/verify-password/${encodeURIComponent(slugOrCode)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.verified) {
        setPwError(data.error || 'Kata sandi salah.');
        return;
      }
      setUnlockToken(data.token);
    } catch {
      setPwError('Gagal memverifikasi kata sandi.');
    }
  };

  const handleContinue = async () => {
    if (countdown > 0 || redirecting) return;
    setRedirecting(true);
    try {
      const endpoint =
        mode === 'direct'
          ? `/api/public/complete-direct/${encodeURIComponent(slugOrCode)}`
          : `/api/public/complete-visit/${encodeURIComponent(slugOrCode)}`;
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          unlockToken,
          originalReferrer: capturedReferrer || undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.destinationUrl) {
        setError(data.error || 'Gagal mengarahkan ke URL tujuan.');
        setRedirecting(false);
        return;
      }
      window.location.href = data.destinationUrl;
    } catch {
      setError('Terjadi gangguan jaringan saat mengarahkan tautan.');
      setRedirecting(false);
    }
  };

  const filteredArticles = useMemo(
    () => articles.filter((a) => selectedCategory === 'Semua' || a.category === selectedCategory),
    [articles, selectedCategory]
  );

  const activeArticle = useMemo(() => {
    return (
      filteredArticles.find((a) => a.id === selectedArticleId) ||
      filteredArticles[0] ||
      articles[0] ||
      SEEDED_ARTICLES[0]
    );
  }, [filteredArticles, selectedArticleId, articles]);

  // Transition browser URL cleanly from /go/xxxx or /direct-go/xxxx to /artikel/judul-artikel
  useEffect(() => {
    if (loading || error || !meta || needsPassword || !activeArticle) return;
    const targetArticlePath = getArticlePath(activeArticle);
    if (window.location.pathname !== targetArticlePath) {
      window.history.replaceState(
        {
          ...(window.history.state && typeof window.history.state === 'object' ? window.history.state : {}),
          monetizedGate: { mode, slugOrCode },
        },
        '',
        targetArticlePath
      );
    }
    const siteName = (platformSettings?.siteName || 'Shortlinku').trim();
    document.title = `${activeArticle.title} — ${siteName}`;
  }, [loading, error, meta, needsPassword, activeArticle, mode, slugOrCode, platformSettings?.siteName]);

  const articleParagraphs = useMemo(() => {
    return String(activeArticle?.content || '')
      .split(/\n\s*\n/)
      .filter(Boolean);
  }, [activeArticle?.content]);

  const articleSplitIdx = articleParagraphs.length >= 3 ? 2 : 1;
  const articleIntroParagraphs = articleParagraphs.slice(0, articleSplitIdx);
  const articleRestParagraphs = articleParagraphs.slice(articleSplitIdx);

  // Merge active ads from Server API + Firestore Advertiser (excluding ads blocked by this user)
  const allActiveAds = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const blockedSet = new Set(blockedCampaignIds);
    const merged = new Map<string, any>();

    const serverAds = Array.isArray(meta?.ads) ? meta.ads : [];
    for (const ad of serverAds) {
      if (ad?.id && !blockedSet.has(String(ad.id))) {
        merged.set(ad.id, ad);
      }
    }
    for (const ad of firestoreActiveAds) {
      if (!ad?.id || ad.status !== 'active') continue;
      if (blockedSet.has(String(ad.id))) continue;
      if (Number(ad.totalBudget || 0) > 0 && Number(ad.spentBudget || 0) >= Number(ad.totalBudget)) continue;
      if (ad.startDate && String(ad.startDate).slice(0, 10) > todayIso) continue;
      if (ad.endDate && String(ad.endDate).slice(0, 10) < todayIso) continue;
      const existing = merged.get(ad.id);
      merged.set(ad.id, {
        ...existing,
        id: ad.id,
        advertiserId: ad.advertiserId || existing?.advertiserId,
        advertiserName: existing?.advertiserName || ad.advertiserName,
        advertiserUsername: existing?.advertiserUsername || ad.advertiserUsername,
        advertiserCountry: existing?.advertiserCountry || ad.advertiserCountry,
        advertiserVerified: existing?.advertiserVerified ?? ad.advertiserVerified,
        title: ad.title,
        description: ad.description || '',
        callToAction: ad.callToAction || 'Kunjungi',
        destinationUrl: ad.destinationUrl,
        imageUrl: ad.imageUrl || existing?.imageUrl || '',
        videoUrl: ad.videoUrl || existing?.videoUrl || '',
        adType: ad.adType || 'banner',
        bannerSize: ad.bannerSize || 'responsive',
        geoTargetingMode: ad.geoTargetingMode,
        geoTargetCountries: ad.geoTargetCountries,
        targetCategories: ad.targetCategories,
        audienceSegments: ad.audienceSegments,
      });
    }

    return Array.from(merged.values()).sort((a, b) => {
      const aCustom = String(a.id).startsWith('cmp_sa_promo_') ? 1 : 0;
      const bCustom = String(b.id).startsWith('cmp_sa_promo_') ? 1 : 0;
      if (aCustom !== bCustom) return aCustom - bCustom;
      const rankA = AD_TYPE_ORDER[String(a.adType || 'banner')] ?? 50;
      const rankB = AD_TYPE_ORDER[String(b.adType || 'banner')] ?? 50;
      if (rankA !== rankB) return rankA - rankB;
      return String(a.id).localeCompare(String(b.id));
    });
  }, [meta?.ads, firestoreActiveAds, blockedCampaignIds]);

  // Strict per-format pools for the 6 requested AdSense formats:
  // Banner Ads, Video Ads, Pop-up Ads, Interstitial Ads, Text Ads, Sponsored Link
  const bannerPool = useMemo(() => {
    const primary = allActiveAds.filter((a) => ['banner', 'display'].includes(String(a.adType || 'banner')));
    return primary.length > 0 ? primary : allActiveAds;
  }, [allActiveAds]);

  const textPool = useMemo(() => {
    const primary = allActiveAds.filter((a) => String(a.adType || '') === 'text');
    if (primary.length > 0) return primary;
    const alt = allActiveAds.filter((a) => !['video', 'popup'].includes(String(a.adType || '')) && a.id !== bannerPool[0]?.id);
    return alt.length > 0 ? alt : [];
  }, [allActiveAds, bannerPool]);

  const sponsoredPool = useMemo(() => {
    const primary = allActiveAds.filter((a) => String(a.adType || '') === 'sponsored_link');
    if (primary.length > 0) return primary;
    const alt = allActiveAds.filter(
      (a) =>
        !['video', 'popup'].includes(String(a.adType || '')) &&
        a.id !== bannerPool[0]?.id &&
        a.id !== textPool[0]?.id
    );
    return alt.length > 0 ? alt : [];
  }, [allActiveAds, bannerPool, textPool]);

  const videoPool = useMemo(() => {
    const primary = allActiveAds.filter((a) => a.adType === 'video' || Boolean(a.videoUrl));
    if (primary.length <= 1) return primary;
    // Shuffle video pool once on load for random ad selection from advertiser database
    const copy = [...primary];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }, [allActiveAds]);

  const interstitialPool = useMemo(() => {
    const primary = allActiveAds.filter((a) => String(a.adType || '') === 'interstitial');
    if (primary.length > 0) return primary;
    const alt = allActiveAds.filter(
      (a) =>
        ['display', 'banner'].includes(String(a.adType || '')) &&
        a.id !== bannerPool[0]?.id
    );
    return alt.length > 0 ? alt : [];
  }, [allActiveAds, bannerPool]);

  const popupPool = useMemo(() => {
    const primary = allActiveAds.filter((a) => a.adType === 'popup');
    if (primary.length > 0) return primary;
    const alt = allActiveAds.filter(
      (a) => a.id !== bannerPool[0]?.id && a.id !== interstitialPool[0]?.id
    );
    return alt.length > 0 ? alt : [];
  }, [allActiveAds, bannerPool, interstitialPool]);

  const bannerRotator = useAdRotation(bannerPool, 9000);
  const textRotator = useAdRotation(textPool, 8500);
  const sponsoredRotator = useAdRotation(sponsoredPool, 8500);
  // Pause video rotation while video is actively playing so visitor can watch it to completion
  const videoRotator = useAdRotation(videoPool, 30000, videoPlaying);
  const interstitialRotator = useAdRotation(interstitialPool, 10000);
  const popupRotator = useAdRotation(popupPool, 12000);

  const closeSlot = (slotKey: string) => {
    setClosedSlots((prev) => ({ ...prev, [slotKey]: true }));
  };

  const openReportModal = (ad: any, step: AdFeedbackStep = 'reasons') => {
    if (!ad) return;
    setFeedbackAd(ad);
    setFeedbackStep(step);
  };

  const progressPct = Math.round(((15 - countdown) / 15) * 100);

  return (
    <div className="sl-app-shell min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="sl-navbar bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3 sticky top-0 z-30 shadow-xs">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
          <BrandMark onClick={onBackHome} />
          <div className="flex items-center gap-2 sm:gap-3">
            {needsPassword ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-slate-500 dark:text-slate-400">
                <Lock className="w-3.5 h-3.5" />
                <span>Terkunci</span>
              </span>
            ) : (
              <button
                type="button"
                disabled={countdown > 0}
                onClick={scrollToContinueButton}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all whitespace-nowrap ${
                  countdown > 0
                    ? 'bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 cursor-wait'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shadow-xs'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>{countdown > 0 ? `${countdown} detik` : 'Scroll ke Lanjutkan'}</span>
                {countdown === 0 && <ArrowDown className="w-3.5 h-3.5" />}
              </button>
            )}
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="w-4 h-4" />
              Protected Redirect
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-3.5 sm:px-6 py-5 sm:py-7 space-y-6">
        {adBlockDetected && !adBlockDismissed && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-3.5 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Ad-Blocker Terdeteksi di Peramban Anda</p>
                <p className="mt-0.5 text-amber-800 dark:text-amber-300 leading-relaxed">
                  Mohon pertimbangkan untuk menonaktifkan Ad-Blocker pada Shortlinku agar kreator dan publisher tetap mendapatkan dukungan penghasilan dari tayangan iklan yang aman.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAdBlockDismissed(true)}
              className="p-1 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 rounded cursor-pointer shrink-0"
              aria-label="Tutup pesan ad-blocker"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {loading && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-300">Memeriksa integritas dan keamanan tautan...</p>
          </div>
        )}

        {!loading && error && (
          <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 rounded-xl p-8 text-center space-y-4">
            <AlertCircle className="w-10 h-10 text-red-600 mx-auto" />
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">Tautan Tidak Tersedia</h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">{error}</p>
            <button
              type="button"
              onClick={onBackHome}
              className="px-5 py-2.5 bg-slate-900 dark:bg-blue-700 text-white text-sm font-medium rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Kembali ke Beranda
            </button>
          </div>
        )}

        {!loading && !error && meta && (
          <>
            {needsPassword ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-4 max-w-lg mx-auto">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {mode === 'direct' ? 'Direct Link Monetization' : 'Shortlinku Safelink'} · /{slugOrCode}
                </p>
                <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                  <Lock className="w-4 h-4 text-blue-600" />
                  <span>Tautan ini dilindungi kata sandi</span>
                </div>
                <form onSubmit={handleVerifyPassword} className="space-y-4">
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi tautan"
                    className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {pwError && <p className="text-xs text-red-600">{pwError}</p>}
                  <button
                    type="submit"
                    className="px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    Buka Tautan
                  </button>
                </form>
              </div>
            ) : (
              <>
                {/* Top Timer Card */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3 shadow-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {mode === 'direct' ? 'Direct Link Monetisasi' : 'Safelink Monetisasi'} · {meta.websiteName || meta.title || `/${slugOrCode}`}
                      </p>
                      <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                        {countdown > 0
                          ? `Menyiapkan tautan tujuan dalam ${countdown} detik...`
                          : 'Waktu tunggu selesai! Klik tombol waktu untuk langsung menuju tombol Lanjutkan.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={countdown > 0}
                      onClick={scrollToContinueButton}
                      className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-mono text-xs sm:text-sm font-bold tabular-nums shrink-0 transition-all w-full sm:w-auto ${
                        countdown > 0
                          ? 'bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 cursor-not-allowed'
                          : 'bg-gradient-to-r from-emerald-600 to-blue-600 hover:from-emerald-700 hover:to-blue-700 text-white shadow-md cursor-pointer'
                      }`}
                    >
                      <Clock className="w-4 h-4" />
                      <span>
                        {countdown > 0
                          ? `Tunggu (${countdown} Detik)`
                          : 'Waktu Habis (0s) · Ke Tombol Lanjutkan'}
                      </span>
                      {countdown === 0 && <ArrowDown className="w-4 h-4" />}
                    </button>
                  </div>
                  <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-700 ${countdown === 0 ? 'bg-emerald-600' : 'bg-blue-700'}`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>

                {/* 1. BANNER ADS (Google AdSense Top Leaderboard Style) */}
                {bannerRotator.currentAd && !closedSlots.top_banner && (
                  <LazyAdSlot slotKey="top_banner" ad={bannerRotator.currentAd} sourcePath={sourcePath} minHeightClass="min-h-[96px]">
                    <AdSenseFrame
                      ad={bannerRotator.currentAd}
                      label="Iklan Banner"
                      progressPct={bannerRotator.progressPct}
                      hasMultiple={bannerRotator.total > 1}
                      onPrev={bannerRotator.prevAd}
                      onNext={bannerRotator.nextAd}
                      onClose={() => closeSlot('top_banner')}
                      onReport={openReportModal}
                    >
                      <AdSenseBannerContent ad={bannerRotator.currentAd} sourcePath={sourcePath} />
                    </AdSenseFrame>
                  </LazyAdSlot>
                )}

                {/* Article Category Selector */}
                <div className="flex flex-wrap items-center gap-2">
                  {(['Semua', ...ARTICLE_CATEGORIES] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setSelectedCategory(cat);
                        const pool = articles.filter((a) => cat === 'Semua' || a.category === cat);
                        if (pool.length > 0) {
                          const randomPick = pool[Math.floor(Math.random() * pool.length)];
                          setSelectedArticleId(randomPick.id);
                        }
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                        selectedCategory === cat
                          ? 'bg-slate-900 dark:bg-blue-700 border-slate-900 dark:border-blue-700 text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                {/* Main Article with In-Article Text Ads & Sponsored Links */}
                {activeArticle && (
                  <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                    {activeArticle.imageUrl && (
                      <div className="aspect-[16/9] max-h-[360px] w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <img
                          src={activeArticle.imageUrl}
                          alt={activeArticle.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}

                    <div className="p-5 sm:p-8 space-y-4">
                      {/* Tombol Waktu langsung di atas Judul Artikel */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                        <button
                          type="button"
                          disabled={countdown > 0}
                          onClick={scrollToContinueButton}
                          className={`inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl font-mono text-xs font-bold tabular-nums transition-all ${
                            countdown > 0
                              ? 'bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 cursor-wait'
                              : 'bg-gradient-to-r from-emerald-600 to-blue-600 hover:from-emerald-700 hover:to-blue-700 text-white shadow-sm cursor-pointer'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {countdown > 0
                              ? `Tunggu ${countdown} detik`
                              : 'Waktu Selesai (0s) · Menuju Tombol Lanjutkan'}
                          </span>
                          {countdown === 0 && <ArrowDown className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          {getArticlePath(activeArticle)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-bold uppercase tracking-wide text-blue-700 dark:text-blue-400">
                          {activeArticle.category}
                        </span>
                        <span>·</span>
                        <span>{activeArticle.authorName || 'Tim Redaksi'}</span>
                        <span>·</span>
                        <span>
                          {new Date(activeArticle.createdAt || Date.now()).toLocaleDateString('id-ID', {
                            day: 'numeric',
                            month: 'long',
                            year: 'numeric',
                          })}
                        </span>
                      </div>

                      <h1 className="text-xl sm:text-3xl font-extrabold text-slate-900 dark:text-white leading-tight">
                        {activeArticle.title}
                      </h1>

                      {activeArticle.excerpt && (
                        <p className="text-sm sm:text-base font-medium text-slate-700 dark:text-slate-200 border-b border-slate-100 dark:border-slate-800 pb-4">
                          {activeArticle.excerpt}
                        </p>
                      )}

                      <div className="space-y-4 text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed">
                        {articleIntroParagraphs.map((para, i) => (
                          <p key={`intro-${i}`}>{para}</p>
                        ))}
                      </div>

                      {/* 2 & 3. TEXT ADS & SPONSORED LINK (Google AdSense In-Article Text Unit) */}
                      {(textRotator.currentAd || sponsoredRotator.currentAd) && !closedSlots.text_sponsored_unit && (
                        <AdSenseTextAndSponsoredUnit
                          textAd={textRotator.currentAd}
                          sponsoredAd={sponsoredRotator.currentAd}
                          sourcePath={sourcePath}
                          onReport={openReportModal}
                          onClose={() => closeSlot('text_sponsored_unit')}
                        />
                      )}

                      {articleRestParagraphs.length > 0 && (
                        <div className="space-y-4 text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed">
                          {articleRestParagraphs.map((para, i) => (
                            <p key={`rest-${i}`}>{para}</p>
                          ))}
                        </div>
                      )}
                    </div>
                  </article>
                )}

                {/* 4. VIDEO ADS (Dedicated Google AdSense Outstream Video Ad: audible, plays until completion) */}
                {videoRotator.currentAd && !closedSlots.video_slot && (
                  <LazyAdSlot
                    slotKey="video_slot"
                    ad={videoRotator.currentAd}
                    sourcePath={sourcePath}
                    minHeightClass="min-h-[240px]"
                  >
                    <AdSenseVideoPlayerCard
                      ad={videoRotator.currentAd}
                      sourcePath={sourcePath}
                      hasMultiple={videoRotator.total > 1}
                      onPrev={videoRotator.prevAd}
                      onNext={videoRotator.nextAd}
                      onClose={() => closeSlot('video_slot')}
                      onReport={openReportModal}
                      onPlayingChange={setVideoPlaying}
                    />
                  </LazyAdSlot>
                )}

                {/* 5. INTERSTITIAL ADS (Google AdSense Responsive Display Interstitial before Continue CTA) */}
                {interstitialRotator.currentAd && !closedSlots.interstitial_slot && (
                  <LazyAdSlot
                    slotKey="interstitial_slot"
                    ad={interstitialRotator.currentAd}
                    sourcePath={sourcePath}
                    minHeightClass="min-h-[180px]"
                  >
                    <AdSenseFrame
                      ad={interstitialRotator.currentAd}
                      label="Iklan Interstitial"
                      progressPct={interstitialRotator.progressPct}
                      hasMultiple={interstitialRotator.total > 1}
                      onPrev={interstitialRotator.prevAd}
                      onNext={interstitialRotator.nextAd}
                      onClose={() => closeSlot('interstitial_slot')}
                      onReport={openReportModal}
                    >
                      <AdSenseInterstitialContent
                        ad={interstitialRotator.currentAd}
                        sourcePath={sourcePath}
                      />
                    </AdSenseFrame>
                  </LazyAdSlot>
                )}

                {/* CTA: Responsive Lanjutkan & Beralih ke Website Publisher */}
                <section
                  ref={continueSectionRef}
                  className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col items-center text-center gap-3 transition-all ${
                    highlightContinue
                      ? 'ring-4 ring-emerald-400/70 bg-emerald-50/50 dark:bg-emerald-950/30'
                      : ''
                  }`}
                >
                  <button
                    type="button"
                    disabled={countdown > 0 || redirecting}
                    onClick={handleContinue}
                    className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3.5 sm:px-8 sm:py-4 rounded-xl text-xs sm:text-sm font-bold transition-all text-center shadow-sm ${
                      countdown > 0 || redirecting
                        ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                        : 'bg-gradient-to-r from-blue-700 to-blue-600 hover:from-blue-800 hover:to-blue-700 text-white cursor-pointer shadow-md'
                    }`}
                  >
                    <span>
                      {redirecting
                        ? 'Mengalihkan ke Website Publisher...'
                        : countdown > 0
                        ? `Mohon Tunggu (${countdown} detik)`
                        : 'Lanjutkan & Beralih ke Website Publisher'}
                    </span>
                    {countdown === 0 && !redirecting && <ArrowRight className="w-4 h-4 shrink-0" />}
                  </button>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tidak ada kewajiban mengklik iklan untuk melanjutkan ke website tujuan.
                  </p>
                </section>

                {/* Related Articles */}
                {filteredArticles.length > 1 && (
                  <section className="space-y-3">
                    <h2 className="text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-blue-600" />
                      <span>Artikel Menarik Lainnya</span>
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {filteredArticles
                        .filter((a) => a.id !== activeArticle?.id)
                        .slice(0, 3)
                        .map((item) => (
                          <a
                            key={item.id}
                            href={getArticlePath(item)}
                            onClick={(e) => {
                              e.preventDefault();
                              setSelectedArticleId(item.id);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 rounded-xl overflow-hidden cursor-pointer transition-colors block"
                          >
                            {item.imageUrl && (
                              <img src={item.imageUrl} alt={item.title} className="w-full h-24 object-cover" />
                            )}
                            <div className="p-3 space-y-1">
                              <span className="text-[10px] font-bold uppercase text-blue-700 dark:text-blue-400">
                                {item.category}
                              </span>
                              <p className="text-xs font-bold text-slate-900 dark:text-white line-clamp-2">
                                {item.title}
                              </p>
                            </div>
                          </a>
                        ))}
                    </div>
                  </section>
                )}
              </>
            )}
          </>
        )}
      </main>

      {/* 6. POP-UP ADS (Google AdSense Vignette Corner Pop-up, appears after brief dwell) */}
      {popupRotator.currentAd && popupReady && !popupDismissed && !needsPassword && (
        <AdSensePopupCard
          ad={popupRotator.currentAd}
          sourcePath={sourcePath}
          onReport={openReportModal}
          onDismiss={() => setPopupDismissed(true)}
        />
      )}

      {/* Ad Choice / Stop Seeing This Ad / Why This Ad Flow Modal */}
      <AdFeedbackFlowModal
        ad={feedbackAd}
        initialStep={feedbackStep}
        onClose={() => setFeedbackAd(null)}
        onAdBlocked={(campaignId) => {
          setBlockedCampaignIds((prev) => Array.from(new Set([...prev, campaignId])));
        }}
      />
    </div>
  );
}
