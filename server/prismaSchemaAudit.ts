import fs from 'fs';
import path from 'path';
import type { Pool } from 'pg';
import { EXPECTED_SHORTLINKU_TABLES, POSTGRES_SCHEMA_VERSION } from './db.ts';

export interface ParsedPrismaField {
  prismaName: string;
  columnName: string;
  prismaType: string;
  dbType: string | null;
  nullable: boolean;
  isId: boolean;
  isUnique: boolean;
}

export interface ParsedPrismaModel {
  modelName: string;
  tableName: string;
  category: 'CORE_55' | 'REPLICATION_OUTBOX_8' | 'OTHER';
  fields: ParsedPrismaField[];
  relationCount: number;
  indexCount: number;
  uniqueConstraintCount: number;
}

export interface PrismaTargetCompatibilitySummary {
  targetKey: string;
  label: string;
  connected: boolean;
  pgVersion: string | null;
  totalModelsChecked: number;
  presentModelsCount: number;
  missingCoreModels: string[];
  missingReplicationModels: string[];
  columnMismatchesCount: number;
  sampleColumnMismatches: Array<{
    modelName: string;
    tableName: string;
    missingColumns: string[];
    typeNotes: string[];
  }>;
  crudCompatibleOnExistingTables: boolean;
}

export interface AdvertiserVideoAssetsDiagnosis {
  expectedTableIndex: number;
  expectedSchemaVersion: string;
  neonDevelopmentConnected: boolean;
  neonDevelopmentSchemaVersion: string | null;
  neonDevelopmentTableCount: number;
  presentInNeonDev: boolean;
  presentInPrismaSchema: boolean;
  presentInDbMigrations: boolean;
  reason: string;
}

const PRISMA_SCALAR_TYPES = new Set([
  'String',
  'Int',
  'BigInt',
  'Float',
  'Decimal',
  'Boolean',
  'DateTime',
  'Json',
  'Bytes',
]);

let cachedModels: ParsedPrismaModel[] | null = null;

export function parseAllPrismaModels(): ParsedPrismaModel[] {
  if (cachedModels) return cachedModels;

  const schemaPath = path.resolve(process.cwd(), 'prisma/schema.prisma');
  const content = fs.readFileSync(schemaPath, 'utf8');
  const expectedCoreSet = new Set(EXPECTED_SHORTLINKU_TABLES);
  const replicationTables = new Set([
    'replication_state',
    'replication_checkpoints',
    'replication_logs',
    'replication_errors',
    'database_health_logs',
    'failover_events',
    'outbox_events',
    'dead_letter_events',
  ]);

  const models: ParsedPrismaModel[] = [];
  const modelRegex = /model\s+(\w+)\s*\{([\s\S]*?)\n\}/g;
  let match: RegExpExecArray | null;

  while ((match = modelRegex.exec(content)) !== null) {
    const modelName = match[1];
    const body = match[2];
    const lines = body.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//'));

    let tableName = modelName.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
    let indexCount = 0;
    let uniqueConstraintCount = 0;
    let relationCount = 0;
    const fields: ParsedPrismaField[] = [];

    for (const line of lines) {
      if (line.startsWith('@@map(')) {
        const m = line.match(/@@map\("([^"]+)"\)/);
        if (m) tableName = m[1];
        continue;
      }
      if (line.startsWith('@@index(')) {
        indexCount++;
        continue;
      }
      if (line.startsWith('@@unique(')) {
        uniqueConstraintCount++;
        continue;
      }
      if (line.startsWith('@@')) continue;

      const fieldMatch = line.match(/^(\w+)\s+([A-Za-z0-9_]+)(\[\]|\?)?(.*)$/);
      if (!fieldMatch) continue;

      const [, prismaName, rawType, modifier = '', attrs = ''] = fieldMatch;
      if (attrs.includes('@relation(') || !PRISMA_SCALAR_TYPES.has(rawType)) {
        if (attrs.includes('@relation(')) relationCount++;
        continue;
      }
      if (modifier === '[]') continue;

      const mapMatch = attrs.match(/@map\("([^"]+)"\)/);
      const dbMatch = attrs.match(/@db\.([A-Za-z0-9_().,\s]+)/);
      const isUnique = attrs.includes('@unique');
      if (isUnique) uniqueConstraintCount++;

      fields.push({
        prismaName,
        columnName: mapMatch ? mapMatch[1] : prismaName,
        prismaType: rawType,
        dbType: dbMatch ? dbMatch[1].trim() : null,
        nullable: modifier === '?',
        isId: attrs.includes('@id'),
        isUnique,
      });
    }

    const category: ParsedPrismaModel['category'] = expectedCoreSet.has(tableName)
      ? 'CORE_55'
      : replicationTables.has(tableName)
      ? 'REPLICATION_OUTBOX_8'
      : 'OTHER';

    models.push({
      modelName,
      tableName,
      category,
      fields,
      relationCount,
      indexCount,
      uniqueConstraintCount,
    });
  }

  cachedModels = models;
  return models;
}

