import { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './firebase';

export interface RealtimeEventPayload {
  type: string;
  data?: any;
  ts?: string;
}

export function useRealtimeSocket(
  channel: 'user' | 'admin' | 'public',
  onEvent?: (evt: RealtimeEventPayload) => void
) {
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<RealtimeEventPayload | null>(null);
  const [authUid, setAuthUid] = useState<string>(() => auth.currentUser?.uid || '');
  const [adminTokenVersion, setAdminTokenVersion] = useState(0);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUid(user?.uid || '');
    });
    const bumpAdmin = () => setAdminTokenVersion((v) => v + 1);
    window.addEventListener('storage', bumpAdmin);
    window.addEventListener('shortlinku:admin-session-changed', bumpAdmin);
    return () => {
      unsub();
      window.removeEventListener('storage', bumpAdmin);
      window.removeEventListener('shortlinku:admin-session-changed', bumpAdmin);
    };
  }, []);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let closed = false;
    let reconnectTimer: number | null = null;

    const connect = async () => {
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
        const params = new URLSearchParams({ channel });
        if (token) params.set('token', token);
        if (channel === 'admin') {
          try {
            const rawSession =
              sessionStorage.getItem('shortlinku_admin_session') ||
              localStorage.getItem('shortlinku_admin_session');
            if (rawSession) {
              const parsedSession = JSON.parse(rawSession);
              if (parsedSession?.token) {
                params.set('adminToken', String(parsedSession.token));
              }
            }
          } catch {
            // ignore storage parse error
          }
        }
        const url = `${proto}//${window.location.host}/ws?${params.toString()}`;
        ws = new WebSocket(url);

        ws.onopen = () => {
          if (!closed) setConnected(true);
        };
        ws.onmessage = (msg) => {
          try {
            const parsed = JSON.parse(String(msg.data)) as RealtimeEventPayload;
            if (!closed) {
              setLastEvent(parsed);
              onEventRef.current?.(parsed);
            }
          } catch {
            // ignore non-json ping
          }
        };
        ws.onclose = () => {
          if (!closed) {
            setConnected(false);
            reconnectTimer = window.setTimeout(connect, 4000);
          }
        };
        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 5000);
        }
      }
    };

    void connect();

    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  }, [channel, authUid, adminTokenVersion]);

  return { connected, lastEvent };
}
