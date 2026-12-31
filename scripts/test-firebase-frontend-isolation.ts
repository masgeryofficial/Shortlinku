/**
 * Isolated unit tests for frontend Firebase staging/production config resolution
 * and staging rules sanity checks. Uses only synthetic placeholder values.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  REQUIRED_STAGING_FIREBASE_ENV_VARS,
  resolveFrontendFirebaseConfig,
  type FirebaseFrontendEnv,
  type RawFirebaseAppletConfig,
} from '../src/lib/firebaseConfigResolver.ts';

const MOCK_PROD_CONFIG: RawFirebaseAppletConfig = {
  projectId: 'prod-example-project',
  appId: '1:100000000001:web:prod000000000001',
  apiKey: 'mock-prod-key-placeholder',
  authDomain: 'prod-example-project.firebaseapp.com',
  firestoreDatabaseId: 'prod-db-instance',
  storageBucket: 'prod-example-project.firebasestorage.app',
  messagingSenderId: '100000000001',
  measurementId: 'G-PRODONLY01',
  oAuthClientId: '100000000001-prodclient.apps.googleusercontent.com',
  recaptchaSiteKey: 'mock-prod-recaptcha',
};

const MOCK_STAGING_ENV: FirebaseFrontendEnv = {
  APP_RUNTIME_ENV: 'staging',
  VITE_FIREBASE_PROJECT_ID: 'staging-example-project',
  VITE_FIREBASE_AUTH_DOMAIN: 'staging-example-project.firebaseapp.com',
  VITE_FIREBASE_API_KEY: 'mock-staging-key-placeholder',
  VITE_FIREBASE_STORAGE_BUCKET: 'staging-example-project.firebasestorage.app',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '200000000002',
  VITE_FIREBASE_APP_ID: '1:200000000002:web:staging000000002',
  VITE_FIREBASE_FIRESTORE_DATABASE_ID: 'staging-db-instance',
  VITE_GOOGLE_OAUTH_CLIENT_ID: '200000000002-stagingclient.apps.googleusercontent.com',
};

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`[PASS] ${name}`);
}

function run() {
  console.log('=== Shortlinku Frontend Firebase Staging Isolation Tests ===');

  check('Staging resolves all 8 staging env vars including *.firebaseapp.com and works with null fallback', () => {
    const res = resolveFrontendFirebaseConfig(MOCK_STAGING_ENV, null);
    assert.equal(res.isStaging, true);
    assert.equal(res.firebaseConfig.projectId, MOCK_STAGING_ENV.VITE_FIREBASE_PROJECT_ID);
    assert.equal(res.firebaseConfig.authDomain, 'staging-example-project.firebaseapp.com');
    assert.equal(res.firebaseConfig.apiKey, MOCK_STAGING_ENV.VITE_FIREBASE_API_KEY);
    assert.equal(res.firebaseConfig.storageBucket, MOCK_STAGING_ENV.VITE_FIREBASE_STORAGE_BUCKET);
    assert.equal(res.firebaseConfig.messagingSenderId, MOCK_STAGING_ENV.VITE_FIREBASE_MESSAGING_SENDER_ID);
    assert.equal(res.firebaseConfig.appId, MOCK_STAGING_ENV.VITE_FIREBASE_APP_ID);
    assert.equal(res.firebaseConfig.firestoreDatabaseId, MOCK_STAGING_ENV.VITE_FIREBASE_FIRESTORE_DATABASE_ID);
    assert.equal(res.googleOAuthClientId, MOCK_STAGING_ENV.VITE_GOOGLE_OAUTH_CLIENT_ID);
    assert.equal(res.firebaseConfig.measurementId, undefined);
    assert.equal(res.firebaseConfig.recaptchaSiteKey, undefined);
  });

  check('Staging fails closed when any required staging variable is missing', () => {
    for (const key of REQUIRED_STAGING_FIREBASE_ENV_VARS) {
      const incomplete: FirebaseFrontendEnv = { ...MOCK_STAGING_ENV, [key]: '' };
      assert.throws(
        () => resolveFrontendFirebaseConfig(incomplete, MOCK_PROD_CONFIG),
        new RegExp(key),
        `Expected error naming missing variable ${key}`
      );
    }

    assert.throws(
      () => resolveFrontendFirebaseConfig({ APP_RUNTIME_ENV: 'staging' }, null),
      /Fallback ke firebase-applet-config\.json produksi dilarang/i
    );
  });

  check('Staging fails closed when ANY of the 8 staging values collide with production config', () => {
    const collisionCases: ReadonlyArray<readonly [keyof FirebaseFrontendEnv, string]> = [
      ['VITE_FIREBASE_PROJECT_ID', MOCK_PROD_CONFIG.projectId],
      ['VITE_FIREBASE_AUTH_DOMAIN', MOCK_PROD_CONFIG.authDomain],
      ['VITE_FIREBASE_API_KEY', MOCK_PROD_CONFIG.apiKey],
      ['VITE_FIREBASE_STORAGE_BUCKET', MOCK_PROD_CONFIG.storageBucket],
      ['VITE_FIREBASE_MESSAGING_SENDER_ID', MOCK_PROD_CONFIG.messagingSenderId],
      ['VITE_FIREBASE_APP_ID', MOCK_PROD_CONFIG.appId],
      ['VITE_FIREBASE_FIRESTORE_DATABASE_ID', MOCK_PROD_CONFIG.firestoreDatabaseId],
      ['VITE_GOOGLE_OAUTH_CLIENT_ID', MOCK_PROD_CONFIG.oAuthClientId || ''],
    ];

    for (const [envKey, prodVal] of collisionCases) {
      assert.throws(
        () =>
          resolveFrontendFirebaseConfig(
            { ...MOCK_STAGING_ENV, [envKey]: prodVal },
            MOCK_PROD_CONFIG
          ),
        new RegExp(envKey),
        `Expected collision rejection for ${envKey}`
      );
    }
  });

  check('Staging rejects malformed authDomain and projectId', () => {
    assert.throws(
      () =>
        resolveFrontendFirebaseConfig(
          { ...MOCK_STAGING_ENV, VITE_FIREBASE_AUTH_DOMAIN: 'https://staging-example-project.firebaseapp.com' },
          MOCK_PROD_CONFIG
        ),
      /VITE_FIREBASE_AUTH_DOMAIN/
    );
    assert.throws(
      () =>
        resolveFrontendFirebaseConfig(
          { ...MOCK_STAGING_ENV, VITE_FIREBASE_PROJECT_ID: 'BAD_ID!' },
          MOCK_PROD_CONFIG
        ),
      /VITE_FIREBASE_PROJECT_ID/
    );
  });

  check('Production/default build preserves production fallback, supports overrides, and rejects missing fallback', () => {
    const prod = resolveFrontendFirebaseConfig({}, MOCK_PROD_CONFIG);
    assert.equal(prod.isStaging, false);
    assert.equal(prod.firebaseConfig.projectId, MOCK_PROD_CONFIG.projectId);
    assert.equal(prod.firebaseConfig.authDomain, MOCK_PROD_CONFIG.authDomain);
    assert.equal(prod.firebaseConfig.firestoreDatabaseId, MOCK_PROD_CONFIG.firestoreDatabaseId);
    assert.equal(prod.googleOAuthClientId, MOCK_PROD_CONFIG.oAuthClientId);
    assert.equal(prod.firebaseConfig.measurementId, MOCK_PROD_CONFIG.measurementId);

    const prodWithOverride = resolveFrontendFirebaseConfig(
      {
        VITE_FIREBASE_AUTH_DOMAIN: 'custom-prod.firebaseapp.com',
        VITE_GOOGLE_OAUTH_CLIENT_ID: '999-override.apps.googleusercontent.com',
      },
      MOCK_PROD_CONFIG
    );
    assert.equal(prodWithOverride.firebaseConfig.authDomain, 'custom-prod.firebaseapp.com');
    assert.equal(prodWithOverride.googleOAuthClientId, '999-override.apps.googleusercontent.com');

    assert.throws(
      () => resolveFrontendFirebaseConfig({}, null),
      /tidak tersedia pada build non-staging/i
    );
  });

  check('Zero files in src/ directly import firebase-applet-config.json (uses virtual module)', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) {
          const text = fs.readFileSync(full, 'utf8');
          if (/^\s*import\b[\s\S]*?firebase-applet-config\.json/m.test(text)) {
            hits.push(path.relative(process.cwd(), full));
          }
        }
      }
    };
    walk(srcRoot);
    assert.deepEqual(hits, []);
    const firebaseSrc = fs.readFileSync(path.join(srcRoot, 'lib', 'firebase.ts'), 'utf8');
    assert.match(firebaseSrc, /virtual:firebase-production-fallback/);
  });

  check('firestore.staging.rules and storage.staging.rules enforce staging isolation, strict admin auth, and default deny', () => {
    const fsRules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.staging.rules'), 'utf8');
    const stRules = fs.readFileSync(path.resolve(process.cwd(), 'storage.staging.rules'), 'utf8');

    // No production email or production project ID
    assert.equal(fsRules.includes('nadiafebriana310@gmail.com'), false);
    assert.equal(fsRules.includes('gen-lang-client-0762216777'), false);
    assert.equal(stRules.includes('nadiafebriana310@gmail.com'), false);
    assert.equal(stRules.includes('gen-lang-client-0762216777'), false);

    // Default deny present in both
    assert.match(fsRules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
    assert.match(stRules, /match \/\{allPaths=\*\*\}\s*\{\s*allow read, write: if false;/);

    // Firestore owner cannot self-update balance fields or self-promote admin
    assert.equal(fsRules.includes("'availableBalance', 'pendingBalance', 'totalEarnings', 'lowBalanceThreshold'"), false);
    assert.match(fsRules, /match \/admins\/\{uid\}[\s\S]*?allow create: if isValidId\(uid\) && isSuperAdmin\(\)/);
    assert.match(fsRules, /match \/api_keys\/\{keyId\}[\s\S]*?allow get: if isValidId\(keyId\) && \(isAdmin\(\) \|\| \(isSignedIn\(\) && existing\(\)\.userId == request\.auth\.uid\)\);/);
    assert.match(fsRules, /match \/admin_settings\/\{settingId\}[\s\S]*?allow get: if isValidId\(settingId\) && \(settingId == 'public' \|\| isAdmin\(\)\);/);
    assert.match(fsRules, /match \/public_advertisers\/\{advertiserId\}[\s\S]*?incoming\(\)\.identityVerified == false/);
    assert.match(fsRules, /\(existing\(\)\.role != 'admin' \|\| isSuperAdmin\(\) \|\| isOwner\(uid\)\)/);
    assert.match(fsRules, /\(incoming\(\)\.role != 'admin' \|\| existing\(\)\.role == 'admin' \|\| isSuperAdmin\(\)\)/);
    assert.match(fsRules, /incoming\(\)\.scheduledDeletionMs >= request\.time\.toMillis\(\) \+ 2592000000/);
    assert.match(fsRules, /match \/deleted_email_hashes\/\{emailHash\}[\s\S]*?allow create, update, delete: if false;/);
    assert.match(fsRules, /match \/identity_verifications\/\{verificationId\}[\s\S]*?incoming\(\)\.status == 'pending'/);

    // Storage restricts path, max 5 MB, allowed image MIME types, verified custom claims only (no /databases/(default) lookup)
    assert.match(stRules, /match \/public-email-assets\/\{fileName\}/);
    assert.match(stRules, /5 \* 1024 \* 1024/);
    assert.match(stRules, /\['image\/png', 'image\/jpeg', 'image\/webp'\]/);
    assert.match(stRules, /request\.auth\.token\.email_verified == true/);
    assert.match(stRules, /return isVerified\(\) && hasAdminClaim\(\);/);
    assert.equal(stRules.includes('firestore.exists(/databases/(default)'), false);
    assert.equal(stRules.includes('firestore.get(/databases/(default)'), false);
    assert.equal(stRules.includes('request.auth.token.email =='), false);
    assert.match(stRules, /\^\[a-zA-Z0-9\]\[a-zA-Z0-9_-\]\*/);
  });

  console.log(`\nTotal PASSED: ${passed}/7`);
}

run();
