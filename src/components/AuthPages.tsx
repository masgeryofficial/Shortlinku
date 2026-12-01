import React, { useState } from 'react';
import {
  ArrowLeft,
  Mail,
  Lock,
  User,
  Phone,
  Globe,
  Check,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  FileText,
  LockKeyhole,
  X,
  Eye,
  EyeOff,
  Loader2,
  KeyRound,
} from 'lucide-react';
import { confirmPasswordReset, verifyPasswordResetCode } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/CurrencyContext';
import { BrandMark } from './BrandMark';
import { ALL_COUNTRIES } from '../lib/countries';
import { formatAuthErrorMessage } from '../lib/authErrors';
import firebaseConfig from '../../firebase-applet-config.json';

interface AuthPagesProps {
  initialMode: 'login' | 'register' | 'forgot' | 'reset' | 'reset-success';
  referralCode?: string;
  canViewResetSuccess?: boolean;
  onPasswordResetSuccess?: () => void;
  onSuccess: (info?: { role: string; isAdmin: boolean; restricted?: any }) => void;
  onNavigate: (
    view: 'landing' | 'login' | 'register' | 'forgot' | 'reset-password' | 'reset-password-success' | 'contact' | 'admin'
  ) => void;
  onNotify?: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export function AuthPages({
  initialMode,
  referralCode,
  canViewResetSuccess = false,
  onPasswordResetSuccess,
  onSuccess,
  onNavigate,
  onNotify,
}: AuthPagesProps) {
  const { signInWithGoogle, loginWithEmail, registerWithEmail, sendResetEmail, detectedGeo, platformSettings } = useAuth();
  const { currency, setCurrency, hasExplicitPreference } = useCurrency();
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset' | 'reset-success'>(initialMode);
  const [localResetConfirmed, setLocalResetConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitLockRef = React.useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [needsEmailProviderHint, setNeedsEmailProviderHint] = useState(false);

  // Login fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Reset Password fields
  const [resetToken, setResetToken] = useState('');
  const [firebaseOobCode, setFirebaseOobCode] = useState('');
  const [resetVerifyState, setResetVerifyState] = useState<'idle' | 'verifying' | 'valid' | 'invalid'>('idle');
  const [resetVerifyError, setResetVerifyError] = useState<string | null>(null);
  const [resetMaskedEmail, setResetMaskedEmail] = useState<string>('');
  const [newResetPassword, setNewResetPassword] = useState('');
  const [confirmResetPassword, setConfirmResetPassword] = useState('');

  // Register fields
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState('Indonesia');
  const [countryTouched, setCountryTouched] = useState(false);
  const [role, setRole] = useState<'publisher' | 'advertiser' | 'both'>('publisher');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [refInput, setRefInput] = useState(referralCode || '');
  const [policyModal, setPolicyModal] = useState<'terms' | 'privacy' | 'antifraud' | null>(null);

  React.useEffect(() => {
    if (!detectedGeo || countryTouched) return;
    const match = ALL_COUNTRIES.find(
      (c) => c.toLowerCase() === detectedGeo.countryName.toLowerCase()
    );
    if (match) setCountry(match);
  }, [detectedGeo, countryTouched]);

  React.useEffect(() => {
    setMode(initialMode);
    setError(null);
    setInfo(null);
  }, [initialMode]);

  const isResetSuccessAuthorized = Boolean(canViewResetSuccess || localResetConfirmed);

  React.useEffect(() => {
    if (mode === 'reset-success' && !isResetSuccessAuthorized) {
      setMode('login');
      onNavigate('login');
    }
  }, [mode, isResetSuccessAuthorized, onNavigate]);

  React.useEffect(() => {
    if (mode !== 'reset') return;
    const params = new URLSearchParams(window.location.search);
    const tok = (params.get('token') || '').trim();
    const oob = (params.get('oobCode') || '').trim();
    const fbMode = (params.get('mode') || '').trim();
    setResetToken(tok);
    setFirebaseOobCode(fbMode === 'resetPassword' && oob ? oob : '');

    let cancelled = false;
    if (tok) {
      setResetVerifyState('verifying');
      setResetVerifyError(null);
      fetch(`/api/auth/reset-password/verify?token=${encodeURIComponent(tok)}`, { cache: 'no-store' })
        .then(async (r) => {
          const d = await r.json().catch(() => ({}));
          if (cancelled) return;
          if (r.ok && d?.valid) {
            setResetVerifyState('valid');
            setResetMaskedEmail(String(d.emailMasked || ''));
          } else {
            setResetVerifyState('invalid');
            setResetVerifyError(String(d?.error || 'Tautan reset kata sandi tidak valid atau sudah kedaluwarsa.'));
          }
        })
        .catch(() => {
          if (!cancelled) {
            setResetVerifyState('invalid');
            setResetVerifyError('Gagal memverifikasi tautan reset kata sandi. Periksa koneksi Anda.');
          }
        });
    } else if (fbMode === 'resetPassword' && oob) {
      setResetVerifyState('verifying');
      setResetVerifyError(null);
      verifyPasswordResetCode(auth, oob)
        .then((em) => {
          if (!cancelled) {
            setResetVerifyState('valid');
            setResetMaskedEmail(em || '');
          }
        })
        .catch(() => {
          if (!cancelled) {
            setResetVerifyState('invalid');
            setResetVerifyError('Tautan pemulihan Firebase sudah tidak valid atau kedaluwarsa.');
          }
        });
    } else {
      setResetVerifyState('invalid');
      setResetVerifyError('Token reset kata sandi tidak ditemukan di URL.');
    }
    return () => {
      cancelled = true;
    };
  }, [mode]);

  const switchMode = (m: 'login' | 'register' | 'forgot') => {
    setLocalResetConfirmed(false);
    setMode(m);
    setError(null);
    setInfo(null);
    setNeedsEmailProviderHint(false);
    onNavigate(m);
  };

  const handleGoogle = async () => {
    if (submitLockRef.current || busy) return;
    submitLockRef.current = true;
    setBusy(true);
    setError(null);
    setNeedsEmailProviderHint(false);
    try {
      const res = await signInWithGoogle(refInput.trim() || undefined);
      onSuccess(res);
    } catch (err: any) {
      setError(formatAuthErrorMessage(err, 'google'));
    } finally {
      submitLockRef.current = false;
      setBusy(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || busy) return;
    const cleanEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Format alamat email tidak valid.');
      return;
    }
    if (!password) {
      setError('Kata sandi wajib diisi.');
      return;
    }
    submitLockRef.current = true;
    setBusy(true);
    setError(null);
    setNeedsEmailProviderHint(false);
    try {
      const res = await loginWithEmail(cleanEmail, password);
      onSuccess(res);
    } catch (err: any) {
      if (err?.code === 'auth/operation-not-allowed') {
        setNeedsEmailProviderHint(true);
      }
      setError(formatAuthErrorMessage(err, 'login'));
    } finally {
      submitLockRef.current = false;
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || busy) return;
    setError(null);
    setNeedsEmailProviderHint(false);

    const cleanFullName = fullName.trim();
    const cleanUsername = username.trim();
    const cleanEmail = email.trim();
    const cleanPhone = phone.trim();

    if (cleanFullName.length < 2) {
      setError('Nama lengkap minimal 2 karakter.');
      return;
    }
    if (cleanUsername.length < 3 || !/^[a-zA-Z0-9_.-]+$/.test(cleanUsername)) {
      setError('Username minimal 3 karakter dan hanya boleh berisi huruf, angka, titik, garis bawah (_), atau tanda hubung (-).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Format alamat email tidak valid.');
      return;
    }
    if (cleanPhone.replace(/\D/g, '').length < 8) {
      setError('Nomor telepon minimal 8 digit angka yang valid.');
      return;
    }
    if (password.length < 6) {
      setError('Kata sandi minimal 6 karakter.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Konfirmasi kata sandi tidak cocok.');
      return;
    }
    if (!termsAgreed) {
      setError('Anda harus menyetujui Syarat & Ketentuan Shortlinku.');
      return;
    }

    submitLockRef.current = true;
    setBusy(true);
    try {
      const res = await registerWithEmail({
        fullName: cleanFullName,
        username: cleanUsername,
        email: cleanEmail,
        password,
        phone: cleanPhone,
        country,
        role,
        referredBy: refInput.trim() || undefined,
      });
      setInfo(
        platformSettings.requireEmailSmtpVerification
          ? 'Akun berhasil dibuat! Email aktivasi telah dikirim melalui SMTP platform. Silakan cek kotak masuk email Anda untuk mengaktifkan akun.'
          : 'Akun berhasil dibuat! Anda sedang diarahkan ke dashboard.'
      );
      onSuccess(res);
    } catch (err: any) {
      if (err?.code === 'auth/operation-not-allowed') {
        setNeedsEmailProviderHint(true);
      }
      setError(formatAuthErrorMessage(err, 'register'));
    } finally {
      submitLockRef.current = false;
      setBusy(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || busy) return;
    const cleanEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Masukkan alamat email yang valid.');
      return;
    }
    submitLockRef.current = true;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await sendResetEmail(cleanEmail);
      setInfo('Tautan reset kata sandi telah dikirim ke email Anda.');
    } catch (err: any) {
      setError(formatAuthErrorMessage(err, 'reset'));
    } finally {
      submitLockRef.current = false;
      setBusy(false);
    }
  };

  const computePasswordStrength = (pw: string) => {
    let score = 0;
    if (pw.length >= 8) score += 1;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
    if (/[0-9]/.test(pw)) score += 1;
    if (/[^A-Za-z0-9]/.test(pw)) score += 1;
    if (!pw) return { score: 0, label: 'Belum diisi', color: 'bg-slate-200 dark:bg-slate-700', textColor: 'text-slate-500' };
    if (score <= 1) return { score: 1, label: 'Lemah', color: 'bg-red-500', textColor: 'text-red-600 dark:text-red-400' };
    if (score === 2) return { score: 2, label: 'Sedang', color: 'bg-amber-500', textColor: 'text-amber-600 dark:text-amber-400' };
    if (score === 3) return { score: 3, label: 'Kuat', color: 'bg-blue-600', textColor: 'text-blue-600 dark:text-blue-400' };
    return { score: 4, label: 'Sangat Kuat', color: 'bg-emerald-600', textColor: 'text-emerald-600 dark:text-emerald-400' };
  };

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || busy) return;
    setError(null);
    setInfo(null);

