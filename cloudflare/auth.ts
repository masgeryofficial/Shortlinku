export interface CloudflareAuthEnv {
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_WEB_API_KEY?: string;
  USER_SESSION_SECRET?: string;
  ADMIN_SESSION_SECRET?: string;
  REALTIME_INTERNAL_SECRET?: string;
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

const FIREBASE_PROJECT_ID_RE = /^[a-z0-9-]{4,63}$/;

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function decodePayload<T>(value: string): T {
  const bytes = base64UrlToBytes(value);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

async function hmac(secret: string, value: string): Promise<Uint8Array> {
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

export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length === 0 || a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) {
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return difference === 0;
}

async function verifySignedPayload<T>(
  token: string,
  secret: string,
): Promise<T | null> {
  if (!secret) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

  try {
    const expected = await hmac(secret, parts[0]);
    const supplied = base64UrlToBytes(parts[1]);
    if (!constantTimeEqualBytes(expected, supplied)) return null;
    return decodePayload<T>(parts[0]);
  } catch {
    return null;
  }
}

function getIsolatedSecret(
  primaryRaw: string | undefined,
  forbiddenRaws: Array<string | undefined>,
): string | null {
  const primary = String(primaryRaw || "").trim();
  if (!primary) return null;

  for (const otherRaw of forbiddenRaws) {
    const other = String(otherRaw || "").trim();
    if (other && constantTimeEqual(primary, other)) {
      return null;
    }
  }

  return primary;
}

function userTokenSecret(env: CloudflareAuthEnv): string | null {
  // Strictly isolated: never falls back to ADMIN_SESSION_SECRET or FIREBASE_WEB_API_KEY.
  return getIsolatedSecret(env.USER_SESSION_SECRET, [
    env.ADMIN_SESSION_SECRET,
    env.REALTIME_INTERNAL_SECRET,
    env.FIREBASE_WEB_API_KEY,
  ]);
}

function adminTokenSecret(env: CloudflareAuthEnv): string | null {
  // Strictly isolated: never falls back to USER_SESSION_SECRET or FIREBASE_WEB_API_KEY.
  return getIsolatedSecret(env.ADMIN_SESSION_SECRET, [
    env.USER_SESSION_SECRET,
    env.REALTIME_INTERNAL_SECRET,
    env.FIREBASE_WEB_API_KEY,
  ]);
}

export async function verifyLocalUserToken(
  token: string,
  env: CloudflareAuthEnv,
): Promise<VerifiedUser | null> {
  if (!token || !token.startsWith("slu_tok.")) return null;

  const secret = userTokenSecret(env);
  if (!secret) return null;

  const signed = token.slice("slu_tok.".length);
  const payload = await verifySignedPayload<{
    uid?: string;
    email?: string;
    emailVerified?: boolean;
    authTime?: number;
    exp?: number;
  }>(signed, secret);

  if (!payload?.uid || typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    return null;
  }
  if (payload.exp <= Date.now()) return null;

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
  const apiKey = String(env.FIREBASE_WEB_API_KEY || "").trim();
  const projectId = String(env.FIREBASE_PROJECT_ID || "").trim().toLowerCase();
  if (!apiKey || !projectId || !FIREBASE_PROJECT_ID_RE.test(projectId)) {
    return null;
  }
  if (!token || token.startsWith("slu_tok.")) {
    return null;
  }

  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const jwtPayload = decodePayload<{
      exp?: number;
      aud?: string;
      iss?: string;
      sub?: string;
    }>(parts[1]);

    if (
      typeof jwtPayload.exp !== "number" ||
      !Number.isFinite(jwtPayload.exp) ||
      jwtPayload.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }

    if (
      typeof jwtPayload.sub !== "string" ||
      !jwtPayload.sub.trim()
    ) {
      return null;
    }

    // Bind token verification to this environment's exact Firebase project.
    const expectedIssuer = `https://securetoken.google.com/${projectId}`;
    if (jwtPayload.aud !== projectId || jwtPayload.iss !== expectedIssuer) {
      return null;
    }

    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ idToken: token }),
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
      },
    );

    if (!response.ok) return null;

    const result = (await response.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        disabled?: boolean;
        lastLoginAt?: string;
        providerUserInfo?: Array<{ providerId?: string }>;
      }>;
    };

    const user = result.users?.[0];
    if (!user?.localId || user.disabled === true) return null;
    // Per Firebase ID Token / Identity Toolkit accounts:lookup contract, sub must match localId.
    if (user.localId !== jwtPayload.sub) return null;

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
  if (!token) return null;
  const secret = adminTokenSecret(env);
  if (!secret) return null;

  const payload = await verifySignedPayload<AdminPayload>(token, secret);

  if (!payload) return null;
  if (payload.role !== "admin") return null;
  if (
    typeof payload.exp !== "number" ||
    !Number.isFinite(payload.exp) ||
    payload.exp <= Date.now()
  ) {
    return null;
  }

  const username = payload.username || payload.u;
  if (!username || !String(username).trim()) return null;

  return payload;
}

export async function verifyUserToken(
  token: string,
  env: CloudflareAuthEnv,
): Promise<VerifiedUser | null> {
  if (!token) return null;
  if (token.startsWith("slu_tok.")) {
    return verifyLocalUserToken(token, env);
  }
  return verifyFirebaseIdToken(token, env);
}
