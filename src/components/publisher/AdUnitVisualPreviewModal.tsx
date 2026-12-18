import React, { useEffect, useState } from 'react';
import {
  X,
  Monitor,
  Smartphone,
  Play,
  ExternalLink,
  Info,
  Volume2,
} from 'lucide-react';
import { PublisherAdUnit } from '../../types';

interface AdUnitVisualPreviewModalProps {
  unit: PublisherAdUnit;
  onClose: () => void;
}

export function AdUnitVisualPreviewModal({ unit, onClose }: AdUnitVisualPreviewModalProps) {
  const [deviceMode, setDeviceMode] = useState<'desktop' | 'mobile'>('desktop');
  const [videoOrientation, setVideoOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [videoSoundUnlocked, setVideoSoundUnlocked] = useState(true);
  const [videoCountdown, setVideoCountdown] = useState(5);
  const [videoClosed, setVideoClosed] = useState(false);
  const [interstitialOpen, setInterstitialOpen] = useState(true);
  const [popupOpen, setPopupOpen] = useState(true);

  useEffect(() => {
    if (videoClosed) return;
    const id = window.setInterval(() => {
      setVideoCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [videoClosed]);

  const formatLower = String(unit.format || '').toLowerCase();
  const formatLabel =
    formatLower === 'native'
      ? 'Native Ads'
      : formatLower === 'interstitial'
      ? 'Interstitial Ads'
      : formatLower === 'popup'
      ? 'Pop-up Ads'
      : formatLower === 'video'
      ? 'Video Ads'
      : formatLower === 'in_article'
      ? 'In-Article Ads'
      : formatLower === 'in_feed'
      ? 'In-Feed Ads'
      : formatLower === 'sticky'
      ? 'Sticky Ads'
      : formatLower === 'anchor'
      ? 'Anchor Ads'
      : formatLower === 'multiplex'
      ? 'Multiplex Ads'
      : formatLower === 'mobile'
      ? 'Mobile Ads'
      : formatLower === 'responsive_banner'
      ? 'Responsive Ads'
      : 'Display / Banner Ads';

  const renderAdSlotContent = () => {
    // 1. YouTube-Style Video Ads Interstitial (9:16 Portrait & 16:9 Landscape, NO Mute/Volume/Pause)
    if (formatLower === 'video' || formatLower === 'video_ads') {
      if (videoClosed) {
        return (
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-center text-xs text-slate-500 space-y-2">
            <p>Video Ads Interstitial ditutup setelah countdown selesai.</p>
            <button
              type="button"
              onClick={() => {
                setVideoClosed(false);
                setVideoCountdown(5);
              }}
              className="px-3 py-1 bg-blue-600 text-white rounded-lg font-semibold cursor-pointer"
            >
              Putar Ulang Preview Video Interstitial
            </button>
          </div>
        );
      }

      const isLandscape = videoOrientation === 'landscape';
      return (
        <div className="absolute inset-0 z-40 bg-slate-950/88 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
          <div
            className={`relative bg-black rounded-2xl overflow-hidden border border-white/15 shadow-2xl flex flex-col justify-between text-white select-none ${
              isLandscape
                ? 'w-full max-w-[460px] aspect-video'
                : 'w-full max-w-[230px] aspect-[9/16]'
            }`}
          >
            <div className="absolute inset-0 bg-gradient-to-br from-blue-900/40 via-slate-950 to-indigo-950/60 pointer-events-none" />

            {/* Top Bar: Sponsor badge + Close countdown */}
            <div className="relative z-10 flex items-center justify-between gap-2 px-3 py-2 text-[10px] font-mono bg-gradient-to-b from-black/80 to-transparent">
              <span className="px-2 py-0.5 rounded bg-slate-900/85 border border-white/15">
                YouTube-Style Video Ad · {isLandscape ? '16:9' : '9:16'}
              </span>
              <button
                type="button"
                disabled={videoCountdown > 0}
                onClick={() => setVideoClosed(true)}
                className={`px-2 py-0.5 rounded border border-white/25 inline-flex items-center gap-1 ${
                  videoCountdown > 0
                    ? 'bg-slate-900/75 text-slate-300 cursor-not-allowed'
                    : 'bg-slate-950/90 text-white hover:bg-red-600 cursor-pointer'
                }`}
                title="Tutup Iklan Video"
              >
                <X className="w-3 h-3" />
                <span>{videoCountdown > 0 ? `${videoCountdown}d` : 'Tutup'}</span>
              </button>
            </div>

            {/* Center Visual & Sound Prompt (NO Mute/Volume/Pause controls) */}
            <div className="relative z-10 flex-1 flex flex-col items-center justify-center p-4 text-center space-y-2.5">
              {!videoSoundUnlocked ? (
                <button
                  type="button"
                  onClick={() => setVideoSoundUnlocked(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1769FF] hover:bg-blue-600 text-white text-xs font-bold shadow-lg cursor-pointer"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>Play with Sound</span>
                </button>
              ) : (
                <div className="w-11 h-11 rounded-full bg-white/15 border border-white/25 flex items-center justify-center text-white">
                  <Play className="w-5 h-5 ml-0.5" />
                </div>
              )}
              <p className="text-xs font-bold">
                {isLandscape ? 'Landscape 16:9 Video Interstitial' : 'Portrait 9:16 Video Interstitial'}
              </p>
              <p className="text-[10px] text-slate-300">
                Centered Overlay · Autoplay Berbasis Progres · object-fit: contain
              </p>
            </div>

            {/* Bottom Progress + Skip Ad + CTA */}
            <div className="relative z-10 bg-gradient-to-t from-black via-black/85 to-transparent p-3 space-y-2">
              <div className="h-1 bg-white/20 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#1769FF] transition-all duration-500"
                  style={{ width: `${Math.min(100, Math.max(15, ((5 - videoCountdown) / 5) * 100))}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[9px] text-slate-400">Ads by Shortlinku</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={videoCountdown > 0}
                    onClick={() => setVideoClosed(true)}
                    className="px-2 py-1 rounded bg-slate-900/90 border border-white/20 text-[10px] font-semibold text-white disabled:opacity-60 cursor-pointer"
                  >
                    {videoCountdown > 0 ? `Skip ${videoCountdown}s` : 'Skip Ad'}
                  </button>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#1769FF] text-white rounded text-[10px] font-semibold">
                    <span>Kunjungi</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    // 2. Interstitial Ads (Fullscreen Overlay Modal Mockup)
    if (formatLower === 'interstitial' && interstitialOpen) {
      return (
        <div className="absolute inset-0 z-40 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-sm w-full p-5 space-y-3.5 shadow-2xl border border-slate-700 text-slate-900 dark:text-white relative animate-in fade-in zoom-in duration-200">
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
              <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 font-bold">
                Contoh Tampilan Iklan · Interstitial
              </span>
              <button
                type="button"
                onClick={() => setInterstitialOpen(false)}
                className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200 cursor-pointer"
                title="Tutup Iklan"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="h-36 rounded-xl bg-gradient-to-br from-blue-600 via-indigo-700 to-slate-900 text-white p-4 flex flex-col justify-end shadow-inner">
              <p className="text-xs font-mono uppercase tracking-wider text-blue-200">Featured Offer</p>
              <h4 className="text-base font-bold">Solusi Cloud &amp; Server Enterprise Tercepat</h4>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Tingkatkan performa website dan aplikasi Anda dengan infrastruktur berkecepatan tinggi dan uptime 99.9%.
            </p>
            <div className="flex items-center justify-between pt-1">
              <span className="text-[10px] text-slate-400">Ads by Shortlinku</span>
              <button
                type="button"
                onClick={() => setInterstitialOpen(false)}
                className="px-4 py-2 bg-[#1769FF] text-white text-xs font-semibold rounded-xl hover:bg-blue-700 transition-colors cursor-pointer"
              >
                Pelajari Sekarang
              </button>
            </div>
          </div>
        </div>
      );
    }

    // 3. Pop-up Ads (Floating Modal Mockup)
    if (formatLower === 'popup' && popupOpen) {
      return (
        <div className="absolute inset-0 z-40 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl max-w-xs w-full p-4 space-y-3 shadow-xl border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white relative">
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
              <span className="font-bold text-amber-600 dark:text-amber-400">Pop-up Ads (Terkontrol)</span>
              <button
                type="button"
                onClick={() => setPopupOpen(false)}
                className="w-5 h-5 rounded bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
            <div className="h-20 rounded bg-gradient-to-r from-emerald-600 to-teal-800 text-white p-3 flex flex-col justify-end">
              <p className="text-xs font-bold">Diskon Spesial 50% Hari Ini</p>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              Klaim kupon promo eksklusif pengiklan terverifikasi Shortlinku.
            </p>
            <div className="flex justify-end gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => setPopupOpen(false)}
                className="px-3 py-1.5 bg-[#1769FF] text-white text-[11px] font-semibold rounded-lg cursor-pointer"
              >
                Klaim Promo
              </button>
            </div>
          </div>
        </div>
      );
    }

    // 4. Native Ads
    if (formatLower === 'native') {
      return (
        <div className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 space-y-2.5 shadow-xs">
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
            <span className="font-semibold text-blue-600 dark:text-blue-400">Sponsored · Native Card</span>
            <span>Contoh Tampilan</span>
          </div>
          <div className="flex items-start gap-3">
            <div className="w-16 h-16 rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 shrink-0 flex items-center justify-center text-white font-bold text-lg">
              Ad
            </div>
            <div className="min-w-0 space-y-1">
              <h4 className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">
                Rekomendasi Layanan Terbaik untuk Website &amp; Blog Anda
              </h4>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                Tingkatkan engagement pengunjung dengan penempatan sponsor relevan dan bernilai tinggi.
              </p>
            </div>
          </div>
        </div>
      );
    }

    // 5. In-Article Ads
    if (formatLower === 'in_article') {
      return (
        <div className="my-3 border-y border-dashed border-blue-400/60 dark:border-blue-500/40 py-3 px-2 bg-blue-50/50 dark:bg-blue-950/20 rounded-lg space-y-2">
          <div className="flex items-center justify-between text-[10px] font-mono text-blue-700 dark:text-blue-300">
            <span>In-Article Sponsored Ad Slot</span>
            <span>Contoh Tampilan</span>
          </div>
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Optimalkan Pendapatan Artikel Anda dengan Iklan Kontekstual Berkualitas
          </p>
        </div>
      );
    }

    // 6. Sticky / Anchor Ads
    if (formatLower === 'sticky' || formatLower === 'anchor') {
      return (
        <div className="bg-slate-900 text-white rounded-lg p-2.5 flex items-center justify-between gap-3 shadow-lg border border-slate-700">
          <div className="min-w-0 flex items-center gap-2">
            <span className="px-1.5 py-0.5 rounded bg-blue-600 text-[9px] font-mono font-bold">SPONSORED</span>
            <span className="text-xs truncate">Promo Eksklusif Shortlinku Advertiser — Klik Disini!</span>
          </div>
          <button type="button" className="px-3 py-1 bg-white text-slate-900 text-[11px] font-bold rounded shrink-0">
            Buka
          </button>
        </div>
      );
    }

    // 7. Multiplex Ads
    if (formatLower === 'multiplex') {
      return (
        <div className="space-y-2">
          <div className="text-[10px] font-mono text-slate-500 flex justify-between">
            <span>Multiplex Sponsored Grid</span>
            <span>Contoh Tampilan</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {[1, 2].map((i) => (
              <div key={i} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-1">
                <div className="h-14 rounded bg-gradient-to-br from-indigo-500 to-blue-600" />
                <p className="text-[11px] font-bold truncate">Rekomendasi #{i}</p>
              </div>
            ))}
          </div>
        </div>
      );
    }

    // Default: Display Banner / Responsive / Mobile Banner
    return (
      <div className="w-full bg-gradient-to-r from-blue-700 via-indigo-700 to-slate-900 text-white rounded-xl p-4 flex flex-col justify-between shadow-md relative overflow-hidden min-h-[140px]">
        <div className="absolute top-2 right-2 px-2 py-0.5 bg-black/40 rounded text-[9px] font-mono">
          {unit.size} · Contoh Tampilan Iklan
        </div>
        <div className="space-y-1 max-w-[80%]">
          <span className="text-[10px] font-mono text-blue-200 uppercase tracking-wider">Sponsored Campaign</span>
          <h4 className="text-sm font-bold leading-snug">Banner Iklan Aktif Shortlinku Advertiser</h4>
          <p className="text-[11px] text-slate-200 line-clamp-1">
            Materi iklan interaktif dengan rasio penayangan optimal pada {unit.websiteDomain || 'website Anda'}.
          </p>
        </div>
        <div className="flex items-center justify-between pt-2">
          <span className="text-[10px] text-slate-300">Ads by Shortlinku</span>
          <span className="px-3 py-1 bg-white text-slate-900 rounded-lg text-xs font-bold">
            Kunjungi
          </span>
        </div>
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-4xl w-full p-6 space-y-5 shadow-2xl my-8"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Preview Ad Unit
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Lihat simulasi tampilan iklan ketika ditampilkan di website Anda ({unit.websiteDomain || 'Domain Utama'}).
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setDeviceMode('desktop')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium cursor-pointer transition-colors ${
                  deviceMode === 'desktop'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs font-bold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>Desktop</span>
              </button>
              <button
                type="button"
                onClick={() => setDeviceMode('mobile')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium cursor-pointer transition-colors ${
                  deviceMode === 'mobile'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs font-bold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Mobile</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Ad Unit Metadata Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 text-xs border border-slate-100 dark:border-slate-800">
          <div>
            <p className="text-slate-500 text-[11px]">Nama Unit</p>
            <p className="font-bold text-slate-900 dark:text-white mt-0.5">{unit.name}</p>
          </div>
          <div>
            <p className="text-slate-500 text-[11px]">Format Iklan</p>
            <p className="font-bold text-slate-900 dark:text-white mt-0.5">{formatLabel}</p>
          </div>
          <div>
            <p className="text-slate-500 text-[11px]">Ukuran / Slot</p>
            <p className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">{unit.size}</p>
          </div>
          <div>
            <p className="text-slate-500 text-[11px]">Ad Unit ID</p>
            <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 truncate" title={unit.id}>
              {unit.id}
            </p>
          </div>
        </div>

        {/* Video Ads Interstitial Orientation & Sound Bar */}
        {(formatLower === 'video' || formatLower === 'video_ads') && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 rounded-xl px-4 py-2.5 text-xs">
            <span className="font-semibold text-blue-900 dark:text-blue-200">
              YouTube-Style Video Ads Interstitial (Auto-Orientasi · Tanpa Mute/Pause):
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setVideoClosed(false);
                  setVideoOrientation('portrait');
                }}
                className={`px-3 py-1 rounded-lg font-semibold cursor-pointer ${videoOrientation === 'portrait' && !videoClosed ? 'bg-blue-600 text-white shadow-xs' : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'}`}
              >
                Portrait (9:16)
              </button>
              <button
                type="button"
                onClick={() => {
                  setVideoClosed(false);
                  setVideoOrientation('landscape');
                }}
                className={`px-3 py-1 rounded-lg font-semibold cursor-pointer ${videoOrientation === 'landscape' && !videoClosed ? 'bg-blue-600 text-white shadow-xs' : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'}`}
              >
                Landscape (16:9)
              </button>
              <button
                type="button"
                onClick={() => {
                  setVideoClosed(false);
                  setVideoSoundUnlocked(false);
                  setVideoCountdown(5);
                }}
                className="px-3 py-1 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg font-semibold cursor-pointer"
              >
                Simulasi Play with Sound
              </button>
            </div>
          </div>
        )}

        {/* Simulated Website Viewport Mockup */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-slate-100 dark:bg-slate-950 p-4 flex justify-center overflow-hidden">
          <div
            className={`transition-all duration-300 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden flex flex-col ${
              deviceMode === 'mobile' ? 'w-full max-w-[360px]' : 'w-full max-w-[760px]'
            }`}
          >
            {/* Simulated Browser URL Bar */}
            <div className="bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-700 px-4 py-2.5 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 text-slate-400">
                <div className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-400 inline-block" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" />
                </div>
                <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 px-3 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 truncate max-w-[280px]">
                  https://{unit.websiteDomain || 'mywebsite.com'}/artikel-terbaru
                </span>
              </div>
              <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 hidden sm:inline">
                Secure Simulation
              </span>
            </div>

            {/* Simulated Website Header */}
            <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <span className="font-bold text-sm text-slate-900 dark:text-white tracking-tight">
                TechLifestyle &amp; News
              </span>
              <div className="hidden sm:flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300 font-medium">
                <span>Beranda</span>
                <span>Teknologi</span>
                <span>Tutorial</span>
                <span>Kontak</span>
              </div>
            </div>

            {/* Simulated Blog Article Body */}
            <div className="p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed relative">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono">
                  <span>Teknologi</span>
                  <span>·</span>
                  <span>17 Desember 2026</span>
                </div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                  Panduan Lengkap Memaksimalkan Monetisasi Website dan Blog Profesional
                </h2>
              </div>

              <p>
                Menjaga keseimbangan antara pengalaman pengguna dan penayangan iklan adalah kunci sukses dalam membangun audiens setia di era digital modern.
              </p>

              {/* Embedded Ad Slot Area */}
              <div className="my-4 p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 relative">
                <div className="absolute top-1.5 right-2 text-[9px] font-mono text-slate-400 uppercase tracking-wider">
                  Ad Slot ({unit.size})
                </div>
                <div className="py-2">{renderAdSlotContent()}</div>
              </div>

              <p>
                Dengan format iklan yang responsif dan teroptimasi, pendapatan dari berbagai jaringan pengiklan dapat meningkat secara signifikan tanpa mengganggu kecepatan muat halaman.
              </p>
            </div>

            {/* Simulated Website Footer */}
            <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 text-center">
              &copy; 2026 {unit.websiteDomain || 'mywebsite.com'} · All rights reserved.
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Info className="w-4 h-4 text-blue-600 shrink-0" />
            <span>Mode Preview aman — tidak ada impression, klik, atau saldo yang dipotong.</span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer shadow-sm transition-colors"
          >
            Tutup Preview
          </button>
        </div>
      </div>
    </div>
  );
}
