import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  History,
  KeyRound,
  Lock,
  LogIn,
  RefreshCw,
  Save,
  Shield,
  ShieldCheck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { Cat02Props } from './settingsTypes';

interface Props extends Cat02Props {
  activeSubTab: string;
}

export function Cat02AuthSecuritySection({
  activeSubTab,
  formSettings,
  setFormSettings,
  persistSettings,
  getAdminAuthHeaders,
  onRefresh,
  onNotify,
  savingAuthSettings,
  authConfirmModalOpen,
  setAuthConfirmModalOpen,
  authSaveFeedback,
  setAuthSaveFeedback,
  onRequestSaveAuthSettings,
  onExecuteSaveAuthSettings,
}: Props) {
  const [savingSecurity, setSavingSecurity] = useState(false);
  const [oauthStatus, setOauthStatus] = useState<{
    configured: boolean;
    projectId: string;
    authDomain: string;
    callbackUrl: string;
    appOrigin: string;
  } | null>(null);
  const [authLogs, setAuthLogs] = useState<any[]>([]);
  const [activeSessions, setActiveSessions] = useState<any[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);

  const loadOAuthStatus = async () => {
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/security/google-oauth-status', { headers });
      if (resp.ok) {
        setOauthStatus(await resp.json());
      }
    } catch {
      // ignore
    }
  };

  const loadAuthLogs = async () => {
    setLogsLoading(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/auth-logs', { headers });
      if (resp.ok) {
        const data = await resp.json();
        setAuthLogs(Array.isArray(data?.logs) ? data.logs : []);
        setActiveSessions(Array.isArray(data?.activeSessions) ? data.activeSessions : []);
      }
    } catch {
      // ignore
    } finally {
      setLogsLoading(false);
    }
  };

  useEffect(() => {
    if (activeSubTab === 'google_oauth') void loadOAuthStatus();
    if (activeSubTab === 'auth_logs') void loadAuthLogs();
  }, [activeSubTab]);

  const saveSecurityPolicy = async () => {
    setSavingSecurity(true);
    try {
      const saved = await persistSettings(
        formSettings,
        'SECURITY_POLICY_UPDATED',
        `minPass=${formSettings.passwordMinLength || 8} sessionHrs=${formSettings.sessionLifetimeHours || 168}`
      );
      if (saved) {
        await onRefresh();
        onNotify('success', 'Kebijakan keamanan password, sesi & lockout berhasil disimpan.');
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan kebijakan keamanan.');
    } finally {
      setSavingSecurity(false);
    }
  };

  if (activeSubTab === 'auth_methods') {
    const googleLoginOn = formSettings.authGoogleLoginEnabled !== false;
    const googleRegisterOn = formSettings.authGoogleRegisterEnabled !== false;
    const emailLoginOn = formSettings.authEmailLoginEnabled !== false;
    const emailRegisterOn = formSettings.authEmailRegisterEnabled !== false;
    const loginAllOff = !googleLoginOn && !emailLoginOn;
    const registerAllOff = !googleRegisterOn && !emailRegisterOn;

    const loginSummaryLabel =
      googleLoginOn && emailLoginOn
        ? 'Google & Email/Password'
        : googleLoginOn
        ? 'Hanya Google (Google Only)'
        : emailLoginOn
        ? 'Hanya Email & Password'
        : 'Semua Metode Login Nonaktif';

    const registerSummaryLabel =
      googleRegisterOn && emailRegisterOn
        ? 'Google & Email/Password'
        : googleRegisterOn
        ? 'Hanya Google (Google Only)'
        : emailRegisterOn
        ? 'Hanya Email & Password'
        : 'Semua Metode Register Nonaktif';

    const authToggleItems: Array<{
      key: 'authGoogleLoginEnabled' | 'authGoogleRegisterEnabled' | 'authEmailLoginEnabled' | 'authEmailRegisterEnabled';
      title: string;
      category: 'Login' | 'Register';
      enabled: boolean;
      description: string;
    }> = [
      {
        key: 'authGoogleLoginEnabled',
        title: 'Google Login',
        category: 'Login',
        enabled: googleLoginOn,
        description: 'ON: Tombol Google Login tampil di halaman Login. OFF: Disembunyikan & ditolak oleh server.',
      },
      {
        key: 'authGoogleRegisterEnabled',
        title: 'Google Register',
        category: 'Register',
        enabled: googleRegisterOn,
        description: 'ON: Tombol Google Register tampil di halaman Register. OFF: Disembunyikan & ditolak oleh server.',
      },
      {
        key: 'authEmailLoginEnabled',
        title: 'Formulir Login Email & Password',
        category: 'Login',
        enabled: emailLoginOn,
        description: 'ON: Form Email & Password tampil & aktif. OFF: Form disembunyikan & login email ditolak server.',
      },
      {
        key: 'authEmailRegisterEnabled',
        title: 'Formulir Register Email & Password',
        category: 'Register',
        enabled: emailRegisterOn,
        description: 'ON: Form daftar Email & Password tampil & aktif. OFF: Pendaftaran email baru ditutup sementara.',
      },
    ];

    return (
      <div className="space-y-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Kontrol Metode Autentikasi (Login &amp; Register ON/OFF)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Atur metode masuk dan pendaftaran publik tanpa mengubah kode program. Login Admin (/admin/login) tetap aktif.
                </p>
              </div>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 shrink-0">
              Admin: <span className="font-mono font-semibold">/admin/login</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {authToggleItems.map((item) => (
              <div
                key={item.key}
                className={`rounded-xl border p-4 transition-colors ${
                  item.enabled
                    ? 'border-blue-200 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      {item.category === 'Login' ? (
                        <LogIn className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      ) : (
                        <UserPlus className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      )}
                      <span className="text-xs font-bold text-slate-900 dark:text-white">{item.title}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          item.enabled
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                            : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {item.enabled ? 'ON' : 'OFF'}
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">{item.description}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.enabled}
                    aria-label={item.title}
                    onClick={() => {
                      setAuthSaveFeedback(null);
                      setFormSettings((prev) => ({ ...prev, [item.key]: !item.enabled }));
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                      item.enabled
                        ? 'bg-blue-600 border-blue-600'
                        : 'bg-slate-300 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                        item.enabled ? 'translate-x-5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2">
            <div className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
              <span className="text-slate-600 dark:text-slate-400">Halaman Login:</span>
              <span className={`font-semibold ${loginAllOff ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-white'}`}>{loginSummaryLabel}</span>
            </div>
            <div className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
              <span className="text-slate-600 dark:text-slate-400">Halaman Register:</span>
              <span className={`font-semibold ${registerAllOff ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-white'}`}>{registerSummaryLabel}</span>
            </div>
          </div>

          {/* Role permissions & approval */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <p className="text-xs font-bold text-slate-900 dark:text-white">Hak Role Pendaftaran &amp; Persetujuan</p>
            <div className="flex flex-wrap gap-4 text-xs">
              {(() => {
                const roles =
                  Array.isArray(formSettings.allowedRegistrationRoles) && formSettings.allowedRegistrationRoles.length > 0
                    ? formSettings.allowedRegistrationRoles
                    : (['publisher', 'advertiser', 'both'] as Array<'publisher' | 'advertiser' | 'both'>);
                const toggleRole = (role: 'publisher' | 'advertiser' | 'both', checked: boolean) => {
                  const nextSet = new Set<'publisher' | 'advertiser' | 'both'>(roles);
                  if (checked) nextSet.add(role);
                  else nextSet.delete(role);
                  setFormSettings({ ...formSettings, allowedRegistrationRoles: Array.from(nextSet) });
                };
                return (
                  <>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={roles.includes('publisher')}
                        onChange={(e) => toggleRole('publisher', e.target.checked)}
                      />
                      <span>Izinkan Daftar sebagai Publisher</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={roles.includes('advertiser')}
                        onChange={(e) => toggleRole('advertiser', e.target.checked)}
                      />
                      <span>Izinkan Daftar sebagai Advertiser</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={roles.includes('both')}
                        onChange={(e) => toggleRole('both', e.target.checked)}
                      />
                      <span>Izinkan Role Ganda (Publisher + Advertiser)</span>
                    </label>
                  </>
                );
              })()}
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(formSettings.requireRegistrationApproval)}
                  onChange={(e) => setFormSettings({ ...formSettings, requireRegistrationApproval: e.target.checked })}
                />
                <span>Wajibkan Persetujuan Admin untuk Akun Baru</span>
              </label>
            </div>
          </div>

          {authSaveFeedback && (
            <div
              className={`flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
                authSaveFeedback.type === 'success'
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
              }`}
            >
              {authSaveFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{authSaveFeedback.text}</span>
            </div>
          )}

          <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={savingAuthSettings}
              onClick={onRequestSaveAuthSettings}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              {savingAuthSettings ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{savingAuthSettings ? 'Menyimpan...' : 'Simpan Pengaturan Autentikasi'}</span>
            </button>
          </div>
        </div>

        {authConfirmModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Konfirmasi Menonaktifkan Semua Metode Autentikasi
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                    Anda menonaktifkan seluruh metode untuk halaman Login atau Register. Admin tetap dapat login melalui /admin/login.
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAuthConfirmModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => void onExecuteSaveAuthSettings()}
                  className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Ya, Simpan Pengaturan
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (activeSubTab === 'google_oauth') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Status Google OAuth &amp; Auto-Linking Neon PG</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Menampilkan status integrasi Firebase Google Sign-In dan kebijakan penautan akun otomatis untuk email terverifikasi.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadOAuthStatus()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Periksa Status</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40">
            <p className="text-slate-500">Status Integrasi Provider</p>
            <p className={`font-bold mt-1 ${oauthStatus?.configured ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700'}`}>
              {oauthStatus ? (oauthStatus.configured ? 'Configured (Firebase Google OAuth Active)' : 'Not Configured') : 'Memeriksa...'}
            </p>
          </div>
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40">
            <p className="text-slate-500">Firebase Project ID &amp; Auth Domain</p>
            <p className="font-mono font-semibold text-slate-900 dark:text-white mt-1 truncate">
              {oauthStatus ? `${oauthStatus.projectId || '-'} · ${oauthStatus.authDomain || '-'}` : '-'}
            </p>
          </div>
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 sm:col-span-2">
            <p className="text-slate-500">Authorized OAuth Callback URI (Read-Only)</p>
            <p className="font-mono text-[11px] text-blue-700 dark:text-blue-400 mt-1 break-all">
              {oauthStatus?.callbackUrl || '-'}
            </p>
          </div>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-blue-50/40 dark:bg-blue-950/20 space-y-2 text-xs">
          <p className="font-bold text-slate-900 dark:text-white">Aturan Penautan Akun &amp; Sinkronisasi Profil Neon PostgreSQL</p>
          <p className="text-slate-600 dark:text-slate-300">
            • Akun Google dan akun Email/Password yang memiliki email sama-sama terverifikasi otomatis ditautkan aman ke 1 baris pengguna tanpa duplikasi.<br />
            • Username unik divalidasi langsung di PostgreSQL; registrasi duplikat ditolak dengan pesan ramah.<br />
            • Jika sinkronisasi Neon sementara gagal, pengguna melihat tombol Coba Sinkronisasi Ulang dan ditahan sebelum masuk Dashboard.
          </p>
        </div>
      </div>
    );
  }

  if (activeSubTab === 'security_policy') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Shield className="w-4.5 h-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Kebijakan Password, Sesi, Lockout &amp; Rate Limiting
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Mengatur kompleksitas kata sandi, masa berlaku sesi, batas percobaan login gagal, dan verifikasi CSRF/Origin.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Panjang Minimum Password</label>
            <input
              type="number"
              min={6}
              max={64}
              value={formSettings.passwordMinLength ?? 8}
              onChange={(e) => setFormSettings({ ...formSettings, passwordMinLength: Math.max(6, Number(e.target.value) || 8) })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Masa Aktif Sesi (Jam)</label>
            <input
              type="number"
              min={1}
              max={720}
              value={formSettings.sessionLifetimeHours ?? 168}
              onChange={(e) => setFormSettings({ ...formSettings, sessionLifetimeHours: Math.max(1, Number(e.target.value) || 168) })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Maks. Sesi Bersamaan / Akun</label>
            <input
              type="number"
              min={1}
              max={20}
              value={formSettings.maxConcurrentSessions ?? 5}
              onChange={(e) => setFormSettings({ ...formSettings, maxConcurrentSessions: Math.max(1, Number(e.target.value) || 5) })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Maks. Percobaan Gagal Login</label>
            <input
              type="number"
              min={3}
              max={30}
              value={formSettings.loginMaxAttempts ?? 5}
              onChange={(e) => setFormSettings({ ...formSettings, loginMaxAttempts: Math.max(3, Number(e.target.value) || 5) })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Durasi Lockout (Menit)</label>
            <input
              type="number"
              min={1}
              max={1440}
              value={formSettings.loginLockoutMinutes ?? 15}
              onChange={(e) => setFormSettings({ ...formSettings, loginLockoutMinutes: Math.max(1, Number(e.target.value) || 15) })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Rate Limit Auth (/menit)</label>
            <input
              type="number"
              min={5}
              max={300}
              value={formSettings.apiRateLimitPerMin ?? 120}
              onChange={(e) => setFormSettings({ ...formSettings, apiRateLimitPerMin: Math.max(5, Number(e.target.value) || 120) })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(formSettings.passwordRequireUppercase)}
              onChange={(e) => setFormSettings({ ...formSettings, passwordRequireUppercase: e.target.checked })}
            />
            <span>Wajib huruf besar (A-Z)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={formSettings.passwordRequireNumber !== false}
              onChange={(e) => setFormSettings({ ...formSettings, passwordRequireNumber: e.target.checked })}
            />
            <span>Wajib mengandung minimal 1 angka</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(formSettings.passwordRequireSymbol)}
              onChange={(e) => setFormSettings({ ...formSettings, passwordRequireSymbol: e.target.checked })}
            />
            <span>Wajib mengandung karakter simbol (!@#$)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={formSettings.csrfProtectionEnabled !== false}
              onChange={(e) => setFormSettings({ ...formSettings, csrfProtectionEnabled: e.target.checked })}
            />
            <span>Penegakan Strict CSRF / Origin Header</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer sm:col-span-2">
            <input
              type="checkbox"
              checked={Boolean(formSettings.requireEmailSmtpVerification)}
              onChange={(e) => setFormSettings({ ...formSettings, requireEmailSmtpVerification: e.target.checked })}
            />
            <span>Tolak akses Dashboard sebelum verifikasi email SMTP selesai</span>
          </label>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={savingSecurity}
            onClick={saveSecurityPolicy}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingSecurity ? 'Menyimpan...' : 'Simpan Kebijakan Keamanan'}</span>
          </button>
        </div>
      </div>
    );
  }

  // activeSubTab === 'auth_logs'
  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-slate-700 dark:text-slate-300" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Riwayat Autentikasi &amp; Sesi Aktif</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Log login pengguna, login admin, sinkronisasi profil Neon PG, serta {activeSessions.length} sesi tersimpan terbaru.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={logsLoading}
            onClick={() => void loadAuthLogs()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${logsLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
        <div className="max-h-96 overflow-x-auto overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                <th className="py-2.5 px-4">Waktu</th>
                <th className="py-2.5 px-4">Event / Metode</th>
                <th className="py-2.5 px-4">Pengguna</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {authLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    {logsLoading ? 'Memuat log keamanan...' : 'Belum ada catatan log autentikasi terbaru.'}
                  </td>
                </tr>
              ) : (
                authLogs.map((l, idx) => (
                  <tr key={l.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2 px-4 font-mono text-[11px] whitespace-nowrap text-slate-500">
                      {l.createdAt ? new Date(l.createdAt).toLocaleString('id-ID') : '-'}
                    </td>
                    <td className="py-2 px-4 font-mono text-[11px]">
                      <span className="font-bold text-slate-900 dark:text-white">{l.eventType}</span>
                      <span className="text-slate-400"> · {l.method}</span>
                    </td>
                    <td className="py-2 px-4 text-xs">
                      <span className="font-semibold">{l.username || l.email || '-'}</span>
                      <span className="ml-1.5 text-[10px] font-mono uppercase text-slate-500">({l.role})</span>
                    </td>
                    <td className="py-2 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          l.status === 'success'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                        }`}
                      >
                        {l.status}
                      </span>
                    </td>
                    <td className="py-2 px-4 text-[11px] text-slate-600 dark:text-slate-400 max-w-xs truncate">
                      {l.details || l.deviceInfo || '-'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
