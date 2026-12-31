// Stage 5 Neon PostgreSQL -> Cloudflare D1 Data Migration, PII Encryption & BigInt Reconciliation Engine
// Supports:
//  - Chunked ordered dump from Neon PostgreSQL (Tier 0 -> 1 -> 2 -> 3)
//  - Persistent checkpoint & idempotent resume (--resume)
//  - Exponential-backoff retries per chunk
//  - AES-256-GCM encryption for PII fields
//  - opening_user_baselines computation
//  - Strict row-count + duplicate + exact BigInt sum parity verification (halts on diff)

import fs from 'node:fs';
import { CDC_TABLE_WHITELIST, ENCRYPTED_SENSITIVE_COLUMNS } from '../cloudflare/cdc/schemaWhitelist';
import { buildFieldAad, encryptSensitiveField, parseAesKeyRing, type AesKeyRing } from '../cloudflare/crypto/fieldCipher';
import {
  aggregateMutableTableBigIntSafely,
  fromD1SafeBigInt,
  parseDecimalToScaledBigInt,
  toD1SafeNumber,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
} from '../cloudflare/money';

export interface MigrationPlanEntry {
  table: string;
  db: 'core' | 'analytics';
  fkTier: number;
  pkCols: readonly string[];
  d1ToPgCols: Readonly<Record<string, string>>;
}

export interface MigrationCheckpoint {
  version: 1;
  startedAtMs: number;
  updatedAtMs: number;
  completedTables: string[];
  tableCursors: Record<string, { lastPk: string | null; migratedRows: number }>;
  baselinesPopulated: boolean;
}

export interface PgSourceReader {
  fetchChunk(params: {
    table: string;
    pgCols: string[];
    pkColsPg: string[];
    afterPk: string | null;
    limit: number;
  }): Promise<Record<string, unknown>[]>;
  computeSourceAggregate(params: {
    table: string;
    microColsPg: string[];
  }): Promise<{ rowCount: number; sums: Record<string, bigint> }>;
}

const CHUNK_SIZE = 250;
const MAX_CHUNK_RETRIES = 3;

export function buildOrderedMigrationPlan(): MigrationPlanEntry[] {
  return Object.entries(CDC_TABLE_WHITELIST)
    .map(([table, meta]) => ({
      table,
      db: meta.db,
      fkTier: meta.fkTier,
      pkCols: meta.pkCols,
      d1ToPgCols: meta.d1ToPgCols,
    }))
    .sort((a, b) => a.fkTier - b.fkTier || a.table.localeCompare(b.table));
}

export async function transformRowForD1(
  table: string,
  pgRow: Record<string, unknown>,
  aesRing?: AesKeyRing,
): Promise<Record<string, unknown>> {
  const meta = CDC_TABLE_WHITELIST[table];
  if (!meta) throw new Error(`Unknown table: ${table}`);

  const encryptedSet = new Set(ENCRYPTED_SENSITIVE_COLUMNS[table] ?? []);
  const out: Record<string, unknown> = {};
  const pkPg = meta.pkCols[0] ? meta.d1ToPgCols[meta.pkCols[0]] ?? meta.pkCols[0] : '';
  const pkVal = pkPg ? String(pgRow[pkPg] ?? '') : '';

  for (const [d1Col, pgCol] of Object.entries(meta.d1ToPgCols)) {
    let v = pgRow[pgCol];
    if (v === undefined) continue;
    if (v !== null && (d1Col.endsWith('_micro') || d1Col.endsWith('_minor'))) {
      const scale = d1Col.endsWith('_minor') ? 0 : 6;
      v = toD1SafeNumber(
        parseDecimalToScaledBigInt(typeof v === 'number' || typeof v === 'string' || typeof v === 'bigint' ? v : String(v), scale, {
          allowNegative: true,
          label: `${table}.${d1Col}`,
        }),
        { allowNegative: true, label: `${table}.${d1Col}` },
      );
    } else if (v !== null && d1Col.endsWith('_bps')) {
      v = Math.round(Number(v) * 10_000);
    } else if (v !== null && d1Col.endsWith('_ms') && pgCol !== d1Col) {
      v = v instanceof Date ? v.getTime() : Date.parse(String(v)) || 0;
    } else if (v !== null && typeof v === 'boolean') {
      v = v ? 1 : 0;
    } else if (v !== null && typeof v === 'object' && !(v instanceof Date)) {
      v = JSON.stringify(v);
    } else if (v !== null && aesRing && encryptedSet.has(pgCol)) {
      v = await encryptSensitiveField(String(v), buildFieldAad(table, pkVal, pgCol), aesRing);
    }
    out[d1Col] = v;
  }
  return out;
}

