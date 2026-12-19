/**
 * Isolated Automated Tests: Registration, Firebase/Neon Sync, Verification Separation,
 * Anti-Spoofing, Firestore Diagnostics & All 65 Email Templates.
 *
 * SAFETY:
 * - Strictly refuses to touch Production DATABASE_URL (only runs Neon tests when DATABASE_URL_PREVIEW is set).
 * - Uses unique `test_sync_<ts>_*` UIDs and cleans them up in `finally`.
 *
 * Usage:
 *   npx tsx scripts/test-registration-sync.ts
 */
import crypto from 'node:crypto';
import { createDefaultEmailTemplates, EMAIL_TEMPLATE_META_LIST } from '../server/emailTemplatesCatalog.ts';
import { renderEmailTemplate } from '../server/emailService.ts';
import {
  getPool,
  hasDatabaseUrl,
  pgMarkEmailActivationVerifiedAndActivateUser,
  pgSyncAuthenticatedUser,
  pgUpsertUser,
  pgUpsertUserProfileSafe,
  resolveActiveDatabaseConfig,
} from '../server/db.ts';

type Status = 'PASS' | 'FAIL' | 'BLOCKED';
const results: Array<{ name: string; status: Status; detail: string }> = [];

function pass(name: string, detail: string) {
  results.push({ name, status: 'PASS', detail });
  console.log(`[PASS] ${name}: ${detail}`);
}

function fail(name: string, detail: string) {
  results.push({ name, status: 'FAIL', detail });
  console.log(`[FAIL] ${name}: ${detail}`);
}

function blocked(name: string, detail: string) {
  results.push({ name, status: 'BLOCKED', detail });
  console.log(`[BLOCKED] ${name}: ${detail}`);
}

function assert(cond: boolean, name: string, okDetail: string, failDetail: string) {
  if (cond) pass(name, okDetail);
  else fail(name, failDetail);
}

async function testEmailTemplatesCatalog() {
  const catalog = createDefaultEmailTemplates('https://shortlinku.app');
  const keys = EMAIL_TEMPLATE_META_LIST.map((m) => m.key);
  const critical = [
    'welcome',
    'pub_email_verification',
    'pub_email_verified',
    'adv_email_verification',
    'adv_email_verified',
    'password_reset',
    'password_email_change',
    'account_suspension',
    'publisher_payout_proof',
    'advertiser_invoice',
    'advertiser_payment_proof',
    'suspicious_device',
    'suspicious_login',
  ];
  const sampleVars: Record<string, string> = {
    siteName: 'SHORTLINKU',
    year: '2026',
    fullName: 'Test User',
    username: 'testuser',
    email: 'test@example.com',
    ctaUrl: 'https://shortlinku.app/dashboard',
    ctaText: 'Buka Dashboard',
    resetUrl: 'https://shortlinku.app/reset-password?token=abc',
    verifyUrl: 'https://shortlinku.app/verify-email?token=abc',
    loginUrl: 'https://shortlinku.app/login',
    dashboardUrl: 'https://shortlinku.app/dashboard',
    amount: '$12.50',
    invoiceNumber: 'INV-2026-001',
    reason: 'Audit verification test',
    deviceInfo: 'Desktop · Chrome / Linux',
    ipAddress: '127.0.0.1',
    location: 'Indonesia',
    time: '2026-12-19 09:00 WIB',
  };

  const catalogMap = catalog as Record<string, any>;
  const missingCritical = critical.filter((k) => !catalogMap[k]);
  const badRenders: string[] = [];
  for (const k of keys) {
    const tpl = catalogMap[k];
    if (!tpl) {
      badRenders.push(`${k}(missing)`);
      continue;
    }
    const rendered = renderEmailTemplate(tpl, sampleVars, 'https://shortlinku.app');
    if (!rendered.subject || !rendered.html || !rendered.text) {
      badRenders.push(`${k}(empty_render)`);
    }
  }
  assert(
    keys.length === 65 && missingCritical.length === 0 && badRenders.length === 0,
    'All 65 Email Templates Render via renderEmailTemplate()',
    `All ${keys.length} templates (including ${critical.length} critical templates) rendered subject, HTML, and text cleanly.`,
    `count=${keys.length}, missingCritical=[${missingCritical.join(',')}], badRenders=[${badRenders.join(',')}]`
  );
}

