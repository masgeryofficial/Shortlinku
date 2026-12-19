import { auth } from './firebase';

const LOCAL_AUTH_SESSION_KEY = 'shortlinku_local_auth_session';

export class ResilientHttpError extends Error {
  status: number;
  code?: string;
  isSessionExpired: boolean;
  attempts: number;

  constructor(
    message: string,
    opts: {
      status: number;
      code?: string;
      isSessionExpired?: boolean;
      attempts?: number;
    }
  ) {
    super(message);
    this.name = 'ResilientHttpError';
    this.status = opts.status;
    this.code = opts.code;
    this.isSessionExpired = Boolean(opts.isSessionExpired);
    this.attempts = opts.attempts ?? 1;
  }
}

export function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (typeof err === 'object' && (err as any).name === 'AbortError') return true;
  return false;
}

export async function resolveClientAuthToken(forceRefresh = false): Promise<string> {
  try {
    if (typeof auth.authStateReady === 'function') {
      await auth.authStateReady().catch(() => {});
    }
    if (auth.currentUser) {
      const fbToken = await auth.currentUser.getIdToken(forceRefresh).catch(() => '');
      if (fbToken) return fbToken;
    }
  } catch {
    // Ignore Firebase SDK lookup errors and fall back to local session
  }

  if (typeof sessionStorage !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(LOCAL_AUTH_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.token) return String(parsed.token);
      }
    } catch {
      // Ignore storage parse errors
    }
  }

  return '';
}

function createAbortError(): DOMException {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const err: any = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  if (signal?.aborted) return Promise.reject(createAbortError());

  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(createAbortError());
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(createAbortError());

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

export interface ResilientFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: BodyInit | null;
  signal?: AbortSignal;
  cache?: RequestCache;
  /** Default true for GET requests; deduplicates concurrent identical requests. */
  dedupe?: boolean;
  dedupeKey?: string;
  /** Max retries after initial attempt for transient network/5xx errors. Capped at 2. */
  maxRetries?: number;
  retryDelaysMs?: number[];
  /** Automatically resolve and attach Bearer token + try single silent refresh on 401. */
  withUserAuth?: boolean;
  /** Friendly fallback error text if server omits `error`. */
  fallbackErrorMessage?: string;
}

const inFlightRequests = new Map<string, Promise<any>>();

export async function resilientFetchJson<T = any>(
  url: string,
  options: ResilientFetchOptions = {}
): Promise<T> {
  if (options.signal?.aborted) {
    throw createAbortError();
  }

  const method = String(options.method || 'GET').toUpperCase();
  const shouldDedupe = options.dedupe ?? method === 'GET';
  const effectiveMaxRetries = Math.max(
    0,
    Math.min(2, options.maxRetries ?? (method === 'GET' ? 2 : 0))
  );
  const delays = options.retryDelaysMs || [350, 900];
  const fallbackMsg = options.fallbackErrorMessage || 'Gagal memuat data dari server.';

  const dedupeKey = shouldDedupe
    ? options.dedupeKey || `${method}:${url}:${options.withUserAuth ? 'auth' : 'pub'}`
    : '';

  if (shouldDedupe && dedupeKey) {
    const existing = inFlightRequests.get(dedupeKey);
    if (existing) {
      return raceWithAbort(existing as Promise<T>, options.signal);
    }
  }

  const execute = async (): Promise<T> => {
    let attempts = 0;
    let didRefreshToken = false;

    let authHeader = options.headers?.Authorization || options.headers?.authorization || '';
    if (options.withUserAuth && !authHeader) {
      const token = await resolveClientAuthToken(false);
      if (!token) {
        throw new ResilientHttpError(
          'Sesi Anda telah berakhir atau belum terautentikasi. Silakan masuk ulang atau coba lagi.',
          { status: 401, code: 'SESSION_EXPIRED', isSessionExpired: true, attempts: 0 }
        );
      }
      authHeader = `Bearer ${token}`;
    }

    while (true) {
      attempts += 1;
      const reqHeaders: Record<string, string> = { ...(options.headers || {}) };
      if (authHeader) {
        reqHeaders.Authorization = authHeader;
      }

      try {
        const resp = await fetch(url, {
          method,
          headers: reqHeaders,
          body: options.body,
          cache: options.cache ?? 'no-store',
          // When deduplicating, let the shared request finish for any other waiter;
          // caller cancellation is handled by raceWithAbort below.
          signal: shouldDedupe ? undefined : options.signal,
        });

        const payload = await resp.json().catch(() => null);

        if (resp.ok) {
          return payload as T;
        }

        if (resp.status === 401) {
          // Allow at most 1 silent Firebase token refresh before stopping permanently.
          if (options.withUserAuth && !didRefreshToken && auth.currentUser) {
            didRefreshToken = true;
            const refreshed = await resolveClientAuthToken(true);
            if (refreshed) {
              authHeader = `Bearer ${refreshed}`;
              continue;
            }
          }
          throw new ResilientHttpError(
            payload?.error ||
              'Sesi login Anda telah kedaluwarsa. Silakan masuk ulang atau klik Coba Lagi.',
            {
              status: 401,
              code: payload?.code || 'SESSION_EXPIRED',
              isSessionExpired: true,
              attempts,
            }
          );
        }

        const retryIndex = attempts - 1;
        if (isRetryableStatus(resp.status) && retryIndex < effectiveMaxRetries) {
          await waitWithAbort(
            delays[retryIndex] ?? 900,
            shouldDedupe ? undefined : options.signal
          );
          continue;
        }

        throw new ResilientHttpError(payload?.error || fallbackMsg, {
          status: resp.status,
          code: payload?.code,
          isSessionExpired: false,
          attempts,
        });
      } catch (err: any) {
        if (isAbortError(err)) throw err;
        if (err instanceof ResilientHttpError) throw err;

        // Network / fetch failure -> transient retry up to effectiveMaxRetries
        const retryIndex = attempts - 1;
        if (retryIndex < effectiveMaxRetries) {
          await waitWithAbort(
            delays[retryIndex] ?? 900,
            shouldDedupe ? undefined : options.signal
          );
          continue;
        }

        throw new ResilientHttpError(err?.message || fallbackMsg, {
          status: 0,
          code: 'NETWORK_ERROR',
          isSessionExpired: false,
          attempts,
        });
      }
    }
  };

  const promise = execute();

  if (shouldDedupe && dedupeKey) {
    inFlightRequests.set(dedupeKey, promise);
    const cleanup = () => {
      if (inFlightRequests.get(dedupeKey) === promise) {
        inFlightRequests.delete(dedupeKey);
      }
    };
    promise.then(cleanup, cleanup);
  }

  return raceWithAbort(promise, options.signal);
}