function buildUpsertStatement(
  d1: D1DatabaseLike,
  entry: MigrationPlanEntry,
  d1Row: Record<string, unknown>,
): D1PreparedStatementLike {
  const cols = Object.keys(d1Row);
  const placeholders = cols.map(() => '?').join(', ');
  const values = cols.map((c) => d1Row[c]);
  const pkCols = entry.pkCols;

  if (pkCols.length > 0 && pkCols.every((pk) => pk in d1Row)) {
    const conflictTarget = pkCols.join(', ');
    const nonPk = cols.filter((c) => !pkCols.includes(c));
    const updateClause =
      nonPk.length > 0
        ? `DO UPDATE SET ${nonPk.map((c) => `${c} = excluded.${c}`).join(', ')}`
        : 'DO NOTHING';
    return d1
      .prepare(`INSERT INTO ${entry.table} (${cols.join(', ')}) VALUES (${placeholders}) ON CONFLICT(${conflictTarget}) ${updateClause}`)
      .bind(...values);
  }

  return d1
    .prepare(`INSERT OR IGNORE INTO ${entry.table} (${cols.join(', ')}) VALUES (${placeholders})`)
    .bind(...values);
}

export async function executeMigrationWithCheckpoint(params: {
  pgSource: PgSourceReader;
  d1Core: D1DatabaseLike;
  d1Analytics: D1DatabaseLike;
  aesRing?: AesKeyRing;
  checkpointPath?: string;
  initialCheckpoint?: MigrationCheckpoint;
  nowMs?: number;
}): Promise<{
  migratedTables: number;
  migratedRows: number;
  reconciledTables: number;
  checkpoint: MigrationCheckpoint;
}> {
  const nowMs = params.nowMs ?? Date.now();
  const plan = buildOrderedMigrationPlan();
  let ckpt: MigrationCheckpoint = params.initialCheckpoint ?? {
    version: 1,
    startedAtMs: nowMs,
    updatedAtMs: nowMs,
    completedTables: [],
    tableCursors: {},
    baselinesPopulated: false,
  };

  if (params.checkpointPath && fs.existsSync(params.checkpointPath) && !params.initialCheckpoint) {
    ckpt = JSON.parse(fs.readFileSync(params.checkpointPath, 'utf8')) as MigrationCheckpoint;
  }

  const saveCheckpoint = () => {
    ckpt.updatedAtMs = Date.now();
    if (params.checkpointPath) {
      fs.writeFileSync(params.checkpointPath, JSON.stringify(ckpt, null, 2));
    }
  };

  let totalMigratedRows = 0;

  // Phase A: Dump & upsert chunks strictly Tier 0 -> 1 -> 2 -> 3
  for (const entry of plan) {
    if (ckpt.completedTables.includes(entry.table)) {
      totalMigratedRows += ckpt.tableCursors[entry.table]?.migratedRows ?? 0;
      continue;
    }

    const targetDb = entry.db === 'core' ? params.d1Core : params.d1Analytics;
    const pgCols = Object.values(entry.d1ToPgCols);
    const pkColsPg = entry.pkCols.map((pk) => entry.d1ToPgCols[pk] ?? pk);
    let cursor = ckpt.tableCursors[entry.table] ?? { lastPk: null, migratedRows: 0 };

    while (true) {
      let rows: Record<string, unknown>[] = [];
      let attempt = 0;
      while (true) {
        try {
          rows = await params.pgSource.fetchChunk({
            table: entry.table,
            pgCols,
            pkColsPg,
            afterPk: cursor.lastPk,
            limit: CHUNK_SIZE,
          });
          break;
        } catch (err) {
          attempt++;
          if (attempt >= MAX_CHUNK_RETRIES) throw err;
          await new Promise((r) => setTimeout(r, 25 * attempt));
        }
      }

      if (rows.length === 0) break;

      const stmts: D1PreparedStatementLike[] = [];
      for (const r of rows) {
        const d1Row = await transformRowForD1(entry.table, r, params.aesRing);
        stmts.push(buildUpsertStatement(targetDb, entry, d1Row));
      }
      await targetDb.batch(stmts);

      cursor.migratedRows += rows.length;
      totalMigratedRows += rows.length;
      const lastRow = rows[rows.length - 1];
      cursor.lastPk = pkColsPg.length > 0 ? String(lastRow[pkColsPg[0]]) : null;
      ckpt.tableCursors[entry.table] = cursor;
      saveCheckpoint();

      if (rows.length < CHUNK_SIZE || pkColsPg.length === 0) break;
    }

    ckpt.completedTables.push(entry.table);
    saveCheckpoint();
  }

  // Phase B: Populate opening_user_baselines atomically if not yet populated
  if (!ckpt.baselinesPopulated) {
    const usersRes = await params.d1Core
      .prepare(
        `SELECT uid, available_balance_micro, pending_balance_micro, escrow_balance_micro, advertiser_balance_micro, promo_credit_balance_micro
         FROM users ORDER BY uid ASC`,
      )
      .all<Record<string, unknown>>();
    const stmts: D1PreparedStatementLike[] = [];
    for (const u of usersRes.results ?? []) {
      const uid = String(u.uid);
      const rvPend = await params.d1Core
        .prepare(
          `SELECT COALESCE(SUM(publisher_amount_micro), 0) AS s FROM revenue_validations WHERE publisher_id = ? AND status = 'pending'`,
        )
        .bind(uid)
        .first<{ s: number }>();
      const escrow = fromD1SafeBigInt(u.escrow_balance_micro);
      const rvPending = fromD1SafeBigInt(rvPend?.s ?? 0);
      const unlinked = escrow - rvPending;
      stmts.push(
        params.d1Core
          .prepare(
            `INSERT INTO opening_user_baselines
             (uid, opening_available_micro, opening_pending_wd_micro, opening_escrow_micro, opening_rv_pending_micro, opening_unlinked_escrow_micro, opening_adv_cash_micro, opening_adv_promo_micro, cutover_at_ms)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(uid) DO UPDATE SET
               opening_available_micro = excluded.opening_available_micro,
               opening_pending_wd_micro = excluded.opening_pending_wd_micro,
               opening_escrow_micro = excluded.opening_escrow_micro,
               opening_rv_pending_micro = excluded.opening_rv_pending_micro,
               opening_unlinked_escrow_micro = excluded.opening_unlinked_escrow_micro`,
          )
          .bind(
            uid,
            toD1SafeNumber(fromD1SafeBigInt(u.available_balance_micro)),
            toD1SafeNumber(fromD1SafeBigInt(u.pending_balance_micro)),
            toD1SafeNumber(escrow),
            toD1SafeNumber(rvPending),
            toD1SafeNumber(unlinked, { allowNegative: true }),
            toD1SafeNumber(fromD1SafeBigInt(u.advertiser_balance_micro)),
            toD1SafeNumber(fromD1SafeBigInt(u.promo_credit_balance_micro)),
            nowMs,
          ),
      );
    }
    if (stmts.length > 0) await params.d1Core.batch(stmts);
    ckpt.baselinesPopulated = true;
    saveCheckpoint();
  }

  // Phase C: Mandatory Row-Count & Exact BigInt Sum Reconciliation Gate
  let reconciledTables = 0;
  for (const entry of plan) {
    const targetDb = entry.db === 'core' ? params.d1Core : params.d1Analytics;
    const microPairs = Object.entries(entry.d1ToPgCols).filter(
      ([d1Col]) => d1Col.endsWith('_micro') || d1Col.endsWith('_minor'),
    );
    const pgStats = await params.pgSource.computeSourceAggregate({
      table: entry.table,
      microColsPg: microPairs.map(([, pgCol]) => pgCol),
    });

    let d1Count = 0;
    const d1Sums: Record<string, bigint> = {};
    if (entry.pkCols.length === 1 && microPairs.length > 0) {
      const agg = await aggregateMutableTableBigIntSafely(targetDb, {
        table: entry.table,
        pkCol: entry.pkCols[0],
        sumCols: microPairs.map(([d1Col]) => d1Col),
      });
      d1Count = agg.rowCount;
      for (const [d1Col, pgCol] of microPairs) {
        d1Sums[pgCol] = agg.sums[d1Col] ?? 0n;
      }
    } else {
      const cntRow = await targetDb.prepare(`SELECT COUNT(*) AS c FROM ${entry.table}`).first<{ c: number }>();
      d1Count = Number(cntRow?.c ?? 0);
    }

    if (d1Count !== pgStats.rowCount) {
      throw new Error(`ERR_MIGRATION_ROW_COUNT_MISMATCH:${entry.table}:pg=${pgStats.rowCount}:d1=${d1Count}`);
    }

    for (const [d1Col, pgCol] of microPairs) {
      const expected = pgStats.sums[pgCol] ?? 0n;
      const actual = d1Sums[pgCol] ?? 0n;
      if (expected !== actual) {
        throw new Error(
          `ERR_MIGRATION_BIGINT_PARITY_MISMATCH:${entry.table}.${d1Col}:pg=${expected.toString()}:d1=${actual.toString()}`,
        );
      }
    }
    reconciledTables++;
  }

  return {
    migratedTables: plan.length,
    migratedRows: totalMigratedRows,
    reconciledTables,
    checkpoint: ckpt,
  };
}

