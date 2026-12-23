import React, { useCallback, useEffect, useState } from 'react';
import { AccountRestrictionInfo, AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { LanguageProvider } from './context/LanguageContext';
import { CurrencyProvider, useCurrency } from './context/CurrencyContext';
import { LandingPage } from './components/LandingPage';
import { PublicPagesView, PublicPageSlug } from './components/PublicPagesView';
import { AuthPages } from './components/AuthPages';
import { PublisherDashboard } from './components/PublisherDashboard';
import { AdvertiserDashboard } from './components/AdvertiserDashboard';
import { AdminPanel } from './components/AdminPanel';
import { MonetizedGatePage } from './components/MonetizedGatePage';
import { AccountRestrictionScreen } from './components/AccountRestrictionScreen';
import { MaintenanceScreen } from './components/MaintenanceScreen';
import { HelpCenterPortal } from './components/HelpCenterPortal';
import { ArticlesPortal } from './components/ArticlesPortal';
import { PaymentProofsPage } from './components/PaymentProofsPage';
import { WhyThisAdPage } from './components/WhyThisAdPage';
import { VerifyEmailPage } from './components/VerifyEmailPage';
import { ProfileCompletionPage } from './components/ProfileCompletionPage';
import { TopProgressBar } from './components/TopProgressBar';
import { ToastContainer, ToastMessage } from './components/ToastBar';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { generateId } from './lib/defaults';
import { requestAppealEmailLink, resolveEmailAppealToken } from './lib/dbService';
import { normalizeLegacyAdvertiserSubPath } from './lib/advertiserRoutes';

type ViewName =
  | 'landing'
  | 'about'
  | 'publisher'
  | 'advertiser_public'
  | 'pricing'
  | 'how-it-works'
  | 'features'
  | 'docs'
  | 'contact'
  | 'terms'
  | 'privacy'
  | 'login'
  | 'register'
  | 'forgot'
  | 'reset-password'
  | 'reset-password-success'
  | 'dashboard'
  | 'advertiser'
  | 'admin'
  | 'admin-login'
  | 'help'
  | 'articles'
  | 'payment-proofs'
  | 'whythisad'
  | 'verify-email'
  | 'complete-profile'
  | 'appeal'
  | 'go'
  | 'direct-go';

interface ParsedRoute {
  view: ViewName;
  param?: string;
  initialArticleSlug?: string;
}

function parseRoute(pathname: string, historyState?: any): ParsedRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean.startsWith('/go/')) return { view: 'go', param: clean.slice(4) };
  if (clean.startsWith('/direct-go/')) return { view: 'direct-go', param: clean.slice(11) };
  if (
    (clean === '/artikel' || clean.startsWith('/artikel/')) &&
    historyState?.monetizedGate?.slugOrCode
  ) {
    const restSlug = clean.startsWith('/artikel/') ? clean.slice(9).replace(/^\/+|\/+$/g, '') : undefined;
    return {
      view: historyState.monetizedGate.mode === 'direct' ? 'direct-go' : 'go',
      param: String(historyState.monetizedGate.slugOrCode),
      initialArticleSlug: restSlug,
    };
  }
  if (clean === '/artikel') return { view: 'articles', param: '' };
  if (clean.startsWith('/artikel/')) {
    return { view: 'articles', param: clean.slice(9).replace(/^\/+|\/+$/g, '') };
  }
  if (clean === '/about') return { view: 'about' };
  if (clean === '/for-publishers' || clean === '/for-publisher') return { view: 'publisher' };
  if (clean === '/advertiser') return { view: 'advertiser_public' };
  if (clean === '/pricing') return { view: 'pricing' };
  if (clean === '/how-it-works') return { view: 'how-it-works' };
  if (clean === '/features') return { view: 'features' };
  if (clean === '/docs' || clean === '/documentation') return { view: 'docs' };
  if (clean === '/contact') return { view: 'contact' };
  if (clean === '/terms') return { view: 'terms' };
  if (clean === '/privacy') return { view: 'privacy' };
  if (clean === '/login') return { view: 'login' };
  if (clean === '/register') return { view: 'register' };
  if (clean === '/reset-password/success' || clean === '/reset-password-success') {
    return { view: 'reset-password-success' };
  }
  if (clean === '/reset-password') return { view: 'reset-password' };
  if (clean === '/verify-email') return { view: 'verify-email' };
  if (clean === '/complete-profile' || clean === '/lengkapi-profil') return { view: 'complete-profile' };
  if (clean === '/appeal') return { view: 'appeal' };
  if (clean === '/publisher' || clean.startsWith('/publisher/')) {
    return { view: 'dashboard', param: clean.slice(10).replace(/^\/+|\/+$/g, '') };
  }
  if (clean === '/dashboard' || clean.startsWith('/dashboard/')) {
    return { view: 'dashboard', param: clean.slice(10).replace(/^\/+|\/+$/g, '') };
  }
  if (clean === '/advertiser/dashboard' || clean.startsWith('/advertiser/dashboard/')) {
    const rest = clean.startsWith('/advertiser/dashboard/')
      ? clean.slice('/advertiser/dashboard/'.length)
      : '';
    const norm = normalizeLegacyAdvertiserSubPath(rest);
    return { view: 'advertiser', param: norm.subPath };
  }
  if (clean.startsWith('/advertiser/')) {
    const rest = clean.slice('/advertiser/'.length).replace(/^\/+|\/+$/g, '');
    const norm = normalizeLegacyAdvertiserSubPath(rest);
    return { view: 'advertiser', param: norm.subPath };
  }
  if (clean === '/admin/login' || clean === '/admin/log-in') {
    return { view: 'admin-login', param: clean === '/admin/log-in' ? 'log-in' : 'login' };
  }
  if (clean === '/admin') return { view: 'admin', param: '' };
  if (clean === '/admin/dashboard' || clean.startsWith('/admin/dashboard/')) {
    const rest = clean.startsWith('/admin/dashboard/')
      ? clean.slice('/admin/dashboard/'.length)
      : '';
    return { view: 'admin', param: rest.replace(/^\/+|\/+$/g, '') };
  }
  if (clean === '/help' || clean === '/pusat-bantuan') return { view: 'help', param: '' };
  if (clean.startsWith('/pusat-bantuan/')) {
    return { view: 'help', param: clean.slice('/pusat-bantuan/'.length).replace(/^\/+|\/+$/g, '') };
  }
  if (clean.startsWith('/help/')) {
    return { view: 'help', param: clean.slice('/help/'.length).replace(/^\/+|\/+$/g, '') };
  }
  if (clean === '/bukti-pembayaran' || clean === '/payment-proofs') return { view: 'payment-proofs' };
  if (clean === '/whythisad' || clean.startsWith('/whythisad/')) return { view: 'whythisad' };
  return { view: 'landing' };
}

