import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './firebase';

export interface RealtimeEventPayload {
  type: string;
  data?: any;
  ts?: string;
}

import { resolveRealtimeWsUrl, type ResolveRealtimeWsOptions } from './realtimeWsUrl';
export { resolveRealtimeWsUrl, type ResolveRealtimeWsOptions };

function readLocalAuthSession(): { uid?: string; token?: string } | null {
  try {
    const raw = sessionStorage.getItem('shortlinku_local_auth_session');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.token ? parsed : null;
  } catch {
    return null;
  }
}

export function useRealtimeSocket(
  channel: 'user' | 'admin' | 'public',
  onEvent?: (evt: RealtimeEventPayload) => void
) {
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<RealtimeEventPayload | null>(null);
  const [authUid, setAuthUid] = useState<string>(() => auth.currentUser?.uid || readLocalAuthSession()?.uid || '');
  const [adminTokenVersion, setAdminTokenVersion] = useState(0);
  const onEventRef = useRef(onEvent);
  const wsRef = useRef<WebSocket | null>(null);
  onEventRef.current = onEvent;

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUid(user?.uid || readLocalAuthSession()?.uid || '');
    });
    const bumpSession = () => {
      setAuthUid(auth.currentUser?.uid || readLocalAuthSession()?.uid || '');
      setAdminTokenVersion((v) => v + 1);
    };
    window.addEventListener('storage', bumpSession);
    window.addEventListener('shortlinku:admin-session-changed', bumpSession);
    window.addEventListener('shortlinku:local-session-changed', bumpSession);
    return () => {
      unsub();
      window.removeEventListener('storage', bumpSession);
      window.removeEventListener('shortlinku:admin-session-changed', bumpSession);
      window.removeEventListener('shortlinku:local-session-changed', bumpSession);
    };
  }, []);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let closed = false;
    let reconnectTimer: number | null = null;
    let consecutiveFailures = 0;

    const connect = async () => {
      if (closed || consecutiveFailures >= 2) return;
      try {
        const token =
          (auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '') ||
          readLocalAuthSession()?.token ||
          '';
        const params = new URLSearchParams({ channel });
        if (token) params.set('token', token);
        if (channel === 'admin') {
          try {
            const rawSession = sessionStorage.getItem('shortlinku_admin_session');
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
        const url = resolveRealtimeWsUrl(params);
        if (!url) {
          if (!closed) setConnected(false);
          return;
        }
        ws = new WebSocket(url);
        wsRef.current = ws;

        let openedOnce = false;
        ws.onopen = () => {
          openedOnce = true;
          consecutiveFailures = 0;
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
          if (wsRef.current === ws) wsRef.current = null;
          if (!closed) {
            setConnected(false);
            if (!openedOnce) consecutiveFailures += 1;
            if (consecutiveFailures < 2) {
              reconnectTimer = window.setTimeout(connect, openedOnce ? 4000 : 6000);
            }
          }
        };
        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        consecutiveFailures += 1;
        if (!closed && consecutiveFailures < 2) {
          reconnectTimer = window.setTimeout(connect, 6000);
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
      if (wsRef.current === ws) wsRef.current = null;
    };
  }, [channel, authUid, adminTokenVersion]);

  const sendEvent = useCallback((type: string, data?: any) => {
    try {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type, data, ts: new Date().toISOString() }));
        return true;
      }
    } catch {
      // ignore send error
    }
    return false;
  }, []);

  return { connected, lastEvent, sendEvent };
}
