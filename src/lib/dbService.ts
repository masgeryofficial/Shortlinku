import { User } from 'firebase/auth';
import {
  AccountAppealRecord,
  AccountLifecycleStatus,
  AccountSanctionRecord,
  AdCampaign,
  AdSenseIntegration,
  AdvertiserTopup,
  ApiKey,
  AppealEvidenceFile,
  Article,
  AuditLog,
  CountryCpmRate,
  DirectLink,
  GlobalWebsiteThemeState,
  HelpArticle,
  IdentityVerification,
  LinkClick,
  LiveChatChatMessage,
  LiveChatSession,
  NotificationItem,
  NotificationRoleContext,
  PlatformSettings,
  PublisherAdUnit,
  PublisherMonetizationSummary,
  RevenueReconciliationReport,
  RevenueValidationItem,
  ShortLink,
  SupportAttachment,
  SupportTicket,
  SupportTicketStatus,
  ThemeDesignTokens,
  TopupMethod,
  UserPrivate,
  UserProfile,
  Website,
  WebsiteTheme,
  Withdrawal,
} from '../types';
import {
  DEFAULT_CPM_RATES,
  DEFAULT_PLATFORM_SETTINGS,
  generateId,
} from './defaults';
import {
  DEFAULT_THEME_ID,
  normalizeWebsiteThemesCatalog,
  resolveWebsiteThemeId,
} from './themePresets';
import { SEEDED_ARTICLES } from './articleSeeds';
import { SEEDED_HELP_ARTICLES } from './helpCenterSeeds';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase';

export const ACCOUNT_DELETION_GRACE_DAYS = 30;
export const ACCOUNT_DELETION_GRACE_MS = ACCOUNT_DELETION_GRACE_DAYS * 86400000;

export function isFirestoreQuotaDegraded(): boolean {
  return false;
}

export function onFirestoreQuotaDegraded(_cb: (degraded: boolean) => void): () => void {
  return () => {};
}

let cachedSettingsEntry: { value: PlatformSettings; expiresAt: number } | null = null;
let cachedRatesEntry: { value: CountryCpmRate[]; expiresAt: number } | null = null;
const cachedArticlesByMode = new Map<boolean, { value: Article[]; expiresAt: number }>();
const cachedHelpArticlesByMode = new Map<boolean, { value: HelpArticle[]; expiresAt: number }>();

type PublisherOverviewCache = {
  data: any;
  expiresAt: number;
};
const publisherOverviewCache = new Map<string, PublisherOverviewCache>();
const publisherOverviewInFlight = new Map<string, Promise<any>>();

export function invalidatePublisherOverviewCache(uid?: string) {
  if (uid) {
    publisherOverviewCache.delete(uid);
    publisherOverviewInFlight.delete(uid);
  } else {
    publisherOverviewCache.clear();
    publisherOverviewInFlight.clear();
  }
}

function isPlainObject(val: unknown): val is Record<string, any> {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function sanitizeValue(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (typeof val === 'number' && !Number.isFinite(val)) return undefined;
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeValue(item)).filter((item) => item !== undefined);
  }
  if (isPlainObject(val)) {
    const nested: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      const cleaned = sanitizeValue(v);
      if (cleaned !== undefined) nested[k] = cleaned;
    }
    return nested;
  }
  return val;
}

export function stripUndefined<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    const cleaned = sanitizeValue(v);
    if (cleaned !== undefined) out[k] = cleaned;
  }
  return out as T;
}

async function getUserBearerHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    if (typeof auth.authStateReady === 'function') {
      await auth.authStateReady().catch(() => {});
    }
    let token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
    if (!token && typeof sessionStorage !== 'undefined') {
      const rawLocal = sessionStorage.getItem('shortlinku_local_auth_session');
      if (rawLocal) {
        const parsed = JSON.parse(rawLocal);
        if (parsed?.token) token = String(parsed.token);
      }
    }
    if (token) headers['Authorization'] = `Bearer ${token}`;
  } catch {
    // ignore token fetch error
  }
  return headers;
}

export async function getAdminAuthHeaders(): Promise<Record<string, string>> {
  const headers = await getUserBearerHeaders();
  try {
    const rawSession = sessionStorage.getItem('shortlinku_admin_session');
    if (rawSession) {
      const parsed = JSON.parse(rawSession);
      if (parsed?.token) {
        headers['x-admin-token'] = String(parsed.token);
      }
    }
  } catch {
    // ignore storage error
  }
  return headers;
}

async function fetchPublisherOverview(userId: string, force = false): Promise<any> {
  const now = Date.now();
  if (!force) {
    const cached = publisherOverviewCache.get(userId);
    if (cached && now < cached.expiresAt) return cached.data;
    const inflight = publisherOverviewInFlight.get(userId);
    if (inflight) return inflight;
  }

  const run = (async () => {
    const headers = await getUserBearerHeaders();
    if (!headers.Authorization) {
      throw new Error('Sesi autentikasi tidak ditemukan.');
    }
    const resp = await fetch('/api/publisher/overview', {
      headers,
      cache: 'no-store',
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data?.error || 'Gagal memuat data publisher dari server.');
    }
    publisherOverviewCache.set(userId, { data, expiresAt: Date.now() + 1500 });
    return data;
  })();

  publisherOverviewInFlight.set(userId, run);
  try {
    return await run;
  } finally {
    publisherOverviewInFlight.delete(userId);
  }
}

export async function fetchPublisherMonetizationData(
  userId: string,
  force = false
): Promise<{
  adUnits: PublisherAdUnit[];
  monetizationSummary: PublisherMonetizationSummary | null;
  revenueValidations: RevenueValidationItem[];
  adPageviewsCount: number;
}> {
  const data = await fetchPublisherOverview(userId, force);
  return {
    adUnits: Array.isArray(data?.adUnits) ? (data.adUnits as PublisherAdUnit[]) : [],
    monetizationSummary: (data?.monetizationSummary || null) as PublisherMonetizationSummary | null,
    revenueValidations: Array.isArray(data?.revenueValidations)
      ? (data.revenueValidations as RevenueValidationItem[])
      : [],
    adPageviewsCount: Number(data?.adPageviewsCount || 0),
  };
}

export async function fetchPublisherEarningsSummary(days = 30): Promise<PublisherMonetizationSummary | null> {
  const headers = await getUserBearerHeaders();
  if (!headers.Authorization) return null;
  const resp = await fetch(`/api/publisher/earnings-summary?days=${encodeURIComponent(String(days))}`, {
    headers,
    cache: 'no-store',
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal memuat ringkasan pendapatan publisher.');
  }
  return (data?.summary || null) as PublisherMonetizationSummary | null;
}

export async function getPlatformSettings(opts?: { force?: boolean }): Promise<PlatformSettings> {
  const now = Date.now();
  if (!opts?.force && cachedSettingsEntry && now < cachedSettingsEntry.expiresAt) {
    return cachedSettingsEntry.value;
  }
  try {
    const resp = await fetch('/api/public/stats', { cache: 'no-store' });
    if (resp.ok) {
      const data = await resp.json();
      if (data?.settings && typeof data.settings === 'object') {
        const resolved: PlatformSettings = {
          ...DEFAULT_PLATFORM_SETTINGS,
          ...(data.settings as Partial<PlatformSettings>),
        };
        cachedSettingsEntry = { value: resolved, expiresAt: now + 30_000 };
        return resolved;
      }
    }
  } catch {
    // fall back to defaults only if offline
  }
  return cachedSettingsEntry?.value || DEFAULT_PLATFORM_SETTINGS;
}

export async function getCountryCpmRates(force = false): Promise<CountryCpmRate[]> {
  const now = Date.now();
  if (!force && cachedRatesEntry && now < cachedRatesEntry.expiresAt) {
    return cachedRatesEntry.value;
  }
  try {
    const resp = await fetch('/api/public/stats', { cache: 'no-store' });
    if (resp.ok) {
      const data = await resp.json();
      const rawList = Array.isArray(data?.cpmRates) ? data.cpmRates : [];
      if (rawList.length > 0) {
        const list: CountryCpmRate[] = rawList
          .map((raw: any) => {
            const cpmRate = Number.isFinite(Number(raw.cpmRate)) ? Number(raw.cpmRate) : 0.5;
            return {
              countryCode: String(raw.countryCode || '').toUpperCase(),
              countryName: String(raw.countryName || raw.countryCode || ''),
              cpmRate,
              cpcRate: Number.isFinite(Number(raw.cpcRate))
                ? Number(raw.cpcRate)
                : Number((cpmRate / 50).toFixed(3)),
              mobileMultiplier: Number.isFinite(Number(raw.mobileMultiplier))
                ? Number(raw.mobileMultiplier)
                : 1.0,
              desktopMultiplier: Number.isFinite(Number(raw.desktopMultiplier))
                ? Number(raw.desktopMultiplier)
                : 1.05,
              updatedAt: raw.updatedAt || new Date().toISOString(),
            };
          })
          .filter((r: CountryCpmRate) => Boolean(r.countryCode))
          .sort((a: CountryCpmRate, b: CountryCpmRate) => b.cpmRate - a.cpmRate);
        cachedRatesEntry = { value: list, expiresAt: now + 60_000 };
        return list;
      }
    }
  } catch {
    // fallback if network is unreachable
  }
  return cachedRatesEntry?.value || DEFAULT_CPM_RATES;
}

export async function fetchArticles(includeDrafts = false, force = false): Promise<Article[]> {
  const now = Date.now();
  const cached = cachedArticlesByMode.get(includeDrafts);
  if (!force && cached && now < cached.expiresAt) {
    return cached.value;
  }

  const merged = new Map<string, Article>();
  try {
    const resp = await fetch(`/api/public/articles${includeDrafts ? '?all=1' : ''}`, { cache: 'no-store' });
    if (resp.ok) {
      const data = await resp.json();
      const srvList: Article[] = Array.isArray(data?.items) ? data.items : [];
      for (const item of srvList) {
        if (item?.id) merged.set(item.id, item);
      }
    }
  } catch {
    // ignore fetch error
  }

  if (merged.size === 0) {
    for (const seed of SEEDED_ARTICLES) {
      if (includeDrafts || seed.status === 'published') {
        merged.set(seed.id, seed);
      }
    }
  }

  const list = Array.from(merged.values())
    .filter((a) => includeDrafts || a.status === 'published')
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  cachedArticlesByMode.set(includeDrafts, { value: list, expiresAt: now + 45_000 });
  return list;
}

export async function upsertArticleDoc(article: Article): Promise<Article> {
  const clean = stripUndefined(article);
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/admin/articles', {
    method: 'POST',
    headers,
    body: JSON.stringify({ article: clean }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal menyimpan artikel.');
  }
  cachedArticlesByMode.clear();
  return (data?.article as Article) || clean;
}

export async function deleteArticleDoc(articleId: string): Promise<void> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch(`/api/admin/articles/${encodeURIComponent(articleId)}`, {
    method: 'DELETE',
    headers,
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Gagal menghapus artikel.');
  }
  cachedArticlesByMode.clear();
}

export async function seedDefaultArticlesToFirestore(articles: Article[]): Promise<void> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/admin/action', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'seed_articles',
      payload: { articles: articles.map((a) => stripUndefined(a)) },
    }),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Gagal mengisi artikel default.');
  }
  cachedArticlesByMode.clear();
}

