import React, { useState } from 'react';
import { ArrowLeft, Award, BadgeCheck, Star, Shield, Trash2, CheckCircle2 } from 'lucide-react';
import { UserProfile } from '../../types';
import { VerificationBadge } from '../VerificationBadge';

interface AdminUserBadgePageProps {
  user: UserProfile;
  sectionLabel: string;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onBack: () => void;
  onUpdated: (updated: UserProfile) => Promise<void> | void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const BADGE_PRESETS = [
  {
    type: 'verified_publisher',
    label: 'Verified Publisher',
    color: '#2563EB',
    desc: 'Lencana centang biru resmi untuk Publisher terverifikasi.',
    icon: BadgeCheck,
  },
  {
    type: 'trusted_partner',
    label: 'Trusted Partner',
    color: '#059669',
    desc: 'Penghargaan mitra strategis dengan kualitas traffic konsisten.',
    icon: Award,
  },
  {
    type: 'top_publisher',
    label: 'Top Publisher',
    color: '#D97706',
    desc: 'Publisher berkinerja tinggi dengan trafik berkualitas premium.',
    icon: Star,
  },
  {
    type: 'official_admin',
    label: 'Official Admin',
    color: '#4F46E5',
    desc: 'Lencana resmi pengelola atau moderator platform Shortlinku.',
    icon: Shield,
  },
  {
    type: 'custom',
    label: 'Custom Badge',
    color: '#0F172A',
    desc: 'Label dan warna lencana khusus sesuai kebutuhan Admin.',
    icon: BadgeCheck,
  },
] as const;

export const AdminUserBadgePage: React.FC<AdminUserBadgePageProps> = ({
  user,
  sectionLabel,
  getAuthHeaders,
  onBack,
  onUpdated,
  onNotify,
}) => {
  const [badgeType, setBadgeType] = useState<string>(user.badgeType || 'verified_publisher');
  const [badgeLabel, setBadgeLabel] = useState<string>(user.badgeLabel || 'Verified Publisher');
  const [badgeColor, setBadgeColor] = useState<string>(user.badgeColor || '#2563EB');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const selectPreset = (presetType: string) => {
    setBadgeType(presetType);
    const found = BADGE_PRESETS.find((p) => p.type === presetType);
    if (found && presetType !== 'custom') {
      setBadgeLabel(found.label);
      setBadgeColor(found.color);
    }
  };

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!badgeLabel.trim()) {
      onNotify('error', 'Label badge tidak boleh kosong.');
      return;
    }
    setBusy(true);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`/api/admin/users/${encodeURIComponent(user.uid)}/badge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          badgeType,
          badgeLabel: badgeLabel.trim(),
          badgeColor,
          note: note.trim(),
        }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.user) {
        throw new Error(json?.error || 'Gagal memberikan badge ke pengguna.');
      }
      await onUpdated(json.user);
      setNote('');
      onNotify('success', `Badge "${badgeLabel.trim()}" berhasil ditetapkan untuk ${user.fullName}.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memberikan badge ke pengguna.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async () => {
    setBusy(true);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`/api/admin/users/${encodeURIComponent(user.uid)}/badge`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          note: note.trim() || 'Badge dicabut oleh Admin.',
        }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.user) {
        throw new Error(json?.error || 'Gagal mencabut badge pengguna.');
      }
      await onUpdated(json.user);
      onNotify('info', `Badge akun ${user.fullName} telah dicabut.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mencabut badge pengguna.');
    } finally {
      setBusy(false);
    }
  };

  const history = Array.isArray(user.badgeHistory) ? user.badgeHistory : [];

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
            <span className="font-semibold text-slate-900 dark:text-white">Beri Badge</span>
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Manajemen Badge Akun — {user.fullName}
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

      {/* Live Preview & Active Badge */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-full bg-[#2563EB] text-white text-base font-bold flex items-center justify-center shrink-0">
            {(user.fullName || user.username || 'U').charAt(0).toUpperCase()}
          </div>
          <div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-base font-bold text-slate-900 dark:text-white">{user.fullName}</span>
              <VerificationBadge
                user={{
                  ...user,
                  badgeType,
                  badgeLabel,
                  badgeColor,
                }}
                alwaysShow
              />
              <span
                className="px-2 py-0.5 rounded text-[11px] font-bold text-white"
                style={{ backgroundColor: badgeColor }}
              >
                Preview: {badgeLabel || 'Badge'}
              </span>
            </div>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
              @{user.username} · Badge Saat Ini:{' '}
              {user.badgeLabel || (user.identityVerified ? 'Verified Publisher (KYC)' : 'Belum Ada Badge')}
            </p>
          </div>
        </div>
        {(user.badgeType || user.identityVerified) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRevoke()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold rounded-lg cursor-pointer shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Cabut Badge Aktif</span>
          </button>
        )}
      </div>

      {/* Preset Selection + Custom Editor */}
      <form
        onSubmit={handleAssign}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <div className="space-y-3">
          <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wide">
            Pilih Jenis Badge
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {BADGE_PRESETS.map((p) => {
              const IconComp = p.icon;
              const selected = badgeType === p.type;
              return (
                <button
                  key={p.type}
                  type="button"
                  onClick={() => selectPreset(p.type)}
                  className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer space-y-1 ${
                    selected
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                      <IconComp className="w-4 h-4 shrink-0" style={{ color: p.color }} />
                      <span>{p.label}</span>
                    </span>
                    {selected && <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">{p.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Label Badge *
            </label>
            <input
              type="text"
              required
              maxLength={80}
              value={badgeLabel}
              onChange={(e) => setBadgeLabel(e.target.value)}
              className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Warna Badge
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={badgeColor}
                onChange={(e) => setBadgeColor(e.target.value)}
                className="w-10 h-9 rounded border border-slate-300 dark:border-slate-700 bg-transparent cursor-pointer"
              />
              <input
                type="text"
                value={badgeColor}
                onChange={(e) => setBadgeColor(e.target.value)}
                className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs font-mono"
              />
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Catatan Pemberian / Pencabutan Badge (Opsional)
          </label>
          <input
            type="text"
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Contoh: Kualitas traffic valid di atas 95% selama 3 bulan berturut-turut."
            className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
          />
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
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Award className="w-3.5 h-3.5" />
            <span>{busy ? 'Memproses...' : user.badgeType ? 'Perbarui Badge Akun' : 'Tetapkan Badge'}</span>
          </button>
        </div>
      </form>

      {/* Badge History */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-bold text-sm text-slate-900 dark:text-white">
          Riwayat Badge Akun ({history.length})
        </div>
        {history.length === 0 ? (
          <p className="p-5 text-xs text-slate-500">Belum ada riwayat pemberian atau pencabutan badge.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="py-2.5 px-4">Waktu</th>
                  <th className="py-2.5 px-4">Aksi</th>
                  <th className="py-2.5 px-4">Badge</th>
                  <th className="py-2.5 px-4">Catatan</th>
                  <th className="py-2.5 px-4">Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                      {new Date(h.createdAt).toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-bold uppercase">{h.action}</td>
                    <td className="py-2.5 px-4 font-semibold">{h.badgeLabel}</td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{h.note || '-'}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-500">{h.actorId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
