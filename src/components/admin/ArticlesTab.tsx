import React, { useRef, useState } from 'react';
import {
  FileText,
  Plus,
  Edit3,
  Trash2,
  Sparkles,
  ImagePlus,
  Save,
  X,
  CheckCircle2,
} from 'lucide-react';
import { deleteArticleDoc, seedDefaultArticlesToFirestore, upsertArticleDoc, writeAuditLog } from '../../lib/dbService';
import { ARTICLE_CATEGORIES, ARTICLE_GALLERY_CHOICES, SEEDED_ARTICLES } from '../../lib/articleSeeds';
import { generateId } from '../../lib/defaults';
import { getArticleCategoryPath, getArticlePath } from '../../lib/slugs';
import { Article, ArticleCategory } from '../../types';

interface ArticlesTabProps {
  adminUid: string;
  isFirebaseAdmin: boolean;
  articles: Article[];
  onRunServerAction: (action: string, payload: Record<string, any>) => Promise<boolean>;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

function resizeArticleImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca gambar artikel.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak valid.'));
      img.onload = () => {
        const maxDim = 900;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas tidak tersedia.'));
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function makeSlug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 80) || `artikel-${Date.now()}`
  );
}

export function ArticlesTab({
  adminUid,
  isFirebaseAdmin,
  articles,
  onRunServerAction,
  onRefresh,
  onNotify,
}: ArticlesTabProps) {
  const [catFilter, setCatFilter] = useState<'Semua' | ArticleCategory>('Semua');
  const [editing, setEditing] = useState<Partial<Article> | null>(null);
  const [busy, setBusy] = useState(false);
  const imgFileRef = useRef<HTMLInputElement>(null);

  const visibleArticles = articles.filter((a) => catFilter === 'Semua' || a.category === catFilter);

  const openNewForm = () => {
    setEditing({
      id: '',
      title: '',
      slug: '',
      category: 'Berita',
      excerpt: '',
      content: '',
      imageUrl: ARTICLE_GALLERY_CHOICES[0]?.url || '',
      authorName: 'Tim Redaksi Shortlinku',
      readMinutes: 3,
      status: 'published',
    });
  };

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editing) return;
    try {
      const dataUrl = await resizeArticleImage(file);
      setEditing({ ...editing, imageUrl: dataUrl });
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memproses gambar.');
    }
  };

  const handleSaveArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing?.title?.trim() || !editing?.content?.trim()) {
      onNotify('error', 'Judul dan isi artikel wajib diisi.');
      return;
    }
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const article: Article = {
        id: editing.id || generateId('art'),
        title: editing.title.trim(),
        slug: (editing.slug || makeSlug(editing.title)).trim(),
        category: (editing.category as ArticleCategory) || 'Berita',
        excerpt:
          editing.excerpt?.trim() ||
          editing.content.trim().slice(0, 180) + (editing.content.trim().length > 180 ? '...' : ''),
        content: editing.content.trim(),
        imageUrl: editing.imageUrl || ARTICLE_GALLERY_CHOICES[0]?.url || '',
        authorName: editing.authorName?.trim() || 'Tim Redaksi Shortlinku',
        readMinutes: Number(editing.readMinutes || 3),
        status: editing.status === 'draft' ? 'draft' : 'published',
        createdAt: editing.createdAt || now,
        updatedAt: now,
      };

      if (isFirebaseAdmin) {
        await upsertArticleDoc(article);
        await writeAuditLog(adminUid, 'admin', 'ARTICLE_SAVED', 'article', article.id, `${article.category}: ${article.title}`);
      }
      await onRunServerAction('upsert_article', { article }).catch((err) => {
        if (!isFirebaseAdmin) throw err;
      });
      setEditing(null);
      await onRefresh();
      onNotify('success', `Artikel "${article.title}" (${article.category}) berhasil disimpan.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan artikel.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteArticle = async (art: Article) => {
    setBusy(true);
    try {
      if (isFirebaseAdmin) {
        await deleteArticleDoc(art.id);
        await writeAuditLog(adminUid, 'admin', 'ARTICLE_DELETED', 'article', art.id, art.title);
      }
      await onRunServerAction('delete_article', { id: art.id }).catch((err) => {
        if (!isFirebaseAdmin) throw err;
      });
      await onRefresh();
      onNotify('info', `Artikel "${art.title}" dihapus.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus artikel.');
    } finally {
      setBusy(false);
    }
  };

  const handleSeed10Articles = async () => {
    setBusy(true);
    try {
      if (isFirebaseAdmin) {
        await seedDefaultArticlesToFirestore(SEEDED_ARTICLES);
        await writeAuditLog(adminUid, 'admin', 'ARTICLES_SEEDED', 'article', 'batch_10', '10 artikel bawaan dipublikasikan');
      }
      await onRunServerAction('seed_articles', { articles: SEEDED_ARTICLES }).catch((err) => {
        if (!isFirebaseAdmin) throw err;
      });
      await onRefresh();
      onNotify('success', '10 Artikel lengkap (Berita, Sport, Aneka Masak, Aneka Belanja) berhasil dimuat & dipublikasikan.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memuat 10 artikel bawaan.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <span>Artikel Monetisasi Direct Link ({articles.length})</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Kelola artikel untuk halaman Direct Link Monetisasi Pengunjung (Berita, Sport, Aneka Masak, Aneka Belanja). Pengunjung membaca artikel selama 15 detik sebelum beralih ke website publisher.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSeed10Articles()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>Muat 10 Artikel Bawaan</span>
          </button>
          <button
            type="button"
            onClick={openNewForm}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Artikel Baru</span>
          </button>
        </div>
      </div>

      {/* Category Filter */}
      <div className="flex flex-wrap gap-2">
        {(['Semua', ...ARTICLE_CATEGORIES] as const).map((cat) => {
          const count = cat === 'Semua' ? articles.length : articles.filter((a) => a.category === cat).length;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCatFilter(cat)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                catFilter === cat
                  ? 'bg-slate-900 dark:bg-blue-700 border-slate-900 dark:border-blue-700 text-white'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {cat} ({count})
            </button>
          );
        })}
      </div>

      {/* Article Editor Form Modal / Panel */}
      {editing && (
        <form
          onSubmit={handleSaveArticle}
          className="bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {editing.id ? 'Edit Artikel' : 'Buat Artikel Baru'}
            </h3>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Judul Artikel
              </label>
              <input
                type="text"
                required
                value={editing.title || ''}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                placeholder="Masukkan judul artikel yang informatif..."
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Kategori
              </label>
              <select
                value={editing.category || 'Berita'}
                onChange={(e) => setEditing({ ...editing, category: e.target.value as ArticleCategory })}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
              >
                {ARTICLE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Penulis / Redaksi
              </label>
              <input
                type="text"
                value={editing.authorName || ''}
                onChange={(e) => setEditing({ ...editing, authorName: e.target.value })}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Status Publikasi
              </label>
              <select
                value={editing.status || 'published'}
                onChange={(e) => setEditing({ ...editing, status: e.target.value as 'published' | 'draft' })}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
              >
                <option value="published">Published (Tampil di Direct Link Pengunjung)</option>
                <option value="draft">Draft (Disimpan Saja)</option>
              </select>
            </div>
          </div>

          {/* Image Picker */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Gambar Sampul Artikel
              </label>
              <button
                type="button"
                onClick={() => imgFileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>Upload Gambar Sendiri</span>
              </button>
              <input
                ref={imgFileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handleUploadImage}
              />
            </div>

            {editing.imageUrl && (
              <div className="flex flex-col sm:flex-row gap-4 items-start">
                <img
                  src={editing.imageUrl}
                  alt="Preview Artikel"
                  className="w-48 h-32 object-cover rounded-lg border border-slate-200 dark:border-slate-700 shrink-0"
                />
                <div className="flex-1 w-full">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                    Atau pilih cepat dari galeri gambar artikel bawaan:
                  </p>
                  <div className="grid grid-cols-5 gap-2">
                    {ARTICLE_GALLERY_CHOICES.map((g, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setEditing({ ...editing, imageUrl: g.url })}
                        title={g.label}
                        className={`rounded-md overflow-hidden border-2 cursor-pointer ${
                          editing.imageUrl === g.url ? 'border-blue-600' : 'border-transparent'
                        }`}
                      >
                        <img src={g.url} alt={g.label} className="w-full h-11 object-cover" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Ringkasan Singkat
            </label>
            <input
              type="text"
              value={editing.excerpt || ''}
              onChange={(e) => setEditing({ ...editing, excerpt: e.target.value })}
              placeholder="Ringkasan singkat artikel..."
              className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Isi Tulisan Artikel (Pisahkan paragraf dengan baris kosong)
            </label>
            <textarea
              rows={8}
              required
              value={editing.content || ''}
              onChange={(e) => setEditing({ ...editing, content: e.target.value })}
              placeholder="Tulis isi lengkap artikel di sini..."
              className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm leading-relaxed"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{busy ? 'Menyimpan...' : 'Simpan Artikel'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Article Cards Grid */}
      {visibleArticles.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Belum ada artikel pada kategori ini.
          </p>
          <button
            type="button"
            onClick={() => void handleSeed10Articles()}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Muat 10 Artikel Lengkap Sekarang</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {visibleArticles.map((art) => (
            <article
              key={art.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col"
            >
              {art.imageUrl && (
                <div className="aspect-[16/9] bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <img src={art.imageUrl} alt={art.title} className="w-full h-full object-cover" />
                </div>
              )}
              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                    <span className="text-blue-700 dark:text-blue-400 uppercase tracking-wide">
                      {art.category}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-mono ${
                        art.status === 'published'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      {art.status.toUpperCase()}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                    {art.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                    {art.excerpt}
                  </p>
                  <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px] font-mono text-blue-700 dark:text-blue-400">
                    <a href={getArticlePath(art)} target="_blank" rel="noopener noreferrer" className="hover:underline truncate max-w-full">
                      {getArticlePath(art)}
                    </a>
                    <span className="text-slate-400">·</span>
                    <a href={getArticleCategoryPath(art.category)} target="_blank" rel="noopener noreferrer" className="hover:underline">
                      {getArticleCategoryPath(art.category)}
                    </a>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {art.authorName || 'Tim Redaksi'}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditing(art)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteArticle(art)}
                      className="p-1.5 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-md cursor-pointer"
                      aria-label="Hapus artikel"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