export async function fetchHelpArticles(includeDrafts = false, force = false): Promise<HelpArticle[]> {
  const now = Date.now();
  const cached = cachedHelpArticlesByMode.get(includeDrafts);
  if (!force && cached && now < cached.expiresAt) {
    return cached.value;
  }

  const merged = new Map<string, HelpArticle>();
  for (const seed of SEEDED_HELP_ARTICLES) {
    if (includeDrafts || seed.status === 'published') {
      merged.set(seed.id, seed);
    }
  }

  try {
    const resp = await fetch(`/api/public/help-articles${includeDrafts ? '?all=1' : ''}`, { cache: 'no-store' });
    if (resp.ok) {
      const data = await resp.json();
      const srvList: HelpArticle[] = Array.isArray(data?.items) ? data.items : [];
      for (const item of srvList) {
        if (item?.id) merged.set(item.id, item);
      }
    }
  } catch {
    // ignore fetch error
  }

  const list = Array.from(merged.values())
    .filter((a) => includeDrafts || a.status === 'published')
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  cachedHelpArticlesByMode.set(includeDrafts, { value: list, expiresAt: now + 45_000 });
  return list;
}

export async function upsertHelpArticleDoc(article: HelpArticle): Promise<HelpArticle> {
  const clean = stripUndefined(article);
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/admin/help-articles', {
    method: 'POST',
    headers,
    body: JSON.stringify({ article: clean }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal menyimpan panduan bantuan.');
  }
  cachedHelpArticlesByMode.clear();
  return (data?.article as HelpArticle) || clean;
}

export async function deleteHelpArticleDoc(articleId: string): Promise<void> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch(`/api/admin/help-articles/${encodeURIComponent(articleId)}`, {
    method: 'DELETE',
    headers,
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Gagal menghapus panduan bantuan.');
  }
  cachedHelpArticlesByMode.clear();
}

export async function seedDefaultHelpArticlesToFirestore(articles: HelpArticle[]): Promise<void> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/admin/action', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'seed_help_articles',
      payload: { articles: articles.map((a) => stripUndefined(a)) },
    }),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Gagal mengisi artikel bantuan default.');
  }
  cachedHelpArticlesByMode.clear();
}

export async function getUserProfileDoc(_uid: string): Promise<UserProfile | null> {
  try {
    const headers = await getUserBearerHeaders();
    if (!headers.Authorization) return null;
    const resp = await fetch('/api/user/profile', { headers, cache: 'no-store' });
    if (!resp.ok) return null;
    const data = await resp.json();
    return (data?.profile as UserProfile) || null;
  } catch {
    return null;
  }
}

export async function updateUserProfileDoc(patch: Record<string, any>): Promise<UserProfile | null> {
  const headers = await getUserBearerHeaders();
  if (!headers.Authorization) throw new Error('Sesi autentikasi tidak ditemukan.');
  const resp = await fetch('/api/user/profile', {
    method: 'PUT',
    headers,
    body: JSON.stringify(stripUndefined(patch)),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal menyimpan perubahan profil.');
  }
  invalidatePublisherOverviewCache(auth.currentUser?.uid);
  return (data?.profile as UserProfile) || null;
}

export interface EnsureUserSyncResult {
  profile: UserProfile;
  privateInfo: UserPrivate;
  isNew?: boolean;
  linkedFromDifferentUid?: boolean;
  syncStatus?: 'PROFILE_CREATED' | 'PROFILE_SYNCED' | 'PROFILE_COMPLETION_REQUIRED' | 'PROFILE_COMPLETED';
  correlationId?: string;
}

const pendingUserEnsure = new Map<string, Promise<EnsureUserSyncResult>>();

function createDbSyncError(
  message: string,
  opts?: {
    code?: string;
    status?: number;
    retryable?: boolean;
    correlationId?: string;
    stage?: string;
  }
): Error & {
  code?: string;
  status?: number;
  retryable?: boolean;
  correlationId?: string;
  stage?: string;
} {
  const err: any = new Error(message);
  if (opts?.code) err.code = String(opts.code);
  if (typeof opts?.status === 'number') err.status = opts.status;
  if (typeof opts?.retryable === 'boolean') err.retryable = opts.retryable;
  if (opts?.correlationId) err.correlationId = String(opts.correlationId);
  if (opts?.stage) err.stage = String(opts.stage);
  return err;
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 15000
): Promise<{ resp: Response; data: any }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    const contentType = String(resp.headers.get('content-type') || '').toLowerCase();
    const rawText = await resp.text();
    let data: any = {};
    if (rawText) {
      const looksLikeHtml = /^\s*</.test(rawText) || contentType.includes('text/html');
      if (looksLikeHtml) {
        throw createDbSyncError(
          'Gagal menyinkronkan profil pengguna dengan database.',
          {
            code: 'PROFILE_SYNC_NON_JSON_RESPONSE',
            status: resp.status || 502,
            retryable: true,
          }
        );
      }
      try {
        data = JSON.parse(rawText);
      } catch {
        throw createDbSyncError(
          'Gagal menyinkronkan profil pengguna dengan database.',
          {
            code: 'PROFILE_SYNC_NON_JSON_RESPONSE',
            status: resp.status || 502,
            retryable: true,
          }
        );
      }
    }
    return { resp, data };
  } catch (err: any) {
    if (err?.code === 'PROFILE_SYNC_NON_JSON_RESPONSE') {
      throw err;
    }
    if (err?.name === 'AbortError') {
      throw createDbSyncError(
        'Gagal menyinkronkan profil pengguna dengan database.',
        { code: 'PROFILE_SYNC_TIMEOUT', status: 504, retryable: true }
      );
    }
    throw createDbSyncError(
      'Gagal menyinkronkan profil pengguna dengan database.',
      { code: 'NETWORK_ERROR', status: 0, retryable: true }
    );
  } finally {
    window.clearTimeout(timer);
  }
}

function buildDeletedTombstoneProfile(
  firebaseUser: User,
  deletedAt = new Date().toISOString(),
  reason = 'Akun telah dihapus permanen setelah masa proses 30 hari berakhir.'
): EnsureUserSyncResult {
  return {
    profile: {
      uid: firebaseUser.uid,
      username: 'deleted_user',
      fullName: 'Akun Dihapus Permanen',
      avatarUrl: '',
      role: 'publisher',
      status: 'active',
      deletionStatus: 'deleted',
      deletedAt,
      deletionReason: reason,
      referralCode: 'DELETED',
      availableBalance: 0,
      pendingBalance: 0,
      totalPaid: 0,
      totalEarnings: 0,
      advertiserBalance: 0,
      createdAt: deletedAt,
      updatedAt: deletedAt,
    },
    privateInfo: {
      uid: firebaseUser.uid,
      email: firebaseUser.email || '',
      updatedAt: deletedAt,
    },
  };
}

export async function precheckEmailRegistration(input: {
  email: string;
  username: string;
  fullName?: string;
  phone?: string;
  role?: 'publisher' | 'advertiser' | 'both';
}): Promise<{ ok: true; correlationId?: string }> {
  const { resp, data } = await fetchJsonWithTimeout(
    '/api/auth/register-precheck',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: String(input.email || '').trim(),
        username: String(input.username || '').trim(),
        fullName: String(input.fullName ?? '').trim(),
        phone: String(input.phone ?? '').trim(),
        ...(input.role ? { role: input.role } : {}),
      }),
    },
    10000
  );
  if (!resp.ok || !data?.ok) {
    throw createDbSyncError(
      data?.error || 'Data pendaftaran tidak valid atau sudah digunakan.',
      {
        code: data?.code ? String(data.code) : undefined,
        status: resp.status,
        retryable: Boolean(data?.retryable ?? resp.status >= 500),
        correlationId: data?.correlationId ? String(data.correlationId) : undefined,
        stage: data?.stage ? String(data.stage) : undefined,
      }
    );
  }
  return { ok: true, correlationId: data?.correlationId };
}

export async function ensureUserDocuments(
  firebaseUser: User,
  opts?: {
    fullName?: string;
    username?: string;
    phone?: string;
    country?: string;
    role?: 'publisher' | 'advertiser' | 'both';
    referredBy?: string;
    authMode?: 'login' | 'register' | 'session_restore';
  }
): Promise<EnsureUserSyncResult> {
  const existingPromise = pendingUserEnsure.get(firebaseUser.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async (): Promise<EnsureUserSyncResult> => {
    const idToken = await firebaseUser.getIdToken();

    const attemptEnsure = async (): Promise<EnsureUserSyncResult> => {
      const { resp, data } = await fetchJsonWithTimeout(
        '/api/user/ensure',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ opts: opts || {} }),
        },
        15000
      );

      if (resp.status === 403 && data?.deleted) {
        return buildDeletedTombstoneProfile(firebaseUser, data?.deletedAt, data?.error);
      }

      if (!resp.ok || !data?.profile) {
        const isTransient = Boolean(
          data?.retryable ?? (resp.status === 502 || resp.status === 503 || resp.status === 504 || resp.status >= 500)
        );
        throw createDbSyncError(
          data?.error || 'Gagal menyinkronkan profil pengguna dengan database.',
          {
            code: data?.code ? String(data.code) : resp.status >= 500 ? 'PROFILE_SYNC_FAILED' : undefined,
            status: resp.status,
            retryable: isTransient,
            correlationId: data?.correlationId ? String(data.correlationId) : undefined,
            stage: data?.stage ? String(data.stage) : undefined,
          }
        );
      }

      const resolvedProfile = data.profile as UserProfile;
      return {
        profile: resolvedProfile,
        privateInfo: (data.privateInfo as UserPrivate) || {
          uid: resolvedProfile.uid || firebaseUser.uid,
          email: resolvedProfile.email || firebaseUser.email || '',
          emailVerified: Boolean(firebaseUser.emailVerified || resolvedProfile.emailVerified),
          updatedAt: new Date().toISOString(),
        },
        isNew: Boolean(data.isNew),
        linkedFromDifferentUid: Boolean(data.linkedFromDifferentUid),
        syncStatus: data.syncStatus,
        correlationId: data.correlationId ? String(data.correlationId) : undefined,
      };
    };

    try {
      return await attemptEnsure();
    } catch (firstErr: any) {
      const canAutoRetry =
        Boolean(firstErr?.retryable) &&
        (firstErr?.status === 0 ||
          firstErr?.status === 502 ||
          firstErr?.status === 503 ||
          firstErr?.status === 504);
      if (!canAutoRetry) {
        throw firstErr;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 600));
      return await attemptEnsure();
    }
  })();

  pendingUserEnsure.set(firebaseUser.uid, run);
  try {
    return await run;
  } finally {
    pendingUserEnsure.delete(firebaseUser.uid);
  }
}

export async function checkUsernameAvailable(
  username: string,
  firebaseUser?: User | null
): Promise<{ available: boolean; valid: boolean; message?: string }> {
  const clean = String(username || '').trim();
  const headers: Record<string, string> = {};
  if (firebaseUser) {
    const idToken = await firebaseUser.getIdToken().catch(() => '');
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
  }
  const resp = await fetch(`/api/user/username-available?username=${encodeURIComponent(clean)}`, {
    headers,
    cache: 'no-store',
  });
  const data = await resp.json().catch(() => ({}));
  return {
    available: Boolean(data?.available),
    valid: Boolean(data?.valid),
    message: data?.message ? String(data.message) : undefined,
  };
}

