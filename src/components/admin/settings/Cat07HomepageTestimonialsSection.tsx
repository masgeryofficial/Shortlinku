import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  Eye,
  EyeOff,
  MessageSquareQuote,
  RefreshCw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Upload,
} from 'lucide-react';
import { auth } from '../../../lib/firebase';
import {
  apiAckTestimonialFirebaseSync,
  apiFetchAdminTestimonials,
  apiSaveSingleTestimonialSlot,
  apiSyncOrRecoverTestimonials,
  apiToggleTestimonialSlot,
  apiUpdateTestimonialApproval,
  apiUpdateTestimonialVerification,
  apiUploadTestimonialAvatar,
  fetchTestimonialsFromFirestoreAdmin,
  syncAllSlotsToFirestore,
  syncSlotToFirestore,
} from '../../../lib/testimonialFirebaseSync';
import {
  isPublicTestimonialVisible,
  mergeTestimonialSlotsNonDestructively,
  normalizeVerificationStatus,
} from '../../../lib/testimonialsModel';
import type {
  PublicTestimonial,
  TestimonialSyncHealth,
  TestimonialVerificationStatus,
} from '../../../types';
import { Cat07Props } from './settingsTypes';

interface Props extends Cat07Props {
  activeSubTab: string;
}

function getInitials(name: string, idx: number): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return `T${idx + 1}`;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getVerificationLabel(slot: PublicTestimonial): {
  label: string;
  toneClass: string;
} {
  if (slot.verificationStatus === 'verified_real' && !slot.isSampleIllustration) {
    return {
      label: 'Ulasan Terverifikasi',
      toneClass: 'text-emerald-700 dark:text-emerald-400',
    };
  }
  if (slot.verificationStatus === 'pending_verification') {
    return {
      label: 'Menunggu Verifikasi',
      toneClass: 'text-amber-700 dark:text-amber-400',
    };
  }
  return {
    label: 'Contoh Ilustrasi AI',
    toneClass: 'text-slate-600 dark:text-slate-400',
  };
}

function getSyncLabel(slot: PublicTestimonial): {
  label: string;
  toneClass: string;
} {
  switch (slot.syncStatus) {
    case 'synced':
      return { label: 'Neon + Firebase Tersinkron', toneClass: 'text-emerald-700 dark:text-emerald-400' };
    case 'pending_firebase':
      return { label: 'Menunggu Sinkron Firebase', toneClass: 'text-amber-700 dark:text-amber-400' };
    case 'pending_neon':
      return { label: 'Menunggu Koneksi Neon', toneClass: 'text-amber-700 dark:text-amber-400' };
    case 'sync_error':
      return { label: 'Perlu Sinkron Ulang', toneClass: 'text-red-700 dark:text-red-400' };
    default:
      return { label: 'Menunggu Sinkronisasi', toneClass: 'text-slate-500 dark:text-slate-400' };
  }
}

