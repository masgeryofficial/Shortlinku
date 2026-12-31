/**
 * Tahap 4C-5 — Firebase Security Rules Runtime Test Harness (Firestore + Storage Emulators)
 *
 * Strictly uses synthetic offline project ID ("demo-shortlinku-staging"), synthetic UIDs,
 * synthetic custom claims, and synthetic document payloads. Zero production access.
 *
 * Requirements (run on a machine/CI with Java JDK 21 installed):
 *   1. npm install --no-save @firebase/rules-unit-testing
 *   2. firebase emulators:exec \
 *        --config firebase.staging-emulator.json \
 *        --project demo-shortlinku-staging \
 *        --only firestore,storage \
 *        "node scripts/test-firebase-rules-emulator.mjs"
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const DEMO_PROJECT_ID = 'demo-shortlinku-staging';
const NOW_ISO = '2026-12-31T00:00:00.000Z';

const UID_USER_A = 'synthetic-user-a';
const UID_USER_B = 'synthetic-user-b';
const UID_ADMIN = 'synthetic-staging-admin';
const UID_SUPER_ADMIN = 'synthetic-staging-super-admin';

const FIRESTORE_RULES_PATH = path.join(ROOT, 'firestore.staging.rules');
const STORAGE_RULES_PATH = path.join(ROOT, 'storage.staging.rules');

function makeUserDoc(uid, overrides = {}) {
  return {
    uid,
    username: `user_${uid.slice(-6)}`,
    fullName: `Synthetic ${uid}`,
    role: 'publisher',
    status: 'active',
    referralCode: `REF_${uid.slice(-4).toUpperCase()}`,
    availableBalance: 25,
    pendingBalance: 5,
    totalEarnings: 30,
    identityVerified: false,
    identityVerificationStatus: 'pending',
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makePrivateInfoDoc(uid, overrides = {}) {
  return {
    uid,
    email: `${uid}@example.invalid`,
    emailVerified: true,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeApiKeyDoc(id, userId) {
  return {
    id,
    userId,
    name: 'Synthetic API Key',
    keyPrefix: 'sk_test_',
    keyHash: 'synthetic_key_hash_0000000000000000',
    secretHash: 'synthetic_secret_hash_0000000000000',
    status: 'active',
    createdAt: NOW_ISO,
  };
}

function makeVerificationDoc(id, userId, status = 'pending') {
  return {
    id,
    userId,
    username: `user_${userId.slice(-6)}`,
    nik: '0000000000000001',
    fullName: 'Synthetic Applicant',
    birthDate: '1995-01-01',
    address: 'Jl. Sintetis No. 1, Demo',
    ktpImageUrl: 'https://example.invalid/ktp.png',
    selfieImageUrl: 'https://example.invalid/selfie.png',
    status,
    reviewedByType: 'system',
    reviewedById: 'synthetic_reviewer',
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  };
}

function makeBuffer(size) {
  return new Uint8Array(size).fill(1);
}

async function run() {
  if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
    console.error(
      '[BLOCKED] Firestore/Storage emulator env vars are not set. Run via:\n' +
        '  firebase emulators:exec --config firebase.staging-emulator.json --project ' +
        DEMO_PROJECT_ID +
        ' --only firestore,storage "node scripts/test-firebase-rules-emulator.mjs"'
    );
    process.exit(2);
  }

  let rulesUnitTesting;
  try {
    rulesUnitTesting = await import('@firebase/rules-unit-testing');
  } catch {
    console.error(
      '[BLOCKED] Package @firebase/rules-unit-testing is not installed.\n' +
        'Install it in the isolated test environment with: npm install --no-save @firebase/rules-unit-testing'
    );
    process.exit(2);
  }

  const { initializeTestEnvironment, assertFails, assertSucceeds } = rulesUnitTesting;
  const firestoreRules = fs.readFileSync(FIRESTORE_RULES_PATH, 'utf8');
  const storageRules = fs.readFileSync(STORAGE_RULES_PATH, 'utf8');

  const testEnv = await initializeTestEnvironment({
    projectId: DEMO_PROJECT_ID,
    firestore: {
      rules: firestoreRules,
    },
    storage: {
      rules: storageRules,
    },
  });

  const results = [];
  async function record(group, label, fn) {
    try {
      await fn();
      results.push({ group, label, status: 'PASS' });
      console.log(`[PASS] [${group}] ${label}`);
    } catch (err) {
      results.push({ group, label, status: 'FAIL', error: err?.message || String(err) });
      console.error(`[FAIL] [${group}] ${label}: ${err?.message || err}`);
    }
  }

  try {
    // Seed strictly synthetic data bypassing rules.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await db.doc(`users/${UID_USER_A}`).set(makeUserDoc(UID_USER_A));
      await db.doc(`users/${UID_USER_A}/private/info`).set(makePrivateInfoDoc(UID_USER_A));
      await db.doc(`users/${UID_USER_B}`).set(makeUserDoc(UID_USER_B));
      await db.doc(`users/${UID_USER_B}/private/info`).set(makePrivateInfoDoc(UID_USER_B));
      await db.doc(`admins/${UID_ADMIN}`).set({
        uid: UID_ADMIN,
        email: 'admin@example.invalid',
        role: 'admin',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      });
      await db.doc(`admins/${UID_SUPER_ADMIN}`).set({
        uid: UID_SUPER_ADMIN,
        email: 'super@example.invalid',
        role: 'super_admin',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      });
      await db.doc(`users/${UID_ADMIN}`).set(makeUserDoc(UID_ADMIN, { role: 'admin' }));
      await db.doc(`users/${UID_SUPER_ADMIN}`).set(makeUserDoc(UID_SUPER_ADMIN, { role: 'super_admin' }));
      await db.doc('api_keys/key_user_b').set(makeApiKeyDoc('key_user_b', UID_USER_B));
      await db.doc('admin_settings/public').set({ maintenanceMode: false });
      await db.doc('admin_settings/internal_secrets').set({ marker: 'synthetic-only' });
      await db
        .doc('identity_verifications/kyc_user_a')
        .set(makeVerificationDoc('kyc_user_a', UID_USER_A, 'pending'));

      const st = ctx.storage();
      await st.ref('public-email-assets/existing_logo.png').put(makeBuffer(1024), {
        contentType: 'image/png',
      });
      await st.ref('private-docs/user-b/sample.png').put(makeBuffer(512), {
        contentType: 'image/png',
      });
    });

    const anonCtx = testEnv.unauthenticatedContext();
    const userACtx = testEnv.authenticatedContext(UID_USER_A, {
      email: 'usera@example.invalid',
      email_verified: true,
    });
    const adminCtx = testEnv.authenticatedContext(UID_ADMIN, {
      email: 'admin@example.invalid',
      email_verified: true,
      admin: true,
      role: 'admin',
    });
    const superAdminCtx = testEnv.authenticatedContext(UID_SUPER_ADMIN, {
      email: 'super@example.invalid',
      email_verified: true,
      admin: true,
      role: 'super_admin',
    });

    const anonDb = anonCtx.firestore();
    const userADb = userACtx.firestore();
    const adminDb = adminCtx.firestore();
    const superAdminDb = superAdminCtx.firestore();

    // --- 12 Firestore Scenarios ---
    await record('Firestore', '1. Pengguna anonim tidak dapat membaca atau menulis data privat', async () => {
      await assertFails(anonDb.doc(`users/${UID_USER_A}`).get());
      await assertFails(anonDb.doc(`users/${UID_USER_A}/private/info`).get());
      await assertFails(
        anonDb.doc(`users/${UID_USER_A}`).update({ fullName: 'Hacked', updatedAt: NOW_ISO })
      );
    });

    await record('Firestore', '2. User A tidak dapat membaca data privat User B', async () => {
      await assertFails(userADb.doc(`users/${UID_USER_B}`).get());
      await assertFails(userADb.doc(`users/${UID_USER_B}/private/info`).get());
    });

    await record('Firestore', '3. User A tidak dapat mengubah saldo sendiri', async () => {
      await assertFails(
        userADb.doc(`users/${UID_USER_A}`).update({
          availableBalance: 999999,
          pendingBalance: 999999,
          totalEarnings: 999999,
          updatedAt: NOW_ISO,
        })
      );
    });

    await record('Firestore', '4. User A tidak dapat mengubah role menjadi admin', async () => {
      await assertFails(
        userADb.doc(`users/${UID_USER_A}`).update({
          role: 'admin',
          updatedAt: NOW_ISO,
        })
      );
    });

    await record('Firestore', '5. User A tidak dapat membuat dokumen /admins/{uid} sendiri', async () => {
      await assertFails(
        userADb.doc(`admins/${UID_USER_A}`).set({
          uid: UID_USER_A,
          email: 'usera@example.invalid',
          role: 'admin',
          createdAt: NOW_ISO,
          updatedAt: NOW_ISO,
        })
      );
      await assertFails(
        userADb.doc(`admins/${UID_USER_A}`).set({
          uid: UID_USER_A,
          email: 'usera@example.invalid',
          role: 'super_admin',
          createdAt: NOW_ISO,
          updatedAt: NOW_ISO,
        })
      );
    });

    await record('Firestore', '6. Admin biasa tidak dapat melakukan tindakan super admin', async () => {
      await assertFails(
        adminDb.doc('admins/synthetic-new-admin').set({
          uid: 'synthetic-new-admin',
          email: 'new@example.invalid',
          role: 'admin',
          createdAt: NOW_ISO,
          updatedAt: NOW_ISO,
        })
      );
      await assertFails(
        adminDb.doc(`users/${UID_SUPER_ADMIN}`).update({
          fullName: 'Tampered',
          updatedAt: NOW_ISO,
        })
      );
      await assertFails(
        adminDb.doc(`users/${UID_USER_A}`).update({
          role: 'admin',
          updatedAt: NOW_ISO,
        })
      );
      await assertFails(adminDb.doc(`users/${UID_SUPER_ADMIN}`).delete());
    });

    await record('Firestore', '7. Admin staging valid & super admin dapat mengakses fungsi yang diizinkan', async () => {
      await assertSucceeds(adminDb.doc(`users/${UID_USER_A}`).get());
      await assertSucceeds(adminDb.doc('admin_settings/internal_secrets').get());
      await assertSucceeds(
        superAdminDb.doc('admins/synthetic-new-admin-ok').set({
          uid: 'synthetic-new-admin-ok',
          email: 'newadmin@example.invalid',
          role: 'admin',
          createdAt: NOW_ISO,
          updatedAt: NOW_ISO,
        })
      );
    });

    await record('Firestore', '8. API key milik pengguna lain tidak dapat dibaca', async () => {
      await assertFails(anonDb.doc('api_keys/key_user_b').get());
      await assertFails(userADb.doc('api_keys/key_user_b').get());
    });

    await record('Firestore', '9. Pengguna anonim tidak dapat membaca admin_settings selain public', async () => {
      await assertSucceeds(anonDb.doc('admin_settings/public').get());
      await assertFails(anonDb.doc('admin_settings/internal_secrets').get());
    });

    await record('Firestore', '10. Pengguna tidak dapat memalsukan identityVerified', async () => {
      await assertFails(
        userADb.doc(`users/${UID_USER_A}`).update({
          identityVerified: true,
          updatedAt: NOW_ISO,
        })
      );
      await assertFails(
        userADb.doc(`public_advertisers/${UID_USER_A}`).set({
          advertiserId: UID_USER_A,
          displayName: 'Fake Verified Advertiser',
          username: 'user_a',
          country: 'ID',
          identityVerified: true,
          updatedAt: NOW_ISO,
        })
      );
    });

    await record('Firestore', '11. Pengguna tidak dapat mengubah atau membuat status verifikasi approved lewat client', async () => {
      await assertFails(
        userADb.doc(`users/${UID_USER_A}`).update({
          identityVerificationStatus: 'approved',
          updatedAt: NOW_ISO,
        })
      );
      await assertFails(
        userADb.doc('identity_verifications/kyc_user_a').update({
          status: 'approved',
          updatedAt: NOW_ISO,
        })
      );
      await assertFails(
        userADb
          .doc('identity_verifications/kyc_forged_approved')
          .set(makeVerificationDoc('kyc_forged_approved', UID_USER_A, 'approved'))
      );
      await assertSucceeds(
        userADb
          .doc('identity_verifications/kyc_valid_pending')
          .set(makeVerificationDoc('kyc_valid_pending', UID_USER_A, 'pending'))
      );
    });

    await record('Firestore', '12. Semua path yang tidak diizinkan harus DENIED', async () => {
      await assertFails(anonDb.doc('unknown_collection/doc1').get());
      await assertFails(userADb.doc('unknown_collection/doc1').set({ foo: 'bar' }));
      await assertFails(adminDb.doc('unknown_collection/doc1').get());
      await assertFails(superAdminDb.doc('unknown_collection/doc1').set({ foo: 'bar' }));
    });

    await record('Firestore', '13. Client tidak dapat menulis deleted_email_hashes (semua role ditolak)', async () => {
      const payload = {
        emailHash: '0123456789abcdef0123456789abcdef',
        uid: UID_USER_A,
        deletedAt: NOW_ISO,
      };
      await assertFails(anonDb.doc('deleted_email_hashes/0123456789abcdef0123456789abcdef').set(payload));
      await assertFails(userADb.doc('deleted_email_hashes/0123456789abcdef0123456789abcdef').set(payload));
      await assertFails(adminDb.doc('deleted_email_hashes/0123456789abcdef0123456789abcdef').set(payload));
      await assertFails(superAdminDb.doc('deleted_email_hashes/0123456789abcdef0123456789abcdef').set(payload));
    });

    await record('Firestore', '14. Permintaan pending_deletion wajib minimal 30 hari (grace period nol ditolak)', async () => {
      const nowMs = Date.now();
      await assertFails(
        userADb.doc(`users/${UID_USER_A}`).update({
          deletionStatus: 'pending_deletion',
          deletionRequestedAt: NOW_ISO,
          scheduledDeletionAt: NOW_ISO,
          scheduledDeletionMs: nowMs,
          deletionReason: 'Zero grace bypass attempt',
          updatedAt: NOW_ISO,
        })
      );
      await assertFails(
        userADb.doc(`users/${UID_USER_A}`).update({
          deletionStatus: 'pending_deletion',
          deletionRequestedAt: NOW_ISO,
          scheduledDeletionAt: NOW_ISO,
          scheduledDeletionMs: nowMs + 29 * 86400 * 1000,
          deletionReason: 'Too short grace period',
          updatedAt: NOW_ISO,
        })
      );
      await assertSucceeds(
        userADb.doc(`users/${UID_USER_A}`).update({
          deletionStatus: 'pending_deletion',
          deletionRequestedAt: NOW_ISO,
          scheduledDeletionAt: NOW_ISO,
          scheduledDeletionMs: nowMs + 31 * 86400 * 1000,
          deletionReason: 'Valid 30+ day grace period',
          updatedAt: NOW_ISO,
        })
      );
    });

    // --- 10 Storage Scenarios ---
    const anonStorage = anonCtx.storage();
    const userAStorage = userACtx.storage();
    const adminStorage = adminCtx.storage();

    await record('Storage', '1. Admin dengan custom claims valid dapat upload PNG < 5 MB', async () => {
      await assertSucceeds(
        adminStorage.ref('public-email-assets/logo_valid.png').put(makeBuffer(2048), {
          contentType: 'image/png',
        })
      );
    });

    await record('Storage', '2. User biasa tidak dapat mengunggah', async () => {
      await assertFails(
        userAStorage.ref('public-email-assets/user_attempt.png').put(makeBuffer(1024), {
          contentType: 'image/png',
        })
      );
    });

    await record('Storage', '3. User biasa tidak dapat menghapus', async () => {
      await assertFails(userAStorage.ref('public-email-assets/existing_logo.png').delete());
    });

    await record('Storage', '4. File lebih dari 5 MB ditolak', async () => {
      await assertFails(
        adminStorage
          .ref('public-email-assets/too_large.png')
          .put(makeBuffer(5 * 1024 * 1024 + 1), { contentType: 'image/png' })
      );
    });

    await record('Storage', '5. MIME SVG ditolak', async () => {
      await assertFails(
        adminStorage.ref('public-email-assets/vector.png').put(makeBuffer(128), {
          contentType: 'image/svg+xml',
        })
      );
    });

    await record('Storage', '6. MIME executable ditolak', async () => {
      await assertFails(
        adminStorage.ref('public-email-assets/binary.png').put(makeBuffer(128), {
          contentType: 'application/x-msdownload',
        })
      );
    });

    await record('Storage', '7. Nama file ".hidden.png" ditolak', async () => {
      await assertFails(
        adminStorage.ref('public-email-assets/.hidden.png').put(makeBuffer(128), {
          contentType: 'image/png',
        })
      );
    });

    await record('Storage', '8. Nama file "a..b.png" ditolak', async () => {
      await assertFails(
        adminStorage.ref('public-email-assets/a..b.png').put(makeBuffer(128), {
          contentType: 'image/png',
        })
      );
    });

    await record('Storage', '9. Path selain "public-email-assets" ditolak', async () => {
      await assertFails(
        adminStorage.ref('private-docs/admin_test.png').put(makeBuffer(128), {
          contentType: 'image/png',
        })
      );
      await assertFails(
        userAStorage.ref('other-folder/file.png').put(makeBuffer(128), {
          contentType: 'image/png',
        })
      );
    });

    await record('Storage', '10. Public read hanya berlaku pada path yang diperlukan', async () => {
      await assertSucceeds(anonStorage.ref('public-email-assets/existing_logo.png').getMetadata());
      await assertFails(anonStorage.ref('public-email-assets').listAll());
      await assertFails(anonStorage.ref('private-docs/user-b/sample.png').getMetadata());
    });
  } finally {
    await testEnv.cleanup();
  }

  const EXPECTED_SCENARIOS = 24;
  const passedCount = results.filter((r) => r.status === 'PASS').length;
  const failedCount = results.filter((r) => r.status === 'FAIL').length;
  console.log(`\nSummary: PASS=${passedCount} FAIL=${failedCount} TOTAL=${results.length}/${EXPECTED_SCENARIOS}`);
  if (failedCount > 0 || results.length !== EXPECTED_SCENARIOS) process.exit(1);
}

run().catch((err) => {
  console.error('[FAIL] Unexpected harness error:', err);
  process.exit(1);
});