export async function completeUserProfile(
  firebaseUser: User,
  input: {
    fullName: string;
    username: string;
    phone: string;
    country: string;
    role: 'publisher' | 'advertiser' | 'both';
    referredBy?: string;
    termsAgreed: boolean;
  }
): Promise<UserProfile> {
  const idToken = await firebaseUser.getIdToken();
  const { resp, data } = await fetchJsonWithTimeout(
    '/api/user/complete-profile',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(input),
    },
    15000
  );
  if (!resp.ok || !data?.profile) {
    throw createDbSyncError(
      data?.error || 'Gagal menyimpan kelengkapan profil akun.',
      {
        code: data?.code ? String(data.code) : undefined,
        status: resp.status,
        retryable: Boolean(data?.retryable ?? resp.status >= 500),
        correlationId: data?.correlationId ? String(data.correlationId) : undefined,
        stage: data?.stage ? String(data.stage) : undefined,
      }
    );
  }
  invalidatePublisherOverviewCache(firebaseUser.uid);
  return data.profile as UserProfile;
}

export interface UserSyncDiagnostics {
  ok: boolean;
  uid: string;
  userDocExists: boolean;
  privateDocExists: boolean;
  authEmailVerified: boolean;
  firestoreEmailVerified: boolean;
  smtpEmailVerified?: boolean;
  repaired: boolean;
  repairedDocs?: string[];
  checkedAt: string;
  error?: string;
}

function isTransientFirestoreError(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'resource-exhausted' ||
    code === 'aborted' ||
    msg.includes('unavailable') ||
    msg.includes('deadline') ||
    msg.includes('network')
  );
}

async function withFirestoreRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: any;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      if (attempt >= maxAttempts || !isTransientFirestoreError(err)) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 350 * attempt));
    }
  }
  throw lastErr;
}

export async function diagnoseAndRepairUserFirestoreDoc(
  firebaseUser: User,
  opts?: { fullName?: string; username?: string; phone?: string; country?: string; role?: 'publisher' | 'advertiser' | 'both'; referredBy?: string }
): Promise<UserSyncDiagnostics> {
  const checkedAt = new Date().toISOString();
  const uid = String(firebaseUser.uid || '').trim();
  const authEmailVerified = Boolean(firebaseUser.emailVerified);

  if (!uid) {
    return {
      ok: false,
      uid: '',
      userDocExists: false,
      privateDocExists: false,
      authEmailVerified,
      firestoreEmailVerified: false,
      smtpEmailVerified: false,
      repaired: false,
      repairedDocs: [],
      checkedAt,
      error: 'UID pengguna Firebase tidak valid.',
    };
  }

  let userDocExists = false;
  let privateDocExists = false;
  let firestoreEmailVerified = false;
  let smtpEmailVerified = false;
  const repairedDocs: string[] = [];

  try {
    // 1. Fetch authoritative profile from Neon backend (single transient retry)
    let profile: UserProfile | null = null;
    try {
      profile = await withFirestoreRetry(() => getUserProfileDoc(uid), 2);
    } catch (profileError) {
      throw new Error(
        'Tidak dapat membaca profil Neon. Sinkronisasi Firestore dihentikan demi keamanan akun.'
      );
    }

    if (!profile) {
      throw new Error(
        'Profil Neon tidak ditemukan. Dokumen Firestore tidak dibuat atau dipulihkan.'
      );
    }

    // 2. Honor permanent account deletion tombstone — never recreate deleted accounts
    if (profile && (profile.deletionStatus === 'deleted' || profile.accountStatus === 'deleted')) {
      return {
        ok: false,
        uid,
        userDocExists: false,
        privateDocExists: false,
        authEmailVerified,
        firestoreEmailVerified: false,
        smtpEmailVerified: false,
        repaired: false,
        repairedDocs: [],
        checkedAt,
        error: 'Akun telah dihapus secara permanen dan tidak dapat dipulihkan.',
      };
    }

    smtpEmailVerified = Boolean(profile?.smtpEmailVerified);

    // 3. Check actual Firestore documents: users/{uid} and users/{uid}/private/info
    const userRef = doc(db, 'users', uid);
    const privRef = doc(db, 'users', uid, 'private', 'info');

    const [userSnap, privSnap] = await Promise.all([
      withFirestoreRetry(() => getDoc(userRef), 2),
      withFirestoreRetry(() => getDoc(privRef), 2),
    ]);

    userDocExists = userSnap.exists();
    privateDocExists = privSnap.exists();

    const existingUserData = userDocExists ? (userSnap.data() as Record<string, any>) : null;
    if (existingUserData) {
      if (existingUserData.deletionStatus === 'deleted') {
        return {
          ok: false,
          uid,
          userDocExists: true,
          privateDocExists,
          authEmailVerified,
          firestoreEmailVerified: Boolean(existingUserData.emailVerified),
          smtpEmailVerified: Boolean(existingUserData.smtpEmailVerified || smtpEmailVerified),
          repaired: false,
          repairedDocs: [],
          checkedAt,
          error: 'Dokumen akun Firestore berstatus terhapus permanen.',
        };
      }
      firestoreEmailVerified = Boolean(existingUserData.emailVerified);
      smtpEmailVerified = Boolean(smtpEmailVerified || existingUserData.smtpEmailVerified);
    }

    const now = new Date().toISOString();
    const trustedEmail = String(profile?.email || firebaseUser.email || '').trim();

    // 4. Safely recreate missing users/{uid} strictly following firestore.rules (isValidUserCreateProfile)
    if (!userDocExists) {
      let createStatus: 'active' | 'pending' = profile?.status === 'pending' ? 'pending' : 'active';
      try {
        const pubSettingsSnap = await withFirestoreRetry(
          () => getDoc(doc(db, 'admin_settings', 'public')),
          1
        );
        if (pubSettingsSnap.exists()) {
          const reqApproval = pubSettingsSnap.data()?.requireRegistrationApproval;
          if (typeof reqApproval === 'boolean') {
            createStatus = reqApproval ? 'pending' : 'active';
          }
        }
      } catch {
        // Fallback to backend profile status
      }

      const rawRole = String(profile?.role || opts?.role || 'publisher').toLowerCase();
      const safeCreateRole: 'publisher' | 'advertiser' | 'both' =
        rawRole === 'advertiser' ? 'advertiser' : rawRole === 'both' ? 'both' : 'publisher';

      const rawUsername = String(profile?.username || opts?.username || '').trim();
      const fallbackUsername = `user_${uid.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 10) || 'acct'}`;
      const safeUsername = (rawUsername.length >= 2 ? rawUsername : fallbackUsername).slice(0, 64);

      const rawFullName = String(
        profile?.fullName ||
          opts?.fullName ||
          firebaseUser.displayName ||
          trustedEmail.split('@')[0] ||
          'Pengguna Shortlinku'
      ).trim();
      const safeFullName = (rawFullName.length >= 1 ? rawFullName : 'Pengguna Shortlinku').slice(0, 120);

      const rawReferral = String(profile?.referralCode || uid.slice(0, 8)).trim().toUpperCase();
      const safeReferralCode = (rawReferral.length >= 3 ? rawReferral : `SL${uid.slice(0, 6)}`.toUpperCase()).slice(0, 32);

      const createPayload: Record<string, any> = {
        uid,
        username: safeUsername,
        fullName: safeFullName,
        avatarUrl: String(profile?.avatarUrl || firebaseUser.photoURL || '').slice(0, 350000),
        role: safeCreateRole,
        activeWorkspace: safeCreateRole === 'advertiser' ? 'advertiser' : 'publisher',
        status: createStatus,
        deletionStatus: 'none',
        referralCode: safeReferralCode,
        availableBalance: 0,
        pendingBalance: 0,
        totalPaid: 0,
        totalEarnings: 0,
        advertiserBalance: 0,
        promoCreditBalance: 0,
        sessionEpoch: 1,
        phone: String(profile?.phone || opts?.phone || '').slice(0, 40),
        country: String(profile?.country || opts?.country || 'Indonesia').slice(0, 80),
        language: String(profile?.language || 'id').slice(0, 20),
        timezone: String(profile?.timezone || 'Asia/Jakarta').slice(0, 64),
        // Anti-spoof: client create MUST match Firebase Auth token email_verified claim
        emailVerified: authEmailVerified,
        smtpEmailVerified: authEmailVerified,
        ...(authEmailVerified ? { emailVerifiedAt: String(profile?.emailVerifiedAt || now).slice(0, 64) } : {}),
        createdAt: String(profile?.createdAt || now).slice(0, 64),
        updatedAt: now,
      };
      if (profile?.referredBy || opts?.referredBy) {
        createPayload.referredBy = String(profile?.referredBy || opts?.referredBy).slice(0, 128);
      }

      await withFirestoreRetry(() => setDoc(userRef, createPayload), 2);
      userDocExists = true;
      firestoreEmailVerified = authEmailVerified;
      repairedDocs.push(`users/${uid}`);
    }

    // 5. Safely recreate missing users/{uid}/private/info strictly following firestore.rules (isValidUserPrivate)
    if (!privateDocExists) {
      const profileExtra = (profile || {}) as Record<string, any>;
      const safeEmail = trustedEmail.length >= 3 ? trustedEmail.slice(0, 200) : `${uid.slice(0, 12)}@users.shortlinku`;
      const privatePayload: Record<string, any> = {
        uid,
        email: safeEmail,
        phone: String(profile?.phone || opts?.phone || '').slice(0, 40),
        country: String(profile?.country || opts?.country || 'Indonesia').slice(0, 80),
        language: String(profile?.language || 'id').slice(0, 20),
        timezone: String(profile?.timezone || 'Asia/Jakarta').slice(0, 64),
        twoFactorEnabled: Boolean(profileExtra.twoFactorEnabled),
        emailNotifications: profileExtra.emailNotifications !== false,
        privacyPublicProfile: Boolean(profileExtra.privacyPublicProfile),
        emailVerified: authEmailVerified,
        updatedAt: now,
      };

      await withFirestoreRetry(() => setDoc(privRef, privatePayload), 2);
      privateDocExists = true;
      repairedDocs.push(`users/${uid}/private/info`);
    }

    const ok = Boolean(userDocExists && privateDocExists);
    return {
      ok,
      uid,
      userDocExists,
      privateDocExists,
      authEmailVerified,
      firestoreEmailVerified,
      smtpEmailVerified,
      repaired: repairedDocs.length > 0,
      repairedDocs,
      checkedAt,
      ...(ok ? {} : { error: 'Dokumen Firestore belum lengkap setelah upaya pemulihan.' }),
    };
  } catch (err: any) {
    return {
      ok: false,
      uid,
      userDocExists,
      privateDocExists,
      authEmailVerified,
      firestoreEmailVerified,
      smtpEmailVerified,
      repaired: repairedDocs.length > 0,
      repairedDocs,
      checkedAt,
      error: err?.message || 'Gagal memeriksa atau memulihkan dokumen Firestore pengguna.',
    };
  }
}

export async function requestAccountDeletion(
  firebaseUser: User,
  reason?: string
): Promise<{
  deletionRequestedAt: string;
  scheduledDeletionAt: string;
  scheduledDeletionMs: number;
  deletionReason: string;
}> {
  const idToken = await firebaseUser.getIdToken(true);
  const cleanReason = String(reason || 'Permintaan penghapusan akun oleh pengguna Publisher').trim().slice(0, 500);

  const resp = await fetch('/api/account/deletion/request', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ reason: cleanReason }),
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal mengajukan penghapusan akun.');
  }

  const nowMs = Date.now();
  const deletionRequestedAt = data.deletionRequestedAt || new Date(nowMs).toISOString();
  const scheduledDeletionMs = Number(data.scheduledDeletionMs || nowMs + ACCOUNT_DELETION_GRACE_MS);
  const scheduledDeletionAt = data.scheduledDeletionAt || data.deletionScheduledAt || new Date(scheduledDeletionMs).toISOString();

  await upsertClientNotification({
    userId: firebaseUser.uid,
    type: 'warning',
    title: 'Proses Penghapusan Akun Dimulai (30 Hari)',
    message: `Akun Anda dijadwalkan untuk dihapus permanen pada ${new Date(scheduledDeletionAt).toLocaleString('id-ID')}. Seluruh penghasilan dan data akan terhapus permanen setelah 30 hari kecuali Anda membatalkannya.`,
    roleContext: 'both',
    category: 'account',
    createdAt: deletionRequestedAt,
  }).catch(() => {});

  return {
    deletionRequestedAt,
    scheduledDeletionAt,
    scheduledDeletionMs,
    deletionReason: cleanReason,
  };
}

