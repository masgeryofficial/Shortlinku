import fs from 'node:fs';
import path from 'node:path';

const SOURCE_FILES = [
  'server/db.ts',
  'server/adNetworkExtension.ts',
  'server/antiFraudExtension.ts',
  'server/antiFraudEngine.ts',
  'server/websiteScanner.ts',
];

const ANALYTICS_TABLES = new Set([
  'link_clicks',
  'ad_impressions',
  'ad_clicks',
  'direct_link_sessions',
  'ad_server_logs',
  'ad_pageviews',
  'video_ad_events',
  'ad_pipeline_logs',
  'email_logs',
  'auth_security_logs',
]);

// Tabel token/sesi ephemeral yang DIKECUALIKAN total dari CDC journal (Tahap 2X/2Y)
const CDC_EXCLUDED_TABLES = new Set([
  'user_sessions',
  'password_reset_tokens',
  'email_activations',
  'direct_link_sessions',
]);

// Kolom kredensial rahasia yang DIHAPUS/REDAKSI dari CDC row_snapshot_json (Tahap 2X/2Y)
const CDC_REDACTED_COLUMNS: Record<string, Set<string>> = {
  users: new Set([
    'password_hash',
    'local_password_override',
    'password_updated_at',
    'oauth_subject_id',
    'avatar_data_url',
  ]),
  websites: new Set(['verification_token']),
  ad_units: new Set(['embed_token']),
  api_keys: new Set(['key_hash', 'secret_hash']),
  live_chat_sessions: new Set(['session_code']),
};

// Kolom sensitif terenkripsi AES-256-GCM sebelum disimpan di D1 & CDC
const ENCRYPTED_COLUMNS: Record<string, string[]> = {
  identity_verifications: ['nik', 'ktp_image_url', 'selfie_image_url'],
  withdrawals: ['account_number'],
  users: ['phone'],
};

// Pemetaan kolom NUMERIC -> INTEGER micro-unit / minor-unit di D1
const MONEY_MICRO_RENAMES: Record<string, string> = {
  available_balance: 'available_balance_micro',
  pending_balance: 'pending_balance_micro',
  escrow_balance: 'escrow_balance_micro',
  total_paid: 'total_paid_micro',
  total_earnings: 'total_earnings_micro',
  advertiser_balance: 'advertiser_balance_micro',
  promo_credit_balance: 'promo_credit_balance_micro',
  custom_cpm_override: 'custom_cpm_override_micro',
  low_balance_threshold: 'low_balance_threshold_micro',
  amount: 'amount_micro',
  amount_idr: 'amount_idr_minor',
  amount_usd: 'amount_micro',
  platform_fee: 'platform_fee_micro',
  balance_after: 'balance_after_micro',
  balance_after_usd: 'balance_after_micro',
  earned_amount: 'earned_amount_micro',
  bid_rate: 'bid_rate_micro',
  max_bid_cap: 'max_bid_cap_micro',
  daily_budget: 'daily_budget_micro',
  total_budget: 'total_budget_micro',
  spent_budget: 'spent_budget_micro',
  gross_advertiser_usd: 'gross_advertiser_micro',
  publisher_amount_usd: 'publisher_amount_micro',
  platform_fee_usd: 'platform_fee_micro',
  advertiser_cost: 'advertiser_cost_micro',
  advertiser_cost_usd: 'advertiser_cost_micro',
  pub_share: 'pub_share_micro',
  publisher_share_usd: 'publisher_share_micro',
  platform_profit: 'platform_profit_micro',
  earned: 'earned_micro',
  earnings: 'earnings_micro',
  earnings_usd: 'earnings_micro',
  cpm_rate: 'cpm_rate_micro',
  base_cpm: 'base_cpm_micro',
  mobile_multiplier: 'mobile_multiplier_bps',
  desktop_multiplier: 'desktop_multiplier_bps',
  held_amount_usd: 'held_amount_micro',
  refunded_usd: 'refunded_micro',
  pending_revenue_usd: 'pending_revenue_micro',
  validated_revenue_usd: 'validated_revenue_micro',
  rejected_revenue_usd: 'rejected_revenue_micro',
  protected_savings_usd: 'protected_savings_micro',
  adjusted_refund_usd: 'adjusted_refund_micro',
  released_pub_usd: 'released_pub_micro',
  released_adv_usd: 'released_adv_micro',
  rejected_pub_usd: 'rejected_pub_micro',
  total_advertiser_spend_usd: 'total_advertiser_spend_micro',
  total_publisher_net_usd: 'total_publisher_net_micro',
  total_platform_fee_usd: 'total_platform_fee_micro',
  reconciliation_diff_usd: 'reconciliation_diff_micro',
  cost: 'cost_micro',
  fee_usd: 'fee_micro',
};

