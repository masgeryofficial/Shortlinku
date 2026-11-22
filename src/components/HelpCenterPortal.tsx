import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  BookOpen,
  Clock,
  Home,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Users,
  ShieldCheck,
  GraduationCap,
  Megaphone,
  Globe,
  BookMarked,
  LifeBuoy,
  Send,
  X,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Menu,
  Copy,
  Check,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { createSupportTicketDoc, fetchHelpArticles } from '../lib/dbService';
import {
  FAQ_CATEGORIES,
  FaqCategory,
  HELP_CATEGORIES,
  HELP_CENTER_FAQS,
  SEEDED_HELP_ARTICLES,
} from '../lib/helpCenterSeeds';
import {
  getHelpArticlePath,
  getHelpArticleUrlSlug,
  getHelpCategoryPath,
  getHelpCategorySlug,
  resolveHelpRouteParam,
} from '../lib/slugs';
import { HelpArticle, HelpArticleCategory, SupportTicket } from '../types';
import { BrandMark } from './BrandMark';
import { LanguageMenu } from './LanguageMenu';
import { MobileBottomNav } from './MobileBottomNav';
import { PublicFooter } from './PublicFooter';

interface HelpCenterPortalProps {
  embedded?: boolean;
  defaultAudienceFilter?: 'Semua' | 'Pengunjung' | 'Publisher' | 'Advertiser';
  routeParam?: string;
  onRouteChange?: (subPath?: string) => void;
  onBackHome?: () => void;
  onNavigate?: (view: any, subPath?: string) => void;
  onNotify?: (type: 'success' | 'error' | 'info', text: string) => void;
}

function getCategoryIcon(cat: HelpArticleCategory) {
  switch (cat) {
    case 'Tutorial':
      return BookOpen;
    case 'Pelatihan':
      return GraduationCap;
    case 'Panduan Publisher':
      return Globe;
    case 'Panduan Advertiser':
      return Megaphone;
    case 'Panduan Keamanan & Pembayaran':
      return ShieldCheck;
    default:
      return BookMarked;
  }
}