export async function cancelAccountDeletion(firebaseUser: User): Promise<void> {
  const idToken = await firebaseUser.getIdToken(true);
  const resp = await fetch('/api/account/deletion/cancel', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal membatalkan penghapusan akun.');
  }

  await upsertClientNotification({
    userId: firebaseUser.uid,
    type: 'system',
    title: 'Penghapusan Akun Dibatalkan — Akun Aktif Kembali',
    message: 'Permintaan penghapusan akun Anda telah dibatalkan dalam masa tenggang 30 hari. Akun Anda aktif kembali dan dapat diakses seperti biasa.',
    roleContext: 'both',
    category: 'account',
  }).catch(() => {});
}

export async function deactivatePublisherAccount(
  firebaseUser: User,
  reason?: string
): Promise<{
  accountStatus: AccountLifecycleStatus;
  deactivatedAt: string;
  user?: UserProfile;
}> {
  const idToken = await firebaseUser.getIdToken(true);
  const cleanReason = String(reason || 'Penonaktifan akun sementara oleh pemilik akun.').trim().slice(0, 500);
  const resp = await fetch('/api/account/deactivate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ reason: cleanReason }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal menonaktifkan akun sementara.');
  }
  invalidatePublisherOverviewCache(firebaseUser.uid);
  return {
    accountStatus: (data.accountStatus || 'deactivated') as AccountLifecycleStatus,
    deactivatedAt: String(data.deactivatedAt || new Date().toISOString()),
    user: data.user as UserProfile | undefined,
  };
}

export async function reactivatePublisherAccount(
  firebaseUser: User
): Promise<{
  accountStatus: AccountLifecycleStatus;
  reactivatedAt: string;
  user?: UserProfile;
}> {
  const idToken = await firebaseUser.getIdToken(true);
  const resp = await fetch('/api/account/reactivate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal mengaktifkan kembali akun.');
  }
  invalidatePublisherOverviewCache(firebaseUser.uid);
  return {
    accountStatus: (data.accountStatus || 'active') as AccountLifecycleStatus,
    reactivatedAt: String(data.reactivatedAt || new Date().toISOString()),
    user: data.user as UserProfile | undefined,
  };
}

export interface SyncedUserModerationProfile extends UserProfile {
  _appealAccessToken?: string;
  _activeSanction?: AccountSanctionRecord | null;
  _appeals?: AccountAppealRecord[];
}

export async function checkAndSyncUserModerationStatus(
  firebaseUser: User,
  profile: UserProfile
): Promise<SyncedUserModerationProfile> {
  let current: SyncedUserModerationProfile = { ...profile };
  if (current.deletionStatus === 'deleted' || current.accountStatus === 'deleted') {
    return current;
  }

  try {
    const idToken = await firebaseUser.getIdToken();
    if (idToken) {
      const resp = await fetch('/api/moderation/check-status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      });
      if (resp.ok) {
        const srv = await resp.json();
        if (srv.deletionStatus === 'deleted' || srv.accountStatus === 'deleted') {
          return {
            ...current,
            accountStatus: 'deleted',
            deletionStatus: 'deleted',
            deletedAt: srv.deletedAt || current.deletedAt,
            deletionReason: srv.deletionReason || current.deletionReason,
            availableBalance: 0,
            pendingBalance: 0,
            totalPaid: 0,
            totalEarnings: 0,
            advertiserBalance: 0,
          };
        }
        current = {
          ...current,
          status: srv.status || current.status,
          accountStatus: (srv.accountStatus || current.accountStatus || 'active') as AccountLifecycleStatus,
          deactivatedAt: srv.deactivatedAt ?? current.deactivatedAt,
          reactivatedAt: srv.reactivatedAt ?? current.reactivatedAt,
          deletionCancelledAt: srv.deletionCancelledAt ?? current.deletionCancelledAt,
          suspendDays: srv.suspendDays ?? current.suspendDays,
          suspendedAt: srv.suspendedAt ?? current.suspendedAt,
          suspendedUntil: srv.suspendedUntil ?? current.suspendedUntil,
          suspendedUntilMs: Number(srv.suspendedUntilMs ?? current.suspendedUntilMs ?? 0),
          bannedAt: srv.bannedAt ?? current.bannedAt,
          bannedUntil: srv.bannedUntil ?? current.bannedUntil,
          bannedUntilMs: Number(srv.bannedUntilMs ?? current.bannedUntilMs ?? 0),
          banType: srv.banType ?? current.banType,
          sanctionType: srv.sanctionType ?? current.sanctionType,
          violationCategory: srv.violationCategory ?? current.violationCategory,
          moderationReason: srv.moderationReason ?? current.moderationReason,
          moderationSource: srv.moderationSource ?? current.moderationSource,
          violationCount: Number(srv.violationCount ?? current.violationCount ?? 0),
          deletionStatus: srv.deletionStatus || current.deletionStatus,
          deletionRequestedAt: srv.deletionRequestedAt ?? current.deletionRequestedAt,
          deletionScheduledAt: srv.deletionScheduledAt ?? srv.scheduledDeletionAt ?? current.deletionScheduledAt,
          scheduledDeletionAt: srv.scheduledDeletionAt ?? srv.deletionScheduledAt ?? current.scheduledDeletionAt,
          scheduledDeletionMs: Number(srv.scheduledDeletionMs ?? current.scheduledDeletionMs ?? 0),
          deletionReason: srv.deletionReason ?? current.deletionReason,
          identityVerified: srv.identityVerified !== undefined ? Boolean(srv.identityVerified) : current.identityVerified,
          identityVerificationStatus: srv.identityVerificationStatus || current.identityVerificationStatus,
          identityVerifiedAt: srv.identityVerifiedAt ?? current.identityVerifiedAt,
          identityVerificationId: srv.identityVerificationId ?? current.identityVerificationId,
          identityReviewedByType: srv.identityReviewedByType ?? current.identityReviewedByType,
          identityRejectionReason: srv.identityRejectionReason ?? current.identityRejectionReason,
          _appealAccessToken: typeof srv.appealAccessToken === 'string' ? srv.appealAccessToken : undefined,
          _activeSanction: (srv.activeSanction as AccountSanctionRecord | null) ?? undefined,
          _appeals: Array.isArray(srv.appeals) ? (srv.appeals as AccountAppealRecord[]) : undefined,
        };
      }
    }
  } catch {
    // non-fatal network fallback
  }

  return current;
}

export async function reportUserViolation(
  firebaseUser: User,
  reason: string,
  severe = false
): Promise<{ status: UserProfile['status']; moderationReason?: string; suspendedUntilMs?: number; banType?: 'temporary' | 'permanent' }> {
  try {
    const idToken = await firebaseUser.getIdToken();
    const resp = await fetch('/api/moderation/report-violation', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ reason, severe }),
    });
    if (resp.ok) {
      return await resp.json();
    }
  } catch {
    // ignore network failure
  }
  return { status: 'active' };
}

async function getAppealPortalHeaders(appealAccessToken?: string): Promise<Record<string, string>> {
  const headers = await getUserBearerHeaders();
  if (appealAccessToken) {
    headers['x-appeal-token'] = appealAccessToken;
  }
  return headers;
}

export async function fetchMyAccountAppeals(appealAccessToken?: string): Promise<{
  activeSanction: AccountSanctionRecord | null;
  appeals: AccountAppealRecord[];
  userSummary?: {
    uid: string;
    fullName: string;
    username: string;
    email: string;
    status: string;
    accountStatus: AccountLifecycleStatus;
  };
}> {
  const headers = await getAppealPortalHeaders(appealAccessToken);
  const resp = await fetch('/api/account-appeals/my-context', { headers, cache: 'no-store' });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal memuat status pengajuan banding akun.');
  }
  return {
    activeSanction: (data.activeSanction as AccountSanctionRecord | null) || null,
    appeals: Array.isArray(data.appeals) ? (data.appeals as AccountAppealRecord[]) : [],
    userSummary: data.userSummary,
  };
}

export async function uploadAppealEvidenceFile(
  dataUrl: string,
  fileName: string,
  appealAccessToken?: string
): Promise<AppealEvidenceFile> {
  const headers = await getAppealPortalHeaders(appealAccessToken);
  const resp = await fetch('/api/account-appeals/upload-evidence', {
    method: 'POST',
    headers,
    body: JSON.stringify({ fileName, dataUrl }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.file) {
    throw new Error(data?.error || 'Gagal mengunggah dokumen bukti banding.');
  }
  return data.file as AppealEvidenceFile;
}

export async function submitAccountAppeal(
  payload: {
    subject: string;
    appealReason: string;
    evidenceUrls: AppealEvidenceFile[];
    truthConfirmed: boolean;
  },
  appealAccessToken?: string
): Promise<{ appeal: AccountAppealRecord; appeals: AccountAppealRecord[] }> {
  const headers = await getAppealPortalHeaders(appealAccessToken);
  const resp = await fetch('/api/account-appeals', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.appeal) {
    throw new Error(data?.error || 'Gagal mengirim pengajuan banding akun.');
  }
  return {
    appeal: data.appeal as AccountAppealRecord,
    appeals: Array.isArray(data.appeals) ? (data.appeals as AccountAppealRecord[]) : [data.appeal as AccountAppealRecord],
  };
}

export async function replyAccountAppeal(
  appealId: string,
  replyText: string,
  extraEvidence: AppealEvidenceFile[] = [],
  appealAccessToken?: string
): Promise<{ appeal: AccountAppealRecord; appeals: AccountAppealRecord[] }> {
  const headers = await getAppealPortalHeaders(appealAccessToken);
  const resp = await fetch(`/api/account-appeals/${encodeURIComponent(appealId)}/reply`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ replyText, extraEvidence }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.appeal) {
    throw new Error(data?.error || 'Gagal mengirim informasi tambahan banding.');
  }
  return {
    appeal: data.appeal as AccountAppealRecord,
    appeals: Array.isArray(data.appeals) ? (data.appeals as AccountAppealRecord[]) : [data.appeal as AccountAppealRecord],
  };
}

export async function requestAppealEmailLink(email: string): Promise<{ ok: boolean; message: string }> {
  const resp = await fetch('/api/account-appeals/request-email-link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim().toLowerCase() }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal mengirim tautan portal banding ke email.');
  }
  return {
    ok: true,
    message: String(
      data?.message ||
        'Jika alamat email tersebut memiliki sanksi Suspend atau Banned aktif, tautan portal banding telah dikirim ke email Anda.'
    ),
  };
}

