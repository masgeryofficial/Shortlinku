import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Home,
  Menu,
  Search,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fetchArticles } from '../lib/dbService';
import { ARTICLE_CATEGORIES, SEEDED_ARTICLES } from '../lib/articleSeeds';
import {
  getArticleCategoryPath,
  getArticleCategorySlug,
  getArticlePath,
  getArticleUrlSlug,
  resolveArticleRouteParam,
} from '../lib/slugs';
import { Article, ArticleCategory } from '../types';
import { BrandMark } from './BrandMark';
import { LanguageMenu } from './LanguageMenu';
import { MobileBottomNav } from './MobileBottomNav';
import { PublicFooter } from './PublicFooter';

interface ArticlesPortalProps {
  routeParam?: string;
  onRouteChange: (subPath?: string) => void;
  onNavigate: (view: any, subPath?: string) => void;
  onNotify?: (type: 'success' | 'error' | 'info', text: string) => void;
}

const CATEGORY_DESCRIPTIONS: Record<ArticleCategory, string> = {
  Berita: 'Kabar terkini seputar ekonomi digital, keamanan siber, dan infrastruktur internet Nusantara.',
  Sport: 'Liputan olahraga nasional, turnamen internasional, serta analisis strategi dan kebugaran atlet.',
  'Aneka Masak': 'Resep masakan Nusantara otentik, teknik dapur praktis, dan tips sajian keluarga.',
  'Aneka Belanja': 'Panduan memilih gadget produktivitas, bahan dapur segar, dan strategi belanja hemat.',
};

