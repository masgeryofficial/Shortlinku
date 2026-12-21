import net from 'node:net';
import dns from 'node:dns/promises';

export interface PublicUrlResolverInput {
  reqUrl?: string;
  settingsSiteUrl?: string;
  firebaseStorageBucket?: string;
}

export type ProductionUrlHostType =
  | 'cloud_run'
  | 'custom_domain'
  | 'vercel_testing'
  | 'firebase_storage'
  | 'preview_rejected'
  | 'loopback_rejected'
  | 'invalid_protocol'
  | 'unconfigured';

export interface ProductionUrlVarStatus {
  envName: 'PUBLIC_APP_URL' | 'SITE_URL' | 'EMAIL_ASSET_BASE_URL' | 'SDK_BASE_URL';
  status: 'CONFIGURED' | 'NOT CONFIGURED';
  value: string | null;
  hostType: ProductionUrlHostType;
  reason: string | null;
}

export interface PublicUrlConfigSnapshot {
  productionStatus: 'CONFIGURED' | 'PARTIAL' | 'NOT CONFIGURED';
  productionConfigured: boolean;
  publicAppUrl: string | null;
  siteUrl: string | null;
  emailAssetBaseUrl: string | null;
  sdkBaseUrl: string | null;
  variables: {
    PUBLIC_APP_URL: ProductionUrlVarStatus;
    SITE_URL: ProductionUrlVarStatus;
    EMAIL_ASSET_BASE_URL: ProductionUrlVarStatus;
    SDK_BASE_URL: ProductionUrlVarStatus;
  };
  configuredVars: {
    PUBLIC_APP_URL: boolean;
    SITE_URL: boolean;
    EMAIL_ASSET_BASE_URL: boolean;
    SDK_BASE_URL: boolean;
    APP_URL: boolean;
  };
  firebaseStorage: {
    configured: boolean;
    bucket: string;
    publicEmailAssetsPrefix: string;
  };
  isPreviewOrigin: boolean;
  sdkUsesPublicDomain: boolean;
  emailAssetsUsePublicDomain: boolean;
}

export interface AnonymousAssetProbeResult {
  url: string;
  ok: boolean;
  status: number | null;
  contentType: string;
  redirectedTo: string;
  isPreviewCookieGate: boolean;
  isFirebaseStorage: boolean;
  error: string | null;
}

export function isPlaceholderOrInvalidUrl(raw?: string): boolean {
  const s = String(raw || '').trim();
  const low = s.toLowerCase();
  if (!s || low === 'my_app_url' || low === 'null' || low === 'undefined') return true;
  return !/^https?:\/\//i.test(s);
}

export function isLoopbackHostname(hostname: string): boolean {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  );
}

export function isPreviewProxyHostname(hostname: string): boolean {
  const h = String(hostname || '').trim().toLowerCase();
  return h.startsWith('ais-dev-') || h.startsWith('ais-pre-');
}

export function isTemporaryVercelHostname(hostname: string): boolean {
  const h = String(hostname || '').trim().toLowerCase();
  return Boolean(h && (h === 'vercel.app' || h.endsWith('.vercel.app')));
}

export function resolveVercelDeploymentOrigin(): string {
  const vercelEnv = String(process.env.VERCEL_ENV || '').trim().toLowerCase();
  const candidates =
    vercelEnv === 'production'
      ? [process.env.VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_URL]
      : [process.env.VERCEL_BRANCH_URL, process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL];
  for (const raw of candidates) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    const normalized = normalizeUrlOrigin(/^https?:\/\//i.test(clean) ? clean : `https://${clean}`);
    if (normalized) return normalized;
  }
  return '';
}

export function normalizeUrlOrigin(rawUrl: string): string {
  const clean = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!clean || isPlaceholderOrInvalidUrl(clean)) return '';
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function rewriteAisDevToPre(rawUrl: string): string {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    if (parsed.hostname.toLowerCase().startsWith('ais-dev-')) {
      parsed.protocol = 'https:';
      parsed.hostname = parsed.hostname.replace(/^ais-dev-/i, 'ais-pre-');
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return clean.replace(/\/+$/, '');
  }
}

