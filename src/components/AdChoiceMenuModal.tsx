import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  EyeOff,
  MoreVertical,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AdCampaign, AdPublicDisclosure } from '../types';
import {
  ABOUTADS_OPTOUT_URL,
  HELP_AD_URL,
  STOP_AD_REASONS,
  buildDisclosureFromCampaign,
  buildWhyThisAdPath,
  fetchWhyThisAdDisclosure,
  saveWhyThisAdContext,
  submitAdReportAndBlock,
} from '../lib/adFeedback';

export interface AdByShortlinkuFooterProps {
  ad: Partial<AdCampaign> & { id: string; title?: string };
  onStopSeeingAd: (ad: Partial<AdCampaign> & { id: string }) => void;
  onWhyThisAd?: (ad: Partial<AdCampaign> & { id: string }) => void;
  compact?: boolean;
  className?: string;
}

export const AdByShortlinkuFooter: React.FC<AdByShortlinkuFooterProps> = ({
  ad,
  onStopSeeingAd,
  onWhyThisAd,
  compact = false,
  className = '',
}) => {
  const [menuOpen, setMenuOpen] = useState(false);

  const handleWhyClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenuOpen(false);
    if (onWhyThisAd) {
      onWhyThisAd(ad);
      return;
    }
    const disclosure = buildDisclosureFromCampaign(ad);
    const returnTo = `${window.location.pathname}${window.location.search}`;
    saveWhyThisAdContext({ campaignId: ad.id, returnTo, disclosure });
    const target = buildWhyThisAdPath(ad.id, returnTo);
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const handleStopClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenuOpen(false);
    onStopSeeingAd(ad);
  };

  return (
    <div
      className={`relative flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2 border-t border-slate-200/80 dark:border-slate-700/80 bg-slate-50/95 dark:bg-slate-900/90 text-[11px] ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      <span className="font-semibold text-[#14264B] dark:text-slate-200 tracking-[0.01em] whitespace-nowrap">
        Ads by Shortlinku
      </span>

      <div className="flex items-center gap-2 sm:gap-3">
        <button
          type="button"
          onClick={handleStopClick}
          className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-[#14264B] dark:hover:text-white font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {!compact && <EyeOff className="w-3 h-3 text-slate-500 dark:text-slate-400" />}
          <span>Stop seeing this ad</span>
        </button>

        <span className="text-slate-300 dark:text-slate-600 select-none" aria-hidden="true">
          ·
        </span>

        <button
          type="button"
          onClick={handleWhyClick}
          className="inline-flex items-center gap-1 text-[#1769FF] dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="Mengapa iklan ini muncul?"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>Why this ad?</span>
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenuOpen((prev) => !prev);
            }}
            aria-label="Menu opsi iklan"
            className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <MoreVertical className="w-3.5 h-3.5" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 bottom-full mb-1.5 z-40 w-52 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1.5 text-left">
              <button
                type="button"
                onClick={handleStopClick}
                className="w-full px-3 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
              >
                <EyeOff className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>Stop seeing this ad</span>
              </button>
              <button
                type="button"
                onClick={handleWhyClick}
                className="w-full px-3 py-2 text-left text-xs font-medium text-[#1769FF] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Why this ad?</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export type AdFeedbackStep = 'menu' | 'reasons' | 'blocked';

export interface AdFeedbackFlowModalProps {
  ad: (Partial<AdCampaign> & { id: string; title?: string }) | null;
  initialStep?: AdFeedbackStep;
  onClose: () => void;
  onAdBlocked?: (campaignId: string, reason: string) => void;
  onOpenWhyThisAd?: (campaignId: string, disclosure: AdPublicDisclosure) => void;
}

export const AdFeedbackFlowModal: React.FC<AdFeedbackFlowModalProps> = ({
  ad,
  initialStep = 'reasons',
  onClose,
  onAdBlocked,
  onOpenWhyThisAd,
}) => {
  const [step, setStep] = useState<AdFeedbackStep>(initialStep);
  const [submitting, setSubmitting] = useState(false);
  const [selectedReason, setSelectedReason] = useState<string>('');
  const [disclosure, setDisclosure] = useState<AdPublicDisclosure | null>(null);

  useEffect(() => {
    if (!ad) return;
    setStep(initialStep);
    setSelectedReason('');
    setDisclosure(buildDisclosureFromCampaign(ad));
    let cancelled = false;
    void fetchWhyThisAdDisclosure(ad.id).then((live) => {
      if (!cancelled && live) setDisclosure(live);
    });
    return () => {
      cancelled = true;
    };
  }, [ad, initialStep]);

  if (!ad) return null;

  const activeDisclosure = disclosure || buildDisclosureFromCampaign(ad);

  const handleSelectReason = async (reason: string) => {
    setSubmitting(true);
    setSelectedReason(reason);
    try {
      const res = await submitAdReportAndBlock({
        campaignId: ad.id,
        campaignTitle: ad.title || activeDisclosure.title,
        advertiserId: ad.advertiserId || activeDisclosure.advertiserId,
        reason,
        sourcePath: `${window.location.pathname}${window.location.search}`,
      });
      if (res?.disclosure) {
        setDisclosure(res.disclosure);
      }
      onAdBlocked?.(ad.id, reason);
      setStep('blocked');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenWhyPage = () => {
    const returnTo = `${window.location.pathname}${window.location.search}`;
    saveWhyThisAdContext({
      campaignId: ad.id,
      returnTo,
      disclosure: activeDisclosure,
    });
    if (onOpenWhyThisAd) {
      onOpenWhyThisAd(ad.id, activeDisclosure);
      return;
    }
    const target = buildWhyThisAdPath(ad.id, returnTo);
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortlinku-ad-feedback-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar preserving visual Ad branding */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-[#1769FF]/10 text-[#1769FF] dark:text-blue-400 shrink-0">
              <AlertCircle className="w-4 h-4" />
            </span>
            <span
              id="shortlinku-ad-feedback-title"
              className="text-sm font-semibold text-[#14264B] dark:text-white truncate"
            >
              Ads by Shortlinku
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Keep ad preview miniature intact so photo/title never disappears */}
        {(activeDisclosure.imageUrl || activeDisclosure.title) && (
          <div className="px-5 pt-4">
            <div className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
              {activeDisclosure.imageUrl && (
                <img
                  src={activeDisclosure.imageUrl}
                  alt={activeDisclosure.title}
                  className="w-16 h-12 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-white"
                  referrerPolicy="no-referrer"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[#14264B] dark:text-white truncate">
                  {activeDisclosure.title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {activeDisclosure.advertiserName} · {activeDisclosure.advertiserCountry}
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="p-5">
          {step === 'menu' && (
            <div className="space-y-3">
              <h3 className="text-base font-bold text-[#14264B] dark:text-white">
                Opsi Iklan Shortlinku
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Pilih tindakan yang ingin Anda lakukan untuk iklan ini. Preferensi Anda membantu
                meningkatkan relevansi dan kualitas iklan di jaringan Shortlinku.
              </p>
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => setStep('reasons')}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#1769FF] hover:bg-blue-50/50 dark:hover:bg-slate-800 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <EyeOff className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      Stop seeing this ad
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={handleOpenWhyPage}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#1769FF] hover:bg-blue-50/50 dark:hover:bg-slate-800 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <AlertCircle className="w-4 h-4 text-[#1769FF] dark:text-blue-400 shrink-0" />
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      Why this ad?
                    </span>
                  </div>
                </button>
              </div>
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Kembali
                </button>
              </div>
            </div>
          )}

          {step === 'reasons' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-[#14264B] dark:text-white">
                  Berhenti melihat iklan ini
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  Bantu kami memahami alasan Anda tidak ingin melihat iklan ini lagi:
                </p>
              </div>

              <div className="space-y-2.5">
                {STOP_AD_REASONS.map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSelectReason(reason)}
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 hover:bg-blue-50/70 dark:hover:bg-slate-800 hover:border-[#1769FF] text-left text-sm font-medium text-slate-900 dark:text-slate-100 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {reason}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={handleOpenWhyPage}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1769FF] dark:text-blue-400 hover:underline cursor-pointer"
                >
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>Why this ad?</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Kembali</span>
                </button>
              </div>
            </div>
          )}

          {step === 'blocked' && (
            <div className="space-y-5">
              {/* Google-style confirmation header */}
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-full bg-[#16B879]/10 text-[#16B879] flex items-center justify-center shrink-0 mt-0.5">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#14264B] dark:text-white">
                    Iklan telah diblokir.
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
                    Anda tidak akan melihatnya setelah login.
                  </p>
                  {selectedReason && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Alasan dipilih: <span className="font-medium text-slate-700 dark:text-slate-200">{selectedReason}</span>
                    </p>
                  )}
                </div>
              </div>

              {/* Section: Tentang pengiklan ini */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <h4 className="text-sm font-bold text-[#14264B] dark:text-white">
                  Tentang pengiklan ini
                </h4>
                <div className="flex items-center gap-2 text-xs font-medium">
                  {activeDisclosure.advertiserVerified ? (
                    <>
                      <ShieldCheck className="w-4 h-4 text-[#16B879] shrink-0" />
                      <span className="text-emerald-700 dark:text-emerald-400">
                        Pengiklan telah memverifikasi identitasnya.
                      </span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
                      <span className="text-slate-600 dark:text-slate-300">
                        Pengiklan belum memverifikasi identitasnya.
                      </span>
                    </>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 text-xs">
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Pengiklan</div>
                    <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                      Dibayar oleh {activeDisclosure.advertiserName}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Lokasi</div>
                    <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                      {activeDisclosure.advertiserCountry}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <a
                    href={HELP_AD_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1769FF] dark:text-blue-400 hover:underline"
                  >
                    <span>Lihat iklan lainnya</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Iklan yang telah ditampilkan pengiklan ini menggunakan jaringan Shortlinku Advertiser.
                  </p>
                </div>
              </div>

              {/* Section: Mengapa Anda melihat iklan ini */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <h4 className="text-sm font-bold text-[#14264B] dark:text-white">
                  Mengapa Anda melihat iklan ini
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Iklan didasarkan pada:
                </p>
                <ul className="list-disc pl-5 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                  <li>Informasi di situs yang Anda lihat.</li>
                  <li>Informasi di Akun Shortlinku Advertiser Anda.</li>
                  <li>Perkiraan Shortlinku Advertiser terkait minat Anda.</li>
                </ul>
                {activeDisclosure.reasonsSummary.length > 0 && (
                  <div className="mt-2 rounded-lg bg-blue-50/60 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 p-2.5 text-[11px] text-slate-700 dark:text-slate-300 space-y-1">
                    <div className="font-semibold text-[#14264B] dark:text-blue-300">
                      Detail penargetan iklan ini:
                    </div>
                    {activeDisclosure.reasonsSummary.map((line, i) => (
                      <div key={i}>· {line}</div>
                    ))}
                  </div>
                )}
              </div>

              {/* Section: Setelan iklan partner */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <h4 className="text-sm font-bold text-[#14264B] dark:text-white">
                  Setelan iklan partner
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Opsi untuk iklan di situs dan aplikasi yang berpartner dengan Shortlinku Advertiser.
                </p>
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  Kami tidak menjual informasi pribadi Anda.
                </p>
                <div>
                  <a
                    href={HELP_AD_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1769FF] dark:text-blue-400 hover:underline"
                  >
                    <span>Pelajari cara kerja personalisasi iklan</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Shortlinku Advertiser adalah salah satu dari banyak jaringan iklan yang dapat mempersonalisasi iklan berdasarkan aktivitas online Anda.
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Untuk mengontrol iklan dari jaringan iklan lain, buka:{' '}
                  <a
                    href={ABOUTADS_OPTOUT_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#1769FF] dark:text-blue-400 hover:underline break-all"
                  >
                    https://optout.aboutads.info/
                  </a>
                </p>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleOpenWhyPage}
                  className="text-xs font-semibold text-[#1769FF] dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Buka halaman lengkap Why this ad?
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1769FF] hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Kembali</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
