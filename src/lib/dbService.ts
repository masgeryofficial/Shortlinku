import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import bcrypt from 'bcryptjs';
import {
  AdCampaign,
  AdSenseIntegration,
  AdvertiserTopup,
  ApiKey,
  Article,
  AuditLog,
  CountryCpmRate,
  DeletionStatus,
  DirectLink,
  GlobalWebsiteThemeState,
  HelpArticle,
  IdentityVerification,
  LinkClick,
  NotificationItem,
  NotificationRoleContext,
  PlatformSettings,
  ShortLink,
  SupportTicket,
  ThemeDesignTokens,
  TopupMethod,
  UserPrivate,
  UserProfile,
  Website,
  WebsiteTheme,
  Withdrawal,
} from '../types';
import {
  ADMIN_EMAIL,
  DEFAULT_CPM_RATES,
  DEFAULT_PLATFORM_SETTINGS,
  generateId,
  generateShortCode,
} from './defaults';
import {
  DEFAULT_THEME_ID,
  normalizeWebsiteThemesCatalog,
  resolveWebsiteThemeId,
} from './themePresets';
import { SEEDED_ARTICLES } from './articleSeeds';
import { SEEDED_HELP_ARTICLES } from './helpCenterSeeds';
import { auth, db, handleFirestoreError, isFirestoreQuotaError, OperationType } from './firebase';

let firestoreQuotaDegraded = false;
const quotaListeners = new Set<(degraded: boolean) => void>();

export function isFirestoreQuotaDegraded(): boolean {
  return firestoreQuotaDegraded;
}

export function markFirestoreQuotaDegraded(): void {
  if (firestoreQuotaDegraded) return;
  firestoreQuotaDegraded = true;
  for (const listener of quotaListeners) {
    try {
      listener(true);
    } catch {
      // ignore listener error
    }
  }
}

export function onFirestoreQuotaDegraded(cb: (degraded: boolean) => void): () => void {
  quotaListeners.add(cb);
  return () => {
    quotaListeners.delete(cb);
  };
}

const USER_SNAPSHOT_PREFIX = 'shortlinku_user_snapshot_v1_';

