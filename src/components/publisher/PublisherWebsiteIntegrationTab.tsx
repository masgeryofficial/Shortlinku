import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Globe,
  HelpCircle,
  LayoutGrid,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  Webhook,
} from 'lucide-react';
import { PublisherAdUnit, Website } from '../../types';
import {
  getCachedPublicRuntimeConfig,
  getPublicSdkOrigin,
  loadPublicRuntimeConfig,
} from '../../lib/debug_ad_sdk';

interface PublisherWebsiteIntegrationTabProps {
  websites: Website[];
  adUnits: PublisherAdUnit[];
  publisherUid: string;
  selectedSiteId: string;
  onSelectSiteId: (id: string) => void;
  verifyingSiteId: string | null;
  onVerifyWebsite: (site: Website) => Promise<void>;
  onGoToWebsites: () => void;
  onGoToAdUnits: () => void;
  onGoToHelpCenter: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

type CmsGuideKey = 'html' | 'wordpress' | 'blogger' | 'react';

export const PublisherWebsiteIntegrationTab: React.FC<PublisherWebsiteIntegrationTabProps> = ({
  websites,
  adUnits,
  publisherUid,
  selectedSiteId,
  onSelectSiteId,
  verifyingSiteId,
  onVerifyWebsite,
  onGoToWebsites,
  onGoToAdUnits,
  onGoToHelpCenter,
  onNotify,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [cmsGuide, setCmsGuide] = useState<CmsGuideKey>('html');
  const [runtimeConfig, setRuntimeConfig] = useState(() => getCachedPublicRuntimeConfig());

  useEffect(() => {
    void loadPublicRuntimeConfig().then((cfg) => {
      if (cfg) setRuntimeConfig(cfg);
    });
  }, []);

  const configuredOrigin = getPublicSdkOrigin(runtimeConfig?.sdkBaseUrl);
  const origin = configuredOrigin || 'https://SDK_BASE_URL_NOT_CONFIGURED';

  const activeSite =
    websites.find((w) => w.id === selectedSiteId) || websites[0] || null;

  const siteDomain = activeSite?.domain || 'domainanda.com';
  const siteId = activeSite?.id || 'SITE_ID_ANDA';
  const verifyToken = activeSite?.verificationToken || 'sl_verify_TOKEN_ANDA';
  const webhookTarget =
    activeSite?.webhookUrl || `https://${siteDomain}/api/shortlinku-webhook`;
  const uidValue = publisherUid || 'UID_PUBLISHER_ANDA';

  const siteAdUnits = activeSite
    ? adUnits.filter((u) => u.websiteId === activeSite.id)
    : [];
  const sampleAdUnit = siteAdUnits[0] || null;
  const unitIdValue = sampleAdUnit?.id || 'UNIT_ID_ANDA';
  const unitSizeValue = sampleAdUnit?.size || '300x250';

  const metaTagCode = `<meta name="shortlinku-verification" content="${verifyToken}" />`;
  const dnsRecordCode = `Host / Name : @ (${siteDomain})\nType        : TXT\nTTL         : Auto / 3600\nValue       : ${verifyToken}`;
  const htmlFileContent = `shortlinku-site-verification: ${verifyToken}\n`;
  const htmlFileSummary = `Nama File : shortlinku-verify-${verifyToken}.html\nURL Akses : https://${siteDomain}/shortlinku-verify-${verifyToken}.html\nIsi File  : shortlinku-site-verification: ${verifyToken}`;
  const adExchangeScriptOnly = `<script async="async" crossorigin="anonymous" src="${origin}/sdk/adnetwork.js" data-publisher="${uidValue}"></script>`;
  const adSlotHtmlCode = `<div class="shortlinku-ad" data-unit="${unitIdValue}" data-size="${unitSizeValue}"></div>`;
  const fullAdEmbedCode = `<!-- 1. Muat Script AdNetwork SDK Shortlinku (cukup 1x sebelum </body>) -->\n${adExchangeScriptOnly}\n\n<!-- 2. Letakkan Container Ad Unit di posisi iklan (Sidebar / Artikel / Footer) -->\n${adSlotHtmlCode}`;
  const linkWrapperCode = `<!-- Script Link Wrapper & Auto-Monetisasi Shortlinku (letakkan sebelum </body>) -->\n<script src="${origin}/sdk/shortlinku.js" data-site="${siteId}" data-mode="monetized" async="async"></script>\n<script>\n  // Contoh penggunaan pada tautan keluar:\n  // window.ShortlinkuSDK?.wrapUrl('https://tujuan-anda.com');\n</script>`;
  const webhookPayloadCode = `POST ${webhookTarget}\nContent-Type: application/json\n\n{\n  "event": "ad:impression",\n  "siteId": "${siteId}",\n  "domain": "${siteDomain}",\n  "unitId": "${unitIdValue}",\n  "timestamp": "${new Date().toISOString()}"\n}`;

  const copySnippet = async (id: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      onNotify('success', `${label} berhasil disalin ke clipboard.`);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2200);
    } catch {
      onNotify('error', 'Gagal menyalin kode. Silakan salin secara manual.');
    }
  };

