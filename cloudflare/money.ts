// Safe Money & BigInt Aggregation Utilities for Cloudflare Workers + D1
// Guarantees ZERO Number.MAX_SAFE_INTEGER loss and ZERO SQLite INT64 SUM() overflow.

export const MICRO_SCALE = 1_000_000n;
export const MAX_MONEY_SAFE_ABS = 1_000_000_000_000_000n; // 10^15 micro-USD (~$1B) < 2^53 - 1
export const MAX_JS_SAFE_BIGINT = 9_007_199_254_740_991n;
export const HARD_CAP_ROWS_PER_RANGE = 1500; // 1500 * 10^15 = 1.5e18 < INT64_MAX (9.22e18)

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatementLike[]): Promise<Array<{ results?: T[] }>>;
}

export function validateMinorUnitBigInt(
  value: bigint,
  opts: { allowNegative?: boolean; maxAbs?: bigint; label?: string } = {},
): bigint {
  const maxAbs = opts.maxAbs ?? MAX_MONEY_SAFE_ABS;
  const label = opts.label ?? "amount";
  if (!opts.allowNegative && value < 0n) {
    throw new Error(`ERR_NEGATIVE_MONEY:${label}`);
  }
  const abs = value < 0n ? -value : value;
  if (abs > maxAbs) {
    throw new Error(`ERR_MONEY_EXCEEDS_SAFE_BOUND:${label}`);
  }
  return value;
}

export function parseDecimalToScaledBigInt(
  input: string | number | bigint,
  scaleDigits = 6,
  opts: { allowNegative?: boolean; maxAbs?: bigint; label?: string } = {},
): bigint {
  if (typeof input === "bigint") {
    return validateMinorUnitBigInt(input, opts);
  }

  if (typeof input === "number") {
    if (!Number.isFinite(input)) {
      throw new Error(`ERR_INVALID_MONEY_NUMBER:${opts.label ?? "amount"}`);
    }
    // Reject absurd floats beyond exact decimal representation unless explicitly formatted
    const str = input.toFixed(scaleDigits);
    return parseDecimalToScaledBigInt(str, scaleDigits, opts);
  }

  const raw = String(input).trim();
  if (!raw) {
    throw new Error(`ERR_EMPTY_MONEY:${opts.label ?? "amount"}`);
  }

  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) {
    throw new Error(`ERR_INVALID_MONEY_FORMAT:${opts.label ?? "amount"}`);
  }

  const sign = match[1] === "-" ? -1n : 1n;
  const whole = match[2];
  const fracRaw = match[3] ?? "";

  if (fracRaw.length > scaleDigits) {
    const extra = fracRaw.slice(scaleDigits);
    if (!/^0+$/.test(extra)) {
      throw new Error(`ERR_MONEY_PRECISION_EXCEEDED:${opts.label ?? "amount"}`);
    }
  }

  const fracPadded = fracRaw.slice(0, scaleDigits).padEnd(scaleDigits, "0");
  const factor = 10n ** BigInt(scaleDigits);
  const scaled = sign * (BigInt(whole) * factor + BigInt(fracPadded || "0"));
  return validateMinorUnitBigInt(scaled, opts);
}

export function toD1SafeNumber(
  value: bigint,
  opts: { allowNegative?: boolean; label?: string } = {},
): number {
  validateMinorUnitBigInt(value, { ...opts, maxAbs: MAX_MONEY_SAFE_ABS });
  const n = Number(value);
  if (!Number.isSafeInteger(n)) {
    throw new Error(`ERR_UNSAFE_JS_INTEGER:${opts.label ?? "amount"}`);
  }
  return n;
}

export function fromD1SafeBigInt(
  raw: unknown,
  opts: { allowNegative?: boolean; label?: string } = {},
): bigint {
  if (raw === null || raw === undefined) return 0n;
  let val: bigint;
  if (typeof raw === "bigint") {
    val = raw;
  } else if (typeof raw === "number") {
    if (!Number.isSafeInteger(raw)) {
      throw new Error(`ERR_D1_UNSAFE_NUMBER_READ:${opts.label ?? "amount"}`);
    }
    val = BigInt(raw);
  } else if (typeof raw === "string" && /^[+-]?\d+$/.test(raw.trim())) {
    val = BigInt(raw.trim());
  } else {
    throw new Error(`ERR_D1_INVALID_INT_READ:${opts.label ?? "amount"}`);
  }
  return validateMinorUnitBigInt(val, { ...opts, maxAbs: MAX_JS_SAFE_BIGINT });
}