const NON_NEGATIVE_BOUND_COLUMNS = new Set([
  'available_balance_micro',
  'pending_balance_micro',
  'escrow_balance_micro',
  'total_paid_micro',
  'total_earnings_micro',
  'advertiser_balance_micro',
  'promo_credit_balance_micro',
  'bid_rate_micro',
  'daily_budget_micro',
  'total_budget_micro',
  'spent_budget_micro',
  'gross_advertiser_micro',
  'publisher_amount_micro',
  'platform_fee_micro',
  'amount_idr_minor',
]);

const FK_TIER: Record<string, number> = {
  users: 0,
  support_tickets: 0,
  live_chat_sessions: 0,
  traffic_validations: 0,
  short_links: 1,
  direct_links: 1,
  websites: 1,
  ad_campaigns: 1,
  withdrawals: 1,
  advertiser_topups: 1,
  identity_verifications: 1,
  adsense_integrations: 1,
  api_keys: 1,
  account_lifecycle_logs: 1,
  account_sanctions: 1,
  support_chat_messages: 1,
  live_chat_messages: 1,
  traffic_risk_assessments: 1,
  fraud_events: 1,
  impression_validations: 1,
  click_validations: 1,
  revenue_validations: 1,
  ad_units: 2,
  account_appeals: 2,
  account_appeal_history: 3,
};

interface ParsedColumn {
  pgName: string;
  d1Name: string;
  d1Def: string;
  isPk: boolean;
  nullable: boolean;
}

interface ParsedTable {
  name: string;
  db: 'core' | 'analytics';
  tier: number;
  columns: ParsedColumn[];
  pkCols: string[];
  compositePk?: string;
  indexes: string[];
}

function getExpectedTables(): string[] {
  const dbTxt = fs.readFileSync(path.resolve('server/db.ts'), 'utf8');
  const m = dbTxt.match(/EXPECTED_SHORTLINKU_TABLES[^=]*=\s*\[([\s\S]*?)\];/);
  if (!m) throw new Error('EXPECTED_SHORTLINKU_TABLES not found');
  return [...m[1].matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]);
}