export function Cat07HomepageTestimonialsSection({
  activeSubTab,
  formSettings,
  setFormSettings,
  persistSettings,
  getAdminAuthHeaders,
  onRefresh,
  onNotify,
  getTestimonialSlots,
  compressTestimonialAvatarFile,
  savingTestimonials,
  setSavingTestimonials,
}: Props) {
  const [savingDisplay, setSavingDisplay] = useState(false);
  const [brokenSlotAvatars, setBrokenSlotAvatars] = useState<Record<string, boolean>>({});
  const [health, setHealth] = useState<TestimonialSyncHealth | null>(null);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [savingSlotMap, setSavingSlotMap] = useState<Record<string, boolean>>({});
  const [uploadingSlotMap, setUploadingSlotMap] = useState<Record<string, boolean>>({});
  const [previewSlotMap, setPreviewSlotMap] = useState<Record<string, boolean>>({});
  const [slotFeedbackMap, setSlotFeedbackMap] = useState<
    Record<string, { type: 'success' | 'warning' | 'error'; text: string }>
  >({});
  const autoRetriedRef = useRef(false);

  const slots = getTestimonialSlots(formSettings.testimonials);
  const publicVisibleCount = slots.filter((s) => isPublicTestimonialVisible(s)).length;

  const updateLocalSlot = (slotIdx: number, patch: Partial<PublicTestimonial>) => {
    const nowIso = new Date().toISOString();
    const nextSlots = slots.map((slot, idx) => {
      if (idx !== slotIdx) return slot;
      const nextMedia =
        patch.media !== undefined
          ? patch.media
          : patch.company !== undefined
          ? patch.company
          : slot.media ?? slot.company ?? '';
      return {
        ...slot,
        ...patch,
        media: nextMedia,
        company: nextMedia,
        rating: 5,
        updatedAt: nowIso,
      };
    });
    setFormSettings((prev) => ({ ...prev, testimonials: nextSlots }));
  };

  const applyServerSlots = useCallback(
    (nextSlots: PublicTestimonial[], nextHealth?: TestimonialSyncHealth | null) => {
      const merged = mergeTestimonialSlotsNonDestructively(nextSlots);
      setFormSettings((prev) => ({ ...prev, testimonials: merged }));
      if (nextHealth) setHealth(nextHealth);
    },
    [setFormSettings]
  );

  const loadAdminTestimonials = useCallback(
    async (runOutboxRetry = false) => {
      setLoadingRemote(true);
      try {
        const res = await apiFetchAdminTestimonials(getAdminAuthHeaders);
        if (res.slots && res.slots.length > 0) {
          applyServerSlots(res.slots, res.health);
        } else if (res.health) {
          setHealth(res.health);
        }

        const firebaseUser = auth.currentUser;
        const needsFbSync = (res.slots || []).some(
          (s) => s.syncStatus === 'pending_firebase' || s.syncStatus === 'sync_error'
        );
        if (
          runOutboxRetry &&
          !autoRetriedRef.current &&
          needsFbSync &&
          firebaseUser &&
          firebaseUser.emailVerified
        ) {
          autoRetriedRef.current = true;
          const fbRes = await syncAllSlotsToFirestore(res.slots);
          const ackRes = await apiAckTestimonialFirebaseSync(fbRes.results, getAdminAuthHeaders);
          if (ackRes.slots) {
            applyServerSlots(ackRes.slots, ackRes.health || null);
          }
        }
      } catch (err: any) {
        onNotify('error', err?.message || 'Gagal memuat status database testimoni.');
      } finally {
        setLoadingRemote(false);
      }
    },
    [applyServerSlots, getAdminAuthHeaders, onNotify]
  );

  useEffect(() => {
    if (activeSubTab !== 'testimonial_slots') return;
    void loadAdminTestimonials(true);
  }, [activeSubTab, loadAdminTestimonials]);

  const handleSaveSingleSlot = async (slotIdx: number) => {
    const slot = slots[slotIdx];
    if (!slot) return;
    const slotId = slot.id || `tst_slot_${slotIdx + 1}`;
    const nameClean = String(slot.name || '').trim();
    const roleClean = String(slot.role || '').trim();
    const mediaClean = String(slot.media || slot.company || '').trim();
    const quoteClean = String(slot.quote || '').trim();

    if (!nameClean || !roleClean || !mediaClean || !quoteClean) {
      const msg = `Slot #${slotIdx + 1}: Nama Lengkap, Peran/Profesi, Media/Platform, dan Isi Testimoni wajib diisi.`;
      setSlotFeedbackMap((prev) => ({ ...prev, [slotId]: { type: 'error', text: msg } }));
      onNotify('error', msg);
      return;
    }

    setSavingSlotMap((prev) => ({ ...prev, [slotId]: true }));
    setSlotFeedbackMap((prev) => {
      const copy = { ...prev };
      delete copy[slotId];
      return copy;
    });

    try {
      const saved = await apiSaveSingleTestimonialSlot(
        slotId,
        {
          name: nameClean,
          role: roleClean,
          media: mediaClean,
          company: mediaClean,
          quote: quoteClean,
          avatarUrl: slot.avatarUrl,
          avatarSource: slot.avatarSource,
          rating: 5,
          enabled: slot.enabled !== false,
          verificationStatus: normalizeVerificationStatus(slot.verificationStatus, 'ai_sample'),
          publicationApproved: slot.publicationApproved !== false,
          isSampleIllustration:
            typeof slot.isSampleIllustration === 'boolean'
              ? slot.isSampleIllustration
              : slot.verificationStatus === 'ai_sample',
        },
        getAdminAuthHeaders
      );

      let latestSlots = saved.slots;
      const neonPersisted = Boolean((saved as any).neonPersisted);

      // Sync this single slot to Firebase Firestore via authenticated Admin SDK
      const fbRes = await syncSlotToFirestore(saved.slot, slotIdx, saved.slots);
      const ackRes = await apiAckTestimonialFirebaseSync(
        [
          {
            slotId,
            version: saved.slot.version,
            ok: fbRes.ok,
            syncedAt: fbRes.syncedAt,
            ...(fbRes.error ? { error: fbRes.error } : {}),
          },
        ],
        getAdminAuthHeaders
      );
      if (ackRes.slots && ackRes.slots.length > 0) {
        latestSlots = ackRes.slots;
      }
      applyServerSlots(latestSlots, ackRes.health || null);

      if (neonPersisted && fbRes.ok) {
        const msg = `Slot #${slotIdx + 1} (${nameClean}) tersimpan permanen di Neon PostgreSQL & tersinkron ke Firebase.`;
        setSlotFeedbackMap((prev) => ({ ...prev, [slotId]: { type: 'success', text: msg } }));
        onNotify('success', msg);
      } else if (neonPersisted && !fbRes.ok) {
        const msg = `Slot #${slotIdx + 1} tersimpan di Neon PostgreSQL & masuk antrean outbox Firebase: ${fbRes.error || 'Menunggu login Firebase Admin.'}`;
        setSlotFeedbackMap((prev) => ({ ...prev, [slotId]: { type: 'warning', text: msg } }));
        onNotify('info', msg);
      } else if (!neonPersisted && fbRes.ok) {
        const msg = `Slot #${slotIdx + 1} tersimpan di Firebase & memori preview (DATABASE_URL Neon belum terhubung di environment ini).`;
        setSlotFeedbackMap((prev) => ({ ...prev, [slotId]: { type: 'warning', text: msg } }));
        onNotify('info', msg);
      } else {
        const msg = `Slot #${slotIdx + 1} hanya tersimpan di memori preview sementara. Neon: tidak aktif; Firebase: ${fbRes.error || 'belum login'}.`;
        setSlotFeedbackMap((prev) => ({ ...prev, [slotId]: { type: 'warning', text: msg } }));
        onNotify('info', msg);
      }
    } catch (err: any) {
      const msg = err?.message || `Gagal menyimpan Slot #${slotIdx + 1}.`;
      setSlotFeedbackMap((prev) => ({ ...prev, [slotId]: { type: 'error', text: msg } }));
      onNotify('error', msg);
    } finally {
      setSavingSlotMap((prev) => ({ ...prev, [slotId]: false }));
    }
  };

  const handleToggleEnabled = async (slotIdx: number, nextEnabled: boolean) => {
    const slot = slots[slotIdx];
    const slotId = slot?.id || `tst_slot_${slotIdx + 1}`;
    updateLocalSlot(slotIdx, { enabled: nextEnabled });
    setSavingSlotMap((prev) => ({ ...prev, [slotId]: true }));
    try {
      const res = await apiToggleTestimonialSlot(slotId, nextEnabled, getAdminAuthHeaders);
      const fbRes = await syncSlotToFirestore(res.slot, slotIdx, res.slots);
      const ackRes = await apiAckTestimonialFirebaseSync(
        [
          {
            slotId,
            version: res.slot.version,
            ok: fbRes.ok,
            syncedAt: fbRes.syncedAt,
            ...(fbRes.error ? { error: fbRes.error } : {}),
          },
        ],
        getAdminAuthHeaders
      );
      applyServerSlots(ackRes.slots || res.slots, ackRes.health || null);
      onNotify(
        fbRes.ok ? 'success' : 'info',
        `Slot #${slotIdx + 1} ${nextEnabled ? 'diaktifkan' : 'dinonaktifkan'}${fbRes.ok ? ' dan disinkronkan ke Firebase' : ' (antrean outbox)'}.`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengubah status aktif slot.');
    } finally {
      setSavingSlotMap((prev) => ({ ...prev, [slotId]: false }));
    }
  };

  const handleToggleApproval = async (slotIdx: number, nextApproved: boolean) => {
    const slot = slots[slotIdx];
    const slotId = slot?.id || `tst_slot_${slotIdx + 1}`;
    updateLocalSlot(slotIdx, { publicationApproved: nextApproved });
    setSavingSlotMap((prev) => ({ ...prev, [slotId]: true }));
    try {
      const res = await apiUpdateTestimonialApproval(slotId, nextApproved, getAdminAuthHeaders);
      const fbRes = await syncSlotToFirestore(res.slot, slotIdx, res.slots);
      const ackRes = await apiAckTestimonialFirebaseSync(
        [
          {
            slotId,
            version: res.slot.version,
            ok: fbRes.ok,
            syncedAt: fbRes.syncedAt,
            ...(fbRes.error ? { error: fbRes.error } : {}),
          },
        ],
        getAdminAuthHeaders
      );
      applyServerSlots(ackRes.slots || res.slots, ackRes.health || null);
      onNotify(
        fbRes.ok ? 'success' : 'info',
        `Persetujuan publikasi Slot #${slotIdx + 1}: ${nextApproved ? 'Disetujui Tayang' : 'Disembunyikan dari Beranda'}.`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengubah persetujuan publikasi.');
    } finally {
      setSavingSlotMap((prev) => ({ ...prev, [slotId]: false }));
    }
  };

  const handleChangeVerification = async (
    slotIdx: number,
    nextStatus: TestimonialVerificationStatus
  ) => {
    const slot = slots[slotIdx];
    const slotId = slot?.id || `tst_slot_${slotIdx + 1}`;
    updateLocalSlot(slotIdx, {
      verificationStatus: nextStatus,
      isSampleIllustration: nextStatus === 'ai_sample',
    });
    setSavingSlotMap((prev) => ({ ...prev, [slotId]: true }));
    try {
      const res = await apiUpdateTestimonialVerification(slotId, nextStatus, getAdminAuthHeaders);
      const fbRes = await syncSlotToFirestore(res.slot, slotIdx, res.slots);
      const ackRes = await apiAckTestimonialFirebaseSync(
        [
          {
            slotId,
            version: res.slot.version,
            ok: fbRes.ok,
            syncedAt: fbRes.syncedAt,
            ...(fbRes.error ? { error: fbRes.error } : {}),
          },
        ],
        getAdminAuthHeaders
      );
      applyServerSlots(ackRes.slots || res.slots, ackRes.health || null);
      onNotify('info', `Status verifikasi Slot #${slotIdx + 1} diperbarui.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memperbarui status verifikasi.');
    } finally {
      setSavingSlotMap((prev) => ({ ...prev, [slotId]: false }));
    }
  };

  const handleUploadSlotAvatar = async (slotIdx: number, file: File) => {
    const slot = slots[slotIdx];
    const slotId = slot?.id || `tst_slot_${slotIdx + 1}`;
    setUploadingSlotMap((prev) => ({ ...prev, [slotId]: true }));
    try {
      const dataUrl = await compressTestimonialAvatarFile(file);
      const mimeMatch = /^data:(image\/[a-zA-Z0-9+.-]+);base64,/.exec(dataUrl);
      const mimeType = mimeMatch?.[1] || 'image/jpeg';
      const uploaded = await apiUploadTestimonialAvatar(slotId, mimeType, dataUrl, getAdminAuthHeaders);
      const fbRes = await syncSlotToFirestore(uploaded.slot, slotIdx, uploaded.slots);
      const ackRes = await apiAckTestimonialFirebaseSync(
        [
          {
            slotId,
            version: uploaded.slot.version,
            ok: fbRes.ok,
            syncedAt: fbRes.syncedAt,
            ...(fbRes.error ? { error: fbRes.error } : {}),
          },
        ],
        getAdminAuthHeaders
      );
      applyServerSlots(ackRes.slots || uploaded.slots, ackRes.health || null);
      setBrokenSlotAvatars({});
      onNotify(
        'success',
        `Foto profil permanen Slot #${slotIdx + 1} berhasil diunggah${fbRes.ok ? ' dan disinkronkan' : ''}.`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengunggah foto profil permanen.');
    } finally {
      setUploadingSlotMap((prev) => ({ ...prev, [slotId]: false }));
    }
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    try {
      const savedSlots: PublicTestimonial[] = [];
      for (let i = 0; i < slots.length; i += 1) {
        const s = slots[i];
        const sid = s.id || `tst_slot_${i + 1}`;
        const saved = await apiSaveSingleTestimonialSlot(
          sid,
          {
            name: String(s.name || '').trim(),
            role: String(s.role || '').trim(),
            media: String(s.media || s.company || '').trim(),
            company: String(s.media || s.company || '').trim(),
            quote: String(s.quote || '').trim(),
            avatarUrl: s.avatarUrl,
            avatarSource: s.avatarSource,
            rating: 5,
            enabled: s.enabled !== false,
            verificationStatus: normalizeVerificationStatus(s.verificationStatus, 'ai_sample'),
            publicationApproved: s.publicationApproved !== false,
            isSampleIllustration:
              typeof s.isSampleIllustration === 'boolean'
                ? s.isSampleIllustration
                : s.verificationStatus === 'ai_sample',
          },
          getAdminAuthHeaders
        );
        savedSlots.push(saved.slot);
      }
      const fbAll = await syncAllSlotsToFirestore(savedSlots);
      const ackRes = await apiAckTestimonialFirebaseSync(fbAll.results, getAdminAuthHeaders);
      applyServerSlots(ackRes.slots || savedSlots, ackRes.health || null);

      const neonOk = Boolean(ackRes.health?.neonConnected);
      if (neonOk && fbAll.okCount === 5) {
        onNotify('success', 'Seluruh 5 slot testimoni berhasil disinkronkan penuh (Neon PostgreSQL + Firebase Firestore).');
      } else if (fbAll.okCount < 5) {
        const firstErr = fbAll.results.find((r) => !r.ok)?.error || 'Gagal menyinkronkan ke Firebase.';
        onNotify('info', `Tersimpan di backend (${fbAll.okCount}/5 slot berhasil ke Firebase): ${firstErr}`);
      } else {
        onNotify('info', '5/5 slot tersinkron ke Firebase, namun Neon DATABASE_URL belum aktif di environment ini.');
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyinkronkan seluruh 5 slot.');
    } finally {
      setSyncingAll(false);
    }
  };

  const handleRecoverFromDatabases = async () => {
    setRecovering(true);
    try {
      const fbRead = await fetchTestimonialsFromFirestoreAdmin();
      const syncRes = await apiSyncOrRecoverTestimonials(
        fbRead.ok ? fbRead.slots : [],
        getAdminAuthHeaders
      );
      applyServerSlots(syncRes.slots, syncRes.health);
      if (syncRes.recoveredSlots.length > 0) {
        onNotify(
          'success',
          `Pemulihan selesai: ${syncRes.recoveredSlots.length} slot diperbarui dari snapshot terbaru (${syncRes.recoveredSlots.join(', ')}).`
        );
      } else {
        onNotify('info', 'Data 5 slot testimoni sudah sinkron dan dipastikan utuh tanpa menimpa data.');
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memulihkan data testimoni dari database.');
    } finally {
      setRecovering(false);
    }
  };

  const handleSaveTestimonialsBatch = async () => {
    setSavingTestimonials(true);
    try {
      await handleSyncAll();
    } finally {
      setSavingTestimonials(false);
    }
  };

  const handleSaveDisplaySettings = async () => {
    setSavingDisplay(true);
    try {
      const saved = await persistSettings(
        formSettings,
        'CAROUSEL_DISPLAY_SETTINGS_UPDATED',
        `autoplay=${Boolean(formSettings.testimonialAutoplayEnabled)} interval=${formSettings.testimonialAutoplayIntervalMs || 4800}`
      );
      if (saved) {
        await onRefresh();
        onNotify('success', 'Pengaturan tampilan carousel beranda berhasil disimpan.');
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan pengaturan carousel.');
    } finally {
      setSavingDisplay(false);
    }
  };

  if (activeSubTab === 'carousel_display') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
            <SlidersHorizontal className="w-4.5 h-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Pengaturan Carousel &amp; Interaksi Halaman Depan
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Mengatur perilaku slide, swipe sentuh, autoplay, panah navigasi, dan jumlah kartu di desktop untuk komponen Testimoni Publik.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <label className="flex items-center gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={formSettings.testimonialSwipeEnabled !== false}
              onChange={(e) => setFormSettings({ ...formSettings, testimonialSwipeEnabled: e.target.checked })}
            />
            <span>Aktifkan Gesture Swipe / Drag</span>
          </label>
          <label className="flex items-center gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(formSettings.testimonialAutoplayEnabled)}
              onChange={(e) => setFormSettings({ ...formSettings, testimonialAutoplayEnabled: e.target.checked })}
            />
            <span>Aktifkan Autoplay Slide</span>
          </label>
          <label className="flex items-center gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={formSettings.testimonialShowArrows !== false}
              onChange={(e) => setFormSettings({ ...formSettings, testimonialShowArrows: e.target.checked })}
            />
            <span>Tampilkan Tombol Panah Kiri/Kanan</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Interval Autoplay (ms)</label>
            <input
              type="number"
              min={1500}
              max={15000}
              step={200}
              value={formSettings.testimonialAutoplayIntervalMs ?? 4800}
              onChange={(e) => setFormSettings({ ...formSettings, testimonialAutoplayIntervalMs: Number(e.target.value) })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Durasi Transisi Animasi (ms)</label>
            <input
              type="number"
              min={150}
              max={1500}
              step={50}
              value={formSettings.testimonialAnimationMs ?? 350}
              onChange={(e) => setFormSettings({ ...formSettings, testimonialAnimationMs: Number(e.target.value) })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Jumlah Kartu Terlihat (Desktop)</label>
            <select
              value={formSettings.testimonialCardsDesktop ?? 3}
              onChange={(e) => setFormSettings({ ...formSettings, testimonialCardsDesktop: Number(e.target.value) as 1 | 2 | 3 })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            >
              <option value={1}>1 Kartu Fokus</option>
              <option value={2}>2 Kolom</option>
              <option value={3}>3 Kolom (Default)</option>
            </select>
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={savingDisplay}
            onClick={handleSaveDisplaySettings}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingDisplay ? 'Menyimpan...' : 'Simpan Pengaturan Carousel'}</span>
          </button>
        </div>
      </div>
    );
  }

  const firebaseUserReady = Boolean(auth.currentUser && auth.currentUser.emailVerified);
  const pendingCount = health?.pendingOutboxCount ?? slots.filter((s) => s.syncStatus !== 'synced').length;
  const failedCount = health?.failedOutboxCount ?? slots.filter((s) => s.syncStatus === 'sync_error').length;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
            <MessageSquareQuote className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
              Testimoni Pengguna — Halaman Beranda Publik (5 Slot)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-2xl">
              Setiap slot dikelola secara independen (mengubah satu slot tidak menimpa slot lain), selalu berbintang 5/5, dan hanya slot berstatus Aktif serta Disetujui Tayang yang muncul di Halaman Beranda Publik.
            </p>
          </div>
        </div>
        <div className="text-xs font-mono font-semibold text-blue-700 dark:text-blue-400 tabular-nums shrink-0">
          {publicVisibleCount} / 5 Tayang Publik
        </div>
      </div>

      {/* Storage Health & Dual Sync Control Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
              <Database className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>Neon PostgreSQL:</span>
              <strong
                className={
                  health?.neonConnected
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }
              >
                {loadingRemote ? 'Memeriksa...' : health?.neonConnected ? 'Terhubung' : 'Mode Preview / Belum Terhubung'}
              </strong>
            </span>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>Firebase Admin:</span>
              <strong
                className={
                  firebaseUserReady
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }
              >
                {firebaseUserReady ? 'Sesi Aktif' : 'Belum Login Firebase'}
              </strong>
            </span>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span className="inline-flex items-center gap-1.5 font-mono text-slate-600 dark:text-slate-300 tabular-nums">
              <Clock className="w-3.5 h-3.5" />
              <span>
                Outbox Pending: {pendingCount} · Gagal: {failedCount}
              </span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={recovering || loadingRemote}
              onClick={handleRecoverFromDatabases}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${recovering ? 'animate-spin' : ''}`} />
              <span>{recovering ? 'Memulihkan...' : 'Pulihkan dari DB'}</span>
            </button>
            <button
              type="button"
              disabled={syncingAll || savingTestimonials}
              onClick={handleSyncAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{syncingAll ? 'Menyinkronkan...' : 'Sinkronkan 5 Slot (Neon + Firebase)'}</span>
            </button>
          </div>
        </div>
        {health?.neonError && (
          <p className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{health.neonError}</span>
          </p>
        )}
      </div>

      {/* 5 Independent Slot Cards */}
      <div className="space-y-4">
        {slots.map((slot, idx) => {
          const slotId = slot.id || `tst_slot_${idx + 1}`;
          const initials = getInitials(slot.name, idx);
          const isSavingThis = Boolean(savingSlotMap[slotId]);
          const isUploadingThis = Boolean(uploadingSlotMap[slotId]);
          const showPreview = Boolean(previewSlotMap[slotId]);
          const verInfo = getVerificationLabel(slot);
          const syncInfo = getSyncLabel(slot);
          const feedback = slotFeedbackMap[slotId];
          const isPublic = isPublicTestimonialVisible(slot);
          const mediaValue = slot.media ?? slot.company ?? '';

          return (
            <div
              key={slotId}
              className="p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/35 space-y-4"
            >
              {/* Slot Top Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-slate-700/70">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span className="text-xs font-bold text-slate-900 dark:text-white font-mono">
                    Slot #{idx + 1}
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className={`text-[11px] font-semibold ${verInfo.toneClass}`}>
                    {verInfo.label}
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className={`text-[11px] font-medium ${syncInfo.toneClass}`}>
                    {syncInfo.label}
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span
                    className={`text-[11px] font-semibold ${
                      isPublic
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {isPublic ? 'Tampil di Beranda' : 'Disembunyikan di Beranda'}
                  </span>
                </div>

                {/* Rating locked 5/5 + Preview Toggle */}
                <div className="flex items-center gap-3 shrink-0">
                  <div
                    className="flex items-center gap-0.5"
                    title="Rating selalu 5 dari 5 bintang penuh"
                    aria-label="Rating 5 dari 5 bintang penuh"
                  >
                    {[1, 2, 3, 4, 5].map((starVal) => (
                      <Star
                        key={starVal}
                        className="w-4 h-4 text-amber-400 fill-amber-400"
                      />
                    ))}
                    <span className="ml-1 text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                      5/5
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setPreviewSlotMap((prev) => ({ ...prev, [slotId]: !prev[slotId] }))
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    {showPreview ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{showPreview ? 'Tutup Preview' : 'Preview Kartu'}</span>
                  </button>
                </div>
              </div>

              {/* Slot Controls Row: Active, Approval, Verification */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer">
                  <span className="font-medium text-slate-700 dark:text-slate-200">Status Slot Aktif</span>
                  <input
                    type="checkbox"
                    checked={slot.enabled !== false}
                    disabled={isSavingThis}
                    onChange={(e) => void handleToggleEnabled(idx, e.target.checked)}
                  />
                </label>

                <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer">
                  <span className="font-medium text-slate-700 dark:text-slate-200">Setujui Tayang Publik</span>
                  <input
                    type="checkbox"
                    checked={slot.publicationApproved !== false}
                    disabled={isSavingThis}
                    onChange={(e) => void handleToggleApproval(idx, e.target.checked)}
                  />
                </label>

                <div className="flex items-center gap-2">
                  <select
                    aria-label={`Status verifikasi slot ${idx + 1}`}
                    value={slot.verificationStatus || 'ai_sample'}
                    disabled={isSavingThis}
                    onChange={(e) =>
                      void handleChangeVerification(
                        idx,
                        normalizeVerificationStatus(e.target.value, 'ai_sample')
                      )
                    }
                    className="w-full px-2.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs font-medium text-slate-800 dark:text-slate-100"
                  >
                    <option value="ai_sample">Contoh Ilustrasi AI</option>
                    <option value="pending_verification">Menunggu Verifikasi</option>
                    <option value="verified_real">Ulasan Terverifikasi Asli</option>
                  </select>
                </div>
              </div>

              {/* Main Slot Form Grid */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                <div className="md:col-span-4 space-y-2.5">
                  <div className="flex items-center gap-3">
                    {slot.avatarUrl && !brokenSlotAvatars[`${slotId}:${slot.avatarUrl}`] ? (
                      <img
                        src={slot.avatarUrl}
                        alt={`Foto profil ${slot.name || `Slot ${idx + 1}`}`}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenSlotAvatars((prev) => ({
                            ...prev,
                            [`${slotId}:${slot.avatarUrl}`]: true,
                          }))
                        }
                        className="w-14 h-14 rounded-full object-cover border border-slate-300 dark:border-slate-700 shrink-0 bg-white dark:bg-slate-900"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-full bg-blue-600 text-white text-sm font-bold flex items-center justify-center shrink-0">
                        {initials}
                      </div>
                    )}

                    <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{isUploadingThis ? 'Mengunggah...' : 'Upload Foto'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        disabled={isUploadingThis}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) void handleUploadSlotAvatar(idx, file);
                        }}
                      />
                    </label>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      URL Foto Profil Permanen
                    </label>
                    <input
                      type="text"
                      value={slot.avatarUrl ?? ''}
                      onChange={(e) =>
                        updateLocalSlot(idx, {
                          avatarUrl: e.target.value,
                          avatarSource: e.target.value.startsWith('/assets/testimonials/')
                            ? 'ai_generated_asset'
                            : 'external_url',
                        })
                      }
                      placeholder="/assets/testimonials/slot_1.jpg atau URL https://"
                      className="w-full px-2.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-[11px] font-mono"
                    />
                  </div>
                </div>

                <div className="md:col-span-8 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                        Nama Lengkap
                      </label>
                      <input
                        type="text"
                        value={slot.name}
                        onChange={(e) => updateLocalSlot(idx, { name: e.target.value })}
                        placeholder="Nama Lengkap"
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                        Peran / Profesi
                      </label>
                      <input
                        type="text"
                        value={slot.role}
                        onChange={(e) => updateLocalSlot(idx, { role: e.target.value })}
                        placeholder="Peran / Profesi"
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                        Media / Platform
                      </label>
                      <input
                        type="text"
                        value={mediaValue}
                        onChange={(e) =>
                          updateLocalSlot(idx, { media: e.target.value, company: e.target.value })
                        }
                        placeholder="YouTube / Instagram / Blog / Website"
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Isi Testimoni
                    </label>
                    <textarea
                      rows={3}
                      value={slot.quote}
                      onChange={(e) => updateLocalSlot(idx, { quote: e.target.value })}
                      placeholder="Tulis testimoni pengguna..."
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs leading-relaxed"
                    />
                  </div>
                </div>
              </div>

              {/* Optional Live Public Card Preview */}
              {showPreview && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-700">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                    Live Preview Tampilan Kartu di Beranda Publik
                  </p>
                  <div className="max-w-md bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 border-t-[3px] border-t-[#2563EB] rounded-2xl p-5 shadow-sm space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((sIdx) => (
                          <Star key={sIdx} className="w-4 h-4 text-amber-400 fill-amber-400" />
                        ))}
                      </div>
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {slot.verificationStatus === 'verified_real' && !slot.isSampleIllustration
                          ? 'Ulasan Terverifikasi'
                          : 'Contoh Ilustrasi'}
                      </span>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                      &ldquo;{slot.quote || 'Isi testimoni akan tampil di sini.'}&rdquo;
                    </p>
                    <div className="flex items-center gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                      {slot.avatarUrl && !brokenSlotAvatars[`${slotId}:${slot.avatarUrl}`] ? (
                        <img
                          src={slot.avatarUrl}
                          alt={slot.name || `Slot ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-11 h-11 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                          {initials}
                        </div>
                      )}
                      <div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white">
                          {slot.name || `Pengguna Slot #${idx + 1}`}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {[slot.role, mediaValue].filter(Boolean).join(' · ') || 'Peran · Platform'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Per-Slot Footer: Sync timestamps, Feedback & Save Slot #N */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
                <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                  <div>
                    Revisi v{slot.version || 1}
                    {slot.lastSyncedNeonAt
                      ? ` · Neon: ${new Date(slot.lastSyncedNeonAt).toLocaleString('id-ID')}`
                      : ''}
                    {slot.lastSyncedFirebaseAt
                      ? ` · Firebase: ${new Date(slot.lastSyncedFirebaseAt).toLocaleString('id-ID')}`
                      : ''}
                  </div>
                  {slot.syncError && (
                    <div className="text-amber-700 dark:text-amber-400">{slot.syncError}</div>
                  )}
                  {feedback && (
                    <div
                      className={`inline-flex items-center gap-1 font-medium ${
                        feedback.type === 'success'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : feedback.type === 'warning'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {feedback.type === 'success' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{feedback.text}</span>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={isSavingThis || isUploadingThis}
                  onClick={() => void handleSaveSingleSlot(idx)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shrink-0 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingThis ? `Menyimpan Slot #${idx + 1}...` : `Simpan Slot #${idx + 1}`}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Batch Save Footer */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Catatan: Perubahan per slot tersimpan atomik ke database dan disinkronkan ke Firestore tanpa mengubah slot lain.
        </p>
        <button
          type="button"
          disabled={savingTestimonials || syncingAll}
          onClick={() => void handleSaveTestimonialsBatch()}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer shrink-0"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{savingTestimonials || syncingAll ? 'Menyimpan...' : 'Simpan & Sinkronkan Semua Slot'}</span>
        </button>
      </div>
    </div>
  );
}