function readLocalUserSnapshot(uid: string): { profile: UserProfile; privateInfo: UserPrivate } | null {
  try {
    const raw = localStorage.getItem(`${USER_SNAPSHOT_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.profile?.uid === uid && parsed?.privateInfo?.uid === uid) {
      return { profile: parsed.profile as UserProfile, privateInfo: parsed.privateInfo as UserPrivate };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeLocalUserSnapshot(uid: string, profile: UserProfile, privateInfo: UserPrivate): void {
  try {
    localStorage.setItem(
      `${USER_SNAPSHOT_PREFIX}${uid}`,
      JSON.stringify({ profile, privateInfo, cachedAt: Date.now() })
    );
  } catch {
    // ignore storage quota errors
  }
}

async function fetchServerFallbackProfile(
  firebaseUser: User,
  opts?: { fullName?: string; username?: string; phone?: string; country?: string; role?: 'publisher' | 'advertiser' | 'both'; referredBy?: string }
): Promise<{ profile: UserProfile; privateInfo: UserPrivate } | null> {
  try {
    const idToken = await firebaseUser.getIdToken();
    if (idToken) {
      const resp = await fetch('/api/user/cached-profile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ opts: opts || {} }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.profile && data?.privateInfo) {
          return {
            profile: data.profile as UserProfile,
            privateInfo: data.privateInfo as UserPrivate,
          };
        }
      }
    }
  } catch {
    // ignore network error and fall back to localStorage
  }
  return readLocalUserSnapshot(firebaseUser.uid);
}

let cachedSettingsEntry: { value: PlatformSettings; expiresAt: number } | null = null;
let cachedRatesEntry: { value: CountryCpmRate[]; expiresAt: number } | null = null;
const cachedArticlesByMode = new Map<boolean, { value: Article[]; expiresAt: number }>();
const cachedHelpArticlesByMode = new Map<boolean, { value: HelpArticle[]; expiresAt: number }>();

export async function ensurePlatformSeeds(isAdminUser: boolean) {
  if (firestoreQuotaDegraded) return;
  try {
    if (sessionStorage.getItem('shortlinku_seeds_checked_v1') === '1') {
      return;
    }
  } catch {
    // ignore sessionStorage unavailable
  }
  try {
    const settingsRef = doc(db, 'admin_settings', 'public');
    const settingsSnap = await getDoc(settingsRef);
    if (!settingsSnap.exists() && isAdminUser) {
      await setDoc(settingsRef, {
        ...DEFAULT_PLATFORM_SETTINGS,
        updatedAt: new Date().toISOString(),
      });
    }
    if (isAdminUser) {
      const ratesSnap = await getDocs(collection(db, 'country_cpm_rates'));
      if (ratesSnap.empty) {
        const batch = writeBatch(db);
        for (const r of DEFAULT_CPM_RATES) {
          batch.set(doc(db, 'country_cpm_rates', r.countryCode), {
            ...r,
            updatedAt: new Date().toISOString(),
          });
        }
        await batch.commit();
      }
    }
    try {
      sessionStorage.setItem('shortlinku_seeds_checked_v1', '1');
    } catch {
      // ignore
    }
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      markFirestoreQuotaDegraded();
    }
    console.warn('Seed check skipped or unauthorized:', err);
  }
}

export async function getPlatformSettings(opts?: { force?: boolean }): Promise<PlatformSettings> {
  const now = Date.now();
  if (!opts?.force && cachedSettingsEntry && now < cachedSettingsEntry.expiresAt) {
    return cachedSettingsEntry.value;
  }

  let fsSettings: Partial<PlatformSettings> | null = null;
  let srvSettings: Partial<PlatformSettings> | null = null;
  if (!firestoreQuotaDegraded) {
    try {
      const snap = await getDoc(doc(db, 'admin_settings', 'public'));
      if (snap.exists()) {
        fsSettings = snap.data() as Partial<PlatformSettings>;
      }
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        markFirestoreQuotaDegraded();
      }
      fsSettings = null;
    }
  }
  try {
    const resp = await fetch('/api/public/stats', { cache: 'no-store' });
    if (resp.ok) {
      const data = await resp.json();
      if (data?.settings && typeof data.settings === 'object') {
        srvSettings = data.settings as Partial<PlatformSettings>;
      }
    }
  } catch {
    srvSettings = null;
  }

  let resolved: PlatformSettings;
  if (fsSettings && srvSettings) {
    const fsTime = String(fsSettings.updatedAt || '');
    const srvTime = String(srvSettings.updatedAt || '');
    const newer = srvTime > fsTime ? srvSettings : fsSettings;
    const older = srvTime > fsTime ? fsSettings : srvSettings;
    resolved = {
      ...DEFAULT_PLATFORM_SETTINGS,
      ...older,
      ...newer,
    };
  } else if (fsSettings || srvSettings) {
    resolved = {
      ...DEFAULT_PLATFORM_SETTINGS,
      ...(fsSettings || srvSettings || {}),
    };
  } else {
    resolved = DEFAULT_PLATFORM_SETTINGS;
  }

  cachedSettingsEntry = { value: resolved, expiresAt: now + 45_000 };
  return resolved;
}

export async function fetchArticles(includeDrafts = false, force = false): Promise<Article[]> {
  const now = Date.now();
  const cached = cachedArticlesByMode.get(includeDrafts);
  if (!force && cached && now < cached.expiresAt) {
    return cached.value;
  }

  const merged = new Map<string, Article>();
  if (!firestoreQuotaDegraded) {
    try {
      const q = includeDrafts
        ? collection(db, 'articles')
        : query(collection(db, 'articles'), where('status', '==', 'published'));
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        const item = d.data() as Article;
        if (item?.id) merged.set(item.id, item);
      }
    } catch (err) {
      if (isFirestoreQuotaError(err)) markFirestoreQuotaDegraded();
      // fallback to public API / local seeds
    }
  }

  try {
    const resp = await fetch(`/api/public/articles${includeDrafts ? '?all=1' : ''}`);
    if (resp.ok) {
      const data = await resp.json();
      const srvList: Article[] = Array.isArray(data?.items) ? data.items : [];
      for (const item of srvList) {
        if (!item?.id) continue;
        const prev = merged.get(item.id);
        if (!prev || String(item.updatedAt || '') > String(prev.updatedAt || '')) {
          merged.set(item.id, item);
        }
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
  cachedArticlesByMode.set(includeDrafts, { value: list, expiresAt: now + 60_000 });
  return list;
}

export async function upsertArticleDoc(article: Article): Promise<Article> {
  const clean = stripUndefined(article);
  try {
    await setDoc(doc(db, 'articles', clean.id), clean);
    cachedArticlesByMode.clear();
    return clean;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `articles/${clean.id}`);
  }
}

export async function deleteArticleDoc(articleId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'articles', articleId));
    cachedArticlesByMode.clear();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `articles/${articleId}`);
  }
}

export async function seedDefaultArticlesToFirestore(articles: Article[]): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (const art of articles) {
      batch.set(doc(db, 'articles', art.id), stripUndefined(art));
    }
    await batch.commit();
    cachedArticlesByMode.clear();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'articles');
  }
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

  if (!firestoreQuotaDegraded) {
    try {
      const q = includeDrafts
        ? collection(db, 'help_articles')
        : query(collection(db, 'help_articles'), where('status', '==', 'published'));
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        const item = d.data() as HelpArticle;
        if (item?.id) merged.set(item.id, item);
      }
    } catch (err) {
      if (isFirestoreQuotaError(err)) markFirestoreQuotaDegraded();
      // fallback to public API / local seeds
    }
  }

  try {
    const resp = await fetch(`/api/public/help-articles${includeDrafts ? '?all=1' : ''}`);
    if (resp.ok) {
      const data = await resp.json();
      const srvList: HelpArticle[] = Array.isArray(data?.items) ? data.items : [];
      for (const item of srvList) {
        if (!item?.id) continue;
        const prev = merged.get(item.id);
        if (!prev || String(item.updatedAt || '') >= String(prev.updatedAt || '')) {
          merged.set(item.id, item);
        }
      }
    }
  } catch {
    // ignore fetch error
  }

  const list = Array.from(merged.values())
    .filter((a) => includeDrafts || a.status === 'published')
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  cachedHelpArticlesByMode.set(includeDrafts, { value: list, expiresAt: now + 60_000 });
  return list;
}

export async function upsertHelpArticleDoc(article: HelpArticle): Promise<HelpArticle> {
  const clean = stripUndefined(article);
  try {
    await setDoc(doc(db, 'help_articles', clean.id), clean);
    cachedHelpArticlesByMode.clear();
    return clean;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `help_articles/${clean.id}`);
  }
}

export async function deleteHelpArticleDoc(articleId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'help_articles', articleId));
    cachedHelpArticlesByMode.clear();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `help_articles/${articleId}`);
  }
}

export async function seedDefaultHelpArticlesToFirestore(articles: HelpArticle[]): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (const art of articles) {
      batch.set(doc(db, 'help_articles', art.id), stripUndefined(art));
    }
    await batch.commit();
    cachedHelpArticlesByMode.clear();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'help_articles');
  }
}

export async function getCountryCpmRates(force = false): Promise<CountryCpmRate[]> {
  const now = Date.now();
  if (!force && cachedRatesEntry && now < cachedRatesEntry.expiresAt) {
    return cachedRatesEntry.value;
  }
  if (firestoreQuotaDegraded) {
    return DEFAULT_CPM_RATES;
  }
  try {
    const snap = await getDocs(collection(db, 'country_cpm_rates'));
    if (snap.empty) {
      cachedRatesEntry = { value: DEFAULT_CPM_RATES, expiresAt: now + 300_000 };
      return DEFAULT_CPM_RATES;
    }
    const list = snap.docs
      .map((d) => {
        const raw = d.data() as Partial<CountryCpmRate>;
        const cpmRate = Number.isFinite(Number(raw.cpmRate)) ? Number(raw.cpmRate) : 0.5;
        return {
          countryCode: raw.countryCode || d.id,
          countryName: raw.countryName || d.id,
          cpmRate,
          cpcRate: Number.isFinite(Number(raw.cpcRate)) ? Number(raw.cpcRate) : Number((cpmRate / 50).toFixed(3)),
          mobileMultiplier: Number.isFinite(Number(raw.mobileMultiplier)) ? Number(raw.mobileMultiplier) : 1.0,
          desktopMultiplier: Number.isFinite(Number(raw.desktopMultiplier)) ? Number(raw.desktopMultiplier) : 1.0,
          updatedAt: raw.updatedAt || new Date().toISOString(),
        };
      })
      .sort((a, b) => b.cpmRate - a.cpmRate);
    cachedRatesEntry = { value: list, expiresAt: now + 300_000 };
    return list;
  } catch (err) {
    if (isFirestoreQuotaError(err)) markFirestoreQuotaDegraded();
    return DEFAULT_CPM_RATES;
  }
}

const pendingUserEnsure = new Map<string, Promise<{ profile: UserProfile; privateInfo: UserPrivate }>>();

function isPlainObject(val: unknown): val is Record<string, any> {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function sanitizeFirestoreValue(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (typeof val === 'number' && !Number.isFinite(val)) return undefined;
  if (Array.isArray(val)) {
    return val
      .map((item) => sanitizeFirestoreValue(item))
      .filter((item) => item !== undefined);
  }
  if (isPlainObject(val)) {
    const nested: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      const cleaned = sanitizeFirestoreValue(v);
      if (cleaned !== undefined) nested[k] = cleaned;
    }
    return nested;
  }
  // Preserve primitives, null, and Firestore FieldValue sentinels (e.g., deleteField())
  return val;
}

export function stripUndefined<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    const cleaned = sanitizeFirestoreValue(v);
    if (cleaned !== undefined) out[k] = cleaned;
  }
  return out as T;
}

export async function getUserProfileDoc(uid: string): Promise<UserProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch {
    return null;
  }
}

export const ACCOUNT_DELETION_GRACE_DAYS = 30;
export const ACCOUNT_DELETION_GRACE_MS = ACCOUNT_DELETION_GRACE_DAYS * 86400000;

async function sha256HexClient(value: string): Promise<string> {
  const clean = String(value || '').trim().toLowerCase();
  if (!clean || !globalThis.crypto?.subtle) return '';
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(clean));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function buildDeletedTombstoneProfile(
  firebaseUser: User,
  deletedAt = new Date().toISOString(),
  reason = 'Akun telah dihapus permanen setelah masa proses 30 hari berakhir.'
): { profile: UserProfile; privateInfo: UserPrivate } {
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

export async function ensureUserDocuments(
  firebaseUser: User,
  opts?: { fullName?: string; username?: string; phone?: string; country?: string; role?: 'publisher' | 'advertiser' | 'both'; referredBy?: string }
): Promise<{ profile: UserProfile; privateInfo: UserPrivate }> {
  const existingPromise = pendingUserEnsure.get(firebaseUser.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async (): Promise<{ profile: UserProfile; privateInfo: UserPrivate }> => {
    const now = new Date().toISOString();
    const isBootstrappedAdmin = firebaseUser.email === ADMIN_EMAIL && firebaseUser.emailVerified;
    const profileRef = doc(db, 'users', firebaseUser.uid);
    const privateRef = doc(db, 'users', firebaseUser.uid, 'private', 'info');

    // If Firestore daily quota is already known exhausted in this session, serve server/local mirror immediately
    if (firestoreQuotaDegraded) {
      const degradedFallback = await fetchServerFallbackProfile(firebaseUser, opts);
      if (degradedFallback) return degradedFallback;
    }

    // Periksa status penghapusan permanen via server store terlebih dahulu (0 Firestore read)
    if (!isBootstrappedAdmin) {
      try {
        const idToken = await firebaseUser.getIdToken().catch(() => '');
        if (idToken) {
          const chk = await fetch('/api/account/deletion/check', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
          }).catch(() => null);
          if (chk && chk.ok) {
            const srvChk = await chk.json().catch(() => null);
            if (srvChk?.permanentlyDeleted || srvChk?.deletionStatus === 'deleted') {
              return buildDeletedTombstoneProfile(
                firebaseUser,
                srvChk?.deletedAt || now,
                srvChk?.deletionReason
              );
            }
          }
        }
      } catch {
        // continue to profile read
      }
    }

    let profileSnap;
    try {
      profileSnap = await getDoc(profileRef);
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaDegraded();
      }
      const fallback = await fetchServerFallbackProfile(firebaseUser, opts);
      if (fallback) {
        writeLocalUserSnapshot(firebaseUser.uid, fallback.profile, fallback.privateInfo);
        return fallback;
      }
      handleFirestoreError(error, OperationType.GET, `users/${firebaseUser.uid}`);
    }

    if (profileSnap.exists()) {
      const existingData = profileSnap.data() as UserProfile;
      if (existingData.deletionStatus === 'deleted') {
        return buildDeletedTombstoneProfile(
          firebaseUser,
          existingData.deletedAt || now,
          existingData.deletionReason
        );
      }
    } else if (!isBootstrappedAdmin) {
      // Only check Firestore deleted tombstones if profile document does not exist yet
      try {
        const emailHash = firebaseUser.email ? await sha256HexClient(firebaseUser.email) : '';
        const [tombSnap, emailTombSnap] = await Promise.all([
          getDoc(doc(db, 'deleted_accounts', firebaseUser.uid)).catch(() => null),
          emailHash ? getDoc(doc(db, 'deleted_email_hashes', emailHash)).catch(() => null) : Promise.resolve(null),
        ]);
        if (tombSnap?.exists()) {
          const td = tombSnap.data() as any;
          return buildDeletedTombstoneProfile(firebaseUser, td?.deletedAt || now, td?.reason);
        }
        if (emailTombSnap?.exists()) {
          const ed = emailTombSnap.data() as any;
          return buildDeletedTombstoneProfile(firebaseUser, ed?.deletedAt || now);
        }
      } catch {
        // ignore tombstone error
      }
    }

    if (isBootstrappedAdmin) {
      try {
        await ensurePlatformSeeds(true);
        const adminKey = `shortlinku_admin_doc_ok_${firebaseUser.uid}`;
        let alreadyChecked = false;
        try {
          alreadyChecked = sessionStorage.getItem(adminKey) === '1';
        } catch {
          alreadyChecked = false;
        }
        if (!alreadyChecked) {
          const adminDocRef = doc(db, 'admins', firebaseUser.uid);
          const adminSnap = await getDoc(adminDocRef);
          if (!adminSnap.exists()) {
            await setDoc(adminDocRef, {
              uid: firebaseUser.uid,
              email: firebaseUser.email || ADMIN_EMAIL,
              role: 'super_admin',
              createdAt: now,
            });
          }
          try {
            sessionStorage.setItem(adminKey, '1');
          } catch {
            // ignore
          }
        }
      } catch (err) {
        if (isFirestoreQuotaError(err)) markFirestoreQuotaDegraded();
        // Ignore if rules block self-write on admins; email check still grants admin in rules
      }
    }

    let profile: UserProfile;
    if (!profileSnap.exists()) {
      const currentSettings = await getPlatformSettings().catch(() => DEFAULT_PLATFORM_SETTINGS);
      const initialStatus: UserProfile['status'] =
        !isBootstrappedAdmin && currentSettings.requireRegistrationApproval ? 'pending' : 'active';
      const rawName = (opts?.fullName || firebaseUser.displayName || (firebaseUser.email?.split('@')[0] ?? 'Publisher')).trim();
      const baseName = rawName.length >= 1 ? rawName : 'Publisher';
      const rawUser = (opts?.username || baseName.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'user').trim();
      const cleanUsername = `${rawUser || 'user'}_${firebaseUser.uid.slice(0, 4)}`;
      const refCode = generateShortCode(8).toUpperCase();
      const referredByClean = opts?.referredBy && opts.referredBy !== refCode ? opts.referredBy.slice(0, 128) : undefined;

      profile = stripUndefined({
        uid: firebaseUser.uid,
        username: cleanUsername.slice(0, 32),
        fullName: baseName.slice(0, 100),
        avatarUrl: (firebaseUser.photoURL || '').slice(0, 2000),
        role: isBootstrappedAdmin ? 'super_admin' : (opts?.role || 'publisher'),
        status: initialStatus,
        deletionStatus: 'none' as DeletionStatus,
        referralCode: refCode,
        referredBy: referredByClean,
        emailVerified: Boolean(firebaseUser.emailVerified),
        smtpEmailVerified: Boolean(firebaseUser.emailVerified),
        emailVerifiedAt: firebaseUser.emailVerified ? now : undefined,
        availableBalance: 0,
        pendingBalance: 0,
        totalPaid: 0,
        totalEarnings: 0,
        advertiserBalance: 0,
        sessionEpoch: 1,
        createdAt: now,
        updatedAt: now,
      });

      let createdOnServerFallback = false;
      try {
        await setDoc(profileRef, profile);
      } catch (error) {
        console.error(`[Firestore ensureUserDocuments] Gagal membuat users/${firebaseUser.uid}:`, error);
        if (isFirestoreQuotaError(error)) {
          markFirestoreQuotaDegraded();
        }
        const retrySnap = await getDoc(profileRef).catch(() => null);
        if (retrySnap && retrySnap.exists()) {
          profile = retrySnap.data() as UserProfile;
        } else {
          const fallback = await fetchServerFallbackProfile(firebaseUser, opts);
          if (fallback) {
            profile = fallback.profile;
            createdOnServerFallback = true;
          } else {
            handleFirestoreError(error, OperationType.CREATE, `users/${firebaseUser.uid}`);
          }
        }
      }

      if (profile.status === 'pending' && !isBootstrappedAdmin) {
        try {
          const idToken = await firebaseUser.getIdToken().catch(() => '');
          if (idToken) {
            await fetch('/api/registration/notify-pending', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({
                fullName: profile.fullName,
                username: profile.username,
                email: firebaseUser.email || '',
                phone: opts?.phone || '',
                country: opts?.country || 'Indonesia',
                role: profile.role,
              }),
            }).catch(() => {});
          }
        } catch {
          // non-fatal email notification trigger
        }
      }

      if (createdOnServerFallback) {
        const privFallback: UserPrivate = {
          uid: firebaseUser.uid,
          email: firebaseUser.email || `${firebaseUser.uid.slice(0, 12)}@users.shortlinku`,
          phone: (opts?.phone || '').slice(0, 40),
          country: (opts?.country || 'Indonesia').slice(0, 80),
          language: 'id',
          timezone: 'Asia/Jakarta',
          twoFactorEnabled: false,
          emailNotifications: true,
          privacyPublicProfile: false,
          emailVerified: Boolean(firebaseUser.emailVerified),
          updatedAt: now,
        };
        writeLocalUserSnapshot(firebaseUser.uid, profile, privFallback);
        return { profile, privateInfo: privFallback };
      }
    } else {
      profile = profileSnap.data() as UserProfile;
      if (isBootstrappedAdmin && profile.role !== 'super_admin') {
        try {
          await updateDoc(profileRef, { role: 'super_admin', updatedAt: now });
          profile = { ...profile, role: 'super_admin', updatedAt: now };
        } catch {
          // ignore
        }
      }
    }

    const safeDefaultPrivate = (): UserPrivate => {
      const safeEmail =
        firebaseUser.email && firebaseUser.email.trim().length >= 3
          ? firebaseUser.email.trim().slice(0, 200)
          : `${firebaseUser.uid.slice(0, 12)}@users.shortlinku`;
      return {
        uid: firebaseUser.uid,
        email: safeEmail,
        phone: (opts?.phone || '').slice(0, 40),
        country: (opts?.country || 'Indonesia').slice(0, 80),
        language: 'id',
        timezone: 'Asia/Jakarta',
        twoFactorEnabled: false,
        emailNotifications: true,
        privacyPublicProfile: false,
        emailVerified: Boolean(firebaseUser.emailVerified),
        updatedAt: now,
      };
    };

    let privateSnap: Awaited<ReturnType<typeof getDoc>> | null = null;
    try {
      privateSnap = await getDoc(privateRef);
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaDegraded();
      }
      const cached = readLocalUserSnapshot(firebaseUser.uid);
      const fallbackPriv = cached?.privateInfo || safeDefaultPrivate();
      writeLocalUserSnapshot(firebaseUser.uid, profile, fallbackPriv);
      return { profile, privateInfo: fallbackPriv };
    }

    let privateInfo: UserPrivate;
    if (!privateSnap || !privateSnap.exists()) {
      privateInfo = safeDefaultPrivate();
      try {
        await setDoc(privateRef, privateInfo);
      } catch (error) {
        if (isFirestoreQuotaError(error)) {
          markFirestoreQuotaDegraded();
        }
        const retryPriv = await getDoc(privateRef).catch(() => null);
        if (retryPriv && retryPriv.exists()) {
          privateInfo = retryPriv.data() as UserPrivate;
        } else {
          console.warn(`[Firestore ensureUserDocuments] Gagal menyimpan users/${firebaseUser.uid}/private/info, memakai fallback lokal:`, error);
        }
      }
    } else {
      privateInfo = privateSnap.data() as UserPrivate;
    }

    writeLocalUserSnapshot(firebaseUser.uid, profile, privateInfo);
    return { profile, privateInfo };
  })();

  pendingUserEnsure.set(firebaseUser.uid, run);
  try {
    return await run;
  } finally {
    pendingUserEnsure.delete(firebaseUser.uid);
  }
}

export interface UserSyncDiagnostics {
  ok: boolean;
  uid: string;
  userDocExists: boolean;
  privateDocExists: boolean;
  authEmailVerified: boolean;
  firestoreEmailVerified: boolean;
  repaired: boolean;
  checkedAt: string;
  error?: string;
}

export async function diagnoseAndRepairUserFirestoreDoc(
  firebaseUser: User,
  opts?: { fullName?: string; username?: string; phone?: string; country?: string; role?: 'publisher' | 'advertiser' | 'both'; referredBy?: string }
): Promise<UserSyncDiagnostics> {
  const checkedAt = new Date().toISOString();
  const authEmailVerified = Boolean(firebaseUser.emailVerified);

  if (firestoreQuotaDegraded) {
    return {
      ok: false,
      uid: firebaseUser.uid,
      userDocExists: false,
      privateDocExists: false,
      authEmailVerified,
      firestoreEmailVerified: false,
      repaired: false,
      checkedAt,
      error: 'Kuota baca/tulis Firestore sedang terbatas sementara.',
    };
  }

  const profileRef = doc(db, 'users', firebaseUser.uid);
  const privateRef = doc(db, 'users', firebaseUser.uid, 'private', 'info');
  let userDocExists = false;
  let privateDocExists = false;
  let firestoreEmailVerified = false;
  let repaired = false;

  try {
    const [profileSnap, privateSnap] = await Promise.all([
      getDocFromServer(profileRef).catch(() => getDoc(profileRef)),
      getDocFromServer(privateRef).catch(() => getDoc(privateRef)),
    ]);

    userDocExists = profileSnap.exists();
    privateDocExists = privateSnap.exists();

    if (userDocExists) {
      const existingData = profileSnap.data() as UserProfile;
      if (existingData.deletionStatus === 'deleted') {
        return {
          ok: true,
          uid: firebaseUser.uid,
          userDocExists: true,
          privateDocExists,
          authEmailVerified,
          firestoreEmailVerified: Boolean(existingData.emailVerified),
          repaired: false,
          checkedAt,
        };
      }

      firestoreEmailVerified = Boolean(existingData.emailVerified);
      if (Boolean(existingData.emailVerified) !== authEmailVerified || (authEmailVerified && !existingData.emailVerifiedAt)) {
        const patch: Record<string, any> = {
          emailVerified: authEmailVerified,
          updatedAt: checkedAt,
        };
        if (authEmailVerified) {
          patch.emailVerifiedAt = existingData.emailVerifiedAt || checkedAt;
        }
        await updateDoc(profileRef, patch);
        firestoreEmailVerified = authEmailVerified;
        repaired = true;
      }
    } else {
      const tombSnap = await getDoc(doc(db, 'deleted_accounts', firebaseUser.uid)).catch(() => null);
      if (!tombSnap?.exists()) {
        const currentSettings = await getPlatformSettings().catch(() => DEFAULT_PLATFORM_SETTINGS);
        const isBootstrappedAdmin = firebaseUser.email === ADMIN_EMAIL && authEmailVerified;
        const initialStatus: UserProfile['status'] =
          !isBootstrappedAdmin && currentSettings.requireRegistrationApproval ? 'pending' : 'active';
        const rawName = (opts?.fullName || firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Publisher').trim();
        const baseName = rawName.length >= 1 ? rawName : 'Publisher';
        const rawUser = (opts?.username || baseName.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'user').trim();
        const cleanUsername = `${rawUser || 'user'}_${firebaseUser.uid.slice(0, 4)}`;
        const refCode = generateShortCode(8).toUpperCase();
        const referredByClean = opts?.referredBy && opts.referredBy !== refCode ? opts.referredBy.slice(0, 128) : undefined;

        const repairedProfile = stripUndefined({
          uid: firebaseUser.uid,
          username: cleanUsername.slice(0, 32),
          fullName: baseName.slice(0, 100),
          avatarUrl: (firebaseUser.photoURL || '').slice(0, 2000),
          role: isBootstrappedAdmin ? 'super_admin' : (opts?.role || 'publisher'),
          status: initialStatus,
          deletionStatus: 'none' as DeletionStatus,
          referralCode: refCode,
          referredBy: referredByClean,
          emailVerified: authEmailVerified,
          smtpEmailVerified: authEmailVerified,
          emailVerifiedAt: authEmailVerified ? checkedAt : undefined,
          availableBalance: 0,
          pendingBalance: 0,
          totalPaid: 0,
          totalEarnings: 0,
          advertiserBalance: 0,
          sessionEpoch: 1,
          createdAt: checkedAt,
          updatedAt: checkedAt,
        });
        await setDoc(profileRef, repairedProfile);
        userDocExists = true;
        firestoreEmailVerified = authEmailVerified;
        repaired = true;
      }
    }

    if (privateDocExists) {
      const existingPriv = privateSnap.data() as UserPrivate;
      if (Boolean(existingPriv.emailVerified) !== authEmailVerified) {
        await updateDoc(privateRef, {
          emailVerified: authEmailVerified,
          updatedAt: checkedAt,
        });
        repaired = true;
      }
    } else {
      const safeEmail =
        firebaseUser.email && firebaseUser.email.trim().length >= 3
          ? firebaseUser.email.trim().slice(0, 200)
          : `${firebaseUser.uid.slice(0, 12)}@users.shortlinku`;
      await setDoc(privateRef, {
        uid: firebaseUser.uid,
        email: safeEmail,
        phone: (opts?.phone || '').slice(0, 40),
        country: (opts?.country || 'Indonesia').slice(0, 80),
        language: 'id',
        timezone: 'Asia/Jakarta',
        twoFactorEnabled: false,
        emailNotifications: true,
        privacyPublicProfile: false,
        emailVerified: authEmailVerified,
        updatedAt: checkedAt,
      });
      privateDocExists = true;
      repaired = true;
    }

    return {
      ok: userDocExists && privateDocExists,
      uid: firebaseUser.uid,
      userDocExists,
      privateDocExists,
      authEmailVerified,
      firestoreEmailVerified,
      repaired,
      checkedAt,
    };
  } catch (error: any) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaDegraded();
    }
    const rawMsg = String(error?.message || error?.code || '');
    const isPermOrQuota =
      isFirestoreQuotaError(error) ||
      rawMsg.toLowerCase().includes('permission') ||
      rawMsg.toLowerCase().includes('insufficient');
    console.warn(`[diagnoseAndRepairUserFirestoreDoc] uid=${firebaseUser.uid}:`, rawMsg);
    return {
      ok: false,
      uid: firebaseUser.uid,
      userDocExists,
      privateDocExists,
      authEmailVerified,
      firestoreEmailVerified,
      repaired,
      checkedAt,
      error: isPermOrQuota
        ? 'Sinkronisasi latar belakang tertunda sementara (profil tetap aktif melalui cache server).'
        : 'Gagal memverifikasi sinkronisasi dokumen akun sementara.',
    };
  }
}

export async function finalizeExpiredAccountDeletion(
  firebaseUser: User,
  profileHint?: UserProfile
): Promise<UserProfile> {
  const nowIso = new Date().toISOString();
  const uid = firebaseUser.uid;
  const emailHash = firebaseUser.email ? await sha256HexClient(firebaseUser.email) : '';
  const reason = (profileHint?.deletionReason || 'Masa proses penghapusan akun 30 hari selesai').slice(0, 500);

  // 1. Hapus seluruh aset milik pengguna di Firestore (short_links, public_links, direct_links, public_direct, websites, adsense_integrations, api_keys)
  const ownedCollections = [
    'short_links',
    'direct_links',
    'websites',
    'adsense_integrations',
    'api_keys',
  ];
  for (const colName of ownedCollections) {
    try {
      const q = query(collection(db, colName), where('userId', '==', uid));
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        const data = d.data() as any;
        if (colName === 'short_links' && data?.slug) {
          await deleteDoc(doc(db, 'public_links', String(data.slug))).catch(() => {});
        }
        if (colName === 'direct_links' && data?.code) {
          await deleteDoc(doc(db, 'public_direct', String(data.code))).catch(() => {});
        }
        await deleteDoc(d.ref).catch(() => {});
      }
    } catch {
      // ignore if user isn't verified or collection empty
    }
  }

  // Hapus kampanye iklan Advertiser milik akun yang telah melewati 30 hari masa penghapusan
  try {
    const campSnap = await getDocs(query(collection(db, 'ad_campaigns'), where('advertiserId', '==', uid)));
    for (const d of campSnap.docs) {
      await deleteDoc(d.ref).catch(() => {});
    }
  } catch {
    // ignore if collection empty or rules disallow
  }

  // 2. Nolkan seluruh saldo & penghasilan dan kunci status menjadi deleted permanen
  const zeroPatch: Partial<UserProfile> = {
    deletionStatus: 'deleted',
    deletedAt: nowIso,
    availableBalance: 0,
    pendingBalance: 0,
    totalPaid: 0,
    totalEarnings: 0,
    advertiserBalance: 0,
    customCpmOverride: 0,
    avatarUrl: '',
    updatedAt: nowIso,
  };
  await updateDoc(doc(db, 'users', uid), zeroPatch).catch(() => {});

  // 3. Catat tombstone permanen agar akun & email tidak dapat diaktifkan kembali maupun digunakan lagi
  await setDoc(doc(db, 'deleted_accounts', uid), stripUndefined({
    uid,
    emailHash: emailHash || undefined,
    deletedAt: nowIso,
    reason,
  })).catch(() => {});

  if (emailHash) {
    await setDoc(doc(db, 'deleted_email_hashes', emailHash), {
      emailHash,
      uid,
      deletedAt: nowIso,
    }).catch(() => {});
  }

  // 4. Sinkronkan ke server store
  try {
    const idToken = await firebaseUser.getIdToken();
    if (idToken) {
      await fetch('/api/account/deletion/check', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      }).catch(() => {});
    }
  } catch {
    // non-fatal
  }

  return {
    ...(profileHint || buildDeletedTombstoneProfile(firebaseUser, nowIso, reason).profile),
    ...zeroPatch,
  };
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
  const idToken = await firebaseUser.getIdToken();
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
  const scheduledDeletionAt = data.scheduledDeletionAt || new Date(scheduledDeletionMs).toISOString();

  await updateDoc(doc(db, 'users', firebaseUser.uid), {
    deletionStatus: 'pending_deletion',
    deletionRequestedAt,
    scheduledDeletionAt,
    scheduledDeletionMs,
    deletionReason: cleanReason,
    updatedAt: deletionRequestedAt,
  }).catch((err) => {
    handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
  });

  const notifId = generateId('ntf');
  await setDoc(doc(db, 'notifications', notifId), {
    id: notifId,
    userId: firebaseUser.uid,
    type: 'warning',
    title: 'Proses Penghapusan Akun Dimulai (30 Hari)',
    message: `Akun Anda dijadwalkan untuk dihapus permanen pada ${new Date(scheduledDeletionAt).toLocaleString('id-ID')}. Seluruh penghasilan dan data akan terhapus permanen setelah 30 hari kecuali Anda membatalkannya.`,
    isRead: false,
    createdAt: deletionRequestedAt,
  }).catch(() => {});

  await writeAuditLog(
    firebaseUser.uid,
    'publisher',
    'ACCOUNT_DELETION_REQUESTED',
    'user',
    firebaseUser.uid,
    `Jadwal penghapusan 30 hari s/d ${scheduledDeletionAt}`
  ).catch(() => {});

  return {
    deletionRequestedAt,
    scheduledDeletionAt,
    scheduledDeletionMs,
    deletionReason: cleanReason,
  };
}

export async function cancelAccountDeletion(firebaseUser: User): Promise<void> {
  const idToken = await firebaseUser.getIdToken();
  const resp = await fetch('/api/account/deletion/cancel', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    if (data?.deleted) {
      await finalizeExpiredAccountDeletion(firebaseUser).catch(() => {});
    }
    throw new Error(data?.error || 'Gagal membatalkan penghapusan akun.');
  }

  const nowIso = new Date().toISOString();
  await updateDoc(doc(db, 'users', firebaseUser.uid), {
    deletionStatus: 'none',
    deletionRequestedAt: '',
    scheduledDeletionAt: '',
    scheduledDeletionMs: 0,
    deletionReason: '',
    updatedAt: nowIso,
  }).catch((err) => {
    handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
  });

  const notifId = generateId('ntf');
  await setDoc(doc(db, 'notifications', notifId), {
    id: notifId,
    userId: firebaseUser.uid,
    type: 'system',
    title: 'Penghapusan Akun Dibatalkan — Akun Aktif Kembali',
    message: 'Permintaan penghapusan akun Anda telah dibatalkan dalam masa tenggang 30 hari. Akun Anda aktif kembali dan dapat diakses seperti biasa.',
    isRead: false,
    createdAt: nowIso,
  }).catch(() => {});

  await writeAuditLog(
    firebaseUser.uid,
    'publisher',
    'ACCOUNT_DELETION_CANCELED',
    'user',
    firebaseUser.uid,
    'Penghapusan akun dibatalkan dalam masa tenggang 30 hari'
  ).catch(() => {});
}

export async function checkAndSyncUserModerationStatus(
  firebaseUser: User,
  profile: UserProfile
): Promise<UserProfile> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let current = { ...profile };

  if (current.deletionStatus === 'deleted') {
    return current;
  }

  // 1. Check server-side authoritative moderation & deletion state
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
        if (srv.deletionStatus === 'deleted') {
          return await finalizeExpiredAccountDeletion(firebaseUser, {
            ...current,
            deletionReason: srv.deletionReason || current.deletionReason,
          });
        }
        if (srv.deletionStatus === 'pending_deletion' && current.deletionStatus !== 'pending_deletion') {
          const delPatch: Partial<UserProfile> = {
            deletionStatus: 'pending_deletion',
            deletionRequestedAt: srv.deletionRequestedAt || nowIso,
            scheduledDeletionAt: srv.scheduledDeletionAt || '',
            scheduledDeletionMs: Number(srv.scheduledDeletionMs || 0),
            deletionReason: srv.deletionReason || '',
            updatedAt: nowIso,
          };
          await updateDoc(doc(db, 'users', firebaseUser.uid), delPatch).catch(() => {});
          current = { ...current, ...delPatch };
        }
        if (
          srv.status === 'suspended' &&
          Number(srv.suspendedUntilMs || 0) > nowMs &&
          current.status === 'active'
        ) {
          const patch: Partial<UserProfile> = {
            status: 'suspended',
            suspendDays: srv.suspendDays || 7,
            suspendedAt: srv.suspendedAt || nowIso,
            suspendedUntil: srv.suspendedUntil || '',
            suspendedUntilMs: Number(srv.suspendedUntilMs || 0),
            moderationReason: srv.moderationReason || 'Pelanggaran kebijakan terdeteksi.',
            moderationSource: srv.moderationSource || 'auto_system',
            violationCount: Number(srv.violationCount || current.violationCount || 0),
            updatedAt: nowIso,
          };
          await updateDoc(doc(db, 'users', firebaseUser.uid), patch).catch(() => {});
          current = { ...current, ...patch };
        } else if (srv.status === 'banned' && current.status !== 'banned') {
          const patch: Partial<UserProfile> = {
            status: 'banned',
            banType: srv.banType === 'permanent' ? 'permanent' : 'temporary',
            bannedAt: srv.bannedAt || nowIso,
            moderationReason: srv.moderationReason || 'Pelanggaran kebijakan berat.',
            moderationSource: srv.moderationSource || 'auto_system',
            violationCount: Number(srv.violationCount || current.violationCount || 0),
            updatedAt: nowIso,
          };
          await updateDoc(doc(db, 'users', firebaseUser.uid), patch).catch(() => {});
          current = { ...current, ...patch };
        }

        if (
          srv.updatedAt &&
          String(srv.updatedAt) > String(current.updatedAt || '') &&
          (srv.identityReviewedByType === 'admin' || srv.identityVerificationStatus)
        ) {
          current = {
            ...current,
            identityVerified: Boolean(srv.identityVerified),
            identityVerificationStatus: srv.identityVerificationStatus || current.identityVerificationStatus,
            identityVerifiedAt: srv.identityVerifiedAt || '',
            identityVerificationId: srv.identityVerificationId || current.identityVerificationId,
            identityReviewedByType: srv.identityReviewedByType || current.identityReviewedByType,
            identityRejectionReason: srv.identityRejectionReason || '',
          };
        }
      }
    }
  } catch {
    // non-fatal fallback to Firestore state
  }

  // 1b. Finalize permanent deletion if 30-day grace period has elapsed
  const scheduledDeletionMs =
    Number(current.scheduledDeletionMs || 0) ||
    (current.scheduledDeletionAt ? new Date(current.scheduledDeletionAt).getTime() : 0);

  if (current.deletionStatus === 'pending_deletion' && scheduledDeletionMs > 0 && nowMs >= scheduledDeletionMs) {
    return await finalizeExpiredAccountDeletion(firebaseUser, current);
  }

  // 2. Auto-reactivate suspended or temporary-banned user when expiry period has elapsed
  const untilMs =
    Number(current.suspendedUntilMs || 0) ||
    (current.suspendedUntil ? new Date(current.suspendedUntil).getTime() : 0);
  const banUntilMs =
    Number(current.bannedUntilMs || 0) ||
    (current.bannedUntil ? new Date(current.bannedUntil).getTime() : 0);

  const suspendExpired = current.status === 'suspended' && untilMs > 0 && nowMs >= untilMs;
  const tempBanExpired =
    current.status === 'banned' &&
    current.banType === 'temporary' &&
    banUntilMs > 0 &&
    nowMs >= banUntilMs;

  if (suspendExpired || tempBanExpired) {
    const reactivatePatch: Partial<UserProfile> = {
      status: 'active',
      suspendDays: 0,
      suspendedUntil: '',
      suspendedUntilMs: 0,
      bannedUntil: '',
      bannedUntilMs: 0,
      banType: '',
      sanctionType: '',
      moderationReason: '',
      updatedAt: nowIso,
    };
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid), reactivatePatch);
      current = { ...current, ...reactivatePatch };
      const notifId = generateId('ntf');
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: firebaseUser.uid,
        type: 'system',
        title: tempBanExpired ? 'Masa Banned Sementara Berakhir — Akun Aktif Kembali' : 'Masa Suspend Berakhir — Akun Aktif Kembali',
        message: 'Masa pembatasan akun Anda telah selesai. Akun kini aktif kembali dan dapat digunakan seperti biasa.',
        isRead: false,
        createdAt: nowIso,
      }).catch(() => {});
    } catch {
      // Firestore rule blocks early reactivation if server time hasn't elapsed yet
    }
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
      const data = await resp.json();
      if (data.status === 'suspended' || data.status === 'banned') {
        const nowIso = new Date().toISOString();
        const patch: Record<string, any> = {
          status: data.status,
          violationCount: Number(data.violationCount || 1),
          moderationReason: data.moderationReason || reason,
          moderationSource: 'auto_system',
          updatedAt: nowIso,
        };
        if (data.status === 'suspended') {
          patch.suspendDays = Number(data.suspendDays || 7);
          patch.suspendedAt = data.suspendedAt || nowIso;
          patch.suspendedUntil = data.suspendedUntil || '';
          patch.suspendedUntilMs = Number(data.suspendedUntilMs || 0);
        } else {
          patch.banType = data.banType === 'permanent' ? 'permanent' : 'temporary';
          patch.bannedAt = data.bannedAt || nowIso;
        }
        await updateDoc(doc(db, 'users', firebaseUser.uid), patch).catch(() => {});
        const notifId = generateId('ntf');
        await setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: firebaseUser.uid,
          type: 'warning',
          title:
            data.status === 'suspended'
              ? `Akun Disuspend Otomatis (${data.suspendDays || 7} Hari)`
              : data.banType === 'permanent'
              ? 'Akun Dibanned Permanen Otomatis'
              : 'Akun Dibanned Sementara Otomatis',
          message: `${data.moderationReason || reason}. ${
            data.status === 'suspended'
              ? 'Anda tidak dapat masuk sebelum masa suspend berakhir.'
              : 'Hubungi Admin untuk peninjauan dan pengaktifan kembali.'
          }`,
          isRead: false,
          createdAt: nowIso,
        }).catch(() => {});
      } else if (data.violationCount) {
        await updateDoc(doc(db, 'users', firebaseUser.uid), {
          violationCount: Number(data.violationCount),
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      }
      return data;
    }
  } catch {
    // ignore network failure
  }
  return { status: 'active' };
}

export async function syncPublisherClicksAndEarnings(uid: string): Promise<{
  syncedClicks: number;
  addedEarnings: number;
}> {
  try {
    const clicksQuery = query(
      collection(db, 'link_clicks'),
      where('ownerId', '==', uid),
      where('credited', '==', false)
    );
    const snap = await getDocs(clicksQuery);
    if (snap.empty) return { syncedClicks: 0, addedEarnings: 0 };

    const clicks = snap.docs.map((d) => d.data() as LinkClick);
    const linkAgg = new Map<string, { type: 'short' | 'direct' | 'ad_unit'; total: number; valid: number; earned: number }>();
    let totalAdded = 0;

    for (const c of clicks) {
      const prev = linkAgg.get(c.linkId) || { type: c.linkType, total: 0, valid: 0, earned: 0 };
      prev.total += 1;
      if (c.isValid) prev.valid += 1;
      prev.earned += c.earnedAmount || 0;
      totalAdded += c.earnedAmount || 0;
      linkAgg.set(c.linkId, prev);
    }

    const batch = writeBatch(db);
    const now = new Date().toISOString();

    for (const d of snap.docs) {
      batch.update(d.ref, { credited: true });
    }

    for (const [linkId, agg] of linkAgg.entries()) {
      if (agg.type === 'ad_unit') continue;
      const col = agg.type === 'direct' ? 'direct_links' : 'short_links';
      const lRef = doc(db, col, linkId);
      const lSnap = await getDoc(lRef);
      if (lSnap.exists()) {
        const cur = lSnap.data();
        batch.update(lRef, {
          totalClicks: (cur.totalClicks || 0) + agg.total,
          validClicks: (cur.validClicks || 0) + agg.valid,
          earnings: Number(((cur.earnings || 0) + agg.earned).toFixed(6)),
          updatedAt: now,
        });
      }
    }

    if (totalAdded > 0) {
      const uRef = doc(db, 'users', uid);
      const uSnap = await getDoc(uRef);
      if (uSnap.exists()) {
        const u = uSnap.data() as UserProfile;
        batch.update(uRef, {
          availableBalance: Number(((u.availableBalance || 0) + totalAdded).toFixed(6)),
          totalEarnings: Number(((u.totalEarnings || 0) + totalAdded).toFixed(6)),
          updatedAt: now,
        });
      }
    }

    await batch.commit();
    return { syncedClicks: clicks.length, addedEarnings: totalAdded };
  } catch (err) {
    console.warn('Sync clicks notice:', err);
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
  const now = new Date().toISOString();
  const id = generateId('lnk');
  const slug = (payload.slug && payload.slug.trim()) ? payload.slug.trim().replace(/[^a-zA-Z0-9_-]/g, '') : generateShortCode(6);

  // Check if slug already exists in public_links
  const existingPublic = await getDoc(doc(db, 'public_links', slug));
  if (existingPublic.exists()) {
    throw new Error(`Alias "${slug}" sudah digunakan. Silakan pilih alias lain.`);
  }

  const hasPassword = Boolean(payload.password && payload.password.trim().length > 0);
  const passwordHash = hasPassword ? bcrypt.hashSync(payload.password!.trim(), 8) : undefined;

  const shortLink: ShortLink = {
    id,
    userId,
    originalUrl: payload.originalUrl,
    slug,
    title: payload.title || payload.originalUrl.slice(0, 80),
    redirectMode: payload.redirectMode,
    ...(payload.countryRules ? { countryRules: payload.countryRules } : {}),
    ...(payload.deviceRules ? { deviceRules: payload.deviceRules } : {}),
    hasPassword,
    ...(payload.expiresAt ? { expiresAt: payload.expiresAt } : {}),
    status: 'active',
    totalClicks: 0,
    validClicks: 0,
    uniqueVisitors: 0,
    earnings: 0,
    securityStatus: 'safe',
    createdAt: now,
    updatedAt: now,
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'short_links', id), shortLink);
    batch.set(doc(db, 'public_links', slug), {
      linkId: id,
      userId,
      slug,
      originalUrl: payload.originalUrl,
      title: shortLink.title,
      redirectMode: payload.redirectMode,
      ...(payload.countryRules ? { countryRules: payload.countryRules } : {}),
      ...(payload.deviceRules ? { deviceRules: payload.deviceRules } : {}),
      hasPassword,
      ...(passwordHash ? { passwordHash } : {}),
      ...(payload.expiresAt ? { expiresAt: payload.expiresAt } : {}),
      status: 'active',
      updatedAt: now,
    });
    await batch.commit();
    void triggerUserSyncFromAuth();
    return shortLink;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `short_links/${id}`);
  }
}

export async function updateShortLinkDoc(
  link: ShortLink,
  updates: Partial<Pick<ShortLink, 'originalUrl' | 'title' | 'redirectMode' | 'countryRules' | 'deviceRules' | 'status' | 'expiresAt'>>
) {
  const now = new Date().toISOString();
  try {
    const cleanUpdates = stripUndefined({ ...updates, updatedAt: now });
    const batch = writeBatch(db);
    batch.update(doc(db, 'short_links', link.id), cleanUpdates);
    batch.update(doc(db, 'public_links', link.slug), stripUndefined({
      ...(updates.originalUrl ? { originalUrl: updates.originalUrl } : {}),
      ...(updates.title !== undefined ? { title: updates.title } : {}),
      ...(updates.redirectMode ? { redirectMode: updates.redirectMode } : {}),
      ...(updates.countryRules !== undefined ? { countryRules: updates.countryRules } : {}),
      ...(updates.deviceRules !== undefined ? { deviceRules: updates.deviceRules } : {}),
      ...(updates.status ? { status: updates.status } : {}),
      ...(updates.expiresAt !== undefined ? { expiresAt: updates.expiresAt } : {}),
      updatedAt: now,
    }));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `short_links/${link.id}`);
  }
}

export async function deleteShortLinkDoc(link: ShortLink) {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'short_links', link.id));
    batch.delete(doc(db, 'public_links', link.slug));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `short_links/${link.id}`);
  }
}

export async function fetchUserShortLinks(userId: string): Promise<ShortLink[]> {
  try {
    const q = query(collection(db, 'short_links'), where('userId', '==', userId), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ShortLink);
  } catch {
    // Fallback without orderBy if composite index isn't created yet
    try {
      const q = query(collection(db, 'short_links'), where('userId', '==', userId));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as ShortLink).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'short_links');
    }
  }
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
  const now = new Date().toISOString();
  const id = generateId('dir');
  const code = (payload.code && payload.code.trim()) ? payload.code.trim().replace(/[^a-zA-Z0-9_-]/g, '') : generateShortCode(6).toLowerCase();

  const existing = await getDoc(doc(db, 'public_direct', code));
  if (existing.exists()) {
    throw new Error(`Direct code "${code}" sudah digunakan.`);
  }

  const direct: DirectLink = {
    id,
    userId,
    ...(payload.websiteId ? { websiteId: payload.websiteId } : {}),
    websiteName: payload.websiteName,
    ...(payload.websiteUrl ? { websiteUrl: payload.websiteUrl } : {}),
    trackingId: payload.trackingId || `TRK_${generateShortCode(6).toUpperCase()}`,
    destinationUrl: payload.destinationUrl,
    code,
    mode: payload.mode,
    campaignName: payload.campaignName || 'General Traffic',
    status: 'active',
    ...(payload.expiresAt ? { expiresAt: payload.expiresAt } : {}),
    totalClicks: 0,
    validClicks: 0,
    earnings: 0,
    createdAt: now,
    updatedAt: now,
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'direct_links', id), direct);
    batch.set(doc(db, 'public_direct', code), {
      directId: id,
      userId,
      code,
      websiteName: direct.websiteName,
      destinationUrl: direct.destinationUrl,
      mode: direct.mode,
      status: 'active',
      ...(direct.expiresAt ? { expiresAt: direct.expiresAt } : {}),
      updatedAt: now,
    });
    await batch.commit();
    void triggerUserSyncFromAuth();
    return direct;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `direct_links/${id}`);
  }
}

export async function fetchUserDirectLinks(userId: string): Promise<DirectLink[]> {
  try {
    const q = query(collection(db, 'direct_links'), where('userId', '==', userId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DirectLink).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'direct_links');
  }
}

export async function updateDirectLinkDoc(direct: DirectLink, updates: Partial<Pick<DirectLink, 'mode' | 'status' | 'destinationUrl' | 'websiteName'>>) {
  const now = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'direct_links', direct.id), { ...updates, updatedAt: now });
    batch.update(doc(db, 'public_direct', direct.code), { ...updates, updatedAt: now });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `direct_links/${direct.id}`);
  }
}

export async function deleteDirectLinkDoc(direct: DirectLink) {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'direct_links', direct.id));
    batch.delete(doc(db, 'public_direct', direct.code));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `direct_links/${direct.id}`);
  }
}

export async function fetchUserClicks(userId: string): Promise<LinkClick[]> {
  try {
    const q = query(collection(db, 'link_clicks'), where('ownerId', '==', userId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as LinkClick).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'link_clicks');
  }
}

export async function createWebsiteDoc(
  userId: string,
  payload: {
    name: string;
    url: string;
    category?: string;
    verificationMethod: 'meta' | 'dns' | 'js' | 'api' | 'html_file';
    webhookUrl?: string;
  }
): Promise<Website> {
  const now = new Date().toISOString();
  const id = generateId('web');
  const parsed = new URL(/^https?:\/\//i.test(payload.url) ? payload.url : `https://${payload.url}`);
  const token = `shortlinku-verify-${generateShortCode(16)}`;

  const site: Website = {
    id,
    userId,
    name: payload.name,
    domain: parsed.hostname.toLowerCase(),
    url: parsed.origin,
    ...(payload.category ? { category: payload.category } : {}),
    verificationMethod: payload.verificationMethod,
    verificationToken: token,
    verificationStatus: 'pending',
    trackingEnabled: true,
    ...(payload.webhookUrl ? { webhookUrl: payload.webhookUrl } : {}),
    createdAt: now,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'websites', id), site);
    void triggerUserSyncFromAuth();
    return site;
  } catch (error: any) {
    const code = String(error?.code || error?.message || '').toLowerCase();
    if ((code.includes('permission') || code.includes('insufficient')) && !auth.currentUser?.emailVerified) {
      throw new Error('Silakan verifikasi alamat email Anda terlebih dahulu sebelum mendaftarkan website.');
    }
    handleFirestoreError(error, OperationType.CREATE, `websites/${id}`);
  }
}

