import React from 'react';
import {
  ExternalLink,
  Eye,
  EyeOff,
  Mail,
  Save,
  Send,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { Cat03Props } from './settingsTypes';

interface Props extends Cat03Props {
  activeSubTab: string;
}

export function Cat03EmailSmtpSection({
  activeSubTab,
  formSettings,
  setFormSettings,
  persistSettings,
  getAdminAuthHeaders,
  onRefresh,
  onNotify,
  smtpConfig,
  setSmtpConfig,
  smtpStatus,
  setSmtpStatus,
  smtpHasSavedPass,
  setSmtpHasSavedPass,
  smtpTestEmail,
  setSmtpTestEmail,
  smtpTestResult,
  setSmtpTestResult,
  testingSmtp,
  setTestingSmtp,
  verifyingSmtp,
  setVerifyingSmtp,
  savingSmtpReg,
  setSavingSmtpReg,
  showSmtpPass,
  setShowSmtpPass,
  loadEmailLogs,
  renderEmailTemplatesSection,
  renderEmailLogsSection,
}: Props) {
  const handleSaveSmtpAndVerification = async () => {
    setSavingSmtpReg(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/integrations-config', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ smtp: smtpConfig }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        throw new Error(data?.error || 'Gagal menyimpan konfigurasi SMTP.');
      }
      if (data?.smtp) {
        const loadedSecurity =
          data.smtp.security || (data.smtp.secure || Number(data.smtp.port) === 465 ? 'ssl' : 'tls');
        setSmtpHasSavedPass(Boolean(data.smtp.hasSavedPass));
        setSmtpConfig({ ...data.smtp, pass: '', security: loadedSecurity });
      }
      if (data?.smtpStatus) setSmtpStatus(data.smtpStatus);
      const saved = await persistSettings(
        formSettings,
        'SMTP_AND_REGISTRATION_SETTINGS_UPDATED',
        `smtpMode=${smtpConfig.mode} ttl=${formSettings.emailVerificationTtlHours || 24}h`
      );
      if (saved) {
        await onRefresh();
        onNotify('success', 'Pengaturan SMTP & kebijakan verifikasi email berhasil disimpan.');
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan konfigurasi SMTP.');
    } finally {
      setSavingSmtpReg(false);
    }
  };

  if (activeSubTab === 'email_templates') {
    return <div className="space-y-5">{renderEmailTemplatesSection()}</div>;
  }

  if (activeSubTab === 'email_logs') {
    return <div className="space-y-5">{renderEmailLogsSection()}</div>;
  }

  if (activeSubTab === 'verification_policy') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Kebijakan Tautan Aktivasi Email &amp; Notifikasi Pendaftar
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Mengatur masa berlaku tautan aktivasi email SMTP, jeda kirim ulang, dan notifikasi status akun.
              </p>
            </div>
          </div>
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
              formSettings.requireEmailSmtpVerification
                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {formSettings.requireEmailSmtpVerification ? 'Verifikasi Wajib' : 'Opsional'}
          </span>
        </div>

        <div className="p-3.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/20 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-slate-900 dark:text-white">
              Wajibkan Aktivasi Email SMTP Setelah Registrasi
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Pendaftar Email &amp; Password harus mengklik tautan aktivasi di email sebelum dapat mengakses Dashboard.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(formSettings.requireEmailSmtpVerification)}
            onClick={() =>
              setFormSettings({
                ...formSettings,
                requireEmailSmtpVerification: !formSettings.requireEmailSmtpVerification,
              })
            }
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              formSettings.requireEmailSmtpVerification ? 'bg-blue-700' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                formSettings.requireEmailSmtpVerification ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Masa Berlaku Token Aktivasi (Jam)
            </label>
            <input
              type="number"
              min={1}
              max={168}
              value={formSettings.emailVerificationTtlHours ?? 24}
              onChange={(e) =>
                setFormSettings({ ...formSettings, emailVerificationTtlHours: Math.max(1, Number(e.target.value) || 24) })
              }
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Cooldown Kirim Ulang Email (Detik)
            </label>
            <input
              type="number"
              min={15}
              max={600}
              value={formSettings.emailResendCooldownSeconds ?? 60}
              onChange={(e) =>
                setFormSettings({ ...formSettings, emailResendCooldownSeconds: Math.max(15, Number(e.target.value) || 60) })
              }
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
        </div>

        <label className="flex items-start gap-2.5 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={formSettings.registrationSmtpNotifyEnabled !== false}
            onChange={(e) => setFormSettings({ ...formSettings, registrationSmtpNotifyEnabled: e.target.checked })}
          />
          <div>
            <p className="font-semibold">Kirim Notifikasi Email Otomatis (Daftar, Disetujui, &amp; Ditolak)</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Mengirim email ke Admin saat ada pendaftar baru dan ke pendaftar ketika akun disetujui/ditolak.
            </p>
          </div>
        </label>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={savingSmtpReg}
            onClick={handleSaveSmtpAndVerification}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingSmtpReg ? 'Menyimpan...' : 'Simpan Kebijakan Verifikasi Email'}</span>
          </button>
        </div>
      </div>
    );
  }

  // activeSubTab === 'smtp_server'
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Mail className="w-4.5 h-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">SMTP Server &amp; Provider Pengiriman Email</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Konfigurasikan Auto-SMTP Relay atau server SMTP hosting kustom (cPanel, Mailgun, SES, Resend, Gmail App Password).
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border shrink-0 ${
            smtpStatus?.mode === 'custom_hosting'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
              : 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
          }`}
        >
          <Server className="w-3.5 h-3.5" />
          <span>
            {smtpStatus?.mode === 'custom_hosting'
              ? `Custom SMTP (${smtpStatus.host}:${smtpStatus.port})`
              : smtpStatus?.configured
              ? `Auto-SMTP Aktif (${smtpStatus.host || 'Relay'})`
              : 'Auto-SMTP Relay Siap'}
          </span>
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setSmtpConfig((prev) => ({ ...prev, mode: 'auto' }))}
          className={`p-3.5 rounded-xl border text-left cursor-pointer ${
            smtpConfig.mode === 'auto'
              ? 'border-blue-700 bg-blue-50/70 dark:bg-blue-950/40 ring-1 ring-blue-700'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60'
          }`}
        >
          <p className="text-xs font-bold text-slate-900 dark:text-white">Auto-SMTP Relay (Bawaan)</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Cocok untuk pengujian langsung &amp; tautan preview Ethereal tanpa kredensial eksternal.
          </p>
        </button>
        <button
          type="button"
          onClick={() => setSmtpConfig((prev) => ({ ...prev, mode: 'custom' }))}
          className={`p-3.5 rounded-xl border text-left cursor-pointer ${
            smtpConfig.mode === 'custom'
              ? 'border-blue-700 bg-blue-50/70 dark:bg-blue-950/40 ring-1 ring-blue-700'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60'
          }`}
        >
          <p className="text-xs font-bold text-slate-900 dark:text-white">Custom Hosting SMTP (Production)</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Gunakan Host, Port, Enkripsi SSL/TLS, User &amp; Password SMTP domain resmi Anda.
          </p>
        </button>
      </div>

      {smtpConfig.mode === 'custom' && (
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/40 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">SMTP Host</label>
              <input
                type="text"
                value={smtpConfig.host}
                onChange={(e) => setSmtpConfig((p) => ({ ...p, host: e.target.value }))}
                placeholder="mail.domainanda.com"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">SMTP Port</label>
              <input
                type="number"
                value={smtpConfig.port}
                onChange={(e) => {
                  const port = Number(e.target.value) || 587;
                  setSmtpConfig((p) => ({
                    ...p,
                    port,
                    secure: port === 465 ? true : p.security === 'ssl',
                    security: port === 465 ? 'ssl' : port === 587 ? 'tls' : p.security || 'tls',
                  }));
                }}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">Security</label>
              <select
                value={smtpConfig.security || (smtpConfig.secure ? 'ssl' : 'tls')}
                onChange={(e) => {
                  const nextSec = e.target.value as 'ssl' | 'tls' | 'none';
                  setSmtpConfig((p) => ({
                    ...p,
                    security: nextSec,
                    secure: nextSec === 'ssl',
                    port: nextSec === 'ssl' ? 465 : nextSec === 'tls' ? 587 : 25,
                  }));
                }}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
              >
                <option value="tls">STARTTLS / TLS (587)</option>
                <option value="ssl">SSL / Implicit TLS (465)</option>
                <option value="none">None (25)</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">SMTP User</label>
              <input
                type="text"
                value={smtpConfig.user}
                onChange={(e) => setSmtpConfig((p) => ({ ...p, user: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">SMTP Password</label>
              <div className="relative">
                <input
                  type={showSmtpPass ? 'text' : 'password'}
                  value={smtpConfig.pass}
                  onChange={(e) => setSmtpConfig((p) => ({ ...p, pass: e.target.value }))}
                  placeholder={smtpHasSavedPass ? 'Tersimpan aman (isi jika ingin mengganti)' : 'Masukkan password SMTP'}
                  className="w-full pl-3 pr-9 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowSmtpPass((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                >
                  {showSmtpPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">From Name</label>
              <input
                type="text"
                value={smtpConfig.fromName}
                onChange={(e) => setSmtpConfig((p) => ({ ...p, fromName: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">From Email</label>
              <input
                type="email"
                value={smtpConfig.fromEmail}
                onChange={(e) => setSmtpConfig((p) => ({ ...p, fromEmail: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
              />
            </div>
          </div>
        </div>
      )}

      {/* Verify & Test SMTP */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Verifikasi Koneksi &amp; Uji Pengiriman SMTP</p>
          <button
            type="button"
            disabled={verifyingSmtp || testingSmtp}
            onClick={async () => {
              setVerifyingSmtp(true);
              setSmtpTestResult(null);
              try {
                const headers = await getAdminAuthHeaders();
                const resp = await fetch('/api/admin/integrations-config/verify-smtp', {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({ draftSmtp: smtpConfig }),
                });
                const data = await resp.json().catch(() => null);
                if (resp.ok && data?.ok) {
                  setSmtpTestResult({ ok: true, detail: data.detail || 'Koneksi SMTP terverifikasi.' });
                  onNotify('success', data.detail || 'Koneksi SMTP terverifikasi!');
                } else {
                  const errMsg = data?.detail || data?.error || 'Koneksi SMTP gagal diverifikasi.';
                  setSmtpTestResult({ ok: false, detail: errMsg });
                  onNotify('error', errMsg);
                }
              } catch (err: any) {
                setSmtpTestResult({ ok: false, detail: err?.message || 'Gagal menghubungi server.' });
              } finally {
                setVerifyingSmtp(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 rounded-lg text-[11px] font-semibold cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
            <span>{verifyingSmtp ? 'Memeriksa...' : 'Verifikasi Koneksi'}</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="email"
            value={smtpTestEmail}
            onChange={(e) => setSmtpTestEmail(e.target.value)}
            placeholder={formSettings.contactEmail || 'admin@domainanda.com'}
            className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          />
          <button
            type="button"
            disabled={testingSmtp || verifyingSmtp}
            onClick={async () => {
              const target = (smtpTestEmail || formSettings.contactEmail || '').trim();
              if (!target) {
                onNotify('error', 'Masukkan email tujuan uji coba.');
                return;
              }
              setTestingSmtp(true);
              setSmtpTestResult(null);
              try {
                const headers = await getAdminAuthHeaders();
                const resp = await fetch('/api/admin/integrations-config/test-smtp', {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({ toEmail: target, draftSmtp: smtpConfig }),
                });
                const data = await resp.json().catch(() => null);
                await loadEmailLogs();
                if (resp.ok && data?.ok) {
                  setSmtpTestResult({ ok: true, detail: data.detail || 'Terkirim.', previewUrl: data.previewUrl });
                  onNotify('success', data.detail || 'Email uji coba terkirim!');
                } else {
                  const errMsg = data?.detail || data?.error || 'Gagal mengirim email uji coba.';
                  setSmtpTestResult({ ok: false, detail: errMsg });
                  onNotify('error', errMsg);
                }
              } catch (err: any) {
                setSmtpTestResult({ ok: false, detail: err?.message || 'Gagal menghubungi server.' });
              } finally {
                setTestingSmtp(false);
              }
            }}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{testingSmtp ? 'Mengirim...' : 'Kirim Email Uji Coba'}</span>
          </button>
        </div>

        {smtpTestResult && (
          <div
            className={`p-3 rounded-lg border text-xs ${
              smtpTestResult.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
            }`}
          >
            <p className="font-semibold">{smtpTestResult.detail}</p>
            {smtpTestResult.previewUrl && (
              <a href={smtpTestResult.previewUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline font-mono text-[11px] mt-1">
                <span>Buka Preview Email</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}
      </div>

      <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
        <button
          type="button"
          disabled={savingSmtpReg}
          onClick={handleSaveSmtpAndVerification}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{savingSmtpReg ? 'Menyimpan...' : 'Simpan Pengaturan SMTP'}</span>
        </button>
      </div>
    </div>
  );
}
