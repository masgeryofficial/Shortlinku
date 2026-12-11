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
  Clock,
  CheckCircle2,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from './BrandMark';
import { ARTICLE_CATEGORIES, SEEDED_ARTICLES } from '../lib/articleSeeds';
import { fetchArticles } from '../lib/dbService';
import { getArticlePath, getArticleUrlSlug, slugifyText } from '../lib/slugs';
import { AdByShortlinkuFooter, AdFeedbackFlowModal, AdFeedbackStep } from './AdChoiceMenuModal';
import { fetchUserBlockedAdIds, getLocalBlockedAdIds, mergeBlockedIdsIntoLocal } from '../lib/adFeedback';
import {
  Article,
  ArticleCategory,
  DirectLinkAdFormatKey,
  DirectLinkAdSlotRule,
  DirectLinkAdSlotsConfig,
} from '../types';

interface MonetizedGateProps {
  mode: 'short' | 'direct';
  slugOrCode: string;
  initialArticleSlug?: string;
  onBackHome: () => void;
}

type GateSlotId =
  | 'slot_above_timer'
  | 'slot_below_timer'
  | 'slot_responsive_mid'
  | 'slot_in_article'
  | 'slot_native_companion'
  | 'slot_pre_cta'
  | 'slot_post_cta'
  | 'slot_in_feed'
  | 'slot_interstitial_overlay'
  | 'slot_popup_floating';

interface AdSourceConfig {
  adsenseGlobalEnabled: boolean;
  adSourcePriority: 'shortlinku_first' | 'google_first' | 'shortlinku_only' | 'google_only';
  googleReady: boolean;
  googleAdSensePublisherId?: string;
  googleAdSenseDefaultSlotId?: string;
  googleAdSenseVerified?: boolean;
}

interface SessionAdTracker {
  totalShown: number;
  bySlot: Record<string, number>;
  byFormat: Record<string, number>;
  byCampaign: Record<string, number>;
  lastFormatShownAt: Record<string, number>;
}

const SESSION_TRACKER_KEY = 'sl_direct_link_ad_mgr_v1';

const FALLBACK_SLOTS_CONFIG: DirectLinkAdSlotsConfig = {
  enabled: true,
  rotationStrategy: 'fair',
  allowFallbackFormat: true,
  preventInterstitialPopupOverlap: true,
  globalSessionCap: 10,
  interstitialTriggerDelaySeconds: 4,
  popupTriggerDelaySeconds: 7,
  timerSeconds: 5,
  formats: {
    display_banner: { enabled: true, label: 'Display / Banner Ads', description: '', maxPerSession: 4, cooldownSeconds: 15, priority: 1 },
    responsive: { enabled: true, label: 'Responsive Ads', description: '', maxPerSession: 3, cooldownSeconds: 20, priority: 2 },
    interstitial: { enabled: true, label: 'Interstitial Ads', description: '', maxPerSession: 1, cooldownSeconds: 180, priority: 3 },
    native: { enabled: true, label: 'Native Ads', description: '', maxPerSession: 3, cooldownSeconds: 20, priority: 4 },
    in_article: { enabled: true, label: 'In-Article Ads', description: '', maxPerSession: 2, cooldownSeconds: 30, priority: 5, minParagraphs: 3 },
    in_feed: { enabled: true, label: 'In-Feed Ads', description: '', maxPerSession: 2, cooldownSeconds: 30, priority: 6, feedInterval: 2 },
    popup: { enabled: true, label: 'Pop-Up Ads', description: '', maxPerSession: 1, cooldownSeconds: 240, priority: 7 },
  },
  slots: {
    slot_above_timer: { slotId: 'slot_above_timer', format: 'display_banner', label: 'Banner Atas Timer', positionLabel: 'Atas Timer', enabled: true, priority: 1, rotationMode: 'fair', maxImpressionsPerSession: 3, cooldownSeconds: 15, allowFallbackFormat: true },
    slot_below_timer: { slotId: 'slot_below_timer', format: 'display_banner', label: 'Banner Bawah Timer', positionLabel: 'Bawah Timer', enabled: true, priority: 2, rotationMode: 'fair', maxImpressionsPerSession: 3, cooldownSeconds: 15, allowFallbackFormat: true },
    slot_responsive_mid: { slotId: 'slot_responsive_mid', format: 'responsive', label: 'Responsive Ad', positionLabel: 'Area Responsif', enabled: true, priority: 3, rotationMode: 'fair', maxImpressionsPerSession: 3, cooldownSeconds: 20, allowFallbackFormat: true },
    slot_in_article: { slotId: 'slot_in_article', format: 'in_article', label: 'In-Article Ad', positionLabel: 'Antara Paragraf', enabled: true, priority: 4, rotationMode: 'fair', maxImpressionsPerSession: 2, cooldownSeconds: 30, minParagraphs: 3, allowFallbackFormat: true },
    slot_native_companion: { slotId: 'slot_native_companion', format: 'native', label: 'Native Ad', positionLabel: 'Pendamping Artikel', enabled: true, priority: 5, rotationMode: 'fair', maxImpressionsPerSession: 3, cooldownSeconds: 20, allowFallbackFormat: true },
    slot_pre_cta: { slotId: 'slot_pre_cta', format: 'display_banner', label: 'Slot Atas Lanjutkan', positionLabel: 'Atas Lanjutkan', enabled: true, priority: 6, rotationMode: 'ecpm', maxImpressionsPerSession: 3, cooldownSeconds: 15, allowFallbackFormat: true },
    slot_post_cta: { slotId: 'slot_post_cta', format: 'responsive', label: 'Slot Bawah Lanjutkan', positionLabel: 'Bawah Lanjutkan', enabled: true, priority: 7, rotationMode: 'fair', maxImpressionsPerSession: 3, cooldownSeconds: 15, allowFallbackFormat: true },
    slot_in_feed: { slotId: 'slot_in_feed', format: 'in_feed', label: 'In-Feed Ad', positionLabel: 'Daftar Artikel', enabled: true, priority: 8, rotationMode: 'fair', maxImpressionsPerSession: 2, cooldownSeconds: 30, feedInterval: 2, allowFallbackFormat: true },
    slot_interstitial_overlay: { slotId: 'slot_interstitial_overlay', format: 'interstitial', label: 'Interstitial Overlay', positionLabel: 'Layar Penuh', enabled: true, priority: 9, rotationMode: 'ecpm', maxImpressionsPerSession: 1, cooldownSeconds: 180, allowFallbackFormat: false },
    slot_popup_floating: { slotId: 'slot_popup_floating', format: 'popup', label: 'Pop-Up Terkontrol', positionLabel: 'Modal Terkontrol', enabled: true, priority: 10, rotationMode: 'fair', maxImpressionsPerSession: 1, cooldownSeconds: 240, allowFallbackFormat: false },
  },
};

