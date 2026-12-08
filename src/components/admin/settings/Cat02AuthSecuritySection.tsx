import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  History,
  KeyRound,
  Lock,
  LogIn,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  ShieldCheck,
  UserCheck,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_REGISTRATION_VALIDATION_POLICY,
  formatPolicyTemplateMessage,
  resolveRegistrationValidationPolicy,
} from '../../../lib/registrationValidation';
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
  const [savingRegValidation, setSavingRegValidation] = useState(false);
  const [regValidationFeedback, setRegValidationFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [regErrorPreviewOpen, setRegErrorPreviewOpen] = useState(false);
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

  const buildDefaultRegSettingsPatch = () => ({
    regFullNameValidationEnabled: DEFAULT_REGISTRATION_VALIDATION_POLICY.fullNameValidationEnabled,
    regFullNameMinLength: DEFAULT_REGISTRATION_VALIDATION_POLICY.fullNameMinLength,
    regFullNameMaxLength: DEFAULT_REGISTRATION_VALIDATION_POLICY.fullNameMaxLength,
    regUsernameValidationEnabled: DEFAULT_REGISTRATION_VALIDATION_POLICY.usernameValidationEnabled,
    regUsernameMinLength: DEFAULT_REGISTRATION_VALIDATION_POLICY.usernameMinLength,
    regUsernameMaxLength: DEFAULT_REGISTRATION_VALIDATION_POLICY.usernameMaxLength,
    regEmailValidationEnabled: DEFAULT_REGISTRATION_VALIDATION_POLICY.emailValidationEnabled,
    regPhoneRequired: DEFAULT_REGISTRATION_VALIDATION_POLICY.phoneRequired,
    regPhoneValidationEnabled: DEFAULT_REGISTRATION_VALIDATION_POLICY.phoneValidationEnabled,
    regErrFullNameTooShort: DEFAULT_REGISTRATION_VALIDATION_POLICY.errFullNameTooShort,
    regErrFullNameTooLong: DEFAULT_REGISTRATION_VALIDATION_POLICY.errFullNameTooLong,
    regErrUsernameTaken: DEFAULT_REGISTRATION_VALIDATION_POLICY.errUsernameTaken,
    regErrUsernameInvalid: DEFAULT_REGISTRATION_VALIDATION_POLICY.errUsernameInvalid,
    regErrEmailInvalid: DEFAULT_REGISTRATION_VALIDATION_POLICY.errEmailInvalid,
    regErrPhoneInvalid: DEFAULT_REGISTRATION_VALIDATION_POLICY.errPhoneInvalid,
  });

  const saveRegValidationPolicy = async () => {
    setSavingRegValidation(true);
    setRegValidationFeedback(null);
    try {
      const resolved = resolveRegistrationValidationPolicy(formSettings);
      const nextPayload = {
        ...formSettings,
        regFullNameValidationEnabled: resolved.fullNameValidationEnabled,
        regFullNameMinLength: resolved.fullNameMinLength,
        regFullNameMaxLength: resolved.fullNameMaxLength,
        regUsernameValidationEnabled: resolved.usernameValidationEnabled,
        regUsernameMinLength: resolved.usernameMinLength,
        regUsernameMaxLength: resolved.usernameMaxLength,
        regEmailValidationEnabled: resolved.emailValidationEnabled,
        regPhoneRequired: resolved.phoneRequired,
        regPhoneValidationEnabled: resolved.phoneValidationEnabled,
        regErrFullNameTooShort: resolved.errFullNameTooShort,
        regErrFullNameTooLong: resolved.errFullNameTooLong,
        regErrUsernameTaken: resolved.errUsernameTaken,
        regErrUsernameInvalid: resolved.errUsernameInvalid,
        regErrEmailInvalid: resolved.errEmailInvalid,
        regErrPhoneInvalid: resolved.errPhoneInvalid,
      };
      setFormSettings(nextPayload);
      const saved = await persistSettings(
        nextPayload,
        'REGISTRATION_VALIDATION_UPDATED',
        `fullName=${resolved.fullNameMinLength}-${resolved.fullNameMaxLength} username=${resolved.usernameMinLength}-${resolved.usernameMaxLength} phoneReq=${resolved.phoneRequired}`
      );
      if (saved) {
        await onRefresh();
        const msg = 'Pengaturan validasi pendaftaran pengguna berhasil disimpan ke Neon PostgreSQL dan aktif langsung.';
        setRegValidationFeedback({ type: 'success', text: msg });
        onNotify('success', msg);
      } else {
        setRegValidationFeedback({ type: 'error', text: 'Gagal menyimpan pengaturan validasi pendaftaran.' });
      }
    } catch (err: any) {
      const msg = err?.message || 'Gagal menyimpan pengaturan validasi pendaftaran.';
      setRegValidationFeedback({ type: 'error', text: msg });
      onNotify('error', msg);
    } finally {
      setSavingRegValidation(false);
    }
  };

  const resetRegValidationToDefault = async () => {
    setSavingRegValidation(true);
    setRegValidationFeedback(null);
    try {
      const nextPayload = {
        ...formSettings,
        ...buildDefaultRegSettingsPatch(),
      };
      setFormSettings(nextPayload);
      const saved = await persistSettings(
        nextPayload,
        'REGISTRATION_VALIDATION_RESET',
        'Reset registration validation rules to default values'
      );
      if (saved) {
        await onRefresh();
        const msg = 'Pengaturan validasi pendaftaran dikembalikan ke default dan disimpan.';
        setRegValidationFeedback({ type: 'success', text: msg });
        onNotify('success', msg);
      }
    } catch (err: any) {
      const msg = err?.message || 'Gagal mereset pengaturan validasi pendaftaran.';
      setRegValidationFeedback({ type: 'error', text: msg });
      onNotify('error', msg);
    } finally {
      setSavingRegValidation(false);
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
    const regPolicy = resolveRegistrationValidationPolicy(formSettings);
    const previewCases = [
      {
        label: `Nama Lengkap terlalu pendek (< ${regPolicy.fullNameMinLength} karakter)`,
        message: formatPolicyTemplateMessage(regPolicy.errFullNameTooShort, {
          min: regPolicy.fullNameMinLength,
          max: regPolicy.fullNameMaxLength,
        }),
        active: regPolicy.fullNameValidationEnabled,
      },
      {
        label: `Nama Lengkap terlalu panjang (> ${regPolicy.fullNameMaxLength} karakter)`,
        message: formatPolicyTemplateMessage(regPolicy.errFullNameTooLong, {
          min: regPolicy.fullNameMinLength,
          max: regPolicy.fullNameMaxLength,
        }),
        active: regPolicy.fullNameValidationEnabled,
      },
      {
        label: 'Username sudah digunakan pengguna lain',
        message: regPolicy.errUsernameTaken,
        active: true,
      },
      {
        label: `Username tidak valid (${regPolicy.usernameMinLength}–${regPolicy.usernameMaxLength} karakter)`,
        message: formatPolicyTemplateMessage(regPolicy.errUsernameInvalid, {
          min: regPolicy.usernameMinLength,
          max: regPolicy.usernameMaxLength,
        }),
        active: regPolicy.usernameValidationEnabled,
      },
      {
        label: 'Format Email tidak valid',
        message: regPolicy.errEmailInvalid,
        active: regPolicy.emailValidationEnabled,
      },
      {
        label: regPolicy.phoneRequired
          ? 'Nomor Telepon kosong atau tidak valid'
          : 'Nomor Telepon diisi dengan format tidak valid (Opsional)',
        message: regPolicy.errPhoneInvalid,
        active: regPolicy.phoneRequired || regPolicy.phoneValidationEnabled,
      },
    ];

    return (
      <div className="space-y-5">
        {/* Pengaturan Validasi Pendaftaran Pengguna — TEPAT DI ATAS Status Google OAuth */}
        <section
          data-testid="registration-validation-settings-card"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                <UserCheck className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Pengaturan Validasi Pendaftaran Pengguna
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Atur validasi real-time formulir pendaftaran, batas karakter, kewajiban nomor telepon, dan pesan kesalahan kustom secara langsung.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* A. Validasi Nama Lengkap */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/50 dark:bg-slate-800/30">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">A. Validasi Nama Lengkap</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Validasi otomatis dengan trim() saat mengetik.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={regPolicy.fullNameValidationEnabled}
                  aria-label="Aktifkan Validasi Nama Lengkap"
                  onClick={() =>
                    setFormSettings((prev) => ({
                      ...prev,
                      regFullNameValidationEnabled: prev.regFullNameValidationEnabled === false,
                    }))
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    regPolicy.fullNameValidationEnabled
                      ? 'bg-blue-600 border-blue-600'
                      : 'bg-slate-300 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      regPolicy.fullNameValidationEnabled ? 'translate-x-5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Minimal Karakter
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    disabled={!regPolicy.fullNameValidationEnabled}
                    value={formSettings.regFullNameMinLength ?? DEFAULT_REGISTRATION_VALIDATION_POLICY.fullNameMinLength}
                    onChange={(e) => {
                      const val = Math.max(1, Math.min(50, Number(e.target.value) || 2));
                      setFormSettings((prev) => ({
                        ...prev,
                        regFullNameMinLength: val,
                        regFullNameMaxLength: Math.max(val, Number(prev.regFullNameMaxLength ?? 100)),
                      }));
                    }}
                    className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono tabular-nums disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Maksimal Karakter
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={200}
                    disabled={!regPolicy.fullNameValidationEnabled}
                    value={formSettings.regFullNameMaxLength ?? DEFAULT_REGISTRATION_VALIDATION_POLICY.fullNameMaxLength}
                    onChange={(e) => {
                      const val = Math.max(regPolicy.fullNameMinLength, Math.min(200, Number(e.target.value) || 100));
                      setFormSettings((prev) => ({ ...prev, regFullNameMaxLength: val }));
                    }}
                    className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono tabular-nums disabled:opacity-50"
                  />
                </div>
              </div>
            </div>

            {/* B. Validasi Username */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/50 dark:bg-slate-800/30">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">B. Validasi Username</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Keunikan username selalu ditolak bila sudah terpakai.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={regPolicy.usernameValidationEnabled}
                  aria-label="Aktifkan Validasi Username"
                  onClick={() =>
                    setFormSettings((prev) => ({
                      ...prev,
                      regUsernameValidationEnabled: prev.regUsernameValidationEnabled === false,
                    }))
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    regPolicy.usernameValidationEnabled
                      ? 'bg-blue-600 border-blue-600'
                      : 'bg-slate-300 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      regPolicy.usernameValidationEnabled ? 'translate-x-5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Minimal Karakter
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={30}
                    disabled={!regPolicy.usernameValidationEnabled}
                    value={formSettings.regUsernameMinLength ?? DEFAULT_REGISTRATION_VALIDATION_POLICY.usernameMinLength}
                    onChange={(e) => {
                      const val = Math.max(2, Math.min(30, Number(e.target.value) || 3));
                      setFormSettings((prev) => ({
                        ...prev,
                        regUsernameMinLength: val,
                        regUsernameMaxLength: Math.max(val, Number(prev.regUsernameMaxLength ?? 30)),
                      }));
                    }}
                    className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono tabular-nums disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Maksimal Karakter
                  </label>
                  <input
                    type="number"
                    min={3}
                    max={64}
                    disabled={!regPolicy.usernameValidationEnabled}
                    value={formSettings.regUsernameMaxLength ?? DEFAULT_REGISTRATION_VALIDATION_POLICY.usernameMaxLength}
                    onChange={(e) => {
                      const val = Math.max(regPolicy.usernameMinLength, Math.min(64, Number(e.target.value) || 30));
                      setFormSettings((prev) => ({ ...prev, regUsernameMaxLength: val }));
                    }}
                    className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono tabular-nums disabled:opacity-50"
                  />
                </div>
              </div>
            </div>

            {/* C. Validasi Email */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 bg-slate-50/50 dark:bg-slate-800/30">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">C. Validasi Format Email</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tolak email tidak valid &amp; terintegrasi verifikasi Firebase Authentication.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={regPolicy.emailValidationEnabled}
                  aria-label="Aktifkan Validasi Email"
                  onClick={() =>
                    setFormSettings((prev) => ({
                      ...prev,
                      regEmailValidationEnabled: prev.regEmailValidationEnabled === false,
                    }))
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    regPolicy.emailValidationEnabled
                      ? 'bg-blue-600 border-blue-600'
                      : 'bg-slate-300 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      regPolicy.emailValidationEnabled ? 'translate-x-5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                Status saat ini: {regPolicy.emailValidationEnabled ? 'Format email divalidasi ketat sebelum registrasi.' : 'Validasi format kustom dilewati (validasi dasar Firebase tetap aktif).'}
              </p>
            </div>

            {/* D. Validasi Nomor Telepon */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/50 dark:bg-slate-800/30">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">D. Validasi Nomor Telepon</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Mendukung format Indonesia (+62 &amp; 08) serta nomor internasional.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={regPolicy.phoneValidationEnabled}
                  aria-label="Aktifkan Validasi Format Nomor Telepon"
                  onClick={() =>
                    setFormSettings((prev) => ({
                      ...prev,
                      regPhoneValidationEnabled: prev.regPhoneValidationEnabled === false,
                    }))
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    regPolicy.phoneValidationEnabled
                      ? 'bg-blue-600 border-blue-600'
                      : 'bg-slate-300 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      regPolicy.phoneValidationEnabled ? 'translate-x-5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
              <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
                <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                  Kewajiban Pengisian Nomor Telepon:
                </span>
                <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setFormSettings((prev) => ({ ...prev, regPhoneRequired: true }))}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                      regPolicy.phoneRequired
                        ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Wajib
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormSettings((prev) => ({ ...prev, regPhoneRequired: false }))}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                      !regPolicy.phoneRequired
                        ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Opsional
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* E. Pengaturan Pesan Kesalahan */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">E. Pengaturan Pesan Kesalahan Kustom</h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Gunakan token <span className="font-mono">{'{min}'}</span> atau <span className="font-mono">{'{max}'}</span> jika ingin angka batas tampil otomatis.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nama Lengkap Terlalu Pendek
                </label>
                <input
                  type="text"
                  value={formSettings.regErrFullNameTooShort ?? DEFAULT_REGISTRATION_VALIDATION_POLICY.errFullNameTooShort}
                  onChange={(e) => setFormSettings((prev) => ({ ...prev, regErrFullNameTooShort: e.target.value }))}
                  className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nama Lengkap Terlalu Panjang
                </label>
                <input
                  type="text"
                  value={formSettings.regErrFullNameTooLong ?? DEFAULT_REGISTRATION_VALIDATION_POLICY.errFullNameTooLong}
                  onChange={(e) => setFormSettings((prev) => ({ ...prev, regErrFullNameTooLong: e.target.value }))}
                  className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Username Sudah Digunakan
                </label>
                <input
                  type="text"
                  value={formSettings.regErrUsernameTaken ?? DEFAULT_REGISTRATION_VALIDATION_POLICY.errUsernameTaken}
                  onChange={(e) => setFormSettings((prev) => ({ ...prev, regErrUsernameTaken: e.target.value }))}
                  className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Username Tidak Valid
                </label>
                <input
                  type="text"
                  value={formSettings.regErrUsernameInvalid ?? DEFAULT_REGISTRATION_VALIDATION_POLICY.errUsernameInvalid}
                  onChange={(e) => setFormSettings((prev) => ({ ...prev, regErrUsernameInvalid: e.target.value }))}
                  className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Email Tidak Valid
                </label>
                <input
                  type="text"
                  value={formSettings.regErrEmailInvalid ?? DEFAULT_REGISTRATION_VALIDATION_POLICY.errEmailInvalid}
                  onChange={(e) => setFormSettings((prev) => ({ ...prev, regErrEmailInvalid: e.target.value }))}
                  className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nomor Telepon Tidak Valid
                </label>
                <input
                  type="text"
                  value={formSettings.regErrPhoneInvalid ?? DEFAULT_REGISTRATION_VALIDATION_POLICY.errPhoneInvalid}
                  onChange={(e) => setFormSettings((prev) => ({ ...prev, regErrPhoneInvalid: e.target.value }))}
                  className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
                />
              </div>
            </div>
          </div>

          {regValidationFeedback && (
            <div
              className={`flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
                regValidationFeedback.type === 'success'
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
              }`}
            >
              {regValidationFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{regValidationFeedback.text}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setRegErrorPreviewOpen(true)}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Pratinjau Pesan Kesalahan</span>
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={savingRegValidation}
                onClick={() => void resetRegValidationToDefault()}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset ke Default</span>
              </button>
              <button
                type="button"
                disabled={savingRegValidation}
                onClick={() => void saveRegValidationPolicy()}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                {savingRegValidation ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>{savingRegValidation ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
              </button>
            </div>
          </div>
        </section>

        {/* Status Google OAuth & Auto-Linking Neon PG (Tepat di bawah Pengaturan Validasi) */}
        <div
          data-testid="google-oauth-status-card"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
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

        {regErrorPreviewOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
            <div
              data-testid="registration-validation-preview-modal"
              className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto"
            >
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Pratinjau Pesan Kesalahan Pendaftaran
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Simulasi pesan yang akan dilihat calon pengguna saat pengisian formulir tidak memenuhi aturan.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRegErrorPreviewOpen(false)}
                  aria-label="Tutup Pratinjau"
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5">
                {previewCases.map((item) => (
                  <div
                    key={item.label}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">{item.label}</span>
                      <span className={item.active ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-slate-400'}>
                        {item.active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-red-600 dark:text-red-400">{item.message}</p>
                  </div>
                ))}
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setRegErrorPreviewOpen(false)}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Tutup Pratinjau
                </button>
              </div>
            </div>
          </div>
        )}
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
