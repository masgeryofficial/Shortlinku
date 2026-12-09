import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  CalendarDays,
  CheckCircle2,
  Edit3,
  Eye,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  createAdminNotification,
  deleteAdminNotification,
  fetchAdminEvents,
  fetchAdminNotifications,
  updateAdminNotification,
} from '../../lib/eventsService';
import type {
  NotificationItem,
  NotificationTargetGroup,
  PublisherEvent,
  UserProfile,
} from '../../types';

interface AdminNotificationsTabProps {
  adminToken?: string;
  users: UserProfile[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

function getNotifTargetLabel(item: NotificationItem): string {
  const tg = item.targetGroup || (item.userId === 'all' ? 'all' : 'specific_uids');
  if (tg === 'kyc_verified') return 'Terverifikasi KYC';
  if (tg === 'premium') return 'Publisher Premium';
  if (tg === 'specific_uids') {
    const cnt = Array.isArray(item.targetUids) && item.targetUids.length > 0 ? item.targetUids.length : 1;
    return `UID Spesifik (${cnt})`;
  }
  return 'Semua Publisher';
}

function getNotifTypeLabel(type: NotificationItem['type']): string {
  const map: Record<string, string> = {
    announcement: 'Pengumuman',
    maintenance: 'Maintenance',
    payment: 'Pembayaran',
    withdrawal: 'Penarikan',
    campaign: 'Kampanye',
    warning: 'Peringatan Akun',
    system: 'Sistem',
  };
  return map[type] || type;
}

export function AdminNotificationsTab({ adminToken, users, onNotify }: AdminNotificationsTabProps) {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [events, setEvents] = useState<PublisherEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Create / Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [targetGroup, setTargetGroup] = useState<NotificationTargetGroup>('all');
  const [targetUidsText, setTargetUidsText] = useState('');
  const [notifType, setNotifType] = useState<NotificationItem['type']>('announcement');
  const [roleContext, setRoleContext] = useState<'publisher' | 'advertiser' | 'both'>('publisher');
  const [linkedEventId, setLinkedEventId] = useState('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<'active' | 'draft'>('active');

  // Filter & Delete state
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<'all' | NotificationItem['type']>('all');
  const [deleteTarget, setDeleteTarget] = useState<NotificationItem | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [notifList, eventList] = await Promise.all([
        fetchAdminNotifications(adminToken),
        fetchAdminEvents(adminToken).catch(() => []),
      ]);
      setNotifications(notifList);
      setEvents(eventList);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memuat daftar notifikasi.');
    } finally {
      setLoading(false);
    }
  }, [adminToken, onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const resetForm = () => {
    setEditingId(null);
    setTargetGroup('all');
    setTargetUidsText('');
    setNotifType('announcement');
    setRoleContext('publisher');
    setLinkedEventId('');
    setTitle('');
    setMessage('');
    setStatus('active');
  };

  const startEdit = (item: NotificationItem) => {
    setEditingId(item.id);
    const tg: NotificationTargetGroup =
      item.targetGroup || (item.userId && item.userId !== 'all' ? 'specific_uids' : 'all');
    setTargetGroup(tg);
    const uids =
      Array.isArray(item.targetUids) && item.targetUids.length > 0
        ? item.targetUids
        : item.userId && item.userId !== 'all'
        ? [item.userId]
        : [];
    setTargetUidsText(uids.join(', '));
    setNotifType(item.type || 'announcement');
    setRoleContext(
      item.roleContext === 'advertiser' || item.roleContext === 'both'
        ? item.roleContext
        : 'publisher'
    );
    setLinkedEventId(String(item.eventId || (item.category === 'event' ? item.relatedId : '') || ''));
    setTitle(item.title || '');
    setMessage(item.message || '');
    setStatus(item.status === 'draft' ? 'draft' : 'active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      onNotify('error', 'Judul dan isi pesan notifikasi wajib diisi.');
      return;
    }
    const parsedUids = Array.from(
      new Set(
        targetUidsText
          .split(/[\s,;]+/)
          .map((x) => x.trim())
          .filter(Boolean)
      )
    );
    if (targetGroup === 'specific_uids' && parsedUids.length === 0) {
      onNotify('error', 'Masukkan minimal satu UID penerima untuk target UID spesifik.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        message: message.trim(),
        type: notifType,
        targetGroup,
        targetUids: targetGroup === 'specific_uids' ? parsedUids : [],
        roleContext,
        eventId: linkedEventId || undefined,
        targetTab: linkedEventId ? 'events' : '',
        status,
      };

      if (editingId) {
        await updateAdminNotification(editingId, payload, adminToken);
        onNotify('success', 'Notifikasi berhasil diperbarui.');
      } else {
        await createAdminNotification(payload, adminToken);
        onNotify('success', 'Notifikasi berhasil dibuat dan dikirim secara real-time.');
      }
      resetForm();
      await loadData();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan notifikasi.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await deleteAdminNotification(deleteTarget.id, adminToken);
      onNotify('info', `Notifikasi "${deleteTarget.title}" berhasil dihapus.`);
      setDeleteTarget(null);
      if (editingId === deleteTarget.id) resetForm();
      await loadData();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus notifikasi.');
    } finally {
      setSaving(false);
    }
  };

  const filtered = notifications.filter((n) => {
    const matchType = filterType === 'all' || n.type === filterType;
    const q = search.trim().toLowerCase();
    const matchQuery =
      !q ||
      (n.title || '').toLowerCase().includes(q) ||
      (n.message || '').toLowerCase().includes(q) ||
      (n.eventTitle || '').toLowerCase().includes(q);
    return matchType && matchQuery;
  });

  const activeUsers = users.filter((u) => u.status === 'active').slice(0, 60);

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Notification Management
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Kelola pengumuman, notifikasi Event, target penerima Publisher, status baca/belum dibaca, dan riwayat pengiriman.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Muat Ulang</span>
        </button>
      </div>

      {/* Create / Edit Notification Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#1967D2] dark:text-blue-400" />
            <span>{editingId ? 'Edit Notifikasi' : 'Buat & Kirim Notifikasi Baru'}</span>
          </h3>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
            >
              Batal Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Target Penerima
            </label>
            <select
              value={targetGroup}
              onChange={(e) => setTargetGroup(e.target.value as NotificationTargetGroup)}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs sm:text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="all">Semua Publisher</option>
              <option value="kyc_verified">Publisher Terverifikasi KYC</option>
              <option value="premium">Publisher Premium</option>
              <option value="specific_uids">UID Spesifik</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Jenis Notifikasi
            </label>
            <select
              value={notifType}
              onChange={(e) => setNotifType(e.target.value as NotificationItem['type'])}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs sm:text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="announcement">Announcement</option>
              <option value="maintenance">Maintenance Notice</option>
              <option value="payment">Payment Notification</option>
              <option value="withdrawal">Withdrawal Notification</option>
              <option value="campaign">Campaign Notification</option>
              <option value="warning">Account Warning</option>
              <option value="system">System Info</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Tautkan ke Event (Opsional)
            </label>
            <select
              value={linkedEventId}
              onChange={(e) => setLinkedEventId(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs sm:text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">Tidak ditautkan ke Event</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Audiens Workspace
            </label>
            <select
              value={roleContext}
              onChange={(e) => setRoleContext(e.target.value as any)}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs sm:text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="publisher">Khusus Publisher</option>
              <option value="both">Publisher &amp; Advertiser</option>
              <option value="advertiser">Khusus Advertiser</option>
            </select>
          </div>
        </div>

        {targetGroup === 'specific_uids' && (
          <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 bg-slate-50/70 dark:bg-slate-800/40">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              UID Penerima Spesifik (pisahkan dengan koma atau spasi)
            </label>
            <input
              type="text"
              value={targetUidsText}
              onChange={(e) => setTargetUidsText(e.target.value)}
              placeholder="uid_1, uid_2, ..."
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs font-mono"
            />
            {activeUsers.length > 0 && (
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {activeUsers.map((u) => {
                  const list = targetUidsText
                    .split(/[\s,;]+/)
                    .map((x) => x.trim())
                    .filter(Boolean);
                  const picked = list.includes(u.uid);
                  return (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() => {
                        setTargetUidsText(
                          picked
                            ? list.filter((x) => x !== u.uid).join(', ')
                            : [...list, u.uid].join(', ')
                        );
                      }}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono border cursor-pointer ${
                        picked
                          ? 'bg-[#1967D2] text-white border-[#1967D2]'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      @{u.username || u.uid.slice(0, 8)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Judul Notifikasi
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Booster CPM +30% Dimulai Hari Ini!"
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Status
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as 'active' | 'draft')}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="active">Aktif (Langsung Terkirim)</option>
              <option value="draft">Draft (Belum Tampil)</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Isi Pesan
          </label>
          <textarea
            rows={3}
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Tulis pengumuman atau informasi penting untuk Publisher..."
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Batal
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#1967D2] hover:bg-[#1557B0] text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
          >
            <Send className="w-3.5 h-3.5" />
            <span>
              {saving
                ? 'Menyimpan...'
                : editingId
                ? 'Simpan Perubahan Notifikasi'
                : status === 'draft'
                ? 'Simpan sebagai Draft'
                : 'Kirim Notifikasi'}
            </span>
          </button>
        </div>
      </form>

      {/* Sent Notifications History */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Riwayat &amp; Status Baca Notifikasi ({filtered.length})
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Menampilkan target penerima, keterkaitan Event, serta metrik pembacaan oleh pengguna.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value as any)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="all">Semua Jenis</option>
              <option value="announcement">Announcement</option>
              <option value="maintenance">Maintenance</option>
              <option value="payment">Payment</option>
              <option value="withdrawal">Withdrawal</option>
              <option value="campaign">Campaign</option>
              <option value="warning">Warning</option>
              <option value="system">System</option>
            </select>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari notifikasi..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        </div>

        {loading && notifications.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">Memuat riwayat notifikasi...</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Belum ada notifikasi yang sesuai filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((n) => (
              <div
                key={n.id}
                className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-semibold text-blue-700 dark:text-blue-400">
                      {getNotifTypeLabel(n.type)}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                      <Users className="w-3 h-3" />
                      <span>{getNotifTargetLabel(n)}</span>
                    </span>
                    {n.status === 'draft' && (
                      <>
                        <span className="text-slate-400">·</span>
                        <span className="font-semibold text-amber-700 dark:text-amber-300">Draft</span>
                      </>
                    )}
                    {n.eventTitle && (
                      <>
                        <span className="text-slate-400">·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                          <CalendarDays className="w-3 h-3" />
                          <span>Event: {n.eventTitle}</span>
                        </span>
                      </>
                    )}
                  </div>

                  <p className="text-sm font-bold text-slate-900 dark:text-white">{n.title}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{n.message}</p>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums pt-0.5">
                    <span>
                      {new Date(n.createdAt).toLocaleString('id-ID', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>{n.readCount ?? 0} dibaca</span>
                    </span>
                    {typeof n.unreadCount === 'number' && (
                      <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                        <Eye className="w-3 h-3" />
                        <span>{n.unreadCount} belum dibaca</span>
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEdit(n)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(n)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/70 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          onClick={() => !saving && setDeleteTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Konfirmasi Hapus Notifikasi
              </h3>
              <button
                type="button"
                onClick={() => !saving && setDeleteTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Apakah Anda yakin ingin menghapus notifikasi <strong>{deleteTarget.title}</strong> secara permanen?
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleDelete()}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Menghapus...' : 'Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
