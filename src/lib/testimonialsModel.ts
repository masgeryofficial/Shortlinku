import type {
  PublicTestimonial,
  TestimonialAvatarSource,
  TestimonialSyncStatus,
  TestimonialVerificationStatus,
} from '../types';

export const TESTIMONIAL_SLOT_IDS = [
  'tst_slot_1',
  'tst_slot_2',
  'tst_slot_3',
  'tst_slot_4',
  'tst_slot_5',
] as const;

export type TestimonialSlotId = (typeof TESTIMONIAL_SLOT_IDS)[number];

export const INITIAL_FIVE_TESTIMONIAL_SLOTS: PublicTestimonial[] = [
  {
    id: 'tst_slot_1',
    slotIndex: 1,
    name: 'Nadia Kusuma',
    role: 'Content Creator',
    media: 'YouTube',
    company: 'YouTube',
    quote:
      'Sejak memakai SHORTLINKU, saya bisa merapikan seluruh tautan deskripsi video dan memantau klik per negara dari satu dashboard tanpa perlu spreadsheet terpisah.',
    avatarUrl: '/assets/testimonials/slot_1.jpg',
    avatarSource: 'ai_generated_asset',
    rating: 5,
    enabled: true,
    verificationStatus: 'ai_sample',
    publicationApproved: true,
    isSampleIllustration: true,
    version: 1,
    syncStatus: 'pending_firebase',
  },
  {
    id: 'tst_slot_2',
    slotIndex: 2,
    name: 'Rizky Pratama',
    role: 'Digital Marketer',
    media: 'Instagram',
    company: 'Instagram',
    quote:
      'Alur pembuatan kampanye Advertiser di SHORTLINKU terasa ringkas. Penyesuaian bid CPC dan kontrol anggaran harian mudah dibaca bahkan saat mengelola banyak materi promosi.',
    avatarUrl: '/assets/testimonials/slot_2.jpg',
    avatarSource: 'ai_generated_asset',
    rating: 5,
    enabled: true,
    verificationStatus: 'ai_sample',
    publicationApproved: true,
    isSampleIllustration: true,
    version: 1,
    syncStatus: 'pending_firebase',
  },
  {
    id: 'tst_slot_3',
    slotIndex: 3,
    name: 'Clara Wijaya',
    role: 'Blogger',
    media: 'Blog',
    company: 'Blog',
    quote:
      'Pembagian antara Direct Link dan Short Link sangat membantu monetisasi artikel blog saya. Tampilan statistik hariannya jelas, cepat dimuat, dan mudah dipahami.',
    avatarUrl: '/assets/testimonials/slot_3.jpg',
    avatarSource: 'ai_generated_asset',
    rating: 5,
    enabled: true,
    verificationStatus: 'ai_sample',
    publicationApproved: true,
    isSampleIllustration: true,
    version: 1,
    syncStatus: 'pending_firebase',
  },
  {
    id: 'tst_slot_4',
    slotIndex: 4,
    name: 'Bagas Santoso',
    role: 'Publisher',
    media: 'Website',
    company: 'Website',
    quote:
      'Integrasi slot iklan Publisher serta pelacakan klik valid berjalan konsisten setiap hari. Proses penarikan saldo juga terstruktur dan transparan sejak awal.',
    avatarUrl: '/assets/testimonials/slot_4.jpg',
    avatarSource: 'ai_generated_asset',
    rating: 5,
    enabled: true,
    verificationStatus: 'ai_sample',
    publicationApproved: true,
    isSampleIllustration: true,
    version: 1,
    syncStatus: 'pending_firebase',
  },
  {
    id: 'tst_slot_5',
    slotIndex: 5,
    name: 'Dewi Anggraini',
    role: 'Online Business Owner',
    media: 'Facebook',
    company: 'Facebook',
    quote:
      'Dashboard SHORTLINKU memudahkan tim kami membagikan tautan katalog produk sekaligus mengevaluasi traffic paling efektif untuk promosi toko online.',
    avatarUrl: '/assets/testimonials/slot_5.jpg',
    avatarSource: 'ai_generated_asset',
    rating: 5,
    enabled: true,
    verificationStatus: 'ai_sample',
    publicationApproved: true,
    isSampleIllustration: true,
    version: 1,
    syncStatus: 'pending_firebase',
  },
];

export function resolveSlotIndex(slotId: string, fallbackIdx = 0): number {
  const m = /^tst_slot_([1-5])$/.exec(String(slotId || '').trim());
  if (m) return Number(m[1]);
  return Math.min(5, Math.max(1, fallbackIdx + 1));
}

export function normalizeVerificationStatus(
  raw: unknown,
  fallback: TestimonialVerificationStatus = 'ai_sample'
): TestimonialVerificationStatus {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'verified_real' || s === 'verified') return 'verified_real';
  if (s === 'pending_verification' || s === 'pending' || s === 'unverified') {
    return 'pending_verification';
  }
  if (s === 'ai_sample' || s === 'sample' || s === 'illustration') return 'ai_sample';
  return fallback;
}

export function normalizeSyncStatus(
  raw: unknown,
  fallback: TestimonialSyncStatus = 'pending_firebase'
): TestimonialSyncStatus {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'synced') return 'synced';
  if (s === 'pending_firebase') return 'pending_firebase';
  if (s === 'pending_neon') return 'pending_neon';
  if (s === 'sync_error') return 'sync_error';
  return fallback;
}

export function normalizeAvatarSource(
  raw: unknown,
  avatarUrl: string
): TestimonialAvatarSource {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'ai_generated_asset' || s === 'uploaded_vault' || s === 'external_url') {
    return s;
  }
  if (avatarUrl.startsWith('/assets/testimonials/')) return 'ai_generated_asset';
  if (avatarUrl.startsWith('/api/public/testimonials/assets/') || avatarUrl.startsWith('data:image/')) {
    return 'uploaded_vault';
  }
  return 'external_url';
}

