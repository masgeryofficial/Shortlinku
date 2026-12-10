import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  CalendarDays,
  CheckCircle2,
  Edit3,
  Eye,
  Plus,
  Power,
  RefreshCw,
  Search,
  Sparkles,
  StopCircle,
  Trash2,
  Trophy,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  createAdminEvent,
  deleteAdminEvent,
  fetchAdminEvents,
  updateAdminEvent,
  type SaveAdminEventPayload,
} from '../../lib/eventsService';
import type {
  EventAdminStatus,
  EventEffectiveStatus,
  EventRankPrize,
  EventTargetType,
  EventType,
  PublisherEvent,
  UserProfile,
} from '../../types';
import {
  formatEventPeriod,
  getEventStatusLabel,
  getEventStatusTone,
  getEventTypeLabel,
  PublisherEventDetailModal,
} from '../publisher/PublisherEventsTab';

interface AdminEventsTabProps {
  adminToken?: string;
  users: UserProfile[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

function toDatetimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

function defaultStartDatetimeLocal(): string {
  const now = new Date();
  return toDatetimeLocalValue(now.toISOString());
}

function defaultEndDatetimeLocal(): string {
  const end = new Date(Date.now() + 7 * 86400000);
  return toDatetimeLocalValue(end.toISOString());
}

function getTargetLabel(targetType: EventTargetType, targetUids?: string[]): string {
  if (targetType === 'kyc_verified') return 'Publisher Terverifikasi KYC';
  if (targetType === 'premium') return 'Publisher Premium';
  if (targetType === 'specific_uids') {
    const cnt = Array.isArray(targetUids) ? targetUids.length : 0;
    return `UID Spesifik (${cnt})`;
  }
  return 'Semua Publisher';
}

function getAdminStatusBadge(status: EventAdminStatus): { label: string; cls: string } {
  if (status === 'published' || status === 'active') {
    return {
      label: status === 'active' ? 'Aktif' : 'Dipublikasikan',
      cls: 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800',
    };
  }
  if (status === 'inactive') {
    return {
      label: 'Nonaktif',
      cls: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800',
    };
  }
  if (status === 'ended') {
    return {
      label: 'Diakhiri',
      cls: 'text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
    };
  }
  return {
    label: 'Draft',
    cls: 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700',
  };
}

export function AdminEventsTab({ adminToken, users, onNotify }: AdminEventsTabProps) {
  const [events, setEvents] = useState<PublisherEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [filterTab, setFilterTab] = useState<
    'all' | EventEffectiveStatus | 'draft_inactive'
  >('all');
  const [search, setSearch] = useState('');

  // Form Modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<PublisherEvent | null>(null);
  const [detailEvent, setDetailEvent] = useState<PublisherEvent | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PublisherEvent | null>(null);

  // Form fields (13 fields + publish notification option)
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [bannerPreviewBroken, setBannerPreviewBroken] = useState(false);
  const [eventType, setEventType] = useState<EventType>('general');
  const [rewardSummary, setRewardSummary] = useState('');
  const [cpmBoosterValue, setCpmBoosterValue] = useState('');
  const [cpmBoosterRules, setCpmBoosterRules] = useState('');
  const [rankPrizes, setRankPrizes] = useState<EventRankPrize[]>([
    { rank: 'Juara 1', prize: '', minRequirement: '' },
  ]);
  const [startAtLocal, setStartAtLocal] = useState(defaultStartDatetimeLocal);
  const [endAtLocal, setEndAtLocal] = useState(defaultEndDatetimeLocal);
  const [status, setStatus] = useState<EventAdminStatus>('published');
  const [targetType, setTargetType] = useState<EventTargetType>('all');
  const [targetUidsText, setTargetUidsText] = useState('');
  const [terms, setTerms] = useState('');
  const [additionalInfo, setAdditionalInfo] = useState('');
  const [sendNotification, setSendNotification] = useState(true);
  const [notificationTitle, setNotificationTitle] = useState('');
  const [notificationMessage, setNotificationMessage] = useState('');

  const loadEvents = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchAdminEvents(adminToken);
      setEvents(list);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memuat daftar event.');
    } finally {
      setLoading(false);
    }
  }, [adminToken, onNotify]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const openCreateForm = () => {
    setEditingEvent(null);
    setTitle('');
    setDescription('');
    setBannerUrl('');
    setBannerPreviewBroken(false);
    setEventType('general');
    setRewardSummary('');
    setCpmBoosterValue('');
    setCpmBoosterRules('');
    setRankPrizes([{ rank: 'Juara 1', prize: '', minRequirement: '' }]);
    setStartAtLocal(defaultStartDatetimeLocal());
    setEndAtLocal(defaultEndDatetimeLocal());
    setStatus('published');
    setTargetType('all');
    setTargetUidsText('');
    setTerms('');
    setAdditionalInfo('');
    setSendNotification(true);
    setNotificationTitle('');
    setNotificationMessage('');
    setEditorOpen(true);
  };

