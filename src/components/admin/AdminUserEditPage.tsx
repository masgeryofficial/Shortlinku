import React, { useState } from 'react';
import { ArrowLeft, Save } from 'lucide-react';
import { UserProfile } from '../../types';

interface AdminUserEditPageProps {
  user: UserProfile;
  sectionLabel: string;
  isSuperAdminActor: boolean;
  actorUid: string;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onBack: () => void;
  onSaved: (updated: UserProfile) => Promise<void> | void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const AdminUserEditPage: React.FC<AdminUserEditPageProps> = ({
  user,
  sectionLabel,
  isSuperAdminActor,
  actorUid,
  getAuthHeaders,
  onBack,
  onSaved,
  onNotify,
}) => {
  const [fullName, setFullName] = useState(user.fullName || '');
  const [username, setUsername] = useState(user.username || '');
  const [email, setEmail] = useState(user.email || '');
  const [phone, setPhone] = useState(user.phone || '');
  const [country, setCountry] = useState(user.country || 'Indonesia');
  const [language, setLanguage] = useState(user.language || 'id');
  const [timezone, setTimezone] = useState(user.timezone || 'Asia/Jakarta');
  const [role, setRole] = useState<UserProfile['role']>(user.role || 'publisher');
  const [status, setStatus] = useState<UserProfile['status']>(user.status || 'active');
  const [availableBalance, setAvailableBalance] = useState(String(user.availableBalance ?? 0));
  const [advertiserBalance, setAdvertiserBalance] = useState(String(user.advertiserBalance ?? 0));
  const [customCpmOverride, setCustomCpmOverride] = useState(String(user.customCpmOverride ?? 0));
  const [saving, setSaving] = useState(false);

  const targetIsSuperAdmin = user.role === 'super_admin' || user.email === 'nadiafebriana310@gmail.com';
  const isOwner = Boolean(isSuperAdminActor && actorUid === user.uid);
  const roleLocked = targetIsSuperAdmin && !isOwner;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !username.trim()) {
      onNotify('error', 'Nama lengkap dan username wajib diisi.');
      return;
    }
    setSaving(true);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`/api/admin/users/${encodeURIComponent(user.uid)}/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          fullName: fullName.trim(),
          username: username.trim(),
          email: email.trim(),
          phone: phone.trim(),
          country: country.trim(),
          language,
          timezone,
          role: roleLocked ? user.role : role,
          status: roleLocked ? user.status : status,
          availableBalance: Number(availableBalance) || 0,
          advertiserBalance: Number(advertiserBalance) || 0,
          customCpmOverride: Number(customCpmOverride) || 0,
        }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.user) {
        throw new Error(json?.error || 'Gagal menyimpan perubahan akun.');
      }
      await onSaved(json.user);
      onNotify('success', `Perubahan akun ${json.user.fullName} berhasil disimpan.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan perubahan akun.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <button type="button" onClick={onBack} className="hover:underline cursor-pointer">
              Admin Panel
            </button>
            <span>/</span>
            <button type="button" onClick={onBack} className="hover:underline cursor-pointer">
              {sectionLabel}
            </button>
            <span>/</span>
            <span className="font-semibold text-slate-900 dark:text-white">Edit Akun</span>
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Edit Data Pengguna — @{user.username}
          </h1>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer self-start sm:self-auto"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali</span>
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6"
      >
        <div className="space-y-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2">
            Identitas &amp; Kontak
          </h2>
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
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Username *
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nomor Telepon / WhatsApp
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+62..."
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2">
            Wilayah, Peran &amp; Status Akun
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Negara</label>
              <input
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Bahasa</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm bg-white"
              >
                <option value="id">Bahasa Indonesia</option>
                <option value="en">English</option>
                <option value="ms">Bahasa Melayu</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Zona Waktu</label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm bg-white"
              >
                <option value="Asia/Jakarta">Asia/Jakarta (WIB)</option>
                <option value="Asia/Makassar">Asia/Makassar (WITA)</option>
                <option value="Asia/Jayapura">Asia/Jayapura (WIT)</option>
                <option value="Asia/Singapore">Asia/Singapore</option>
                <option value="UTC">UTC</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Role Akun</label>
              <select
                value={role}
                disabled={roleLocked}
                onChange={(e) => setRole(e.target.value as UserProfile['role'])}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm bg-white disabled:opacity-60"
              >
                <option value="publisher">Publisher</option>
                <option value="advertiser">Advertiser</option>
                <option value="both">Publisher &amp; Advertiser (Both)</option>
                <option value="admin">Admin</option>
                {isSuperAdminActor && <option value="super_admin">Super Admin</option>}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Status Akun</label>
              <select
                value={status}
                disabled={roleLocked}
                onChange={(e) => setStatus(e.target.value as UserProfile['status'])}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm bg-white disabled:opacity-60"
              >
                <option value="active">Active</option>
                <option value="pending">Pending Approval</option>
                <option value="suspended">Suspended</option>
                <option value="banned">Banned</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Status Lifecycle Akun
              </label>
              <div className="px-3.5 py-2 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 rounded-lg text-xs text-slate-700 dark:text-slate-200 space-y-0.5">
                <p className="font-semibold">
                  {user.accountStatus === 'deleted' || user.deletionStatus === 'deleted'
                    ? 'Dihapus Permanen'
                    : user.accountStatus === 'deletion_pending' || user.deletionStatus === 'pending_deletion'
                    ? 'Menunggu Hapus Permanen (30 Hari)'
                    : user.accountStatus === 'deactivated'
                    ? 'Nonaktif Sementara'
                    : 'Aktif'}
                </p>
                {user.deactivatedAt && user.accountStatus === 'deactivated' && (
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Nonaktif sejak: {new Date(user.deactivatedAt).toLocaleString('id-ID')}
                  </p>
                )}
                {user.deletionRequestedAt &&
                  (user.accountStatus === 'deletion_pending' || user.deletionStatus === 'pending_deletion') && (
                    <p className="text-[11px] font-mono tabular-nums text-amber-700 dark:text-amber-300">
                      Diajukan: {new Date(user.deletionRequestedAt).toLocaleDateString('id-ID')}
                      {user.deletionScheduledAt || user.scheduledDeletionAt
                        ? ` · Jadwal: ${new Date(
                            user.deletionScheduledAt || user.scheduledDeletionAt || ''
                          ).toLocaleDateString('id-ID')}`
                        : ''}
                    </p>
                  )}
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2">
            Keuangan &amp; CPM Override (USD)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Saldo Publisher ($)
              </label>
              <input
                type="number"
                step="0.0001"
                min="0"
                value={availableBalance}
                onChange={(e) => setAvailableBalance(e.target.value)}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Saldo Advertiser ($)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={advertiserBalance}
                onChange={(e) => setAdvertiserBalance(e.target.value)}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Custom CPM Override ($)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={customCpmOverride}
                onChange={(e) => setCustomCpmOverride(e.target.value)}
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm font-mono tabular-nums"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#2563EB] hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
