export interface ResolveRealtimeWsOptions {
  configuredWsUrl?: string;
  configuredWorkerUrl?: string;
  runtimeEnv?: string;
  locationProtocol?: string;
  locationHost?: string;
  locationHostname?: string;
}

function isProductionWorkerHostname(hostname: string): boolean {
  return /^shortlinku-worker\.[^.]+\.workers\.dev$/.test(hostname.toLowerCase());
}

function isLoopbackHost(hostname: string): boolean {
  const clean = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return clean === 'localhost' || clean === '127.0.0.1' || clean === '::1';
}

export function resolveRealtimeWsUrl(
  params: URLSearchParams,
  options?: ResolveRealtimeWsOptions
): string | null {
  const viteEnv = (typeof import.meta !== 'undefined' && (import.meta as any).env) || {};
  const rawWsUrl = String(options?.configuredWsUrl ?? viteEnv.VITE_REALTIME_WS_URL ?? '').trim();
  const rawWorkerUrl = String(options?.configuredWorkerUrl ?? viteEnv.VITE_CLOUDFLARE_WORKER_URL ?? '').trim();
  const runtimeEnv = String(options?.runtimeEnv ?? viteEnv.VITE_APP_RUNTIME_ENV ?? '').trim().toLowerCase();
  const isStagingOrPreview = runtimeEnv === 'staging' || runtimeEnv.includes('preview');

  const explicitTarget = rawWsUrl || rawWorkerUrl;
  if (explicitTarget) {
    let parsed: URL;
    try {
      parsed = new URL(explicitTarget);
    } catch {
      return null;
    }

    if (parsed.username || parsed.password) return null;

    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    const loopback = isLoopbackHost(host);
    if (isStagingOrPreview && isProductionWorkerHostname(host)) {
      return null;
    }

    let wsProto: 'wss:' | 'ws:' | null = null;
    if (parsed.protocol === 'wss:' || parsed.protocol === 'https:') {
      wsProto = 'wss:';
    } else if ((parsed.protocol === 'ws:' || parsed.protocol === 'http:') && loopback && !isStagingOrPreview) {
      wsProto = 'ws:';
    }
    if (!wsProto) return null;

    if (parsed.port && !loopback) {
      const isDefaultPort =
        (wsProto === 'wss:' && parsed.port === '443') ||
        (wsProto === 'ws:' && parsed.port === '80');
      if (!isDefaultPort) return null;
    }

    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    const wsPath = rawWsUrl && cleanPath && cleanPath !== '/'
      ? (cleanPath.endsWith('/ws') ? cleanPath : `${cleanPath}/ws`)
      : '/ws';
    return `${wsProto}//${parsed.host}${wsPath}?${params.toString()}`;
  }

  const locHostname = String(
    options?.locationHostname ?? (typeof window !== 'undefined' ? window.location.hostname : '')
  )
    .trim()
    .toLowerCase();
  const locHost = String(
    options?.locationHost ?? (typeof window !== 'undefined' ? window.location.host : '')
  ).trim();
  const locProto = String(
    options?.locationProtocol ?? (typeof window !== 'undefined' ? window.location.protocol : 'https:')
  ).trim();

  if (!locHost || locHostname.endsWith('.vercel.app')) {
    return null;
  }

  const proto = locProto === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${locHost}/ws?${params.toString()}`;
}
