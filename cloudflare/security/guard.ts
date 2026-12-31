// Workers-native Auth, RBAC, API Keys, Password Hashing, HMAC Tokens, TOTP & Rate Limiting
// Zero Node.js native module dependencies; runs strictly on Web Crypto + D1 + bcryptjs.

import bcrypt from "bcryptjs";
import {
  constantTimeEqual,
  verifyAdminToken,
  verifyUserToken,
  type AdminPayload,
  type VerifiedUser,
} from "../auth";
import { isAccountAllowed, isAdminRole } from "../database";
import type { D1DatabaseLike } from "../money";
import type { RouteContext, WorkerEnv } from "../router";

export interface AuthenticatedActor {
  uid: string;
  email: string;
  emailVerified: boolean;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  role: string;
  adminSubRole: string;
  user: Record<string, unknown>;
  verified: VerifiedUser;
}

export interface AdminActor {
  uid: string;
  username: string;
  email: string;
  actorRole: "super_admin" | "admin";
  adminSubRole: string;
  isSuperAdmin: boolean;
  viaAdminToken: boolean;
  user?: Record<string, unknown>;
}

const textEncoder = new TextEncoder();

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function randomHex(byteLen = 16): string {
  const buf = crypto.getRandomValues(new Uint8Array(byteLen));
  return Array.from(buf)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function idGen(prefix: string, bytes = 6): string {
  return `${prefix}_${Date.now().toString(36)}_${randomHex(bytes)}`;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(raw: string): Uint8Array {
  const norm = raw.replace(/-/g, "+").replace(/_/g, "/");
  const pad = norm + "=".repeat((4 - (norm.length % 4)) % 4);
  const bin = atob(pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export async function signHmacToken(
  payload: Record<string, unknown>,
  secret: string,
): Promise<string> {
  const body = bytesToBase64Url(textEncoder.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, textEncoder.encode(body)));
  return `${body}.${bytesToBase64Url(sig)}`;
}

export async function verifyHmacToken<T = Record<string, unknown>>(
  token: string,
  secret: string,
): Promise<T | null> {
  if (!token || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      textEncoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const sigBytes = base64UrlToBytes(parts[1]);
    const ok = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes.buffer as ArrayBuffer,
      textEncoder.encode(parts[0]),
    );
    if (!ok) return null;
    const jsonStr = new TextDecoder().decode(base64UrlToBytes(parts[0]));
    return JSON.parse(jsonStr) as T;
  } catch {
    return null;
  }
}

export async function signLocalUserSessionToken(
  uid: string,
  email: string,
  emailVerified: boolean,
  env: WorkerEnv,
  ttlMs = 7 * 86_400_000,
): Promise<string | null> {
  const secret = String(env.USER_SESSION_SECRET || "").trim();
  if (!secret) return null;
  const tokenBody = await signHmacToken(
    {
      uid,
      email,
      emailVerified,
      authTime: Math.floor(Date.now() / 1000),
      exp: Date.now() + ttlMs,
    },
    secret,
  );
  return `slu_tok.${tokenBody}`;
}

export async function signAdminSessionToken(
  username: string,
  env: WorkerEnv,
  ttlMs = 12 * 3_600_000,
): Promise<string | null> {
  const secret = String(env.ADMIN_SESSION_SECRET || "").trim();
  if (!secret) return null;
  return await signHmacToken(
    {
      u: username,
      username,
      role: "admin",
      exp: Date.now() + ttlMs,
    } satisfies AdminPayload,
    secret,
  );
}

export function hashPassword(plain: string): string {
  return bcrypt.hashSync(plain, 10);
}

export function verifyPassword(plain: string, storedHash: string): boolean {
  if (!plain || !storedHash) return false;
  if (storedHash.startsWith("$2a$") || storedHash.startsWith("$2b$") || storedHash.startsWith("$2y$")) {
    try {
      return bcrypt.compareSync(plain, storedHash);
    } catch {
      return false;
    }
  }
  return constantTimeEqual(plain, storedHash);
}

// Base32 TOTP helpers for 2FA (Web Crypto SHA-1)
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateTotpSecret(length = 20): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += BASE32_ALPHABET[bytes[i] % 32];
  }
  return out;
}