class LivePgReader implements PgSourceReader {
  constructor(private readonly pool: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> }) {}

  async fetchChunk(params: {
    table: string;
    pgCols: string[];
    pkColsPg: string[];
    afterPk: string | null;
    limit: number;
  }): Promise<Record<string, unknown>[]> {
    const colList = params.pgCols.map((c) => `"${c}"`).join(', ');
    if (params.pkColsPg.length === 0) {
      const res = await this.pool.query(`SELECT ${colList} FROM "${params.table}" LIMIT $1`, [params.limit]);
      return res.rows;
    }
    const pk = `"${params.pkColsPg[0]}"`;
    if (params.afterPk === null) {
      const res = await this.pool.query(`SELECT ${colList} FROM "${params.table}" ORDER BY ${pk} ASC LIMIT $1`, [params.limit]);
      return res.rows;
    }
    const res = await this.pool.query(
      `SELECT ${colList} FROM "${params.table}" WHERE ${pk} > $1 ORDER BY ${pk} ASC LIMIT $2`,
      [params.afterPk, params.limit],
    );
    return res.rows;
  }

  async computeSourceAggregate(params: {
    table: string;
    microColsPg: string[];
  }): Promise<{ rowCount: number; sums: Record<string, bigint> }> {
    const res = await this.pool.query(
      `SELECT COUNT(*)::bigint AS cnt ${params.microColsPg.map((c) => `, "${c}"`).join('')} FROM "${params.table}" GROUP BY ${params.microColsPg.length > 0 ? params.microColsPg.map((c) => `"${c}"`).join(', ') : '1'}`,
    ).catch(async () => this.pool.query(`SELECT * FROM "${params.table}"`));

    // Exact BigInt scan over microCols to avoid PG NUMERIC float coercion
    const allRows = await this.pool.query(
      `SELECT ${params.microColsPg.length > 0 ? params.microColsPg.map((c) => `"${c}"`).join(', ') : '1 AS _one'} FROM "${params.table}"`,
    );
    const sums: Record<string, bigint> = {};
    for (const c of params.microColsPg) sums[c] = 0n;
    for (const row of allRows.rows) {
      for (const c of params.microColsPg) {
        const metaEntry = Object.values(CDC_TABLE_WHITELIST).find((m) =>
          Object.entries(m.d1ToPgCols).some(([d1, pg]) => pg === c && (d1.endsWith('_micro') || d1.endsWith('_minor'))),
        );
        const isMinor = metaEntry
          ? Object.entries(metaEntry.d1ToPgCols).some(([d1, pg]) => pg === c && d1.endsWith('_minor'))
          : false;
        const val = row[c];
        if (val !== null && val !== undefined) {
          sums[c] += parseDecimalToScaledBigInt(String(val), isMinor ? 0 : 6, { allowNegative: true, label: c });
        }
      }
    }
    void res;
    return { rowCount: allRows.rows.length, sums };
  }
}