  const openEditForm = (ev: PublisherEvent) => {
    setEditingEvent(ev);
    setTitle(ev.title);
    setDescription(ev.description || '');
    setBannerUrl(ev.bannerUrl || '');
    setBannerPreviewBroken(false);
    setEventType(ev.eventType);
    setRewardSummary(ev.rewardSummary || '');
    setCpmBoosterValue(ev.cpmBoosterValue || '');
    setCpmBoosterRules(ev.cpmBoosterRules || '');
    setRankPrizes(
      Array.isArray(ev.rankPrizes) && ev.rankPrizes.length > 0
        ? ev.rankPrizes
        : [{ rank: 'Juara 1', prize: '', minRequirement: '' }]
    );
    setStartAtLocal(toDatetimeLocalValue(ev.startAt) || defaultStartDatetimeLocal());
    setEndAtLocal(toDatetimeLocalValue(ev.endAt) || defaultEndDatetimeLocal());
    setStatus(ev.status);
    setTargetType(ev.targetType);
    setTargetUidsText((ev.targetUids || []).join(', '));
    setTerms(ev.terms || '');
    setAdditionalInfo(ev.additionalInfo || '');
    setSendNotification(false);
    setNotificationTitle('');
    setNotificationMessage('');
    setEditorOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      onNotify('error', 'Nama event wajib diisi.');
      return;
    }
    const startIso = new Date(startAtLocal).toISOString();
    const endIso = new Date(endAtLocal).toISOString();
    if (new Date(endIso).getTime() <= new Date(startIso).getTime()) {
      onNotify('error', 'Tanggal berakhir harus lebih besar dari tanggal mulai.');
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
    if (targetType === 'specific_uids' && parsedUids.length === 0) {
      onNotify('error', 'Masukkan minimal satu UID Publisher untuk target UID spesifik.');
      return;
    }

    const cleanedRanks = rankPrizes
      .map((r) => ({
        rank: r.rank.trim(),
        prize: r.prize.trim(),
        ...(r.minRequirement?.trim() ? { minRequirement: r.minRequirement.trim() } : {}),
      }))
      .filter((r) => r.rank || r.prize);

    const payload: SaveAdminEventPayload = {
      title: title.trim(),
      description: description.trim(),
      bannerUrl: bannerUrl.trim(),
      eventType,
      rewardSummary: rewardSummary.trim(),
      cpmBoosterValue: cpmBoosterValue.trim(),
      cpmBoosterRules: cpmBoosterRules.trim(),
      rankPrizes: cleanedRanks,
      startAt: startIso,
      endAt: endIso,
      status,
      targetType,
      targetUids: targetType === 'specific_uids' ? parsedUids : [],
      terms: terms.trim(),
      additionalInfo: additionalInfo.trim(),
      sendNotification:
        (status === 'published' || status === 'active') &&
        Boolean(sendNotification) &&
        !editingEvent?.notificationSent,
      ...(notificationTitle.trim() ? { notificationTitle: notificationTitle.trim() } : {}),
      ...(notificationMessage.trim() ? { notificationMessage: notificationMessage.trim() } : {}),
    };

    setSaving(true);
    try {
      if (editingEvent) {
        await updateAdminEvent(editingEvent.id, payload, adminToken);
        onNotify('success', `Event "${payload.title}" berhasil diperbarui.`);
      } else {
        await createAdminEvent(payload, adminToken);
        onNotify(
          'success',
          payload.sendNotification
            ? `Event "${payload.title}" dibuat & notifikasi Publisher dikirim.`
            : `Event "${payload.title}" berhasil dibuat.`
        );
      }
      setEditorOpen(false);
      await loadEvents();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan event.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatus = async (ev: PublisherEvent, nextStatus: EventAdminStatus) => {
    try {
      await updateAdminEvent(ev.id, { status: nextStatus }, adminToken);
      onNotify('success', `Status event "${ev.title}" diubah menjadi ${getAdminStatusBadge(nextStatus).label}.`);
      await loadEvents();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengubah status event.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await deleteAdminEvent(deleteTarget.id, adminToken);
      onNotify('info', `Event "${deleteTarget.title}" berhasil dihapus.`);
      setDeleteTarget(null);
      await loadEvents();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus event.');
    } finally {
      setSaving(false);
    }
  };

  const ongoingCount = events.filter(
    (e) => (e.status === 'published' || e.status === 'active') && e.effectiveStatus === 'ongoing'
  ).length;
  const upcomingCount = events.filter(
    (e) => (e.status === 'published' || e.status === 'active') && e.effectiveStatus === 'upcoming'
  ).length;
  const endedCount = events.filter(
    (e) => e.status === 'ended' || e.effectiveStatus === 'ended'
  ).length;
  const draftInactiveCount = events.filter(
    (e) => e.status === 'draft' || e.status === 'inactive'
  ).length;

  const filtered = events.filter((ev) => {
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      ev.title.toLowerCase().includes(q) ||
      (ev.description || '').toLowerCase().includes(q) ||
      (ev.rewardSummary || '').toLowerCase().includes(q);
    if (!matchSearch) return false;
    if (filterTab === 'all') return true;
    if (filterTab === 'draft_inactive') {
      return ev.status === 'draft' || ev.status === 'inactive';
    }
    if (filterTab === 'ended') {
      return ev.status === 'ended' || ev.effectiveStatus === 'ended';
    }
    return (ev.status === 'published' || ev.status === 'active') && ev.effectiveStatus === filterTab;
  });

  const publisherCandidates = users
    .filter((u) => u.status === 'active')
    .slice(0, 60);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Manajemen Event Publisher
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Buat, jadwalkan, targetkan, dan publikasikan Event Shortlinku (Booster CPM, Hadiah Peringkat, &amp; Event Umum) ke Dashboard Publisher.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadEvents()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Sinkronkan</span>
          </button>
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1967D2] hover:bg-[#1557B0] text-white text-xs font-semibold cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Event</span>
          </button>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Total Event', val: events.length, icon: Sparkles, cls: 'text-blue-600 dark:text-blue-400' },
          { label: 'Sedang Berlangsung', val: ongoingCount, icon: CheckCircle2, cls: 'text-emerald-600 dark:text-emerald-400' },
          { label: 'Akan Datang', val: upcomingCount, icon: CalendarDays, cls: 'text-indigo-600 dark:text-indigo-400' },
          { label: 'Draft / Nonaktif', val: draftInactiveCount, icon: Power, cls: 'text-amber-600 dark:text-amber-400' },
        ].map((k) => {
          const Icon = k.icon;
          return (
            <div
              key={k.label}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3"
            >
              <div>
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{k.label}</p>
                <p className="text-xl font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">{k.val}</p>
              </div>
              <Icon className={`w-5 h-5 shrink-0 ${k.cls}`} />
            </div>
          );
        })}
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: 'all' as const, label: `Semua (${events.length})` },
            { key: 'ongoing' as const, label: `Berlangsung (${ongoingCount})` },
            { key: 'upcoming' as const, label: `Akan Datang (${upcomingCount})` },
            { key: 'ended' as const, label: `Selesai (${endedCount})` },
            { key: 'draft_inactive' as const, label: `Draft & Nonaktif (${draftInactiveCount})` },
          ].map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilterTab(f.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer tabular-nums ${
                filterTab === f.key
                  ? 'bg-[#1967D2] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari judul atau reward event..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1967D2]"
          />
        </div>
      </div>

      {/* Events List */}
      {loading && events.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500">
          Memuat daftar event...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
          <CalendarDays className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-slate-900 dark:text-white">Belum ada event pada filter ini</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Klik tombol &ldquo;Buat Event&rdquo; untuk membuat event baru bagi Publisher Shortlinku.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((ev) => {
            const adminBadge = getAdminStatusBadge(ev.status);
            const isPublished = ev.status === 'published' || ev.status === 'active';
            return (
              <div
                key={ev.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${adminBadge.cls}`}>
                      {adminBadge.label}
                    </span>
                    {isPublished && (
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold ${getEventStatusTone(
                          ev.effectiveStatus
                        )}`}
                      >
                        {getEventStatusLabel(ev.effectiveStatus)}
                      </span>
                    )}
                    <span className="font-semibold text-blue-700 dark:text-blue-400">
                      {getEventTypeLabel(ev.eventType)}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                      <Users className="w-3.5 h-3.5" />
                      <span>{getTargetLabel(ev.targetType, ev.targetUids)}</span>
                    </span>
                    {ev.notificationSent && (
                      <>
                        <span className="text-slate-400">·</span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                          <Bell className="w-3 h-3" />
                          <span>Notifikasi terkirim</span>
                        </span>
                      </>
                    )}
                  </div>

                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{ev.title}</h3>
                  {ev.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{ev.description}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums pt-0.5">
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays className="w-3.5 h-3.5" />
                      <span>{formatEventPeriod(ev.startAt, ev.endAt)}</span>
                    </span>
                    {ev.cpmBoosterValue && (
                      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-semibold">
                        <Zap className="w-3.5 h-3.5" />
                        <span>{ev.cpmBoosterValue}</span>
                      </span>
                    )}
                    {ev.rewardSummary && (
                      <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200 font-medium">
                        <Trophy className="w-3.5 h-3.5 text-amber-500" />
                        <span>{ev.rewardSummary}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setDetailEvent(ev)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Detail</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditForm(ev)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>

                  {!isPublished && ev.status !== 'ended' && (
                    <button
                      type="button"
                      onClick={() => void handleQuickStatus(ev, 'published')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Publikasikan</span>
                    </button>
                  )}

                  {isPublished && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleQuickStatus(ev, 'inactive')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-xs font-semibold cursor-pointer"
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>Nonaktifkan</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleQuickStatus(ev, 'ended')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
                      >
                        <StopCircle className="w-3.5 h-3.5" />
                        <span>Akhiri</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => setDeleteTarget(ev)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/70 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Event Modal */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !saving && setEditorOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl"
          >
            <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-5 sm:px-6 py-4 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                  {editingEvent ? 'Edit Event Publisher' : 'Buat Event Publisher Baru'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Lengkapi detail event, periode, target Publisher, dan pengaturan reward resmi.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !saving && setEditorOpen(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 sm:p-6 space-y-5">
              {/* 1 & 2: Name & Description */}
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    1. Nama Event <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Contoh: Booster CPM Spesial Akhir Tahun +50%"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    2. Deskripsi Event
                  </label>
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Jelaskan mekanisme, tujuan, dan manfaat utama event untuk Publisher..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {/* 3: Banner Image URL */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  3. Banner Image URL (Opsional)
                </label>
                <input
                  type="url"
                  value={bannerUrl}
                  onChange={(e) => {
                    setBannerUrl(e.target.value);
                    setBannerPreviewBroken(false);
                  }}
                  placeholder="https://example.com/banner-event.jpg"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                />
                {bannerUrl.trim() && !bannerPreviewBroken && (
                  <div className="h-32 w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                    <img
                      src={bannerUrl.trim()}
                      alt="Preview banner event"
                      onError={() => setBannerPreviewBroken(true)}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
              </div>

              {/* 4, 8, 9, 10: Type, Dates, Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    4. Jenis Event
                  </label>
                  <select
                    value={eventType}
                    onChange={(e) => setEventType(e.target.value as EventType)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="general">Event Umum</option>
                    <option value="cpm_booster">Booster CPM</option>
                    <option value="rank_prize">Hadiah Peringkat</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    10. Status Event
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as EventAdminStatus)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="draft">Draft (Belum tampil di Publisher)</option>
                    <option value="published">Dipublikasikan (Tampil ke Publisher)</option>
                    <option value="active">Aktif</option>
                    <option value="inactive">Nonaktif (Disembunyikan sementara)</option>
                    <option value="ended">Selesai / Diakhiri</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    8. Tanggal Mulai
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={startAtLocal}
                    onChange={(e) => setStartAtLocal(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    9. Tanggal Berakhir
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={endAtLocal}
                    onChange={(e) => setEndAtLocal(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 tabular-nums"
                  />
                </div>
              </div>

              {/* 5: Reward Summary */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  5. Nilai Hadiah atau Ringkasan Keuntungan
                </label>
                <input
                  type="text"
                  value={rewardSummary}
                  onChange={(e) => setRewardSummary(e.target.value)}
                  placeholder="Contoh: Total Pool Hadiah $500 USD untuk 10 Publisher Terbaik"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              {/* 6: Booster CPM Details */}
              <div className="rounded-xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/20 p-4 space-y-3">
                <p className="text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5" />
                  <span>6. Konfigurasi Booster CPM (Opsional / Wajib untuk tipe Booster CPM)</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Nilai Booster CPM
                    </label>
                    <input
                      type="text"
                      value={cpmBoosterValue}
                      onChange={(e) => setCpmBoosterValue(e.target.value)}
                      placeholder="Contoh: +25% CPM / Minimum $4.50 CPM"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Ketentuan Booster
                    </label>
                    <input
                      type="text"
                      value={cpmBoosterRules}
                      onChange={(e) => setCpmBoosterRules(e.target.value)}
                      placeholder="Contoh: Berlaku untuk traffic valid Indonesia & Global"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              </div>

              {/* 7: Rank Prizes Builder */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Trophy className="w-3.5 h-3.5 text-amber-500" />
                    <span>7. Rincian Hadiah Peringkat Resmi (Opsional)</span>
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setRankPrizes((prev) => [
                        ...prev,
                        { rank: `Juara ${prev.length + 1}`, prize: '', minRequirement: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Tambah Baris</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {rankPrizes.map((rp, idx) => (
                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={rp.rank}
                        onChange={(e) =>
                          setRankPrizes((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, rank: e.target.value } : item))
                          )
                        }
                        placeholder="Peringkat (mis. Juara 1)"
                        className="sm:col-span-3 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="text"
                        value={rp.prize}
                        onChange={(e) =>
                          setRankPrizes((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, prize: e.target.value } : item))
                          )
                        }
                        placeholder="Hadiah (mis. $200 USD)"
                        className="sm:col-span-4 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="text"
                        value={rp.minRequirement || ''}
                        onChange={(e) =>
                          setRankPrizes((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, minRequirement: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Syarat minimum (opsional)"
                        className="sm:col-span-4 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setRankPrizes((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="Hapus baris peringkat"
                        className="sm:col-span-1 p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg cursor-pointer justify-self-end"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* 11: Target Participants */}
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    11. Target Peserta / Kelompok Publisher
                  </label>
                  <select
                    value={targetType}
                    onChange={(e) => setTargetType(e.target.value as EventTargetType)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="all">Semua Publisher</option>
                    <option value="kyc_verified">Publisher Terverifikasi KYC</option>
                    <option value="premium">Publisher Premium</option>
                    <option value="specific_uids">UID Publisher Spesifik</option>
                  </select>
                </div>

                {targetType === 'specific_uids' && (
                  <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 bg-slate-50/70 dark:bg-slate-800/40">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Daftar UID Publisher (pisahkan dengan koma atau spasi)
                    </label>
                    <textarea
                      rows={2}
                      value={targetUidsText}
                      onChange={(e) => setTargetUidsText(e.target.value)}
                      placeholder="uid_1, uid_2, ..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                    />
                    {publisherCandidates.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pt-1">
                        {publisherCandidates.map((u) => {
                          const currentUids = targetUidsText
                            .split(/[\s,;]+/)
                            .map((x) => x.trim())
                            .filter(Boolean);
                          const selected = currentUids.includes(u.uid);
                          return (
                            <button
                              key={u.uid}
                              type="button"
                              onClick={() => {
                                if (selected) {
                                  setTargetUidsText(
                                    currentUids.filter((x) => x !== u.uid).join(', ')
                                  );
                                } else {
                                  setTargetUidsText([...currentUids, u.uid].join(', '));
                                }
                              }}
                              className={`px-2 py-0.5 rounded text-[11px] font-mono border cursor-pointer ${
                                selected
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
              </div>

              {/* 12 & 13: Terms & Additional Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    12. Syarat &amp; Ketentuan
                  </label>
                  <textarea
                    rows={3}
                    value={terms}
                    onChange={(e) => setTerms(e.target.value)}
                    placeholder="Contoh: Traffic wajib natural, dilarang bot/VPN/self-click..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    13. Informasi Tambahan
                  </label>
                  <textarea
                    rows={3}
                    value={additionalInfo}
                    onChange={(e) => setAdditionalInfo(e.target.value)}
                    placeholder="Contoh: Pemenang diumumkan maksimal H+3 setelah periode berakhir..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {/* Optional Publish Notification Toggle */}
              {(status === 'published' || status === 'active') && !editingEvent?.notificationSent && (
                <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 p-4 space-y-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sendNotification}
                      onChange={(e) => setSendNotification(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-[#1967D2]"
                    />
                    <span className="text-xs text-slate-800 dark:text-slate-200">
                      <strong className="block">Kirim notifikasi langsung ke Publisher saat Event dipublikasikan</strong>
                      <span className="text-[11px] text-slate-600 dark:text-slate-400">
                        Hanya dikirim satu kali saat publikasi agar tidak terjadi duplikasi notifikasi saat detail event diperbarui nanti.
                      </span>
                    </span>
                  </label>

                  {sendNotification && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <input
                        type="text"
                        value={notificationTitle}
                        onChange={(e) => setNotificationTitle(e.target.value)}
                        placeholder={`Judul notifikasi (default: Event Baru: ${title || '...'})`}
                        className="px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="text"
                        value={notificationMessage}
                        onChange={(e) => setNotificationMessage(e.target.value)}
                        placeholder="Pesan notifikasi singkat (opsional)"
                        className="px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setEditorOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-[#1967D2] hover:bg-[#1557B0] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : editingEvent ? 'Simpan Perubahan' : 'Simpan Event'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      <PublisherEventDetailModal event={detailEvent} onClose={() => setDetailEvent(null)} />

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
                Konfirmasi Hapus Event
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
              Apakah Anda yakin ingin menghapus event <strong>{deleteTarget.title}</strong>? Event ini tidak lagi tampil di Dashboard Publisher.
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
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Menghapus...' : 'Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