function decodeBase32(secret: string): Uint8Array {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export async function verifyTotpCode(secret: string, code: string, windowSteps = 1): Promise<boolean> {
  const cleanCode = String(code || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleanCode) || !secret) return false;
  try {
    const keyBytes = decodeBase32(secret);
    const key = await crypto.subtle.importKey(
      "raw",
      keyBytes.buffer as ArrayBuffer,
      { name: "HMAC", hash: "SHA-1" },
      false,
      ["sign"],
    );
    const nowStep = Math.floor(Date.now() / 1000 / 30);
    for (let offset = -windowSteps; offset <= windowSteps; offset++) {
      const counter = BigInt(nowStep + offset);
      const buf = new ArrayBuffer(8);
      new DataView(buf).setBigUint64(0, counter, false);
      const hmac = new Uint8Array(await crypto.subtle.sign("HMAC", key, buf));
      const pos = hmac[hmac.length - 1] & 0x0f;
      const bin =
        ((hmac[pos] & 0x7f) << 24) |
        ((hmac[pos + 1] & 0xff) << 16) |
        ((hmac[pos + 2] & 0xff) << 8) |
        (hmac[pos + 3] & 0xff);
      const otp = String(bin % 1_000_000).padStart(6, "0");
      if (constantTimeEqual(otp, cleanCode)) return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function extractBearerToken(request: Request): string {
  const auth = request.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return "";
}

export async function resolveOptionalUser(
  ctx: RouteContext,
): Promise<AuthenticatedActor | null> {
  const token = extractBearerToken(ctx.request);
  if (!token || !ctx.env.DB_CORE) return null;

  const verified = await verifyUserToken(token, ctx.env);
  if (!verified) return null;

  const row = await ctx.env.DB_CORE
    .prepare(`SELECT * FROM users WHERE uid = ? LIMIT 1`)
    .bind(verified.uid)
    .first<Record<string, unknown>>();
  if (!row) return null;

  const superEmail = String(ctx.env.SUPER_ADMIN_EMAIL || "").trim().toLowerCase();
  const isSuperAdmin =
    Boolean(superEmail) &&
    verified.emailVerified &&
    verified.email.toLowerCase() === superEmail;

  const isAllowed = isAccountAllowed({
    uid: String(row.uid),
    username: String(row.username || ""),
    email: String(row.email || ""),
    role: String(row.role || "publisher"),
    status: String(row.status || "active"),
    account_status: String(row.account_status || "active"),
    deletion_status: String(row.deletion_status || "none"),
  });

  if (!isAllowed && !isSuperAdmin) {
    return null;
  }

  return {
    uid: String(row.uid),
    email: String(row.email || verified.email),
    emailVerified: Boolean(verified.emailVerified || row.email_verified),
    isSuperAdmin,
    isAdmin: isSuperAdmin || isAdminRole(row.role),
    role: isSuperAdmin ? "super_admin" : String(row.role || "publisher"),
    adminSubRole: String(row.admin_sub_role || ""),
    user: row,
    verified,
  };
}

export async function requireUser(
  ctx: RouteContext,
): Promise<{ ok: true; actor: AuthenticatedActor } | { ok: false; response: Response }> {
  const token = extractBearerToken(ctx.request);
  if (!token) {
    return { ok: false, response: ctx.json({ error: "Autentikasi diperlukan." }, 401) };
  }
  const actor = await resolveOptionalUser(ctx);
  if (!actor) {
    return { ok: false, response: ctx.json({ error: "Sesi pengguna tidak valid atau akun dinonaktifkan." }, 401) };
  }
  return { ok: true, actor };
}

export async function resolveAdminActor(ctx: RouteContext): Promise<AdminActor | null> {
  const adminHdr =
    ctx.request.headers.get("x-admin-token") ||
    ctx.request.headers.get("x-sl-admin-token") ||
    "";
  if (adminHdr) {
    const adminPayload = await verifyAdminToken(adminHdr, ctx.env);
    if (adminPayload) {
      const username = String(adminPayload.username || adminPayload.u || "Admin");
      return {
        uid: "admin_panel",
        username,
        email: String(ctx.env.SUPER_ADMIN_EMAIL || ""),
        actorRole: "admin",
        adminSubRole: "full_admin",
        isSuperAdmin: false,
        viaAdminToken: true,
      };
    }
  }

  const userActor = await resolveOptionalUser(ctx);
  if (!userActor) return null;
  if (!userActor.isSuperAdmin && !isAdminRole(userActor.user.role)) {
    return null;
  }

  return {
    uid: userActor.uid,
    username: String(userActor.user.username || userActor.email || "Admin"),
    email: userActor.email,
    actorRole: userActor.isSuperAdmin ? "super_admin" : "admin",
    adminSubRole: userActor.isSuperAdmin ? "super_admin" : userActor.adminSubRole || "admin",
    isSuperAdmin: userActor.isSuperAdmin,
    viaAdminToken: false,
    user: userActor.user,
  };
}

export async function requireAdmin(
  ctx: RouteContext,
  opts: { superAdminOnly?: boolean } = {},
): Promise<{ ok: true; admin: AdminActor } | { ok: false; response: Response }> {
  const admin = await resolveAdminActor(ctx);
  if (!admin) {
    return {
      ok: false,
      response: ctx.json({ error: "Akses ditolak. Otorisasi Admin diperlukan." }, 403),
    };
  }
  if (opts.superAdminOnly && !admin.isSuperAdmin) {
    return {
      ok: false,
      response: ctx.json({ error: "Hanya Super Admin yang diizinkan melakukan tindakan ini." }, 403),
    };
  }
  return { ok: true, admin };
}

export async function requireApiKey(
  ctx: RouteContext,
): Promise<
  | { ok: true; apiKeyRow: Record<string, unknown>; userRow: Record<string, unknown> }
  | { ok: false; response: Response }
> {
  if (!ctx.env.DB_CORE) {
    return { ok: false, response: ctx.json({ error: "Database unavailable" }, 503) };
  }
  const rawKey =
    ctx.request.headers.get("x-api-key") ||
    extractBearerToken(ctx.request) ||
    ctx.query.get("api_key") ||
    "";
  if (!rawKey) {
    return { ok: false, response: ctx.json({ error: "API Key diperlukan pada header x-api-key." }, 401) };
  }

  const keyHash = await sha256Hex(rawKey.trim());
  const row = await ctx.env.DB_CORE
    .prepare(`SELECT * FROM api_keys WHERE key_hash = ? AND status = 'active' LIMIT 1`)
    .bind(keyHash)
    .first<Record<string, unknown>>();
  if (!row) {
    return { ok: false, response: ctx.json({ error: "API Key tidak valid atau telah dicabut." }, 401) };
  }

  const userRow = await ctx.env.DB_CORE
    .prepare(`SELECT * FROM users WHERE uid = ? LIMIT 1`)
    .bind(String(row.user_id))
    .first<Record<string, unknown>>();
  if (!userRow) {
    return { ok: false, response: ctx.json({ error: "Pemilik API Key tidak ditemukan." }, 401) };
  }

  const limit = Math.max(10, Number(row.rate_limit_per_min || 120));
  const rl = await checkD1RateLimit(ctx.env.DB_CORE, "api_v1", String(row.id), limit, 60_000);
  if (!rl.allowed) {
    return { ok: false, response: ctx.json({ error: "Batas permintaan API tercapai.", retryAfterSec: rl.retryAfterSec }, 429) };
  }

  await ctx.env.DB_CORE
    .prepare(`UPDATE api_keys SET requests_count = requests_count + 1, updated_at_ms = ? WHERE id = ?`)
    .bind(Date.now(), String(row.id))
    .all()
    .catch(() => {});

  return { ok: true, apiKeyRow: row, userRow };
}

export async function checkD1RateLimit(
  db: D1DatabaseLike,
  scope: string,
  subject: string,
  maxRequests: number,
  windowMs: number,
): Promise<{ allowed: boolean; count: number; retryAfterSec: number }> {
  const now = Date.now();
  const windowBucket = Math.floor(now / windowMs);
  const kvKey = `rl:${scope}:${subject}:${windowBucket}`;
  const existing = await db
    .prepare(`SELECT value FROM platform_state_kv WHERE key = ? LIMIT 1`)
    .bind(kvKey)
    .first<{ value: string }>()
    .catch(() => null);

  let count = 0;
  if (existing?.value) {
    const parsed = Number(existing.value);
    if (Number.isFinite(parsed)) count = parsed;
  }

  if (count >= maxRequests) {
    const nextWindowStart = (windowBucket + 1) * windowMs;
    return {
      allowed: false,
      count,
      retryAfterSec: Math.max(1, Math.ceil((nextWindowStart - now) / 1000)),
    };
  }

  const nextCount = count + 1;
  await db
    .prepare(
      `INSERT INTO platform_state_kv (key, value, updated_at_ms)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at_ms = excluded.updated_at_ms`,
    )
    .bind(kvKey, String(nextCount), now)
    .all()
    .catch(() => {});

  return { allowed: true, count: nextCount, retryAfterSec: 0 };
}

export function isCronOrInternalAuthorized(request: Request, env: WorkerEnv): boolean {
  const cronSecret = String(env.CRON_SECRET || "").trim();
  const internalSecret = String(env.REALTIME_INTERNAL_SECRET || "").trim();
  const authHdr = request.headers.get("authorization") || "";
  const bearer = authHdr.toLowerCase().startsWith("bearer ") ? authHdr.slice(7).trim() : "";
  const internalHdr = request.headers.get("x-sl-internal-secret") || "";

  if (cronSecret && bearer && constantTimeEqual(bearer, cronSecret)) return true;
  if (internalSecret && internalHdr && constantTimeEqual(internalHdr, internalSecret)) return true;
  return false;
}
