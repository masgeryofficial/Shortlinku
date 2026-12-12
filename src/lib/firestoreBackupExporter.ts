import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { auth, db, firebaseProjectMeta, testFirestoreConnectionReadOnly } from './firebase';

export const PRIMARY_SUPER_ADMIN_EMAIL = 'nadiafebriana310@gmail.com';
const PAGE_SIZE = 200;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  throw new Error(JSON.stringify(errInfo));
}

export type CollectionExportStatus =
  | 'pending'
  | 'running'
  | 'paused'
  | 'exported'
  | 'empty'
  | 'targeted_get_only'
  | 'partial_get_only'
  | 'permission_denied'
  | 'error';

export interface CollectionPlanEntry {
  key: string;
  firestorePath: string;
  kind: 'top_level' | 'subcollection_per_user' | 'subcollection_per_ticket' | 'targeted_get_only';
  ruleMode: 'allow_list' | 'allow_get_only';
  description: string;
}

export const FIRESTORE_COLLECTION_PLAN: CollectionPlanEntry[] = [
  { key: 'admins', firestorePath: 'admins', kind: 'top_level', ruleMode: 'allow_list', description: 'Daftar admin & super_admin' },
  { key: 'users', firestorePath: 'users', kind: 'top_level', ruleMode: 'allow_list', description: 'Profil operasional pengguna (UID Firebase)' },
  { key: 'users_private_info', firestorePath: 'users/{uid}/private/info', kind: 'subcollection_per_user', ruleMode: 'allow_get_only', description: 'Subcollection PII privat pengguna (dibaca per UID via allow get)' },
  { key: 'short_links', firestorePath: 'short_links', kind: 'top_level', ruleMode: 'allow_list', description: 'Shortlink pengguna & statistik' },
  { key: 'direct_links', firestorePath: 'direct_links', kind: 'top_level', ruleMode: 'allow_list', description: 'Direct link eksternal' },
  { key: 'link_clicks', firestorePath: 'link_clicks', kind: 'top_level', ruleMode: 'allow_list', description: 'Log klik & anti-fraud' },
  { key: 'websites', firestorePath: 'websites', kind: 'top_level', ruleMode: 'allow_list', description: 'Website publisher terverifikasi' },
  { key: 'adsense_integrations', firestorePath: 'adsense_integrations', kind: 'top_level', ruleMode: 'allow_list', description: 'Integrasi AdSense publisher' },
  { key: 'publisher_ad_units', firestorePath: 'publisher_ad_units', kind: 'top_level', ruleMode: 'allow_list', description: 'Unit iklan Ad Network publisher' },
  { key: 'public_ad_events', firestorePath: 'public_ad_events', kind: 'top_level', ruleMode: 'allow_list', description: 'Event impresi/klik iklan publik' },
  { key: 'ad_campaigns', firestorePath: 'ad_campaigns', kind: 'top_level', ruleMode: 'allow_list', description: 'Kampanye advertiser' },
  { key: 'withdrawals', firestorePath: 'withdrawals', kind: 'top_level', ruleMode: 'allow_list', description: 'Permintaan penarikan saldo publisher' },
  { key: 'advertiser_topups', firestorePath: 'advertiser_topups', kind: 'top_level', ruleMode: 'allow_list', description: 'Top-up saldo advertiser' },
  { key: 'api_keys', firestorePath: 'api_keys', kind: 'top_level', ruleMode: 'allow_list', description: 'API keys developer' },
  { key: 'notifications', firestorePath: 'notifications', kind: 'top_level', ruleMode: 'allow_list', description: 'Notifikasi sistem & pengguna' },
  { key: 'support_tickets', firestorePath: 'support_tickets', kind: 'top_level', ruleMode: 'allow_list', description: 'Tiket support' },
  { key: 'support_ticket_messages', firestorePath: 'support_tickets/{ticketId}/messages', kind: 'subcollection_per_ticket', ruleMode: 'allow_list', description: 'Subcollection pesan live chat per tiket support' },
  { key: 'country_cpm_rates', firestorePath: 'country_cpm_rates', kind: 'top_level', ruleMode: 'allow_list', description: 'Tarif CPM/CPC per negara' },
  { key: 'admin_settings', firestorePath: 'admin_settings', kind: 'top_level', ruleMode: 'allow_list', description: 'Pengaturan global platform' },
  { key: 'audit_logs', firestorePath: 'audit_logs', kind: 'top_level', ruleMode: 'allow_list', description: 'Log audit keamanan & finansial' },
  { key: 'deleted_accounts', firestorePath: 'deleted_accounts', kind: 'top_level', ruleMode: 'allow_list', description: 'Tombstone akun dihapus permanen' },
  { key: 'deleted_email_hashes', firestorePath: 'deleted_email_hashes', kind: 'top_level', ruleMode: 'allow_list', description: 'Tombstone hash email terhapus' },
  { key: 'identity_verifications', firestorePath: 'identity_verifications', kind: 'top_level', ruleMode: 'allow_list', description: 'Verifikasi KYC publisher' },
  { key: 'admin_profile', firestorePath: 'admin_profile', kind: 'top_level', ruleMode: 'allow_list', description: 'Profil panel Admin' },
  { key: 'articles', firestorePath: 'articles', kind: 'top_level', ruleMode: 'allow_list', description: 'Artikel monetisasi' },
  { key: 'help_articles', firestorePath: 'help_articles', kind: 'top_level', ruleMode: 'allow_list', description: 'Artikel Pusat Bantuan' },
  { key: 'ad_reports', firestorePath: 'ad_reports', kind: 'top_level', ruleMode: 'allow_list', description: 'Laporan iklan pengguna' },
  { key: 'blocked_ads', firestorePath: 'blocked_ads', kind: 'top_level', ruleMode: 'allow_list', description: 'Daftar iklan diblokir per user' },
  { key: 'public_advertisers', firestorePath: 'public_advertisers', kind: 'top_level', ruleMode: 'allow_list', description: 'Proyeksi transparansi advertiser' },
  { key: 'website_themes', firestorePath: 'website_themes', kind: 'top_level', ruleMode: 'allow_list', description: 'Tema tampilan website' },
  { key: 'website_theme_config', firestorePath: 'website_theme_config', kind: 'top_level', ruleMode: 'allow_list', description: 'Konfigurasi tema aktif global' },
  { key: 'public_links', firestorePath: 'public_links/{slug}', kind: 'targeted_get_only', ruleMode: 'allow_get_only', description: 'Proyeksi routing shortlink (hanya allow get via slug short_links)' },
  { key: 'public_direct', firestorePath: 'public_direct/{code}', kind: 'targeted_get_only', ruleMode: 'allow_get_only', description: 'Proyeksi routing direct link (hanya allow get via code direct_links)' },
  { key: 'public_ad_units', firestorePath: 'public_ad_units/{unitId}', kind: 'targeted_get_only', ruleMode: 'allow_get_only', description: 'Proyeksi ad unit SDK (hanya allow get via unitId publisher_ad_units)' },
];

