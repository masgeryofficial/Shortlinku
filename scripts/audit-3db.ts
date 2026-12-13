/**
 * READ-ONLY 3-Database Schema, Integrity & Financial Parity Audit CLI
 * Audits:
 * 1. Neon PostgreSQL (shortlinku_production) — STRICTLY READ-ONLY
 * 2. Supabase PostgreSQL (shortlinku-production)
 * 3. Vercel Prisma Postgres (prisma-postgres-emerald-compass)
 */
import 'dotenv/config';
import { auditThreeDatabases } from '../server/threeDbMigrationEngine.ts';
import { buildSecretsChecklist, getNeonPreviewComputeAudit } from '../server/databaseRouter.ts';

async function main() {
  const allowProdNeon = process.argv.includes('--allow-prod-read');
  console.log('=== SHORTLINKU 3-DATABASE READ-ONLY AUDIT (NEON + SUPABASE + PRISMA POSTGRES) ===\n');

  const secrets = buildSecretsChecklist();
  console.log('--- SECRETS READINESS CHECKLIST ---');
  for (const s of secrets) {
    console.log(
      `[${s.configured ? 'SET  ' : 'UNSET'}] ${s.key.padEnd(32)} | ${s.group.padEnd(15)} | ${s.maskedValue}`
    );
  }

  console.log('\n--- NEON PREVIEW COMPUTE OPTIMIZATION AUDIT ---');
  const previewAudit = getNeonPreviewComputeAudit();
  console.log(JSON.stringify(previewAudit, null, 2));

  console.log('\n--- LIVE ENDPOINT SCHEMA & INTEGRITY AUDIT ---');
  const audit = await auditThreeDatabases({ allowDirectProdNeonRead: allowProdNeon });
  console.log(
    JSON.stringify(
      {
        auditedAt: audit.auditedAt,
        readOnlyOnNeon: audit.readOnlyOnNeon,
        blockers: audit.blockers,
        financialParityOk: audit.financialParityOk,
        endpoints: [audit.neon, audit.supabase, audit.prismaPostgres].map((e) => ({
          provider: e.provider,
          projectName: e.projectName,
          envVarUsed: e.envVarUsed,
          maskedHost: e.maskedHost,
          configured: e.configured,
          connected: e.connected,
          error: e.error,
          databaseName: e.databaseName,
          pgVersion: e.pgVersion,
          tableCount: e.tableCount,
          missingExpectedTables: e.missingExpectedTables.length,
          sequencesCount: e.sequencesCount,
          enumsCount: e.enumsCount,
          viewsCount: e.viewsCount,
          functionsCount: e.functionsCount,
          triggersCount: e.triggersCount,
          foreignKeysCount: e.foreignKeysCount,
          indexesCount: e.indexesCount,
          constraintsCount: e.constraintsCount,
          totalRows: e.totalRows,
          financialIntegrity: e.financialIntegrity,
        })),
        driftTables: audit.tableParity.filter((t) => t.parityStatus === 'DRIFT'),
      },
      null,
      2
    )
  );

  if (audit.blockers.length > 0) {
    console.warn('\n[AUDIT NOTICE] Beberapa database belum terpasang/terhubung. Lengkapi Secrets di atas untuk audit live penuh.');
  }
}

main().catch((err) => {
  console.error('Audit 3-DB gagal:', err?.message || err);
  process.exit(1);
});