export async function resolveEmailAppealToken(token: string): Promise<{
  appealAccessToken: string;
  activeSanction: AccountSanctionRecord | null;
  appeals: AccountAppealRecord[];
  restriction: any;
}> {
  const resp = await fetch('/api/account-appeals/resolve-email-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: token.trim() }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.restriction) {
    throw new Error(data?.error || 'Tautan banding tidak valid atau telah kedaluwarsa.');
  }
  return {
    appealAccessToken: String(data.appealAccessToken || ''),
    activeSanction: (data.activeSanction as AccountSanctionRecord | null) || null,
    appeals: Array.isArray(data.appeals) ? (data.appeals as AccountAppealRecord[]) : [],
    restriction: data.restriction,
  };
}

export async function syncPublisherClicksAndEarnings(uid: string): Promise<{
  syncedClicks: number;
  addedEarnings: number;
}> {
  try {
    const headers = await getUserBearerHeaders();
    if (!headers.Authorization) return { syncedClicks: 0, addedEarnings: 0 };
    const resp = await fetch('/api/publisher/sync-earnings', {
      method: 'POST',
      headers,
    });
    if (!resp.ok) return { syncedClicks: 0, addedEarnings: 0 };
    const data = await resp.json();
    invalidatePublisherOverviewCache(uid);
    return {
      syncedClicks: Number(data?.creditedCount || 0),
      addedEarnings: Number(data?.creditedUsd || 0),
    };
  } catch {
    return { syncedClicks: 0, addedEarnings: 0 };
  }
}

export async function createShortLinkDoc(
  userId: string,
  payload: {
    originalUrl: string;
    slug?: string;
    title?: string;
    redirectMode: 'direct' | 'monetized' | 'smart';
    countryRules?: string;
    deviceRules?: string;
    password?: string;
    expiresAt?: string;
  }
): Promise<ShortLink> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch('/api/publisher/short-links', {
    method: 'POST',
    headers,
    body: JSON.stringify(stripUndefined(payload)),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.link) {
    throw new Error(data?.error || 'Gagal membuat tautan pendek.');
  }
  invalidatePublisherOverviewCache(userId);
  return data.link as ShortLink;
}

export async function updateShortLinkDoc(
  link: ShortLink,
  updates: Partial<Pick<ShortLink, 'originalUrl' | 'title' | 'redirectMode' | 'countryRules' | 'deviceRules' | 'status' | 'expiresAt'>>
) {
  const headers = await getAdminAuthHeaders();
  const isOwner = auth.currentUser?.uid && link.userId === auth.currentUser.uid;
  if (isOwner) {
    const resp = await fetch(`/api/publisher/short-links/${encodeURIComponent(link.id)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(stripUndefined(updates)),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data?.error || 'Gagal memperbarui short link.');
    invalidatePublisherOverviewCache(link.userId);
    return;
  }
  const resp = await fetch('/api/admin/action', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'toggle_short_link',
      payload: { id: link.id, ...stripUndefined(updates) },
    }),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Gagal memperbarui short link.');
  }
}

export async function deleteShortLinkDoc(link: ShortLink) {
  const headers = await getAdminAuthHeaders();
  const isOwner = auth.currentUser?.uid && link.userId === auth.currentUser.uid;
  if (isOwner) {
    const resp = await fetch(`/api/publisher/short-links/${encodeURIComponent(link.id)}`, {
      method: 'DELETE',
      headers,
    });
    if (!resp.ok) {
      const data = await resp.json().catch(() => ({}));
      throw new Error(data?.error || 'Gagal menghapus short link.');
    }
    invalidatePublisherOverviewCache(link.userId);
    return;
  }
  const resp = await fetch('/api/admin/action', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'delete_short_link', payload: { id: link.id } }),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Gagal menghapus short link.');
  }
}

export async function fetchUserShortLinks(userId: string, force = false): Promise<ShortLink[]> {
  const ov = await fetchPublisherOverview(userId, force);
  return Array.isArray(ov?.shortLinks) ? (ov.shortLinks as ShortLink[]) : [];
}

export async function createDirectLinkDoc(
  userId: string,
  payload: {
    websiteId?: string;
    websiteName: string;
    websiteUrl?: string;
    trackingId?: string;
    destinationUrl: string;
    code?: string;
    mode: 'direct' | 'monetized';
    campaignName?: string;
    expiresAt?: string;
  }
): Promise<DirectLink> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch('/api/publisher/direct-links', {
    method: 'POST',
    headers,
    body: JSON.stringify(stripUndefined(payload)),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.directLink) {
    throw new Error(data?.error || 'Gagal membuat Direct Link.');
  }
  invalidatePublisherOverviewCache(userId);
  return data.directLink as DirectLink;
}

export async function fetchUserDirectLinks(userId: string, force = false): Promise<DirectLink[]> {
  const ov = await fetchPublisherOverview(userId, force);
  return Array.isArray(ov?.directLinks) ? (ov.directLinks as DirectLink[]) : [];
}

export async function updateDirectLinkDoc(
  direct: DirectLink,
  updates: Partial<Pick<DirectLink, 'mode' | 'status' | 'destinationUrl' | 'websiteName'>>
) {
  const headers = await getAdminAuthHeaders();
  const isOwner = auth.currentUser?.uid && direct.userId === auth.currentUser.uid;
  if (isOwner) {
    const resp = await fetch(`/api/publisher/direct-links/${encodeURIComponent(direct.id)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(stripUndefined(updates)),
    });
    if (!resp.ok) {
      const data = await resp.json().catch(() => ({}));
      throw new Error(data?.error || 'Gagal memperbarui Direct Link.');
    }
    invalidatePublisherOverviewCache(direct.userId);
    return;
  }
  const resp = await fetch('/api/admin/action', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'toggle_direct_link', payload: { id: direct.id } }),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Gagal memperbarui Direct Link.');
  }
}

export async function deleteDirectLinkDoc(direct: DirectLink) {
  const headers = await getAdminAuthHeaders();
  const isOwner = auth.currentUser?.uid && direct.userId === auth.currentUser.uid;
  if (isOwner) {
    const resp = await fetch(`/api/publisher/direct-links/${encodeURIComponent(direct.id)}`, {
      method: 'DELETE',
      headers,
    });
    if (!resp.ok) {
      const data = await resp.json().catch(() => ({}));
      throw new Error(data?.error || 'Gagal menghapus Direct Link.');
    }
    invalidatePublisherOverviewCache(direct.userId);
    return;
  }
  const resp = await fetch('/api/admin/action', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'delete_direct_link', payload: { id: direct.id } }),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Gagal menghapus Direct Link.');
  }
}

export async function fetchUserClicks(userId: string, force = false): Promise<LinkClick[]> {
  const ov = await fetchPublisherOverview(userId, force);
  return Array.isArray(ov?.clicks) ? (ov.clicks as LinkClick[]) : [];
}

export async function createWebsiteDoc(
  userId: string,
  payload: {
    name: string;
    url: string;
    category?: string;
    verificationMethod: 'meta' | 'dns' | 'js' | 'api' | 'html_file';
    webhookUrl?: string;
    policyAccepted: boolean;
  }
): Promise<Website> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch('/api/publisher/websites', {
    method: 'POST',
    headers,
    body: JSON.stringify(stripUndefined(payload)),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.website) {
    throw new Error(data?.error || 'Gagal mendaftarkan website.');
  }
  invalidatePublisherOverviewCache(userId);
  return data.website as Website;
}

export async function updateWebsiteDoc(
  websiteId: string,
  updates: Partial<Pick<Website, 'name' | 'url' | 'domain' | 'category' | 'verificationMethod' | 'verificationStatus' | 'rejectionReason' | 'trackingEnabled' | 'webhookUrl'>>
): Promise<void> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch(`/api/publisher/websites/${encodeURIComponent(websiteId)}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(stripUndefined(updates)),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Gagal memperbarui website.');
  }
  invalidatePublisherOverviewCache(auth.currentUser?.uid);
}

export async function fetchUserWebsites(userId: string, force = false): Promise<Website[]> {
  const ov = await fetchPublisherOverview(userId, force);
  return Array.isArray(ov?.websites) ? (ov.websites as Website[]) : [];
}

export async function deleteWebsiteDoc(websiteId: string) {
  const headers = await getUserBearerHeaders();
  const resp = await fetch(`/api/publisher/websites/${encodeURIComponent(websiteId)}`, {
    method: 'DELETE',
    headers,
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Gagal menghapus website.');
  }
  invalidatePublisherOverviewCache(auth.currentUser?.uid);
}

export async function createAdSenseDoc(
  userId: string,
  payload: Omit<AdSenseIntegration, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<AdSenseIntegration> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch('/api/publisher/adsense', {
    method: 'POST',
    headers,
    body: JSON.stringify(stripUndefined(payload)),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.config) {
    throw new Error(data?.error || 'Gagal menyimpan konfigurasi AdSense.');
  }
  invalidatePublisherOverviewCache(userId);
  return data.config as AdSenseIntegration;
}

export async function fetchUserAdSense(userId: string, force = false): Promise<AdSenseIntegration[]> {
  const ov = await fetchPublisherOverview(userId, force);
  return Array.isArray(ov?.adsenseConfigs) ? (ov.adsenseConfigs as AdSenseIntegration[]) : [];
}

export async function toggleAdSenseStatus(item: AdSenseIntegration) {
  const headers = await getUserBearerHeaders();
  const resp = await fetch(`/api/publisher/adsense/${encodeURIComponent(item.id)}/toggle`, {
    method: 'PATCH',
    headers,
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Gagal mengubah status AdSense.');
  }
  invalidatePublisherOverviewCache(item.userId);
}

export async function deleteAdSenseDoc(id: string) {
  const headers = await getUserBearerHeaders();
  const resp = await fetch(`/api/publisher/adsense/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Gagal menghapus konfigurasi AdSense.');
  }
  invalidatePublisherOverviewCache(auth.currentUser?.uid);
}

export async function createAdCampaignDoc(
  advertiserId: string,
  payload: Omit<AdCampaign, 'id' | 'advertiserId' | 'spentBudget' | 'impressions' | 'validClicks' | 'status' | 'createdAt' | 'updatedAt'>,
  isAdminCreated = false
): Promise<AdCampaign> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch('/api/advertiser/campaigns', {
    method: 'POST',
    headers,
    body: JSON.stringify(
      stripUndefined({
        ...payload,
        biddingStrategy: payload.biddingStrategy || 'manual_cpc',
        cpcLastUpdatedAt: payload.cpcLastUpdatedAt || new Date().toISOString(),
        geoTargetingMode: payload.geoTargetingMode || 'all',
        geoTargetCountries: Array.isArray(payload.geoTargetCountries)
          ? payload.geoTargetCountries.slice(0, 250)
          : [],
        ...(isAdminCreated ? { status: 'active' } : {}),
      })
    ),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.campaign) {
    throw new Error(data?.error || 'Gagal membuat kampanye iklan.');
  }
  const campaign = data.campaign as AdCampaign;
  void upsertClientNotification({
    id: `cmp_created_${campaign.id}`,
    userId: advertiserId,
    type: 'campaign',
    title: isAdminCreated ? `Kampanye Aktif: ${campaign.name}` : `Kampanye Diajukan: ${campaign.name}`,
    message: isAdminCreated
      ? `Kampanye "${campaign.name}" telah aktif tayang dengan anggaran ${campaign.totalBudget} USD.`
      : `Kampanye "${campaign.name}" berhasil dikirim dan sedang menunggu peninjauan Admin sebelum tayang.`,
    roleContext: 'advertiser',
    category: 'campaign',
    targetTab: 'campaigns',
    relatedId: campaign.id,
    createdAt: campaign.createdAt,
  });
  return campaign;
}