  const handleDownloadVerificationFile = () => {
    if (!activeSite) {
      onNotify('info', 'Tambahkan website Anda terlebih dahulu di menu Create Websites → My Website untuk mengunduh file verifikasi khusus domain.');
      onGoToWebsites();
      return;
    }
    const blob = new Blob([htmlFileContent], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shortlinku-verify-${verifyToken}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify(
      'success',
      `File shortlinku-verify-${verifyToken}.html diunduh. Unggah ke direktori root ${siteDomain}.`
    );
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Petunjuk Instalasi Kode Integrasi Website
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Panduan lengkap verifikasi kepemilikan domain (Meta Tag, DNS TXT, File HTML), pemasangan SDK Iklan &amp; Link Wrapper Shortlinku, serta konfigurasi Webhook.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onGoToWebsites}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>My Website ({websites.length})</span>
          </button>
          <button
            type="button"
            onClick={onGoToAdUnits}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Kelola Ad Units</span>
          </button>
        </div>
      </div>

      {/* Selected Website / No Website Banner */}
      {activeSite && activeSite.verificationStatus !== 'verified' && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-bold text-amber-950 dark:text-amber-100">
              Status Domain {activeSite.domain}: {activeSite.verificationStatus.toUpperCase()}
            </p>
            <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              Iklan produksi hanya akan tayang setelah kepemilikan domain terverifikasi dan disetujui Admin. Pasang Meta Tag / File HTML di bawah lalu klik Cek Verifikasi Live.
            </p>
          </div>
          <button
            type="button"
            disabled={verifyingSiteId === activeSite.id}
            onClick={() => void onVerifyWebsite(activeSite)}
            className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${verifyingSiteId === activeSite.id ? 'animate-spin' : ''}`} />
            <span>{verifyingSiteId === activeSite.id ? 'Memeriksa...' : 'Cek Verifikasi Live'}</span>
          </button>
        </div>
      )}

      {websites.length === 0 ? (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-bold text-amber-950 dark:text-amber-100">
              Belum Ada Website Terdaftar (Menampilkan Template Contoh)
            </p>
            <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              Anda tetap dapat membaca seluruh panduan instalasi di bawah ini. Tambahkan domain Anda di menu{' '}
              <strong>My Website</strong> agar Token Verifikasi dan Site ID terisi otomatis pada setiap blok kode.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToWebsites}
            className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2.5 bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Globe className="w-4 h-4" />
            <span>+ Tambah Website Sekarang</span>
          </button>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <label
              htmlFor="website-integration-select"
              className="text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Pilih Website:
            </label>
            <select
              id="website-integration-select"
              value={activeSite?.id || ''}
              onChange={(e) => onSelectSiteId(e.target.value)}
              className="px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-medium bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            >
              {websites.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.domain})
                </option>
              ))}
            </select>
            {activeSite && (
              <span
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold uppercase ${
                  activeSite.verificationStatus === 'verified'
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                    : activeSite.verificationStatus === 'rejected' ||
                      activeSite.verificationStatus === 'suspended'
                    ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800'
                    : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                }`}
              >
                {activeSite.verificationStatus === 'verified'
                  ? 'VERIFIED'
                  : activeSite.verificationStatus.toUpperCase()}
              </span>
            )}
          </div>

          {activeSite && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Metode Utama: {activeSite.verificationMethod.toUpperCase()}
              </span>
              <button
                type="button"
                disabled={verifyingSiteId === activeSite.id}
                onClick={() => void onVerifyWebsite(activeSite)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    verifyingSiteId === activeSite.id ? 'animate-spin' : ''
                  }`}
                />
                <span>
                  {verifyingSiteId === activeSite.id
                    ? 'Memeriksa Domain...'
                    : 'Cek Verifikasi Live'}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* 4-Step Quick Workflow */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Alur Cepat Integrasi Website Shortlinku (4 Langkah)
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {[
            {
              step: 'Langkah 1',
              title: 'Daftarkan Domain',
              desc: 'Tambahkan URL domain Anda di menu Create Websites → My Website dan tentukan metode verifikasi.',
            },
            {
              step: 'Langkah 2',
              title: 'Pasang Kode Verifikasi',
              desc: 'Pilih salah satu metode di bawah: Meta Tag <head>, DNS TXT, atau File HTML.',
            },
            {
              step: 'Langkah 3',
              title: 'Verifikasi Live',
              desc: 'Klik Cek Verifikasi Live hingga status domain berubah menjadi APPROVED (VERIFIED).',
            },
            {
              step: 'Langkah 4',
              title: 'Pasang SDK & Ad Unit',
              desc: 'Tempel script Ad Exchange SDK / Link Wrapper SDK dan buat slot iklan di Ad Units.',
            },
          ].map((item) => (
            <div
              key={item.step}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-1"
            >
              <span className="inline-block text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                {item.step}
              </span>
              <p className="font-bold text-slate-900 dark:text-white">{item.title}</p>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                {item.desc}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* SECTION A: DOMAIN VERIFICATION */}
      <div className="space-y-4">
        <div className="flex items-center gap-2 pt-1">
          <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Bagian 1 — Kode Verifikasi Kepemilikan Website (Pilih Salah Satu)
          </h2>
        </div>

        {/* 1. Meta Tag */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                1. Website Verification Meta Tag (Direkomendasikan)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Salin tag berikut dan tempelkan di dalam bagian{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">&lt;head&gt;...&lt;/head&gt;</code>{' '}
                halaman utama website Anda (sebelum tag penutup{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">&lt;/head&gt;</code>).
              </p>
            </div>
            <button
              type="button"
              onClick={() => void copySnippet('meta', metaTagCode, 'Kode Meta Tag')}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              {copiedId === 'meta' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedId === 'meta' ? 'Tersalin' : 'Salin Meta Tag'}</span>
            </button>
          </div>
          <pre className="bg-slate-950 text-slate-100 p-3.5 rounded-lg text-xs font-mono overflow-x-auto leading-relaxed">
            {metaTagCode}
          </pre>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Tip: Untuk WordPress gunakan plugin seperti <em>WPCode / Insert Headers and Footers</em>. Untuk Blogger, buka menu <strong>Tema → Edit HTML</strong> dan tempel tepat di bawah <code className="font-mono">&lt;head&gt;</code>.
          </p>
        </div>

        {/* 2. DNS TXT */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Server className="w-4 h-4 text-slate-500" />
                <span>2. DNS TXT Verification Record</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Masuk ke pengaturan DNS domain Anda (Cloudflare, cPanel Zone Editor, Niagahoster, Rumahweb, atau Namecheap), tambahkan record TXT di bawah ini, lalu tunggu propagasi DNS (5–30 menit).
              </p>
            </div>
            <button
              type="button"
              onClick={() => void copySnippet('dns', verifyToken, 'Token DNS TXT')}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              {copiedId === 'dns' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedId === 'dns' ? 'Tersalin' : 'Salin Value TXT'}</span>
            </button>
          </div>
          <pre className="bg-slate-950 text-slate-100 p-3.5 rounded-lg text-xs font-mono overflow-x-auto leading-relaxed">
            {dnsRecordCode}
          </pre>
        </div>

        {/* 3. HTML File */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <FileCode2 className="w-4 h-4 text-slate-500" />
                <span>3. HTML File Verification (Root Public Directory)</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Unduh file HTML verifikasi lalu unggah ke folder root public website Anda (contoh: <code className="font-mono">public_html/</code> atau <code className="font-mono">htdocs/</code>) agar dapat diakses via browser.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownloadVerificationFile}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh File HTML</span>
              </button>
              <button
                type="button"
                onClick={() => void copySnippet('html_file', htmlFileContent, 'Isi File Verifikasi')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                {copiedId === 'html_file' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedId === 'html_file' ? 'Tersalin' : 'Salin Isi File'}</span>
              </button>
            </div>
          </div>
          <pre className="bg-slate-950 text-slate-100 p-3.5 rounded-lg text-xs font-mono overflow-x-auto leading-relaxed">
            {htmlFileSummary}
          </pre>
        </div>
      </div>

      {/* SECTION B: SDK & MONETIZATION */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Bagian 2 — Instalasi Script SDK Iklan &amp; Link Wrapper
            </h2>
          </div>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            SDK_BASE_URL: {configuredOrigin || 'NOT CONFIGURED'}
          </span>
        </div>

        {runtimeConfig && !runtimeConfig.sdkUsesPublicDomain && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 text-xs text-amber-900 dark:text-amber-200 space-y-1">
            <p className="font-bold">Status SDK_BASE_URL: NOT CONFIGURED (Menunggu URL Production)</p>
            <p className="leading-relaxed">
              Konfigurasi URL Production belum tersedia dan fallback ke host Preview (<code>ais-pre</code> / <code>ais-dev</code>) sengaja dinonaktifkan. Isi Secret <code>SDK_BASE_URL</code> dengan domain publik Google Cloud Run atau custom domain agar Blogger dan situs eksternal dapat memuat SDK tanpa cookie atau login.
            </p>
          </div>
        )}

        {/* 4. Ad Exchange SDK */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                4. Ad Exchange SDK &amp; Pemasangan Unit Iklan
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Pasang tag <code className="font-mono">&lt;script&gt;</code> sekali di layout website, lalu tempatkan elemen{' '}
                <code className="font-mono">&lt;div class=&quot;shortlinku-ad&quot;&gt;</code> pada lokasi tempat iklan ingin tampil.{' '}
                {sampleAdUnit
                  ? `Menampilkan Ad Unit aktif "${sampleAdUnit.name}" (${sampleAdUnit.id}).`
                  : 'Buat Ad Unit terlebih dahulu di menu Ad Units untuk mendapatkan data-unit ID unik.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onGoToAdUnits}
                className="inline-flex items-center gap-1 px-3 py-1.5 border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>{sampleAdUnit ? 'Lihat Ad Units' : '+ Buat Ad Unit'}</span>
              </button>
              <button
                type="button"
                onClick={() => void copySnippet('ad_sdk', fullAdEmbedCode, 'Kode Ad Exchange SDK')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                {copiedId === 'ad_sdk' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedId === 'ad_sdk' ? 'Tersalin' : 'Salin Kode SDK'}</span>
              </button>
            </div>
          </div>
          <pre className="bg-slate-950 text-slate-100 p-3.5 rounded-lg text-xs font-mono overflow-x-auto leading-relaxed">
            {fullAdEmbedCode}
          </pre>
        </div>

        {/* 5. Link Wrapper SDK */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                5. JavaScript Link Wrapper SDK (Monetisasi Tautan Website)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Muat script berikut sebelum penutup{' '}
                <code className="font-mono">&lt;/body&gt;</code> untuk membungkus URL eksternal di website Anda secara otomatis menjadi tautan Shortlinku. Atur{' '}
                <code className="font-mono">data-mode=&quot;monetized&quot;</code> (iklan penuh) atau{' '}
                <code className="font-mono">data-mode=&quot;direct&quot;</code>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void copySnippet('link_sdk', linkWrapperCode, 'Script Link Wrapper SDK')}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              {copiedId === 'link_sdk' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedId === 'link_sdk' ? 'Tersalin' : 'Salin Script Wrapper'}</span>
            </button>
          </div>
          <pre className="bg-slate-950 text-slate-100 p-3.5 rounded-lg text-xs font-mono overflow-x-auto leading-relaxed">
            {linkWrapperCode}
          </pre>
        </div>

        {/* 6. Platform Guides */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                6. Panduan Pemasangan Berdasarkan Platform Website
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'html', label: 'HTML / PHP' },
                  { key: 'wordpress', label: 'WordPress' },
                  { key: 'blogger', label: 'Blogger' },
                  { key: 'react', label: 'React / Next.js' },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setCmsGuide(item.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    cmsGuide === item.key
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {cmsGuide === 'html' && (
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
              <ol className="list-decimal pl-5 space-y-1.5">
                <li>
                  Buka file <code className="font-mono">index.html</code> atau template header utama situs Anda.
                </li>
                <li>
                  Tempelkan <strong>Meta Tag Verifikasi</strong> tepat sebelum tag penutup{' '}
                  <code className="font-mono">&lt;/head&gt;</code>.
                </li>
                <li>
                  Tempelkan container <code className="font-mono">&lt;div class=&quot;shortlinku-ad&quot;&gt;</code> di area konten/sidebar dan tag{' '}
                  <code className="font-mono">&lt;script&gt;</code> sebelum <code className="font-mono">&lt;/body&gt;</code>.
                </li>
                <li>
                  Simpan file, unggah ke server hosting, lalu klik tombol <strong>Cek Verifikasi Live</strong> di bagian atas halaman ini.
                </li>
              </ol>
            </div>
          )}

          {cmsGuide === 'wordpress' && (
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
              <ol className="list-decimal pl-5 space-y-1.5">
                <li>
                  Instal plugin gratis <strong>WPCode (Insert Headers and Footers)</strong> atau buka{' '}
                  <strong>Tampilan → Editor Berkas Tema → header.php / footer.php</strong>.
                </li>
                <li>
                  Tempelkan <strong>Meta Tag Verifikasi</strong> ke kolom <em>Header</em> dan script SDK ke kolom <em>Footer</em>.
                </li>
                <li>
                  Untuk memasang unit iklan di dalam postingan/widget, tambahkan blok <strong>Custom HTML</strong> di Gutenberg/Widget Sidebar dan tempelkan tag{' '}
                  <code className="font-mono">{adSlotHtmlCode}</code>.
                </li>
                <li>
                  Bersihkan cache plugin (WP Rocket / LiteSpeed Cache / Cloudflare) sebelum menekan <strong>Cek Verifikasi Live</strong>.
                </li>
              </ol>
            </div>
          )}

          {cmsGuide === 'blogger' && (
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
              <ol className="list-decimal pl-5 space-y-1.5">
                <li>
                  Masuk ke dashboard Blogger → menu <strong>Tema</strong> → klik panah samping tombol Sesuaikan → pilih <strong>Edit HTML</strong>.
                </li>
                <li>
                  Cari tag <code className="font-mono">&lt;head&gt;</code>, lalu tempelkan <strong>Meta Tag Verifikasi</strong> tepat di bawahnya.
                </li>
                <li>
                  Untuk script SDK, gulir ke bagian paling bawah sebelum{' '}
                  <code className="font-mono">&lt;/body&gt;</code> lalu tempelkan script Ad Exchange / Link Wrapper (pastikan atribut HTML valid XML).
                </li>
                <li>
                  Klik <strong>Simpan</strong> tema, lalu tambahkan gadget <strong>HTML/JavaScript</strong> di menu Tata Letak untuk menempatkan container unit iklan.
                </li>
              </ol>
            </div>
          )}

          {cmsGuide === 'react' && (
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
              <ol className="list-decimal pl-5 space-y-1.5">
                <li>
                  Untuk verifikasi Meta Tag, tambahkan pada <code className="font-mono">index.html</code> (Vite/CRA) atau{' '}
                  <code className="font-mono">metadata.other</code> di <code className="font-mono">app/layout.tsx</code> (Next.js App Router).
                </li>
                <li>
                  Muat SDK di client-side menggunakan <code className="font-mono">useEffect</code> atau{' '}
                  <code className="font-mono">&lt;Script strategy=&quot;afterInteractive&quot; /&gt;</code> dengan{' '}
                  <code className="font-mono">src=&quot;{origin}/sdk/adnetwork.js&quot;</code>.
                </li>
                <li>
                  Render slot iklan via komponen JSX dengan{' '}
                  <code className="font-mono">&lt;div className=&quot;shortlinku-ad&quot; data-unit=&quot;{unitIdValue}&quot; data-size=&quot;{unitSizeValue}&quot; /&gt;</code>.
                </li>
              </ol>
            </div>
          )}
        </div>
      </div>

      {/* SECTION C: WEBHOOK & TROUBLESHOOTING */}
      <div className="space-y-4">
        <div className="flex items-center gap-2 pt-1">
          <Webhook className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Bagian 3 — Webhook Payload Event &amp; Checklist Verifikasi
          </h2>
        </div>

        {/* 7. Webhook Payload */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                7. Format Webhook Payload Event Real-Time
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Jika Anda mengisi Webhook URL pada domain di menu My Website, server Shortlinku akan mengirim HTTP POST JSON ke endpoint Anda untuk event{' '}
                <code className="font-mono">ad:impression</code>, <code className="font-mono">ad:click</code>, dan{' '}
                <code className="font-mono">link:click</code>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void copySnippet('webhook', webhookPayloadCode, 'Contoh Payload Webhook')}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              {copiedId === 'webhook' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedId === 'webhook' ? 'Tersalin' : 'Salin Payload'}</span>
            </button>
          </div>
          <pre className="bg-slate-950 text-slate-100 p-3.5 rounded-lg text-xs font-mono overflow-x-auto leading-relaxed">
            {webhookPayloadCode}
          </pre>
        </div>

        {/* 8. Troubleshooting Checklist */}
        <div className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 rounded-xl p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              <span>Checklist &amp; Pemecahan Masalah Integrasi</span>
            </h3>
            <button
              type="button"
              onClick={onGoToHelpCenter}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer self-start sm:self-auto"
            >
              <span>Buka Pusat Bantuan Lengkap</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
          <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
              <span>
                <strong>Verifikasi gagal terdeteksi?</strong> Pastikan perubahan HTML sudah disimpan, bersihkan cache CDN/Cloudflare, dan pastikan website dapat diakses publik tanpa mode &quot;Coming Soon&quot; / password proteksi.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
              <span>
                <strong>Iklan belum tampil setelah script dipasang?</strong> Pastikan status website Anda sudah <strong>VERIFIED</strong>, Ad Unit berada dalam status aktif, dan nonaktifkan sementara AdBlocker browser saat mengetes.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
              <span>
                <strong>Masih terkendala DNS atau firewall hosting?</strong> Ajukan review verifikasi manual oleh Admin melalui menu <strong>Support Center</strong> dengan menyertakan nama domain Anda.
              </span>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
};
