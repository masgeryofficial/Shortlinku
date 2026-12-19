/**
 * Automated Audit Script: User Registration, Firestore `users` Sync & Email Verification
 *
 * Usage:
 *   npm run audit:users              # Runs full static + live end-to-end audit
 *   npm run audit:users -- --static  # Runs static verification only (no network calls)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

const results: CheckResult[] = [];
const STATIC_ONLY = process.argv.includes('--static');
const BASE_URL = process.env.AUDIT_BASE_URL || 'http://127.0.0.1:3000';

function record(name: string, passed: boolean, detail: string) {
  results.push({ name, passed, detail });
  const icon = passed ? 'PASS' : 'FAIL';
  console.log(`[${icon}] ${name}: ${detail}`);
}

function readText(relPath: string): string {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

function toFsValue(val: unknown): Record<string, any> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(toFsValue) } };
  if (typeof val === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFsValue(v: any): any {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue?.values || []).map(fromFsValue);
  if ('mapValue' in v) {
    const out: Record<string, any> = {};
    for (const [k, sub] of Object.entries(v.mapValue?.fields || {})) {
      out[k] = fromFsValue(sub);
    }
    return out;
  }
  return undefined;
}

function runStaticChecks() {
  // 1. Blueprint schema fields
  const blueprint = JSON.parse(readText('firebase-blueprint.json'));
  const userProps = blueprint?.entities?.UserProfile?.properties || {};
  const hasBlueprintFields =
    userProps.emailVerified?.type === 'boolean' &&
    userProps.smtpEmailVerified?.type === 'boolean' &&
    userProps.emailVerifiedAt?.type === 'string';
  record(
    'Blueprint UserProfile Schema',
    hasBlueprintFields,
    hasBlueprintFields
      ? 'emailVerified, smtpEmailVerified, and emailVerifiedAt are defined in firebase-blueprint.json.'
      : 'Missing one or more email verification sync fields in firebase-blueprint.json.'
  );

  // 2. Firestore security rules allow unverified sign-up writes & owner emailVerified sync (no spoofing)
  const rules = readText('firestore.rules');
  const allowsUnverifiedUserCreate =
    /match \/users\/\{uid\}[\s\S]*?allow create:\s*if isValidId\(uid\) && isSignedIn\(\) && isOwner\(uid\)/.test(rules);
  const enforcesCreateAntiSpoof =
    rules.includes("incoming().emailVerified == request.auth.token.email_verified");
  const allowsOwnerEmailSync =
    rules.includes("incoming().diff(existing()).affectedKeys().hasOnly(['emailVerified', 'emailVerifiedAt', 'updatedAt'])");
  const allowsUnverifiedPrivateCreate =
    /match \/private\/info[\s\S]*?allow create:\s*if isValidId\(uid\) && isSignedIn\(\) && isOwner\(uid\)/.test(rules);
  record(
    'Firestore Security Rules',
    allowsUnverifiedUserCreate && enforcesCreateAntiSpoof && allowsOwnerEmailSync && allowsUnverifiedPrivateCreate,
    allowsUnverifiedUserCreate && enforcesCreateAntiSpoof && allowsOwnerEmailSync && allowsUnverifiedPrivateCreate
      ? 'Sign-up writes for unverified Firebase users and anti-spoofed emailVerified sync are configured.'
      : 'Check match /users/{uid} and /private/info rules in firestore.rules.'
  );

  // 3. dbService.ts diagnostic routine + create payload
  const dbService = readText('src/lib/dbService.ts');
  const hasDiagnosticFn = dbService.includes('export async function diagnoseAndRepairUserFirestoreDoc');
  const setsInitialEmailVerified =
    dbService.includes('emailVerified: Boolean(firebaseUser.emailVerified)') &&
    dbService.includes('smtpEmailVerified: Boolean(firebaseUser.emailVerified)');
  record(
    'dbService Diagnostic & Initial User Write',
    hasDiagnosticFn && setsInitialEmailVerified,
    hasDiagnosticFn && setsInitialEmailVerified
      ? 'diagnoseAndRepairUserFirestoreDoc exported and ensureUserDocuments initializes emailVerified.'
      : 'Missing diagnostic routine or emailVerified initialization in src/lib/dbService.ts.'
  );

  // 4. AuthContext integration
  const authCtx = readText('src/context/AuthContext.tsx');
  const runsDiagInAuth = authCtx.includes('diagnoseAndRepairUserFirestoreDoc(user');
  const forcesIdTokenRefresh = authCtx.includes('getIdToken(true)');
  const triggersSmtpAlways = authCtx.includes('/api/registration/send-activation');
  record(
    'AuthContext Sync & SMTP Activation',
    runsDiagInAuth && forcesIdTokenRefresh && triggersSmtpAlways,
    runsDiagInAuth && forcesIdTokenRefresh && triggersSmtpAlways
      ? 'AuthContext executes Firestore diagnostic routine, refreshes Firebase ID tokens, and invokes SMTP activation.'
      : 'Missing diagnostic routine, token refresh, or SMTP activation trigger in AuthContext.tsx.'
  );

  // 5. AdminPanel user merge
  const adminPanel = readText('src/components/AdminPanel.tsx');
  const mergesServerAndFirestoreUsers =
    adminPanel.includes('for (const su of (sum?.users || []) as UserProfile[])') &&
    adminPanel.includes('userMap.set');
  record(
    'AdminPanel User List Merge',
    mergesServerAndFirestoreUsers,
    mergesServerAndFirestoreUsers
      ? 'AdminPanel merges Firestore users with /api/admin/summary users by uid.'
      : 'AdminPanel does not merge backend fallback users with Firestore users.'
  );

  // 6. All 9 Email Templates exist in backend emailService
  const emailSvc = readText('server/emailTemplatesCatalog.ts');
  const requiredTemplates = [
    'welcome',
    'password_reset',
    'account_suspension',
    'publisher_payout_proof',
    'password_email_change',
    'advertiser_invoice',
    'advertiser_payment_proof',
    'suspicious_device',
    'suspicious_login',
  ];
  const missingTpls = requiredTemplates.filter((t) => !emailSvc.includes(`${t}:`));
  record(
    'SMTP Email Templates Coverage (9 Templates)',
    missingTpls.length === 0,
    missingTpls.length === 0
      ? 'All 9 required email templates are defined in server/emailTemplatesCatalog.ts.'
      : `Missing templates in emailTemplatesCatalog.ts: ${missingTpls.join(', ')}`
  );
}

async function runLiveAudit() {
  const fbConfig = JSON.parse(readText('firebase-applet-config.json'));
  const apiKey = String(fbConfig.apiKey || '').trim();
  const projectId = String(fbConfig.projectId || '').trim();
  const dbId = String(fbConfig.firestoreDatabaseId || '(default)').trim();
  const fsDocBase = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents`;

  if (!apiKey || !projectId) {
    record('Live Config Check', false, 'Missing apiKey or projectId in firebase-applet-config.json.');
    return;
  }

  // Check if local server is reachable
  let serverOnline = false;
  try {
    const ping = await fetch(`${BASE_URL}/api/public/stats`);
    serverOnline = ping.ok;
  } catch {
    serverOnline = false;
  }
  record(
    'Backend Server Reachability',
    serverOnline,
    serverOnline
      ? `Server reachable at ${BASE_URL}.`
      : `Server not reachable at ${BASE_URL}; backend HTTP checks skipped.`
  );

  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const tempEmail = `audit.sync.${suffix}@example.com`;
  const tempPassword = `Shortlinku#${suffix}99`;
  let uid = '';
  let idToken = '';

  try {
    // A. Sign up a temporary user in Firebase Auth
    const signUpResp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: tempEmail,
          password: tempPassword,
          returnSecureToken: true,
        }),
      }
    );
    const signUpJson: any = await signUpResp.json();
    if (!signUpResp.ok || !signUpJson?.localId || !signUpJson?.idToken) {
      record(
        'Live Firebase Auth Sign-Up',
        false,
        `accounts:signUp failed: ${signUpJson?.error?.message || signUpResp.status}`
      );
      return;
    }
    uid = String(signUpJson.localId);
    idToken = String(signUpJson.idToken);

    // Check Firebase Auth initial emailVerified flag via accounts:lookup
    const lookupResp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    const lookupJson: any = await lookupResp.json();
    const authVerified = Boolean(lookupJson?.users?.[0]?.emailVerified);
    record(
      'Live Firebase Auth Sign-Up',
      true,
      `Created temp Auth user uid=${uid}, emailVerified=${authVerified}.`
    );

    // Inspect public settings to match Firestore create rule requirement for status ('pending' vs 'active')
    let initialStatus = 'active';
    try {
      const pubSetResp = await fetch(`${fsDocBase}/admin_settings/public`);
      if (pubSetResp.ok) {
        const pubSetJson: any = await pubSetResp.json();
        const reqApproval = fromFsValue(pubSetJson?.fields?.requireRegistrationApproval);
        if (reqApproval === true) initialStatus = 'pending';
      }
    } catch {
      // default 'active'
    }

    const now = new Date().toISOString();
    const userPayload = {
      uid,
      username: `audit_${suffix}`.slice(0, 32),
      fullName: 'Audit Sync User',
      avatarUrl: '',
      role: 'publisher',
      status: initialStatus,
      deletionStatus: 'none',
      referralCode: `AU${suffix.slice(-6)}`.toUpperCase(),
      emailVerified: false,
      smtpEmailVerified: false,
      availableBalance: 0,
      pendingBalance: 0,
      totalPaid: 0,
      totalEarnings: 0,
      advertiserBalance: 0,
      sessionEpoch: 1,
      createdAt: now,
      updatedAt: now,
    };

    // B. Attempt Firestore users/{uid} creation as unverified user
    const createUserResp = await fetch(
      `${fsDocBase}/users?documentId=${encodeURIComponent(uid)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ fields: toFsValue(userPayload).mapValue.fields }),
      }
    );
    const createUserOk = createUserResp.ok;
    const createUserBody = await createUserResp.text();
    record(
      'Live Firestore `users` Create (Unverified User)',
      createUserOk,
      createUserOk
        ? `Successfully wrote users/${uid} to Firestore (status=${initialStatus}).`
        : `Failed creating users/${uid} (${createUserResp.status}): ${createUserBody.slice(0, 240)}`
    );

    // C. Attempt Firestore users/{uid}/private/info creation as unverified user
    const privPayload = {
      uid,
      email: tempEmail,
      phone: '',
      country: 'Indonesia',
      language: 'id',
      timezone: 'Asia/Jakarta',
      twoFactorEnabled: false,
      emailNotifications: true,
      privacyPublicProfile: false,
      emailVerified: false,
      updatedAt: now,
    };
    const createPrivResp = await fetch(
      `${fsDocBase}/users/${encodeURIComponent(uid)}/private?documentId=info`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ fields: toFsValue(privPayload).mapValue.fields }),
      }
    );
    const createPrivOk = createPrivResp.ok;
    const createPrivBody = await createPrivResp.text();
    record(
      'Live Firestore `users/{uid}/private/info` Create',
      createPrivOk,
      createPrivOk
        ? `Successfully wrote users/${uid}/private/info.`
        : `Failed creating private/info (${createPrivResp.status}): ${createPrivBody.slice(0, 240)}`
    );

    // D. Read back users/{uid} and verify emailVerified matches Firebase Auth
    const readUserResp = await fetch(`${fsDocBase}/users/${encodeURIComponent(uid)}`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    const readUserJson: any = await readUserResp.json().catch(() => null);
    const fsEmailVerified = fromFsValue(readUserJson?.fields?.emailVerified);
    const syncMatched = readUserResp.ok && Boolean(fsEmailVerified) === authVerified;
    record(
      'Live `emailVerified` Auth <-> Firestore Sync',
      syncMatched,
      syncMatched
        ? `Verified Firestore emailVerified=${Boolean(fsEmailVerified)} matches Firebase Auth emailVerified=${authVerified}.`
        : `Mismatch or read error (${readUserResp.status}): fs=${String(fsEmailVerified)}, auth=${authVerified}`
    );

    // E. Anti-spoof verification: ensure Firestore rejects spoofing emailVerified=true
    const spoofResp = await fetch(
      `${fsDocBase}/users/${encodeURIComponent(uid)}?updateMask.fieldPaths=emailVerified&updateMask.fieldPaths=updatedAt`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          fields: {
            emailVerified: { booleanValue: true },
            updatedAt: { stringValue: new Date().toISOString() },
          },
        }),
      }
    );
    const spoofBlocked = spoofResp.status === 403;
    record(
      'Firestore Anti-Spoof Rule Enforcement',
      spoofBlocked,
      spoofBlocked
        ? 'Firestore properly rejected spoofing emailVerified=true with 403 PERMISSION_DENIED.'
        : `Expected 403 PERMISSION_DENIED when spoofing emailVerified=true, got HTTP ${spoofResp.status}.`
    );

    // F. Test backend SMTP activation & user-state sync endpoints if server is online
    if (serverOnline) {
      const actResp = await fetch(`${BASE_URL}/api/registration/send-activation`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          fullName: userPayload.fullName,
          username: userPayload.username,
          email: tempEmail,
          country: 'Indonesia',
          role: 'publisher',
        }),
      });
      const actJson: any = await actResp.json().catch(() => null);
      const actOk = actResp.ok && Boolean(actJson?.ok);
      record(
        'Backend SMTP Activation Delivery',
        actOk,
        actOk
          ? `SMTP mode=${actJson?.smtpMode}, recipient=${actJson?.recipient}, detail="${actJson?.detail}"`
          : `SMTP activation returned HTTP ${actResp.status}: ${actJson?.detail || actJson?.error || 'unknown error'}`
      );

      const statusResp = await fetch(`${BASE_URL}/api/registration/activation-status`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const statusJson: any = await statusResp.json().catch(() => null);
      const statusOk = statusResp.ok && statusJson?.uid === uid && statusJson?.firebaseEmailVerified === false;
      record(
        'Backend Activation Status Endpoint',
        statusOk,
        statusOk
          ? `uid=${statusJson?.uid}, lastDeliveryStatus=${statusJson?.lastDeliveryStatus}, mode=${statusJson?.lastDeliverySmtpMode}`
          : `Unexpected activation-status response (${statusResp.status})`
      );

      const syncResp = await fetch(`${BASE_URL}/api/sync/user-state`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          profile: userPayload,
          privateInfo: privPayload,
        }),
      });
      record(
        'Backend User Snapshot Sync (/api/sync/user-state)',
        syncResp.ok,
        syncResp.ok
          ? `User ${uid} synced into backend platformStore for Admin Panel visibility.`
          : `Failed syncing user-state: HTTP ${syncResp.status}`
      );
    }
  } finally {
    // Clean up temporary Auth account
    if (idToken) {
      await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      ).catch(() => {});
    }
  }
}

async function main() {
  console.log('=== Shortlinku Registration & Email Verification Audit ===');
  runStaticChecks();
  if (!STATIC_ONLY) {
    await runLiveAudit();
  }
  const failed = results.filter((r) => !r.passed);
  console.log('==========================================================');
  console.log(`Total Checks: ${results.length} | Passed: ${results.length - failed.length} | Failed: ${failed.length}`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Audit script encountered an unhandled error:', err);
  process.exit(1);
});