export interface BulkCpcOptimizationItemInput {
  campaignId: string;
  bidRate?: number;
  percentageDelta?: number;
  pricingModel?: AdCampaign['pricingModel'];
  biddingStrategy?: AdCampaign['biddingStrategy'];
  maxBidCap?: number | null;
  clearMaxBidCap?: boolean;
  bidAdjustmentPct?: number;
}

export interface BulkCpcOptimizationItemResult {
  campaignId: string;
  campaignName?: string;
  ok: boolean;
  previousBidRate?: number;
  newBidRate?: number;
  pricingModel?: string;
  cpcLastUpdatedAt?: string;
  dbSaved?: boolean;
  healthStatus?: 'healthy' | 'stale';
  campaign?: AdCampaign;
  error?: string;
}

export interface BulkCpcOptimizationResponse {
  ok: boolean;
  partial?: boolean;
  total: number;
  succeededCount: number;
  failedCount: number;
  results: BulkCpcOptimizationItemResult[];
  updatedCampaigns: AdCampaign[];
  error?: string;
}

export async function updateAdCampaignDoc(
  campaignId: string,
  updates: Record<string, any>,
  opts?: { clearMaxBidCap?: boolean; syncedCampaign?: AdCampaign; optimizeCpc?: boolean }
): Promise<AdCampaign | null> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch(`/api/advertiser/campaigns/${encodeURIComponent(campaignId)}`, {
    method: 'PUT',
    headers,
    cache: 'no-store',
    body: JSON.stringify(
      stripUndefined({
        ...updates,
        ...(opts?.clearMaxBidCap ? { clearMaxBidCap: true } : {}),
        ...(opts?.optimizeCpc ? { optimizeCpc: true } : {}),
      })
    ),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal memperbarui kampanye iklan.');
  }
  return (data?.campaign as AdCampaign) || opts?.syncedCampaign || null;
}

export async function bulkOptimizeCampaignCpc(
  updates: BulkCpcOptimizationItemInput[],
  source: 'bulk_optimize_cpc' | 'manual' = 'bulk_optimize_cpc'
): Promise<BulkCpcOptimizationResponse> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch('/api/advertiser/campaigns/bulk-optimize-cpc', {
    method: 'POST',
    headers,
    cache: 'no-store',
    body: JSON.stringify({ updates, source }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err = new Error(data?.error || 'Gagal mengoptimalkan CPC kampanye.') as Error & {
      response?: BulkCpcOptimizationResponse;
    };
    if (data && Array.isArray(data.results)) {
      err.response = data as BulkCpcOptimizationResponse;
    }
    throw err;
  }
  return data as BulkCpcOptimizationResponse;
}

export async function fetchCampaignHealthAlerts(): Promise<{
  ok: boolean;
  thresholdDays: number;
  staleCount: number;
  items: Array<{
    campaignId: string;
    daysSince: number;
    isStale: boolean;
    cpcLastUpdatedAt: string | null;
    baselineIso: string | null;
    baselineSource: string;
    campaign: AdCampaign;
  }>;
} | null> {
  try {
    const headers = await getUserBearerHeaders();
    if (!headers.Authorization) return null;
    const resp = await fetch('/api/advertiser/campaigns/health-alerts', {
      headers,
      cache: 'no-store',
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  }
}

export async function deleteAdCampaignDoc(campaignId: string): Promise<void> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch(`/api/advertiser/campaigns/${encodeURIComponent(campaignId)}`, {
    method: 'DELETE',
    headers,
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Gagal menghapus kampanye iklan.');
  }
}

export async function fetchUserCampaigns(_advertiserId: string): Promise<AdCampaign[]> {
  try {
    const headers = await getUserBearerHeaders();
    if (!headers.Authorization) return [];
    const resp = await fetch('/api/advertiser/campaigns', {
      headers,
      cache: 'no-store',
    });
    if (!resp.ok) return [];
    const data = await resp.json();
    const list: AdCampaign[] = Array.isArray(data?.items) ? data.items : [];
    return list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  } catch {
    return [];
  }
}

export function mergeKycVerificationRecords(
  prev: IdentityVerification | undefined,
  next: IdentityVerification
): IdentityVerification {
  if (!prev) return next;
  const prevUpdated = String(prev.updatedAt || prev.createdAt || '');
  const nextUpdated = String(next.updatedAt || next.createdAt || '');
  const nextIsAdminOverride = next.reviewedByType === 'admin' && prev.reviewedByType !== 'admin';
  const prevIsAdminOverride = prev.reviewedByType === 'admin' && next.reviewedByType !== 'admin';
  const preferNextDecision = nextIsAdminOverride || (!prevIsAdminOverride && nextUpdated >= prevUpdated);

  const primary = preferNextDecision ? next : prev;
  const secondary = preferNextDecision ? prev : next;

  return {
    ...secondary,
    ...primary,
    id: prev.id || next.id,
    userId: prev.userId || next.userId,
    createdAt: prev.createdAt || next.createdAt,
    ktpImageUrl: primary.ktpImageUrl || secondary.ktpImageUrl || '',
    selfieImageUrl: primary.selfieImageUrl || secondary.selfieImageUrl || '',
    ktpImageData: primary.ktpImageData || secondary.ktpImageData || undefined,
    selfieImageData: primary.selfieImageData || secondary.selfieImageData || undefined,
    reviewNote: primary.reviewNote || secondary.reviewNote || undefined,
    systemDetectedSummary: primary.systemDetectedSummary || secondary.systemDetectedSummary || undefined,
    updatedAt: nextUpdated >= prevUpdated ? next.updatedAt : prev.updatedAt,
  };
}

export async function fetchUserIdentityVerifications(_userId: string): Promise<IdentityVerification[]> {
  try {
    const headers = await getUserBearerHeaders();
    if (!headers.Authorization) return [];
    const resp = await fetch('/api/kyc/my-requests', {
      headers,
      cache: 'no-store',
    });
    if (!resp.ok) return [];
    const data = await resp.json();
    const items: IdentityVerification[] = Array.isArray(data?.items) ? data.items : [];
    return items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  } catch {
    return [];
  }
}

export async function syncIdentityVerificationResultToFirestore(
  userId: string,
  verification: IdentityVerification,
  _userPatch: Partial<UserProfile>,
  _options?: { alreadySyncedToFirestore?: boolean }
): Promise<void> {
  const now = new Date().toISOString();
  if (verification.status === 'approved' || verification.status === 'rejected') {
    const notifId = `kyc_${verification.id}_${verification.status}`;
    await upsertClientNotification({
      id: notifId,
      userId,
      type: verification.status === 'approved' ? 'system' : 'warning',
      title:
        verification.status === 'approved'
          ? 'Verifikasi Identitas Disetujui — Badge Publisher Aktif'
          : 'Verifikasi Identitas Ditolak',
      message:
        verification.reviewNote ||
        (verification.status === 'approved'
          ? 'Identitas KTP & wajah Anda telah terverifikasi. Badge Terverifikasi kini aktif dan penarikan dana dapat dilakukan.'
          : 'Verifikasi identitas ditolak. Silakan ulangi foto KTP & scan wajah dengan jelas.'),
      roleContext: 'publisher',
      category: 'kyc',
      targetTab: 'identity_verification',
      relatedId: verification.id,
      createdAt: now,
    }).catch(() => {});
  }

  await writeAuditLog(
    userId,
    'publisher',
    `KYC_SUBMITTED_${verification.status.toUpperCase()}`,
    'identity_verification',
    verification.id,
    `by=${verification.reviewedByType} score=${verification.systemScore ?? 0}`
  ).catch(() => {});
  invalidatePublisherOverviewCache(userId);
}

export async function adminReviewIdentityVerificationDoc(
  verification: IdentityVerification,
  decision: 'approved' | 'rejected',
  _adminUid: string,
  note: string
): Promise<void> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/admin/action', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: decision === 'approved' ? 'kyc_approve' : 'kyc_reject',
      payload: {
        id: verification.id,
        note: note.trim(),
        verification,
      },
    }),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Gagal memproses peninjauan KYC.');
  }
}

export async function createWithdrawalDoc(
  userId: string,
  payload: { amountUsd: number; amountIdr: number; method: string; accountName: string; accountNumber: string }
): Promise<Withdrawal> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch('/api/publisher/withdrawals', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      amount: payload.amountUsd,
      amountIdr: payload.amountIdr,
      method: payload.method,
      accountName: payload.accountName,
      accountNumber: payload.accountNumber,
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.withdrawal) {
    throw new Error(data?.error || 'Gagal mengajukan penarikan dana.');
  }
  invalidatePublisherOverviewCache(userId);
  return data.withdrawal as Withdrawal;
}

export async function fetchUserWithdrawals(userId: string, force = false): Promise<Withdrawal[]> {
  const ov = await fetchPublisherOverview(userId, force);
  return Array.isArray(ov?.withdrawals) ? (ov.withdrawals as Withdrawal[]) : [];
}

export async function createAdvertiserTopupDoc(
  _userId: string,
  payload: {
    id?: string;
    amountIdr: number;
    amountUsd: number;
    method: TopupMethod;
    channel: string;
    paymentCode?: string;
  }
): Promise<AdvertiserTopup> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch('/api/advertiser/topups', {
    method: 'POST',
    headers,
    body: JSON.stringify(stripUndefined(payload)),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.topup) {
    throw new Error(data?.error || 'Gagal membuat invoice top up.');
  }
  return data.topup as AdvertiserTopup;
}

export async function confirmAdvertiserTopupPaymentDoc(topupId: string, referenceCode: string) {
  const headers = await getUserBearerHeaders();
  const resp = await fetch(`/api/advertiser/topups/${encodeURIComponent(topupId)}/confirm`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ referenceCode: referenceCode.trim().slice(0, 160) }),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Gagal mengonfirmasi pembayaran top up.');
  }
}

export async function fetchUserTopups(_userId: string): Promise<AdvertiserTopup[]> {
  const headers = await getUserBearerHeaders();
  if (!headers.Authorization) return [];
  const resp = await fetch('/api/advertiser/topups', { headers, cache: 'no-store' });
  if (!resp.ok) return [];
  const data = await resp.json().catch(() => ({}));
  const items: AdvertiserTopup[] = Array.isArray(data?.items) ? data.items : [];
  return items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export async function createApiKeyDoc(userId: string, name: string): Promise<{ apiKey: ApiKey; rawKey: string; rawSecret: string }> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch('/api/publisher/api-keys', {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: name || 'Default Integration Key' }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.apiKey) {
    throw new Error(data?.error || 'Gagal membuat API Key.');
  }
  invalidatePublisherOverviewCache(userId);
  return {
    apiKey: data.apiKey as ApiKey,
    rawKey: String(data.rawKey || ''),
    rawSecret: String(data.rawSecret || ''),
  };
}

export async function fetchUserApiKeys(userId: string): Promise<ApiKey[]> {
  const headers = await getUserBearerHeaders();
  if (!headers.Authorization) return [];
  const resp = await fetch('/api/publisher/api-keys', { headers, cache: 'no-store' });
  if (!resp.ok) {
    const ov = await fetchPublisherOverview(userId);
    return Array.isArray(ov?.apiKeys) ? (ov.apiKeys as ApiKey[]) : [];
  }
  const data = await resp.json().catch(() => ({}));
  return Array.isArray(data?.items) ? (data.items as ApiKey[]) : [];
}