async function testMissingDbGuardContract() {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  const hasStrictHelper =
    serverSrc.includes("process.env.ALLOW_AUTH_MEMORY_FALLBACK === '1' && process.env.NODE_ENV === 'test'") &&
    serverSrc.includes("code: 'DB_CONFIG_MISSING'") &&
    serverSrc.includes('res.status(503).json');
  const ensureGuarded =
    /app\.post\('\/api\/user\/ensure'[\s\S]{0,900}requireDatabaseForAuthSyncOrReply/.test(serverSrc);
  const putProfileGuarded =
    /app\.put\('\/api\/user\/profile'[\s\S]{0,900}requireDatabaseForAuthSyncOrReply/.test(serverSrc);
  assert(
    hasStrictHelper && ensureGuarded && putProfileGuarded,
    'Missing Neon DB Returns 503 Outside Unit Test Harness',
    'requireDatabaseForAuthSyncOrReply guards /api/user/ensure and /api/user/profile with HTTP 503 DB_CONFIG_MISSING.',
    `strictHelper=${hasStrictHelper}, ensureGuarded=${ensureGuarded}, putProfileGuarded=${putProfileGuarded}`
  );
}

async function testNeonPreviewSyncScenarios() {
  const dbCfg = resolveActiveDatabaseConfig();
  if (!hasDatabaseUrl() || dbCfg.envVarUsed !== 'DATABASE_URL_PREVIEW' || !dbCfg.isolatedFromProduction) {
    blocked(
      'Isolated Neon Preview Registration & Sync Tests',
      `Skipped to protect Production (hasDb=${hasDatabaseUrl()}, envVar=${dbCfg.envVarUsed || 'none'}, isolated=${dbCfg.isolatedFromProduction}).`
    );
    return;
  }

  const suffix = `${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const createdUids: string[] = [];
  const track = (uid: string) => {
    if (!createdUids.includes(uid)) createdUids.push(uid);
    return uid;
  };
  const allowAllGate = () => ({ allowed: true as const });
  const now = new Date().toISOString();

  const pool = getPool();
  try {
    // 1. Unverified email/password registration with policy ON
    const u1 = track(`test_sync_${suffix}_unv_on`);
    const u1Email = `${u1}@example.test`;
    const r1 = await pgSyncAuthenticatedUser({
      tokenUid: u1,
      email: u1Email,
      emailVerified: false,
      signInProvider: 'password',
      authMode: 'register',
      isSuperAdmin: false,
      settings: { requireEmailSmtpVerification: true, requireRegistrationApproval: false },
      opts: {
        fullName: 'Unverified On User',
        username: `unv_on_${suffix}`.slice(0, 28),
        phone: '081234567890',
        country: 'Indonesia',
        role: 'publisher',
      },
      evaluateAuthGate: allowAllGate,
    });
    assert(
      r1.isNew && r1.profile.emailVerified === false && r1.profile.smtpEmailVerified === false && !r1.profile.emailVerifiedAt,
      '1. Unverified Email/Password Registration (Policy ON)',
      `uid=${u1} created with emailVerified=false, smtpEmailVerified=false, emailVerifiedAt=null.`,
      `Got isNew=${r1.isNew}, fb=${r1.profile.emailVerified}, smtp=${r1.profile.smtpEmailVerified}, at=${r1.profile.emailVerifiedAt}`
    );

    // 2. Unverified email/password registration with policy OFF (must NOT flip verified booleans!)
    const u2 = track(`test_sync_${suffix}_unv_off`);
    const u2Email = `${u2}@example.test`;
    const r2 = await pgSyncAuthenticatedUser({
      tokenUid: u2,
      email: u2Email,
      emailVerified: false,
      signInProvider: 'password',
      authMode: 'register',
      isSuperAdmin: false,
      settings: { requireEmailSmtpVerification: false, requireRegistrationApproval: false },
      opts: {
        fullName: 'Unverified Off User',
        username: `unv_off_${suffix}`.slice(0, 28),
        phone: '081234567891',
        country: 'Indonesia',
        role: 'publisher',
      },
      evaluateAuthGate: allowAllGate,
    });
    assert(
      r2.isNew && r2.profile.status === 'active' && r2.profile.emailVerified === false && r2.profile.smtpEmailVerified === false,
      '2. Unverified Registration With Policy OFF (No Fake Verification)',
      `uid=${u2} allowed (status=active) while emailVerified=false and smtpEmailVerified=false stayed truthful.`,
      `Got status=${r2.profile.status}, fb=${r2.profile.emailVerified}, smtp=${r2.profile.smtpEmailVerified}`
    );

    // 3. Spoofed frontend booleans ignored by pgUpsertUserProfileSafe
    const spoofed = await pgUpsertUserProfileSafe(
      u1,
      { fullName: 'Unverified On Updated', emailVerified: true, smtpEmailVerified: true, availableBalance: 9999 },
      { email: u1Email, emailVerified: false }
    );
    assert(
      spoofed.fullName === 'Unverified On Updated' &&
        spoofed.emailVerified === false &&
        spoofed.smtpEmailVerified === false &&
        Number(spoofed.availableBalance) === 0,
      '3. Anti-Spoof in pgUpsertUserProfileSafe()',
      'Client-supplied emailVerified=true, smtpEmailVerified=true, and availableBalance=9999 were ignored.',
      `Got fb=${spoofed.emailVerified}, smtp=${spoofed.smtpEmailVerified}, bal=${spoofed.availableBalance}`
    );

    // 4. SMTP activation sets smtpEmailVerified=true & emailVerifiedAt while leaving Firebase emailVerified=false
    const actCommitted = await pgMarkEmailActivationVerifiedAndActivateUser({
      uid: u1,
      activationRecord: {
        uid: u1,
        email: u1Email,
        fullName: 'Unverified On Updated',
        username: r1.profile.username,
        role: 'publisher',
        tokenHash: crypto.createHash('sha256').update(`tok_${suffix}`).digest('hex'),
        createdAt: now,
        expiresAtMs: Date.now() + 3600_000,
      },
      nextStatus: 'active',
      verifiedAt: now,
    });
    assert(
      actCommitted.user.smtpEmailVerified === true &&
        actCommitted.user.emailVerified === false &&
        Boolean(actCommitted.activation.usedAt) &&
        Boolean(actCommitted.user.emailVerifiedAt),
      '4. SMTP Activation Marks used_at Without Faking Firebase emailVerified',
      'smtpEmailVerified=true, usedAt set, emailVerifiedAt set, Firebase emailVerified remained false.',
      `Got fb=${actCommitted.user.emailVerified}, smtp=${actCommitted.user.smtpEmailVerified}, usedAt=${actCommitted.activation.usedAt}`
    );

    // Seed balance/role/referral to ensure login preserves important fields
    await pgUpsertUser({
      ...actCommitted.user,
      availableBalance: 21.56,
      totalEarnings: 35.12,
      referralCode: `REF${suffix.slice(0, 6).toUpperCase()}`,
    });

    // 5. Login after SMTP verification preserves balances, role, referral, and flags
    const r5 = await pgSyncAuthenticatedUser({
      tokenUid: u1,
      email: u1Email,
      emailVerified: false,
      signInProvider: 'password',
      authMode: 'login',
      isSuperAdmin: false,
      settings: { requireEmailSmtpVerification: true, requireRegistrationApproval: false },
      evaluateAuthGate: allowAllGate,
    });
    assert(
      !r5.isNew &&
        r5.profile.uid === u1 &&
        Number(r5.profile.availableBalance) === 21.56 &&
        r5.profile.smtpEmailVerified === true &&
        r5.profile.emailVerified === false,
      '5. Login After SMTP Verification Preserves Balance & Truthful Flags',
      `availableBalance=${r5.profile.availableBalance}, role=${r5.profile.role}, smtpEmailVerified=true, emailVerified=false.`,
      `Got bal=${r5.profile.availableBalance}, fb=${r5.profile.emailVerified}, smtp=${r5.profile.smtpEmailVerified}`
    );

    // 6. Google login linking to existing verified email/password account (zero duplicate profiles)
    const u1Google = track(`test_sync_${suffix}_u1_google`);
    const gSub1 = `gsub_${suffix}_1`;
    const r6 = await pgSyncAuthenticatedUser({
      tokenUid: u1Google,
      email: u1Email,
      emailVerified: true,
      signInProvider: 'google.com',
      oauthProvider: 'google',
      oauthSubjectId: gSub1,
      authMode: 'login',
      isSuperAdmin: false,
      settings: { requireEmailSmtpVerification: true, requireRegistrationApproval: false },
      evaluateAuthGate: allowAllGate,
    });
    assert(
      !r6.isNew &&
        r6.linkedFromDifferentUid === true &&
        r6.profile.uid === u1 &&
        Number(r6.profile.availableBalance) === 21.56 &&
        r6.profile.emailVerified === true &&
        r6.profile.smtpEmailVerified === true &&
        Array.isArray(r6.profile.linkedUids) &&
        r6.profile.linkedUids.includes(u1Google),
      '6. Verified Google Login Auto-Links Existing Verified Account Without Duplicates',
      `Linked ${u1Google} -> ${u1}, preserved balance=$21.56, fb=true, smtp=true.`,
      `Got uid=${r6.profile.uid}, linked=${r6.linkedFromDifferentUid}, bal=${r6.profile.availableBalance}, fb=${r6.profile.emailVerified}, smtp=${r6.profile.smtpEmailVerified}`
    );

    // 7. Standalone Google login with verified email (Firebase true, SMTP false)
    const u3 = track(`test_sync_${suffix}_google_only`);
    const r7 = await pgSyncAuthenticatedUser({
      tokenUid: u3,
      email: `${u3}@example.test`,
      emailVerified: true,
      signInProvider: 'google.com',
      oauthProvider: 'google',
      oauthSubjectId: `gsub_${suffix}_3`,
      displayName: 'Google Only User',
      authMode: 'login',
      isSuperAdmin: false,
      settings: { requireEmailSmtpVerification: true, requireRegistrationApproval: false },
      evaluateAuthGate: allowAllGate,
    });
    assert(
      r7.isNew && r7.profile.emailVerified === true && r7.profile.smtpEmailVerified === false,
      '7. Standalone Verified Google Login Keeps SMTP Flag Truthful',
      'emailVerified=true, smtpEmailVerified=false.',
      `Got fb=${r7.profile.emailVerified}, smtp=${r7.profile.smtpEmailVerified}`
    );

    // 8. Reject auto-link when existing email/password account is unverified (409 EMAIL_ACCOUNT_CONFLICT)
    const u2Google = track(`test_sync_${suffix}_u2_google`);
    let conflictCode = '';
    let conflictStatus = 0;
    try {
      await pgSyncAuthenticatedUser({
        tokenUid: u2Google,
        email: u2Email,
        emailVerified: true,
        signInProvider: 'google.com',
        oauthProvider: 'google',
        oauthSubjectId: `gsub_${suffix}_2`,
        authMode: 'login',
        isSuperAdmin: false,
        settings: { requireEmailSmtpVerification: true, requireRegistrationApproval: false },
        evaluateAuthGate: allowAllGate,
      });
    } catch (err: any) {
      conflictCode = String(err?.code || '');
      conflictStatus = Number(err?.statusCode || 0);
    }
    assert(
      conflictStatus === 409 && conflictCode === 'EMAIL_ACCOUNT_CONFLICT',
      '8. Reject Auto-Link for Unverified Existing Account (409)',
      `Rejected with HTTP ${conflictStatus} (${conflictCode}).`,
      `Expected 409 EMAIL_ACCOUNT_CONFLICT, got ${conflictStatus} (${conflictCode})`
    );

    // 9. Reject auto-link when OAuth subject ID mismatches (409 OAUTH_IDENTITY_MISMATCH)
    const u1Mismatch = track(`test_sync_${suffix}_u1_mismatch`);
    let mismatchCode = '';
    let mismatchStatus = 0;
    try {
      await pgSyncAuthenticatedUser({
        tokenUid: u1Mismatch,
        email: u1Email,
        emailVerified: true,
        signInProvider: 'google.com',
        oauthProvider: 'google',
        oauthSubjectId: `gsub_${suffix}_WRONG`,
        authMode: 'login',
        isSuperAdmin: false,
        settings: { requireEmailSmtpVerification: true, requireRegistrationApproval: false },
        evaluateAuthGate: allowAllGate,
      });
    } catch (err: any) {
      mismatchCode = String(err?.code || '');
      mismatchStatus = Number(err?.statusCode || 0);
    }
    assert(
      mismatchStatus === 409 && mismatchCode === 'OAUTH_IDENTITY_MISMATCH',
      '9. Reject Auto-Link on OAuth Subject Mismatch (409)',
      `Rejected with HTTP ${mismatchStatus} (${mismatchCode}).`,
      `Expected 409 OAUTH_IDENTITY_MISMATCH, got ${mismatchStatus} (${mismatchCode})`
    );

    // 10. Legacy verified user compatibility (email_verified_at set, extra booleans absent)
    const uLegacy = track(`test_sync_${suffix}_legacy`);
    const uLegacyEmail = `${uLegacy}@example.test`;
    await pool.query(
      `INSERT INTO users (uid, username, email, full_name, role, status, referral_code, email_verified, email_verified_at, extra_data, created_at, updated_at)
       VALUES ($1, $2, $3, 'Legacy User', 'publisher', 'active', $4, false, $5, '{}'::jsonb, $5, $5)`,
      [uLegacy, `leg_${suffix}`.slice(0, 28), uLegacyEmail, `LG${suffix.slice(0, 6).toUpperCase()}`, now]
    );
    const r10 = await pgSyncAuthenticatedUser({
      tokenUid: uLegacy,
      email: uLegacyEmail,
      emailVerified: false,
      signInProvider: 'password',
      authMode: 'login',
      isSuperAdmin: false,
      settings: { requireEmailSmtpVerification: true, requireRegistrationApproval: false },
      evaluateAuthGate: allowAllGate,
    });
    assert(
      !r10.isNew && r10.profile.emailVerified === true && Boolean(r10.profile.emailVerifiedAt) && r10.profile.smtpEmailVerified === false,
      '10. Legacy Verified User (email_verified_at Only) Compatibility',
      'Legacy user recognized as emailVerified=true without falsely fabricating smtpEmailVerified=true.',
      `Got fb=${r10.profile.emailVerified}, smtp=${r10.profile.smtpEmailVerified}, at=${r10.profile.emailVerifiedAt}`
    );
  } finally {
    if (createdUids.length > 0) {
      await pool.query(`DELETE FROM email_activations WHERE uid = ANY($1::text[])`, [createdUids]).catch(() => {});
      await pool.query(`DELETE FROM users WHERE uid = ANY($1::text[])`, [createdUids]).catch(() => {});
    }
    await pool.end().catch(() => {});
  }
}

async function main() {
  console.log('=== Shortlinku Isolated Registration, Sync & Email Test Suite ===');
  await testEmailTemplatesCatalog();
  await testMissingDbGuardContract();
  await testNeonPreviewSyncScenarios();
  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  const blockedCount = results.filter((r) => r.status === 'BLOCKED').length;
  console.log('=================================================================');
  console.log(`Total: ${results.length} | PASS: ${passed} | FAIL: ${failed} | BLOCKED: ${blockedCount}`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('Test suite error:', err);
  process.exit(1);
});
