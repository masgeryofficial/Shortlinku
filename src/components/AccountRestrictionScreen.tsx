import React, { useEffect, useState } from 'react';
import {
  Ban,
  Clock,
  ShieldAlert,
  Mail,
  Copy,
  Check,
  LogOut,
  ArrowLeft,
  Trash2,
  RotateCcw,
  Send,
  CheckCircle2,
  ExternalLink,
  Scale,
  Upload,
  FileText,
  Eye,
  X,
  PauseCircle,
} from 'lucide-react';
import { AccountRestrictionInfo, RefreshAccountResult } from '../context/AuthContext';
import {
  fetchMyAccountAppeals,
  replyAccountAppeal,
  requestAppealEmailLink,
  submitAccountAppeal,
  uploadAppealEvidenceFile,
} from '../lib/dbService';
import { auth } from '../lib/firebase';
import { AccountAppealRecord, AccountAppealStatus, AppealEvidenceFile } from '../types';
import { BrandMark } from './BrandMark';

interface AccountRestrictionScreenProps {
  restriction: AccountRestrictionInfo;
  contactEmail: string;
  allowAppeals?: boolean;
  onExit: () => void;
  onRetryCheck?: () => Promise<RefreshAccountResult | void>;
  onCancelDeletion?: () => Promise<void>;
  onReactivateAccount?: () => Promise<void>;
  onResendActivation?: () => Promise<{ previewUrl?: string; detail?: string } | void>;
}

const APPEAL_STATUS_LABELS: Record<AccountAppealStatus, string> = {
  pending: 'Menunggu Pemeriksaan',
  under_review: 'Sedang Ditinjau',
  approved: 'Banding Diterima',
  rejected: 'Banding Ditolak',
  closed: 'Ditutup',
};

const APPEAL_STATUS_COLORS: Record<AccountAppealStatus, string> = {
  pending: 'text-amber-700 dark:text-amber-300',
  under_review: 'text-blue-700 dark:text-blue-300',
  approved: 'text-emerald-700 dark:text-emerald-300',
  rejected: 'text-red-700 dark:text-red-300',
  closed: 'text-slate-600 dark:text-slate-400',
};

