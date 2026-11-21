import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlink,
  Upload,
  X,
} from 'lucide-react';
import { User, sendPasswordResetEmail, unlink, updatePassword } from 'firebase/auth';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { compressImageFileToDataUrl } from '../../lib/imageUtils';
import { UserProfile } from '../../types';
import { VerificationBadge } from '../VerificationBadge';

export interface AdminProfileData {
  username: string;
  fullName: string;
  email: string;
  role: 'admin' | 'super_admin';
  avatarUrl: string;
  twoFactorEnabled: boolean;
  twoFactorBackupCodesCount?: number;
  googleLinked: boolean;
  googleEmail: string;
  updatedAt: string;
}

export interface AdminLoginLogItem {
  id: string;
  username: string;
  email?: string;
  role: string;
  method: 'credentials' | 'google_oauth' | '2fa_verified' | 'security_action';
  status: 'success' | 'failed' | 'blocked' | 'unlinked' | 'updated';
  ipMasked: string;
  country: string;
  device: string;
  browser: string;
  os: string;
  details: string;
  createdAt: string;
}

interface AdminProfileSettingsTabProps {
  firebaseUser: User | null;
  userProfile: UserProfile | null;
  isSuperAdmin: boolean;
  adminToken?: string | null;
  adminProfile: AdminProfileData;
  loginLogs: AdminLoginLogItem[];
  avatarModalOpen: boolean;
  onCloseAvatarModal: () => void;
  onOpenAvatarModal: () => void;
  onRefreshProfile: () => Promise<void>;
  onGoogleUnlinked: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function AdminProfileSettingsTab({
  firebaseUser,
  userProfile,
  isSuperAdmin,
  adminToken,
  adminProfile,
  loginLogs,
  avatarModalOpen,
  onCloseAvatarModal,
  onOpenAvatarModal,
  onRefreshProfile,
  onGoogleUnlinked,
  onNotify,
}: AdminProfileSettingsTabProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fullName, setFullName] = useState(adminProfile.fullName || 'Administrator Shortlinku');
  const [avatarUrl, setAvatarUrl] = useState(adminProfile.avatarUrl || '');
  const [avatarImgError, setAvatarImgError] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [savingProfile, setSavingProfile] = useState(false);

  // Password change state
  const [targetScope, setTargetScope] = useState<'admin_panel' | 'super_admin'>('admin_panel');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // Unlink Google modal state
  const [unlinkModalOpen, setUnlinkModalOpen] = useState(false);
  const [unlinkingGoogle, setUnlinkingGoogle] = useState(false);

  // 2FA state
  const [twoFaSetup, setTwoFaSetup] = useState<{
    secret: string;
    otpauthUrl: string;
    currentCodePreview: string;
  } | null>(null);
  const [twoFaCodeInput, setTwoFaCodeInput] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [twoFaBusy, setTwoFaBusy] = useState(false);

  // Login logs filter
  const [logStatusFilter, setLogStatusFilter] = useState<'all' | AdminLoginLogItem['status']>('all');

  useEffect(() => {
    setFullName(adminProfile.fullName || 'Administrator Shortlinku');
    setAvatarUrl(adminProfile.avatarUrl || '');
    setAvatarImgError(false);
  }, [adminProfile.fullName, adminProfile.avatarUrl]);

  const getAuthHeaders = async (includeJson = true): Promise<Record<string, string>> => {
    const headers: Record<string, string> = {};
    if (includeJson) headers['Content-Type'] = 'application/json';
    if (adminToken) headers['x-admin-token'] = adminToken;
    if (firebaseUser) {
      try {
        const idToken = await firebaseUser.getIdToken();
        if (idToken) headers['Authorization'] = `Bearer ${idToken}`;
      } catch {
        // ignore token fetch issue
      }
    }
    return headers;
  };

  const MAX_AVATAR_BYTES = 128 * 1024 * 1024; // Mendukung upload hingga 100 MB+ (batas aman 128 MB)

  const handleAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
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

