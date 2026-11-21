import React, { useState } from 'react';
import {
  Layers,
  Upload,
  Play,
  FileDown,
  SearchCheck,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Copy,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { createShortLinkDoc } from '../../lib/dbService';
import { downloadCsvFile } from '../../lib/exportUtils';
import { ShortLink } from '../../types';

interface BulkRow {
  id: string;
  originalUrl: string;
  status: 'queued' | 'validating' | 'creating' | 'done' | 'error';
  shortUrl?: string;
  error?: string;
}

interface SeoAuditResult {
  url: string;
  statusCode: number;
  fetchError: string | null;
  score: number;
  meta: {
    title: string;
    description: string;
    keywords: string;
    ogTitle: string;
    ogDescription: string;
    ogImage: string;
    canonical: string;
    h1: string;
  };
  suggestedKeywords: string[];
  suggestions: { severity: 'high' | 'medium' | 'good'; text: string }[];
  auditedAt: string;
}

export function BulkShortenerTool({
  onCreated,
  onNotify,
}: {
  onCreated: () => Promise<void> | void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}) {
  const { profile } = useAuth();
  const [rawUrls, setRawUrls] = useState('');
  const [redirectMode, setRedirectMode] = useState<'monetized' | 'direct'>('monetized');
  const [rows, setRows] = useState<BulkRow[]>([]);
  const [running, setRunning] = useState(false);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      const extracted = content
        .split(/[\r\n,;]+/)
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter((s) => /^https?:\/\//i.test(s));
      if (extracted.length > 0) {
        setRawUrls((prev) => (prev.trim() ? `${prev.trim()}\n${extracted.join('\n')}` : extracted.join('\n')));
        onNotify('info', `${extracted.length} URL berhasil dimuat dari file ${file.name}.`);
      } else {
        onNotify('error', 'Tidak ada URL http/https yang valid ditemukan di dalam file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const runBulkShorten = async () => {
    if (!profile?.uid || running) return;
    const list = Array.from(
      new Set(
        rawUrls
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    ).slice(0, 50);

    if (list.length === 0) {
      onNotify('error', 'Masukkan minimal 1 URL tujuan (satu URL per baris).');
      return;
    }

    const initialRows: BulkRow[] = list.map((u, idx) => ({
      id: `blk_${idx}_${Date.now()}`,
      originalUrl: u,
      status: 'queued',
    }));
    setRows(initialRows);
    setRunning(true);

    let successCount = 0;
    for (let i = 0; i < initialRows.length; i++) {
      const item = initialRows[i];
      setRows((prev) => prev.map((r) => (r.id === item.id ? { ...r, status: 'validating' } : r)));

      let isValidUrl = false;
      try {
        const parsed = new URL(item.originalUrl);
        isValidUrl = parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        isValidUrl = false;
      }

      if (!isValidUrl) {
        setRows((prev) =>
          prev.map((r) => (r.id === item.id ? { ...r, status: 'error', error: 'Format URL tidak valid' } : r))
        );
        continue;
      }

      setRows((prev) => prev.map((r) => (r.id === item.id ? { ...r, status: 'creating' } : r)));
      try {
        const created = await createShortLinkDoc(profile.uid, {
          originalUrl: item.originalUrl,
          redirectMode,
        });
        const shortUrl = `${window.location.origin}/s/${created.slug}`;
        successCount += 1;
        setRows((prev) =>
          prev.map((r) => (r.id === item.id ? { ...r, status: 'done', shortUrl } : r))
        );
      } catch (err: any) {
        setRows((prev) =>
          prev.map((r) =>
            r.id === item.id ? { ...r, status: 'error', error: err?.message || 'Gagal menyimpan' } : r
          )
        );
      }
    }

    setRunning(false);
    await onCreated();
    onNotify('success', `Bulk shorten selesai: ${successCount} dari ${initialRows.length} URL berhasil dibuat.`);
  };

  const handleExportCsv = () => {
    const doneRows = rows.filter((r) => r.shortUrl || r.error);
    if (doneRows.length === 0) return;
    downloadCsvFile(
      `shortlinku-bulk-links-${new Date().toISOString().slice(0, 10)}.csv`,
      ['URL Asli', 'Status', 'Short URL', 'Catatan'],
      doneRows.map((r) => [r.originalUrl, r.status, r.shortUrl || '-', r.error || 'OK'])
    );
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-600" />
            <span>Bulk URL Shortener (Unggah Daftar &amp; Ekspor CSV)</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Tempel hingga 50 URL per batch atau unggah file .csv/.txt untuk pemendekan massal.
          </p>
        </div>
        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
          <Upload className="w-3.5 h-3.5" />
          <span>Unggah File .CSV / .TXT</span>
          <input type="file" accept=".csv,.txt" onChange={handleFileUpload} className="hidden" />
        </label>
      </div>

      <textarea
        rows={5}
        value={rawUrls}
        onChange={(e) => setRawUrls(e.target.value)}
        placeholder={'https://shopee.co.id/promo-elektronik\nhttps://youtube.com/watch?v=...\nhttps://tokopedia.com/...'}
        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-slate-600 dark:text-slate-300">Mode:</span>
          <select
            value={redirectMode}
            onChange={(e) => setRedirectMode(e.target.value as 'monetized' | 'direct')}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="monetized">Monetized Safelink</option>
            <option value="direct">Direct Redirect</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          {rows.some((r) => r.status === 'done' || r.status === 'error') && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Ekspor CSV</span>
            </button>
          )}
          <button
            type="button"
            disabled={running}
            onClick={runBulkShorten}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
          >
            {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>{running ? 'Memproses...' : 'Proses Bulk Shorten'}</span>
          </button>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="w-full min-w-[560px] text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase">
                <th className="px-3.5 py-2.5 text-left font-semibold">URL Tujuan</th>
                <th className="px-3.5 py-2.5 text-left font-semibold">Tahap Proses</th>
                <th className="px-3.5 py-2.5 text-left font-semibold">Hasil Shortlink</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="px-3.5 py-2.5 max-w-[240px] truncate font-mono text-slate-700 dark:text-slate-300">
                    {row.originalUrl}
                  </td>
                  <td className="px-3.5 py-2.5">
                    {row.status === 'queued' && <span className="text-slate-400">Menunggu antrean</span>}
                    {row.status === 'validating' && (
                      <span className="inline-flex items-center gap-1 text-blue-600">
                        <Loader2 className="w-3 h-3 animate-spin" /> Validasi URL
                      </span>
                    )}
                    {row.status === 'creating' && (
                      <span className="inline-flex items-center gap-1 text-indigo-600">
                        <Loader2 className="w-3 h-3 animate-spin" /> Membuat short link
                      </span>
                    )}
                    {row.status === 'done' && (
                      <span className="inline-flex items-center gap-1 text-emerald-600 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Selesai
                      </span>
                    )}
                    {row.status === 'error' && (
                      <span className="inline-flex items-center gap-1 text-red-600 font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5" /> {row.error || 'Gagal'}
                      </span>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5">
                    {row.shortUrl ? (
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-blue-600 dark:text-blue-400 truncate max-w-[200px]">
                          {row.shortUrl}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(row.shortUrl || '');
                            onNotify('info', 'Shortlink disalin.');
                          }}
                          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-slate-500"
                          title="Salin Shortlink"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function SeoAuditTool({ shortLinks }: { shortLinks: ShortLink[] }) {
  const { firebaseUser } = useAuth();
  const [selectedUrl, setSelectedUrl] = useState(shortLinks[0]?.originalUrl || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SeoAuditResult | null>(null);

  const runAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !selectedUrl.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const token = await firebaseUser.getIdToken();
      const resp = await fetch('/api/publisher/seo-audit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ url: selectedUrl.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Gagal menjalankan audit SEO.');
      setResult(data);
    } catch (err: any) {
      setError(err?.message || 'Gagal melakukan audit SEO.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
      <div>
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <SearchCheck className="w-4 h-4 text-emerald-600" />
          <span>SEO Audit &amp; Meta Tag Optimizer untuk Short Link</span>
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Periksa kesiapan meta tag, OpenGraph, heading H1, serta rekomendasi kata kunci halaman tujuan shortlink Anda.
        </p>
      </div>

      <form onSubmit={runAudit} className="grid grid-cols-1 md:grid-cols-12 gap-3">
        {shortLinks.length > 0 && (
          <select
            value={selectedUrl}
            onChange={(e) => setSelectedUrl(e.target.value)}
            className="md:col-span-4 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="">-- Pilih dari Short Link Saya --</option>
            {shortLinks.slice(0, 25).map((l) => (
              <option key={l.id} value={l.originalUrl}>
                /{l.slug} — {l.originalUrl.slice(0, 45)}
              </option>
            ))}
          </select>
        )}
        <input
          type="url"
          required
          value={selectedUrl}
          onChange={(e) => setSelectedUrl(e.target.value)}
          placeholder="https://website-anda.com/artikel-promo"
          className={`${
            shortLinks.length > 0 ? 'md:col-span-6' : 'md:col-span-10'
          } px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100`}
        />
        <button
          type="submit"
          disabled={loading}
          className="md:col-span-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
        >
          {loading ? 'Mengaudit...' : 'Audit SEO'}
        </button>
      </form>

      {error && <p className="text-xs text-red-600">{error}</p>}

      {result && (
        <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs text-slate-500">Skor Kesiapan SEO Halaman Tujuan</p>
              <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {result.score} <span className="text-xs font-normal text-slate-400">/ 100</span>
              </p>
            </div>
            {result.suggestedKeywords.length > 0 && (
              <div className="text-right">
                <p className="text-[11px] text-slate-500 mb-1">Kata Kunci Rekomendasi:</p>
                <p className="text-xs font-mono font-semibold text-blue-700 dark:text-blue-400">
                  {result.suggestedKeywords.join(', ')}
                </p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
              <p className="font-semibold text-slate-500">Tag &lt;title&gt; Terdeteksi</p>
              <p className="text-slate-900 dark:text-white font-medium">{result.meta.title || '(Kosong)'}</p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
              <p className="font-semibold text-slate-500">Meta Description</p>
              <p className="text-slate-900 dark:text-white font-medium line-clamp-2">
                {result.meta.description || '(Kosong)'}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {result.suggestions.map((sug, i) => (
              <div
                key={i}
                className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                  sug.severity === 'good'
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                    : sug.severity === 'high'
                    ? 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
                    : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                }`}
              >
                {sug.severity === 'good' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{sug.text}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