export async function updateWebsiteDoc(
  websiteId: string,
  updates: Partial<Pick<Website, 'name' | 'url' | 'domain' | 'category' | 'verificationMethod' | 'verificationStatus' | 'rejectionReason' | 'trackingEnabled' | 'webhookUrl'>>
): Promise<void> {
  const now = new Date().toISOString();
  try {
    const clean = stripUndefined({ ...updates, updatedAt: now });
    await updateDoc(doc(db, 'websites', websiteId), clean);
    void triggerUserSyncFromAuth();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `websites/${websiteId}`);
  }
}

export async function fetchUserWebsites(userId: string): Promise<Website[]> {
  try {
    const q = query(collection(db, 'websites'), where('userId', '==', userId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Website).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'websites');
  }
}

export async function deleteWebsiteDoc(websiteId: string) {
  try {
    await deleteDoc(doc(db, 'websites', websiteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `websites/${websiteId}`);
  }
}

export async function createAdSenseDoc(
  userId: string,
  payload: Omit<AdSenseIntegration, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<AdSenseIntegration> {
  const now = new Date().toISOString();
  const id = generateId('ads');
  const item: AdSenseIntegration = {
    id,
    userId,
    ...payload,
    createdAt: now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'adsense_integrations', id), item);
    return item;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `adsense_integrations/${id}`);
  }
}