    setUploadingAvatar(true);
    setUploadProgress(0);
    try {
      const idToken = firebaseUser ? await firebaseUser.getIdToken().catch(() => '') : '';
      const uploadedUrl = await new Promise<string>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/profile/avatar?scope=admin');
        if (adminToken) xhr.setRequestHeader('x-admin-token', adminToken);
        if (idToken) xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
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
              reject(new Error(json.error || 'Gagal mengunggah foto profil Admin.'));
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
      const nowIso = new Date().toISOString();

      const patchHeaders = await getAuthHeaders(true);
      await fetch('/api/admin/profile', {
        method: 'PATCH',
        headers: patchHeaders,
        body: JSON.stringify({
          avatarUrl: persistentAvatarUrl,
          avatarDataUrl: compactDataUrl || undefined,
        }),
      }).catch(() => {});

      setAvatarUrl(persistentAvatarUrl);
      setAvatarImgError(false);

      if (firebaseUser) {
        if (userProfile) {
          await updateDoc(doc(db, 'users', userProfile.uid), {
            avatarUrl: persistentAvatarUrl,
            updatedAt: nowIso,
          }).catch(() => {});
        }
        await setDoc(
          doc(db, 'admin_profile', 'default'),
          {
            id: 'default',
            fullName: fullName.trim() || adminProfile.fullName || 'Administrator Shortlinku',
            avatarUrl: persistentAvatarUrl,
            updatedAt: nowIso,
          },
          { merge: true }
        ).catch(() => {});
      }

      await onRefreshProfile();
      onCloseAvatarModal();
      onNotify('success', 'Foto profil Admin berhasil diunggah dan tersimpan permanen.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengunggah foto profil Admin.');
    } finally {
      setUploadingAvatar(false);
      setUploadProgress(0);
    }
  };

  const handleRemoveAvatar = async () => {
    try {
      const nowIso = new Date().toISOString();
      const headers = await getAuthHeaders(true);
      const resp = await fetch('/api/admin/profile', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ avatarUrl: '' }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => null);
        throw new Error(err?.error || 'Gagal menghapus foto profil Admin.');
      }
      if (firebaseUser) {
        if (userProfile) {
          await updateDoc(doc(db, 'users', userProfile.uid), {
            avatarUrl: '',
            updatedAt: nowIso,
          }).catch(() => {});
        }
        await setDoc(
          doc(db, 'admin_profile', 'default'),
          {
            id: 'default',
            fullName: fullName.trim() || adminProfile.fullName || 'Administrator Shortlinku',
            avatarUrl: '',
            updatedAt: nowIso,
          },
          { merge: true }
        ).catch(() => {});
      }
      setAvatarUrl('');
      setAvatarImgError(false);
      await onRefreshProfile();
      onCloseAvatarModal();
      onNotify('info', 'Foto profil Admin dihapus.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus foto profil.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const nowIso = new Date().toISOString();
      const headers = await getAuthHeaders(true);
      const resp = await fetch('/api/admin/profile', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          fullName: fullName.trim(),
          avatarUrl,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(json.error || 'Gagal menyimpan profil Admin.');

      if (firebaseUser) {
        if (userProfile) {
          await updateDoc(doc(db, 'users', userProfile.uid), {
            fullName: fullName.trim(),
            avatarUrl,
            updatedAt: nowIso,
          }).catch(() => {});
        }
        await setDoc(
          doc(db, 'admin_profile', 'default'),
          {
            id: 'default',
            fullName: fullName.trim(),
            avatarUrl,
            updatedAt: nowIso,
          },
          { merge: true }
        ).catch(() => {});
      }
      await onRefreshProfile();
      onNotify('success', 'Profil Admin berhasil diperbarui.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan profil Admin.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (targetScope === 'super_admin' && !isSuperAdmin) {
      onNotify('error', 'Admin, pengguna, moderator, dan staf tidak diizinkan mengubah kata sandi akun super_admin.');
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
      if (targetScope === 'super_admin') {
        if (!firebaseUser) {
          throw new Error('Hubungkan akun super_admin terlebih dahulu untuk mengubah kata sandi super_admin.');
        }
        const hasPasswordProvider = firebaseUser.providerData.some((p) => p.providerId === 'password');
        if (hasPasswordProvider) {
          await updatePassword(firebaseUser, newPassword);
        } else if (firebaseUser.email) {
          await sendPasswordResetEmail(auth, firebaseUser.email);
        }
      }

      const headers = await getAuthHeaders(true);
      const resp = await fetch('/api/admin/profile/password', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          targetAccount: targetScope,
          currentPassword,
          newPassword,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(json.error || 'Gagal mengubah kata sandi.');

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await onRefreshProfile();
      if (targetScope === 'super_admin' && !firebaseUser?.providerData.some((p) => p.providerId === 'password')) {
        onNotify('success', `Email pengaturan kata sandi baru dikirim ke ${firebaseUser?.email}.`);
      } else {
        onNotify('success', json.message || 'Kata sandi berhasil diperbarui.');
      }
    } catch (err: any) {
      if (err?.code === 'auth/requires-recent-login') {
        onNotify('error', 'Demi keamanan, silakan keluar dan masuk ulang dengan akun super_admin sebelum mengganti kata sandi.');
      } else {
        onNotify('error', err?.message || 'Gagal memperbarui kata sandi.');
      }
    } finally {
      setSavingPassword(false);
    }
  };

  const handleConfirmUnlinkGoogle = async () => {
    if (!isSuperAdmin) {
      onNotify('error', 'Hanya super_admin yang bisa memutuskan Tautan Google.');
      return;
    }
    setUnlinkingGoogle(true);
    try {
      const headers = await getAuthHeaders(true);
      const resp = await fetch('/api/admin/profile/unlink-google', {
        method: 'POST',
        headers,
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(json.error || 'Gagal memutuskan Tautan Google.');

      if (firebaseUser) {
        const hasGoogle = firebaseUser.providerData.some((p) => p.providerId === 'google.com');
        if (hasGoogle && firebaseUser.providerData.length > 1) {
          await unlink(firebaseUser, 'google.com').catch(() => {});
        } else {
          await onGoogleUnlinked();
        }
      }
      setUnlinkModalOpen(false);
      await onRefreshProfile();
      onNotify('success', 'Tautan Google Super Admin berhasil diputuskan.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memutuskan Tautan Google.');
    } finally {
      setUnlinkingGoogle(false);
    }
  };

  const handleStart2FASetup = async () => {
    setTwoFaBusy(true);
    try {
      const headers = await getAuthHeaders(true);
      const resp = await fetch('/api/admin/profile/2fa/setup', { method: 'POST', headers });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(json.error || 'Gagal menyiapkan 2FA.');
      setTwoFaSetup({
        secret: json.secret,
        otpauthUrl: json.otpauthUrl,
        currentCodePreview: json.currentCodePreview,
      });
      setTwoFaCodeInput('');
      setBackupCodes([]);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyiapkan Autentikasi Dua Faktor.');
    } finally {
      setTwoFaBusy(false);
    }
  };

  const handleVerify2FASetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaBusy(true);
    try {
      const headers = await getAuthHeaders(true);
      const resp = await fetch('/api/admin/profile/2fa/verify', {
        method: 'POST',
        headers,
        body: JSON.stringify({ code: twoFaCodeInput.trim() }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(json.error || 'Kode verifikasi 2FA tidak valid.');

      if (firebaseUser && userProfile) {
        await updateDoc(doc(db, 'users', userProfile.uid, 'private', 'info'), {
          twoFactorEnabled: true,
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      }

      setBackupCodes(json.backupCodes || []);
      setTwoFaSetup(null);
      setTwoFaCodeInput('');
      await onRefreshProfile();
      onNotify('success', 'Autentikasi Dua Faktor (2FA) Admin berhasil diaktifkan.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memverifikasi kode 2FA.');
    } finally {
      setTwoFaBusy(false);
    }
  };

  const handleDisable2FA = async () => {
    setTwoFaBusy(true);
    try {
      const headers = await getAuthHeaders(true);
      const resp = await fetch('/api/admin/profile/2fa/disable', { method: 'POST', headers });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(json.error || 'Gagal menonaktifkan 2FA.');

      if (firebaseUser && userProfile) {
        await updateDoc(doc(db, 'users', userProfile.uid, 'private', 'info'), {
          twoFactorEnabled: false,
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      }

      setTwoFaSetup(null);
      setBackupCodes([]);
      await onRefreshProfile();
      onNotify('info', 'Autentikasi Dua Faktor (2FA) Admin dinonaktifkan.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menonaktifkan 2FA.');
    } finally {
      setTwoFaBusy(false);
    }
  };

  const avatarInitial = (fullName || adminProfile.username || 'A').charAt(0).toUpperCase();
  const filteredLogs = loginLogs.filter((l) => logStatusFilter === 'all' || l.status === logStatusFilter);
  const googleConnected = Boolean(adminProfile.googleLinked || firebaseUser);
  const linkedGoogleEmail = adminProfile.googleEmail || firebaseUser?.email || '';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">Profile Settings — Admin Security &amp; Identity</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Kelola foto profil Admin, kata sandi dengan proteksi role super_admin, tautan Google, Autentikasi Dua Faktor (2FA), dan log aktivitas login.
        </p>
      </div>

      {/* Hidden reusable file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp,image/heic"
        onChange={handleAvatarSelected}
        className="hidden"
      />

      {/* 1. IDENTITAS & UPLOAD FOTO ADMIN */}
      <form onSubmit={handleSaveProfile} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="pb-5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="relative w-20 h-20 shrink-0">
            <button
              type="button"
              onClick={onOpenAvatarModal}
              className="w-20 h-20 rounded-full overflow-hidden border-2 border-slate-200 dark:border-slate-700 hover:border-blue-600 transition-colors cursor-pointer block bg-slate-100 dark:bg-slate-800"
              title="Klik untuk melihat atau mengubah foto profil Admin"
            >
              {avatarUrl && !avatarImgError ? (
                <img
                  src={avatarUrl}
                  alt={fullName}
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
              title="Upload foto profil Admin"
            >
              <Camera className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1">
                <span>{fullName || adminProfile.fullName}</span>
                <VerificationBadge
                  user={{
                    fullName: fullName || adminProfile.fullName,
                    username: adminProfile.username,
                    role: isSuperAdmin ? 'super_admin' : adminProfile.role,
                  }}
                />
              </p>
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${isSuperAdmin ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'}`}>
                {isSuperAdmin ? 'super_admin' : adminProfile.role}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Foto Admin ini muncul di Sidebar Menu dan dapat diklik untuk diubah kapan saja (mendukung upload hingga 100 MB+, JPG/PNG/WebP/GIF).
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingAvatar ? `Mengunggah ${uploadProgress}%...` : avatarUrl ? 'Ganti Foto Admin' : 'Upload Foto Admin'}</span>
              </button>
              {avatarUrl && (
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={handleRemoveAvatar}
                  className="inline-flex items-center gap-1 px-3 py-2 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Foto</span>
                </button>
              )}
            </div>
            {uploadingAvatar && (
              <div className="w-full max-w-xs space-y-1">
                <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full bg-blue-700 transition-all duration-150" style={{ width: `${uploadProgress}%` }} />
                </div>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Mengunggah foto... {uploadProgress}%</p>
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Tampilan Admin</label>
            <input
              type="text"
              required
              value={fullName || ''}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              <Lock className="w-3 h-3 text-slate-400" />
              <span>Username (Tidak Bisa Diubah)</span>
            </label>
            <input
              type="text"
              readOnly
              disabled
              value={adminProfile.username || ''}
              className="w-full px-3.5 py-2 bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-sm font-mono text-slate-500 dark:text-slate-400 cursor-not-allowed"
            />
            <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">Username dikunci permanen oleh kebijakan keamanan.</p>
          </div>
          <div>
            <label className="flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              <Lock className="w-3 h-3 text-slate-400" />
              <span>Email (Tidak Bisa Diubah)</span>
            </label>
            <input
              type="email"
              readOnly
              disabled
              value={linkedGoogleEmail || adminProfile.email || ''}
              className="w-full px-3.5 py-2 bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-sm font-mono text-slate-500 dark:text-slate-400 cursor-not-allowed"
            />
            <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">Email tidak dapat diubah untuk menjaga integritas otoritas.</p>
          </div>
        </div>

        <div>
          <button
            type="submit"
            disabled={savingProfile}
            className="px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
          >
            {savingProfile ? 'Menyimpan...' : 'Simpan Profil Admin'}
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 2. UBAH KATA SANDI (DENGAN PROTEKSI ROLE SUPER_ADMIN) */}
        <form onSubmit={handleChangePassword} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <span>Ubah Kata Sandi</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Perbarui kata sandi login Admin Panel atau akun super_admin.
              </p>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <span>
              <strong>Proteksi Role:</strong> Akun dengan role <strong>admin</strong>, <strong>pengguna</strong>, <strong>moderator</strong>, maupun <strong>staf</strong> tidak dapat mengubah kata sandi akun <strong>super_admin</strong>.
            </span>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Target Akun</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setTargetScope('admin_panel')}
                className={`px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                  targetScope === 'admin_panel'
                    ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                Admin Panel (@{adminProfile.username})
              </button>
              <button
                type="button"
                onClick={() => setTargetScope('super_admin')}
                className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  targetScope === 'super_admin'
                    ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {!isSuperAdmin && <Lock className="w-3 h-3 text-slate-400" />}
                <span>Akun super_admin</span>
              </button>
            </div>
          </div>

          {targetScope === 'super_admin' && !isSuperAdmin ? (
            <div className="p-4 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-xs text-red-800 dark:text-red-300 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                <span>Perubahan Kata Sandi super_admin Diblokir</span>
              </p>
              <p>
                Anda masuk dengan otoritas <strong>admin</strong>. Role admin, pengguna, moderator, dan staf tidak memiliki izin mengubah kata sandi akun <strong>super_admin</strong>.
              </p>
            </div>
          ) : (
            <>
              {targetScope === 'admin_panel' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kata Sandi Saat Ini</label>
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Masukkan kata sandi Admin saat ini"
                    className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kata Sandi Baru</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Konfirmasi Kata Sandi Baru</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ulangi kata sandi baru"
                  className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={savingPassword}
                className="px-4 py-2.5 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
              >
                {savingPassword ? 'Memproses...' : 'Perbarui Kata Sandi'}
              </button>
            </>
          )}
        </form>

        {/* 3. AUTENTIKASI DUA FAKTOR (2FA) & TAUTAN GOOGLE */}
        <div className="space-y-6">
          {/* Tautan Google */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Tautan Akun Google</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Hanya akun dengan role <strong>super_admin</strong> yang dapat memutuskan Tautan Google.
                </p>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  googleConnected ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {googleConnected ? 'Terhubung' : 'Tidak Terhubung'}
              </span>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg text-xs">
              <p className="text-slate-500 dark:text-slate-400">Email Google Tertaut:</p>
              <p className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                {googleConnected ? linkedGoogleEmail || adminProfile.email : 'Belum ada akun Google tertaut'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={!isSuperAdmin || !googleConnected}
                onClick={() => setUnlinkModalOpen(true)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  isSuperAdmin && googleConnected
                    ? 'border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-950 text-red-700 dark:text-red-300 cursor-pointer'
                    : 'border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                }`}
              >
                {!isSuperAdmin ? <Lock className="w-3.5 h-3.5" /> : <Unlink className="w-3.5 h-3.5" />}
                <span>Putuskan Tautan Google</span>
              </button>
              {!isSuperAdmin && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                  Terkunci: Hanya super_admin yang bisa memutuskan Tautan Google.
                </p>
              )}
            </div>
          </div>

          {/* Autentikasi Dua Faktor (2FA) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  <span>Autentikasi Dua Faktor (2FA)</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Lindungi login Admin Panel dengan kode OTP TOTP 6 digit (Google Authenticator / Authy).
                </p>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  adminProfile.twoFactorEnabled ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {adminProfile.twoFactorEnabled ? '2FA AKTIF' : 'NONAKTIF'}
              </span>
            </div>

            {adminProfile.twoFactorEnabled ? (
              <div className="space-y-3">
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    2FA aktif. Setiap login menggunakan kredensial Admin memerlukan kode OTP 6 digit.
                  </span>
                </div>
                {backupCodes.length > 0 && (
                  <div className="p-3 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg text-xs space-y-1.5">
                    <p className="font-bold text-slate-900 dark:text-white">Kode Cadangan Pemulihan (Simpan Aman):</p>
                    <div className="grid grid-cols-2 gap-1.5 font-mono">
                      {backupCodes.map((c) => (
                        <span key={c} className="px-2 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-center text-slate-800 dark:text-slate-100">
                          {c}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  disabled={twoFaBusy}
                  onClick={handleDisable2FA}
                  className="px-4 py-2 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {twoFaBusy ? 'Memproses...' : 'Nonaktifkan 2FA'}
                </button>
              </div>
            ) : twoFaSetup ? (
              <form onSubmit={handleVerify2FASetup} className="space-y-3 border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/40 rounded-lg p-4">
                <p className="text-xs font-bold text-slate-900 dark:text-white">Langkah Aktivasi 2FA</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Masukkan kunci rahasia di bawah ke aplikasi Authenticator Anda, lalu masukkan kode 6 digit untuk memverifikasi:
                </p>
                <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono">
                  <span className="truncate font-bold text-slate-900 dark:text-white">{twoFaSetup.secret}</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(twoFaSetup.secret);
                      onNotify('info', 'Kunci rahasia 2FA disalin.');
                    }}
                    className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin</span>
                  </button>
                </div>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Kode verifikasi saat ini: <strong className="text-slate-900 dark:text-white">{twoFaSetup.currentCodePreview}</strong>
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={twoFaCodeInput}
                    onChange={(e) => setTwoFaCodeInput(e.target.value.replace(/\D/g, ''))}
                    placeholder="Kode 6 digit"
                    className="flex-1 px-3 py-2 bg-white dark:bg-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-mono tracking-widest"
                  />
                  <button
                    type="submit"
                    disabled={twoFaBusy}
                    className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    Verifikasi &amp; Aktifkan
                  </button>
                  <button
                    type="button"
                    onClick={() => setTwoFaSetup(null)}
                    className="px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs rounded-lg cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                disabled={twoFaBusy}
                onClick={handleStart2FASetup}
                className="px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
              >
                {twoFaBusy ? 'Menyiapkan...' : 'Aktifkan Autentikasi Dua Faktor (2FA)'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 4. LOG AKTIVITAS LOGIN ADMIN */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Log Aktivitas Login Admin ({filteredLogs.length})</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Catatan autentikasi Admin Panel, login Google Super Admin, percobaan gagal, blokir keamanan, dan perubahan kredensial.
            </p>
          </div>
          <select
            value={logStatusFilter}
            onChange={(e) => setLogStatusFilter(e.target.value as any)}
            className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 dark:text-slate-100"
          >
            <option value="all">Semua Aktivitas</option>
            <option value="success">Success</option>
            <option value="failed">Failed</option>
            <option value="blocked">Blocked</option>
            <option value="updated">Updated</option>
            <option value="unlinked">Unlinked</option>
          </select>
        </div>

        {filteredLogs.length === 0 ? (
          <p className="p-6 text-xs text-slate-500 dark:text-slate-400">Belum ada log aktivitas login Admin yang tercatat.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-4">Waktu</th>
                  <th className="py-3 px-4">Akun &amp; Role</th>
                  <th className="py-3 px-4">Metode</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">IP / Perangkat</th>
                  <th className="py-3 px-4">Detail Aktivitas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/60">
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {new Date(l.createdAt).toLocaleString('id-ID')}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-bold text-slate-900 dark:text-white">@{l.username}</p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 uppercase">
                        {l.role} {l.email ? `· ${l.email}` : ''}
                      </p>
                    </td>
                    <td className="py-3 px-4 font-mono uppercase text-[11px] text-slate-700 dark:text-slate-300">{l.method}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          l.status === 'success'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : l.status === 'failed' || l.status === 'blocked'
                            ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                            : l.status === 'unlinked'
                            ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                            : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                        }`}
                      >
                        {l.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      <p>{l.ipMasked} · {l.country}</p>
                      <p className="text-slate-400 dark:text-slate-500">{l.device} · {l.browser} ({l.os})</p>
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300 max-w-xs">{l.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Preview & Upload Foto Admin (terbuka juga saat foto di Sidebar diklik) */}
      {avatarModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-4"
          onClick={onCloseAvatarModal}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-sm w-full p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Foto Profil Admin</h3>
              <button
                type="button"
                onClick={onCloseAvatarModal}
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
                    alt={fullName}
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

            {uploadingAvatar && (
              <div className="space-y-1">
                <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full bg-blue-700 transition-all duration-150" style={{ width: `${uploadProgress}%` }} />
                </div>
                <p className="text-center text-[11px] font-mono text-slate-500 dark:text-slate-400">Mengunggah foto... {uploadProgress}%</p>
              </div>
            )}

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
                  className="inline-flex items-center gap-1 px-3.5 py-2 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Putuskan Tautan Google (Khusus super_admin) */}
      {unlinkModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Putuskan Tautan Google Super Admin?</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Anda akan memutuskan tautan akun Google (<strong className="font-mono">{linkedGoogleEmail}</strong>) dari kontrol Admin Panel. Jika Anda hanya masuk menggunakan Google OAuth, sesi Google akan keluar dan Anda dapat masuk kembali menggunakan kredensial Admin atau menautkan ulang Google kapan saja.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={unlinkingGoogle}
                onClick={() => setUnlinkModalOpen(false)}
                className="px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={unlinkingGoogle}
                onClick={handleConfirmUnlinkGoogle}
                className="px-4 py-2 bg-red-700 hover:bg-red-800 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {unlinkingGoogle ? 'Memutuskan...' : 'Ya, Putuskan Tautan Google'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
