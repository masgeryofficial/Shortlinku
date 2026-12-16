import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import type {
  PublicTestimonial,
  TestimonialSyncHealth,
  TestimonialVerificationStatus,
} from '../types';
import { auth, db, firebaseProjectMeta } from './firebase';
import {
  INITIAL_FIVE_TESTIMONIAL_SLOTS,
  isPublicTestimonialVisible,
  mergeTestimonialSlotsNonDestructively,
  normalizeTestimonialSlot,
} from './testimonialsModel';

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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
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
  throw new Error(JSON.stringify(errInfo));
}

export function extractReadableFirestoreError(err: unknown): {
  message: string;
  quotaExceeded: boolean;
  permissionDenied: boolean;
} {
  const raw = err instanceof Error ? err.message : String(err || '');
  let innerMsg = raw;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.error === 'string') {
      innerMsg = parsed.error;
    }
  } catch {
    // plain message
  }
  const lower = innerMsg.toLowerCase();
  const quotaExceeded = lower.includes('quota exceeded') || lower.includes('resource-exhausted');
  const permissionDenied =
    lower.includes('missing or insufficient permissions') || lower.includes('permission-denied');

  if (quotaExceeded) {
    return {
      quotaExceeded: true,
      permissionDenied: false,
      message: `Kuota harian Firebase Firestore terlampaui (reset pukul 00:00 waktu Pasifik). Upgrade database di Console: https://console.firebase.google.com/project/${firebaseProjectMeta.projectId}/firestore/databases/${firebaseProjectMeta.firestoreDatabaseId}/data?openUpgradeDialog=true`,
    };
  }
  if (permissionDenied) {
    return {
      quotaExceeded: false,
      permissionDenied: true,
      message: 'Akses Firebase Firestore ditolak. Pastikan Anda login dengan akun Firebase Admin yang email-nya terverifikasi.',
    };
  }
  return {
    quotaExceeded: false,
    permissionDenied: false,
    message: innerMsg || 'Gagal menghubungi Firebase Firestore.',
  };
}

export async function testFirestoreTestimonialsConnection(): Promise<{
  ok: boolean;
  error?: string;
}> {
  try {
    await getDocFromServer(doc(db, 'admin_settings', 'public'));
    return { ok: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err || 'Firestore offline');
    return { ok: false, error: msg };
  }
}

export function toFirestoreTestimonialDoc(
  slot: PublicTestimonial,
  idx: number,
  updatedBy = 'admin'
): Record<string, any> {
  const nowIso = new Date().toISOString();
  const norm = normalizeTestimonialSlot(slot, idx, nowIso);
  const seed = INITIAL_FIVE_TESTIMONIAL_SLOTS[norm.slotIndex ? norm.slotIndex - 1 : idx];
  const safeAvatar =
    norm.avatarUrl && norm.avatarUrl.length <= 240000
      ? norm.avatarUrl
      : seed.avatarUrl || '';

  return {
    id: norm.id,
    slotIndex: norm.slotIndex || idx + 1,
    name: norm.name || seed.name,
    role: norm.role || seed.role,
    media: norm.media || norm.company || seed.media || 'Website',
    company: norm.company || norm.media || seed.media || 'Website',
    quote: norm.quote || seed.quote,
    avatarUrl: safeAvatar,
    avatarSource: norm.avatarSource || 'external_url',
    rating: 5,
    enabled: norm.enabled !== false,
    verificationStatus: norm.verificationStatus || 'ai_sample',
    publicationApproved: norm.publicationApproved !== false,
    isSampleIllustration: norm.isSampleIllustration !== false,
    version: Math.max(1, Math.trunc(Number(norm.version) || 1)),
    syncStatus: 'synced',
    lastSyncedNeonAt: norm.lastSyncedNeonAt || norm.updatedAt || nowIso,
    lastSyncedFirebaseAt: nowIso,
    syncError: '',
    updatedBy: String(updatedBy || auth.currentUser?.uid || 'admin').slice(0, 128),
    createdAt: norm.updatedAt || nowIso,
    updatedAt: norm.updatedAt || nowIso,
  };
}