function readSessionTracker(): SessionAdTracker {
  const empty: SessionAdTracker = {
    totalShown: 0,
    bySlot: {},
    byFormat: {},
    byCampaign: {},
    lastFormatShownAt: {},
  };
  try {
    const raw = sessionStorage.getItem(SESSION_TRACKER_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return empty;
    return {
      totalShown: Number(parsed.totalShown || 0),
      bySlot: parsed.bySlot && typeof parsed.bySlot === 'object' ? parsed.bySlot : {},
      byFormat: parsed.byFormat && typeof parsed.byFormat === 'object' ? parsed.byFormat : {},
      byCampaign: parsed.byCampaign && typeof parsed.byCampaign === 'object' ? parsed.byCampaign : {},
      lastFormatShownAt: parsed.lastFormatShownAt && typeof parsed.lastFormatShownAt === 'object' ? parsed.lastFormatShownAt : {},
    };
  } catch {
    return empty;
  }
}

function writeSessionTracker(next: SessionAdTracker) {
  try {
    sessionStorage.setItem(SESSION_TRACKER_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

function recordSessionAdImpression(slotId: string, format: DirectLinkAdFormatKey, campaignId: string) {
  const tracker = readSessionTracker();
  tracker.totalShown += 1;
  tracker.bySlot[slotId] = (tracker.bySlot[slotId] || 0) + 1;
  tracker.byFormat[format] = (tracker.byFormat[format] || 0) + 1;
  tracker.byCampaign[campaignId] = (tracker.byCampaign[campaignId] || 0) + 1;
  tracker.lastFormatShownAt[format] = Date.now();
  writeSessionTracker(tracker);
}

function canDisplayInSession(
  tracker: SessionAdTracker,
  config: DirectLinkAdSlotsConfig,
  slotRule: DirectLinkAdSlotRule | undefined,
  format: DirectLinkAdFormatKey
): boolean {
  if (!config.enabled) return false;
  const fmtCfg = config.formats[format];
  if (!fmtCfg?.enabled || !slotRule?.enabled) return false;
  if (tracker.totalShown >= (config.globalSessionCap || 10)) return false;
  const fmtCount = tracker.byFormat[format] || 0;
  if (fmtCfg.maxPerSession > 0 && fmtCount >= fmtCfg.maxPerSession) return false;
  if (fmtCfg.maxPerSession === 0) return false;
  const slotCount = tracker.bySlot[slotRule.slotId] || 0;
  if (slotRule.maxImpressionsPerSession > 0 && slotCount >= slotRule.maxImpressionsPerSession) return false;
  if (slotRule.maxImpressionsPerSession === 0) return false;

  // Enforce cooldown for overlay formats (interstitial & popup) across visits in same session
  if (format === 'interstitial' || format === 'popup') {
    const lastTs = tracker.lastFormatShownAt[format] || 0;
    const cooldownMs = Math.max(0, Number(fmtCfg.cooldownSeconds || 0)) * 1000;
    if (lastTs > 0 && cooldownMs > 0 && Date.now() - lastTs < cooldownMs) {
      return false;
    }
  }
  return true;
}

function normalizeAdUrl(url?: string): string {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '#';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  return `https://${trimmed}`;
}

function buildAdClickUrl(ad: any, sourcePath: string, slotPosition: string): string {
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

function getBannerFrameDimensions(bannerSize?: string): { maxWidthPx: number; maxHeightPx: number; isVertical: boolean } {
  switch (bannerSize) {
    case '970x250':
      return { maxWidthPx: 970, maxHeightPx: 250, isVertical: false };
    case '970x90':
      return { maxWidthPx: 970, maxHeightPx: 110, isVertical: false };
    case '728x90':
      return { maxWidthPx: 728, maxHeightPx: 110, isVertical: false };
    case '468x60':
      return { maxWidthPx: 468, maxHeightPx: 80, isVertical: false };
    case '320x100':
      return { maxWidthPx: 320, maxHeightPx: 110, isVertical: false };
    case '320x50':
      return { maxWidthPx: 320, maxHeightPx: 72, isVertical: false };
    case '336x280':
      return { maxWidthPx: 336, maxHeightPx: 280, isVertical: false };
    case '300x250':
      return { maxWidthPx: 300, maxHeightPx: 250, isVertical: false };
    case '300x600':
      return { maxWidthPx: 300, maxHeightPx: 420, isVertical: true };
    case '160x600':
      return { maxWidthPx: 180, maxHeightPx: 420, isVertical: true };
    default:
      return { maxWidthPx: 760, maxHeightPx: 220, isVertical: false };
  }
}

function logMonetizedImpression(
  ad: any,
  sourcePath: string,
  slotPosition: string,
  format: DirectLinkAdFormatKey,
  viewMs: number
) {
  if (!ad?.id || !ad?.impressionToken) return;
  recordSessionAdImpression(slotPosition, format, String(ad.id));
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
    // Ignore transient errors
  }
}

const sentGateClickTokens = new Set<string>();

function sendGateClickBeacon(ad: any, sourcePath: string, slotPosition: string) {
  if (!ad?.id || !ad?.clickToken) return;
  const dedupKey = `${String(ad.id)}:${slotPosition}:${String(ad.clickToken)}`;
  if (sentGateClickTokens.has(dedupKey)) return;
  sentGateClickTokens.add(dedupKey);
  const payload = JSON.stringify({
    campaignId: ad.id,
    eventType: 'click',
    adType: ad.adType || 'banner',
    sourcePath,
    slotPosition,
    token: ad.clickToken,
  });
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'text/plain;charset=UTF-8' });
      if (navigator.sendBeacon('/api/public/monetized-ad-event', blob)) return;
    }
  } catch {
    // fallback to keepalive fetch
  }
  try {
    void fetch('/api/public/monetized-ad-event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: payload,
    }).catch(() => {});
  } catch {
    // Ignore transient errors
  }
}

/**
 * Google AdSense Slot Renderer — renders ONLY when Admin verified Publisher ID & Slot ID.
 */
