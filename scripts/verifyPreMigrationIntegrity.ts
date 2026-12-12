/**
 * Pre-Migration Data Integrity & Checksum Verification Script (READ-ONLY)
 * Verifies foreign keys, balances, entity relations, and SHA-256 checksums before migration.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

interface IntegrityCheck {
  name: string;
  passed: boolean;
  detail: string;
}

function computeSha256(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function runIntegrityAudit() {
  const checks: IntegrityCheck[] = [];
  console.log('=== Pre-Migration Data Integrity & Checksum Audit (READ-ONLY) ===\n');

  const mainStorePath = path.join(ROOT_DIR, 'data', 'platform_store.json');
  const backupStorePath = path.join(ROOT_DIR, 'data', 'backups', 'pre_pg_migration_2026-11-26T17-59-50-358Z', 'platform_store.json');

  // 1. Checksum of main store
  const mainHash = computeSha256(mainStorePath);
  const mainSize = fs.statSync(mainStorePath).size;
  checks.push({
    name: 'Main Store SHA-256 Checksum',
    passed: mainHash.length === 64,
    detail: `SHA-256: ${mainHash} (size: ${mainSize} bytes)`
  });

  // 2. Checksum of backup store
  const backupHash = computeSha256(backupStorePath);
  const backupMatch = mainHash === backupHash;
  checks.push({
    name: 'Backup Store Match & Checksum',
    passed: backupMatch,
    detail: backupMatch
      ? `Backup SHA-256 matches main store exactly: ${backupHash}`
      : `Mismatch! Main: ${mainHash}, Backup: ${backupHash}`
  });

  const store = JSON.parse(fs.readFileSync(mainStorePath, 'utf8'));
  const userMap = store.users || {};
  const userIds = new Set(Object.keys(userMap));

  // 3. User balance integrity & Super Admin verification
  let hasNegative = false;
  let superAdminFound = false;
  let superAdminBal = { avail: 0, adv: 0 };

  for (const [uid, u] of Object.entries(userMap as Record<string, any>)) {
    const avail = Number(u.availableBalance || 0);
    const adv = Number(u.advertiserBalance || 0);
    if (avail < 0 || adv < 0) hasNegative = true;
    if (u.role === 'super_admin' || u.email === 'nadiafebriana310@gmail.com') {
      superAdminFound = true;
      superAdminBal = { avail, adv };
    }
  }

  checks.push({
    name: 'Super Admin Account & Balances',
    passed: superAdminFound && superAdminBal.adv > 500000,
    detail: `Super Admin found: ${superAdminFound}, Adv Bal: $${superAdminBal.adv.toFixed(2)}, Pub Bal: $${superAdminBal.avail.toFixed(4)}`
  });

  checks.push({
    name: 'Zero Negative Balances Check',
    passed: !hasNegative,
    detail: hasNegative ? 'Found negative balance in store!' : 'All user balances are non-negative (>= 0).'
  });

  // 4. Foreign Key: Websites -> Users
  let orphanWebsites = 0;
  for (const w of Object.values(store.websites || {}) as any[]) {
    if (!userIds.has(w.userId)) orphanWebsites++;
  }
  checks.push({
    name: 'Foreign Key: Websites -> Users',
    passed: orphanWebsites === 0,
    detail: `Total websites: ${Object.keys(store.websites || {}).length}, Orphan: ${orphanWebsites}`
  });

  // 5. Foreign Key: Short Links -> Users
  let orphanLinks = 0;
  for (const l of Object.values(store.shortLinks || {}) as any[]) {
    if (!userIds.has(l.userId)) orphanLinks++;
  }
  checks.push({
    name: 'Foreign Key: Short Links -> Users',
    passed: orphanLinks === 0,
    detail: `Total short links: ${Object.keys(store.shortLinks || {}).length}, Orphan: ${orphanLinks}`
  });

  // 6. Foreign Key: Campaigns -> Users
  let orphanCampaigns = 0;
  for (const c of Object.values(store.campaigns || {}) as any[]) {
    if (!userIds.has(c.advertiserId)) orphanCampaigns++;
  }
  checks.push({
    name: 'Foreign Key: Campaigns -> Users',
    passed: orphanCampaigns === 0,
    detail: `Total campaigns: ${Object.keys(store.campaigns || {}).length}, Orphan: ${orphanCampaigns}`
  });

  // 7. Foreign Key: Identity Verifications -> Users
  let orphanKyc = 0;
  for (const k of Object.values(store.identityVerifications || {}) as any[]) {
    if (!userIds.has(k.userId)) orphanKyc++;
  }
  checks.push({
    name: 'Foreign Key: Identity Verifications -> Users',
    passed: orphanKyc === 0,
    detail: `Total KYC requests: ${Object.keys(store.identityVerifications || {}).length}, Orphan: ${orphanKyc}`
  });

  // 8. Integrations & Payment Gateways Configured
  const pgMidtrans = Boolean(store.integrations?.paymentGateways?.midtrans?.serverKey);
  const pgPaypal = Boolean(store.integrations?.paymentGateways?.paypal?.clientId);
  checks.push({
    name: 'Payment Gateways & Integrations Integrity',
    passed: pgMidtrans && pgPaypal,
    detail: `Midtrans configured: ${pgMidtrans}, PayPal configured: ${pgPaypal}`
  });

  // Print results
  for (const c of checks) {
    const icon = c.passed ? 'PASS' : 'FAIL';
    console.log(`[${icon}] ${c.name}`);
    console.log(`       ${c.detail}`);
  }

  const failed = checks.filter((c) => !c.passed);
  console.log('\n--------------------------------------------------------------');
  console.log(`Pre-Migration Integrity: ${checks.length} checks, ${checks.length - failed.length} passed, ${failed.length} failed.`);
  if (failed.length > 0) process.exit(1);
}

runIntegrityAudit().catch((err) => {
  console.error('Integrity audit encountered an error:', err);
  process.exit(1);
});