    if (newResetPassword.length < 8) {
      setError('Kata sandi baru minimal 8 karakter.');
      return;
    }
    if (!/[A-Za-z]/.test(newResetPassword) || !/[0-9]/.test(newResetPassword)) {
      setError('Kata sandi baru harus mengandung kombinasi huruf dan angka.');
      return;
    }
    if (newResetPassword !== confirmResetPassword) {
      setError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }

    submitLockRef.current = true;
    setBusy(true);
    try {
      if (resetToken) {
        const resp = await fetch('/api/auth/reset-password/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: resetToken, newPassword: newResetPassword }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.ok) {
          throw new Error(data?.error || 'Gagal memperbarui kata sandi baru.');
        }
      } else if (firebaseOobCode) {
        await confirmPasswordReset(auth, firebaseOobCode, newResetPassword);
      } else {
        throw new Error('Token reset kata sandi tidak ditemukan.');
      }

      const successMsg = 'Kata Sandi Berhasil Diperbarui!';
      setNewResetPassword('');
      setConfirmResetPassword('');
      setResetToken('');
      setFirebaseOobCode('');
      setResetVerifyState('idle');
      setLocalResetConfirmed(true);
      onNotify?.('success', successMsg);
      if (onPasswordResetSuccess) {
        onPasswordResetSuccess();
      } else {
        setMode('reset-success');
        onNavigate('reset-password-success');
      }
    } catch (err: any) {
      setError(err?.message || 'Gagal memperbarui kata sandi.');
    } finally {
      submitLockRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="sl-app-shell min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
      <header className="sl-navbar bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <BrandMark onClick={() => onNavigate('landing')} />
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Beranda</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:py-10">
        {mode === 'reset-success' && isResetSuccessAuthorized ? (
          <div
            data-testid="password-reset-success-card"
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 text-center space-y-6 shadow-xs"
          >
            <div className="mx-auto w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center">
              <Check className="w-8 h-8 text-emerald-600 dark:text-emerald-400" strokeWidth={2.75} aria-hidden="true" />
            </div>

            <div className="space-y-2">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                Kata Sandi Berhasil Diperbarui!
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Selamat! Kata sandi akun Shortlinku Anda telah berhasil diperbarui. Sekarang Anda dapat masuk menggunakan kata sandi baru.
              </p>
            </div>

            <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 text-left flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs text-amber-950 dark:text-amber-200 leading-relaxed space-y-1">
                <p>
                  Jika Anda tidak merasa melakukan perubahan kata sandi ini, segera hubungi tim dukungan Shortlinku.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setLocalResetConfirmed(false);
                    onNavigate('contact');
                  }}
                  className="font-semibold text-amber-900 dark:text-amber-300 underline underline-offset-2 hover:opacity-80 cursor-pointer"
                >
                  Hubungi Tim Dukungan
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => switchMode('login')}
              className="w-full py-3 px-4 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
            >
              Masuk ke Akun Saya
            </button>
          </div>
        ) : (
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              {mode === 'login'
                ? 'Masuk ke Shortlinku'
                : mode === 'register'
                ? 'Buat Akun Baru'
                : mode === 'reset'
                ? 'Buat Kata Sandi Baru'
                : 'Reset Kata Sandi'}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              {mode === 'login'
                ? 'Kelola short link, direct link, penghasilan CPM, dan kampanye iklan.'
                : mode === 'register'
                ? 'Bergabung sebagai Publisher atau Advertiser dalam satu akun.'
                : mode === 'reset'
                ? resetMaskedEmail
                  ? `Atur ulang kata sandi baru untuk akun ${resetMaskedEmail}.`
                  : 'Masukkan kata sandi baru yang kuat untuk mengamankan akun Anda.'
                : 'Masukkan email terdaftar untuk mengatur ulang kata sandi Anda.'}
            </p>
          </div>

          {error && (
            <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800 space-y-1.5">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {needsEmailProviderHint && (
                <a
                  href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block font-semibold underline text-red-900"
                >
                  Aktifkan Email/Password di Firebase Console
                </a>
              )}
            </div>
          )}

          {info && (
            <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-900 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{info}</span>
            </div>
          )}

          {mode !== 'forgot' && mode !== 'reset' && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogle}
                className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 border border-slate-300 rounded-lg text-sm font-semibold text-slate-800 bg-white hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-60"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                  <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                </svg>
                <span>Lanjutkan dengan Google</span>
              </button>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink-0 mx-3 text-xs text-slate-400">atau gunakan email</span>
                <div className="flex-grow border-t border-slate-200" />
              </div>
            </>
          )}

          {mode === 'login' && (
            <form onSubmit={handleEmailLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@domain.com"
                    className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-slate-700">Kata Sandi</label>
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                  >
                    Lupa kata sandi?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                {busy ? 'Memproses...' : 'Masuk ke Akun'}
              </button>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap</label>
                  <div className="relative">
                    <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Budi Santoso"
                      className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Username</label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="budisantoso"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">No. Telepon</label>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+62812..."
                      className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Negara</label>
                  <div className="relative">
                    <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                    <select
                      value={country}
                      onChange={(e) => {
                        setCountryTouched(true);
                        setCountry(e.target.value);
                      }}
                      className="notranslate w-full pl-8 pr-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      {ALL_COUNTRIES.map((countryName) => (
                        <option key={countryName} value={countryName}>
                          {countryName}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {detectedGeo && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs">
                  <span className="text-slate-700 dark:text-slate-300">
                    Lokasi terdeteksi: <strong className="text-slate-900 dark:text-white">{detectedGeo.countryName}</strong> — Saran mata uang dashboard:{' '}
                    <strong className="text-blue-700 dark:text-blue-300">{detectedGeo.suggestedCurrency}</strong>
                  </span>
                  {currency !== detectedGeo.suggestedCurrency ? (
                    <button
                      type="button"
                      onClick={() => setCurrency(detectedGeo.suggestedCurrency)}
                      className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Gunakan {detectedGeo.suggestedCurrency}
                    </button>
                  ) : (
                    <span className="text-emerald-700 dark:text-emerald-300 font-semibold whitespace-nowrap">
                      {hasExplicitPreference ? 'Aktif' : 'Otomatis Aktif'}
                    </span>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Tipe Akun</label>
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setRole('publisher')}
                    className={`py-1.5 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      role === 'publisher'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Publisher
                  </button>
                  <button
                    type="button"
                    onClick={() => setRole('advertiser')}
                    className={`py-1.5 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      role === 'advertiser'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Advertiser
                  </button>
                  <button
                    type="button"
                    onClick={() => setRole('both')}
                    className={`py-1.5 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      role === 'both'
                        ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Keduanya
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  {role === 'publisher' && 'Monetisasi website, ad unit, dan short link.'}
                  {role === 'advertiser' && 'Pasang kampanye iklan di jaringan publisher.'}
                  {role === 'both' && 'Akses penuh Publisher & Advertiser dalam satu akun terintegrasi.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kata Sandi</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min. 6 karakter"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Konfirmasi Sandi</label>
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi sandi"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Kode Referral (Opsional)</label>
                <input
                  type="text"
                  value={refInput}
                  onChange={(e) => setRefInput(e.target.value)}
                  placeholder="Contoh: ABCD1234"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                <input
                  id="register-terms-agree"
                  type="checkbox"
                  checked={termsAgreed}
                  onChange={(e) => setTermsAgreed(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                />
                <div className="leading-relaxed">
                  <label htmlFor="register-terms-agree" className="cursor-pointer">
                    Saya menyetujui{' '}
                  </label>
                  <button
                    type="button"
                    onClick={() => setPolicyModal('terms')}
                    className="font-semibold text-blue-700 dark:text-blue-400 underline underline-offset-2 hover:text-blue-800 dark:hover:text-blue-300 cursor-pointer"
                  >
                    Syarat &amp; Ketentuan
                  </button>
                  {', '}
                  <button
                    type="button"
                    onClick={() => setPolicyModal('privacy')}
                    className="font-semibold text-blue-700 dark:text-blue-400 underline underline-offset-2 hover:text-blue-800 dark:hover:text-blue-300 cursor-pointer"
                  >
                    Kebijakan Privasi
                  </button>
                  {', dan '}
                  <button
                    type="button"
                    onClick={() => setPolicyModal('antifraud')}
                    className="font-semibold text-blue-700 dark:text-blue-400 underline underline-offset-2 hover:text-blue-800 dark:hover:text-blue-300 cursor-pointer"
                  >
                    aturan anti-fraud
                  </button>
                  <label htmlFor="register-terms-agree" className="cursor-pointer">
                    {' '}Shortlinku.
                  </label>
                </div>
              </div>

              {platformSettings.requireEmailSmtpVerification && (
                <div className="p-3 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-[11px] text-blue-900 dark:text-blue-200 flex items-start gap-2">
                  <Mail className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
                  <span>
                    Setelah mendaftar, tautan aktivasi akun akan dikirim ke email Anda melalui server SMTP platform dan wajib diklik sebelum mengakses dashboard.
                  </span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                {busy ? 'Mendaftarkan...' : 'Daftar Akun Shortlinku'}
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgot} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Email Terdaftar</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                {busy ? 'Mengirim Tautan...' : 'Atur Ulang Kata Sandi'}
              </button>
            </form>
          )}

          {mode === 'reset' && (
            <div className="space-y-4">
              {resetVerifyState === 'verifying' ? (
                <div className="py-6 flex flex-col items-center justify-center gap-2 text-center">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Memverifikasi tautan reset kata sandi Anda...
                  </p>
                </div>
              ) : resetVerifyState === 'invalid' ? (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold">Tautan Tidak Berlaku atau Kedaluwarsa</p>
                      <p>{resetVerifyError || 'Silakan ajukan permintaan reset kata sandi baru.'}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    Kirim Ulang Tautan Reset
                  </button>
                </div>
              ) : (
                <form onSubmit={handleConfirmResetPassword} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Kata Sandi Baru
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={newResetPassword}
                        onChange={(e) => setNewResetPassword(e.target.value)}
                        placeholder="Minimal 8 karakter (huruf & angka)"
                        className="w-full pl-9 pr-10 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 top-2.5 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                        aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {(() => {
                      const st = computePasswordStrength(newResetPassword);
                      return (
                        <div className="mt-2 space-y-1.5">
                          <div className="flex items-center gap-1.5">
                            {[1, 2, 3, 4].map((step) => (
                              <div
                                key={step}
                                className={`h-1.5 flex-1 rounded-full transition-colors ${
                                  st.score >= step ? st.color : 'bg-slate-200 dark:bg-slate-700'
                                }`}
                              />
                            ))}
                            <span className={`text-[11px] font-semibold ml-1 ${st.textColor}`}>
                              {st.label}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Gunakan minimal 8 karakter dengan kombinasi huruf besar/kecil, angka, dan simbol.
                          </p>
                        </div>
                      );
                    })()}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Konfirmasi Kata Sandi Baru
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={confirmResetPassword}
                        onChange={(e) => setConfirmResetPassword(e.target.value)}
                        placeholder="Ulangi kata sandi baru"
                        className="w-full pl-9 pr-10 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        className="absolute right-2.5 top-2.5 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                        aria-label={showConfirmPassword ? 'Sembunyikan konfirmasi sandi' : 'Lihat konfirmasi sandi'}
                      >
                        {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {busy ? 'Menyimpan Kata Sandi...' : 'Simpan Kata Sandi Baru'}
                  </button>
                </form>
              )}
            </div>
          )}

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 text-center text-xs text-slate-600 dark:text-slate-400">
            <div>
              {mode === 'login' ? (
                <>
                  Belum punya akun?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Daftar Sekarang
                  </button>
                </>
              ) : (
                <>
                  Sudah memiliki akun?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Masuk di sini
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
        )}
      </main>

      {policyModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPolicyModal(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[86vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="policy-modal-title"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h2 id="policy-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
                  Kebijakan &amp; Peraturan Platform Shortlinku
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Baca rincian peraturan sebelum membuat dan menggunakan akun Shortlinku.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 pt-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-2 bg-slate-50/70 dark:bg-slate-950/40">
              <button
                type="button"
                onClick={() => setPolicyModal('terms')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                  policyModal === 'terms'
                    ? 'border-blue-700 text-blue-700 dark:text-blue-400'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Syarat &amp; Ketentuan</span>
              </button>
              <button
                type="button"
                onClick={() => setPolicyModal('privacy')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                  policyModal === 'privacy'
                    ? 'border-blue-700 text-blue-700 dark:text-blue-400'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <LockKeyhole className="w-3.5 h-3.5" />
                <span>Kebijakan Privasi</span>
              </button>
              <button
                type="button"
                onClick={() => setPolicyModal('antifraud')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                  policyModal === 'antifraud'
                    ? 'border-blue-700 text-blue-700 dark:text-blue-400'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Aturan Anti-Fraud</span>
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs sm:text-[13px] text-slate-700 dark:text-slate-300 leading-relaxed">
              {policyModal === 'terms' && (
                <>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    1. Syarat &amp; Ketentuan Penggunaan Shortlinku
                  </h3>
                  <ul className="list-disc pl-5 space-y-2">
                    <li>
                      <strong>Kelayakan Akun:</strong> Pengguna wajib mendaftarkan identitas yang akurat (nama lengkap, email aktif, nomor telepon, dan negara domisili) serta menjaga kerahasiaan kredensial login.
                    </li>
                    <li>
                      <strong>Kewajiban Publisher:</strong> Tautan yang diperpendek atau Direct Link tidak boleh mengarah ke konten malware, phishing, penipuan, perjudian ilegal, pornografi, kekerasan, atau pelanggaran hak cipta.
                    </li>
                    <li>
                      <strong>Kewajiban Advertiser:</strong> Materi iklan dan landing page kampanye harus mematuhi norma hukum yang berlaku, tidak menyesatkan pengunjung, serta bebas dari script berbahaya atau redirect paksa.
                    </li>
                    <li>
                      <strong>Pembayaran &amp; Pencairan Saldo (Withdraw):</strong> Saldo Publisher dihitung berdasarkan klik valid dan tarif CPM/CPC negara pengunjung. Penarikan dana tunduk pada batas minimum platform, kelengkapan verifikasi identitas (KYC), dan jadwal pembayaran resmi.
                    </li>
                    <li>
                      <strong>Penegakan Kebijakan:</strong> Shortlinku berhak menonaktifkan tautan melanggar, menahan komisi yang berasal dari trafik tidak valid, atau menangguhkan akun yang melanggar ketentuan layanan.
                    </li>
                  </ul>
                </>
              )}

              {policyModal === 'privacy' && (
                <>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    2. Kebijakan Privasi &amp; Perlindungan Data
                  </h3>
                  <ul className="list-disc pl-5 space-y-2">
                    <li>
                      <strong>Data yang Dikumpulkan:</strong> Kami menyimpan data profil akun (nama, username, email, nomor telepon, negara), data analitik klik (negara, perangkat, browser, waktu kunjungan, dan IP yang disamarkan/divalidasi untuk keamanan), serta data rekening/pembayaran untuk pencairan dana.
                    </li>
                    <li>
                      <strong>Dokumen Verifikasi Identitas (KYC):</strong> Foto kartu identitas dan swafoto wajah yang diunggah Publisher hanya digunakan secara terbatas untuk proses verifikasi keaslian akun dan pencegahan penipuan payout.
                    </li>
                    <li>
                      <strong>Penggunaan &amp; Penyimpanan Data:</strong> Seluruh data akun dilindungi melalui autentikasi aman dan aturan akses basis data berlapis. Kami tidak memperjualbelikan data pribadi pengguna kepada pihak ketiga mana pun.
                    </li>
                    <li>
                      <strong>Hak Pengguna:</strong> Anda dapat memperbarui profil, mengatur preferensi notifikasi, atau mengajukan penghapusan akun beserta data terkait melalui menu Pengaturan di dasbor masing-masing.
                    </li>
                  </ul>
                </>
              )}

              {policyModal === 'antifraud' && (
                <>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    3. Aturan Anti-Fraud &amp; Integritas Trafik
                  </h3>
                  <ul className="list-disc pl-5 space-y-2">
                    <li>
                      <strong>Larangan Trafik Bot &amp; Otomatisasi:</strong> Dilarang keras menggunakan bot, headless browser, script auto-clicker, traffic exchange otomatis, atau proxy/VPN massal untuk memanipulasi jumlah klik dan tayangan iklan.
                    </li>
                    <li>
                      <strong>Larangan Self-Click &amp; Incentivized Abuse:</strong> Publisher dilarang mengklik tautannya sendiri secara berulang atau memaksa pengunjung mengeklik iklan dengan iming-iming palsu.
                    </li>
                    <li>
                      <strong>Pemfilteran Real-Time:</strong> Sistem anti-fraud Shortlinku mendeteksi pola IP duplikat, anomali User-Agent, kecepatan klik tidak wajar, dan asal rujukan mencurigakan secara otomatis. Klik terindikasi fraud tidak dihitung ke dalam pendapatan.
                    </li>
                    <li>
                      <strong>Sanksi Pelanggaran:</strong> Akun yang melewati ambang batas pelanggaran fraud dapat dikenai pemotongan saldo tidak valid, pembatasan fitur tautan, penangguhan sementara (suspend), hingga penutupan akun permanen.
                    </li>
                  </ul>
                </>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => {
                  setTermsAgreed(true);
                  setPolicyModal(null);
                }}
                className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold cursor-pointer"
              >
                Saya Mengerti &amp; Setuju
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