export async function fetchUserAdSense(userId: string): Promise<AdSenseIntegration[]> {
  try {
    const q = query(collection(db, 'adsense_integrations'), where('userId', '==', userId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AdSenseIntegration).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'adsense_integrations');
  }
}

export async function toggleAdSenseStatus(item: AdSenseIntegration) {
  try {
    await updateDoc(doc(db, 'adsense_integrations', item.id), {
      status: item.status === 'active' ? 'inactive' : 'active',
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `adsense_integrations/${item.id}`);
  }
}

export async function deleteAdSenseDoc(id: string) {
  try {
    await deleteDoc(doc(db, 'adsense_integrations', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `adsense_integrations/${id}`);
  }
}

async function syncSingleCampaignToServer(campaign: AdCampaign): Promise<void> {
  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => '');
    if (!idToken) return;
    await fetch('/api/sync/user-state', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ campaigns: [stripUndefined(campaign)] }),
    });
  } catch {
    // Non-fatal mirror sync
  }
}

export async function createAdCampaignDoc(
  advertiserId: string,
  payload: Omit<AdCampaign, 'id' | 'advertiserId' | 'spentBudget' | 'impressions' | 'validClicks' | 'status' | 'createdAt' | 'updatedAt'>,
  isAdminCreated = false
): Promise<AdCampaign> {
  const now = new Date().toISOString();
  const id = generateId('cmp');
  const campaign: AdCampaign = stripUndefined({
    id,
    advertiserId,
    ...payload,
    biddingStrategy: payload.biddingStrategy || 'manual_cpc',
    cpcLastUpdatedAt: payload.cpcLastUpdatedAt || now,
    geoTargetingMode: payload.geoTargetingMode || 'all',
    geoTargetCountries: Array.isArray(payload.geoTargetCountries)
      ? payload.geoTargetCountries.slice(0, 250)
      : [],
    spentBudget: 0,
    impressions: 0,
    validClicks: 0,
    status: isAdminCreated ? 'active' : 'pending_review',
    createdAt: now,
    updatedAt: now,
  });
  try {
    await setDoc(doc(db, 'ad_campaigns', id), campaign);
    await syncSingleCampaignToServer(campaign);
    void upsertClientNotification({
      id: `cmp_created_${id}`,
      userId: advertiserId,
      type: 'campaign',
      title: isAdminCreated ? `Kampanye Aktif: ${campaign.name}` : `Kampanye Diajukan: ${campaign.name}`,
      message: isAdminCreated
        ? `Kampanye "${campaign.name}" telah aktif tayang dengan anggaran ${campaign.totalBudget} USD.`
        : `Kampanye "${campaign.name}" berhasil dikirim dan sedang menunggu peninjauan Admin sebelum tayang.`,
      roleContext: 'advertiser',
      category: 'campaign',
      targetTab: 'campaigns',
      relatedId: id,
      createdAt: now,
    });
    void triggerUserSyncFromAuth();
    return campaign;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `ad_campaigns/${id}`);
  }
}

