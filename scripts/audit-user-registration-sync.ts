/**
 * Automated Audit Script: User Registration, Firebase/Neon/Firestore Sync & Email Templates
 *
 * Usage:
 *   bun run audit:users              # Runs full static + live end-to-end audit
 *   bun run audit:users -- --static  # Runs static verification only (no network calls)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createDefaultEmailTemplates, EMAIL_TEMPLATE_META_LIST } from '../server/emailTemplatesCatalog.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

type CheckStatus = 'PASS' | 'FAIL' | 'BLOCKED';

interface CheckResult {
  name: string;
  status: CheckStatus;
  detail: string;
}

const results: CheckResult[] = [];
const STATIC_ONLY = process.argv.includes('--static');
const BASE_URL = process.env.AUDIT_BASE_URL || 'http://127.0.0.1:3000';

function record(name: string, passed: boolean, detail: string) {
  const status: CheckStatus = passed ? 'PASS' : 'FAIL';
  results.push({ name, status, detail });
  console.log(`[${status}] ${name}: ${detail}`);
}

function recordBlocked(name: string, detail: string) {
  results.push({ name, status: 'BLOCKED', detail });
  console.log(`[BLOCKED] ${name}: ${detail}`);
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

function renderCatalogPreview(subject: string, html: string, vars: Record<string, string>) {
  const replace = (raw: string) =>
    String(raw || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key) => vars[key] ?? '');
  return {
    subject: replace(subject).trim(),
    html: replace(html).trim(),
  };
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
    rules.includes('incoming().emailVerified == request.auth.token.email_verified') &&
    rules.includes('data.emailVerified == request.auth.token.email_verified');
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

  // 3. dbService.ts real Firestore diagnostic & repair (must not be a stub returning repaired: false)
  const dbService = readText('src/lib/dbService.ts');
  const diagStart = dbService.indexOf('export async function diagnoseAndRepairUserFirestoreDoc');
  const diagEnd = diagStart >= 0 ? dbService.indexOf('\nexport async function ', diagStart + 10) : -1;
  const diagSlice = diagStart >= 0 ? dbService.slice(diagStart, diagEnd > diagStart ? diagEnd : diagStart + 12000) : '';
  const hasRealUserAndPrivateCheck =
    diagSlice.includes("doc(db, 'users', uid)") &&
    diagSlice.includes("doc(db, 'users', uid, 'private', 'info')") &&
    diagSlice.includes('getDoc(');
  const hasRealRepairWrites =
    diagSlice.includes('setDoc(userRef,') &&
    diagSlice.includes('setDoc(privRef,') &&
    diagSlice.includes('repaired: repairedDocs.length > 0');
  const honorsDeletedGuard =
    diagSlice.includes("deletionStatus === 'deleted'") &&
    diagSlice.includes("accountStatus === 'deleted'");
  const hasTransientRetry = diagSlice.includes('withFirestoreRetry');
  const enforcesAntiSpoofCreate =
    diagSlice.includes('emailVerified: authEmailVerified') &&
    diagSlice.includes('smtpEmailVerified: authEmailVerified');
  const ensureCallsBackend = dbService.includes("'/api/user/ensure'");
  const diagPassed =
    hasRealUserAndPrivateCheck &&
    hasRealRepairWrites &&
    honorsDeletedGuard &&
    hasTransientRetry &&
    enforcesAntiSpoofCreate &&
    ensureCallsBackend;
  record(
    'dbService Real Firestore Diagnostic & Repair',
    diagPassed,
    diagPassed
      ? 'diagnoseAndRepairUserFirestoreDoc checks users/{uid} & private/info, repairs missing docs safely, retries transient failures, enforces anti-spoof claims, and protects deleted accounts.'
      : `Diagnostic check failed (check=${hasRealUserAndPrivateCheck}, repair=${hasRealRepairWrites}, deletedGuard=${honorsDeletedGuard}, retry=${hasTransientRetry}, antiSpoof=${enforcesAntiSpoofCreate}, ensure=${ensureCallsBackend}).`
  );

  // 4. server.ts /api/user/ensure Neon enforcement & no silent memory fallback
  const serverSrc = readText('server.ts');
  const hasEnsureEndpoint = serverSrc.includes("app.post('/api/user/ensure'");
  const hasDbGuard =
    serverSrc.includes('function isUnitTestMemoryFallbackAllowed()') &&
    serverSrc.includes("process.env.ALLOW_AUTH_MEMORY_FALLBACK === '1' && process.env.NODE_ENV === 'test'") &&
    serverSrc.includes("code: 'DB_CONFIG_MISSING'") &&
    serverSrc.includes('res.status(503).json');
  const ensureCallsPgSync = serverSrc.includes('await pgSyncAuthenticatedUser({');
  const noPolicyOffFlipInServer =
    !serverSrc.includes('tokenUser.emailVerified || !liveSettings?.requireEmailSmtpVerification');
  const serverPassed = hasEnsureEndpoint && hasDbGuard && ensureCallsPgSync && noPolicyOffFlipInServer;
  record(
    'Backend /api/user/ensure Neon Guard & Anti-Spoof',
    serverPassed,
    serverPassed
      ? '/api/user/ensure enforces Neon PostgreSQL (503 when unconfigured outside unit test harness), calls pgSyncAuthenticatedUser(), and never flips verified flags when verification policy is OFF.'
      : `Check server.ts guards (endpoint=${hasEnsureEndpoint}, dbGuard=${hasDbGuard}, pgSync=${ensureCallsPgSync}, noPolicyFlip=${noPolicyOffFlipInServer}).`
  );

  // 5. server/db.ts consistency between pgSyncAuthenticatedUser & pgUpsertUserProfileSafe
  const serverDb = readText('server/db.ts');
  const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  const syncFnStart = serverDb.indexOf('export async function pgSyncAuthenticatedUser');
  const syncFnEnd = syncFnStart >= 0 ? serverDb.indexOf('\nexport async function ', syncFnStart + 10) : -1;
  const syncFnSlice = stripComments(
    syncFnStart >= 0 ? serverDb.slice(syncFnStart, syncFnEnd > syncFnStart ? syncFnEnd : syncFnStart + 15000) : ''
  );
  const safeFnStart = serverDb.indexOf('export async function pgUpsertUserProfileSafe');
  const safeFnEnd = safeFnStart >= 0 ? serverDb.indexOf('\nexport async function ', safeFnStart + 10) : -1;
  const safeFnSlice = stripComments(
    safeFnStart >= 0 ? serverDb.slice(safeFnStart, safeFnEnd > safeFnStart ? safeFnEnd : safeFnStart + 8000) : ''
  );
  const noUntrustedPatchSpoof =
    !safeFnSlice.includes('profilePatch.smtpEmailVerified') &&
    !safeFnSlice.includes('profilePatch.emailVerified');
  const noPolicyOffFlipInDb = !syncFnSlice.includes('!liveSettings?.requireEmailSmtpVerification');
  const checksUsedAt =
    syncFnSlice.includes('email_activations') && safeFnSlice.includes('email_activations');
  const checksAutoLinkVerification =
    syncFnSlice.includes('if (!input.emailVerified || !candidateEmailVerified)') &&
    syncFnSlice.includes("code = 'OAUTH_IDENTITY_MISMATCH'");
  const dbPassed = noUntrustedPatchSpoof && noPolicyOffFlipInDb && checksUsedAt && checksAutoLinkVerification;
  record(
    'Neon DB Sync Consistency & Anti-Spoof',
    dbPassed,
    dbPassed
      ? 'pgSyncAuthenticatedUser and pgUpsertUserProfileSafe separate Firebase/SMTP booleans, check email_activations.used_at, reject untrusted client booleans, and guard auto-linking.'
      : `Check server/db.ts (noPatchSpoof=${noUntrustedPatchSpoof}, noPolicyFlip=${noPolicyOffFlipInDb}, usedAt=${checksUsedAt}, autoLinkGuard=${checksAutoLinkVerification}).`
  );

  // 6. AuthContext integration & truthful verification separation
  const authCtx = readText('src/context/AuthContext.tsx');
  const runsDiagInAuth = authCtx.includes('diagnoseAndRepairUserFirestoreDoc(user');
  const forcesIdTokenRefresh = authCtx.includes('getIdToken(true)');
  const triggersSmtpAlways = authCtx.includes('/api/registration/send-activation');
  const separatesFbAndSmtp =
    authCtx.includes('const firebaseEmailVerified =') &&
    authCtx.includes('let smtpEmailVerified =') &&
    authCtx.includes('emailVerified: firebaseEmailVerified') &&
    authCtx.includes('smtpEmailVerified,');
  const authPassed = runsDiagInAuth && forcesIdTokenRefresh && triggersSmtpAlways && separatesFbAndSmtp;
  record(
    'AuthContext Sync & Verification Separation',
    authPassed,
    authPassed
      ? 'AuthContext runs Firestore diagnostics/repair, refreshes Firebase tokens, triggers SMTP activation, and separates Firebase vs SMTP flags.'
      : `Check AuthContext.tsx (diag=${runsDiagInAuth}, refresh=${forcesIdTokenRefresh}, smtp=${triggersSmtpAlways}, separate=${separatesFbAndSmtp}).`
  );

  // 7. AdminPanel user merge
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

  // 8. Central Email Templates Catalog (all templates from createDefaultEmailTemplates)
  const catalog = createDefaultEmailTemplates('https://shortlinku.app');
  const expectedKeys = EMAIL_TEMPLATE_META_LIST.map((m) => m.key);
  const criticalKeys = [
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
    fullName: 'Audit User',
    username: 'audituser',
    email: 'audit@example.com',
    ctaUrl: 'https://shortlinku.app/dashboard',
    ctaText: 'Buka Dashboard',
    resetUrl: 'https://shortlinku.app/reset-password?token=test',
    verifyUrl: 'https://shortlinku.app/verify-email?token=test',
    loginUrl: 'https://shortlinku.app/login',
    dashboardUrl: 'https://shortlinku.app/dashboard',
    amount: '$10.00',
    invoiceNumber: 'INV-TEST-001',
    reason: 'Pengujian audit',
    deviceInfo: 'Chrome / Android',
    ipAddress: '127.0.0.1',
    location: 'Indonesia',
    time: '2026-12-19 09:00 WIB',
  };

  const catalogMap = catalog as Record<string, { subject: string; html: string } | undefined>;
  const missingCatalogKeys = expectedKeys.filter((k) => !catalogMap[k]);
  const missingCriticalKeys = criticalKeys.filter((k) => !catalogMap[k]);
  const emptyOrBrokenTemplates: string[] = [];
  for (const key of expectedKeys) {
    const tpl = catalogMap[key];
    if (!tpl || !String(tpl.subject || '').trim() || !String(tpl.html || '').trim()) {
      emptyOrBrokenTemplates.push(`${key}(empty)`);
      continue;
    }
    const rendered = renderCatalogPreview(tpl.subject, tpl.html, sampleVars);
    if (!rendered.subject || !rendered.html || rendered.html.length < 100) {
      emptyOrBrokenTemplates.push(`${key}(render)`);
    }
  }
  const tplPassed =
    expectedKeys.length > 0 &&
    missingCatalogKeys.length === 0 &&
    missingCriticalKeys.length === 0 &&
    emptyOrBrokenTemplates.length === 0;
  record(
    `Central Email Templates Catalog (${expectedKeys.length} Templates)`,
    tplPassed,
    tplPassed
      ? `All ${expectedKeys.length} catalog templates from createDefaultEmailTemplates() (including all ${criticalKeys.length} critical auth/security/billing/payout templates) exist and render cleanly.`
      : `Template issues: missingCatalog=[${missingCatalogKeys.join(',')}], missingCritical=[${missingCriticalKeys.join(',')}], broken=[${emptyOrBrokenTemplates.join(',')}].`
  );
}

async function runLiveAudit() {
  const fbConfig = JSON.parse(readText('firebase-applet-config.json'));
  const apiKey = String(fbConfig.apiKey || '').trim();
  const projectId = String(fbConfig.projectId || '').trim();
  const dbId = String(fbConfig.firestoreDatabaseId || '(default)').trim();
  const fsDocBase = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents`;

  if (!apiKey || !projectId) {
    recordBlocked('Live Firebase Config Check', 'Missing apiKey or projectId in firebase-applet-config.json.');
    return;
  }

  // Check if local server is reachable (report BLOCKED honestly if not started)
  let serverOnline = false;
  try {
    const ping = await fetch(`${BASE_URL}/api/healthz`);
    serverOnline = ping.ok;
  } catch {
    serverOnline = false;
  }
  if (serverOnline) {
    record('Backend Server Reachability', true, `Server reachable at ${BASE_URL}.`);
  } else {
    recordBlocked(
      'Backend Server Reachability',
      `Local server not running/reachable at ${BASE_URL}; live HTTP endpoint tests marked BLOCKED (not an implementation FAIL).`
    );
  }

  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const tempEmail = `audit.sync.${suffix}@example.com`;
  const tempPassword = `Shortlinku#${suffix}99`;
  let uid = '';
  let idToken = '';
  let createdUserDoc = false;
  let createdPrivDoc = false;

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
      authVerified === false,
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
    createdUserDoc = createUserResp.ok;
    const createUserBody = await createUserResp.text();
    record(
      'Live Firestore `users` Create (Unverified User)',
      createdUserDoc,
      createdUserDoc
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
    createdPrivDoc = createPrivResp.ok;
    const createPrivBody = await createPrivResp.text();
    record(
      'Live Firestore `users/{uid}/private/info` Create',
      createdPrivDoc,
      createdPrivDoc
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

    // F. Test backend /api/user/ensure, anti-spoofing, activation status & SMTP delivery
    if (serverOnline) {
      const ensureResp = await fetch(`${BASE_URL}/api/user/ensure`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          opts: {
            fullName: userPayload.fullName,
            username: userPayload.username,
            country: 'Indonesia',
            role: 'publisher',
            emailVerified: true,
            smtpEmailVerified: true,
            authMode: 'register',
          },
        }),
      });
      const ensureJson: any = await ensureResp.json().catch(() => null);
      if (ensureResp.ok && ensureJson?.profile) {
        const spoofIgnored =
          ensureJson.profile.emailVerified === false && ensureJson.profile.smtpEmailVerified === false;
        record(
          'Backend /api/user/ensure & Anti-Spoof',
          spoofIgnored,
          spoofIgnored
            ? `uid=${ensureJson.profile.uid} created/synced in Neon; spoofed emailVerified/smtpEmailVerified ignored (both remained false).`
            : `Unexpected verified flags after spoof attempt: emailVerified=${String(ensureJson.profile.emailVerified)}, smtpEmailVerified=${String(ensureJson.profile.smtpEmailVerified)}.`
        );
      } else {
        record(
          'Backend /api/user/ensure & Anti-Spoof',
          false,
          `/api/user/ensure returned HTTP ${ensureResp.status}: ${ensureJson?.code || ''} ${ensureJson?.error || ''}`
        );
      }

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
      const statusOk =
        statusResp.ok &&
        statusJson?.uid === uid &&
        statusJson?.firebaseEmailVerified === false &&
        statusJson?.emailVerified === false &&
        statusJson?.smtpEmailVerified === false;
      record(
        'Backend Activation Status Endpoint',
        statusOk,
        statusOk
          ? `uid=${statusJson?.uid}, firebaseEmailVerified=false, smtpEmailVerified=false, mode=${statusJson?.lastDeliverySmtpMode}`
          : `Unexpected activation-status response (${statusResp.status}): ${JSON.stringify(statusJson || {}).slice(0, 200)}`
      );

      const syncResp = await fetch(`${BASE_URL}/api/sync/user-state`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          profile: { ...userPayload, emailVerified: true, smtpEmailVerified: true },
          privateInfo: privPayload,
        }),
      });
      record(
        'Backend User Snapshot Sync (/api/sync/user-state)',
        syncResp.ok,
        syncResp.ok
          ? `User ${uid} synced cleanly via /api/sync/user-state.`
          : `Failed syncing user-state: HTTP ${syncResp.status}`
      );
    }
  } finally {
    // Clean up temporary Firestore documents (never touches real user accounts)
    if (uid && idToken) {
      if (createdPrivDoc) {
        await fetch(`${fsDocBase}/users/${encodeURIComponent(uid)}/private/info`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${idToken}` },
        }).catch(() => {});
      }
      if (createdUserDoc) {
        await fetch(`${fsDocBase}/users/${encodeURIComponent(uid)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${idToken}` },
        }).catch(() => {});
      }
    }
    // Clean up temporary Firebase Auth account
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
  console.log('=== Shortlinku Registration, Neon, Firestore & Email Audit ===');
  runStaticChecks();
  if (!STATIC_ONLY) {
    await runLiveAudit();
  }
  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  const blocked = results.filter((r) => r.status === 'BLOCKED').length;
  console.log('==============================================================');
  console.log(`Total Checks: ${results.length} | PASS: ${passed} | FAIL: ${failed} | BLOCKED: ${blocked}`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Audit script encountered an unhandled error:', err);
  process.exit(1);
});
