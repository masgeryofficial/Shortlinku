/**
 * Isolated unit & security verification for Cloudflare Worker modules.
 * Strictly zero production access, zero real email delivery, zero fake pass claims.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  constantTimeEqual,
  verifyAdminToken,
  verifyFirebaseIdToken,
  verifyLocalUserToken,
  verifyUserToken,
} from '../cloudflare/auth.ts';
import {
  DB_CONNECTION_TIMEOUT_MS,
  DB_QUERY_TIMEOUT_MS,
  DB_STATEMENT_TIMEOUT_MS,
  databaseQuery,
  isAccountAllowed,
  isAdminRole,
  withDatabaseClient,
  type CloudflareUserRow,
  type DatabaseClientOptions,
} from '../cloudflare/database.ts';
import {
  applyCorsHeaders,
  buildCorsPreflightResponse,
  isBlockedHostname,
  isPrivateOrReservedIp,
  isProxyLoopDetected,
  isValidIpAddress,
  PROXY_HOP_HEADER,
  proxyFirebaseAuth,
  resolveAllowedClientOrigin,
  sendEmailViaHttpApi,
  validateTrustedOutboundUrl,
  verifyHostResolvesPublicOnly,
  WORKER_PROXY_HOP_TAG,
} from '../cloudflare/helpers.ts';
import {
  probeCloudflareWorkerHealth,
  resolveCloudflareWorkerUrl,
  sendCloudflareRealtimeBroadcast,
} from '../server/cloudflareBridge.ts';
import { resolveRealtimeWsUrl } from '../src/lib/realtimeWsUrl.ts';
import { build as esbuildBundle } from 'esbuild';
import os from 'node:os';
import { pathToFileURL } from 'node:url';

interface TestWorkerEnv {
  REALTIME_HUB: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(req: Request): Promise<Response> };
  };
  REALTIME_INTERNAL_SECRET?: string;
  APP_RUNTIME_ENV?: string;
  ORIGIN_API_URL?: string;
  ALLOWED_ORIGIN_HOSTS?: string;
  ALLOWED_CLIENT_ORIGINS?: string;
  HYPERDRIVE?: { connectionString: string };
}

async function loadWorkerModule(): Promise<{ fetch: (req: Request, env: TestWorkerEnv) => Promise<Response> }> {
  const outFile = path.join(os.tmpdir(), `sl-worker-test-${process.pid}-${Date.now()}.mjs`);
  await esbuildBundle({
    entryPoints: [path.resolve(process.cwd(), 'cloudflare/worker.ts')],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    outfile: outFile,
    plugins: [
      {
        name: 'stub-cloudflare-runtime',
        setup(builder) {
          builder.onResolve({ filter: /^cloudflare:/ }, (args) => ({
            path: args.path,
            namespace: 'cf-stub',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'cf-stub' }, () => ({
            contents: 'export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }',
            loader: 'js',
          }));
          builder.onResolve({ filter: /^pg$/ }, (args) => ({
            path: args.path,
            namespace: 'pg-stub',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'pg-stub' }, () => ({
            contents: 'export class Client { async connect() {} async query() { return { rows: [] }; } async end() {} }',
            loader: 'js',
          }));
        },
      },
    ],
  });
  try {
    const mod = (await import(pathToFileURL(outFile).href)) as {
      default: { fetch: (req: Request, env: TestWorkerEnv) => Promise<Response> };
    };
    return mod.default;
  } finally {
    fs.rmSync(outFile, { force: true });
  }
}

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`[PASS] ${name}`);
}

function signHmacToken(payload: Record<string, unknown>, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.fake_sig`;
}

function stripJsoncComments(raw: string): string {
  return raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

async function run() {
  console.log('=== Shortlinku Cloudflare Worker Security & Isolation Verification ===');

  // 1. Constant-time compare
  await check('constantTimeEqual rejects empty, mismatch length, and differing bytes', () => {
    assert.equal(constantTimeEqual('', ''), false);
    assert.equal(constantTimeEqual('abc', 'abcd'), false);
    assert.equal(constantTimeEqual('abc', 'abd'), false);
    assert.equal(constantTimeEqual('secret-123', 'secret-123'), true);
  });

  // 2. Auth secret hardening & strict environment isolation
  await check('Auth fails closed when explicit secrets are missing (no API-key or cross-secret fallback)', async () => {
    const apiKey = 'fake-firebase-api-key-only';
    const derivedAdminSecret = crypto
      .createHash('sha256')
      .update(`${apiKey}:shortlinku-admin-panel`)
      .digest('hex');
    const derivedUserSecret = crypto
      .createHash('sha256')
      .update(`${apiKey}:shortlinku-user-session`)
      .digest('hex');

    const forgedAdmin = signHmacToken({ u: 'evil', role: 'admin', exp: Date.now() + 60_000 }, derivedAdminSecret);
    assert.equal(await verifyAdminToken(forgedAdmin, { FIREBASE_WEB_API_KEY: apiKey }), null);

    const forgedUser = `slu_tok.${signHmacToken({ uid: 'u1', email: 'a@b.com', exp: Date.now() + 60_000 }, derivedUserSecret)}`;
    assert.equal(await verifyLocalUserToken(forgedUser, { FIREBASE_WEB_API_KEY: apiKey }), null);

    // Cross-secret fallback must be rejected: ADMIN_SESSION_SECRET cannot verify user tokens.
    const adminSecret = 'distinct-admin-secret-01';
    const crossUser = `slu_tok.${signHmacToken({ uid: 'u1', email: 'a@b.com', exp: Date.now() + 60_000 }, adminSecret)}`;
    assert.equal(await verifyLocalUserToken(crossUser, { ADMIN_SESSION_SECRET: adminSecret }), null);
  });

  await check('Auth rejects reused identical secrets across user/admin/realtime roles', async () => {
    const shared = 'same-secret-reused-bad';
    const userTok = `slu_tok.${signHmacToken({ uid: 'u1', email: 'a@b.com', exp: Date.now() + 60_000 }, shared)}`;
    const adminTok = signHmacToken({ u: 'Admin', role: 'admin', exp: Date.now() + 60_000 }, shared);

    assert.equal(
      await verifyLocalUserToken(userTok, { USER_SESSION_SECRET: shared, ADMIN_SESSION_SECRET: shared }),
      null,
    );
    assert.equal(
      await verifyAdminToken(adminTok, { ADMIN_SESSION_SECRET: shared, REALTIME_INTERNAL_SECRET: shared }),
      null,
    );
  });

  await check('verifyAdminToken and verifyUserToken accept valid isolated secrets and reject invalid/expired tokens', async () => {
    const env = {
      ADMIN_SESSION_SECRET: 'test-admin-secret-unique',
      USER_SESSION_SECRET: 'test-user-secret-unique',
      REALTIME_INTERNAL_SECRET: 'test-realtime-secret-unique',
    };
    const validAdmin = signHmacToken({ u: 'Admin', role: 'admin', exp: Date.now() + 60_000 }, env.ADMIN_SESSION_SECRET);
    const expiredAdmin = signHmacToken({ u: 'Admin', role: 'admin', exp: Date.now() - 1000 }, env.ADMIN_SESSION_SECRET);
    const wrongRole = signHmacToken({ u: 'User', role: 'publisher', exp: Date.now() + 60_000 }, env.ADMIN_SESSION_SECRET);
    const tampered = `${validAdmin.split('.')[0]}.bad_signature`;

    assert.equal((await verifyAdminToken(validAdmin, env))?.u, 'Admin');
    assert.equal(await verifyAdminToken(expiredAdmin, env), null);
    assert.equal(await verifyAdminToken(wrongRole, env), null);
    assert.equal(await verifyAdminToken(tampered, env), null);

    const validUser = `slu_tok.${signHmacToken({ uid: 'uid_42', email: 'user@example.com', emailVerified: true, exp: Date.now() + 60_000 }, env.USER_SESSION_SECRET)}`;
    const expiredUser = `slu_tok.${signHmacToken({ uid: 'uid_42', email: 'user@example.com', emailVerified: true, exp: Date.now() - 1000 }, env.USER_SESSION_SECRET)}`;
    const verified = await verifyUserToken(validUser, env);
    assert.equal(verified?.uid, 'uid_42');
    assert.equal(verified?.emailVerified, true);
    assert.equal(await verifyUserToken(expiredUser, env), null);
  });

  await check('verifyFirebaseIdToken binds verification to FIREBASE_PROJECT_ID and rejects cross-project tokens', async () => {
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response('{}', { status: 500 });
    };

    try {
      const prodJwt = makeFakeJwt({
        exp: Math.floor(Date.now() / 1000) + 3600,
        aud: 'gen-lang-client-0762216777',
        iss: 'https://securetoken.google.com/gen-lang-client-0762216777',
      });

      // Missing FIREBASE_PROJECT_ID -> fails closed without calling Google.
      assert.equal(await verifyFirebaseIdToken(prodJwt, { FIREBASE_WEB_API_KEY: 'staging-key' }), null);
      assert.equal(fetchCalls, 0);

      // Staging project configured -> rejects production JWT audience/issuer without calling Google.
      assert.equal(
        await verifyFirebaseIdToken(prodJwt, {
          FIREBASE_PROJECT_ID: 'shortlinku-staging-isolated',
          FIREBASE_WEB_API_KEY: 'staging-key',
        }),
        null,
      );
      assert.equal(fetchCalls, 0);

      // Expired JWT -> fails closed without calling Google.
      const expiredStagingJwt = makeFakeJwt({
        exp: Math.floor(Date.now() / 1000) - 10,
        aud: 'shortlinku-staging-isolated',
        iss: 'https://securetoken.google.com/shortlinku-staging-isolated',
        sub: 'uid_expected_123',
      });
      assert.equal(
        await verifyFirebaseIdToken(expiredStagingJwt, {
          FIREBASE_PROJECT_ID: 'shortlinku-staging-isolated',
          FIREBASE_WEB_API_KEY: 'staging-key',
        }),
        null,
      );
      assert.equal(fetchCalls, 0);

      // Non-numeric exp claim -> fails closed without calling Google.
      const nanExpJwt = makeFakeJwt({
        exp: 'not-a-number',
        aud: 'shortlinku-staging-isolated',
        iss: 'https://securetoken.google.com/shortlinku-staging-isolated',
        sub: 'uid_expected_123',
      });
      assert.equal(
        await verifyFirebaseIdToken(nanExpJwt, {
          FIREBASE_PROJECT_ID: 'shortlinku-staging-isolated',
          FIREBASE_WEB_API_KEY: 'staging-key',
        }),
        null,
      );
      assert.equal(fetchCalls, 0);

      // Wrong issuer with matching audience -> fails closed without calling Google.
      const wrongIssJwt = makeFakeJwt({
        exp: Math.floor(Date.now() / 1000) + 3600,
        aud: 'shortlinku-staging-isolated',
        iss: 'https://securetoken.google.com/other-project-id',
        sub: 'uid_expected_123',
      });
      assert.equal(
        await verifyFirebaseIdToken(wrongIssJwt, {
          FIREBASE_PROJECT_ID: 'shortlinku-staging-isolated',
          FIREBASE_WEB_API_KEY: 'staging-key',
        }),
        null,
      );
      assert.equal(fetchCalls, 0);

      // Missing sub claim -> fails closed without calling Google.
      const noSubJwt = makeFakeJwt({
        exp: Math.floor(Date.now() / 1000) + 3600,
        aud: 'shortlinku-staging-isolated',
        iss: 'https://securetoken.google.com/shortlinku-staging-isolated',
      });
      assert.equal(
        await verifyFirebaseIdToken(noSubJwt, {
          FIREBASE_PROJECT_ID: 'shortlinku-staging-isolated',
          FIREBASE_WEB_API_KEY: 'staging-key',
        }),
        null,
      );
      assert.equal(fetchCalls, 0);

      // Identity Toolkit localId mismatch with JWT sub -> rejected.
      const validStagingJwt = makeFakeJwt({
        exp: Math.floor(Date.now() / 1000) + 3600,
        aud: 'shortlinku-staging-isolated',
        iss: 'https://securetoken.google.com/shortlinku-staging-isolated',
        sub: 'uid_expected_123',
      });
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            users: [{ localId: 'uid_different_999', email: 'u@example.com', emailVerified: true }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      assert.equal(
        await verifyFirebaseIdToken(validStagingJwt, {
          FIREBASE_PROJECT_ID: 'shortlinku-staging-isolated',
          FIREBASE_WEB_API_KEY: 'staging-key',
        }),
        null,
      );

      // Matching sub === localId -> accepted.
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            users: [{ localId: 'uid_expected_123', email: 'u@example.com', emailVerified: true }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      const okIdentity = await verifyFirebaseIdToken(validStagingJwt, {
        FIREBASE_PROJECT_ID: 'shortlinku-staging-isolated',
        FIREBASE_WEB_API_KEY: 'staging-key',
      });
      assert.equal(okIdentity?.uid, 'uid_expected_123');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  // 3. Database lifecycle & account guards
  await check('withDatabaseClient enforces timeouts, runs connect() inside try/finally, and orders waitUntil after query completion', async () => {
    assert.ok(DB_CONNECTION_TIMEOUT_MS > 0);
    assert.ok(DB_QUERY_TIMEOUT_MS > 0);
    assert.ok(DB_STATEMENT_TIMEOUT_MS > 0);

    // Success path ordering
    const events: string[] = [];
    const capturedOptsHolder: { current: DatabaseClientOptions | null } = { current: null };
    const fakeWaitUntilPromises: Promise<unknown>[] = [];
    const ctx = {
      waitUntil(promise: Promise<unknown>) {
        events.push('waitUntil');
        fakeWaitUntilPromises.push(promise);
      },
    };

    const out = await withDatabaseClient(
      { HYPERDRIVE: { connectionString: 'postgres://placeholder-local-test' } },
      async (client) => {
        events.push('query:start');
        await client.query('SELECT 1');
        events.push('query:end');
        return 'ok';
      },
      ctx,
      (opts) => {
        capturedOptsHolder.current = opts;
        return {
          async connect() {
            events.push('connect');
          },
          async query() {
            return { rows: [] };
          },
          async end() {
            events.push('end');
          },
        };
      },
    );
    await Promise.all(fakeWaitUntilPromises);
    assert.equal(out, 'ok');
    assert.equal(capturedOptsHolder.current?.query_timeout, DB_QUERY_TIMEOUT_MS);
    assert.equal(capturedOptsHolder.current?.statement_timeout, DB_STATEMENT_TIMEOUT_MS);
    assert.deepEqual(events, ['connect', 'query:start', 'query:end', 'end', 'waitUntil']);

    // Query failure still cleans up
    const queryErrEvents: string[] = [];
    await assert.rejects(
      () =>
        withDatabaseClient(
          { HYPERDRIVE: { connectionString: 'postgres://placeholder-local-test' } },
          async () => {
            queryErrEvents.push('query:throw');
            throw new Error('boom-query');
          },
          undefined,
          () => ({
            async connect() {
              queryErrEvents.push('connect');
            },
            async query() {
              return { rows: [] };
            },
            async end() {
              queryErrEvents.push('end');
            },
          }),
        ),
      /boom-query/,
    );
    assert.deepEqual(queryErrEvents, ['connect', 'query:throw', 'end']);

    // connect() failure still cleans up
    const connectErrEvents: string[] = [];
    await assert.rejects(
      () =>
        withDatabaseClient(
          { HYPERDRIVE: { connectionString: 'postgres://placeholder-local-test' } },
          async () => 'never',
          undefined,
          () => ({
            async connect() {
              connectErrEvents.push('connect:throw');
              throw new Error('boom-connect');
            },
            async query() {
              return { rows: [] };
            },
            async end() {
              connectErrEvents.push('end');
            },
          }),
        ),
      /boom-connect/,
    );
    assert.deepEqual(connectErrEvents, ['connect:throw', 'end']);
  });

  await check('isAccountAllowed blocks inactive/deletion states and databaseQuery fails cleanly without Hyperdrive', async () => {
    const base: CloudflareUserRow = {
      uid: 'u1',
      username: 'demo',
      email: 'demo@example.com',
      role: 'publisher',
      status: 'active',
      account_status: 'active',
      deletion_status: 'none',
    };
    assert.equal(isAccountAllowed(base), true);
    for (const bad of ['deleted', 'disabled', 'suspended', 'banned', 'blocked', 'deactivated', 'pending_deletion']) {
      assert.equal(isAccountAllowed({ ...base, status: bad }), false, `status=${bad}`);
      assert.equal(isAccountAllowed({ ...base, account_status: bad }), false, `account_status=${bad}`);
      assert.equal(isAccountAllowed({ ...base, deletion_status: bad }), false, `deletion_status=${bad}`);
    }
    assert.equal(isAdminRole('admin'), true);
    assert.equal(isAdminRole('super_admin'), true);
    assert.equal(isAdminRole('publisher'), false);

    await assert.rejects(
      () => databaseQuery({}, 'SELECT 1 AS ok'),
      /Hyperdrive connection is not configured/,
    );
  });

  // 4. Comprehensive IPv4 / IPv6 SSRF validation (fail-closed)
  await check('isValidIpAddress and isPrivateOrReservedIp block all private/reserved IPv4/IPv6 ranges and fail closed', () => {
    assert.equal(isValidIpAddress('8.8.8.8'), 4);
    assert.equal(isValidIpAddress('999.1.1.1'), 0);
    assert.equal(isValidIpAddress('2001:4860:4860::8888'), 6);
    assert.equal(isValidIpAddress('0:0:0:0:0:ffff:127.0.0.1'), 6);
    assert.equal(isValidIpAddress('fe80::1%eth0'), 0);
    assert.equal(isValidIpAddress('not-an-ip'), 0);

    const blockedIps = [
      '',
      'not-an-ip',
      'fe80::1%eth0',
      '0.0.0.0',
      '10.0.0.5',
      '100.64.0.1',
      '127.0.0.1',
      '169.254.169.254',
      '172.16.0.1',
      '192.0.0.1',
      '192.0.2.1',
      '192.88.99.1',
      '192.168.1.10',
      '198.18.0.1',
      '198.51.100.1',
      '203.0.113.1',
      '224.0.0.1',
      '240.0.0.1',
      '255.255.255.255',
      '::',
      '0:0:0:0:0:0:0:0',
      '::1',
      '0:0:0:0:0:0:0:1',
      '::127.0.0.1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:8.8.8.8',
      '0:0:0:0:0:ffff:127.0.0.1',
      '64:ff9b::127.0.0.1',
      '64:ff9b:1::1',
      '100::1',
      '2001:0000::1',
      '2001:db8::1',
      '2002:7f00:0001::',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'fe81::1',
      'febf::1',
      'fec0::1',
      'ff02::1',
    ];
    for (const ip of blockedIps) {
      assert.equal(isPrivateOrReservedIp(ip), true, `Expected blocked: "${ip}"`);
    }

    assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
    assert.equal(isPrivateOrReservedIp('1.1.1.1'), false);
    assert.equal(isPrivateOrReservedIp('2001:4860:4860::8888'), false);
  });

  // 5. Trusted outbound URL, hostname & Firebase proxy guards
  await check('validateTrustedOutboundUrl and proxyFirebaseAuth enforce strict HTTPS allowlists and fail closed', async () => {
    assert.equal(isBlockedHostname('localhost'), true);
    assert.equal(isBlockedHostname('metadata.google.internal'), true);
    assert.equal(isBlockedHostname('127.0.0.1'), true);
    assert.equal(isBlockedHostname('[::1]'), true);
    assert.equal(isBlockedHostname('127.0.0.1.nip.io'), true);
    assert.equal(isBlockedHostname('intranet'), true);
    assert.equal(isBlockedHostname('api.resend.com'), false);

    assert.equal(validateTrustedOutboundUrl('https://api.resend.com/emails', { allowedHosts: [] }).ok, false);
    assert.equal(validateTrustedOutboundUrl('http://api.resend.com/emails', { allowedHosts: ['api.resend.com'] }).ok, false);
    assert.equal(validateTrustedOutboundUrl('https://user:pass@api.resend.com/emails', { allowedHosts: ['api.resend.com'] }).ok, false);
    assert.equal(validateTrustedOutboundUrl('https://api.resend.com:8443/emails', { allowedHosts: ['api.resend.com'] }).ok, false);
    assert.equal(validateTrustedOutboundUrl('https://evil.example.com/emails', { allowedHosts: ['api.resend.com'] }).ok, false);
    assert.equal(
      validateTrustedOutboundUrl('https://worker.example.com/api/test', {
        allowedHosts: ['worker.example.com'],
        selfHostname: 'worker.example.com',
      }).ok,
      false,
    );
    assert.equal(
      validateTrustedOutboundUrl('https://api.resend.com/emails', { allowedHosts: ['api.resend.com'] }).ok,
      true,
    );

    const missingProjectResp = await proxyFirebaseAuth(
      new Request('https://staging.example.com/__/auth/handler'),
      '',
    );
    assert.equal(missingProjectResp.status, 503);

    // DNS verification must reject blocked hostnames without outbound fetch
    assert.equal((await verifyHostResolvesPublicOnly('127.0.0.1.nip.io')).ok, false);
  });

  // 6. Email staging safeguards (dry-run, allowlist, endpoint guard, redirect block)
  await check('sendEmailViaHttpApi enforces dryRun, staging allowlist, endpoint allowlist, and redirect blocking', async () => {
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response('', { status: 302, headers: { location: 'https://evil.example.com' } });
    };

    try {
      // Untrusted endpoint blocked before fetch
      const badEndpoint = await sendEmailViaHttpApi({
        apiKey: 'key-123',
        endpointUrl: 'https://evil.example.com/emails',
        from: 'noreply@example.com',
        to: 'qa@example.com',
        subject: 'Test',
        html: '<p>Test</p>',
      });
      assert.equal(badEndpoint.ok, false);
      assert.equal(badEndpoint.delivered, false);
      assert.equal(fetchCalls, 0);

      // EMAIL_DRY_RUN suppresses outbound request and never fakes delivery
      const dryRunRes = await sendEmailViaHttpApi({
        apiKey: 'key-123',
        from: 'noreply@example.com',
        to: 'realuser@example.com',
        subject: 'Test',
        html: '<p>Test</p>',
        dryRun: true,
        isStaging: true,
      });
      assert.equal(dryRunRes.ok, false);
      assert.equal(dryRunRes.delivered, false);
      assert.equal(dryRunRes.dryRun, true);
      assert.equal(fetchCalls, 0);

      // Empty staging allowlist blocks all recipients
      const emptyAllowlist = await sendEmailViaHttpApi({
        apiKey: 'key-123',
        from: 'noreply@example.com',
        to: 'realuser@example.com',
        subject: 'Test',
        html: '<p>Test</p>',
        dryRun: false,
        isStaging: true,
        allowedRecipients: [],
      });
      assert.equal(emptyAllowlist.ok, false);
      assert.equal(emptyAllowlist.delivered, false);
      assert.deepEqual(emptyAllowlist.blockedRecipients, ['realuser@example.com']);
      assert.equal(fetchCalls, 0);

      // Non-allowlisted recipient blocked in staging
      const blockedRecipient = await sendEmailViaHttpApi({
        apiKey: 'key-123',
        from: 'noreply@example.com',
        to: ['qa@example.com', 'realuser@example.com'],
        subject: 'Test',
        html: '<p>Test</p>',
        dryRun: false,
        isStaging: true,
        allowedRecipients: ['qa@example.com'],
      });
      assert.equal(blockedRecipient.ok, false);
      assert.deepEqual(blockedRecipient.blockedRecipients, ['realuser@example.com']);
      assert.equal(fetchCalls, 0);

      // Unconfigured API key fails closed
      const missingKey = await sendEmailViaHttpApi({
        apiKey: '',
        from: 'noreply@example.com',
        to: 'qa@example.com',
        subject: 'Test',
        html: '<p>Test</p>',
        isStaging: true,
        allowedRecipients: ['qa@example.com'],
      });
      assert.equal(missingKey.ok, false);
      assert.equal(missingKey.delivered, false);
      assert.match(missingKey.error || '', /not configured/i);
      assert.equal(fetchCalls, 0);

      // Redirect response from email endpoint is blocked
      const redirectRes = await sendEmailViaHttpApi({
        apiKey: 'key-123',
        from: 'noreply@example.com',
        to: 'qa@example.com',
        subject: 'Test',
        html: '<p>Test</p>',
        isStaging: true,
        dryRun: false,
        allowedRecipients: ['qa@example.com'],
      });
      assert.equal(redirectRes.ok, false);
      assert.equal(redirectRes.delivered, false);
      assert.match(redirectRes.error || '', /redirect blocked/i);
      assert.equal(fetchCalls, 1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  // 7. wrangler.jsonc staging isolation check
  await check('wrangler.jsonc isolates staging from production Hyperdrive, Firebase, Super Admin, and Origin', () => {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'wrangler.jsonc'), 'utf8');
    const cfg = JSON.parse(stripJsoncComments(raw)) as {
      name: string;
      vars?: Record<string, string>;
      hyperdrive?: Array<{ binding: string; id: string }>;
      env?: {
        staging?: {
          name?: string;
          vars?: Record<string, string>;
          hyperdrive?: Array<{ binding: string; id: string }>;
          durable_objects?: { bindings?: Array<{ name: string; class_name: string }> };
        };
      };
    };

    assert.equal(cfg.name, 'shortlinku-worker');
    assert.notEqual(cfg.vars?.APP_RUNTIME_ENV, 'staging');
    assert.equal(cfg.vars?.APP_RUNTIME_ENV, 'production');

    const staging = cfg.env?.staging;
    assert.ok(staging, 'env.staging must exist');
    assert.equal(staging.name, 'shortlinku-worker-staging');
    assert.equal(staging.vars?.APP_RUNTIME_ENV, 'staging');
    assert.equal(staging.vars?.EMAIL_DRY_RUN, 'true');
    assert.equal(staging.vars?.STAGING_EMAIL_ALLOWLIST, '');
    assert.equal(staging.vars?.ALLOWED_ORIGIN_HOSTS, '');
    assert.equal(staging.vars?.ALLOWED_CLIENT_ORIGINS, '');
    assert.equal(staging.vars?.ORIGIN_API_URL, undefined);
    assert.equal(staging.vars?.FIREBASE_PROJECT_ID, undefined);
    assert.equal(staging.vars?.SUPER_ADMIN_EMAIL, undefined);

    assert.equal(cfg.vars?.ALLOWED_CLIENT_ORIGINS, 'https://getshortlinku.vercel.app');
    assert.equal(cfg.vars?.ALLOWED_ORIGIN_HOSTS, 'getshortlinku.vercel.app');
    assert.equal(cfg.vars?.FIREBASE_PROJECT_ID, 'gen-lang-client-0762216777');

    const prodHyperdriveIds = new Set((cfg.hyperdrive || []).map((h) => h.id));
    assert.ok(prodHyperdriveIds.has('b2b29d7c3ea34105851f8ab893354938'));
    for (const h of staging.hyperdrive || []) {
      assert.equal(prodHyperdriveIds.has(h.id), false, `Staging shares production Hyperdrive ID: ${h.id}`);
    }
    assert.ok(Array.isArray(staging.hyperdrive), 'staging.hyperdrive must be explicitly declared');
    assert.ok(
      (staging.durable_objects?.bindings || []).some((b) => b.name === 'REALTIME_HUB' && b.class_name === 'RealtimeHub'),
    );
  });

  const worker = await loadWorkerModule();

  // 8. CORS, preflight, server-only exclusion, and WS Origin validation
  await check('Worker CORS helper & preflight enforce exact HTTPS allowlist and fail closed in staging', async () => {
    const prodAllow = resolveAllowedClientOrigin('https://getshortlinku.vercel.app', {
      allowedClientOriginsRaw: 'https://getshortlinku.vercel.app',
      allowedOriginHostsRaw: 'getshortlinku.vercel.app',
      selfHostname: 'shortlinku-worker.example.workers.dev',
      isProduction: true,
    });
    assert.equal(prodAllow, 'https://getshortlinku.vercel.app');

    // Wildcard "*" must never be allowed with credentials.
    assert.equal(
      resolveAllowedClientOrigin('https://evil.example.com', {
        allowedClientOriginsRaw: '*',
        isProduction: true,
      }),
      null,
    );
    // Explicit empty string "" in staging fails closed (does not fall back to ALLOWED_ORIGIN_HOSTS).
    assert.equal(
      resolveAllowedClientOrigin('https://getshortlinku.vercel.app', {
        allowedClientOriginsRaw: '',
        allowedOriginHostsRaw: 'getshortlinku.vercel.app',
        isProduction: false,
      }),
      null,
    );
    // Null/HTTP rejected in production.
    assert.equal(
      resolveAllowedClientOrigin('null', { allowedClientOriginsRaw: 'https://getshortlinku.vercel.app', isProduction: true }),
      null,
    );
    assert.equal(
      resolveAllowedClientOrigin('http://localhost:3000', { allowedClientOriginsRaw: 'http://localhost:3000', isProduction: true }),
      null,
    );

    const preflight = buildCorsPreflightResponse(prodAllow);
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), 'https://getshortlinku.vercel.app');
    assert.equal(preflight.headers.get('Access-Control-Allow-Credentials'), 'true');
    assert.match(preflight.headers.get('Vary') || '', /Origin/i);

    const immutableResp = applyCorsHeaders(Response.json({ ok: true }), prodAllow);
    assert.equal(immutableResp.headers.get('Access-Control-Allow-Origin'), 'https://getshortlinku.vercel.app');

    const dummyHub: TestWorkerEnv['REALTIME_HUB'] = {
      idFromName: () => ({}),
      get: () => ({ fetch: async () => new Response('hub-ok', { status: 200 }) }),
    };

    const prodEnv: TestWorkerEnv = {
      REALTIME_HUB: dummyHub,
      REALTIME_INTERNAL_SECRET: 'worker-internal-secret-test',
      APP_RUNTIME_ENV: 'production',
      ALLOWED_CLIENT_ORIGINS: 'https://getshortlinku.vercel.app',
      ALLOWED_ORIGIN_HOSTS: 'getshortlinku.vercel.app',
    };

    // Allowed browser GET /healthz gets CORS headers and non-secret booleans.
    const healthResp = await worker.fetch(
      new Request('https://shortlinku-worker.example.workers.dev/healthz', {
        headers: { Origin: 'https://getshortlinku.vercel.app' },
      }),
      prodEnv,
    );
    assert.equal(healthResp.status, 200);
    assert.equal(healthResp.headers.get('Access-Control-Allow-Origin'), 'https://getshortlinku.vercel.app');
    const healthBody = (await healthResp.json()) as Record<string, unknown>;
    assert.equal(healthBody.corsConfigured, true);
    assert.equal(healthBody.wsOriginCheckConfigured, true);

    // OPTIONS preflight for browser route returns 204 with CORS headers.
    const optResp = await worker.fetch(
      new Request('https://shortlinku-worker.example.workers.dev/api/health', {
        method: 'OPTIONS',
        headers: { Origin: 'https://getshortlinku.vercel.app' },
      }),
      prodEnv,
    );
    assert.equal(optResp.status, 204);
    assert.equal(optResp.headers.get('Access-Control-Allow-Origin'), 'https://getshortlinku.vercel.app');

    // Disallowed browser origin receives no ACAO header.
    const evilHealth = await worker.fetch(
      new Request('https://shortlinku-worker.example.workers.dev/healthz', {
        headers: { Origin: 'https://attacker.example.com' },
      }),
      prodEnv,
    );
    assert.equal(evilHealth.headers.get('Access-Control-Allow-Origin'), null);

    // Server-only routes never emit CORS headers.
    const internalResp = await worker.fetch(
      new Request('https://shortlinku-worker.example.workers.dev/internal/realtime/broadcast', {
        method: 'POST',
        headers: { Origin: 'https://getshortlinku.vercel.app', 'content-type': 'application/json' },
        body: '{}',
      }),
      prodEnv,
    );
    assert.equal(internalResp.status, 401);
    assert.equal(internalResp.headers.get('Access-Control-Allow-Origin'), null);

    const dbTestResp = await worker.fetch(
      new Request('https://shortlinku-worker.example.workers.dev/db-test', {
        headers: { Origin: 'https://getshortlinku.vercel.app' },
      }),
      prodEnv,
    );
    assert.equal(dbTestResp.status, 401);
    assert.equal(dbTestResp.headers.get('Access-Control-Allow-Origin'), null);

    // Staging with empty ALLOWED_CLIENT_ORIGINS denies CORS and marks corsConfigured=false.
    const stagingHealth = await worker.fetch(
      new Request('https://shortlinku-worker-staging.example.workers.dev/healthz', {
        headers: { Origin: 'https://getshortlinku.vercel.app' },
      }),
      {
        REALTIME_HUB: dummyHub,
        APP_RUNTIME_ENV: 'staging',
        ALLOWED_CLIENT_ORIGINS: '',
        ALLOWED_ORIGIN_HOSTS: '',
      },
    );
    assert.equal(stagingHealth.headers.get('Access-Control-Allow-Origin'), null);
    const stagingBody = (await stagingHealth.json()) as Record<string, unknown>;
    assert.equal(stagingBody.corsConfigured, false);
    assert.equal(stagingBody.wsOriginCheckConfigured, false);

    // /ws rejects disallowed Origin with 403 and allows valid Origin to reach the Durable Object stub.
    const wsBlocked = await worker.fetch(
      new Request('https://shortlinku-worker.example.workers.dev/ws?channel=public', {
        headers: { Upgrade: 'websocket', Origin: 'https://attacker.example.com' },
      }),
      prodEnv,
    );
    assert.equal(wsBlocked.status, 403);

    const wsAllowed = await worker.fetch(
      new Request('https://shortlinku-worker.example.workers.dev/ws?channel=public', {
        headers: { Upgrade: 'websocket', Origin: 'https://getshortlinku.vercel.app' },
      }),
      prodEnv,
    );
    assert.equal(wsAllowed.status, 200);
    assert.equal(await wsAllowed.text(), 'hub-ok');
  });

  // 9. Proxy loop detection & idempotent retry
  await check('Worker proxyToOrigin blocks loops with 508, tags hop header, and retries transient GET 503 once', async () => {
    const dummyHub: TestWorkerEnv['REALTIME_HUB'] = {
      idFromName: () => ({}),
      get: () => ({ fetch: async () => new Response('ok', { status: 200 }) }),
    };

    const loopReq = new Request('https://shortlinku-worker.example.workers.dev/api/ping', {
      headers: { [PROXY_HOP_HEADER]: WORKER_PROXY_HOP_TAG },
    });
    assert.equal(isProxyLoopDetected(loopReq), true);

    const env: TestWorkerEnv = {
      REALTIME_HUB: dummyHub,
      APP_RUNTIME_ENV: 'production',
      ORIGIN_API_URL: 'https://getshortlinku.vercel.app',
      ALLOWED_ORIGIN_HOSTS: 'getshortlinku.vercel.app',
      ALLOWED_CLIENT_ORIGINS: 'https://getshortlinku.vercel.app',
    };

    const loopResp = await worker.fetch(loopReq, env);
    assert.equal(loopResp.status, 508);

    const originalFetch = globalThis.fetch;
    let calls = 0;
    let sawHopTag = false;
    globalThis.fetch = async (_input, init) => {
      calls += 1;
      const hdrs = new Headers(init?.headers);
      sawHopTag = (hdrs.get(PROXY_HOP_HEADER) || '').includes(WORKER_PROXY_HOP_TAG);
      if (calls === 1) return new Response('temp', { status: 503 });
      return Response.json({ pong: true }, { status: 200 });
    };
    try {
      const okResp = await worker.fetch(
        new Request('https://shortlinku-worker.example.workers.dev/api/ping', {
          headers: { Origin: 'https://getshortlinku.vercel.app' },
        }),
        env,
      );
      assert.equal(okResp.status, 200);
      assert.equal(calls, 2);
      assert.equal(sawHopTag, true);
      assert.equal(okResp.headers.get('Access-Control-Allow-Origin'), 'https://getshortlinku.vercel.app');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  // 10. Vercel -> Cloudflare bridge validation & retry behavior
  await check('server/cloudflareBridge.ts validates URLs, blocks self-loop/staging-prod cross-talk, retries 503, and fails softly', async () => {
    assert.equal(resolveCloudflareWorkerUrl({}).ok, false);
    assert.equal(resolveCloudflareWorkerUrl({ CLOUDFLARE_WORKER_URL: 'http://shortlinku-worker.acme.workers.dev' }).ok, false);
    assert.equal(resolveCloudflareWorkerUrl({ CLOUDFLARE_WORKER_URL: 'https://127.0.0.1' }).ok, false);
    assert.equal(resolveCloudflareWorkerUrl({ CLOUDFLARE_WORKER_URL: 'https://getshortlinku.vercel.app' }).ok, false);
    assert.equal(
      resolveCloudflareWorkerUrl({
        CLOUDFLARE_WORKER_URL: 'https://shortlinku-worker.acme.workers.dev',
        SHORTLINKU_DEPLOYMENT_MODE: 'vercel-preview',
      }).ok,
      false,
    );
    assert.equal(
      resolveCloudflareWorkerUrl({
        CLOUDFLARE_WORKER_URL: 'https://shortlinku-worker-staging.acme.workers.dev',
        SHORTLINKU_DEPLOYMENT_MODE: 'vercel-preview',
      }).ok,
      true,
    );

    const originalFetch = globalThis.fetch;
    let calls = 0;
    try {
      // Redirect blocked without following
      globalThis.fetch = async () => {
        calls += 1;
        return new Response('', { status: 302, headers: { location: 'https://evil.example.com' } });
      };
      const redirRes = await sendCloudflareRealtimeBroadcast(
        { target: 'all', type: 'ping' },
        {
          CLOUDFLARE_WORKER_URL: 'https://shortlinku-worker-staging.acme.workers.dev',
          REALTIME_INTERNAL_SECRET: 'sec-123',
        },
      );
      assert.equal(redirRes.ok, false);
      assert.equal(redirRes.attempts, 1);
      assert.equal(calls, 1);

      // 401 is not retried
      calls = 0;
      globalThis.fetch = async () => {
        calls += 1;
        return new Response('{}', { status: 401 });
      };
      const unauthRes = await sendCloudflareRealtimeBroadcast(
        { target: 'all', type: 'ping' },
        {
          CLOUDFLARE_WORKER_URL: 'https://shortlinku-worker-staging.acme.workers.dev',
          REALTIME_INTERNAL_SECRET: 'sec-123',
        },
      );
      assert.equal(unauthRes.ok, false);
      assert.equal(unauthRes.status, 401);
      assert.equal(calls, 1);

      // 503 retries once and succeeds
      calls = 0;
      globalThis.fetch = async () => {
        calls += 1;
        if (calls === 1) return new Response('{}', { status: 503 });
        return new Response('{}', { status: 200 });
      };
      const retryOk = await sendCloudflareRealtimeBroadcast(
        { target: 'admin', type: 'stats' },
        {
          CLOUDFLARE_WORKER_URL: 'https://shortlinku-worker-staging.acme.workers.dev',
          REALTIME_INTERNAL_SECRET: 'sec-123',
        },
      );
      assert.equal(retryOk.ok, true);
      assert.equal(retryOk.attempts, 2);

      // Network failure fails softly
      globalThis.fetch = async () => {
        throw new Error('ECONNRESET');
      };
      const netFail = await sendCloudflareRealtimeBroadcast(
        { target: 'admin', type: 'stats' },
        {
          CLOUDFLARE_WORKER_URL: 'https://shortlinku-worker-staging.acme.workers.dev',
          REALTIME_INTERNAL_SECRET: 'sec-123',
        },
      );
      assert.equal(netFail.ok, false);
      assert.equal(netFail.attempts, 2);

      // Health probe parses valid Worker response and rejects unrelated services
      globalThis.fetch = async () =>
        Response.json({
          status: 'ok',
          service: 'shortlinku-cloudflare-worker',
          environment: 'staging',
          corsConfigured: false,
          wsOriginCheckConfigured: false,
          databaseConfigured: false,
        });
      const probeOk = await probeCloudflareWorkerHealth({
        CLOUDFLARE_WORKER_URL: 'https://shortlinku-worker-staging.acme.workers.dev',
      });
      assert.equal(probeOk.configured, true);
      assert.equal(probeOk.reachable, true);
      assert.equal(probeOk.environment, 'staging');
      assert.equal(probeOk.corsConfigured, false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  // 11. Frontend WebSocket URL resolution
  await check('resolveRealtimeWsUrl uses configured Cloudflare Worker, blocks staging->prod, and skips dead Vercel WS', () => {
    const params = new URLSearchParams({ channel: 'public' });

    assert.equal(
      resolveRealtimeWsUrl(params, {
        configuredWorkerUrl: 'https://shortlinku-worker.acme.workers.dev',
        runtimeEnv: 'production',
        locationHostname: 'getshortlinku.vercel.app',
        locationHost: 'getshortlinku.vercel.app',
      }),
      'wss://shortlinku-worker.acme.workers.dev/ws?channel=public',
    );
    assert.equal(
      resolveRealtimeWsUrl(params, {
        configuredWsUrl: 'https://shortlinku-worker-staging.acme.workers.dev/ws',
        runtimeEnv: 'staging',
        locationHostname: 'preview.vercel.app',
        locationHost: 'preview.vercel.app',
      }),
      'wss://shortlinku-worker-staging.acme.workers.dev/ws?channel=public',
    );
    // Staging refuses production Worker URL (fail-closed)
    assert.equal(
      resolveRealtimeWsUrl(params, {
        configuredWorkerUrl: 'https://shortlinku-worker.acme.workers.dev',
        runtimeEnv: 'staging',
        locationHostname: 'preview.vercel.app',
        locationHost: 'preview.vercel.app',
      }),
      null,
    );
    // Unconfigured *.vercel.app skips dead serverless WS
    assert.equal(
      resolveRealtimeWsUrl(params, {
        configuredWsUrl: '',
        configuredWorkerUrl: '',
        locationHostname: 'getshortlinku.vercel.app',
        locationHost: 'getshortlinku.vercel.app',
      }),
      null,
    );
    // Local development keeps same-origin /ws
    assert.equal(
      resolveRealtimeWsUrl(params, {
        configuredWsUrl: '',
        configuredWorkerUrl: '',
        locationProtocol: 'http:',
        locationHostname: 'localhost',
        locationHost: 'localhost:3000',
      }),
      'ws://localhost:3000/ws?channel=public',
    );
  });

  console.log(`\nTotal PASSED: ${passed}/15`);
}

run().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
