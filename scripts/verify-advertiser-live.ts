/**
 * Shortlinku Advertiser Center — Reusable Live Preview Verification CLI
 *
 * Strictly safe, secret-free, Preview-only verification harness:
 * - Fails closed unless GET /api/healthz confirms isolatedFromProduction === true
 *   and runtimeEnvironment === 'preview'.
 * - Never prints secrets, tokens, or database URLs.
 * - Never alters balances, revenue, Production, Publisher, or Admin data.
 * - Auto-cleans ONLY the exact timestamped test records/blobs created in this run.
 *
 * Usage:
 *   PREVIEW_BASE_URL="https://<your-preview>.vercel.app" \
 *   TEST_ADVERTISER_ID_TOKEN="<short-lived-firebase-id-token>" \
 *   npx tsx scripts/verify-advertiser-live.ts
 *
 * Optional env vars:
 *   TEST_ADVERTISER_SECOND_TOKEN="<second-advertiser-firebase-id-token>"
 *   DATABASE_URL_PREVIEW="<neon-preview-connection-string>"
 */

import crypto from 'node:crypto';
import { put, del } from '@vercel/blob';

type CheckStatus = 'PASS' | 'FAIL' | 'BLOCKED';

interface CheckResult {
  stage: string;
  name: string;
  status: CheckStatus;
  detail: string;
}

const results: CheckResult[] = [];
const record = (stage: string, name: string, status: CheckStatus, detail: string) => {
  results.push({ stage, name, status, detail });
  console.log(`[${status}] ${stage} :: ${name} — ${detail}`);
};

const rawBaseUrl = String(process.env.PREVIEW_BASE_URL || '').trim().replace(/\/+$/, '');
const idToken = String(process.env.TEST_ADVERTISER_ID_TOKEN || '').trim();
const secondIdToken = String(process.env.TEST_ADVERTISER_SECOND_TOKEN || '').trim();
const hasPreviewDbEnv = Boolean(String(process.env.DATABASE_URL_PREVIEW || '').trim());

