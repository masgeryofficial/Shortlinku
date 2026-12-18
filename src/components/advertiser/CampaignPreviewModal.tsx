import React, { useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Monitor,
  Smartphone,
  Sparkles,
  Volume2,
  X,
  ShieldCheck,
} from 'lucide-react';
import { AdCampaign } from '../../types';
import { AdByShortlinkuFooter, AdFeedbackFlowModal } from '../AdChoiceMenuModal';

interface CampaignPreviewModalProps {
  campaign: AdCampaign | null;
  onClose: () => void;
}

export function CampaignPreviewModal({ campaign, onClose }: CampaignPreviewModalProps) {
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [imgFailed, setImgFailed] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [detectedLandscape, setDetectedLandscape] = useState(false);
  const [videoClosed, setVideoClosed] = useState(false);
  const [skipLeft, setSkipLeft] = useState(5);
  const [closeLeft, setCloseLeft] = useState(5);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    setImgFailed(false);
    setFeedbackOpen(false);
    setSoundBlocked(false);
    setVideoClosed(false);
    const orient = campaign?.videoOrientation || 'auto';
    if (orient === 'landscape') {
      setDetectedLandscape(true);
    } else if (orient === 'portrait') {
      setDetectedLandscape(false);
    } else {
      const w = Number(campaign?.videoWidth || 0);
      const h = Number(campaign?.videoHeight || 0);
      setDetectedLandscape(w > 0 && h > 0 ? w > h : false);
    }
    setSkipLeft(
      campaign?.adType === 'interstitial'
        ? Number(campaign?.closeAfterSeconds ?? 5)
        : Number(campaign?.skipAfterSeconds ?? 5)
    );
    setCloseLeft(Number(campaign?.closeAfterSeconds ?? 5));
    setViewport(
      campaign?.bannerSize === '320x100' || campaign?.bannerSize === '320x50'
        ? 'mobile'
        : 'desktop'
    );
  }, [campaign]);

  useEffect(() => {
    if (!campaign) return;
    const isVideo = campaign.adType === 'video' || Boolean(campaign.videoUrl && campaign.videoUrl.trim());
    const id = window.setInterval(() => {
      if (isVideo) {
        const v = videoRef.current;
        if (v && v.paused) return;
      }
      setSkipLeft((prev) => (prev > 0 ? prev - 1 : 0));
      setCloseLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [campaign]);

  if (!campaign) return null;

  const isInterstitialOrPopup =
    campaign.adType === 'interstitial' || campaign.adType === 'popup';
  const hasImage = Boolean(campaign.imageUrl && campaign.imageUrl.trim()) && !imgFailed;

  const renderDestinationHost = (() => {
    try {
      return new URL(campaign.destinationUrl).hostname;
    } catch {
      return campaign.destinationUrl || 'shortlinku.site';
    }
  })();

  const renderAdCreative = (isMobile: boolean) => {
    if (isInterstitialOrPopup) {
      return (
        <div className="relative bg-slate-950/90 backdrop-blur-md p-4 sm:p-6 rounded-xl border border-slate-800 text-white space-y-3">
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-300 border-b border-slate-800 pb-2.5">
            <span className="uppercase tracking-wider">Fullscreen {campaign.adType}</span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-800/90 border border-slate-700 text-slate-100">
              {skipLeft > 0 ? `Tutup dalam ${skipLeft}d` : '✕ Tutup Iklan'}
            </span>
          </div>

          <div className="max-w-md mx-auto bg-white dark:bg-slate-900 text-slate-900 dark:text-white rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 shadow-2xl">
            {hasImage ? (
              <img
                src={campaign.imageUrl}
                alt={campaign.title}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className={`w-full object-cover ${isMobile ? 'h-40' : 'h-48'}`}
              />
            ) : (
              <div
                className={`w-full bg-gradient-to-br from-blue-700 to-slate-900 text-white flex flex-col justify-center px-5 ${
                  isMobile ? 'h-36' : 'h-44'
                }`}
              >
                <span className="text-[10px] font-mono uppercase tracking-wider text-blue-200">
                  {campaign.bannerSize || 'responsive'} · {campaign.adType}
                </span>
                <p className="text-base font-bold mt-1 line-clamp-2">{campaign.title}</p>
              </div>
            )}

            <div className="p-4 space-y-2.5">
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {campaign.title}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {campaign.description ||
                    'Kunjungi halaman penawaran resmi advertiser Shortlinku untuk informasi selengkapnya.'}
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                  {renderDestinationHost}
                </span>
                <span className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#1769FF] text-white text-xs font-semibold rounded-lg shrink-0">
                  <span>{campaign.callToAction || 'Kunjungi Situs'}</span>
                  <ExternalLink className="w-3 h-3" />
                </span>
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (campaign.adType === 'text' || campaign.adType === 'sponsored_link') {
      return (
        <div className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-lg p-3.5 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-mono text-blue-700 dark:text-blue-300 uppercase">
            <span>Iklan Bersponsor · {campaign.adType.replace('_', ' ')}</span>
            <span>{renderDestinationHost}</span>
          </div>
          <p className="text-sm font-bold text-slate-900 dark:text-white hover:underline">
            {campaign.title}
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {campaign.description || 'Penawaran terverifikasi Shortlinku Advertising Network.'}
          </p>
          <div className="pt-1">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-400">
              <span>{campaign.callToAction || 'Buka Tautan Tujuan'}</span>
              <ExternalLink className="w-3 h-3" />
            </span>
          </div>
        </div>
      );
    }

    // YOUTUBE-STYLE VIDEO ADS INTERSTITIAL (Auto 9:16 Portrait & 16:9 Landscape, NO Mute/Volume/Pause)
    if (campaign.adType === 'video' || (campaign.videoUrl && campaign.videoUrl.trim())) {
      const allowClose = campaign.allowCloseButton !== false;
      if (videoClosed) {
        return (
          <div className="rounded-xl bg-slate-950 border border-slate-800 p-6 text-center text-xs text-slate-300 space-y-2">
            <p>Video Ads Interstitial ditutup setelah countdown selesai.</p>
            <button
              type="button"
              onClick={() => {
                setVideoClosed(false);
                setSkipLeft(Number(campaign.skipAfterSeconds ?? 5));
                setCloseLeft(Number(campaign.closeAfterSeconds ?? 5));
              }}
              className="px-3 py-1.5 bg-[#1769FF] text-white rounded-lg font-semibold cursor-pointer"
            >
              Putar Ulang Pratinjau
            </button>
          </div>
        );
      }

      return (
        <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-800 p-3 sm:p-5 flex flex-col items-center justify-center">
          {/* Ambient Blurred Backdrop */}
          {hasImage ? (
            <img
              src={campaign.imageUrl}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover blur-2xl opacity-35 scale-110 pointer-events-none"
            />
          ) : (
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-br from-blue-900/50 via-slate-950 to-indigo-950/60 blur-xl opacity-80 pointer-events-none"
            />
          )}

          {/* Top Bar */}
          <div className="relative z-10 w-full flex items-center justify-between gap-2 mb-3 text-[11px] font-mono text-slate-200">
            <span className="px-2 py-0.5 rounded bg-slate-900/80 border border-white/10">
              {detectedLandscape ? '16:9 Landscape' : '9:16 Portrait'} YouTube-Style Interstitial ·{' '}
              {isMobile ? 'Mobile' : 'Desktop'}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={skipLeft > 0}
                onClick={() => setVideoClosed(true)}
                className="px-2.5 py-1 rounded bg-slate-900/90 border border-white/15 font-semibold disabled:opacity-70 cursor-pointer"
              >
                {skipLeft > 0 ? `Lewati dalam ${skipLeft}d` : 'Skip Ad'}
              </button>
              {allowClose && (
                <button
                  type="button"
                  disabled={closeLeft > 0}
                  onClick={() => setVideoClosed(true)}
                  className="px-2 py-1 rounded bg-slate-900/90 border border-white/15 font-semibold disabled:opacity-70 cursor-pointer"
                  title="Close Video Interstitial"
                >
                  {closeLeft > 0 ? `✕ ${closeLeft}d` : '✕'}
                </button>
              )}
            </div>
          </div>

          {/* ADAPTIVE 9:16 OR 16:9 STAGE */}
          <div
            className={`relative z-10 bg-black rounded-xl overflow-hidden border border-white/15 shadow-2xl flex flex-col justify-between ${
              detectedLandscape
                ? isMobile
                  ? 'w-full aspect-video'
                  : 'w-full max-w-[460px] aspect-video'
                : isMobile
                ? 'w-full max-w-[260px] aspect-[9/16]'
                : 'w-[240px] aspect-[9/16]'
            }`}
          >
            {campaign.videoUrl && campaign.videoUrl.trim() ? (
              <video
                ref={videoRef}
                src={campaign.videoUrl}
                poster={hasImage ? campaign.imageUrl : undefined}
                autoPlay
                playsInline
                onLoadedMetadata={(e) => {
                  if ((campaign.videoOrientation || 'auto') === 'auto') {
                    const el = e.currentTarget;
                    if (el.videoWidth > 0 && el.videoHeight > 0) {
                      setDetectedLandscape(el.videoWidth > el.videoHeight);
                    }
                  }
                }}
                onPlay={() => setSoundBlocked(false)}
                onError={() => setSoundBlocked(false)}
                onLoadedData={(e) => {
                  const el = e.currentTarget;
                  el.muted = false;
                  void el.play().catch(() => {
                    setSoundBlocked(true);
                  });
                }}
                className="w-full h-full object-contain bg-black"
              />
            ) : hasImage ? (
              <img
                src={campaign.imageUrl}
                alt={campaign.title}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-contain bg-black"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center px-4 text-center bg-gradient-to-b from-slate-900 to-blue-950 text-white">
                <span className="text-[10px] font-mono uppercase tracking-widest text-blue-300 mb-2">
                  {detectedLandscape ? 'Landscape 16:9 Video' : 'Portrait 9:16 Video'}
                </span>
                <p className="text-sm font-bold line-clamp-3">{campaign.title}</p>
              </div>
            )}

            {/* Play with Sound Fallback Prompt (strictly NO Mute/Volume/Pause controls) */}
            {soundBlocked && campaign.videoUrl && campaign.videoUrl.trim() && (
              <div className="absolute inset-0 z-20 bg-black/55 flex items-center justify-center p-3">
                <button
                  type="button"
                  onClick={() => {
                    const v = videoRef.current;
                    if (v) {
                      v.muted = false;
                      void v.play().catch(() => {});
                    }
                    setSoundBlocked(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1769FF] hover:bg-blue-600 text-white text-xs font-bold shadow-lg cursor-pointer"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>Play with Sound</span>
                </button>
              </div>
            )}

            {/* Bottom Overlay Copy & CTA */}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent p-3 space-y-2 text-white">
              <p className="text-xs font-bold line-clamp-1">{campaign.title}</p>
              <p className="text-[11px] text-slate-300 line-clamp-2">
                {campaign.description || renderDestinationHost}
              </p>
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[10px] text-slate-400 font-semibold">Ads by Shortlinku</span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#1769FF] text-white text-[11px] font-semibold rounded-lg shrink-0">
                  <span>{campaign.callToAction || 'Kunjungi'}</span>
                  <ExternalLink className="w-3 h-3" />
                </span>
              </div>
            </div>
          </div>
        </div>
      );
    }

    // Banner / Display / Image / Native default preview
    return (
      <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden bg-white dark:bg-slate-900">
        {hasImage ? (
          <div className="relative">
            <img
              src={campaign.imageUrl}
              alt={campaign.title}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className={`w-full object-cover ${isMobile ? 'h-32' : 'h-40'}`}
            />
            <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-slate-900/80 text-white text-[10px] font-mono">
              Ads · {campaign.bannerSize || 'responsive'}
            </span>
          </div>
        ) : (
          <div
            className={`w-full bg-gradient-to-r from-slate-900 via-blue-900 to-blue-700 text-white p-4 flex flex-col justify-between ${
              isMobile ? 'min-h-[116px]' : 'min-h-[128px]'
            }`}
          >
            <div className="flex items-center justify-between text-[10px] font-mono text-blue-200 uppercase">
              <span>Sponsored {campaign.adType}</span>
              <span>{campaign.bannerSize || 'responsive'}</span>
            </div>
            <div className="my-1.5">
              <p className="text-sm font-bold leading-snug">{campaign.title}</p>
              {campaign.description && (
                <p className="text-[11px] text-blue-100 mt-0.5 line-clamp-2">
                  {campaign.description}
                </p>
              )}
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-mono text-blue-200 truncate">{renderDestinationHost}</span>
              <span className="font-semibold text-white underline shrink-0">Lihat Promo →</span>
            </div>
          </div>
        )}

        {(hasImage || campaign.adType === 'native') && (
          <div className="p-3 flex items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                {campaign.title}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {campaign.description || renderDestinationHost}
              </p>
            </div>
            <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 bg-blue-700 text-white text-[11px] font-semibold rounded">
              <span>{campaign.callToAction || 'Kunjungi'}</span>
              <ExternalLink className="w-3 h-3" />
            </span>
          </div>
        )}
      </div>
    );
  };

  const strategyLabel =
    campaign.biddingStrategy === 'auto_optimize_conversions'
      ? 'Auto-Optimize for Conversions'
      : 'Manual CPC';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-3xl w-full p-6 space-y-5 my-auto">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
              Pratinjau Iklan: {campaign.name}
            </h3>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
              {campaign.adType} · {campaign.bannerSize || 'responsive'} · {campaign.pricingModel.toUpperCase()} (${Number(campaign.bidRate).toFixed(2)}) · {strategyLabel}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewport('desktop')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer transition-colors ${
                  viewport === 'desktop'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>Desktop</span>
              </button>
              <button
                type="button"
                onClick={() => setViewport('mobile')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer transition-colors ${
                  viewport === 'mobile'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Mobile</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pratinjau iklan"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Simulated Device Frame */}
        <div className="bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 flex justify-center">
          <div
            className={`bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl overflow-hidden shadow-sm transition-all ${
              viewport === 'mobile' ? 'w-full max-w-[340px]' : 'w-full'
            }`}
          >
            {/* Simulated Browser Header */}
            <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3 text-[11px] font-mono text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600" />
                <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600" />
                <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600" />
              </div>
              <span className="truncate">
                {viewport === 'mobile' ? 'm.shortlinku.site/go/demo' : 'shortlinku.site/go/demo-publisher'}
              </span>
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            </div>

            {/* Simulated Publisher Placement Context */}
            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500">
                <span>Halaman Publisher Interstitial / Artikel</span>
                <span>{viewport === 'mobile' ? '360px Mobile View' : '1280px Desktop View'}</span>
              </div>

              {renderAdCreative(viewport === 'mobile')}

              <AdByShortlinkuFooter
                ad={campaign}
                onStopSeeingAd={() => setFeedbackOpen(true)}
                compact
                className="rounded-lg border border-slate-200 dark:border-slate-700"
              />

              <div className="pt-1 flex items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="truncate">URL Tujuan: {campaign.destinationUrl}</span>
                <span className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 font-medium shrink-0">
                  <Sparkles className="w-3 h-3" />
                  <span>Shortlinku Ads</span>
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Pratinjau ini menampilkan penyesuaian tata letak kreatif pada slot publisher desktop dan mobile.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 text-white rounded-lg text-xs font-semibold cursor-pointer shrink-0"
          >
            Tutup Pratinjau
          </button>
        </div>
      </div>

      {feedbackOpen && (
        <AdFeedbackFlowModal
          ad={campaign}
          initialStep="menu"
          onClose={() => setFeedbackOpen(false)}
        />
      )}
    </div>
  );
}