function convertDefaultToSqlite(
  pgDef: string,
  isTimestamp: boolean,
  isBoolean: boolean,
  d1ColName: string,
  isNumeric: boolean,
): string {
  const defMatch = pgDef.match(/\bDEFAULT\s+(.+?)(?=\s+(?:NOT\s+NULL|PRIMARY\s+KEY|UNIQUE|CHECK|REFERENCES)|$)/i);
  if (!defMatch) return '';
  let val = defMatch[1].trim();
  if (/NOW\(\)/i.test(val) || isTimestamp) return 'DEFAULT 0';
  if (isBoolean) {
    if (/true/i.test(val)) return 'DEFAULT 1';
    if (/false/i.test(val)) return 'DEFAULT 0';
  }
  if (/::jsonb/i.test(val)) {
    return `DEFAULT ${val.replace(/::jsonb/gi, '')}`;
  }
  if (isNumeric) {
    const num = Number(val.replace(/['"]/g, ''));
    if (Number.isFinite(num)) {
      if (d1ColName.endsWith('_micro')) return `DEFAULT ${Math.round(num * 1_000_000)}`;
      if (d1ColName.endsWith('_bps')) return `DEFAULT ${Math.round(num * 10_000)}`;
      return `DEFAULT ${Math.round(num)}`;
    }
    return 'DEFAULT 0';
  }
  return `DEFAULT ${val}`;
}

function convertPgColToD1(rawLine: string, tableName: string): ParsedColumn | null {
  const cleaned = rawLine.trim().replace(/,$/, '');
  if (!cleaned || /^(PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT|\))/i.test(cleaned)) {
    return null;
  }
  const pgName = cleaned.split(/\s+/)[0].replace(/[^a-zA-Z0-9_]/g, '');
  if (!pgName) return null;

  let rest = cleaned.slice(cleaned.indexOf(pgName) + pgName.length).trim();
  const isPk = /\bPRIMARY\s+KEY\b/i.test(rest);
  const isUnique = /\bUNIQUE\b/i.test(rest);
  const isNotNull = /\bNOT\s+NULL\b/i.test(rest);
  const isTimestamp = /\bTIMESTAMPTZ\b|\bTIMESTAMP\b/i.test(rest) || (pgName.endsWith('_at') && /\bTEXT\b/i.test(rest) === false);
  const isBoolean = /\bBOOLEAN\b/i.test(rest);
  const isJson = /\bJSONB?\b/i.test(rest);
  const isNumeric = /\bNUMERIC\b/i.test(rest);
  const isBigInt = /\bBIGINT\b|\bINTEGER\b|\bINT\b/i.test(rest);

  let d1Name = pgName;
  if (MONEY_MICRO_RENAMES[pgName]) {
    d1Name = MONEY_MICRO_RENAMES[pgName];
  } else if (/\bTIMESTAMPTZ\b|\bTIMESTAMP\b/i.test(rest)) {
    d1Name = pgName.endsWith('_ms') ? pgName : `${pgName}_ms`;
  }

  let baseType = 'TEXT';
  if (isNumeric || isBoolean || isBigInt || /\bTIMESTAMPTZ\b|\bTIMESTAMP\b/i.test(rest)) {
    baseType = 'INTEGER';
  } else if (isJson) {
    baseType = 'TEXT';
  }

  const parts = [d1Name, baseType];
  if (isPk) parts.push('PRIMARY KEY');
  if (isNotNull && !isPk) parts.push('NOT NULL');
  if (isUnique && !isPk) parts.push('UNIQUE');

  let defClause = convertDefaultToSqlite(
    rest,
    /\bTIMESTAMPTZ\b|\bTIMESTAMP\b/i.test(rest),
    isBoolean,
    d1Name,
    isNumeric && Boolean(MONEY_MICRO_RENAMES[pgName]),
  );
  if (!defClause && isNotNull && !isPk && CDC_REDACTED_COLUMNS[tableName]?.has(pgName) && baseType === 'TEXT') {
    defClause = "DEFAULT ''";
  }
  if (defClause) parts.push(defClause);

  if (isBoolean) {
    parts.push(`CHECK (${d1Name} IN (0, 1))`);
  }
  if (NON_NEGATIVE_BOUND_COLUMNS.has(d1Name)) {
    parts.push(`CHECK (${d1Name} BETWEEN 0 AND 1000000000000000)`);
  }

  const fkMatch = rest.match(/REFERENCES\s+([a-zA-Z0-9_]+)\s*\(([^)]+)\)/i);
  if (fkMatch) {
    parts.push(`REFERENCES ${fkMatch[1]}(${fkMatch[2]}) ON DELETE RESTRICT ON UPDATE RESTRICT`);
  }

  return {
    pgName,
    d1Name,
    d1Def: parts.join(' '),
    isPk,
    nullable: !isNotNull && !isPk,
  };
}

function parseAllTables(): ParsedTable[] {
  const expected = getExpectedTables();
  const rawMap: Record<string, { cols: string[]; compositePk?: string }> = {};

  for (const file of SOURCE_FILES) {
    if (!fs.existsSync(file)) continue;
    const txt = fs.readFileSync(file, 'utf8');
    const createRe = /CREATE TABLE IF NOT EXISTS\s+([a-zA-Z0-9_]+)\s*\(([\s\S]*?)\)\s*`/g;
    let m: RegExpExecArray | null;
    while ((m = createRe.exec(txt)) !== null) {
      const t = m[1];
      rawMap[t] = rawMap[t] || { cols: [] };
      const lines = m[2].split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('--'));
      for (const l of lines) {
        if (/^PRIMARY\s+KEY/i.test(l)) {
          rawMap[t].compositePk = l.replace(/,$/, '');
          continue;
        }
        rawMap[t].cols.push(l);
      }
    }
    const alterRe = /ALTER TABLE\s+(?:IF EXISTS\s+)?([a-zA-Z0-9_]+)\s+ADD COLUMN\s+(?:IF NOT EXISTS\s+)?([^\n`]+)/gi;
    while ((m = alterRe.exec(txt)) !== null) {
      const t = m[1];
      const def = m[2].replace(/[`;]+$/, '').trim();
      rawMap[t] = rawMap[t] || { cols: [] };
      rawMap[t].cols.push(def);
    }
  }

  const parsed: ParsedTable[] = [];
  for (const name of expected) {
    const raw = rawMap[name];
    if (!raw) throw new Error(`Table missing DDL: ${name}`);

    const seenCol = new Set<string>();
    const columns: ParsedColumn[] = [];
    for (const line of raw.cols) {
      const col = convertPgColToD1(line, name);
      if (!col || seenCol.has(col.d1Name)) continue;
      seenCol.add(col.d1Name);
      columns.push(col);
    }

    // Governance extensions per 2X/2Y
    if (name === 'withdrawals' && !seenCol.has('idempotency_key')) {
      columns.push({
        pgName: 'idempotency_key',
        d1Name: 'idempotency_key',
        d1Def: 'idempotency_key TEXT NOT NULL UNIQUE REFERENCES tx_idempotency_registry(idempotency_key) ON DELETE RESTRICT',
        isPk: false,
        nullable: false,
      });
      seenCol.add('idempotency_key');
    }
    if (name === 'revenue_validations') {
      if (!seenCol.has('version')) {
        columns.push({ pgName: 'version', d1Name: 'version', d1Def: 'version INTEGER NOT NULL DEFAULT 1', isPk: false, nullable: false });
        seenCol.add('version');
      }
      // Make idempotency_key nullable-safe / unique
      const ik = columns.find((c) => c.d1Name === 'idempotency_key');
      if (ik && !/\bUNIQUE\b/i.test(ik.d1Def)) {
        ik.d1Def += ' UNIQUE';
      }
    }
    if (name === 'wallet_ledger') {
      const ik = columns.find((c) => c.d1Name === 'idempotency_key');
      if (ik && !/\bUNIQUE\b/i.test(ik.d1Def)) {
        ik.d1Def += ' UNIQUE';
      }
    }
    if (name === 'revenue_settlement_batches') {
      const extras: Array<[string, string]> = [
        ['owner_run_id', "owner_run_id TEXT NOT NULL DEFAULT ''"],
        ['cutoff_created_at_ms', 'cutoff_created_at_ms INTEGER NOT NULL DEFAULT 0'],
        ['release_cutoff_ms', 'release_cutoff_ms INTEGER NOT NULL DEFAULT 0'],
        ['reject_cutoff_ms', 'reject_cutoff_ms INTEGER NOT NULL DEFAULT 0'],
        ['cursor_created_at_ms', 'cursor_created_at_ms INTEGER NOT NULL DEFAULT 0'],
        ['cursor_id', "cursor_id TEXT NOT NULL DEFAULT ''"],
        ['sweep_pass', 'sweep_pass INTEGER NOT NULL DEFAULT 0'],
        ['finalize_attempt_seq', 'finalize_attempt_seq INTEGER NOT NULL DEFAULT 0 CHECK (finalize_attempt_seq >= 0)'],
        ['finalize_idempotency_key', 'finalize_idempotency_key TEXT UNIQUE REFERENCES tx_idempotency_registry(idempotency_key) ON DELETE RESTRICT'],
        ['discrepancy_details_json', 'discrepancy_details_json TEXT'],
      ];
      for (const [colName, colDef] of extras) {
        if (!seenCol.has(colName)) {
          columns.push({ pgName: colName, d1Name: colName, d1Def: colDef, isPk: false, nullable: true });
          seenCol.add(colName);
        }
      }
    }

    let pkCols = columns.filter((c) => c.isPk).map((c) => c.d1Name);
    if (pkCols.length === 0 && raw.compositePk) {
      const inner = raw.compositePk.match(/\(([^)]+)\)/)?.[1] ?? '';
      pkCols = inner.split(',').map((s) => s.trim());
    }

    parsed.push({
      name,
      db: ANALYTICS_TABLES.has(name) ? 'analytics' : 'core',
      tier: FK_TIER[name] ?? 0,
      columns,
      pkCols,
      compositePk: raw.compositePk,
      indexes: [],
    });
  }

  // Extract and convert all PostgreSQL indexes across SOURCE_FILES
  const tableMap = new Map(parsed.map((t) => [t.name, t]));
  const seenIdx = new Set<string>();
  for (const file of SOURCE_FILES) {
    if (!fs.existsSync(file)) continue;
    const txt = fs.readFileSync(file, 'utf8');
    const idxHeadRe = /CREATE\s+(UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-zA-Z0-9_]+)\s+ON\s+([a-zA-Z0-9_]+)\s*\(/gi;
    let im: RegExpExecArray | null;
    while ((im = idxHeadRe.exec(txt)) !== null) {
      const isUnique = Boolean(im[1]);
      const idxName = im[2];
      const tblName = im[3];
      const tbl = tableMap.get(tblName);
      if (!tbl || seenIdx.has(idxName)) continue;

      let depth = 1;
      let pos = im.index + im[0].length;
      while (pos < txt.length && depth > 0) {
        if (txt[pos] === '(') depth++;
        else if (txt[pos] === ')') depth--;
        pos++;
      }
      const rawCols = txt.slice(im.index + im[0].length, pos - 1).trim();
      const tail = txt.slice(pos).match(/^\s*WHERE\s+([^\n`;]+)/i);
      const rawWhere = tail ? tail[1].trim() : '';

      const colRenameMap = new Map(tbl.columns.map((c) => [c.pgName, c.d1Name]));
      const mapExpr = (expr: string) => {
        let out = expr.replace(/\btrue\b/gi, '1').replace(/\bfalse\b/gi, '0');
        for (const [pgC, d1C] of colRenameMap.entries()) {
          if (pgC !== d1C) {
            out = out.replace(new RegExp(`\\b${pgC}\\b`, 'g'), d1C);
          }
        }
        return out;
      };

      const d1Cols = mapExpr(rawCols);
      const d1Where = rawWhere ? ` WHERE ${mapExpr(rawWhere)}` : '';
      seenIdx.add(idxName);
      tbl.indexes.push(
        `CREATE ${isUnique ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS ${idxName} ON ${tblName}(${d1Cols})${d1Where};`,
      );
    }
  }

  return parsed;
}

