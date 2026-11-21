import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ExternalLink,
  Eye,
  History,
  Mail,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { formatUsdClean } from '../../lib/defaults';
import {
  AdvertiserLowBalanceAlertConfig,
  LowBalanceEmailLog,
  SmtpStatusSummary,
} from '../../types';

const THRESHOLD_PRESETS_USD = [5, 10, 25, 50, 100];

const COOLDOWN_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: 'Sekali per penurunan (reset otomatis setelah top-up)' },
  { value: 24, label: 'Maksimal 1 email per 24 jam' },
  { value: 72, label: 'Maksimal 1 email per 72 jam' },
];

interface LowBalanceAlertCardProps {
  userUid?: string;
  currentBalanceUsd: number;
  defaultEmail: string;
  profileThreshold?: number;
  profileAlertEnabled?: boolean;
  alertConfig: AdvertiserLowBalanceAlertConfig | null;
  smtpConfigured: boolean;
  smtpStatus?: SmtpStatusSummary | null;
  loadingConfig: boolean;
  onConfigUpdated: (
    config: AdvertiserLowBalanceAlertConfig,
    smtpConfigured: boolean,
    smtpStatus?: SmtpStatusSummary | null
  ) => void;
  onProfileSaved?: () => Promise<void> | void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function LowBalanceAlertCard({
  userUid,
  currentBalanceUsd,
  defaultEmail,
  profileThreshold,
  profileAlertEnabled,
  alertConfig,
  smtpConfigured,
  smtpStatus,
  loadingConfig,
  onConfigUpdated,
  onProfileSaved,
  onNotify,
}: LowBalanceAlertCardProps) {
  const [enabled, setEnabled] = useState<boolean>(
    alertConfig?.enabled ?? profileAlertEnabled ?? false
  );
  const [thresholdInput, setThresholdInput] = useState<string>(
    String(alertConfig?.thresholdUsd ?? profileThreshold ?? 10)
  );
  const [recipientEmail, setRecipientEmail] = useState<string>(
    alertConfig?.recipientEmail || defaultEmail || ''
  );
  const [cooldownHours, setCooldownHours] = useState<number>(
    alertConfig?.cooldownHours ?? 24
  );
  const [saving, setSaving] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [previewLog, setPreviewLog] = useState<LowBalanceEmailLog | null>(null);

  useEffect(() => {
    if (!alertConfig) return;
    setEnabled(
      typeof profileAlertEnabled === 'boolean' && !alertConfig.lastAlertSentAt && !alertConfig.history?.length
        ? profileAlertEnabled
        : Boolean(alertConfig.enabled)
    );
    setThresholdInput(
      String(
        alertConfig.thresholdUsd ??
          (typeof profileThreshold === 'number' && profileThreshold > 0 ? profileThreshold : 10)
      )
    );
    setRecipientEmail(alertConfig.recipientEmail || defaultEmail || '');
    setCooldownHours(
      typeof alertConfig.cooldownHours === 'number' ? alertConfig.cooldownHours : 24
    );
  }, [alertConfig, defaultEmail, profileThreshold, profileAlertEnabled]);

  const numericThreshold = Math.max(0, Number(thresholdInput) || 0);
  const isBelowThreshold = numericThreshold > 0 && currentBalanceUsd < numericThreshold;
  const historyList = Array.isArray(alertConfig?.history) ? alertConfig.history : [];
  const isSmtpReady = Boolean(smtpStatus?.configured ?? smtpConfigured);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(numericThreshold) || numericThreshold < 1 || numericThreshold > 100000) {
      onNotify('error', 'Ambang batas saldo harus antara $1.00 hingga $100,000.00 USD.');
      return;
    }
    const cleanEmail = recipientEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      onNotify('error', 'Masukkan alamat email penerima notifikasi yang valid.');
      return;
    }

    setSaving(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        onNotify('error', 'Sesi login tidak ditemukan. Silakan muat ulang halaman.');
        return;
      }

      const resp = await fetch('/api/advertiser/low-balance-alert', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          enabled,
          thresholdUsd: numericThreshold,
          recipientEmail: cleanEmail,
          cooldownHours,
          currentBalanceUsd,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || 'Gagal menyimpan pengaturan notifikasi saldo rendah.');
      }

      const targetUid = userUid || auth.currentUser?.uid;
      if (targetUid) {
        await updateDoc(doc(db, 'users', targetUid), {
          lowBalanceThreshold: Number(numericThreshold.toFixed(2)),
          lowBalanceAlertEnabled: Boolean(enabled),
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
        await onProfileSaved?.();
      }

      onConfigUpdated(data.config, Boolean(data.smtpConfigured), data.smtpStatus || null);

      if (data.triggered && data.log) {
        setShowHistory(true);
        if (data.log.status === 'sent') {
          onNotify(
            'info',
            `Pengaturan disimpan & email peringatan saldo rendah telah dikirim ke ${cleanEmail}.`
          );
        } else {
          onNotify(
            'success',
            `Pengaturan alert disimpan. Saldo saat ini di bawah batas (${formatUsdClean(numericThreshold)}) dan event tercatat di riwayat.`
          );
        }
      } else {
        onNotify(
          'success',
          enabled
            ? `Notifikasi email otomatis diaktifkan untuk batas saldo < ${formatUsdClean(numericThreshold)}.`
            : 'Notifikasi email saldo rendah dinonaktifkan.'
        );
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan pengaturan notifikasi.');
    } finally {
      setSaving(false);
    }
  };

  const handleSendTest = async () => {
    const cleanEmail = recipientEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      onNotify('error', 'Masukkan alamat email penerima yang valid terlebih dahulu.');
      return;
    }

    setSendingTest(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        onNotify('error', 'Sesi login tidak ditemukan.');
        return;
      }

      const resp = await fetch('/api/advertiser/low-balance-alert/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          recipientEmail: cleanEmail,
          thresholdUsd: numericThreshold >= 1 ? numericThreshold : 10,
          currentBalanceUsd,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || 'Gagal mengirim email uji coba.');
      }

      onConfigUpdated(data.config, Boolean(data.smtpConfigured), data.smtpStatus || null);
      setShowHistory(true);

      if (data.delivery?.status === 'sent') {
        onNotify(
          'success',
          `Email uji coba berhasil dikirim via SMTP ke ${cleanEmail}. Klik "Lihat Email" atau "Buka Inbox" pada riwayat di bawah.`
        );
      } else if (data.delivery?.status === 'smtp_not_configured') {
        onNotify(
          'info',
          'Event uji coba tercatat di riwayat. Gunakan "Lihat Email" untuk meninjau pratinjau pesan.'
        );
      } else {
        onNotify(
          'error',
          `Pengiriman gagal: ${data.delivery?.detail || 'Periksa koneksi SMTP server.'}`
        );
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menjalankan uji coba pengiriman email.');
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <>
      <section
        aria-labelledby="low-balance-alert-heading"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="low-balance-alert-heading"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                Notifikasi Email Saldo Rendah Otomatis
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Kirim peringatan email otomatis saat Advertising Balance turun di bawah ambang batas yang Anda tentukan.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2.5 cursor-pointer select-none shrink-0">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="sr-only peer"
            />
            <span className="relative w-10 h-5 bg-slate-200 dark:bg-slate-700 rounded-full peer peer-checked:bg-blue-700 transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:bg-white after:rounded-full after:transition-transform peer-checked:after:translate-x-5" />
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
              {enabled ? 'Alert Aktif' : 'Nonaktif'}
            </span>
          </label>
        </div>

        {/* Live Threshold Evaluation Summary */}
        {loadingConfig ? (
          <div className="h-14 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
        ) : (
          <div
            className={`rounded-lg border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
              isBelowThreshold
                ? 'border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {isBelowThreshold ? (
                <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              )}
              <div>
                <p className="font-semibold">
                  {isBelowThreshold
                    ? 'Saldo di Bawah Ambang Batas'
                    : 'Saldo Aman di Atas Ambang Batas'}
                </p>
                <p className="opacity-85 mt-0.5">
                  Saldo saat ini{' '}
                  <span className="font-mono font-bold tabular-nums">
                    {formatUsdClean(currentBalanceUsd)}
                  </span>{' '}
                  <span aria-hidden="true">·</span> Batas peringatan{' '}
                  <span className="font-mono font-bold tabular-nums">
                    {formatUsdClean(numericThreshold)}
                  </span>
                </p>
              </div>
            </div>

            <div className="text-[11px] font-medium opacity-90 shrink-0">
              {isSmtpReady
                ? smtpStatus?.mode === 'auto_ethereal'
                  ? `SMTP Otomatis Aktif (${smtpStatus.host || 'smtp.ethereal.email'})`
                  : `SMTP Server Aktif (${smtpStatus?.host || 'SMTP'})`
                : 'Mode Log Lokal'}
            </div>
          </div>
        )}

        {/* Configuration Form */}
        <form onSubmit={handleSave} className="space-y-5">
          {/* Preset Thresholds */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Pilih Cepat Ambang Batas Saldo (USD)
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {THRESHOLD_PRESETS_USD.map((preset) => {
                const isSelected = Number(thresholdInput) === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setThresholdInput(String(preset))}
                    className={`px-3 py-2 rounded-lg border text-xs font-mono font-semibold tabular-nums transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    ${preset.toFixed(2)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Threshold + Email + Cooldown */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="low-balance-threshold-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Ambang Batas Custom (USD)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-500 dark:text-slate-400">
                  $
                </span>
                <input
                  id="low-balance-threshold-input"
                  type="number"
                  min={1}
                  max={100000}
                  step="0.5"
                  required
                  value={thresholdInput}
                  onChange={(e) => setThresholdInput(e.target.value)}
                  className="w-full pl-7 pr-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="low-balance-email-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Email Penerima Peringatan
              </label>
              <div className="relative">
                <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="low-balance-email-input"
                  type="email"
                  required
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="billing@perusahaan.com"
                  className="w-full pl-8 pr-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="low-balance-cooldown-select"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Frekuensi Pengiriman
              </label>
              <select
                id="low-balance-cooldown-select"
                value={cooldownHours}
                onChange={(e) => setCooldownHours(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {COOLDOWN_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Auto-SMTP Info */}
          {isSmtpReady && smtpStatus?.mode === 'auto_ethereal' && (
            <div className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-3">
              <Mail className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
              <p>
                Kredensial SMTP otomatis aktif menggunakan relay{' '}
                <span className="font-mono text-slate-800 dark:text-slate-200">
                  {smtpStatus.host}:{smtpStatus.port}
                </span>
                . Email terkirim melalui protokol SMTP nyata dan dapat langsung dibuka lewat tombol{' '}
                <span className="font-semibold text-slate-800 dark:text-slate-200">Lihat Email</span>{' '}
                atau{' '}
                <span className="font-semibold text-slate-800 dark:text-slate-200">Buka Inbox</span>{' '}
                pada riwayat notifikasi (mode sandbox SMTP tidak meneruskan pesan keluar ke inbox Gmail pribadi).
              </p>
            </div>
          )}

          {!isSmtpReady && (
            <div className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-3">
              <ShieldAlert className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
              <p>
                Server email sedang menyiapkan koneksi SMTP otomatis. Notifikasi tetap dicatat di riwayat dan notifikasi akun.
              </p>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer whitespace-nowrap shrink-0"
            >
              <History className="w-3.5 h-3.5" />
              <span>
                {showHistory
                  ? 'Sembunyikan Riwayat'
                  : `Riwayat Notifikasi (${historyList.length})`}
              </span>
            </button>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleSendTest}
                disabled={sendingTest || saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-lg cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sendingTest ? 'Mengirim Uji Coba...' : 'Kirim Email Uji Coba'}</span>
              </button>

              <button
                type="submit"
                disabled={saving || sendingTest}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan Alert'}</span>
              </button>
            </div>
          </div>
        </form>

        {/* Dispatch History */}
        {showHistory && (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                Riwayat Pengiriman Notifikasi Email
              </h3>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {historyList.length} catatan terbaru
              </span>
            </div>

            {historyList.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                Belum ada notifikasi email yang dikirim. Aktifkan alert di atas atau klik Kirim Email Uji Coba.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-3 font-medium">Waktu</th>
                      <th className="py-2 pr-3 font-medium">Penerima</th>
                      <th className="py-2 pr-3 font-medium text-right">Saldo / Batas</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 text-right font-medium">Pratinjau</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {historyList.map((entry) => (
                      <tr key={entry.id}>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {new Date(entry.triggeredAt).toLocaleString('id-ID')}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-800 dark:text-slate-200">
                          <span>{entry.recipientEmail}</span>
                          {entry.isTest && (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              {' '}
                              · Uji Coba
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {formatUsdClean(entry.balanceUsd)} / {formatUsdClean(entry.thresholdUsd)}
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          <span
                            title={entry.detail}
                            className={`font-semibold ${
                              entry.status === 'sent'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : entry.status === 'smtp_not_configured'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-red-700 dark:text-red-400'
                            }`}
                          >
                            {entry.status === 'sent'
                              ? 'Terkirim via SMTP'
                              : entry.status === 'smtp_not_configured'
                              ? 'Tercatat Lokal'
                              : 'Gagal Kirim'}
                          </span>
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-2">
                            {entry.htmlBody && (
                              <button
                                type="button"
                                onClick={() => setPreviewLog(entry)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <Eye className="w-3 h-3" />
                                <span>Lihat Email</span>
                              </button>
                            )}
                            {entry.previewUrl && (
                              <a
                                href={entry.previewUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:underline whitespace-nowrap shrink-0"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>Buka Inbox</span>
                              </a>
                            )}
                            {!entry.htmlBody && !entry.previewUrl && (
                              <span className="text-[11px] text-slate-400 dark:text-slate-500">—</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Rendered Email Preview Modal */}
      {previewLog && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-xl w-full overflow-hidden my-auto">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {previewLog.subject || 'Notifikasi Saldo Rendah Advertiser'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  Kepada: {previewLog.recipientEmail} ·{' '}
                  {new Date(previewLog.triggeredAt).toLocaleString('id-ID')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewLog(null)}
                aria-label="Tutup pratinjau email"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-100 dark:bg-slate-950 p-4">
              {previewLog.htmlBody ? (
                <iframe
                  title="Pratinjau Email Saldo Rendah"
                  sandbox=""
                  srcDoc={previewLog.htmlBody}
                  className="w-full h-[380px] bg-white rounded-lg border border-slate-200 dark:border-slate-800"
                />
              ) : (
                <p className="text-xs text-slate-600 dark:text-slate-300">{previewLog.detail}</p>
              )}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-xs">
                {previewLog.messageId || previewLog.detail}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {previewLog.previewUrl && (
                  <a
                    href={previewLog.previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Buka Inbox Ethereal</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewLog(null)}
                  className="px-4 py-1.5 bg-slate-900 dark:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
