import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, MessageSquare, Paperclip, RefreshCw, Send, Star, X } from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { generateId } from '../lib/defaults';
import { uploadSupportAttachment } from '../lib/dbService';
import { LiveChatMessage, SupportAttachment, SupportTicket } from '../types';
import { useRealtimeSocket } from '../lib/useRealtimeSocket';

interface SupportLiveChatPanelProps {
  ticket: SupportTicket;
  targetUserId: string;
  isAdmin?: boolean;
  isFirebaseAdmin?: boolean;
  adminToken?: string;
  onRefresh?: () => Promise<void>;
  onTicketUpdated?: (ticket: SupportTicket) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

function readStoredAdminToken(): string {
  try {
    const raw = sessionStorage.getItem('shortlinku_admin_session');
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    return typeof parsed?.token === 'string' ? parsed.token : '';
  } catch {
    return '';
  }
}

function readLocalSessionToken(): string {
  try {
    const raw = sessionStorage.getItem('shortlinku_local_auth_session');
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    return typeof parsed?.token === 'string' ? parsed.token : '';
  } catch {
    return '';
  }
}

export function SupportLiveChatPanel({
  ticket,
  targetUserId,
  isAdmin = false,
  adminToken,
  onRefresh,
  onTicketUpdated,
  onNotify,
}: SupportLiveChatPanelProps) {
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [text, setText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<SupportAttachment[]>([]);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [sending, setSending] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [authReadyUid, setAuthReadyUid] = useState<string>(() => auth.currentUser?.uid || '');
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const prevVisibleCountRef = useRef(0);
  const hasLoadedRef = useRef(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setAuthReadyUid(u?.uid || '');
    });
    return () => unsub();
  }, []);

  const buildAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = {};
    const effectiveAdminToken = adminToken || (isAdmin ? readStoredAdminToken() : '');
    if (effectiveAdminToken) {
      headers['x-admin-token'] = effectiveAdminToken;
    }
    if (auth.currentUser) {
      try {
        const idToken = await auth.currentUser.getIdToken();
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      } catch {
        // fallback below
      }
    }
    if (!headers.Authorization) {
      const localTok = readLocalSessionToken();
      if (localTok) headers.Authorization = `Bearer ${localTok}`;
    }
    return headers;
  }, [adminToken, isAdmin, authReadyUid]);

  const loadMessages = useCallback(
    async (opts?: { silent?: boolean }) => {
      const headers = await buildAuthHeaders();
      if (!headers.Authorization && !headers['x-admin-token']) {
        setInitialLoading(false);
        return;
      }
      if (!opts?.silent && !hasLoadedRef.current) {
        setInitialLoading(true);
      } else if (!opts?.silent) {
        setRefreshing(true);
      }
      try {
        const resp = await fetch(`/api/support/chat/${encodeURIComponent(ticket.id)}`, {
          headers,
          cache: 'no-store',
        });
        if (resp.ok) {
          const data = await resp.json();
          hasLoadedRef.current = true;
          if (Array.isArray(data?.messages)) setMessages(data.messages);
          if (
            data?.ticket &&
            (data.ticket.updatedAt !== ticket.updatedAt ||
              data.ticket.adminReply !== ticket.adminReply ||
              data.ticket.status !== ticket.status ||
              data.ticket.lastChatAt !== ticket.lastChatAt)
          ) {
            onTicketUpdated?.(data.ticket);
          }
        }
      } catch {
        // ignore transient errors
      } finally {
        setInitialLoading(false);
        setRefreshing(false);
      }
    },
    [ticket.id, buildAuthHeaders, onTicketUpdated]
  );

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadMessages({ silent: true });
      }
    }, 10000);
    return () => window.clearInterval(timer);
  }, [loadMessages]);

  useRealtimeSocket(isAdmin ? 'admin' : 'user', (evt) => {
    if (evt.type === 'chat:message' && evt.data?.ticketId === ticket.id) {
      if (!isAdmin && evt.data?.isInternalNote) return;
      setMessages((prev) => {
        if (prev.some((m) => m.id === evt.data.id)) return prev;
        return [...prev, evt.data].sort((a, b) =>
          String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
        );
      });
    } else if (evt.type === 'support:ticket_updated' && evt.data?.id === ticket.id) {
      onTicketUpdated?.(evt.data);
    }
  });

  const visibleMessages = isAdmin ? messages : messages.filter((m) => !m.isInternalNote);

  useEffect(() => {
    if (visibleMessages.length > prevVisibleCountRef.current && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
    prevVisibleCountRef.current = visibleMessages.length;
  }, [visibleMessages.length]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingAttachment(true);
    try {
      const headers = await buildAuthHeaders();
      const att = await uploadSupportAttachment(file, headers);
      setPendingAttachments((prev) => [...prev.slice(0, 4), att]);
      onNotify('info', `Lampiran "${att.name}" siap dikirim.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengunggah lampiran tiket.');
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanText = text.trim();
    if (!cleanText && pendingAttachments.length === 0) return;
    const headers = await buildAuthHeaders();
    if (!headers.Authorization && !headers['x-admin-token']) {
      onNotify('error', 'Sesi autentikasi tidak ditemukan.');
      return;
    }
    const msgId = generateId('cht');
    const createdAt = new Date().toISOString();
    const effectiveInternalNote = isAdmin ? isInternalNote : false;

    setSending(true);
    try {
      const resp = await fetch(`/api/support/chat/${encodeURIComponent(ticket.id)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          id: msgId,
          createdAt,
          message: cleanText,
          attachments: pendingAttachments,
          targetUserId,
          isInternalNote: effectiveInternalNote,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || 'Gagal mengirim balasan tiket.');
      if (data?.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === data.message.id)
            ? prev
            : [...prev, data.message].sort((a, b) =>
                String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
              )
        );
      }
      if (data?.ticket) {
        onTicketUpdated?.(data.ticket);
      }

      setText('');
      setPendingAttachments([]);
      if (isAdmin && isInternalNote) setIsInternalNote(false);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengirim balasan tiket.');
    } finally {
      setSending(false);
    }
  };

  const handleRateTicket = async (rating: number) => {
    setRatingBusy(true);
    try {
      const headers = await buildAuthHeaders();
      const resp = await fetch(`/api/support/tickets/${encodeURIComponent(ticket.id)}/rate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({ csatRating: rating }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        throw new Error(data?.error || 'Gagal menyimpan penilaian.');
      }
      if (data?.ticket) {
        onTicketUpdated?.(data.ticket);
      }
      onNotify('success', `Terima kasih atas penilaian ${rating}/5 bintang!`);
      await onRefresh?.();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan penilaian.');
    } finally {
      setRatingBusy(false);
    }
  };

  return (
    <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700 space-y-3">
      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <MessageSquare className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
          <span>Diskusi Balasan Tiket ({visibleMessages.length} balasan)</span>
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadMessages()}
            className="inline-flex items-center gap-1 text-[10px] font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
            title="Muat ulang riwayat diskusi tiket"
          >
            <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <span className="font-mono uppercase text-slate-500 dark:text-slate-400">
            Prioritas: {ticket.priority || 'medium'}
          </span>
        </div>
      </div>

      <div
        ref={scrollContainerRef}
        className="bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg p-3 max-h-60 overflow-y-auto space-y-2"
      >
        {initialLoading && visibleMessages.length === 0 ? (
          <p className="text-xs text-slate-400">Memuat riwayat diskusi tiket...</p>
        ) : visibleMessages.length === 0 ? (
          <p className="text-xs text-slate-400">
            {isAdmin
              ? 'Belum ada balasan lanjutan pada tiket ini. Gunakan form di bawah untuk membalas atau menulis catatan internal.'
              : 'Belum ada balasan lanjutan pada tiket ini. Untuk bantuan instan, gunakan tab Live Chat.'}
          </p>
        ) : (
          visibleMessages.map((m) => (
            <div
              key={m.id}
              className={`p-2.5 rounded-lg text-xs ${
                m.isInternalNote
                  ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100'
                  : m.senderRole === 'admin'
                  ? 'bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-slate-900 dark:text-slate-100'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 ml-4'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400 mb-1">
                <span className="font-bold uppercase">
                  {m.isInternalNote
                    ? `Catatan Internal Admin (${m.senderName})`
                    : m.senderRole === 'admin'
                    ? `Admin Support (${m.senderName})`
                    : isAdmin
                    ? `${m.senderName || 'Pengguna'}`
                    : 'Anda'}
                </span>
                <span className="font-mono tabular-nums">
                  {new Date(m.createdAt).toLocaleString('id-ID', { timeStyle: 'short', dateStyle: 'short' })}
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
                        className="block border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden max-w-[160px]"
                      >
                        <img
                          src={att.url}
                          alt={att.name}
                          className="max-h-24 w-auto object-cover"
                        />
                        <span className="block px-1.5 py-0.5 text-[10px] truncate bg-slate-100 dark:bg-slate-800">
                          {att.name}
                        </span>
                      </a>
                    ) : (
                      <a
                        key={att.id}
                        href={att.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-[11px] hover:underline"
                      >
                        <FileText className="w-3 h-3" />
                        <span className="truncate max-w-[140px]">{att.name}</span>
                      </a>
                    )
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <form onSubmit={handleSend} className="space-y-2">
        {isAdmin && (
          <label className="inline-flex items-center gap-2 text-[11px] font-medium text-amber-800 dark:text-amber-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isInternalNote}
              onChange={(e) => setIsInternalNote(e.target.checked)}
            />
            <span>Catatan Internal (Hanya terlihat Admin, tidak dikirim ke pengguna)</span>
          </label>
        )}

        {pendingAttachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {pendingAttachments.map((att) => (
              <span
                key={att.id}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-[11px] text-blue-900 dark:text-blue-200"
              >
                <span className="truncate max-w-[150px]">{att.name}</span>
                <button
                  type="button"
                  onClick={() =>
                    setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))
                  }
                  className="hover:text-red-600 cursor-pointer"
                  aria-label="Hapus lampiran"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="flex gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf,text/plain"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploadingAttachment}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center justify-center px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            title="Lampirkan gambar/PDF (maks 3 MB)"
          >
            <Paperclip className="w-3.5 h-3.5" />
          </button>
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              isAdmin
                ? isInternalNote
                  ? 'Tulis catatan internal tim admin...'
                  : 'Tulis balasan pada tiket ini...'
                : 'Tambahkan balasan pada tiket ini...'
            }
            className="flex-1 px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={sending || (!text.trim() && pendingAttachments.length === 0)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{sending ? 'Mengirim...' : 'Balas Tiket'}</span>
          </button>
        </div>
      </form>

      {!isAdmin && (ticket.status === 'answered' || ticket.status === 'resolved' || ticket.status === 'closed') && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <span className="text-xs text-slate-600 dark:text-slate-300">
            Penilaian Layanan Support (CSAT):
          </span>
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((star) => {
              const active = Number(ticket.csatRating || 0) >= star;
              return (
                <button
                  key={star}
                  type="button"
                  disabled={ratingBusy}
                  onClick={() => void handleRateTicket(star)}
                  className="p-1 cursor-pointer hover:scale-110 transition-transform"
                  title={`Beri ${star} bintang`}
                >
                  <Star
                    className={`w-4 h-4 ${
                      active ? 'text-amber-500 fill-amber-400' : 'text-slate-300 dark:text-slate-600'
                    }`}
                  />
                </button>
              );
            })}
            {ticket.csatRating && (
              <span className="text-xs font-mono font-bold text-amber-600 dark:text-amber-400 ml-1 tabular-nums">
                {ticket.csatRating}/5
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
