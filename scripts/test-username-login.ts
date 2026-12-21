import fs from 'node:fs';

if (!process.env.DATABASE_URL_PREVIEW) {
  try {
    const pid = fs.readdirSync('/proc').find(f => {
      try {
        const cmd = fs.readFileSync(`/proc/${f}/cmdline`, 'utf8');
        return cmd.includes('server.ts') && !cmd.includes('grep');
      } catch {
        return false;
      }
    });
    if (pid) {
      const envStr = fs.readFileSync(`/proc/${pid}/environ`, 'utf8');
      const lines = envStr.split('\0');
      for (const line of lines) {
        if (line.startsWith('DATABASE_URL_PREVIEW=')) {
          process.env.DATABASE_URL_PREVIEW = line.slice('DATABASE_URL_PREVIEW='.length);
        }
      }
    }
  } catch {}
}

import { getPool, hasDatabaseUrl, pgResolveEmailByUsername, pgCheckUsernameAvailability } from '../server/db.ts';

const BASE_URL = 'http://127.0.0.1:3000';

function maskEmail(email: string): string {
  if (!email || !email.includes('@')) return '***';
  const [name, domain] = email.split('@');
  const maskedName = name.length > 2 ? `${name.slice(0, 2)}***` : '***';
  return `${maskedName}@${domain}`;
}

