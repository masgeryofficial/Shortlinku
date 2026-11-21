import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MessageSquare, RefreshCw, Send, Star } from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, doc, onSnapshot, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { generateId } from '../lib/defaults';
import { LiveChatMessage, SupportTicket } from '../types';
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
    const raw =
      sessionStorage.getItem('shortlinku_admin_session') ||
      localStorage.getItem('shortlinku_admin_session');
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
  isFirebaseAdmin = false,
  adminToken,
  onRefresh,
  onTicketUpdated,
  onNotify,
}: SupportLiveChatPanelProps) {
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [text, setText] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [sending, setSending] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [authReadyUid, setAuthReadyUid] = useState<string>(() => auth.currentUser?.uid || '');
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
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
        // fallback to adminToken if present
      }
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

  // Real-time Firestore onSnapshot listener on support_tickets/{ticketId}/messages
  useEffect(() => {
    if (!ticket.id || !authReadyUid) return;
    if (isAdmin && !isFirebaseAdmin) return;

    const msgCol = collection(db, 'support_tickets', ticket.id, 'messages');
    const q = isAdmin ? msgCol : query(msgCol, where('isInternalNote', '==', false));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const fsMessages = snap.docs.map((d) => d.data() as LiveChatMessage);
        if (fsMessages.length === 0) return;
        hasLoadedRef.current = true;
        setInitialLoading(false);
        setMessages((prev) => {
          const map = new Map<string, LiveChatMessage>();
          for (const m of prev) {
            if (m?.id) map.set(m.id, m);
          }
          for (const m of fsMessages) {
            if (m?.id) map.set(m.id, m);
          }
          return Array.from(map.values()).sort((a, b) =>
            String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
          );
        });
      },
      (err) => {
        console.warn('Firestore live chat listener fallback:', err?.code || err?.message || err);
      }
    );

    return () => unsub();
  }, [ticket.id, authReadyUid, isAdmin, isFirebaseAdmin]);

  // Background polling every 8s while visible to guarantee delivery even if a WebSocket event is missed
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadMessages({ silent: true });
      }
    }, 8000);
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

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanText = text.trim();
    if (!cleanText) return;
    const headers = await buildAuthHeaders();
    if (!headers.Authorization && !headers['x-admin-token']) {
      onNotify('error', 'Sesi autentikasi tidak ditemukan.');
      return;
    }
    const msgId = generateId('cht');
    const createdAt = new Date().toISOString();
    const canMirrorFirestore = Boolean(
      auth.currentUser?.emailVerified && (!isAdmin || isFirebaseAdmin)
    );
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
          targetUserId,
          isInternalNote: effectiveInternalNote,
          skipFirestoreMirror: canMirrorFirestore,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || 'Gagal mengirim pesan.');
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

      if (canMirrorFirestore && auth.currentUser) {
        const senderDisplay = String(
          data?.message?.senderName ||
            auth.currentUser.displayName ||
            auth.currentUser.email?.split('@')[0] ||
            (isAdmin ? 'Admin Support' : 'Pengguna')
        ).slice(0, 120);
        const fsMsg: LiveChatMessage = {
          id: data?.message?.id || msgId,
          ticketId: ticket.id,
          roomId: String(data?.message?.roomId || `ticket:${ticket.id}`).slice(0, 160),
          senderId: auth.currentUser.uid,
          senderName: senderDisplay || (isAdmin ? 'Admin Support' : 'Pengguna'),
          senderRole: isAdmin ? 'admin' : 'user',
          message: cleanText.slice(0, 2000),
          isInternalNote: effectiveInternalNote,
          createdAt: data?.message?.createdAt || createdAt,
        };
        void setDoc(doc(db, 'support_tickets', ticket.id, 'messages', fsMsg.id), fsMsg).catch(
          () => {}
        );
        if (!effectiveInternalNote) {
          const ticketPatch: Record<string, any> = {
            lastChatMessage: cleanText.slice(0, 200),
            lastChatRole: isAdmin ? 'admin' : 'user',
            lastChatAt: fsMsg.createdAt,
            hasUnreadUserReply: !isAdmin,
            updatedAt: fsMsg.createdAt,
          };
          if (isAdmin && ticket.status === 'open') {
            ticketPatch.status = 'answered';
          }
          void updateDoc(doc(db, 'support_tickets', ticket.id), ticketPatch).catch(() => {});
        }
      }

      setText('');
      if (isAdmin && isInternalNote) setIsInternalNote(false);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengirim pesan chat.');
    } finally {
      setSending(false);
    }
  };

  const handleRateTicket = async (rating: number) => {
    setRatingBusy(true);
    try {
      await updateDoc(doc(db, 'support_tickets', ticket.id), {
        csatRating: rating,
        updatedAt: new Date().toISOString(),
      });
      onNotify('success', `Terima kasih atas penilaian ${rating}/5 bintang!`);
      await onRefresh?.();
    } catch {
      onNotify('error', 'Gagal menyimpan penilaian.');
    } finally {
      setRatingBusy(false);
    }
  };

  return (
    <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700 space-y-3">
      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <MessageSquare className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
          <span>Live Chat Dukungan ({visibleMessages.length} pesan)</span>
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadMessages()}
            className="inline-flex items-center gap-1 text-[10px] font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
            title="Muat ulang percakapan"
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
          <p className="text-xs text-slate-400">Memuat riwayat chat...</p>
        ) : visibleMessages.length === 0 ? (
          <p className="text-xs text-slate-400">
            {isAdmin
              ? 'Belum ada pesan live chat masuk pada tiket ini. Anda dapat memulai percakapan dengan pengguna di bawah.'
              : 'Belum ada pesan live chat. Tulis pesan di bawah untuk berkomunikasi langsung dengan Admin.'}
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
              <p className="whitespace-pre-wrap">{m.message}</p>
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
        <div className="flex gap-2">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              isAdmin
                ? isInternalNote
                  ? 'Tulis catatan internal tim admin...'
                  : 'Tulis balasan live chat ke pengguna...'
                : 'Tulis balasan langsung ke tim Support...'
            }
            className="flex-1 px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs bg-white dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{sending ? 'Mengirim...' : 'Kirim'}</span>
          </button>
        </div>
      </form>

      {!isAdmin && (ticket.status === 'answered' || ticket.status === 'closed') && (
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