export function isTestimonialSlotEmpty(slot: Partial<PublicTestimonial> | null | undefined): boolean {
  if (!slot || typeof slot !== 'object') return true;
  return String(slot.name || '').trim().length === 0 && String(slot.quote || '').trim().length === 0;
}

export function normalizeTestimonialSlot(
  raw: Partial<PublicTestimonial> | Record<string, any> | null | undefined,
  slotZeroIdx: number,
  nowIso = new Date().toISOString()
): PublicTestimonial {
  const canonicalIdx = Math.min(5, Math.max(1, Number(raw?.slotIndex) || slotZeroIdx + 1));
  const canonicalId = `tst_slot_${canonicalIdx}` as TestimonialSlotId;
  const seed = INITIAL_FIVE_TESTIMONIAL_SLOTS[canonicalIdx - 1];
  const src = raw && typeof raw === 'object' ? raw : {};

  const idCandidate = String(src.id || '').trim();
  const id = /^tst_slot_[1-5]$/.test(idCandidate) ? idCandidate : canonicalId;
  const slotIndex = resolveSlotIndex(id, canonicalIdx - 1);

  const name = String(src.name || '').trim().slice(0, 120);
  const role = String(src.role || '').trim().slice(0, 120);
  const media = String(src.media ?? src.company ?? '').trim().slice(0, 120);
  const company = String(src.company ?? src.media ?? media).trim().slice(0, 120);
  const quote = String(src.quote || '').trim().slice(0, 1000);
  const avatarUrl = String(src.avatarUrl || '').trim().slice(0, 250000);

  const inferredVerification: TestimonialVerificationStatus =
    src.verificationStatus !== undefined
      ? normalizeVerificationStatus(src.verificationStatus)
      : src.isSampleIllustration === false
      ? 'verified_real'
      : name === seed.name && quote === seed.quote
      ? 'ai_sample'
      : name || quote
      ? 'pending_verification'
      : 'ai_sample';

  const isSampleIllustration =
    typeof src.isSampleIllustration === 'boolean'
      ? src.isSampleIllustration
      : inferredVerification === 'ai_sample';

  const publicationApproved =
    typeof src.publicationApproved === 'boolean' ? src.publicationApproved : true;

  const versionNum = Math.max(1, Math.trunc(Number(src.version) || 1));

  return {
    id,
    slotIndex,
    name,
    role,
    media,
    company: company || media,
    quote,
    avatarUrl,
    avatarSource: normalizeAvatarSource(src.avatarSource, avatarUrl),
    // Rating wajib 5 dari 5 bintang sesuai ketentuan
    rating: 5,
    enabled: src.enabled !== false,
    verificationStatus: inferredVerification,
    publicationApproved,
    isSampleIllustration,
    version: versionNum,
    syncStatus: normalizeSyncStatus(src.syncStatus, 'pending_firebase'),
    ...(src.lastSyncedNeonAt ? { lastSyncedNeonAt: String(src.lastSyncedNeonAt) } : {}),
    ...(src.lastSyncedFirebaseAt ? { lastSyncedFirebaseAt: String(src.lastSyncedFirebaseAt) } : {}),
    ...(src.syncError ? { syncError: String(src.syncError).slice(0, 500) } : {}),
    updatedAt: String(src.updatedAt || nowIso),
  };
}

/**
 * Mengisi HANYA slot yang masih kosong (name & quote kosong) dengan data awal AI,
 * tanpa menimpa atau mengubah slot yang sudah diisi/diedit sebelumnya.
 */
export function mergeTestimonialSlotsNonDestructively(
  existingList: unknown,
  nowIso = new Date().toISOString()
): PublicTestimonial[] {
  const arr = Array.isArray(existingList) ? existingList : [];
  const bySlotIndex = new Map<number, any>();

  arr.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const rawId = String((item as any).id || '').trim();
    const sIdx =
      Number((item as any).slotIndex) >= 1 && Number((item as any).slotIndex) <= 5
        ? Math.trunc(Number((item as any).slotIndex))
        : resolveSlotIndex(rawId, idx);
    if (!bySlotIndex.has(sIdx)) {
      bySlotIndex.set(sIdx, item);
    }
  });

  return INITIAL_FIVE_TESTIMONIAL_SLOTS.map((seed, idx) => {
    const slotNum = idx + 1;
    const existing = bySlotIndex.get(slotNum);
    if (!existing || isTestimonialSlotEmpty(existing)) {
      return {
        ...seed,
        id: seed.id,
        slotIndex: slotNum,
        rating: 5,
        updatedAt: String(existing?.updatedAt || nowIso),
      };
    }
    const normalized = normalizeTestimonialSlot(existing, idx, nowIso);
    // Pastikan jika slot terisi tapi foto belum disetel, tetap aman memakai aset slot jika belum pernah ada foto
    const finalAvatar = normalized.avatarUrl || seed.avatarUrl || '';
    return {
      ...normalized,
      id: `tst_slot_${slotNum}`,
      slotIndex: slotNum,
      rating: 5,
      avatarUrl: finalAvatar,
      avatarSource: normalizeAvatarSource(existing.avatarSource, finalAvatar),
    };
  });
}

export function isPublicTestimonialVisible(item: Partial<PublicTestimonial> | null | undefined): boolean {
  if (!item || typeof item !== 'object') return false;
  if (item.enabled === false) return false;
  if (item.publicationApproved === false) return false;
  const hasName = String(item.name || '').trim().length > 0;
  const hasQuote = String(item.quote || '').trim().length > 0;
  return hasName && hasQuote;
}