const PUBLIC_PAGE_TITLES: Partial<Record<ViewName, { title: string; desc: string }>> = {
  about: {
    title: 'About Us',
    desc: 'Tentang platform jaringan periklanan digital dan monetisasi website.',
  },
  publisher: {
    title: 'Publisher Platform',
    desc: 'Monetisasi website, ad unit otomatis, dan tautan dengan bagi hasil kompetitif.',
  },
  advertiser_public: {
    title: 'Advertiser Network',
    desc: 'Pasang iklan tertarget negara, perangkat, OS, browser, dan kategori website.',
  },
  pricing: {
    title: 'Pricing & CPM Rates',
    desc: 'Daftar tarif CPM/CPC per negara dan paket Premium Membership.',
  },
  'how-it-works': {
    title: 'How It Works',
    desc: 'Cara kerja Publisher, Advertiser, dan mesin Ad Exchange real-time.',
  },
  features: {
    title: 'Features',
    desc: 'Fitur lengkap Ad Exchange, Anti-Fraud, WebSockets, Multi-Currency, dan API.',
  },
  docs: {
    title: 'Developer Documentation',
    desc: 'Dokumentasi JavaScript Ad SDK, REST API v1, WordPress, dan Conversion Pixel.',
  },
  contact: {
    title: 'Contact Us',
    desc: 'Hubungi tim dukungan operasional dan kemitraan.',
  },
  terms: {
    title: 'Terms of Service',
    desc: 'Syarat dan ketentuan penggunaan jaringan periklanan.',
  },
  privacy: {
    title: 'Privacy Policy',
    desc: 'Kebijakan privasi dan perlindungan data pengunjung & pengguna.',
  },
  articles: {
    title: 'Artikel & Wawasan',
    desc: 'Kumpulan artikel berita digital, olahraga, resep masakan Nusantara, dan panduan belanja cerdas.',
  },
  help: {
    title: 'Pusat Bantuan',
    desc: 'Tutorial, pelatihan monetisasi, panduan Publisher, Advertiser, keamanan akun, dan FAQ resmi.',
  },
  'payment-proofs': {
    title: 'Bukti Pembayaran Publisher',
    desc: 'Daftar transparan penarikan dana Publisher yang telah dibayarkan, disetujui, ditolak, maupun dikembalikan oleh Admin.',
  },
  whythisad: {
    title: 'Mengapa Iklan Ini',
    desc: 'Informasi pengiklan, alasan penargetan, dan pengaturan privasi iklan di jaringan Shortlinku.',
  },
  'verify-email': {
    title: 'Aktivasi Email Akun',
    desc: 'Verifikasi tautan aktivasi pendaftaran akun Shortlinku.',
  },
  'complete-profile': {
    title: 'Lengkapi Profil Akun Anda',
    desc: 'Lengkapi data profil wajib Shortlinku Anda sebelum mengakses dashboard.',
  },
  appeal: {
    title: 'Portal Pengajuan Banding Akun',
    desc: 'Portal resmi untuk mengajukan banding sanksi Suspend Sementara, Banned Sementara, maupun Banned Permanen.',
  },
  'reset-password': {
    title: 'Buat Kata Sandi Baru',
    desc: 'Atur ulang kata sandi baru untuk akun Shortlinku Anda.',
  },
  'reset-password-success': {
    title: 'Kata Sandi Berhasil Diperbarui!',
    desc: 'Kata sandi akun Shortlinku Anda telah berhasil diperbarui.',
  },
};

