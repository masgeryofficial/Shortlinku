import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Languages,
  Laptop,
  Link2,
  LogOut,
  Mail,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  ShieldCheck,
  Sliders,
  Smartphone,
  Tablet,
  Trash2,
  Unlink,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  EmailAuthProvider,
  linkWithCredential,
  linkWithPopup,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  unlink,
  updatePassword,
  updateProfile,
  verifyBeforeUpdateEmail,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../../lib/firebase';
import {
  cancelAccountDeletion,
  deactivatePublisherAccount,
  requestAccountDeletion,
  updateUserProfileDoc,
  writeAuditLog,
} from '../../lib/dbService';
import { compressImageFileToDataUrl } from '../../lib/imageUtils';
import { ALL_COUNTRIES } from '../../lib/countries';
import { ALL_LANGUAGES } from '../../lib/i18n';
import { getAllTimezoneOptions } from '../../lib/timezones';
import { getOrCreateDeviceSessionId } from '../../lib/deviceSession';
import { useLanguage } from '../../context/LanguageContext';
import { SUPPORTED_CURRENCIES, useCurrency } from '../../context/CurrencyContext';
import { formatUsdClean } from '../../lib/defaults';
import {
  formatUserDateTime,
  PreferredDateFormat,
  PreferredTimeFormat,
  saveLocalDateTimePrefs,
} from '../../lib/dateFormat';
import { CurrencyCode, LoginHistoryEntry, NotificationPreferences, UserPrivate, UserProfile } from '../../types';
import { VerificationBadge } from '../VerificationBadge';

interface PublisherAccountSettingsTabProps {
  profile: UserProfile;
  privateInfo: UserPrivate | null;
  onRefresh: (opts?: { keepInDashboard?: boolean }) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onLogoutAll: () => Promise<void>;
}

type SettingsSubTab = 'general' | 'preferences' | 'security' | 'connections' | 'devices' | 'privacy';

interface DeviceSessionItem {
  sessionId: string;
  deviceType: 'Desktop' | 'Mobile' | 'Tablet';
  deviceModel?: string;
  browser: string;
  browserVersion?: string;
  os: string;
  osVersion?: string;
  ipMasked: string;
  country: string;
  createdAt: string;
  lastActiveAt: string;
}

