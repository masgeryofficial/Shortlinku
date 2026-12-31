// Whitelisted CDC D1 -> PostgreSQL (Neon) Reverse-Sync & Rollback Replay Engine
// Guarantees: strict table/column whitelist, v2 chunked snapshot decoding with NULL preservation,
// strict FK DAG topological ordering (Tier 0->3 INSERT/UPDATE, Tier 3->0 DELETE), and atomic PG rollback.

import { CDC_EXCLUDED_TABLES, CDC_TABLE_WHITELIST, ENCRYPTED_SENSITIVE_COLUMNS } from "./schemaWhitelist";
import { decryptSensitiveField, isEncryptedEnvelope, buildFieldAad, type AesKeyRing } from "../crypto/fieldCipher";
import { formatMicroUsdToDecimal, fromD1SafeBigInt } from "../money";

export interface CdcJournalEntry {
  journal_seq: number;
  table_name: string;
  op: "INSERT" | "UPDATE" | "DELETE";
  pk_json: string;
  row_snapshot_json: string;
  committed_at_ms: number;
}

export interface PgStatementPlan {
  journalSeq: number;
  table: string;
  op: "INSERT" | "UPDATE" | "DELETE";
  fkTier: number;
  sql: string;
  params: unknown[];
}

export interface PgTransactionalClient {
  begin(): Promise<void>;
  query(sql: string, params?: unknown[]): Promise<{ rowCount?: number; rows?: unknown[] }>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
}

const PG_MONEY_COLUMNS_MICRO = new Set([
  "available_balance",
  "pending_balance",
  "escrow_balance",
  "total_paid",
  "total_earnings",
  "advertiser_balance",
  "promo_credit_balance",
  "custom_cpm_override",
  "low_balance_threshold",
  "amount",
  "amount_usd",
  "platform_fee",
  "balance_after",
  "bid_rate",
  "max_bid_cap",
  "daily_budget",
  "total_budget",
  "spent_budget",
  "gross_advertiser_usd",
  "publisher_amount_usd",
  "platform_fee_usd",
  "advertiser_cost",
  "advertiser_cost_usd",
  "pub_share",
  "publisher_share_usd",
  "platform_profit",
  "earned",
  "earnings",
  "earnings_usd",
  "cpm_rate",
  "base_cpm",
  "held_amount_usd",
  "refunded_usd",
  "pending_revenue_usd",
  "validated_revenue_usd",
  "rejected_revenue_usd",
  "protected_savings_usd",
  "adjusted_refund_usd",
  "released_pub_usd",
  "released_adv_usd",
  "rejected_pub_usd",
  "total_advertiser_spend_usd",
  "total_publisher_net_usd",
  "total_platform_fee_usd",
  "reconciliation_diff_usd",
  "cost",
  "fee_usd",
]);

function quoteIdent(ident: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(ident)) {
    throw new Error(`ERR_UNSAFE_PG_IDENT:${ident}`);
  }
  return `"${ident}"`;
}

export function decodeCdcSnapshot(rawJson: string): Record<string, unknown> {
  const parsed = JSON.parse(rawJson) as Record<string, unknown>;
  if (parsed && parsed.__cdc_v === 2 && Array.isArray(parsed.__chunks)) {
    const merged: Record<string, unknown> = {};
    for (const chunk of parsed.__chunks) {
      if (chunk && typeof chunk === "object" && !Array.isArray(chunk)) {
        for (const [k, v] of Object.entries(chunk as Record<string, unknown>)) {
          merged[k] = v;
        }
      }
    }
    return merged;
  }
  return parsed;
}

function convertD1ValToPgVal(
  pgCol: string,
  d1Col: string,
  rawVal: unknown,
): unknown {
  if (rawVal === null || rawVal === undefined) return null;
  if (PG_MONEY_COLUMNS_MICRO.has(pgCol)) {
    return formatMicroUsdToDecimal(fromD1SafeBigInt(rawVal, { allowNegative: true, label: pgCol }));
  }
  if (d1Col.endsWith("_ms") && pgCol !== d1Col && typeof rawVal === "number") {
    return rawVal === 0 ? null : new Date(rawVal).toISOString();
  }
  return rawVal;
}

