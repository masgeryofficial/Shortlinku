import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  FileText,
  HelpCircle,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import { getAdminAuthHeaders } from '../../lib/dbService';
import { AccountAppealRecord, AccountAppealStatus, AccountSanctionRecord, UserProfile } from '../../types';

interface AccountAppealsTabProps {
  onRefreshUsers?: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

type AppealStatusFilter = 'all' | 'pending' | 'under_review' | 'approved' | 'rejected';

const APPEAL_STATUS_LABELS: Record<AccountAppealStatus, string> = {
  pending: 'Menunggu Pemeriksaan',
  under_review: 'Sedang Ditinjau',
  approved: 'Banding Diterima',
  rejected: 'Banding Ditolak',
  closed: 'Ditutup',
};

const APPEAL_STATUS_TEXT_CLASSES: Record<AccountAppealStatus, string> = {
  pending: 'text-amber-700 dark:text-amber-300',
  under_review: 'text-blue-700 dark:text-blue-300',
  approved: 'text-emerald-700 dark:text-emerald-300',
  rejected: 'text-red-700 dark:text-red-300',
  closed: 'text-slate-600 dark:text-slate-400',
};

function formatSanctionLabel(type?: string, days?: number): string {
  if (type === 'suspend_temporary') {
    return days ? `Suspend Sementara (${days} Hari)` : 'Suspend Sementara';
  }
  if (type === 'ban_temporary') {
    return days ? `Banned Sementara (${days} Hari)` : 'Banned Sementara';
  }
  if (type === 'ban_permanent') return 'Banned Permanen';
  return 'Pembatasan Akun';
}

function formatDateTimeId(iso?: string): string {
  if (!iso) return '-';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '-';
  return new Date(t).toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function AccountAppealsTab({ onRefreshUsers, onNotify }: AccountAppealsTabProps) {
  const [filter, setFilter] = useState<AppealStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [appeals, setAppeals] = useState<AccountAppealRecord[]>([]);
  const [counts, setCounts] = useState({
    all: 0,
    pending: 0,
    under_review: 0,
    approved: 0,
    rejected: 0,
    closed: 0,
  });
  const [loading, setLoading] = useState(true);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailAppeal, setDetailAppeal] = useState<AccountAppealRecord | null>(null);
  const [detailUser, setDetailUser] = useState<UserProfile | null>(null);
  const [detailSanctions, setDetailSanctions] = useState<AccountSanctionRecord[]>([]);

  const [adminNoteInput, setAdminNoteInput] = useState('');
  const [infoRequestInput, setInfoRequestInput] = useState('');
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [confirmDecision, setConfirmDecision] = useState<'approve' | 'reject' | 'request_info' | null>(null);

  const [evidencePreview, setEvidencePreview] = useState<{
    name: string;
    mimeType: string;
    objectUrl: string;
  } | null>(null);
  const [evidenceLoading, setEvidenceLoading] = useState(false);

  const loadAppeals = useCallback(
    async (statusFilter: AppealStatusFilter = filter) => {
      setLoading(true);
      try {
        const headers = await getAdminAuthHeaders();
        const resp = await fetch(`/api/admin/account-appeals?status=${encodeURIComponent(statusFilter)}`, {
          headers,
          cache: 'no-store',
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          throw new Error(data?.error || 'Gagal memuat pengajuan banding akun.');
        }
        setAppeals(Array.isArray(data?.appeals) ? data.appeals : []);
        if (data?.counts) setCounts(data.counts);
      } catch (err: any) {
        onNotify('error', err?.message || 'Gagal memuat daftar banding akun.');
      } finally {
        setLoading(false);
      }
    },
    [filter, onNotify]
  );

  useEffect(() => {
    void loadAppeals(filter);
  }, [filter, loadAppeals]);

  const loadDetail = useCallback(
    async (appealId: string) => {
      setSelectedId(appealId);
      setDetailLoading(true);
      setConfirmDecision(null);
      try {
        const headers = await getAdminAuthHeaders();
        const resp = await fetch(`/api/admin/account-appeals/${encodeURIComponent(appealId)}`, {
          headers,
          cache: 'no-store',
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.appeal) {
          throw new Error(data?.error || 'Gagal memuat detail pengajuan banding.');
        }
        setDetailAppeal(data.appeal as AccountAppealRecord);
        setDetailUser((data.user as UserProfile) || null);
        setDetailSanctions(Array.isArray(data.userSanctions) ? data.userSanctions : []);
        setAdminNoteInput(String(data.appeal.adminNotes || ''));
        setInfoRequestInput(String(data.appeal.infoRequestMessage || ''));
      } catch (err: any) {
        onNotify('error', err?.message || 'Gagal membuka detail pengajuan banding.');
      } finally {
        setDetailLoading(false);
      }
    },
    [onNotify]
  );

  const closeEvidencePreview = () => {
    if (evidencePreview?.objectUrl) {
      URL.revokeObjectURL(evidencePreview.objectUrl);
    }
    setEvidencePreview(null);
  };

  useEffect(() => {
    return () => {
      if (evidencePreview?.objectUrl) {
        URL.revokeObjectURL(evidencePreview.objectUrl);
      }
    };
  }, [evidencePreview]);

  const handleOpenEvidence = async (file: { url: string; name: string; mimeType: string }) => {
    setEvidenceLoading(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch(file.url, { headers });
      if (!resp.ok) {
        const errJson = await resp.json().catch(() => null);
        throw new Error(errJson?.error || 'Gagal memuat lampiran bukti banding.');
      }
      const blob = await resp.blob();
      const objectUrl = URL.createObjectURL(blob);
      if (evidencePreview?.objectUrl) URL.revokeObjectURL(evidencePreview.objectUrl);
      setEvidencePreview({
        name: file.name || 'Bukti Banding',
        mimeType: file.mimeType || blob.type || 'application/octet-stream',
        objectUrl,
      });
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal membuka file bukti.');
    } finally {
      setEvidenceLoading(false);
    }
  };

  const runAction = async (
    action: 'start_review' | 'approve' | 'reject' | 'request_info' | 'add_note' | 'close'
  ) => {
    if (!detailAppeal) return;
    if ((action === 'approve' || action === 'reject' || action === 'add_note') && !adminNoteInput.trim()) {
      onNotify(
        'error',
        action === 'approve'
          ? 'Isi catatan/alasan penerimaan banding sebelum menyetujui.'
          : action === 'reject'
          ? 'Isi alasan penolakan banding secara jelas sebelum menolak.'
          : 'Isi catatan Admin terlebih dahulu.'
      );
      return;
    }
    if (action === 'request_info' && !infoRequestInput.trim()) {
      onNotify('error', 'Tuliskan informasi tambahan yang diminta kepada pengguna.');
      return;
    }

    setActionBusy(action);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch(`/api/admin/account-appeals/${encodeURIComponent(detailAppeal.id)}/action`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          action,
          adminNotes: adminNoteInput.trim(),
          infoRequestMessage: infoRequestInput.trim(),
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.appeal) {
        throw new Error(data?.error || 'Gagal memproses aksi banding.');
      }
      setConfirmDecision(null);
      setDetailAppeal(data.appeal as AccountAppealRecord);
      if (data.updatedUser) setDetailUser(data.updatedUser as UserProfile);
      await loadAppeals(filter);
      if (action === 'approve' && onRefreshUsers) {
        await onRefreshUsers();
      }
      const successLabels: Record<typeof action, string> = {
        start_review: 'Status banding diperbarui menjadi Sedang Ditinjau.',
        approve: data.accountRestored
          ? 'Banding diterima. Sanksi dicabut dan akun pengguna aktif kembali.'
          : 'Banding diterima dan dicatat.',
        reject: 'Pengajuan banding ditolak. Status dan durasi sanksi awal tetap berlaku.',
        request_info: 'Permintaan informasi tambahan telah dikirim ke pengguna.',
        add_note: 'Catatan Admin berhasil ditambahkan.',
        close: 'Tiket pengajuan banding ditutup.',
      };
      onNotify('success', successLabels[action]);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memproses keputusan banding.');
    } finally {
      setActionBusy(null);
    }
  };

  const filteredAppeals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return appeals;
    return appeals.filter(
      (a) =>
        a.ticketNumber.toLowerCase().includes(q) ||
        (a.publisherName || '').toLowerCase().includes(q) ||
        (a.publisherEmail || '').toLowerCase().includes(q) ||
        a.userId.toLowerCase().includes(q) ||
        a.subject.toLowerCase().includes(q)
    );
  }, [appeals, searchQuery]);