function formatRemainingTime(msLeft: number): string {
  if (msLeft <= 0) return '0 hari 0 jam 0 menit 0 detik';
  const totalSeconds = Math.floor(msLeft / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${days} hari ${hours} jam ${minutes} menit ${seconds} detik`;
}

function formatDateTimeId(value?: string | number): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file yang dipilih.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

export function AccountRestrictionScreen({
  restriction,
  contactEmail,
  allowAppeals = true,
  onExit,
  onRetryCheck,
  onCancelDeletion,
  onReactivateAccount,
  onResendActivation,
}: AccountRestrictionScreenProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copiedUid, setCopiedUid] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [reactivateBusy, setReactivateBusy] = useState(false);
  const [reactivateError, setReactivateError] = useState<string | null>(null);
  const [resendBusy, setResendBusy] = useState(false);
  const [retryBusy, setRetryBusy] = useState(false);
  const [resendMessage, setResendMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | undefined>(restriction.activationPreviewUrl);

  // Appeal Portal states
  const [appealSectionOpen, setAppealSectionOpen] = useState(
    Boolean(restriction.appealAccessToken && (restriction.appeals?.length || 0) > 0)
  );
  const [appeals, setAppeals] = useState<AccountAppealRecord[]>(restriction.appeals || []);
  const [appealLoading, setAppealLoading] = useState(false);
  const [appealError, setAppealError] = useState<string | null>(null);
  const [appealSuccess, setAppealSuccess] = useState<string | null>(null);

  const [subject, setSubject] = useState('');
  const [appealReason, setAppealReason] = useState('');
  const [evidenceFiles, setEvidenceFiles] = useState<AppealEvidenceFile[]>([]);
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  const [truthConfirmed, setTruthConfirmed] = useState(false);
  const [submittingAppeal, setSubmittingAppeal] = useState(false);

  const [replyText, setReplyText] = useState('');
  const [replyFiles, setReplyFiles] = useState<AppealEvidenceFile[]>([]);
  const [submittingReply, setSubmittingReply] = useState(false);

  const [emailLinkBusy, setEmailLinkBusy] = useState(false);
  const [emailLinkStatus, setEmailLinkStatus] = useState<string | null>(null);

  const [evidencePreview, setEvidencePreview] = useState<{
    name: string;
    mimeType: string;
    objectUrl: string;
  } | null>(null);

  useEffect(() => {
    setPreviewUrl(restriction.activationPreviewUrl);
  }, [restriction.activationPreviewUrl]);

  useEffect(() => {
    if (Array.isArray(restriction.appeals)) {
      setAppeals(restriction.appeals);
    }
  }, [restriction.appeals]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    return () => {
      if (evidencePreview?.objectUrl) {
        URL.revokeObjectURL(evidencePreview.objectUrl);
      }
    };
  }, [evidencePreview]);

  const isPendingEmailVerification = restriction.status === 'pending_email_verification';
  const isPendingApproval = restriction.status === 'pending';
  const isDeactivated = restriction.status === 'deactivated';
  const isPendingDeletion = restriction.status === 'pending_deletion';
  const isPermanentlyDeleted = restriction.status === 'deleted';
  const isSuspended = restriction.status === 'suspended';
  const isBanned = restriction.status === 'banned';
  const isPermanentBan = isBanned && restriction.banType === 'permanent';
  const isTempBan = isBanned && restriction.banType !== 'permanent';
  const isSanctioned = isSuspended || isBanned;

  const targetUntilMs = Number(
    isPendingDeletion
      ? restriction.scheduledDeletionMs ||
          (restriction.scheduledDeletionAt ? new Date(restriction.scheduledDeletionAt).getTime() : 0)
      : isTempBan
      ? restriction.bannedUntilMs ||
        (restriction.bannedUntil ? new Date(restriction.bannedUntil).getTime() : 0) ||
        (restriction.activeSanction?.expiresAt ? new Date(restriction.activeSanction.expiresAt).getTime() : 0)
      : restriction.suspendedUntilMs ||
        (restriction.suspendedUntil ? new Date(restriction.suspendedUntil).getTime() : 0) ||
        (restriction.activeSanction?.expiresAt ? new Date(restriction.activeSanction.expiresAt).getTime() : 0)
  );
  const msRemaining = Math.max(0, targetUntilMs - nowMs);
  const hasExpired =
    (isSuspended || isTempBan || isPendingDeletion) && targetUntilMs > 0 && msRemaining <= 0;

  const sanctionStartAt =
    restriction.activeSanction?.startedAt ||
    (isSuspended ? restriction.suspendedAt : restriction.bannedAt) ||
    '';

  const sanctionStatusLabel = isSuspended
    ? `Suspend Sementara${restriction.suspendDays ? ` (${restriction.suspendDays} Hari)` : ''}`
    : isPermanentBan
    ? 'Banned Permanen'
    : 'Banned Sementara';

  const activeOrLatestAppeal = appeals[0] || null;
  const hasOpenAppeal = appeals.some(
    (a) => a.appealStatus === 'pending' || a.appealStatus === 'under_review'
  );

  useEffect(() => {
    if (!appealSectionOpen || !isSanctioned || !restriction.appealAccessToken) return;
    let active = true;
    setAppealLoading(true);
    fetchMyAccountAppeals(restriction.appealAccessToken)
      .then((res) => {
        if (!active) return;
        setAppeals(res.appeals);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setAppealLoading(false);
      });
    return () => {
      active = false;
    };
  }, [appealSectionOpen, isSanctioned, restriction.appealAccessToken]);

  const handleCopyUid = () => {
    navigator.clipboard?.writeText(restriction.uid).catch(() => {});
    setCopiedUid(true);
    setTimeout(() => setCopiedUid(false), 2000);
  };

  const handleCancelDeletion = async () => {
    if (!onCancelDeletion) return;
    setCancelBusy(true);
    setCancelError(null);
    try {
      await onCancelDeletion();
    } catch (err: any) {
      setCancelError(err?.message || 'Gagal membatalkan penghapusan akun.');
    } finally {
      setCancelBusy(false);
    }
  };

  const handleReactivateAccount = async () => {
    if (!onReactivateAccount) return;
    setReactivateBusy(true);
    setReactivateError(null);
    try {
      await onReactivateAccount();
    } catch (err: any) {
      setReactivateError(err?.message || 'Gagal mengaktifkan kembali akun.');
    } finally {
      setReactivateBusy(false);
    }
  };

  const handleEvidenceUpload = async (file: File | undefined, target: 'initial' | 'reply') => {
    if (!file) return;
    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setAppealError('Format file harus PNG, JPG, WebP, atau PDF.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setAppealError('Ukuran setiap file bukti maksimal 5 MB.');
      return;
    }
    setAppealError(null);
    setUploadingEvidence(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const uploaded = await uploadAppealEvidenceFile(
        dataUrl,
        file.name,
        restriction.appealAccessToken
      );
      if (target === 'initial') {
        setEvidenceFiles((prev) => [...prev, uploaded].slice(0, 5));
      } else {
        setReplyFiles((prev) => [...prev, uploaded].slice(0, 5));
      }
    } catch (err: any) {
      setAppealError(err?.message || 'Gagal mengunggah dokumen bukti banding.');
    } finally {
      setUploadingEvidence(false);
    }
  };

  const handleOpenEvidence = async (ev: AppealEvidenceFile) => {
    setAppealError(null);
    try {
      const headers: Record<string, string> = {};
      if (restriction.appealAccessToken) {
        headers['x-appeal-token'] = restriction.appealAccessToken;
      } else if (auth.currentUser) {
        const idToken = await auth.currentUser.getIdToken();
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      }
      const resp = await fetch(ev.url, { headers });
      if (!resp.ok) {
        throw new Error('Tidak dapat membuka lampiran bukti banding.');
      }
      const blob = await resp.blob();
      const objectUrl = URL.createObjectURL(blob);
      if (evidencePreview?.objectUrl) URL.revokeObjectURL(evidencePreview.objectUrl);
      setEvidencePreview({
        name: ev.name || 'Bukti Banding',
        mimeType: ev.mimeType || blob.type || 'application/octet-stream',
        objectUrl,
      });
    } catch (err: any) {
      setAppealError(err?.message || 'Gagal menampilkan file bukti.');
    }
  };

  const handleSubmitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    setAppealError(null);
    setAppealSuccess(null);
    if (subject.trim().length < 4) {
      setAppealError('Subjek pengajuan banding minimal 4 karakter.');
      return;
    }
    if (appealReason.trim().length < 20) {
      setAppealError('Penjelasan / klarifikasi banding minimal 20 karakter.');
      return;
    }
    if (!truthConfirmed) {
      setAppealError('Centang pernyataan kebenaran informasi sebelum mengirim pengajuan banding.');
      return;
    }
    setSubmittingAppeal(true);
    try {
      const res = await submitAccountAppeal(
        {
          subject: subject.trim(),
          appealReason: appealReason.trim(),
          evidenceUrls: evidenceFiles,
          truthConfirmed: true,
        },
        restriction.appealAccessToken
      );
      setAppeals(res.appeals);
      setSubject('');
      setAppealReason('');
      setEvidenceFiles([]);
      setTruthConfirmed(false);
      setAppealSuccess(
        `Pengajuan banding berhasil dikirim dengan nomor tiket ${res.appeal.ticketNumber}. Tim moderasi Admin akan memeriksa klarifikasi Anda.`
      );
    } catch (err: any) {
      setAppealError(err?.message || 'Gagal mengirim pengajuan banding akun.');
    } finally {
      setSubmittingAppeal(false);
    }
  };

  const handleSubmitReply = async (appealId: string) => {
    if (replyText.trim().length < 5) {
      setAppealError('Tuliskan tanggapan atau klarifikasi tambahan minimal 5 karakter.');
      return;
    }
    setAppealError(null);
    setSubmittingReply(true);
    try {
      const res = await replyAccountAppeal(
        appealId,
        replyText.trim(),
        replyFiles,
        restriction.appealAccessToken
      );
      setAppeals(res.appeals);
      setReplyText('');
      setReplyFiles([]);
      setAppealSuccess('Informasi tambahan berhasil dikirim ke tim Admin.');
    } catch (err: any) {
      setAppealError(err?.message || 'Gagal mengirim informasi tambahan.');
    } finally {
      setSubmittingReply(false);
    }
  };

  const handleRequestEmailLink = async () => {
    if (!restriction.email) return;
    setEmailLinkBusy(true);
    setEmailLinkStatus(null);
    try {
      const res = await requestAppealEmailLink(restriction.email);
      setEmailLinkStatus(res.message);
    } catch (err: any) {
      setEmailLinkStatus(err?.message || 'Gagal mengirim tautan portal banding.');
    } finally {
      setEmailLinkBusy(false);
    }
  };

  return (
    <div className="sl-app-shell min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
      <header className="sl-navbar bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <BrandMark onClick={onExit} />
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Beranda</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 py-8">
        <div
          className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full p-6 sm:p-8 space-y-6 ${
            isSanctioned && appealSectionOpen ? 'max-w-2xl' : 'max-w-lg'
          }`}
        >
          {isPendingEmailVerification ? (
            <>
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center shrink-0">
                  <Mail className="w-6 h-6 text-blue-700 dark:text-blue-400" />
                </div>
                <div>
                  <span className="text-[11px] font-bold uppercase text-blue-700 dark:text-blue-300">
                    Aktivasi Email SMTP Diperlukan
                  </span>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                    Verifikasi Email Akun Anda Terlebih Dahulu
                  </h1>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-950 dark:text-blue-200 space-y-2 leading-relaxed">
                <p>
                  Email aktivasi telah dikirim ke alamat{' '}
                  <strong className="font-mono">{restriction.email}</strong> menggunakan konfigurasi server SMTP platform.
                </p>
                <p>
                  {restriction.reason ||
                    'Silakan buka kotak masuk atau folder spam Anda dan klik tautan aktivasi untuk mengaktifkan akun sebelum mengakses dashboard.'}
                </p>
              </div>

              {previewUrl && (
                <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs space-y-1.5">
                  <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                    Pratinjau Email Aktivasi (Auto-SMTP Test Mode)
                  </p>
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 underline font-mono text-[11px] break-all"
                  >
                    <span>Buka Email Aktivasi di Ethereal Preview</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                </div>
              )}

              {resendMessage && (
                <div
                  className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                    resendMessage.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                      : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                  }`}
                >
                  {resendMessage.ok && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
                  <span>{resendMessage.text}</span>
                </div>
              )}

              <div className="space-y-2.5">
                {onRetryCheck && (
                  <button
                    type="button"
                    disabled={retryBusy}
                    onClick={async () => {
                      setRetryBusy(true);
                      setResendMessage(null);
                      try {
                        const result = await onRetryCheck();
                        if (
                          result &&
                          ((!result.smtpEmailVerified && !result.emailVerified) ||
                            result.restrictedStatus === 'pending_email_verification')
                        ) {
                          setResendMessage({
                            ok: false,
                            text:
                              result.syncError ||
                              `Status verifikasi untuk ${restriction.email} belum terdeteksi. Buka kotak masuk atau folder spam Anda lalu klik tautan aktivasi, atau tekan "Kirim Ulang Email Aktivasi".`,
                          });
                        }
                      } catch (err: any) {
                        setResendMessage({
                          ok: false,
                          text: err?.message || 'Gagal memeriksa status verifikasi akun.',
                        });
                      } finally {
                        setRetryBusy(false);
                      }
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{retryBusy ? 'Memeriksa Status Aktivasi...' : 'Saya Sudah Aktivasi — Masuk Sekarang'}</span>
                  </button>
                )}

                {onResendActivation && (
                  <button
                    type="button"
                    disabled={resendBusy}
                    onClick={async () => {
                      setResendBusy(true);
                      setResendMessage(null);
                      try {
                        const result = await onResendActivation();
                        if (result && typeof result === 'object' && result.previewUrl) {
                          setPreviewUrl(result.previewUrl);
                        }
                        setResendMessage({
                          ok: true,
                          text:
                            (result && typeof result === 'object' && result.detail) ||
                            `Email aktivasi baru telah dikirim ke ${restriction.email}.`,
                        });
                      } catch (err: any) {
                        setResendMessage({
                          ok: false,
                          text: err?.message || 'Gagal mengirim ulang email aktivasi SMTP.',
                        });
                      } finally {
                        setResendBusy(false);
                      }
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 border border-blue-300 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/30 hover:bg-blue-100/70 dark:hover:bg-blue-950/60 disabled:opacity-60 text-blue-800 dark:text-blue-200 text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{resendBusy ? 'Mengirim Email Aktivasi...' : 'Kirim Ulang Email Aktivasi'}</span>
                  </button>
                )}
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-between gap-2 text-xs">
                <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate">
                  UID: {restriction.uid} · @{restriction.username}
                </span>
                <button
                  type="button"
                  onClick={handleCopyUid}
                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 rounded text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                >
                  {copiedUid ? <Check className="w-3 h-3 text-emerald-700 dark:text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedUid ? 'Tersalin' : 'Salin UID'}</span>
                </button>
              </div>
            </>
          ) : isPendingApproval ? (
            <>
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center shrink-0">
                  <Clock className="w-6 h-6 text-blue-700 dark:text-blue-400" />
                </div>
                <div>
                  <span className="text-[11px] font-bold uppercase text-blue-700 dark:text-blue-300">
                    Menunggu Persetujuan Admin
                  </span>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                    Pendaftaran Akun Sedang Ditinjau
                  </h1>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-950 dark:text-blue-200 space-y-2 leading-relaxed">
                <p>
                  Akun Anda (<strong>@{restriction.username}</strong>) telah berhasil didaftarkan dan saat ini menunggu persetujuan dari Admin Shortlinku.
                </p>
                <p>
                  {restriction.reason ||
                    'Setelah Admin menyetujui pendaftaran Anda, pemberitahuan otomatis akan dikirimkan melalui email SMTP dan Anda dapat langsung masuk ke dashboard.'}
                </p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Kontak Admin Persetujuan</p>
                    <p className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">{contactEmail}</p>
                  </div>
                  <a
                    href={`mailto:${contactEmail}?subject=${encodeURIComponent(
                      `Persetujuan Pendaftaran Akun (${restriction.username || restriction.uid})`
                    )}`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 dark:bg-blue-600 text-white rounded-lg font-semibold hover:bg-slate-800 dark:hover:bg-blue-500 shrink-0"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Hubungi Admin</span>
                  </a>
                </div>
                <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate">
                    UID: {restriction.uid} {restriction.email ? `· ${restriction.email}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyUid}
                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 rounded text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                  >
                    {copiedUid ? <Check className="w-3 h-3 text-emerald-700 dark:text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedUid ? 'Tersalin' : 'Salin UID'}</span>
                  </button>
                </div>
              </div>
            </>
          ) : isDeactivated ? (
            <>
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                  <PauseCircle className="w-6 h-6 text-slate-700 dark:text-slate-300" />
                </div>
                <div>
                  <span className="text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                    Akun Dinonaktifkan Sementara
                  </span>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                    Akun Anda Sedang Nonaktif Sementara
                  </h1>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 space-y-2 leading-relaxed">
                <p>
                  Anda sebelumnya menonaktifkan akun ini sementara waktu
                  {restriction.deactivatedAt
                    ? ` pada ${formatDateTimeId(restriction.deactivatedAt)}`
                    : ''}
                  .
                </p>
                <p>
                  Seluruh saldo Publisher maupun Advertiser, tautan Short Link &amp; Direct Link, website, dan data profil Anda{' '}
                  <strong>tetap tersimpan aman 100%</strong>. Aktifkan kembali kapan saja untuk langsung menggunakan akun.
                </p>
              </div>

              {reactivateError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
                  {reactivateError}
                </div>
              )}

              {onReactivateAccount && (
                <button
                  type="button"
                  disabled={reactivateBusy}
                  onClick={handleReactivateAccount}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{reactivateBusy ? 'Mengaktifkan Kembali...' : 'Aktifkan Kembali Akun'}</span>
                </button>
              )}
            </>
          ) : isPermanentlyDeleted ? (
            <>
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 flex items-center justify-center shrink-0">
                  <Trash2 className="w-6 h-6 text-red-700 dark:text-red-400" />
                </div>
                <div>
                  <span className="text-[11px] font-bold uppercase text-red-700 dark:text-red-300">
                    Akun Dihapus Permanen
                  </span>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                    Akun Ini Telah Dihapus Permanen
                  </h1>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-950 dark:text-red-200 space-y-2 leading-relaxed">
                <p>
                  Masa proses penghapusan selama <strong>30 hari</strong> telah selesai. Seluruh penghasilan, saldo,
                  tautan, website, dan data akun Anda telah <strong>dihapus secara permanen</strong>.
                </p>
                <p>
                  Akun yang sudah dihapus permanen <strong>tidak dapat kembali aktif maupun digunakan lagi</strong>.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <p className="text-slate-500 dark:text-slate-400">Status Penghapusan</p>
                  <p className="font-mono font-bold text-red-700 dark:text-red-400 mt-1">DIHAPUS PERMANEN</p>
                </div>
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <p className="text-slate-500 dark:text-slate-400">Tanggal Penghapusan</p>
                  <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-1">
                    {restriction.deletedAt ? formatDateTimeId(restriction.deletedAt) : 'Permanen'}
                  </p>
                </div>
              </div>

              {restriction.reason && (
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-xs space-y-1">
                  <p className="font-semibold text-slate-700 dark:text-slate-200">Keterangan:</p>
                  <p className="text-slate-600 dark:text-slate-300">{restriction.reason}</p>
                </div>
              )}
            </>
          ) : isPendingDeletion ? (
            <>
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 flex items-center justify-center shrink-0">
                  <Clock className="w-6 h-6 text-amber-700 dark:text-amber-400" />
                </div>
                <div>
                  <span className="text-[11px] font-bold uppercase text-amber-700 dark:text-amber-300">
                    Proses Penghapusan 30 Hari
                  </span>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                    Akun Dijadwalkan Untuk Dihapus Permanen
                  </h1>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-200 space-y-2 leading-relaxed">
                <p>
                  Akun Anda sedang dalam masa proses penghapusan <strong>30 hari</strong>. Jika tidak dibatalkan, seluruh
                  penghasilan, saldo, tautan, website, dan data akun akan <strong>dihapus permanen</strong> pada{' '}
                  <strong>
                    {targetUntilMs > 0
                      ? new Date(targetUntilMs).toLocaleString('id-ID', {
                          dateStyle: 'full',
                          timeStyle: 'short',
                        })
                      : 'akhir masa tenggang 30 hari'}
                  </strong>
                  .
                </p>
                <p>
                  Setelah dihapus permanen, akun <strong>tidak dapat kembali aktif maupun digunakan lagi</strong>. Jika
                  Anda tidak ingin menghapus akun, batalkan sekarang agar akun langsung dapat diakses kembali.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <p className="text-slate-500 dark:text-slate-400">Sisa Waktu Sebelum Permanen</p>
                  <p className="font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-1">
                    {hasExpired ? 'Batas waktu tercapai' : formatRemainingTime(msRemaining)}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <p className="text-slate-500 dark:text-slate-400">Diajukan Pada</p>
                  <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-1">
                    {restriction.deletionRequestedAt
                      ? new Date(restriction.deletionRequestedAt).toLocaleDateString('id-ID')
                      : '-'}
                  </p>
                </div>
              </div>

              {cancelError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
                  {cancelError}
                </div>
              )}

              {!hasExpired && onCancelDeletion ? (
                <button
                  type="button"
                  disabled={cancelBusy}
                  onClick={handleCancelDeletion}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>
                    {cancelBusy
                      ? 'Membatalkan Penghapusan...'
                      : 'Batalkan Penghapusan Akun & Akses Akun Kembali'}
                  </span>
                </button>
              ) : (
                hasExpired &&
                onRetryCheck && (
                  <button
                    type="button"
                    onClick={() => void onRetryCheck()}
                    className="w-full py-2.5 px-4 bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    Periksa Status Penghapusan Terbaru
                  </button>
                )
              )}
            </>
          ) : (
            <>
              {/* Unified Sanction Screen: Suspend Sementara, Banned Sementara, Banned Permanen */}
              <div className="flex items-start gap-3">
                <div
                  className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${
                    isSuspended
                      ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800'
                      : 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800'
                  }`}
                >
                  {isSuspended ? (
                    <Clock className="w-6 h-6 text-amber-700 dark:text-amber-400" />
                  ) : isPermanentBan ? (
                    <Ban className="w-6 h-6 text-red-700 dark:text-red-400" />
                  ) : (
                    <ShieldAlert className="w-6 h-6 text-red-700 dark:text-red-400" />
                  )}
                </div>
                <div>
                  <p
                    className={`text-[11px] font-bold uppercase ${
                      isSuspended ? 'text-amber-700 dark:text-amber-300' : 'text-red-700 dark:text-red-300'
                    }`}
                  >
                    {sanctionStatusLabel}
                  </p>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                    {isSuspended
                      ? 'Akses Akun Ditangguhkan Sementara'
                      : isPermanentBan
                      ? 'Akun Anda Dibanned Secara Permanen'
                      : 'Akun Anda Dibanned Sementara'}
                  </h1>
                </div>
              </div>

              <div
                className={`p-4 rounded-xl border text-xs space-y-2 leading-relaxed ${
                  isSuspended
                    ? 'bg-amber-50/70 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200'
                    : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-950 dark:text-red-200'
                }`}
              >
                <p>
                  {isSuspended
                    ? `Akun Anda sedang menjalani sanksi Suspend Sementara${
                        restriction.suspendDays ? ` selama ${restriction.suspendDays} hari` : ''
                      }. Akses dashboard dinonaktifkan hingga masa sanksi berakhir atau banding diterima oleh Admin.`
                    : isPermanentBan
                    ? 'Akun Anda berstatus Banned Permanen sehingga akses ke platform dinonaktifkan. Anda tetap berhak mengajukan klarifikasi melalui Portal Banding Akun resmi.'
                    : 'Akun Anda berstatus Banned Sementara dan tidak dapat digunakan untuk mengakses dashboard hingga masa sanksi selesai atau banding diterima oleh Admin.'}
                </p>
              </div>

              {/* Sanction Metadata Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <p className="text-slate-500 dark:text-slate-400">Mulai Diberlakukan</p>
                  <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-1">
                    {sanctionStartAt ? formatDateTimeId(sanctionStartAt) : '-'}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <p className="text-slate-500 dark:text-slate-400">Tanggal Berakhir</p>
                  <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-1">
                    {isPermanentBan ? 'Permanen' : targetUntilMs > 0 ? formatDateTimeId(targetUntilMs) : '-'}
                  </p>
                </div>
                {!isPermanentBan && (
                  <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                    <p className="text-slate-500 dark:text-slate-400">
                      {isSuspended ? 'Sisa Masa Suspend' : 'Sisa Masa Banned'}
                    </p>
                    <p className="font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-1">
                      {targetUntilMs > 0
                        ? hasExpired
                          ? 'Masa sanksi telah selesai'
                          : formatRemainingTime(msRemaining)
                        : '-'}
                    </p>
                  </div>
                )}
                <div
                  className={`p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 ${
                    isPermanentBan ? 'sm:col-span-2' : ''
                  }`}
                >
                  <p className="text-slate-500 dark:text-slate-400">Sumber Tindakan</p>
                  <p className="font-semibold text-slate-900 dark:text-white mt-1">
                    {restriction.moderationSource === 'auto_system'
                      ? 'Sistem Keamanan Otomatis'
                      : 'Keputusan Admin'}
                  </p>
                </div>
              </div>

              {/* Violation Reason */}
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-xs space-y-1">
                <p className="font-semibold text-slate-700 dark:text-slate-200">Alasan Pelanggaran:</p>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  {restriction.reason ||
                    restriction.activeSanction?.reason ||
                    'Terdeteksi aktivitas yang tidak sesuai dengan ketentuan layanan Shortlinku.'}
                </p>
              </div>

              {hasExpired && onRetryCheck && (
                <button
                  type="button"
                  onClick={() => void onRetryCheck()}
                  className="w-full py-2.5 px-4 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Masa Sanksi Selesai — Periksa Status &amp; Aktifkan Kembali
                </button>
              )}

              {/* Primary CTA below violation reason and BEFORE Logout */}
              <div className="space-y-3 pt-1">
                {allowAppeals || appeals.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setAppealSectionOpen((v) => !v)}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <Scale className="w-4 h-4" />
                    <span>
                      {appealSectionOpen
                        ? 'Tutup Form Pengajuan Banding Akun'
                        : appeals.length > 0
                        ? `Pantau / Kelola Banding Akun (${appeals.length})`
                        : 'Ajukan Banding Akun'}
                    </span>
                  </button>
                ) : (
                  <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-600 dark:text-slate-300">
                    Pengajuan banding akun mandiri saat ini dinonaktifkan oleh Administrator. Silakan hubungi tim dukungan resmi melalui <span className="font-mono font-semibold">{contactEmail}</span>.
                  </div>
                )}

                {appealSectionOpen && (allowAppeals || appeals.length > 0) && (
                  <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-4 sm:p-5 bg-slate-50/70 dark:bg-slate-800/40 space-y-5">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-700">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                          Portal Pengajuan Banding Akun
                        </h2>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Sampaikan klarifikasi beserta bukti pendukung resmi kepada tim moderasi Admin.
                        </p>
                      </div>
                      {appealLoading && (
                        <span className="text-[11px] text-slate-500">Memuat data...</span>
                      )}
                    </div>

                    {appealError && (
                      <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
                        {appealError}
                      </div>
                    )}

                    {appealSuccess && (
                      <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
                        {appealSuccess}
                      </div>
                    )}

                    {/* Missing token recovery notice */}
                    {!restriction.appealAccessToken && !auth.currentUser && (
                      <div className="p-3.5 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs space-y-2">
                        <p className="font-semibold text-amber-950 dark:text-amber-100">
                          Token sesi portal banding belum aktif di browser ini.
                        </p>
                        <p className="text-amber-900 dark:text-amber-200">
                          Kirim tautan portal banding aman ke email{' '}
                          <span className="font-mono font-semibold">{restriction.email}</span> untuk melanjutkan pengajuan atau memantau status tiket.
                        </p>
                        {emailLinkStatus && (
                          <p className="text-blue-700 dark:text-blue-300 font-medium">{emailLinkStatus}</p>
                        )}
                        <button
                          type="button"
                          disabled={emailLinkBusy}
                          onClick={() => void handleRequestEmailLink()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 dark:bg-blue-600 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>{emailLinkBusy ? 'Mengirim Tautan...' : 'Kirim Tautan Banding ke Email'}</span>
                        </button>
                      </div>
                    )}

                    {/* Active or Recent Appeals Status Tracker */}
                    {appeals.length > 0 && (
                      <div className="space-y-3">
                        <h3 className="text-xs font-bold uppercase text-slate-600 dark:text-slate-300">
                          Status Pengajuan Banding Anda ({appeals.length})
                        </h3>
                        {appeals.map((apl) => (
                          <div
                            key={apl.id}
                            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                              <div>
                                <p className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                                  {apl.ticketNumber}
                                </p>
                                <p className="text-[11px] font-mono tabular-nums text-slate-500">
                                  Dikirim: {formatDateTimeId(apl.submittedAt)}
                                </p>
                              </div>
                              <span className={`font-bold uppercase ${APPEAL_STATUS_COLORS[apl.appealStatus]}`}>
                                {APPEAL_STATUS_LABELS[apl.appealStatus]}
                              </span>
                            </div>

                            <div>
                              <p className="font-semibold text-slate-900 dark:text-white">{apl.subject}</p>
                              <p className="text-slate-600 dark:text-slate-300 mt-1 whitespace-pre-wrap leading-relaxed">
                                {apl.appealReason}
                              </p>
                            </div>

                            {apl.evidenceUrls && apl.evidenceUrls.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {apl.evidenceUrls.map((ev, i) => (
                                  <button
                                    key={`${ev.url}-${i}`}
                                    type="button"
                                    onClick={() => void handleOpenEvidence(ev)}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-blue-500 text-[11px] text-slate-700 dark:text-slate-200 cursor-pointer"
                                  >
                                    <FileText className="w-3 h-3 text-blue-600" />
                                    <span className="truncate max-w-[160px]">{ev.name}</span>
                                    <Eye className="w-3 h-3 text-slate-400" />
                                  </button>
                                ))}
                              </div>
                            )}

                            {apl.adminNotes && (
                              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-1">
                                <p className="font-semibold text-slate-800 dark:text-slate-200">
                                  Catatan / Keputusan Admin:
                                </p>
                                <p className="text-slate-700 dark:text-slate-300">{apl.adminNotes}</p>
                              </div>
                            )}

                            {apl.needsMoreInfo && (
                              <div className="p-3.5 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 space-y-2.5">
                                <p className="font-bold text-blue-900 dark:text-blue-200">
                                  Admin Meminta Informasi Tambahan:
                                </p>
                                <p className="text-blue-900 dark:text-blue-100">{apl.infoRequestMessage}</p>
                                <textarea
                                  rows={2}
                                  value={replyText}
                                  onChange={(e) => setReplyText(e.target.value)}
                                  placeholder="Tulis jawaban atau klarifikasi tambahan Anda..."
                                  className="w-full px-3 py-2 border border-blue-200 dark:border-blue-800 rounded-lg text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                />
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                                    <Upload className="w-3.5 h-3.5" />
                                    <span>
                                      {uploadingEvidence ? 'Mengunggah...' : 'Lampirkan Bukti Tambahan'}
                                    </span>
                                    <input
                                      type="file"
                                      accept="image/png,image/jpeg,image/webp,application/pdf"
                                      disabled={uploadingEvidence}
                                      onChange={(e) => {
                                        const f = e.target.files?.[0];
                                        e.target.value = '';
                                        void handleEvidenceUpload(f, 'reply');
                                      }}
                                      className="hidden"
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    disabled={submittingReply}
                                    onClick={() => void handleSubmitReply(apl.id)}
                                    className="px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
                                  >
                                    {submittingReply ? 'Mengirim...' : 'Kirim Informasi Tambahan'}
                                  </button>
                                </div>
                                {replyFiles.length > 0 && (
                                  <div className="flex flex-wrap gap-1.5">
                                    {replyFiles.map((rf, ri) => (
                                      <span
                                        key={`${rf.url}-${ri}`}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
                                      >
                                        {rf.name}
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setReplyFiles((prev) => prev.filter((_, idx) => idx !== ri))
                                          }
                                          className="text-slate-400 hover:text-red-600 cursor-pointer"
                                        >
                                          <X className="w-3 h-3" />
                                        </button>
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}

                            {apl.history && apl.history.length > 0 && (
                              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                                <p className="text-[11px] font-semibold text-slate-500">Riwayat Tiket:</p>
                                {apl.history.map((h) => (
                                  <p key={h.id} className="text-[11px] text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                                    {formatDateTimeId(h.createdAt)} · {h.action}
                                    {h.note ? ` — ${h.note}` : ''}
                                  </p>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Submit New Appeal Form when no open appeal exists */}
                    {allowAppeals && !hasOpenAppeal && (restriction.appealAccessToken || auth.currentUser) && (
                      <form onSubmit={handleSubmitAppeal} className="space-y-4 text-xs">
                        {/* Read-only DB pre-filled context */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                          <div>
                            <p className="text-[11px] text-slate-500">Nama Akun</p>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {restriction.fullName || restriction.username}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">Email Terdaftar</p>
                            <p className="font-mono text-slate-900 dark:text-white truncate">
                              {restriction.email || '-'}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">UID Akun</p>
                            <p className="font-mono text-slate-700 dark:text-slate-300 truncate">
                              {restriction.uid}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">Jenis &amp; Tanggal Sanksi</p>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {sanctionStatusLabel} · {sanctionStartAt ? formatDateTimeId(sanctionStartAt) : '-'}
                            </p>
                          </div>
                        </div>

                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            Subjek Pengajuan Banding *
                          </label>
                          <input
                            type="text"
                            required
                            minLength={4}
                            maxLength={200}
                            value={subject}
                            onChange={(e) => setSubject(e.target.value)}
                            placeholder="Contoh: Klarifikasi sumber traffic website & permohonan peninjauan ulang"
                            className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            Penjelasan &amp; Klarifikasi Lengkap * (minimal 20 karakter)
                          </label>
                          <textarea
                            rows={4}
                            required
                            minLength={20}
                            maxLength={4000}
                            value={appealReason}
                            onChange={(e) => setAppealReason(e.target.value)}
                            placeholder="Jelaskan kronologi, sumber traffic resmi, serta langkah perbaikan yang telah Anda lakukan..."
                            className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div className="space-y-2">
                          <label className="block font-semibold text-slate-700 dark:text-slate-300">
                            Upload Dokumen / Screenshot Bukti Pendukung (PNG, JPG, WebP, PDF · Maks 5 MB/file)
                          </label>
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 hover:border-blue-500 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                              <Upload className="w-3.5 h-3.5" />
                              <span>{uploadingEvidence ? 'Mengunggah...' : 'Pilih File Bukti'}</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp,application/pdf"
                                disabled={uploadingEvidence || evidenceFiles.length >= 5}
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = '';
                                  void handleEvidenceUpload(f, 'initial');
                                }}
                                className="hidden"
                              />
                            </label>
                            <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                              {evidenceFiles.length}/5 file terlampir
                            </span>
                          </div>
                          {evidenceFiles.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {evidenceFiles.map((ef, idx) => (
                                <span
                                  key={`${ef.url}-${idx}`}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                                >
                                  <FileText className="w-3 h-3 text-blue-600" />
                                  <span className="truncate max-w-[180px]">{ef.name}</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEvidenceFiles((prev) => prev.filter((_, i) => i !== idx))
                                    }
                                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <label className="flex items-start gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={truthConfirmed}
                            onChange={(e) => setTruthConfirmed(e.target.checked)}
                            className="mt-0.5 rounded border-slate-300"
                          />
                          <span>
                            Saya menyatakan seluruh informasi dan bukti yang dilampirkan dalam pengajuan banding ini adalah benar dan dapat dipertanggungjawabkan.
                          </span>
                        </label>

                        <button
                          type="submit"
                          disabled={submittingAppeal || uploadingEvidence}
                          className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{submittingAppeal ? 'Mengirim Pengajuan...' : 'Kirim Pengajuan Banding'}</span>
                        </button>
                      </form>
                    )}

                    {hasOpenAppeal && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Anda sudah memiliki tiket banding aktif untuk sanksi ini. Pantau keputusan Admin pada kartu status di atas.
                      </p>
                    )}
                  </div>
                )}

                {activeOrLatestAppeal && !appealSectionOpen && (
                  <p className="text-[11px] text-center text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Tiket Banding Terakhir: {activeOrLatestAppeal.ticketNumber} ·{' '}
                    {APPEAL_STATUS_LABELS[activeOrLatestAppeal.appealStatus]}
                  </p>
                )}
              </div>

              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Kontak Resmi Admin</p>
                    <p className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">{contactEmail}</p>
                  </div>
                  <a
                    href={`mailto:${contactEmail}?subject=${encodeURIComponent(
                      `Banding Akun ${sanctionStatusLabel} (${restriction.username || restriction.uid})`
                    )}`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 dark:bg-blue-600 text-white rounded-lg font-semibold hover:bg-slate-800 dark:hover:bg-blue-500 shrink-0"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Email Admin</span>
                  </a>
                </div>
                <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate">
                    UID: {restriction.uid} {restriction.email ? `· ${restriction.email}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyUid}
                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 rounded text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                  >
                    {copiedUid ? <Check className="w-3 h-3 text-emerald-700 dark:text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedUid ? 'Tersalin' : 'Salin UID'}</span>
                  </button>
                </div>
              </div>
            </>
          )}

          <button
            type="button"
            onClick={onExit}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold rounded-lg cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>{isPermanentlyDeleted ? 'Kembali ke Halaman Login' : 'Keluar & Kembali ke Halaman Login'}</span>
          </button>
        </div>
      </main>

      {/* Authenticated Evidence Viewer Modal */}
      {evidencePreview && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-4"
          onClick={() => {
            URL.revokeObjectURL(evidencePreview.objectUrl);
            setEvidencePreview(null);
          }}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{evidencePreview.name}</p>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(evidencePreview.objectUrl);
                  setEvidencePreview(null);
                }}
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
                  className="w-full h-[65vh] rounded border border-slate-200 dark:border-slate-800 bg-white"
                />
              ) : (
                <img
                  src={evidencePreview.objectUrl}
                  alt={evidencePreview.name}
                  className="max-w-full max-h-[65vh] object-contain rounded"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