function buildJsonExpression(table: string, cols: ParsedColumn[], rowAlias: 'NEW' | 'OLD'): string {
  const redacted = CDC_REDACTED_COLUMNS[table] ?? new Set<string>();
  const filtered = cols.filter((c) => !redacted.has(c.pgName) && !redacted.has(c.d1Name));
  if (filtered.length <= 40) {
    const args = filtered.map((c) => `'${c.d1Name}', ${rowAlias}.${c.d1Name}`).join(', ');
    return `json_object(${args})`;
  }
  // Split into chunks of <= 25 columns per json_object (<= 50 args) preserving NULLs cleanly
  const chunks: string[] = [];
  for (let i = 0; i < filtered.length; i += 25) {
    const slice = filtered.slice(i, i + 25);
    const args = slice.map((c) => `'${c.d1Name}', ${rowAlias}.${c.d1Name}`).join(', ');
    chunks.push(`json_object(${args})`);
  }
  return `json_object('__cdc_v', 2, '__chunks', json_array(${chunks.join(', ')}))`;
}

function buildPkExpression(pkCols: string[], rowAlias: 'NEW' | 'OLD'): string {
  if (pkCols.length === 0) return `json_object('rowid', ${rowAlias}.rowid)`;
  return `json_object(${pkCols.map((c) => `'${c}', ${rowAlias}.${c}`).join(', ')})`;
}

