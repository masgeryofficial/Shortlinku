import React, { useState, useEffect } from 'react';
import {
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
  Sun,
  Moon,
  RefreshCw,
} from 'lucide-react';
import { confirmPasswordReset, verifyPasswordResetCode } from 'firebase/auth';
import { auth, googleOAuthClientId } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/CurrencyContext';
import { LanguageMenu } from './LanguageMenu';
import { useTheme } from '../context/ThemeContext';
import { ALL_COUNTRIES } from '../lib/countries';
import { formatAuthErrorMessage, isRetryableAuthSyncError } from '../lib/authErrors';
import { checkUsernameAvailable } from '../lib/dbService';
import {
  resolveRegistrationValidationPolicy,
  validateEmailInput,
  validateFullNameInput,
  validatePhoneInput,
  validateRegistrationFields,
  validateUsernameInput,
} from '../lib/registrationValidation';
import firebaseConfig from '../../firebase-applet-config.json';

interface AuthPagesProps {
  initialMode: 'login' | 'register' | 'forgot' | 'reset' | 'reset-success';
  referralCode?: string;
  canViewResetSuccess?: boolean;
  onPasswordResetSuccess?: () => void;
  onSuccess: (info?: { role: string; isAdmin: boolean; restricted?: any; needsProfileCompletion?: boolean }) => void;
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
  const {
    signInWithGoogle,
    loginWithEmail,
    registerWithEmail,
    sendResetEmail,
    detectedGeo,
    platformSettings,
    firebaseUser,
    profileSyncError,
    profileSyncBusy,
    retryProfileSync,
    clearProfileSyncError,
    logout,
  } = useAuth();
  const { currency, setCurrency, hasExplicitPreference } = useCurrency();
  const { theme, toggleTheme } = useTheme();
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset' | 'reset-success'>(initialMode);
  const [localResetConfirmed, setLocalResetConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [authAction, setAuthAction] = useState<'google' | 'submit' | null>(null);
  const submitLockRef = React.useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [lastErrorRetryable, setLastErrorRetryable] = useState(false);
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
  const [regTouched, setRegTouched] = useState<{
    fullName?: boolean;
    username?: boolean;
    email?: boolean;
    phone?: boolean;
  }>({});
  const [usernameCheck, setUsernameCheck] = useState<{
    state: 'idle' | 'checking' | 'available' | 'taken' | 'invalid';
    message?: string;
  }>({ state: 'idle' });
  const [smtpNoticeDismissed, setSmtpNoticeDismissed] = useState(false);

  const allowedRegistrationRoles = React.useMemo<Array<'publisher' | 'advertiser' | 'both'>>(() => {
    const raw = platformSettings.allowedRegistrationRoles;
    if (!Array.isArray(raw) || raw.length === 0) return ['publisher', 'advertiser', 'both'];
    const filtered = raw.filter((r): r is 'publisher' | 'advertiser' | 'both' =>
      r === 'publisher' || r === 'advertiser' || r === 'both'
    );
    return filtered.length > 0 ? filtered : ['publisher', 'advertiser', 'both'];
  }, [platformSettings.allowedRegistrationRoles]);

  const minPasswordLen = Math.max(6, Math.min(64, Number(platformSettings.passwordMinLength ?? 8) || 8));
  const requirePasswordUppercase = Boolean(platformSettings.passwordRequireUppercase);
  const requirePasswordNumber = platformSettings.passwordRequireNumber !== false;
  const requirePasswordSymbol = Boolean(platformSettings.passwordRequireSymbol);

  React.useEffect(() => {
    if (!allowedRegistrationRoles.includes(role)) {
      setRole(allowedRegistrationRoles[0]);
    }
  }, [allowedRegistrationRoles, role]);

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
    setLastErrorRetryable(false);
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
    setLastErrorRetryable(false);
    if (!firebaseUser) clearProfileSyncError();
    setInfo(null);
    setNeedsEmailProviderHint(false);
    setRegTouched({});
    setUsernameCheck({ state: 'idle' });
    onNavigate(m);
  };

  const handleRetryProfileSync = async () => {
    if (profileSyncBusy || busy) return;
    setError(null);
    const res = await retryProfileSync();
    if (res) {
      setLastErrorRetryable(false);
      onNotify?.('success', 'Sinkronisasi profil akun berhasil.');
      onSuccess(res);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined' || !googleOAuthClientId) return;
    const g = (window as any).google?.accounts?.id;
    if (!g) return;
    try {
      g.initialize({
        client_id: googleOAuthClientId,
        callback: async (resp: any) => {
          if (!resp?.credential || submitLockRef.current || busy) return;
          const googleMode: 'login' | 'register' = mode === 'register' ? 'register' : 'login';
          submitLockRef.current = true;
          setBusy(true);
          setAuthAction('google');
          setError(null);
          try {
            const res = await signInWithGoogle(refInput.trim() || undefined, googleMode, resp.credential);
            onSuccess(res);
          } catch (err: any) {
            setLastErrorRetryable(isRetryableAuthSyncError(err));
            setError(formatAuthErrorMessage(err, 'google'));
          } finally {
            submitLockRef.current = false;
            setAuthAction(null);
            setBusy(false);
          }
        },
        auto_select: false,
        cancel_on_tap_outside: true,
      });
      g.prompt();
    } catch {
      // Safe no-op if blocked or unsupported
    }
  }, [mode, refInput, busy, onSuccess, signInWithGoogle]);