function isPgTypeCompatibleWithPrisma(prismaType: string, pgDataType: string): boolean {
  const dt = pgDataType.toLowerCase();
  switch (prismaType) {
    case 'String':
      return dt === 'text' || dt.includes('char') || dt === 'uuid';
    case 'Int':
      return dt === 'integer' || dt === 'smallint';
    case 'BigInt':
      return dt === 'bigint' || dt === 'integer';
    case 'Float':
      return dt === 'double precision' || dt === 'real' || dt === 'numeric';
    case 'Decimal':
      return dt === 'numeric' || dt === 'decimal' || dt === 'double precision';
    case 'Boolean':
      return dt === 'boolean';
    case 'DateTime':
      return dt.includes('timestamp') || dt === 'date' || dt === 'text';
    case 'Json':
      return dt === 'jsonb' || dt === 'json' || dt === 'text';
    default:
      return true;
  }
}

export function comparePrismaModelsWithLiveColumns(params: {
  targetKey: string;
  label: string;
  connected: boolean;
  pgVersion: string | null;
  liveColumnsByTable: Map<string, Map<string, string>>;
}): PrismaTargetCompatibilitySummary {
  const models = parseAllPrismaModels();
  if (!params.connected) {
    return {
      targetKey: params.targetKey,
      label: params.label,
      connected: false,
      pgVersion: params.pgVersion,
      totalModelsChecked: models.length,
      presentModelsCount: 0,
      missingCoreModels: [],
      missingReplicationModels: [],
      columnMismatchesCount: 0,
      sampleColumnMismatches: [],
      crudCompatibleOnExistingTables: false,
    };
  }

  let presentModelsCount = 0;
  const missingCoreModels: string[] = [];
  const missingReplicationModels: string[] = [];
  const sampleColumnMismatches: PrismaTargetCompatibilitySummary['sampleColumnMismatches'] = [];
  let columnMismatchesCount = 0;

  for (const model of models) {
    const liveCols = params.liveColumnsByTable.get(model.tableName);
    if (!liveCols) {
      if (model.category === 'CORE_55') {
        missingCoreModels.push(`${model.modelName} (${model.tableName})`);
      } else {
        missingReplicationModels.push(`${model.modelName} (${model.tableName})`);
      }
      continue;
    }

    presentModelsCount++;
    const missingColumns: string[] = [];
    const typeNotes: string[] = [];

    for (const f of model.fields) {
      const pgDt = liveCols.get(f.columnName);
      if (!pgDt) {
        missingColumns.push(f.columnName);
      } else if (!isPgTypeCompatibleWithPrisma(f.prismaType, pgDt)) {
        typeNotes.push(`${f.columnName}: Prisma ${f.prismaType} vs PG ${pgDt}`);
      }
    }

    if (missingColumns.length > 0 || typeNotes.length > 0) {
      columnMismatchesCount++;
      if (sampleColumnMismatches.length < 15) {
        sampleColumnMismatches.push({
          modelName: model.modelName,
          tableName: model.tableName,
          missingColumns,
          typeNotes,
        });
      }
    }
  }

  return {
    targetKey: params.targetKey,
    label: params.label,
    connected: true,
    pgVersion: params.pgVersion,
    totalModelsChecked: models.length,
    presentModelsCount,
    missingCoreModels,
    missingReplicationModels,
    columnMismatchesCount,
    sampleColumnMismatches,
    crudCompatibleOnExistingTables: presentModelsCount > 0 ? columnMismatchesCount === 0 : true,
  };
}

export async function inspectSchemaVersionReadOnly(pool: Pool): Promise<string | null> {
  try {
    const res = await pool.query<{ ver: string | null }>(
      `SELECT value->>'version' AS ver FROM platform_state_kv WHERE key = 'pg_schema_version' LIMIT 1`
    );
    return res.rows[0]?.ver ? String(res.rows[0].ver) : null;
  } catch {
    return null;
  }
}

export function buildAdvertiserVideoAssetsDiagnosis(params: {
  neonDevConnected: boolean;
  neonDevTableCount: number;
  neonDevSchemaVersion: string | null;
  neonDevHasTable: boolean;
}): AdvertiserVideoAssetsDiagnosis {
  const models = parseAllPrismaModels();
  const presentInPrismaSchema = models.some((m) => m.tableName === 'advertiser_video_assets');
  const presentInDbMigrations = EXPECTED_SHORTLINKU_TABLES.includes('advertiser_video_assets');

  let reason = 'Menunggu koneksi Neon Development untuk verifikasi skema.';
  if (params.neonDevConnected) {
    if (params.neonDevHasTable) {
      reason = 'Tabel advertiser_video_assets sudah ada di Neon Development (55/55 tabel lengkap).';
    } else {
      const verLabel = params.neonDevSchemaVersion || 'belum tercatat / versi lama';
      reason =
        `Tabel advertiser_video_assets (#55, versi skema ${POSTGRES_SCHEMA_VERSION}) ditambahkan pada rilis terbaru untuk metadata video Vercel Blob advertiser. ` +
        `Neon Development masih berada pada schema version "${verLabel}" (${params.neonDevTableCount}/55 tabel) dan belum menjalankan DDL idempoten CREATE TABLE IF NOT EXISTS karena mode audit saat ini strictly READ-ONLY.`;
    }
  }

  return {
    expectedTableIndex: 55,
    expectedSchemaVersion: POSTGRES_SCHEMA_VERSION,
    neonDevelopmentConnected: params.neonDevConnected,
    neonDevelopmentSchemaVersion: params.neonDevSchemaVersion,
    neonDevelopmentTableCount: params.neonDevTableCount,
    presentInNeonDev: params.neonDevHasTable,
    presentInPrismaSchema,
    presentInDbMigrations,
    reason,
  };
}
