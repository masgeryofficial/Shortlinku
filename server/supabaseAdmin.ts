import crypto from 'crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type SupabaseSecretConfigStatus = 'CONFIGURED' | 'MISSING' | 'INVALID';
export type SupabaseKeyFormat =
  | 'sb_secret'
  | 'legacy_jwt'
  | 'sb_publishable'
  | 'placeholder_or_missing'
  | 'unknown_format';

export interface SupabaseSecretAssessment {
  secretName: 'SUPABASE_SERVICE_ROLE_KEY';
  urlConfigured: boolean;
  configuredStatus: SupabaseSecretConfigStatus;
  keyFormat: SupabaseKeyFormat;
  valid: boolean;
  reason: string | null;
}

export interface SupabaseAdminProbeResult {
  secretName: 'SUPABASE_SERVICE_ROLE_KEY';
  configuredStatus: SupabaseSecretConfigStatus;
  authStatus: 'PASS' | 'FAIL';
  restApiStatus: 'PASS' | 'FAIL';
  httpStatus: number | null;
  sdkInitialized: boolean;
  keyFormat: SupabaseKeyFormat;
  latencyMs: number;
  error: string | null;
}

if (typeof window !== 'undefined') {
  throw new Error('[security] server/supabaseAdmin.ts hanya boleh diimpor dan dijalankan di sisi server.');
}

const PLACEHOLDER_MARKERS = [
  'GANTI_DENGAN',
  'YOUR_',
  'PLACEHOLDER',
  'EXAMPLE',
  'CHANGEME',
  'SECRET_KEY_ASLI',
  'REPLACE_ME',
];

export function isSupabasePlaceholderSecret(rawValue: string): boolean {
  const val = String(rawValue || '').trim();
  if (!val || val.length < 20 || /\s/.test(val)) return true;
  if (val.includes('<') || val.includes('>')) return true;
  const upper = val.toUpperCase();
  return PLACEHOLDER_MARKERS.some((marker) => upper.includes(marker));
}

export function assessSupabaseServiceRoleSecret(): SupabaseSecretAssessment {
  const supaUrl = String(process.env.SUPABASE_URL || '').trim();
  const rawKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const urlConfigured = supaUrl.startsWith('https://');

  if (!rawKey || isSupabasePlaceholderSecret(rawKey)) {
    return {
      secretName: 'SUPABASE_SERVICE_ROLE_KEY',
      urlConfigured,
      configuredStatus: 'MISSING',
      keyFormat: 'placeholder_or_missing',
      valid: false,
      reason: rawKey
        ? 'SUPABASE_SERVICE_ROLE_KEY masih berisi nilai placeholder atau format tidak lengkap.'
        : 'SUPABASE_SERVICE_ROLE_KEY belum terpasang di Secrets Manager / process.env.',
    };
  }

  if (rawKey.startsWith('sb_publishable_')) {
    return {
      secretName: 'SUPABASE_SERVICE_ROLE_KEY',
      urlConfigured,
      configuredStatus: 'INVALID',
      keyFormat: 'sb_publishable',
      valid: false,
      reason:
        'SUPABASE_SERVICE_ROLE_KEY terdeteksi sebagai sb_publishable_ (public key). Ganti dengan sb_secret_... atau legacy service_role JWT.',
    };
  }

  if (rawKey.startsWith('sb_secret_')) {
    return {
      secretName: 'SUPABASE_SERVICE_ROLE_KEY',
      urlConfigured,
      configuredStatus: 'CONFIGURED',
      keyFormat: 'sb_secret',
      valid: urlConfigured,
      reason: urlConfigured ? null : 'SUPABASE_URL belum valid atau belum menggunakan https://.',
    };
  }

  if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(rawKey)) {
    return {
      secretName: 'SUPABASE_SERVICE_ROLE_KEY',
      urlConfigured,
      configuredStatus: 'CONFIGURED',
      keyFormat: 'legacy_jwt',
      valid: urlConfigured,
      reason: urlConfigured ? null : 'SUPABASE_URL belum valid atau belum menggunakan https://.',
    };
  }

  return {
    secretName: 'SUPABASE_SERVICE_ROLE_KEY',
    urlConfigured,
    configuredStatus: 'INVALID',
    keyFormat: 'unknown_format',
    valid: false,
    reason: 'Format SUPABASE_SERVICE_ROLE_KEY tidak sesuai dengan sb_secret_ maupun legacy service_role JWT.',
  };
}