  if (selectedId) {
    const canDecide =
      detailAppeal && (detailAppeal.appealStatus === 'pending' || detailAppeal.appealStatus === 'under_review');

    return (
      <div className="space-y-5 max-w-5xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                setSelectedId(null);
                setDetailAppeal(null);
                setDetailUser(null);
                setConfirmDecision(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Daftar Manajemen Banding Akun</span>
            </button>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Scale className="w-5 h-5 text-blue-700 dark:text-blue-400" />
              <span>
                Detail Pengajuan Banding{' '}
                {detailAppeal?.ticketNumber ? (
                  <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400">
                    {detailAppeal.ticketNumber}
                  </span>
                ) : null}
              </span>
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void loadDetail(selectedId)}
            disabled={detailLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${detailLoading ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>
        </div>

        {detailLoading || !detailAppeal ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500">
            Memuat detail pengajuan banding &amp; riwayat sanksi...
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 space-y-5">
              {/* Main Appeal Card */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {detailAppeal.ticketNumber} · Diajukan {formatDateTimeId(detailAppeal.submittedAt)}
                    </p>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                      {detailAppeal.subject}
                    </h3>
                  </div>
                  <span className={`text-xs font-bold uppercase ${APPEAL_STATUS_TEXT_CLASSES[detailAppeal.appealStatus]}`}>
                    {APPEAL_STATUS_LABELS[detailAppeal.appealStatus]}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                    Klarifikasi &amp; Penjelasan Pemohon
                  </p>
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {detailAppeal.appealReason}
                  </div>
                </div>

                {detailAppeal.infoRequestMessage && (
                  <div className="p-3.5 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs space-y-1">
                    <p className="font-bold text-blue-900 dark:text-blue-200">
                      Permintaan Informasi Tambahan Admin
                    </p>
                    <p className="text-blue-900 dark:text-blue-100">{detailAppeal.infoRequestMessage}</p>
                  </div>
                )}

                {detailAppeal.publisherReply && (
                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                    <p className="font-bold text-slate-900 dark:text-white">
                      Balasan Informasi Tambahan Pengguna ({formatDateTimeId(detailAppeal.publisherReplyAt)})
                    </p>
                    <p className="text-slate-700 dark:text-slate-200 whitespace-pre-wrap">{detailAppeal.publisherReply}</p>
                  </div>
                )}

                {/* Evidence Attachments */}
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                    Dokumen &amp; Bukti Pendukung ({detailAppeal.evidenceUrls?.length || 0})
                  </p>
                  {!detailAppeal.evidenceUrls || detailAppeal.evidenceUrls.length === 0 ? (
                    <p className="text-xs text-slate-500">Pemohon tidak melampirkan file bukti.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {detailAppeal.evidenceUrls.map((ev, idx) => (
                        <button
                          key={`${ev.url}-${idx}`}
                          type="button"
                          disabled={evidenceLoading}
                          onClick={() => void handleOpenEvidence(ev)}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-blue-500 bg-slate-50 dark:bg-slate-800/50 text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{ev.name}</p>
                              <p className="text-[11px] font-mono tabular-nums text-slate-500">
                                {Math.max(1, Math.round((ev.sizeBytes || 0) / 1024))} KB
                              </p>
                            </div>
                          </div>
                          <Eye className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Admin Review Actions Card */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Keputusan &amp; Catatan Moderasi Admin
                  </h3>
                  {detailAppeal.reviewedAt && (
                    <span className="text-[11px] font-mono tabular-nums text-slate-500">
                      Ditinjau: {formatDateTimeId(detailAppeal.reviewedAt)} · {detailAppeal.reviewedBy}
                    </span>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Catatan / Alasan Keputusan Admin (Ditampilkan ke Pemohon saat Approve/Reject)
                  </label>
                  <textarea
                    rows={3}
                    value={adminNoteInput}
                    onChange={(e) => setAdminNoteInput(e.target.value)}
                    placeholder="Tuliskan hasil verifikasi log/bukti dan dasar keputusan banding..."
                    className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>

                {canDecide && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Permintaan Informasi Tambahan (Jika masih butuh klarifikasi/bukti)
                    </label>
                    <input
                      type="text"
                      value={infoRequestInput}
                      onChange={(e) => setInfoRequestInput(e.target.value)}
                      placeholder="Contoh: Mohon lampirkan screenshot analitik sumber traffic 7 hari terakhir."
                      className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}

                {confirmDecision && (
                  <div className="p-3.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs space-y-2.5">
                    <p className="font-bold text-amber-950 dark:text-amber-100">
                      {confirmDecision === 'approve'
                        ? 'Konfirmasi Setujui Banding & Aktifkan Kembali Akun?'
                        : confirmDecision === 'reject'
                        ? 'Konfirmasi Tolak Pengajuan Banding?'
                        : 'Kirim Permintaan Informasi Tambahan ke Pemohon?'}
                    </p>
                    <p className="text-amber-900 dark:text-amber-200">
                      {confirmDecision === 'approve'
                        ? 'Sanksi aktif terkait pengajuan ini akan dicabut dan akun pengguna otomatis dipulihkan menjadi aktif kembali.'
                        : confirmDecision === 'reject'
                        ? 'Penolakan banding TIDAK mengubah atau menambah masa sanksi awal pengguna. Sanksi awal tetap berjalan sesuai batas waktunya.'
                        : 'Status banding akan berubah menjadi Sedang Ditinjau dan pengguna dapat mengirim balasan serta bukti tambahan.'}
                    </p>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDecision(null)}
                        className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() => void runAction(confirmDecision)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-60 ${
                          confirmDecision === 'approve'
                            ? 'bg-emerald-700 hover:bg-emerald-800'
                            : confirmDecision === 'reject'
                            ? 'bg-red-700 hover:bg-red-800'
                            : 'bg-blue-700 hover:bg-blue-800'
                        }`}
                      >
                        {actionBusy ? 'Memproses...' : 'Ya, Konfirmasi'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {detailAppeal.appealStatus === 'pending' && (
                    <button
                      type="button"
                      disabled={actionBusy !== null}
                      onClick={() => void runAction('start_review')}
                      className="px-3.5 py-2 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      Tandai Sedang Ditinjau
                    </button>
                  )}
                  {canDecide && (
                    <>
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() => setConfirmDecision('request_info')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                      >
                        <HelpCircle className="w-3.5 h-3.5" />
                        <span>Minta Info Tambahan</span>
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() => setConfirmDecision('approve')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Setujui Banding &amp; Pulihkan Akun</span>
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() => setConfirmDecision('reject')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-red-700 hover:bg-red-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Tolak Banding</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() => void runAction('add_note')}
                    className="px-3.5 py-2 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    Simpan Catatan
                  </button>
                  {detailAppeal.appealStatus !== 'closed' && (
                    <button
                      type="button"
                      disabled={actionBusy !== null}
                      onClick={() => void runAction('close')}
                      className="px-3.5 py-2 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60 ml-auto"
                    >
                      Tutup Tiket
                    </button>
                  )}
                </div>
              </div>

              {/* Appeal Timeline History */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Log Aktivitas Pengajuan Banding ({detailAppeal.history?.length || 0})
                </h3>
                {!detailAppeal.history || detailAppeal.history.length === 0 ? (
                  <p className="text-xs text-slate-500">Belum ada catatan aktivitas.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {detailAppeal.history.map((h) => (
                      <div key={h.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {h.action} ·{' '}
                            <span className="font-mono font-normal text-slate-500">
                              {h.fromStatus ? `${h.fromStatus} → ` : ''}
                              {h.toStatus || ''}
                            </span>
                          </p>
                          {h.note && <p className="text-slate-600 dark:text-slate-300 mt-0.5">{h.note}</p>}
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                          {formatDateTimeId(h.createdAt)} · {h.actorRole}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right Sidebar: User & Sanction Context */}
            <div className="space-y-5">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2">
                  Identitas Akun &amp; Sanksi Terkait
                </h3>
                <div className="space-y-2">
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Nama Lengkap &amp; Email</p>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {detailUser?.fullName || detailAppeal.publisherName || '-'}
                    </p>
                    <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {detailUser?.email || detailAppeal.publisherEmail || '-'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">UID Akun</p>
                    <p className="font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all">
                      {detailAppeal.userId}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Jenis Sanksi</p>
                    <p className="font-semibold text-red-700 dark:text-red-400">
                      {formatSanctionLabel(detailAppeal.sanctionType, detailAppeal.sanctionDurationDays)}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <p className="text-slate-500 dark:text-slate-400">Mulai Sanksi</p>
                      <p className="font-mono tabular-nums text-[11px] text-slate-900 dark:text-white">
                        {formatDateTimeId(detailAppeal.sanctionStartedAt)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500 dark:text-slate-400">Berakhir Sanksi</p>
                      <p className="font-mono tabular-nums text-[11px] text-slate-900 dark:text-white">
                        {detailAppeal.sanctionType === 'ban_permanent'
                          ? 'Permanen'
                          : formatDateTimeId(detailAppeal.sanctionExpiresAt)}
                      </p>
                    </div>
                  </div>
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Alasan Pelanggaran</p>
                    <p className="text-slate-800 dark:text-slate-200 leading-relaxed">
                      {detailAppeal.sanctionReason || '-'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs">
                <div className="flex items-center gap-1.5 border-b border-slate-100 dark:border-slate-800 pb-2">
                  <ShieldAlert className="w-4 h-4 text-amber-600" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Riwayat Sanksi User ({detailSanctions.length})
                  </h3>
                </div>
                {detailSanctions.length === 0 ? (
                  <p className="text-slate-500">Tidak ada riwayat sanksi lain.</p>
                ) : (
                  <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                    {detailSanctions.map((s) => (
                      <div
                        key={s.id}
                        className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {formatSanctionLabel(s.sanctionType, s.durationDays)}
                          </span>
                          <span className="font-mono uppercase text-[10px] text-slate-500">{s.sanctionStatus}</span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-300">{s.reason}</p>
                        <p className="font-mono tabular-nums text-[10px] text-slate-500">
                          {formatDateTimeId(s.startedAt)} · {s.issuedSource === 'auto_system' ? 'Sistem' : 'Admin'}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Authenticated Evidence Viewer Modal */}
        {evidencePreview && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-4"
            onClick={closeEvidencePreview}
          >
            <div
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{evidencePreview.name}</p>
                <button
                  type="button"
                  onClick={closeEvidencePreview}
                  className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-slate-100 dark:bg-slate-950">
                {evidencePreview.mimeType.includes('pdf') ? (
                  <iframe
                    src={evidencePreview.objectUrl}
                    title={evidencePreview.name}
                    className="w-full h-[70vh] rounded border border-slate-200 dark:border-slate-800 bg-white"
                  />
                ) : (
                  <img
                    src={evidencePreview.objectUrl}
                    alt={evidencePreview.name}
                    className="max-w-full max-h-[70vh] object-contain rounded"
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Scale className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            <span>Manajemen Banding Akun</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Tinjau pengajuan banding untuk akun berstatus Suspend Sementara, Banned Sementara, maupun Banned Permanen.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadAppeals(filter)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Muat Ulang</span>
        </button>
      </div>

      {/* Filter Tabs + Search */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `Semua Pengajuan (${counts.all})` },
              { id: 'pending', label: `Banding Menunggu Pemeriksaan (${counts.pending})` },
              { id: 'under_review', label: `Banding Sedang Ditinjau (${counts.under_review})` },
              { id: 'approved', label: `Banding Diterima (${counts.approved})` },
              { id: 'rejected', label: `Banding Ditolak (${counts.rejected})` },
            ] as const
          ).map((tabItem) => (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => setFilter(tabItem.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer tabular-nums ${
                filter === tabItem.id
                  ? 'bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600'
                  : 'bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300'
              }`}
            >
              {tabItem.label}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari tiket, nama, email, UID..."
            className="w-full pl-8 pr-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      {/* Table List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Memuat daftar pengajuan banding akun...</div>
        ) : filteredAppeals.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Belum ada pengajuan banding pada kategori ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-4">Nomor Tiket &amp; Tanggal</th>
                  <th className="py-3 px-4">Pemohon</th>
                  <th className="py-3 px-4">Jenis Sanksi</th>
                  <th className="py-3 px-4">Subjek Banding</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredAppeals.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                        {item.ticketNumber}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500">
                        {formatDateTimeId(item.submittedAt)}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {item.publisherName || 'Publisher'}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {item.publisherEmail || item.userId}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-800 dark:text-slate-200">
                        {formatSanctionLabel(item.sanctionType, item.sanctionDurationDays)}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate max-w-[200px]">
                        {item.sanctionReason || '-'}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900 dark:text-white truncate max-w-[220px]">
                        {item.subject}
                      </p>
                      {item.needsMoreInfo && (
                        <p className="text-[10px] font-semibold text-blue-700 dark:text-blue-400">
                          Menunggu info tambahan pemohon
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`font-semibold ${APPEAL_STATUS_TEXT_CLASSES[item.appealStatus]}`}>
                        {APPEAL_STATUS_LABELS[item.appealStatus]}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void loadDetail(item.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-[11px] font-semibold cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Periksa Banding</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
