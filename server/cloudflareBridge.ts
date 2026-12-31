/**
 * Safe Vercel/Origin -> Cloudflare Worker bridge.
 * Enforces HTTPS-only validated URLs, blocks self-loops and staging->production
 * cross-talk, prevents redirect following, retries idempotent/transient errors
 * once, and fails softly so Cloudflare outages never break primary Vercel hosting.
 */

export interface CloudflareBridgeEnv {
  CLOUDFLARE_WORKER_URL?: string;
  REALTIME_INTERNAL_SECRET?: string;
  APP_RUNTIME_ENV?: string;
  SHORTLINKU_DEPLOYMENT_MODE?: string;
  VERCEL_URL?: string;
  VERCEL_PROJECT_PRODUCTION_URL?: string;
  PUBLIC_APP_URL?: string;
}

export interface ResolvedWorkerUrlResult {
  ok: true;
  baseUrl: string;
  origin: string;
  hostname: string;
}

export interface ResolvedWorkerUrlError {
  ok: false;
  skipped?: boolean;
  error: string;
}

export interface BroadcastInput {
  target: string;
  type: string;
  data?: Record<string, unknown>;
}

export interface BroadcastResult {
  ok: boolean;
  skipped?: boolean;
  status?: number;
  attempts: number;
  error?: string;
}

export interface WorkerHealthProbeResult {
  configured: boolean;
  reachable: boolean;
  status?: number;
  environment?: string;
  deploymentMode?: string;
  realtimeConfigured?: boolean;
  databaseConfigured?: boolean;
  firebaseConfigured?: boolean;
  corsConfigured?: boolean;
  wsOriginCheckConfigured?: boolean;
  originProxyConfigured?: boolean;
  emailDryRun?: boolean;
  error?: string;
}

const BLOCKED_HOSTNAME_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.home.arpa',
  '.nip.io',
  '.sslip.io',
  '.xip.io',
];

function isIpLiteral(hostname: string): boolean {
  const clean = hostname.replace(/^\[|\]$/g, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) return true;
  if (clean.includes(':')) return true;
  return false;
}

function isStagingOrPreviewEnv(env: CloudflareBridgeEnv): boolean {
  const appEnv = String(env.APP_RUNTIME_ENV || '').trim().toLowerCase();
  const mode = String(env.SHORTLINKU_DEPLOYMENT_MODE || '').trim().toLowerCase();
  return appEnv === 'staging' || mode.includes('staging') || mode.includes('preview');
}

function isProductionWorkerHostname(hostname: string): boolean {
  const clean = hostname.toLowerCase();
  return /^shortlinku-worker\.[^.]+\.workers\.dev$/.test(clean);
}

