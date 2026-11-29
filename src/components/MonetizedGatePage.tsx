import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  ExternalLink,
  AlertCircle,
  ArrowRight,
  BookOpen,
  Play,
  Film,
  Info,
  X,
  ShieldAlert,
  Volume2,
  VolumeX,
  RotateCcw,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from './BrandMark';
import { ARTICLE_CATEGORIES, SEEDED_ARTICLES } from '../lib/articleSeeds';
import { fetchArticles } from '../lib/dbService';
import { getArticlePath, getArticleUrlSlug, slugifyText } from '../lib/slugs';
import { AdByShortlinkuFooter, AdFeedbackFlowModal, AdFeedbackStep } from './AdChoiceMenuModal';
import { fetchUserBlockedAdIds, getLocalBlockedAdIds, mergeBlockedIdsIntoLocal } from '../lib/adFeedback';
import { Article, ArticleCategory } from '../types';

interface MonetizedGateProps {
  mode: 'short' | 'direct';
  slugOrCode: string;
  initialArticleSlug?: string;
  onBackHome: () => void;
}

type GateSlotPosition = 'slot_1_top' | 'slot_2_mid' | 'slot_3_pre_cta' | 'slot_4_post_cta';

interface AdSourceConfig {
  adsenseGlobalEnabled: boolean;
  adSourcePriority: 'shortlinku_first' | 'google_first' | 'shortlinku_only' | 'google_only';
  googleReady: boolean;
  googleAdSensePublisherId?: string;
  googleAdSenseDefaultSlotId?: string;
  googleAdSenseVerified?: boolean;
}

function normalizeAdUrl(url?: string): string {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '#';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  return `https://${trimmed}`;
}

function buildAdClickUrl(ad: any, sourcePath: string, slotPosition: GateSlotPosition): string {
  const safeDest = normalizeAdUrl(ad?.destinationUrl);
  if (!ad?.id) return safeDest;
  const params = new URLSearchParams();
  if (sourcePath) params.set('source', sourcePath);
  if (ad.adType) params.set('adType', String(ad.adType));
  params.set('slot', slotPosition);
  if (ad.clickToken) params.set('token', String(ad.clickToken));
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

function logMonetizedImpression(
  ad: any,
  sourcePath: string,
  slotPosition: GateSlotPosition,
  viewMs: number
) {
  if (!ad?.id || !ad?.impressionToken) return;
  try {
    void fetch('/api/public/monetized-ad-event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        campaignId: ad.id,
        eventType: 'impression',
        adType: ad.adType || 'banner',
        sourcePath,
        slotPosition,
        impressionToken: ad.impressionToken,
        viewMs,
      }),
    }).catch(() => {});
  } catch {
    // Ignore transient network errors
  }
}

/**
 * Google AdSense Slot Renderer — renders official <ins class="adsbygoogle"> ONLY
 * when Admin has enabled and verified the Publisher ID & Slot ID.
 */
