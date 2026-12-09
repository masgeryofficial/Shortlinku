import { auth } from './firebase';
import firebaseConfig from '../../firebase-applet-config.json';

export interface DiagnosticCheckItem {
  key: string;
  label: string;
  ok: boolean;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface SdkDiagnosticLogLine {
  step: string;
  level: 'info' | 'success' | 'warn' | 'error';
  message: string;
  ts: string;
  meta?: unknown;
}

export interface AdSdkDiagnosticResult {
  ok: boolean;
  targetHost: string;
  unitId: string | null;
  corsScriptOk: boolean;
  corsServeOk: boolean;
  pingOk: boolean;
  impressionCaptured: boolean;
  clickCallbackReady: boolean;
  checks: DiagnosticCheckItem[];
  recentErrors: Array<{
    id: string;
    unitId: string;
    code: string;
    message: string;
    origin?: string;
    createdAt: string;
  }>;
  logs: SdkDiagnosticLogLine[];
  checkedAt: string;
}

declare global {
  interface Window {
    __shortlinkuSdkHooks?: {
      onStep?: (entry: { phase: string; detail: unknown; ts: string }) => void;
      onRender?: (payload: { unitId: string; ad: any }) => void;
      onUnfilled?: (payload: { unitId: string; reason: string; response: any }) => void;
      onImpression?: (payload: { unitId: string; campaignId: string; result: any }) => void;
      onClick?: (payload: { unitId: string; campaignId: string; clickTrackUrl: string }) => void;
    };
    ShortlinkuAdNetwork?: {
      version: string;
      origin: string;
      scan: () => void;
      logs: Array<{ phase: string; detail: unknown; ts: string }>;
      ping: (unitId?: string) => Promise<any>;
    };
  }
}

export interface ProductionUrlVarStatus {
  envName: 'PUBLIC_APP_URL' | 'SITE_URL' | 'EMAIL_ASSET_BASE_URL' | 'SDK_BASE_URL';
  status: 'CONFIGURED' | 'NOT CONFIGURED';
  value: string | null;
  hostType: string;
  reason: string | null;
}

export interface PublicRuntimeConfig {
  productionStatus: 'CONFIGURED' | 'PARTIAL' | 'NOT CONFIGURED';
  productionConfigured: boolean;
  publicAppUrl: string | null;
  siteUrl: string | null;
  emailAssetBaseUrl: string | null;
  sdkBaseUrl: string | null;
  variables?: {
    PUBLIC_APP_URL: ProductionUrlVarStatus;
    SITE_URL: ProductionUrlVarStatus;
    EMAIL_ASSET_BASE_URL: ProductionUrlVarStatus;
    SDK_BASE_URL: ProductionUrlVarStatus;
  };
  firebaseStorage?: {
    configured: boolean;
    bucket: string;
    publicEmailAssetsPrefix: string;
  };
  isPreviewOrigin: boolean;
  sdkUsesPublicDomain: boolean;
  emailAssetsUsePublicDomain: boolean;
}

let cachedPublicRuntimeConfig: PublicRuntimeConfig | null = null;

export async function loadPublicRuntimeConfig(forceRefresh = false) {
  if (cachedPublicRuntimeConfig && !forceRefresh) {
    return cachedPublicRuntimeConfig;
  }
  try {
    const resp = await fetch('/api/public/runtime-config', { cache: 'no-store' });
    const data = await resp.json().catch(() => null);
    if (resp.ok && data && typeof data.productionStatus === 'string') {
      cachedPublicRuntimeConfig = {
        productionStatus: data.productionStatus,
        productionConfigured: Boolean(data.productionConfigured),
        publicAppUrl: data.publicAppUrl ? String(data.publicAppUrl) : null,
        siteUrl: data.siteUrl ? String(data.siteUrl) : null,
        emailAssetBaseUrl: data.emailAssetBaseUrl ? String(data.emailAssetBaseUrl) : null,
        sdkBaseUrl: data.sdkBaseUrl ? String(data.sdkBaseUrl) : null,
        variables: data.variables || undefined,
        firebaseStorage: data.firebaseStorage || undefined,
        isPreviewOrigin: Boolean(data.isPreviewOrigin),
        sdkUsesPublicDomain: Boolean(data.sdkUsesPublicDomain),
        emailAssetsUsePublicDomain: Boolean(data.emailAssetsUsePublicDomain),
      };
    }
  } catch {
    // ignore network errors
  }
  return cachedPublicRuntimeConfig;
}

export function getCachedPublicRuntimeConfig() {
  return cachedPublicRuntimeConfig;
}

export function getPublicSdkOrigin(explicitSdkBaseUrl?: string | null): string {
  const candidates = [
    explicitSdkBaseUrl,
    cachedPublicRuntimeConfig?.sdkBaseUrl,
    typeof window !== 'undefined' ? window.location.origin : '',
  ];
  for (const raw of candidates) {
    const clean = String(raw || '').trim().replace(/\/+$/, '');
    if (!clean || !/^https:\/\//i.test(clean)) continue;
    try {
      const host = new URL(clean).hostname.toLowerCase();
      if (
        host.startsWith('ais-dev-') ||
        host.startsWith('ais-pre-') ||
        host === 'localhost' ||
        host === '127.0.0.1'
      ) {
        continue;
      }
      return clean;
    } catch {
      continue;
    }
  }
  return '';
}

export function buildUniversalAdEmbedSnippet(
  unit: { id: string; name: string; format: string; size: string; embedToken?: string },
  mode: 'html' | 'blogger' | 'php' = 'html',
  options?: { testMode?: boolean; sdkBaseUrl?: string | null }
): string {
  const configuredOrigin = getPublicSdkOrigin(options?.sdkBaseUrl);
  const origin = configuredOrigin || 'https://SDK_BASE_URL_NOT_CONFIGURED';
  const unconfiguredNotice = configuredOrigin
    ? ''
    : `<!-- STATUS: SDK_BASE_URL NOT CONFIGURED (isi Secret SDK_BASE_URL dengan URL Cloud Run / custom domain saat hosting tersedia) -->\n`;
  const fmtAttr = unit.format === 'responsive_banner' ? 'auto' : unit.format;
  const isTest = Boolean(options?.testMode);
  const tokenAttr = unit.embedToken ? `\n  data-token="${unit.embedToken}"` : '';
  const testAttr = isTest ? `\n  data-test="1"` : '';
  const divTestAttr = isTest ? ` data-test="1"` : '';
  const containerDiv = `<div class="shortlinku-ad" data-unit="${unit.id}" data-format="${unit.format}" data-size="${unit.size}"${unit.embedToken ? ` data-token="${unit.embedToken}"` : ''}${divTestAttr} style="display:block;width:100%;min-height:1px;"><!-- shortlinku-ad --></div>`;

  if (mode === 'blogger') {
    return `${unconfiguredNotice}<!-- Shortlinku Ad Code${isTest ? ' [MODE UJI]' : ''}: ${unit.name} (${unit.size}) -->
${containerDiv}
<script async="async" crossorigin="anonymous"
  src="${origin}/ads.js?unit=${encodeURIComponent(unit.id)}${isTest ? '&amp;test=1' : ''}"
  data-ad-unit="${unit.id}"
  data-ad-format="${fmtAttr}"
  data-size="${unit.size}"${tokenAttr}${testAttr}>
</script>`;
  }

  if (mode === 'php') {
    return `<?php
// Shortlinku Ad Code Integration${isTest ? ' [TEST MODE]' : ''}: ${unit.name} (${unit.format} - ${unit.size})
${configuredOrigin ? '' : '// STATUS: SDK_BASE_URL NOT CONFIGURED — isi env SDK_BASE_URL sebelum deploy eksternal\n'}?>
${containerDiv}
<script async="async" crossorigin="anonymous"
  src="${origin}/ads.js?unit=${encodeURIComponent(unit.id)}${isTest ? '&test=1' : ''}"
  data-ad-unit="${unit.id}"
  data-ad-format="${fmtAttr}"
  data-size="${unit.size}"${tokenAttr}${testAttr}>
</script>`;
  }

  return `${unconfiguredNotice}${containerDiv}
<script async="async" crossorigin="anonymous"
  src="${origin}/ads.js?unit=${encodeURIComponent(unit.id)}${isTest ? '&test=1' : ''}"
  data-ad-unit="${unit.id}"
  data-ad-format="${fmtAttr}"
  data-size="${unit.size}"${tokenAttr}${testAttr}>
</script>`;
}

export function buildTestPlacementSnippet(unitId: string, size = '300x250', origin?: string | null): string {
  const configuredOrigin = getPublicSdkOrigin(origin);
  const host = configuredOrigin || 'https://SDK_BASE_URL_NOT_CONFIGURED';
  const unconfiguredNotice = configuredOrigin
    ? ''
    : `<!-- STATUS: SDK_BASE_URL NOT CONFIGURED -->\n`;
  return `${unconfiguredNotice}<!-- Shortlinku Temporary Diagnostic Ad Placement (${unitId}) -->
<div class="shortlinku-ad" data-unit="${unitId}" data-size="${size}" data-debug="1" data-test="1" style="display:block;width:100%;min-height:1px;"><!-- shortlinku-test --></div>
<script async="async" crossorigin="anonymous" src="${host}/sdk/adnetwork.js?debug=1&amp;unit=${encodeURIComponent(unitId)}"></script>
<script>
  window.__shortlinkuSdkHooks = {
    onStep: function(e) { console.log('[Shortlinku Test]', e.phase, e.detail); },
    onImpression: function(res) { console.log('[Shortlinku Impression OK]', res); },
    onClick: function(res) { console.log('[Shortlinku Click OK]', res); }
  };
</script>`;
}

export async function sendDiagnosticHeartbeatPing(unitId: string, originBase?: string): Promise<boolean> {
  const base = originBase || window.location.origin;
  try {
    console.info('[Shortlinku DebugSDK] Sending diagnostic-ping heartbeat...', { unitId });
    const resp = await fetch(`${base}/api/ad-unit/diagnostic-ping`, {
      method: 'POST',
      mode: 'cors',
      headers: {
        'Content-Type': 'text/plain;charset=UTF-8',
      },
      body: JSON.stringify({
        unitId,
        pageUrl: window.location.href,
        siteOrigin: window.location.origin,
        sdkVersion: '2.2.0-debug',
        details: 'diagnostic-ping from Shortlinku debug_ad_sdk utility',
      }),
    });
    if (!resp.ok) return false;
    const data = await resp.json().catch(() => null);
    console.info('[Shortlinku DebugSDK] diagnostic-ping acknowledged:', data);
    return Boolean(data?.ok);
  } catch (err) {
    console.error('[Shortlinku DebugSDK] diagnostic-ping failed:', err);
    return false;
  }
}

export async function runAdSdkDiagnostics(options: {
  targetUrl: string;
  unitId: string;
  size?: string;
  mountContainer?: HTMLElement | null;
  onLog?: (line: SdkDiagnosticLogLine) => void;
}): Promise<AdSdkDiagnosticResult> {
  const logs: SdkDiagnosticLogLine[] = [];
  const pushLog = (
    step: string,
    level: SdkDiagnosticLogLine['level'],
    message: string,
    meta?: unknown
  ) => {
    const entry: SdkDiagnosticLogLine = {
      step,
      level,
      message,
      ts: new Date().toISOString(),
      meta,
    };
    logs.push(entry);
    options.onLog?.(entry);
    const fn =
      level === 'error'
        ? console.error
        : level === 'warn'
        ? console.warn
        : console.info;
    fn(`[Shortlinku DebugSDK] [${step}] ${message}`, meta ?? '');
  };

  const origin = window.location.origin;
  const cleanUrl = options.targetUrl.trim();
  const cleanUnitId = options.unitId.trim();
  const slotSize = options.size || '300x250';

  pushLog('init', 'info', `Memulai diagnostik Ad SDK untuk ${cleanUrl} (Unit: ${cleanUnitId || '-'})`);

  let corsScriptOk = false;
  let corsServeOk = false;
  let pingOk = false;
  let impressionCaptured = false;
  let clickCallbackReady = false;

  // Step 1: Cross-origin GET + header check on /sdk/adnetwork.js
  try {
    pushLog('cors_sdk', 'info', `Menguji ketersediaan & CORS header pada ${origin}/sdk/adnetwork.js`);
    const scriptResp = await fetch(`${origin}/sdk/adnetwork.js?debug=1`, {
      method: 'GET',
      mode: 'cors',
      headers: { 'X-Shortlinku-Debug': '1' },
    });
    const acao = scriptResp.headers.get('access-control-allow-origin');
    const corp = scriptResp.headers.get('cross-origin-resource-policy');
    corsScriptOk = scriptResp.ok;
    pushLog(
      'cors_sdk',
      corsScriptOk ? 'success' : 'error',
      corsScriptOk
        ? `SDK JS tersedia (HTTP ${scriptResp.status}, ACAO=${acao || 'ok'}, CORP=${corp || 'cross-origin'}).`
        : `SDK JS gagal dimuat (HTTP ${scriptResp.status}).`
    );
  } catch (err: any) {
    pushLog('cors_sdk', 'error', `Gagal mengambil /sdk/adnetwork.js: ${err?.message || 'Blocked/CORS'}`);
  }

  // Step 2: Cross-origin serve endpoint test
  if (cleanUnitId) {
    try {
      const serveUrl = `${origin}/api/ad-unit/serve/${encodeURIComponent(cleanUnitId)}?preview=1&siteOrigin=${encodeURIComponent(cleanUrl)}`;
      pushLog('cors_serve', 'info', `Menguji endpoint Ad Exchange serve: ${serveUrl}`);
      const serveResp = await fetch(serveUrl, {
        method: 'GET',
        mode: 'cors',
        headers: { 'X-Shortlinku-Debug': '1' },
      });
      corsServeOk = serveResp.ok;
      const serveJson = await serveResp.json().catch(() => null);
      pushLog(
        'cors_serve',
        serveResp.ok ? 'success' : 'error',
        serveJson?.filled
          ? `Ad Exchange merespons FILLED dengan kampanye "${serveJson.ad?.title}".`
          : `Ad Exchange merespons HTTP ${serveResp.status} (${serveJson?.reason || 'unfilled'}).`,
        serveJson
      );
    } catch (err: any) {
      pushLog('cors_serve', 'error', `Request /api/ad-unit/serve gagal: ${err?.message || 'Network/CORS'}`);
    }
  }

  // Step 3: Validate Domain Ownership, DB Ad Unit & Approval via backend
  let checks: DiagnosticCheckItem[] = [];
  let recentErrors: AdSdkDiagnosticResult['recentErrors'] = [];
  let targetHost = cleanUrl;
  let serverOverallOk = false;

  try {
    const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : '';
    pushLog('db_validate', 'info', `Memvalidasi domain "${cleanUrl}" & Ad Unit ID di database...`);
    const valResp = await fetch(`${origin}/api/sdk/validate-placement`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({
        targetUrl: cleanUrl,
        unitId: cleanUnitId,
      }),
    });
    const valJson = await valResp.json().catch(() => ({}));
    if (valResp.ok) {
      serverOverallOk = Boolean(valJson.ok);
      targetHost = valJson.targetHost || cleanUrl;
      checks = Array.isArray(valJson.checks) ? valJson.checks : [];
      recentErrors = Array.isArray(valJson.recentErrors) ? valJson.recentErrors : [];
      checks.forEach((chk) => {
        pushLog(
          `db_${chk.key}`,
          chk.status === 'pass' ? 'success' : chk.status === 'warn' ? 'warn' : 'error',
          `${chk.label}: ${chk.detail}`
        );
      });
    } else {
      pushLog('db_validate', 'error', valJson?.error || `HTTP ${valResp.status} saat validasi placement.`);
    }
  } catch (err: any) {
    pushLog('db_validate', 'error', err?.message || 'Gagal menghubungi endpoint validasi database.');
  }

  // Step 4: Send diagnostic-ping heartbeat
  pingOk = await sendDiagnosticHeartbeatPing(cleanUnitId, origin);
  pushLog(
    'diagnostic_ping',
    pingOk ? 'success' : 'error',
    pingOk
      ? 'Heartbeat "diagnostic-ping" berhasil diterima server Shortlinku.'
      : 'Heartbeat "diagnostic-ping" gagal terkirim.'
  );

  // Step 5: Optional DOM Ad SDK injection & live hook verification
  if (options.mountContainer && cleanUnitId) {
    pushLog('dom_inject', 'info', 'Menyuntikkan Ad Slot test ke DOM & menjalankan /sdk/adnetwork.js...');
    await new Promise<void>((resolve) => {
      const container = options.mountContainer!;
      container.innerHTML = '';

      const slot = document.createElement('div');
      slot.className = 'shortlinku-ad';
      slot.setAttribute('data-unit', cleanUnitId);
      slot.setAttribute('data-size', slotSize);
      slot.setAttribute('data-debug', '1');
      slot.setAttribute('data-test', '1');
      container.appendChild(slot);

      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      const timeoutId = window.setTimeout(() => {
        pushLog('dom_timeout', 'info', 'Pemantauan injeksi DOM selesai.');
        done();
      }, 2800);

      window.__shortlinkuSdkHooks = {
        onStep: (entry) => {
          pushLog(`sdk_${entry.phase}`, 'info', `SDK step: ${entry.phase}`, entry.detail);
        },
        onRender: (payload) => {
          clickCallbackReady = true;
          pushLog('sdk_render', 'success', `Creative "${payload.ad?.title}" berhasil di-render ke DOM!`);
        },
        onUnfilled: (payload) => {
          pushLog('sdk_unfilled', 'warn', `Slot DOM siap namun belum ada kampanye aktif (${payload.reason}).`);
          window.clearTimeout(timeoutId);
          done();
        },
        onImpression: (payload) => {
          impressionCaptured = Boolean(payload?.result?.ok);
          pushLog(
            'sdk_impression',
            impressionCaptured ? 'success' : 'warn',
            `Callback impression terkirim (ok=${String(payload?.result?.ok)}).`,
            payload.result
          );
          window.clearTimeout(timeoutId);
          done();
        },
        onClick: (payload) => {
          pushLog('sdk_click', 'success', `Callback click terpicu untuk kampanye ${payload.campaignId}`, payload);
        },
      };

      if (window.ShortlinkuAdNetwork && typeof window.ShortlinkuAdNetwork.scan === 'function') {
        window.ShortlinkuAdNetwork.scan();
      } else {
        const script = document.createElement('script');
        script.async = true;
        script.crossOrigin = 'anonymous';
        script.src = `${origin}/sdk/adnetwork.js?debug=1&ts=${Date.now()}`;
        script.onload = () => {
          pushLog('script_onload', 'success', 'Script /sdk/adnetwork.js berhasil dimuat & dieksekusi di browser.');
          window.ShortlinkuAdNetwork?.scan?.();
        };
        script.onerror = () => {
          pushLog('script_onerror', 'error', 'Gagal memuat script /sdk/adnetwork.js (periksa CSP atau network).');
          window.clearTimeout(timeoutId);
          done();
        };
        container.appendChild(script);
      }
    });
  }

  return {
    ok: serverOverallOk && corsScriptOk && corsServeOk && pingOk,
    targetHost,
    unitId: cleanUnitId || null,
    corsScriptOk,
    corsServeOk,
    pingOk,
    impressionCaptured,
    clickCallbackReady,
    checks,
    recentErrors,
    logs,
    checkedAt: new Date().toISOString(),
  };
}

export async function downloadSdkErrorLogsJson(extraHeaders?: Record<string, string>): Promise<number> {
  const headers: Record<string, string> = { ...(extraHeaders || {}) };
  if (auth.currentUser && !headers.Authorization) {
    const idToken = await auth.currentUser.getIdToken().catch(() => '');
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
  }
  const resp = await fetch('/api/sdk/error-logs', { headers });
  if (!resp.ok) {
    const err = await resp.json().catch(() => null);
    throw new Error(err?.error || 'Gagal mengunduh log error SDK.');
  }
  const data = await resp.json();
  const payload = JSON.stringify(data, null, 2);
  const blob = new Blob([payload], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `shortlinku-sdk-error-logs-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return Number(data?.count || 0);
}
