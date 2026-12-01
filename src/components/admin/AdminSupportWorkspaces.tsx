import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Circle,
  Eye,
  FileText,
  Headphones,
  LifeBuoy,
  Loader2,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import {
  fetchAdminLiveChatMessages,
  fetchAdminLiveChatSessions,
  markAdminLiveChatRead,
  sendAdminLiveChatMessage,
  updateAdminLiveChatSession,
  updateSupportTicketStatus,
  uploadSupportAttachment,
} from '../../lib/dbService';
import { useRealtimeSocket } from '../../lib/useRealtimeSocket';
import {
  LinkClick,
  LiveChatChatMessage,
  LiveChatSession,
  SupportAttachment,
  SupportTicket,
  SupportTicketStatus,
  UserProfile,
} from '../../types';
import { SupportLiveChatPanel } from '../SupportLiveChatPanel';

interface AdminSupportWorkspacesProps {
  clicks: LinkClick[];
  users: UserProfile[];
  tickets: SupportTicket[];
  isFirebaseAdmin?: boolean;
  adminToken?: string;
  onRefresh: () => Promise<void>;
  onTicketUpdated?: (ticket: SupportTicket) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

function getEffectiveAdminToken(propToken?: string): string {
  if (propToken) return propToken;
  try {
    const raw = sessionStorage.getItem('shortlinku_admin_session');
    return raw ? String(JSON.parse(raw)?.token || '') : '';
  } catch {
    return '';
  }
}

export function AdminSupportWorkspaces({
  clicks,
  users,
  tickets,
  isFirebaseAdmin,
  adminToken,
  onRefresh,
  onTicketUpdated,
  onNotify,
}: AdminSupportWorkspacesProps) {
  const [subTab, setSubTab] = useState<'overview' | 'tickets' | 'live_chat'>('overview');

  // --- SUPPORT TICKETS STATE ---
  const [ticketSearch, setTicketSearch] = useState('');
  const [ticketStatusFilter, setTicketStatusFilter] = useState<string>('all');
  const [ticketPriorityFilter, setTicketPriorityFilter] = useState<string>('all');
  const [ticketRoleFilter, setTicketRoleFilter] = useState<string>('all');
  const [selectedTicketId, setSelectedTicketId] = useState<string>('');
  const [ticketBusyId, setTicketBusyId] = useState<string | null>(null);
  const [ticketActionKind, setTicketActionKind] = useState<SupportTicketStatus | null>(null);
  const [confirmCloseTicket, setConfirmCloseTicket] = useState(false);
  const [ticketModalFeedback, setTicketModalFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [priorityDrafts, setPriorityDrafts] = useState<Record<string, string>>({});
  const [assigneeDrafts, setAssigneeDrafts] = useState<Record<string, string>>({});
  const [internalNotesDrafts, setInternalNotesDrafts] = useState<Record<string, string>>({});
  const ticketActionLockRef = useRef(false);

  // --- INDEPENDENT LIVE CHAT INBOX STATE ---
  const [chatSessions, setChatSessions] = useState<LiveChatSession[]>([]);
  const [chatStatusFilter, setChatStatusFilter] = useState<'all' | 'waiting' | 'active' | 'closed'>('all');
  const [chatSearch, setChatSearch] = useState('');
  const [selectedChatId, setSelectedChatId] = useState<string>('');
  const [chatMessages, setChatMessages] = useState<LiveChatChatMessage[]>([]);
  const [loadingChatSessions, setLoadingChatSessions] = useState(true);
  const [loadingChatMessages, setLoadingChatMessages] = useState(false);
  const [chatReplyText, setChatReplyText] = useState('');
  const [chatAttachments, setChatAttachments] = useState<SupportAttachment[]>([]);
  const [uploadingChatAtt, setUploadingChatAtt] = useState(false);
  const [sendingChatReply, setSendingChatReply] = useState(false);
  const [userTypingMap, setUserTypingMap] = useState<Record<string, boolean>>({});

  const chatFileInputRef = useRef<HTMLInputElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const typingClearTimers = useRef<Record<string, number>>({});
  const adminTypingTimerRef = useRef<number | null>(null);

  const effectiveAdminToken = getEffectiveAdminToken(adminToken);

  useEffect(() => {
    setConfirmCloseTicket(false);
    setTicketModalFeedback(null);
  }, [selectedTicketId]);

  const loadChatSessions = useCallback(async () => {
    try {
      const res = await fetchAdminLiveChatSessions('all', effectiveAdminToken);
      setChatSessions(res.sessions);
      setSelectedChatId((prev) => {
        if (prev && res.sessions.some((s) => s.id === prev)) return prev;
        const waitingOrActive = res.sessions.find((s) => s.status !== 'closed');
        return waitingOrActive?.id || res.sessions[0]?.id || '';
      });
    } catch {
      // ignore transient auth initialization
    } finally {
      setLoadingChatSessions(false);
    }
  }, [effectiveAdminToken]);

  const loadChatMessages = useCallback(
    async (sid: string) => {
      if (!sid) {
        setChatMessages([]);
        return;
      }
      setLoadingChatMessages(true);
      try {
        const res = await fetchAdminLiveChatMessages(sid, effectiveAdminToken);
        setChatMessages(res.messages);
        if (res.session) {
          setChatSessions((prev) =>
            prev.map((s) => (s.id === res.session.id ? { ...s, ...res.session } : s))
          );
          if ((res.session.unreadForAdmin || 0) > 0) {
            await markAdminLiveChatRead(sid, effectiveAdminToken);
            setChatSessions((prev) =>
              prev.map((s) => (s.id === sid ? { ...s, unreadForAdmin: 0 } : s))
            );
          }
        }
      } catch {
        // non-fatal
      } finally {
        setLoadingChatMessages(false);
      }
    },
    [effectiveAdminToken]
  );

  useEffect(() => {
    void loadChatSessions();
  }, [loadChatSessions]);

  useEffect(() => {
    if (selectedChatId) {
      void loadChatMessages(selectedChatId);
    } else {
      setChatMessages([]);
    }
  }, [selectedChatId, loadChatMessages]);

  useEffect(() => {
    if (subTab === 'live_chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages.length, subTab, userTypingMap, selectedChatId]);

  const { connected, sendEvent } = useRealtimeSocket('admin', (evt) => {
    if (evt.type === 'live_chat:presence_global' && evt.data?.role === 'user' && evt.data?.uid) {
      const uid = String(evt.data.uid);
      const isOnline = Boolean(evt.data.online);
      setChatSessions((prev) =>
        prev.map((s) =>
          s.userId === uid ? { ...s, userPresence: isOnline ? 'online' : 'offline' } : s
        )
      );
      return;
    }
    if (evt.type === 'live_chat:session_created' && evt.data?.id) {
      const created = evt.data as LiveChatSession;
      setChatSessions((prev) => {
        if (prev.some((s) => s.id === created.id)) return prev;
        return [created, ...prev];
      });
      return;
    }
    if (evt.type === 'live_chat:session_updated' && evt.data?.id) {
      const updated = evt.data as LiveChatSession;
      setChatSessions((prev) => {
        const exists = prev.some((s) => s.id === updated.id);
        const next = exists
          ? prev.map((s) => (s.id === updated.id ? { ...s, ...updated } : s))
          : [updated, ...prev];
        return next.sort((a, b) =>
          String(b.lastMessageAt || b.updatedAt || '').localeCompare(
            String(a.lastMessageAt || a.updatedAt || '')
          )
        );
      });
      return;
    }
    if (evt.type === 'live_chat:message' && evt.data?.message) {
      const msg = evt.data.message as LiveChatChatMessage;
      const sess = evt.data.session as LiveChatSession | undefined;
      if (sess?.id) {
        setChatSessions((prev) => {
          const exists = prev.some((s) => s.id === sess.id);
          const next = exists
            ? prev.map((s) => (s.id === sess.id ? { ...s, ...sess } : s))
            : [sess, ...prev];
          return next.sort((a, b) =>
            String(b.lastMessageAt || b.updatedAt || '').localeCompare(
              String(a.lastMessageAt || a.updatedAt || '')
            )
          );
        });
      }
      if (msg.sessionId === selectedChatId) {
        setChatMessages((prev) =>
          prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
        );
        if (msg.senderRole === 'user') {
          setUserTypingMap((prev) => ({ ...prev, [msg.sessionId]: false }));
          if (subTab === 'live_chat') {
            void markAdminLiveChatRead(msg.sessionId, effectiveAdminToken);
          }
        }
      }
      return;
    }
    if (evt.type === 'live_chat:typing' && evt.data?.sessionId && evt.data?.senderRole === 'user') {
      const sid = String(evt.data.sessionId);
      const typing = Boolean(evt.data.isTyping);
      setUserTypingMap((prev) => ({ ...prev, [sid]: typing }));
      if (typingClearTimers.current[sid]) window.clearTimeout(typingClearTimers.current[sid]);
      if (typing) {
        typingClearTimers.current[sid] = window.setTimeout(() => {
          setUserTypingMap((prev) => ({ ...prev, [sid]: false }));
        }, 4500);
      }
    }
  });

  // --- ANALYTICS METRICS ---
  const validClicks = clicks.filter((c) => c.isValid).length;
  const invalidClicks = clicks.length - validClicks;
  const days = Array.from({ length: 7 }).map((_, i) => {
    const dateStr = new Date(Date.now() - (6 - i) * 86400000).toISOString().slice(0, 10);
    const dayClicks = clicks.filter((c) => c.createdAt.startsWith(dateStr));
    return { date: dateStr.slice(5), count: dayClicks.length };
  });
  const maxC = Math.max(1, ...days.map((d) => d.count));

  // --- SUMMARY KPI COUNTS (STRICTLY SEPARATED) ---
  const openTicketsCount = tickets.filter(
    (t) => t.status === 'open' || t.status === 'in_progress'
  ).length;
  const waitingUserTicketsCount = tickets.filter(
    (t) => t.status === 'waiting_user' || t.status === 'answered'
  ).length;
  const closedTicketsCount = tickets.filter(
    (t) => t.status === 'resolved' || t.status === 'closed'
  ).length;
  const unreadTicketRepliesCount = tickets.filter(
    (t) => t.hasUnreadUserReply || t.lastChatRole === 'user'
  ).length;

  const waitingChatCount = chatSessions.filter((s) => s.status === 'waiting').length;
  const activeChatCount = chatSessions.filter((s) => s.status === 'active').length;
  const unreadLiveChatCount = chatSessions.reduce(
    (sum, s) => sum + Number(s.unreadForAdmin || 0),
    0
  );

  // --- FILTERED TICKETS ---
  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedTicketId) || null,
    [tickets, selectedTicketId]
  );

  const filteredTickets = useMemo(() => {
    const q = ticketSearch.trim().toLowerCase();
    return tickets.filter((t) => {
      const senderUser = users.find((u) => u.uid === t.userId);
      const role = String(t.userRole || senderUser?.role || 'publisher').toLowerCase();
      if (ticketStatusFilter === 'needs_reply') {
        if (!(t.status === 'open' || t.hasUnreadUserReply || t.lastChatRole === 'user')) return false;
      } else if (ticketStatusFilter !== 'all' && t.status !== ticketStatusFilter) {
        return false;
      }
      if (ticketPriorityFilter !== 'all' && (t.priority || 'medium') !== ticketPriorityFilter) {
        return false;
      }
      if (ticketRoleFilter !== 'all' && role !== ticketRoleFilter) {
        return false;
      }
      if (!q) return true;
      const hay = [
        t.ticketCode,
        t.id,
        t.subject,
        t.category,
        t.message,
        t.userName,
        t.userEmail,
        senderUser?.fullName,
        senderUser?.username,
        senderUser?.email,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [tickets, users, ticketSearch, ticketStatusFilter, ticketPriorityFilter, ticketRoleFilter]);

  const TICKET_STATUS_LABELS: Record<string, string> = {
    open: 'Open',
    in_progress: 'In Progress',
    waiting_user: 'Waiting for User',
    answered: 'Answered',
    resolved: 'Resolved',
    closed: 'Closed',
  };

  const handleSaveTicket = async (
    t: SupportTicket,
    nextStatus: SupportTicketStatus,
    opts?: { includeReply?: boolean }
  ) => {
    if (ticketActionLockRef.current || ticketBusyId === t.id) return;

    const draftPriority = priorityDrafts[t.id] ?? t.priority ?? 'medium';
    const draftAssignee = assigneeDrafts[t.id] ?? t.assignedTo ?? '';
    const draftInternal = internalNotesDrafts[t.id] ?? t.internalNotes ?? '';
    const rawDraftReply = String(replyDrafts[t.id] ?? '').trim();
    const shouldSendReply = opts?.includeReply !== false || nextStatus === 'waiting_user';

    if (nextStatus === 'waiting_user' && !rawDraftReply) {
      const msg = 'Kolom Balasan Resmi Admin wajib diisi sebelum mengirim balasan (Waiting User).';
      setTicketModalFeedback({ type: 'error', text: msg });
      onNotify('error', msg);
      return;
    }

    ticketActionLockRef.current = true;
    setTicketBusyId(t.id);
    setTicketActionKind(nextStatus);
    setTicketModalFeedback(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const latestAdminTok = getEffectiveAdminToken(adminToken);
      if (latestAdminTok) headers['x-admin-token'] = latestAdminTok;
      if (auth.currentUser) {
        const idToken = await auth.currentUser.getIdToken().catch(() => '');
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      }
      const resp = await fetch(`/api/support/tickets/${encodeURIComponent(t.id)}/reply`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          adminReply: shouldSendReply ? rawDraftReply : '',
          priority: draftPriority,
          assignedTo: draftAssignee.trim(),
          internalNotes: draftInternal.trim(),
          status: nextStatus,
          targetUserId: t.userId,
          ticketSnapshot: t,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        throw new Error(data?.error || 'Gagal menyimpan pembaruan tiket ke server.');
      }
      if (data?.ticket) onTicketUpdated?.(data.ticket);
      if (shouldSendReply && rawDraftReply) {
        setReplyDrafts((prev) => ({ ...prev, [t.id]: '' }));
      }
      setConfirmCloseTicket(false);
      await onRefresh();
      const statusTitle = TICKET_STATUS_LABELS[nextStatus] || nextStatus;
      const successMsg =
        nextStatus === 'waiting_user'
          ? `Balasan resmi tersimpan & dikirim ke riwayat tiket ${t.ticketCode || t.id} (Status: ${statusTitle}).`
          : `Tiket ${t.ticketCode || t.id} berhasil diperbarui ke status "${statusTitle}".`;
      setTicketModalFeedback({ type: 'success', text: successMsg });
      onNotify(nextStatus === 'closed' || nextStatus === 'resolved' ? 'info' : 'success', successMsg);
    } catch (err: any) {
      const errMsg = err?.message || 'Gagal memperbarui tiket.';
      setTicketModalFeedback({ type: 'error', text: errMsg });
      onNotify('error', errMsg);
    } finally {
      ticketActionLockRef.current = false;
      setTicketBusyId(null);
      setTicketActionKind(null);
    }
  };

  const handleQuickStatusChange = async (t: SupportTicket, status: SupportTicketStatus) => {
    if (ticketActionLockRef.current || ticketBusyId === t.id) return;
    ticketActionLockRef.current = true;
    setTicketBusyId(t.id);
    setTicketActionKind(status);
    setTicketModalFeedback(null);
    try {
      const draftPriority = priorityDrafts[t.id] ?? t.priority ?? 'medium';
      const draftAssignee = assigneeDrafts[t.id] ?? t.assignedTo ?? '';
      const draftInternal = internalNotesDrafts[t.id] ?? t.internalNotes ?? '';
      const updated = await updateSupportTicketStatus(t.id, status, {
        isAdmin: true,
        adminToken: getEffectiveAdminToken(adminToken),
        priority: draftPriority,
        assignedTo: draftAssignee.trim(),
        internalNotes: draftInternal.trim(),
        ticketSnapshot: t,
      });
      onTicketUpdated?.(updated);
      setConfirmCloseTicket(false);
      await onRefresh();
      const statusTitle = TICKET_STATUS_LABELS[status] || status;
      const msg = `Status tiket ${t.ticketCode || t.id} berhasil diubah menjadi "${statusTitle}".`;
      setTicketModalFeedback({ type: 'success', text: msg });
      onNotify('success', msg);
    } catch (err: any) {
      const errMsg = err?.message || 'Gagal mengubah status tiket.';
      setTicketModalFeedback({ type: 'error', text: errMsg });
      onNotify('error', errMsg);
    } finally {
      ticketActionLockRef.current = false;
      setTicketBusyId(null);
      setTicketActionKind(null);
    }
  };

  // --- FILTERED LIVE CHAT SESSIONS ---
  const selectedChat = useMemo(
    () => chatSessions.find((s) => s.id === selectedChatId) || null,
    [chatSessions, selectedChatId]
  );

  const filteredChatSessions = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    return chatSessions.filter((s) => {
      if (chatStatusFilter !== 'all' && s.status !== chatStatusFilter) return false;
      if (!q) return true;
      return `${s.sessionCode} ${s.userName} ${s.userEmail} ${s.userRole} ${s.lastMessage || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [chatSessions, chatStatusFilter, chatSearch]);

  const handleAdminTyping = (val: string) => {
    setChatReplyText(val);
    if (!selectedChat) return;
    sendEvent('live_chat:typing', {
      sessionId: selectedChat.id,
      targetUserId: selectedChat.userId,
      senderName: 'Customer Support',
      isTyping: val.trim().length > 0,
    });
    if (adminTypingTimerRef.current) window.clearTimeout(adminTypingTimerRef.current);
    adminTypingTimerRef.current = window.setTimeout(() => {
      sendEvent('live_chat:typing', {
        sessionId: selectedChat.id,
        targetUserId: selectedChat.userId,
        senderName: 'Customer Support',
        isTyping: false,
      });
    }, 2500);
  };

  const handleUploadChatAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingChatAtt(true);
    try {
      const att = await uploadSupportAttachment(
        file,
        effectiveAdminToken ? { 'x-admin-token': effectiveAdminToken } : undefined
      );
      setChatAttachments((prev) => [...prev.slice(0, 4), att]);
      onNotify('info', `Lampiran "${att.name}" siap dikirim.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengunggah lampiran.');
    } finally {
      setUploadingChatAtt(false);
    }
  };

  const handleSendChatReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChat) return;
    const clean = chatReplyText.trim();
    if (!clean && chatAttachments.length === 0) return;

    setSendingChatReply(true);
    try {
      sendEvent('live_chat:typing', {
        sessionId: selectedChat.id,
        targetUserId: selectedChat.userId,
        senderName: 'Customer Support',
        isTyping: false,
      });
      const res = await sendAdminLiveChatMessage(
        selectedChat.id,
        clean,
        chatAttachments,
        effectiveAdminToken
      );
      setChatSessions((prev) =>
        prev.map((s) => (s.id === res.session.id ? { ...s, ...res.session } : s))
      );
      setChatMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
      setChatReplyText('');
      setChatAttachments([]);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengirim pesan Live Chat.');
    } finally {
      setSendingChatReply(false);
    }
  };

  const handleTakeoverChat = async () => {
    if (!selectedChat) return;
    try {
      const updated = await updateAdminLiveChatSession(
        selectedChat.id,
        { takeover: true, status: 'active' },
        effectiveAdminToken
      );
      setChatSessions((prev) => prev.map((s) => (s.id === updated.id ? { ...s, ...updated } : s)));
      onNotify('success', `Anda mengambil alih sesi ${updated.sessionCode}.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengambil alih sesi.');
    }
  };

  const handleCloseOrReopenChat = async (nextStatus: 'active' | 'closed') => {
    if (!selectedChat) return;
    try {
      const updated = await updateAdminLiveChatSession(
        selectedChat.id,
        { status: nextStatus },
        effectiveAdminToken
      );
      setChatSessions((prev) => prev.map((s) => (s.id === updated.id ? { ...s, ...updated } : s)));
      onNotify(
        'info',
        nextStatus === 'closed' ? 'Sesi Live Chat ditutup.' : 'Sesi Live Chat dibuka kembali.'
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengubah status sesi Live Chat.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Segmented Navigation */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Analytics, Support Tickets &amp; Live Chat Inbox
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Statistik klik global serta pengelolaan terpisah untuk Tiket Bantuan terstruktur dan Live Chat real-time Publisher/Advertiser.
          </p>
        </div>

        <div className="inline-flex flex-wrap gap-1.5 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200 dark:border-slate-700 self-start">
          <button
            type="button"
            onClick={() => setSubTab('overview')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              subTab === 'overview'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Ringkasan &amp; Analitik</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('tickets')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              subTab === 'tickets'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <LifeBuoy className="w-3.5 h-3.5" />
            <span>Support Tickets ({tickets.length})</span>
            {unreadTicketRepliesCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold tabular-nums">
                {unreadTicketRepliesCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('live_chat')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              subTab === 'live_chat'
                ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Headphones className="w-3.5 h-3.5" />
            <span>Live Chat Inbox ({chatSessions.length})</span>
            {unreadLiveChatCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold tabular-nums">
                {unreadLiveChatCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Distinct KPI Strip: Support Tickets vs Live Chat */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div
          onClick={() => setSubTab('tickets')}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 cursor-pointer hover:border-blue-400 transition-colors"
        >
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Support Tickets Aktif
          </p>
          <p className="text-2xl font-bold text-blue-700 dark:text-blue-400 mt-1 tabular-nums">
            {openTicketsCount}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {waitingUserTicketsCount} menunggu pengguna · {closedTicketsCount} selesai
          </p>
        </div>

        <div
          onClick={() => {
            setSubTab('tickets');
            setTicketStatusFilter('needs_reply');
          }}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 cursor-pointer hover:border-blue-400 transition-colors"
        >
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Tiket Perlu Balasan Admin
          </p>
          <p className="text-2xl font-bold text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
            {unreadTicketRepliesCount}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Dari total {tickets.length} tiket masuk
          </p>
        </div>

        <div
          onClick={() => setSubTab('live_chat')}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 cursor-pointer hover:border-emerald-400 transition-colors"
        >
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Live Chat Menunggu / Aktif
          </p>
          <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
            {waitingChatCount + activeChatCount}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {waitingChatCount} waiting · {activeChatCount} active
          </p>
        </div>

        <div
          onClick={() => setSubTab('live_chat')}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 cursor-pointer hover:border-emerald-400 transition-colors"
        >
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Pesan Live Chat Belum Dibaca
          </p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {unreadLiveChatCount}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            WebSocket: {connected ? 'Online Real-Time' : 'Connecting...'}
          </p>
        </div>
      </div>

      {/* TAB 1: ANALYTICS OVERVIEW */}
      {subTab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Daily Global Clicks (7 Hari)
            </h3>
            <div className="grid grid-cols-7 gap-2 items-end h-36 pt-3">
              {days.map((d) => (
                <div key={d.date} className="flex flex-col items-center gap-1.5 h-full justify-end">
                  <span className="text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {d.count}
                  </span>
                  <div className="w-full max-w-[32px] bg-slate-100 dark:bg-slate-800 rounded h-20 flex items-end overflow-hidden">
                    <div
                      className="w-full bg-slate-900 dark:bg-blue-500 rounded-t"
                      style={{
                        height: `${Math.max((d.count / maxC) * 100, d.count > 0 ? 10 : 0)}%`,
                      }}
                    />
                  </div>
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    {d.date}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Traffic Quality &amp; User Breakdown
            </h3>
            <div className="space-y-3 text-xs text-slate-700 dark:text-slate-300">
              <div className="flex justify-between">
                <span>Valid Human Clicks</span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {validClicks}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Invalid / Bot Clicks</span>
                <span className="font-mono font-bold text-red-700 dark:text-red-400 tabular-nums">
                  {invalidClicks}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Total Publishers</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                  {users.filter((u) => u.role === 'publisher').length}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Total Advertisers</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                  {users.filter((u) => u.role === 'advertiser').length}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SUPPORT TICKETS WORKSPACE */}
      {subTab === 'tickets' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Manajemen Support Tickets ({filteredTickets.length})
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Tiket laporan &amp; kendala resmi dari Publisher dan Advertiser (terpisah dari Live Chat).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={ticketSearch}
                  onChange={(e) => setTicketSearch(e.target.value)}
                  placeholder="Cari kode, subjek, email..."
                  className="pl-8 pr-3 py-1.5 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-lg text-xs w-52"
                />
              </div>
              <select
                value={ticketStatusFilter}
                onChange={(e) => setTicketStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-lg text-xs"
              >
                <option value="all">Semua Status</option>
                <option value="needs_reply">Perlu Balasan</option>
                <option value="open">Open</option>
                <option value="in_progress">In Progress</option>
                <option value="waiting_user">Waiting User</option>
                <option value="answered">Answered</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </select>
              <select
                value={ticketPriorityFilter}
                onChange={(e) => setTicketPriorityFilter(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-lg text-xs"
              >
                <option value="all">Semua Prioritas</option>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
              <select
                value={ticketRoleFilter}
                onChange={(e) => setTicketRoleFilter(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-lg text-xs"
              >
                <option value="all">Semua Role</option>
                <option value="publisher">Publisher</option>
                <option value="advertiser">Advertiser</option>
              </select>
            </div>
          </div>

          {filteredTickets.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
              Tidak ada tiket bantuan yang cocok dengan filter saat ini.
            </p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <th className="py-2.5 px-3">Kode &amp; Subjek</th>
                    <th className="py-2.5 px-3">Pengirim</th>
                    <th className="py-2.5 px-3">Kategori</th>
                    <th className="py-2.5 px-3">Prioritas</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Diperbarui</th>
                    <th className="py-2.5 px-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredTickets.map((t) => {
                    const senderUser = users.find((u) => u.uid === t.userId);
                    const displayName =
                      t.userName || senderUser?.fullName || senderUser?.username || t.userId;
                    const displayEmail = t.userEmail || senderUser?.email || '-';
                    const displayRole = String(
                      t.userRole || senderUser?.role || 'publisher'
                    ).toUpperCase();
                    const hasUnread = Boolean(t.hasUnreadUserReply || t.lastChatRole === 'user');
                    return (
                      <tr
                        key={t.id}
                        className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                          hasUnread ? 'bg-blue-50/25 dark:bg-blue-950/15' : ''
                        }`}
                      >
                        <td className="py-2.5 px-3 max-w-[260px]">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              {t.ticketCode || t.id.slice(-6).toUpperCase()}
                            </span>
                            {hasUnread && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold">
                                Baru
                              </span>
                            )}
                          </div>
                          <p className="font-semibold text-slate-900 dark:text-white truncate mt-1">
                            {t.subject}
                          </p>
                        </td>
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {displayName}
                          </p>
                          <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                            {displayRole} · {displayEmail}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                          {t.category || 'Umum'}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase ${
                              t.priority === 'urgent'
                                ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                                : t.priority === 'high'
                                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {t.priority || 'medium'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase ${
                              t.status === 'closed' || t.status === 'resolved'
                                ? 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                                : t.status === 'waiting_user' || t.status === 'answered'
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                : 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                            }`}
                          >
                            {t.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {new Date(t.updatedAt || t.createdAt).toLocaleString('id-ID', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedTicketId(t.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Detail</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: STANDALONE REAL-TIME LIVE CHAT INBOX */}
      {subTab === 'live_chat' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Headphones className="w-4 h-4 text-emerald-400" />
              <span className="text-sm font-bold">Live Chat Customer Support Inbox</span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/30 text-[10px] text-emerald-300 font-semibold">
                <Circle className="w-2 h-2 fill-current text-emerald-400" />
                <span>{connected ? 'Realtime Aktif' : 'Connecting...'}</span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => void loadChatSessions()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Muat Ulang</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[540px]">
            {/* Left Session Queue */}
            <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col bg-slate-50/70 dark:bg-slate-950/40">
              <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={chatSearch}
                    onChange={(e) => setChatSearch(e.target.value)}
                    placeholder="Cari pengguna, kode sesi..."
                    className="w-full pl-8 pr-3 py-1.5 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-lg text-xs"
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {(['all', 'waiting', 'active', 'closed'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setChatStatusFilter(st)}
                      className={`px-2 py-1 rounded text-[10px] font-bold uppercase cursor-pointer ${
                        chatStatusFilter === st
                          ? 'bg-blue-700 text-white'
                          : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 max-h-[460px] overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800">
                {loadingChatSessions ? (
                  <p className="p-4 text-xs text-slate-400">Memuat antrean Live Chat...</p>
                ) : filteredChatSessions.length === 0 ? (
                  <p className="p-6 text-xs text-slate-500 text-center">
                    Belum ada sesi Live Chat pada filter ini.
                  </p>
                ) : (
                  filteredChatSessions.map((s) => {
                    const isSelected = s.id === selectedChatId;
                    const isOnline = s.userPresence === 'online';
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSelectedChatId(s.id)}
                        className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50 dark:bg-blue-950/40 border-l-4 border-blue-600'
                            : 'hover:bg-white dark:hover:bg-slate-900'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Circle
                              className={`w-2.5 h-2.5 shrink-0 fill-current ${
                                isOnline ? 'text-emerald-500' : 'text-slate-400'
                              }`}
                            />
                            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {s.userName}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {(s.unreadForAdmin || 0) > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold tabular-nums">
                                {s.unreadForAdmin}
                              </span>
                            )}
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                s.status === 'waiting'
                                  ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                                  : s.status === 'active'
                                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                              }`}
                            >
                              {s.status}
                            </span>
                          </div>
                        </div>
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {s.sessionCode} · {String(s.userRole || 'publisher').toUpperCase()} ·{' '}
                          {s.userEmail || '-'}
                        </p>
                        <p className="text-xs text-slate-700 dark:text-slate-300 truncate mt-1">
                          {userTypingMap[s.id]
                            ? 'Sedang mengetik...'
                            : s.lastMessage || 'Belum ada pesan'}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Active Conversation */}
            <div className="lg:col-span-8 flex flex-col">
              {!selectedChat ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-500">
                  <Headphones className="w-10 h-10 text-slate-400 mb-2" />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    Pilih sesi Live Chat di sebelah kiri
                  </p>
                  <p className="text-xs mt-1 max-w-sm">
                    Semua percakapan Live Chat Publisher dan Advertiser tampil secara real-time di sini, terpisah dari antrean Support Ticket.
                  </p>
                </div>
              ) : (
                <>
                  {/* Conversation Top Bar */}
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                          {selectedChat.userName}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-700 dark:text-slate-300">
                          {selectedChat.userRole}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                            selectedChat.userPresence === 'online'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400'
                          }`}
                        >
                          <Circle className="w-2 h-2 fill-current" />
                          <span>
                            {selectedChat.userPresence === 'online' ? 'Online' : 'Offline'}
                          </span>
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                        {selectedChat.sessionCode} · {selectedChat.userEmail || selectedChat.userId}
                        {selectedChat.assignedAdminName
                          ? ` · Handler: ${selectedChat.assignedAdminName}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleTakeoverChat()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-xs font-semibold cursor-pointer hover:bg-blue-100"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Ambil Alih</span>
                      </button>
                      {selectedChat.status !== 'closed' ? (
                        <button
                          type="button"
                          onClick={() => void handleCloseOrReopenChat('closed')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <XCircle className="w-3.5 h-3.5 text-red-600" />
                          <span>Tandai Selesai</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleCloseOrReopenChat('active')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Buka Kembali</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Messages Feed */}
                  <div className="flex-1 p-4 space-y-3 max-h-[380px] min-h-[340px] overflow-y-auto bg-slate-50/50 dark:bg-slate-950/30">
                    {loadingChatMessages ? (
                      <p className="text-xs text-slate-400">Memuat riwayat percakapan...</p>
                    ) : chatMessages.length === 0 ? (
                      <p className="text-xs text-slate-400">Belum ada pesan dalam sesi ini.</p>
                    ) : (
                      chatMessages.map((m) => {
                        const isAdminMsg = m.senderRole === 'admin';
                        return (
                          <div
                            key={m.id}
                            className={`flex flex-col ${isAdminMsg ? 'items-end' : 'items-start'}`}
                          >
                            <div
                              className={`max-w-[82%] rounded-xl px-3.5 py-2.5 text-xs ${
                                isAdminMsg
                                  ? 'bg-slate-900 dark:bg-blue-700 text-white rounded-br-xs'
                                  : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-bl-xs'
                              }`}
                            >
                              <div
                                className={`flex items-center justify-between gap-3 text-[10px] mb-1 ${
                                  isAdminMsg ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                <span className="font-bold">
                                  {isAdminMsg ? m.senderName || 'Admin Support' : m.senderName}
                                </span>
                                <span className="font-mono tabular-nums">
                                  {new Date(m.createdAt).toLocaleTimeString('id-ID', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                              {m.message && <p className="whitespace-pre-wrap">{m.message}</p>}
                              {Array.isArray(m.attachments) && m.attachments.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-2">
                                  {m.attachments.map((att) =>
                                    att.mimeType?.startsWith('image/') ? (
                                      <a
                                        key={att.id}
                                        href={att.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="block rounded-lg overflow-hidden border border-white/20 max-w-[180px]"
                                      >
                                        <img
                                          src={att.url}
                                          alt={att.name}
                                          className="max-h-28 w-auto object-cover"
                                        />
                                      </a>
                                    ) : (
                                      <a
                                        key={att.id}
                                        href={att.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-black/15 text-[11px] hover:underline"
                                      >
                                        <FileText className="w-3 h-3" />
                                        <span className="truncate max-w-[140px]">{att.name}</span>
                                      </a>
                                    )
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                    {userTypingMap[selectedChat.id] && (
                      <p className="text-[11px] italic text-blue-700 dark:text-blue-400">
                        {selectedChat.userName} sedang mengetik...
                      </p>
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  {/* Admin Chat Input */}
                  <form
                    onSubmit={handleSendChatReply}
                    className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
                  >
                    {chatAttachments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {chatAttachments.map((att) => (
                          <span
                            key={att.id}
                            className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-[11px] text-blue-900 dark:text-blue-200"
                          >
                            <span className="truncate max-w-[160px]">{att.name}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setChatAttachments((prev) => prev.filter((item) => item.id !== att.id))
                              }
                              className="hover:text-red-600 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <input
                        ref={chatFileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,application/pdf,text/plain"
                        onChange={(e) => void handleUploadChatAttachment(e)}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploadingChatAtt}
                        onClick={() => chatFileInputRef.current?.click()}
                        className="p-2 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                        title="Lampirkan file/gambar"
                      >
                        <Paperclip className="w-4 h-4" />
                      </button>
                      <input
                        type="text"
                        value={chatReplyText}
                        onChange={(e) => handleAdminTyping(e.target.value)}
                        placeholder={`Balas Live Chat ke ${selectedChat.userName}...`}
                        className="flex-1 px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        disabled={
                          sendingChatReply || (!chatReplyText.trim() && chatAttachments.length === 0)
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{sendingChatReply ? 'Mengirim...' : 'Kirim'}</span>
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TICKET DETAIL MODAL / DRAWER */}
      {selectedTicket && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-3xl w-full p-6 space-y-4 my-auto max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                    {selectedTicket.ticketCode || selectedTicket.id}
                  </span>
                  <span className="text-xs font-semibold uppercase text-blue-700 dark:text-blue-400">
                    {selectedTicket.status}
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1.5">
                  {selectedTicket.subject} ({selectedTicket.category || 'Umum'})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Pengirim:{' '}
                  <strong>
                    {selectedTicket.userName ||
                      users.find((u) => u.uid === selectedTicket.userId)?.fullName ||
                      selectedTicket.userId}
                  </strong>{' '}
                  · {selectedTicket.userRole || 'publisher'} · {selectedTicket.userEmail || '-'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTicketId('')}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 text-xs">
              <p className="text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                {selectedTicket.message}
              </p>
              {Array.isArray(selectedTicket.attachments) && selectedTicket.attachments.length > 0 && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
                  {selectedTicket.attachments.map((att) =>
                    att.mimeType?.startsWith('image/') ? (
                      <a
                        key={att.id}
                        href={att.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block rounded-lg overflow-hidden border border-slate-300 dark:border-slate-700 max-w-[180px]"
                      >
                        <img src={att.url} alt={att.name} className="max-h-28 w-auto object-cover" />
                      </a>
                    ) : (
                      <a
                        key={att.id}
                        href={att.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs hover:underline"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>{att.name}</span>
                      </a>
                    )
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Prioritas
                </label>
                <select
                  value={priorityDrafts[selectedTicket.id] ?? selectedTicket.priority ?? 'medium'}
                  onChange={(e) =>
                    setPriorityDrafts({ ...priorityDrafts, [selectedTicket.id]: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-lg"
                >
                  <option value="low">low</option>
                  <option value="medium">medium</option>
                  <option value="normal">normal</option>
                  <option value="high">high</option>
                  <option value="urgent">urgent</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Assignee Admin
                </label>
                <input
                  type="text"
                  value={assigneeDrafts[selectedTicket.id] ?? selectedTicket.assignedTo ?? ''}
                  onChange={(e) =>
                    setAssigneeDrafts({ ...assigneeDrafts, [selectedTicket.id]: e.target.value })
                  }
                  placeholder="Nama / email admin"
                  className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Catatan Internal
                </label>
                <input
                  type="text"
                  value={
                    internalNotesDrafts[selectedTicket.id] ?? selectedTicket.internalNotes ?? ''
                  }
                  onChange={(e) =>
                    setInternalNotesDrafts({
                      ...internalNotesDrafts,
                      [selectedTicket.id]: e.target.value,
                    })
                  }
                  placeholder="Internal note admin..."
                  className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-lg"
                />
              </div>
            </div>

            <div className="space-y-3 text-xs relative z-10">
              {selectedTicket.adminReply && (
                <div className="rounded-lg border border-blue-200 dark:border-blue-800/70 bg-blue-50/70 dark:bg-blue-950/30 p-3 space-y-1">
                  <p className="text-[11px] font-bold text-blue-800 dark:text-blue-300">
                    Balasan Resmi Terakhir
                  </p>
                  <p className="text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                    {selectedTicket.adminReply}
                  </p>
                </div>
              )}

              {(selectedTicket.resolvedAt || selectedTicket.closedAt) && (
                <div className="flex flex-wrap gap-3 text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
                  {selectedTicket.resolvedAt && (
                    <span>
                      Resolved: <strong>{new Date(selectedTicket.resolvedAt).toLocaleString('id-ID')}</strong>
                      {selectedTicket.resolvedByName ? ` (${selectedTicket.resolvedByName})` : ''}
                    </span>
                  )}
                  {selectedTicket.closedAt && (
                    <span>
                      Ditutup: <strong>{new Date(selectedTicket.closedAt).toLocaleString('id-ID')}</strong>
                      {selectedTicket.closedByName ? ` (${selectedTicket.closedByName})` : ''}
                    </span>
                  )}
                </div>
              )}

              {ticketModalFeedback && (
                <div
                  role="status"
                  className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                    ticketModalFeedback.type === 'error'
                      ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200'
                      : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                  }`}
                >
                  {ticketModalFeedback.type === 'error' ? (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                  )}
                  <span className="flex-1 font-medium">{ticketModalFeedback.text}</span>
                  <button
                    type="button"
                    onClick={() => setTicketModalFeedback(null)}
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    aria-label="Tutup pesan"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Balasan Resmi Admin
                </label>
                <textarea
                  rows={3}
                  value={String(replyDrafts[selectedTicket.id] ?? '')}
                  onChange={(e) => {
                    if (ticketModalFeedback?.type === 'error') setTicketModalFeedback(null);
                    setReplyDrafts({ ...replyDrafts, [selectedTicket.id]: e.target.value });
                  }}
                  placeholder="Tulis balasan resmi baru untuk pengguna (otomatis masuk ke riwayat diskusi tiket)..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={ticketBusyId === selectedTicket.id}
                  onClick={() => void handleSaveTicket(selectedTicket, 'waiting_user', { includeReply: true })}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-60 transition-colors"
                >
                  {ticketBusyId === selectedTicket.id && ticketActionKind === 'waiting_user' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>Simpan &amp; Balas (Waiting User)</span>
                </button>
                <button
                  type="button"
                  disabled={ticketBusyId === selectedTicket.id}
                  onClick={() => void handleQuickStatusChange(selectedTicket, 'in_progress')}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-lg font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 transition-colors"
                >
                  {ticketBusyId === selectedTicket.id && ticketActionKind === 'in_progress' && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>In Progress</span>
                </button>
                <button
                  type="button"
                  disabled={ticketBusyId === selectedTicket.id}
                  onClick={() =>
                    void handleSaveTicket(selectedTicket, 'resolved', {
                      includeReply: Boolean((replyDrafts[selectedTicket.id] || '').trim()),
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-60 transition-colors"
                >
                  {ticketBusyId === selectedTicket.id && ticketActionKind === 'resolved' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>Tandai Resolved</span>
                </button>
                {selectedTicket.status !== 'closed' ? (
                  <button
                    type="button"
                    disabled={ticketBusyId === selectedTicket.id}
                    onClick={() => setConfirmCloseTicket(true)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 py-2 border border-red-300 dark:border-red-800 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-300 rounded-lg font-semibold cursor-pointer hover:bg-red-100 dark:hover:bg-red-900/40 disabled:opacity-60 transition-colors"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Tutup Tiket</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={ticketBusyId === selectedTicket.id}
                    onClick={() => void handleQuickStatusChange(selectedTicket, 'open')}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 py-2 border border-blue-400 text-blue-700 dark:text-blue-400 rounded-lg font-semibold cursor-pointer hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-60 transition-colors"
                  >
                    {ticketBusyId === selectedTicket.id && ticketActionKind === 'open' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="w-3.5 h-3.5" />
                    )}
                    <span>Buka Kembali</span>
                  </button>
                )}
                {selectedTicket.status === 'resolved' && (
                  <button
                    type="button"
                    disabled={ticketBusyId === selectedTicket.id}
                    onClick={() => void handleQuickStatusChange(selectedTicket, 'open')}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 py-2 border border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300 rounded-lg font-semibold cursor-pointer hover:bg-blue-50 dark:hover:bg-blue-950/30 disabled:opacity-60 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Buka Kembali</span>
                  </button>
                )}
              </div>

              {confirmCloseTicket && selectedTicket.status !== 'closed' && (
                <div
                  role="alertdialog"
                  aria-label="Konfirmasi Tutup Tiket"
                  className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 space-y-2.5"
                >
                  <div className="flex items-start gap-2 text-amber-950 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-bold">Konfirmasi Penutupan Tiket</p>
                      <p className="text-[11px]">
                        Apakah Anda yakin ingin menutup tiket{' '}
                        <span className="font-mono font-semibold">{selectedTicket.ticketCode || selectedTicket.id}</span>?
                        Riwayat percakapan tetap tersimpan dan tiket masih dapat dibuka kembali kapan saja.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={ticketBusyId === selectedTicket.id}
                      onClick={() => setConfirmCloseTicket(false)}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={ticketBusyId === selectedTicket.id}
                      onClick={() =>
                        void handleSaveTicket(selectedTicket, 'closed', {
                          includeReply: Boolean((replyDrafts[selectedTicket.id] || '').trim()),
                        })
                      }
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {ticketBusyId === selectedTicket.id && ticketActionKind === 'closed' && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      )}
                      <span>Ya, Tutup Tiket</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <SupportLiveChatPanel
              isAdmin
              isFirebaseAdmin={isFirebaseAdmin}
              adminToken={effectiveAdminToken}
              ticket={selectedTicket}
              targetUserId={selectedTicket.userId}
              onRefresh={onRefresh}
              onTicketUpdated={onTicketUpdated}
              onNotify={onNotify}
            />
          </div>
        </div>
      )}
    </div>
  );
}