export async function revokeApiKeyDoc(keyId: string) {
  const headers = await getUserBearerHeaders();
  const resp = await fetch(`/api/publisher/api-keys/${encodeURIComponent(keyId)}`, {
    method: 'DELETE',
    headers,
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Gagal mencabut API Key.');
  }
  invalidatePublisherOverviewCache(auth.currentUser?.uid);
}

export async function upsertClientNotification(input: {
  id?: string;
  userId: string;
  type: NotificationItem['type'];
  title: string;
  message: string;
  createdAt?: string;
  roleContext?: NotificationRoleContext;
  category?: string;
  targetTab?: string;
  relatedId?: string;
  emitRealtime?: boolean;
}): Promise<NotificationItem | null> {
  const headers = await getUserBearerHeaders();
  const now = input.createdAt || new Date().toISOString();
  const safeId = (input.id || generateId('ntf')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);

  if (headers.Authorization) {
    try {
      const resp = await fetch('/api/notifications', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          id: safeId,
          type: input.type,
          title: input.title,
          message: input.message,
          createdAt: now,
          roleContext: input.roleContext,
          category: input.category,
          targetTab: input.targetTab,
          relatedId: input.relatedId,
          emitRealtime: input.emitRealtime,
        }),
      });
      if (resp.ok) {
        const data = await resp.json().catch(() => null);
        if (data?.item) return data.item as NotificationItem;
      }
    } catch {
      // non-fatal
    }
  }

  return {
    id: safeId,
    userId: input.userId,
    type: input.type,
    title: input.title,
    message: input.message,
    isRead: false,
    createdAt: now,
    ...(input.roleContext ? { roleContext: input.roleContext } : {}),
    ...(input.category ? { category: input.category } : {}),
    ...(input.targetTab ? { targetTab: input.targetTab } : {}),
    ...(input.relatedId ? { relatedId: input.relatedId } : {}),
  };
}

export async function markNotificationsRead(
  _userId: string,
  items: NotificationItem[],
  roleContext?: 'publisher' | 'advertiser'
): Promise<{ markedIds: string[]; readAt: string }> {
  const ids = items.map((i) => i.id).filter(Boolean);
  const now = new Date().toISOString();
  if (ids.length === 0) return { markedIds: [], readAt: now };
  const headers = await getUserBearerHeaders();
  if (headers.Authorization) {
    await fetch('/api/notifications/read', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ids,
        ...(roleContext ? { roleContext } : {}),
      }),
    }).catch(() => null);
  }
  return { markedIds: ids, readAt: now };
}

export async function markAllNotificationsRead(
  _userId: string,
  items: NotificationItem[],
  roleContext?: 'publisher' | 'advertiser'
): Promise<{ markedIds: string[]; readAt: string }> {
  const ids = items.map((i) => i.id).filter(Boolean);
  const now = new Date().toISOString();
  const headers = await getUserBearerHeaders();
  if (headers.Authorization) {
    await fetch('/api/notifications/read-all', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ids,
        ...(roleContext ? { roleContext } : {}),
      }),
    }).catch(() => null);
  }
  return { markedIds: ids, readAt: now };
}

export async function fetchUserNotifications(
  _userId: string,
  roleContext?: 'publisher' | 'advertiser'
): Promise<NotificationItem[]> {
  const headers = await getUserBearerHeaders();
  if (!headers.Authorization) return [];
  const queryRole = roleContext ? `?roleContext=${encodeURIComponent(roleContext)}` : '';
  try {
    const resp = await fetch(`/api/notifications${queryRole}`, {
      headers,
      cache: 'no-store',
    });
    if (!resp.ok) return [];
    const data = await resp.json().catch(() => null);
    const items: NotificationItem[] = Array.isArray(data?.items) ? data.items : [];
    return items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  } catch {
    return [];
  }
}

export async function uploadSupportAttachment(
  file: File,
  extraHeaders?: Record<string, string>
): Promise<SupportAttachment> {
  if (file.size > 3 * 1024 * 1024) {
    throw new Error('Ukuran lampiran maksimal 3 MB.');
  }
  const fileData = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file lampiran.'));
    reader.readAsDataURL(file);
  });
  const baseHeaders = await getUserBearerHeaders();
  const headers = { ...baseHeaders, ...(extraHeaders || {}) };
  const resp = await fetch('/api/support/upload-attachment', {
    method: 'POST',
    headers,
    body: JSON.stringify({ fileName: file.name, fileData }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.attachment) {
    throw new Error(data?.error || 'Gagal mengunggah lampiran.');
  }
  const att = data.attachment;
  return {
    id: String(att.id || ''),
    name: String(att.name || file.name),
    url: String(att.url || ''),
    mimeType: String(att.mimeType || file.type || 'application/octet-stream'),
    size: Number(att.size ?? file.size ?? 0),
    sizeBytes: Number(att.sizeBytes ?? att.size ?? file.size ?? 0),
  };
}

export async function createSupportTicketDoc(
  _userId: string,
  payload: {
    subject: string;
    category: string;
    message: string;
    priority?: SupportTicket['priority'];
    attachments?: SupportAttachment[];
  }
): Promise<SupportTicket> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch('/api/support/tickets', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      id: generateId('tkt'),
      subject: payload.subject,
      category: payload.category,
      ...(payload.priority ? { priority: payload.priority } : {}),
      ...(Array.isArray(payload.attachments) && payload.attachments.length > 0
        ? { attachments: payload.attachments }
        : {}),
      message: payload.message,
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.ticket) {
    throw new Error(data?.error || 'Gagal mengirim tiket bantuan.');
  }
  return data.ticket as SupportTicket;
}

export async function fetchUserTickets(_userId: string): Promise<SupportTicket[]> {
  const headers = await getUserBearerHeaders();
  if (!headers.Authorization) return [];
  const resp = await fetch('/api/support/tickets', {
    headers,
    cache: 'no-store',
  });
  if (!resp.ok) return [];
  const data = await resp.json().catch(() => null);
  const tickets: SupportTicket[] = Array.isArray(data?.tickets) ? data.tickets : [];
  return tickets.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export async function fetchAdminSupportTickets(adminToken?: string): Promise<SupportTicket[]> {
  const headers = await getAdminAuthHeaders();
  if (adminToken) headers['x-admin-token'] = adminToken;
  const resp = await fetch('/api/admin/support/tickets', { headers, cache: 'no-store' });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Gagal memuat tiket bantuan Admin.');
  return Array.isArray(data?.tickets) ? (data.tickets as SupportTicket[]) : [];
}

export async function updateSupportTicketStatus(
  ticketId: string,
  status: SupportTicketStatus,
  opts?: {
    isAdmin?: boolean;
    adminToken?: string;
    priority?: string;
    assignedTo?: string;
    internalNotes?: string;
    ticketSnapshot?: SupportTicket;
  }
): Promise<SupportTicket> {
  const headers = opts?.isAdmin ? await getAdminAuthHeaders() : await getUserBearerHeaders();
  if (opts?.adminToken) headers['x-admin-token'] = opts.adminToken;
  const resp = await fetch(`/api/support/tickets/${encodeURIComponent(ticketId)}/status`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      status,
      ...(opts?.priority !== undefined ? { priority: opts.priority } : {}),
      ...(opts?.assignedTo !== undefined ? { assignedTo: opts.assignedTo } : {}),
      ...(opts?.internalNotes !== undefined ? { internalNotes: opts.internalNotes } : {}),
      ...(opts?.ticketSnapshot !== undefined ? { ticketSnapshot: opts.ticketSnapshot } : {}),
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.ticket) {
    throw new Error(data?.error || 'Gagal memperbarui status tiket.');
  }
  return data.ticket as SupportTicket;
}

export async function replyUserSupportTicket(
  ticketId: string,
  message: string,
  attachments: SupportAttachment[] = []
): Promise<{ ticket: SupportTicket; message: any }> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch(`/api/support/tickets/${encodeURIComponent(ticketId)}/user-reply`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ message, attachments }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.ticket) {
    throw new Error(data?.error || 'Gagal mengirim balasan tiket.');
  }
  return { ticket: data.ticket as SupportTicket, message: data.message };
}

// --- INDEPENDENT REAL-TIME LIVE CHAT API ---
export async function fetchUserLiveChatSessions(): Promise<{
  sessions: LiveChatSession[];
  adminOnline: boolean;
}> {
  const headers = await getUserBearerHeaders();
  if (!headers.Authorization) return { sessions: [], adminOnline: false };
  const resp = await fetch('/api/live-chat/sessions', { headers, cache: 'no-store' });
  if (!resp.ok) return { sessions: [], adminOnline: false };
  const data = await resp.json().catch(() => ({}));
  return {
    sessions: Array.isArray(data?.sessions) ? (data.sessions as LiveChatSession[]) : [],
    adminOnline: Boolean(data?.adminOnline),
  };
}

export async function createUserLiveChatSession(
  message: string,
  attachments: SupportAttachment[] = []
): Promise<{ session: LiveChatSession; message?: LiveChatChatMessage }> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch('/api/live-chat/sessions', {
    method: 'POST',
    headers,
    body: JSON.stringify({ message, attachments }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.session) {
    throw new Error(data?.error || 'Gagal memulai sesi Live Chat.');
  }
  return {
    session: data.session as LiveChatSession,
    message: data.message as LiveChatChatMessage | undefined,
  };
}

export async function fetchUserLiveChatMessages(sessionId: string): Promise<{
  session: LiveChatSession;
  messages: LiveChatChatMessage[];
}> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch(`/api/live-chat/sessions/${encodeURIComponent(sessionId)}/messages`, {
    headers,
    cache: 'no-store',
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.session) {
    throw new Error(data?.error || 'Gagal memuat riwayat Live Chat.');
  }
  return {
    session: data.session as LiveChatSession,
    messages: Array.isArray(data.messages) ? (data.messages as LiveChatChatMessage[]) : [],
  };
}

export async function sendUserLiveChatMessage(
  sessionId: string,
  message: string,
  attachments: SupportAttachment[] = []
): Promise<{ session: LiveChatSession; message: LiveChatChatMessage }> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch(`/api/live-chat/sessions/${encodeURIComponent(sessionId)}/messages`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ message, attachments }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.message) {
    throw new Error(data?.error || 'Gagal mengirim pesan Live Chat.');
  }
  return {
    session: data.session as LiveChatSession,
    message: data.message as LiveChatChatMessage,
  };
}

export async function markUserLiveChatRead(sessionId: string): Promise<void> {
  const headers = await getUserBearerHeaders();
  if (!headers.Authorization) return;
  await fetch(`/api/live-chat/sessions/${encodeURIComponent(sessionId)}/read`, {
    method: 'POST',
    headers,
  }).catch(() => {});
}