const RUN_ID = `sl_live_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

// Minimal valid 1x1 PNG (68 bytes) for fast, zero-cost Blob lifecycle testing
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

async function httpJson(
  url: string,
  init: RequestInit = {}
): Promise<{ status: number; json: any; text: string }> {
  const resp = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(15000),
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

async function run() {
  if (!rawBaseUrl || !/^https?:\/\//i.test(rawBaseUrl)) {
    record('Stage 0', 'PREVIEW_BASE_URL validation', 'BLOCKED', 'Set PREVIEW_BASE_URL (e.g. https://<your-preview>.vercel.app) before running.');
    printMatrix();
    process.exit(0);
  }

  // ---------------------------------------------------------------------------
  // Stage 0 — Hard Safety Gate (NEVER touch Production)
  // ---------------------------------------------------------------------------
  const health = await httpJson(`${rawBaseUrl}/api/healthz`);
  if (health.status !== 200 || !health.json) {
    record('Stage 0', '/api/healthz reachable', 'FAIL', `Expected 200 JSON, got HTTP ${health.status}`);
    printMatrix();
    process.exit(1);
  }

  const isPreview =
    String(health.json.runtimeEnvironment || '').toLowerCase() === 'preview' &&
    health.json.isolatedFromProduction === true &&
    health.json.dbSourceVar === 'DATABASE_URL_PREVIEW';

  if (!isPreview) {
    record(
      'Stage 0',
      'Preview isolation safety gate',
      'FAIL',
      `Refusing to run: runtimeEnvironment=${health.json.runtimeEnvironment}, isolatedFromProduction=${health.json.isolatedFromProduction}, dbSourceVar=${health.json.dbSourceVar}`
    );
    printMatrix();
    process.exit(1);
  }

  record(
    'Stage 0',
    'Preview isolation safety gate',
    'PASS',
    `healthy=${health.json.ok}, dbSourceVar=DATABASE_URL_PREVIEW, isolatedFromProduction=true, schemaReady=${health.json.schemaReady}, select1=${health.json.select1}`
  );

  // ---------------------------------------------------------------------------
  // Stage 1 — Unauthenticated & Forged Auth Regression Checks
  // ---------------------------------------------------------------------------
  const authProbes: Array<{ method: string; path: string; auth?: string; body?: string; expected: number[] }> = [
    { method: 'GET', path: '/api/advertiser/campaigns', expected: [401] },
    { method: 'GET', path: '/api/advertiser/media', expected: [401] },
    { method: 'GET', path: '/api/advertiser/audience-presets', expected: [401] },
    { method: 'DELETE', path: `/api/advertiser/media/${RUN_ID}`, expected: [401] },
    { method: 'POST', path: `/api/advertiser/media/${RUN_ID}/retry-delete`, expected: [401] },
    { method: 'DELETE', path: `/api/advertiser/media/${RUN_ID}`, auth: 'Bearer forged.invalid.jwt', expected: [401] },
    { method: 'POST', path: `/api/advertiser/media/${RUN_ID}/retry-delete`, auth: 'Bearer forged.invalid.jwt', expected: [401] },
    {
      method: 'POST',
      path: '/api/advertiser/upload-creative',
      auth: 'Bearer forged.invalid.jwt',
      body: JSON.stringify({ type: 'blob.generate-client-token', payload: { pathname: 'advertisers/x/images/a.png' } }),
      expected: [401, 403],
    },
  ];

  let authAllOk = true;
  const authFailures: string[] = [];
  for (const p of authProbes) {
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
  }
  record(
    'Stage 1',
    'Unauth & forged-token guards',
    authAllOk ? 'PASS' : 'FAIL',
    authAllOk ? `All ${authProbes.length} probes rejected with expected 401/403` : `Unexpected: ${authFailures.join(', ')}`
  );

  // Track ONLY resources created by this run for guaranteed teardown
  let createdCampaignId = '';
  let createdMediaId = '';
  let createdBlobUrl = '';
  let syntheticDbAssetId = '';
  const createdPresetId = '';

  try {
    // -------------------------------------------------------------------------
    // Stage 2 — Authenticated Media, Blob Upload & HTTP 409 Active/Pending Guard
    // -------------------------------------------------------------------------
    if (!idToken) {
      record(
        'Stage 2',
        'Authenticated media & 409 guard',
        'BLOCKED',
        'TEST_ADVERTISER_ID_TOKEN not set; skipping live authenticated API & Blob upload tests.'
      );
      record(
        'Stage 3',
        'Concurrent delete atomic lock',
        'BLOCKED',
        'TEST_ADVERTISER_ID_TOKEN not set; skipping authenticated concurrent retry-delete test.'
      );
    } else {
      const mediaList = await httpJson(`${rawBaseUrl}/api/advertiser/media`, {
        headers: authHeaders(idToken),
      });
      if (mediaList.status !== 200) {
        record('Stage 2', 'GET /api/advertiser/media', 'FAIL', `HTTP ${mediaList.status}: ${mediaList.json?.error || 'failed'}`);
      } else {
        const blobReady = Boolean(mediaList.json?.blobConfigured);
        record(
          'Stage 2',
          'Advertiser auth & Blob readiness',
          'PASS',
          `Authenticated OK; blobConfigured=${blobReady}, existingItems=${Array.isArray(mediaList.json?.items) ? mediaList.json.items.length : 0}`
        );

        // Obtain owner UID from campaigns or media metadata; fall back to token sub claim (non-sensitive)
        let ownerUid = '';
        const tokenParts = idToken.split('.');
        if (tokenParts.length === 3) {
          try {
            const payload = JSON.parse(Buffer.from(tokenParts[1], 'base64url').toString('utf8'));
            ownerUid = String(payload.user_id || payload.sub || '').replace(/[^a-zA-Z0-9_-]/g, '');
          } catch {
            ownerUid = '';
          }
        }

        // Upload tiny test PNG to Vercel Blob if BLOB_READ_WRITE_TOKEN is present locally or verify via handleUpload metadata
        const localBlobToken = String(process.env.BLOB_READ_WRITE_TOKEN || '').trim();
        if (!blobReady) {
          record('Stage 2', 'Vercel Blob upload test', 'BLOCKED', 'Server reported blobConfigured=false (BLOB_READ_WRITE_TOKEN missing on Preview).');
        } else if (!localBlobToken || !ownerUid) {
          record(
            'Stage 2',
            'Vercel Blob direct put test',
            'BLOCKED',
            'Set BLOB_READ_WRITE_TOKEN (Preview) externally to execute automated headless Blob upload+del, or upload a test image manually in Media Library UI.'
          );
        } else {
          const pathname = `advertisers/${ownerUid}/images/${RUN_ID}.png`;
          const blob = await put(pathname, TINY_PNG, {
            access: 'public',
            contentType: 'image/png',
            addRandomSuffix: true,
            token: localBlobToken,
          });
          createdBlobUrl = blob.url;

          const confirm = await httpJson(`${rawBaseUrl}/api/advertiser/upload-creative`, {
            method: 'POST',
            headers: authHeaders(idToken, { 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              action: 'confirm_media',
              blobUrl: blob.url,
              pathname: blob.pathname,
              originalFilename: `${RUN_ID}.png`,
              contentType: 'image/png',
              sizeBytes: TINY_PNG.length,
              width: 1,
              height: 1,
              aspectRatio: '1:1',
              assetKind: 'image',
            }),
          });

          if (confirm.status !== 200 || !confirm.json?.asset?.id) {
            record('Stage 2', 'Confirm Blob metadata in Neon', 'FAIL', `HTTP ${confirm.status}: ${confirm.json?.error || 'no asset id'}`);
          } else {
            createdMediaId = String(confirm.json.asset.id);
            record('Stage 2', 'Blob upload & Neon metadata sync', 'PASS', `Uploaded & registered test media id=${createdMediaId}`);

            // Create test campaign referencing the uploaded Blob URL (pending_review/active)
            const campResp = await httpJson(`${rawBaseUrl}/api/advertiser/campaigns`, {
              method: 'POST',
              headers: authHeaders(idToken, { 'Content-Type': 'application/json' }),
              body: JSON.stringify({
                name: `__${RUN_ID}__`,
                title: `Live Verify ${RUN_ID}`,
                adType: 'banner',
                destinationUrl: 'https://example.com',
                imageUrl: createdBlobUrl,
                pricingModel: 'cpm',
                bidRate: 0.5,
                dailyBudget: 0,
                totalBudget: 0,
              }),
            });

            if (campResp.status !== 200 && campResp.status !== 201) {
              record('Stage 2', 'Create test campaign', 'FAIL', `HTTP ${campResp.status}: ${campResp.json?.error || 'failed'}`);
            } else {
              createdCampaignId = String(campResp.json?.campaign?.id || campResp.json?.id || '');
              const delBlocked = await httpJson(`${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(createdMediaId)}`, {
                method: 'DELETE',
                headers: authHeaders(idToken),
              });
              const retryBlocked = await httpJson(`${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(createdMediaId)}/retry-delete`, {
                method: 'POST',
                headers: authHeaders(idToken),
              });
              const ok409 = delBlocked.status === 409 && retryBlocked.status === 409;
              record(
                'Stage 2',
                'HTTP 409 protection while used by campaign',
                ok409 ? 'PASS' : 'FAIL',
                `DELETE=${delBlocked.status} (${delBlocked.json?.code || ''}), retry-delete=${retryBlocked.status} (${retryBlocked.json?.code || ''})`
              );

              // Stage 4 — Cross-Advertiser Isolation Check (before deleting campaign/media)
              if (!secondIdToken) {
                record('Stage 4', 'Cross-advertiser isolation', 'BLOCKED', 'TEST_ADVERTISER_SECOND_TOKEN not set.');
              } else {
                const otherGet = await httpJson(`${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(createdMediaId)}`, {
                  headers: authHeaders(secondIdToken),
                });
                const otherRetry = await httpJson(`${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(createdMediaId)}/retry-delete`, {
                  method: 'POST',
                  headers: authHeaders(secondIdToken),
                });
                const isolated = [403, 404].includes(otherGet.status) && [403, 404].includes(otherRetry.status);
                record(
                  'Stage 4',
                  'Cross-advertiser isolation',
                  isolated ? 'PASS' : 'FAIL',
                  `Account B GET=${otherGet.status}, retry-delete=${otherRetry.status}`
                );
              }

              // Remove test campaign reference to test Stage 3 concurrent delete & atomic lock
              if (createdCampaignId) {
                const rmCamp = await httpJson(`${rawBaseUrl}/api/advertiser/campaigns/${encodeURIComponent(createdCampaignId)}`, {
                  method: 'DELETE',
                  headers: authHeaders(idToken),
                });
                if (rmCamp.status === 200) {
                  createdCampaignId = '';
                }
              }

              // Stage 3 — Fire concurrent DELETE + retry-delete simultaneously
              const [r1, r2] = await Promise.allSettled([
                httpJson(`${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(createdMediaId)}`, {
                  method: 'DELETE',
                  headers: authHeaders(idToken),
                }),
                httpJson(`${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(createdMediaId)}/retry-delete`, {
                  method: 'POST',
                  headers: authHeaders(idToken),
                }),
              ]);
              const statuses = [r1, r2].map((r) => (r.status === 'fulfilled' ? r.value.status : 0)).sort();
              const raceOk = statuses[0] === 200 && (statuses[1] === 404 || statuses[1] === 409);
              if (statuses.includes(200)) {
                createdBlobUrl = '';
                createdMediaId = '';
              }
              record(
                'Stage 3',
                'Concurrent DELETE + retry-delete race',
                raceOk ? 'PASS' : 'FAIL',
                `Observed HTTP statuses=[${statuses.join(', ')}] (expected [200, 404|409])`
              );
            }
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // Stage 3b — Direct Neon FOR UPDATE Atomic Lock Test (optional DATABASE_URL_PREVIEW)
    // -------------------------------------------------------------------------
    if (!hasPreviewDbEnv) {
      record(
        'Stage 3b',
        'Direct Neon FOR UPDATE lock test',
        'BLOCKED',
        'DATABASE_URL_PREVIEW not set in this shell; direct transactional row-lock test skipped.'
      );
    } else {
      const dbMod = await import('../server/db.ts');
      syntheticDbAssetId = `med_${RUN_ID}`;
      const synthUid = `verify_${RUN_ID}`;
      const synthUrl = `https://example.invalid/${RUN_ID}.mp4`;
      await dbMod.pgUpsertAdvertiserVideoAsset({
        id: syntheticDbAssetId,
        advertiserUid: synthUid,
        blobUrl: synthUrl,
        pathname: `advertisers/${synthUid}/videos/${RUN_ID}.mp4`,
        originalFilename: `${RUN_ID}.mp4`,
        contentType: 'video/mp4',
        sizeBytes: 1,
        assetKind: 'video',
        uploadStatus: 'completed',
        processingStatus: 'ready',
      });
      const [lockA, lockB] = await Promise.all([
        dbMod.pgAcquireAdvertiserMediaDeleteLock(synthUid, syntheticDbAssetId),
        dbMod.pgAcquireAdvertiserMediaDeleteLock(synthUid, syntheticDbAssetId),
      ]);
      const okCount = [lockA, lockB].filter((x) => x.ok).length;
      const conflictCount = [lockA, lockB].filter((x) => !x.ok && x.status === 409 && x.code === 'DELETE_IN_PROGRESS').length;
      const atomicOk = okCount === 1 && conflictCount === 1;
      record(
        'Stage 3b',
        'Direct Neon FOR UPDATE lock test',
        atomicOk ? 'PASS' : 'FAIL',
        `okCount=${okCount}, deleteInProgressConflicts=${conflictCount} (expected 1 and 1)`
      );
    }
  } finally {
    // -------------------------------------------------------------------------
    // Stage 5 — Guaranteed Auto-Cleanup (ONLY resources created by this run)
    // -------------------------------------------------------------------------
    if (createdCampaignId && idToken) {
      await httpJson(`${rawBaseUrl}/api/advertiser/campaigns/${encodeURIComponent(createdCampaignId)}`, {
        method: 'DELETE',
        headers: authHeaders(idToken),
      }).catch(() => {});
    }
    if (createdMediaId && idToken) {
      await httpJson(`${rawBaseUrl}/api/advertiser/media/${encodeURIComponent(createdMediaId)}`, {
        method: 'DELETE',
        headers: authHeaders(idToken),
      }).catch(() => {});
    }
    if (createdBlobUrl && process.env.BLOB_READ_WRITE_TOKEN) {
      await del(createdBlobUrl, { token: process.env.BLOB_READ_WRITE_TOKEN }).catch(() => {});
    }
    if (createdPresetId && idToken) {
      await httpJson(`${rawBaseUrl}/api/advertiser/audience-presets/${encodeURIComponent(createdPresetId)}`, {
        method: 'DELETE',
        headers: authHeaders(idToken),
      }).catch(() => {});
    }
    if (syntheticDbAssetId && hasPreviewDbEnv) {
      try {
        const dbMod = await import('../server/db.ts');
        await dbMod.query('DELETE FROM advertiser_video_assets WHERE id = $1', [syntheticDbAssetId]);
      } catch {
        // non-fatal teardown note
      }
    }
  }

  printMatrix();
  const hasFail = results.some((r) => r.status === 'FAIL');
  process.exit(hasFail ? 1 : 0);
}

function printMatrix() {
  const counts = {
    PASS: results.filter((r) => r.status === 'PASS').length,
    FAIL: results.filter((r) => r.status === 'FAIL').length,
    BLOCKED: results.filter((r) => r.status === 'BLOCKED').length,
  };
  console.log('\n=== SHORTLINKU ADVERTISER LIVE VERIFICATION MATRIX ===');
  console.log(JSON.stringify({ runId: RUN_ID, counts }, null, 2));
}

run().catch((err) => {
  console.error('VERIFICATION SCRIPT ERROR:', err?.message || String(err));
  process.exit(1);
});
