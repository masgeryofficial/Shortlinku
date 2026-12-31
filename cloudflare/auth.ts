export interface CloudflareAuthEnv {
  FIREBASE_WEB_API_KEY: string;
  USER_SESSION_SECRET?: string;
  ADMIN_SESSION_SECRET?: string;
}

export interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  authTime: number;
  signInProvider: string;
}

export interface AdminPayload {
  u?: string;
  username?: string;
  role?: string;
  exp?: number;
}

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function decodePayload<T>(value: string): T {
  const bytes = base64UrlToBytes(value);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hmac(
  secret: string,
  value: string,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  return new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)),
  );
}

function safeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

async function verifySignedPayload<T>(
  token: string,
  secret: string,
): Promise<T | null> {
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

  try {
    const expected = await hmac(secret, parts[0]);
    const supplied = base64UrlToBytes(parts[1]);
    if (!safeEqual(expected, supplied)) return null;
    return decodePayload<T>(parts[0]);
  } catch {
    return null;
  }
}

async function userTokenSecret(env: CloudflareAuthEnv): Promise<string> {
  const explicit = env.USER_SESSION_SECRET || env.ADMIN_SESSION_SECRET;
  if (explicit) return explicit;

  return sha256Hex(
    `${env.FIREBASE_WEB_API_KEY}:shortlinku-user-session`,
  );
}

async function adminTokenSecret(env: CloudflareAuthEnv): Promise<string> {
  if (env.ADMIN_SESSION_SECRET) return env.ADMIN_SESSION_SECRET;

  return sha256Hex(
    `${env.FIREBASE_WEB_API_KEY}:shortlinku-admin-panel`,
  );
}

export async function verifyLocalUserToken(
  token: string,
  env: CloudflareAuthEnv,
): Promise<VerifiedUser | null> {
  if (!token.startsWith("slu_tok.")) return null;

  const signed = token.slice("slu_tok.".length);
  const payload = await verifySignedPayload<{
    uid?: string;
    email?: string;
    emailVerified?: boolean;
    authTime?: number;
    exp?: number;
  }>(signed, await userTokenSecret(env));

  if (!payload?.uid || !payload.exp) return null;
  if (Number(payload.exp) < Date.now()) return null;

  return {
    uid: String(payload.uid),
    email: String(payload.email || ""),
    emailVerified: Boolean(payload.emailVerified),
    authTime: Number(payload.authTime || 0),
    signInProvider: "password",
  };
}

export async function verifyFirebaseIdToken(
  token: string,
  env: CloudflareAuthEnv,
): Promise<VerifiedUser | null> {
  if (!env.FIREBASE_WEB_API_KEY || !token || token.startsWith("slu_tok.")) {
    return null;
  }

  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const jwtPayload = decodePayload<{ exp?: number }>(parts[1]);
    if (
      !jwtPayload.exp ||
      Number(jwtPayload.exp) < Math.floor(Date.now() / 1000)
    ) return null;

    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(env.FIREBASE_WEB_API_KEY)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ idToken: token }),
        signal: AbortSignal.timeout(8000),
      },
    );

    if (!response.ok) return null;

    const result = await response.json() as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        lastLoginAt?: string;
        providerUserInfo?: Array<{ providerId?: string }>;
      }>;
    };

    const user = result.users?.[0];
    if (!user?.localId) return null;

    return {
      uid: user.localId,
      email: String(user.email || ""),
      emailVerified: Boolean(user.emailVerified),
      authTime: user.lastLoginAt ? Math.floor(Number(user.lastLoginAt) / 1000) : 0,
      signInProvider: user.providerUserInfo?.[0]?.providerId || "unknown",
    };
  } catch {
    return null;
  }
}

export async function verifyAdminToken(
  token: string,
  env: CloudflareAuthEnv,
): Promise<AdminPayload | null> {
  const payload = await verifySignedPayload<AdminPayload>(
    token,
    await adminTokenSecret(env),
  );

  if (!payload) return null;
  if (payload.role !== "admin") return null;
  if (!payload.exp || Number(payload.exp) < Date.now()) return null;

  const username = payload.username || payload.u;
  if (!username || !String(username).trim()) return null;

  return payload;
}

export async function verifyUserToken(
  token: string,
  env: CloudflareAuthEnv,
): Promise<VerifiedUser | null> {
  if (token.startsWith("slu_tok.")) {
    return verifyLocalUserToken(token, env);
  }
  return verifyFirebaseIdToken(token, env);
}
