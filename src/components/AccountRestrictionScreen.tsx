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
} from 'lucide-react';
import { AccountRestrictionInfo, RefreshAccountResult } from '../context/AuthContext';
import { BrandMark } from './BrandMark';

interface AccountRestrictionScreenProps {
  restriction: AccountRestrictionInfo;
  contactEmail: string;
  onExit: () => void;
  onRetryCheck?: () => Promise<RefreshAccountResult | void>;
  onCancelDeletion?: () => Promise<void>;
  onResendActivation?: () => Promise<{ previewUrl?: string; detail?: string } | void>;
}

function formatRemainingTime(msLeft: number): string {
  if (msLeft <= 0) return '0 hari 0 jam 0 menit';
  const totalSeconds = Math.floor(msLeft / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  return `${days} hari ${hours} jam ${minutes} menit`;
}

export function AccountRestrictionScreen({
  restriction,
  contactEmail,
  onExit,
  onRetryCheck,
  onCancelDeletion,
  onResendActivation,
}: AccountRestrictionScreenProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copiedUid, setCopiedUid] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [resendBusy, setResendBusy] = useState(false);
  const [retryBusy, setRetryBusy] = useState(false);
  const [resendMessage, setResendMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | undefined>(restriction.activationPreviewUrl);

  useEffect(() => {
    setPreviewUrl(restriction.activationPreviewUrl);
  }, [restriction.activationPreviewUrl]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const isPendingEmailVerification = restriction.status === 'pending_email_verification';
  const isPendingApproval = restriction.status === 'pending';
  const isPendingDeletion = restriction.status === 'pending_deletion';
  const isPermanentlyDeleted = restriction.status === 'deleted';
  const isSuspended = restriction.status === 'suspended';
  const isPermanentBan = restriction.status === 'banned' && restriction.banType === 'permanent';

  const targetUntilMs = Number(
    isPendingDeletion ? restriction.scheduledDeletionMs || 0 : restriction.suspendedUntilMs || 0
  );
  const msRemaining = Math.max(0, targetUntilMs - nowMs);
  const hasExpired = (isSuspended || isPendingDeletion) && targetUntilMs > 0 && msRemaining <= 0;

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

      <main className="flex-1 flex items-center justify-center p-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 sm:p-8 space-y-6">
          {isPendingEmailVerification ? (
            <>
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center shrink-0">
                  <Mail className="w-6 h-6 text-blue-700 dark:text-blue-400" />
                </div>
                <div>
                  <span className="inline-block px-2 py-0.5 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800 rounded text-[11px] font-bold uppercase">
                    Aktivasi Email SMTP Diperlukan
                  </span>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white mt-1.5">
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
                  <span className="inline-block px-2 py-0.5 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800 rounded text-[11px] font-bold uppercase">
                    Menunggu Persetujuan Admin
                  </span>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white mt-1.5">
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
          ) : isPermanentlyDeleted ? (
            <>
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 flex items-center justify-center shrink-0">
                  <Trash2 className="w-6 h-6 text-red-700 dark:text-red-400" />
                </div>
                <div>
                  <span className="inline-block px-2 py-0.5 bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-800 rounded text-[11px] font-bold uppercase">
                    Akun Dihapus Permanen
                  </span>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white mt-1.5">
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
                  <p className="font-mono font-semibold text-slate-900 dark:text-white mt-1">
                    {restriction.deletedAt
                      ? new Date(restriction.deletedAt).toLocaleString('id-ID', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })
                      : 'Permanen'}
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
                  <span className="inline-block px-2 py-0.5 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded text-[11px] font-bold uppercase">
                    Proses Penghapusan 30 Hari
                  </span>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white mt-1.5">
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
                  <p className="font-mono font-bold text-slate-900 dark:text-white mt-1">
                    {hasExpired ? 'Batas waktu tercapai' : formatRemainingTime(msRemaining)}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <p className="text-slate-500 dark:text-slate-400">Diajukan Pada</p>
                  <p className="font-mono font-semibold text-slate-900 dark:text-white mt-1">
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
          ) : isSuspended ? (
            <>
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 flex items-center justify-center shrink-0">
                  <Clock className="w-6 h-6 text-amber-700 dark:text-amber-400" />
                </div>
                <div>
                  <span className="inline-block px-2 py-0.5 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded text-[11px] font-bold uppercase">
                    Akun Disuspend {restriction.suspendDays ? `(${restriction.suspendDays} Hari)` : '(7–30 Hari)'}
                  </span>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white mt-1.5">
                    Akses Akun Ditangguhkan Sementara
                  </h1>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-200 space-y-2 leading-relaxed">
                <p>
                  Akun Anda sedang dalam masa <strong>suspend ({restriction.suspendDays || 7} hari)</strong>. Selama masa suspend berlangsung, Anda{' '}
                  <strong>tidak dapat masuk ke dalam akun</strong> sebelum masa suspend berakhir.
                </p>
                <p>
                  Akun akan otomatis <strong>aktif kembali dan bisa login</strong> setelah masa suspend berakhir pada{' '}
                  <strong>
                    {targetUntilMs > 0
                      ? new Date(targetUntilMs).toLocaleString('id-ID', {
                          dateStyle: 'full',
                          timeStyle: 'short',
                        })
                      : 'batas waktu berakhir'}
                  </strong>
                  .
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <p className="text-slate-500 dark:text-slate-400">Sisa Masa Suspend</p>
                  <p className="font-mono font-bold text-slate-900 dark:text-white mt-1">
                    {hasExpired ? 'Masa suspend selesai!' : formatRemainingTime(msRemaining)}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <p className="text-slate-500 dark:text-slate-400">Sumber Tindakan</p>
                  <p className="font-semibold text-slate-900 dark:text-white mt-1">
                    {restriction.moderationSource === 'auto_system'
                      ? 'Sistem Otomatis Anti-Pelanggaran'
                      : 'Keputusan Admin'}
                  </p>
                </div>
              </div>

              {restriction.reason && (
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-xs space-y-1">
                  <p className="font-semibold text-slate-700 dark:text-slate-200">Alasan / Pelanggaran:</p>
                  <p className="text-slate-600 dark:text-slate-300">{restriction.reason}</p>
                </div>
              )}

              {hasExpired && onRetryCheck && (
                <button
                  type="button"
                  onClick={() => void onRetryCheck()}
                  className="w-full py-2.5 px-4 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Masa Suspend Selesai — Aktifkan Kembali &amp; Masuk
                </button>
              )}
            </>
          ) : (
            <>
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 flex items-center justify-center shrink-0">
                  {isPermanentBan ? (
                    <Ban className="w-6 h-6 text-red-700 dark:text-red-400" />
                  ) : (
                    <ShieldAlert className="w-6 h-6 text-red-700 dark:text-red-400" />
                  )}
                </div>
                <div>
                  <span className="inline-block px-2 py-0.5 bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-800 rounded text-[11px] font-bold uppercase">
                    {isPermanentBan ? 'Banned Permanen' : 'Banned Sementara'}
                  </span>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white mt-1.5">
                    {isPermanentBan
                      ? 'Akun Anda Dibanned Secara Permanen'
                      : 'Akun Anda Dibanned Sementara'}
                  </h1>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-950 dark:text-red-200 space-y-2 leading-relaxed">
                <p>
                  {isPermanentBan
                    ? 'Akun Anda berstatus BANNED PERMANEN dan tidak dapat digunakan untuk login ke dalam akun Shortlinku.'
                    : 'Akun Anda berstatus BANNED SEMENTARA dan tidak dapat digunakan untuk login ke dalam akun sebelum ditinjau kembali.'}
                </p>
                <p>
                  Untuk mengaktifkan kembali akun yang dibanned sementara maupun permanen, Anda{' '}
                  <strong>harus menghubungi Admin</strong> agar status akun dapat ditinjau dan diaktifkan kembali oleh Admin.
                </p>
              </div>

              {restriction.reason && (
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-xs space-y-1">
                  <p className="font-semibold text-slate-700 dark:text-slate-200">Alasan Pelanggaran:</p>
                  <p className="text-slate-600 dark:text-slate-300">{restriction.reason}</p>
                </div>
              )}

              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Kontak Resmi Admin Pengaktifan Akun</p>
                    <p className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">{contactEmail}</p>
                  </div>
                  <a
                    href={`mailto:${contactEmail}?subject=${encodeURIComponent(
                      `Pengaktifan Akun ${isPermanentBan ? 'Banned Permanen' : 'Banned Sementara'} (${restriction.username || restriction.uid})`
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
    </div>
  );
}