export function PublisherAccountSettingsTab({
  profile,
  privateInfo,
  onRefresh,
  onNotify,
  onLogoutAll,
}: PublisherAccountSettingsTabProps) {
  const { language: appLanguage, setLanguage: setAppLanguage } = useLanguage();
  const { currency: appCurrency, setCurrency: setAppCurrency } = useCurrency();
  const [subTab, setSubTab] = useState<SettingsSubTab>('general');

  // Tab 1: Profil Umum
  const [fullName, setFullName] = useState(profile.fullName || '');
  const [username, setUsername] = useState(profile.username || '');
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl || '');
  const [avatarImgError, setAvatarImgError] = useState(false);
  const [avatarPreviewOpen, setAvatarPreviewOpen] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [phone, setPhone] = useState(privateInfo?.phone || profile.phone || '');
  const [country, setCountry] = useState(privateInfo?.country || profile.country || 'Indonesia');
  const [savingProfile, setSavingProfile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Tab 2: Preferensi Akun
  const [language, setLanguage] = useState(privateInfo?.language || profile.language || appLanguage || 'id');
  const [timezone, setTimezone] = useState(privateInfo?.timezone || profile.timezone || 'Asia/Jakarta');
  const [preferredCurrency, setPreferredCurrency] = useState<CurrencyCode>(
    profile.preferredCurrency || appCurrency || 'IDR'
  );
  const [dateFormat, setDateFormat] = useState<PreferredDateFormat>(
    profile.preferredDateFormat || 'DD/MM/YYYY'
  );
  const [timeFormat, setTimeFormat] = useState<PreferredTimeFormat>(
    profile.preferredTimeFormat || '24h'
  );
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Tab 2: Ubah Kata Sandi & Email
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [newEmailInput, setNewEmailInput] = useState('');
  const [emailChangePassword, setEmailChangePassword] = useState('');
  const [showEmailChangePw, setShowEmailChangePw] = useState(false);
  const [savingEmailChange, setSavingEmailChange] = useState(false);

  // Tab 3: Autentikasi & Keamanan
  const [twoFa, setTwoFa] = useState(Boolean(privateInfo?.twoFactorEnabled));
  const [emailNotif, setEmailNotif] = useState(privateInfo?.emailNotifications !== false);
  const [savingSecurityPrefs, setSavingSecurityPrefs] = useState(false);

  // TOTP Authenticator state
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [totpLoading, setTotpLoading] = useState(false);
  const [totpSetupData, setTotpSetupData] = useState<{
    secret: string;
    otpauthUrl: string;
    currentCodePreview?: string;
  } | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [totpBackupCodes, setTotpBackupCodes] = useState<string[]>([]);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Google account link state
  const [googleBusy, setGoogleBusy] = useState(false);
  const [providerTick, setProviderTick] = useState(0);

  // Active device & browser sessions + Login history + Notification preferences state
  const [sessions, setSessions] = useState<DeviceSessionItem[]>([]);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryEntry[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const currentSessionId = useMemo(() => getOrCreateDeviceSessionId(), []);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>({
    email: profile.notificationPrefs?.email ?? true,
    inApp: profile.notificationPrefs?.inApp ?? true,
    security: profile.notificationPrefs?.security ?? true,
    payout: profile.notificationPrefs?.payout ?? true,
    marketing: profile.notificationPrefs?.marketing ?? false,
  });
  const [savingNotifPrefs, setSavingNotifPrefs] = useState(false);

  // Account deletion & temporary deactivation + Export data states
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteMode, setDeleteMode] = useState<'permanent' | 'deactivate' | null>(null);
  const [deleteStep, setDeleteStep] = useState<1 | 2>(1);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deactivateConfirmed, setDeactivateConfirmed] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteReauthPassword, setDeleteReauthPassword] = useState('');
  const [showDeleteReauthPw, setShowDeleteReauthPw] = useState(false);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [cancelingDeletion, setCancelingDeletion] = useState(false);
  const [exportingData, setExportingData] = useState(false);

  useEffect(() => {
    setFullName(profile.fullName || '');
    setUsername(profile.username || '');
    setAvatarUrl(profile.avatarUrl || '');
    setAvatarImgError(false);
    if (profile.preferredCurrency) setPreferredCurrency(profile.preferredCurrency);
    if (profile.preferredDateFormat) setDateFormat(profile.preferredDateFormat);
    if (profile.preferredTimeFormat) setTimeFormat(profile.preferredTimeFormat);
    if (profile.timezone || privateInfo?.timezone) {
      saveLocalDateTimePrefs({
        timezone: privateInfo?.timezone || profile.timezone || 'Asia/Jakarta',
        preferredDateFormat: profile.preferredDateFormat || 'DD/MM/YYYY',
        preferredTimeFormat: profile.preferredTimeFormat || '24h',
      });
    }
  }, [
    profile.fullName,
    profile.username,
    profile.avatarUrl,
    profile.preferredCurrency,
    profile.preferredDateFormat,
    profile.preferredTimeFormat,
    profile.timezone,
    privateInfo?.timezone,
  ]);

  useEffect(() => {
    if (privateInfo) {
      setPhone(privateInfo.phone || '');
      setCountry(privateInfo.country || 'Indonesia');
      setLanguage(privateInfo.language || appLanguage || 'id');
      setTimezone(privateInfo.timezone || 'Asia/Jakarta');
      setTwoFa(Boolean(privateInfo.twoFactorEnabled));
      setEmailNotif(privateInfo.emailNotifications !== false);
    }
  }, [privateInfo, appLanguage]);

  useEffect(() => {
    const focusNotifPrefs = () => {
      setSubTab('privacy');
      window.setTimeout(() => {
        document.getElementById('notification-settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    };
    if (window.location.hash === '#notification-settings') {
      focusNotifPrefs();
    }
    window.addEventListener('shortlinku:open-notif-settings', focusNotifPrefs);
    return () => window.removeEventListener('shortlinku:open-notif-settings', focusNotifPrefs);
  }, []);

  const currentUser = auth.currentUser;
  const providerList = currentUser?.providerData || [];
  const hasPasswordProvider = providerList.some((p) => p.providerId === 'password');
  const googleProviderInfo = providerList.find((p) => p.providerId === 'google.com');
  const isGoogleLinked = Boolean(googleProviderInfo);
  const displayEmail = privateInfo?.email || currentUser?.email || profile.email || '';

  const countryOptions = useMemo(
    () =>
      ALL_COUNTRIES.includes(country)
        ? ALL_COUNTRIES
        : [country, ...ALL_COUNTRIES].filter(Boolean),
    [country]
  );

  const timezoneOptions = useMemo(() => {
    const base = getAllTimezoneOptions();
    if (timezone && !base.some((tz) => tz.id === timezone)) {
      return [{ id: timezone, label: timezone, offsetMinutes: 0 }, ...base];
    }
    return base;
  }, [timezone]);

  const upsertPrivateFields = async (patch: Record<string, any>) => {
    await updateUserProfileDoc(patch);
  };

  const fetchSecurityData = useCallback(async () => {
    if (!auth.currentUser) return;
    setLoadingSessions(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      // Ensure current browser session is freshly registered
      await fetch('/api/user/sessions/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ sessionId: currentSessionId }),
      }).catch(() => {});

      const [sessRes, twoFaRes, lhRes] = await Promise.all([
        fetch('/api/user/sessions', {
          headers: { Authorization: `Bearer ${idToken}` },
        }),
        fetch('/api/user/2fa/status', {
          headers: { Authorization: `Bearer ${idToken}` },
        }),
        fetch('/api/user/login-history', {
          headers: { Authorization: `Bearer ${idToken}` },
        }),
      ]);

      if (sessRes.ok) {
        const data = await sessRes.json();
        if (Array.isArray(data?.sessions)) {
          setSessions(data.sessions);
        }
      }
      if (twoFaRes.ok) {
        const data = await twoFaRes.json();
        setTotpEnabled(Boolean(data?.enabled));
      }
      if (lhRes.ok) {
        const data = await lhRes.json();
        if (Array.isArray(data?.items)) {
          setLoginHistory(data.items);
        }
      }
    } catch {
      // ignore transient errors
    } finally {
      setLoadingSessions(false);
    }
  }, [currentSessionId]);

  useEffect(() => {
    if (subTab === 'security' || subTab === 'devices') {
      void fetchSecurityData();
    }
  }, [subTab, fetchSecurityData]);

  // --- Avatar Handlers ---
  const MAX_AVATAR_BYTES = 128 * 1024 * 1024;

  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isImage =
      file.type.startsWith('image/') ||
      /\.(jpg|jpeg|png|webp|gif|avif|bmp|heic)$/i.test(file.name);
    if (!isImage || file.type === 'image/svg+xml') {
      onNotify('error', 'Pilih file gambar yang valid (JPG, PNG, WebP, GIF).');
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      onNotify('error', 'Ukuran file melebihi batas maksimal 128 MB.');
      return;
    }
    if (!auth.currentUser) {
      onNotify('error', 'Sesi login tidak ditemukan. Silakan masuk ulang.');
      return;
    }

    setUploadingAvatar(true);
    setUploadProgress(0);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const uploadedUrl = await new Promise<string>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/profile/avatar');
        xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
        xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
        xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));

        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable) {
            setUploadProgress(Math.round((evt.loaded / evt.total) * 100));
          }
        };

        xhr.onload = () => {
          try {
            const json = JSON.parse(xhr.responseText || '{}');
            if (xhr.status >= 200 && xhr.status < 300 && json.avatarUrl) {
              resolve(json.avatarUrl);
            } else {
              reject(new Error(json.error || 'Gagal mengunggah foto profil.'));
            }
          } catch {
            reject(new Error('Respons server tidak valid saat mengunggah foto.'));
          }
        };

        xhr.onerror = () => reject(new Error('Koneksi terputus saat mengunggah foto.'));
        xhr.send(file);
      });

      const compactDataUrl = await compressImageFileToDataUrl(file, 384, 180000).catch(() => '');
      const persistentAvatarUrl = compactDataUrl || uploadedUrl;

      setAvatarUrl(persistentAvatarUrl);
      setAvatarImgError(false);

      await updateUserProfileDoc({
        avatarUrl: persistentAvatarUrl,
      });
      await onRefresh();
      setAvatarPreviewOpen(false);
      onNotify('success', 'Foto profil berhasil diunggah dan diperbarui.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengunggah foto profil.');
    } finally {
      setUploadingAvatar(false);
      setUploadProgress(0);
    }
  };

  const handleRemoveAvatar = async () => {
    try {
      setAvatarUrl('');
      setAvatarImgError(false);
      await updateUserProfileDoc({
        avatarUrl: '',
      });
      await onRefresh();
      setAvatarPreviewOpen(false);
      onNotify('info', 'Foto profil dihapus.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus foto profil.');
    }
  };

  // --- Tab 1: Save Profil Umum ---
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !username.trim()) {
      onNotify('error', 'Nama lengkap dan username wajib diisi.');
      return;
    }
    setSavingProfile(true);
    try {
      await updateUserProfileDoc({
        fullName: fullName.trim(),
        username: username.trim(),
        avatarUrl: avatarUrl.trim(),
        phone: phone.trim(),
        country,
      });
      if (auth.currentUser) {
        await updateProfile(auth.currentUser, { displayName: fullName.trim() }).catch(() => {});
      }
      await writeAuditLog(
        profile.uid,
        profile.role,
        'PUBLISHER_PROFILE_UPDATED',
        'user',
        profile.uid,
        `country=${country}`
      ).catch(() => {});
      await onRefresh({ keepInDashboard: true });
      onNotify('success', 'Profil umum berhasil diperbarui.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memperbarui profil.');
    } finally {
      setSavingProfile(false);
    }
  };

  // --- Tab 2: Save Preferensi Akun ---
  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      await updateUserProfileDoc({
        language,
        timezone,
        preferredCurrency,
        preferredDateFormat: dateFormat,
        preferredTimeFormat: timeFormat,
      });
      saveLocalDateTimePrefs({
        timezone,
        preferredDateFormat: dateFormat,
        preferredTimeFormat: timeFormat,
        language,
      });
      setAppLanguage(language);
      setAppCurrency(preferredCurrency);
      await writeAuditLog(
        profile.uid,
        profile.role,
        'PUBLISHER_PREFERENCES_UPDATED',
        'user',
        profile.uid,
        `language=${language}, timezone=${timezone}, currency=${preferredCurrency}, date=${dateFormat}, time=${timeFormat}`
      ).catch(() => {});
      await onRefresh({ keepInDashboard: true });
      onNotify('success', 'Preferensi akun, zona waktu, dan format tanggal berhasil disimpan.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan preferensi akun.');
    } finally {
      setSavingPrefs(false);
    }
  };

  // --- Tab 6: Export Account Data JSON ---
  const handleExportAccountData = async () => {
    if (!auth.currentUser) {
      onNotify('error', 'Sesi login tidak ditemukan.');
      return;
    }
    setExportingData(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/user/export-data', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d?.error || 'Gagal mengunduh data akun.');
      }
      const payload = await resp.json();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `shortlinku-account-data-${profile.username || profile.uid.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify('success', 'Arsip data akun (JSON) berhasil diunduh.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengunduh data akun.');
    } finally {
      setExportingData(false);
    }
  };

  // --- Tab 2: Change Password ---
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user || !user.email) {
      onNotify('error', 'Sesi akun atau email tidak ditemukan. Silakan masuk ulang.');
      return;
    }
    if (hasPasswordProvider && !currentPassword) {
      onNotify('error', 'Masukkan kata sandi saat ini.');
      return;
    }
    if (newPassword.length < 6) {
      onNotify('error', 'Kata sandi baru minimal 6 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      onNotify('error', 'Ulangi kata sandi tidak cocok dengan kata sandi baru.');
      return;
    }

    setSavingPassword(true);
    try {
      if (hasPasswordProvider) {
        const cred = EmailAuthProvider.credential(user.email, currentPassword);
        await reauthenticateWithCredential(user, cred);
        await updatePassword(user, newPassword);
      } else {
        const cred = EmailAuthProvider.credential(user.email, newPassword);
        try {
          await linkWithCredential(user, cred);
        } catch (linkErr: any) {
          if (linkErr?.code === 'auth/requires-recent-login') {
            await reauthenticateWithPopup(user, googleAuthProvider);
            await linkWithCredential(user, cred);
          } else {
            throw linkErr;
          }
        }
      }
      await writeAuditLog(
        profile.uid,
        profile.role,
        'PUBLISHER_PASSWORD_UPDATED',
        'user',
        profile.uid,
        hasPasswordProvider ? 'password_updated' : 'password_linked'
      ).catch(() => {});

      const idToken = await user.getIdToken().catch(() => '');
      if (idToken) {
        void fetch('/api/user/security-email-notify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ changeType: 'password' }),
        }).catch(() => {});
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setProviderTick((t) => t + 1);
      onNotify(
        'success',
        hasPasswordProvider
          ? 'Kata sandi akun berhasil diperbarui & pemberitahuan email dikirim.'
          : 'Kata sandi baru berhasil dibuat dan ditautkan ke akun Anda.'
      );
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        onNotify('error', 'Kata sandi saat ini tidak sesuai.');
      } else if (code === 'auth/weak-password') {
        onNotify('error', 'Kata sandi terlalu lemah. Gunakan minimal 6 karakter.');
      } else if (code === 'auth/requires-recent-login') {
        onNotify('error', 'Sesi keamanan sudah lama. Silakan keluar dan masuk ulang sebelum mengganti kata sandi.');
      } else {
        onNotify('error', err?.message || 'Gagal memperbarui kata sandi.');
      }
    } finally {
      setSavingPassword(false);
    }
  };

  const handleChangeEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user || !user.email) {
      onNotify('error', 'Sesi akun atau email tidak ditemukan. Silakan masuk ulang.');
      return;
    }
    const cleanNewEmail = newEmailInput.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanNewEmail)) {
      onNotify('error', 'Masukkan alamat email baru yang valid.');
      return;
    }
    if (cleanNewEmail === user.email.trim().toLowerCase()) {
      onNotify('error', 'Email baru tidak boleh sama dengan email saat ini.');
      return;
    }
    if (hasPasswordProvider && !emailChangePassword) {
      onNotify('error', 'Masukkan kata sandi saat ini untuk mengonfirmasi perubahan email.');
      return;
    }

    setSavingEmailChange(true);
    try {
      if (hasPasswordProvider) {
        const cred = EmailAuthProvider.credential(user.email, emailChangePassword);
        await reauthenticateWithCredential(user, cred);
      } else {
        await reauthenticateWithPopup(user, googleAuthProvider);
      }
      await verifyBeforeUpdateEmail(user, cleanNewEmail);
      await writeAuditLog(
        profile.uid,
        profile.role,
        'PUBLISHER_EMAIL_CHANGE_REQUESTED',
        'user',
        profile.uid,
        `${user.email} -> ${cleanNewEmail}`
      ).catch(() => {});

      const idToken = await user.getIdToken().catch(() => '');
      if (idToken) {
        void fetch('/api/user/security-email-notify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ changeType: 'email', newEmail: cleanNewEmail }),
        }).catch(() => {});
      }

      setNewEmailInput('');
      setEmailChangePassword('');
      onNotify(
        'success',
        `Tautan konfirmasi telah dikirim ke ${cleanNewEmail} dan notifikasi keamanan dikirim ke email lama & baru.`
      );
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        onNotify('error', 'Kata sandi konfirmasi tidak sesuai.');
      } else if (code === 'auth/email-already-in-use') {
        onNotify('error', 'Alamat email baru tersebut sudah terdaftar pada akun lain.');
      } else if (code === 'auth/requires-recent-login') {
        onNotify('error', 'Sesi keamanan sudah lama. Silakan keluar dan masuk ulang sebelum mengganti email.');
      } else {
        onNotify('error', err?.message || 'Gagal memproses perubahan email.');
      }
    } finally {
      setSavingEmailChange(false);
    }
  };

  // --- Tab 3: Security Checkboxes, TOTP, Google & Device Sessions ---
  const handleSaveSecurityPrefs = async (nextTwoFa: boolean, nextEmailNotif: boolean) => {
    setSavingSecurityPrefs(true);
    const prevTwoFa = twoFa;
    const prevEmailNotif = emailNotif;
    setTwoFa(nextTwoFa);
    setEmailNotif(nextEmailNotif);
    try {
      await upsertPrivateFields({
        twoFactorEnabled: nextTwoFa,
        emailNotifications: nextEmailNotif,
      });
      await writeAuditLog(
        profile.uid,
        profile.role,
        'PUBLISHER_SECURITY_PREFS_UPDATED',
        'user_private',
        profile.uid,
        `twoFactorEnabled=${nextTwoFa}, emailNotifications=${nextEmailNotif}`
      ).catch(() => {});
      await onRefresh();
      onNotify('success', 'Pengaturan keamanan & notifikasi berhasil disimpan.');
    } catch (err: any) {
      setTwoFa(prevTwoFa);
      setEmailNotif(prevEmailNotif);
      onNotify('error', err?.message || 'Gagal menyimpan pengaturan keamanan.');
    } finally {
      setSavingSecurityPrefs(false);
    }
  };

  const handleStartTotpSetup = async () => {
    if (!auth.currentUser) return;
    setTotpLoading(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/user/2fa/setup', {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await resp.json();
      if (!resp.ok || !data?.secret) {
        throw new Error(data?.error || 'Gagal menyiapkan konfigurasi 2FA.');
      }
      setTotpSetupData({
        secret: data.secret,
        otpauthUrl: data.otpauthUrl,
        currentCodePreview: data.currentCodePreview,
      });
      setTotpVerifyCode('');
      setTotpBackupCodes([]);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memulai setup 2FA.');
    } finally {
      setTotpLoading(false);
    }
  };

  const handleVerifyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;
    setTotpLoading(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/user/2fa/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ code: totpVerifyCode.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || 'Kode verifikasi OTP tidak valid.');
      }
      setTotpEnabled(true);
      setTotpBackupCodes(Array.isArray(data.backupCodes) ? data.backupCodes : []);
      setTotpSetupData(null);
      setTotpVerifyCode('');
      await upsertPrivateFields({ twoFactorEnabled: true });
      setTwoFa(true);
      await onRefresh();
      onNotify('success', 'Autentikasi Dua Faktor (2FA) Authenticator berhasil diaktifkan.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memverifikasi kode 2FA.');
    } finally {
      setTotpLoading(false);
    }
  };

  const handleDisableTotp = async () => {
    if (!auth.currentUser) return;
    setTotpLoading(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/user/2fa/disable', {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await resp.json();
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || 'Gagal menonaktifkan Authenticator 2FA.');
      }
      setTotpEnabled(false);
      setTotpSetupData(null);
      setTotpBackupCodes([]);
      await upsertPrivateFields({ twoFactorEnabled: false });
      setTwoFa(false);
      await onRefresh();
      onNotify('info', 'Autentikasi Dua Faktor (2FA) Authenticator telah dinonaktifkan.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menonaktifkan 2FA.');
    } finally {
      setTotpLoading(false);
    }
  };

  const handleLinkGoogle = async () => {
    if (!auth.currentUser) {
      onNotify('error', 'Sesi login tidak ditemukan.');
      return;
    }
    setGoogleBusy(true);
    try {
      await linkWithPopup(auth.currentUser, googleAuthProvider);
      await auth.currentUser.reload().catch(() => {});
      await writeAuditLog(
        profile.uid,
        profile.role,
        'PUBLISHER_GOOGLE_LINKED',
        'user',
        profile.uid,
        'google.com linked'
      ).catch(() => {});
      setProviderTick((t) => t + 1);
      await onRefresh({ keepInDashboard: true });
      onNotify('success', 'Akun Google berhasil dihubungkan.');
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/credential-already-in-use' || code === 'auth/email-already-in-use') {
        onNotify('error', 'Akun Google tersebut sudah terhubung ke akun lain.');
      } else if (code === 'auth/provider-already-linked') {
        setProviderTick((t) => t + 1);
        onNotify('info', 'Akun Google sudah terhubung.');
      } else if (code !== 'auth/popup-closed-by-user') {
        onNotify('error', err?.message || 'Gagal menghubungkan akun Google.');
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleUnlinkGoogle = async () => {
    if (!auth.currentUser) return;
    if (!hasPasswordProvider) {
      onNotify(
        'error',
        'Buat kata sandi terlebih dahulu di tab "Ubah Kata Sandi" sebelum memutuskan tautan akun Google.'
      );
      return;
    }
    setGoogleBusy(true);
    try {
      await unlink(auth.currentUser, 'google.com');
      await auth.currentUser.reload().catch(() => {});
      setProviderTick((t) => t + 1);
      await onRefresh({ keepInDashboard: true });
      onNotify('info', 'Tautan akun Google berhasil diputuskan.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memutuskan tautan akun Google.');
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleRevokeDeviceSession = async (targetSessionId: string) => {
    if (!auth.currentUser) return;
    setRevokingSessionId(targetSessionId);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/user/sessions/revoke', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ sessionId: targetSessionId }),
      });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d?.error || 'Gagal mengeluarkan perangkat.');
      }
      if (targetSessionId === currentSessionId) {
        await onLogoutAll();
        return;
      }
      setSessions((prev) => prev.filter((s) => s.sessionId !== targetSessionId));
      onNotify('success', 'Perangkat berhasil dikeluarkan dari sesi aktif.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengeluarkan perangkat.');
    } finally {
      setRevokingSessionId(null);
    }
  };

  const handleRevokeOtherDevices = async () => {
    if (!auth.currentUser) return;
    setRevokingOthers(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/user/sessions/revoke', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ revokeAllOther: true, currentSessionId }),
      });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d?.error || 'Gagal mengeluarkan perangkat lain.');
      }
      setSessions((prev) => prev.filter((s) => s.sessionId === currentSessionId));
      onNotify('success', 'Seluruh perangkat & browser lain berhasil dikeluarkan.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengeluarkan perangkat lain.');
    } finally {
      setRevokingOthers(false);
    }
  };

  const renderDeviceIcon = (type: DeviceSessionItem['deviceType']) => {
    if (type === 'Mobile') return <Smartphone className="w-4 h-4" />;
    if (type === 'Tablet') return <Tablet className="w-4 h-4" />;
    return <Laptop className="w-4 h-4" />;
  };

  const avatarInitial = (fullName || profile.fullName || profile.username || 'U').charAt(0).toUpperCase();

  return (
    <div className="space-y-6 max-w-4xl" data-provider-tick={providerTick}>
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Pengaturan Akun</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Kelola profil umum, preferensi bahasa &amp; zona waktu, keamanan 2FA, akun terhubung, perangkat login, dan privasi akun.
        </p>
      </div>

      {/* 6 Organized Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1.5 bg-slate-200/70 dark:bg-slate-800 rounded-xl overflow-x-auto">
        {[
          { id: 'general' as const, label: 'Profil Umum', icon: UserIcon },
          { id: 'preferences' as const, label: 'Preferensi Akun', icon: Sliders },
          { id: 'security' as const, label: 'Keamanan Akun', icon: ShieldCheck },
          { id: 'connections' as const, label: 'Akun Terhubung', icon: Link2 },
          { id: 'devices' as const, label: 'Perangkat Login', icon: Laptop },
          { id: 'privacy' as const, label: 'Privasi & Pengelolaan Akun', icon: Shield },
        ].map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: PROFIL UMUM */}
      {subTab === 'general' && (
        <form
          onSubmit={handleSaveProfile}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
        >
          {/* Foto Profil */}
          <div className="pb-5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="relative w-20 h-20 shrink-0">
              <button
                type="button"
                onClick={() => setAvatarPreviewOpen(true)}
                className="w-20 h-20 rounded-full overflow-hidden border-2 border-slate-200 dark:border-slate-700 hover:border-blue-600 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer block bg-slate-100 dark:bg-slate-800"
                title="Klik untuk melihat atau mengubah foto profil"
              >
                {avatarUrl && !avatarImgError ? (
                  <img
                    src={avatarUrl}
                    alt={fullName || profile.fullName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarImgError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-blue-700 text-white text-2xl font-bold flex items-center justify-center">
                    {avatarInitial}
                  </div>
                )}
              </button>
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => fileInputRef.current?.click()}
                className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-slate-900 hover:bg-blue-700 text-white flex items-center justify-center border-2 border-white dark:border-slate-900 shadow-sm cursor-pointer disabled:opacity-60"
                title="Ubah foto profil"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 space-y-2">
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                  <span data-no-translate="true">{fullName || profile.fullName}</span>
                  <VerificationBadge
                    user={profile}
                    className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-[11px] font-semibold"
                    label={
                      profile.badgeLabel ||
                      (profile.role === 'admin' || profile.role === 'super_admin'
                        ? 'Badge Admin'
                        : 'Terverifikasi')
                    }
                  />
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Klik foto di samping untuk melihat/mengubah, atau upload foto baru (format JPG, PNG, WebP, GIF).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp,image/heic"
                  onChange={handleAvatarFileSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {uploadingAvatar
                      ? `Mengunggah ${uploadProgress}%...`
                      : avatarUrl
                      ? 'Ganti Foto Profil'
                      : 'Upload Foto Profil'}
                  </span>
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={handleRemoveAvatar}
                    className="inline-flex items-center gap-1 px-3 py-2 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus Foto</span>
                  </button>
                )}
              </div>

              {uploadingAvatar && (
                <div className="w-full max-w-xs space-y-1">
                  <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-700 transition-all duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    Mengunggah foto... {uploadProgress}%
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nama Lengkap
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Username
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Email Akun
              </label>
              <input
                type="email"
                readOnly
                value={displayEmail}
                className="notranslate w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-sm text-slate-500 dark:text-slate-400"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                No. Telepon
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+62812..."
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Negara
              </label>
              <div className="relative">
                <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <select
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="notranslate w-full pl-8 pr-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {countryOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingProfile ? 'Menyimpan...' : 'Simpan Profil Umum'}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: PREFERENSI AKUN */}
      {subTab === 'preferences' && (
        <form
          onSubmit={handleSavePreferences}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
        >
          <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Preferensi Tampilan &amp; Regional</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Pengaturan bahasa, zona waktu, mata uang, dan format tanggal/waktu akan langsung diterapkan ke seluruh dashboard Publisher Anda.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Bahasa Antarmuka
              </label>
              <div className="relative">
                <Languages className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="notranslate w-full pl-8 pr-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {ALL_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.nativeName} ({lang.name})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Mata Uang Utama (Dashboard &amp; Saldo)
              </label>
              <select
                value={preferredCurrency}
                onChange={(e) => setPreferredCurrency(e.target.value as CurrencyCode)}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {SUPPORTED_CURRENCIES.map((cur) => (
                  <option key={cur.code} value={cur.code}>
                    {cur.code} — {cur.label} ({cur.symbol})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Zona Waktu (IANA)
              </label>
              <div className="relative">
                <Clock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <select
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="notranslate w-full pl-8 pr-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {timezoneOptions.map((tz) => (
                    <option key={tz.id} value={tz.id}>
                      {tz.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Format Tanggal
              </label>
              <select
                value={dateFormat}
                onChange={(e) => setDateFormat(e.target.value as PreferredDateFormat)}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="DD/MM/YYYY">DD/MM/YYYY (23/11/2026)</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY (11/23/2026)</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD (2026-11-23)</option>
                <option value="DD MMM YYYY">DD MMM YYYY (23 Nov 2026)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Format Jam
              </label>
              <select
                value={timeFormat}
                onChange={(e) => setTimeFormat(e.target.value as PreferredTimeFormat)}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="24h">24 Jam (14:30)</option>
                <option value="12h">12 Jam (02:30 PM)</option>
              </select>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <span className="text-slate-600 dark:text-slate-300 font-medium">
              Pratinjau Waktu Dashboard Saat Ini:
            </span>
            <span className="font-mono font-bold text-blue-700 dark:text-blue-400 tabular-nums">
              {formatUserDateTime(new Date(), {
                timezone,
                preferredDateFormat: dateFormat,
                preferredTimeFormat: timeFormat,
              })} ({timezone})
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setLanguage('id');
                setTimezone('Asia/Jakarta');
                setPreferredCurrency('IDR');
                setDateFormat('DD/MM/YYYY');
                setTimeFormat('24h');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset ke Default</span>
            </button>
            <button
              type="submit"
              disabled={savingPrefs}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingPrefs ? 'Menyimpan...' : 'Simpan Preferensi Akun'}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: KEAMANAN AKUN (KATA SANDI, EMAIL & 2FA) */}
      {subTab === 'security' && (
        <div className="space-y-6">
          <form
            onSubmit={handleChangePassword}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
          >
            <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Ubah Kata Sandi</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Perbarui kata sandi akun Publisher Anda secara berkala. Email notifikasi keamanan dikirim otomatis setiap perubahan.
              </p>
            </div>

            {!hasPasswordProvider && (
              <div className="p-3.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-xs text-blue-900 dark:text-blue-200">
                Akun Anda saat ini masuk melalui <strong>Google Login</strong> dan belum memiliki kata sandi email. Isi kata sandi baru di bawah untuk menambahkan akses login dengan kata sandi.
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Kata Sandi Saat Ini {hasPasswordProvider ? '*' : '(Opsional jika login via Google)'}
              </label>
              <div className="relative">
                <input
                  type={showCurrentPw ? 'text' : 'password'}
                  required={hasPasswordProvider}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder={hasPasswordProvider ? 'Masukkan kata sandi saat ini' : 'Belum memiliki kata sandi'}
                  className="w-full pl-3.5 pr-10 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPw((v) => !v)}
                  aria-label="Tampilkan atau sembunyikan kata sandi saat ini"
                  className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer p-0.5"
                >
                  {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Kata Sandi Baru *
                </label>
                <div className="relative">
                  <input
                    type={showNewPw ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full pl-3.5 pr-10 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPw((v) => !v)}
                    aria-label="Tampilkan atau sembunyikan kata sandi baru"
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer p-0.5"
                  >
                    {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Ulangi Kata Sandi *
                </label>
                <div className="relative">
                  <input
                    type={showConfirmPw ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi kata sandi baru"
                    className="w-full pl-3.5 pr-10 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPw((v) => !v)}
                    aria-label="Tampilkan atau sembunyikan ulangi kata sandi"
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer p-0.5"
                  >
                    {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingPassword}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{savingPassword ? 'Menyimpan...' : 'Simpan Kata Sandi Baru'}</span>
              </button>
            </div>
          </form>

          <form
            onSubmit={handleChangeEmail}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
          >
            <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Ubah Alamat Email Akun</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Email saat ini: <strong className="font-mono text-slate-800 dark:text-slate-200">{displayEmail || '-'}</strong>. Kami akan mengirim verifikasi ke email baru &amp; pemberitahuan keamanan via SMTP.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Alamat Email Baru *
                </label>
                <input
                  type="email"
                  required
                  value={newEmailInput}
                  onChange={(e) => setNewEmailInput(e.target.value)}
                  placeholder="email-baru@domain.com"
                  className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Kata Sandi Konfirmasi {hasPasswordProvider ? '*' : '(Re-auth via Google)'}
                </label>
                <div className="relative">
                  <input
                    type={showEmailChangePw ? 'text' : 'password'}
                    required={hasPasswordProvider}
                    disabled={!hasPasswordProvider}
                    value={emailChangePassword}
                    onChange={(e) => setEmailChangePassword(e.target.value)}
                    placeholder={hasPasswordProvider ? 'Masukkan kata sandi Anda' : 'Verifikasi via popup Google'}
                    className="w-full pl-3.5 pr-10 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-60"
                  />
                  {hasPasswordProvider && (
                    <button
                      type="button"
                      onClick={() => setShowEmailChangePw((v) => !v)}
                      aria-label="Tampilkan kata sandi konfirmasi"
                      className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer p-0.5"
                    >
                      {showEmailChangePw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingEmailChange}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>{savingEmailChange ? 'Memproses...' : 'Kirim Verifikasi Perubahan Email'}</span>
              </button>
            </div>
          </form>

          {/* Autentikasi Dua Faktor (2FA) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Autentikasi Dua Faktor (2FA)
                    </h3>
                    <span
                      className={`text-[11px] font-bold uppercase ${
                        twoFa || totpEnabled
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      · {twoFa || totpEnabled ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Lindungi akun, saldo penghasilan, dan pengajuan penarikan dana dengan verifikasi dua faktor serta notifikasi keamanan.
                  </p>
                </div>
              </div>

              {totpEnabled ? (
                <button
                  type="button"
                  disabled={totpLoading}
                  onClick={handleDisableTotp}
                  className="shrink-0 px-3.5 py-2 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-60"
                >
                  {totpLoading ? 'Memproses...' : 'Nonaktifkan Authenticator 2FA'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={totpLoading}
                  onClick={handleStartTotpSetup}
                  className="shrink-0 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {totpLoading ? 'Menyiapkan...' : 'Setup Authenticator (OTP)'}
                </button>
              )}
            </div>

            <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
              <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={savingSecurityPrefs}
                  checked={twoFa}
                  onChange={(e) => void handleSaveSecurityPrefs(e.target.checked, emailNotif)}
                  className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span className="flex items-center gap-1.5 font-medium">
                  <Shield className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0" />
                  <span>Aktifkan Two-Factor Authentication (2FA) untuk penarikan dana</span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={savingSecurityPrefs}
                  checked={emailNotif}
                  onChange={(e) => void handleSaveSecurityPrefs(twoFa, e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span className="font-medium">
                  Terima notifikasi email untuk pencairan dana &amp; peringatan keamanan
                </span>
              </label>
            </div>

            {totpSetupData && (
              <form
                onSubmit={handleVerifyTotp}
                className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-4"
              >
                <div className="space-y-1">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Konfigurasi Aplikasi Authenticator (Google Authenticator / Authy)
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Masukkan secret key di bawah ke aplikasi Authenticator Anda, lalu masukkan kode OTP 6 digit untuk menyelesaikan aktivasi.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <code className="notranslate px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-slate-100 select-all">
                    {totpSetupData.secret}
                  </code>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(totpSetupData.secret);
                      setCopiedSecret(true);
                      setTimeout(() => setCopiedSecret(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    {copiedSecret ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedSecret ? 'Disalin' : 'Salin Secret'}</span>
                  </button>
                </div>

                {totpSetupData.currentCodePreview && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Kode uji saat ini (sinkron waktu server):{' '}
                    <span className="notranslate font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                      {totpSetupData.currentCodePreview}
                    </span>
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    required
                    maxLength={6}
                    inputMode="numeric"
                    value={totpVerifyCode}
                    onChange={(e) => setTotpVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Kode 6 digit (mis. 123456)"
                    className="notranslate w-52 px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-mono tracking-widest bg-white dark:bg-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="submit"
                    disabled={totpLoading || totpVerifyCode.length !== 6}
                    className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    {totpLoading ? 'Memverifikasi...' : 'Verifikasi & Aktifkan 2FA'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTotpSetupData(null);
                      setTotpVerifyCode('');
                    }}
                    className="px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </form>
            )}

            {totpBackupCodes.length > 0 && (
              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2">
                <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  Kode Pemulihan Cadangan 2FA (Simpan di tempat aman)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {totpBackupCodes.map((code) => (
                    <div
                      key={code}
                      className="notranslate px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 rounded text-xs font-mono font-bold text-center text-slate-900 dark:text-slate-100 tabular-nums"
                    >
                      {code}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: AKUN TERHUBUNG */}
      {subTab === 'connections' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                    <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                  </svg>
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Akun Google (OAuth)
                    </h3>
                    <span
                      className={`text-[11px] font-bold uppercase ${
                        isGoogleLinked
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      · {isGoogleLinked ? 'Terhubung' : 'Belum Terhubung'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {isGoogleLinked
                      ? `Akun Google (${googleProviderInfo?.email || displayEmail}) telah tertaut untuk masuk sekali klik dengan aman.`
                      : 'Tautkan akun Google Anda agar dapat masuk ke dasbor Publisher & Advertiser dengan sekali klik.'}
                  </p>
                </div>
              </div>

              {isGoogleLinked ? (
                <button
                  type="button"
                  disabled={googleBusy}
                  onClick={handleUnlinkGoogle}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-60"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>{googleBusy ? 'Memproses...' : 'Putuskan Tautan'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={googleBusy}
                  onClick={handleLinkGoogle}
                  className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>{googleBusy ? 'Menghubungkan...' : 'Hubungkan dengan Google'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Metode Login &amp; Akses API</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">Email &amp; Kata Sandi</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">{displayEmail || '-'}</p>
                </div>
                <span className={`font-bold ${hasPasswordProvider ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                  {hasPasswordProvider ? 'Aktif' : 'Belum Disetel'}
                </span>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">Hak Akses Workspace</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 uppercase">{profile.role}</p>
                </div>
                <span className="font-bold text-blue-700 dark:text-blue-400">
                  {profile.role === 'both' ? 'Publisher + Advertiser' : profile.role}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: PERANGKAT LOGIN */}
      {subTab === 'devices' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Perangkat &amp; Browser yang Sedang Login
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Pantau seluruh perangkat dan browser yang mengakses akun Anda, lalu keluarkan perangkat yang tidak dikenal.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={loadingSessions}
                  onClick={() => void fetchSecurityData()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingSessions ? 'animate-spin' : ''}`} />
                  <span>Muat Ulang</span>
                </button>
                {sessions.length > 1 && (
                  <button
                    type="button"
                    disabled={revokingOthers}
                    onClick={handleRevokeOtherDevices}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{revokingOthers ? 'Mengeluarkan...' : 'Keluarkan Perangkat Lain'}</span>
                  </button>
                )}
              </div>
            </div>

            {loadingSessions && sessions.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                Memuat daftar perangkat &amp; browser aktif...
              </p>
            ) : sessions.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                Belum ada sesi perangkat tercatat. Klik Muat Ulang untuk menyegarkan status sesi Anda.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {sessions.map((s) => {
                  const isCurrent = s.sessionId === currentSessionId;
                  const isRevoking = revokingSessionId === s.sessionId;
                  return (
                    <div
                      key={s.sessionId}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                            isCurrent
                              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {renderDeviceIcon(s.deviceType)}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="notranslate text-xs font-bold text-slate-900 dark:text-white">
                              {s.browser}
                              {s.browserVersion ? ` ${s.browserVersion.split('.')[0]}` : ''} · {s.os}
                              {s.osVersion ? ` ${s.osVersion}` : ''}
                            </p>
                            {isCurrent && (
                              <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                                · Perangkat Ini
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {s.deviceType}
                            {s.deviceModel ? ` (${s.deviceModel})` : ''} · IP{' '}
                            <span className="notranslate font-mono">{s.ipMasked}</span> · {s.country}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            Aktif terakhir:{' '}
                            <span className="font-mono">
                              {formatUserDateTime(s.lastActiveAt, {
                                timezone,
                                preferredDateFormat: dateFormat,
                                preferredTimeFormat: timeFormat,
                              })}
                            </span>
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isRevoking}
                        onClick={() => handleRevokeDeviceSession(s.sessionId)}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>
                          {isRevoking
                            ? 'Mengeluarkan...'
                            : isCurrent
                            ? 'Keluarkan Perangkat Ini'
                            : 'Keluarkan Perangkat'}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Ingin keluar sekaligus dari semua perangkat termasuk browser ini?
              </p>
              <button
                type="button"
                onClick={onLogoutAll}
                className="inline-flex items-center gap-1.5 px-4 py-2 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold rounded-lg cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Logout Semua Perangkat</span>
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Riwayat Login Akun</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Catatan historis akses autentikasi beserta perangkat, IP tersamar, dan lokasi negara.
              </p>
            </div>
            {loginHistory.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Belum ada log riwayat login tercatat pada sesi terbaru.
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                      <th className="py-2.5 px-3">Waktu</th>
                      <th className="py-2.5 px-3">Perangkat / Browser</th>
                      <th className="py-2.5 px-3">IP / Negara</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {loginHistory.slice(0, 15).map((lh) => (
                      <tr key={lh.id}>
                        <td className="py-2 px-3 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatUserDateTime(lh.createdAt, {
                            timezone,
                            preferredDateFormat: dateFormat,
                            preferredTimeFormat: timeFormat,
                          })}
                        </td>
                        <td className="py-2 px-3 text-slate-800 dark:text-slate-200">
                          {lh.device} · {lh.browser} ({lh.os})
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300">
                          {lh.ipMasked} · {lh.country}
                        </td>
                        <td className="py-2 px-3 font-semibold uppercase text-emerald-700 dark:text-emerald-400">
                          {lh.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 6: PRIVASI DAN PENGELOLAAN AKUN */}
      {subTab === 'privacy' && (
        <div className="space-y-6">
          {/* Preferensi Notifikasi & Privasi */}
          <div id="notification-settings" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 scroll-mt-24">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Preferensi Privasi &amp; Notifikasi</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Atur saluran pemberitahuan pencairan dana, keamanan login, dan komunikasi platform.
                </p>
              </div>
              <button
                type="button"
                disabled={savingNotifPrefs}
                onClick={async () => {
                  setSavingNotifPrefs(true);
                  try {
                    await updateUserProfileDoc({
                      notificationPrefs: notifPrefs,
                    });
                    await onRefresh({ keepInDashboard: true });
                    onNotify('success', 'Preferensi privasi & notifikasi berhasil diperbarui.');
                  } catch (err: any) {
                    onNotify('error', err?.message || 'Gagal menyimpan preferensi notifikasi.');
                  } finally {
                    setSavingNotifPrefs(false);
                  }
                }}
                className="px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
              >
                {savingNotifPrefs ? 'Menyimpan...' : 'Simpan Preferensi'}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {(
                [
                  { key: 'email', label: 'Notifikasi Email Umum' },
                  { key: 'inApp', label: 'Notifikasi Real-Time Di Dashboard' },
                  { key: 'security', label: 'Peringatan Login & Keamanan' },
                  { key: 'payout', label: 'Status Pencairan Dana (Payout)' },
                  { key: 'marketing', label: 'Informasi Fitur & Promo Platform' },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 cursor-pointer"
                >
                  <span className="font-medium text-slate-700 dark:text-slate-200">{item.label}</span>
                  <input
                    type="checkbox"
                    checked={notifPrefs[item.key]}
                    onChange={(e) => setNotifPrefs((prev) => ({ ...prev, [item.key]: e.target.checked }))}
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Unduh Data Akun */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Unduh Arsip Data Akun (JSON)</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Ekspor salinan data profil, tautan Short Link &amp; Direct Link, website terdaftar, dan riwayat pencairan Anda dalam format JSON.
              </p>
            </div>
            <button
              type="button"
              disabled={exportingData}
              onClick={handleExportAccountData}
              className="shrink-0 inline-flex items-center gap-2 px-4 py-2.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
            >
              <Download className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>{exportingData ? 'Menyiapkan Arsip...' : 'Unduh Data Saya'}</span>
            </button>
          </div>

          {/* Penghapusan & Penonaktifan Akun */}
          {profile.deletionStatus === 'pending_deletion' || profile.accountStatus === 'deletion_pending' ? (
            <div className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 rounded-xl p-6 space-y-4">
              <div>
                <p className="text-[11px] font-bold uppercase text-amber-700 dark:text-amber-400">
                  Proses Penghapusan 30 Hari Aktif
                </p>
                <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                  Penghapusan &amp; Penonaktifan Akun
                </h3>
              </div>
              {(() => {
                const targetMs =
                  Number(profile.scheduledDeletionMs || 0) ||
                  (profile.scheduledDeletionAt ? new Date(profile.scheduledDeletionAt).getTime() : 0) ||
                  (profile.deletionScheduledAt ? new Date(profile.deletionScheduledAt).getTime() : 0);
                const msLeft = Math.max(0, targetMs - Date.now());
                const daysLeft = Math.max(0, Math.ceil(msLeft / 86400000));
                return (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                      <p>
                        Sisa masa proses penghapusan:{' '}
                        <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                          {daysLeft} hari
                        </strong>
                        {targetMs > 0
                          ? ` (${formatUserDateTime(targetMs, {
                              timezone,
                              preferredDateFormat: dateFormat,
                              preferredTimeFormat: timeFormat,
                            })})`
                          : ''}
                      </p>
                      {profile.deletionReason && <p>Alasan: {profile.deletionReason}</p>}
                    </div>
                    <button
                      type="button"
                      disabled={cancelingDeletion}
                      onClick={async () => {
                        if (!auth.currentUser) {
                          onNotify('error', 'Sesi login tidak ditemukan. Silakan masuk ulang.');
                          return;
                        }
                        setCancelingDeletion(true);
                        try {
                          await cancelAccountDeletion(auth.currentUser);
                          await onRefresh({ keepInDashboard: true });
                          onNotify(
                            'success',
                            'Penghapusan akun dibatalkan. Akun Anda aktif kembali dan dapat diakses seperti biasa.'
                          );
                        } catch (err: any) {
                          onNotify('error', err?.message || 'Gagal membatalkan penghapusan akun.');
                          await onRefresh();
                        } finally {
                          setCancelingDeletion(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60 shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>
                        {cancelingDeletion ? 'Membatalkan...' : 'Batalkan Penghapusan Akun'}
                      </span>
                    </button>
                  </div>
                );
              })()}
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  Penghapusan Akun
                </p>
                <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                  Penghapusan &amp; Penonaktifan Akun
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDeleteMode(null);
                  setDeleteStep(1);
                  setDeleteConfirmText('');
                  setDeactivateConfirmed(false);
                  setDeleteReason('');
                  setDeleteReauthPassword('');
                  setDeleteModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-red-700 hover:bg-red-800 text-white text-xs font-semibold rounded-lg cursor-pointer shrink-0 self-start sm:self-auto"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus Akun</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Modal Preview Foto Profil */}
      {avatarPreviewOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/70 dark:bg-black/75 flex items-center justify-center p-4"
          onClick={() => setAvatarPreviewOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-sm w-full p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Foto Profil</h3>
              <button
                type="button"
                onClick={() => setAvatarPreviewOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex justify-center">
              <div className="w-48 h-48 rounded-full overflow-hidden border-4 border-slate-100 dark:border-slate-800 shadow-sm bg-slate-100 dark:bg-slate-800">
                {avatarUrl && !avatarImgError ? (
                  <img
                    src={avatarUrl}
                    alt={fullName || profile.fullName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarImgError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-blue-700 text-white text-5xl font-bold flex items-center justify-center">
                    {avatarInitial}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingAvatar ? `Mengunggah ${uploadProgress}%...` : 'Upload / Ubah Foto'}</span>
              </button>
              {avatarUrl && (
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={handleRemoveAvatar}
                  className="inline-flex items-center gap-1 px-3.5 py-2 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Pilihan & Re-Auth: Hapus Akun Permanen vs Nonaktifkan Sementara */}
      {deleteModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onClick={() => !deletingBusy && setDeleteModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!deleteMode) return;
              if (deleteStep === 1) {
                if (deleteMode === 'permanent' && deleteConfirmText.trim().toUpperCase() !== 'HAPUS AKUN') {
                  onNotify('error', 'Ketik "HAPUS AKUN" untuk melanjutkan ke verifikasi keamanan.');
                  return;
                }
                if (deleteMode === 'deactivate' && !deactivateConfirmed) {
                  onNotify('error', 'Centang konfirmasi penonaktifan akun sementara terlebih dahulu.');
                  return;
                }
                setDeleteStep(2);
                return;
              }
              const user = auth.currentUser;
              if (!user) {
                onNotify('error', 'Sesi login tidak ditemukan.');
                return;
              }
              setDeletingBusy(true);
              try {
                if (hasPasswordProvider && user.email) {
                  if (!deleteReauthPassword) {
                    throw new Error('Masukkan kata sandi akun Anda untuk verifikasi keamanan.');
                  }
                  const cred = EmailAuthProvider.credential(user.email, deleteReauthPassword);
                  await reauthenticateWithCredential(user, cred);
                } else {
                  await reauthenticateWithPopup(user, googleAuthProvider);
                }

                if (deleteMode === 'deactivate') {
                  await deactivatePublisherAccount(user, deleteReason);
                  setDeleteModalOpen(false);
                  await onRefresh();
                  onNotify(
                    'info',
                    'Akun Anda berhasil dinonaktifkan sementara. Seluruh saldo dan data tetap aman serta dapat diaktifkan kembali kapan saja.'
                  );
                } else {
                  const res = await requestAccountDeletion(user, deleteReason);
                  setDeleteModalOpen(false);
                  await onRefresh({ keepInDashboard: true });
                  onNotify(
                    'info',
                    `Proses penghapusan akun 30 hari dimulai hingga ${new Date(
                      res.scheduledDeletionAt
                    ).toLocaleDateString('id-ID')}. Anda masih dapat membatalkannya sebelum tanggal tersebut.`
                  );
                }
              } catch (err: any) {
                const code = err?.code || '';
                if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
                  onNotify('error', 'Kata sandi verifikasi tidak sesuai.');
                } else if (code !== 'auth/popup-closed-by-user') {
                  onNotify('error', err?.message || 'Gagal memproses permintaan pengelolaan akun.');
                }
              } finally {
                setDeletingBusy(false);
              }
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {!deleteMode
                  ? 'Pilih Tindakan Pengelolaan Akun'
                  : deleteMode === 'deactivate'
                  ? `Nonaktifkan Akun Sementara (${deleteStep}/2)`
                  : `Hapus Akun Permanen (${deleteStep}/2)`}
              </h3>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setDeleteModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!deleteMode ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Tentukan apakah Anda ingin menonaktifkan akun untuk sementara waktu atau mengajukan penghapusan akun permanen.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteMode('deactivate');
                    setDeleteStep(1);
                    setDeactivateConfirmed(false);
                  }}
                  className="w-full text-left p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-blue-600 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 transition cursor-pointer space-y-1"
                >
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    Nonaktifkan Akun Sementara
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Akses dashboard &amp; layanan ditangguhkan sementara. Seluruh saldo, shortlink, website, dan data tetap aman tersimpan dan dapat diaktifkan kembali kapan saja saat login.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteMode('permanent');
                    setDeleteStep(1);
                    setDeleteConfirmText('');
                  }}
                  className="w-full text-left p-4 rounded-xl border border-red-200 dark:border-red-900 hover:border-red-600 hover:bg-red-50/50 dark:hover:bg-red-950/30 transition cursor-pointer space-y-1"
                >
                  <p className="text-sm font-bold text-red-700 dark:text-red-400">
                    Hapus Akun Permanen
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Memulai masa tenggang 30 hari sebelum seluruh saldo, shortlink, website, API key, dan data akun dihapus permanen tanpa bisa dipulihkan kembali.
                  </p>
                </button>
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => setDeleteModalOpen(false)}
                    className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            ) : deleteStep === 1 && deleteMode === 'deactivate' ? (
              <>
                <div className="p-3.5 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-950 dark:text-blue-200 space-y-1.5 leading-relaxed">
                  <p>
                    Saat akun dinonaktifkan sementara:
                  </p>
                  <p>
                    • Saldo (<strong>{formatUsdClean(profile.availableBalance)}</strong>), Short Link, Direct Link, Website, AdSense, dan API Key Anda <strong>tidak akan dihapus</strong>.
                  </p>
                  <p>
                    • Anda dapat mengaktifkan kembali akun kapan saja hanya dengan masuk kembali ke akun ini.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Alasan Penonaktifan Sementara (Opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={deleteReason}
                    onChange={(e) => setDeleteReason(e.target.value)}
                    placeholder="Contoh: Sedang istirahat atau tidak aktif sementara"
                    className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>

                <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deactivateConfirmed}
                    onChange={(e) => setDeactivateConfirmed(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>
                    Saya memahami akun akan langsung terkunci sementara hingga saya mengaktifkannya kembali.
                  </span>
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setDeleteMode(null)}
                    className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Kembali
                  </button>
                  <button
                    type="submit"
                    disabled={!deactivateConfirmed}
                    className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Lanjut Verifikasi Keamanan
                  </button>
                </div>
              </>
            ) : deleteStep === 1 ? (
              <>
                <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-950 dark:text-red-200 space-y-1.5">
                  <p>
                    Akun akan masuk ke <strong>masa proses penghapusan 30 hari</strong>. Setelah 30 hari:
                  </p>
                  <p>
                    • Semua penghasilan &amp; saldo (<strong>{formatUsdClean(profile.availableBalance)}</strong>), tautan, website, dan data akun terhapus permanen.
                  </p>
                  <p>
                    • Akun yang telah dihapus permanen <strong>tidak bisa kembali aktif maupun digunakan lagi</strong>.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Alasan Penghapusan (Opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={deleteReason}
                    onChange={(e) => setDeleteReason(e.target.value)}
                    placeholder="Contoh: Sudah tidak menggunakan akun ini lagi"
                    className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Ketik <span className="font-mono font-bold text-red-700 dark:text-red-400">HAPUS AKUN</span> untuk melanjutkan *
                  </label>
                  <input
                    type="text"
                    required
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="HAPUS AKUN"
                    className="w-full px-3.5 py-2 border border-red-300 dark:border-red-800 rounded-lg text-sm font-mono uppercase bg-white dark:bg-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setDeleteMode(null)}
                    className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Kembali
                  </button>
                  <button
                    type="submit"
                    disabled={deleteConfirmText.trim().toUpperCase() !== 'HAPUS AKUN'}
                    className="px-4 py-2 bg-red-700 hover:bg-red-800 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Lanjut Verifikasi Keamanan
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-100 space-y-1">
                  <p className="font-bold">Re-Autentikasi Diperlukan</p>
                  <p>
                    {hasPasswordProvider
                      ? `Masukkan kata sandi akun Anda untuk mengonfirmasi ${
                          deleteMode === 'deactivate' ? 'penonaktifan sementara' : 'pengajuan penghapusan permanen'
                        } akun.`
                      : 'Klik tombol konfirmasi untuk memverifikasi identitas Anda melalui popup Google.'}
                  </p>
                </div>

                {hasPasswordProvider && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Kata Sandi Akun *
                    </label>
                    <div className="relative">
                      <input
                        type={showDeleteReauthPw ? 'text' : 'password'}
                        required
                        value={deleteReauthPassword}
                        onChange={(e) => setDeleteReauthPassword(e.target.value)}
                        placeholder="Masukkan kata sandi Anda"
                        className="w-full pl-3.5 pr-10 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => setShowDeleteReauthPw((v) => !v)}
                        className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer p-0.5"
                      >
                        {showDeleteReauthPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={deletingBusy}
                    onClick={() => setDeleteStep(1)}
                    className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Kembali
                  </button>
                  <button
                    type="submit"
                    disabled={deletingBusy || (hasPasswordProvider && !deleteReauthPassword)}
                    className={`px-4 py-2 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                      deleteMode === 'deactivate' ? 'bg-blue-700 hover:bg-blue-800' : 'bg-red-700 hover:bg-red-800'
                    }`}
                  >
                    {deletingBusy
                      ? 'Memverifikasi...'
                      : deleteMode === 'deactivate'
                      ? hasPasswordProvider
                        ? 'Verifikasi & Nonaktifkan Akun'
                        : 'Verifikasi Google & Nonaktifkan'
                      : hasPasswordProvider
                      ? 'Verifikasi & Mulai Hapus 30 Hari'
                      : 'Verifikasi Google & Hapus 30 Hari'}
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