function GoogleAdSenseSlotCard({
  publisherId,
  slotId,
  slotPosition,
}: {
  publisherId: string;
  slotId: string;
  slotPosition: GateSlotId;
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
        {!rendered && <span className="text-[10px] text-slate-400 font-mono">Loading</span>}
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
 * Fires 1 impression ONLY after >= 50% visible in active tab for >= 1000ms (single impression dedup).
 */
function ViewableAdSlot({
  slotPosition,
  format,
  ad,
  sourcePath,
  children,
}: {
  slotPosition: GateSlotId;
  format: DirectLinkAdFormatKey;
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
        logMonetizedImpression(ad, sourcePath, slotPosition, format, elapsed);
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
  }, [ad, slotPosition, format, sourcePath]);

  return (
    <div ref={containerRef} data-slot-position={slotPosition} data-ad-format={format} className="w-full">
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
    <div className="relative bg-white dark:bg-slate-900 border border-[#dadce0] dark:border-slate-800 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-1 bg-[#f8f9fa] dark:bg-slate-950/60 border-b border-[#eceff1] dark:border-slate-800/80">
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="font-semibold text-slate-700 dark:text-slate-200">{label}</span>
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

      {ad?.id && <AdByShortlinkuFooter ad={ad} onStopSeeingAd={(target) => onReport(target)} compact />}
    </div>
  );
}

/**
 * 1. Display / Banner Ads Content — honors exact Advertiser bannerSize without cropping creative (object-contain).
 */
function DisplayBannerAdContent({
  ad,
  sourcePath,
  slotPosition,
}: {
  ad: any;
  sourcePath: string;
  slotPosition: GateSlotId;
}) {
  const [imgError, setImgError] = useState(false);
  const host = getAdHost(ad.destinationUrl);
  const clickUrl = buildAdClickUrl(ad, sourcePath, slotPosition);
  const dims = getBannerFrameDimensions(ad.bannerSize);

  useEffect(() => {
    setImgError(false);
  }, [ad?.id, ad?.imageUrl]);

  return (
    <a
      href={clickUrl}
      target="_blank"
      rel="noopener noreferrer sponsored"
      onClick={() => sendGateClickBeacon(ad, sourcePath, slotPosition)}
      className="group block p-3 hover:bg-[#f8f9fa] dark:hover:bg-slate-800/30 transition-colors"
    >
      <div className="flex flex-col items-center gap-3">
        {ad.imageUrl && !imgError ? (
          <div
            className="w-full flex items-center justify-center rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 overflow-hidden p-1.5"
            style={{ maxWidth: `${dims.maxWidthPx}px` }}
          >
            <img
              src={ad.imageUrl}
              alt={ad.title}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              style={{ maxHeight: `${dims.maxHeightPx}px` }}
              className="w-auto max-w-full h-auto object-contain"
            />
          </div>
        ) : (
          <div
            className="w-full rounded-lg bg-gradient-to-r from-[#0f2966] to-[#1769ff] text-white px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            style={{ maxWidth: `${dims.maxWidthPx}px` }}
          >
            <div className="min-w-0">
              <p className="text-[11px] text-blue-200 truncate">{host}</p>
              <p className="text-sm font-bold line-clamp-1">{ad.title}</p>
            </div>
            <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white text-blue-900 text-xs font-bold shrink-0">
              <span>{ad.callToAction || 'Kunjungi'}</span>
              <ExternalLink className="w-3 h-3" />
            </span>
          </div>
        )}

        <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/70">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[#1a0dab] dark:text-blue-400 group-hover:underline line-clamp-1">
              {ad.title}
            </p>
            {ad.description && (
              <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-1 mt-0.5">{ad.description}</p>
            )}
            <p className="text-[11px] text-[#006621] dark:text-emerald-400 truncate mt-0.5">
              {host} · {ad.bannerSize || 'responsive'}
            </p>
          </div>
          <span className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[38px] rounded-lg bg-[#1769ff] group-hover:bg-[#1255d1] text-white text-xs font-semibold shrink-0 self-start sm:self-center transition-colors">
            <span>{ad.callToAction || 'Kunjungi'}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </span>
        </div>
      </div>
    </a>
  );
}

/**
 * 2. Responsive Ads Content — adapts seamlessly between desktop & mobile container widths without CLS.
 */
function ResponsiveAdContent({
  ad,
  sourcePath,
  slotPosition,
}: {
  ad: any;
  sourcePath: string;
  slotPosition: GateSlotId;
}) {
  const [imgError, setImgError] = useState(false);
  const host = getAdHost(ad.destinationUrl);
  const clickUrl = buildAdClickUrl(ad, sourcePath, slotPosition);

  useEffect(() => {
    setImgError(false);
  }, [ad?.id, ad?.imageUrl]);

  return (
    <a
      href={clickUrl}
      target="_blank"
      rel="noopener noreferrer sponsored"
      onClick={() => sendGateClickBeacon(ad, sourcePath, slotPosition)}
      className="group flex flex-col sm:flex-row sm:items-center gap-3.5 p-3.5 sm:p-4 hover:bg-[#f8f9fa] dark:hover:bg-slate-800/40 transition-colors min-h-[104px]"
    >
      {ad.imageUrl && !imgError ? (
        <div className="w-full sm:w-48 h-28 sm:h-24 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0 p-1">
          <img
            src={ad.imageUrl}
            alt={ad.title}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="max-w-full max-h-full object-contain"
          />
        </div>
      ) : (
        <div className="w-full sm:w-48 h-24 rounded-lg bg-slate-900 text-white px-3 flex items-center justify-center text-center shrink-0">
          <span className="text-xs font-bold line-clamp-2">{ad.title}</span>
        </div>
      )}

      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm sm:text-base font-bold text-[#1a0dab] dark:text-blue-400 group-hover:underline line-clamp-1">
          {ad.title}
        </p>
        {ad.description && (
          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{ad.description}</p>
        )}
        <p className="text-[11px] text-[#006621] dark:text-emerald-400 truncate">{host}</p>
      </div>

      <span className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[40px] rounded-lg bg-[#1769ff] group-hover:bg-[#1255d1] text-white text-xs font-semibold shrink-0 self-start sm:self-center transition-colors">
        <span>{ad.callToAction || 'Selengkapnya'}</span>
        <ExternalLink className="w-3.5 h-3.5" />
      </span>
    </a>
  );
}

/**
 * 4. Native Ads & 5. In-Article Ads — blends cleanly with Shortlinku editorial theme + clear Sponsored/Iklan tag.
 */
function NativeOrInArticleAdCard({
  ad,
  sourcePath,
  slotPosition,
  variant,
  onClose,
  onReport,
}: {
  ad: any;
  sourcePath: string;
  slotPosition: GateSlotId;
  variant: 'native' | 'in_article';
  onClose: () => void;
  onReport: (ad: any) => void;
}) {
  const [imgError, setImgError] = useState(false);
  const host = getAdHost(ad.destinationUrl);
  const clickUrl = buildAdClickUrl(ad, sourcePath, slotPosition);

  useEffect(() => {
    setImgError(false);
  }, [ad?.id, ad?.imageUrl]);

  return (
    <div className="my-2 bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3.5 py-1.5 border-b border-slate-200/80 dark:border-slate-700/80 text-[11px] text-slate-600 dark:text-slate-300">
        <span>
          <strong className="text-amber-700 dark:text-amber-400">Sponsored</strong>
          <span aria-hidden="true"> · </span>
          <span>{variant === 'in_article' ? 'Iklan Dalam Artikel' : 'Rekomendasi Iklan'}</span>
          {ad.advertiserName && (
            <>
              <span aria-hidden="true"> · </span>
              <span>{ad.advertiserName}</span>
            </>
          )}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onReport(ad)}
            className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 cursor-pointer"
            aria-label="Laporkan iklan"
            title="Tentang iklan ini"
          >
            <Info className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 cursor-pointer"
            aria-label="Tutup iklan"
            title="Tutup iklan ini"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <a
        href={clickUrl}
        target="_blank"
        rel="noopener noreferrer sponsored"
        onClick={() => sendGateClickBeacon(ad, sourcePath, slotPosition)}
        className="group flex flex-col sm:flex-row items-stretch gap-3.5 p-3.5 hover:bg-white dark:hover:bg-slate-800/80 transition-colors"
      >
        {ad.imageUrl && !imgError && (
          <div className="w-full sm:w-44 h-36 sm:h-28 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0 p-1">
            <img
              src={ad.imageUrl}
              alt={ad.title}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="max-w-full max-h-full object-contain"
            />
          </div>
        )}
        <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
          <div>
            <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white group-hover:text-blue-700 dark:group-hover:text-blue-400 transition-colors line-clamp-2">
              {ad.title}
            </h4>
            {ad.description && (
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2 leading-relaxed">
                {ad.description}
              </p>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{host}</span>
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-700 text-white text-xs font-semibold shrink-0">
              <span>{ad.callToAction || 'Pelajari'}</span>
              <ExternalLink className="w-3 h-3" />
            </span>
          </div>
        </div>
      </a>

      {ad?.id && <AdByShortlinkuFooter ad={ad} onStopSeeingAd={(target) => onReport(target)} compact />}
    </div>
  );
}

/**
 * 6. In-Feed Ad Card — matches related article card grid cleanly with clear Sponsored label.
 */
function InFeedAdCard({
  ad,
  sourcePath,
  onClose,
  onReport,
}: {
  ad: any;
  sourcePath: string;
  onClose: () => void;
  onReport: (ad: any) => void;
}) {
  const [imgError, setImgError] = useState(false);
  const host = getAdHost(ad.destinationUrl);
  const clickUrl = buildAdClickUrl(ad, sourcePath, 'slot_in_feed');

  return (
    <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between px-3 py-1.5 bg-slate-100/80 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-[10px] text-slate-600 dark:text-slate-300">
          <span className="font-bold text-amber-700 dark:text-amber-400">Sponsored · Iklan</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onReport(ad)}
              className="p-0.5 hover:text-amber-600 cursor-pointer"
              aria-label="Laporkan iklan"
            >
              <Info className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-0.5 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              aria-label="Tutup iklan"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
        <a
          href={clickUrl}
          target="_blank"
          rel="noopener noreferrer sponsored"
          onClick={() => sendGateClickBeacon(ad, sourcePath, 'slot_in_feed')}
          className="block group"
        >
          {ad.imageUrl && !imgError ? (
            <div className="w-full h-24 bg-white dark:bg-slate-950 flex items-center justify-center p-1 overflow-hidden">
              <img
                src={ad.imageUrl}
                alt={ad.title}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="max-w-full max-h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-full h-24 bg-gradient-to-r from-slate-900 to-blue-800 text-white p-3 flex items-end">
              <span className="text-xs font-bold line-clamp-2">{ad.title}</span>
            </div>
          )}
          <div className="p-3 space-y-1">
            <p className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-blue-600 line-clamp-2">
              {ad.title}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{host}</p>
          </div>
        </a>
      </div>
      <div className="px-3 pb-3">
        <a
          href={clickUrl}
          target="_blank"
          rel="noopener noreferrer sponsored"
          onClick={() => sendGateClickBeacon(ad, sourcePath, 'slot_in_feed')}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-semibold"
        >
          <span>{ad.callToAction || 'Kunjungi'}</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
}

/**
 * 3. Interstitial Fullscreen Overlay — restores exact previous scroll position on close, never permanently locks page.
 */
function InterstitialOverlayModal({
  ad,
  sourcePath,
  onClose,
  onReport,
}: {
  ad: any;
  sourcePath: string;
  onClose: () => void;
  onReport: (ad: any) => void;
}) {
  const [closeCountdown, setCloseCountdown] = useState<number>(() =>
    Math.min(5, Math.max(0, Number(ad?.closeAfterSeconds ?? 3)))
  );
  const [imgError, setImgError] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const host = getAdHost(ad?.destinationUrl);
  const clickUrl = buildAdClickUrl(ad, sourcePath, 'slot_interstitial_overlay');

  useEffect(() => {
    setCloseCountdown(Math.min(5, Math.max(0, Number(ad?.closeAfterSeconds ?? 3))));
    setImgError(false);
  }, [ad?.id, ad?.closeAfterSeconds]);

  useEffect(() => {
    if (closeCountdown <= 0) return;
    const tid = window.setTimeout(() => setCloseCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(tid);
  }, [closeCountdown]);

  useEffect(() => {
    if (!ad?.id || !ad?.impressionToken) return;
    const tid = window.setTimeout(() => {
      logMonetizedImpression(ad, sourcePath, 'slot_interstitial_overlay', 'interstitial', 1000);
    }, 1000);
    return () => window.clearTimeout(tid);
  }, [ad, sourcePath]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Iklan Interstitial"
      className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-600 dark:text-slate-300">
            <strong className="text-slate-900 dark:text-white">Iklan Interstitial</strong> · Shortlinku Ads
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onReport(ad)}
              className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              title="Tentang iklan ini"
              aria-label="Laporkan iklan"
            >
              <Info className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={closeCountdown > 0}
              onClick={onClose}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                closeCountdown > 0
                  ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                  : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 cursor-pointer'
              }`}
              aria-label="Tutup iklan layar penuh"
            >
              {closeCountdown > 0 ? (
                <span className="font-mono tabular-nums">Tutup ({closeCountdown}d)</span>
              ) : (
                <>
                  <X className="w-3.5 h-3.5" />
                  <span>Tutup</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {ad.videoUrl ? (
            <div className="w-full rounded-xl overflow-hidden bg-black flex justify-center">
              <video
                ref={videoRef}
                src={ad.videoUrl}
                poster={ad.imageUrl || undefined}
                controls
                autoPlay
                muted
                playsInline
                className="max-h-[320px] w-full object-contain"
              />
            </div>
          ) : ad.imageUrl && !imgError ? (
            <div className="w-full rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-center p-2 overflow-hidden">
              <img
                src={ad.imageUrl}
                alt={ad.title}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="max-w-full max-h-[280px] object-contain"
              />
            </div>
          ) : (
            <div className="w-full h-40 rounded-xl bg-gradient-to-br from-slate-900 via-blue-900 to-blue-700 text-white p-5 flex flex-col justify-end">
              <p className="text-xs text-blue-200">{host}</p>
              <p className="text-lg font-bold line-clamp-2 mt-1">{ad.title}</p>
            </div>
          )}

          <div className="space-y-1.5">
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">{ad.title}</h3>
            {ad.description && (
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {ad.description}
              </p>
            )}
            <p className="text-xs text-emerald-700 dark:text-emerald-400">{host}</p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Kembali ke Halaman
            </button>
            <a
              href={clickUrl}
              target="_blank"
              rel="noopener noreferrer sponsored"
              onClick={() => sendGateClickBeacon(ad, sourcePath, 'slot_interstitial_overlay')}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-bold"
            >
              <span>{ad.callToAction || 'Kunjungi Penawaran'}</span>
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * 7. Pop-Up Ad Card — controlled non-blocking floating card with explicit (X) close & user-initiated click only.
 */
function ControlledPopupAdCard({
  ad,
  sourcePath,
  onClose,
  onReport,
}: {
  ad: any;
  sourcePath: string;
  onClose: () => void;
  onReport: (ad: any) => void;
}) {
  const [imgError, setImgError] = useState(false);
  const host = getAdHost(ad?.destinationUrl);
  const clickUrl = buildAdClickUrl(ad, sourcePath, 'slot_popup_floating');

  useEffect(() => {
    if (!ad?.id || !ad?.impressionToken) return;
    const tid = window.setTimeout(() => {
      logMonetizedImpression(ad, sourcePath, 'slot_popup_floating', 'popup', 1000);
    }, 1000);
    return () => window.clearTimeout(tid);
  }, [ad, sourcePath]);

  return (
    <aside
      role="dialog"
      aria-label="Iklan Pop-Up Terkontrol"
      className="fixed bottom-4 right-4 z-40 w-[calc(100vw-2rem)] max-w-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
    >
      <div className="flex items-center justify-between px-3.5 py-2 bg-slate-900 text-white text-[11px]">
        <span className="font-semibold">Sponsored Pop-Up · Shortlinku</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onReport(ad)}
            className="p-1 rounded hover:bg-white/15 cursor-pointer"
            aria-label="Laporkan iklan pop-up"
          >
            <Info className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-white/15 cursor-pointer"
            aria-label="Tutup iklan pop-up"
            title="Tutup Pop-Up"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="p-3.5 space-y-2.5">
        <a
          href={clickUrl}
          target="_blank"
          rel="noopener noreferrer sponsored"
          onClick={() => sendGateClickBeacon(ad, sourcePath, 'slot_popup_floating')}
          className="group flex items-center gap-3"
        >
          {ad.imageUrl && !imgError ? (
            <div className="w-16 h-16 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-center p-1 shrink-0 overflow-hidden">
              <img
                src={ad.imageUrl}
                alt={ad.title}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="max-w-full max-h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-16 h-16 rounded-lg bg-blue-700 text-white flex items-center justify-center text-xs font-bold shrink-0">
              ADS
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-blue-600 line-clamp-2">
              {ad.title}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{host}</p>
          </div>
        </a>

        {ad.description && (
          <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">{ad.description}</p>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Tutup
          </button>
          <a
            href={clickUrl}
            target="_blank"
            rel="noopener noreferrer sponsored"
            onClick={() => sendGateClickBeacon(ad, sourcePath, 'slot_popup_floating')}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
          >
            <span>{ad.callToAction || 'Buka Penawaran'}</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>
    </aside>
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
  slotPosition: GateSlotId;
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
    <div className="bg-white dark:bg-slate-900 border border-[#dadce0] dark:border-slate-800 rounded-xl overflow-hidden">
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
                    onClick={() => sendGateClickBeacon(ad, sourcePath, slotPosition)}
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
            onClick={() => sendGateClickBeacon(ad, sourcePath, slotPosition)}
            className="block relative group"
          >
            {ad.imageUrl ? (
              <img
                src={ad.imageUrl}
                alt={ad.title}
                referrerPolicy="no-referrer"
                className="w-full aspect-video max-h-[260px] object-contain opacity-90 group-hover:opacity-100 transition-opacity"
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
          onClick={() => sendGateClickBeacon(ad, sourcePath, slotPosition)}
          className="min-w-0 group flex-1"
        >
          <p className="text-sm font-semibold text-[#1a0dab] dark:text-blue-400 group-hover:underline line-clamp-1">
            {ad.title}
          </p>
          {ad.description && (
            <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-1 mt-0.5">{ad.description}</p>
          )}
          <p className="text-[11px] text-[#006621] dark:text-emerald-400 mt-0.5 truncate">{host}</p>
        </a>
        <a
          href={clickUrl}
          target="_blank"
          rel="noopener noreferrer sponsored"
          onClick={() => sendGateClickBeacon(ad, sourcePath, slotPosition)}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[38px] rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white text-xs font-semibold shrink-0 transition-colors"
        >
          <span>{ad.callToAction || 'Kunjungi'}</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      {ad?.id && <AdByShortlinkuFooter ad={ad} onStopSeeingAd={(target) => onReport(target)} compact />}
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

  const [blockedCampaignIds, setBlockedCampaignIds] = useState<string[]>(() => getLocalBlockedAdIds());
  const [feedbackAd, setFeedbackAd] = useState<any>(null);
  const [feedbackStep, setFeedbackStep] = useState<AdFeedbackStep>('reasons');

  // Countdown timer & overlay coordination state
  const [timerRemaining, setTimerRemaining] = useState<number>(0);
  const [activeOverlay, setActiveOverlay] = useState<'interstitial' | 'popup' | null>(null);
  const [interstitialTriggeredThisVisit, setInterstitialTriggeredThisVisit] = useState(false);
  const [popupTriggeredThisVisit, setPopupTriggeredThisVisit] = useState(false);
  const savedScrollYRef = useRef<number>(0);
  const ctaSectionRef = useRef<HTMLElement | null>(null);

  const sourcePath = `/${mode === 'direct' ? 'direct' : 's'}/${slugOrCode}`;

  // Simple ad-block detection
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
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
      const headers: Record<string, string> = idToken ? { Authorization: `Bearer ${idToken}` } : {};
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
        const initialTimer = Math.max(0, Number(data?.directLinkSlotsConfig?.timerSeconds ?? 5));
        setTimerRemaining(initialTimer);

        if (Array.isArray(data?.blockedCampaignIds) && data.blockedCampaignIds.length > 0) {
          const mergedIds = mergeBlockedIdsIntoLocal(data.blockedCampaignIds);
          setBlockedCampaignIds(mergedIds);
        }

        const mergedMap = new Map<string, Article>();
        for (const seed of SEEDED_ARTICLES) mergedMap.set(seed.id, seed);
        for (const fa of fsArticles) {
          if (!fa?.id) continue;
          const seedFallback = SEEDED_ARTICLES.find((s) => s.id === fa.id || s.slug === fa.slug);
          mergedMap.set(fa.id, { ...fa, imageUrl: fa.imageUrl || seedFallback?.imageUrl || '' });
        }
        const srvArticles: Article[] = Array.isArray(data.articles) ? data.articles : [];
        for (const sa of srvArticles) {
          if (!sa?.id) continue;
          const seedFallback = SEEDED_ARTICLES.find((s) => s.id === sa.id || s.slug === sa.slug);
          mergedMap.set(sa.id, { ...sa, imageUrl: sa.imageUrl || seedFallback?.imageUrl || '' });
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

  // Countdown tick once page unlocked and loaded
  useEffect(() => {
    if (loading || error || !meta || needsPassword) return;
    if (timerRemaining <= 0) return;
    const tid = window.setTimeout(() => {
      setTimerRemaining((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(tid);
  }, [loading, error, meta, needsPassword, timerRemaining]);

  const slotsConfig: DirectLinkAdSlotsConfig = useMemo(() => {
    const raw = meta?.directLinkSlotsConfig;
    if (raw && typeof raw === 'object' && raw.slots && raw.formats) {
      return raw as DirectLinkAdSlotsConfig;
    }
    return FALLBACK_SLOTS_CONFIG;
  }, [meta?.directLinkSlotsConfig]);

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
    if (redirecting || timerRemaining > 0) return;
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

  const articleParagraphs = useMemo(() => {
    return String(activeArticle?.content || '')
      .split(/\n\s*\n/)
      .filter(Boolean);
  }, [activeArticle?.content]);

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

  // Real Advertiser campaigns returned by backend (filtered for user blocks)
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

  // Ad Slot Manager Assignment (max 1 ad per slot, honoring server adSlotsPayload + local frequency caps)
  const slotAssignments = useMemo(() => {
    const empty: Record<GateSlotId, any | null> = {
      slot_above_timer: null,
      slot_below_timer: null,
      slot_responsive_mid: null,
      slot_in_article: null,
      slot_native_companion: null,
      slot_pre_cta: null,
      slot_post_cta: null,
      slot_in_feed: null,
      slot_interstitial_overlay: null,
      slot_popup_floating: null,
    };
    if (!slotsConfig.enabled || adSourceConfig.adSourcePriority === 'google_only') {
      return empty;
    }

    const blockedSet = new Set(blockedCampaignIds);
    const tracker = readSessionTracker();
    const srvSlots =
      meta?.adSlotsPayload && typeof meta.adSlotsPayload === 'object' ? meta.adSlotsPayload : {};

    const usedIds = new Set<string>();
    const pickFallback = (format: DirectLinkAdFormatKey) => {
      const exactTypes: Record<DirectLinkAdFormatKey, string[]> = {
        display_banner: ['banner', 'display', 'image'],
        responsive: ['responsive', 'banner', 'display', 'image'],
        interstitial: ['interstitial', 'video'],
        native: ['native', 'text', 'sponsored_link'],
        in_article: ['in_article', 'native', 'display', 'banner'],
        in_feed: ['in_feed', 'native', 'sponsored_link', 'text'],
        popup: ['popup'],
      };
      const match = allActiveAds.find(
        (ad: any) =>
          !usedIds.has(String(ad.id)) &&
          exactTypes[format].includes(String(ad.adType || 'banner').toLowerCase())
      );
      if (match) return match;
      if (slotsConfig.allowFallbackFormat && format !== 'interstitial' && format !== 'popup') {
        return (
          allActiveAds.find(
            (ad: any) =>
              !usedIds.has(String(ad.id)) &&
              !['interstitial', 'popup', 'video'].includes(String(ad.adType || '').toLowerCase())
          ) || null
        );
      }
      return null;
    };

    const orderedSlotIds = Object.keys(empty) as GateSlotId[];
    for (const slotId of orderedSlotIds) {
      const rule = slotsConfig.slots[slotId];
      const format: DirectLinkAdFormatKey = rule?.format || 'display_banner';
      if (!canDisplayInSession(tracker, slotsConfig, rule, format)) {
        empty[slotId] = null;
        continue;
      }

      const srvCandidate = srvSlots[slotId];
      if (
        srvCandidate?.id &&
        !blockedSet.has(String(srvCandidate.id)) &&
        !usedIds.has(String(srvCandidate.id))
      ) {
        usedIds.add(String(srvCandidate.id));
        empty[slotId] = srvCandidate;
        continue;
      }

      const localPick = pickFallback(format);
      if (localPick) {
        usedIds.add(String(localPick.id));
        empty[slotId] = localPick;
      }
    }

    return empty;
  }, [slotsConfig, adSourceConfig.adSourcePriority, meta?.adSlotsPayload, blockedCampaignIds, allActiveAds]);

  // Controlled trigger scheduling for Interstitial & Pop-Up (strictly mutually exclusive)
  const interstitialAd = slotAssignments.slot_interstitial_overlay;
  const popupAd = slotAssignments.slot_popup_floating;

  useEffect(() => {
    if (loading || error || !meta || needsPassword) return;
    if (!slotsConfig.enabled) return;

    const canInterstitial =
      Boolean(interstitialAd?.id) &&
      !closedSlots.slot_interstitial_overlay &&
      !interstitialTriggeredThisVisit &&
      slotsConfig.formats.interstitial?.enabled &&
      slotsConfig.slots.slot_interstitial_overlay?.enabled;

    if (canInterstitial && activeOverlay === null) {
      const delayMs = Math.max(0, Number(slotsConfig.interstitialTriggerDelaySeconds ?? 4)) * 1000;
      const tid = window.setTimeout(() => {
        if (activeOverlay !== null) return;
        savedScrollYRef.current = window.scrollY;
        setInterstitialTriggeredThisVisit(true);
        setActiveOverlay('interstitial');
      }, delayMs);
      return () => window.clearTimeout(tid);
    }
  }, [
    loading,
    error,
    meta,
    needsPassword,
    slotsConfig,
    interstitialAd,
    closedSlots.slot_interstitial_overlay,
    interstitialTriggeredThisVisit,
    activeOverlay,
  ]);

  useEffect(() => {
    if (loading || error || !meta || needsPassword) return;
    if (!slotsConfig.enabled) return;

    const canPopup =
      Boolean(popupAd?.id) &&
      !closedSlots.slot_popup_floating &&
      !popupTriggeredThisVisit &&
      slotsConfig.formats.popup?.enabled &&
      slotsConfig.slots.slot_popup_floating?.enabled;

    if (!canPopup) return;
    // Mutual exclusion: never show Pop-Up if Interstitial is currently active or overlap guard is enabled & Interstitial already triggered
    if (activeOverlay === 'interstitial') return;
    if (slotsConfig.preventInterstitialPopupOverlap && (interstitialTriggeredThisVisit || Boolean(interstitialAd?.id))) {
      return;
    }

    const delayMs = Math.max(0, Number(slotsConfig.popupTriggerDelaySeconds ?? 7)) * 1000;
    const tid = window.setTimeout(() => {
      setPopupTriggeredThisVisit(true);
      setActiveOverlay((cur) => (cur === 'interstitial' ? cur : 'popup'));
    }, delayMs);
    return () => window.clearTimeout(tid);
  }, [
    loading,
    error,
    meta,
    needsPassword,
    slotsConfig,
    popupAd,
    interstitialAd,
    closedSlots.slot_popup_floating,
    popupTriggeredThisVisit,
    interstitialTriggeredThisVisit,
    activeOverlay,
  ]);

  const closeInterstitialAndRestoreScroll = useCallback(() => {
    const prevY = savedScrollYRef.current;
    setActiveOverlay(null);
    setClosedSlots((prev) => ({ ...prev, slot_interstitial_overlay: true }));
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: prevY, behavior: 'auto' });
    });
  }, []);

  const closeSlot = useCallback((slotKey: GateSlotId) => {
    if (slotKey === 'slot_interstitial_overlay') {
      closeInterstitialAndRestoreScroll();
      return;
    }
    if (slotKey === 'slot_popup_floating') {
      setActiveOverlay((cur) => (cur === 'popup' ? null : cur));
    }
    setClosedSlots((prev) => ({ ...prev, [slotKey]: true }));
  }, [closeInterstitialAndRestoreScroll]);

  const openReportModal = useCallback((ad: any, step: AdFeedbackStep = 'reasons') => {
    if (!ad) return;
    setFeedbackAd(ad);
    setFeedbackStep(step);
  }, []);

  const renderStandardSlot = (
    slotPosition: GateSlotId,
    slotLabel = 'Iklan'
  ) => {
    if (closedSlots[slotPosition] || !slotsConfig.enabled) return null;
    const rule = slotsConfig.slots[slotPosition];
    const format: DirectLinkAdFormatKey = rule?.format || 'display_banner';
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
      const isVideo = String(assignedAd.adType || '') === 'video' || Boolean(assignedAd.videoUrl);
      if (format === 'native' || format === 'in_article') {
        return (
          <ViewableAdSlot slotPosition={slotPosition} format={format} ad={assignedAd} sourcePath={sourcePath}>
            <NativeOrInArticleAdCard
              ad={assignedAd}
              sourcePath={sourcePath}
              slotPosition={slotPosition}
              variant={format}
              onClose={() => closeSlot(slotPosition)}
              onReport={openReportModal}
            />
          </ViewableAdSlot>
        );
      }

      return (
        <ViewableAdSlot slotPosition={slotPosition} format={format} ad={assignedAd} sourcePath={sourcePath}>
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
              label={slotLabel}
              onClose={() => closeSlot(slotPosition)}
              onReport={openReportModal}
            >
              {format === 'responsive' ? (
                <ResponsiveAdContent ad={assignedAd} sourcePath={sourcePath} slotPosition={slotPosition} />
              ) : (
                <DisplayBannerAdContent ad={assignedAd} sourcePath={sourcePath} slotPosition={slotPosition} />
              )}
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

    return null;
  };

  // In-Article paragraph injection rules
  const inArticleMinParagraphs = Math.max(
    2,
    Number(slotsConfig.slots.slot_in_article?.minParagraphs ?? slotsConfig.formats.in_article?.minParagraphs ?? 3)
  );
  const canRenderInArticle =
    articleParagraphs.length >= inArticleMinParagraphs &&
    !closedSlots.slot_in_article &&
    Boolean(slotAssignments.slot_in_article);
  const inArticleInsertIndex = Math.max(1, Math.floor(articleParagraphs.length / 2) - 1);

  // Related articles + In-Feed interval rules
  const relatedList = useMemo(() => {
    return filteredArticles.filter((a) => a.id !== activeArticle?.id).slice(0, 4);
  }, [filteredArticles, activeArticle?.id]);

  const feedInterval = Math.max(
    1,
    Number(slotsConfig.slots.slot_in_feed?.feedInterval ?? slotsConfig.formats.in_feed?.feedInterval ?? 2)
  );
  const showInFeedCard =
    !closedSlots.slot_in_feed &&
    Boolean(slotAssignments.slot_in_feed) &&
    slotsConfig.enabled &&
    slotsConfig.formats.in_feed?.enabled &&
    slotsConfig.slots.slot_in_feed?.enabled;

  return (
    <div className="sl-app-shell min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Clean Top Navbar */}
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
                {/* 1. DISPLAY ADS / BANNER ADS: Area ATAS Timer */}
                {renderStandardSlot('slot_above_timer', 'Banner Iklan')}

                {/* SAFELINK VERIFICATION & COUNTDOWN TIMER */}
                <section
                  aria-label="Status Verifikasi Tautan"
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3">
                    {timerRemaining > 0 ? (
                      <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center font-mono tabular-nums font-bold text-blue-700 dark:text-blue-300 shrink-0">
                        {timerRemaining}s
                      </div>
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shrink-0">
                        <CheckCircle2 className="w-5 h-5" />
                      </div>
                    )}
                    <div>
                      <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                        {timerRemaining > 0
                          ? `Memverifikasi keamanan tautan (${timerRemaining} detik)...`
                          : 'Tautan siap dilanjutkan'}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {timerRemaining > 0
                          ? 'Silakan baca artikel di bawah sambil menunggu tombol Lanjutkan aktif.'
                          : 'Gulir ke bawah ke tombol Lanjutkan untuk menuju halaman tujuan.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={timerRemaining > 0}
                    onClick={() => ctaSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                    className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold shrink-0 transition-colors ${
                      timerRemaining > 0
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                        : 'bg-slate-900 dark:bg-blue-700 text-white hover:opacity-90 cursor-pointer'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>{timerRemaining > 0 ? `Tunggu ${timerRemaining}d` : 'Ke Tombol Lanjutkan'}</span>
                  </button>
                </section>

                {/* 1. DISPLAY ADS / BANNER ADS: Area BAWAH Timer */}
                {renderStandardSlot('slot_below_timer', 'Banner Iklan')}

                {/* 2. RESPONSIVE ADS: Area Iklan Responsif Sesuai Perangkat */}
                {renderStandardSlot('slot_responsive_mid', 'Iklan Responsif')}

                {/* MONETIZATION AREA 1: Konten Artikel Edukasi & Informasi Publisher */}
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
                    <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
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
                          {articleParagraphs.map((para, i) => (
                            <React.Fragment key={`p-frag-${i}`}>
                              <p>{para}</p>
                              {/* 5. IN-ARTICLE ADS: Disisipkan alami antar paragraf jika artikel cukup panjang */}
                              {canRenderInArticle && i === inArticleInsertIndex && (
                                <div className="py-1">{renderStandardSlot('slot_in_article', 'Sponsored')}</div>
                              )}
                            </React.Fragment>
                          ))}
                        </div>
                      </div>
                    </article>
                  )}
                </section>

                {/* 4. NATIVE ADS: Area Rekomendasi / Konten Pendamping Artikel */}
                {renderStandardSlot('slot_native_companion', 'Sponsored')}

                {/* BOTTOM SAFELINK SECTION (Preserved below full article):
                    1) SLOT IKLAN ATAS LANJUTKAN
                    2) TOMBOL LANJUTKAN
                    3) SLOT IKLAN BAWAH LANJUTKAN */}
                {renderStandardSlot('slot_pre_cta', 'Iklan')}

                <section
                  ref={ctaSectionRef}
                  aria-label="Lanjutkan ke Website Tujuan"
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col items-center text-center gap-2.5"
                >
                  <button
                    type="button"
                    disabled={redirecting || timerRemaining > 0}
                    onClick={handleContinue}
                    className={`w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2.5 px-6 py-3.5 sm:px-9 rounded-xl text-sm sm:text-base font-bold transition-all ${
                      redirecting || timerRemaining > 0
                        ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                        : 'bg-blue-700 hover:bg-blue-800 text-white cursor-pointer shadow-md'
                    }`}
                  >
                    <span className="tabular-nums">
                      {redirecting
                        ? 'Mengalihkan...'
                        : timerRemaining > 0
                        ? `Mohon Tunggu (${timerRemaining} detik)...`
                        : 'Lanjutkan ke Website Tujuan'}
                    </span>
                    {!redirecting && timerRemaining === 0 && <ArrowRight className="w-4 h-4 shrink-0" />}
                  </button>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tautan telah diverifikasi aman. Tidak ada kewajiban mengklik iklan untuk melanjutkan.
                  </p>
                </section>

                {renderStandardSlot('slot_post_cta', 'Iklan Responsif')}

                {/* Related Articles + 6. IN-FEED ADS */}
                {relatedList.length > 0 && (
                  <section className="space-y-3 pt-2">
                    <h2 className="text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-blue-600" />
                      <span>Artikel Lainnya</span>
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {relatedList.map((item, idx) => (
                        <React.Fragment key={item.id}>
                          <a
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
                          {showInFeedCard && (idx + 1) === Math.min(feedInterval, relatedList.length) && (
                            <ViewableAdSlot
                              slotPosition="slot_in_feed"
                              format="in_feed"
                              ad={slotAssignments.slot_in_feed}
                              sourcePath={sourcePath}
                            >
                              <InFeedAdCard
                                ad={slotAssignments.slot_in_feed}
                                sourcePath={sourcePath}
                                onClose={() => closeSlot('slot_in_feed')}
                                onReport={openReportModal}
                              />
                            </ViewableAdSlot>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}
          </>
        )}
      </main>

      {/* 3. INTERSTITIAL ADS Overlay (mutually exclusive with Pop-Up, restores scroll on close) */}
      {activeOverlay === 'interstitial' && interstitialAd && !closedSlots.slot_interstitial_overlay && (
        <InterstitialOverlayModal
          ad={interstitialAd}
          sourcePath={sourcePath}
          onClose={closeInterstitialAndRestoreScroll}
          onReport={openReportModal}
        />
      )}

      {/* 7. POP-UP ADS Controlled Floating Modal (mutually exclusive with Interstitial) */}
      {activeOverlay === 'popup' && popupAd && !closedSlots.slot_popup_floating && (
        <ControlledPopupAdCard
          ad={popupAd}
          sourcePath={sourcePath}
          onClose={() => closeSlot('slot_popup_floating')}
          onReport={openReportModal}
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
