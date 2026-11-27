import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  getPool,
  importLegacyJsonToPostgresOnce,
  runPostgresMigrations,
  testPostgresConnection,
} from '../server/db.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const JSON_STORE_PATH = path.resolve(__dirname, '..', 'data', 'platform_store.json');

async function main() {
  const force = process.argv.includes('--force');
  const health = await testPostgresConnection();
  console.log(`[db:migrate] Connected to PostgreSQL database="${health.database}" ssl=${health.sslEnabled}`);

  await runPostgresMigrations();
  console.log('[db:migrate] Schema migration completed (all tables & indexes verified).');

  const report = await importLegacyJsonToPostgresOnce(JSON_STORE_PATH, force);
  console.log('[db:migrate] Legacy JSON migration report:', JSON.stringify({
    executedAt: report.executedAt,
    alreadyMigrated: report.alreadyMigrated,
    beforeJsonCounts: report.beforeJsonCounts,
    afterPgCounts: report.afterPgCounts,
    skippedOrOrphanNotes: report.skippedOrOrphanNotes,
  }, null, 2));
}

main()
  .catch((err) => {
    console.error('[db:migrate] Migration failed:', err?.message || err);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await getPool().end();
    } catch {
      // ignore close error
    }
  });