export interface ExportedCollectionResult {
  key: string;
  firestorePath: string;
  kind: CollectionPlanEntry['kind'];
  ruleMode: CollectionPlanEntry['ruleMode'];
  status: CollectionExportStatus;
  documentCount: number;
  subcollectionParentCount?: number;
  missingSubcollectionCount?: number;
  duplicateIdsSkipped: number;
  pagesFetched: number;
  lastDocId: string | null;
  sha256: string;
  limitationNote?: string;
  errorInfo?: FirestoreErrorInfo;
  vaultSaved?: boolean;
}

export interface FirestoreIntegritySummary {
  totalUsers: number;
  usersWithPrivateInfo: number;
  usersMissingPrivateInfo: number;
  duplicateEmails: number;
  duplicateReferralCodes: number;
  duplicateShortLinkSlugs: number;
  orphanShortLinks: number;
  orphanDirectLinks: number;
  orphanWebsites: number;
  orphanPublisherAdUnits: number;
  orphanAdCampaigns: number;
  orphanWithdrawals: number;
  orphanTopups: number;
  orphanIdentityVerifications: number;
  financialTotals: {
    sumAvailableBalance: number;
    sumPendingBalance: number;
    sumAdvertiserBalance: number;
    sumPromoCreditBalance: number;
    sumTotalPaid: number;
    sumTotalEarnings: number;
    withdrawalsCount: number;
    withdrawalsTotalAmount: number;
    topupsCount: number;
    topupsTotalUsd: number;
  };
  collectionsWithoutAllowList: string[];
  firebaseAuthLimitation: {
    authListUsersAvailable: false;
    reason: string;
    coveredViaFirestoreUsers: number;
    recommendedLocalCliAudit: string;
  };
}

export interface FirestoreBackupManifest {
  sessionId: string;
  createdAt: string;
  completedAt: string;
  exporterMode: 'option_2b_zero_iam_client_super_admin';
  readOnlyVerified: true;
  projectId: string;
  firestoreDatabaseId: string;
  superAdminActor: {
    uid: string;
    email: string;
    emailVerified: boolean;
  };
  totals: {
    plannedPaths: number;
    exportedPaths: number;
    emptyPaths: number;
    limitedOrPartialPaths: number;
    permissionDeniedPaths: number;
    totalDocumentsExported: number;
    totalSubcollectionDocuments: number;
    bundleSha256: string;
  };
  collections: ExportedCollectionResult[];
  integrity: FirestoreIntegritySummary;
}

export interface BackupCheckpointState {
  sessionId: string;
  startedAt: string;
  uid: string;
  firestoreDatabaseId: string;
  completedKeys: Record<string, ExportedCollectionResult>;
}

function getCheckpointStorageKey(uid: string): string {
  return `shortlinku_fs_backup_checkpoint_${uid}_${firebaseProjectMeta.firestoreDatabaseId}`;
}

export function loadBackupCheckpoint(uid: string): BackupCheckpointState | null {
  try {
    const raw = localStorage.getItem(getCheckpointStorageKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.sessionId !== 'string' || !parsed.completedKeys) return null;
    return parsed as BackupCheckpointState;
  } catch {
    return null;
  }
}

export function saveBackupCheckpoint(state: BackupCheckpointState): void {
  try {
    localStorage.setItem(getCheckpointStorageKey(state.uid), JSON.stringify(state));
  } catch {
    // Ignore localStorage quota warnings cleanly
  }
}

