import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  EyeOff,
  Globe,
  Info,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Target,
  UserCheck,
} from 'lucide-react';
import { AdPublicDisclosure } from '../types';
import {
  ABOUTADS_OPTOUT_URL,
  HELP_AD_URL,
  STOP_AD_REASONS,
  fetchWhyThisAdDisclosure,
  getWhyThisAdContext,
  submitAdReportAndBlock,
} from '../lib/adFeedback';

interface WhyThisAdPageProps {
  onNavigateBack: (returnToPath?: string) => void;
}

export const WhyThisAdPage: React.FC<WhyThisAdPageProps> = ({ onNavigateBack }) => {
  const [campaignId, setCampaignId] = useState<string>('');
  const [returnTo, setReturnTo] = useState<string>('/');
  const [disclosure, setDisclosure] = useState<AdPublicDisclosure | null>(null);
  const [loading, setLoading] = useState(true);
  const [showStopPanel, setShowStopPanel] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qCid = params.get('campaignId') || params.get('ad') || '';
    const qReturn = params.get('returnTo') || '';
    const ctx = getWhyThisAdContext(qCid || undefined);

    const resolvedCid = qCid || ctx?.campaignId || '';
    const resolvedReturn = qReturn || ctx?.returnTo || '/';
    setCampaignId(resolvedCid);
    setReturnTo(resolvedReturn);

    if (ctx?.disclosure && (!qCid || ctx.disclosure.campaignId === qCid)) {
      setDisclosure(ctx.disclosure);
    }

    if (!resolvedCid) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    void fetchWhyThisAdDisclosure(resolvedCid).then((live) => {
      if (cancelled) return;
      if (live) setDisclosure(live);
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleBack = () => {
    if (returnTo && returnTo.startsWith('/') && !returnTo.startsWith('/whythisad')) {
      onNavigateBack(returnTo);
      return;
    }
    if (window.history.length > 1) {
      window.history.back();
      return;
    }
    onNavigateBack('/');
  };

  const handleBlockFromPage = async (reason: string) => {
    if (!campaignId) return;
    setSubmitting(true);
    try {
      const res = await submitAdReportAndBlock({
        campaignId,
        campaignTitle: disclosure?.title,
        advertiserId: disclosure?.advertiserId,
        reason,
        sourcePath: returnTo || '/whythisad',
      });
      if (res?.disclosure) setDisclosure(res.disclosure);
      setBlockedReason(reason);
      setShowStopPanel(false);
    } finally {
      setSubmitting(false);
    }
  };

  const targetingItems: Array<{ label: string; value: string }> = disclosure
    ? [
        {
          label: 'Penargetan Lokasi',
          value:
            disclosure.targeting.geoTargetingMode === 'include' &&
            disclosure.targeting.geoTargetCountries.length > 0
              ? `Negara terpilih: ${disclosure.targeting.geoTargetCountries.join(', ')}`
              : disclosure.targeting.geoTargetingMode === 'exclude' &&
                disclosure.targeting.geoTargetCountries.length > 0
              ? `Semua negara kecuali: ${disclosure.targeting.geoTargetCountries.join(', ')}`
              : 'Global (Semua wilayah)',
        },
        {
          label: 'Kategori Situs & Konten',
          value:
            disclosure.targeting.targetCategories.length > 0
              ? disclosure.targeting.targetCategories.join(', ')
              : 'Umum / Semua kategori situs partner',
        },
        {
          label: 'Segmen Minat Audiens',
          value:
            disclosure.targeting.audienceSegments.length > 0
              ? disclosure.targeting.audienceSegments.join(', ')
              : 'Minat umum berdasarkan halaman yang dikunjungi',
        },
        {
          label: 'Perangkat & Sistem',
          value:
            [
              disclosure.targeting.targetDevices.length
                ? disclosure.targeting.targetDevices.join(', ')
                : 'Desktop, Mobile, Tablet',
              disclosure.targeting.targetOS.length
                ? disclosure.targeting.targetOS.join(', ')
                : '',
              disclosure.targeting.targetBrowsers.length
                ? disclosure.targeting.targetBrowsers.join(', ')
                : '',
            ]
              .filter(Boolean)
              .join(' · ') || 'Semua perangkat & browser',
        },
      ]
    : [];

  return (
    <div className="sl-app-shell min-h-screen bg-[#F7F9FE] dark:bg-slate-950 text-slate-900 dark:text-slate-100 py-8 px-4 sm:px-6">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Top Navigation Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-[#14264B] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali</span>
          </button>

          <div className="flex items-center gap-2 text-xs font-semibold text-[#14264B] dark:text-slate-200">
            <AlertCircle className="w-4 h-4 text-[#1769FF]" />
            <span>Tentang Iklan Shortlinku</span>
          </div>
        </div>

        {/* Main Card */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 bg-gradient-to-r from-[#1769FF]/5 to-transparent flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-[#1769FF] dark:text-blue-400">
                Ads by Shortlinku · Transparansi Iklan
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-[#14264B] dark:text-white mt-1">
                Mengapa Anda Melihat Iklan Ini?
              </h1>
            </div>
            {campaignId && !blockedReason && (
              <button
                type="button"
                onClick={() => setShowStopPanel((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#1769FF] hover:text-[#1769FF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>Stop seeing this ad</span>
              </button>
            )}
          </div>

          <div className="p-6 space-y-6">
            {loading && !disclosure && (
              <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Memuat detail transparansi iklan dari jaringan Shortlinku...
              </div>
            )}

            {!loading && !disclosure && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-5 text-center space-y-3">
                <Info className="w-8 h-8 text-[#1769FF] mx-auto" />
                <h2 className="text-base font-bold text-[#14264B] dark:text-white">
                  Informasi Iklan Tidak Ditemukan
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                  Silakan klik ikon Why this ad? pada unit iklan aktif di halaman situs atau tautan Shortlinku untuk melihat detail pengiklan dan penargetannya.
                </p>
                <button
                  type="button"
                  onClick={handleBack}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1769FF] text-white text-xs font-semibold hover:bg-blue-700 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Kembali</span>
                </button>
              </div>
            )}

            {disclosure && (
              <>
                {/* Blocked confirmation if user submitted block from this page */}
                {blockedReason && (
                  <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-[#16B879] shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-bold text-[#14264B] dark:text-white">
                        Iklan telah diblokir.
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-300 mt-0.5">
                        Anda tidak akan melihatnya setelah login. ({blockedReason})
                      </p>
                    </div>
                  </div>
                )}

                {/* Inline Stop Seeing This Ad reason selector */}
                {showStopPanel && !blockedReason && (
                  <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-slate-800/60 p-4 space-y-3">
                    <div className="text-sm font-bold text-[#14264B] dark:text-white">
                      Mengapa Anda ingin berhenti melihat iklan ini?
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      {STOP_AD_REASONS.map((reason) => (
                        <button
                          key={reason}
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleBlockFromPage(reason)}
                          className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#1769FF] text-left text-xs font-medium text-slate-800 dark:text-slate-100 transition-colors disabled:opacity-60 cursor-pointer"
                        >
                          {reason}
                        </button>
                      ))}
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => setShowStopPanel(false)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                )}

                {/* Original Ad Preview */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 flex flex-col sm:flex-row gap-4 items-start">
                  {disclosure.imageUrl && (
                    <img
                      src={disclosure.imageUrl}
                      alt={disclosure.title}
                      referrerPolicy="no-referrer"
                      className="w-full sm:w-44 h-28 object-cover rounded-lg border border-slate-200 dark:border-slate-700 bg-white shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                      ID Iklan: {disclosure.campaignId} · Format: {disclosure.adType || 'banner'}
                    </div>
                    <h2 className="text-base font-bold text-[#14264B] dark:text-white">
                      {disclosure.title}
                    </h2>
                    {disclosure.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {disclosure.description}
                      </p>
                    )}
                    <div className="pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Ads by Shortlinku
                    </div>
                  </div>
                </div>

                {/* Section 1: Tentang pengiklan ini */}
                <section className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-[#1769FF]" />
                    <h3 className="text-base font-bold text-[#14264B] dark:text-white">
                      Tentang pengiklan ini
                    </h3>
                  </div>

                  <div className="flex items-center gap-2 text-xs font-medium">
                    {disclosure.advertiserVerified ? (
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

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 bg-slate-50/60 dark:bg-slate-800/30">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Pengiklan
                      </div>
                      <div className="text-sm font-semibold text-[#14264B] dark:text-white mt-0.5">
                        Dibayar oleh {disclosure.advertiserName}
                      </div>
                      {disclosure.advertiserUsername && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          @{disclosure.advertiserUsername}
                        </div>
                      )}
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 bg-slate-50/60 dark:bg-slate-800/30">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Lokasi
                      </div>
                      <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#14264B] dark:text-white mt-0.5">
                        <Globe className="w-3.5 h-3.5 text-[#1769FF]" />
                        <span>{disclosure.advertiserCountry}</span>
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
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Iklan yang telah ditampilkan pengiklan ini menggunakan jaringan Shortlinku Advertiser.
                    </p>
                  </div>
                </section>

                {/* Section 2: Mengapa Anda melihat iklan ini */}
                <section className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <Target className="w-4 h-4 text-[#1769FF]" />
                    <h3 className="text-base font-bold text-[#14264B] dark:text-white">
                      Mengapa Anda melihat iklan ini
                    </h3>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Iklan didasarkan pada:
                  </p>
                  <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
                    <li>Informasi di situs yang Anda lihat.</li>
                    <li>Informasi di Akun Shortlinku Advertiser Anda.</li>
                    <li>Perkiraan Shortlinku Advertiser terkait minat Anda.</li>
                  </ul>

                  {targetingItems.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                      {targetingItems.map((item) => (
                        <div
                          key={item.label}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-slate-900/70"
                        >
                          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {item.label}
                          </div>
                          <div className="text-xs font-medium text-slate-800 dark:text-slate-200 mt-1">
                            {item.value}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Section 3: Setelan iklan partner & Privasi Pengguna */}
                <section className="space-y-2.5 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-[#1769FF]" />
                    <h3 className="text-base font-bold text-[#14264B] dark:text-white">
                      Setelan iklan partner
                    </h3>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Opsi untuk iklan di situs dan aplikasi yang berpartner dengan Shortlinku Advertiser.
                  </p>
                  <p className="text-xs sm:text-sm font-semibold text-[#14264B] dark:text-white">
                    Kami tidak menjual informasi pribadi Anda.
                  </p>
                  <div>
                    <a
                      href={HELP_AD_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#1769FF] dark:text-blue-400 hover:underline"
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
                </section>
              </>
            )}

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end">
              <button
                type="button"
                onClick={handleBack}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1769FF] hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Kembali</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
