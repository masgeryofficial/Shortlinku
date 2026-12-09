import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Code2,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';
import { DEFAULT_OG_IMAGE_URL } from '../../../lib/defaults';
import { PlatformSettings, SeoRedirectRule } from '../../../types';
import { Cat01Props } from './settingsTypes';

interface Props extends Cat01Props {
  activeSubTab: string;
}

export function Cat01SeoRedirectsSection({
  activeSubTab,
  formSettings,
  setFormSettings,
  persistSettings,
  getAdminAuthHeaders,
  onRefresh,
  onNotify,
  isSuperAdmin,
  savingSeo,
  onSaveSeoOnly,
  compressSeoImageFile,
}: Props) {
  const [seoPreviewTab, setSeoPreviewTab] = useState<'google' | 'social'>('google');
  const [ogPreviewBroken, setOgPreviewBroken] = useState(false);
  const [twitterPreviewBroken, setTwitterPreviewBroken] = useState(false);
  const [savingAll, setSavingAll] = useState(false);

  // Redirect Manager state
  const [redirects, setRedirects] = useState<SeoRedirectRule[]>([]);
  const [redirectsLoading, setRedirectsLoading] = useState(false);
  const [redirectSearch, setRedirectSearch] = useState('');
  const [newSourcePath, setNewSourcePath] = useState('');
  const [newTargetUrl, setNewTargetUrl] = useState('');
  const [newStatusCode, setNewStatusCode] = useState<301 | 302 | 307 | 308>(301);
  const [newPreserveQuery, setNewPreserveQuery] = useState(true);
  const [newNotes, setNewNotes] = useState('');
  const [savingRedirect, setSavingRedirect] = useState(false);
  const [importingCsv, setImportingCsv] = useState(false);
  const [csvImportText, setCsvImportText] = useState('');
  const [showImportBox, setShowImportBox] = useState(false);

  const serializeCustomMetaTags = (
    tags?: PlatformSettings['customMetaTags']
  ): string => {
    if (!Array.isArray(tags) || tags.length === 0) return '';
    return tags
      .map((t) => `${t.attrType === 'property' ? 'property:' : ''}${t.key}=${t.content}`)
      .join('\n');
  };

  const parseCustomMetaTags = (
    raw: string
  ): NonNullable<PlatformSettings['customMetaTags']> => {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const arr = JSON.parse(trimmed);
        if (Array.isArray(arr)) {
          return arr
            .filter((item) => item && typeof item.key === 'string' && typeof item.content === 'string')
            .slice(0, 25)
            .map((item, idx) => ({
              id: typeof item.id === 'string' ? item.id : `meta_${idx}`,
              attrType: item.attrType === 'property' ? 'property' : 'name',
              key: item.key.trim(),
              content: item.content.trim(),
            }));
        }
      } catch {
        // fallback to line parser
      }
    }
    const out: NonNullable<PlatformSettings['customMetaTags']> = [];
    for (const line of trimmed.split(/\r?\n/)) {
      const clean = line.trim();
      if (!clean) continue;
      const eqIdx = clean.indexOf('=');
      if (eqIdx <= 0) continue;
      let rawKey = clean.slice(0, eqIdx).trim();
      const content = clean.slice(eqIdx + 1).trim();
      if (!rawKey || !content) continue;
      let attrType: 'name' | 'property' = 'name';
      if (rawKey.toLowerCase().startsWith('property:')) {
        attrType = 'property';
        rawKey = rawKey.slice('property:'.length).trim();
      } else if (rawKey.toLowerCase().startsWith('name:')) {
        attrType = 'name';
        rawKey = rawKey.slice('name:'.length).trim();
      }
      if (!/^[a-zA-Z0-9._:-]{1,64}$/.test(rawKey)) continue;
      out.push({ id: `meta_${out.length}`, attrType, key: rawKey, content: content.slice(0, 500) });
      if (out.length >= 25) break;
    }
    return out;
  };

  const [customMetaDraft, setCustomMetaDraft] = useState<string>(() =>
    serializeCustomMetaTags(formSettings.customMetaTags)
  );

  useEffect(() => {
    const nextSerialized = serializeCustomMetaTags(formSettings.customMetaTags);
    const currentParsed = JSON.stringify(parseCustomMetaTags(customMetaDraft));
    const externalParsed = JSON.stringify(formSettings.customMetaTags || []);
    if (currentParsed !== externalParsed) {
      setCustomMetaDraft(nextSerialized);
    }
  }, [formSettings.customMetaTags]);

  const loadRedirects = async () => {
    setRedirectsLoading(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/seo-redirects', { headers });
      if (resp.ok) {
        const data = await resp.json();
        setRedirects(Array.isArray(data?.items) ? data.items : []);
      }
    } catch {
      // ignore offline
    } finally {
      setRedirectsLoading(false);
    }
  };

  useEffect(() => {
    if (activeSubTab === 'redirects') {
      void loadRedirects();
    }
  }, [activeSubTab]);

  const handleSaveCategoryFields = async (msg = 'Pengaturan Website, SEO & Redirect berhasil disimpan.') => {
    setSavingAll(true);
    try {
      const saved = await persistSettings(
        formSettings,
        'WEBSITE_SEO_SETTINGS_UPDATED',
        `site=${formSettings.siteName} canonical=${formSettings.canonicalUrl || formSettings.siteUrl}`
      );
      if (saved) {
        await onRefresh();
        onNotify('success', msg);
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan pengaturan.');
    } finally {
      setSavingAll(false);
    }
  };

  const handleAddRedirect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSourcePath.trim() || !newTargetUrl.trim()) {
      onNotify('error', 'Source path dan target URL wajib diisi.');
      return;
    }
    setSavingRedirect(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/seo-redirects', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sourcePath: newSourcePath.trim(),
          targetUrl: newTargetUrl.trim(),
          statusCode: newStatusCode,
          isActive: true,
          preserveQuery: newPreserveQuery,
          notes: newNotes.trim(),
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        throw new Error(data?.error || 'Gagal menyimpan aturan redirect.');
      }
      setNewSourcePath('');
      setNewTargetUrl('');
      setNewNotes('');
      await loadRedirects();
      onNotify('success', `Aturan redirect ${data?.item?.sourcePath || ''} berhasil ditambahkan.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menambahkan redirect.');
    } finally {
      setSavingRedirect(false);
    }
  };

  const handleToggleRedirect = async (rule: SeoRedirectRule) => {
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch(`/api/admin/seo-redirects/${encodeURIComponent(rule.id)}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          sourcePath: rule.sourcePath,
          targetUrl: rule.targetUrl,
          statusCode: rule.statusCode,
          isActive: !rule.isActive,
          preserveQuery: rule.preserveQuery,
          notes: rule.notes || '',
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(data?.error || 'Gagal memperbarui status redirect.');
      setRedirects((prev) => prev.map((r) => (r.id === rule.id ? data.item : r)));
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memperbarui status redirect.');
    }
  };

  const handleDeleteRedirect = async (id: string) => {
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch(`/api/admin/seo-redirects/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      if (!resp.ok) throw new Error('Gagal menghapus aturan redirect.');
      setRedirects((prev) => prev.filter((r) => r.id !== id));
      onNotify('info', 'Aturan redirect dihapus.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus aturan redirect.');
    }
  };

  const handleExportRedirectsCsv = () => {
    const header = 'source_path,target_url,status_code,is_active,preserve_query,hits,notes';
    const lines = redirects.map((r) =>
      [
        r.sourcePath,
        r.targetUrl,
        r.statusCode,
        r.isActive ? 'true' : 'false',
        r.preserveQuery ? 'true' : 'false',
        r.hitCount || 0,
        JSON.stringify(r.notes || ''),
      ].join(',')
    );
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shortlinku-redirects-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportCsv = async () => {
    const lines = csvImportText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.toLowerCase().startsWith('source_path'));
    if (lines.length === 0) {
      onNotify('error', 'Tempel baris CSV dengan format: /lama,https://tujuan,301');
      return;
    }
    const items = lines.map((line) => {
      const parts = line.split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
      return {
        sourcePath: parts[0] || '',
        targetUrl: parts[1] || '',
        statusCode: Number(parts[2] || 301),
        isActive: parts[3] ? parts[3].toLowerCase() !== 'false' : true,
        preserveQuery: parts[4] ? parts[4].toLowerCase() !== 'false' : true,
        notes: parts[5] || 'CSV Import',
      };
    });
    setImportingCsv(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/seo-redirects/import', {
        method: 'POST',
        headers,
        body: JSON.stringify({ items }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(data?.error || 'Gagal mengimpor redirect CSV.');
      await loadRedirects();
      setCsvImportText('');
      setShowImportBox(false);
      onNotify(
        data?.errors?.length ? 'info' : 'success',
        `Impor selesai: ${data?.imported || 0} rule ditambahkan${
          data?.errors?.length ? ` (${data.errors.length} dilewati: ${data.errors[0]})` : ''
        }.`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengimpor CSV.');
    } finally {
      setImportingCsv(false);
    }
  };

  const seoTitleLen = (formSettings.seoTitle || '').trim().length;
  const seoDescLen = (formSettings.seoDescription || '').trim().length;
  const effectiveCanonicalBase = (
    formSettings.canonicalUrl ||
    formSettings.siteUrl ||
    (typeof window !== 'undefined' ? window.location.origin : '')
  )
    .trim()
    .replace(/\/+$/, '');
  const effectiveOgImage = (formSettings.ogImageUrl || DEFAULT_OG_IMAGE_URL).trim();
  const effectiveTwitterImage = (formSettings.twitterImageUrl || effectiveOgImage).trim();
  const previewOgTitle = (formSettings.ogTitle || formSettings.seoTitle || formSettings.siteName || 'Shortlinku').trim();
  const previewOgDesc = (formSettings.ogDescription || formSettings.seoDescription || '').trim();
  const previewHost = (() => {
    try {
      return effectiveCanonicalBase ? new URL(effectiveCanonicalBase).host : (typeof window !== 'undefined' ? window.location.host : '');
    } catch {
      return effectiveCanonicalBase.replace(/^https?:\/\//, '');
    }
  })();

  if (activeSubTab === 'identity') {
    return (
      <div className="space-y-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Identitas Website, Domain &amp; Parameter Ekonomi Dasar
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Mengatur nama platform, domain utama, email kontak publik, kurs konversi, batas withdraw minimum, dan daftar domain yang diblokir.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Website Name</label>
              <input
                type="text"
                value={formSettings.siteName ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, siteName: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Site URL Utama</label>
              <input
                type="url"
                value={formSettings.siteUrl ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, siteUrl: e.target.value })}
                placeholder="https://shortlinku.app"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Contact Email</label>
              <input
                type="email"
                value={formSettings.contactEmail ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, contactEmail: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Min. Withdraw (IDR)</label>
              <input
                type="number"
                value={formSettings.minWithdrawalIdr ?? 50000}
                onChange={(e) => setFormSettings({ ...formSettings, minWithdrawalIdr: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kurs USD/IDR</label>
              <input
                type="number"
                value={formSettings.usdToIdrRate ?? 16000}
                onChange={(e) => setFormSettings({ ...formSettings, usdToIdrRate: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Komisi Ref (%)</label>
              <input
                type="number"
                value={formSettings.referralCommissionPct ?? 10}
                onChange={(e) => setFormSettings({ ...formSettings, referralCommissionPct: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Platform Fee (%)</label>
              <input
                type="number"
                step="0.5"
                min="0"
                max="80"
                value={formSettings.platformFeePct ?? 30}
                onChange={(e) => setFormSettings({ ...formSettings, platformFeePct: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kurs USD → EUR</label>
              <input
                type="number"
                step="0.01"
                value={formSettings.usdToEurRate ?? 0.92}
                onChange={(e) => setFormSettings({ ...formSettings, usdToEurRate: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kurs USD → GBP</label>
              <input
                type="number"
                step="0.01"
                value={formSettings.usdToGbpRate ?? 0.79}
                onChange={(e) => setFormSettings({ ...formSettings, usdToGbpRate: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kurs USD → SGD</label>
              <input
                type="number"
                step="0.01"
                value={formSettings.usdToSgdRate ?? 1.34}
                onChange={(e) => setFormSettings({ ...formSettings, usdToSgdRate: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Jadwal Pembayaran</label>
              <input
                type="text"
                value={formSettings.payoutScheduleDays ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, payoutScheduleDays: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Kategori Website yang Diizinkan (pisahkan koma)
            </label>
            <input
              type="text"
              value={
                formSettings.allowedWebsiteCategories ??
                'Teknologi, Berita, Bisnis, Pendidikan, Gaya Hidup, Hiburan, Gaming, E-Commerce'
              }
              onChange={(e) => setFormSettings({ ...formSettings, allowedWebsiteCategories: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Daftar Domain Diblokir (pisahkan dengan koma)
            </label>
            <textarea
              rows={2}
              value={formSettings.blockedDomains ?? ''}
              onChange={(e) => setFormSettings({ ...formSettings, blockedDomains: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
            />
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={savingAll}
              onClick={() => handleSaveCategoryFields('Identitas Website & tarif dasar berhasil disimpan.')}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingAll ? 'Menyimpan...' : 'Simpan Identitas Website'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (activeSubTab === 'seo_meta') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Globe className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Global SEO Metadata, Social Cards &amp; Search Console Verification
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Meta tag global, OpenGraph, Twitter Card, Schema.org, ID Verifikasi Google/Bing, GA4, dan Google Tag Manager.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
            <Search className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
            <span>Site-Wide Meta Tags &amp; Indexing</span>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Global SEO Title (&lt;title&gt;)</label>
              <span className={`text-[11px] font-mono tabular-nums ${seoTitleLen >= 30 && seoTitleLen <= 60 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                {seoTitleLen} / 60 karakter
              </span>
            </div>
            <input
              type="text"
              value={formSettings.seoTitle ?? ''}
              onChange={(e) => setFormSettings({ ...formSettings, seoTitle: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Global Meta Description</label>
              <span className={`text-[11px] font-mono tabular-nums ${seoDescLen >= 120 && seoDescLen <= 160 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                {seoDescLen} / 160 karakter
              </span>
            </div>
            <textarea
              rows={2}
              value={formSettings.seoDescription ?? ''}
              onChange={(e) => setFormSettings({ ...formSettings, seoDescription: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Meta Keywords</label>
              <input
                type="text"
                value={formSettings.seoKeywords ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, seoKeywords: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Meta Author / Publisher</label>
              <input
                type="text"
                value={formSettings.seoAuthor ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, seoAuthor: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Robots Directive</label>
              <select
                value={formSettings.seoRobots ?? 'index, follow'}
                onChange={(e) => setFormSettings({ ...formSettings, seoRobots: e.target.value as PlatformSettings['seoRobots'] })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
              >
                <option value="index, follow">index, follow (Direkomendasikan)</option>
                <option value="noindex, follow">noindex, follow</option>
                <option value="index, nofollow">index, nofollow</option>
                <option value="noindex, nofollow">noindex, nofollow</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                Google Site Verification
              </label>
              <input
                type="text"
                value={formSettings.googleSiteVerification ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, googleSiteVerification: e.target.value })}
                placeholder="kode verifikasi GSC"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                Bing Site Verification
              </label>
              <input
                type="text"
                value={formSettings.bingSiteVerification ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, bingSiteVerification: e.target.value })}
                placeholder="msvalidate.01 token"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                GA4 Measurement ID
              </label>
              <input
                type="text"
                value={formSettings.ga4MeasurementId ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, ga4MeasurementId: e.target.value })}
                placeholder="G-XXXXXXXXXX"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                GTM Container ID
              </label>
              <input
                type="text"
                value={formSettings.gtmContainerId ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, gtmContainerId: e.target.value })}
                placeholder="GTM-XXXXXXX"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
              Custom Meta Tags Tambahan (baris <code className="font-mono">name=content</code>, <code className="font-mono">property:og:locale=id_ID</code>, atau JSON array)
            </label>
            <textarea
              rows={2}
              value={customMetaDraft}
              onChange={(e) => {
                const nextText = e.target.value;
                setCustomMetaDraft(nextText);
                setFormSettings({ ...formSettings, customMetaTags: parseCustomMetaTags(nextText) });
              }}
              placeholder='Contoh: theme-color=#1d4ed8'
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={formSettings.seoSchemaEnabled !== false}
              onChange={(e) => setFormSettings({ ...formSettings, seoSchemaEnabled: e.target.checked })}
            />
            <span>Aktifkan Schema.org JSON-LD (WebApplication Rich Snippet untuk Google Search)</span>
          </label>
        </div>

        {/* OpenGraph & Twitter */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
            <Share2 className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
            <span>OpenGraph &amp; Twitter / X Card</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">OpenGraph Title</label>
              <input
                type="text"
                value={formSettings.ogTitle ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, ogTitle: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Twitter Handle</label>
              <input
                type="text"
                value={formSettings.twitterHandle ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, twitterHandle: e.target.value })}
                placeholder="@shortlinku"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">OpenGraph Description</label>
            <textarea
              rows={2}
              value={formSettings.ogDescription ?? ''}
              onChange={(e) => setFormSettings({ ...formSettings, ogDescription: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">OG Image (1200x630)</span>
                <label className="inline-flex items-center gap-1 px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-[11px] font-semibold cursor-pointer">
                  <Upload className="w-3 h-3" />
                  <span>Upload</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      try {
                        const dataUrl = await compressSeoImageFile(file);
                        setOgPreviewBroken(false);
                        setFormSettings((p) => ({ ...p, ogImageUrl: dataUrl }));
                      } catch (err: any) {
                        onNotify('error', err?.message || 'Gagal memproses gambar OG.');
                      }
                    }}
                  />
                </label>
              </div>
              <input
                type="text"
                value={formSettings.ogImageUrl ?? ''}
                onChange={(e) => {
                  setOgPreviewBroken(false);
                  setFormSettings({ ...formSettings, ogImageUrl: e.target.value });
                }}
                className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-[11px] font-mono"
              />
              <div className="aspect-video rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-900 flex items-center justify-center">
                {effectiveOgImage && !ogPreviewBroken ? (
                  <img src={effectiveOgImage} alt="OG" referrerPolicy="no-referrer" onError={() => setOgPreviewBroken(true)} className="w-full h-full object-cover" />
                ) : (
                  <ImageIcon className="w-5 h-5 text-slate-500" />
                )}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">Twitter Card Image</span>
                <label className="inline-flex items-center gap-1 px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-[11px] font-semibold cursor-pointer">
                  <Upload className="w-3 h-3" />
                  <span>Upload</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      try {
                        const dataUrl = await compressSeoImageFile(file);
                        setTwitterPreviewBroken(false);
                        setFormSettings((p) => ({ ...p, twitterImageUrl: dataUrl }));
                      } catch (err: any) {
                        onNotify('error', err?.message || 'Gagal memproses gambar Twitter.');
                      }
                    }}
                  />
                </label>
              </div>
              <input
                type="text"
                value={formSettings.twitterImageUrl ?? ''}
                onChange={(e) => {
                  setTwitterPreviewBroken(false);
                  setFormSettings({ ...formSettings, twitterImageUrl: e.target.value });
                }}
                placeholder="Kosongkan untuk mengikuti OG Image"
                className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-[11px] font-mono"
              />
              <div className="aspect-video rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-900 flex items-center justify-center">
                {effectiveTwitterImage && !twitterPreviewBroken ? (
                  <img src={effectiveTwitterImage} alt="Twitter" referrerPolicy="no-referrer" onError={() => setTwitterPreviewBroken(true)} className="w-full h-full object-cover" />
                ) : (
                  <ImageIcon className="w-5 h-5 text-slate-500" />
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Live Preview */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-200">Pratinjau SERP &amp; Media Sosial</span>
            <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px]">
              <button
                type="button"
                onClick={() => setSeoPreviewTab('google')}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${seoPreviewTab === 'google' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400'}`}
              >
                Google SERP
              </button>
              <button
                type="button"
                onClick={() => setSeoPreviewTab('social')}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${seoPreviewTab === 'social' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400'}`}
              >
                Social Card
              </button>
            </div>
          </div>
          {seoPreviewTab === 'google' ? (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 space-y-1">
              <div className="text-xs text-slate-600 dark:text-slate-400 font-mono">{effectiveCanonicalBase}</div>
              <p className="text-base font-semibold text-blue-700 dark:text-blue-400">{formSettings.seoTitle || 'Shortlinku'}</p>
              <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{formSettings.seoDescription}</p>
            </div>
          ) : (
            <div className="max-w-md rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-950">
              <div className="aspect-video bg-slate-900">
                {effectiveOgImage && <img src={effectiveOgImage} alt="Preview" className="w-full h-full object-cover" />}
              </div>
              <div className="p-3 space-y-1">
                <p className="text-[11px] font-mono uppercase text-slate-500">{previewHost}</p>
                <p className="text-sm font-bold text-slate-900 dark:text-white">{previewOgTitle}</p>
                <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{previewOgDesc}</p>
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={savingSeo}
            onClick={onSaveSeoOnly}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingSeo ? 'Menyimpan...' : 'Simpan Global SEO Metadata'}</span>
          </button>
        </div>
      </div>
    );
  }

  if (activeSubTab === 'sitemap_robots') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <FileText className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Sitemap XML &amp; Robots.txt Dinamis
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Rute privat (/admin, /login, /register, /dashboard, /advertiser, /api) selalu dipaksa dikecualikan demi keamanan indeks.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-[11px]">
            <a href="/robots.txt" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg font-mono">
              <span>/robots.txt</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <a href="/sitemap.xml" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg font-mono">
              <span>/sitemap.xml</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Path Tambahan untuk Sitemap.xml (pisahkan koma/baris baru)
            </label>
            <textarea
              rows={4}
              value={formSettings.sitemapIncludedPaths ?? ''}
              onChange={(e) => setFormSettings({ ...formSettings, sitemapIncludedPaths: e.target.value })}
              placeholder="/blog&#10;/help&#10;/pricing"
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Path Dikecualikan dari Sitemap.xml (pisahkan koma/baris baru)
            </label>
            <textarea
              rows={4}
              value={formSettings.sitemapExcludedPaths ?? ''}
              onChange={(e) => setFormSettings({ ...formSettings, sitemapExcludedPaths: e.target.value })}
              placeholder="/internal-promo&#10;/draft"
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Aturan Tambahan Robots.txt (Opsional — ditambahkan setelah rule standar)
          </label>
          <textarea
            rows={4}
            value={formSettings.robotsCustomRules ?? ''}
            onChange={(e) => setFormSettings({ ...formSettings, robotsCustomRules: e.target.value })}
            placeholder="Disallow: /promo-lama/&#10;Crawl-delay: 5"
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono"
          />
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={savingAll}
            onClick={() => handleSaveCategoryFields('Konfigurasi Sitemap & Robots.txt berhasil disimpan.')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingAll ? 'Menyimpan...' : 'Simpan Sitemap & Robots.txt'}</span>
          </button>
        </div>
      </div>
    );
  }

  if (activeSubTab === 'redirects') {
    const q = redirectSearch.trim().toLowerCase();
    const filtered = redirects.filter(
      (r) =>
        !q ||
        r.sourcePath.toLowerCase().includes(q) ||
        r.targetUrl.toLowerCase().includes(q) ||
        (r.notes || '').toLowerCase().includes(q)
    );

    return (
      <div className="space-y-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <Link2 className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  URL Redirect Manager (301 / 302 / 307 / 308)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Otomatis menolak redirect loop, rantai bertingkat, open-redirect berbahaya, serta jalur sistem sensitif (/api, /admin, /login).
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowImportBox((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Impor CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportRedirectsCsv}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Ekspor CSV</span>
              </button>
            </div>
          </div>

          {showImportBox && (
            <div className="p-4 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-2.5">
              <p className="text-xs font-bold text-slate-900 dark:text-white">Impor Massal CSV (maks 100 baris)</p>
              <textarea
                rows={4}
                value={csvImportText}
                onChange={(e) => setCsvImportText(e.target.value)}
                placeholder="/promo-2025,/promo-terbaru,301,true,true,Kampanye lama"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs font-mono"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowImportBox(false)} className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer">
                  Batal
                </button>
                <button
                  type="button"
                  disabled={importingCsv}
                  onClick={handleImportCsv}
                  className="px-3 py-1.5 text-xs font-semibold bg-indigo-700 text-white rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {importingCsv ? 'Mengimpor...' : 'Proses Impor CSV'}
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleAddRedirect} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">Source Path</label>
                <input
                  type="text"
                  value={newSourcePath}
                  onChange={(e) => setNewSourcePath(e.target.value)}
                  placeholder="/halaman-lama"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">Target URL</label>
                <input
                  type="text"
                  value={newTargetUrl}
                  onChange={(e) => setNewTargetUrl(e.target.value)}
                  placeholder="/halaman-baru atau https://..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">HTTP Code</label>
                <select
                  value={newStatusCode}
                  onChange={(e) => setNewStatusCode(Number(e.target.value) as 301 | 302 | 307 | 308)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs font-mono"
                >
                  <option value={301}>301 (Permanent)</option>
                  <option value={302}>302 (Temporary)</option>
                  <option value={307}>307 (Temp Strict)</option>
                  <option value={308}>308 (Perm Strict)</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
              <div className="sm:col-span-6">
                <input
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Catatan opsional (mis. migrasi artikel)"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={newPreserveQuery} onChange={(e) => setNewPreserveQuery(e.target.checked)} />
                  <span>Pertahankan Query String</span>
                </label>
              </div>
              <div className="sm:col-span-3 flex justify-end">
                <button
                  type="submit"
                  disabled={savingRedirect}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{savingRedirect ? 'Menyimpan...' : 'Tambah Rule'}</span>
                </button>
              </div>
            </div>
          </form>

          <div className="flex items-center justify-between gap-2">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={redirectSearch}
                onChange={(e) => setRedirectSearch(e.target.value)}
                placeholder="Cari source / target..."
                className="w-full pl-8 pr-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadRedirects()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${redirectsLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  <th className="py-2.5 px-3">Source → Target</th>
                  <th className="py-2.5 px-3">Code</th>
                  <th className="py-2.5 px-3">Hits</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      {redirectsLoading ? 'Memuat aturan redirect...' : 'Belum ada aturan redirect SEO tersimpan.'}
                    </td>
                  </tr>
                ) : (
                  filtered.map((rule) => (
                    <tr key={rule.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3 font-mono text-[11px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-slate-900 dark:text-white">{rule.sourcePath}</span>
                          <ArrowRight className="w-3 h-3 text-slate-400" />
                          <span className="text-blue-700 dark:text-blue-400 break-all">{rule.targetUrl}</span>
                        </div>
                        {rule.notes && <p className="font-sans text-[11px] text-slate-500 mt-0.5">{rule.notes}</p>}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold">{rule.statusCode}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums">{rule.hitCount || 0}</td>
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => void handleToggleRedirect(rule)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase cursor-pointer border ${
                            rule.isActive
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {rule.isActive ? 'Aktif' : 'Nonaktif'}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => void handleDeleteRedirect(rule.id)}
                          className="p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 rounded cursor-pointer"
                          title="Hapus rule"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // activeSubTab === 'scripts_canonical'
  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Canonical URL Policy, Halaman 404 &amp; Header/Footer Scripts
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Atur kebijakan canonical URL, penegakan HTTPS/WWW/trailing-slash pada domain produksi, serta metadata 404 kustom.
          </p>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">Primary Canonical Base URL</label>
            <button
              type="button"
              onClick={() => setFormSettings({ ...formSettings, canonicalUrl: formSettings.siteUrl || effectiveCanonicalBase })}
              className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Samakan dengan Site URL
            </button>
          </div>
          <input
            type="url"
            value={formSettings.canonicalUrl ?? ''}
            onChange={(e) => setFormSettings({ ...formSettings, canonicalUrl: e.target.value })}
            placeholder="https://shortlinku.app"
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kebijakan WWW Hostname</label>
              <select
                value={formSettings.canonicalWwwPolicy ?? 'keep'}
                onChange={(e) =>
                  setFormSettings({
                    ...formSettings,
                    canonicalWwwPolicy: e.target.value as 'keep' | 'force_www' | 'strip_www',
                  })
                }
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
              >
                <option value="keep">Tidak Ada Pengalihan WWW</option>
                <option value="strip_www">Paksa Non-WWW (shortlinku.app)</option>
                <option value="force_www">Paksa WWW (www.shortlinku.app)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kebijakan Trailing Slash</label>
              <select
                value={formSettings.canonicalTrailingSlash ?? 'keep'}
                onChange={(e) =>
                  setFormSettings({
                    ...formSettings,
                    canonicalTrailingSlash: e.target.value as 'keep' | 'always' | 'never',
                  })
                }
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
              >
                <option value="keep">Biarkan Apa Adanya</option>
                <option value="never">Hapus Trailing Slash (/help/ → /help)</option>
                <option value="always">Tambahkan Trailing Slash (/help → /help/)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formSettings.seoAutoCanonical !== false}
                onChange={(e) => setFormSettings({ ...formSettings, seoAutoCanonical: e.target.checked })}
              />
              <span>Aktifkan Auto-Canonical per rute</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(formSettings.canonicalForceHttps)}
                onChange={(e) => setFormSettings({ ...formSettings, canonicalForceHttps: e.target.checked })}
              />
              <span>Paksa HTTPS Redirect (diabaikan otomatis pada localhost/preview)</span>
            </label>
          </div>
        </div>

        {/* Custom 404 */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Judul Halaman 404 Kustom</label>
            <input
              type="text"
              value={formSettings.custom404Title ?? ''}
              onChange={(e) => setFormSettings({ ...formSettings, custom404Title: e.target.value })}
              placeholder="Halaman Tidak Ditemukan (404)"
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Deskripsi Halaman 404 Kustom</label>
            <input
              type="text"
              value={formSettings.custom404Description ?? ''}
              onChange={(e) => setFormSettings({ ...formSettings, custom404Description: e.target.value })}
              placeholder="Tautan atau halaman yang Anda tuju tidak tersedia."
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
            />
          </div>
        </div>

        {/* Header/Footer Scripts (Super Admin gated) */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Code2 className="w-4 h-4 text-slate-700 dark:text-slate-300" />
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                Header &amp; Footer Verification Scripts (Super Admin Only)
              </span>
            </div>
            {!isSuperAdmin && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold border border-amber-200 dark:border-amber-800">
                <Lock className="w-3 h-3" />
                <span>Terkunci — Super Admin Saja</span>
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Header Scripts / Meta</label>
              <textarea
                rows={4}
                disabled={!isSuperAdmin}
                value={formSettings.headerScriptsHtml ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, headerScriptsHtml: e.target.value })}
                placeholder='<meta name="facebook-domain-verification" content="..." />'
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Footer Scripts (Analytics / Pixel)</label>
              <textarea
                rows={4}
                disabled={!isSuperAdmin}
                value={formSettings.footerScriptsHtml ?? ''}
                onChange={(e) => setFormSettings({ ...formSettings, footerScriptsHtml: e.target.value })}
                placeholder="<!-- Script analitik eksternal HTTPS -->"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono disabled:opacity-60"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={savingAll}
            onClick={() => handleSaveCategoryFields('Kebijakan Canonical, 404 & Scripts berhasil disimpan.')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingAll ? 'Menyimpan...' : 'Simpan Canonical & Scripts'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