class CloudflareHttpD1Adapter implements D1DatabaseLike {
  constructor(
    private readonly accountId: string,
    private readonly databaseId: string,
    private readonly apiToken: string,
  ) {}

  private async execRemote(sql: string, params: unknown[]): Promise<{ results?: Record<string, unknown>[] }> {
    const resp = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${this.accountId}/d1/database/${this.databaseId}/query`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ sql, params }),
      },
    );
    const json = (await resp.json()) as { success: boolean; errors?: unknown[]; result?: Array<{ results?: Record<string, unknown>[] }> };
    if (!resp.ok || !json.success) {
      throw new Error(`ERR_D1_HTTP_QUERY_FAILED:${JSON.stringify(json.errors ?? resp.status)}`);
    }
    return { results: json.result?.[0]?.results ?? [] };
  }

  prepare(query: string): D1PreparedStatementLike {
    let bound: unknown[] = [];
    const self = this;
    const stmt: D1PreparedStatementLike & { _sql: string; _params: unknown[] } = {
      _sql: query,
      _params: bound,
      bind(...values: unknown[]) {
        bound = values.map((v) => (v === undefined ? null : v));
        stmt._params = bound;
        return stmt;
      },
      async all<T = Record<string, unknown>>() {
        const res = await self.execRemote(query, bound);
        return { results: (res.results ?? []) as T[] };
      },
      async first<T = Record<string, unknown>>() {
        const res = await self.execRemote(query, bound);
        return ((res.results ?? [])[0] ?? null) as T | null;
      },
    };
    return stmt;
  }

  async batch<T = Record<string, unknown>>(statements: D1PreparedStatementLike[]): Promise<Array<{ results?: T[] }>> {
    const results: Array<{ results?: T[] }> = [];
    for (const s of statements as Array<D1PreparedStatementLike & { _sql: string; _params: unknown[] }>) {
      const r = await this.execRemote(s._sql, s._params);
      results.push({ results: (r.results ?? []) as T[] });
    }
    return results;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const mode = args.find((a) => a.startsWith('--mode='))?.split('=')[1] ?? 'plan';
  const checkpointPath = args.find((a) => a.startsWith('--checkpoint='))?.split('=')[1] ?? '.migrate-d1-checkpoint.json';
  const ordered = buildOrderedMigrationPlan();

  const summary = {
    totalTables: ordered.length,
    coreTables: ordered.filter((x) => x.db === 'core').length,
    analyticsTables: ordered.filter((x) => x.db === 'analytics').length,
    tierOrderVerified: ordered.every((x, idx) => idx === 0 || ordered[idx - 1].fkTier <= x.fkTier),
    liveConnectionsConfigured: Boolean(
      process.env.NEON_DATABASE_URL &&
        process.env.CLOUDFLARE_API_TOKEN &&
        process.env.CLOUDFLARE_ACCOUNT_ID &&
        process.env.D1_CORE_DATABASE_ID &&
        process.env.D1_ANALYTICS_DATABASE_ID,
    ),
  };

  if (mode === 'plan' || mode === 'verify') {
    console.log(JSON.stringify({ mode, summary }, null, 2));
    return;
  }

  if (!summary.liveConnectionsConfigured) {
    console.error(
      'BLOCKED: Live migration requires NEON_DATABASE_URL, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, D1_CORE_DATABASE_ID, D1_ANALYTICS_DATABASE_ID.',
    );
    process.exit(2);
  }

  const { Pool } = await import('pg');
  const pool = new Pool({ connectionString: process.env.NEON_DATABASE_URL, ssl: { rejectUnauthorized: true } });
  const aesRing = process.env.FIELD_CIPHER_KEYS_JSON
    ? await parseAesKeyRing(process.env.FIELD_CIPHER_ACTIVE_KID || 'v1', process.env.FIELD_CIPHER_KEYS_JSON)
    : undefined;

  try {
    const result = await executeMigrationWithCheckpoint({
      pgSource: new LivePgReader(pool),
      d1Core: new CloudflareHttpD1Adapter(
        process.env.CLOUDFLARE_ACCOUNT_ID!,
        process.env.D1_CORE_DATABASE_ID!,
        process.env.CLOUDFLARE_API_TOKEN!,
      ),
      d1Analytics: new CloudflareHttpD1Adapter(
        process.env.CLOUDFLARE_ACCOUNT_ID!,
        process.env.D1_ANALYTICS_DATABASE_ID!,
        process.env.CLOUDFLARE_API_TOKEN!,
      ),
      aesRing,
      checkpointPath,
    });
    console.log(JSON.stringify({ mode, result }, null, 2));
  } finally {
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