export async function closeUserLiveChatSession(sessionId: string): Promise<LiveChatSession> {
  const headers = await getUserBearerHeaders();
  const resp = await fetch(`/api/live-chat/sessions/${encodeURIComponent(sessionId)}/close`, {
    method: 'POST',
    headers,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.session) {
    throw new Error(data?.error || 'Gagal mengakhiri sesi Live Chat.');
  }
  return data.session as LiveChatSession;
}

export async function fetchAdminLiveChatSessions(
  status = 'all',
  adminToken?: string
): Promise<{ sessions: LiveChatSession[]; adminOnline: boolean }> {
  const headers = await getAdminAuthHeaders();
  if (adminToken) headers['x-admin-token'] = adminToken;
  const resp = await fetch(`/api/admin/live-chat/sessions?status=${encodeURIComponent(status)}`, {
    headers,
    cache: 'no-store',
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Gagal memuat sesi Live Chat.');
  return {
    sessions: Array.isArray(data?.sessions) ? (data.sessions as LiveChatSession[]) : [],
    adminOnline: Boolean(data?.adminOnline),
  };
}

export async function fetchAdminLiveChatMessages(
  sessionId: string,
  adminToken?: string
): Promise<{ session: LiveChatSession; messages: LiveChatChatMessage[] }> {
  const headers = await getAdminAuthHeaders();
  if (adminToken) headers['x-admin-token'] = adminToken;
  const resp = await fetch(`/api/admin/live-chat/sessions/${encodeURIComponent(sessionId)}/messages`, {
    headers,
    cache: 'no-store',
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.session) {
    throw new Error(data?.error || 'Gagal memuat pesan Live Chat.');
  }
  return {
    session: data.session as LiveChatSession,
    messages: Array.isArray(data.messages) ? (data.messages as LiveChatChatMessage[]) : [],
  };
}

export async function sendAdminLiveChatMessage(
  sessionId: string,
  message: string,
  attachments: SupportAttachment[] = [],
  adminToken?: string
): Promise<{ session: LiveChatSession; message: LiveChatChatMessage }> {
  const headers = await getAdminAuthHeaders();
  if (adminToken) headers['x-admin-token'] = adminToken;
  const resp = await fetch(`/api/admin/live-chat/sessions/${encodeURIComponent(sessionId)}/messages`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ message, attachments }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.message) {
    throw new Error(data?.error || 'Gagal mengirim pesan Live Chat Admin.');
  }
  return {
    session: data.session as LiveChatSession,
    message: data.message as LiveChatChatMessage,
  };
}

export async function updateAdminLiveChatSession(
  sessionId: string,
  payload: { status?: 'waiting' | 'active' | 'closed'; takeover?: boolean },
  adminToken?: string
): Promise<LiveChatSession> {
  const headers = await getAdminAuthHeaders();
  if (adminToken) headers['x-admin-token'] = adminToken;
  const resp = await fetch(`/api/admin/live-chat/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.session) {
    throw new Error(data?.error || 'Gagal memperbarui sesi Live Chat.');
  }
  return data.session as LiveChatSession;
}

export async function markAdminLiveChatRead(sessionId: string, adminToken?: string): Promise<void> {
  const headers = await getAdminAuthHeaders();
  if (adminToken) headers['x-admin-token'] = adminToken;
  await fetch(`/api/admin/live-chat/sessions/${encodeURIComponent(sessionId)}/read`, {
    method: 'POST',
    headers,
  }).catch(() => {});
}

export async function writeAuditLog(
  _actorId: string,
  actorRole: string,
  action: string,
  targetType: string,
  targetId: string,
  details = ''
) {
  try {
    const headers = await getAdminAuthHeaders();
    if (!headers.Authorization && !headers['x-admin-token']) return;
    await fetch('/api/audit-logs', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        actorRole,
        action,
        targetType,
        targetId,
        details: details.slice(0, 950),
      }),
    });
  } catch {
    // non-fatal audit failure
  }
}

export async function adminFetchAllData() {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/admin/summary', { headers, cache: 'no-store' });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal memuat data Admin Panel dari database.');
  }
  return {
    users: (Array.isArray(data.users) ? data.users : []) as UserProfile[],
    shortLinks: (Array.isArray(data.shortLinks) ? data.shortLinks : []) as ShortLink[],
    directLinks: (Array.isArray(data.directLinks) ? data.directLinks : []) as DirectLink[],
    websites: (Array.isArray(data.websites) ? data.websites : []) as Website[],
    adsenseConfigs: (Array.isArray(data.adsenseConfigs) ? data.adsenseConfigs : []) as AdSenseIntegration[],
    campaigns: (Array.isArray(data.campaigns) ? data.campaigns : []) as AdCampaign[],
    withdrawals: (Array.isArray(data.withdrawals) ? data.withdrawals : []) as Withdrawal[],
    topups: (Array.isArray(data.topups) ? data.topups : []) as AdvertiserTopup[],
    clicks: (Array.isArray(data.clicks) ? data.clicks : []) as LinkClick[],
    tickets: (Array.isArray(data.tickets) ? data.tickets : []) as SupportTicket[],
    auditLogs: (Array.isArray(data.auditLogs) ? data.auditLogs : []) as AuditLog[],
    identityVerifications: (Array.isArray(data.identityVerifications) ? data.identityVerifications : []) as IdentityVerification[],
    cpmRates: (Array.isArray(data.cpmRates) ? data.cpmRates : DEFAULT_CPM_RATES) as CountryCpmRate[],
    settings: { ...DEFAULT_PLATFORM_SETTINGS, ...(data.settings || {}) } as PlatformSettings,
  };
}

export function normalizeGlobalWebsiteThemeStatePayload(raw: any): GlobalWebsiteThemeState {
  const catalog = normalizeWebsiteThemesCatalog(raw?.themes);
  const defaultId = resolveWebsiteThemeId(raw?.defaultThemeId || DEFAULT_THEME_ID);
  const resolvedDefaultId = catalog.some((t) => t.id === defaultId) ? defaultId : DEFAULT_THEME_ID;
  const candidateActive = resolveWebsiteThemeId(raw?.activeThemeId || resolvedDefaultId);
  const matchedActive = catalog.find((t) => t.id === candidateActive);
  const activeThemeId = matchedActive && matchedActive.enabled !== false ? matchedActive.id : resolvedDefaultId;
  return {
    activeThemeId,
    defaultThemeId: resolvedDefaultId,
    customOverrides: raw?.customOverrides && typeof raw.customOverrides === 'object' ? raw.customOverrides : {},
    themes: catalog.map((t) => ({ ...t, isDefault: t.id === resolvedDefaultId })),
    updatedBy: String(raw?.updatedBy || ''),
    updatedAt: String(raw?.updatedAt || new Date().toISOString()),
  };
}

export async function fetchGlobalWebsiteThemeState(opts?: {
  adminView?: boolean;
}): Promise<GlobalWebsiteThemeState> {
  try {
    if (opts?.adminView) {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/themes', { headers, cache: 'no-store' });
      if (resp.ok) {
        const json = await resp.json();
        return normalizeGlobalWebsiteThemeStatePayload(json);
      }
    }
    const resp = await fetch('/api/public/theme', { cache: 'no-store' });
    if (resp.ok) {
      const json = await resp.json();
      return normalizeGlobalWebsiteThemeStatePayload(json);
    }
  } catch {
    // fallback to built-in catalog
  }
  return normalizeGlobalWebsiteThemeStatePayload({});
}

export async function uploadWebsiteThemeThumbnailApi(
  imageData: string
): Promise<{ thumbnailUrl: string; thumbnailDataUrl?: string }> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/admin/themes/thumbnail', {
    method: 'POST',
    headers,
    body: JSON.stringify({ imageData }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal mengunggah thumbnail tema.');
  }
  return {
    thumbnailUrl: String(data.thumbnailUrl || ''),
    thumbnailDataUrl: data.thumbnailDataUrl ? String(data.thumbnailDataUrl) : undefined,
  };
}

export async function applyGlobalWebsiteThemeApi(
  themeId: string,
  opts?: { preserveOverrides?: boolean }
): Promise<GlobalWebsiteThemeState> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch(`/api/admin/themes/${encodeURIComponent(themeId)}/apply`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ preserveOverrides: Boolean(opts?.preserveOverrides) }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal menerapkan model tema.');
  }
  return normalizeGlobalWebsiteThemeStatePayload(data.state);
}

export async function saveCustomThemeOverridesApi(
  action: 'save' | 'reset_overrides' | 'restore_default',
  overrides?: Partial<ThemeDesignTokens>
): Promise<GlobalWebsiteThemeState> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/admin/themes/active/customize', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ action, overrides }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal menyimpan pengaturan tema.');
  }
  return normalizeGlobalWebsiteThemeStatePayload(data.state);
}

export async function createWebsiteThemeApi(payload: {
  name: string;
  description?: string;
  category?: WebsiteTheme['category'];
  thumbnailUrl?: string;
  thumbnailDataUrl?: string;
  tokens?: Partial<ThemeDesignTokens>;
  duplicateFromId?: string;
  enabled?: boolean;
}): Promise<{ theme: WebsiteTheme; state: GlobalWebsiteThemeState }> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/admin/themes', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal membuat tema baru.');
  }
  const state = normalizeGlobalWebsiteThemeStatePayload(data.state);
  const found = state.themes.find((t) => t.id === data.theme?.id) || (data.theme as WebsiteTheme);
  return { theme: found, state };
}

export async function updateWebsiteThemeApi(
  themeId: string,
  patch: Partial<{
    name: string;
    description: string;
    category: WebsiteTheme['category'];
    thumbnailUrl: string;
    thumbnailDataUrl: string;
    enabled: boolean;
    tokens: ThemeDesignTokens;
  }>
): Promise<{ theme: WebsiteTheme; state: GlobalWebsiteThemeState }> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch(`/api/admin/themes/${encodeURIComponent(themeId)}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(patch),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal memperbarui tema.');
  }
  const state = normalizeGlobalWebsiteThemeStatePayload(data.state);
  const found = state.themes.find((t) => t.id === data.theme?.id) || (data.theme as WebsiteTheme);
  return { theme: found, state };
}

export async function setDefaultWebsiteThemeApi(
  themeId: string
): Promise<GlobalWebsiteThemeState> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch(`/api/admin/themes/${encodeURIComponent(themeId)}/set-default`, {
    method: 'POST',
    headers,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal mengatur tema default.');
  }
  return normalizeGlobalWebsiteThemeStatePayload(data.state);
}

export async function deleteWebsiteThemeApi(
  themeId: string
): Promise<GlobalWebsiteThemeState> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch(`/api/admin/themes/${encodeURIComponent(themeId)}`, {
    method: 'DELETE',
    headers,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal menghapus tema.');
  }
  return normalizeGlobalWebsiteThemeStatePayload(data.state);
}

export async function fetchAdminRevenueReconciliation(limit = 30): Promise<RevenueReconciliationReport | null> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch(`/api/admin/revenue/reconciliation?limit=${encodeURIComponent(String(limit))}`, {
    headers,
    cache: 'no-store',
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal memuat laporan rekonsiliasi pendapatan.');
  }
  return (data?.report || null) as RevenueReconciliationReport | null;
}

export async function triggerAdminDailySettle(batchDate?: string): Promise<any> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/admin/revenue/daily-settle', {
    method: 'POST',
    headers,
    body: JSON.stringify(batchDate ? { batchDate } : {}),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal menjalankan settlement harian.');
  }
  return data?.result || data;
}

export async function resolveAdminRevenueValidation(
  id: string,
  decision: 'validated' | 'rejected' | 'reversed',
  reason = ''
): Promise<any> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch(`/api/admin/revenue/validations/${encodeURIComponent(id)}/resolve`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ decision, reason }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal memproses validasi escrow pendapatan.');
  }
  return data;
}

export async function fetchAdminPostgresErrors(limit = 50): Promise<any[]> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch(`/api/admin/postgres-errors?limit=${encodeURIComponent(String(limit))}`, {
    headers,
    cache: 'no-store',
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) return [];
  return Array.isArray(data?.items) ? data.items : [];
}

export async function fetchAdminAdPipelineLogs(limit = 80): Promise<any[]> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch(`/api/admin/ad-pipeline-logs?limit=${encodeURIComponent(String(limit))}`, {
    headers,
    cache: 'no-store',
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) return [];
  return Array.isArray(data?.items) ? data.items : [];
}

