/**
 * Non-Destructive, Idempotent 3-Database Migration Runner
 * Source (STRICTLY READ-ONLY): Neon PostgreSQL (shortlinku_production)
 * Targets:
 *   - Supabase PostgreSQL (shortlinku-production) via SUPABASE_DATABASE_URL
 *   - Vercel Prisma Postgres (prisma-postgres-emerald-compass) via PRISMA_DIRECT_URL / PRISMA_DATABASE_URL
 *
 * Usage:
 *   npx tsx scripts/migrate-neon-to-3db.ts --dry-run
 *   npx tsx scripts/migrate-neon-to-3db.ts --target=supabase --execute
 *   npx tsx scripts/migrate-neon-to-3db.ts --target=prisma --execute
 *   npx tsx scripts/migrate-neon-to-3db.ts --target=all --execute
 */
import 'dotenv/config';
import { auditThreeDatabases, migrateNeonToTarget } from '../server/threeDbMigrationEngine.ts';

function parseArgValue(prefix: string): string | null {
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : null;
}

async function main() {
  const targetArg = (parseArgValue('--target=') || 'all').toLowerCase();
  const execute = process.argv.includes('--execute');
  const dryRun = !execute || process.argv.includes('--dry-run');
  const allowProdSource = process.argv.includes('--from-prod-neon');

  const sourceOverride = allowProdSource ? String(process.env.DATABASE_URL || '').trim() : undefined;

  console.log('=== SHORTLINKU SAFE NON-DESTRUCTIVE 3-DB MIGRATION ===');
  console.log(`Mode: ${dryRun ? 'DRY-RUN (no writes to any target)' : 'EXECUTE (idempotent ON CONFLICT DO NOTHING)'}`);
  console.log(`Target: ${targetArg}`);
  console.log(`Neon Source Protection: 100% READ-ONLY GUARANTEED\n`);

  const preAudit = await auditThreeDatabases({ allowDirectProdNeonRead: allowProdSource });
  if (!preAudit.neon.connected) {
    console.error(`[BLOCKED] Neon sumber tidak terhubung (${preAudit.neon.envVarUsed}): ${preAudit.neon.error}`);
    console.error('Pasang DATABASE_URL_PREVIEW (atau jalankan dengan --from-prod-neon jika DATABASE_URL Neon sudah terpasang) sebelum migrasi.');
    process.exitCode = 1;
    return;
  }

  const targets: Array<'SUPABASE' | 'PRISMA_POSTGRES'> = [];
  if (targetArg === 'all' || targetArg === 'supabase') targets.push('SUPABASE');
  if (targetArg === 'all' || targetArg === 'prisma' || targetArg === 'prisma_postgres') targets.push('PRISMA_POSTGRES');

  for (const tgt of targets) {
    console.log(`\n--- Migrating Neon -> ${tgt} (${dryRun ? 'DRY RUN' : 'LIVE COPY'}) ---`);
    const res = await migrateNeonToTarget({
      target: tgt,
      sourceUrlOverride: sourceOverride,
      dryRun,
    });
    console.log(
      JSON.stringify(
        {
          target: res.target,
          ok: res.ok,
          dryRun: res.dryRun,
          blockedReason: res.blockedReason,
          schemaInitialized: res.schemaInitialized,
          tablesProcessed: res.tablesProcessed,
          rowsCopied: res.rowsCopied,
          sequencesSynced: res.sequencesSynced,
          durationMs: res.durationMs,
          errors: res.tableDetails.filter((d) => d.status === 'ERROR'),
        },
        null,
        2
      )
    );
    if (!res.ok) process.exitCode = 1;
  }

  if (!dryRun) {
    console.log('\n--- Post-Migration 3-DB Parity Verification ---');
    const postAudit = await auditThreeDatabases({ allowDirectProdNeonRead: allowProdSource });
    console.log(
      JSON.stringify(
        {
          financialParityOk: postAudit.financialParityOk,
          driftTables: postAudit.tableParity.filter((t) => t.parityStatus === 'DRIFT'),
          neonRows: postAudit.neon.totalRows,
          supabaseRows: postAudit.supabase.totalRows,
          prismaRows: postAudit.prismaPostgres.totalRows,
        },
        null,
        2
      )
    );
  }
}

main().catch((err) => {
  console.error('Migrasi 3-DB gagal:', err?.message || err);
  process.exit(1);
});