export function ArticlesPortal({
  routeParam,
  onRouteChange,
  onNavigate,
  onNotify,
}: ArticlesPortalProps) {
  const { firebaseUser, platformSettings } = useAuth();
  const [articles, setArticles] = useState<Article[]>(SEEDED_ARTICLES);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    fetchArticles(false)
      .then((list) => {
        if (!mounted) return;
        const mergedMap = new Map<string, Article>();
        for (const seed of SEEDED_ARTICLES) {
          mergedMap.set(seed.id, seed);
        }
        for (const item of list) {
          if (!item?.id) continue;
          const seedFallback = SEEDED_ARTICLES.find((s) => s.id === item.id || s.slug === item.slug);
          mergedMap.set(item.id, {
            ...item,
            imageUrl: item.imageUrl || seedFallback?.imageUrl || '',
          });
        }
        setArticles(
          Array.from(mergedMap.values())
            .filter((a) => a.status === 'published')
            .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        );
      })
      .catch(() => {
        if (mounted) setArticles(SEEDED_ARTICLES);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const resolvedRoute = useMemo(
    () => resolveArticleRouteParam(routeParam, articles, ARTICLE_CATEGORIES),
    [routeParam, articles]
  );

  const selectedCategory: 'Semua' | ArticleCategory =
    resolvedRoute.mode === 'category' && resolvedRoute.category
      ? resolvedRoute.category
      : 'Semua';

  const activeArticle =
    resolvedRoute.mode === 'article' && resolvedRoute.article ? resolvedRoute.article : null;

  useEffect(() => {
    setPage(1);
  }, [selectedCategory, searchQuery, routeParam]);

  useEffect(() => {
    const siteName = (platformSettings.siteName || 'Shortlinku').trim();
    if (activeArticle) {
      document.title = `${activeArticle.title} — Artikel ${siteName}`;
    } else if (selectedCategory !== 'Semua') {
      document.title = `Artikel Kategori ${selectedCategory} — ${siteName}`;
    } else {
      document.title = `Artikel & Wawasan — ${siteName}`;
    }
  }, [activeArticle, selectedCategory, platformSettings.siteName]);

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((art) => {
      if (selectedCategory !== 'Semua' && art.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        art.title.toLowerCase().includes(q) ||
        art.excerpt.toLowerCase().includes(q) ||
        art.content.toLowerCase().includes(q) ||
        art.category.toLowerCase().includes(q) ||
        art.authorName.toLowerCase().includes(q)
      );
    });
  }, [articles, selectedCategory, searchQuery]);

  const pageSize = 9;
  const totalPages = Math.max(1, Math.ceil(filteredArticles.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginatedArticles = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredArticles.slice(start, start + pageSize);
  }, [filteredArticles, currentPage]);

  const relatedArticles = useMemo(() => {
    if (!activeArticle) return [];
    return articles
      .filter((a) => a.id !== activeArticle.id)
      .sort((a, b) => (a.category === activeArticle.category ? -1 : b.category === activeArticle.category ? 1 : 0))
      .slice(0, 3);
  }, [articles, activeArticle]);

  const openAllArticles = (e?: React.MouseEvent) => {
    e?.preventDefault();
    onRouteChange();
  };

  const openCategory = (cat: ArticleCategory, e?: React.MouseEvent) => {
    e?.preventDefault();
    onRouteChange(getArticleCategorySlug(cat));
  };

  const openArticle = (art: Article, e?: React.MouseEvent) => {
    e?.preventDefault();
    onRouteChange(getArticleUrlSlug(art));
  };

  const handleCopyArticleLink = async (art: Article) => {
    const url = `${window.location.origin}${getArticlePath(art)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      onNotify?.('success', 'Link artikel berhasil disalin!');
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      onNotify?.('info', url);
    }
  };

  return (
    <div className="sl-app-shell min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col overflow-x-clip pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-0">
      <header className="sl-navbar bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 sticky top-0 z-30">
        <div className="max-w-7xl w-full mx-auto px-3.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <BrandMark onClick={() => onNavigate('landing')} />

          <nav className="hidden lg:flex items-center gap-6 text-sm font-semibold text-[#64748B] dark:text-slate-300" aria-label="Navigasi Utama">
            <button type="button" onClick={() => onNavigate('landing')} className="hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer">
              Home
            </button>
            <button type="button" onClick={() => onNavigate('features')} className="hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer">
              Features
            </button>
            <button type="button" onClick={() => onNavigate('publisher')} className="hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer">
              Publisher
            </button>
            <button type="button" onClick={() => onNavigate('advertiser_public')} className="hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer">
              Advertiser
            </button>
            <a
              href="/artikel"
              onClick={openAllArticles}
              className="text-[#2563EB] dark:text-blue-400 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Artikel
            </a>
            <a
              href="/pusat-bantuan"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('help');
              }}
              className="hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              Pusat Bantuan
            </a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden sm:flex items-center">
              <LanguageMenu variant="header" compact />
            </div>
            <button
              type="button"
              onClick={() => onNavigate('landing')}
              aria-label="Beranda"
              title="Beranda"
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer shrink-0 transition-colors"
            >
              <Home className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate(firebaseUser ? 'dashboard' : 'login')}
              className="hidden sm:inline-flex items-center justify-center px-4 min-h-[40px] bg-blue-700 hover:bg-blue-800 text-white rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              {firebaseUser ? 'Dashboard' : 'Masuk / Daftar'}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Buka menu navigasi"
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-4 space-y-4">
            <div className="flex items-center justify-between gap-2 sm:hidden pb-3 border-b border-slate-100 dark:border-slate-800">
              <LanguageMenu variant="header" compact onSelectComplete={() => setMobileMenuOpen(false)} />
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate(firebaseUser ? 'dashboard' : 'login');
                }}
                className="px-4 min-h-[40px] bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer"
              >
                {firebaseUser ? 'Dashboard' : 'Masuk'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { route: 'publisher', label: 'Publisher' },
                { route: 'advertiser_public', label: 'Advertiser' },
                { route: 'articles', label: 'Artikel' },
                { route: 'help', label: 'Pusat Bantuan' },
                { route: 'features', label: 'Features' },
                { route: 'pricing', label: 'Pricing' },
                { route: 'docs', label: 'Docs & API' },
                { route: 'contact', label: 'Contact' },
              ].map((item) => (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigate(item.route);
                  }}
                  className="text-left px-3.5 min-h-[44px] rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      <main className="max-w-6xl mx-auto px-3.5 sm:px-6 py-5 sm:py-10 space-y-6 flex-1 w-full">
        {!loading && resolvedRoute.mode === 'not-found' ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-12 text-center space-y-4">
            <BookOpen className="w-10 h-10 text-blue-600 dark:text-blue-400 mx-auto" />
            <div className="space-y-1.5">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                Artikel atau Kategori Tidak Ditemukan
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
                Tautan artikel yang Anda buka mungkin telah diperbarui. Jelajahi daftar artikel terbaru dan kategori lengkap kami di bawah ini.
              </p>
            </div>
            <a
              href="/artikel"
              onClick={openAllArticles}
              className="inline-flex items-center gap-2 px-5 min-h-[42px] bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Lihat Semua Artikel</span>
            </a>
          </div>
        ) : activeArticle ? (
          /* Single Editorial Article View (/artikel/judul-artikel) */
          <article className="space-y-5 sm:space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <a
                  href="/artikel"
                  onClick={openAllArticles}
                  className="font-semibold text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-400"
                >
                  Artikel
                </a>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                <a
                  href={getArticleCategoryPath(activeArticle.category)}
                  onClick={(e) => openCategory(activeArticle.category, e)}
                  className="font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                >
                  {activeArticle.category}
                </a>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                <span className="text-slate-500 dark:text-slate-400 line-clamp-1 max-w-[240px] sm:max-w-sm">
                  {activeArticle.title}
                </span>
              </nav>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyArticleLink(activeArticle)}
                  className="inline-flex items-center gap-1.5 px-3.5 min-h-[38px] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'Link Disalin' : 'Salin Link'}</span>
                </button>
                <a
                  href="/artikel"
                  onClick={openAllArticles}
                  className="inline-flex items-center gap-1.5 px-3.5 min-h-[38px] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Semua Artikel</span>
                </a>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="aspect-video w-full max-h-[420px] bg-slate-100 dark:bg-slate-800 overflow-hidden">
                {activeArticle.imageUrl && !brokenImages[activeArticle.id] ? (
                  <img
                    src={activeArticle.imageUrl}
                    alt={activeArticle.title}
                    referrerPolicy="no-referrer"
                    onError={() => setBrokenImages((p) => ({ ...p, [activeArticle.id]: true }))}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-blue-50 dark:from-slate-800 dark:to-slate-900 text-slate-500 dark:text-slate-400 p-6 text-center">
                    <BookOpen className="w-10 h-10 mb-2 text-blue-700 dark:text-blue-400" />
                    <p className="text-sm font-semibold">{activeArticle.category}</p>
                  </div>
                )}
              </div>

              <div className="p-5 sm:p-8 lg:p-10 max-w-3xl mx-auto space-y-5 sm:space-y-6">
                <header className="space-y-3 border-b border-slate-100 dark:border-slate-800 pb-6">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <a
                      href={getArticleCategoryPath(activeArticle.category)}
                      onClick={(e) => openCategory(activeArticle.category, e)}
                      className="font-bold uppercase tracking-wide text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      {activeArticle.category}
                    </a>
                    <span aria-hidden="true">·</span>
                    <span>{activeArticle.authorName || 'Tim Redaksi Shortlinku'}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {new Date(activeArticle.createdAt || Date.now()).toLocaleDateString('id-ID', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      })}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      <span>{activeArticle.readMinutes || 3} mnt baca</span>
                    </span>
                  </div>

                  <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white leading-tight text-balance">
                    {activeArticle.title}
                  </h1>

                  {activeArticle.excerpt && (
                    <p className="text-sm sm:text-base font-medium text-slate-600 dark:text-slate-300 leading-relaxed">
                      {activeArticle.excerpt}
                    </p>
                  )}
                </header>

                <div className="space-y-4 text-sm sm:text-base text-slate-800 dark:text-slate-200 leading-relaxed">
                  {activeArticle.content
                    .split(/\n\s*\n/)
                    .map((p) => p.trim())
                    .filter(Boolean)
                    .map((para, idx) => (
                      <p key={idx} className="text-slate-700 dark:text-slate-300 leading-relaxed">
                        {para}
                      </p>
                    ))}
                </div>
              </div>
            </div>

            {relatedArticles.length > 0 && (
              <section className="space-y-4 pt-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Artikel Menarik Lainnya
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  {relatedArticles.map((rel) => (
                    <a
                      key={rel.id}
                      href={getArticlePath(rel)}
                      onClick={(e) => openArticle(rel, e)}
                      className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-600 dark:hover:border-blue-500 rounded-xl overflow-hidden transition-colors flex flex-col"
                    >
                      <div className="aspect-video w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        {rel.imageUrl && !brokenImages[rel.id] ? (
                          <img
                            src={rel.imageUrl}
                            alt={rel.title}
                            referrerPolicy="no-referrer"
                            onError={() => setBrokenImages((p) => ({ ...p, [rel.id]: true }))}
                            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-400">
                            <BookOpen className="w-7 h-7" />
                          </div>
                        )}
                      </div>
                      <div className="p-4 space-y-1.5 flex-1">
                        <div className="text-[11px] font-medium text-blue-700 dark:text-blue-400">
                          {rel.category} · {rel.readMinutes || 3} mnt baca
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-2 group-hover:text-blue-700 dark:group-hover:text-blue-400">
                          {rel.title}
                        </h3>
                      </div>
                    </a>
                  ))}
                </div>
              </section>
            )}
          </article>
        ) : (
          /* Articles Index & Category View (/artikel or /artikel/kategori) */
          <>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 lg:p-8 space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div className="max-w-2xl space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      Portal Artikel SHORTLINKU ·{' '}
                      {selectedCategory === 'Semua'
                        ? `${articles.length} Artikel Terbit`
                        : `Kategori ${selectedCategory}`}
                    </span>
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white text-balance">
                    {selectedCategory === 'Semua'
                      ? 'Bacaan Pilihan, Berita Digital, Olahraga, Kuliner & Belanja'
                      : `Artikel Kategori ${selectedCategory}`}
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {selectedCategory === 'Semua'
                      ? 'Jelajahi artikel informatif dan terkurasi berdasarkan kategori berita, olahraga, resep masakan, hingga rekomendasi belanja cerdas.'
                      : CATEGORY_DESCRIPTIONS[selectedCategory]}
                  </p>
                </div>

                <div className="w-full lg:w-80 relative shrink-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari judul atau topik artikel..."
                    aria-label="Cari artikel"
                    className="w-full pl-10 pr-9 min-h-[42px] border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Hapus pencarian"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Category Cards linking cleanly to /artikel/<kategori> */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 pt-1">
                {ARTICLE_CATEGORIES.map((cat) => {
                  const count = articles.filter((a) => a.category === cat).length;
                  const active = selectedCategory === cat;
                  const catHref = active ? '/artikel' : getArticleCategoryPath(cat);
                  return (
                    <a
                      key={cat}
                      href={catHref}
                      onClick={(e) => (active ? openAllArticles(e) : openCategory(cat, e))}
                      className={`p-3.5 rounded-xl border text-left transition-colors flex flex-col justify-between gap-2 min-h-[88px] ${
                        active
                          ? 'border-blue-700 bg-blue-50/70 dark:bg-blue-950/50 ring-1 ring-blue-700'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Tag className={`w-4 h-4 shrink-0 ${active ? 'text-blue-700 dark:text-blue-400' : 'text-slate-600 dark:text-slate-300'}`} />
                        <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {count} artikel
                        </span>
                      </div>
                      <div>
                        <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">
                          {cat}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 leading-snug">
                          {CATEGORY_DESCRIPTIONS[cat]}
                        </p>
                      </div>
                    </a>
                  );
                })}
              </div>
            </div>

            {/* Category Filter Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
              <a
                href="/artikel"
                onClick={openAllArticles}
                className={`px-3.5 min-h-[38px] inline-flex items-center rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                  selectedCategory === 'Semua'
                    ? 'bg-slate-900 dark:bg-blue-700 border-slate-900 dark:border-blue-700 text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                Semua ({articles.length})
              </a>
              {ARTICLE_CATEGORIES.map((cat) => {
                const active = selectedCategory === cat;
                const count = articles.filter((a) => a.category === cat).length;
                return (
                  <a
                    key={cat}
                    href={getArticleCategoryPath(cat)}
                    onClick={(e) => openCategory(cat, e)}
                    className={`px-3.5 min-h-[38px] inline-flex items-center rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-slate-900 dark:bg-blue-700 border-slate-900 dark:border-blue-700 text-white'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {cat} ({count})
                  </a>
                );
              })}
            </div>

            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map((idx) => (
                  <div key={idx} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden animate-pulse">
                    <div className="aspect-video bg-slate-200 dark:bg-slate-800" />
                    <div className="p-5 space-y-3">
                      <div className="h-3 w-24 bg-slate-200 dark:bg-slate-800 rounded" />
                      <div className="h-5 w-full bg-slate-200 dark:bg-slate-800 rounded" />
                      <div className="h-12 w-full bg-slate-100 dark:bg-slate-800/60 rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredArticles.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
                <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Belum ada artikel yang cocok dengan pencarian Anda.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    onRouteChange();
                  }}
                  className="px-4 py-2 bg-slate-900 dark:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Tampilkan Semua Artikel
                </button>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    Menampilkan <strong className="text-slate-900 dark:text-white tabular-nums">{paginatedArticles.length}</strong> dari{' '}
                    <strong className="text-slate-900 dark:text-white tabular-nums">{filteredArticles.length}</strong> artikel
                  </span>
                  <span className="font-mono tabular-nums">
                    Halaman {currentPage} / {totalPages}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {paginatedArticles.map((art) => (
                    <a
                      key={art.id}
                      href={getArticlePath(art)}
                      onClick={(e) => openArticle(art, e)}
                      className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-500 rounded-2xl overflow-hidden flex flex-col transition-all shadow-[0_6px_24px_rgba(15,23,42,0.04)] hover:shadow-[0_12px_30px_rgba(37,99,235,0.1)]"
                    >
                      <div className="aspect-video w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        {art.imageUrl && !brokenImages[art.id] ? (
                          <img
                            src={art.imageUrl}
                            alt={art.title}
                            referrerPolicy="no-referrer"
                            onError={() => setBrokenImages((p) => ({ ...p, [art.id]: true }))}
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-blue-50 dark:from-slate-800 dark:to-slate-900 text-slate-500 dark:text-slate-400">
                            <BookOpen className="w-8 h-8 mb-1 text-blue-600 dark:text-blue-400" />
                            <span className="text-xs font-medium">{art.category}</span>
                          </div>
                        )}
                      </div>

                      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-semibold text-blue-600 dark:text-blue-400">{art.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>{art.authorName || 'Tim Redaksi'}</span>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              <span>{art.readMinutes || 3} mnt</span>
                            </span>
                          </div>
                          <h2 className="text-base font-bold text-slate-900 dark:text-white leading-snug group-hover:text-blue-600 dark:group-hover:text-blue-400">
                            {art.title}
                          </h2>
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-3 leading-relaxed">
                            {art.excerpt}
                          </p>
                        </div>

                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs font-semibold text-blue-600 dark:text-blue-400">
                          <span>Baca Selengkapnya</span>
                          <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                        </div>
                      </div>
                    </a>
                  ))}
                </div>

                {totalPages > 1 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      disabled={currentPage <= 1}
                      onClick={() => {
                        setPage((p) => Math.max(1, p - 1));
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>Sebelumnya</span>
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => {
                            setPage(p);
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className={`min-w-[34px] h-8 px-2 rounded-lg text-xs font-semibold tabular-nums cursor-pointer transition-colors ${
                            currentPage === p
                              ? 'bg-gradient-to-r from-blue-600 to-blue-500 text-white shadow-sm'
                              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      disabled={currentPage >= totalPages}
                      onClick={() => {
                        setPage((p) => Math.min(totalPages, p + 1));
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <span>Berikutnya</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>

      <PublicFooter
        siteName={platformSettings?.siteName}
        contactEmail={platformSettings?.contactEmail}
        activeView="articles"
        showLanguageSwitcher={false}
        onNavigate={(v, sub) => onNavigate(v, sub)}
      />

      <MobileBottomNav
        activeKey="home"
        onSelect={(key) => {
          if (key === 'home') onNavigate('landing');
          else if (key === 'links') onNavigate('dashboard');
          else if (key === 'create') onNavigate('landing');
          else if (key === 'earnings') onNavigate('dashboard');
          else if (key === 'account') onNavigate('login');
        }}
      />
    </div>
  );
}
