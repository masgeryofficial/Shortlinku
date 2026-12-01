import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  FileText,
  Headphones,
  MessageSquarePlus,
  Paperclip,
  RefreshCw,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import {
  closeUserLiveChatSession,
  createUserLiveChatSession,
  fetchUserLiveChatMessages,
  fetchUserLiveChatSessions,
  markUserLiveChatRead,
  sendUserLiveChatMessage,
  uploadSupportAttachment,
} from '../lib/dbService';
import { useRealtimeSocket } from '../lib/useRealtimeSocket';
import { LiveChatChatMessage, LiveChatSession, SupportAttachment, UserProfile } from '../types';

interface LiveChatWorkspaceProps {
  profile: UserProfile;
  roleLabel: 'Publisher' | 'Advertiser';
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function LiveChatWorkspace({ profile, roleLabel, onNotify }: LiveChatWorkspaceProps) {
  const [sessions, setSessions] = useState<LiveChatSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [messages, setMessages] = useState<LiveChatChatMessage[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [adminOnline, setAdminOnline] = useState(false);
  const [adminTyping, setAdminTyping] = useState(false);
  const [text, setText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<SupportAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [closing, setClosing] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const adminTypingClearRef = useRef<number | null>(null);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) || null,
    [sessions, selectedSessionId]
  );

  const loadSessions = useCallback(async (opts?: { selectLatest?: boolean }) => {
    try {
      const res = await fetchUserLiveChatSessions();
      setSessions(res.sessions);
      setAdminOnline(res.adminOnline);
      setSelectedSessionId((prev) => {
        if (opts?.selectLatest && res.sessions[0]?.id) return res.sessions[0].id;
        if (prev && res.sessions.some((s) => s.id === prev)) return prev;
        const active = res.sessions.find((s) => s.status !== 'closed');
        return active?.id || res.sessions[0]?.id || '';
      });
    } catch {
      // non-fatal
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  const loadMessages = useCallback(
    async (sid: string) => {
      if (!sid) {
        setMessages([]);
        return;
      }
      setLoadingMessages(true);
      try {
        const res = await fetchUserLiveChatMessages(sid);
        setMessages(res.messages);
        if (res.session) {
          setSessions((prev) =>
            prev.map((s) => (s.id === res.session.id ? { ...s, ...res.session } : s))
          );
          if ((res.session.unreadForUser || 0) > 0) {
            await markUserLiveChatRead(sid);
            setSessions((prev) =>
              prev.map((s) => (s.id === sid ? { ...s, unreadForUser: 0 } : s))
            );
          }
        }
      } catch {
        // non-fatal
      } finally {
        setLoadingMessages(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedSessionId) {
      void loadMessages(selectedSessionId);
    } else {
      setMessages([]);
    }
    setAdminTyping(false);
  }, [selectedSessionId, loadMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, adminTyping]);

  const { connected, sendEvent } = useRealtimeSocket('user', (evt) => {
    if (evt.type === 'live_chat:presence_global' && evt.data?.role === 'admin') {
      setAdminOnline(Boolean(evt.data.online));
      return;
    }
    if (evt.type === 'live_chat:session_updated' && evt.data?.id) {
      const updated = evt.data as LiveChatSession;
      setSessions((prev) => {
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
        setSessions((prev) => {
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
      if (msg.sessionId === selectedSessionId) {
        setMessages((prev) =>
          prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
        );
        if (msg.senderRole === 'admin') {
          setAdminTyping(false);
          void markUserLiveChatRead(msg.sessionId);
        }
      }
      return;
    }
    if (evt.type === 'live_chat:typing' && evt.data?.sessionId === selectedSessionId) {
      if (evt.data.senderRole === 'admin') {
        setAdminTyping(Boolean(evt.data.isTyping));
        if (adminTypingClearRef.current) window.clearTimeout(adminTypingClearRef.current);
        if (evt.data.isTyping) {
          adminTypingClearRef.current = window.setTimeout(() => setAdminTyping(false), 4500);
        }
      }
    }
  });

  const emitTyping = (isTyping: boolean) => {
    if (!selectedSessionId) return;
    sendEvent('live_chat:typing', {
      sessionId: selectedSessionId,
      senderName: profile.fullName || profile.username || roleLabel,
      isTyping,
    });
  };

  const handleInputChange = (val: string) => {
    setText(val);
    if (!selectedSessionId) return;
    emitTyping(val.trim().length > 0);
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      emitTyping(false);
    }, 2500);
  };

  const handleAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const att = await uploadSupportAttachment(file);
      setPendingAttachments((prev) => [...prev.slice(0, 4), att]);
      onNotify('info', `Lampiran "${att.name}" siap dikirim.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengunggah lampiran.');
    } finally {
      setUploading(false);
    }
  };

  const handleStartNewSession = async () => {
    setSending(true);
    try {
      const res = await createUserLiveChatSession(
        `Halo Tim Customer Support Shortlinku, saya (${roleLabel}) membutuhkan bantuan langsung.`
      );
      setSessions((prev) => [res.session, ...prev]);
      setSelectedSessionId(res.session.id);
      if (res.message) setMessages([res.message]);
      onNotify('success', `Sesi Live Chat baru (${res.session.sessionCode}) dimulai.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memulai sesi Live Chat.');
    } finally {
      setSending(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean && pendingAttachments.length === 0) return;

    setSending(true);
    try {
      emitTyping(false);
      if (!selectedSessionId) {
        const res = await createUserLiveChatSession(clean, pendingAttachments);
        setSessions((prev) => [res.session, ...prev]);
        setSelectedSessionId(res.session.id);
        setMessages(res.message ? [res.message] : []);
      } else {
        const res = await sendUserLiveChatMessage(selectedSessionId, clean, pendingAttachments);
        setSessions((prev) =>
          prev.map((s) => (s.id === res.session.id ? { ...s, ...res.session } : s))
        );
        setMessages((prev) =>
          prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
        );
      }
      setText('');
      setPendingAttachments([]);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengirim pesan Live Chat.');
    } finally {
      setSending(false);
    }
  };

  const handleCloseSession = async () => {
    if (!selectedSessionId) return;
    setClosing(true);
    try {
      const closed = await closeUserLiveChatSession(selectedSessionId);
      setSessions((prev) => prev.map((s) => (s.id === closed.id ? { ...s, ...closed } : s)));
      onNotify('info', 'Sesi Live Chat telah diakhiri.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengakhiri sesi Live Chat.');
    } finally {
      setClosing(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
      {/* Header Status Bar */}
      <div className="px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-blue-600/20 border border-blue-400/30 flex items-center justify-center">
            <Headphones className="w-4 h-4 text-blue-300" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold">Live Chat Customer Support</h3>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                  adminOnline
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                    : 'bg-slate-700/80 text-slate-300 border border-slate-600'
                }`}
              >
                <Circle className={`w-2 h-2 fill-current ${adminOnline ? 'text-emerald-400' : 'text-slate-400'}`} />
                <span>{adminOnline ? 'Admin Online' : 'Admin Offline (Pesan Tetap Tersimpan)'}</span>
              </span>
            </div>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Chat real-time langsung dengan tim Admin · WebSocket: {connected ? 'Terhubung' : 'Menyambung...'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadSessions()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            disabled={sending}
            onClick={() => void handleStartNewSession()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>Mulai Sesi Baru</span>
          </button>
        </div>
      </div>

      {/* Split Layout: Sessions List + Active Chat */}
      <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[460px]">
        {/* Sessions Sidebar */}
        <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-col">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Riwayat Sesi Live Chat ({sessions.length})
          </div>
          <div className="flex-1 max-h-[420px] overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800">
            {loadingSessions ? (
              <p className="p-4 text-xs text-slate-400">Memuat sesi Live Chat...</p>
            ) : sessions.length === 0 ? (
              <div className="p-5 text-center space-y-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Belum ada sesi Live Chat aktif.
                </p>
                <p className="text-[11px] text-slate-400">
                  Tulis pesan langsung di panel kanan untuk memulai obrolan real-time dengan Customer Support.
                </p>
              </div>
            ) : (
              sessions.map((s) => {
                const isSelected = s.id === selectedSessionId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedSessionId(s.id)}
                    className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50 dark:bg-blue-950/40 border-l-4 border-blue-600'
                        : 'hover:bg-white dark:hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-bold text-slate-900 dark:text-white">
                        {s.sessionCode}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {(s.unreadForUser || 0) > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold tabular-nums">
                            {s.unreadForUser}
                          </span>
                        )}
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                            s.status === 'active'
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : s.status === 'waiting'
                              ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {s.status}
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 truncate mt-1">
                      {s.lastMessage || 'Sesi chat baru dibuat'}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-1 font-mono tabular-nums">
                      {new Date(s.lastMessageAt || s.updatedAt || s.createdAt).toLocaleString('id-ID', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Active Chat Pane */}
        <div className="lg:col-span-8 flex flex-col">
          {activeSession && (
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900">
              <div className="text-xs">
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {activeSession.sessionCode}
                </span>
                {activeSession.assignedAdminName && (
                  <span className="ml-2 text-slate-500 dark:text-slate-400">
                    · Ditangani oleh <strong className="text-slate-700 dark:text-slate-200">{activeSession.assignedAdminName}</strong>
                  </span>
                )}
              </div>
              {activeSession.status !== 'closed' ? (
                <button
                  type="button"
                  disabled={closing}
                  onClick={() => void handleCloseSession()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  <XCircle className="w-3.5 h-3.5 text-red-600" />
                  <span>Akhiri Sesi</span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Sesi Ditutup (Kirim pesan untuk membuka lagi)</span>
                </span>
              )}
            </div>
          )}

          {/* Message Feed */}
          <div className="flex-1 p-4 space-y-3 max-h-[340px] min-h-[300px] overflow-y-auto bg-slate-50/40 dark:bg-slate-950/30">
            {loadingMessages ? (
              <p className="text-xs text-slate-400">Memuat pesan...</p>
            ) : messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-10 px-4">
                <Headphones className="w-9 h-9 text-blue-600/70 mb-2" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  Hubungi Customer Support Sekarang
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mt-1">
                  Ketik pertanyaan atau keluhan Anda di bawah. Percakapan tersimpan permanen dan terpisah dari sistem Support Ticket.
                </p>
              </div>
            ) : (
              messages.map((m) => {
                const isUser = m.senderRole === 'user';
                return (
                  <div key={m.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[82%] rounded-xl px-3.5 py-2.5 text-xs shadow-xs ${
                        isUser
                          ? 'bg-blue-700 text-white rounded-br-xs'
                          : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-bl-xs'
                      }`}
                    >
                      <div
                        className={`flex items-center justify-between gap-3 text-[10px] mb-1 ${
                          isUser ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <span className="font-bold">
                          {isUser ? 'Anda' : m.senderName || 'Customer Support'}
                        </span>
                        <span className="font-mono tabular-nums">
                          {new Date(m.createdAt).toLocaleTimeString('id-ID', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      {m.message && <p className="whitespace-pre-wrap leading-relaxed">{m.message}</p>}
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
                                <img src={att.url} alt={att.name} className="max-h-28 w-auto object-cover" />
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
            {adminTyping && (
              <div className="text-[11px] italic text-blue-700 dark:text-blue-400">
                Admin Support sedang mengetik...
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Composer */}
          <form
            onSubmit={handleSend}
            className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
          >
            {pendingAttachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {pendingAttachments.map((att) => (
                  <span
                    key={att.id}
                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-[11px] text-blue-900 dark:text-blue-200"
                  >
                    <span className="truncate max-w-[160px]">{att.name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))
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
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,application/pdf,text/plain"
                onChange={(e) => void handleAttachFile(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="p-2 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                title="Unggah gambar/dokumen (maks 3 MB)"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <input
                type="text"
                value={text}
                onChange={(e) => handleInputChange(e.target.value)}
                placeholder="Ketik pesan Live Chat untuk tim Customer Support..."
                className="flex-1 px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={sending || (!text.trim() && pendingAttachments.length === 0)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sending ? 'Mengirim...' : 'Kirim'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
