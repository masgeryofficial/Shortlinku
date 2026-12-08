import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Globe,
  Home,
  Loader2,
  LockKeyhole,
  LogOut,
  Mail,
  Moon,
  Phone,
  ShieldCheck,
  Sun,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/CurrencyContext';
import { useTheme } from '../context/ThemeContext';
import { ALL_COUNTRIES } from '../lib/countries';
import { formatAuthErrorMessage } from '../lib/authErrors';
import { checkUsernameAvailable } from '../lib/dbService';
import {
  resolveRegistrationValidationPolicy,
  validateFullNameInput,
  validatePhoneInput,
  validateRegistrationFields,
  validateUsernameInput,
} from '../lib/registrationValidation';

interface ProfileCompletionPageProps {
  referralCode?: string;
  onSuccess: (info?: { role: string; isAdmin: boolean; restricted?: any; needsProfileCompletion?: boolean }) => void;
  onNavigate: (view: 'landing' | 'login') => void;
  onNotify?: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export function ProfileCompletionPage({
  referralCode,
  onSuccess,
  onNavigate,
  onNotify,
}: ProfileCompletionPageProps) {
  const { firebaseUser, profile, detectedGeo, platformSettings, completeProfile, logout } = useAuth();
  const { currency, setCurrency, hasExplicitPreference } = useCurrency();
  const { theme, toggleTheme } = useTheme();
  const regPolicy = React.useMemo(
    () => resolveRegistrationValidationPolicy(platformSettings),
    [platformSettings]
  );
  const [touched, setTouched] = useState<{ fullName?: boolean; username?: boolean; phone?: boolean }>({});

  const verifiedEmail = String(profile?.email || firebaseUser?.email || '').trim();
  const [fullName, setFullName] = useState(
    () => String(profile?.fullName || firebaseUser?.displayName || '').trim()
  );
  const [username, setUsername] = useState(() => {
    const existing = String(profile?.username || '').trim();
    if (existing && !/^user_[a-z0-9]+$/i.test(existing)) return existing;
    return '';
  });
  const [phone, setPhone] = useState(() => String(profile?.phone || '').trim());
  const [country, setCountry] = useState(() => String(profile?.country || 'Indonesia'));
  const [countryTouched, setCountryTouched] = useState(false);
  const [role, setRole] = useState<'publisher' | 'advertiser' | 'both'>(() => {
    const r = String(profile?.role || '');
    return r === 'advertiser' || r === 'both' ? r : 'publisher';
  });
  const [refInput, setRefInput] = useState(() => String(profile?.referredBy || referralCode || '').trim());
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [policyModal, setPolicyModal] = useState<'terms' | 'privacy' | 'antifraud' | null>(null);

  const [usernameCheck, setUsernameCheck] = useState<{
    state: 'idle' | 'checking' | 'available' | 'taken' | 'invalid';
    message?: string;
  }>({ state: 'idle' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!detectedGeo || countryTouched) return;
    const match = ALL_COUNTRIES.find(
      (c) => c.toLowerCase() === detectedGeo.countryName.toLowerCase()
    );
    if (match) setCountry(match);
  }, [detectedGeo, countryTouched]);

  const fullNameValidation = React.useMemo(
    () => validateFullNameInput(fullName, regPolicy),
    [fullName, regPolicy]
  );
  const usernameValidation = React.useMemo(
    () => validateUsernameInput(username, regPolicy),
    [username, regPolicy]
  );
  const phoneValidation = React.useMemo(
    () => validatePhoneInput(phone, regPolicy),
    [phone, regPolicy]
  );