export async function buildReverseSyncPlan(
  entries: readonly CdcJournalEntry[],
  opts: { keyRing?: AesKeyRing; decryptSensitiveForPg?: boolean } = {},
): Promise<PgStatementPlan[]> {
  const plans: PgStatementPlan[] = [];

  for (const entry of entries) {
    if (CDC_EXCLUDED_TABLES.has(entry.table_name)) {
      continue;
    }
    const meta = CDC_TABLE_WHITELIST[entry.table_name];
    if (!meta || !meta.cdcEnabled) {
      throw new Error(`ERR_CDC_UNWHITELISTED_TABLE:${entry.table_name}`);
    }

    const pkObj = JSON.parse(entry.pk_json) as Record<string, unknown>;
    const pkColsPg = meta.pkCols.map((d1Pk) => meta.d1ToPgCols[d1Pk] ?? d1Pk);
    const pkValues = meta.pkCols.map((d1Pk) => pkObj[d1Pk]);

    if (entry.op === "DELETE") {
      if (pkColsPg.length === 0 || pkValues.some((v) => v === undefined)) {
        throw new Error(`ERR_CDC_MISSING_PK_FOR_DELETE:${entry.table_name}:${entry.journal_seq}`);
      }
      const whereClause = pkColsPg
        .map((pgCol, idx) => `${quoteIdent(pgCol)} = $${idx + 1}`)
        .join(" AND ");
      plans.push({
        journalSeq: entry.journal_seq,
        table: entry.table_name,
        op: "DELETE",
        fkTier: meta.fkTier,
        sql: `DELETE FROM ${quoteIdent(entry.table_name)} WHERE ${whereClause};`,
        params: pkValues,
      });
      continue;
    }

    const snap = decodeCdcSnapshot(entry.row_snapshot_json);
    const encryptedCols = new Set(ENCRYPTED_SENSITIVE_COLUMNS[entry.table_name] ?? []);
    const primaryPkVal = meta.pkCols.length > 0 ? String(snap[meta.pkCols[0]] ?? pkValues[0] ?? "") : "";

    const pgCols: string[] = [];
    const pgVals: unknown[] = [];

    for (const [d1Col, pgCol] of Object.entries(meta.d1ToPgCols)) {
      if (!(d1Col in snap)) continue;
      let val = snap[d1Col];
      if (
        opts.decryptSensitiveForPg &&
        opts.keyRing &&
        encryptedCols.has(pgCol) &&
        typeof val === "string" &&
        isEncryptedEnvelope(val)
      ) {
        val = await decryptSensitiveField(val, buildFieldAad(entry.table_name, primaryPkVal, pgCol), opts.keyRing);
      }
      pgCols.push(pgCol);
      pgVals.push(convertD1ValToPgVal(pgCol, d1Col, val));
    }

    if (pgCols.length === 0) continue;

    const colSql = pgCols.map(quoteIdent).join(", ");
    const valPlaceholders = pgCols.map((_, idx) => `$${idx + 1}`).join(", ");
    const pkConflict = pkColsPg.map(quoteIdent).join(", ");
    const nonPkCols = pgCols.filter((c) => !pkColsPg.includes(c));
    const updateSet =
      nonPkCols.length > 0
        ? `DO UPDATE SET ${nonPkCols.map((c) => `${quoteIdent(c)} = EXCLUDED.${quoteIdent(c)}`).join(", ")}`
        : "DO NOTHING";

    plans.push({
      journalSeq: entry.journal_seq,
      table: entry.table_name,
      op: entry.op,
      fkTier: meta.fkTier,
      sql: `INSERT INTO ${quoteIdent(entry.table_name)} (${colSql}) VALUES (${valPlaceholders}) ON CONFLICT (${pkConflict}) ${updateSet};`,
      params: pgVals,
    });
  }

  // Sort strictly by FK DAG order:
  // All INSERT/UPDATE first (Tier 0 -> 1 -> 2 -> 3), then DELETEs (Tier 3 -> 2 -> 1 -> 0).
  plans.sort((a, b) => {
    const aIsDel = a.op === "DELETE" ? 1 : 0;
    const bIsDel = b.op === "DELETE" ? 1 : 0;
    if (aIsDel !== bIsDel) return aIsDel - bIsDel;
    if (aIsDel === 0) {
      if (a.fkTier !== b.fkTier) return a.fkTier - b.fkTier;
    } else {
      if (a.fkTier !== b.fkTier) return b.fkTier - a.fkTier;
    }
    return a.journalSeq - b.journalSeq;
  });

  return plans;
}

export async function replayCdcBatchToPgClient(
  pg: PgTransactionalClient,
  entries: readonly CdcJournalEntry[],
  opts: { keyRing?: AesKeyRing; decryptSensitiveForPg?: boolean } = {},
): Promise<{ appliedCount: number; maxJournalSeq: number; plans: PgStatementPlan[] }> {
  const plans = await buildReverseSyncPlan(entries, opts);
  const maxJournalSeq = entries.reduce((m, e) => Math.max(m, e.journal_seq), 0);

  if (plans.length === 0) {
    return { appliedCount: 0, maxJournalSeq, plans };
  }

  await pg.begin();
  try {
    for (const step of plans) {
      await pg.query(step.sql, step.params);
    }
    await pg.commit();
    return { appliedCount: plans.length, maxJournalSeq, plans };
  } catch (err) {
    try {
      await pg.rollback();
    } catch {
      // ignore secondary rollback noise
    }
    throw err;
  }
}