export function HelpCenterPortal({
  embedded = false,
  defaultAudienceFilter = 'Semua',
  routeParam,
  onRouteChange,
  onBackHome,
  onNavigate,
  onNotify,
}: HelpCenterPortalProps) {
  const { firebaseUser, profile, platformSettings } = useAuth();
  const [articles, setArticles] = useState<HelpArticle[]>(SEEDED_HELP_ARTICLES);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<'Semua' | HelpArticleCategory>('Semua');
  const [audienceFilter, setAudienceFilter] = useState<'Semua' | 'Pengunjung' | 'Publisher' | 'Advertiser'>(
    defaultAudienceFilter
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [activeArticle, setActiveArticle] = useState<HelpArticle | null>(null);
  const [routeNotFound, setRouteNotFound] = useState(false);
  const [copiedHelpLink, setCopiedHelpLink] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // FAQ state (Categorized + Real-time search)
  const [faqCategory, setFaqCategory] = useState<'Semua' | FaqCategory>('Semua');
  const [faqSearch, setFaqSearch] = useState('');
  const [openFaqId, setOpenFaqId] = useState<string | null>(HELP_CENTER_FAQS[0]?.id || null);

  // Contact Support Ticket Modal state
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [ticketName, setTicketName] = useState('');
  const [ticketEmail, setTicketEmail] = useState('');
  const [ticketCategory, setTicketCategory] = useState<FaqCategory>('General');
  const [ticketPriority, setTicketPriority] = useState<NonNullable<SupportTicket['priority']>>('medium');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [ticketError, setTicketError] = useState('');
  const [submittedTicketInfo, setSubmittedTicketInfo] = useState<{ id: string; mode: 'firestore' | 'inbox' } | null>(
    null
  );

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    fetchHelpArticles(false)
      .then((list) => {
        if (!mounted) return;
        setArticles(list.length >= SEEDED_HELP_ARTICLES.length ? list : SEEDED_HELP_ARTICLES);
      })
      .catch(() => {
        if (mounted) setArticles(SEEDED_HELP_ARTICLES);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    setPage(1);
  }, [selectedCategory, audienceFilter, searchQuery]);

  // Sync URL sub-route (/pusat-bantuan/kategori or /pusat-bantuan/judul-artikel-bantuan)
  useEffect(() => {
    if (embedded) return;
    const resolved = resolveHelpRouteParam(routeParam, articles, HELP_CATEGORIES);
    if (resolved.mode === 'article' && resolved.article) {
      setActiveArticle(resolved.article);
      setSelectedCategory(resolved.article.category);
      setRouteNotFound(false);
    } else if (resolved.mode === 'category' && resolved.category) {
      setActiveArticle(null);
      setSelectedCategory(resolved.category);
      setRouteNotFound(false);
    } else if (resolved.mode === 'not-found' && !loading) {
      setActiveArticle(null);
      setSelectedCategory('Semua');
      setRouteNotFound(true);
    } else {
      setActiveArticle(null);
      setSelectedCategory('Semua');
      setRouteNotFound(false);
    }
  }, [embedded, routeParam, articles, loading]);

  useEffect(() => {
    if (embedded) return;
    const siteName = (platformSettings?.siteName || 'Shortlinku').trim();
    if (activeArticle) {
      document.title = `${activeArticle.title} — Pusat Bantuan ${siteName}`;
    } else if (selectedCategory !== 'Semua') {
      document.title = `${selectedCategory} — Pusat Bantuan ${siteName}`;
    } else {
      document.title = `Pusat Bantuan — ${siteName}`;
    }
  }, [embedded, activeArticle, selectedCategory, platformSettings?.siteName]);

  const handleSelectHelpCategory = (nextCat: 'Semua' | HelpArticleCategory, e?: React.MouseEvent) => {
    e?.preventDefault();
    setRouteNotFound(false);
    setActiveArticle(null);
    setSelectedCategory(nextCat);
    if (!embedded && onRouteChange) {
      onRouteChange(nextCat === 'Semua' ? undefined : getHelpCategorySlug(nextCat));
    }
  };

  const handleSelectHelpArticle = (art: HelpArticle, e?: React.MouseEvent) => {
    e?.preventDefault();
    setRouteNotFound(false);
    setActiveArticle(art);
    setSelectedCategory(art.category);
    if (!embedded && onRouteChange) {
      onRouteChange(getHelpArticleUrlSlug(art));
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackToHelpList = (e?: React.MouseEvent) => {
    e?.preventDefault();
    setRouteNotFound(false);
    setActiveArticle(null);
    if (!embedded && onRouteChange) {
      onRouteChange(selectedCategory === 'Semua' ? undefined : getHelpCategorySlug(selectedCategory));
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCopyHelpLink = async (art: HelpArticle) => {
    const url = `${window.location.origin}${getHelpArticlePath(art)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedHelpLink(true);
      onNotify?.('success', 'Link artikel bantuan berhasil disalin!');
      setTimeout(() => setCopiedHelpLink(false), 2000);
    } catch {
      onNotify?.('info', url);
    }
  };

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((art) => {
      if (selectedCategory !== 'Semua' && art.category !== selectedCategory) return false;
      if (
        audienceFilter !== 'Semua' &&
        art.targetAudience &&
        art.targetAudience !== 'Semua' &&
        art.targetAudience !== audienceFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        art.title.toLowerCase().includes(q) ||
        art.excerpt.toLowerCase().includes(q) ||
        art.content.toLowerCase().includes(q) ||
        art.category.toLowerCase().includes(q)
      );
    });
  }, [articles, selectedCategory, audienceFilter, searchQuery]);

  const pageSize = 12;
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

  const filteredFaqs = useMemo(() => {
    const q = faqSearch.trim().toLowerCase();
    return HELP_CENTER_FAQS.filter((item) => {
      if (faqCategory !== 'Semua' && item.category !== faqCategory) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.keywords.some((kw) => kw.toLowerCase().includes(q))
      );
    });
  }, [faqCategory, faqSearch]);

  const faqCountsByCategory = useMemo(() => {
    const q = faqSearch.trim().toLowerCase();
    const counts: Record<'Semua' | FaqCategory, number> = {
      Semua: 0,
      General: 0,
      Account: 0,
      Payment: 0,
      Technical: 0,
    };
    for (const item of HELP_CENTER_FAQS) {
      const matchesSearch =
        !q ||
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.keywords.some((kw) => kw.toLowerCase().includes(q));
      if (matchesSearch) {
        counts.Semua += 1;
        counts[item.category] += 1;
      }
    }
    return counts;
  }, [faqSearch]);

  useEffect(() => {
    if (!supportModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSupportModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [supportModalOpen]);

  const openSupportModal = (presetCategory?: FaqCategory) => {
    if (presetCategory) setTicketCategory(presetCategory);
    setTicketError('');
    setSubmittedTicketInfo(null);
    if (profile?.fullName && !ticketName) setTicketName(profile.fullName);
    if (firebaseUser?.email && !ticketEmail) setTicketEmail(firebaseUser.email);
    setSupportModalOpen(true);
  };

  const handleSubmitSupportTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    const subjectTrim = ticketSubject.trim();
    const messageTrim = ticketMessage.trim();
    if (subjectTrim.length < 2 || subjectTrim.length > 200) {
      setTicketError('Subjek tiket harus antara 2 hingga 200 karakter.');
      return;
    }
    if (messageTrim.length < 2 || messageTrim.length > 4000) {
      setTicketError('Detail pesan harus antara 2 hingga 4000 karakter.');
      return;
    }

    const canUseFirestoreTicket = Boolean(firebaseUser?.uid && firebaseUser.emailVerified);
    if (!canUseFirestoreTicket) {
      if (!ticketName.trim() || !ticketEmail.trim()) {
        setTicketError('Nama lengkap dan email wajib diisi agar tim support dapat membalas tiket Anda.');
        return;
      }
    }

    setSubmittingTicket(true);
    setTicketError('');
    try {
      if (canUseFirestoreTicket && firebaseUser?.uid) {
        const created = await createSupportTicketDoc(firebaseUser.uid, {
          subject: subjectTrim,
          category: ticketCategory,
          priority: ticketPriority,
          message: messageTrim,
        });
        setSubmittedTicketInfo({ id: created.id, mode: 'firestore' });
        setTicketSubject('');
        setTicketMessage('');
        onNotify?.('success', `Tiket dukungan #${created.id} berhasil dibuat.`);
      } else {
        const resp = await fetch('/api/public/contact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: ticketName.trim() || profile?.fullName || 'Pengguna Shortlinku',
            email: ticketEmail.trim() || firebaseUser?.email || '',
            subject: `[Tiket ${ticketCategory} · ${ticketPriority.toUpperCase()}] ${subjectTrim}`.slice(0, 200),
            message: messageTrim,
          }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(data.error || 'Gagal mengirim tiket dukungan.');
        const refId = String(data.id || `TKT-${Date.now().toString(36).toUpperCase()}`);
        setSubmittedTicketInfo({ id: refId, mode: 'inbox' });
        setTicketSubject('');
        setTicketMessage('');
        onNotify?.('success', `Tiket dukungan #${refId} berhasil dikirim ke tim support.`);
      }
    } catch (err: any) {
      const msg = err?.message || 'Gagal mengirim tiket dukungan. Silakan coba kembali.';
      setTicketError(msg);
      onNotify?.('error', msg);
    } finally {
      setSubmittingTicket(false);
    }
  };

  const contentBody = (
    <div className={embedded ? 'space-y-5 sm:space-y-6' : 'max-w-6xl mx-auto px-3.5 sm:px-6 py-5 sm:py-10 space-y-5 sm:space-y-8 flex-1 w-full'}>
      {!embedded && routeNotFound ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-12 text-center space-y-4">
          <BookOpen className="w-10 h-10 text-blue-600 dark:text-blue-400 mx-auto" />
          <div className="space-y-1.5">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              Artikel atau Kategori Bantuan Tidak Ditemukan
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
              Halaman panduan yang Anda cari tidak tersedia atau tautannya telah diperbarui. Silakan kembali ke daftar Pusat Bantuan.
            </p>
          </div>
          <a
            href="/pusat-bantuan"
            onClick={(e) => handleSelectHelpCategory('Semua', e)}
            className="inline-flex items-center gap-2 px-5 min-h-[42px] bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Pusat Bantuan</span>
          </a>
        </div>
      ) : activeArticle ? (
        /* Full Editorial Article Reader */
        <article className="space-y-5 sm:space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={selectedCategory === 'Semua' ? '/pusat-bantuan' : getHelpCategoryPath(selectedCategory)}
                onClick={handleBackToHelpList}
                className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali ke Daftar</span>
              </a>
              <nav aria-label="Breadcrumb Bantuan" className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <a
                  href="/pusat-bantuan"
                  onClick={(e) => handleSelectHelpCategory('Semua', e)}
                  className="hover:text-blue-700 dark:hover:text-blue-400 font-medium"
                >
                  Pusat Bantuan
                </a>
                <ChevronRight className="w-3.5 h-3.5" />
                <a
                  href={getHelpCategoryPath(activeArticle.category)}
                  onClick={(e) => handleSelectHelpCategory(activeArticle.category, e)}
                  className="text-blue-700 dark:text-blue-400 font-semibold hover:underline"
                >
                  {activeArticle.category}
                </a>
              </nav>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              {!embedded && (
                <button
                  type="button"
                  onClick={() => void handleCopyHelpLink(activeArticle)}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[36px] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  {copiedHelpLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedHelpLink ? 'Link Disalin' : 'Salin Link'}</span>
                </button>
              )}
              <a
                href={getHelpCategoryPath(activeArticle.category)}
                onClick={(e) => handleSelectHelpCategory(activeArticle.category, e)}
                className="font-semibold text-blue-700 dark:text-blue-400 hover:underline"
              >
                {activeArticle.category}
              </a>
              <span aria-hidden="true">·</span>
              <span>{activeArticle.targetAudience || 'Semua Pengguna'}</span>
              <span aria-hidden="true">·</span>
              <span>{activeArticle.readMinutes || 4} mnt baca</span>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            {/* 16:9 Cover Visual */}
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

            <div className="p-4 sm:p-8 lg:p-10 max-w-3xl mx-auto space-y-5 sm:space-y-6">
              <header className="space-y-3 border-b border-slate-100 dark:border-slate-800 pb-6">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-blue-700 dark:text-blue-400">{activeArticle.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>Ditulis oleh {activeArticle.authorName}</span>
                  <span aria-hidden="true">·</span>
                  <span>Sasaran: {activeArticle.targetAudience || 'Semua Pengguna'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{new Date(activeArticle.updatedAt || activeArticle.createdAt).toLocaleDateString('id-ID')}</span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white leading-tight text-balance">
                  {activeArticle.title}
                </h1>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  {activeArticle.excerpt}
                </p>
              </header>

              <div className="space-y-4 text-sm sm:text-base text-slate-800 dark:text-slate-200 leading-relaxed">
                {activeArticle.content
                  .split(/\n\s*\n/)
                  .map((para) => para.trim())
                  .filter(Boolean)
                  .map((para, idx) => {
                    const lines = para.split('\n').map((l) => l.trim()).filter(Boolean);
                    const isHeadingBlock = lines.length > 1 && /^\d+\.\s+/.test(lines[0]);
                    if (isHeadingBlock) {
                      return (
                        <div key={idx} className="pt-2 space-y-1.5">
                          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                            {lines[0]}
                          </h2>
                          <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                            {lines.slice(1).join(' ')}
                          </p>
                        </div>
                      );
                    }
                    return (
                      <p key={idx} className="text-slate-700 dark:text-slate-300 leading-relaxed">
                        {para}
                      </p>
                    );
                  })}
              </div>
            </div>
          </div>

          {relatedArticles.length > 0 && (
            <section className="space-y-4 pt-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Panduan &amp; Artikel Bantuan Lainnya
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {relatedArticles.map((rel) => (
                  <a
                    key={rel.id}
                    href={getHelpArticlePath(rel)}
                    onClick={(e) => handleSelectHelpArticle(rel, e)}
                    className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-600 dark:hover:border-blue-500 rounded-xl overflow-hidden transition-colors cursor-pointer flex flex-col"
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
                        {rel.category} · {rel.readMinutes || 4} mnt baca
                      </div>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-2 group-hover:text-blue-700 dark:group-hover:text-blue-400">
                        {rel.title}
                      </h4>
                    </div>
                  </a>
                ))}
              </div>
            </section>
          )}
        </article>
      ) : (
        /* Help Center Overview, 5 Categories, and Article Cards */
        <>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 lg:p-8 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div className="max-w-2xl space-y-2">
                <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                  Pusat Bantuan SHORTLINKU · {articles.length} Artikel Panduan &amp; {HELP_CENTER_FAQS.length} FAQ Resmi
                </p>
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white text-balance">
                  Tutorial, Pelatihan &amp; Panduan Lengkap Pengunjung, Publisher, dan Advertiser
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Pelajari langkah penggunaan tautan pendek, strategi monetisasi Direct Link, verifikasi identitas KYC, hingga cara pasang kampanye iklan dan pembayaran Transfer Bank.
                </p>
              </div>
              <div className="w-full lg:w-auto flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openSupportModal()}
                  className="inline-flex items-center justify-center gap-2 px-5 min-h-[44px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-bold shadow-sm cursor-pointer transition-colors whitespace-nowrap shrink-0"
                >
                  <LifeBuoy className="w-4 h-4 shrink-0" />
                  <span>Contact Support</span>
                </button>
                <div className="w-full sm:flex-1 lg:w-80 relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari artikel panduan..."
                    aria-label="Cari artikel panduan"
                    className="w-full pl-10 pr-9 min-h-[42px] border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Hapus pencarian artikel"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* 5 Categories Quick Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 sm:gap-3 pt-1">
              {HELP_CATEGORIES.map((cat, idx) => {
                const Icon = getCategoryIcon(cat.id);
                const count = articles.filter((a) => a.category === cat.id).length;
                const active = selectedCategory === cat.id;
                const isLastOdd = idx === HELP_CATEGORIES.length - 1;
                return (
                  <a
                    key={cat.id}
                    href={active ? '/pusat-bantuan' : getHelpCategoryPath(cat.id)}
                    onClick={(e) => handleSelectHelpCategory(active ? 'Semua' : cat.id, e)}
                    className={`p-3 sm:p-3.5 rounded-xl border text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 min-h-[84px] ${
                      isLastOdd ? 'col-span-2 lg:col-span-1' : ''
                    } ${
                      active
                        ? 'border-blue-700 bg-blue-50/70 dark:bg-blue-950/50 ring-1 ring-blue-700'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-700 dark:text-blue-400' : 'text-slate-600 dark:text-slate-300'}`} />
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {count} artikel
                      </span>
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900 dark:text-white leading-snug">{cat.label}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 leading-snug">
                        {cat.description}
                      </p>
                    </div>
                  </a>
                );
              })}
            </div>
          </div>

          {/* Categorized FAQ Section with Real-Time Keyword Search */}
          <section
            aria-labelledby="help-faq-heading"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-5"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
                  <HelpCircle className="w-4 h-4 shrink-0" />
                  <span>Pertanyaan Umum Terkategori (FAQ)</span>
                </div>
                <h2 id="help-faq-heading" className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                  Temukan Jawaban Cepat Berdasarkan Kategori
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pilih kategori General, Account, Payment, atau Technical maupun ketik kata kunci untuk penyaringan instan.
                </p>
              </div>

              <div className="w-full lg:w-96 relative shrink-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={faqSearch}
                  onChange={(e) => setFaqSearch(e.target.value)}
                  placeholder="Cari FAQ real-time (mis. KYC, payout, DNS, API)..."
                  aria-label="Filter FAQ berdasarkan kata kunci"
                  className="w-full pl-10 pr-9 min-h-[44px] border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {faqSearch && (
                  <button
                    type="button"
                    onClick={() => setFaqSearch('')}
                    aria-label="Reset pencarian FAQ"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Category Filter Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
              {(['Semua', ...FAQ_CATEGORIES.map((c) => c.id)] as const).map((cat) => {
                const active = faqCategory === cat;
                const count = faqCountsByCategory[cat];
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFaqCategory(cat)}
                    className={`px-3.5 min-h-[40px] rounded-xl text-xs font-semibold border cursor-pointer transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      active
                        ? 'bg-slate-900 dark:bg-blue-700 border-slate-900 dark:border-blue-700 text-white'
                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {cat === 'Semua' ? 'Semua Kategori' : cat} ({count})
                  </button>
                );
              })}
            </div>

            {/* FAQ Accordion List */}
            {filteredFaqs.length === 0 ? (
              <div className="border border-dashed border-slate-200 dark:border-slate-700 rounded-xl p-6 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Tidak ada item FAQ yang cocok dengan kata kunci &ldquo;{faqSearch}&rdquo;.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setFaqSearch('');
                      setFaqCategory('Semua');
                    }}
                    className="px-3.5 min-h-[40px] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Reset Filter FAQ
                  </button>
                  <button
                    type="button"
                    onClick={() => openSupportModal(faqCategory === 'Semua' ? 'General' : faqCategory)}
                    className="inline-flex items-center gap-1.5 px-4 min-h-[40px] bg-blue-700 hover:bg-blue-800 text-white rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    <LifeBuoy className="w-3.5 h-3.5" />
                    <span>Contact Support</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {filteredFaqs.map((faq) => {
                  const isOpen = openFaqId === faq.id;
                  return (
                    <div key={faq.id} className="bg-white dark:bg-slate-900">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                        className="w-full text-left px-4 sm:px-5 py-3.5 min-h-[52px] flex items-start justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="font-semibold text-blue-700 dark:text-blue-400">{faq.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>{faq.audience}</span>
                          </div>
                          <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">
                            {faq.question}
                          </p>
                        </div>
                        <ChevronDown
                          className={`w-4 h-4 text-slate-400 shrink-0 mt-1 transition-transform duration-200 ${
                            isOpen ? 'rotate-180 text-blue-600 dark:text-blue-400' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <div className="px-4 sm:px-5 pb-4 pt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed space-y-2 border-t border-slate-100 dark:border-slate-800/70 bg-slate-50/50 dark:bg-slate-950/40">
                          <p>{faq.answer}</p>
                          <div className="pt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>Masih memerlukan bantuan teknis atau tindak lanjut akun?</span>
                            <button
                              type="button"
                              onClick={() => openSupportModal(faq.category)}
                              className="font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
                            >
                              Kirim Tiket {faq.category}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Interactive Filter Bars */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible -mx-1 px-1">
              {(['Semua', ...HELP_CATEGORIES.map((c) => c.id)] as const).map((cat) => {
                const active = selectedCategory === cat;
                const count = cat === 'Semua' ? articles.length : articles.filter((a) => a.category === cat).length;
                return (
                  <a
                    key={cat}
                    href={cat === 'Semua' ? '/pusat-bantuan' : getHelpCategoryPath(cat)}
                    onClick={(e) => handleSelectHelpCategory(cat, e)}
                    className={`px-3 min-h-[38px] inline-flex items-center rounded-xl text-xs font-semibold border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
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

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible text-xs">
              <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              {(['Semua', 'Pengunjung', 'Publisher', 'Advertiser'] as const).map((aud) => (
                <button
                  key={aud}
                  type="button"
                  onClick={() => setAudienceFilter(aud)}
                  className={`px-3 min-h-[36px] rounded-lg text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    audienceFilter === aud
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {aud}
                </button>
              ))}
            </div>
          </div>

          {/* Articles Grid */}
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden animate-pulse">
                  <div className="aspect-video bg-slate-200 dark:bg-slate-800" />
                  <div className="p-5 space-y-3">
                    <div className="h-3 w-28 bg-slate-200 dark:bg-slate-800 rounded" />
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
                Belum ada artikel panduan yang sesuai filter pencarian Anda.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('Semua');
                  setAudienceFilter('Semua');
                  setSearchQuery('');
                }}
                className="px-4 py-2 bg-slate-900 dark:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Tampilkan Semua Artikel Bantuan
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Menampilkan <strong className="text-slate-900 dark:text-white tabular-nums">{paginatedArticles.length}</strong> dari{' '}
                  <strong className="text-slate-900 dark:text-white tabular-nums">{filteredArticles.length}</strong> artikel panduan
                </span>
                <span className="font-mono tabular-nums">
                  Halaman {currentPage} / {totalPages}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {paginatedArticles.map((art) => (
                  <a
                    key={art.id}
                    href={getHelpArticlePath(art)}
                    onClick={(e) => handleSelectHelpArticle(art, e)}
                    className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-500 rounded-2xl overflow-hidden flex flex-col cursor-pointer transition-all shadow-[0_6px_24px_rgba(15,23,42,0.04)] hover:shadow-[0_12px_30px_rgba(37,99,235,0.1)]"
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
                          <span>{art.targetAudience || 'Semua'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            <span>{art.readMinutes || 4} mnt</span>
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
                        <span>Baca Panduan Lengkap</span>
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
                    {Array.from({ length: totalPages }, (_, i) => i + 1)
                      .filter((p) => p === 1 || p === totalPages || Math.abs(p - currentPage) <= 2)
                      .map((p, idx, arr) => {
                        const prev = arr[idx - 1];
                        const needsDots = prev && p - prev > 1;
                        return (
                          <React.Fragment key={p}>
                            {needsDots && <span className="px-1 text-xs text-slate-400">...</span>}
                            <button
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
                          </React.Fragment>
                        );
                      })}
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

          {/* Bottom Contact Support Callout */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                Butuh Bantuan Langsung dari Tim Shortlinku?
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                Ajukan tiket dukungan untuk kendala akun, pencairan saldo, verifikasi domain, atau integrasi kampanye iklan.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openSupportModal()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 min-h-[44px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-bold cursor-pointer shrink-0 whitespace-nowrap"
            >
              <LifeBuoy className="w-4 h-4 shrink-0" />
              <span>Contact Support</span>
            </button>
          </div>
        </>
      )}

      {supportModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[110] bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-3.5 sm:p-4"
            onClick={() => setSupportModalOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="support-ticket-modal-title"
          >
            <div
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl text-slate-900 dark:text-slate-100"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center shrink-0">
                    <LifeBuoy className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  </div>
                  <div className="min-w-0">
                    <h2 id="support-ticket-modal-title" className="text-base font-bold text-slate-900 dark:text-white truncate">
                      Contact Support — Kirim Tiket Bantuan
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {firebaseUser?.emailVerified
                        ? `Terkirim sebagai ${profile?.fullName || firebaseUser.email}`
                        : 'Tim operasional siap menindaklanjuti kendala Anda'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSupportModalOpen(false)}
                  aria-label="Tutup modal Contact Support"
                  className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {submittedTicketInfo ? (
                <div className="p-6 text-center space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      Tiket Dukungan Berhasil Dikirim
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      Nomor Referensi Tiket:{' '}
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        #{submittedTicketInfo.id}
                      </span>
                      .{' '}
                      {submittedTicketInfo.mode === 'firestore'
                        ? 'Anda dapat memantau balasan admin langsung di menu Support Center pada dashboard.'
                        : 'Balasan tim dukungan akan dikirimkan ke alamat email yang Anda cantumkan.'}
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setSubmittedTicketInfo(null)}
                      className="flex-1 min-h-[42px] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Kirim Tiket Lain
                    </button>
                    <button
                      type="button"
                      onClick={() => setSupportModalOpen(false)}
                      className="flex-1 min-h-[42px] bg-blue-700 hover:bg-blue-800 text-white rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      Selesai
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmitSupportTicket} className="p-5 space-y-4">
                  {ticketError && (
                    <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{ticketError}</span>
                    </div>
                  )}

                  {!(firebaseUser?.uid && firebaseUser.emailVerified) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Nama Lengkap
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={120}
                          value={ticketName}
                          onChange={(e) => setTicketName(e.target.value)}
                          placeholder="Nama Anda"
                          className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Alamat Email
                        </label>
                        <input
                          type="email"
                          required
                          maxLength={160}
                          value={ticketEmail}
                          onChange={(e) => setTicketEmail(e.target.value)}
                          placeholder="email@domain.com"
                          className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Kategori Kendala
                      </label>
                      <select
                        value={ticketCategory}
                        onChange={(e) => setTicketCategory(e.target.value as FaqCategory)}
                        className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        <option value="General">General</option>
                        <option value="Account">Account</option>
                        <option value="Payment">Payment</option>
                        <option value="Technical">Technical</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Tingkat Prioritas
                      </label>
                      <select
                        value={ticketPriority}
                        onChange={(e) => setTicketPriority(e.target.value as NonNullable<SupportTicket['priority']>)}
                        className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        <option value="low">Low (Pertanyaan Umum)</option>
                        <option value="medium">Medium (Standar)</option>
                        <option value="high">High (Kendala Pembayaran / Situs)</option>
                        <option value="urgent">Urgent (Keamanan / Akses Akun)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Subjek Tiket
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={200}
                      value={ticketSubject}
                      onChange={(e) => setTicketSubject(e.target.value)}
                      placeholder="Ringkas kendala Anda (contoh: Verifikasi DNS domain belum aktif)"
                      className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Detail Kendala / Pertanyaan
                      </label>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
                        {ticketMessage.length}/4000
                      </span>
                    </div>
                    <textarea
                      rows={4}
                      required
                      minLength={2}
                      maxLength={4000}
                      value={ticketMessage}
                      onChange={(e) => setTicketMessage(e.target.value)}
                      placeholder="Jelaskan kronologi kendala, domain/link terkait, atau kode transaksi agar tim kami cepat menindaklanjuti..."
                      className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setSupportModalOpen(false)}
                      className="px-4 min-h-[42px] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={submittingTicket}
                      className="inline-flex items-center justify-center gap-2 px-5 min-h-[42px] bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{submittingTicket ? 'Mengirim Tiket...' : 'Kirim Tiket Support'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );

  if (embedded) {
    return contentBody;
  }

  return (
    <div className="sl-app-shell min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col overflow-x-clip pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-0">
      <header className="sl-navbar bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 sticky top-0 z-30">
        <div className="max-w-7xl w-full mx-auto px-3.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <BrandMark onClick={() => (onBackHome ? onBackHome() : onNavigate?.('landing'))} />

          {onNavigate && (
            <nav className="hidden lg:flex items-center gap-6 text-sm font-semibold text-[#64748B] dark:text-slate-300" aria-label="Navigasi Utama">
              <button type="button" onClick={() => (onBackHome ? onBackHome() : onNavigate('landing'))} className="hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer">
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
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('articles');
                }}
                className="hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                Artikel
              </a>
              <a
                href="/pusat-bantuan"
                onClick={(e) => handleSelectHelpCategory('Semua', e)}
                className="text-[#2563EB] dark:text-blue-400 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Pusat Bantuan
              </a>
            </nav>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden sm:flex items-center">
              <LanguageMenu variant="header" compact />
            </div>
            <button
              type="button"
              onClick={() => (onBackHome ? onBackHome() : onNavigate?.('landing'))}
              aria-label="Beranda"
              title="Beranda"
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer shrink-0 transition-colors"
            >
              <Home className="w-4 h-4" />
            </button>
            {onNavigate && (
              <>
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
              </>
            )}
          </div>
        </div>

        {mobileMenuOpen && onNavigate && (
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
                { route: 'features', label: 'Features' },
                { route: 'pricing', label: 'Pricing' },
                { route: 'payment-proofs', label: 'Bukti Pembayaran' },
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

      {contentBody}

      <PublicFooter
        siteName={platformSettings?.siteName}
        contactEmail={platformSettings?.contactEmail}
        activeView="help"
        showLanguageSwitcher={false}
        onNavigate={(v, sub) => {
          if (onNavigate) onNavigate(v, sub);
          else onBackHome?.();
        }}
      />

      <MobileBottomNav
        activeKey="home"
        onSelect={(key) => {
          if (key === 'home') {
            if (onBackHome) onBackHome();
            else onNavigate?.('landing');
          } else if (key === 'links') {
            onNavigate?.('dashboard');
          } else if (key === 'create') {
            onNavigate?.('landing');
          } else if (key === 'earnings') {
            onNavigate?.('dashboard');
          } else if (key === 'account') {
            onNavigate?.('login');
          }
        }}
      />
    </div>
  );
}