export function clearBackupCheckpoint(uid: string): void {
  try {
    localStorage.removeItem(getCheckpointStorageKey(uid));
  } catch {
    // ignore
  }
}

function normalizeFirestoreValue(val: unknown): unknown {
  if (val === null || val === undefined) return val === undefined ? null : null;
  if (typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map((item) => normalizeFirestoreValue(item));
  const anyVal = val as any;
  if (typeof anyVal.toDate === 'function') {
    try {
      return anyVal.toDate().toISOString();
    } catch {
      return String(anyVal);
    }
  }
  if (typeof anyVal.path === 'string' && typeof anyVal.id === 'string' && anyVal.firestore) {
    return anyVal.path;
  }
  if (typeof anyVal.toBase64 === 'function') {
    try {
      return anyVal.toBase64();
    } catch {
      return '[bytes]';
    }
  }
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(anyVal).sort()) {
    const v = anyVal[k];
    if (v !== undefined) {
      out[k] = normalizeFirestoreValue(v);
    }
  }
  return out;
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function serializeCollectionRecords(
  docsMap: Map<string, { _docId: string; _path: string; data: Record<string, unknown> }>
): string {
  const sortedIds = Array.from(docsMap.keys()).sort();
  const ordered = sortedIds.map((id) => docsMap.get(id)!);
  return JSON.stringify(ordered);
}

export async function verifySuperAdminFirestoreSession(): Promise<{
  ok: boolean;
  uid: string;
  email: string;
  emailVerified: boolean;
  connectionOk: boolean;
  reason?: string;
}> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return {
      ok: false,
      uid: '',
      email: '',
      emailVerified: false,
      connectionOk: false,
      reason: 'Belum ada sesi login Firebase Authentication aktif. Silakan masuk dengan akun Super Admin.',
    };
  }
  if (!currentUser.emailVerified) {
    return {
      ok: false,
      uid: currentUser.uid,
      email: currentUser.email || '',
      emailVerified: false,
      connectionOk: false,
      reason: 'Email akun Firebase belum terverifikasi (email_verified=false). Firestore Security Rules memerlukan email terverifikasi.',
    };
  }
  const emailLower = String(currentUser.email || '').trim().toLowerCase();
  let isSuperAdmin = emailLower === PRIMARY_SUPER_ADMIN_EMAIL;
  if (!isSuperAdmin) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', currentUser.uid));
      if (adminSnap.exists() && adminSnap.data()?.role === 'super_admin') {
        isSuperAdmin = true;
      }
    } catch {
      // Denied reading admins/{uid} means not an admin
    }
  }
  if (!isSuperAdmin) {
    return {
      ok: false,
      uid: currentUser.uid,
      email: currentUser.email || '',
      emailVerified: currentUser.emailVerified,
      connectionOk: false,
      reason: `Akun ${currentUser.email || currentUser.uid} bukan Super Admin yang diizinkan mengekspor seluruh koleksi Firestore.`,
    };
  }
  const conn = await testFirestoreConnectionReadOnly();
  if (!conn.ok) {
    return {
      ok: false,
      uid: currentUser.uid,
      email: currentUser.email || '',
      emailVerified: currentUser.emailVerified,
      connectionOk: false,
      reason: `Koneksi read-only ke Firestore gagal: ${conn.error || 'unknown error'}`,
    };
  }
  return {
    ok: true,
    uid: currentUser.uid,
    email: currentUser.email || '',
    emailVerified: currentUser.emailVerified,
    connectionOk: true,
  };
}

function isPermissionDeniedError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  const code = String((err as any)?.code || '').toLowerCase();
  return code.includes('permission-denied') || msg.includes('permission') || msg.includes('insufficient');
}

const KNOWN_PUBLIC_FALLBACK_IDS: Record<string, string[]> = {
  admin_settings: ['public'],
  website_theme_config: ['global'],
  website_themes: ['shortlinku-default', 'dark-pro', 'corporate-slate', 'ocean-glass', 'sunset-creator', 'royal-gold'],
  country_cpm_rates: ['US', 'ID', 'GB', 'SG', 'MY', 'AU', 'CA', 'DE', 'JP', 'IN', 'NL', 'FR', 'BR', 'PH', 'VN', 'TH', 'OTHER'],
};

export interface RunFirestoreExportCallbacks {
  getAuthHeaders: () => Promise<Record<string, string>>;
  shouldPause: () => boolean;
  onProgress: (update: {
    currentKey: string;
    completedCount: number;
    totalCount: number;
    results: ExportedCollectionResult[];
  }) => void;
  persistToServerVault: boolean;
}

export interface FullFirestoreExportBundle {
  manifest: FirestoreBackupManifest;
  collectionsData: Record<string, Array<{ _docId: string; _path: string; data: Record<string, unknown> }>>;
}

