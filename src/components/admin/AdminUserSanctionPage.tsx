import React, { useMemo, useState } from 'react';
import { ArrowLeft, ShieldAlert, CheckCircle2, AlertTriangle, Clock } from 'lucide-react';
import { UserProfile } from '../../types';

interface AdminUserSanctionPageProps {
  user: UserProfile;
  sectionLabel: string;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onBack: () => void;
  onUpdated: (updated: UserProfile) => Promise<void> | void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

type SanctionAction =
  | 'suspend_7'
  | 'suspend_14'
  | 'suspend_30'
  | 'suspend_custom'
  | 'ban_temporary'
  | 'ban_permanent'
  | 'reactivate';

const VIOLATION_CATEGORIES = [
  'Invalid / Bot Traffic',
  'Klik Palsu / Self-Click Abuse',
  'Domain Phishing / Malware',
  'Konten Terlarang / Spam',
  'Penyalahgunaan Sistem Referral',
  'Pelanggaran Ketentuan Advertiser',
  'Lainnya',
];

export const AdminUserSanctionPage: React.FC<AdminUserSanctionPageProps> = ({
  user,
  sectionLabel,
  getAuthHeaders,
  onBack,
  onUpdated,
  onNotify,
}) => {
  const [action, setAction] = useState<SanctionAction>('suspend_7');
  const [violationCategory, setViolationCategory] = useState<string>(
    user.violationCategory || VIOLATION_CATEGORIES[0]
  );
  const [reason, setReason] = useState<string>(user.moderationReason || '');
  const [adminNotes, setAdminNotes] = useState<string>(user.adminNotes || '');
  const [evidence, setEvidence] = useState<string>(user.sanctionEvidence || '');
  const [customStartAt, setCustomStartAt] = useState<string>(() => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [customEndAt, setCustomEndAt] = useState<string>(() => {
    const d = new Date(Date.now() + 30 * 86400000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [customDays, setCustomDays] = useState<string>('10');
  const [confirmPermanentModal, setConfirmPermanentModal] = useState(false);
  const [busy, setBusy] = useState(false);

  const parsedCustomDays = useMemo(() => {
    const n = Math.trunc(Number(customDays || 0));
    return Number.isFinite(n) ? n : 0;
  }, [customDays]);

  const computedEndPreview = useMemo(() => {
    if (action === 'ban_permanent') return 'Permanen (Tidak Berakhir Otomatis)';
    if (action === 'reactivate') return 'Akun langsung diaktifkan kembali';
    const baseMs = customStartAt ? new Date(customStartAt).getTime() : Date.now();
    if (Number.isNaN(baseMs)) return '-';
    if (action === 'ban_temporary') {
      const endMs = customEndAt ? new Date(customEndAt).getTime() : baseMs + 30 * 86400000;
      return Number.isNaN(endMs) ? '-' : new Date(endMs).toLocaleString('id-ID');
    }
    const days =
      action === 'suspend_custom'
        ? Math.max(1, Math.min(365, parsedCustomDays || 1))
        : action === 'suspend_30'
        ? 30
        : action === 'suspend_14'
        ? 14
        : 7;
    return new Date(baseMs + days * 86400000).toLocaleString('id-ID');
  }, [action, customStartAt, customEndAt, parsedCustomDays]);

  const applyTempBanPresetDays = (days: number) => {
    const baseMs = customStartAt ? new Date(customStartAt).getTime() : Date.now();
    const startMs = Number.isNaN(baseMs) ? Date.now() : baseMs;
    const endDate = new Date(startMs + days * 86400000);
    setCustomEndAt(new Date(endDate.getTime() - endDate.getTimezoneOffset() * 60000).toISOString().slice(0, 16));
  };

  const executeSanction = async (targetAction: SanctionAction) => {
    const isReactivate = targetAction === 'reactivate';
    if (!isReactivate && (!violationCategory.trim() || !reason.trim())) {
      onNotify('error', 'Kategori pelanggaran dan alasan sanksi wajib diisi.');
      return;
    }
    if (targetAction === 'suspend_custom' && (parsedCustomDays < 1 || parsedCustomDays > 365)) {
      onNotify('error', 'Durasi Suspend Custom harus antara 1 hingga 365 hari.');
      return;
    }
    let tempBanDays: number | undefined;
    if (targetAction === 'ban_temporary') {
      const sMs = new Date(customStartAt).getTime();
      const eMs = new Date(customEndAt).getTime();
      if (Number.isNaN(sMs) || Number.isNaN(eMs) || eMs <= sMs) {
        onNotify('error', 'Tanggal berakhir Banned Sementara harus lebih besar dari tanggal mulai.');
        return;
      }
      tempBanDays = Math.max(1, Math.ceil((eMs - sMs) / 86400000));
    }

    setBusy(true);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`/api/admin/users/${encodeURIComponent(user.uid)}/sanction`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          action: targetAction,
          violationCategory: violationCategory.trim(),
          reason: isReactivate
            ? reason.trim() || 'Akun dipulihkan dan diaktifkan kembali oleh Admin.'
            : reason.trim(),
          adminNotes: adminNotes.trim(),
          evidence: evidence.trim(),
          startAt: customStartAt ? new Date(customStartAt).toISOString() : undefined,
          endAt: targetAction === 'ban_temporary' && customEndAt ? new Date(customEndAt).toISOString() : undefined,
          ...(targetAction === 'suspend_custom' ? { customDays: parsedCustomDays, durationDays: parsedCustomDays } : {}),
          ...(targetAction === 'ban_temporary' && tempBanDays ? { durationDays: tempBanDays } : {}),
        }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.user) {
        throw new Error(json?.error || 'Gagal menerapkan sanksi pada akun.');
      }
      setConfirmPermanentModal(false);
      await onUpdated(json.user);
      onNotify(
        isReactivate ? 'success' : 'info',
        isReactivate
          ? `Akun ${user.fullName} berhasil diaktifkan kembali.`
          : `Sanksi berhasil diterapkan pada akun ${user.fullName}.`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memproses sanksi.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (action === 'ban_permanent') {
      if (!violationCategory.trim() || !reason.trim()) {
        onNotify('error', 'Kategori pelanggaran dan alasan sanksi wajib diisi sebelum Banned Permanen.');
        return;
      }
      setConfirmPermanentModal(true);
      return;
    }
    void executeSanction(action);
  };

  const history = Array.isArray(user.sanctionsHistory) ? user.sanctionsHistory : [];

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <button type="button" onClick={onBack} className="hover:underline cursor-pointer">
              Admin Panel
            </button>
            <span>/</span>
            <button type="button" onClick={onBack} className="hover:underline cursor-pointer">
              {sectionLabel}
            </button>
            <span>/</span>
            <span className="font-semibold text-slate-900 dark:text-white">Suspend &amp; Banned</span>
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Penegakan Sanksi &amp; Moderasi — {user.fullName}
          </h1>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer self-start sm:self-auto"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali</span>
        </button>
      </div>

      {/* Violation & Restriction Status Summary at Top */}
      <div
        className={`rounded-xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          user.status === 'active'
            ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
            : user.status === 'suspended'
            ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800'
            : 'bg-red-50/80 dark:bg-red-950/30 border-red-300 dark:border-red-800'
        }`}
      >
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <ShieldAlert
              className={`w-5 h-5 shrink-0 ${
                user.status === 'active'
                  ? 'text-emerald-600'
                  : user.status === 'suspended'
                  ? 'text-amber-600'
                  : 'text-red-600'
              }`}
            />
            <span className="text-sm font-bold text-slate-900 dark:text-white">
              Status Saat Ini:{' '}
              {user.status === 'suspended'
                ? `SUSPEND ${user.suspendDays || 7} HARI`
                : user.status === 'banned'
                ? user.banType === 'permanent'
                  ? 'BANNED PERMANEN'
                  : 'BANNED SEMENTARA'
                : 'AKTIF'}
            </span>
            <span className="text-xs font-mono font-semibold text-red-700 dark:text-red-400">
              · Total Pelanggaran: {user.violationCount || 0}x
            </span>
          </div>
          {user.moderationReason && (
            <p className="text-xs text-slate-700 dark:text-slate-300">
              <strong>Alasan Terakhir:</strong> {user.moderationReason}
            </p>
          )}
          {user.status === 'suspended' && user.suspendedUntil && (
            <p className="text-xs font-mono text-amber-800 dark:text-amber-300">
              Berakhir otomatis pada: {new Date(user.suspendedUntil).toLocaleString('id-ID')}
            </p>
          )}
          {user.status === 'banned' && user.banType === 'temporary' && user.bannedUntil && (
            <p className="text-xs font-mono text-red-800 dark:text-red-300">
              Banned sementara s/d: {new Date(user.bannedUntil).toLocaleString('id-ID')}
            </p>
          )}
        </div>

        {user.status !== 'active' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void executeSanction('reactivate')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer shrink-0"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Aktifkan Kembali Sekarang</span>
          </button>
        )}
      </div>

      {/* Sanction Application Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <div className="space-y-2.5">
          <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wide">
            Pilih Jenis Sanksi
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              { id: 'suspend_7', label: 'Suspend 7 Hari', desc: 'Penangguhan akses sementara 7 hari.' },
              { id: 'suspend_14', label: 'Suspend 14 Hari', desc: 'Penangguhan akses sementara 14 hari.' },
              { id: 'suspend_30', label: 'Suspend 30 Hari', desc: 'Penangguhan akses sementara 30 hari.' },
              { id: 'suspend_custom', label: 'Suspend Custom Hari', desc: 'Atur durasi suspend khusus (1–365 hari).' },
              { id: 'ban_temporary', label: 'Banned Sementara', desc: 'Pemblokiran akun dengan rentang waktu kustom.' },
              { id: 'ban_permanent', label: 'Banned Permanen', desc: 'Pemblokiran penuh permanen dengan konfirmasi ganda.' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAction(opt.id as SanctionAction)}
                className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer space-y-1 ${
                  action === opt.id
                    ? opt.id === 'ban_permanent'
                      ? 'border-red-600 bg-red-50/80 dark:bg-red-950/40'
                      : 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/40'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <p className="text-xs font-bold text-slate-900 dark:text-white">{opt.label}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{opt.desc}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Date Configuration & Expiry Preview */}
        <div className="space-y-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
          {action === 'suspend_custom' && (
            <div className="space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="sm:w-48">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Durasi Suspend (1–365 Hari) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={customDays}
                    onChange={(e) => setCustomDays(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono tabular-nums"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1 sm:pt-5">
                  {[3, 5, 10, 21, 45, 60, 90].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setCustomDays(String(d))}
                      className={`px-2.5 py-1 rounded border text-[11px] font-mono tabular-nums cursor-pointer ${
                        parsedCustomDays === d
                          ? 'border-amber-600 bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 font-semibold'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {d} Hari
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {action === 'ban_temporary' && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Preset Durasi Cepat Banned Sementara:
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {[3, 7, 14, 30, 60, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => applyTempBanPresetDays(d)}
                    className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-amber-600 text-slate-700 dark:text-slate-200 text-[11px] font-mono tabular-nums cursor-pointer"
                  >
                    {d} Hari
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tanggal Mulai
              </label>
              <input
                type="datetime-local"
                value={customStartAt}
                onChange={(e) => setCustomStartAt(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono tabular-nums"
              />
            </div>
            {action === 'ban_temporary' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Tanggal Berakhir (Banned Sementara)
                </label>
                <input
                  type="datetime-local"
                  value={customEndAt}
                  onChange={(e) => setCustomEndAt(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 rounded-lg text-xs font-mono tabular-nums"
                />
              </div>
            )}
            <div className={action === 'ban_temporary' ? '' : 'sm:col-span-2'}>
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-amber-600" />
                <span>Estimasi Berakhirnya Sanksi</span>
              </p>
              <p className="px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                {computedEndPreview}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Kategori Pelanggaran *
            </label>
            <select
              required
              value={violationCategory}
              onChange={(e) => setViolationCategory(e.target.value)}
              className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm bg-white"
            >
              {VIOLATION_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Bukti Pelanggaran / Referensi Log (Opsional)
            </label>
            <input
              type="text"
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
              placeholder="Contoh: 410 bot clicks dari IP subnet 45.xx dalam 15 menit"
              className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Alasan Sanksi (Ditampilkan ke Pengguna) *
          </label>
          <textarea
            rows={2}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Jelaskan alasan pelanggaran secara objektif dan jelas..."
            className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Catatan Internal Admin (Hanya untuk Tim Admin)
          </label>
          <textarea
            rows={2}
            value={adminNotes}
            onChange={(e) => setAdminNotes(e.target.value)}
            placeholder="Catatan investigasi internal tim moderasi..."
            className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={busy}
            className={`inline-flex items-center gap-1.5 px-5 py-2 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60 ${
              action === 'ban_permanent'
                ? 'bg-red-700 hover:bg-red-800'
                : 'bg-amber-600 hover:bg-amber-700'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{busy ? 'Memproses...' : 'Terapkan Sanksi'}</span>
          </button>
        </div>
      </form>

      {/* Immutable Sanctions History */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-bold text-sm text-slate-900 dark:text-white">
          Riwayat Sanksi Akun ({history.length})
        </div>
        {history.length === 0 ? (
          <p className="p-5 text-xs text-slate-500">Akun ini belum memiliki riwayat sanksi atau penangguhan.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="py-2.5 px-4">Waktu</th>
                  <th className="py-2.5 px-4">Sanksi</th>
                  <th className="py-2.5 px-4">Kategori &amp; Alasan</th>
                  <th className="py-2.5 px-4">Berakhir</th>
                  <th className="py-2.5 px-4">Eksekutor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {history.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                      {new Date(s.createdAt).toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-bold uppercase">{s.action}</td>
                    <td className="py-2.5 px-4">
                      <p className="font-semibold text-slate-900 dark:text-white">{s.violationCategory}</p>
                      <p className="text-slate-600 dark:text-slate-300">{s.reason}</p>
                      {s.evidence && <p className="text-[11px] font-mono text-slate-500">Bukti: {s.evidence}</p>}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">
                      {s.endAt ? new Date(s.endAt).toLocaleString('id-ID') : s.action === 'ban_permanent' ? 'Permanen' : '-'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-500">{s.actorId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Extra Confirmation Modal for Permanent Ban */}
      {confirmPermanentModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-4"
          onClick={() => setConfirmPermanentModal(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="bg-white dark:bg-slate-900 border border-red-300 dark:border-red-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-950 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-red-700 dark:text-red-400" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Konfirmasi Banned Permanen
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  Anda akan memblokir akun <strong>{user.fullName}</strong> (@{user.username}) secara permanen. Pengguna tidak akan dapat masuk atau menarik saldo sebelum Admin mengaktifkannya kembali secara manual.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmPermanentModal(false)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Batalkan
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void executeSanction('ban_permanent')}
                className="px-4 py-2 bg-red-700 hover:bg-red-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                {busy ? 'Memproses...' : 'Ya, Banned Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
