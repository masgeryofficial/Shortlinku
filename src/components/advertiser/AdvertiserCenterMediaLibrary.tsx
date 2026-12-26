import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { upload } from '@vercel/blob/client';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Edit3,
  Film,
  Image as ImageIcon,
  Maximize2,
  Play,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { AdCampaign } from '../../types';

export interface MediaLibraryAsset {
  id: string;
  advertiserUid: string;
  campaignId: string;
  blobUrl: string;
  pathname: string;
  originalFilename: string;
  contentType: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  aspectRatio: string;
  thumbnailUrl: string;
  assetKind: 'video' | 'image' | 'thumbnail';
  uploadStatus: string;
  processingStatus: string;
  blobDeleteStatus: string;
  blobDeleteError: string;
  storageProvider: string;
  status: string;
  linkedCampaigns?: { id: string; name: string; status: string }[];
  createdAt: string;
  updatedAt: string;
}

interface AdvertiserCenterMediaLibraryProps {
  campaigns: AdCampaign[];
  selectedMediaId?: string;
  onOpenMediaDetail: (mediaId: string) => void;
  onBackToList: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${Math.round(bytes)} B`;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '-';
  const s = Math.round(sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function computeAspectLabel(w: number, h: number): { label: string; isStandard: boolean; warning?: string } {
  if (!w || !h) return { label: '', isStandard: true };
  const ratio = w / h;
  const target916 = 9 / 16; // 0.5625
  const target169 = 16 / 9; // 1.7778
  if (Math.abs(ratio - target916) <= 0.08) return { label: '9:16', isStandard: true };
  if (Math.abs(ratio - target169) <= 0.12) return { label: '16:9', isStandard: true };
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const d = gcd(w, h);
  const label = `${Math.round(w / d)}:${Math.round(h / d)}`;
  return {
    label,
    isStandard: false,
    warning: `Rasio video terdeteksi ${w}×${h} (${label}), di luar standar Portrait 9:16 atau Landscape 16:9. File tetap dapat diunggah, namun disarankan memakai 9:16 atau 16:9 agar bebas distorsi.`,
  };
}

function probeVideoFile(file: File): Promise<{ width: number; height: number; durationSec: number }> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    const done = (res: { width: number; height: number; durationSec: number }) => {
      URL.revokeObjectURL(objectUrl);
      resolve(res);
    };
    video.onloadedmetadata = () =>
      done({
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
        durationSec: Number.isFinite(video.duration) ? video.duration : 0,
      });
    video.onerror = () => done({ width: 0, height: 0, durationSec: 0 });
    video.src = objectUrl;
  });
}

function VideoAdPreviewPlayer({
  src,
  poster,
  aspectRatio,
}: {
  src: string;
  poster?: string;
  aspectRatio?: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [muted, setMuted] = useState(true);
  const [skipped, setSkipped] = useState(false);
  const [closed, setClosed] = useState(false);
  const [progress, setProgress] = useState(0);

  const isPortrait = aspectRatio === '9:16';

  if (closed) {
    return (
      <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 text-center space-y-2">
        <p className="text-xs text-slate-600 dark:text-slate-400">Preview iklan ditutup.</p>
        <button
          type="button"
          onClick={() => {
            setClosed(false);
            setSkipped(false);
          }}
          className="px-3 py-1.5 bg-blue-600 text-white text-xs font-semibold rounded-lg cursor-pointer"
        >
          Putar Ulang Preview
        </button>
      </div>
    );
  }

  return (
    <div
      className={`relative bg-slate-950 rounded-xl overflow-hidden mx-auto border border-slate-800 ${
        isPortrait ? 'aspect-[9/16] max-w-[300px] w-full' : 'aspect-video w-full max-w-2xl'
      }`}
    >
      <video
        ref={videoRef}
        src={src}
        poster={poster || undefined}
        controls
        playsInline
        muted={muted}
        preload="metadata"
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (el.duration > 0) setProgress((el.currentTime / el.duration) * 100);
        }}
        className="w-full h-full object-contain bg-black"
      />
      {/* Overlay controls */}
      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            const next = !muted;
            setMuted(next);
            if (videoRef.current) videoRef.current.muted = next;
          }}
          aria-label={muted ? 'Nyalakan suara' : 'Bisukan suara'}
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-900/75 text-white hover:bg-slate-900 cursor-pointer"
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => videoRef.current?.requestFullscreen?.()}
          aria-label="Layar penuh"
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-900/75 text-white hover:bg-slate-900 cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setClosed(true)}
          aria-label="Tutup preview"
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-900/75 text-white hover:bg-slate-900 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      {!skipped && (
        <button
          type="button"
          onClick={() => {
            videoRef.current?.pause();
            setSkipped(true);
          }}
          className="absolute bottom-12 right-2.5 px-2.5 py-1 bg-slate-900/80 text-white text-[11px] font-semibold rounded-md border border-white/20 hover:bg-slate-800 cursor-pointer"
        >
          Skip Ad Preview
        </button>
      )}
      <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20 pointer-events-none">
        <div
          className="h-full bg-blue-500 transition-[width] duration-150"
          style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
        />
      </div>
    </div>
  );
}

export function AdvertiserCenterMediaLibrary({
  campaigns,
  selectedMediaId,
  onOpenMediaDetail,
  onBackToList,
  onNotify,
}: AdvertiserCenterMediaLibraryProps) {
  const [items, setItems] = useState<MediaLibraryAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [blobConfigured, setBlobConfigured] = useState(true);

  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'video' | 'image' | '9:16' | '16:9'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'name' | 'size'>('newest');

  // Upload state
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadWarning, setUploadWarning] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Detail edit state
  const [renameText, setRenameText] = useState('');
  const [assignCampaignId, setAssignCampaignId] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadMedia = useCallback(async () => {
    if (!auth.currentUser) return;
    setLoading(true);
    setError(null);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/advertiser/media', {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(json?.error || 'Gagal memuat Media Library.');
      setItems(Array.isArray(json?.items) ? json.items : []);
      setBlobConfigured(Boolean(json?.blobConfigured ?? true));
    } catch (err: any) {
      setError(err?.message || 'Gagal memuat Media Library.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMedia();
  }, [loadMedia]);

  const selectedAsset = useMemo(
    () => (selectedMediaId ? items.find((i) => i.id === selectedMediaId) || null : null),
    [items, selectedMediaId]
  );

  useEffect(() => {
    if (selectedAsset) {
      setRenameText(selectedAsset.originalFilename || '');
      setAssignCampaignId(selectedAsset.campaignId || '');
    }
  }, [selectedAsset]);

  const handleUploadFile = async (file: File, replaceAsset?: MediaLibraryAsset) => {
    if (!auth.currentUser) return;
    setUploadError(null);
    setUploadWarning(null);

    const mime = (file.type || '').toLowerCase();
    const isVideo =
      mime === 'video/mp4' ||
      mime === 'video/webm' ||
      mime === 'video/quicktime' ||
      /\.(mp4|webm|mov)$/i.test(file.name);
    const isImage =
      mime === 'image/jpeg' ||
      mime === 'image/png' ||
      mime === 'image/webp' ||
      mime === 'image/gif' ||
      /\.(jpg|jpeg|png|webp|gif)$/i.test(file.name);

    if (!isVideo && !isImage) {
      setUploadError('Format file tidak didukung. Gunakan video (MP4, WebM, MOV) atau gambar (JPG, PNG, WebP, GIF).');
      return;
    }

    const maxBytes = isVideo ? 500 * 1024 * 1024 : 20 * 1024 * 1024;
    if (file.size <= 0 || file.size > maxBytes) {
      setUploadError(isVideo ? 'Ukuran video maksimal 500 MB.' : 'Ukuran gambar maksimal 20 MB.');
      return;
    }

    let meta = { width: 0, height: 0, durationSec: 0, aspectRatio: '' };
    if (isVideo) {
      const probed = await probeVideoFile(file);
      const ratioInfo = computeAspectLabel(probed.width, probed.height);
      meta = { ...probed, aspectRatio: ratioInfo.label };
      if (!ratioInfo.isStandard && ratioInfo.warning) {
        setUploadWarning(ratioInfo.warning);
        onNotify('info', ratioInfo.warning);
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setUploading(true);
    setUploadPct(0);

    try {
      const idToken = await auth.currentUser.getIdToken();
      const safeUid = auth.currentUser.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
      const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '') || (isVideo ? 'video.mp4' : 'creative.jpg');
      const folder = isVideo ? 'videos' : 'images';
      const targetPath = `advertisers/${safeUid}/${folder}/${cleanName}`;

      const contentType = mime || (isVideo ? 'video/mp4' : 'image/jpeg');
      let uploaded: {
        url: string;
        pathname: string;
        storageProvider: 'vercel_blob' | 'r2';
      };

      // Blob tetap menjadi provider utama.
      try {
        const blob = await upload(targetPath, file, {
          access: 'public',
          handleUploadUrl: '/api/advertiser/upload-creative',
          clientPayload: JSON.stringify({
            campaignId: replaceAsset?.campaignId || '',
            originalFilename: file.name,
            sizeBytes: file.size,
          }),
          headers: { Authorization: `Bearer ${idToken}` },
          abortSignal: controller.signal,
          onUploadProgress: (ev) => {
            setUploadPct(Math.round(ev.percentage || 0));
          },
        });

        uploaded = {
          url: blob.url,
          pathname: blob.pathname,
          storageProvider: 'vercel_blob',
        };
      } catch (blobError: any) {
        if (blobError?.name === 'AbortError' || controller.signal.aborted) {
          throw blobError;
        }

        const blobStatus = Number(
          blobError?.status ||
          blobError?.statusCode ||
          blobError?.response?.status ||
          0
        );
        const blobMessage = String(
          blobError?.message || blobError?.code || ''
        );

        const shouldFallback =
          [429, 500, 502, 503, 504].includes(blobStatus) ||
          /quota|limit exceeded|storage capacity|service unavailable|temporarily unavailable|blob store.*unavailable/i.test(blobMessage);

        if (!shouldFallback) {
          throw blobError;
        }

        onNotify('info', 'Vercel Blob sedang tidak tersedia. Mencoba Cloudflare R2.');

        const signedResp = await fetch('/api/advertiser/upload-creative', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            action: 'create_r2_upload',
            originalFilename: file.name,
            contentType,
            sizeBytes: file.size,
            campaignId: replaceAsset?.campaignId || '',
          }),
          signal: controller.signal,
        });

        const signedJson = await signedResp.json().catch(() => null);

        if (!signedResp.ok || !signedJson?.uploadUrl || !signedJson?.url || !signedJson?.pathname) {
          throw new Error(
            signedJson?.error || 'Gagal menyiapkan upload Cloudflare R2.'
          );
        }

        // Upload langsung ke R2 menggunakan signed PUT URL.
        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();

          const cleanup = () => {
            controller.signal.removeEventListener('abort', onAbort);
          };

          const onAbort = () => {
            xhr.abort();
          };

          xhr.open('PUT', signedJson.uploadUrl);
          xhr.setRequestHeader('Content-Type', contentType);

          xhr.upload.onprogress = (event) => {
            if (event.lengthComputable) {
              setUploadPct(Math.round((event.loaded / event.total) * 100));
            }
          };

          xhr.onload = () => {
            cleanup();
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve();
            } else {
              reject(new Error(`Upload Cloudflare R2 gagal (HTTP ${xhr.status}).`));
            }
          };

          xhr.onerror = () => {
            cleanup();
            reject(new Error('Koneksi upload ke Cloudflare R2 terputus.'));
          };

          xhr.onabort = () => {
            cleanup();
            reject(new DOMException('Upload dibatalkan.', 'AbortError'));
          };

          if (controller.signal.aborted) {
            cleanup();
            reject(new DOMException('Upload dibatalkan.', 'AbortError'));
            return;
          }

          controller.signal.addEventListener('abort', onAbort, { once: true });
          xhr.send(file);
        });

        uploaded = {
          url: signedJson.url,
          pathname: signedJson.pathname,
          storageProvider: 'r2',
        };
      }

      // Konfirmasi metadata hanya dilakukan setelah upload berhasil.
      const confirmResp = await fetch('/api/advertiser/upload-creative', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          action: 'confirm_media',
          storageProvider: uploaded.storageProvider,
          url: uploaded.url,
          pathname: uploaded.pathname,
          originalFilename: file.name,
          contentType,
          sizeBytes: file.size,
          campaignId: replaceAsset?.campaignId || '',
          durationSec: meta.durationSec,
          width: meta.width,
          height: meta.height,
          aspectRatio: meta.aspectRatio,
          assetKind: isVideo ? 'video' : 'image',
        }),
      });

      const confirmJson = await confirmResp.json().catch(() => null);
      if (!confirmResp.ok) {
        throw new Error(confirmJson?.error || 'Gagal menyimpan metadata media ke Neon.');
      }

      onNotify(
        'success',
        `${isVideo ? 'Video' : 'Gambar'} berhasil diunggah ke ${uploaded.storageProvider === 'r2' ? 'Cloudflare R2' : 'Vercel Blob'}.`
      );
      await loadMedia();
      if (replaceAsset && confirmJson?.asset?.id) {
        onOpenMediaDetail(String(confirmJson.asset.id));
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setUploadError('Upload dibatalkan.');
      } else {
        setUploadError(err?.message || 'Upload ke Vercel Blob gagal.');
      }
    } finally {
      setUploading(false);
      abortRef.current = null;
    }
  };

  const handleSaveMeta = async () => {
    if (!selectedAsset || !auth.currentUser) return;
    setSavingMeta(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch(`/api/advertiser/media/${encodeURIComponent(selectedAsset.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          originalFilename: renameText.trim(),
          campaignId: assignCampaignId,
        }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(json?.error || 'Gagal menyimpan perubahan media.');
      onNotify('success', 'Metadata media berhasil diperbarui.');
      await loadMedia();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memperbarui media.');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleDeleteAsset = async (asset: MediaLibraryAsset) => {
    if (!auth.currentUser) return;
    setDeletingId(asset.id);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch(`/api/advertiser/media/${encodeURIComponent(asset.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(json?.error || 'Gagal menghapus media.');
      onNotify('success', 'Media berhasil dihapus dari Vercel Blob & Neon.');
      await loadMedia();
      if (selectedMediaId === asset.id) onBackToList();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus media.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleRetryDelete = async (assetId: string) => {
    if (!auth.currentUser) return;
    setDeletingId(assetId);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch(`/api/advertiser/media/${encodeURIComponent(assetId)}/retry-delete`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(json?.error || 'Retry penghapusan gagal.');
      onNotify('success', 'Penghapusan Blob berhasil diselesaikan.');
      await loadMedia();
    } catch (err: any) {
      onNotify('error', err?.message || 'Retry gagal.');
    } finally {
      setDeletingId(null);
    }
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items
      .filter((it) => {
        if (kindFilter === 'video' && it.assetKind !== 'video') return false;
        if (kindFilter === 'image' && it.assetKind === 'video') return false;
        if (kindFilter === '9:16' && it.aspectRatio !== '9:16') return false;
        if (kindFilter === '16:9' && it.aspectRatio !== '16:9') return false;
        if (q && !String(it.originalFilename || it.id).toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'name') return a.originalFilename.localeCompare(b.originalFilename);
        if (sortBy === 'size') return b.sizeBytes - a.sizeBytes;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [items, kindFilter, search, sortBy]);

  // Detail View: /advertiser/media/:id
  if (selectedMediaId) {
    if (loading) {
      return <div className="h-64 bg-slate-100 dark:bg-slate-800 rounded-xl animate-pulse" />;
    }
    if (!selectedAsset) {
      return (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3">
          <p className="text-sm font-bold text-slate-900 dark:text-white">Media tidak ditemukan</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Asset media mungkin telah dihapus atau bukan milik akun Advertiser Anda.
          </p>
          <button
            type="button"
            onClick={onBackToList}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Media Library</span>
          </button>
        </div>
      );
    }

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToList}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-blue-600 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Media Library</span>
          </button>
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold rounded-lg cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
              <Upload className="w-3.5 h-3.5" />
              <span>Ganti Media</span>
              <input
                type="file"
                className="hidden"
                accept="video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUploadFile(f, selectedAsset);
                }}
              />
            </label>
            <button
              type="button"
              disabled={deletingId === selectedAsset.id}
              onClick={() => void handleDeleteAsset(selectedAsset)}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-red-300 dark:border-red-900 text-red-700 dark:text-red-400 text-xs font-semibold rounded-lg cursor-pointer hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-60"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{deletingId === selectedAsset.id ? 'Menghapus...' : 'Hapus'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h1 className="text-base font-bold text-slate-900 dark:text-white">
              {selectedAsset.originalFilename || selectedAsset.id}
            </h1>
            {selectedAsset.assetKind === 'video' ? (
              <VideoAdPreviewPlayer
                src={selectedAsset.blobUrl}
                poster={selectedAsset.thumbnailUrl}
                aspectRatio={selectedAsset.aspectRatio}
              />
            ) : (
              <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 flex items-center justify-center max-h-[420px]">
                <img
                  src={selectedAsset.blobUrl}
                  alt={selectedAsset.originalFilename}
                  referrerPolicy="no-referrer"
                  className="max-h-[420px] w-auto object-contain"
                />
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Metadata &amp; Pengaturan</h2>
            <div className="space-y-2 pb-3 border-b border-slate-200 dark:border-slate-800 font-mono">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Tipe</span>
                <span className="text-slate-900 dark:text-white">{selectedAsset.contentType}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Ukuran</span>
                <span className="tabular-nums text-slate-900 dark:text-white">{formatBytes(selectedAsset.sizeBytes)}</span>
              </div>
              {selectedAsset.assetKind === 'video' && (
                <>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Durasi</span>
                    <span className="tabular-nums text-slate-900 dark:text-white">{formatDuration(selectedAsset.durationSec)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Resolusi</span>
                    <span className="tabular-nums text-slate-900 dark:text-white">
                      {selectedAsset.width && selectedAsset.height ? `${selectedAsset.width}×${selectedAsset.height}` : '-'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Rasio</span>
                    <span className="tabular-nums text-slate-900 dark:text-white">{selectedAsset.aspectRatio || '-'}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Storage</span>
                <span className="text-emerald-700 dark:text-emerald-400">Vercel Blob ({selectedAsset.uploadStatus})</span>
              </div>
            </div>

            {selectedAsset.blobDeleteStatus === 'delete_failed' && (
              <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-lg p-3 space-y-2 text-red-700 dark:text-red-300">
                <p className="font-semibold">Penghapusan Blob sebelumnya gagal</p>
                <p className="text-[11px]">{selectedAsset.blobDeleteError}</p>
                <button
                  type="button"
                  onClick={() => void handleRetryDelete(selectedAsset.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-red-700 text-white rounded-md font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Retry Hapus Blob</span>
                </button>
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Nama Media</label>
                <input
                  type="text"
                  value={renameText}
                  onChange={(e) => setRenameText(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Hubungkan ke Campaign</label>
                <select
                  value={assignCampaignId}
                  onChange={(e) => setAssignCampaignId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
                >
                  <option value="">Tidak terikat campaign tertentu</option>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.status})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                disabled={savingMeta}
                onClick={() => void handleSaveMeta()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-60"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{savingMeta ? 'Menyimpan...' : 'Simpan Metadata'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // List View: /advertiser/media
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Media Library &amp; Video Ads
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Kelola file video Portrait 9:16, Landscape 16:9, dan gambar kreatif Anda di Vercel Blob Store dengan metadata tersimpan di Neon PostgreSQL.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            accept="video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp,image/gif"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUploadFile(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            <span>{uploading ? `Mengunggah ${uploadPct}%...` : 'Upload Video / Gambar'}</span>
          </button>
        </div>
      </div>

      {!blobConfigured && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl p-4 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Konfigurasi Vercel Blob belum aktif di server</p>
            <p className="mt-0.5">
              Tambahkan environment variable <span className="font-mono font-semibold">BLOB_READ_WRITE_TOKEN</span> pada Vercel / server agar upload dan penghapusan video ke Vercel Blob Store dapat berjalan penuh.
            </p>
          </div>
        </div>
      )}

      {uploading && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              Mengunggah langsung ke Vercel Blob Store... ({uploadPct}%)
            </span>
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="text-red-600 hover:underline font-semibold cursor-pointer"
            >
              Batalkan
            </button>
          </div>
          <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div className="h-full bg-blue-600 transition-[width] duration-150" style={{ width: `${uploadPct}%` }} />
          </div>
        </div>
      )}

      {uploadWarning && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl px-4 py-3 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{uploadWarning}</span>
        </div>
      )}

      {uploadError && (
        <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-xl px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {uploadError}
        </div>
      )}

      {/* Search / Filter / Sort Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama file media..."
            className="w-full pl-9 pr-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['all', 'video', 'image', '9:16', '16:9'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKindFilter(k)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  kindFilter === k
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {k === 'all' ? 'Semua' : k === 'video' ? 'Video' : k === 'image' ? 'Gambar' : k}
              </button>
            ))}
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs"
          >
            <option value="newest">Terbaru</option>
            <option value="name">Nama (A-Z)</option>
            <option value="size">Ukuran Terbesar</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-xl px-4 py-3 text-xs text-red-700 dark:text-red-300 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => void loadMedia()} className="underline font-semibold cursor-pointer">
            Muat Ulang
          </button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-56 bg-slate-100 dark:bg-slate-800 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center space-y-2">
          <Film className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
            Belum ada file media
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Unggah video Portrait 9:16, Landscape 16:9, atau gambar kreatif pertama Anda ke Vercel Blob Store.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.map((item) => (
            <div
              key={item.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between"
            >
              <button
                type="button"
                onClick={() => onOpenMediaDetail(item.id)}
                className="relative aspect-video bg-slate-950 flex items-center justify-center overflow-hidden cursor-pointer group"
              >
                {item.assetKind === 'video' ? (
                  <>
                    <video
                      src={item.blobUrl}
                      poster={item.thumbnailUrl || undefined}
                      preload="none"
                      muted
                      className="w-full h-full object-contain"
                    />
                    <span className="absolute inset-0 bg-black/25 group-hover:bg-black/40 transition-colors flex items-center justify-center">
                      <Play className="w-8 h-8 text-white drop-shadow" />
                    </span>
                  </>
                ) : (
                  <img
                    src={item.blobUrl}
                    alt={item.originalFilename}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                )}
              </button>
              <div className="p-4 space-y-2 text-xs">
                <button
                  type="button"
                  onClick={() => onOpenMediaDetail(item.id)}
                  className="font-semibold text-slate-900 dark:text-white hover:text-blue-600 truncate block w-full text-left cursor-pointer"
                >
                  {item.originalFilename || item.id}
                </button>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    {item.assetKind === 'video' ? <Film className="w-3 h-3" /> : <ImageIcon className="w-3 h-3" />}
                    {item.assetKind}
                  </span>
                  <span>·</span>
                  <span>{formatBytes(item.sizeBytes)}</span>
                  {item.aspectRatio && (
                    <>
                      <span>·</span>
                      <span>{item.aspectRatio}</span>
                    </>
                  )}
                  {item.durationSec > 0 && (
                    <>
                      <span>·</span>
                      <span>{formatDuration(item.durationSec)}</span>
                    </>
                  )}
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                    <CheckCircle2 className="w-3 h-3" />
                    Vercel Blob
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenMediaDetail(item.id)}
                      className="text-blue-600 dark:text-blue-400 font-semibold hover:underline cursor-pointer"
                    >
                      Kelola
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === item.id}
                      onClick={() => void handleDeleteAsset(item)}
                      className="text-red-600 dark:text-red-400 font-semibold hover:underline cursor-pointer disabled:opacity-50"
                    >
                      Hapus
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
