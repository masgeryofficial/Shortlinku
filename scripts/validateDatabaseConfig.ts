/**
 * Database Validation Script for SHORTLINKU
 * Performs live validation of DATABASE_URL, PostgreSQL connection, SSL, database name,
 * branch name, schema migration status, required tables, runtime environment, and production protection.
 */
import { resolveActiveDatabaseConfig, getPool, getUsersSyncSchemaStatus, EXPECTED_SHORTLINKU_TABLES } from '../server/db.ts';

async function validateDatabaseConfiguration() {
  console.log('=== SHORTLINKU DATABASE CONFIGURATION VALIDATION ===');

  const activeConfig = resolveActiveDatabaseConfig();
  const dbConfigured = Boolean(activeConfig.connectionString);
  let connStatus = 'FAILED';
  let sslStatus = 'DISABLED';
  let dbName = 'unknown';
  let branchName = 'default';
  let migrationStatus = 'FAILED';
  let tablesStatus = 'MISSING';

  if (dbConfigured) {
    try {
      const pool = getPool();
      const client = await pool.connect();
      try {
        const res = await client.query('SELECT current_database() AS db');
        dbName = res.rows[0]?.db || 'neondb';
        connStatus = 'CONNECTED';

        const sslInfo = client.connectionParameters?.ssl;
        sslStatus = sslInfo ? 'ENABLED' : activeConfig.connectionString.includes('sslmode=require') ? 'ENABLED' : 'DISABLED';

        // Extract branch from hostname if Neon
        try {
          const u = new URL(activeConfig.connectionString);
          const parts = u.hostname.split('.');
          if (parts.length > 0 && parts[0].startsWith('ep-')) {
            branchName = parts[0];
          }
        } catch {
          // ignore
        }

        const schemaStatus = await getUsersSyncSchemaStatus();
        migrationStatus = schemaStatus.ok ? 'COMPLETED' : 'PENDING';

        // Check required tables
        const tableCheck = await client.query(
          `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
        );
        const existingTables = new Set(tableCheck.rows.map((r: any) => r.table_name));
        const missingTables = EXPECTED_SHORTLINKU_TABLES.filter((t) => !existingTables.has(t));
        tablesStatus = missingTables.length === 0 ? 'READY' : `MISSING (${missingTables.length} tables missing)`;
      } finally {
        client.release();
      }
    } catch (err: any) {
      connStatus = 'FAILED';
      migrationStatus = 'FAILED';
      tablesStatus = 'MISSING';
      console.error('[DB Validation Error]:', err?.message || err);
    }
  }

  const report = {
    'DATABASE_URL': dbConfigured ? 'CONFIGURED' : 'MISSING',
    'PostgreSQL Connection': connStatus,
    'SSL': sslStatus,
    'Database Name': dbName,
    'Branch Name': branchName,
    'Schema Migration': migrationStatus,
    'Required Tables': tablesStatus,
    'Runtime Environment': activeConfig.runtimeEnv,
    'Production Database Protection': activeConfig.isolatedFromProduction ? 'ACTIVE' : 'INACTIVE',
  };

  console.log('\n--- VALIDATION REPORT ---');
  for (const [k, v] of Object.entries(report)) {
    console.log(`${k}: ${v}`);
  }
  console.log('-------------------------\n');
}

validateDatabaseConfiguration().catch((err) => {
  console.error('Validation script unhandled error:', err);
  process.exit(1);
});