function buildSchemaSql(tables: ParsedTable[], dbName: 'core' | 'analytics'): string {
  const lines: string[] = [
    `-- Shortlinku D1 ${dbName.toUpperCase()} Schema (Generated deterministically from server/*.ts)`,
    `-- Contains ${tables.length} domain tables + D1 security/governance tables`,
    `PRAGMA foreign_keys = ON;`,
    ``,
    `CREATE TABLE IF NOT EXISTS db_writer_fence (`,
    `  id           INTEGER PRIMARY KEY CHECK (id = 1),`,
    `  mode         TEXT NOT NULL CHECK (mode IN ('d1_active', 'd1_read_only_drain', 'neon_restored')),`,
    `  fence_epoch  INTEGER NOT NULL DEFAULT 1,`,
    `  fenced_by    TEXT NOT NULL DEFAULT 'migration_seed',`,
    `  fenced_at_ms INTEGER NOT NULL DEFAULT 0`,
    `);`,
    `INSERT OR IGNORE INTO db_writer_fence (id, mode, fence_epoch, fenced_by, fenced_at_ms) VALUES (1, 'd1_active', 1, 'migration_seed', 0);`,
    ``,
    `CREATE TABLE IF NOT EXISTS cdc_change_journal (`,
    `  journal_seq       INTEGER PRIMARY KEY AUTOINCREMENT,`,
    `  table_name        TEXT NOT NULL,`,
    `  op                TEXT NOT NULL CHECK (op IN ('INSERT', 'UPDATE', 'DELETE')),`,
    `  pk_json           TEXT NOT NULL,`,
    `  row_snapshot_json TEXT NOT NULL,`,
    `  committed_at_ms   INTEGER NOT NULL`,
    `);`,
    `CREATE INDEX IF NOT EXISTS idx_cdc_journal_tbl ON cdc_change_journal(table_name, journal_seq);`,
    ``,
    `CREATE TABLE IF NOT EXISTS cdc_retention_state (`,
    `  id                     INTEGER PRIMARY KEY CHECK (id = 1),`,
    `  safe_purge_watermark   INTEGER NOT NULL DEFAULT 0,`,
    `  rollback_window_closed INTEGER NOT NULL DEFAULT 0 CHECK (rollback_window_closed IN (0, 1))`,
    `);`,
    `INSERT OR IGNORE INTO cdc_retention_state (id, safe_purge_watermark, rollback_window_closed) VALUES (1, 0, 0);`,
    ``,
  ];

  if (dbName === 'core') {
    lines.push(
      `CREATE TABLE IF NOT EXISTS tx_idempotency_registry (`,
      `  idempotency_key  TEXT PRIMARY KEY,`,
      `  tx_type          TEXT NOT NULL,`,
      `  actor_uid        TEXT NOT NULL,`,
      `  amount_micro     INTEGER NOT NULL,`,
      `  amount_idr_minor INTEGER NOT NULL DEFAULT 0,`,
      `  reference_id     TEXT NOT NULL,`,
      `  payload_sha256   TEXT NOT NULL,`,
      `  status           TEXT NOT NULL CHECK (status IN ('committed', 'aborted_by_do')),`,
      `  precondition_ok  INTEGER NOT NULL CHECK (precondition_ok = 1),`,
      `  created_at_ms    INTEGER NOT NULL`,
      `);`,
      `CREATE INDEX IF NOT EXISTS idx_tx_idemp_reg_ref ON tx_idempotency_registry(tx_type, reference_id);`,
      ``,
      `CREATE TABLE IF NOT EXISTS tx_idempotency_payloads (`,
      `  idempotency_key TEXT PRIMARY KEY REFERENCES tx_idempotency_registry(idempotency_key) ON DELETE RESTRICT,`,
      `  http_status     INTEGER NOT NULL,`,
      `  response_json   TEXT NOT NULL,`,
      `  expires_at_ms   INTEGER NOT NULL`,
      `);`,
      `CREATE INDEX IF NOT EXISTS idx_tx_idemp_pay_exp ON tx_idempotency_payloads(expires_at_ms);`,
      ``,
      `CREATE TABLE IF NOT EXISTS active_do_leases (`,
      `  do_ns               TEXT NOT NULL,`,
      `  do_name             TEXT NOT NULL,`,
      `  lease_expires_at_ms INTEGER NOT NULL,`,
      `  updated_at_ms       INTEGER NOT NULL,`,
      `  PRIMARY KEY (do_ns, do_name)`,
      `);`,
      ``,
    );
  }

  // Topological order Tier 0 -> 1 -> 2 -> 3
  const sorted = [...tables].sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name));
  for (const t of sorted) {
    lines.push(`-- Table: ${t.name} (Tier ${t.tier}, ${t.columns.length} cols)`);
    lines.push(`CREATE TABLE IF NOT EXISTS ${t.name} (`);
    const colLines = t.columns.map((c) => `  ${c.d1Def}`);
    if (t.compositePk) {
      colLines.push(`  ${t.compositePk}`);
    }
    lines.push(colLines.join(',\n'));
    lines.push(`);`);
    for (const idxSql of t.indexes) {
      lines.push(idxSql);
    }
    lines.push(``);
  }

  if (dbName === 'core') {
    lines.push(
      `CREATE TABLE IF NOT EXISTS opening_user_baselines (`,
      `  uid                           TEXT PRIMARY KEY REFERENCES users(uid) ON DELETE RESTRICT,`,
      `  opening_available_micro       INTEGER NOT NULL CHECK (opening_available_micro BETWEEN 0 AND 1000000000000000),`,
      `  opening_pending_wd_micro      INTEGER NOT NULL CHECK (opening_pending_wd_micro BETWEEN 0 AND 1000000000000000),`,
      `  opening_escrow_micro          INTEGER NOT NULL CHECK (opening_escrow_micro BETWEEN 0 AND 1000000000000000),`,
      `  opening_rv_pending_micro      INTEGER NOT NULL CHECK (opening_rv_pending_micro BETWEEN 0 AND 1000000000000000),`,
      `  opening_unlinked_escrow_micro INTEGER NOT NULL,`,
      `  opening_adv_cash_micro        INTEGER NOT NULL CHECK (opening_adv_cash_micro BETWEEN 0 AND 1000000000000000),`,
      `  opening_adv_promo_micro       INTEGER NOT NULL CHECK (opening_adv_promo_micro BETWEEN 0 AND 1000000000000000),`,
      `  cutover_at_ms                 INTEGER NOT NULL`,
      `);`,
      ``,
      `CREATE TABLE IF NOT EXISTS escrow_journal (`,
      `  id                    TEXT PRIMARY KEY,`,
      `  idempotency_key       TEXT NOT NULL UNIQUE,`,
      `  user_id               TEXT NOT NULL REFERENCES users(uid) ON DELETE RESTRICT,`,
      `  source_bucket         TEXT NOT NULL CHECK (source_bucket IN (`,
      `    'rv_hold', 'rv_release', 'rv_reject', 'rv_fraud_reject', 'rv_admin_release',`,
      `    'rv_appeal_release', 'rv_appeal_partial_release',`,
      `    'appeal_unlinked_release', 'antifraud_hold', 'antifraud_release', 'admin_escrow_adjustment'`,
      `  )),`,
      `  delta_micro           INTEGER NOT NULL,`,
      `  escrow_after_micro    INTEGER NOT NULL CHECK (escrow_after_micro BETWEEN 0 AND 1000000000000000),`,
      `  revenue_validation_id TEXT REFERENCES revenue_validations(id) ON DELETE RESTRICT,`,
      `  reference_id          TEXT NOT NULL,`,
      `  created_at_ms         INTEGER NOT NULL`,
      `);`,
      `CREATE INDEX IF NOT EXISTS idx_escrow_journal_uid ON escrow_journal(user_id, created_at_ms);`,
      ``,
      `CREATE TABLE IF NOT EXISTS batch_campaign_deltas (`,
      `  batch_id           TEXT NOT NULL REFERENCES revenue_settlement_batches(id) ON DELETE RESTRICT,`,
      `  campaign_id        TEXT NOT NULL REFERENCES ad_campaigns(id) ON DELETE RESTRICT,`,
      `  delta_spent_micro  INTEGER NOT NULL DEFAULT 0 CHECK (delta_spent_micro >= 0),`,
      `  PRIMARY KEY (batch_id, campaign_id)`,
      `);`,
      `CREATE INDEX IF NOT EXISTS idx_rv_settle_scan ON revenue_validations(status, created_at_ms, id);`,
      ``,
    );
  }

  return lines.join('\n');
}