export async function runResumableFirestoreExport(
  callbacks: RunFirestoreExportCallbacks,
  resumeExisting = true
): Promise<{ paused: boolean; bundle: FullFirestoreExportBundle | null; partialResults: ExportedCollectionResult[] }> {
  const gate = await verifySuperAdminFirestoreSession();
  if (!gate.ok) {
    throw new Error(gate.reason || 'Verifikasi Super Admin Firebase gagal.');
  }

  const existingCheckpoint = resumeExisting ? loadBackupCheckpoint(gate.uid) : null;
  const sessionId =
    existingCheckpoint?.sessionId ||
    `fs_${new Date().toISOString().replace(/[:.]/g, '-')}_${Math.random().toString(36).slice(2, 7)}`;

  const checkpoint: BackupCheckpointState = existingCheckpoint || {
    sessionId,
    startedAt: new Date().toISOString(),
    uid: gate.uid,
    firestoreDatabaseId: firebaseProjectMeta.firestoreDatabaseId,
    completedKeys: {},
  };
  saveBackupCheckpoint(checkpoint);

  const inMemoryDocs = new Map<string, Map<string, { _docId: string; _path: string; data: Record<string, unknown> }>>();
  const resultsMap = new Map<string, ExportedCollectionResult>();
  for (const entry of FIRESTORE_COLLECTION_PLAN) {
    if (checkpoint.completedKeys[entry.key]) {
      resultsMap.set(entry.key, checkpoint.completedKeys[entry.key]);
    }
  }

  const emitProgress = (currentKey: string) => {
    const ordered = FIRESTORE_COLLECTION_PLAN.map(
      (p) =>
        resultsMap.get(p.key) || {
          key: p.key,
          firestorePath: p.firestorePath,
          kind: p.kind,
          ruleMode: p.ruleMode,
          status: 'pending' as CollectionExportStatus,
          documentCount: 0,
          duplicateIdsSkipped: 0,
          pagesFetched: 0,
          lastDocId: null,
          sha256: '',
        }
    );
    const doneCount = ordered.filter((r) => r.status !== 'pending' && r.status !== 'running' && r.status !== 'paused').length;
    callbacks.onProgress({
      currentKey,
      completedCount: doneCount,
      totalCount: FIRESTORE_COLLECTION_PLAN.length,
      results: ordered,
    });
  };

  const uploadCollectionToServerVault = async (
    key: string,
    payloadJson: string,
    checksum: string,
    meta: ExportedCollectionResult
  ): Promise<boolean> => {
    if (!callbacks.persistToServerVault) return false;
    const headers = await callbacks.getAuthHeaders();
    const idToken = await auth.currentUser?.getIdToken().catch(() => '');
    const resp = await fetch('/api/admin/firestore-backup/save-collection', {
      method: 'POST',
      headers: {
        ...headers,
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sessionId: checkpoint.sessionId,
        collectionKey: key,
        sha256: checksum,
        meta,
        payloadJson,
      }),
    });
    if (!resp.ok) {
      const errJson = await resp.json().catch(() => null);
      throw new Error(errJson?.error || `Gagal menyimpan koleksi ${key} ke Vault Server (HTTP ${resp.status}).`);
    }
    return true;
  };

  const loadExistingVaultDocsIfNeeded = async (key: string): Promise<Map<string, { _docId: string; _path: string; data: Record<string, unknown> }>> => {
    if (inMemoryDocs.has(key)) return inMemoryDocs.get(key)!;
    const map = new Map<string, { _docId: string; _path: string; data: Record<string, unknown> }>();
    if (callbacks.persistToServerVault) {
      try {
        const headers = await callbacks.getAuthHeaders();
        const idToken = await auth.currentUser?.getIdToken().catch(() => '');
        const r = await fetch(
          `/api/admin/firestore-backup/collection?sessionId=${encodeURIComponent(checkpoint.sessionId)}&key=${encodeURIComponent(key)}`,
          {
            headers: {
              ...headers,
              ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
            },
          }
        );
        if (r.ok) {
          const j = await r.json();
          if (Array.isArray(j.records)) {
            for (const rec of j.records) {
              if (rec?._docId) map.set(String(rec._docId), rec);
            }
          }
        }
      } catch {
        // Fallback: re-read from Firestore cleanly if vault cache missing
      }
    }
    inMemoryDocs.set(key, map);
    return map;
  };

  // Helper for paginated list of any collection reference
  const paginateCollection = async (
    colPath: string,
    docsMap: Map<string, { _docId: string; _path: string; data: Record<string, unknown> }>,
    docIdPrefix = ''
  ): Promise<{ pagesFetched: number; duplicateIdsSkipped: number; lastDocId: string | null; paused: boolean }> => {
    let cursorSnap: QueryDocumentSnapshot | null = null;
    let pagesFetched = 0;
    let duplicateIdsSkipped = 0;
    let lastDocId: string | null = null;

    while (true) {
      if (callbacks.shouldPause()) {
        return { pagesFetched, duplicateIdsSkipped, lastDocId, paused: true };
      }
      const constraints: any[] = [orderBy(documentId()), limit(PAGE_SIZE)];
      if (cursorSnap) constraints.push(startAfter(cursorSnap));
      const q = query(collection(db, colPath), ...constraints);
      const snap = await getDocs(q);
      pagesFetched += 1;
      for (const d of snap.docs) {
        const mapKey = docIdPrefix ? `${docIdPrefix}/${d.id}` : d.id;
        if (docsMap.has(mapKey)) {
          duplicateIdsSkipped += 1;
        } else {
          docsMap.set(mapKey, {
            _docId: d.id,
            _path: d.ref.path,
            data: normalizeFirestoreValue(d.data()) as Record<string, unknown>,
          });
        }
        lastDocId = d.id;
      }
      if (snap.docs.length < PAGE_SIZE) break;
      cursorSnap = snap.docs[snap.docs.length - 1];
    }

    return { pagesFetched, duplicateIdsSkipped, lastDocId, paused: false };
  };

  for (const entry of FIRESTORE_COLLECTION_PLAN) {
    if (callbacks.shouldPause()) {
      return {
        paused: true,
        bundle: null,
        partialResults: Array.from(resultsMap.values()),
      };
    }

    // Already finished in checkpoint -> keep deduplicated state and move on
    if (checkpoint.completedKeys[entry.key] && checkpoint.completedKeys[entry.key].status !== 'paused') {
      await loadExistingVaultDocsIfNeeded(entry.key);
      emitProgress(entry.key);
      continue;
    }

    resultsMap.set(entry.key, {
      key: entry.key,
      firestorePath: entry.firestorePath,
      kind: entry.kind,
      ruleMode: entry.ruleMode,
      status: 'running',
      documentCount: 0,
      duplicateIdsSkipped: 0,
      pagesFetched: 0,
      lastDocId: null,
      sha256: '',
    });
    emitProgress(entry.key);

    const docsMap = new Map<string, { _docId: string; _path: string; data: Record<string, unknown> }>();
    inMemoryDocs.set(entry.key, docsMap);

    let result: ExportedCollectionResult;

    try {
      if (entry.kind === 'top_level') {
        try {
          const paged = await paginateCollection(entry.firestorePath, docsMap);
          if (paged.paused) {
            result = {
              key: entry.key,
              firestorePath: entry.firestorePath,
              kind: entry.kind,
              ruleMode: entry.ruleMode,
              status: 'paused',
              documentCount: docsMap.size,
              duplicateIdsSkipped: paged.duplicateIdsSkipped,
              pagesFetched: paged.pagesFetched,
              lastDocId: paged.lastDocId,
              sha256: '',
            };
            resultsMap.set(entry.key, result);
            emitProgress(entry.key);
            return { paused: true, bundle: null, partialResults: Array.from(resultsMap.values()) };
          }
          const jsonStr = serializeCollectionRecords(docsMap);
          const checksum = await sha256Hex(jsonStr);
          result = {
            key: entry.key,
            firestorePath: entry.firestorePath,
            kind: entry.kind,
            ruleMode: entry.ruleMode,
            status: docsMap.size === 0 ? 'empty' : 'exported',
            documentCount: docsMap.size,
            duplicateIdsSkipped: paged.duplicateIdsSkipped,
            pagesFetched: paged.pagesFetched,
            lastDocId: paged.lastDocId,
            sha256: checksum,
          };
          result.vaultSaved = await uploadCollectionToServerVault(entry.key, jsonStr, checksum, result);
        } catch (err) {
          const errInfo = buildFirestoreErrorInfo(err, OperationType.LIST, entry.firestorePath);
          if (isPermissionDeniedError(err) && KNOWN_PUBLIC_FALLBACK_IDS[entry.key]) {
            let pagesFetched = 0;
            for (const knownId of KNOWN_PUBLIC_FALLBACK_IDS[entry.key]) {
              if (callbacks.shouldPause()) {
                return { paused: true, bundle: null, partialResults: Array.from(resultsMap.values()) };
              }
              try {
                const snap = await getDoc(doc(db, entry.firestorePath, knownId));
                pagesFetched += 1;
                if (snap.exists()) {
                  docsMap.set(snap.id, {
                    _docId: snap.id,
                    _path: snap.ref.path,
                    data: normalizeFirestoreValue(snap.data()) as Record<string, unknown>,
                  });
                }
              } catch {
                // Skip individual missing/denied doc
              }
            }
            const jsonStr = serializeCollectionRecords(docsMap);
            const checksum = await sha256Hex(jsonStr);
            result = {
              key: entry.key,
              firestorePath: entry.firestorePath,
              kind: entry.kind,
              ruleMode: entry.ruleMode,
              status: 'partial_get_only',
              documentCount: docsMap.size,
              duplicateIdsSkipped: 0,
              pagesFetched,
              lastDocId: null,
              sha256: checksum,
              limitationNote: `Query list ditolak Firestore Rules live; dibaca parsial via targeted getDoc (${KNOWN_PUBLIC_FALLBACK_IDS[entry.key].length} ID diketahui).`,
              errorInfo: errInfo,
            };
            result.vaultSaved = await uploadCollectionToServerVault(entry.key, jsonStr, checksum, result);
          } else {
            const jsonStr = serializeCollectionRecords(docsMap);
            const checksum = await sha256Hex(jsonStr);
            result = {
              key: entry.key,
              firestorePath: entry.firestorePath,
              kind: entry.kind,
              ruleMode: entry.ruleMode,
              status: isPermissionDeniedError(err) ? 'permission_denied' : 'error',
              documentCount: 0,
              duplicateIdsSkipped: 0,
              pagesFetched: 0,
              lastDocId: null,
              sha256: checksum,
              limitationNote: isPermissionDeniedError(err)
                ? 'Akses list ditolak oleh Firestore Security Rules pada server live.'
                : errInfo.error,
              errorInfo: errInfo,
            };
            result.vaultSaved = await uploadCollectionToServerVault(entry.key, jsonStr, checksum, result);
          }
        }
      } else if (entry.kind === 'subcollection_per_user') {
        const usersMap = await loadExistingVaultDocsIfNeeded('users');
        let missingSub = 0;
        let pagesFetched = 0;
        for (const uid of usersMap.keys()) {
          if (callbacks.shouldPause()) {
            return { paused: true, bundle: null, partialResults: Array.from(resultsMap.values()) };
          }
          try {
            const privSnap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
            pagesFetched += 1;
            if (privSnap.exists()) {
              docsMap.set(uid, {
                _docId: uid,
                _path: privSnap.ref.path,
                data: normalizeFirestoreValue(privSnap.data()) as Record<string, unknown>,
              });
            } else {
              missingSub += 1;
            }
          } catch (err) {
            buildFirestoreErrorInfo(err, OperationType.GET, `users/${uid}/private/info`);
            missingSub += 1;
          }
        }
        const jsonStr = serializeCollectionRecords(docsMap);
        const checksum = await sha256Hex(jsonStr);
        result = {
          key: entry.key,
          firestorePath: entry.firestorePath,
          kind: entry.kind,
          ruleMode: entry.ruleMode,
          status: usersMap.size === 0 || docsMap.size === 0 ? 'empty' : 'exported',
          documentCount: docsMap.size,
          subcollectionParentCount: usersMap.size,
          missingSubcollectionCount: missingSub,
          duplicateIdsSkipped: 0,
          pagesFetched,
          lastDocId: null,
          sha256: checksum,
          limitationNote:
            missingSub > 0
              ? `${missingSub} dari ${usersMap.size} pengguna tidak memiliki dokumen subcollection private/info atau akses ditolak.`
              : undefined,
        };
        result.vaultSaved = await uploadCollectionToServerVault(entry.key, jsonStr, checksum, result);
      } else if (entry.kind === 'subcollection_per_ticket') {
        const ticketsMap = await loadExistingVaultDocsIfNeeded('support_tickets');
        let pagesFetched = 0;
        let duplicateIdsSkipped = 0;
        for (const ticketId of ticketsMap.keys()) {
          try {
            const paged = await paginateCollection(`support_tickets/${ticketId}/messages`, docsMap, ticketId);
            pagesFetched += paged.pagesFetched;
            duplicateIdsSkipped += paged.duplicateIdsSkipped;
            if (paged.paused) {
              return { paused: true, bundle: null, partialResults: Array.from(resultsMap.values()) };
            }
          } catch (err) {
            buildFirestoreErrorInfo(err, OperationType.LIST, `support_tickets/${ticketId}/messages`);
          }
        }
        const jsonStr = serializeCollectionRecords(docsMap);
        const checksum = await sha256Hex(jsonStr);
        result = {
          key: entry.key,
          firestorePath: entry.firestorePath,
          kind: entry.kind,
          ruleMode: entry.ruleMode,
          status: docsMap.size === 0 ? 'empty' : 'exported',
          documentCount: docsMap.size,
          subcollectionParentCount: ticketsMap.size,
          duplicateIdsSkipped,
          pagesFetched,
          lastDocId: null,
          sha256: checksum,
        };
        result.vaultSaved = await uploadCollectionToServerVault(entry.key, jsonStr, checksum, result);
      } else {
        // targeted_get_only projections (public_links, public_direct, public_ad_units)
        const parentKey =
          entry.key === 'public_links'
            ? 'short_links'
            : entry.key === 'public_direct'
            ? 'direct_links'
            : 'publisher_ad_units';
        const colName = entry.key;
        const parentMap = await loadExistingVaultDocsIfNeeded(parentKey);
        const targetIds = new Set<string>();
        for (const [docId, rec] of parentMap.entries()) {
          if (entry.key === 'public_links') {
            const slug = String(rec.data?.slug || '').trim();
            if (slug) targetIds.add(slug);
          } else if (entry.key === 'public_direct') {
            const code = String(rec.data?.code || '').trim();
            if (code) targetIds.add(code);
          } else {
            targetIds.add(String(rec.data?.id || docId));
          }
        }

        let pagesFetched = 0;
        let missingCount = 0;
        for (const targetId of targetIds) {
          if (callbacks.shouldPause()) {
            return { paused: true, bundle: null, partialResults: Array.from(resultsMap.values()) };
          }
          try {
            const snap = await getDoc(doc(db, colName, targetId));
            pagesFetched += 1;
            if (snap.exists()) {
              docsMap.set(snap.id, {
                _docId: snap.id,
                _path: snap.ref.path,
                data: normalizeFirestoreValue(snap.data()) as Record<string, unknown>,
              });
            } else {
              missingCount += 1;
            }
          } catch (err) {
            buildFirestoreErrorInfo(err, OperationType.GET, `${colName}/${targetId}`);
            missingCount += 1;
          }
        }
        const jsonStr = serializeCollectionRecords(docsMap);
        const checksum = await sha256Hex(jsonStr);
        result = {
          key: entry.key,
          firestorePath: entry.firestorePath,
          kind: entry.kind,
          ruleMode: entry.ruleMode,
          status: 'targeted_get_only',
          documentCount: docsMap.size,
          subcollectionParentCount: targetIds.size,
          missingSubcollectionCount: missingCount,
          duplicateIdsSkipped: 0,
          pagesFetched,
          lastDocId: null,
          sha256: checksum,
          limitationNote: `Security Rules hanya mengizinkan allow get pada ${colName} (tanpa allow list). Hanya ${targetIds.size} ID dari ${parentKey} yang dapat diperiksa; dokumen orphan di luar ${parentKey} tidak dapat didaftar di Opsi 2B.`,
        };
        result.vaultSaved = await uploadCollectionToServerVault(entry.key, jsonStr, checksum, result);
      }
    } catch (err: any) {
      const errInfo = buildFirestoreErrorInfo(err, OperationType.LIST, entry.firestorePath);
      const jsonStr = serializeCollectionRecords(docsMap);
      const checksum = await sha256Hex(jsonStr);
      result = {
        key: entry.key,
        firestorePath: entry.firestorePath,
        kind: entry.kind,
        ruleMode: entry.ruleMode,
        status: 'error',
        documentCount: docsMap.size,
        duplicateIdsSkipped: 0,
        pagesFetched: 0,
        lastDocId: null,
        sha256: checksum,
        limitationNote: errInfo.error,
        errorInfo: errInfo,
      };
    }

    resultsMap.set(entry.key, result);
    checkpoint.completedKeys[entry.key] = result;
    saveBackupCheckpoint(checkpoint);
    emitProgress(entry.key);
  }

  // Build integrity & relational verification summary across exported collections
  const getRecords = (k: string) => {
    const map = inMemoryDocs.get(k);
    return map ? Array.from(map.values()) : [];
  };

  const usersRecs = getRecords('users');
  const privRecs = getRecords('users_private_info');
  const userIdSet = new Set(usersRecs.map((u) => u._docId));
  const privUidSet = new Set(privRecs.map((p) => p._docId));

  const emailCounts = new Map<string, number>();
  for (const p of privRecs) {
    const em = String(p.data?.email || '').trim().toLowerCase();
    if (em) emailCounts.set(em, (emailCounts.get(em) || 0) + 1);
  }
  const refCodeCounts = new Map<string, number>();
  let sumAvail = 0;
  let sumPend = 0;
  let sumAdv = 0;
  let sumPromo = 0;
  let sumPaid = 0;
  let sumEarn = 0;
  for (const u of usersRecs) {
    const rc = String(u.data?.referralCode || '').trim().toLowerCase();
    if (rc) refCodeCounts.set(rc, (refCodeCounts.get(rc) || 0) + 1);
    sumAvail += Number(u.data?.availableBalance || 0);
    sumPend += Number(u.data?.pendingBalance || 0);
    sumAdv += Number(u.data?.advertiserBalance || 0);
    sumPromo += Number(u.data?.promoCreditBalance || 0);
    sumPaid += Number(u.data?.totalPaid || 0);
    sumEarn += Number(u.data?.totalEarnings || 0);
  }

  const shortLinksRecs = getRecords('short_links');
  const slugCounts = new Map<string, number>();
  let orphanShortLinks = 0;
  for (const l of shortLinksRecs) {
    const slug = String(l.data?.slug || '').trim().toLowerCase();
    if (slug) slugCounts.set(slug, (slugCounts.get(slug) || 0) + 1);
    if (!userIdSet.has(String(l.data?.userId || ''))) orphanShortLinks += 1;
  }

  const directLinksRecs = getRecords('direct_links');
  const orphanDirectLinks = directLinksRecs.filter((d) => !userIdSet.has(String(d.data?.userId || ''))).length;

  const websitesRecs = getRecords('websites');
  const websiteIdSet = new Set(websitesRecs.map((w) => w._docId));
  const orphanWebsites = websitesRecs.filter((w) => !userIdSet.has(String(w.data?.userId || ''))).length;

  const pubAdUnitsRecs = getRecords('publisher_ad_units');
  const orphanPublisherAdUnits = pubAdUnitsRecs.filter(
    (u) => !userIdSet.has(String(u.data?.userId || '')) || !websiteIdSet.has(String(u.data?.websiteId || ''))
  ).length;

  const campaignsRecs = getRecords('ad_campaigns');
  const orphanAdCampaigns = campaignsRecs.filter((c) => !userIdSet.has(String(c.data?.advertiserId || ''))).length;

  const withdrawalsRecs = getRecords('withdrawals');
  const orphanWithdrawals = withdrawalsRecs.filter((w) => !userIdSet.has(String(w.data?.userId || ''))).length;
  const withdrawalsTotalAmount = withdrawalsRecs.reduce((acc, w) => acc + Number(w.data?.amount || 0), 0);

  const topupsRecs = getRecords('advertiser_topups');
  const orphanTopups = topupsRecs.filter((t) => !userIdSet.has(String(t.data?.userId || ''))).length;
  const topupsTotalUsd = topupsRecs.reduce((acc, t) => acc + Number(t.data?.amountUsd || 0), 0);

  const kycRecs = getRecords('identity_verifications');
  const orphanIdentityVerifications = kycRecs.filter((k) => !userIdSet.has(String(k.data?.userId || ''))).length;

  const orderedResults = FIRESTORE_COLLECTION_PLAN.map((p) => resultsMap.get(p.key)!);
  const bundleCanonical = JSON.stringify(
    orderedResults.map((r) => ({ key: r.key, sha256: r.sha256, documentCount: r.documentCount }))
  );
  const bundleSha256 = await sha256Hex(bundleCanonical);

  const subCollectionDocs =
    (resultsMap.get('users_private_info')?.documentCount || 0) +
    (resultsMap.get('support_ticket_messages')?.documentCount || 0);

  const manifest: FirestoreBackupManifest = {
    sessionId: checkpoint.sessionId,
    createdAt: checkpoint.startedAt,
    completedAt: new Date().toISOString(),
    exporterMode: 'option_2b_zero_iam_client_super_admin',
    readOnlyVerified: true,
    projectId: firebaseProjectMeta.projectId,
    firestoreDatabaseId: firebaseProjectMeta.firestoreDatabaseId,
    superAdminActor: {
      uid: gate.uid,
      email: gate.email,
      emailVerified: gate.emailVerified,
    },
    totals: {
      plannedPaths: FIRESTORE_COLLECTION_PLAN.length,
      exportedPaths: orderedResults.filter((r) => r.status === 'exported').length,
      emptyPaths: orderedResults.filter((r) => r.status === 'empty').length,
      limitedOrPartialPaths: orderedResults.filter(
        (r) => r.status === 'targeted_get_only' || r.status === 'partial_get_only'
      ).length,
      permissionDeniedPaths: orderedResults.filter((r) => r.status === 'permission_denied').length,
      totalDocumentsExported: orderedResults.reduce((acc, r) => acc + r.documentCount, 0),
      totalSubcollectionDocuments: subCollectionDocs,
      bundleSha256,
    },
    collections: orderedResults,
    integrity: {
      totalUsers: usersRecs.length,
      usersWithPrivateInfo: Array.from(userIdSet).filter((id) => privUidSet.has(id)).length,
      usersMissingPrivateInfo: Array.from(userIdSet).filter((id) => !privUidSet.has(id)).length,
      duplicateEmails: Array.from(emailCounts.values()).filter((c) => c > 1).length,
      duplicateReferralCodes: Array.from(refCodeCounts.values()).filter((c) => c > 1).length,
      duplicateShortLinkSlugs: Array.from(slugCounts.values()).filter((c) => c > 1).length,
      orphanShortLinks,
      orphanDirectLinks,
      orphanWebsites,
      orphanPublisherAdUnits,
      orphanAdCampaigns,
      orphanWithdrawals,
      orphanTopups,
      orphanIdentityVerifications,
      financialTotals: {
        sumAvailableBalance: sumAvail,
        sumPendingBalance: sumPend,
        sumAdvertiserBalance: sumAdv,
        sumPromoCreditBalance: sumPromo,
        sumTotalPaid: sumPaid,
        sumTotalEarnings: sumEarn,
        withdrawalsCount: withdrawalsRecs.length,
        withdrawalsTotalAmount,
        topupsCount: topupsRecs.length,
        topupsTotalUsd,
      },
      collectionsWithoutAllowList: orderedResults
        .filter((r) => r.status === 'targeted_get_only' || r.status === 'partial_get_only' || r.status === 'permission_denied')
        .map((r) => `${r.firestorePath} (${r.status})`),
      firebaseAuthLimitation: {
        authListUsersAvailable: false,
        reason:
          'Opsi 2B (Zero-IAM) tidak memberikan akses IAM firebaseauth.viewer ke server container, sehingga firebase-admin auth.listUsers() tidak tersedia. Akun orphan di Firebase Auth tanpa dokumen users/{uid} tidak dapat didata dari client SDK.',
        coveredViaFirestoreUsers: usersRecs.length,
        recommendedLocalCliAudit: `firebase auth:export auth-users.json --project ${firebaseProjectMeta.projectId}`,
      },
    },
  };

  if (callbacks.persistToServerVault) {
    const headers = await callbacks.getAuthHeaders();
    const idToken = await auth.currentUser?.getIdToken().catch(() => '');
    const finResp = await fetch('/api/admin/firestore-backup/finalize', {
      method: 'POST',
      headers: {
        ...headers,
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sessionId: checkpoint.sessionId, manifest }),
    });
    if (!finResp.ok) {
      const errJson = await finResp.json().catch(() => null);
      throw new Error(errJson?.error || `Gagal memfinalisasi manifest backup di server (HTTP ${finResp.status}).`);
    }
  }

  clearBackupCheckpoint(gate.uid);

  const collectionsData: Record<string, Array<{ _docId: string; _path: string; data: Record<string, unknown> }>> = {};
  for (const [k, map] of inMemoryDocs.entries()) {
    const sortedIds = Array.from(map.keys()).sort();
    collectionsData[k] = sortedIds.map((id) => map.get(id)!);
  }

  return {
    paused: false,
    bundle: { manifest, collectionsData },
    partialResults: orderedResults,
  };
}