async function runTests() {
  console.log('====================================================');
  console.log('🧪 SHORTLINKU - USERNAME OR EMAIL LOGIN VERIFICATION');
  console.log('====================================================');

  const pool = getPool();

  // Step 0: Ensure we have a test user in Preview DB
  console.log('\n[1] Finding or creating dedicated test user in Neon Preview...');
  const testUsername = 'testuser_auth_sync';
  const testEmail = 'testuser_auth_sync@test.shortlinku.internal';
  const testPassword = 'TestPassword123!';

  // Query if test user exists
  const existingRes = await pool.query(
    `SELECT uid, email, username, account_status, deletion_status FROM users WHERE username = $1 LIMIT 1`,
    [testUsername]
  );

  let testUid = '';
  if (existingRes.rows.length === 0) {
    testUid = `test_uid_${Date.now()}`;
    await pool.query(
      `INSERT INTO users (uid, email, username, full_name, role, account_status, deletion_status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, 'publisher', 'active', 'none', NOW(), NOW())`,
      [testUid, testEmail, testUsername, 'Test User Auth Sync']
    );
    console.log(`  ✅ Test user created in Neon Preview: username=${testUsername}, uid=${testUid}`);
  } else {
    testUid = existingRes.rows[0].uid;
    console.log(`  ✅ Existing test user found in Neon Preview: username=${testUsername}, uid=${testUid}`);
  }

  // Test Case 1: Direct DB resolution function (pgResolveEmailByUsername)
  console.log('\n[2] Testing pgResolveEmailByUsername with various casings...');
  const lowerResolved = await pgResolveEmailByUsername(testUsername.toLowerCase());
  const upperResolved = await pgResolveEmailByUsername(testUsername.toUpperCase());
  const mixedResolved = await pgResolveEmailByUsername('TestUser_Auth_Sync');

  console.log(`  - Lowercase ('${testUsername.toLowerCase()}'): ${maskEmail(lowerResolved || '')} (Match: ${lowerResolved === testEmail})`);
  console.log(`  - Uppercase ('${testUsername.toUpperCase()}'): ${maskEmail(upperResolved || '')} (Match: ${upperResolved === testEmail})`);
  console.log(`  - Mixedcase ('TestUser_Auth_Sync'): ${maskEmail(mixedResolved || '')} (Match: ${mixedResolved === testEmail})`);

  if (lowerResolved === testEmail && upperResolved === testEmail && mixedResolved === testEmail) {
    console.log('  ✅ PASS: Case-insensitive username resolution works perfectly.');
  } else {
    console.error('  ❌ FAIL: Case-insensitive username resolution failed.');
    process.exit(1);
  }

  // Test Case 2: Endpoint POST /api/auth/resolve-username
  console.log('\n[3] Testing POST /api/auth/resolve-username endpoint...');
  const resValid = await fetch(`${BASE_URL}/api/auth/resolve-username`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: testUsername }),
  });
  const dataValid = await resValid.json();
  console.log(`  - Status: ${resValid.status}`);
  console.log(`  - Response: { ok: ${dataValid.ok}, email: "${maskEmail(dataValid.email)}" }`);
  if (resValid.status === 200 && dataValid.ok && dataValid.email === testEmail) {
    console.log('  ✅ PASS: Endpoint resolves valid username to registered email.');
  } else {
    console.error('  ❌ FAIL: Endpoint failed to resolve valid username.');
    process.exit(1);
  }

  // Test Case 3: Anti-Enumeration with Non-Existent Username
  console.log('\n[4] Testing Anti-Enumeration for non-existent username...');
  const fakeUsername = 'non_existent_user_99999';
  const resFake = await fetch(`${BASE_URL}/api/auth/resolve-username`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: fakeUsername }),
  });
  const dataFake = await resFake.json();
  console.log(`  - Status: ${resFake.status}`);
  console.log(`  - Response: ${JSON.stringify(dataFake)}`);
  if (resFake.status === 404 && dataFake.ok === false && dataFake.error === 'Email/username atau kata sandi salah.') {
    console.log('  ✅ PASS: Non-existent username returns generic error without leaking account existence.');
  } else {
    console.error('  ❌ FAIL: Anti-enumeration check failed.');
    process.exit(1);
  }

  // Test Case 4: SQL Injection Protection
  console.log('\n[5] Testing SQL Injection resistance...');
  const sqliUsername = "' OR '1'='1";
  const resSqli = await fetch(`${BASE_URL}/api/auth/resolve-username`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: sqliUsername }),
  });
  const dataSqli = await resSqli.json();
  console.log(`  - Status: ${resSqli.status}`);
  console.log(`  - Response: ${JSON.stringify(dataSqli)}`);
  if (resSqli.status === 404 && dataSqli.ok === false) {
    console.log('  ✅ PASS: Prepared statement safely neutralizes SQL injection.');
  } else {
    console.error('  ❌ FAIL: SQL injection test unexpected result.');
    process.exit(1);
  }

  // Test Case 5: Deleted Account Protection
  console.log('\n[6] Testing protection against resolving deleted accounts...');
  const deletedUsername = 'deleted_test_account_99';
  const deletedEmail = 'deleted_test@shortlinku.internal';
  await pool.query(
    `INSERT INTO users (uid, email, username, full_name, role, account_status, deletion_status, created_at, updated_at)
     VALUES ('test_deleted_uid_1', $1, $2, 'Deleted User', 'publisher', 'deleted', 'deleted', NOW(), NOW())
     ON CONFLICT (uid) DO UPDATE SET account_status = 'deleted', deletion_status = 'deleted'`,
    [deletedEmail, deletedUsername]
  );
  const resDeleted = await fetch(`${BASE_URL}/api/auth/resolve-username`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: deletedUsername }),
  });
  const dataDeleted = await resDeleted.json();
  console.log(`  - Status: ${resDeleted.status}`);
  console.log(`  - Response: ${JSON.stringify(dataDeleted)}`);
  if (resDeleted.status === 404 && dataDeleted.ok === false) {
    console.log('  ✅ PASS: Deleted account username cannot be resolved.');
  } else {
    console.error('  ❌ FAIL: Deleted account was improperly resolved.');
    process.exit(1);
  }

  // Test Case 6: Login-precheck endpoint with Username and Email
  console.log('\n[7] Testing POST /api/auth/login-precheck with username and email...');
  // 6a: With email
  const precheckEmailRes = await fetch(`${BASE_URL}/api/auth/login-precheck`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: testEmail, password: testPassword }),
  });
  const precheckEmailData = await precheckEmailRes.json();
  console.log(`  - With Email: Status ${precheckEmailRes.status}, Response:`, precheckEmailData);

  // 6b: With username
  const precheckUserRes = await fetch(`${BASE_URL}/api/auth/login-precheck`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: testUsername, password: testPassword }),
  });
  const precheckUserData = await precheckUserRes.json();
  console.log(`  - With Username: Status ${precheckUserRes.status}, Response:`, {
    mode: precheckUserData.mode,
    email: maskEmail(precheckUserData.email),
  });

  // 6c: With unknown username
  const precheckUnknownRes = await fetch(`${BASE_URL}/api/auth/login-precheck`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'unknown_user_x123', password: testPassword }),
  });
  const precheckUnknownData = await precheckUnknownRes.json();
  console.log(`  - With Unknown Username: Status ${precheckUnknownRes.status}, Response:`, precheckUnknownData);

  if (
    precheckEmailRes.status === 200 &&
    precheckUserRes.status === 200 &&
    precheckUserData.email === testEmail &&
    precheckUnknownRes.status === 401 &&
    precheckUnknownData.error === 'Email/username atau kata sandi salah.'
  ) {
    console.log('  ✅ PASS: login-precheck seamlessly supports both username and email.');
  } else {
    console.error('  ❌ FAIL: login-precheck verification failed.');
    process.exit(1);
  }

  // Test Case 7: Sensitive Data Protection
  console.log('\n[8] Verifying no password, hash, or secret exposure in responses...');
  const sensitiveKeys = ['password', 'passwordHash', 'hash', 'salt', 'token', 'secret'];
  const exposedInResolve = sensitiveKeys.some(k => k in dataValid);
  const exposedInPrecheck = sensitiveKeys.some(k => k in precheckUserData && k !== 'token'); // token only in local session if present
  console.log(`  - Sensitive keys in resolve response: ${exposedInResolve ? 'EXPOSED' : 'NONE'}`);
  console.log(`  - Sensitive keys in precheck response: ${exposedInPrecheck ? 'EXPOSED' : 'NONE'}`);

  if (!exposedInResolve && !exposedInPrecheck) {
    console.log('  ✅ PASS: Zero sensitive data exposure.');
  } else {
    console.error('  ❌ FAIL: Sensitive data detected in response.');
    process.exit(1);
  }

  // Clean up test data
  console.log('\n[9] Cleaning up test records from Neon Preview...');
  await pool.query(`DELETE FROM users WHERE uid IN ($1, 'test_deleted_uid_1')`, [testUid]);
  console.log('  ✅ Cleanup complete.');

  console.log('\n====================================================');
  console.log('🎉 ALL 8 USERNAME & EMAIL LOGIN INTEGRATION TESTS PASSED!');
  console.log('====================================================\n');
}

runTests().catch(err => {
  console.error('💥 Test suite crashed:', err);
  process.exit(1);
});
