import dotenv from 'dotenv';
import {
  evaluateStagingIsolation,
  inspectStagingDatabaseReadOnly,
  runStagingCrudVerification,
} from '../server/stagingVerifier.ts';

dotenv.config();

async function main() {
  const iso = evaluateStagingIsolation();
  console.log('=== Shortlinku Isolated Neon Staging Verification ===');
  console.log('Target Staging:', JSON.stringify(iso.stagingTarget));
  console.log('Target Production (comparison only):', JSON.stringify(iso.productionTarget));
  console.log('Isolation Check:', iso.message);

  if (!iso.ok) {
    console.error(
      [
        '[db:verify-staging] DIBATALKAN SECARA AMAN.',
        'Pastikan Secret DATABASE_URL_STAGING (atau STAGING_DATABASE_URL) diset ke branch Neon staging-audit yang berbeda dari DATABASE_URL produksi.',
        'Contoh perintah:',
        '  DATABASE_URL_STAGING="postgresql://USER:PASS@HOST-STAGING/neondb?sslmode=require" npm run db:verify-staging',
      ].join('\n')
    );
    process.exitCode = 2;
    return;
  }

  const inspection = await inspectStagingDatabaseReadOnly();
  console.log(
    `[PASS] SELECT 1 staging=${inspection.select1Value} database="${inspection.connectedDatabase}" pg="${inspection.pgVersion}"`
  );
  console.log(
    `Audit Skema: ${inspection.existingExpectedTables}/${inspection.totalExpectedTables} tabel tersedia | Kolom hilang: ${inspection.missingColumnsTotal} | Indeks hilang: ${inspection.missingIndexesTotal} | Smoke SELECT: ${inspection.selectSmokePassedCount}/${inspection.existingExpectedTables} | Tabel tak terduga/duplikat: ${inspection.unexpectedOrDuplicateTables.length} | schema_migrations: ${inspection.schemaMigrationsTableExists ? inspection.appliedSchemaMigrationsCount : 'belum dibuat'}`
  );
  if (inspection.unexpectedOrDuplicateTables.length > 0) {
    console.warn('Tabel tak terduga/duplikat:', inspection.unexpectedOrDuplicateTables.join(', '));
  }
  if (inspection.selectSmokeFailedTables.length > 0) {
    console.warn('Kegagalan smoke SELECT:', JSON.stringify(inspection.selectSmokeFailedTables));
  }

  console.log('=== Ringkasan 18 Modul Database ===');
  console.table(
    inspection.modules.map((m) => ({
      module: m.module,
      tables: `${m.existingCount}/${m.totalTables}`,
      missingCols: m.missingColumnsCount,
      missingIdx: m.missingIndexesCount,
      ready: m.ready,
    }))
  );

  console.log('=== Detail 50 Tabel Staging ===');
  console.table(
    inspection.tables.map((t) => ({
      table: t.table,
      exists: t.exists,
      cols: t.columnCount,
      pk: t.hasPrimaryKey,
      fks: t.foreignKeys.length,
      missingCols: t.missingColumns.join(', ') || '-',
      missingIdx: t.missingIndexes.join(', ') || '-',
      smokeOk: t.selectSmokeOk,
      rowCount: t.rowCount ?? '-',
    }))
  );

  const allowMigrate = String(process.env.ALLOW_NON_DESTRUCTIVE_STAGING_MIGRATE || '').trim() === 'true';
  if (!inspection.schemaReady && !allowMigrate) {
    console.warn('[HOLD] Struktur tabel pada branch staging belum lengkap. Migrasi TIDAK dijalankan otomatis.');
    console.warn(`Rencana Migrasi Non-Destruktif (${inspection.migrationPlan.length} langkah, menunggu persetujuan):`);
    for (const item of inspection.migrationPlan) {
      console.warn(`- [${item.statementType}] (${item.module}) ${item.table}: ${item.reason}\n${item.sql}\n`);
    }
    console.warn('Set ALLOW_NON_DESTRUCTIVE_STAGING_MIGRATE=true jika Anda menyetujui rencana migrasi di atas.');
    process.exitCode = 3;
    return;
  }

  const result = await runStagingCrudVerification({
    approveNonDestructiveMigration: allowMigrate,
  });
  if (result.migrationExecuted) {
    console.log(
      `Migrasi Non-Destruktif: berhasil=${result.appliedMigrations.length}, gagal=${result.failedMigrations.length}, schemaReadyAfterMigration=${result.schemaReadyAfterMigration}`
    );
    if (result.failedMigrations.length > 0) {
      console.error('Daftar migrasi gagal:', JSON.stringify(result.failedMigrations, null, 2));
    }
  }
  console.log(`=== Hasil Pengujian CRUD (${result.steps.length} Entitas) & Reconnect Persistence ===`);
  console.table(
    result.steps.map((s) => ({
      entity: s.entity,
      INSERT: s.insertOk,
      SELECT: s.selectOk,
      UPDATE: s.updateOk,
      RECONNECT_SELECT: s.reconnectSelectOk,
      DELETE: s.deleteOk,
    }))
  );
  console.log(
    `Cleanup: ok=${result.cleanupOk}, remainingDummyRows=${result.remainingDummyRows}, overallPassed=${result.overallPassed}`
  );
  if (!result.overallPassed) {
    console.error('[FAILED]', result.error || 'Salah satu tahap pengujian gagal.');
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[db:verify-staging] ERROR:', err?.message || err);
  process.exitCode = 1;
});
