/**
 * Client-side image compression and KYC URL resolution helpers.
 * Keeps persistent profile avatars and KYC snapshots compact so they survive
 * container restarts, page refreshes, and Firestore document limits.
 */

export async function compressDataUrl(
  inputDataUrl: string,
  maxDimension = 720,
  maxChars = 220000
): Promise<string> {
  if (!inputDataUrl || !inputDataUrl.startsWith('data:image/')) {
    return inputDataUrl;
  }
  if (inputDataUrl.length <= maxChars) {
    return inputDataUrl;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        let dim = maxDimension;
        const attemptEncode = (targetDim: number, quality: number): string => {
          const scale = Math.min(1, targetDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round((img.width || targetDim) * scale));
          const h = Math.max(1, Math.round((img.height || targetDim) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return '';
          ctx.drawImage(img, 0, 0, w, h);
          return canvas.toDataURL('image/jpeg', quality);
        };

        let result = attemptEncode(dim, 0.82);
        const qualities = [0.72, 0.62, 0.5, 0.4];
        for (const q of qualities) {
          if (result && result.length <= maxChars) break;
          dim = Math.max(240, Math.round(dim * 0.85));
          result = attemptEncode(dim, q);
        }
        resolve(result || inputDataUrl.slice(0, maxChars));
      } catch {
        resolve(inputDataUrl.length <= maxChars ? inputDataUrl : '');
      }
    };
    img.onerror = () => resolve(inputDataUrl.length <= maxChars ? inputDataUrl : '');
    img.src = inputDataUrl;
  });
}

export async function compressImageFileToDataUrl(
  file: File,
  maxDimension = 384,
  maxChars = 180000
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = async () => {
      const raw = String(reader.result || '');
      if (!raw) {
        reject(new Error('File gambar kosong.'));
        return;
      }
      const compressed = await compressDataUrl(raw, maxDimension, maxChars);
      resolve(compressed);
    };
    reader.readAsDataURL(file);
  });
}

export function resolveKycImageSrc(
  primaryUrl?: string,
  fallbackData?: string,
  opts?: { token?: string; adminToken?: string }
): string {
  const raw = String(primaryUrl || '').trim();
  const backup = String(fallbackData || '').trim();

  if (raw.startsWith('data:image/')) {
    return raw;
  }

  if (raw.startsWith('/api/kyc/image/')) {
    if (opts?.adminToken) {
      return `${raw}?adminToken=${encodeURIComponent(opts.adminToken)}`;
    }
    if (opts?.token) {
      return `${raw}?token=${encodeURIComponent(opts.token)}`;
    }
    // Avoid firing unauthenticated /api/kyc/image/ requests that return 403 while token resolves
    return backup || '';
  }

  return raw || backup || '';
}