  const handleGoogle = async () => {
    if (submitLockRef.current || busy) return;
    const googleMode: 'login' | 'register' = mode === 'register' ? 'register' : 'login';
    if (googleMode === 'register' && platformSettings.authGoogleRegisterEnabled === false) {
      setError('Pendaftaran akun baru menggunakan Google sedang dinonaktifkan oleh administrator.');
      return;
    }
    if (googleMode === 'login' && platformSettings.authGoogleLoginEnabled === false) {
      setError('Login menggunakan Google sedang dinonaktifkan oleh administrator.');
      return;
    }
    submitLockRef.current = true;
    setBusy(true);
    setAuthAction('google');
    setError(null);
    setLastErrorRetryable(false);
    setNeedsEmailProviderHint(false);
    try {
      const res = await signInWithGoogle(refInput.trim() || undefined, googleMode);
      onSuccess(res);
    } catch (err: any) {
      setLastErrorRetryable(isRetryableAuthSyncError(err));
      setError(formatAuthErrorMessage(err, 'google'));
    } finally {
      submitLockRef.current = false;
      setAuthAction(null);
      setBusy(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || busy) return;
    const cleanIdentifier = email.trim();
    if (!cleanIdentifier || cleanIdentifier.length > 254) {
      setError('Username atau email tidak valid.');
      return;
    }
    if (!password) {
      setError('Kata sandi wajib diisi.');
      return;
    }
    submitLockRef.current = true;
    setBusy(true);
    setAuthAction('submit');
    setError(null);
    setLastErrorRetryable(false);
    setNeedsEmailProviderHint(false);
    try {
      const res = await loginWithEmail(cleanIdentifier, password);
      onSuccess(res);
    } catch (err: any) {
      if (err?.code === 'auth/operation-not-allowed') {
        setNeedsEmailProviderHint(true);
      }
      setLastErrorRetryable(isRetryableAuthSyncError(err));
      setError(formatAuthErrorMessage(err, 'login'));
    } finally {
      submitLockRef.current = false;
      setAuthAction(null);
      setBusy(false);
    }
  };

  const regPolicy = React.useMemo(
    () => resolveRegistrationValidationPolicy(platformSettings),
    [platformSettings]
  );

  const regFullNameValidation = React.useMemo(
    () => validateFullNameInput(fullName, regPolicy),
    [fullName, regPolicy]
  );
  const regUsernameValidation = React.useMemo(
    () => validateUsernameInput(username, regPolicy),
    [username, regPolicy]
  );
  const regEmailValidation = React.useMemo(
    () => validateEmailInput(email, regPolicy),
    [email, regPolicy]
  );
  const regPhoneValidation = React.useMemo(
    () => validatePhoneInput(phone, regPolicy),
    [phone, regPolicy]
  );

  React.useEffect(() => {
    if (mode !== 'register') return;
    const clean = username.trim();
    if (!clean) {
      setUsernameCheck({ state: 'idle' });
      return;
    }
    if (!regUsernameValidation.valid) {
      setUsernameCheck({
        state: 'invalid',
        message: regUsernameValidation.error,
      });
      return;
    }
    let active = true;
    setUsernameCheck({ state: 'checking', message: 'Memeriksa ketersediaan username...' });
    const timer = window.setTimeout(() => {
      checkUsernameAvailable(clean)
        .then((res) => {
          if (!active) return;
          if (!res.valid) {
            setUsernameCheck({ state: 'invalid', message: res.message || regUsernameValidation.error });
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
  }, [mode, username, regUsernameValidation, regPolicy.errUsernameTaken]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || busy) return;
    setError(null);
    setNeedsEmailProviderHint(false);
    setRegTouched({ fullName: true, username: true, email: true, phone: true });

    const validation = validateRegistrationFields(
      { fullName, username, email, phone, checkEmail: true },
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
    if (password.length < minPasswordLen) {
      setError(`Kata sandi minimal ${minPasswordLen} karakter.`);
      return;
    }
    if (requirePasswordUppercase && !/[A-Z]/.test(password)) {
      setError('Kata sandi wajib mengandung minimal 1 huruf kapital (A-Z).');
      return;
    }
    if (requirePasswordNumber && !/[0-9]/.test(password)) {
      setError('Kata sandi wajib mengandung minimal 1 angka (0-9).');
      return;
    }
    if (requirePasswordSymbol && !/[^A-Za-z0-9]/.test(password)) {
      setError('Kata sandi wajib mengandung minimal 1 simbol khusus (mis. !@#$).');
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
    setAuthAction('submit');
    setLastErrorRetryable(false);
    try {
      const res = await registerWithEmail({
        fullName: validation.cleanFullName,
        username: validation.cleanUsername,
        email: validation.cleanEmail,
        password,
        phone: validation.cleanPhone,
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
      setLastErrorRetryable(isRetryableAuthSyncError(err));
      setError(formatAuthErrorMessage(err, 'register'));
    } finally {
      submitLockRef.current = false;
      setAuthAction(null);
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
    setAuthAction('submit');
    setError(null);
    setInfo(null);
    try {
      await sendResetEmail(cleanEmail);
      setInfo('Tautan reset kata sandi telah dikirim ke email Anda.');
    } catch (err: any) {
      setError(formatAuthErrorMessage(err, 'reset'));
    } finally {
      submitLockRef.current = false;
      setAuthAction(null);
      setBusy(false);
    }
  };

  const computePasswordStrength = (pw: string) => {
    let score = 0;
    if (pw.length >= 8) score += 1;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
    if (/[0-9]/.test(pw)) score += 1;
    if (/[^A-Za-z0-9]/.test(pw)) score += 1;
    if (!pw) return { score: 0, label: 'Belum diisi', color: 'bg-slate-200 dark:bg-slate-700', textColor: 'text-slate-500 dark:text-slate-300' };
    if (score <= 1) return { score: 1, label: 'Lemah', color: 'bg-red-500', textColor: 'text-red-600 dark:text-red-400' };
    if (score === 2) return { score: 2, label: 'Sedang', color: 'bg-amber-500', textColor: 'text-amber-600 dark:text-amber-400' };
    if (score === 3) return { score: 3, label: 'Kuat', color: 'bg-[#2563EB]', textColor: 'text-[#1D4ED8] dark:text-[#60A5FA]' };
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

  const loginIdentifier = email.trim();
  const isLoginIdentifierValid =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginIdentifier) ||
    /^[a-zA-Z0-9_.-]{3,32}$/.test(loginIdentifier);

  const isLoginFormValid =
    isLoginIdentifierValid && password.length > 0;

  const isRegisterPasswordCompliant =
    password.length >= minPasswordLen &&
    (!requirePasswordUppercase || /[A-Z]/.test(password)) &&
    (!requirePasswordNumber || /[0-9]/.test(password)) &&
    (!requirePasswordSymbol || /[^A-Za-z0-9]/.test(password));

  const isRegisterFormValid =
    regFullNameValidation.valid &&
    regUsernameValidation.valid &&
    usernameCheck.state !== 'taken' &&
    usernameCheck.state !== 'invalid' &&
    regEmailValidation.valid &&
    regPhoneValidation.valid &&
    isRegisterPasswordCompliant &&
    password === confirmPassword &&
    termsAgreed;

  const isForgotFormValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const isResetFormValid =
    newResetPassword.length >= 8 &&
    /[A-Za-z]/.test(newResetPassword) &&
    /[0-9]/.test(newResetPassword) &&
    newResetPassword === confirmResetPassword;

  const authInputClass =
    'w-full min-h-[48px] py-3 border border-[#DCE3F2] dark:border-slate-600 bg-slate-50 dark:bg-[#1E293B] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-400 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-violet-500/30 dark:focus:ring-violet-400/30 focus:border-violet-500 dark:focus:border-violet-400';

  const authPrimaryButtonClass =
    'w-full min-h-[50px] py-3 px-4 inline-flex items-center justify-center gap-2 border border-transparent bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-600 hover:from-violet-700 hover:via-indigo-700 hover:to-blue-700 active:scale-[0.99] text-white text-sm font-bold tracking-wide rounded-2xl shadow-lg shadow-indigo-600/20 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111B32] disabled:from-slate-400 disabled:via-slate-400 disabled:to-slate-500 disabled:text-white disabled:border-transparent disabled:shadow-none dark:disabled:from-slate-600 dark:disabled:via-slate-600 dark:disabled:to-slate-700 disabled:active:scale-100 disabled:cursor-not-allowed';

  const googleLoginEnabled = platformSettings.authGoogleLoginEnabled !== false;
  const googleRegisterEnabled = platformSettings.authGoogleRegisterEnabled !== false;
  const emailLoginEnabled = platformSettings.authEmailLoginEnabled !== false;
  const emailRegisterEnabled = platformSettings.authEmailRegisterEnabled !== false;

  const isGoogleAllowedForMode =
    mode === 'login' ? googleLoginEnabled : mode === 'register' ? googleRegisterEnabled : false;
  const isEmailAllowedForMode =
    mode === 'login' ? emailLoginEnabled : mode === 'register' ? emailRegisterEnabled : true;
  const anyLoginMethodEnabled = googleLoginEnabled || emailLoginEnabled;
  const anyRegisterMethodEnabled = googleRegisterEnabled || emailRegisterEnabled;
  const allAuthDisabledOnActiveMode =
    (mode === 'login' && !anyLoginMethodEnabled) ||
    (mode === 'register' && !anyRegisterMethodEnabled);

  return (
    <div
      data-sl-preserve-bg="true"
      className="relative isolate min-h-screen bg-gradient-to-br from-[#EEF2FF] via-white to-[#F3E8FF] dark:from-[#080B1F] dark:via-[#11102B] dark:to-[#071A32] text-slate-900 dark:text-slate-100 flex flex-col overflow-x-clip transition-colors duration-200"
    >


      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-28 left-1/2 h-72 w-[min(900px,120vw)] -translate-x-1/2 rounded-[50%] bg-gradient-to-r from-blue-300/45 via-indigo-300/40 to-violet-300/45 blur-3xl dark:from-blue-700/20 dark:via-indigo-700/20 dark:to-violet-700/20" />
        <div className="absolute -bottom-32 -left-24 h-72 w-3/4 rounded-[50%] bg-gradient-to-r from-indigo-300/35 to-blue-200/25 blur-3xl dark:from-indigo-800/20 dark:to-blue-800/15" />
        <div className="absolute -bottom-36 -right-24 h-72 w-3/4 rounded-[50%] bg-gradient-to-l from-violet-300/35 to-blue-200/25 blur-3xl dark:from-violet-800/20 dark:to-blue-800/15" />
      </div>
      <main className="relative z-10 flex-1 flex items-center justify-center px-3 py-7 sm:px-4 sm:py-12">
        {mode === 'reset-success' && isResetSuccessAuthorized ? (
          <div
            data-testid="password-reset-success-card"
            data-sl-preserve-bg="true"
            className="w-full max-w-md bg-white dark:bg-[#0F172A] border border-[#E5E7EB] dark:border-[#334155] rounded-2xl p-6 sm:p-8 text-center space-y-6 shadow-sm dark:shadow-[0_18px_42px_-12px_rgba(0,0,0,0.65)]"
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

            <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/40 p-3.5 text-left flex items-start gap-2.5">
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
              data-sl-preserve-bg="true"
              onClick={() => switchMode('login')}
              className={authPrimaryButtonClass}
            >
              Masuk ke Akun Saya
            </button>
          </div>
        ) : (
        <div
          data-sl-preserve-bg="true"
          className="w-full max-w-md sm:max-w-lg bg-white/95 dark:bg-[#111B32]/95 backdrop-blur-xl border border-white/90 dark:border-white/10 rounded-[28px] sm:rounded-[32px] p-5 sm:p-9 space-y-5 sm:space-y-6 shadow-[0_24px_70px_-24px_rgba(79,70,229,0.28)] dark:shadow-black/40"
        >
          <div className="flex flex-col items-center text-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('landing')}
              aria-label="Kembali ke Beranda Shortlinku"
              title="Kembali ke Beranda"
              className="inline-flex items-center justify-center rounded-xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <img src="/email-assets/shortlinku-logo.png" alt="Shortlinku" width="76" height="76" className="w-[68px] h-[68px] sm:w-[76px] sm:h-[76px] object-contain mb-1" />
            </button>
            <div className="space-y-1">
              <div className="text-2xl sm:text-3xl font-extrabold tracking-tight bg-gradient-to-r from-blue-700 via-indigo-600 to-violet-600 dark:from-blue-300 dark:via-indigo-300 dark:to-violet-300 bg-clip-text text-transparent">
                Shortlinku
              </div>
              <p className="text-[11px] sm:text-xs font-medium tracking-[0.16em] text-slate-500 dark:text-slate-400">
                Shorten <span className="text-indigo-500">•</span> Share <span className="text-violet-500">•</span> Earn
              </p>
            </div>
            <div className="space-y-1.5">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              {mode === 'login'
                ? 'Masuk ke Shortlinku'
                : mode === 'register'
                ? 'Buat Akun Baru'
                : mode === 'reset'
                ? 'Buat Kata Sandi Baru'
                : 'Reset Kata Sandi'}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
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
          </div>

          {(error || profileSyncError?.message) && (
            <div
              role="alert"
              data-testid="auth-error-banner"
              className="p-3.5 rounded-xl border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/50 text-xs text-red-800 dark:text-red-200 space-y-2.5"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{error || profileSyncError?.message}</span>
              </div>
              {firebaseUser && (lastErrorRetryable || profileSyncError?.retryable) && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5 pl-6">
                  <button
                    type="button"
                    data-testid="retry-profile-sync-btn"
                    disabled={profileSyncBusy || busy}
                    onClick={handleRetryProfileSync}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {profileSyncBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{profileSyncBusy ? 'Menyinkronkan...' : 'Coba Lagi'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={profileSyncBusy || busy}
                    onClick={() => {
                      setError(null);
                      setLastErrorRetryable(false);
                      void logout();
                    }}
                    className="inline-flex items-center px-2.5 py-1.5 rounded-lg border border-red-300 dark:border-red-700/80 bg-white/80 dark:bg-[#1E293B] text-red-800 dark:text-red-200 hover:bg-red-100/70 dark:hover:bg-[#273549] text-xs font-medium transition-colors cursor-pointer"
                  >
                    Keluar Akun
                  </button>
                </div>
              )}
              {needsEmailProviderHint && (
                <a
                  href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block font-semibold underline text-red-900 dark:text-red-300"
                >
                  Aktifkan Email/Password di Firebase Console
                </a>
              )}
            </div>
          )}

          {info && (
            <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/50 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>{info}</span>
            </div>
          )}

          {allAuthDisabledOnActiveMode && (
            <div
              role="status"
              data-testid="auth-methods-disabled-notice"
              className="p-4 sm:p-5 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/90 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1 text-xs sm:text-sm leading-relaxed">
                  <p className="font-semibold">
                    Metode autentikasi sementara tidak tersedia. Silakan hubungi administrator.
                  </p>
                  <p className="text-xs text-amber-900/80 dark:text-amber-200/85">
                    {mode === 'login'
                      ? 'Akses masuk pengguna sedang dinonaktifkan sementara oleh pengelola platform.'
                      : 'Pendaftaran akun baru sedang ditutup sementara oleh pengelola platform.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('contact')}
                className="inline-flex items-center justify-center px-3.5 py-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#1E293B] text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-[#273549] cursor-pointer transition-colors"
              >
                Hubungi Administrator
              </button>
            </div>
          )}

          {(mode === 'login' || mode === 'register') && isGoogleAllowedForMode && (
            <>
              <button
                type="button"
                data-sl-preserve-bg="true"
                disabled={busy}
                onClick={handleGoogle}
                className="w-full min-h-[50px] flex items-center justify-center gap-3 px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-[#1E293B] hover:bg-slate-50 dark:hover:bg-[#273549] active:scale-[0.99] text-sm font-semibold text-slate-800 dark:text-white shadow-md shadow-slate-900/5 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111B32] disabled:opacity-65 disabled:cursor-not-allowed disabled:active:scale-100"
              >
                {authAction === 'google' && busy ? (
                  <Loader2 className="w-[18px] h-[18px] animate-spin shrink-0 text-slate-600 dark:text-white" aria-hidden="true" />
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
                    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                    <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                  </svg>
                )}
                <span>{authAction === 'google' && busy ? 'Menghubungkan ke Google...' : 'Lanjutkan dengan Google'}</span>
              </button>

              {isEmailAllowedForMode && (
                <div className="relative flex items-center py-0.5">
                  <div className="flex-grow border-t border-[#E5E7EB] dark:border-[#334155]" />
                  <span className="shrink-0 mx-3 text-xs font-medium text-slate-500 dark:text-slate-300">
                    atau gunakan email
                  </span>
                  <div className="flex-grow border-t border-[#E5E7EB] dark:border-[#334155]" />
                </div>
              )}
            </>
          )}

          {mode === 'login' && emailLoginEnabled && (
            <form onSubmit={handleEmailLogin} className="space-y-4">
              <div>
                <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Username atau email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 dark:text-slate-300 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    id="login-email"
                    data-sl-preserve-bg="true"
                    type="text"
                    autoComplete="username"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Masukkan username atau email"
                    className={`${authInputClass} pl-10 pr-3.5`}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Kata Sandi
                  </label>
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-xs font-semibold text-[#1D4ED8] dark:text-[#60A5FA] hover:text-[#1E40AF] dark:hover:text-[#93C5FD] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Lupa kata sandi?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 dark:text-slate-300 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    id="login-password"
                    data-sl-preserve-bg="true"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi"
                    className={`${authInputClass} pl-10 pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/60 cursor-pointer"
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                data-sl-preserve-bg="true"
                disabled={busy || !isLoginFormValid}
                className={authPrimaryButtonClass}
              >
                {authAction === 'submit' && busy && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
                <span>{authAction === 'submit' && busy ? 'Memproses...' : 'Masuk ke Akun'}</span>
              </button>
            </form>
          )}

          {mode === 'register' && emailRegisterEnabled && (
            <form onSubmit={handleRegister} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="register-fullname" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    Nama Lengkap
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 dark:text-slate-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input
                      id="register-fullname"
                      data-sl-preserve-bg="true"
                      type="text"
                      autoComplete="name"
                      required={regPolicy.fullNameValidationEnabled}
                      value={fullName}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        if (!regTouched.fullName) setRegTouched((p) => ({ ...p, fullName: true }));
                      }}
                      onBlur={() => setRegTouched((p) => ({ ...p, fullName: true }))}
                      placeholder="Budi Santoso"
                      className={`${authInputClass} pl-9 pr-3`}
                    />
                  </div>
                  {(regTouched.fullName || fullName.length > 0) && !regFullNameValidation.valid && (
                    <p data-testid="register-fullname-error" className="text-[11px] mt-1 font-medium text-red-600 dark:text-red-400">
                      {regFullNameValidation.error}
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="register-username" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    Username
                  </label>
                  <input
                    id="register-username"
                    data-sl-preserve-bg="true"
                    type="text"
                    autoComplete="username"
                    required
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (!regTouched.username) setRegTouched((p) => ({ ...p, username: true }));
                    }}
                    onBlur={() => setRegTouched((p) => ({ ...p, username: true }))}
                    placeholder="budisantoso"
                    className={`${authInputClass} px-3.5`}
                  />
                  {((regTouched.username || username.length > 0) && !regUsernameValidation.valid) ? (
                    <p data-testid="register-username-error" className="text-[11px] mt-1 font-medium text-red-600 dark:text-red-400">
                      {regUsernameValidation.error}
                    </p>
                  ) : usernameCheck.state !== 'idle' && (
                    <p
                      data-testid="register-username-status"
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

              <div>
                <label htmlFor="register-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 dark:text-slate-300 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    id="register-email"
                    data-sl-preserve-bg="true"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (!regTouched.email) setRegTouched((p) => ({ ...p, email: true }));
                    }}
                    onBlur={() => setRegTouched((p) => ({ ...p, email: true }))}
                    placeholder="nama@email.com"
                    className={`${authInputClass} pl-10 pr-3.5`}
                  />
                </div>
                {(regTouched.email || email.length > 0) && !regEmailValidation.valid && (
                  <p data-testid="register-email-error" className="text-[11px] mt-1 font-medium text-red-600 dark:text-red-400">
                    {regEmailValidation.error}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="register-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    Nomor Telepon {!regPolicy.phoneRequired && <span className="text-slate-400 font-normal">(Opsional)</span>}
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 dark:text-slate-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input
                      id="register-phone"
                      data-sl-preserve-bg="true"
                      type="tel"
                      autoComplete="tel"
                      required={regPolicy.phoneRequired}
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        if (!regTouched.phone) setRegTouched((p) => ({ ...p, phone: true }));
                      }}
                      onBlur={() => setRegTouched((p) => ({ ...p, phone: true }))}
                      placeholder="+62812... atau 0812..."
                      className={`${authInputClass} pl-9 pr-3`}
                    />
                  </div>
                  {(regTouched.phone || phone.length > 0) && !regPhoneValidation.valid && (
                    <p data-testid="register-phone-error" className="text-[11px] mt-1 font-medium text-red-600 dark:text-red-400">
                      {regPhoneValidation.error}
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="register-country" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    Negara
                  </label>
                  <div className="relative">
                    <Globe className="w-4 h-4 text-slate-400 dark:text-slate-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <select
                      id="register-country"
                      data-sl-preserve-bg="true"
                      value={country}
                      onChange={(e) => {
                        setCountryTouched(true);
                        setCountry(e.target.value);
                      }}
                      className={`notranslate ${authInputClass} pl-9 pr-3`}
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
                  className={`grid gap-1.5 p-1 bg-slate-100 dark:bg-[#1E293B] border border-[#E5E7EB] dark:border-[#334155] rounded-xl ${
                    allowedRegistrationRoles.length === 1
                      ? 'grid-cols-1'
                      : allowedRegistrationRoles.length === 2
                      ? 'grid-cols-2'
                      : 'grid-cols-3'
                  }`}
                >
                  {allowedRegistrationRoles.includes('publisher') && (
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
                  )}
                  {allowedRegistrationRoles.includes('advertiser') && (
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
                  )}
                  {allowedRegistrationRoles.includes('both') && (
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
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-300 mt-1.5">
                  {role === 'publisher' && 'Monetisasi website, ad unit, dan short link.'}
                  {role === 'advertiser' && 'Pasang kampanye iklan di jaringan publisher.'}
                  {role === 'both' && 'Akses penuh Publisher & Advertiser dalam satu akun terintegrasi.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="register-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    Kata Sandi
                  </label>
                  <div className="relative">
                    <input
                      id="register-password"
                      data-sl-preserve-bg="true"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={`Min. ${minPasswordLen} karakter`}
                      className={`${authInputClass} pl-3.5 pr-9`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label htmlFor="register-confirm-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    Konfirmasi Sandi
                  </label>
                  <div className="relative">
                    <input
                      id="register-confirm-password"
                      data-sl-preserve-bg="true"
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Ulangi sandi"
                      className={`${authInputClass} pl-3.5 pr-9`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((v) => !v)}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                      aria-label={showConfirmPassword ? 'Sembunyikan konfirmasi sandi' : 'Lihat konfirmasi sandi'}
                    >
                      {showConfirmPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              {confirmPassword.length > 0 && password !== confirmPassword && (
                <p className="text-[11px] font-medium text-red-600 dark:text-red-400">
                  Konfirmasi kata sandi tidak cocok dengan kata sandi di atas.
                </p>
              )}
              {(minPasswordLen > 6 || requirePasswordUppercase || requirePasswordNumber || requirePasswordSymbol) && (
                <p className="text-[11px] text-slate-500 dark:text-slate-300">
                  Syarat sandi: min. {minPasswordLen} karakter
                  {requirePasswordUppercase ? ', 1 huruf kapital' : ''}
                  {requirePasswordNumber ? ', 1 angka' : ''}
                  {requirePasswordSymbol ? ', 1 simbol khusus' : ''}.
                </p>
              )}

              <div>
                <label htmlFor="register-referral" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Kode Referral (Opsional)
                </label>
                <input
                  id="register-referral"
                  data-sl-preserve-bg="true"
                  type="text"
                  value={refInput}
                  onChange={(e) => setRefInput(e.target.value)}
                  placeholder="Contoh: ABCD1234"
                  className={`${authInputClass} px-3.5 font-mono`}
                />
              </div>

              <div className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                <input
                  id="register-terms-agree"
                  type="checkbox"
                  checked={termsAgreed}
                  onChange={(e) => setTermsAgreed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-600 accent-blue-600 cursor-pointer shrink-0"
                />
                <div className="leading-relaxed">
                  <label htmlFor="register-terms-agree" className="cursor-pointer">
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
                  <label htmlFor="register-terms-agree" className="cursor-pointer">
                    {' '}Shortlinku.
                  </label>
                </div>
              </div>

              {platformSettings.requireEmailSmtpVerification && !smtpNoticeDismissed && (
                <div
                  role="status"
                  className="relative pl-3.5 pr-10 py-3 rounded-xl border border-blue-200 dark:border-blue-800/80 bg-blue-50/80 dark:bg-blue-950/50 text-[11px] sm:text-xs text-blue-900 dark:text-blue-100 flex items-start gap-2.5 leading-relaxed"
                >
                  <Mail className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#60A5FA] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Setelah mendaftar, tautan aktivasi akun akan dikirim ke email Anda melalui server SMTP platform dan wajib diklik sebelum mengakses dashboard.
                  </span>
                  <button
                    type="button"
                    onClick={() => setSmtpNoticeDismissed(true)}
                    aria-label="Tutup pemberitahuan"
                    title="Tutup"
                    className="absolute top-2 right-2 w-7 h-7 inline-flex items-center justify-center rounded-lg text-blue-800/80 dark:text-blue-200/85 hover:text-blue-950 dark:hover:text-white hover:bg-blue-200/60 dark:hover:bg-blue-800/60 active:bg-blue-200 dark:active:bg-blue-800/80 active:scale-90 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}

              <button
                type="submit"
                data-sl-preserve-bg="true"
                disabled={busy || !isRegisterFormValid}
                className={authPrimaryButtonClass}
              >
                {authAction === 'submit' && busy && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
                <span>{authAction === 'submit' && busy ? 'Mendaftarkan...' : 'Daftar Akun Shortlinku'}</span>
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgot} className="space-y-4">
              <div>
                <label htmlFor="forgot-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Email Terdaftar
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 dark:text-slate-300 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    id="forgot-email"
                    data-sl-preserve-bg="true"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@email.com"
                    className={`${authInputClass} pl-10 pr-3.5`}
                  />
                </div>
              </div>
              <button
                type="submit"
                data-sl-preserve-bg="true"
                disabled={busy || !isForgotFormValid}
                className={authPrimaryButtonClass}
              >
                {authAction === 'submit' && busy && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
                <span>{authAction === 'submit' && busy ? 'Mengirim Tautan...' : 'Atur Ulang Kata Sandi'}</span>
              </button>
            </form>
          )}

          {mode === 'reset' && (
            <div className="space-y-4">
              {resetVerifyState === 'verifying' ? (
                <div className="py-6 flex flex-col items-center justify-center gap-2 text-center">
                  <Loader2 className="w-6 h-6 animate-spin text-[#1D4ED8] dark:text-[#60A5FA]" />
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
                    data-sl-preserve-bg="true"
                    onClick={() => switchMode('forgot')}
                    className={authPrimaryButtonClass}
                  >
                    Kirim Ulang Tautan Reset
                  </button>
                </div>
              ) : (
                <form onSubmit={handleConfirmResetPassword} className="space-y-4">
                  <div>
                    <label htmlFor="reset-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                      Kata Sandi Baru
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 dark:text-slate-300 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                      <input
                        id="reset-password"
                        data-sl-preserve-bg="true"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={newResetPassword}
                        onChange={(e) => setNewResetPassword(e.target.value)}
                        placeholder="Minimal 8 karakter (huruf & angka)"
                        className={`${authInputClass} pl-10 pr-10`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white cursor-pointer"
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
                          <p className="text-[11px] text-slate-500 dark:text-slate-300">
                            Gunakan minimal 8 karakter dengan kombinasi huruf besar/kecil, angka, dan simbol.
                          </p>
                        </div>
                      );
                    })()}
                  </div>

                  <div>
                    <label htmlFor="reset-confirm-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                      Konfirmasi Kata Sandi Baru
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 dark:text-slate-300 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                      <input
                        id="reset-confirm-password"
                        data-sl-preserve-bg="true"
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={confirmResetPassword}
                        onChange={(e) => setConfirmResetPassword(e.target.value)}
                        placeholder="Ulangi kata sandi baru"
                        className={`${authInputClass} pl-10 pr-10`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                        aria-label={showConfirmPassword ? 'Sembunyikan konfirmasi sandi' : 'Lihat konfirmasi sandi'}
                      >
                        {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    data-sl-preserve-bg="true"
                    disabled={busy || !isResetFormValid}
                    className={authPrimaryButtonClass}
                  >
                    {busy && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
                    <span>{busy ? 'Menyimpan Kata Sandi...' : 'Simpan Kata Sandi Baru'}</span>
                  </button>
                </form>
              )}
            </div>
          )}

          {((mode === 'login' && anyRegisterMethodEnabled) || (mode !== 'login' && anyLoginMethodEnabled)) && (
            <div className="pt-4 border-t border-[#E5E7EB] dark:border-[#334155] text-center text-xs sm:text-[13px] text-slate-600 dark:text-slate-300">
              <div>
                {mode === 'login' ? (
                  <>
                    Belum punya akun?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('register')}
                      className="font-semibold text-[#1D4ED8] dark:text-[#60A5FA] hover:text-[#1E40AF] dark:hover:text-[#93C5FD] hover:underline cursor-pointer"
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
                      className="font-semibold text-[#1D4ED8] dark:text-[#60A5FA] hover:text-[#1E40AF] dark:hover:text-[#93C5FD] hover:underline cursor-pointer"
                    >
                      Masuk di sini
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
        )}
      </main>
      <footer
        data-sl-preserve-bg="true"
        className="relative z-10 w-full px-4 pt-3 pb-5 sm:pb-7 text-center"
      >
        <div className="flex flex-wrap items-center justify-center gap-3">
          <LanguageMenu variant="footer" />
          <button
            type="button"
            data-sl-preserve-bg="true"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Ganti ke Light Mode' : 'Ganti ke Dark Mode'}
            title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 text-slate-700 dark:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[11px] sm:text-xs">
          <button type="button" onClick={() => setPolicyModal('terms')} className="text-slate-600 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-300 hover:underline underline-offset-4 cursor-pointer">
            Syarat &amp; Ketentuan
          </button>
          <button type="button" onClick={() => setPolicyModal('privacy')} className="text-slate-600 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-300 hover:underline underline-offset-4 cursor-pointer">
            Kebijakan Privasi
          </button>
        </div>
        <p className="mt-3 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
          ©{new Date().getFullYear()} Shortlinku Hak cipta dilindungi undang-undang
        </p>
      </footer>


      {policyModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPolicyModal(null)}
        >
          <div
            data-sl-preserve-bg="true"
            className="w-full max-w-2xl max-h-[86vh] bg-white dark:bg-[#0F172A] border border-[#E5E7EB] dark:border-[#334155] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="policy-modal-title"
          >
            <div className="px-5 py-4 border-b border-[#E5E7EB] dark:border-[#334155] flex items-center justify-between gap-3">
              <div>
                <h2 id="policy-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
                  Kebijakan &amp; Peraturan Platform Shortlinku
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  Baca rincian peraturan sebelum membuat dan menggunakan akun Shortlinku.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                className="p-2 rounded-lg text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1E293B] cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              data-sl-preserve-bg="true"
              className="px-5 pt-3 border-b border-[#E5E7EB] dark:border-[#334155] flex flex-wrap gap-2 bg-slate-50 dark:bg-[#0B1221]"
            >
              <button
                type="button"
                onClick={() => setPolicyModal('terms')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                  policyModal === 'terms'
                    ? 'border-[#1D4ED8] dark:border-[#60A5FA] text-[#1D4ED8] dark:text-[#60A5FA]'
                    : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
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
                    ? 'border-[#1D4ED8] dark:border-[#60A5FA] text-[#1D4ED8] dark:text-[#60A5FA]'
                    : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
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
                    ? 'border-[#1D4ED8] dark:border-[#60A5FA] text-[#1D4ED8] dark:text-[#60A5FA]'
                    : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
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

            <div
              data-sl-preserve-bg="true"
              className="px-5 py-3.5 border-t border-[#E5E7EB] dark:border-[#334155] bg-slate-50 dark:bg-[#0B1221] flex items-center justify-end gap-2.5"
            >
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                className="px-4 py-2 border border-[#CBD5E1] dark:border-[#475569] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B] rounded-lg text-xs font-semibold cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                data-sl-preserve-bg="true"
                onClick={() => {
                  setTermsAgreed(true);
                  setPolicyModal(null);
                }}
                className="px-4 py-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg text-xs font-semibold cursor-pointer"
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