let cachedClientHash = '';
let cachedSupabaseClient: SupabaseClient | null = null;

export function getSupabaseAdminClient(): SupabaseClient | null {
  const assessment = assessSupabaseServiceRoleSecret();
  if (!assessment.valid) {
    return null;
  }

  const supaUrl = String(process.env.SUPABASE_URL || '').trim();
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const fingerprint = crypto
    .createHash('sha256')
    .update(`${supaUrl}|${serviceKey}`)
    .digest('hex');

  if (cachedSupabaseClient && cachedClientHash === fingerprint) {
    return cachedSupabaseClient;
  }

  cachedSupabaseClient = createClient(supaUrl, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        'X-Client-Info': 'shortlinku-server-admin/1.0',
      },
    },
  });
  cachedClientHash = fingerprint;
  return cachedSupabaseClient;
}

/**
 * Strictly READ-ONLY verification of Supabase Admin SDK initialization and REST API authentication.
 * Supports both sb_secret_... (apikey only) and legacy service_role JWT (apikey + Authorization: Bearer).
 * Never exposes or logs any part of SUPABASE_SERVICE_ROLE_KEY.
 */
export async function probeSupabaseAdminReadOnly(): Promise<SupabaseAdminProbeResult> {
  const assessment = assessSupabaseServiceRoleSecret();
  if (!assessment.valid) {
    return {
      secretName: 'SUPABASE_SERVICE_ROLE_KEY',
      configuredStatus: assessment.configuredStatus,
      authStatus: 'FAIL',
      restApiStatus: 'FAIL',
      httpStatus: null,
      sdkInitialized: false,
      keyFormat: assessment.keyFormat,
      latencyMs: 0,
      error: assessment.reason || 'SUPABASE_SERVICE_ROLE_KEY belum valid.',
    };
  }

  const supaUrl = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const client = getSupabaseAdminClient();
  const sdkInitialized = Boolean(client);

  const headers: Record<string, string> = {
    apikey: serviceKey,
    Accept: 'application/json',
    'User-Agent': 'Shortlinku-Server-Audit/1.0',
  };
  if (assessment.keyFormat === 'legacy_jwt') {
    headers.Authorization = `Bearer ${serviceKey}`;
  }

  const start = Date.now();
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const resp = await fetch(`${supaUrl}/rest/v1/`, {
      method: 'GET',
      headers,
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));

    const ok = resp.ok && resp.status >= 200 && resp.status < 300;
    let detail = '';
    if (!ok) {
      try {
        const body = JSON.parse(await resp.text());
        detail = String(body?.message || body?.error_description || body?.hint || '').slice(0, 120);
      } catch {
        // ignore non-json body
      }
    }

    return {
      secretName: 'SUPABASE_SERVICE_ROLE_KEY',
      configuredStatus: assessment.configuredStatus,
      authStatus: ok ? 'PASS' : 'FAIL',
      restApiStatus: ok ? 'PASS' : 'FAIL',
      httpStatus: resp.status,
      sdkInitialized,
      keyFormat: assessment.keyFormat,
      latencyMs: Date.now() - start,
      error: ok
        ? null
        : `Supabase REST API returned HTTP ${resp.status} (keyFormat=${assessment.keyFormat}${detail ? `, detail=${detail}` : ''})`,
    };
  } catch (err: any) {
    return {
      secretName: 'SUPABASE_SERVICE_ROLE_KEY',
      configuredStatus: assessment.configuredStatus,
      authStatus: 'FAIL',
      restApiStatus: 'FAIL',
      httpStatus: null,
      sdkInitialized,
      keyFormat: assessment.keyFormat,
      latencyMs: Date.now() - start,
      error: String(err?.message || err || 'Supabase REST API probe error').slice(0, 180),
    };
  }
}