function collectSelfHostnames(env: CloudflareBridgeEnv): Set<string> {
  const out = new Set<string>(['getshortlinku.vercel.app']);
  const candidates = [env.VERCEL_URL, env.VERCEL_PROJECT_PRODUCTION_URL, env.PUBLIC_APP_URL];
  for (const raw of candidates) {
    const clean = String(raw || '').trim();
    if (!clean || clean === 'MY_APP_URL') continue;
    try {
      const u = new URL(/^https?:\/\//i.test(clean) ? clean : `https://${clean}`);
      out.add(u.hostname.toLowerCase());
    } catch {
      // ignore invalid host values
    }
  }
  return out;
}

export function resolveCloudflareWorkerUrl(
  env: CloudflareBridgeEnv = process.env,
): ResolvedWorkerUrlResult | ResolvedWorkerUrlError {
  const raw = String(env.CLOUDFLARE_WORKER_URL || '').trim();
  if (!raw) {
    return { ok: false, skipped: true, error: 'CLOUDFLARE_WORKER_URL is not configured' };
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, error: 'CLOUDFLARE_WORKER_URL is not a valid URL' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'CLOUDFLARE_WORKER_URL must use HTTPS' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'CLOUDFLARE_WORKER_URL must not contain credentials' };
  }
  if (parsed.port && parsed.port !== '443') {
    return { ok: false, error: 'CLOUDFLARE_WORKER_URL must use standard HTTPS port 443' };
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !host ||
    !host.includes('.') ||
    isIpLiteral(host) ||
    host === 'localhost' ||
    host === 'metadata.google.internal' ||
    BLOCKED_HOSTNAME_SUFFIXES.some((s) => host.endsWith(s))
  ) {
    return { ok: false, error: 'CLOUDFLARE_WORKER_URL hostname is blocked' };
  }

  if (collectSelfHostnames(env).has(host)) {
    return { ok: false, error: 'CLOUDFLARE_WORKER_URL cannot point back to Vercel origin host' };
  }

  if (isStagingOrPreviewEnv(env) && isProductionWorkerHostname(host)) {
    return {
      ok: false,
      error: 'Staging/Preview runtime cannot target the production Cloudflare Worker hostname',
    };
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return {
    ok: true,
    baseUrl: `${parsed.origin}${cleanPath}`,
    origin: parsed.origin,
    hostname: host,
  };
}

function isRetryableStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

export async function sendCloudflareRealtimeBroadcast(
  input: BroadcastInput,
  env: CloudflareBridgeEnv = process.env,
  timeoutMs = 2500,
): Promise<BroadcastResult> {
  const resolved = resolveCloudflareWorkerUrl(env);
  if (!resolved.ok) {
    return { ok: false, skipped: resolved.skipped, attempts: 0, error: resolved.error };
  }

  const internalSecret = String(env.REALTIME_INTERNAL_SECRET || '').trim();
  if (!internalSecret) {
    return {
      ok: false,
      skipped: true,
      attempts: 0,
      error: 'REALTIME_INTERNAL_SECRET is not configured',
    };
  }

  const endpoint = `${resolved.baseUrl}/internal/realtime/broadcast`;
  const maxAttempts = 2;
  let lastError = 'Cloudflare broadcast failed';
  let lastStatus: number | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sl-internal-secret': internalSecret,
          'x-sl-proxy-hop': 'vercel-origin',
        },
        body: JSON.stringify({
          target: input.target,
          type: input.type,
          data: input.data || {},
        }),
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
      lastStatus = resp.status;

      if (resp.status >= 300 && resp.status < 400) {
        return {
          ok: false,
          status: resp.status,
          attempts: attempt,
          error: 'Cloudflare Worker redirect blocked',
        };
      }

      if (resp.ok) {
        return { ok: true, status: resp.status, attempts: attempt };
      }

      lastError = `Cloudflare Worker returned HTTP ${resp.status}`;
      if (!isRetryableStatus(resp.status)) {
        return { ok: false, status: resp.status, attempts: attempt, error: lastError };
      }
    } catch (err: unknown) {
      lastError = err instanceof Error ? err.message : 'Network error reaching Cloudflare Worker';
    }
  }

  return { ok: false, status: lastStatus, attempts: maxAttempts, error: lastError };
}

export async function probeCloudflareWorkerHealth(
  env: CloudflareBridgeEnv = process.env,
  timeoutMs = 3000,
): Promise<WorkerHealthProbeResult> {
  const resolved = resolveCloudflareWorkerUrl(env);
  if (!resolved.ok) {
    return {
      configured: !resolved.skipped,
      reachable: false,
      error: resolved.error,
    };
  }

  try {
    const resp = await fetch(`${resolved.baseUrl}/healthz`, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        'x-sl-proxy-hop': 'vercel-origin',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (resp.status >= 300 && resp.status < 400) {
      return {
        configured: true,
        reachable: false,
        status: resp.status,
        error: 'Cloudflare Worker redirect blocked',
      };
    }

    if (!resp.ok) {
      return {
        configured: true,
        reachable: false,
        status: resp.status,
        error: `Cloudflare Worker /healthz returned HTTP ${resp.status}`,
      };
    }

    const body = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || body.service !== 'shortlinku-cloudflare-worker') {
      return {
        configured: true,
        reachable: false,
        status: resp.status,
        error: 'Unexpected response from Cloudflare Worker /healthz',
      };
    }

    return {
      configured: true,
      reachable: true,
      status: resp.status,
      environment: typeof body.environment === 'string' ? body.environment : undefined,
      deploymentMode: typeof body.deploymentMode === 'string' ? body.deploymentMode : undefined,
      realtimeConfigured: Boolean(body.realtimeConfigured),
      databaseConfigured: Boolean(body.databaseConfigured),
      firebaseConfigured: Boolean(body.firebaseConfigured),
      corsConfigured: Boolean(body.corsConfigured),
      wsOriginCheckConfigured: Boolean(body.wsOriginCheckConfigured),
      originProxyConfigured: Boolean(body.originProxyConfigured),
      emailDryRun: typeof body.emailDryRun === 'boolean' ? body.emailDryRun : undefined,
    };
  } catch (err: unknown) {
    return {
      configured: true,
      reachable: false,
      error: err instanceof Error ? err.message : 'Unable to reach Cloudflare Worker /healthz',
    };
  }
}