function buildTriggersSql(tables: ParsedTable[], dbName: 'core' | 'analytics'): string {
  const lines: string[] = [
    `-- Shortlinku D1 ${dbName.toUpperCase()} Security, Fence & CDC Triggers`,
    ``,
    `CREATE TRIGGER IF NOT EXISTS trg_protect_fence_bi BEFORE INSERT ON db_writer_fence`,
    `BEGIN`,
    `  SELECT RAISE(ABORT, 'ERR_FENCE_SINGLETON_LOCKED') WHERE NEW.id <> 1 OR EXISTS (SELECT 1 FROM db_writer_fence WHERE id = 1);`,
    `END;`,
    `CREATE TRIGGER IF NOT EXISTS trg_protect_fence_bd BEFORE DELETE ON db_writer_fence`,
    `BEGIN`,
    `  SELECT RAISE(ABORT, 'ERR_FENCE_CANNOT_DELETE');`,
    `END;`,
    `CREATE TRIGGER IF NOT EXISTS trg_cdc_retention_bd BEFORE DELETE ON cdc_change_journal`,
    `BEGIN`,
    `  SELECT RAISE(ABORT, 'ERR_CDC_RETENTION_LOCKED')`,
    `  WHERE COALESCE((SELECT rollback_window_closed FROM cdc_retention_state WHERE id = 1), 0) = 0`,
    `     OR OLD.journal_seq > COALESCE((SELECT safe_purge_watermark FROM cdc_retention_state WHERE id = 1), 0);`,
    `END;`,
    ``,
  ];

  if (dbName === 'core') {
    lines.push(
      `CREATE TRIGGER IF NOT EXISTS trg_batch_complete_requires_guard`,
      `BEFORE UPDATE ON revenue_settlement_batches`,
      `WHEN NEW.status = 'completed'`,
      `BEGIN`,
      `  SELECT RAISE(ABORT, 'ERR_BATCH_NOT_RUNNING_OR_REOPENED') WHERE OLD.status <> 'running';`,
      `  SELECT RAISE(ABORT, 'ERR_BATCH_MISSING_STABLE_KEY')`,
      `  WHERE NEW.finalize_idempotency_key IS NULL`,
      `     OR NEW.finalize_idempotency_key <> ('batch_close:' || NEW.id || ':v' || NEW.finalize_attempt_seq);`,
      `  SELECT RAISE(ABORT, 'ERR_BATCH_MISSING_COMMITTED_REGISTRY')`,
      `  WHERE NOT EXISTS (`,
      `    SELECT 1 FROM tx_idempotency_registry r`,
      `    WHERE r.idempotency_key = NEW.finalize_idempotency_key`,
      `      AND r.tx_type = 'settlement_close'`,
      `      AND r.status = 'committed'`,
      `      AND r.precondition_ok = 1`,
      `      AND r.reference_id = NEW.id`,
      `      AND r.actor_uid = NEW.owner_run_id`,
      `  );`,
      `END;`,
      ``,
      `CREATE TRIGGER IF NOT EXISTS trg_payload_requires_valid_commit`,
      `BEFORE INSERT ON tx_idempotency_payloads`,
      `BEGIN`,
      `  SELECT RAISE(ABORT, 'ERR_PAYLOAD_WITHOUT_REGISTRY')`,
      `  WHERE NOT EXISTS (`,
      `    SELECT 1 FROM tx_idempotency_registry r`,
      `    WHERE r.idempotency_key = NEW.idempotency_key AND r.status = 'committed'`,
      `  );`,
      `  SELECT RAISE(ABORT, 'ERR_SETTLEMENT_PAYLOAD_WITHOUT_COMPLETED_BATCH')`,
      `  WHERE EXISTS (`,
      `    SELECT 1 FROM tx_idempotency_registry r`,
      `    WHERE r.idempotency_key = NEW.idempotency_key AND r.tx_type = 'settlement_close'`,
      `  ) AND NOT EXISTS (`,
      `    SELECT 1 FROM revenue_settlement_batches b`,
      `    WHERE b.finalize_idempotency_key = NEW.idempotency_key AND b.status = 'completed'`,
      `  );`,
      `END;`,
      ``,
      `CREATE TRIGGER IF NOT EXISTS trg_escrow_journal_no_upd BEFORE UPDATE ON escrow_journal`,
      `BEGIN SELECT RAISE(ABORT, 'ERR_ESCROW_JOURNAL_IMMUTABLE'); END;`,
      `CREATE TRIGGER IF NOT EXISTS trg_escrow_journal_no_del BEFORE DELETE ON escrow_journal`,
      `BEGIN SELECT RAISE(ABORT, 'ERR_ESCROW_JOURNAL_IMMUTABLE'); END;`,
      ``,
      `CREATE TRIGGER IF NOT EXISTS trg_users_escrow_requires_journal`,
      `AFTER UPDATE OF escrow_balance_micro ON users`,
      `WHEN NEW.escrow_balance_micro <> OLD.escrow_balance_micro`,
      `BEGIN`,
      `  SELECT RAISE(ABORT, 'ERR_ESCROW_MUTATION_WITHOUT_JOURNAL')`,
      `  WHERE NOT EXISTS (`,
      `    SELECT 1 FROM escrow_journal ej`,
      `    WHERE ej.user_id = NEW.uid`,
      `      AND ej.delta_micro = (NEW.escrow_balance_micro - OLD.escrow_balance_micro)`,
      `      AND ej.escrow_after_micro = NEW.escrow_balance_micro`,
      `      AND ej.created_at_ms = NEW.updated_at_ms`,
      `  );`,
      `END;`,
      ``,
    );
  }

  for (const t of tables) {
    // 1. Writer Fence Triggers on ALL tables (66 core + 10 analytics)
    lines.push(
      `CREATE TRIGGER IF NOT EXISTS trg_fence_${t.name}_bi BEFORE INSERT ON ${t.name}`,
      `BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;`,
      `CREATE TRIGGER IF NOT EXISTS trg_fence_${t.name}_bu BEFORE UPDATE ON ${t.name}`,
      `BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;`,
      `CREATE TRIGGER IF NOT EXISTS trg_fence_${t.name}_bd BEFORE DELETE ON ${t.name}`,
      `BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;`,
    );

    // 2. CDC Triggers on non-excluded tables
    if (!CDC_EXCLUDED_TABLES.has(t.name)) {
      const pkNew = buildPkExpression(t.pkCols, 'NEW');
      const pkOld = buildPkExpression(t.pkCols, 'OLD');
      const snapNew = buildJsonExpression(t.name, t.columns, 'NEW');
      const snapOld = buildJsonExpression(t.name, t.columns, 'OLD');
      const tsExpr = `CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)`;

      lines.push(
        `CREATE TRIGGER IF NOT EXISTS trg_cdc_${t.name}_ai AFTER INSERT ON ${t.name}`,
        `BEGIN`,
        `  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)`,
        `  VALUES ('${t.name}', 'INSERT', ${pkNew}, ${snapNew}, ${tsExpr});`,
        `END;`,
        `CREATE TRIGGER IF NOT EXISTS trg_cdc_${t.name}_au AFTER UPDATE ON ${t.name}`,
        `BEGIN`,
        `  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)`,
        `  VALUES ('${t.name}', 'UPDATE', ${pkNew}, ${snapNew}, ${tsExpr});`,
        `END;`,
        `CREATE TRIGGER IF NOT EXISTS trg_cdc_${t.name}_ad AFTER DELETE ON ${t.name}`,
        `BEGIN`,
        `  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)`,
        `  VALUES ('${t.name}', 'DELETE', ${pkOld}, ${snapOld}, ${tsExpr});`,
        `END;`,
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

function buildWhitelistTs(tables: ParsedTable[]): string {
  const entries = tables.map((t) => {
    const redacted = CDC_REDACTED_COLUMNS[t.name] ?? new Set<string>();
    const allowed = t.columns.filter((c) => !redacted.has(c.pgName) && !redacted.has(c.d1Name));
    const colPairs = allowed.map((c) => `${JSON.stringify(c.d1Name)}: ${JSON.stringify(c.pgName)}`).join(', ');
    return `  ${t.name}: {\n    db: ${JSON.stringify(t.db)},\n    fkTier: ${t.tier},\n    cdcEnabled: ${!CDC_EXCLUDED_TABLES.has(t.name)},\n    pkCols: ${JSON.stringify(t.pkCols)},\n    d1ToPgCols: { ${colPairs} },\n  },`;
  });

  return `// Auto-generated static CDC & FK Whitelist for all 76 Shortlinku tables\n// NEVER interpolate dynamic table or column names outside this compiled map.\n\nexport interface TableReplayMeta {\n  db: 'core' | 'analytics';\n  fkTier: 0 | 1 | 2 | 3;\n  cdcEnabled: boolean;\n  pkCols: readonly string[];\n  d1ToPgCols: Readonly<Record<string, string>>;\n}\n\nexport const CDC_EXCLUDED_TABLES = new Set<string>(${JSON.stringify([...CDC_EXCLUDED_TABLES])});\n\nexport const ENCRYPTED_SENSITIVE_COLUMNS: Readonly<Record<string, readonly string[]>> = ${JSON.stringify(ENCRYPTED_COLUMNS, null, 2)};\n\nexport const CDC_TABLE_WHITELIST: Readonly<Record<string, TableReplayMeta>> = {\n${entries.join('\n')}\n};\n`;
}

const all = parseAllTables();
const coreTables = all.filter((t) => t.db === 'core');
const analyticsTables = all.filter((t) => t.db === 'analytics');

fs.mkdirSync('cloudflare/d1/migrations/core', { recursive: true });
fs.mkdirSync('cloudflare/d1/migrations/analytics', { recursive: true });
fs.mkdirSync('cloudflare/cdc', { recursive: true });

fs.writeFileSync('cloudflare/d1/migrations/core/0001_core_schema.sql', buildSchemaSql(coreTables, 'core'));
fs.writeFileSync('cloudflare/d1/migrations/core/0002_core_triggers.sql', buildTriggersSql(coreTables, 'core'));
fs.writeFileSync('cloudflare/d1/migrations/analytics/0001_analytics_schema.sql', buildSchemaSql(analyticsTables, 'analytics'));
fs.writeFileSync('cloudflare/d1/migrations/analytics/0002_analytics_triggers.sql', buildTriggersSql(analyticsTables, 'analytics'));
fs.writeFileSync('cloudflare/cdc/schemaWhitelist.ts', buildWhitelistTs(all));

console.log(`Generated D1 schemas & triggers: ${coreTables.length} core tables + ${analyticsTables.length} analytics tables = ${all.length} total.`);
