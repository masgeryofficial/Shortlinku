import React, { useEffect, useState } from 'react';
import { auth } from '../lib/firebase';

interface ProtectedKycImageProps {
  src?: string;
  fallbackData?: string;
  alt: string;
  className?: string;
  adminToken?: string;
  missingLabel?: string;
  onClickImage?: (resolvedUrl: string) => void;
}

export function ProtectedKycImage({
  src,
  fallbackData,
  alt,
  className = '',
  adminToken,
  missingLabel = 'Foto tidak tersedia',
  onClickImage,
}: ProtectedKycImageProps) {
  const [resolvedUrl, setResolvedUrl] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [failed, setFailed] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    const controller = new AbortController();

    const load = async () => {
      const rawSrc = String(src || '').trim();
      const backup = String(fallbackData || '').trim();

      if (rawSrc.startsWith('data:image/')) {
        setResolvedUrl(rawSrc);
        setFailed(false);
        setLoading(false);
        return;
      }

      if (rawSrc.startsWith('/api/kyc/image/')) {
        setLoading(true);
        setFailed(false);
        try {
          if (typeof auth.authStateReady === 'function') {
            await auth.authStateReady().catch(() => {});
          }
          const idToken = await auth.currentUser?.getIdToken().catch(() => '');
          const headers: Record<string, string> = {};
          if (idToken) headers['Authorization'] = `Bearer ${idToken}`;
          if (adminToken) headers['x-admin-token'] = adminToken;

          if (!headers['Authorization'] && !headers['x-admin-token']) {
            if (backup.startsWith('data:image/')) {
              if (active) {
                setResolvedUrl(backup);
                setFailed(false);
                setLoading(false);
              }
              return;
            }
            if (active) {
              setResolvedUrl('');
              setFailed(true);
              setLoading(false);
            }
            return;
          }

          const resp = await fetch(rawSrc, {
            method: 'GET',
            headers,
            cache: 'no-store',
            signal: controller.signal,
          });
          if (!resp.ok) {
            throw new Error(`HTTP ${resp.status}`);
          }
          const blob = await resp.blob();
          if (!active) return;
          objectUrl = URL.createObjectURL(blob);
          setResolvedUrl(objectUrl);
          setFailed(false);
          setLoading(false);
          return;
        } catch (err: any) {
          if (err?.name === 'AbortError' || !active) return;
          if (backup.startsWith('data:image/')) {
            setResolvedUrl(backup);
            setFailed(false);
            setLoading(false);
            return;
          }
          setResolvedUrl('');
          setFailed(true);
          setLoading(false);
          return;
        }
      }

      const direct = rawSrc || backup;
      if (direct) {
        setResolvedUrl(direct);
        setFailed(false);
      } else {
        setResolvedUrl('');
        setFailed(true);
      }
      setLoading(false);
    };

    void load();

    return () => {
      active = false;
      controller.abort();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [src, fallbackData, adminToken]);

  if (loading) {
    return (
      <div
        className={`${className} animate-pulse bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-[10px] text-slate-400`}
        aria-label={`Memuat ${alt}`}
      >
        Memuat...
      </div>
    );
  }

  if (failed || !resolvedUrl) {
    return (
      <div
        className={`${className} bg-slate-100 dark:bg-slate-800/80 flex items-center justify-center text-center px-2 text-[10px] text-slate-500 dark:text-slate-400`}
        title={missingLabel}
      >
        <span>{missingLabel}</span>
      </div>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={alt}
      onClick={onClickImage ? () => onClickImage(resolvedUrl) : undefined}
      onError={() => {
        const backup = String(fallbackData || '').trim();
        if (backup.startsWith('data:image/') && resolvedUrl !== backup) {
          setResolvedUrl(backup);
        } else {
          setFailed(true);
        }
      }}
      className={`${className} ${onClickImage ? 'cursor-zoom-in' : ''}`}
    />
  );
}
