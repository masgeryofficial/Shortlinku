// Cloudflare R2 Storage & HMAC-SHA256 Signed URL Helper (Public Media Assets & Private KYC Docs)
import { constantTimeEqual } from "../auth";

export interface R2StorageEnv {
  ASSETS_BUCKET?: R2Bucket;
  KYC_PRIVATE_BUCKET?: R2Bucket;
  R2_SIGNING_SECRET?: string;
}

const ALLOWED_ASSET_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
  "application/pdf",
]);

export function sanitizeR2Key(rawKey: string): string {
  const cleaned = rawKey.replace(/^\/+/, "").trim();
  if (!cleaned || cleaned.includes("..") || cleaned.includes("\\") || /[\x00-\x1f]/.test(cleaned)) {
    throw new Error("ERR_INVALID_R2_KEY");
  }
  if (!/^[a-zA-Z0-9._/-]{1,256}$/.test(cleaned)) {
    throw new Error("ERR_R2_KEY_UNSAFE_CHARS");
  }
  return cleaned;
}

async function signR2Payload(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)),
  );
  return Array.from(sig)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function createSignedR2Url(
  baseOrigin: string,
  bucketKind: "assets" | "kyc",
  key: string,
  secret: string,
  ttlSeconds = 300,
): Promise<string> {
  if (!secret || secret.length < 16) {
    throw new Error("ERR_MISSING_R2_SIGNING_SECRET");
  }
  const safeKey = sanitizeR2Key(key);
  const exp = Math.floor(Date.now() / 1000) + Math.min(Math.max(30, ttlSeconds), 3600);
  const sig = await signR2Payload(secret, `${bucketKind}|${safeKey}|${exp}`);
  const u = new URL(`/api/r2/${bucketKind}/${safeKey}`, baseOrigin);
  u.searchParams.set("exp", String(exp));
  u.searchParams.set("sig", sig);
  return u.toString();
}

export async function verifySignedR2Request(
  bucketKind: "assets" | "kyc",
  key: string,
  expParam: string | null,
  sigParam: string | null,
  secret: string,
): Promise<boolean> {
  if (!secret || !expParam || !sigParam) return false;
  const exp = Number(expParam);
  if (!Number.isSafeInteger(exp) || exp <= Math.floor(Date.now() / 1000)) {
    return false;
  }
  let safeKey: string;
  try {
    safeKey = sanitizeR2Key(key);
  } catch {
    return false;
  }
  const expected = await signR2Payload(secret, `${bucketKind}|${safeKey}|${exp}`);
  return constantTimeEqual(sigParam.toLowerCase(), expected.toLowerCase());
}

export async function putAssetObject(
  bucket: R2Bucket,
  key: string,
  body: ArrayBuffer | Uint8Array | string,
  contentType: string,
  metadata?: Record<string, string>,
): Promise<{ key: string; etag: string; size: number }> {
  const safeKey = sanitizeR2Key(key);
  const ct = contentType.split(";")[0].trim().toLowerCase();
  if (!ALLOWED_ASSET_MIME.has(ct)) {
    throw new Error(`ERR_DISALLOWED_R2_MIME:${ct}`);
  }
  const obj = await bucket.put(safeKey, body, {
    httpMetadata: {
      contentType: ct,
      cacheControl: "public, max-age=86400",
    },
    customMetadata: metadata,
  });
  return {
    key: obj.key,
    etag: obj.etag,
    size: obj.size,
  };
}