export function formatMicroUsdToDecimal(micro: bigint): string {
  const neg = micro < 0n;
  const abs = neg ? -micro : micro;
  const whole = abs / MICRO_SCALE;
  const frac = (abs % MICRO_SCALE).toString().padStart(6, "0");
  return `${neg ? "-" : ""}${whole.toString()}.${frac}`;
}

export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    if (typeof value === "bigint") return JSON.stringify(value.toString());
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJsonStringify(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`).join(",")}}`;
}

export async function computeCanonicalSha256(value: unknown): Promise<string> {
  const payload = canonicalJsonStringify(value);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export interface SafeAggregateSpec {
  table: string;
  pkCol: string;
  sumCols: readonly string[];
  whereSql?: string;
  whereParams?: readonly unknown[];
  chunkSize?: number;
}

const IDENT_RE = /^[a-z_][a-z0-9_]*$/;

function assertIdent(name: string): string {
  if (!IDENT_RE.test(name)) {
    throw new Error(`ERR_INVALID_SQL_IDENT:${name}`);
  }
  return name;
}

/**
 * Computes exact BigInt sums on mutable tables in D1 without INT64 overflow or snapshot skew:
 * 1) Discovers continuous non-overlapping PK ranges [start, end] of <= HARD_CAP_ROWS_PER_RANGE (1500 rows max).
 * 2) Executes all range aggregates + a global COUNT(*) inside ONE single D1.batch() read transaction.
 * 3) Enforces TYPEOF(SUM(...)) IN ('integer', 'null') and CAST(... AS TEXT), rejects any REAL float coercion,
 *    and verifies sum(range_counts) === global_count (detects concurrent row insertion/deletion skew).
 */
export async function aggregateMutableTableBigIntSafely(
  db: D1DatabaseLike,
  spec: SafeAggregateSpec,
): Promise<{ sums: Record<string, bigint>; rowCount: number; chunkCount: number }> {
  const table = assertIdent(spec.table);
  const pkCol = assertIdent(spec.pkCol);
  const sumCols = spec.sumCols.map(assertIdent);
  const chunkSize = Math.min(Math.max(1, spec.chunkSize ?? HARD_CAP_ROWS_PER_RANGE), HARD_CAP_ROWS_PER_RANGE);
  const baseWhere = spec.whereSql ? `(${spec.whereSql})` : "1=1";
  const baseParams = spec.whereParams ?? [];

  const allPksRes = await db
    .prepare(`SELECT ${pkCol} AS pk FROM ${table} WHERE ${baseWhere} ORDER BY ${pkCol} ASC`)
    .bind(...baseParams)
    .all<{ pk: string | number }>();

  const pks = (allPksRes.results ?? []).map((r) => r.pk);
  const sums: Record<string, bigint> = {};
  for (const col of sumCols) sums[col] = 0n;

  if (pks.length === 0) {
    return { sums, rowCount: 0, chunkCount: 0 };
  }

  const ranges: Array<{ start: string | number; end: string | number }> = [];
  for (let i = 0; i < pks.length; i += chunkSize) {
    const start = pks[i];
    const end = pks[Math.min(i + chunkSize - 1, pks.length - 1)];
    ranges.push({ start, end });
  }

  const selectSums = sumCols
    .map(
      (col) =>
        `TYPEOF(SUM(${col})) AS t_${col}, CAST(COALESCE(SUM(${col}), 0) AS TEXT) AS s_${col}`,
    )
    .join(", ");

  const stmts: D1PreparedStatementLike[] = ranges.map((r) =>
    db
      .prepare(
        `SELECT COUNT(*) AS cnt, ${selectSums} FROM ${table} WHERE (${baseWhere}) AND ${pkCol} >= ? AND ${pkCol} <= ?`,
      )
      .bind(...baseParams, r.start, r.end),
  );
  stmts.push(
    db.prepare(`SELECT COUNT(*) AS total_cnt FROM ${table} WHERE ${baseWhere}`).bind(...baseParams),
  );

  const batchResults = await db.batch<Record<string, unknown>>(stmts);
  let summedCount = 0;

  for (let i = 0; i < ranges.length; i++) {
    const row = batchResults[i]?.results?.[0];
    if (!row) throw new Error("ERR_AGGREGATE_MISSING_CHUNK_ROW");
    const cnt = Number(row.cnt ?? 0);
    if (!Number.isSafeInteger(cnt) || cnt > HARD_CAP_ROWS_PER_RANGE) {
      throw new Error(`ERR_AGGREGATE_CHUNK_CAP_EXCEEDED:${cnt}`);
    }
    summedCount += cnt;

    for (const col of sumCols) {
      const t = String(row[`t_${col}`] ?? "null").toLowerCase();
      if (t !== "integer" && t !== "null") {
        throw new Error(`ERR_SQLITE_INT64_SUM_OVERFLOW:${table}.${col}:${t}`);
      }
      const rawStr = String(row[`s_${col}`] ?? "0");
      if (!/^[+-]?\d+$/.test(rawStr)) {
        throw new Error(`ERR_INVALID_BIGINT_SUM:${table}.${col}:${rawStr}`);
      }
      sums[col] += BigInt(rawStr);
    }
  }

  const totalRow = batchResults[ranges.length]?.results?.[0];
  const globalCount = Number(totalRow?.total_cnt ?? -1);
  if (globalCount !== summedCount) {
    throw new Error(`ERR_AGGREGATE_SNAPSHOT_DRIFT:chunked=${summedCount}:global=${globalCount}`);
  }

  return { sums, rowCount: globalCount, chunkCount: ranges.length };
}

/**
 * Append-only BigInt aggregation over immutable logs/journals using keyset pagination <= 1500 rows/query.
 */
export async function aggregateAppendOnlyBigIntSafely(
  db: D1DatabaseLike,
  spec: SafeAggregateSpec,
): Promise<{ sums: Record<string, bigint>; rowCount: number }> {
  const table = assertIdent(spec.table);
  const pkCol = assertIdent(spec.pkCol);
  const sumCols = spec.sumCols.map(assertIdent);
  const chunkSize = Math.min(Math.max(1, spec.chunkSize ?? HARD_CAP_ROWS_PER_RANGE), HARD_CAP_ROWS_PER_RANGE);
  const baseWhere = spec.whereSql ? `(${spec.whereSql})` : "1=1";
  const baseParams = spec.whereParams ?? [];

  const selectSums = sumCols
    .map(
      (col) =>
        `TYPEOF(SUM(${col})) AS t_${col}, CAST(COALESCE(SUM(${col}), 0) AS TEXT) AS s_${col}`,
    )
    .join(", ");

  const sums: Record<string, bigint> = {};
  for (const col of sumCols) sums[col] = 0n;
  let rowCount = 0;
  let lastPk: string | number | null = null;

  while (true) {
    const cursorClause = lastPk === null ? "" : ` AND ${pkCol} > ?`;
    const cursorParams = lastPk === null ? [] : [lastPk];

    const sub = `SELECT ${pkCol}, ${sumCols.join(", ")} FROM ${table} WHERE (${baseWhere})${cursorClause} ORDER BY ${pkCol} ASC LIMIT ?`;
    const row = await db
      .prepare(
        `SELECT COUNT(*) AS cnt, MAX(${pkCol}) AS max_pk, ${selectSums} FROM (${sub})`,
      )
      .bind(...baseParams, ...cursorParams, chunkSize)
      .first<Record<string, unknown>>();

    const cnt = Number(row?.cnt ?? 0);
    if (cnt === 0) break;

    rowCount += cnt;
    for (const col of sumCols) {
      const t = String(row?.[`t_${col}`] ?? "null").toLowerCase();
      if (t !== "integer" && t !== "null") {
        throw new Error(`ERR_SQLITE_INT64_SUM_OVERFLOW:${table}.${col}:${t}`);
      }
      sums[col] += BigInt(String(row?.[`s_${col}`] ?? "0"));
    }

    lastPk = row?.max_pk as string | number;
    if (cnt < chunkSize) break;
  }

  return { sums, rowCount };
}
