import React, { useRef, useState } from 'react';
import {
  BookOpen,
  Plus,
  Edit3,
  Trash2,
  Sparkles,
  ImagePlus,
  Save,
  X,
  CheckCircle2,
  Eye,
} from 'lucide-react';
import {
  deleteHelpArticleDoc,
  seedDefaultHelpArticlesToFirestore,
  upsertHelpArticleDoc,
  writeAuditLog,
} from '../../lib/dbService';
import {
  HELP_CATEGORIES,
  HELP_GALLERY_CHOICES,
  SEEDED_HELP_ARTICLES,
} from '../../lib/helpCenterSeeds';
import { generateId } from '../../lib/defaults';
import { getHelpArticlePath, getHelpCategoryPath } from '../../lib/slugs';
import { HelpArticle, HelpArticleCategory } from '../../types';

interface HelpCenterTabProps {
  adminUid: string;
  isFirebaseAdmin: boolean;
  helpArticles: HelpArticle[];
  onRunServerAction: (action: string, payload: Record<string, any>) => Promise<boolean>;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

function resizeHelpImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca gambar panduan.'));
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

function makeHelpSlug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 80) || `panduan-${Date.now()}`
  );
}

export function HelpCenterTab({
  adminUid,
  isFirebaseAdmin,
  helpArticles,
  onRunServerAction,
  onRefresh,
  onNotify,
}: HelpCenterTabProps) {
  const [catFilter, setCatFilter] = useState<'Semua' | HelpArticleCategory>('Semua');
  const [editing, setEditing] = useState<Partial<HelpArticle> | null>(null);
  const [previewArticle, setPreviewArticle] = useState<HelpArticle | null>(null);
  const [busy, setBusy] = useState(false);
  const imgFileRef = useRef<HTMLInputElement>(null);

  const visibleArticles = helpArticles.filter(
    (a) => catFilter === 'Semua' || a.category === catFilter
  );

  const openNewForm = () => {
    setEditing({
      id: '',
      title: '',
      slug: '',
      category: 'Tutorial',
      targetAudience: 'Semua',
      excerpt: '',
      content: '',
      imageUrl: HELP_GALLERY_CHOICES[0]?.url || '',
      authorName: 'Tim Edukasi Shortlinku',
      readMinutes: 4,
      status: 'published',
    });
  };

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editing) return;
    try {
      const dataUrl = await resizeHelpImage(file);
      setEditing({ ...editing, imageUrl: dataUrl });
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memproses gambar panduan.');
    }
  };

  const handleSaveHelpArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing?.title?.trim() || !editing?.content?.trim()) {
      onNotify('error', 'Judul dan isi artikel pusat bantuan wajib diisi.');
      return;
    }
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const article: HelpArticle = {
        id: editing.id || generateId('help'),
        title: editing.title.trim(),
        slug: (editing.slug || makeHelpSlug(editing.title)).trim(),
        category: (editing.category as HelpArticleCategory) || 'Tutorial',
        targetAudience: editing.targetAudience || 'Semua',
        excerpt:
          editing.excerpt?.trim() ||
          editing.content.trim().slice(0, 180) + (editing.content.trim().length > 180 ? '...' : ''),
        content: editing.content.trim(),
        imageUrl: editing.imageUrl || HELP_GALLERY_CHOICES[0]?.url || '',
        authorName: editing.authorName?.trim() || 'Tim Edukasi Shortlinku',
        readMinutes: Number(editing.readMinutes || 4),
        status: editing.status === 'draft' ? 'draft' : 'published',
        createdAt: editing.createdAt || now,
        updatedAt: now,
      };

      if (isFirebaseAdmin) {
        await upsertHelpArticleDoc(article);
        await writeAuditLog(
          adminUid,
          'admin',
          'HELP_ARTICLE_SAVED',
          'help_article',
          article.id,
          `${article.category}: ${article.title}`
        );
      }
      await onRunServerAction('upsert_help_article', { article }).catch((err) => {
        if (!isFirebaseAdmin) throw err;
      });
      setEditing(null);
      await onRefresh();
      onNotify('success', `Artikel Pusat Bantuan "${article.title}" (${article.category}) disimpan.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan artikel Pusat Bantuan.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteHelpArticle = async (art: HelpArticle) => {
    setBusy(true);
    try {
      if (isFirebaseAdmin) {
        await deleteHelpArticleDoc(art.id);
        await writeAuditLog(adminUid, 'admin', 'HELP_ARTICLE_DELETED', 'help_article', art.id, art.title);
      }
      await onRunServerAction('delete_help_article', { id: art.id }).catch((err) => {
        if (!isFirebaseAdmin) throw err;
      });
      await onRefresh();
      onNotify('info', `Artikel Pusat Bantuan "${art.title}" dihapus.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus artikel Pusat Bantuan.');
    } finally {
      setBusy(false);
    }
  };

  const handleSeedDefaultHelp = async () => {
    setBusy(true);
    try {
      if (isFirebaseAdmin) {
        await seedDefaultHelpArticlesToFirestore(SEEDED_HELP_ARTICLES);
        await writeAuditLog(
          adminUid,
          'admin',
          'HELP_ARTICLES_SEEDED',
          'help_article',
          'batch_5',
          '5 panduan & tutorial bawaan Pusat Bantuan dipublikasikan'
        );
      }
      await onRunServerAction('seed_help_articles', { articles: SEEDED_HELP_ARTICLES }).catch((err) => {
        if (!isFirebaseAdmin) throw err;
      });
      await onRefresh();
      onNotify('success', '5 Artikel Pusat Bantuan beserta 5 kategori & gambar berhasil dimuat.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memuat panduan bawaan Pusat Bantuan.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <span>Pusat Bantuan — Artikel, Tutorial &amp; Pelatihan ({helpArticles.length})</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Admin &amp; Super Admin dapat menulis, menyunting, dan mengelola artikel Pusat Bantuan bergambar dalam 5 kategori untuk Pengunjung, Publisher, dan Advertiser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSeedDefaultHelp()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>Muat 5 Panduan Bawaan</span>
          </button>
          <button
            type="button"
            onClick={openNewForm}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Artikel Pusat Bantuan</span>
          </button>
        </div>
      </div>

      {/* 5 Kategori Filter Bar */}
      <div className="flex flex-wrap gap-2">
        {(['Semua', ...HELP_CATEGORIES.map((c) => c.id)] as const).map((cat) => {
          const count =
            cat === 'Semua'
              ? helpArticles.length
              : helpArticles.filter((a) => a.category === cat).length;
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

      {/* Editor Modal / Card */}
      {editing && (
        <form
          onSubmit={handleSaveHelpArticle}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {editing.id ? 'Edit Artikel Pusat Bantuan' : 'Buat Artikel Pusat Bantuan Baru'}
            </h3>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Judul Artikel Bantuan
              </label>
              <input
                type="text"
                required
                value={editing.title || ''}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                placeholder="Contoh: Tutorial Lengkap Cara Verifikasi Domain Website"
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Kategori (5 Kategori Pusat Bantuan)
              </label>
              <select
                value={editing.category || 'Tutorial'}
                onChange={(e) =>
                  setEditing({ ...editing, category: e.target.value as HelpArticleCategory })
                }
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
              >
                {HELP_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Target Pembaca
              </label>
              <select
                value={editing.targetAudience || 'Semua'}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    targetAudience: e.target.value as HelpArticle['targetAudience'],
                  })
                }
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
              >
                <option value="Semua">Semua (Pengunjung, Publisher &amp; Advertiser)</option>
                <option value="Pengunjung">Pengunjung</option>
                <option value="Publisher">Publisher</option>
                <option value="Advertiser">Advertiser</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Penulis
              </label>
              <input
                type="text"
                value={editing.authorName || ''}
                onChange={(e) => setEditing({ ...editing, authorName: e.target.value })}
                placeholder="Tim Edukasi Shortlinku"
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Estimasi Baca (Menit)
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={editing.readMinutes || 4}
                  onChange={(e) =>
                    setEditing({ ...editing, readMinutes: Number(e.target.value) || 4 })
                  }
                  className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Status Publikasi
                </label>
                <select
                  value={editing.status || 'published'}
                  onChange={(e) =>
                    setEditing({ ...editing, status: e.target.value as 'published' | 'draft' })
                  }
                  className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
                >
                  <option value="published">Published</option>
                  <option value="draft">Draft</option>
                </select>
              </div>
            </div>
          </div>

          {/* Gambar Panduan */}
          <div className="space-y-2.5 p-4 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Gambar Ilustrasi Panduan
              </label>
              <div>
                <input
                  ref={imgFileRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadImage}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => imgFileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>Unggah Gambar Sendiri</span>
                </button>
              </div>
            </div>

            {editing.imageUrl && (
              <div className="aspect-video max-w-sm rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                <img
                  src={editing.imageUrl}
                  alt="Preview Artikel Pusat Bantuan"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                Atau pilih ilustrasi bawaan sesuai kategori:
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {HELP_GALLERY_CHOICES.map((g) => {
                  const selected = editing.imageUrl === g.url;
                  return (
                    <button
                      key={g.label}
                      type="button"
                      onClick={() => setEditing({ ...editing, imageUrl: g.url })}
                      className={`p-1.5 rounded-lg border text-left cursor-pointer transition-colors ${
                        selected
                          ? 'border-blue-600 ring-1 ring-blue-600 bg-blue-50/50 dark:bg-blue-950/40'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800'
                      }`}
                    >
                      <div className="aspect-video rounded overflow-hidden bg-slate-100 dark:bg-slate-900 mb-1">
                        <img src={g.url} alt={g.label} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                      </div>
                      <p className="text-[10px] font-semibold text-slate-700 dark:text-slate-200 truncate">{g.category}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Ringkasan Singkat (Excerpt)
            </label>
            <textarea
              rows={2}
              value={editing.excerpt || ''}
              onChange={(e) => setEditing({ ...editing, excerpt: e.target.value })}
              placeholder="Ringkasan singkat yang muncul di kartu daftar Pusat Bantuan..."
              className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Isi Panduan Lengkap (Pisahkan setiap bagian dengan baris kosong)
            </label>
            <textarea
              rows={8}
              required
              value={editing.content || ''}
              onChange={(e) => setEditing({ ...editing, content: e.target.value })}
              placeholder="Tuliskan panduan langkah demi langkah secara jelas..."
              className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs leading-relaxed"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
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
              className="inline-flex items-center gap-1.5 px-5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{busy ? 'Menyimpan...' : 'Simpan Artikel Bantuan'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Articles List */}
      {visibleArticles.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Belum ada artikel Pusat Bantuan di kategori ini.
          </p>
          <button
            type="button"
            onClick={() => void handleSeedDefaultHelp()}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Muat 5 Artikel Pusat Bantuan Bawaan</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {visibleArticles.map((art) => (
            <div
              key={art.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col"
            >
              <div className="aspect-video w-full bg-slate-100 dark:bg-slate-800 overflow-hidden relative">
                {art.imageUrl ? (
                  <img
                    src={art.imageUrl}
                    alt={art.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-400">
                    <BookOpen className="w-8 h-8" />
                  </div>
                )}
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-blue-700 dark:text-blue-400">{art.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{art.targetAudience || 'Semua'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>{art.status === 'published' ? 'Published' : 'Draft'}</span>
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                    {art.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                    {art.excerpt}
                  </p>
                  <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px] font-mono text-blue-700 dark:text-blue-400">
                    <a href={getHelpArticlePath(art)} target="_blank" rel="noopener noreferrer" className="hover:underline truncate max-w-full">
                      {getHelpArticlePath(art)}
                    </a>
                    <span className="text-slate-400">·</span>
                    <a href={getHelpCategoryPath(art.category)} target="_blank" rel="noopener noreferrer" className="hover:underline">
                      {getHelpCategoryPath(art.category)}
                    </a>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {art.authorName} · {art.readMinutes || 4} mnt baca
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreviewArticle(art)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Baca</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing(art)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-blue-700 dark:text-blue-400 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteHelpArticle(art)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg text-xs font-semibold text-red-700 dark:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Preview Modal */}
      {previewArticle && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                  {previewArticle.category} · {previewArticle.targetAudience || 'Semua'}
                </p>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                  {previewArticle.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewArticle(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {previewArticle.imageUrl && (
              <div className="aspect-video rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800">
                <img
                  src={previewArticle.imageUrl}
                  alt={previewArticle.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}
            <div className="space-y-3 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {previewArticle.content
                .split(/\n\s*\n/)
                .map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