async function writeSlotDocStrictly(slot: PublicTestimonial, idx: number, actorUid: string): Promise<string> {
  const nowIso = new Date().toISOString();
  const payload = toFirestoreTestimonialDoc(slot, idx, actorUid);
  const path = `homepage_testimonials/${payload.id}`;
  try {
    await setDoc(doc(db, 'homepage_testimonials', payload.id), payload, { merge: true });
    return nowIso;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncSlotToFirestore(
  slot: PublicTestimonial,
  slotZeroIdx: number,
  allSlotsForCompat?: PublicTestimonial[]
): Promise<{
  ok: boolean;
  slotId: string;
  syncedAt?: string;
  error?: string;
  quotaExceeded?: boolean;
}> {
  const actor = auth.currentUser;
  if (!actor || !actor.emailVerified) {
    return {
      ok: false,
      slotId: slot.id,
      error: 'Sesi Firebase Admin belum login / email belum terverifikasi. Data disimpan aman di Neon & masuk antrean outbox.',
    };
  }
  try {
    const syncedAt = await writeSlotDocStrictly(slot, slotZeroIdx, actor.uid);
    if (Array.isArray(allSlotsForCompat) && allSlotsForCompat.length > 0) {
      const compatSlots = allSlotsForCompat.slice(0, 5).map((s, idx) =>
        toFirestoreTestimonialDoc(
          s.id === slot.id ? { ...s, syncStatus: 'synced', lastSyncedFirebaseAt: syncedAt } : s,
          idx,
          actor.uid
        )
      );
      try {
        const publicDocRef = doc(db, 'admin_settings', 'public');
        const snap = await getDoc(publicDocRef);
        const existingData = snap.exists() ? snap.data() : { id: 'public', siteName: 'SHORTLINKU', minWithdrawalIdr: 50000 };
        await setDoc(
          publicDocRef,
          {
            ...existingData,
            id: 'public',
            testimonials: compatSlots,
            updatedAt: syncedAt,
          },
          { merge: true }
        );
      } catch {
        // Primary collection homepage_testimonials already persisted; keep going cleanly
      }
    }
    return { ok: true, slotId: slot.id, syncedAt };
  } catch (err) {
    const parsed = extractReadableFirestoreError(err);
    return {
      ok: false,
      slotId: slot.id,
      error: parsed.message,
      quotaExceeded: parsed.quotaExceeded,
    };
  }
}

export async function syncAllSlotsToFirestore(slots: PublicTestimonial[]): Promise<{
  okCount: number;
  results: Array<{ slotId: string; version?: number; ok: boolean; error?: string; syncedAt?: string }>;
}> {
  const actor = auth.currentUser;
  if (!actor || !actor.emailVerified) {
    return {
      okCount: 0,
      results: slots.map((s) => ({
        slotId: s.id,
        version: s.version || 1,
        ok: false,
        error: 'Sesi Firebase Admin belum aktif; menunggu login Firebase Admin untuk sinkronisasi.',
      })),
    };
  }

  const results: Array<{ slotId: string; version?: number; ok: boolean; error?: string; syncedAt?: string }> = [];
  for (let idx = 0; idx < slots.length; idx += 1) {
    const slot = slots[idx];
    const res = await syncSlotToFirestore(
      slot,
      idx,
      idx === slots.length - 1 ? slots : undefined
    );
    results.push({
      slotId: slot.id,
      version: slot.version || 1,
      ok: res.ok,
      syncedAt: res.syncedAt,
      ...(res.error ? { error: res.error } : {}),
    });
  }

  return {
    okCount: results.filter((r) => r.ok).length,
    results,
  };
}

export async function fetchTestimonialsFromFirestoreAdmin(): Promise<{
  ok: boolean;
  slots: PublicTestimonial[];
  error?: string;
}> {
  const actor = auth.currentUser;
  if (!actor) {
    return { ok: false, slots: [], error: 'Belum login Firebase Admin.' };
  }
  const path = 'homepage_testimonials';
  try {
    const q = query(collection(db, path), limit(5));
    const snap = await getDocs(q);
    if (snap.empty) {
      return { ok: true, slots: [] };
    }
    const rawList = snap.docs.map((d) => d.data());
    rawList.sort((a: any, b: any) => (Number(a?.slotIndex) || 99) - (Number(b?.slotIndex) || 99));
    return {
      ok: true,
      slots: mergeTestimonialSlotsNonDestructively(rawList),
    };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.LIST, path);
    } catch (wrapped) {
      const parsed = extractReadableFirestoreError(wrapped);
      return { ok: false, slots: [], error: parsed.message };
    }
  }
}

export async function fetchTestimonialsFromFirestorePublic(): Promise<PublicTestimonial[]> {
  const path = 'homepage_testimonials';
  try {
    const q = query(
      collection(db, path),
      where('enabled', '==', true),
      where('publicationApproved', '==', true),
      limit(5)
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      return snap.docs
        .map((d, idx) => normalizeTestimonialSlot(d.data(), idx))
        .filter((item) => isPublicTestimonialVisible(item))
        .sort((a, b) => (a.slotIndex || 99) - (b.slotIndex || 99))
        .slice(0, 5);
    }
  } catch {
    // fallback below to admin_settings/public
  }

  try {
    const publicSnap = await getDoc(doc(db, 'admin_settings', 'public'));
    if (publicSnap.exists()) {
      const data = publicSnap.data();
      if (Array.isArray(data?.testimonials)) {
        return data.testimonials
          .map((item: any, idx: number) => normalizeTestimonialSlot(item, idx))
          .filter((item: PublicTestimonial) => isPublicTestimonialVisible(item))
          .slice(0, 5);
      }
    }
  } catch {
    // final graceful fallback
  }

  return [];
}