  useEffect(() => {
    const clean = username.trim();
    if (!clean) {
      setUsernameCheck({ state: 'idle' });
      return;
    }
    if (!usernameValidation.valid) {
      setUsernameCheck({
        state: 'invalid',
        message: usernameValidation.error,
      });
      return;
    }
    let active = true;
    setUsernameCheck({ state: 'checking', message: 'Memeriksa ketersediaan username...' });
    const timer = window.setTimeout(() => {
      checkUsernameAvailable(clean, firebaseUser)
        .then((res) => {
          if (!active) return;
          if (!res.valid) {
            setUsernameCheck({ state: 'invalid', message: res.message || usernameValidation.error });
          } else if (res.available) {
            setUsernameCheck({ state: 'available', message: res.message || 'Username tersedia.' });
          } else {
            setUsernameCheck({ state: 'taken', message: regPolicy.errUsernameTaken || res.message });
          }
        })
        .catch(() => {
          if (active) setUsernameCheck({ state: 'idle' });
        });
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [username, firebaseUser, usernameValidation, regPolicy.errUsernameTaken]);

  const isFormValid =
    fullNameValidation.valid &&
    usernameValidation.valid &&
    usernameCheck.state !== 'taken' &&
    usernameCheck.state !== 'invalid' &&
    phoneValidation.valid &&
    Boolean(country.trim()) &&
    termsAgreed;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setTouched({ fullName: true, username: true, phone: true });

    const validation = validateRegistrationFields(
      { fullName, username, email: verifiedEmail, phone, checkEmail: false },
      platformSettings
    );
    if (!validation.ok) {
      setError(validation.error);
      return;
    }
    if (usernameCheck.state === 'taken') {
      setError(regPolicy.errUsernameTaken);
      return;
    }
    if (!termsAgreed) {
      setError('Anda harus menyetujui Syarat & Ketentuan Shortlinku.');
      return;
    }

    setBusy(true);
    try {
      const res = await completeProfile({
        fullName: validation.cleanFullName,
        username: validation.cleanUsername,
        phone: validation.cleanPhone,
        country,
        role,
        referredBy: refInput.trim() || undefined,
        termsAgreed: true,
      });
      onNotify?.('success', 'Profil akun berhasil dilengkapi! Selamat datang di Shortlinku.');
      onSuccess(res);
    } catch (err: any) {
      setError(formatAuthErrorMessage(err, 'google'));
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchAccount = async () => {
    await logout();
    onNavigate('login');
  };

  const inputClass =
    'w-full min-h-[44px] py-2.5 border border-[#CBD5E1] dark:border-[#475569] bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-400 rounded-xl text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-[#2563EB] dark:focus:ring-[#3B82F6] focus:border-[#2563EB] dark:focus:border-[#3B82F6]';

  const primaryBtnClass =
    'w-full min-h-[46px] py-2.5 px-4 inline-flex items-center justify-center gap-2 border border-transparent bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] active:scale-[0.99] text-white text-sm font-semibold tracking-[0.01em] rounded-xl shadow-xs transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0F172A] disabled:bg-slate-200 disabled:text-slate-500 disabled:border-[#CBD5E1] disabled:hover:bg-slate-200 dark:disabled:bg-[#1E293B] dark:disabled:text-slate-400 dark:disabled:border-[#334155] dark:disabled:hover:bg-[#1E293B] disabled:shadow-none disabled:active:scale-100 disabled:cursor-not-allowed';

  return (
    <div
      data-sl-preserve-bg="true"
      className="min-h-screen bg-slate-50 dark:bg-[#060B17] text-slate-900 dark:text-slate-100 flex flex-col overflow-x-clip transition-colors duration-200"
    >
      <header
        data-sl-preserve-bg="true"
        className="w-full bg-white/95 dark:bg-[#0B1221]/95 backdrop-blur-md border-b border-[#E5E7EB] dark:border-[#1E293B] px-4 sm:px-6 py-3"
      >
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <button
            type="button"
            data-sl-preserve-bg="true"
            onClick={() => onNavigate('landing')}
            aria-label="Beranda"
            title="Beranda"
            className="w-11 h-11 inline-flex items-center justify-center rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-white dark:bg-[#1E293B]/80 text-slate-800 dark:text-white hover:bg-slate-100 dark:hover:bg-[#273549] active:bg-slate-200 dark:active:bg-[#334155] active:scale-95 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
          >
            <Home className="w-5 h-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-sl-preserve-bg="true"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Ganti ke Light Mode' : 'Ganti ke Dark Mode'}
            title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
            className="w-11 h-11 inline-flex items-center justify-center rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-white dark:bg-[#1E293B]/80 text-slate-800 dark:text-amber-400 hover:bg-slate-100 dark:hover:bg-[#273549] active:bg-slate-200 dark:active:bg-[#334155] active:scale-95 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
          >
            {theme === 'dark' ? (
              <Sun className="w-5 h-5 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="w-5 h-5 text-slate-800" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-6 sm:py-10">
        <div
          data-sl-preserve-bg="true"
          className="w-full max-w-lg bg-white dark:bg-[#0F172A] border border-[#E5E7EB] dark:border-[#334155] rounded-2xl p-5 sm:p-8 space-y-6 shadow-sm dark:shadow-[0_18px_42px_-12px_rgba(0,0,0,0.65)]"
        >
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              Lengkapi Profil Akun Anda
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Akun Google Anda telah terhubung. Lengkapi detail profil Shortlinku di bawah ini sebelum mengakses dashboard.
            </p>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/50 text-xs text-red-800 dark:text-red-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="complete-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Email Terverifikasi (Google)
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-emerald-600 dark:text-emerald-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  id="complete-email"
                  data-sl-preserve-bg="true"
                  type="email"
                  readOnly
                  value={verifiedEmail}
                  className={`${inputClass} pl-10 pr-28 bg-slate-100/80 dark:bg-[#162033] text-slate-700 dark:text-slate-200 cursor-not-allowed`}
                />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/70 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                  <span>Terverifikasi</span>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="complete-fullname" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Nama Lengkap
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 dark:text-slate-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    id="complete-fullname"
                    data-sl-preserve-bg="true"
                    type="text"
                    autoComplete="name"
                    required={regPolicy.fullNameValidationEnabled}
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (!touched.fullName) setTouched((p) => ({ ...p, fullName: true }));
                    }}
                    onBlur={() => setTouched((p) => ({ ...p, fullName: true }))}
                    placeholder="Nama lengkap Anda"
                    className={`${inputClass} pl-9 pr-3`}
                  />
                </div>
                {(touched.fullName || fullName.length > 0) && !fullNameValidation.valid && (
                  <p className="text-[11px] mt-1 font-medium text-red-600 dark:text-red-400">
                    {fullNameValidation.error}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="complete-username" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Username
                </label>
                <input
                  id="complete-username"
                  data-sl-preserve-bg="true"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (!touched.username) setTouched((p) => ({ ...p, username: true }));
                  }}
                  onBlur={() => setTouched((p) => ({ ...p, username: true }))}
                  placeholder="username_unik"
                  className={`${inputClass} px-3.5`}
                />
                {usernameCheck.state !== 'idle' && (
                  <p
                    className={`text-[11px] mt-1 font-medium ${
                      usernameCheck.state === 'available'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : usernameCheck.state === 'checking'
                        ? 'text-slate-500 dark:text-slate-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {usernameCheck.message}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="complete-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Nomor Telepon {!regPolicy.phoneRequired && <span className="text-slate-400 font-normal">(Opsional)</span>}
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 dark:text-slate-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    id="complete-phone"
                    data-sl-preserve-bg="true"
                    type="tel"
                    autoComplete="tel"
                    required={regPolicy.phoneRequired}
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      if (!touched.phone) setTouched((p) => ({ ...p, phone: true }));
                    }}
                    onBlur={() => setTouched((p) => ({ ...p, phone: true }))}
                    placeholder="+62812... atau 0812..."
                    className={`${inputClass} pl-9 pr-3`}
                  />
                </div>
                {(touched.phone || phone.length > 0) && !phoneValidation.valid && (
                  <p className="text-[11px] mt-1 font-medium text-red-600 dark:text-red-400">
                    {phoneValidation.error}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="complete-country" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Negara
                </label>
                <div className="relative">
                  <Globe className="w-4 h-4 text-slate-400 dark:text-slate-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <select
                    id="complete-country"
                    data-sl-preserve-bg="true"
                    value={country}
                    onChange={(e) => {
                      setCountryTouched(true);
                      setCountry(e.target.value);
                    }}
                    className={`notranslate ${inputClass} pl-9 pr-3`}
                  >
                    {ALL_COUNTRIES.map((countryName) => (
                      <option key={countryName} value={countryName} className="bg-white dark:bg-slate-800 text-slate-900 dark:text-white">
                        {countryName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {detectedGeo && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/80 text-xs">
                <span className="text-slate-700 dark:text-slate-200">
                  Lokasi terdeteksi: <strong className="text-slate-900 dark:text-white">{detectedGeo.countryName}</strong> — Saran mata uang:{' '}
                  <strong className="text-blue-700 dark:text-[#60A5FA]">{detectedGeo.suggestedCurrency}</strong>
                </span>
                {currency !== detectedGeo.suggestedCurrency ? (
                  <button
                    type="button"
                    data-sl-preserve-bg="true"
                    onClick={() => setCurrency(detectedGeo.suggestedCurrency)}
                    className="px-2.5 py-1 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Gunakan {detectedGeo.suggestedCurrency}
                  </button>
                ) : (
                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold whitespace-nowrap">
                    {hasExplicitPreference ? 'Aktif' : 'Otomatis Aktif'}
                  </span>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">Tipe Akun</label>
              <div
                data-sl-preserve-bg="true"
                className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-[#1E293B] border border-[#E5E7EB] dark:border-[#334155] rounded-xl"
              >
                <button
                  type="button"
                  data-sl-preserve-bg="true"
                  onClick={() => setRole('publisher')}
                  className={`min-h-[36px] py-1.5 px-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    role === 'publisher'
                      ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Publisher
                </button>
                <button
                  type="button"
                  data-sl-preserve-bg="true"
                  onClick={() => setRole('advertiser')}
                  className={`min-h-[36px] py-1.5 px-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    role === 'advertiser'
                      ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Advertiser
                </button>
                <button
                  type="button"
                  data-sl-preserve-bg="true"
                  onClick={() => setRole('both')}
                  className={`min-h-[36px] py-1.5 px-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    role === 'both'
                      ? 'bg-white dark:bg-[#0F172A] text-[#1D4ED8] dark:text-[#60A5FA] shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Keduanya
                </button>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-300 mt-1.5">
                {role === 'publisher' && 'Monetisasi website, ad unit, dan short link.'}
                {role === 'advertiser' && 'Pasang kampanye iklan di jaringan publisher.'}
                {role === 'both' && 'Akses penuh Publisher & Advertiser dalam satu akun terintegrasi.'}
              </p>
            </div>

            <div>
              <label htmlFor="complete-referral" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Kode Referral (Opsional)
              </label>
              <input
                id="complete-referral"
                data-sl-preserve-bg="true"
                type="text"
                value={refInput}
                onChange={(e) => setRefInput(e.target.value)}
                placeholder="Contoh: ABCD1234"
                className={`${inputClass} px-3.5 font-mono`}
              />
            </div>

            <div className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
              <input
                id="complete-terms-agree"
                type="checkbox"
                checked={termsAgreed}
                onChange={(e) => setTermsAgreed(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-600 accent-blue-600 cursor-pointer shrink-0"
              />
              <div className="leading-relaxed">
                <label htmlFor="complete-terms-agree" className="cursor-pointer">
                  Saya menyetujui{' '}
                </label>
                <button
                  type="button"
                  onClick={() => setPolicyModal('terms')}
                  className="font-semibold text-[#1D4ED8] dark:text-[#60A5FA] underline underline-offset-2 hover:text-[#1E40AF] dark:hover:text-[#93C5FD] cursor-pointer"
                >
                  Syarat &amp; Ketentuan
                </button>
                {', '}
                <button
                  type="button"
                  onClick={() => setPolicyModal('privacy')}
                  className="font-semibold text-[#1D4ED8] dark:text-[#60A5FA] underline underline-offset-2 hover:text-[#1E40AF] dark:hover:text-[#93C5FD] cursor-pointer"
                >
                  Kebijakan Privasi
                </button>
                {', dan '}
                <button
                  type="button"
                  onClick={() => setPolicyModal('antifraud')}
                  className="font-semibold text-[#1D4ED8] dark:text-[#60A5FA] underline underline-offset-2 hover:text-[#1E40AF] dark:hover:text-[#93C5FD] cursor-pointer"
                >
                  aturan anti-fraud
                </button>
                <label htmlFor="complete-terms-agree" className="cursor-pointer">
                  {' '}Shortlinku.
                </label>
              </div>
            </div>

            <button
              type="submit"
              data-sl-preserve-bg="true"
              disabled={busy || !isFormValid}
              className={primaryBtnClass}
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
              <span>{busy ? 'Menyimpan Profil...' : 'Simpan & Lanjutkan ke Dashboard'}</span>
            </button>
          </form>

          <div className="pt-4 border-t border-[#E5E7EB] dark:border-[#334155] flex items-center justify-center">
            <button
              type="button"
              onClick={handleSwitchAccount}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Keluar &amp; Gunakan Akun Lain</span>
            </button>
          </div>
        </div>
      </main>

      {policyModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            data-sl-preserve-bg="true"
            className="bg-white dark:bg-[#0F172A] border border-[#E5E7EB] dark:border-[#334155] rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E5E7EB] dark:border-[#334155]">
              <div className="flex items-center gap-2">
                {policyModal === 'terms' && <FileText className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />}
                {policyModal === 'privacy' && <LockKeyhole className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />}
                {policyModal === 'antifraud' && <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  {policyModal === 'terms'
                    ? 'Syarat & Ketentuan Shortlinku'
                    : policyModal === 'privacy'
                    ? 'Kebijakan Privasi Shortlinku'
                    : 'Aturan Anti-Fraud & Keamanan Traffic'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 text-xs text-slate-700 dark:text-slate-200 space-y-3 max-h-[60vh] overflow-y-auto leading-relaxed">
              {policyModal === 'terms' && (
                <>
                  <p>1. Pengguna wajib memberikan informasi identitas yang akurat serta mematuhi hukum yang berlaku di wilayah masing-masing.</p>
                  <p>2. Short link, direct link, website publisher, dan materi iklan dilarang mengarah ke konten ilegal, phishing, malware, penipuan, atau pelanggaran hak cipta.</p>
                  <p>3. Pembayaran penghasilan Publisher diproses sesuai jadwal penarikan resmi setelah verifikasi kelayakan traffic dan kepatuhan akun.</p>
                </>
              )}
              {policyModal === 'privacy' && (
                <>
                  <p>1. Shortlinku menyimpan data profil akun Anda untuk verifikasi keamanan, pencatatan transaksi, dan korespondensi email resmi platform.</p>
                  <p>2. Data teknis pengunjung iklan diproses secara agregat dan terproteksi untuk deteksi bot, validasi klik/tayangan, serta pelaporan CPM.</p>
                  <p>3. Anda berhak mengekspor data akun atau mengajukan penghapusan akun kapan saja melalui pengaturan akun.</p>
                </>
              )}
              {policyModal === 'antifraud' && (
                <>
                  <p>1. Dilarang keras melakukan klik sendiri (self-click), pertukaran klik, traffic bot/emulator, VPN farm, atau memaksa pengunjung mengklik iklan.</p>
                  <p>2. Sistem anti-fraud otomatis memvalidasi setiap impression dan klik secara real-time sebelum menghitung earning Publisher atau memotong saldo Advertiser.</p>
                  <p>3. Pelanggaran berulang dapat mengakibatkan pembatalan saldo tidak valid, suspensi sementara, hingga pemblokiran permanen akun.</p>
                </>
              )}
            </div>
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-[#0B1221] border-t border-[#E5E7EB] dark:border-[#334155] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setTermsAgreed(true);
                  setPolicyModal(null);
                }}
                className="px-4 py-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Setuju &amp; Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