function classifyProductionHostType(hostname: string): ProductionUrlHostType {
  const h = String(hostname || '').trim().toLowerCase();
  if (h === 'firebasestorage.googleapis.com' || h === 'storage.googleapis.com' || h.endsWith('.storage.googleapis.com')) {
    return 'firebase_storage';
  }
  if (isTemporaryVercelHostname(h)) {
    return 'vercel_testing';
  }
  if (h.endsWith('.a.run.app') || h.endsWith('.run.app')) {
    return 'cloud_run';
  }
  return 'custom_domain';
}

export function inspectProductionUrlVar(
  envName: 'PUBLIC_APP_URL' | 'SITE_URL' | 'EMAIL_ASSET_BASE_URL' | 'SDK_BASE_URL',
  rawValue?: string
): ProductionUrlVarStatus {
  const clean = String(rawValue || '').trim().replace(/\/+$/, '');
  if (!clean || clean.toLowerCase() === 'my_app_url' || clean.toLowerCase() === 'null' || clean.toLowerCase() === 'undefined') {
    return {
      envName,
      status: 'NOT CONFIGURED',
      value: null,
      hostType: 'unconfigured',
      reason: 'Environment variable belum diisi.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    return {
      envName,
      status: 'NOT CONFIGURED',
      value: null,
      hostType: 'invalid_protocol',
      reason: 'Format URL tidak valid (harus diawali https://).',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      envName,
      status: 'NOT CONFIGURED',
      value: null,
      hostType: 'invalid_protocol',
      reason: 'URL Production wajib menggunakan protokol HTTPS.',
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (isPreviewProxyHostname(hostname)) {
    return {
      envName,
      status: 'NOT CONFIGURED',
      value: null,
      hostType: 'preview_rejected',
      reason: 'URL Preview AI Studio (ais-pre / ais-dev) ditolak sebagai URL Production.',
    };
  }

  if (isLoopbackHostname(hostname) || (net.isIP(hostname) && isPrivateOrReservedIp(hostname))) {
    return {
      envName,
      status: 'NOT CONFIGURED',
      value: null,
      hostType: 'loopback_rejected',
      reason: 'Alamat localhost atau IP privat ditolak sebagai URL Production.',
    };
  }

  const hostType = classifyProductionHostType(hostname);
  const cleanPathname = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname.replace(/\/+$/, '') : '';
  const normalizedValue =
    (hostType === 'firebase_storage' || envName === 'EMAIL_ASSET_BASE_URL') && cleanPathname
      ? `${parsed.origin}${cleanPathname}`.replace(/\/+$/, '')
      : parsed.origin.replace(/\/+$/, '');

  return {
    envName,
    status: 'CONFIGURED',
    value: normalizedValue,
    hostType,
    reason: null,
  };
}

export function buildEmailAssetFileUrl(baseUrl: string, assetPathOrFilename: string): string {
  const cleanAsset = String(assetPathOrFilename || '').trim();
  if (!cleanAsset) return '';
  const relPath = cleanAsset.startsWith('/email-assets/')
    ? cleanAsset
    : cleanAsset.startsWith('/')
    ? `/email-assets/${cleanAsset.replace(/^\/+/, '')}`
    : `/email-assets/${cleanAsset}`;
  const rawBase = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!rawBase) return relPath;
  if (rawBase.toLowerCase().endsWith('/email-assets')) {
    return `${rawBase.slice(0, -'/email-assets'.length)}${relPath}`;
  }
  return `${rawBase}${relPath}`;
}

function pickFirstConfiguredProductionOrigin(
  candidates: Array<{ name: 'PUBLIC_APP_URL' | 'SITE_URL' | 'EMAIL_ASSET_BASE_URL' | 'SDK_BASE_URL'; raw: string | undefined }>
): string | null {
  for (const item of candidates) {
    const inspected = inspectProductionUrlVar(item.name, item.raw);
    if (inspected.status === 'CONFIGURED' && inspected.value) {
      return inspected.value;
    }
  }
  return null;
}

function pickFirstValidPublicNonPreviewOrigin(candidates: Array<string | undefined>): string {
  for (const raw of candidates) {
    const origin = normalizeUrlOrigin(String(raw || ''));
    if (!origin) continue;
    try {
      const parsed = new URL(origin);
      if (parsed.protocol !== 'https:') continue;
      if (isLoopbackHostname(parsed.hostname) || isPreviewProxyHostname(parsed.hostname)) continue;
      return origin;
    } catch {
      continue;
    }
  }
  return '';
}

function pickFirstNonLoopbackOrigin(candidates: Array<string | undefined>): string {
  for (const raw of candidates) {
    const origin = normalizeUrlOrigin(String(raw || ''));
    if (!origin) continue;
    try {
      const host = new URL(origin).hostname;
      if (isLoopbackHostname(host)) continue;
      return rewriteAisDevToPre(origin);
    } catch {
      continue;
    }
  }
  return '';
}

export function resolveConfiguredProductionAppUrl(): string {
  return (
    pickFirstConfiguredProductionOrigin([
      { name: 'PUBLIC_APP_URL', raw: process.env.PUBLIC_APP_URL },
      { name: 'SITE_URL', raw: process.env.SITE_URL },
    ]) || ''
  );
}

export function resolveConfiguredProductionEmailAssetBaseUrl(): string {
  return (
    pickFirstConfiguredProductionOrigin([
      { name: 'EMAIL_ASSET_BASE_URL', raw: process.env.EMAIL_ASSET_BASE_URL },
      { name: 'PUBLIC_APP_URL', raw: process.env.PUBLIC_APP_URL },
      { name: 'SITE_URL', raw: process.env.SITE_URL },
    ]) || ''
  );
}

export function resolveConfiguredProductionSdkBaseUrl(): string {
  return (
    pickFirstConfiguredProductionOrigin([
      { name: 'SDK_BASE_URL', raw: process.env.SDK_BASE_URL },
      { name: 'PUBLIC_APP_URL', raw: process.env.PUBLIC_APP_URL },
      { name: 'SITE_URL', raw: process.env.SITE_URL },
    ]) || ''
  );
}

export function resolvePublicAppBaseUrl(input: PublicUrlResolverInput = {}): string {
  const configuredProd = resolveConfiguredProductionAppUrl();
  if (configuredProd) return configuredProd;

  const nonPreview = pickFirstValidPublicNonPreviewOrigin([
    process.env.APP_URL,
    input.settingsSiteUrl,
    input.reqUrl,
    resolveVercelDeploymentOrigin(),
  ]);
  if (nonPreview) return nonPreview;

  // For local/Preview internal handlers only when reqUrl or APP_URL exists (never fabricate a fake domain)
  const runtimeLocal = pickFirstNonLoopbackOrigin([input.reqUrl, process.env.APP_URL, resolveVercelDeploymentOrigin()]);
  if (runtimeLocal) return runtimeLocal;

  const rawReqOrigin = normalizeUrlOrigin(String(input.reqUrl || ''));
  return rawReqOrigin || '';
}

export function resolveEmailAssetBaseUrl(input: PublicUrlResolverInput = {}): string {
  const configuredProd = resolveConfiguredProductionEmailAssetBaseUrl();
  if (configuredProd) return configuredProd;
  return resolvePublicAppBaseUrl(input);
}

export function resolveSdkBaseUrl(input: PublicUrlResolverInput = {}): string {
  const configuredProd = resolveConfiguredProductionSdkBaseUrl();
  if (configuredProd) return configuredProd;

  const nonPreview = pickFirstValidPublicNonPreviewOrigin([
    process.env.APP_URL,
    input.settingsSiteUrl,
    input.reqUrl,
    resolveVercelDeploymentOrigin(),
  ]);
  if (nonPreview) return nonPreview;

  // Same-origin runtime fallback ONLY for active HTTP request handling inside Preview
  const reqFallback = pickFirstNonLoopbackOrigin([input.reqUrl, process.env.APP_URL, resolveVercelDeploymentOrigin()]);
  if (reqFallback) return reqFallback;

  const rawReqOrigin = normalizeUrlOrigin(String(input.reqUrl || ''));
  return rawReqOrigin || '';
}

export function buildPublicUrlConfigSnapshot(input: PublicUrlResolverInput = {}): PublicUrlConfigSnapshot {
  const varPublicAppUrl = inspectProductionUrlVar('PUBLIC_APP_URL', process.env.PUBLIC_APP_URL);
  const varSiteUrl = inspectProductionUrlVar('SITE_URL', process.env.SITE_URL);
  const varEmailAssetBaseUrl = inspectProductionUrlVar('EMAIL_ASSET_BASE_URL', process.env.EMAIL_ASSET_BASE_URL);
  const varSdkBaseUrl = inspectProductionUrlVar('SDK_BASE_URL', process.env.SDK_BASE_URL);

  // Strict Production URLs only (null when NOT CONFIGURED — NEVER fallback to Preview ais-pre / ais-dev or fake domains)
  const publicAppUrl = varPublicAppUrl.value || varSiteUrl.value || null;
  const siteUrl = varSiteUrl.value || null;
  const emailAssetBaseUrl = varEmailAssetBaseUrl.value || publicAppUrl || null;
  // Preview SDK must use its own deployment origin, never the Production SDK URL.
  const isVercelPreview = String(process.env.VERCEL_ENV || '').trim().toLowerCase() === 'preview';
  const previewRuntimeOrigin = isVercelPreview
    ? normalizeUrlOrigin(String(input.reqUrl || '')) || resolveVercelDeploymentOrigin() || null
    : null;
  const sdkBaseUrl = previewRuntimeOrigin || varSdkBaseUrl.value || publicAppUrl || null;

  const configuredCount = [varPublicAppUrl, varSiteUrl, varEmailAssetBaseUrl, varSdkBaseUrl].filter(
    (v) => v.status === 'CONFIGURED'
  ).length;
  const productionStatus: 'CONFIGURED' | 'PARTIAL' | 'NOT CONFIGURED' =
    configuredCount === 4 ? 'CONFIGURED' : configuredCount > 0 ? 'PARTIAL' : 'NOT CONFIGURED';

  const isPreviewOrigin = (() => {
    const candidates = [process.env.APP_URL, input.reqUrl].filter(Boolean);
    return String(process.env.VERCEL_ENV || '').trim().toLowerCase() === 'preview' ||
      candidates.some((u) => {
        try {
          return isPreviewProxyHostname(new URL(String(u)).hostname);
        } catch {
          return false;
        }
      });
  })();

  const bucket = String(input.firebaseStorageBucket || '').trim();

  return {
    productionStatus,
    productionConfigured: configuredCount === 4,
    publicAppUrl,
    siteUrl,
    emailAssetBaseUrl,
    sdkBaseUrl,
    variables: {
      PUBLIC_APP_URL: varPublicAppUrl,
      SITE_URL: varSiteUrl,
      EMAIL_ASSET_BASE_URL: varEmailAssetBaseUrl,
      SDK_BASE_URL: varSdkBaseUrl,
    },
    configuredVars: {
      PUBLIC_APP_URL: varPublicAppUrl.status === 'CONFIGURED',
      SITE_URL: varSiteUrl.status === 'CONFIGURED',
      EMAIL_ASSET_BASE_URL: varEmailAssetBaseUrl.status === 'CONFIGURED',
      SDK_BASE_URL: varSdkBaseUrl.status === 'CONFIGURED',
      APP_URL: Boolean(String(process.env.APP_URL || '').trim()) && !isPlaceholderOrInvalidUrl(process.env.APP_URL),
    },
    firebaseStorage: {
      configured: Boolean(bucket),
      bucket,
      publicEmailAssetsPrefix: 'public-email-assets/',
    },
    isPreviewOrigin,
    sdkUsesPublicDomain: Boolean(sdkBaseUrl),
    emailAssetsUsePublicDomain: Boolean(emailAssetBaseUrl),
  };
}

function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = String(ipRaw || '').trim().toLowerCase();
  if (!ip) return true;
  if (ip.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(ip.slice(7));
  }
  const ipVer = net.isIP(ip);
  if (ipVer === 4) {
    const parts = ip.split('.').map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  if (ipVer === 6) {
    if (ip === '::1' || ip === '::') return true;
    if (ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
    return false;
  }
  return true;
}

export async function probePublicAssetAnonymous(
  rawUrl: string,
  expectedKind: 'image' | 'script' | 'any' = 'any'
): Promise<AnonymousAssetProbeResult> {
  const urlStr = String(rawUrl || '').trim();
  const isFirebaseStorage = /^https:\/\/firebasestorage\.googleapis\.com\//i.test(urlStr);

  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return {
      url: urlStr,
      ok: false,
      status: null,
      contentType: '',
      redirectedTo: '',
      isPreviewCookieGate: false,
      isFirebaseStorage,
      error: 'URL tidak valid.',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      url: urlStr,
      ok: false,
      status: null,
      contentType: '',
      redirectedTo: '',
      isPreviewCookieGate: false,
      isFirebaseStorage,
      error: 'Protokol harus HTTPS atau HTTP.',
    };
  }

  if (isLoopbackHostname(parsed.hostname) || (net.isIP(parsed.hostname) && isPrivateOrReservedIp(parsed.hostname))) {
    return {
      url: urlStr,
      ok: false,
      status: null,
      contentType: '',
      redirectedTo: '',
      isPreviewCookieGate: false,
      isFirebaseStorage,
      error: 'Alamat loopback atau jaringan privat diblokir.',
    };
  }

  try {
    const resolvedAddrs: Array<{ address: string; family: number }> = await dns.lookup(parsed.hostname, { all: true }).catch(() => []);
    if (resolvedAddrs.some((entry) => isPrivateOrReservedIp(entry.address))) {
      return {
        url: urlStr,
        ok: false,
        status: null,
        contentType: '',
        redirectedTo: '',
        isPreviewCookieGate: false,
        isFirebaseStorage,
        error: 'Hostname mengarah ke IP privat/internal.',
      };
    }

    const resp = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'GoogleImageProxy Shortlinku-Verifier/1.0',
        Accept: expectedKind === 'image' ? 'image/*,*/*;q=0.8' : expectedKind === 'script' ? 'application/javascript,text/javascript,*/*;q=0.8' : '*/*',
      },
      signal: AbortSignal.timeout(7500),
    });

    const contentType = String(resp.headers.get('content-type') || '').toLowerCase();
    const location = String(resp.headers.get('location') || '');
    const isPreviewCookieGate =
      (resp.status >= 300 && resp.status < 400 && location.includes('__cookie_check')) ||
      contentType.includes('text/html');

    let ok = resp.status === 200;
    if (ok && expectedKind === 'image') {
      ok = contentType.startsWith('image/');
    } else if (ok && expectedKind === 'script') {
      ok = contentType.includes('javascript') || contentType.includes('ecmascript');
    }

    try {
      await resp.body?.cancel();
    } catch {
      // ignore
    }

    return {
      url: parsed.toString(),
      ok,
      status: resp.status,
      contentType,
      redirectedTo: location,
      isPreviewCookieGate,
      isFirebaseStorage,
      error: ok
        ? null
        : isPreviewCookieGate
        ? `Diblokir oleh proxy cookie Preview (HTTP ${resp.status}${location ? ` -> ${location.split('?')[0]}` : ''})`
        : `HTTP ${resp.status}${contentType ? ` (${contentType})` : ''}`,
    };
  } catch (err: any) {
    return {
      url: parsed.toString(),
      ok: false,
      status: null,
      contentType: '',
      redirectedTo: '',
      isPreviewCookieGate: false,
      isFirebaseStorage,
      error: err?.message || 'Gagal menghubungi URL publik.',
    };
  }
}