function GoogleAdSenseSlotCard({
  publisherId,
  slotId,
  slotPosition,
}: {
  publisherId: string;
  slotId: string;
  slotPosition: GateSlotPosition;
}) {
  const insRef = useRef<HTMLModElement | null>(null);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    if (!/^ca-pub-\d{10,20}$/.test(publisherId) || !slotId) return;
    const scriptId = 'shortlinku-google-adsense-sdk';
    let scriptEl = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!scriptEl) {
      scriptEl = document.createElement('script');
      scriptEl.id = scriptId;
      scriptEl.async = true;
      scriptEl.crossOrigin = 'anonymous';
      scriptEl.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(publisherId)}`;
      document.head.appendChild(scriptEl);
    }

    const pushAd = () => {
      try {
        const w = window as unknown as { adsbygoogle?: unknown[] };
        w.adsbygoogle = w.adsbygoogle || [];
        w.adsbygoogle.push({});
        setRendered(true);
      } catch {
        setRendered(false);
      }
    };

    const tid = window.setTimeout(pushAd, 150);
    return () => window.clearTimeout(tid);
  }, [publisherId, slotId, slotPosition]);

  return (
    <div className="bg-white dark:bg-slate-900 border border-[#dadce0] dark:border-slate-800 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-1 bg-[#f8f9fa] dark:bg-slate-950/60 border-b border-[#eceff1] dark:border-slate-800/80">
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          <strong className="text-slate-600 dark:text-slate-300">Iklan</strong> · Google AdSense
        </span>
        {!rendered && (
          <span className="text-[10px] text-slate-400 font-mono">Loading</span>
        )}
      </div>
      <div className="p-2 flex justify-center min-h-[90px]">
        <ins
          ref={insRef}
          className="adsbygoogle"
          style={{ display: 'block', width: '100%' }}
          data-ad-client={publisherId}
          data-ad-slot={slotId}
          data-ad-format="auto"
          data-full-width-responsive="true"
        />
      </div>
    </div>
  );
}

/**
 * Viewability-gated single-ad slot:
 * Fires 1 impression ONLY after >= 50% of the ad is continuously visible in the active tab for >= 1000ms.
 */
function ViewableAdSlot({
  slotPosition,
  ad,
  sourcePath,
  children,
}: {
  slotPosition: GateSlotPosition;
  ad: any;
  sourcePath: string;
  children: React.ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const firedKeyRef = useRef<Set<string>>(new Set());
  const inViewRef = useRef(false);

  useEffect(() => {
    const node = containerRef.current;
    if (!node || !ad?.id || !ad?.impressionToken) return;
    const dedupKey = `${slotPosition}:${ad.id}`;
    if (firedKeyRef.current.has(dedupKey)) return;

    let dwellTimer: number | null = null;
    let visibleStartAt = 0;

    const clearDwellTimer = () => {
      if (dwellTimer !== null) {
        window.clearTimeout(dwellTimer);
        dwellTimer = null;
      }
      visibleStartAt = 0;
    };

    const scheduleIfVisible = () => {
      if (firedKeyRef.current.has(dedupKey)) return;
      if (!inViewRef.current || document.visibilityState !== 'visible') {
        clearDwellTimer();
        return;
      }
      if (dwellTimer !== null) return;
      visibleStartAt = Date.now();
      dwellTimer = window.setTimeout(() => {
        dwellTimer = null;
        if (!inViewRef.current || document.visibilityState !== 'visible') return;
        if (firedKeyRef.current.has(dedupKey)) return;
        const elapsed = Math.max(1000, Date.now() - visibleStartAt);
        firedKeyRef.current.add(dedupKey);
        logMonetizedImpression(ad, sourcePath, slotPosition, elapsed);
      }, 1000);
    };

    const handleVisibility = () => {
      scheduleIfVisible();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          inViewRef.current = entry.isIntersecting && entry.intersectionRatio >= 0.5;
          scheduleIfVisible();
        },
        { threshold: [0, 0.5, 0.75] }
      );
      observer.observe(node);
    } else {
      inViewRef.current = true;
      scheduleIfVisible();
    }

    return () => {
      clearDwellTimer();
      document.removeEventListener('visibilitychange', handleVisibility);
      if (observer) observer.disconnect();
    };
  }, [ad, slotPosition, sourcePath]);

  return (
    <div ref={containerRef} data-slot-position={slotPosition} className="w-full">
      {children}
    </div>
  );
}

function SingleAdFrame({
  ad,
  label = 'Iklan',
  onClose,
  onReport,
  children,
}: {
  ad: any;
  label?: string;
  onClose: () => void;
  onReport: (ad: any) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="relative bg-white dark:bg-slate-900 border border-[#dadce0] dark:border-slate-800 rounded-xl overflow-hidden shadow-xs">
      <div className="flex items-center justify-between gap-2 px-3 py-1 bg-[#f8f9fa] dark:bg-slate-950/60 border-b border-[#eceff1] dark:border-slate-800/80">
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="font-semibold text-slate-600 dark:text-slate-300">{label}</span>
          <span aria-hidden="true">·</span>
          <span>Shortlinku Ads</span>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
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
    </div>
  );
}

function SingleDisplayAdContent({
  ad,
  sourcePath,
  slotPosition,
  featured = false,
}: {
  ad: any;
  sourcePath: string;
  slotPosition: GateSlotPosition;
  featured?: boolean;
}) {
  const [imgError, setImgError] = useState(false);
  const host = getAdHost(ad.destinationUrl);
  const clickUrl = buildAdClickUrl(ad, sourcePath, slotPosition);

  useEffect(() => {
    setImgError(false);
  }, [ad?.id, ad?.imageUrl]);

  if (featured) {
    return (
      <a
        href={clickUrl}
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
          <div className="w-full h-32 sm:h-40 bg-gradient-to-r from-[#1a73e8] to-[#0d47a1] text-white p-5 flex flex-col justify-center">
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
            <span>{ad.callToAction || 'Kunjungi'}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </span>
        </div>
      </a>
    );
  }

  return (
    <a
      href={clickUrl}
      target="_blank"
      rel="noopener noreferrer sponsored"
      className="group flex flex-col sm:flex-row sm:items-center gap-3 p-3 sm:px-4 sm:py-3 hover:bg-[#f8f9fa] dark:hover:bg-slate-800/40 transition-colors"
    >
      {ad.imageUrl && !imgError ? (
        <img
          src={ad.imageUrl}
          alt={ad.title}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full sm:w-44 h-24 sm:h-[78px] object-cover rounded-lg border border-slate-200 dark:border-slate-700 shrink-0"
        />
      ) : (
        <div className="w-full sm:w-44 h-20 sm:h-[78px] rounded-lg bg-[#1a73e8] text-white px-3 flex items-center justify-center text-center shrink-0">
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

      <span className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[38px] rounded-full bg-[#1a73e8] group-hover:bg-[#1557b0] text-white text-xs font-semibold shrink-0 self-start sm:self-center transition-colors">
        <span>{ad.callToAction || 'Kunjungi'}</span>
        <ExternalLink className="w-3 h-3" />
      </span>
    </a>
  );
}

function SingleVideoAdContent({
  ad,
  sourcePath,
  slotPosition,
  onClose,
  onReport,
}: {
  ad: any;
  sourcePath: string;
  slotPosition: GateSlotPosition;
  onClose: () => void;
  onReport: (ad: any) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const [muted, setMuted] = useState(true);
  const [hasEnded, setHasEnded] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const host = getAdHost(ad.destinationUrl);
  const clickUrl = buildAdClickUrl(ad, sourcePath, slotPosition);
  const hasPlayableVideo = Boolean(ad.videoUrl && String(ad.videoUrl).trim()) && !videoFailed;

  useEffect(() => {
    setVideoFailed(false);
    setHasEnded(false);
    setCurrentTime(0);
    setDuration(0);
  }, [ad?.id, ad?.videoUrl]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !hasPlayableVideo) return;
    vid.muted = true;
    setMuted(true);
    void vid.play().catch(() => {});
  }, [ad?.id, ad?.videoUrl, hasPlayableVideo]);

  const toggleAudio = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const nextMuted = !muted;
    vid.muted = nextMuted;
    if (!nextMuted) {
      vid.volume = 1;
      if (vid.paused && !hasEnded) void vid.play().catch(() => {});
    }
    setMuted(nextMuted);
  };

  const replayVideo = () => {
    const vid = videoRef.current;
    if (!vid) return;
    setHasEnded(false);
    vid.currentTime = 0;
    void vid.play().catch(() => {});
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-[#dadce0] dark:border-slate-800 rounded-xl overflow-hidden shadow-xs">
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
          <button
            type="button"
            onClick={() => onReport(ad)}
            className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-[#00aecd] hover:text-amber-600 cursor-pointer"
            title="Laporkan video iklan"
            aria-label="Laporkan video iklan"
          >
            <Info className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-[#00aecd] hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            title="Tutup video iklan"
            aria-label="Tutup video iklan"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="relative bg-black">
        {hasPlayableVideo ? (
          <>
            <video
              ref={videoRef}
              src={ad.videoUrl}
              poster={ad.imageUrl || undefined}
              controls
              playsInline
              preload="metadata"
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
              onVolumeChange={(e) => setMuted(e.currentTarget.muted || e.currentTarget.volume === 0)}
              onEnded={() => setHasEnded(true)}
              onError={() => setVideoFailed(true)}
              className="w-full aspect-video max-h-[320px] object-contain bg-black"
            />
            {!hasEnded && (
              <button
                type="button"
                onClick={toggleAudio}
                className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-900/75 hover:bg-slate-900 text-white shadow-sm cursor-pointer"
              >
                {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                <span>{muted ? 'Nyalakan Suara' : 'Suara Aktif'}</span>
              </button>
            )}
            {hasEnded && (
              <div className="absolute inset-0 bg-slate-950/80 flex flex-col items-center justify-center p-4 text-center text-white gap-3">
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
                    href={clickUrl}
                    target="_blank"
                    rel="noopener noreferrer sponsored"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-xs font-semibold text-white"
                  >
                    <span>{ad.callToAction || 'Kunjungi Situs'}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            )}
          </>
        ) : (
          <a
            href={clickUrl}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className="block relative group"
          >
            {ad.imageUrl ? (
              <img
                src={ad.imageUrl}
                alt={ad.title}
                referrerPolicy="no-referrer"
                className="w-full aspect-video max-h-[260px] object-cover opacity-90 group-hover:opacity-100 transition-opacity"
              />
            ) : (
              <div className="w-full h-44 bg-slate-900 flex items-center justify-center">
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

      <div className="p-3 sm:px-4 sm:py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <a
          href={clickUrl}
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
          href={clickUrl}
          target="_blank"
          rel="noopener noreferrer sponsored"
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[38px] rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white text-xs font-semibold shrink-0 transition-colors"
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

  const [redirecting, setRedirecting] = useState(false);

  const [articles, setArticles] = useState<Article[]>(SEEDED_ARTICLES);
  const [selectedCategory, setSelectedCategory] = useState<'Semua' | ArticleCategory>('Semua');
  const [selectedArticleId, setSelectedArticleId] = useState<string>('');

  const [closedSlots, setClosedSlots] = useState<Record<string, boolean>>({});
  const [adBlockDetected, setAdBlockDetected] = useState(false);
  const [adBlockDismissed, setAdBlockDismissed] = useState(false);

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
      ]);
    };

    void loadGate()
      .then(([{ ok, data }, fsArticles]) => {
        if (!active) return;
        if (!ok || !data.found) {
          setError(data.error || 'Tautan tidak ditemukan atau telah kedaluwarsa.');
          return;
        }
        setMeta(data);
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
    if (redirecting) return;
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
          gateSessionToken: meta?.gateSessionToken || undefined,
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

  // Transition browser URL cleanly to /artikel/judul-artikel without exposing target URL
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

  // Active real Advertiser campaigns returned by backend (filtered for user blocks)
  const allActiveAds = useMemo(() => {
    const blockedSet = new Set(blockedCampaignIds);
    const serverAds = Array.isArray(meta?.ads) ? meta.ads : [];
    return serverAds.filter((ad: any) => ad?.id && !blockedSet.has(String(ad.id)));
  }, [meta?.ads, blockedCampaignIds]);

  const adSourceConfig: AdSourceConfig = useMemo(() => {
    const srv = meta?.adSourceConfig;
    if (srv && typeof srv === 'object') {
      return {
        adsenseGlobalEnabled: Boolean(srv.adsenseGlobalEnabled),
        adSourcePriority: srv.adSourcePriority || 'shortlinku_first',
        googleReady: Boolean(srv.googleReady),
        googleAdSensePublisherId: srv.googleAdSensePublisherId || '',
        googleAdSenseDefaultSlotId: srv.googleAdSenseDefaultSlotId || '',
        googleAdSenseVerified: Boolean(srv.googleAdSenseVerified),
      };
    }
    const pubId = String(platformSettings?.googleAdSensePublisherId || '').trim();
    const slotId = String(platformSettings?.googleAdSenseDefaultSlotId || '').trim();
    const verified = Boolean(platformSettings?.googleAdSenseVerified);
    const globalEnabled = Boolean(platformSettings?.adsenseGlobalEnabled);
    return {
      adsenseGlobalEnabled: globalEnabled,
      adSourcePriority: platformSettings?.adSourcePriority || 'shortlinku_first',
      googleReady: globalEnabled && verified && /^ca-pub-\d{10,20}$/.test(pubId) && Boolean(slotId),
      googleAdSensePublisherId: pubId,
      googleAdSenseDefaultSlotId: slotId,
      googleAdSenseVerified: verified,
    };
  }, [meta?.adSourceConfig, platformSettings]);

  // Distribute up to 4 unique active campaigns cleanly across the 4 exact slots (max 1 ad per slot)
  const slotAssignments = useMemo(() => {
    const empty: Record<GateSlotPosition, any | null> = {
      slot_1_top: null,
      slot_2_mid: null,
      slot_3_pre_cta: null,
      slot_4_post_cta: null,
    };
    if (adSourceConfig.adSourcePriority === 'google_only') {
      return empty;
    }

    const usedIds = new Set<string>();
    const pickMatching = (preferredTypes: string[]) => {
      const match = allActiveAds.find(
        (ad: any) =>
          !usedIds.has(String(ad.id)) &&
          preferredTypes.includes(String(ad.adType || 'banner'))
      );
      if (match) {
        usedIds.add(String(match.id));
        return match;
      }
      const fallback = allActiveAds.find((ad: any) => !usedIds.has(String(ad.id)));
      if (fallback) {
        usedIds.add(String(fallback.id));
        return fallback;
      }
      return null;
    };

    empty.slot_1_top = pickMatching(['banner', 'display', 'image']);
    empty.slot_2_mid = pickMatching(['native', 'text', 'sponsored_link', 'banner']);
    empty.slot_3_pre_cta = pickMatching(['video', 'interstitial', 'display', 'banner']);
    empty.slot_4_post_cta = pickMatching(['banner', 'display', 'native', 'text', 'sponsored_link']);

    return empty;
  }, [allActiveAds, adSourceConfig.adSourcePriority]);

  const closeSlot = useCallback((slotKey: GateSlotPosition) => {
    setClosedSlots((prev) => ({ ...prev, [slotKey]: true }));
  }, []);

  const openReportModal = useCallback((ad: any, step: AdFeedbackStep = 'reasons') => {
    if (!ad) return;
    setFeedbackAd(ad);
    setFeedbackStep(step);
  }, []);

  const renderAdSlot = (slotPosition: GateSlotPosition, featured = false) => {
    if (closedSlots[slotPosition]) return null;

    const assignedAd = slotAssignments[slotPosition];
    const canShowGoogle =
      adSourceConfig.googleReady &&
      adSourceConfig.adSourcePriority !== 'shortlinku_only' &&
      Boolean(adSourceConfig.googleAdSensePublisherId) &&
      Boolean(adSourceConfig.googleAdSenseDefaultSlotId);

    const preferGoogleFirst =
      adSourceConfig.adSourcePriority === 'google_only' ||
      (adSourceConfig.adSourcePriority === 'google_first' && canShowGoogle);

    if (preferGoogleFirst && canShowGoogle) {
      return (
        <GoogleAdSenseSlotCard
          publisherId={adSourceConfig.googleAdSensePublisherId!}
          slotId={adSourceConfig.googleAdSenseDefaultSlotId!}
          slotPosition={slotPosition}
        />
      );
    }

    if (assignedAd) {
      const isVideo =
        String(assignedAd.adType || '') === 'video' || Boolean(assignedAd.videoUrl);
      return (
        <ViewableAdSlot
          slotPosition={slotPosition}
          ad={assignedAd}
          sourcePath={sourcePath}
        >
          {isVideo ? (
            <SingleVideoAdContent
              ad={assignedAd}
              sourcePath={sourcePath}
              slotPosition={slotPosition}
              onClose={() => closeSlot(slotPosition)}
              onReport={openReportModal}
            />
          ) : (
            <SingleAdFrame
              ad={assignedAd}
              label="Iklan"
              onClose={() => closeSlot(slotPosition)}
              onReport={openReportModal}
            >
              <SingleDisplayAdContent
                ad={assignedAd}
                sourcePath={sourcePath}
                slotPosition={slotPosition}
                featured={featured || String(assignedAd.adType || '') === 'interstitial'}
              />
            </SingleAdFrame>
          )}
        </ViewableAdSlot>
      );
    }

    if (canShowGoogle) {
      return (
        <GoogleAdSenseSlotCard
          publisherId={adSourceConfig.googleAdSensePublisherId!}
          slotId={adSourceConfig.googleAdSenseDefaultSlotId!}
          slotPosition={slotPosition}
        />
      );
    }

    // Collapse cleanly when unfilled (no empty placeholder gap)
    return null;
  };

  return (
    <div className="sl-app-shell min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Clean Top Navbar — zero destination URLs, zero timers, zero duplicate navigation */}
      <header className="sl-navbar bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3 sticky top-0 z-30">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
          <BrandMark onClick={onBackHome} />
          <div className="flex items-center gap-2">
            {needsPassword ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <Lock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Terkunci</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Protected Redirect</span>
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-3.5 sm:px-6 py-5 sm:py-7 space-y-5">
        {adBlockDetected && !adBlockDismissed && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-3.5 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Ad-Blocker Terdeteksi di Peramban Anda</p>
                <p className="mt-0.5 text-amber-800 dark:text-amber-300 leading-relaxed">
                  Mohon pertimbangkan untuk menonaktifkan Ad-Blocker agar kreator dan publisher tetap mendapatkan dukungan dari tayangan iklan yang aman.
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
            <p className="text-sm text-slate-600 dark:text-slate-300">Memeriksa keamanan tautan...</p>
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
                  {mode === 'direct' ? 'Direct Link Monetization' : 'Shortlinku Safelink'}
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
                {/* SLOT 1 (slot_1_top): Di ATAS Monetization Area 1 */}
                {renderAdSlot('slot_1_top')}

                {/* MONETIZATION AREA 1: Konten Artikel Edukasi & Informasi Ringkas (Tanpa Timer / URL Tujuan) */}
                <section aria-label="Area Konten Monetisasi" className="space-y-4">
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
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                          selectedCategory === cat
                            ? 'bg-slate-900 dark:bg-blue-700 border-slate-900 dark:border-blue-700 text-white'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>

                  {activeArticle && (
                    <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
                      {activeArticle.imageUrl && (
                        <div className="aspect-[16/9] max-h-[340px] w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <img
                            src={activeArticle.imageUrl}
                            alt={activeArticle.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}

                      <div className="p-5 sm:p-8 space-y-4">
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
                          {String(activeArticle.content || '')
                            .split(/\n\s*\n/)
                            .filter(Boolean)
                            .map((para, i) => (
                              <p key={`p-${i}`}>{para}</p>
                            ))}
                        </div>
                      </div>
                    </article>
                  )}
                </section>

                {/* SLOT 2 (slot_2_mid): Di BAWAH Monetization Area 1 */}
                {renderAdSlot('slot_2_mid')}

                {/* SLOT 3 (slot_3_pre_cta): Di ATAS Tombol CTA */}
                {renderAdSlot('slot_3_pre_cta', true)}

                {/* ONE CLEAN PRIMARY CTA BUTTON */}
                <section
                  aria-label="Lanjutkan ke Website Tujuan"
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col items-center text-center gap-2.5 shadow-xs"
                >
                  <button
                    type="button"
                    disabled={redirecting}
                    onClick={handleContinue}
                    className={`w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2.5 px-6 py-3.5 sm:px-9 rounded-xl text-sm sm:text-base font-bold transition-all shadow-sm ${
                      redirecting
                        ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-wait'
                        : 'bg-blue-700 hover:bg-blue-800 text-white cursor-pointer shadow-md'
                    }`}
                  >
                    <span>
                      {redirecting ? 'Mengalihkan...' : 'Lanjutkan ke Website Tujuan'}
                    </span>
                    {!redirecting && <ArrowRight className="w-4 h-4 shrink-0" />}
                  </button>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tautan telah diverifikasi aman. Tidak ada kewajiban mengklik iklan untuk melanjutkan.
                  </p>
                </section>

                {/* SLOT 4 (slot_4_post_cta): Di BAWAH Tombol CTA */}
                {renderAdSlot('slot_4_post_cta')}

                {/* Related Articles */}
                {filteredArticles.length > 1 && (
                  <section className="space-y-3 pt-2">
                    <h2 className="text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-blue-600" />
                      <span>Artikel Lainnya</span>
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
