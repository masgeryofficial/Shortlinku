/**
 * Shortlinku Advertiser Center — Hardened Live Preview Verification CLI
 *
 * Strictly safe, secret-free, Preview-only verification harness:
 * - Reads ALL secrets from environment variables; redacts them from every log/error.
 * - Fails closed unless GET /api/healthz proves the target is Vercel Preview +
 *   Neon PostgreSQL Preview (isolatedFromProduction === true, 76/76 tables ready).
 * - Requires real, validated MP4 files for Portrait 9:16 and Landscape 16:9.
 * - Uses the official @vercel/blob/client upload() flow against the Preview
 *   /api/advertiser/upload-creative endpoint (tests token issuance + signed callback).
 * - Enforces fail-closed Neon hostname match before Stage 5b direct DB row-lock check.
 * - Runs RUN_ID-verified cleanup on normal exit, errors, SIGINT, and SIGTERM.
 * - Never alters balances, revenue, Production, Publisher, or Admin data.
 *
 * Usage:
 *   PREVIEW_BASE_URL="https://<your-preview>.vercel.app" \
 *   TEST_ADVERTISER_ID_TOKEN="<short-lived-firebase-id-token>" \
 *   TEST_PORTRAIT_VIDEO_PATH="/path/to/portrait-9x16.mp4" \
 *   TEST_LANDSCAPE_VIDEO_PATH="/path/to/landscape-16x9.mp4" \
 *   npx tsx scripts/verify-advertiser-live.ts
 *
 * Optional env vars:
 *   TEST_ADVERTISER_SECOND_TOKEN="<second-advertiser-firebase-id-token>"
 *   DATABASE_URL_PREVIEW="<neon-preview-connection-string>"
 *   BLOB_READ_WRITE_TOKEN="<preview-blob-rw-token>" (optional teardown fallback only)
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { del } from '@vercel/blob';
import { upload } from '@vercel/blob/client';

type CheckStatus = 'PASS' | 'FAIL' | 'BLOCKED';
type CleanupStatus = 'CLEANED' | 'FAILED' | 'SKIPPED';

interface CheckResult {
  stage: string;
  name: string;
  status: CheckStatus;
  detail: string;
}

interface CleanupEntry {
  resource: string;
  status: CleanupStatus;
  detail: string;
}

interface TrackedMedia {
  label: string;
  mediaId: string;
  blobUrl: string;
  pathname: string;
  deletedViaApi: boolean;
}

const HTTP_TIMEOUT_MS = 15_000;
const UPLOAD_TIMEOUT_MS = 60_000;
const CLEANUP_TIMEOUT_MS = 15_000;
const DB_TIMEOUT_MS = 10_000;
const MAX_VIDEO_BYTES = 500 * 1024 * 1024;

const rawBaseUrl = String(process.env.PREVIEW_BASE_URL || '').trim().replace(/\/+$/, '');
const idToken = String(process.env.TEST_ADVERTISER_ID_TOKEN || '').trim();
const secondIdToken = String(process.env.TEST_ADVERTISER_SECOND_TOKEN || '').trim();
const localBlobToken = String(process.env.BLOB_READ_WRITE_TOKEN || '').trim();
const previewDbUrl = String(process.env.DATABASE_URL_PREVIEW || '').trim();
const prodDbUrl = String(process.env.DATABASE_URL || '').trim();
const portraitVideoPath = String(process.env.TEST_PORTRAIT_VIDEO_PATH || '').trim();
const landscapeVideoPath = String(process.env.TEST_LANDSCAPE_VIDEO_PATH || '').trim();

const RUN_ID = `sl_live_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

const EXACT_SECRETS = [idToken, secondIdToken, localBlobToken, previewDbUrl, prodDbUrl].filter(
  (v) => v.length >= 6
);

function redactSecrets(input: unknown): string {
  let msg = input instanceof Error ? input.message : String(input ?? '');
  for (const secret of EXACT_SECRETS) {
    if (secret && msg.includes(secret)) {
      msg = msg.split(secret).join('[REDACTED]');
    }
  }
  msg = msg.replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, '[REDACTED_DB_URL]');
  msg = msg.replace(/vercel_blob_rw_[A-Za-z0-9_-]+/g, '[REDACTED_BLOB_TOKEN]');
  msg = msg.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  msg = msg.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]');
  return msg.slice(0, 500);
}

const results: CheckResult[] = [];
const cleanupEntries: CleanupEntry[] = [];

const record = (stage: string, name: string, status: CheckStatus, detail: string) => {
  const safeDetail = redactSecrets(detail);
  results.push({ stage, name, status, detail: safeDetail });
  console.log(`[${status}] ${stage} :: ${name} — ${safeDetail}`);
};

const recordCleanup = (resource: string, status: CleanupStatus, detail: string) => {
  const safeDetail = redactSecrets(detail);
  cleanupEntries.push({ resource, status, detail: safeDetail });
  console.log(`[CLEANUP:${status}] ${resource} — ${safeDetail}`);
};

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | null = null;
  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`Timeout after ${ms}ms during ${label}`)), ms);
    promise.then(
      (value) => {
        if (timer) clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        if (timer) clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function computeMaskedHost(connStr: string): { hostname: string; maskedHost: string; isNeon: boolean } {
  let hostname = '';
  try {
    hostname = new URL(connStr).hostname.toLowerCase();
  } catch {
    hostname = '';
  }
  const isNeon = hostname.includes('neon.tech');
  let maskedHost = 'masked';
  if (hostname) {
    const parts = hostname.split('.');
    maskedHost = parts
      .map((p, idx) =>
        idx === 0 && p.length > 4
          ? `${p.slice(0, 4)}***`
          : idx === parts.length - 1
          ? p
          : `${p.slice(0, 2)}***`
      )
      .join('.');
  }
  return { hostname, maskedHost, isNeon };
}

function isLoopbackHttpUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost');
  } catch {
    return false;
  }
}

function extractOwnerUidFromJwt(token: string): string {
  const parts = token.split('.');
  if (parts.length !== 3) return '';
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return String(payload.user_id || payload.sub || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  } catch {
    return '';
  }
}

function loadValidatedMp4Fixture(
  envName: string,
  filePathRaw: string
): { ok: true; buffer: Buffer; sizeBytes: number; fileName: string } | { ok: false; error: string } {
  if (!filePathRaw) {
    return { ok: false, error: `${envName} is not set.` };
  }
  const resolved = path.resolve(filePathRaw);
  if (!fs.existsSync(resolved)) {
    return { ok: false, error: `${envName} file not found.` };
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) {
    return { ok: false, error: `${envName} is not a regular file.` };
  }
  if (stat.size <= 0 || stat.size > MAX_VIDEO_BYTES) {
    return { ok: false, error: `${envName} size (${stat.size}B) must be between 1B and 500MB.` };
  }
  const buffer = fs.readFileSync(resolved);
  if (buffer.length < 32) {
    return { ok: false, error: `${envName} is too small to be a valid playable MP4.` };
  }
  // ISO BMFF MP4 container validation: require 'ftyp' box header plus 'moov' or 'mdat' atom
  const ftypTag = buffer.subarray(4, 8).toString('ascii');
  const hasMoovOrMdat =
    buffer.indexOf(Buffer.from('moov', 'ascii')) !== -1 ||
    buffer.indexOf(Buffer.from('mdat', 'ascii')) !== -1;
  if (ftypTag !== 'ftyp' || !hasMoovOrMdat) {
    return {
      ok: false,
      error: `${envName} does not contain a valid MP4 container (missing ftyp header or moov/mdat atom).`,
    };
  }
  return {
    ok: true,
    buffer,
    sizeBytes: buffer.length,
    fileName: path.basename(resolved),
  };
}

async function httpJson(
  url: string,
  init: RequestInit = {},
  timeoutMs = HTTP_TIMEOUT_MS
): Promise<{ status: number; json: any; text: string }> {
  const resp = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await resp.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: resp.status, json, text };
}

function authHeaders(token: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    ...extra,
  };
}

// Track ONLY resources stamped with RUN_ID created by this execution
let createdCampaignId = '';
let createdCampaignName = '';
let createdCampaignDeleted = false;
const trackedMedia: Record<'portrait' | 'landscape', TrackedMedia> = {
  portrait: { label: 'Portrait 9:16 video', mediaId: '', blobUrl: '', pathname: '', deletedViaApi: false },
  landscape: { label: 'Landscape 16:9 video', mediaId: '', blobUrl: '', pathname: '', deletedViaApi: false },
};
let syntheticDbAssetId = '';
let syntheticDbUid = '';
let syntheticDbDeleted = false;

let cleanupPromise: Promise<void> | null = null;

async function runScopedCleanup(): Promise<void> {
  if (cleanupPromise) return cleanupPromise;
  cleanupPromise = (async () => {
    // 1. Delete ONLY our RUN_ID-stamped test campaign
    if (createdCampaignId && !createdCampaignDeleted) {
      if (!createdCampaignName.includes(RUN_ID)) {
        recordCleanup(`campaign:${createdCampaignId}`, 'SKIPPED', 'Refused delete: missing RUN_ID identity.');
      } else if (!idToken) {
        recordCleanup(`campaign:${createdCampaignId}`, 'FAILED', 'Cannot delete test campaign without TEST_ADVERTISER_ID_TOKEN.');
      } else {
        try {
          const rm = await httpJson(
            `${rawBaseUrl}/api/advertiser/campaigns/${encodeURIComponent(createdCampaignId)}`,
            { method: 'DELETE', headers: authHeaders(idToken) },
            CLEANUP_TIMEOUT_MS
          );
          if (rm.status === 200 || rm.status === 404) {
            createdCampaignDeleted = true;
            recordCleanup(`campaign:${createdCampaignId}`, 'CLEANED', `HTTP ${rm.status}`);
          } else {
            recordCleanup(`campaign:${createdCampaignId}`, 'FAILED', `HTTP ${rm.status}: ${rm.json?.error || 'unexpected'}`);
          }
        } catch (err) {
          recordCleanup(`campaign:${createdCampaignId}`, 'FAILED', redactSecrets(err));
        }
      }
    }

    // 2. Delete ONLY RUN_ID-stamped test media & optional Blob fallback
    for (const key of ['portrait', 'landscape'] as const) {
      const m = trackedMedia[key];
      if (!m.mediaId && !m.blobUrl) continue;

      if (m.pathname && !m.pathname.includes(RUN_ID)) {
        recordCleanup(`media:${key}`, 'SKIPPED', 'Refused delete: pathname missing RUN_ID identity.');
        continue;
      }

      if (m.mediaId && !m.deletedViaApi) {
        if (!idToken) {
          recordCleanup(`media:${m.mediaId}`, 'FAILED', 'Cannot delete test media without TEST_ADVERTISER_ID_TOKEN.');
        } else {
          try {
            const rm = await httpJson(
              `${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(m.mediaId)}`,
              { method: 'DELETE', headers: authHeaders(idToken) },
              CLEANUP_TIMEOUT_MS
            );
            if (rm.status === 200 || rm.status === 404) {
              m.deletedViaApi = true;
              recordCleanup(`media:${m.mediaId}`, 'CLEANED', `API DELETE HTTP ${rm.status}`);
            } else {
              recordCleanup(`media:${m.mediaId}`, 'FAILED', `API DELETE HTTP ${rm.status}: ${rm.json?.error || 'unexpected'}`);
            }
          } catch (err) {
            recordCleanup(`media:${m.mediaId}`, 'FAILED', redactSecrets(err));
          }
        }
      }

      // Optional emergency Blob fallback if API delete did not succeed
      if (!m.deletedViaApi && m.blobUrl && localBlobToken) {
        if (!m.blobUrl.includes(RUN_ID) && !m.pathname.includes(RUN_ID)) {
          recordCleanup(`blob:${key}`, 'SKIPPED', 'Refused Blob fallback delete: missing RUN_ID identity.');
        } else {
          try {
            await withTimeout(del(m.blobUrl, { token: localBlobToken }), CLEANUP_TIMEOUT_MS, `blob del ${key}`);
            recordCleanup(`blob:${key}`, 'CLEANED', 'Removed via BLOB_READ_WRITE_TOKEN fallback.');
          } catch (err) {
            recordCleanup(`blob:${key}`, 'FAILED', redactSecrets(err));
          }
        }
      }
    }

    // 3. Delete ONLY RUN_ID-stamped synthetic DB row from Stage 5b
    if (syntheticDbAssetId && !syntheticDbDeleted && previewDbUrl) {
      if (!syntheticDbAssetId.includes(RUN_ID) || !syntheticDbUid.includes(RUN_ID)) {
        recordCleanup(`db_row:${syntheticDbAssetId}`, 'SKIPPED', 'Refused DB delete: missing RUN_ID identity.');
      } else {
        try {
          const dbMod = await import('../server/db.ts');
          await withTimeout(
            dbMod.query('DELETE FROM advertiser_video_assets WHERE id = $1 AND advertiser_uid = $2', [
              syntheticDbAssetId,
              syntheticDbUid,
            ]),
            DB_TIMEOUT_MS,
            'synthetic DB row cleanup'
          );
          syntheticDbDeleted = true;
          recordCleanup(`db_row:${syntheticDbAssetId}`, 'CLEANED', 'Exact RUN_ID row deleted.');
        } catch (err) {
          recordCleanup(`db_row:${syntheticDbAssetId}`, 'FAILED', redactSecrets(err));
        }
      }
    }
  })();
  return cleanupPromise;
}

function installSignalHandlers() {
  const handleSignal = (sig: NodeJS.Signals) => {
    console.error(`\n[SIGNAL] Received ${sig}; running RUN_ID-scoped cleanup before exit...`);
    void runScopedCleanup()
      .catch(() => {})
      .finally(() => {
        printMatrix();
        process.exit(1);
      });
  };
  process.once('SIGINT', () => handleSignal('SIGINT'));
  process.once('SIGTERM', () => handleSignal('SIGTERM'));
}

function printMatrix() {
  const counts = {
    PASS: results.filter((r) => r.status === 'PASS').length,
    FAIL: results.filter((r) => r.status === 'FAIL').length,
    BLOCKED: results.filter((r) => r.status === 'BLOCKED').length,
  };
  const cleanupSummary = {
    CLEANED: cleanupEntries.filter((c) => c.status === 'CLEANED').length,
    FAILED: cleanupEntries.filter((c) => c.status === 'FAILED').length,
    SKIPPED: cleanupEntries.filter((c) => c.status === 'SKIPPED').length,
  };
  console.log('\n=== SHORTLINKU ADVERTISER LIVE VERIFICATION MATRIX ===');
  console.log(JSON.stringify({ runId: RUN_ID, counts, cleanupSummary }, null, 2));
}

async function run() {
  installSignalHandlers();

  if (!rawBaseUrl || !/^https?:\/\//i.test(rawBaseUrl)) {
    record(
      'Stage 0',
      'PREVIEW_BASE_URL validation',
      'BLOCKED',
      'Set PREVIEW_BASE_URL (https://<your-preview>.vercel.app) before running.'
    );
    printMatrix();
    process.exit(0);
  }

  if (rawBaseUrl.startsWith('http://') && !isLoopbackHttpUrl(rawBaseUrl)) {
    record(
      'Stage 0',
      'HTTPS requirement',
      'FAIL',
      'External PREVIEW_BASE_URL must use https:// (plain http:// is only allowed on localhost/127.0.0.1).'
    );
    printMatrix();
    process.exit(1);
  }

  // ---------------------------------------------------------------------------
  // Stage 0 — Strict Vercel Preview + Neon Preview Safety Gate (NEVER Production)
  // ---------------------------------------------------------------------------
  let expectedMaskedHost = '';
  try {
    const health = await httpJson(`${rawBaseUrl}/api/healthz`);
    if (health.status !== 200 || !health.json) {
      record('Stage 0', '/api/healthz reachable', 'FAIL', `Expected HTTP 200 JSON, got HTTP ${health.status}`);
      printMatrix();
      process.exit(1);
    }

    const h = health.json;
    const isStrictPreview =
      h.ok === true &&
      String(h.runtimeEnvironment || '').toLowerCase() === 'preview' &&
      String(h.deploymentMode || '').toLowerCase() === 'vercel-preview' &&
      h.isolatedFromProduction === true &&
      String(h.databaseProvider || '').toLowerCase() === 'neon-postgres' &&
      String(h.databaseConnection || '').toUpperCase() === 'CONNECTED' &&
      String(h.dbSourceVar || '') === 'DATABASE_URL_PREVIEW' &&
      h.schemaReady === true &&
      h.select1 === true;

    expectedMaskedHost = String(h.maskedHost || '').trim();

    if (!isStrictPreview) {
      record(
        'Stage 0',
        'Preview isolation safety gate',
        'FAIL',
        `Refusing to run: ok=${h.ok}, env=${h.runtimeEnvironment}, mode=${h.deploymentMode}, provider=${h.databaseProvider}, conn=${h.databaseConnection}, dbSourceVar=${h.dbSourceVar}, isolated=${h.isolatedFromProduction}, schemaReady=${h.schemaReady}, select1=${h.select1}`
      );
      printMatrix();
      process.exit(1);
    }

    record(
      'Stage 0',
      'Preview isolation safety gate',
      'PASS',
      `mode=vercel-preview, provider=neon-postgres, dbSourceVar=DATABASE_URL_PREVIEW, isolated=true, schemaReady=true, select1=true`
    );

    const tableCount = Number(h.tableCount ?? h.postgres?.tableCount ?? -1);
    const expectedTableCount = Number(h.expectedTableCount ?? h.postgres?.expectedTableCount ?? -1);
    const tablesAligned =
      tableCount > 0 && expectedTableCount > 0 && tableCount === expectedTableCount;
    record(
      'Stage 0',
      'Expected table alignment',
      tablesAligned ? 'PASS' : 'FAIL',
      `tableCount=${tableCount}, expectedTableCount=${expectedTableCount}`
    );
  } catch (err) {
    record('Stage 0', '/api/healthz reachable', 'FAIL', redactSecrets(err));
    printMatrix();
    process.exit(1);
  }

  // ---------------------------------------------------------------------------
  // Stage 1 — Unauthenticated, Forged Auth & Unsigned Callback Guards
  // ---------------------------------------------------------------------------
  const authProbes: Array<{
    method: string;
    path: string;
    auth?: string;
    body?: string;
    expected: number[];
  }> = [
    { method: 'GET', path: '/api/advertiser/campaigns', expected: [401] },
    { method: 'GET', path: '/api/advertiser/media', expected: [401] },
    { method: 'GET', path: '/api/advertiser/audience-presets', expected: [401] },
    { method: 'DELETE', path: `/api/advertiser/media/${RUN_ID}`, expected: [401] },
    { method: 'POST', path: `/api/advertiser/media/${RUN_ID}/retry-delete`, expected: [401] },
    {
      method: 'DELETE',
      path: `/api/advertiser/media/${RUN_ID}`,
      auth: 'Bearer forged.invalid.jwt',
      expected: [401],
    },
    {
      method: 'POST',
      path: `/api/advertiser/media/${RUN_ID}/retry-delete`,
      auth: 'Bearer forged.invalid.jwt',
      expected: [401],
    },
    {
      method: 'POST',
      path: '/api/advertiser/upload-creative',
      auth: 'Bearer forged.invalid.jwt',
      body: JSON.stringify({
        type: 'blob.generate-client-token',
        payload: {
          pathname: `advertisers/x/videos/${RUN_ID}.mp4`,
          clientPayload: null,
          multipart: false,
        },
      }),
      expected: [401, 403],
    },
    {
      method: 'POST',
      path: '/api/advertiser/upload-creative',
      body: JSON.stringify({
        type: 'blob.upload-completed',
        payload: {
          blob: {
            url: `https://example.public.blob.vercel-storage.com/advertisers/x/videos/${RUN_ID}.mp4`,
            pathname: `advertisers/x/videos/${RUN_ID}.mp4`,
            contentType: 'video/mp4',
          },
          tokenPayload: JSON.stringify({ uid: 'forged_uid' }),
        },
      }),
      expected: [400, 403],
    },
  ];

  let authAllOk = true;
  const authFailures: string[] = [];
  for (const p of authProbes) {
    try {
      const r = await httpJson(`${rawBaseUrl}${p.path}`, {
        method: p.method,
        headers: {
          ...(p.body ? { 'Content-Type': 'application/json' } : {}),
          ...(p.auth ? { Authorization: p.auth } : {}),
        },
        body: p.body,
      });
      if (!p.expected.includes(r.status)) {
        authAllOk = false;
        authFailures.push(`${p.method} ${p.path} -> ${r.status}`);
      }
    } catch (err) {
      authAllOk = false;
      authFailures.push(`${p.method} ${p.path} -> ${redactSecrets(err)}`);
    }
  }
  record(
    'Stage 1',
    'Unauth, forged-token & unsigned callback guards',
    authAllOk ? 'PASS' : 'FAIL',
    authAllOk
      ? `All ${authProbes.length} probes rejected with expected 400/401/403`
      : `Unexpected: ${authFailures.join(', ')}`
  );

  try {
    if (!idToken) {
      record(
        'Stage 2',
        'Authenticated handleUpload & policy probes',
        'BLOCKED',
        'TEST_ADVERTISER_ID_TOKEN not set; skipping authenticated callback policy tests.'
      );
      record(
        'Stage 3',
        'Portrait 9:16 & Landscape 16:9 official Blob upload',
        'BLOCKED',
        'TEST_ADVERTISER_ID_TOKEN not set; skipping official @vercel/blob/client upload checks.'
      );
      record(
        'Stage 4',
        'HTTP 409 IN_USE & cross-advertiser isolation',
        'BLOCKED',
        'TEST_ADVERTISER_ID_TOKEN not set; skipping campaign-link 409 guard check.'
      );
      record(
        'Stage 5',
        'Concurrent DELETE + retry-delete atomic race',
        'BLOCKED',
        'TEST_ADVERTISER_ID_TOKEN not set; skipping concurrent delete race verification.'
      );
    } else {
      // -----------------------------------------------------------------------
      // Stage 2 — Authenticated Media Readiness, handleUpload Token & Policy Checks
      // -----------------------------------------------------------------------
      const mediaList = await httpJson(`${rawBaseUrl}/api/advertiser/media`, {
        headers: authHeaders(idToken),
      });
      if (mediaList.status !== 200) {
        record(
          'Stage 2',
          'GET /api/advertiser/media',
          'FAIL',
          `HTTP ${mediaList.status}: ${mediaList.json?.error || 'failed'}`
        );
      } else {
        const blobReady = Boolean(mediaList.json?.blobConfigured);
        record(
          'Stage 2',
          'Advertiser auth & Blob readiness',
          'PASS',
          `Authenticated OK; blobConfigured=${blobReady}, existingItems=${Array.isArray(mediaList.json?.items) ? mediaList.json.items.length : 0}`
        );

        const ownerUid = extractOwnerUidFromJwt(idToken);
        if (!blobReady) {
          record(
            'Stage 2',
            'handleUpload client token issuance',
            'BLOCKED',
            'Server reported blobConfigured=false (BLOB_READ_WRITE_TOKEN missing on Preview).'
          );
        } else if (!ownerUid) {
          record(
            'Stage 2',
            'handleUpload client token issuance',
            'BLOCKED',
            'Could not extract Advertiser UID claim from TEST_ADVERTISER_ID_TOKEN.'
          );
        } else {
          const posToken = await httpJson(`${rawBaseUrl}/api/advertiser/upload-creative`, {
            method: 'POST',
            headers: authHeaders(idToken, { 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              type: 'blob.generate-client-token',
              payload: {
                pathname: `advertisers/${ownerUid}/videos/${RUN_ID}_probe.mp4`,
                clientPayload: JSON.stringify({
                  originalFilename: `${RUN_ID}_probe.mp4`,
                  sizeBytes: 1024,
                }),
                multipart: false,
              },
            }),
          });
          const hasClientToken = posToken.status === 200 && Boolean(posToken.json?.clientToken);
          record(
            'Stage 2',
            'handleUpload client token issuance',
            hasClientToken ? 'PASS' : 'FAIL',
            hasClientToken
              ? 'Issued signed Vercel Blob clientToken for owned video path'
              : `HTTP ${posToken.status}: ${posToken.json?.error || 'missing clientToken'}`
          );

          const svgProbe = await httpJson(`${rawBaseUrl}/api/advertiser/upload-creative`, {
            method: 'POST',
            headers: authHeaders(idToken, { 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              type: 'blob.generate-client-token',
              payload: {
                pathname: `advertisers/${ownerUid}/images/${RUN_ID}.svg`,
                clientPayload: null,
                multipart: false,
              },
            }),
          });
          record(
            'Stage 2',
            'Policy probe: reject SVG upload',
            [400, 403].includes(svgProbe.status) ? 'PASS' : 'FAIL',
            `HTTP ${svgProbe.status} (expected 400/403)`
          );

          const foreignProbe = await httpJson(`${rawBaseUrl}/api/advertiser/upload-creative`, {
            method: 'POST',
            headers: authHeaders(idToken, { 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              type: 'blob.generate-client-token',
              payload: {
                pathname: `advertisers/foreign_${RUN_ID}/videos/${RUN_ID}.mp4`,
                clientPayload: null,
                multipart: false,
              },
            }),
          });
          record(
            'Stage 2',
            'Policy probe: reject foreign UID prefix',
            [400, 403].includes(foreignProbe.status) ? 'PASS' : 'FAIL',
            `HTTP ${foreignProbe.status} (expected 400/403)`
          );
        }

        // ---------------------------------------------------------------------
        // Stage 3 — Official @vercel/blob/client upload() with Validated Real MP4 Files
        // ---------------------------------------------------------------------
        if (!blobReady || !ownerUid) {
          record(
            'Stage 3',
            'Portrait 9:16 & Landscape 16:9 official Blob upload',
            'BLOCKED',
            'Preview Blob not ready or owner UID unavailable.'
          );
          record('Stage 4', 'HTTP 409 IN_USE & cross-advertiser isolation', 'BLOCKED', 'Skipped because Stage 3 did not run.');
          record('Stage 5', 'Concurrent DELETE + retry-delete atomic race', 'BLOCKED', 'Skipped because Stage 3 did not run.');
        } else if (!portraitVideoPath || !landscapeVideoPath) {
          const missing = [
            !portraitVideoPath ? 'TEST_PORTRAIT_VIDEO_PATH' : '',
            !landscapeVideoPath ? 'TEST_LANDSCAPE_VIDEO_PATH' : '',
          ]
            .filter(Boolean)
            .join(', ');
          record(
            'Stage 3',
            'Portrait 9:16 & Landscape 16:9 official Blob upload',
            'BLOCKED',
            `Real MP4 fixture env var(s) required: ${missing}`
          );
          record('Stage 4', 'HTTP 409 IN_USE & cross-advertiser isolation', 'BLOCKED', 'Skipped because real MP4 fixture paths are not set.');
          record('Stage 5', 'Concurrent DELETE + retry-delete atomic race', 'BLOCKED', 'Skipped because real MP4 fixture paths are not set.');
        } else if (isLoopbackHttpUrl(rawBaseUrl)) {
          record(
            'Stage 3',
            'Official @vercel/blob/client callback flow',
            'BLOCKED',
            'Refusing official onUploadCompleted webhook test against loopback URL; use public https://<preview>.vercel.app.'
          );
          record('Stage 4', 'HTTP 409 IN_USE & cross-advertiser isolation', 'BLOCKED', 'Requires public Vercel Preview URL.');
          record('Stage 5', 'Concurrent DELETE + retry-delete atomic race', 'BLOCKED', 'Requires public Vercel Preview URL.');
        } else {
          const portraitCheck = loadValidatedMp4Fixture('TEST_PORTRAIT_VIDEO_PATH', portraitVideoPath);
          const landscapeCheck = loadValidatedMp4Fixture('TEST_LANDSCAPE_VIDEO_PATH', landscapeVideoPath);

          if (!portraitCheck.ok) {
            record('Stage 3', 'Portrait 9:16 MP4 validation', 'FAIL', portraitCheck.error);
          }
          if (!landscapeCheck.ok) {
            record('Stage 3', 'Landscape 16:9 MP4 validation', 'FAIL', landscapeCheck.error);
          }

          if (portraitCheck.ok && landscapeCheck.ok) {
            const uploadViaOfficialFlow = async (spec: {
              key: 'portrait' | 'landscape';
              label: string;
              width: number;
              height: number;
              aspectRatio: '9:16' | '16:9';
              fixture: { buffer: Buffer; sizeBytes: number; fileName: string };
            }): Promise<boolean> => {
              const targetPath = `advertisers/${ownerUid}/videos/${RUN_ID}_${spec.key}.mp4`;
              trackedMedia[spec.key].pathname = targetPath;

              try {
                const fileBlob = new Blob([new Uint8Array(spec.fixture.buffer)], {
                  type: 'video/mp4',
                });
                const uploaded = await upload(targetPath, fileBlob, {
                  access: 'public',
                  handleUploadUrl: `${rawBaseUrl}/api/advertiser/upload-creative`,
                  clientPayload: JSON.stringify({
                    originalFilename: `${RUN_ID}_${spec.key}_${spec.fixture.fileName}`.slice(0, 200),
                    sizeBytes: spec.fixture.sizeBytes,
                  }),
                  headers: authHeaders(idToken),
                  abortSignal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
                });

                trackedMedia[spec.key].blobUrl = uploaded.url;
                trackedMedia[spec.key].pathname = uploaded.pathname;

                const confirm = await httpJson(`${rawBaseUrl}/api/advertiser/upload-creative`, {
                  method: 'POST',
                  headers: authHeaders(idToken, { 'Content-Type': 'application/json' }),
                  body: JSON.stringify({
                    action: 'confirm_media',
                    url: uploaded.url,
                    pathname: uploaded.pathname,
                    originalFilename: `${RUN_ID}_${spec.key}_${spec.fixture.fileName}`.slice(0, 200),
                    contentType: 'video/mp4',
                    sizeBytes: spec.fixture.sizeBytes,
                    durationSec: 5,
                    width: spec.width,
                    height: spec.height,
                    aspectRatio: spec.aspectRatio,
                    assetKind: 'video',
                  }),
                });

                if (confirm.status !== 200 || !confirm.json?.asset?.id) {
                  record(
                    'Stage 3',
                    `${spec.label} confirm_media`,
                    'FAIL',
                    `HTTP ${confirm.status}: ${confirm.json?.error || 'no asset id'}`
                  );
                  return false;
                }

                const mediaId = String(confirm.json.asset.id);
                trackedMedia[spec.key].mediaId = mediaId;

                const detail = await httpJson(
                  `${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(mediaId)}`,
                  { headers: authHeaders(idToken) }
                );
                const asset = detail.json?.asset;
                const metaOk =
                  detail.status === 200 &&
                  asset?.assetKind === 'video' &&
                  Number(asset?.width) === spec.width &&
                  Number(asset?.height) === spec.height &&
                  String(asset?.aspectRatio) === spec.aspectRatio;
                record(
                  'Stage 3',
                  `${spec.label} official upload & metadata (${spec.fixture.sizeBytes}B)`,
                  metaOk ? 'PASS' : 'FAIL',
                  metaOk
                    ? `id=${mediaId}, kind=video, ${spec.width}x${spec.height}, aspectRatio=${spec.aspectRatio}`
                    : `HTTP ${detail.status}, got kind=${asset?.assetKind}, ${asset?.width}x${asset?.height}, ratio=${asset?.aspectRatio}`
                );
                return metaOk;
              } catch (err) {
                record('Stage 3', `${spec.label} official upload`, 'FAIL', redactSecrets(err));
                return false;
              }
            };

            const portraitOk = await uploadViaOfficialFlow({
              key: 'portrait',
              label: 'Portrait 9:16 video',
              width: 1080,
              height: 1920,
              aspectRatio: '9:16',
              fixture: portraitCheck,
            });
            const landscapeOk = await uploadViaOfficialFlow({
              key: 'landscape',
              label: 'Landscape 16:9 video',
              width: 1920,
              height: 1080,
              aspectRatio: '16:9',
              fixture: landscapeCheck,
            });

            // -----------------------------------------------------------------
            // Stage 4 — Test Video Campaign, HTTP 409 IN_USE & Cross-Advertiser Isolation
            // -----------------------------------------------------------------
            if (portraitOk && trackedMedia.portrait.mediaId && trackedMedia.portrait.blobUrl) {
              createdCampaignName = `__${RUN_ID}_portrait__`;
              const campResp = await httpJson(`${rawBaseUrl}/api/advertiser/campaigns`, {
                method: 'POST',
                headers: authHeaders(idToken, { 'Content-Type': 'application/json' }),
                body: JSON.stringify({
                  name: createdCampaignName,
                  title: `Live Verify Video ${RUN_ID}`,
                  adType: 'video',
                  destinationUrl: 'https://example.com',
                  videoUrl: trackedMedia.portrait.blobUrl,
                  videoOrientation: 'portrait',
                  videoWidth: 1080,
                  videoHeight: 1920,
                  videoDurationSec: 5,
                  pricingModel: 'cpm',
                  bidRate: 0.5,
                  dailyBudget: 0,
                  totalBudget: 0,
                }),
              });

              if (campResp.status !== 200 && campResp.status !== 201) {
                record(
                  'Stage 4',
                  'Create test video campaign',
                  'FAIL',
                  `HTTP ${campResp.status}: ${campResp.json?.error || 'failed'}`
                );
              } else {
                createdCampaignId = String(campResp.json?.campaign?.id || campResp.json?.id || '');
                const linkedCheck = await httpJson(
                  `${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(trackedMedia.portrait.mediaId)}`,
                  { headers: authHeaders(idToken) }
                );
                const linkedIds: string[] = Array.isArray(linkedCheck.json?.asset?.linkedCampaigns)
                  ? linkedCheck.json.asset.linkedCampaigns.map((c: any) => String(c.id))
                  : [];
                record(
                  'Stage 4',
                  'Media linked to test video campaign',
                  linkedIds.includes(createdCampaignId) ? 'PASS' : 'FAIL',
                  `campaignId=${createdCampaignId}, linkedCount=${linkedIds.length}`
                );

                const delBlocked = await httpJson(
                  `${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(trackedMedia.portrait.mediaId)}`,
                  { method: 'DELETE', headers: authHeaders(idToken) }
                );
                const retryBlocked = await httpJson(
                  `${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(trackedMedia.portrait.mediaId)}/retry-delete`,
                  { method: 'POST', headers: authHeaders(idToken) }
                );
                const ok409 =
                  delBlocked.status === 409 &&
                  delBlocked.json?.code === 'IN_USE' &&
                  retryBlocked.status === 409 &&
                  retryBlocked.json?.code === 'IN_USE';
                record(
                  'Stage 4',
                  'HTTP 409 IN_USE guard on DELETE & retry-delete',
                  ok409 ? 'PASS' : 'FAIL',
                  `DELETE=${delBlocked.status} (${delBlocked.json?.code || ''}), retry-delete=${retryBlocked.status} (${retryBlocked.json?.code || ''})`
                );

                if (!secondIdToken) {
                  record(
                    'Stage 4',
                    'Cross-advertiser isolation',
                    'BLOCKED',
                    'TEST_ADVERTISER_SECOND_TOKEN not set.'
                  );
                } else {
                  const otherGet = await httpJson(
                    `${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(trackedMedia.portrait.mediaId)}`,
                    { headers: authHeaders(secondIdToken) }
                  );
                  const otherDel = await httpJson(
                    `${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(trackedMedia.portrait.mediaId)}`,
                    { method: 'DELETE', headers: authHeaders(secondIdToken) }
                  );
                  const otherRetry = await httpJson(
                    `${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(trackedMedia.portrait.mediaId)}/retry-delete`,
                    { method: 'POST', headers: authHeaders(secondIdToken) }
                  );
                  const isolated =
                    [403, 404].includes(otherGet.status) &&
                    [403, 404].includes(otherDel.status) &&
                    [403, 404].includes(otherRetry.status);
                  record(
                    'Stage 4',
                    'Cross-advertiser isolation',
                    isolated ? 'PASS' : 'FAIL',
                    `Account B GET=${otherGet.status}, DELETE=${otherDel.status}, retry-delete=${otherRetry.status}`
                  );
                }

                // Remove ONLY our RUN_ID-stamped campaign before race delete test
                if (createdCampaignId && createdCampaignName.includes(RUN_ID)) {
                  const rmCamp = await httpJson(
                    `${rawBaseUrl}/api/advertiser/campaigns/${encodeURIComponent(createdCampaignId)}`,
                    { method: 'DELETE', headers: authHeaders(idToken) },
                    CLEANUP_TIMEOUT_MS
                  );
                  if (rmCamp.status === 200) {
                    createdCampaignDeleted = true;
                  }
                }

                // ---------------------------------------------------------------
                // Stage 5 — Concurrent DELETE + retry-delete Race (Portrait 9:16)
                // ---------------------------------------------------------------
                const [r1, r2] = await Promise.allSettled([
                  httpJson(
                    `${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(trackedMedia.portrait.mediaId)}`,
                    { method: 'DELETE', headers: authHeaders(idToken) }
                  ),
                  httpJson(
                    `${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(trackedMedia.portrait.mediaId)}/retry-delete`,
                    { method: 'POST', headers: authHeaders(idToken) }
                  ),
                ]);
                const statuses = [r1, r2]
                  .map((r) => (r.status === 'fulfilled' ? r.value.status : 0))
                  .sort((a, b) => a - b);
                const raceOk = statuses[0] === 200 && (statuses[1] === 404 || statuses[1] === 409);
                if (statuses.includes(200)) {
                  trackedMedia.portrait.deletedViaApi = true;
                }
                record(
                  'Stage 5',
                  'Concurrent DELETE + retry-delete race (Portrait 9:16)',
                  raceOk ? 'PASS' : 'FAIL',
                  `Observed HTTP statuses=[${statuses.join(', ')}] (expected [200, 404|409])`
                );
              }
            }

            if (landscapeOk && trackedMedia.landscape.mediaId) {
              const retryLand = await httpJson(
                `${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(trackedMedia.landscape.mediaId)}/retry-delete`,
                { method: 'POST', headers: authHeaders(idToken) }
              );
              const landOk = retryLand.status === 200 && retryLand.json?.status === 'deleted';
              if (landOk) {
                trackedMedia.landscape.deletedViaApi = true;
              }
              record(
                'Stage 5',
                'Standalone retry-delete cleanup (Landscape 16:9)',
                landOk ? 'PASS' : 'FAIL',
                `HTTP ${retryLand.status} (status=${retryLand.json?.status || retryLand.json?.error || ''})`
              );
            }
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // Stage 5b — Direct Neon FOR UPDATE Lock Test (Fail-Closed Hostname Match)
    // -------------------------------------------------------------------------
    if (!previewDbUrl) {
      record(
        'Stage 5b',
        'Direct Neon FOR UPDATE lock test',
        'BLOCKED',
        'DATABASE_URL_PREVIEW not set in this shell; direct transactional row-lock test skipped.'
      );
    } else {
      const hostInfo = computeMaskedHost(previewDbUrl);
      const matchesProd = Boolean(prodDbUrl) && previewDbUrl === prodDbUrl;
      const hostMatched =
        hostInfo.isNeon &&
        !matchesProd &&
        Boolean(expectedMaskedHost) &&
        hostInfo.maskedHost === expectedMaskedHost;

      if (!hostMatched) {
        record(
          'Stage 5b',
          'Neon Preview host match (fail-closed)',
          'FAIL',
          `Refusing DB connection: isNeon=${hostInfo.isNeon}, matchesProd=${matchesProd}, localMaskedHost=${hostInfo.maskedHost}, healthMaskedHost=${expectedMaskedHost || 'missing'}`
        );
      } else {
        record(
          'Stage 5b',
          'Neon Preview host match (fail-closed)',
          'PASS',
          `Verified Neon Preview host match (${hostInfo.maskedHost}).`
        );
        try {
          const dbMod = await import('../server/db.ts');
          syntheticDbAssetId = `med_${RUN_ID}`;
          syntheticDbUid = `verify_${RUN_ID}`;
          await withTimeout(
            dbMod.pgUpsertAdvertiserVideoAsset({
              id: syntheticDbAssetId,
              advertiserUid: syntheticDbUid,
              blobUrl: `https://example.invalid/${RUN_ID}.mp4`,
              pathname: `advertisers/${syntheticDbUid}/videos/${RUN_ID}.mp4`,
              originalFilename: `${RUN_ID}.mp4`,
              contentType: 'video/mp4',
              sizeBytes: 1024,
              width: 1080,
              height: 1920,
              aspectRatio: '9:16',
              assetKind: 'video',
              uploadStatus: 'completed',
              processingStatus: 'ready',
            }),
            DB_TIMEOUT_MS,
            'synthetic DB row upsert'
          );
          const [lockA, lockB] = await withTimeout(
            Promise.all([
              dbMod.pgAcquireAdvertiserMediaDeleteLock(syntheticDbUid, syntheticDbAssetId),
              dbMod.pgAcquireAdvertiserMediaDeleteLock(syntheticDbUid, syntheticDbAssetId),
            ]),
            DB_TIMEOUT_MS,
            'concurrent FOR UPDATE lock check'
          );
          const okCount = [lockA, lockB].filter((x) => x.ok).length;
          const conflictCount = [lockA, lockB].filter(
            (x) => !x.ok && x.status === 409 && x.code === 'DELETE_IN_PROGRESS'
          ).length;
          const atomicOk = okCount === 1 && conflictCount === 1;
          record(
            'Stage 5b',
            'Direct Neon FOR UPDATE lock test',
            atomicOk ? 'PASS' : 'FAIL',
            `okCount=${okCount}, deleteInProgressConflicts=${conflictCount} (expected 1 and 1)`
          );
        } catch (err) {
          record('Stage 5b', 'Direct Neon FOR UPDATE lock test', 'FAIL', redactSecrets(err));
        }
      }
    }
  } finally {
    await runScopedCleanup();
  }

  printMatrix();
  const hasFail = results.some((r) => r.status === 'FAIL');
  const hasCleanupFail = cleanupEntries.some((c) => c.status === 'FAILED');
  process.exit(hasFail || hasCleanupFail ? 1 : 0);
}

run().catch(async (err) => {
  console.error('VERIFICATION SCRIPT ERROR:', redactSecrets(err));
  await runScopedCleanup().catch(() => {});
  printMatrix();
  process.exit(1);
});