export async function updateAdCampaignDoc(
  campaignId: string,
  updates: Record<string, any>,
  opts?: { clearMaxBidCap?: boolean; syncedCampaign?: AdCampaign }
): Promise<void> {
  const now = new Date().toISOString();
  const sanitized: Record<string, any> = stripUndefined<Record<string, any>>({
    ...updates,
    updatedAt: updates.updatedAt || now,
  });
  if (opts?.clearMaxBidCap) {
    sanitized.maxBidCap = deleteField();
  }
  try {
    await updateDoc(doc(db, 'ad_campaigns', campaignId), sanitized);
    if (opts?.syncedCampaign) {
      const serverSnapshot: AdCampaign = stripUndefined({ ...opts.syncedCampaign });
      if (opts.clearMaxBidCap) {
        delete serverSnapshot.maxBidCap;
      }
      await syncSingleCampaignToServer(serverSnapshot);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `ad_campaigns/${campaignId}`);
  }
}

function readAdvMetricsCache(advertiserId: string): Record<string, { impressions: number; validClicks: number; conversions: number; spentBudget: number; updatedAt?: string }> {
  try {
    if (typeof window === 'undefined') return {};
    const raw = window.localStorage.getItem(`shortlinku_adv_metrics_${advertiserId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAdvMetricsCache(
  advertiserId: string,
  items: AdCampaign[]
): void {
  try {
    if (typeof window === 'undefined') return;
    const prev = readAdvMetricsCache(advertiserId);
    const next: Record<string, { impressions: number; validClicks: number; conversions: number; spentBudget: number; updatedAt?: string }> = {
      ...prev,
    };
    for (const c of items) {
      if (!c?.id) continue;
      const old = prev[c.id];
      next[c.id] = {
        impressions: Math.max(Number(old?.impressions || 0), Number(c.impressions || 0)),
        validClicks: Math.max(Number(old?.validClicks || 0), Number(c.validClicks || 0)),
        conversions: Math.max(Number(old?.conversions || 0), Number(c.conversions || 0)),
        spentBudget: Math.max(Number(old?.spentBudget || 0), Number(c.spentBudget || 0)),
        updatedAt: c.updatedAt || old?.updatedAt,
      };
    }
    window.localStorage.setItem(`shortlinku_adv_metrics_${advertiserId}`, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

export async function fetchUserCampaigns(advertiserId: string): Promise<AdCampaign[]> {
  let fsList: AdCampaign[] = [];
  try {
    const q = query(collection(db, 'ad_campaigns'), where('advertiserId', '==', advertiserId));
    const snap = await getDocs(q);
    fsList = snap.docs.map((d) => d.data() as AdCampaign);
  } catch {
    fsList = [];
  }

  const merged = new Map<string, AdCampaign>();
  for (const item of fsList) {
    if (item?.id) merged.set(item.id, item);
  }

  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => '');
    if (idToken) {
      const resp = await fetch('/api/advertiser/campaigns', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        const serverItems: AdCampaign[] = Array.isArray(data?.items) ? data.items : [];
        for (const srv of serverItems) {
          if (!srv?.id) continue;
          const prev = merged.get(srv.id);
          if (!prev) {
            merged.set(srv.id, srv);
          } else {
            const prevUpdated = String(prev.updatedAt || '');
            const srvUpdated = String(srv.updatedAt || '');
            const serverIsNewer = srvUpdated >= prevUpdated;
            const base = serverIsNewer ? prev : srv;
            const newer = serverIsNewer ? srv : prev;
            const combined: AdCampaign = {
              ...base,
              ...newer,
              impressions: Math.max(Number(prev.impressions || 0), Number(srv.impressions || 0)),
              validClicks: Math.max(Number(prev.validClicks || 0), Number(srv.validClicks || 0)),
              conversions: Math.max(Number(prev.conversions || 0), Number(srv.conversions || 0)),
              spentBudget: Math.max(Number(prev.spentBudget || 0), Number(srv.spentBudget || 0)),
              status:
                prev.status === 'completed' || srv.status === 'completed'
                  ? 'completed'
                  : newer.status || base.status,
              updatedAt: serverIsNewer ? srv.updatedAt : prev.updatedAt,
            };
            if (newer.maxBidCap === undefined || newer.maxBidCap === null) {
              delete combined.maxBidCap;
            }
            merged.set(srv.id, combined);
          }
        }
      }
    }
  } catch {
    // Non-blocking fallback to Firestore + cached metrics
  }

  const cached = readAdvMetricsCache(advertiserId);
  const finalItems = Array.from(merged.values()).map((c) => {
    const floor = cached[c.id];
    if (!floor) return c;
    return {
      ...c,
      impressions: Math.max(Number(c.impressions || 0), Number(floor.impressions || 0)),
      validClicks: Math.max(Number(c.validClicks || 0), Number(floor.validClicks || 0)),
      conversions: Math.max(Number(c.conversions || 0), Number(floor.conversions || 0)),
      spentBudget: Math.max(Number(c.spentBudget || 0), Number(floor.spentBudget || 0)),
    };
  });

  if (finalItems.length > 0) {
    writeAdvMetricsCache(advertiserId, finalItems);
  }

  return finalItems.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const KYC_FIRESTORE_ALLOWED_KEYS = new Set([
  'id',
  'userId',
  'username',
  'email',
  'nik',
  'fullName',
  'birthDate',
  'address',
  'ktpImageUrl',
  'selfieImageUrl',
  'ktpImageData',
  'selfieImageData',
  'status',
  'reviewedByType',
  'reviewedById',
  'reviewNote',
  'systemScore',
  'systemDetectedSummary',
  'faceMatched',
  'createdAt',
  'updatedAt',
]);

function toFirestoreKycPayload(verification: IdentityVerification): IdentityVerification {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(verification as Record<string, any>)) {
    if (v !== undefined && KYC_FIRESTORE_ALLOWED_KEYS.has(k)) {
      out[k] = v;
    }
  }
  return out as IdentityVerification;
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

export async function fetchUserIdentityVerifications(userId: string): Promise<IdentityVerification[]> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady().catch(() => {});
  }

  let fsList: IdentityVerification[] = [];
  try {
    const q = query(collection(db, 'identity_verifications'), where('userId', '==', userId));
    const snap = await getDocs(q);
    fsList = snap.docs.map((d) => d.data() as IdentityVerification);
  } catch {
    fsList = [];
  }

  let serverItems: IdentityVerification[] = [];
  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => '');
    if (idToken) {
      const resp = await fetch('/api/kyc/my-requests', {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data?.items)) {
          serverItems = data.items;
        }
      }
    }
  } catch {
    // ignore fallback fetch error
  }

  const merged = new Map<string, IdentityVerification>();
  for (const item of fsList) {
    if (item?.id) merged.set(item.id, item);
  }
  for (const item of serverItems) {
    if (!item?.id) continue;
    merged.set(item.id, mergeKycVerificationRecords(merged.get(item.id), item));
  }

  return Array.from(merged.values()).sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
}

export async function syncIdentityVerificationResultToFirestore(
  userId: string,
  verification: IdentityVerification,
  userPatch: Partial<UserProfile>,
  options?: { alreadySyncedToFirestore?: boolean }
): Promise<void> {
  const now = new Date().toISOString();
  const cleanVerification = stripUndefined(toFirestoreKycPayload(verification));
  const cleanPatch = stripUndefined({
    ...userPatch,
    updatedAt: userPatch.updatedAt || now,
  });

  if (!options?.alreadySyncedToFirestore) {
    try {
      const kycRef = doc(db, 'identity_verifications', verification.id);
      const existingSnap = await getDoc(kycRef).catch(() => null);
      if (!existingSnap || !existingSnap.exists()) {
        await setDoc(kycRef, cleanVerification);
      }
    } catch {
      // Server-side store & encrypted storage retain durability if Firestore client write is blocked (e.g. SMTP-only email verification)
    }
    try {
      await updateDoc(doc(db, 'users', userId), cleanPatch);
    } catch {
      // Non-fatal if server already updated user state
    }
  }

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
  void triggerUserSyncFromAuth();
}

export async function adminReviewIdentityVerificationDoc(
  verification: IdentityVerification,
  decision: 'approved' | 'rejected',
  adminUid: string,
  note: string
): Promise<void> {
  const now = new Date().toISOString();
  const cleanNote =
    note.trim() ||
    (decision === 'approved'
      ? 'Disetujui oleh Admin Panel. Badge Publisher Terverifikasi & penarikan pembayaran diaktifkan.'
      : 'Ditolak oleh Admin Panel. Silakan ajukan ulang dengan foto KTP & wajah yang valid.');

  const batch = writeBatch(db);
  batch.update(doc(db, 'identity_verifications', verification.id), {
    status: decision,
    reviewedByType: 'admin',
    reviewedById: adminUid,
    reviewNote: cleanNote.slice(0, 580),
    updatedAt: now,
  });

  batch.update(doc(db, 'users', verification.userId), {
    identityVerified: decision === 'approved',
    identityVerificationStatus: decision,
    identityVerifiedAt: decision === 'approved' ? now : '',
    identityVerificationId: verification.id,
    identityReviewedByType: 'admin',
    identityRejectionReason: decision === 'rejected' ? cleanNote.slice(0, 480) : '',
    updatedAt: now,
  });

  const notifId = generateId('ntf');
  batch.set(doc(db, 'notifications', notifId), {
    id: notifId,
    userId: verification.userId,
    type: decision === 'approved' ? 'system' : 'warning',
    title:
      decision === 'approved'
        ? 'Verifikasi Identitas Disetujui Admin — Badge Publisher Aktif'
        : 'Verifikasi Identitas Ditolak Admin',
    message: cleanNote.slice(0, 1800),
    isRead: false,
    createdAt: now,
  });

  await batch.commit();
  await writeAuditLog(
    adminUid,
    'admin',
    `KYC_${decision.toUpperCase()}_BY_ADMIN`,
    'identity_verification',
    verification.id,
    `userId=${verification.userId} note=${cleanNote.slice(0, 200)}`
  );
}

export async function createWithdrawalDoc(
  userId: string,
  payload: { amountUsd: number; amountIdr: number; method: string; accountName: string; accountNumber: string }
): Promise<Withdrawal> {
  const now = new Date().toISOString();
  const id = generateId('wd');
  try {
    const uRef = doc(db, 'users', userId);
    const uSnap = await getDoc(uRef);
    if (!uSnap.exists()) throw new Error('Profil pengguna tidak ditemukan.');
    const u = uSnap.data() as UserProfile;
    if (!u.identityVerified && u.identityVerificationStatus !== 'approved') {
      throw new Error(
        'Setiap penarikan pembayaran wajib melakukan Verifikasi Identitas (KTP & Scan Wajah) terlebih dahulu.'
      );
    }
    if ((u.availableBalance || 0) < payload.amountUsd) {
      throw new Error('Saldo tersedia tidak mencukupi.');
    }
    const wd: Withdrawal = stripUndefined({
      id,
      userId,
      amount: payload.amountUsd,
      amountIdr: payload.amountIdr,
      method: payload.method,
      accountName: payload.accountName,
      accountNumber: payload.accountNumber,
      status: 'pending',
      kycVerificationId: u.identityVerificationId || 'verified',
      createdAt: now,
      updatedAt: now,
    });
    const batch = writeBatch(db);
    batch.set(doc(db, 'withdrawals', id), wd);
    batch.update(uRef, {
      availableBalance: Number((u.availableBalance - payload.amountUsd).toFixed(6)),
      pendingBalance: Number(((u.pendingBalance || 0) + payload.amountUsd).toFixed(6)),
      updatedAt: now,
    });
    await batch.commit();
    void upsertClientNotification({
      id: `wd_created_${id}`,
      userId,
      type: 'withdrawal',
      title: `Permintaan Penarikan Dana Diajukan (${payload.method})`,
      message: `Penarikan sebesar $${payload.amountUsd.toFixed(2)} (${payload.method} · ${payload.accountNumber}) sedang diproses dan menunggu tinjauan Admin.`,
      roleContext: 'publisher',
      category: 'withdrawal',
      targetTab: 'withdrawals',
      relatedId: id,
      createdAt: now,
    });
    void triggerUserSyncFromAuth();
    return wd;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `withdrawals/${id}`);
  }
}

export async function fetchUserWithdrawals(userId: string): Promise<Withdrawal[]> {
  try {
    const q = query(collection(db, 'withdrawals'), where('userId', '==', userId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Withdrawal).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'withdrawals');
  }
}

export async function createAdvertiserTopupDoc(
  userId: string,
  payload: {
    id?: string;
    amountIdr: number;
    amountUsd: number;
    method: TopupMethod;
    channel: string;
    paymentCode?: string;
  }
): Promise<AdvertiserTopup> {
  const now = new Date().toISOString();
  const id = payload.id || generateId('top');
  const topup: AdvertiserTopup = stripUndefined({
    id,
    userId,
    amountIdr: Math.round(payload.amountIdr),
    amountUsd: Number(payload.amountUsd.toFixed(4)),
    method: payload.method,
    channel: payload.channel,
    paymentCode: payload.paymentCode,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  });
  try {
    await setDoc(doc(db, 'advertiser_topups', id), topup);
    void upsertClientNotification({
      id: `topup_created_${id}`,
      userId,
      type: 'payment',
      title: `Invoice Top-Up Saldo Dibuat (${payload.channel})`,
      message: `Tagihan top up sebesar $${topup.amountUsd.toFixed(2)} telah dibuat. Silakan selesaikan pembayaran untuk menambah saldo iklan Anda.`,
      roleContext: 'advertiser',
      category: 'payment',
      targetTab: 'billing',
      relatedId: id,
      createdAt: now,
    });
    void triggerUserSyncFromAuth();
    return topup;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `advertiser_topups/${id}`);
  }
}

export async function confirmAdvertiserTopupPaymentDoc(topupId: string, referenceCode: string) {
  try {
    await updateDoc(doc(db, 'advertiser_topups', topupId), {
      status: 'awaiting_verification',
      referenceCode: referenceCode.trim().slice(0, 160),
      updatedAt: new Date().toISOString(),
    });
    const uid = auth.currentUser?.uid;
    if (uid) {
      void upsertClientNotification({
        id: `topup_confirm_${topupId}`,
        userId: uid,
        type: 'payment',
        title: 'Konfirmasi Pembayaran Top-Up Diterima',
        message: `Referensi pembayaran ${referenceCode.trim().slice(0, 60)} tercatat dan sedang menunggu verifikasi saldo oleh Admin.`,
        roleContext: 'advertiser',
        category: 'payment',
        targetTab: 'billing',
        relatedId: topupId,
      });
    }
    void triggerUserSyncFromAuth();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `advertiser_topups/${topupId}`);
  }
}

export async function fetchUserTopups(userId: string): Promise<AdvertiserTopup[]> {
  try {
    const q = query(collection(db, 'advertiser_topups'), where('userId', '==', userId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AdvertiserTopup).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'advertiser_topups');
  }
}

export async function createApiKeyDoc(userId: string, name: string): Promise<{ apiKey: ApiKey; rawKey: string; rawSecret: string }> {
  const now = new Date().toISOString();
  const id = generateId('key');
  const rawToken = generateShortCode(24);
  const rawSecret = `sec_${generateShortCode(32)}`;
  const rawKey = `sk_live_${id}_${rawToken}`;
  const keyHash = bcrypt.hashSync(rawKey, 8);
  const secretHash = bcrypt.hashSync(rawSecret, 8);

  const apiKey: ApiKey = {
    id,
    userId,
    name: name || 'Default Integration Key',
    keyPrefix: `sk_live_${id.slice(0, 10)}...`,
    keyHash,
    secretHash,
    rateLimitPerMin: 120,
    requestsCount: 0,
    status: 'active',
    createdAt: now,
  };

  try {
    await setDoc(doc(db, 'api_keys', id), apiKey);
    return { apiKey, rawKey, rawSecret };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `api_keys/${id}`);
  }
}

export async function fetchUserApiKeys(userId: string): Promise<ApiKey[]> {
  try {
    const q = query(collection(db, 'api_keys'), where('userId', '==', userId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ApiKey).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'api_keys');
  }
}

export async function revokeApiKeyDoc(keyId: string) {
  try {
    await updateDoc(doc(db, 'api_keys', keyId), { status: 'revoked' });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `api_keys/${keyId}`);
  }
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
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady().catch(() => {});
  }
  const idToken = await auth.currentUser?.getIdToken().catch(() => '');
  const now = input.createdAt || new Date().toISOString();
  const safeId = (input.id || generateId('ntf')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);

  let serverItem: NotificationItem | null = null;
  if (idToken) {
    try {
      const resp = await fetch('/api/notifications', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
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
        if (data?.item) serverItem = data.item as NotificationItem;
      }
    } catch {
      // Fallback gracefully
    }
  }

  // Firestore rules strictly permit client creates with type in ['warning', 'system']
  if ((input.type === 'warning' || input.type === 'system') && auth.currentUser?.uid === input.userId) {
    try {
      const existing = await getDoc(doc(db, 'notifications', safeId)).catch(() => null);
      if (!existing?.exists()) {
        await setDoc(doc(db, 'notifications', safeId), {
          id: safeId,
          userId: input.userId,
          type: input.type,
          title: input.title.slice(0, 160),
          message: input.message.slice(0, 2000),
          isRead: Boolean(serverItem?.isRead),
          ...(serverItem?.readAt ? { readAt: serverItem.readAt } : {}),
          ...(input.roleContext ? { roleContext: input.roleContext } : {}),
          ...(input.category ? { category: input.category.slice(0, 64) } : {}),
          ...(input.targetTab ? { targetTab: input.targetTab.slice(0, 64) } : {}),
          ...(input.relatedId ? { relatedId: input.relatedId.slice(0, 128) } : {}),
          createdAt: serverItem?.createdAt || now,
        });
      }
    } catch {
      // Non-fatal
    }
  }

  return (
    serverItem || {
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
    }
  );
}

export async function markNotificationsRead(
  userId: string,
  items: NotificationItem[],
  roleContext?: 'publisher' | 'advertiser'
): Promise<{ markedIds: string[]; readAt: string }> {
  const ids = items.map((i) => i.id).filter(Boolean);
  const now = new Date().toISOString();
  if (ids.length === 0) return { markedIds: [], readAt: now };
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady().catch(() => {});
  }
  const idToken = await auth.currentUser?.getIdToken().catch(() => '');
  const tasks: Promise<any>[] = [];

  if (idToken) {
    tasks.push(
      fetch('/api/notifications/read', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          ids,
          ...(roleContext ? { roleContext } : {}),
        }),
      }).catch(() => null)
    );
  }

  for (const item of items) {
    const isShared = item.userId === 'all' || !item.roleContext || item.roleContext === 'both';
    if (item.userId === userId && (!roleContext || !isShared)) {
      tasks.push(
        updateDoc(doc(db, 'notifications', item.id), { isRead: true, readAt: item.readAt || now })
          .catch(() => updateDoc(doc(db, 'notifications', item.id), { isRead: true }))
          .catch(() => null)
      );
    }
  }

  await Promise.allSettled(tasks);
  return { markedIds: ids, readAt: now };
}

export async function markAllNotificationsRead(
  userId: string,
  items: NotificationItem[],
  roleContext?: 'publisher' | 'advertiser'
): Promise<{ markedIds: string[]; readAt: string }> {
  const ids = items.map((i) => i.id).filter(Boolean);
  const now = new Date().toISOString();
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady().catch(() => {});
  }
  const idToken = await auth.currentUser?.getIdToken().catch(() => '');
  const tasks: Promise<any>[] = [];

  if (idToken) {
    tasks.push(
      fetch('/api/notifications/read-all', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          ids,
          ...(roleContext ? { roleContext } : {}),
        }),
      }).catch(() => null)
    );
  }

  for (const item of items) {
    const isShared = item.userId === 'all' || !item.roleContext || item.roleContext === 'both';
    if (item.userId === userId && !item.isRead && (!roleContext || !isShared)) {
      tasks.push(
        updateDoc(doc(db, 'notifications', item.id), { isRead: true, readAt: item.readAt || now })
          .catch(() => updateDoc(doc(db, 'notifications', item.id), { isRead: true }))
          .catch(() => null)
      );
    }
  }

  await Promise.allSettled(tasks);
  return { markedIds: ids, readAt: now };
}

export async function fetchUserNotifications(
  userId: string,
  roleContext?: 'publisher' | 'advertiser'
): Promise<NotificationItem[]> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady().catch(() => {});
  }
  const idToken = await auth.currentUser?.getIdToken().catch(() => '');
  const queryRole = roleContext ? `?roleContext=${encodeURIComponent(roleContext)}` : '';

  const [fsPersonal, fsGlobal, serverItems] = await Promise.all([
    getDocs(query(collection(db, 'notifications'), where('userId', '==', userId)))
      .then((snap) => snap.docs.map((d) => d.data() as NotificationItem))
      .catch(() => [] as NotificationItem[]),
    getDocs(query(collection(db, 'notifications'), where('userId', '==', 'all')))
      .then((snap) => snap.docs.map((d) => d.data() as NotificationItem))
      .catch(() => [] as NotificationItem[]),
    idToken
      ? fetch(`/api/notifications${queryRole}`, {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: 'no-store',
        })
          .then(async (r) => {
            if (!r.ok) return [] as NotificationItem[];
            const data = await r.json().catch(() => null);
            return Array.isArray(data?.items) ? (data.items as NotificationItem[]) : [];
          })
          .catch(() => [] as NotificationItem[])
      : Promise.resolve([] as NotificationItem[]),
  ]);

  const merged = new Map<string, NotificationItem>();
  for (const item of [...fsPersonal, ...fsGlobal]) {
    if (!item?.id) continue;
    if (roleContext && item.roleContext && item.roleContext !== roleContext && item.roleContext !== 'both') {
      continue;
    }
    merged.set(item.id, item);
  }
  for (const srv of serverItems) {
    if (!srv?.id) continue;
    if (roleContext && srv.roleContext && srv.roleContext !== roleContext && srv.roleContext !== 'both') {
      continue;
    }
    const prev = merged.get(srv.id);
    if (!prev) {
      merged.set(srv.id, srv);
    } else {
      const isShared = srv.userId === 'all' || !srv.roleContext || srv.roleContext === 'both';
      const isRead = isShared && roleContext ? Boolean(srv.isRead) : Boolean(prev.isRead || srv.isRead);
      const readAt = isRead ? srv.readAt || prev.readAt : undefined;
      merged.set(srv.id, {
        ...prev,
        ...srv,
        isRead,
        ...(readAt ? { readAt } : {}),
      });
    }
  }

  return Array.from(merged.values()).sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
}

export async function createSupportTicketDoc(userId: string, payload: { subject: string; category: string; message: string; priority?: SupportTicket['priority'] }): Promise<SupportTicket> {
  const now = new Date().toISOString();
  const id = generateId('tkt');
  const ticket: SupportTicket = {
    id,
    userId,
    subject: payload.subject,
    category: payload.category,
    ...(payload.priority ? { priority: payload.priority } : {}),
    message: payload.message,
    status: 'open',
    createdAt: now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'support_tickets', id), ticket);
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => '');
      if (idToken) {
        await fetch('/api/support/tickets', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(ticket),
        });
      }
    } catch {
      // non-fatal server mirror sync
    }
    void triggerUserSyncFromAuth();
    return ticket;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `support_tickets/${id}`);
  }
}

export async function fetchUserTickets(userId: string): Promise<SupportTicket[]> {
  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => '');
    const [fsList, srvList] = await Promise.all([
      getDocs(query(collection(db, 'support_tickets'), where('userId', '==', userId))).then((snap) =>
        snap.docs.map((d) => d.data() as SupportTicket)
      ),
      idToken
        ? fetch('/api/support/tickets', {
            headers: { Authorization: `Bearer ${idToken}` },
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => (Array.isArray(d?.tickets) ? (d.tickets as SupportTicket[]) : []))
            .catch(() => [] as SupportTicket[])
        : Promise.resolve([] as SupportTicket[]),
    ]);

    const merged = new Map<string, SupportTicket>();
    for (const ft of fsList) {
      if (ft?.id) merged.set(ft.id, ft);
    }
    for (const st of srvList) {
      if (!st?.id) continue;
      const prev = merged.get(st.id);
      if (!prev) {
        merged.set(st.id, st);
      } else {
        const srvNewer = String(st.updatedAt || '') > String(prev.updatedAt || '');
        const base = srvNewer ? prev : st;
        const newer = srvNewer ? st : prev;
        merged.set(st.id, {
          ...base,
          ...newer,
          adminReply: newer.adminReply || prev.adminReply || st.adminReply,
          messageCount: st.messageCount ?? prev.messageCount,
          lastChatMessage: st.lastChatMessage || prev.lastChatMessage,
          lastChatRole: st.lastChatRole || prev.lastChatRole,
          lastChatAt: st.lastChatAt || prev.lastChatAt,
          hasUnreadUserReply: st.hasUnreadUserReply ?? prev.hasUnreadUserReply,
        });
      }
    }

    return Array.from(merged.values()).sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'support_tickets');
  }
}

export async function writeAuditLog(actorId: string, actorRole: string, action: string, targetType: string, targetId: string, details = '') {
  try {
    const id = generateId('aud');
    const log: AuditLog = {
      id,
      actorId,
      actorRole,
      action,
      targetType,
      targetId,
      details: details.slice(0, 950),
      createdAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'audit_logs', id), log);
  } catch {
    // non-fatal audit failure
  }
}

// --- ADMIN FULL-CONTROL OPERATIONS ---
export async function adminFetchAllData() {
  const [usersSnap, linksSnap, directSnap, webSnap, adsenseSnap, cmpSnap, wdSnap, topupsSnap, clicksSnap, ticketsSnap, auditSnap, kycSnap, rates, settings] = await Promise.all([
    getDocs(collection(db, 'users')),
    getDocs(collection(db, 'short_links')),
    getDocs(collection(db, 'direct_links')),
    getDocs(collection(db, 'websites')),
    getDocs(collection(db, 'adsense_integrations')),
    getDocs(collection(db, 'ad_campaigns')),
    getDocs(collection(db, 'withdrawals')),
    getDocs(collection(db, 'advertiser_topups')),
    getDocs(collection(db, 'link_clicks')),
    getDocs(collection(db, 'support_tickets')),
    getDocs(collection(db, 'audit_logs')),
    getDocs(collection(db, 'identity_verifications')).catch(() => null),
    getCountryCpmRates(),
    getPlatformSettings(),
  ]);

  const result = {
    users: usersSnap.docs.map((d) => d.data() as UserProfile),
    shortLinks: linksSnap.docs.map((d) => d.data() as ShortLink).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    directLinks: directSnap.docs.map((d) => d.data() as DirectLink).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    websites: webSnap.docs.map((d) => d.data() as Website).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    adsenseConfigs: adsenseSnap.docs.map((d) => d.data() as AdSenseIntegration),
    campaigns: cmpSnap.docs.map((d) => d.data() as AdCampaign).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    withdrawals: wdSnap.docs.map((d) => d.data() as Withdrawal).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    topups: topupsSnap.docs.map((d) => d.data() as AdvertiserTopup).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    clicks: clicksSnap.docs.map((d) => d.data() as LinkClick).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    tickets: ticketsSnap.docs.map((d) => d.data() as SupportTicket).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    auditLogs: auditSnap.docs.map((d) => d.data() as AuditLog).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    identityVerifications: kycSnap
      ? kycSnap.docs.map((d) => d.data() as IdentityVerification).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      : [],
    cpmRates: rates,
    settings,
  };

  try {
    const idToken = await auth.currentUser?.getIdToken();
    if (idToken) {
      await fetch('/api/admin/sync-state', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(result),
      });
    }
  } catch {
    // non-fatal sync to mirror store
  }

  return result;
}

export async function syncCurrentUserSnapshotToServer(
  firebaseUser: User,
  profile: UserProfile,
  privateInfo: UserPrivate,
  opts?: { full?: boolean }
) {
  try {
    const idToken = await firebaseUser.getIdToken();
    if (!idToken) return;
    const uid = firebaseUser.uid;
    writeLocalUserSnapshot(uid, profile, privateInfo);

    // Throttle heavy 10-collection Firestore queries to at most once every 5 minutes per session
    const syncKey = `shortlinku_full_sync_ts_${uid}`;
    let shouldFullSync = Boolean(opts?.full) && !firestoreQuotaDegraded;
    if (!shouldFullSync && !firestoreQuotaDegraded) {
      try {
        const lastTs = Number(sessionStorage.getItem(syncKey) || 0);
        if (!lastTs || Date.now() - lastTs > 5 * 60 * 1000) {
          shouldFullSync = true;
        }
      } catch {
        shouldFullSync = false;
      }
    }

    if (!shouldFullSync) {
      await fetch('/api/sync/user-state', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ profile, privateInfo }),
      });
      return;
    }

    try {
      sessionStorage.setItem(syncKey, String(Date.now()));
    } catch {
      // ignore
    }

    const [shortLinks, directLinks, websites, adsenseConfigs, campaigns, withdrawals, topups, clicksSnap, tickets, identityVerifications] =
      await Promise.all([
        fetchUserShortLinks(uid).catch(() => []),
        fetchUserDirectLinks(uid).catch(() => []),
        fetchUserWebsites(uid).catch(() => []),
        fetchUserAdSense(uid).catch(() => []),
        fetchUserCampaigns(uid).catch(() => []),
        fetchUserWithdrawals(uid).catch(() => []),
        fetchUserTopups(uid).catch(() => []),
        getDocs(query(collection(db, 'link_clicks'), where('ownerId', '==', uid))).catch(() => null),
        fetchUserTickets(uid).catch(() => []),
        fetchUserIdentityVerifications(uid).catch(() => []),
      ]);

    const clicks = clicksSnap ? clicksSnap.docs.map((d) => d.data() as LinkClick) : [];

    if (
      profile.role === 'advertiser' ||
      profile.role === 'both' ||
      profile.role === 'admin' ||
      profile.role === 'super_admin'
    ) {
      void setDoc(
        doc(db, 'public_advertisers', uid),
        {
          advertiserId: uid,
          displayName: String(profile.fullName || profile.username || 'Pengiklan Shortlinku').slice(0, 120),
          username: String(profile.username || uid.slice(0, 12)).slice(0, 64),
          country: String(privateInfo.country || 'Indonesia').slice(0, 80),
          identityVerified: Boolean(profile.identityVerified),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      ).catch(() => {});
    }

    await fetch('/api/sync/user-state', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        profile,
        privateInfo,
        shortLinks,
        directLinks,
        websites,
        adsenseConfigs,
        campaigns,
        withdrawals,
        topups,
        clicks,
        tickets,
        identityVerifications,
      }),
    });
  } catch {
    // non-fatal background sync
  }
}

export async function triggerUserSyncFromAuth() {
  try {
    const user = auth.currentUser;
    if (!user) return;
    const [p, privSnap] = await Promise.all([
      getUserProfileDoc(user.uid),
      getDoc(doc(db, 'users', user.uid, 'private', 'info')).catch(() => null),
    ]);
    if (!p) return;
    const priv: UserPrivate = privSnap && privSnap.exists()
      ? (privSnap.data() as UserPrivate)
      : {
          uid: user.uid,
          email: user.email || '',
          phone: '',
          country: 'Indonesia',
          language: 'id',
          timezone: 'Asia/Jakarta',
          twoFactorEnabled: false,
          emailNotifications: true,
          privacyPublicProfile: false,
          emailVerified: Boolean(user.emailVerified),
          updatedAt: new Date().toISOString(),
        };
    await syncCurrentUserSnapshotToServer(user, p, priv);
  } catch {
    // ignore
  }
}

export async function getAdminAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
    if (token) headers['Authorization'] = `Bearer ${token}`;
  } catch {
    // ignore token error
  }
  try {
    const rawSession =
      sessionStorage.getItem('shortlinku_admin_session') ||
      localStorage.getItem('shortlinku_admin_session');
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
      const resp = await fetch('/api/admin/themes', { headers });
      if (resp.ok) {
        const json = await resp.json();
        return normalizeGlobalWebsiteThemeStatePayload(json);
      }
    }
    const resp = await fetch('/api/public/theme');
    if (resp.ok) {
      const json = await resp.json();
      return normalizeGlobalWebsiteThemeStatePayload(json);
    }
  } catch {
    // fallback to Firestore directly if server fetch temporarily fails
  }
  try {
    if (!firestoreQuotaDegraded) {
      const [cfgSnap, themesSnap] = await Promise.all([
        getDoc(doc(db, 'website_theme_config', 'global')),
        getDocs(collection(db, 'website_themes')),
      ]);
      const cfg = cfgSnap.exists() ? (cfgSnap.data() as any) : null;
      const themes = themesSnap.docs.map((d) => d.data() as WebsiteTheme);
      return normalizeGlobalWebsiteThemeStatePayload({
        ...(cfg || {}),
        themes,
      });
    }
  } catch {
    // ignore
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

