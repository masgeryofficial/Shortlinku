import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  MessageSquareQuote,
  Save,
  SlidersHorizontal,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { PublicTestimonial } from '../../../types';
import { Cat07Props } from './settingsTypes';

interface Props extends Cat07Props {
  activeSubTab: string;
}

export function Cat07HomepageTestimonialsSection({
  activeSubTab,
  formSettings,
  setFormSettings,
  persistSettings,
  onRefresh,
  onNotify,
  getTestimonialSlots,
  compressTestimonialAvatarFile,
  savingTestimonials,
  setSavingTestimonials,
}: Props) {
  const [savingDisplay, setSavingDisplay] = useState(false);
  const [brokenSlotAvatars, setBrokenSlotAvatars] = useState<Record<string, boolean>>({});

  const slots = getTestimonialSlots(formSettings.testimonials);
  const activeCount = slots.filter(
    (s) => s.enabled !== false && s.name.trim().length > 0 && s.quote.trim().length > 0
  ).length;

  const updateSlot = (slotIdx: number, patch: Partial<PublicTestimonial>) => {
    const nextSlots = slots.map((slot, idx) =>
      idx === slotIdx ? { ...slot, ...patch, updatedAt: new Date().toISOString() } : slot
    );
    setFormSettings({ ...formSettings, testimonials: nextSlots });
  };

  const swapSlot = (idxA: number, idxB: number) => {
    if (idxB < 0 || idxB >= slots.length) return;
    const copy = [...slots];
    const tmp = copy[idxA];
    copy[idxA] = copy[idxB];
    copy[idxB] = tmp;
    setFormSettings({ ...formSettings, testimonials: copy });
  };

  const handleSaveTestimonials = async () => {
    setSavingTestimonials(true);
    try {
      const nextSettings = { ...formSettings, testimonials: slots };
      const saved = await persistSettings(
        nextSettings,
        'TESTIMONIALS_UPDATED',
        `active=${activeCount}/5`
      );
      if (saved) {
        await onRefresh();
        onNotify('success', `Testimoni pengguna (${activeCount} aktif dari 5 slot) berhasil disimpan.`);
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan testimoni.');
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
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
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
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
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
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingDisplay ? 'Menyimpan...' : 'Simpan Pengaturan Carousel'}</span>
          </button>
        </div>
      </div>
    );
  }

  // activeSubTab === 'testimonial_slots'
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
            <MessageSquareQuote className="w-4.5 h-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Testimoni Pengguna — Halaman Beranda Publik (5 Slot)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Hanya slot yang terisi dan berstatus aktif yang akan tampil di Landing Page. Jika seluruh slot kosong, seksi testimoni publik disembunyikan.
            </p>
          </div>
        </div>
        <span className="text-[11px] font-mono font-semibold text-blue-700 dark:text-blue-400 shrink-0">
          {activeCount} / 5 Tayang
        </span>
      </div>

      <div className="space-y-4">
        {slots.map((slot, idx) => {
          const initials =
            String(slot.name || '')
              .trim()
              .split(/\s+/)
              .filter(Boolean)
              .slice(0, 2)
              .map((w) => w[0]?.toUpperCase())
              .join('') || `T${idx + 1}`;
          return (
            <div
              key={`${slot.id}-${idx}`}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-slate-700/70">
                <div className="flex items-center gap-2.5">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">Slot #{idx + 1}</span>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={slot.enabled !== false}
                      onChange={(e) => updateSlot(idx, { enabled: e.target.checked })}
                    />
                    <span>Aktif</span>
                  </label>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => swapSlot(idx, idx - 1)}
                    className="p-1 border border-slate-200 dark:border-slate-700 rounded disabled:opacity-40 cursor-pointer"
                    title="Geser ke atas"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === slots.length - 1}
                    onClick={() => swapSlot(idx, idx + 1)}
                    className="p-1 border border-slate-200 dark:border-slate-700 rounded disabled:opacity-40 cursor-pointer"
                    title="Geser ke bawah"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <div className="flex items-center gap-0.5 mx-1">
                    {[1, 2, 3, 4, 5].map((starVal) => (
                      <button
                        key={starVal}
                        type="button"
                        onClick={() => updateSlot(idx, { rating: starVal })}
                        className="p-0.5 cursor-pointer"
                      >
                        <Star
                          className={`w-4 h-4 ${
                            starVal <= (slot.rating || 5)
                              ? 'text-amber-400 fill-amber-400'
                              : 'text-slate-300 dark:text-slate-600'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                  {(slot.name || slot.quote || slot.avatarUrl) && (
                    <button
                      type="button"
                      onClick={() =>
                        updateSlot(idx, { name: '', role: '', company: '', quote: '', avatarUrl: '', rating: 5 })
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900/50 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Kosongkan</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                <div className="md:col-span-4 space-y-2">
                  <div className="flex items-center gap-3">
                    {slot.avatarUrl && !brokenSlotAvatars[`${idx}:${slot.avatarUrl}`] ? (
                      <img
                        src={slot.avatarUrl}
                        alt={slot.name || `Avatar ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenSlotAvatars((prev) => ({
                            ...prev,
                            [`${idx}:${slot.avatarUrl}`]: true,
                          }))
                        }
                        className="w-12 h-12 rounded-full object-cover border border-slate-300 dark:border-slate-700 shrink-0 bg-white"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                        {initials}
                      </div>
                    )}
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-[11px] font-semibold cursor-pointer">
                      <Upload className="w-3 h-3" />
                      <span>Upload Foto</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          try {
                            const dataUrl = await compressTestimonialAvatarFile(file);
                            updateSlot(idx, { avatarUrl: dataUrl });
                            onNotify('info', `Foto profil slot #${idx + 1} berhasil diproses.`);
                          } catch (err: any) {
                            onNotify('error', err?.message || 'Gagal mengunggah foto profil.');
                          }
                        }}
                      />
                    </label>
                  </div>
                  <input
                    type="text"
                    value={slot.avatarUrl ?? ''}
                    onChange={(e) => updateSlot(idx, { avatarUrl: e.target.value })}
                    placeholder="Atau URL foto profil"
                    className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-[11px] font-mono"
                  />
                </div>
                <div className="md:col-span-8 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      value={slot.name}
                      onChange={(e) => updateSlot(idx, { name: e.target.value })}
                      placeholder="Nama Lengkap"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs"
                    />
                    <input
                      type="text"
                      value={slot.role}
                      onChange={(e) => updateSlot(idx, { role: e.target.value })}
                      placeholder="Peran (Publisher / Advertiser)"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs"
                    />
                    <input
                      type="text"
                      value={slot.company ?? ''}
                      onChange={(e) => updateSlot(idx, { company: e.target.value })}
                      placeholder="Media / Perusahaan (opsional)"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={slot.quote}
                    onChange={(e) => updateSlot(idx, { quote: e.target.value })}
                    placeholder="Isi testimoni asli pengguna..."
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs"
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
        <button
          type="button"
          disabled={savingTestimonials}
          onClick={handleSaveTestimonials}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{savingTestimonials ? 'Menyimpan...' : 'Simpan Testimoni Pengguna'}</span>
        </button>
      </div>
    </div>
  );
}