// --- Backend Admin REST Helpers (/api/admin/testimonials*) ---

export async function apiFetchAdminTestimonials(
  getHeaders: (extra?: Record<string, string>) => Promise<Record<string, string>>
): Promise<{
  ok: boolean;
  slots: PublicTestimonial[];
  health: TestimonialSyncHealth | null;
  error?: string;
}> {
  const headers = await getHeaders();
  const res = await fetch('/api/admin/testimonials', { headers, cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Gagal memuat testimoni (${res.status}).`);
  }
  return {
    ok: Boolean(data?.ok),
    slots: Array.isArray(data?.slots) ? data.slots : [],
    health: data?.health || null,
  };
}

export async function apiSaveSingleTestimonialSlot(
  slotId: string,
  payload: Partial<PublicTestimonial>,
  getHeaders: (extra?: Record<string, string>) => Promise<Record<string, string>>,
  idempotencyKey?: string
): Promise<{
  ok: boolean;
  slot: PublicTestimonial;
  slots: PublicTestimonial[];
  outboxId: string;
}> {
  const idem = idempotencyKey || `slot_${slotId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const headers = await getHeaders({
    'Content-Type': 'application/json',
    'x-idempotency-key': idem,
  });
  const res = await fetch(`/api/admin/testimonials/${encodeURIComponent(slotId)}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ ...payload, idempotencyKey: idem }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Gagal menyimpan slot testimoni (${res.status}).`);
  }
  return data;
}

export async function apiUploadTestimonialAvatar(
  slotId: string,
  mimeType: string,
  dataBase64: string,
  getHeaders: (extra?: Record<string, string>) => Promise<Record<string, string>>
): Promise<{
  ok: boolean;
  avatarUrl: string;
  slot: PublicTestimonial;
  slots: PublicTestimonial[];
}> {
  const headers = await getHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch(`/api/admin/testimonials/${encodeURIComponent(slotId)}/avatar`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ mimeType, dataBase64 }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Gagal mengunggah foto profil (${res.status}).`);
  }
  return data;
}

export async function apiToggleTestimonialSlot(
  slotId: string,
  enabled: boolean,
  getHeaders: (extra?: Record<string, string>) => Promise<Record<string, string>>
): Promise<{ ok: boolean; slot: PublicTestimonial; slots: PublicTestimonial[] }> {
  const headers = await getHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch(`/api/admin/testimonials/${encodeURIComponent(slotId)}/toggle`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ enabled }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Gagal mengubah status aktif (${res.status}).`);
  }
  return data;
}

export async function apiUpdateTestimonialVerification(
  slotId: string,
  verificationStatus: TestimonialVerificationStatus,
  getHeaders: (extra?: Record<string, string>) => Promise<Record<string, string>>
): Promise<{ ok: boolean; slot: PublicTestimonial; slots: PublicTestimonial[] }> {
  const headers = await getHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch(`/api/admin/testimonials/${encodeURIComponent(slotId)}/verification`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ verificationStatus }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Gagal memperbarui status verifikasi (${res.status}).`);
  }
  return data;
}

export async function apiUpdateTestimonialApproval(
  slotId: string,
  publicationApproved: boolean,
  getHeaders: (extra?: Record<string, string>) => Promise<Record<string, string>>
): Promise<{ ok: boolean; slot: PublicTestimonial; slots: PublicTestimonial[] }> {
  const headers = await getHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch(`/api/admin/testimonials/${encodeURIComponent(slotId)}/approval`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ publicationApproved }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Gagal memperbarui persetujuan publikasi (${res.status}).`);
  }
  return data;
}

export async function apiAckTestimonialFirebaseSync(
  results: Array<{ slotId: string; version?: number; ok: boolean; error?: string; syncedAt?: string }>,
  getHeaders: (extra?: Record<string, string>) => Promise<Record<string, string>>
): Promise<{ ok: boolean; slots: PublicTestimonial[]; health?: TestimonialSyncHealth | null }> {
  const headers = await getHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch('/api/admin/testimonials/sync-ack', {
    method: 'POST',
    headers,
    body: JSON.stringify({ results }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Gagal mencatat status sinkronisasi Firebase (${res.status}).`);
  }
  return data;
}

export async function apiSyncOrRecoverTestimonials(
  firebaseSlots: PublicTestimonial[],
  getHeaders: (extra?: Record<string, string>) => Promise<Record<string, string>>
): Promise<{
  ok: boolean;
  slots: PublicTestimonial[];
  recoveredSlots: string[];
  health: TestimonialSyncHealth | null;
}> {
  const headers = await getHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch('/api/admin/testimonials/sync', {
    method: 'POST',
    headers,
    body: JSON.stringify({ firebaseSlots }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Gagal menyinkronkan testimoni (${res.status}).`);
  }
  return data;
}
