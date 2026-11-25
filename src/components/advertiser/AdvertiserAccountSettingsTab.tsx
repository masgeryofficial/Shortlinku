import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  Mail,
  RotateCcw,
  Save,
  Shield,
  ShieldCheck,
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
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, googleAuthProvider } from '../../lib/firebase';
import {
  cancelAccountDeletion,
  requestAccountDeletion,
  writeAuditLog,
} from '../../lib/dbService';
import { compressImageFileToDataUrl } from '../../lib/imageUtils';
import { ALL_COUNTRIES } from '../../lib/countries';
import { formatUsdClean } from '../../lib/defaults';
import { LoginHistoryEntry, NotificationPreferences, UserPrivate, UserProfile } from '../../types';
import { VerificationBadge } from '../VerificationBadge';

interface AdvertiserAccountSettingsTabProps {
  profile: UserProfile;
  privateInfo: UserPrivate | null;
  onRefresh: (opts?: { keepInDashboard?: boolean }) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onLogoutAll: () => Promise<void>;
}

type SettingsSubTab = 'general' | 'password' | 'security';

export function AdvertiserAccountSettingsTab({
  profile,
  privateInfo,
  onRefresh,
  onNotify,
  onLogoutAll,
}: AdvertiserAccountSettingsTabProps) {
  const [subTab, setSubTab] = useState<SettingsSubTab>('general');

  // Tab 1: Umum (General)
  const [fullName, setFullName] = useState(profile.fullName);
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl || '');
  const [avatarImgError, setAvatarImgError] = useState(false);
  const [avatarPreviewOpen, setAvatarPreviewOpen] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [phone, setPhone] = useState(privateInfo?.phone || '');
  const [country, setCountry] = useState(privateInfo?.country || 'Indonesia');
  const [savingGeneral, setSavingGeneral] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  // Tab 3: Autentikasi & Keamanan (2FA, Google Link, 30-day Deletion)
  const [twoFa, setTwoFa] = useState(Boolean(privateInfo?.twoFactorEnabled));
  const [savingTwoFa, setSavingTwoFa] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [providerTick, setProviderTick] = useState(0);

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [cancelingDeletion, setCancelingDeletion] = useState(false);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryEntry[]>([]);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>({
    email: profile.notificationPrefs?.email ?? true,
    inApp: profile.notificationPrefs?.inApp ?? true,
    security: profile.notificationPrefs?.security ?? true,
    payout: profile.notificationPrefs?.payout ?? true,
    marketing: profile.notificationPrefs?.marketing ?? false,
  });
  const [savingNotifPrefs, setSavingNotifPrefs] = useState(false);

  useEffect(() => {
    setFullName(profile.fullName);
    setAvatarUrl(profile.avatarUrl || '');
    setAvatarImgError(false);
    setNotifPrefs({
      email: profile.notificationPrefs?.email ?? true,
      inApp: profile.notificationPrefs?.inApp ?? true,
      security: profile.notificationPrefs?.security ?? true,
      payout: profile.notificationPrefs?.payout ?? true,
      marketing: profile.notificationPrefs?.marketing ?? false,
    });
  }, [profile.fullName, profile.avatarUrl, profile.notificationPrefs]);

  useEffect(() => {
    if (privateInfo) {
      setPhone(privateInfo.phone || '');
      setCountry(privateInfo.country || 'Indonesia');
      setTwoFa(Boolean(privateInfo.twoFactorEnabled));
    }
  }, [privateInfo]);

  useEffect(() => {
    const focusNotifPrefs = () => {
      setSubTab('security');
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

  useEffect(() => {
    let active = true;
    const loadLoginHistory = async () => {
      if (!auth.currentUser) return;
      try {
        const idToken = await auth.currentUser.getIdToken();
        const resp = await fetch('/api/user/login-history', {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        if (resp.ok) {
          const data = await resp.json();
          if (active && Array.isArray(data?.items)) setLoginHistory(data.items);
        }
      } catch {
        // ignore transient error
      }
    };
    if (subTab === 'security') {
      void loadLoginHistory();
    }
    return () => {
      active = false;
    };
  }, [subTab]);

  const currentUser = auth.currentUser;
  const providerList = currentUser?.providerData || [];
  const hasPasswordProvider = providerList.some((p) => p.providerId === 'password');
  const googleProviderInfo = providerList.find((p) => p.providerId === 'google.com');
  const isGoogleLinked = Boolean(googleProviderInfo);
  const displayEmail = privateInfo?.email || currentUser?.email || profile.email || '';

  // Ensure country option stays valid even if user has legacy custom value
  const countryOptions = ALL_COUNTRIES.includes(country)
    ? ALL_COUNTRIES
    : [country, ...ALL_COUNTRIES].filter(Boolean);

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

      await updateDoc(doc(db, 'users', profile.uid), {
        avatarUrl: persistentAvatarUrl,
        updatedAt: new Date().toISOString(),
      });
      await onRefresh();
      setAvatarPreviewOpen(false);
      onNotify('success', 'Foto profil Advertiser berhasil diunggah dan disimpan.');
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
      await updateDoc(doc(db, 'users', profile.uid), {
        avatarUrl: '',
        updatedAt: new Date().toISOString(),
      });
      await onRefresh();
      setAvatarPreviewOpen(false);
      onNotify('info', 'Foto profil dihapus.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus foto profil.');
    }
  };

  const upsertPrivateFields = async (patch: Record<string, any>) => {
    const now = new Date().toISOString();
    const privRef = doc(db, 'users', profile.uid, 'private', 'info');
    const snap = await getDoc(privRef).catch(() => null);
    if (snap && snap.exists()) {
      await updateDoc(privRef, { ...patch, updatedAt: now });
    } else {
      await setDoc(privRef, {
        uid: profile.uid,
        email: displayEmail || `${profile.uid.slice(0, 12)}@users.shortlinku`,
        phone: phone.trim(),
        country,
        language: 'id',
        timezone: 'Asia/Jakarta',
        twoFactorEnabled: twoFa,
        emailNotifications: true,
        privacyPublicProfile: false,
        emailVerified: Boolean(auth.currentUser?.emailVerified),
        ...patch,
        updatedAt: now,
      });
    }
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      onNotify('error', 'Nama lengkap wajib diisi.');
      return;
    }
    setSavingGeneral(true);
    try {
      const now = new Date().toISOString();
      await updateDoc(doc(db, 'users', profile.uid), {
        fullName: fullName.trim(),
        avatarUrl: avatarUrl.trim(),
        updatedAt: now,
      });
      await upsertPrivateFields({
        phone: phone.trim(),
        country,
      });
      if (auth.currentUser) {
        await updateProfile(auth.currentUser, { displayName: fullName.trim() }).catch(() => {});
      }
      await writeAuditLog(
        profile.uid,
        profile.role,
        'ADVERTISER_PROFILE_UPDATED',
        'user',
        profile.uid,
        `country=${country}`
      ).catch(() => {});
      await onRefresh();
      onNotify('success', 'Pengaturan umum akun Advertiser berhasil disimpan.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan pengaturan umum.');
    } finally {
      setSavingGeneral(false);
    }
  };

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
      onNotify('error', 'Konfirmasi kata sandi baru tidak cocok.');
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
        'ADVERTISER_PASSWORD_UPDATED',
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
        'ADVERTISER_EMAIL_CHANGE_REQUESTED',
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

  const handleToggleTwoFa = async (nextEnabled: boolean) => {
    setSavingTwoFa(true);
    setTwoFa(nextEnabled);
    try {
      await upsertPrivateFields({ twoFactorEnabled: nextEnabled });
      await writeAuditLog(
        profile.uid,
        profile.role,
        'ADVERTISER_2FA_UPDATED',
        'user_private',
        profile.uid,
        `twoFactorEnabled=${nextEnabled}`
      ).catch(() => {});
      await onRefresh();
      onNotify(
        'success',
        nextEnabled
          ? 'Autentikasi Dua Faktor (2FA) berhasil diaktifkan.'
          : 'Autentikasi Dua Faktor (2FA) dinonaktifkan.'
      );
    } catch (err: any) {
      setTwoFa(!nextEnabled);
      onNotify('error', err?.message || 'Gagal memperbarui status 2FA.');
    } finally {
      setSavingTwoFa(false);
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
        'ADVERTISER_GOOGLE_LINKED',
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
      onNotify('error', 'Buat kata sandi terlebih dahulu di tab "Ubah Kata Sandi" sebelum memutuskan akun Google.');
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

  const avatarInitial = (fullName || profile.fullName || profile.username || 'A').charAt(0).toUpperCase();

  return (
    <div className="space-y-6 max-w-3xl" data-provider-tick={providerTick}>
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Pengaturan Akun Advertiser</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Kelola informasi umum profil, ubah kata sandi, autentikasi dua faktor, tautan Google, dan status penghapusan akun.
        </p>
      </div>

      {/* 3 Tabs inside Pengaturan Akun */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl">
        {[
          { id: 'general' as const, label: 'Umum', icon: UserIcon },
          { id: 'password' as const, label: 'Kata Sandi & Email', icon: KeyRound },
          { id: 'security' as const, label: 'Autentikasi & Keamanan', icon: ShieldCheck },
        ].map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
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

      {/* TAB 1: UMUM */}
      {subTab === 'general' && (
        <form
          onSubmit={handleSaveGeneral}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
        >
          {/* Upload Foto Profil */}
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
                title="Upload foto profil"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 space-y-2">
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                  <span data-no-translate="true">{fullName || profile.fullName}</span>
                  <VerificationBadge user={profile} />
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Unggah foto profil akun Advertiser Anda (JPG, PNG, WebP, GIF). Perubahan langsung tersimpan.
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
                Nama Lengkap *
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nama lengkap Anda"
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Username (Tidak bisa diubah)
              </label>
              <div className="relative">
                <input
                  type="text"
                  readOnly
                  disabled
                  value={profile.username}
                  className="notranslate w-full pl-3.5 pr-9 py-2 bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg text-sm font-mono text-slate-500 dark:text-slate-400 cursor-not-allowed"
                />
                <Lock className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Email (Tidak bisa diubah)
              </label>
              <div className="relative">
                <input
                  type="email"
                  readOnly
                  disabled
                  value={displayEmail}
                  className="notranslate w-full pl-3.5 pr-9 py-2 bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg text-sm text-slate-500 dark:text-slate-400 cursor-not-allowed"
                />
                <Lock className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nomor Telepon
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+62812..."
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Negara
            </label>
            <div className="relative">
              <Globe className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="notranslate w-full pl-9 pr-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {countryOptions.map((countryName) => (
                  <option key={countryName} value={countryName}>
                    {countryName}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Menampilkan daftar lengkap negara di seluruh dunia ({countryOptions.length} negara &amp; wilayah).
            </p>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingGeneral}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingGeneral ? 'Menyimpan...' : 'Simpan Pengaturan Umum'}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: UBAH KATA SANDI & EMAIL */}
      {subTab === 'password' && (
        <div className="space-y-6">
          <form
            onSubmit={handleChangePassword}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
          >
            <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Ubah Kata Sandi Akun</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Gunakan kombinasi huruf, angka, dan simbol minimal 6 karakter. Email pemberitahuan keamanan dikirim otomatis via SMTP.
              </p>
            </div>

          {!hasPasswordProvider && (
            <div className="p-3.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-xs text-blue-900 dark:text-blue-200">
              Akun ini saat ini masuk melalui <strong>Google Login</strong> dan belum memiliki kata sandi email. Isi kata sandi baru di bawah untuk menambahkan akses login email &amp; kata sandi (kolom kata sandi saat ini boleh dikosongkan).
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
                Konfirmasi Kata Sandi Baru *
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
                  aria-label="Tampilkan atau sembunyikan konfirmasi kata sandi"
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
              <span>{savingPassword ? 'Memperbarui...' : 'Perbarui Kata Sandi'}</span>
            </button>
          </div>
        </form>

        <form
          onSubmit={handleChangeEmail}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
        >
          <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Ubah Alamat Email Akun</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Email saat ini: <strong className="font-mono text-slate-800 dark:text-slate-200">{displayEmail || '-'}</strong>. Kami akan mengirim verifikasi ke email baru &amp; notifikasi keamanan via SMTP.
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
        </div>
      )}

      {/* TAB 3: AUTENTIKASI & KEAMANAN */}
      {subTab === 'security' && (
        <div className="space-y-6">
          {/* 1. Autentikasi Dua Faktor (2FA) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                      Autentikasi Dua Faktor (2FA)
                    </h2>
                    <span
                      className={`text-[11px] font-bold uppercase ${
                        twoFa ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      · {twoFa ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Tambahkan lapisan verifikasi ekstra untuk melindungi saldo iklan, transaksi top-up, dan perubahan kampanye Advertiser.
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={savingTwoFa}
                onClick={() => handleToggleTwoFa(!twoFa)}
                className={`shrink-0 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors disabled:opacity-60 ${
                  twoFa
                    ? 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    : 'bg-blue-700 hover:bg-blue-800 text-white'
                }`}
              >
                {savingTwoFa ? 'Menyimpan...' : twoFa ? 'Nonaktifkan 2FA' : 'Aktifkan 2FA'}
              </button>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Ingin mencabut akses dari seluruh browser atau perangkat lain yang masih login?
              </p>
              <button
                type="button"
                onClick={onLogoutAll}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold rounded-lg cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Logout Semua Perangkat</span>
              </button>
            </div>
          </div>

          {/* 2. Hubungkan dengan Akun Google */}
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
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                      Hubungkan dengan Akun Google
                    </h2>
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
                      ? `Akun Google (${googleProviderInfo?.email || displayEmail}) telah terhubung untuk masuk sekali klik dengan aman.`
                      : 'Tautkan akun Google Anda untuk login lebih cepat tanpa perlu mengetik kata sandi.'}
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

          {/* 2b. Preferensi Notifikasi Akun */}
          <div id="notification-settings" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 scroll-mt-24">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Preferensi Notifikasi Akun</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Atur saluran pemberitahuan billing, keamanan login, status kampanye, dan pembaruan platform.
                </p>
              </div>
              <button
                type="button"
                disabled={savingNotifPrefs}
                onClick={async () => {
                  setSavingNotifPrefs(true);
                  try {
                    await updateDoc(doc(db, 'users', profile.uid), {
                      notificationPrefs: notifPrefs,
                      updatedAt: new Date().toISOString(),
                    });
                    await onRefresh({ keepInDashboard: true });
                    onNotify('success', 'Preferensi notifikasi berhasil diperbarui.');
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
                  { key: 'payout', label: 'Status Top Up, Saldo & Refund' },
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

          {/* 2c. Riwayat Login (Login History) */}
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
                          {new Date(lh.createdAt).toLocaleString('id-ID')}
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

          {/* 3. Penghapusan Akun Advertiser (30 Hari Masa Proses -> Permanen) */}
          {profile.role !== 'super_admin' && (
            <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-xl p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 flex items-center justify-center shrink-0">
                  {profile.deletionStatus === 'pending_deletion' ? (
                    <Clock className="w-5 h-5 text-amber-700 dark:text-amber-400" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-red-700 dark:text-red-400" />
                  )}
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase text-red-700 dark:text-red-400">
                    {profile.deletionStatus === 'pending_deletion'
                      ? 'Proses Penghapusan 30 Hari Aktif'
                      : 'Zona Berbahaya · Penghapusan Akun'}
                  </p>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                    Penghapusan Akun Advertiser
                  </h3>
                </div>
              </div>

              {profile.deletionStatus === 'pending_deletion' ? (
                (() => {
                  const targetMs =
                    Number(profile.scheduledDeletionMs || 0) ||
                    (profile.scheduledDeletionAt ? new Date(profile.scheduledDeletionAt).getTime() : 0);
                  const msLeft = Math.max(0, targetMs - Date.now());
                  const daysLeft = Math.max(0, Math.ceil(msLeft / 86400000));
                  return (
                    <div className="space-y-4">
                      <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-100 space-y-2 leading-relaxed">
                        <p>
                          Akun Advertiser Anda saat ini berada dalam{' '}
                          <strong>masa proses penghapusan selama 30 hari</strong> (sisa waktu sekitar{' '}
                          <strong>{daysLeft} hari</strong>).
                        </p>
                        <p>
                          Jika tidak dibatalkan sebelum{' '}
                          <strong>
                            {targetMs > 0
                              ? new Date(targetMs).toLocaleString('id-ID', {
                                  dateStyle: 'full',
                                  timeStyle: 'short',
                                })
                              : 'batas waktu berakhir'}
                          </strong>
                          , seluruh kampanye iklan, saldo Advertiser (
                          <strong>{formatUsdClean(profile.advertiserBalance || 0)}</strong>), saldo Publisher (
                          <strong>{formatUsdClean(profile.availableBalance || 0)}</strong>), riwayat transaksi, dan data akun akan{' '}
                          <strong>dihapus secara permanen</strong> dan tidak dapat diaktifkan kembali.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="text-xs text-slate-600 dark:text-slate-300">
                          <p>
                            Diajukan pada:{' '}
                            <span className="font-mono font-semibold text-slate-900 dark:text-white">
                              {profile.deletionRequestedAt
                                ? new Date(profile.deletionRequestedAt).toLocaleString('id-ID')
                                : '-'}
                            </span>
                          </p>
                          {profile.deletionReason && <p className="mt-0.5">Alasan: {profile.deletionReason}</p>}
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
                                'Penghapusan akun dibatalkan. Akun Advertiser Anda aktif kembali.'
                              );
                            } catch (err: any) {
                              onNotify('error', err?.message || 'Gagal membatalkan penghapusan akun.');
                              await onRefresh();
                            } finally {
                              setCancelingDeletion(false);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{cancelingDeletion ? 'Membatalkan...' : 'Batalkan Penghapusan Akun'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })()
              ) : (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-red-50/70 dark:bg-red-950/30 border border-red-100 dark:border-red-900/60 text-xs text-red-950 dark:text-red-200 space-y-1.5 leading-relaxed">
                    <p>
                      Pengajuan penghapusan akun Advertiser akan memasuki{' '}
                      <strong>masa tenggang 30 hari</strong> sebelum penghapusan permanen dijalankan.
                    </p>
                    <ul className="list-disc pl-4 space-y-1">
                      <li>
                        Selama <strong>30 hari</strong> tersebut, Anda masih dapat membatalkan penghapusan kapan saja agar akun tetap aktif.
                      </li>
                      <li>
                        Setelah 30 hari berakhir, akun akan <strong>dihapus secara permanen</strong> beserta seluruh kampanye iklan, sisa Advertising Balance (<strong>{formatUsdClean(profile.advertiserBalance || 0)}</strong>), saldo Publisher (<strong>{formatUsdClean(profile.availableBalance || 0)}</strong>), dan data profil terkait.
                      </li>
                      <li>
                        Akun yang sudah dihapus permanen tidak dapat dikembalikan maupun digunakan lagi.
                      </li>
                    </ul>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteConfirmText('');
                        setDeleteReason('');
                        setDeleteModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-red-700 hover:bg-red-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus Akun Advertiser</span>
                    </button>
                  </div>
                </div>
              )}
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
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Foto Profil Advertiser</h3>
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

      {/* Modal Konfirmasi Penghapusan Akun Advertiser (30 Hari) */}
      {deleteModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (deleteConfirmText.trim().toUpperCase() !== 'HAPUS AKUN') {
                onNotify('error', 'Ketik "HAPUS AKUN" untuk mengonfirmasi penghapusan akun.');
                return;
              }
              if (!auth.currentUser) {
                onNotify('error', 'Sesi login tidak ditemukan.');
                return;
              }
              setDeletingBusy(true);
              try {
                const res = await requestAccountDeletion(
                  auth.currentUser,
                  deleteReason || 'Permintaan penghapusan akun Advertiser'
                );
                setDeleteModalOpen(false);
                await onRefresh({ keepInDashboard: true });
                onNotify(
                  'info',
                  `Proses penghapusan akun Advertiser 30 hari dimulai hingga ${new Date(
                    res.scheduledDeletionAt
                  ).toLocaleDateString('id-ID')}. Setelah 30 hari akun akan dihapus secara permanen.`
                );
              } catch (err: any) {
                onNotify('error', err?.message || 'Gagal mengajukan penghapusan akun.');
              } finally {
                setDeletingBusy(false);
              }
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-red-800 dark:text-red-400">
                Konfirmasi Penghapusan Akun Advertiser
              </h3>
              <button
                type="button"
                onClick={() => setDeleteModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-950 dark:text-red-200 space-y-1.5">
              <p>
                Akun Anda akan masuk ke <strong>masa proses penghapusan 30 hari</strong>. Setelah 30 hari:
              </p>
              <p>
                • Seluruh kampanye iklan, sisa saldo iklan (<strong>{formatUsdClean(profile.advertiserBalance || 0)}</strong>), dan seluruh data akun terhapus permanen.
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
                placeholder="Contoh: Kampanye iklan sudah selesai"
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
                onClick={() => setDeleteModalOpen(false)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={deletingBusy || deleteConfirmText.trim().toUpperCase() !== 'HAPUS AKUN'}
                className="px-4 py-2 bg-red-700 hover:bg-red-800 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {deletingBusy ? 'Memproses...' : 'Mulai Proses Hapus 30 Hari'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