function AppRouter() {
  const {
    firebaseUser,
    profile,
    isAdmin,
    platformSettings,
    restrictedAccountNotice,
    clearRestriction,
    setExternalRestrictionNotice,
    maintenanceKickNotice,
    clearMaintenanceKickNotice,
    cancelPendingAccountDeletion,
    reactivateDeactivatedAccount,
    resendVerification,
    logout,
    refreshAccount,
    needsProfileCompletion,
    googleRedirectCompleted,
    clearGoogleRedirectCompleted,
    loading,
  } = useAuth();
  const { syncFromSettings } = useCurrency();
  const [route, setRoute] = useState<ParsedRoute>(() =>
    parseRoute(window.location.pathname, window.history.state)
  );
  const [resetSuccessVerified, setResetSuccessVerified] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [appealTokenLoading, setAppealTokenLoading] = useState(false);
  const [appealTokenError, setAppealTokenError] = useState<string | null>(null);
  const [appealRecoveryEmail, setAppealRecoveryEmail] = useState('');
  const [appealRecoveryBusy, setAppealRecoveryBusy] = useState(false);
  const [appealRecoveryMsg, setAppealRecoveryMsg] = useState<string | null>(null);

  const referralFromQuery = new URLSearchParams(window.location.search).get('ref') || undefined;

  useEffect(() => {
    syncFromSettings(platformSettings);
  }, [platformSettings, syncFromSettings]);

  useEffect(() => {
    const onPopState = () => setRoute(parseRoute(window.location.pathname, window.history.state));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (route.view !== 'appeal') return;
    const token = new URLSearchParams(window.location.search).get('token')?.trim() || '';
    if (!token) {
      if (!restrictedAccountNotice) {
        setAppealTokenError('Tautan banding tidak lengkap atau token akses portal banding tidak ditemukan.');
      }
      return;
    }
    let active = true;
    setAppealTokenLoading(true);
    setAppealTokenError(null);
    resolveEmailAppealToken(token)
      .then((res) => {
        if (!active) return;
        const r = res.restriction || {};
        const suspendedMs =
          Number(r.suspendedUntilMs || 0) || (r.suspendedUntil ? new Date(r.suspendedUntil).getTime() : 0);
        const bannedMs =
          Number(r.bannedUntilMs || 0) || (r.bannedUntil ? new Date(r.bannedUntil).getTime() : 0);
        const notice: AccountRestrictionInfo = {
          uid: String(r.uid || ''),
          username: String(r.username || ''),
          fullName: String(r.fullName || ''),
          email: String(r.email || ''),
          status: r.status === 'suspended' ? 'suspended' : 'banned',
          suspendDays: Number(r.suspendDays || 0) || undefined,
          suspendedAt: r.suspendedAt ? String(r.suspendedAt) : undefined,
          suspendedUntil: r.suspendedUntil ? String(r.suspendedUntil) : undefined,
          suspendedUntilMs: suspendedMs || undefined,
          banType: r.banType === 'permanent' ? 'permanent' : 'temporary',
          bannedAt: r.bannedAt ? String(r.bannedAt) : undefined,
          bannedUntil: r.bannedUntil ? String(r.bannedUntil) : undefined,
          bannedUntilMs: bannedMs || undefined,
          sanctionType: r.sanctionType ? String(r.sanctionType) : undefined,
          violationCategory: r.violationCategory ? String(r.violationCategory) : undefined,
          reason: String(r.reason || ''),
          moderationSource: r.source === 'auto_system' || r.moderationSource === 'auto_system' ? 'auto_system' : 'admin',
          appealAccessToken: res.appealAccessToken,
          activeSanction: res.activeSanction,
          appeals: res.appeals,
        };
        setExternalRestrictionNotice(notice);
      })
      .catch((err: any) => {
        if (!active) return;
        setAppealTokenError(err?.message || 'Tautan portal banding tidak valid atau telah kedaluwarsa.');
      })
      .finally(() => {
        if (active) setAppealTokenLoading(false);
      });
    return () => {
      active = false;
    };
  }, [route.view, setExternalRestrictionNotice]);

  // Sync global SEO metadata, canonical URL, OpenGraph, Twitter Card, verification tags, analytics & favicon
  useEffect(() => {
    const upsertMeta = (attr: 'name' | 'property', key: string, content?: string) => {
      const selector = `meta[${attr}="${key}"]`;
      let el = document.querySelector<HTMLMetaElement>(selector);
      const val = (content || '').trim();
      if (!val) {
        if (el) el.remove();
        return;
      }
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.content = val;
    };

    const resolveAbsoluteUrl = (raw?: string) => {
      const val = (raw || '').trim();
      if (!val) return '';
      if (/^(https?:|data:|blob:)/i.test(val)) return val;
      if (val.startsWith('/')) return `${window.location.origin}${val}`;
      return `${window.location.origin}/${val}`;
    };

    const normalizeCanonicalPolicy = (rawUrl: string): string => {
      try {
        const parsed = new URL(rawUrl);
        const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
        if (platformSettings.canonicalForceHttps && !isLocal && parsed.protocol === 'http:') {
          parsed.protocol = 'https:';
        }
        if (!isLocal) {
          if (platformSettings.canonicalWwwPolicy === 'force_www' && !parsed.hostname.startsWith('www.')) {
            parsed.hostname = `www.${parsed.hostname}`;
          } else if (platformSettings.canonicalWwwPolicy === 'strip_www' && parsed.hostname.startsWith('www.')) {
            parsed.hostname = parsed.hostname.slice(4);
          }
        }
        if (platformSettings.canonicalTrailingSlash === 'always' && !parsed.pathname.endsWith('/')) {
          parsed.pathname = `${parsed.pathname}/`;
        } else if (platformSettings.canonicalTrailingSlash === 'never' && parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
          parsed.pathname = parsed.pathname.replace(/\/+$/, '');
        }
        return parsed.toString();
      } catch {
        return rawUrl;
      }
    };

    const siteName = (platformSettings.siteName || 'Shortlinku').trim();
    const pageMeta = PUBLIC_PAGE_TITLES[route.view];
    const baseSeoTitle = (platformSettings.seoTitle || `${siteName} — Digital Advertising Network`).trim();
    const seoTitle = pageMeta ? `${pageMeta.title} — ${siteName}` : baseSeoTitle;
    const seoDescription = (pageMeta?.desc || platformSettings.seoDescription || '').trim();
    const ogTitle = pageMeta ? seoTitle : (platformSettings.ogTitle || seoTitle).trim();
    const ogDescription = pageMeta ? seoDescription : (platformSettings.ogDescription || seoDescription).trim();

    const baseCanonical = (
      platformSettings.canonicalUrl ||
      platformSettings.siteUrl ||
      window.location.origin
    )
      .trim()
      .replace(/\/+$/, '');
    const currentPath = window.location.pathname || '/';
    const rawCanonical =
      platformSettings.seoAutoCanonical !== false
        ? `${baseCanonical}${currentPath === '/' ? '/' : currentPath}`
        : baseCanonical || `${window.location.origin}/`;
    const resolvedCanonical = normalizeCanonicalPolicy(rawCanonical);

    const ogImg = resolveAbsoluteUrl(platformSettings.ogImageUrl);
    const twitterImg = resolveAbsoluteUrl(platformSettings.twitterImageUrl || platformSettings.ogImageUrl);

    if (
      route.view !== 'articles' &&
      route.view !== 'help' &&
      route.view !== 'go' &&
      route.view !== 'direct-go'
    ) {
      document.title = seoTitle;
    }

    let canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.rel = 'canonical';
      document.head.appendChild(canonicalEl);
    }
    canonicalEl.href = resolvedCanonical;

    upsertMeta('name', 'description', seoDescription);
    upsertMeta('name', 'keywords', platformSettings.seoKeywords);
    upsertMeta('name', 'author', platformSettings.seoAuthor || siteName);
    upsertMeta('name', 'robots', platformSettings.seoRobots || 'index, follow');
    upsertMeta('name', 'google-site-verification', platformSettings.googleSiteVerification);
    upsertMeta('name', 'msvalidate.01', platformSettings.bingSiteVerification);

    upsertMeta('property', 'og:type', 'website');
    upsertMeta('property', 'og:site_name', siteName);
    upsertMeta('property', 'og:title', ogTitle);
    upsertMeta('property', 'og:description', ogDescription);
    upsertMeta('property', 'og:url', resolvedCanonical);
    upsertMeta('property', 'og:image', ogImg);

    upsertMeta('name', 'twitter:card', platformSettings.twitterCardType || 'summary_large_image');
    upsertMeta('name', 'twitter:title', ogTitle);
    upsertMeta('name', 'twitter:description', ogDescription);
    upsertMeta('name', 'twitter:site', platformSettings.twitterHandle);
    upsertMeta('name', 'twitter:image', twitterImg);

    // Custom meta tags (strictly sanitized attributes only)
    document.querySelectorAll('meta[data-sl-custom-meta="1"]').forEach((node) => node.remove());
    if (Array.isArray(platformSettings.customMetaTags)) {
      for (const tag of platformSettings.customMetaTags.slice(0, 25)) {
        const attrType = tag?.attrType === 'property' ? 'property' : 'name';
        const key = String(tag?.key || '').trim();
        const content = String(tag?.content || '').trim();
        if (!key || !content || !/^[a-zA-Z0-9._:-]{1,64}$/.test(key)) continue;
        const m = document.createElement('meta');
        m.setAttribute('data-sl-custom-meta', '1');
        m.setAttribute(attrType, key);
        m.content = content.slice(0, 500);
        document.head.appendChild(m);
      }
    }

    // Parse only <meta> tags from headerScriptsHtml (never eval arbitrary inline scripts)
    document.querySelectorAll('meta[data-sl-header-meta="1"]').forEach((node) => node.remove());
    if (platformSettings.headerScriptsHtml && platformSettings.headerScriptsHtml.trim()) {
      try {
        const parsedDoc = new DOMParser().parseFromString(platformSettings.headerScriptsHtml, 'text/html');
        const metas = parsedDoc.head.querySelectorAll('meta');
        metas.forEach((srcMeta, idx) => {
          if (idx >= 15) return;
          const attrName = srcMeta.getAttribute('name');
          const attrProp = srcMeta.getAttribute('property');
          const attrContent = srcMeta.getAttribute('content');
          const key = (attrName || attrProp || '').trim();
          if (!key || !attrContent || !/^[a-zA-Z0-9._:-]{1,64}$/.test(key)) return;
          const m = document.createElement('meta');
          m.setAttribute('data-sl-header-meta', '1');
          m.setAttribute(attrName ? 'name' : 'property', key);
          m.content = attrContent.trim().slice(0, 500);
          document.head.appendChild(m);
        });
      } catch {
        // Ignore malformed header HTML
      }
    }

    // Validated Google Analytics 4 (G-XXXXXXXXXX)
    const ga4Raw = String(platformSettings.ga4MeasurementId || '').trim().toUpperCase();
    const ga4Valid = /^G-[A-Z0-9]{4,20}$/.test(ga4Raw) ? ga4Raw : '';
    const existingGa4Src = document.getElementById('shortlinku-ga4-src') as HTMLScriptElement | null;
    const existingGa4Init = document.getElementById('shortlinku-ga4-init') as HTMLScriptElement | null;
    if (ga4Valid) {
      if (!existingGa4Src || existingGa4Src.dataset.gaId !== ga4Valid) {
        existingGa4Src?.remove();
        existingGa4Init?.remove();
        const s = document.createElement('script');
        s.id = 'shortlinku-ga4-src';
        s.async = true;
        s.dataset.gaId = ga4Valid;
        s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4Valid)}`;
        document.head.appendChild(s);

        const init = document.createElement('script');
        init.id = 'shortlinku-ga4-init';
        init.textContent = `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${ga4Valid}');`;
        document.head.appendChild(init);
      }
    } else {
      existingGa4Src?.remove();
      existingGa4Init?.remove();
    }

    // Validated Google Tag Manager (GTM-XXXXXXX)
    const gtmRaw = String(platformSettings.gtmContainerId || '').trim().toUpperCase();
    const gtmValid = /^GTM-[A-Z0-9]{4,20}$/.test(gtmRaw) ? gtmRaw : '';
    const existingGtm = document.getElementById('shortlinku-gtm-init') as HTMLScriptElement | null;
    if (gtmValid) {
      if (!existingGtm || existingGtm.dataset.gtmId !== gtmValid) {
        existingGtm?.remove();
        const gtm = document.createElement('script');
        gtm.id = 'shortlinku-gtm-init';
        gtm.dataset.gtmId = gtmValid;
        gtm.textContent = `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${gtmValid}');`;
        document.head.appendChild(gtm);
      }
    } else {
      existingGtm?.remove();
    }

    const schemaId = 'shortlinku-jsonld';
    let schemaEl = document.getElementById(schemaId) as HTMLScriptElement | null;
    if (platformSettings.seoSchemaEnabled !== false) {
      if (!schemaEl) {
        schemaEl = document.createElement('script');
        schemaEl.id = schemaId;
        schemaEl.type = 'application/ld+json';
        document.head.appendChild(schemaEl);
      }
      schemaEl.textContent = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        name: siteName,
        url: baseCanonical || window.location.origin,
        description: seoDescription,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'All',
        ...(ogImg ? { image: ogImg } : {}),
        ...(platformSettings.seoAuthor
          ? { author: { '@type': 'Organization', name: platformSettings.seoAuthor } }
          : {}),
      });
    } else if (schemaEl) {
      schemaEl.remove();
    }

    const resolvedFavicon =
      platformSettings.faviconUrl && platformSettings.faviconUrl !== '/favicon.jpg'
        ? platformSettings.faviconUrl
        : '/favicon.svg';
    const upsertIconLink = (
      selector: string,
      attrs: { rel: string; href: string; type?: string; sizes?: string }
    ) => {
      let el = document.querySelector<HTMLLinkElement>(selector);
      if (!el) {
        el = document.createElement('link');
        el.rel = attrs.rel;
        if (attrs.sizes) el.sizes.value = attrs.sizes;
        document.head.appendChild(el);
      }
      if (attrs.type) el.type = attrs.type;
      if (el.getAttribute('href') !== attrs.href) {
        el.href = attrs.href;
      }
    };
    upsertIconLink('link[rel="icon"][type="image/svg+xml"], link[rel="icon"]:not([sizes])', {
      rel: 'icon',
      type: resolvedFavicon.endsWith('.svg') ? 'image/svg+xml' : undefined,
      href: resolvedFavicon,
    });
    upsertIconLink('link[rel="shortcut icon"]', {
      rel: 'shortcut icon',
      href: resolvedFavicon === '/favicon.svg' ? '/favicon.ico' : resolvedFavicon,
    });
    upsertIconLink('link[rel="apple-touch-icon"]', {
      rel: 'apple-touch-icon',
      sizes: '180x180',
      href: resolvedFavicon === '/favicon.svg' ? '/apple-touch-icon.png' : resolvedFavicon,
    });
    upsertIconLink('link[rel="manifest"]', {
      rel: 'manifest',
      href: '/site.webmanifest',
    });
  }, [
    route.view,
    route.param,
    platformSettings.faviconUrl,
    platformSettings.siteName,
    platformSettings.siteUrl,
    platformSettings.seoTitle,
    platformSettings.seoDescription,
    platformSettings.seoKeywords,
    platformSettings.seoAuthor,
    platformSettings.seoRobots,
    platformSettings.canonicalUrl,
    platformSettings.seoAutoCanonical,
    platformSettings.canonicalForceHttps,
    platformSettings.canonicalWwwPolicy,
    platformSettings.canonicalTrailingSlash,
    platformSettings.googleSiteVerification,
    platformSettings.bingSiteVerification,
    platformSettings.ga4MeasurementId,
    platformSettings.gtmContainerId,
    platformSettings.customMetaTags,
    platformSettings.headerScriptsHtml,
    platformSettings.ogTitle,
    platformSettings.ogDescription,
    platformSettings.ogImageUrl,
    platformSettings.twitterCardType,
    platformSettings.twitterHandle,
    platformSettings.twitterImageUrl,
    platformSettings.seoSchemaEnabled,
  ]);

  useEffect(() => {
    const rawAccent = String(platformSettings.brandAccentColor || '').trim();
    if (/^#[0-9a-fA-F]{6}$/.test(rawAccent)) {
      document.documentElement.style.setProperty('--sl-brand-accent', rawAccent);
      if (rawAccent.toLowerCase() !== '#2563eb') {
        document.documentElement.style.setProperty('--sl-accent', rawAccent);
      }
    }
  }, [platformSettings.brandAccentColor]);

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    const id = generateId('tst');
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  useEffect(() => {
    if (maintenanceKickNotice && route.view !== 'admin' && route.view !== 'admin-login') {
      notify('info', maintenanceKickNotice);
      clearMaintenanceKickNotice();
    }
  }, [maintenanceKickNotice, route.view, notify, clearMaintenanceKickNotice]);

  useEffect(() => {
    if (route.view === 'admin' && isAdmin && window.location.pathname === '/admin') {
      window.history.replaceState({}, '', '/admin/dashboard');
    }
    if (route.view === 'advertiser') {
      const current = window.location.pathname.replace(/\/+$/, '') || '/';
      if (current === '/advertiser/dashboard' || current.startsWith('/advertiser/dashboard/')) {
        const cleanParam = String(route.param || '').replace(/^\/+|\/+$/g, '');
        const nextUrl = cleanParam ? `/advertiser/${cleanParam}` : '/advertiser';
        window.history.replaceState({}, '', nextUrl);
      } else if (current.startsWith('/advertiser/')) {
        const rest = current.slice('/advertiser/'.length);
        const norm = normalizeLegacyAdvertiserSubPath(rest);
        if (norm.wasLegacy) {
          const nextUrl = norm.subPath ? `/advertiser/${norm.subPath}` : '/advertiser';
          window.history.replaceState({}, '', nextUrl);
        }
      }
    }
  }, [route.view, route.param, isAdmin]);

  const navigate = useCallback((view: ViewName, subPath?: string) => {
    const pathMap: Record<ViewName, string> = {
      landing: '/',
      about: '/about',
      publisher: '/for-publishers',
      advertiser_public: '/advertiser',
      pricing: '/pricing',
      'how-it-works': '/how-it-works',
      features: '/features',
      docs: '/docs',
      contact: '/contact',
      terms: '/terms',
      privacy: '/privacy',
      login: '/login',
      register: '/register',
      forgot: '/login',
      'reset-password': '/reset-password',
      'reset-password-success': '/reset-password/success',
      dashboard: '/publisher',
      advertiser: '/advertiser',
      admin: '/admin/dashboard',
      'admin-login': '/admin/login',
      help: '/pusat-bantuan',
      articles: '/artikel',
      'payment-proofs': '/bukti-pembayaran',
      whythisad: '/whythisad',
      'verify-email': '/verify-email',
      'complete-profile': '/complete-profile',
      appeal: '/appeal',
      go: '/go',
      'direct-go': '/direct-go',
    };
    const cleanSub = (subPath || '').replace(/^\/+|\/+$/g, '');
    const normalizedDashSub = cleanSub === 'analytics' ? 'analytics/' : cleanSub;
    const targetPath =
      view === 'dashboard' && normalizedDashSub
        ? `/publisher/${normalizedDashSub}`
        : view === 'advertiser' && cleanSub
        ? `/advertiser/${cleanSub}`
        : view === 'admin' && cleanSub
        ? `/admin/dashboard/${cleanSub}`
        : view === 'articles' && cleanSub
        ? `/artikel/${cleanSub}`
        : view === 'help' && cleanSub
        ? `/pusat-bantuan/${cleanSub}`
        : view === 'admin-login'
        ? cleanSub === 'log-in'
          ? '/admin/log-in'
          : '/admin/login'
        : pathMap[view] || '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setRoute({
      view,
      param:
        view === 'dashboard' ||
        view === 'advertiser' ||
        view === 'admin' ||
        view === 'admin-login' ||
        view === 'articles' ||
        view === 'help'
          ? cleanSub
          : undefined,
    });
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    if (
      needsProfileCompletion &&
      (route.view === 'dashboard' ||
        route.view === 'advertiser' ||
        route.view === 'login' ||
        route.view === 'register' ||
        route.view === 'forgot')
    ) {
      if (window.location.pathname !== '/complete-profile') {
        window.history.replaceState({}, '', '/complete-profile');
      }
      setRoute({ view: 'complete-profile' });
    }
  }, [needsProfileCompletion, route.view]);

  // Redirect authenticated users cleanly after login/register
  const handleAuthSuccess = (info?: {
    role: string;
    isAdmin: boolean;
    restricted?: any;
    needsProfileCompletion?: boolean;
  }) => {
    if (info?.restricted) return;
    const admin = info ? info.isAdmin : isAdmin;
    if (!admin && (info?.needsProfileCompletion || needsProfileCompletion)) {
      navigate('complete-profile');
      return;
    }
    const role = info ? info.role : profile?.role;
    if (admin) navigate('admin', route.view === 'admin' ? route.param : undefined);
    else if (role === 'advertiser') {
      navigate('advertiser', route.view === 'advertiser' ? route.param : undefined);
    } else if (role === 'both') {
      if (route.view === 'advertiser' || profile?.activeWorkspace === 'advertiser') {
        navigate('advertiser', route.view === 'advertiser' ? route.param : undefined);
      } else {
        navigate('dashboard', route.view === 'dashboard' ? route.param : undefined);
      }
    } else {
      navigate('dashboard', route.view === 'dashboard' ? route.param : undefined);
    }
  };

  useEffect(() => {
    if (!googleRedirectCompleted || loading || !firebaseUser) return;
    if (!isAdmin && profile?.uid !== firebaseUser.uid) return;

    handleAuthSuccess({
      role: profile?.role || (isAdmin ? 'admin' : 'publisher'),
      isAdmin,
      restricted: null,
      needsProfileCompletion,
    });

    clearGoogleRedirectCompleted();
  }, [
    googleRedirectCompleted,
    loading,
    firebaseUser,
    profile,
    isAdmin,
    needsProfileCompletion,
    clearGoogleRedirectCompleted,
  ]);

  if (platformSettings.maintenanceMode && route.view !== 'admin' && route.view !== 'admin-login' && !isAdmin) {
    return (
      <>
        <MaintenanceScreen
          settings={platformSettings}
          kickNotice={maintenanceKickNotice}
          onAdminLogin={() => navigate('admin-login')}
          onRefreshStatus={() => void refreshAccount()}
        />
        <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  if (route.view === 'go' && route.param) {
    return (
      <>
        <MonetizedGatePage
          mode="short"
          slugOrCode={route.param}
          initialArticleSlug={route.initialArticleSlug}
          onBackHome={() => navigate('landing')}
        />
        <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  if (route.view === 'direct-go' && route.param) {
    return (
      <>
        <MonetizedGatePage
          mode="direct"
          slugOrCode={route.param}
          initialArticleSlug={route.initialArticleSlug}
          onBackHome={() => navigate('landing')}
        />
        <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  if (
    loading &&
    (route.view === 'dashboard' ||
      route.view === 'advertiser' ||
      route.view === 'complete-profile' ||
      route.view === 'admin' ||
      route.view === 'admin-login')
  ) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <p className="text-sm text-slate-600 dark:text-slate-300">Memuat workspace Shortlinku...</p>
      </div>
    );
  }

  const activeRestriction: AccountRestrictionInfo | null =
    restrictedAccountNotice ||
    (profile &&
    (profile.deletionStatus === 'deleted' || profile.accountStatus === 'deleted') &&
    profile.role !== 'super_admin'
      ? {
          uid: profile.uid,
          username: profile.username,
          fullName: profile.fullName,
          email: profile.email || firebaseUser?.email || '',
          status: 'deleted' as const,
          accountStatus: 'deleted' as const,
          deletedAt: profile.deletedAt,
          reason: profile.deletionReason,
        }
      : profile && profile.accountStatus === 'deactivated' && profile.role !== 'super_admin'
      ? {
          uid: profile.uid,
          username: profile.username,
          fullName: profile.fullName,
          email: profile.email || firebaseUser?.email || '',
          status: 'deactivated' as const,
          accountStatus: 'deactivated' as const,
          deactivatedAt: profile.deactivatedAt,
          reason:
            'Akun Anda saat ini dinonaktifkan sementara. Seluruh saldo dan data tetap aman serta dapat diaktifkan kembali kapan saja.',
        }
      : profile &&
        (profile.deletionStatus === 'pending_deletion' || profile.accountStatus === 'deletion_pending') &&
        profile.role !== 'super_admin'
      ? {
          uid: profile.uid,
          username: profile.username,
          fullName: profile.fullName,
          email: profile.email || firebaseUser?.email || '',
          status: 'pending_deletion' as const,
          accountStatus: 'deletion_pending' as const,
          deletionRequestedAt: profile.deletionRequestedAt,
          scheduledDeletionAt: profile.scheduledDeletionAt || profile.deletionScheduledAt,
          scheduledDeletionMs: profile.scheduledDeletionMs,
          reason: profile.deletionReason,
        }
      : profile &&
        (profile.status === 'pending' || profile.status === 'suspended' || profile.status === 'banned') &&
        profile.role !== 'super_admin'
      ? {
          uid: profile.uid,
          username: profile.username,
          fullName: profile.fullName,
          email: profile.email || firebaseUser?.email || '',
          status: profile.status as 'pending' | 'suspended' | 'banned',
          suspendDays: profile.suspendDays || 7,
          suspendedAt: profile.suspendedAt,
          suspendedUntil: profile.suspendedUntil,
          suspendedUntilMs: profile.suspendedUntilMs,
          banType: profile.banType || 'temporary',
          bannedAt: profile.bannedAt,
          bannedUntil: profile.bannedUntil,
          bannedUntilMs: profile.bannedUntilMs,
          sanctionType: profile.sanctionType,
          violationCategory: profile.violationCategory,
          reason: profile.moderationReason,
          moderationSource: profile.moderationSource || 'admin',
        }
      : null);

  if (route.view === 'verify-email') {
    return (
      <>
        <VerifyEmailPage onNavigate={(v) => navigate(v)} />
        <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  if (activeRestriction && route.view !== 'admin' && route.view !== 'admin-login' && route.view !== 'landing') {
    return (
      <>
        <AccountRestrictionScreen
          restriction={activeRestriction}
          contactEmail={platformSettings.contactEmail || 'support@shortlinku.app'}
          allowAppeals={platformSettings.autoModerationAllowAppeals !== false}
          onExit={async () => {
            await logout();
            clearRestriction();
            navigate('login');
          }}
          onRetryCheck={async () => {
            const result = await refreshAccount();
            if (result && (result.smtpEmailVerified || result.emailVerified) && !result.restrictedStatus) {
              clearRestriction();
              notify('success', 'Email Anda telah terverifikasi! Selamat datang di dashboard Shortlinku.');
              const target =
                result.role === 'advertiser' ||
                (result.role === 'both' && result.activeWorkspace === 'advertiser')
                  ? 'advertiser'
                  : 'dashboard';
              navigate(target);
            }
            return result;
          }}
          onResendActivation={resendVerification}
          onCancelDeletion={async () => {
            await cancelPendingAccountDeletion();
            notify('success', 'Penghapusan akun dibatalkan. Akun Anda aktif kembali dan dapat digunakan seperti biasa.');
            navigate(profile?.role === 'advertiser' ? 'advertiser' : 'dashboard');
          }}
          onReactivateAccount={async () => {
            await reactivateDeactivatedAccount();
            notify('success', 'Akun berhasil diaktifkan kembali! Seluruh fitur, tautan, dan saldo Anda kembali aktif.');
            navigate(profile?.role === 'advertiser' ? 'advertiser' : 'dashboard');
          }}
        />
        <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  if (route.view === 'appeal') {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4">
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            Portal Pengajuan Banding Akun
          </h1>
          {appealTokenLoading ? (
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Memverifikasi tautan akses portal banding Anda...
            </p>
          ) : (
            <>
              <p className="text-xs text-red-700 dark:text-red-300 leading-relaxed">
                {appealTokenError ||
                  'Tautan banding tidak ditemukan atau sudah kedaluwarsa. Masukkan email akun Anda untuk menerima tautan akses portal banding baru.'}
              </p>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!appealRecoveryEmail.trim()) return;
                  setAppealRecoveryBusy(true);
                  setAppealRecoveryMsg(null);
                  try {
                    const res = await requestAppealEmailLink(appealRecoveryEmail);
                    setAppealRecoveryMsg(res.message);
                  } catch (err: any) {
                    setAppealRecoveryMsg(err?.message || 'Gagal mengirim tautan portal banding.');
                  } finally {
                    setAppealRecoveryBusy(false);
                  }
                }}
                className="space-y-3"
              >
                <input
                  type="email"
                  required
                  value={appealRecoveryEmail}
                  onChange={(e) => setAppealRecoveryEmail(e.target.value)}
                  placeholder="Email terdaftar akun Anda"
                  className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
                {appealRecoveryMsg && (
                  <p className="text-xs text-blue-700 dark:text-blue-300">{appealRecoveryMsg}</p>
                )}
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('login')}
                    className="px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Ke Halaman Login
                  </button>
                  <button
                    type="submit"
                    disabled={appealRecoveryBusy}
                    className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {appealRecoveryBusy ? 'Mengirim...' : 'Kirim Tautan Banding'}
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
        <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </div>
    );
  }

  if (
    (route.view === 'dashboard' || route.view === 'advertiser' || route.view === 'complete-profile') &&
    (!firebaseUser || (!profile && !isAdmin))
  ) {
    return (
      <>
        <AuthPages
          initialMode="login"
          referralCode={referralFromQuery}
          onSuccess={handleAuthSuccess}
          onNavigate={(v) => navigate(v)}
          onNotify={notify}
        />
        <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  if (
    needsProfileCompletion &&
    (route.view === 'complete-profile' ||
      route.view === 'dashboard' ||
      route.view === 'advertiser' ||
      route.view === 'login' ||
      route.view === 'register' ||
      route.view === 'forgot')
  ) {
    return (
      <>
        <ProfileCompletionPage
          referralCode={referralFromQuery}
          onSuccess={handleAuthSuccess}
          onNavigate={(v) => navigate(v)}
          onNotify={notify}
        />
        <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  if (route.view === 'complete-profile' && firebaseUser && !needsProfileCompletion) {
    if (isAdmin) {
      return (
        <AdminPanel
          subPath={undefined}
          onSubPathChange={(nextSub) => navigate('admin', nextSub)}
          onNavigate={(v) => navigate(v)}
          onNotify={notify}
        />
      );
    }
    if (profile?.role === 'advertiser' || (profile?.role === 'both' && profile?.activeWorkspace === 'advertiser')) {
      return (
        <>
          <AdvertiserDashboard
            subPath={undefined}
            onSubPathChange={(nextSub) => navigate('advertiser', nextSub)}
            onNavigate={(v) => navigate(v)}
            onNotify={notify}
          />
          <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
        </>
      );
    }
    return (
      <>
        <PublisherDashboard
          subPath={undefined}
          onSubPathChange={(nextSub) => navigate('dashboard', nextSub)}
          onNavigate={(v) => navigate(v)}
          onNotify={notify}
        />
        <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  const publicSlugMap: Partial<Record<ViewName, PublicPageSlug>> = {
    about: 'about',
    publisher: 'publisher',
    advertiser_public: 'advertiser',
    pricing: 'pricing',
    'how-it-works': 'how-it-works',
    features: 'features',
    docs: 'docs',
    contact: 'contact',
    terms: 'terms',
    privacy: 'privacy',
  };
  const isAuthedAdvertiserAtRoot =
    route.view === 'advertiser_public' &&
    Boolean(firebaseUser) &&
    (profile?.role === 'advertiser' ||
      (profile?.role === 'both' && profile?.activeWorkspace === 'advertiser'));
  const publicPageSlug = isAuthedAdvertiserAtRoot ? undefined : publicSlugMap[route.view];

  const routeKey = `${route.view}:${route.param || ''}`;

  return (
    <>
      <TopProgressBar routeKey={routeKey} isLoading={loading} />
      {route.view === 'landing' && (
        <LandingPage onNavigate={(v, sub) => navigate(v, sub)} onNotify={notify} />
      )}
      {publicPageSlug && (
        <PublicPagesView
          page={publicPageSlug}
          onNavigate={(v, sub) => navigate(v, sub)}
          onNotify={notify}
        />
      )}
      {(route.view === 'login' ||
        route.view === 'register' ||
        route.view === 'forgot' ||
        route.view === 'reset-password' ||
        route.view === 'reset-password-success') && (
        <AuthPages
          initialMode={
            route.view === 'reset-password'
              ? 'reset'
              : route.view === 'reset-password-success'
              ? 'reset-success'
              : route.view
          }
          referralCode={referralFromQuery}
          canViewResetSuccess={resetSuccessVerified}
          onPasswordResetSuccess={() => {
            setResetSuccessVerified(true);
            navigate('reset-password-success');
          }}
          onSuccess={handleAuthSuccess}
          onNavigate={(v) => {
            if (v !== 'reset-password-success') {
              setResetSuccessVerified(false);
            }
            navigate(v);
          }}
          onNotify={notify}
        />
      )}
      {route.view === 'dashboard' && (
        <PublisherDashboard
          subPath={route.param}
          onSubPathChange={(nextSub) => navigate('dashboard', nextSub)}
          onNavigate={(v) => navigate(v)}
          onNotify={notify}
        />
      )}
      {(route.view === 'advertiser' ||
        (route.view === 'advertiser_public' &&
          firebaseUser &&
          (profile?.role === 'advertiser' ||
            (profile?.role === 'both' && profile?.activeWorkspace === 'advertiser')))) && (
        <AdvertiserDashboard
          subPath={route.view === 'advertiser' ? route.param : ''}
          onSubPathChange={(nextSub) => navigate('advertiser', nextSub)}
          onNavigate={(v) => navigate(v)}
          onNotify={notify}
        />
      )}
      {(route.view === 'admin' || route.view === 'admin-login') && (
        <AdminPanel
          subPath={route.view === 'admin' ? route.param : undefined}
          forceLoginView={route.view === 'admin-login'}
          onSubPathChange={(nextSub) => navigate('admin', nextSub)}
          onLoginSuccess={() => {
            if (route.view === 'admin-login') {
              navigate('admin');
            }
          }}
          onNavigate={(v) => navigate(v)}
          onNotify={notify}
        />
      )}
      {route.view === 'help' && (
        <HelpCenterPortal
          routeParam={route.param}
          onRouteChange={(nextSub) => navigate('help', nextSub)}
          onBackHome={() => navigate('landing')}
          onNavigate={(v, sub) => navigate(v, sub)}
          onNotify={notify}
        />
      )}
      {route.view === 'articles' && (
        <ArticlesPortal
          routeParam={route.param}
          onRouteChange={(nextSub) => navigate('articles', nextSub)}
          onNavigate={(v, sub) => navigate(v, sub)}
          onNotify={notify}
        />
      )}
      {route.view === 'payment-proofs' && (
        <PaymentProofsPage onNavigate={(v, sub) => navigate(v, sub)} />
      )}
      {route.view === 'whythisad' && (
        <WhyThisAdPage
          onNavigateBack={(retPath) => {
            if (retPath && retPath.startsWith('/')) {
              window.history.pushState({}, '', retPath);
              window.dispatchEvent(new PopStateEvent('popstate'));
            } else {
              navigate('landing');
            }
          }}
        />
      )}
      <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <CurrencyProvider>
          <AuthProvider>
            <AppErrorBoundary>
              <AppRouter />
            </AppErrorBoundary>
          </AuthProvider>
        </CurrencyProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}
