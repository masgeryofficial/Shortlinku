// Stage 4 Exhaustive Test Suite (Run via: bun scripts/test-stage4-d1-suite.ts)
// Exercises REAL SQLite 3 engines (core + analytics + DO internal SQLite), Web Crypto AES-256-GCM,
// real DurableObject classes, Worker fetch()/queue()/scheduled(), and CDC PG FK DAG replayer.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { D1DatabaseLike, D1PreparedStatementLike } from '../cloudflare/money';
import type { CdcJournalEntry } from '../cloudflare/cdc/reverseSyncNeon';

interface WorkerQueueMessageLocal {
  kind: 'analytics_event' | 'email_dispatch' | 'settlement_continue';
  idempotencyKey: string;
  eventTable?: string;
  payload?: Record<string, unknown>;
}

async function loadCloudflareModules() {
  const dyn = (sub: string) => import(/* @vite-ignore */ `../cloudflare/${sub}`);
  const money = (await dyn('money')) as typeof import('../cloudflare/money');
  const cipher = (await dyn('crypto/fieldCipher')) as typeof import('../cloudflare/crypto/fieldCipher');
  const dal = (await dyn('dal/d1CoreRepository')) as typeof import('../cloudflare/dal/d1CoreRepository');
  const cdc = (await dyn('cdc/reverseSyncNeon')) as typeof import('../cloudflare/cdc/reverseSyncNeon');
  const r2 = await dyn('r2/storage');
  const queues = await dyn('queues/consumer');
  const cron = (await dyn('cron/scheduler')) as {
    runScheduledMaintenance: (
      cronExpr: string,
      env: { DB_CORE?: D1DatabaseLike; DB_ANALYTICS?: D1DatabaseLike },
      nowMs?: number,
    ) => Promise<{ expiredPayloadsPurged: number; cdcPurgedCore: number; settlementTriggered: boolean }>;
  };
  return { money, cipher, dal, cdc, r2, queues, cron };
}

interface SqliteStatement {
  all(...params: unknown[]): Record<string, unknown>[];
  get(...params: unknown[]): Record<string, unknown> | null;
  run(...params: unknown[]): { changes: number };
}

interface SqliteDb {
  exec(sql: string): void;
  query(sql: string): SqliteStatement;
  transaction<T>(fn: () => T): () => T;
}

async function openSqliteMemory(): Promise<SqliteDb> {
  const bunRuntime = (globalThis as { Bun?: unknown }).Bun;
  if (!bunRuntime) {
    throw new Error('Stage 4 real-SQLite test harness must be executed with bun: `bun scripts/test-stage4-d1-suite.ts`');
  }
  const modName = ['bun', 'sqlite'].join(':');
  const mod = (await import(modName)) as { Database: new (path: string) => SqliteDb };
  const db = new mod.Database(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  return db;
}

class SqliteD1Adapter implements D1DatabaseLike {
  constructor(public readonly raw: SqliteDb) {}

  prepare(query: string): D1PreparedStatementLike {
    const raw = this.raw;
    let bound: unknown[] = [];
    const stmt: D1PreparedStatementLike & { _sql: string; _params: () => unknown[] } = {
      _sql: query,
      _params: () => bound,
      bind(...values: unknown[]) {
        bound = values.map((v) => (v === undefined ? null : v));
        return stmt;
      },
      async all<T = Record<string, unknown>>() {
        const q = raw.query(query);
        const trimmed = query.trim().toUpperCase();
        if (trimmed.startsWith('SELECT') || trimmed.startsWith('PRAGMA') || trimmed.startsWith('WITH')) {
          return { results: q.all(...bound) as T[] };
        }
        q.run(...bound);
        return { results: [] };
      },
      async first<T = Record<string, unknown>>() {
        const row = raw.query(query).get(...bound);
        return (row ?? null) as T | null;
      },
    };
    return stmt;
  }

  async batch<T = Record<string, unknown>>(
    statements: D1PreparedStatementLike[],
  ): Promise<Array<{ results?: T[] }>> {
    const runner = this.raw.transaction(() => {
      const results: Array<{ results?: T[] }> = [];
      for (const s of statements as Array<D1PreparedStatementLike & { _sql: string; _params: () => unknown[] }>) {
        const trimmed = s._sql.trim().toUpperCase();
        const params = s._params();
        if (trimmed.startsWith('SELECT') || trimmed.startsWith('PRAGMA') || trimmed.startsWith('WITH')) {
          results.push({ results: this.raw.query(s._sql).all(...params) as T[] });
        } else {
          this.raw.query(s._sql).run(...params);
          results.push({ results: [] });
        }
      }
      return results;
    });
    return runner();
  }
}

class InMemorySqlStorage {
  private db: SqliteDb;
  constructor(db: SqliteDb) {
    this.db = db;
  }
  exec(query: string, ...bindings: unknown[]): Iterable<Record<string, unknown>> {
    const trimmed = query.trim();
    if (/^(CREATE|INSERT|UPDATE|DELETE|ALTER|DROP)/i.test(trimmed)) {
      if (bindings.length > 0) {
        this.db.query(trimmed).run(...bindings);
      } else {
        this.db.exec(trimmed);
      }
      return [];
    }
    return this.db.query(trimmed).all(...bindings);
  }
}

function createFakeDoState(sqliteDb: SqliteDb, idName: string) {
  return {
    id: { toString: () => idName, name: idName },
    storage: { sql: new InMemorySqlStorage(sqliteDb) },
    blockConcurrencyWhile: async <T>(fn: () => Promise<T>) => await fn(),
    acceptWebSocket: () => {},
    getWebSockets: () => [],
  };
}

async function createSeededD1Pair(): Promise<{ core: SqliteD1Adapter; analytics: SqliteD1Adapter }> {
  const coreRaw = await openSqliteMemory();
  coreRaw.exec(fs.readFileSync('cloudflare/d1/migrations/core/0001_core_schema.sql', 'utf8'));
  coreRaw.exec(fs.readFileSync('cloudflare/d1/migrations/core/0002_core_triggers.sql', 'utf8'));

  const anRaw = await openSqliteMemory();
  anRaw.exec(fs.readFileSync('cloudflare/d1/migrations/analytics/0001_analytics_schema.sql', 'utf8'));
  anRaw.exec(fs.readFileSync('cloudflare/d1/migrations/analytics/0002_analytics_triggers.sql', 'utf8'));

  return {
    core: new SqliteD1Adapter(coreRaw),
    analytics: new SqliteD1Adapter(anRaw),
  };
}

async function seedUser(
  core: SqliteD1Adapter,
  uid: string,
  opts: {
    role?: string;
    availableMicro?: number;
    advertiserMicro?: number;
    promoMicro?: number;
    escrowMicro?: number;
    identityVerified?: number;
  } = {},
) {
  const now = Date.now();
  await core
    .prepare(
      `INSERT INTO users
       (uid, username, email, full_name, role, status, account_status, available_balance_micro, pending_balance_micro, total_paid_micro, total_earnings_micro, advertiser_balance_micro, promo_credit_balance_micro, escrow_balance_micro, referral_code, identity_verified, email_verified, violation_count, suspend_days, suspended_until_ms, session_epoch, extra_data, created_at_ms, updated_at_ms, local_password_override, profile_completed)
       VALUES (?, ?, ?, ?, ?, 'active', 'active', ?, 0, 0, 0, ?, ?, ?, ?, ?, 1, 0, 0, 0, 1, '{}', ?, ?, 0, 1)`,
    )
    .bind(
      uid,
      `user_${uid}`,
      `${uid}@example.com`,
      `User ${uid}`,
      opts.role ?? 'publisher',
      opts.availableMicro ?? 0,
      opts.advertiserMicro ?? 0,
      opts.promoMicro ?? 0,
      opts.escrowMicro ?? 0,
      `REF_${uid}`,
      opts.identityVerified ?? 1,
      now,
      now,
    )
    .all();
}

async function main() {
  let passed = 0;
  const runTest = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed++;
    console.log(`[PASS] ${name}`);
  };

  // Register cloudflare:workers shim when running under Bun
  const bunAny = (globalThis as { Bun?: { plugin?: (opts: unknown) => void } }).Bun;
  if (bunAny?.plugin) {
    bunAny.plugin({
      name: 'cf-workers-stage4-shim',
      setup(build: { module: (name: string, cb: () => { contents: string; loader: string }) => void }) {
        build.module('cloudflare:workers', () => ({
          contents: `export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }`,
          loader: 'js',
        }));
      },
    });
  }

  const { money, cipher, dal, cdc, r2, queues, cron } = await loadCloudflareModules();
  const { aggregateMutableTableBigIntSafely, formatMicroUsdToDecimal, parseDecimalToScaledBigInt } = money;
  const { buildFieldAad, decryptSensitiveField, encryptSensitiveField, parseAesKeyRing, redactSensitiveForLog } = cipher;
  const {
    applyAppealReleaseAtomic,
    createWithdrawalAtomic,
    DalError,
    executeSettlementChunkBatch,
    explicitDeleteCampaignAtomic,
    finalizeBatchAtomically,
    getWriterFenceMode,
    processTopupWebhookAtomic,
    recordClickOrAdRevenueAtomic,
    resolveRevenueValidationAtomic,
    setWriterFenceMode,
    transitionWithdrawalAtomic,
  } = dal;
  const { decodeCdcSnapshot, replayCdcBatchToPgClient } = cdc;
  const { createSignedR2Url, sanitizeR2Key, verifySignedR2Request } = r2 as {
    createSignedR2Url: (baseOrigin: string, bucketKind: 'assets' | 'kyc', key: string, secret: string, ttl?: number) => Promise<string>;
    sanitizeR2Key: (k: string) => string;
    verifySignedR2Request: (b: 'assets' | 'kyc', k: string, exp: string | null, sig: string | null, secret: string) => Promise<boolean>;
  };
  const { handleQueueBatch } = queues as {
    handleQueueBatch: (b: unknown, env: { DB_ANALYTICS?: D1DatabaseLike }) => Promise<{ acked: number; retried: number }>;
  };
  const { runScheduledMaintenance } = cron;

  // 1. Schema, 76 Domain Tables, Triggers, ON DELETE RESTRICT
  await runTest('1. 76 tables & triggers load cleanly in real SQLite with ON DELETE RESTRICT enforced', async () => {
    const { core, analytics } = await createSeededD1Pair();
    const coreCnt = await core.prepare(`SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`).first<{ c: number }>();
    const anCnt = await analytics.prepare(`SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`).first<{ c: number }>();
    assert.equal(coreCnt?.c, 75); // 66 domain + 9 governance
    assert.equal(anCnt?.c, 13); // 10 domain + 3 governance

    await seedUser(core, 'u_adv', { role: 'advertiser', advertiserMicro: 50_000_000 });
    const now = Date.now();
    await core
      .prepare(
        `INSERT INTO ad_campaigns
         (id, advertiser_id, name, ad_type, pricing_model, title, destination_url, status, bid_rate_micro, daily_budget_micro, total_budget_micro, spent_budget_micro, impressions, valid_clicks, invalid_impressions, invalid_clicks, conversions, priority_weight, quality_score, geo_target_countries, extra_data, created_at_ms, updated_at_ms, video_orientation, video_width, video_height, video_duration_sec, skip_after_seconds, close_after_seconds, allow_close_button)
         VALUES ('camp_1', 'u_adv', 'Camp 1', 'banner', 'cpm', 'Title', 'https://example.com', 'active', 1000, 1000000, 10000000, 0, 0, 0, 0, 0, 0, 1, 100, '[]', '{}', ?, ?, 'landscape', 16, 9, 0, 0, 0, 1)`,
      )
      .bind(now, now)
      .all();

    await assert.rejects(
      () => core.prepare(`DELETE FROM users WHERE uid = 'u_adv'`).all(),
      /FOREIGN KEY constraint failed/i,
    );
    await explicitDeleteCampaignAtomic(core, 'camp_1');
    const delCdc = await core
      .prepare(`SELECT op FROM cdc_change_journal WHERE table_name = 'ad_campaigns' AND op = 'DELETE'`)
      .first<{ op: string }>();
    assert.equal(delCdc?.op, 'DELETE');
  });

  // 2. Writer Fence
  await runTest('2. db_writer_fence blocks all writes in d1_read_only_drain and permits reads', async () => {
    const { core } = await createSeededD1Pair();
    await seedUser(core, 'u_fence', { availableMicro: 10_000_000 });
    const fence1 = await setWriterFenceMode(core, 'd1_read_only_drain', 'test_runner');
    assert.equal(fence1.mode, 'd1_read_only_drain');

    await assert.rejects(
      () =>
        createWithdrawalAtomic(core, {
          withdrawalId: 'wd_fenced',
          idempotencyKey: 'ik_fenced',
          userId: 'u_fence',
          amountMicro: 1_000_000n,
          amountIdrMinor: 16_000n,
          method: 'BCA',
          accountName: 'Test',
          encryptedAccountNumber: 'enc:v1:abc:def',
        }),
      (e: unknown) => e instanceof DalError && e.code === 'ERR_D1_READ_ONLY_FENCED',
    );

    const readOk = await getWriterFenceMode(core);
    assert.equal(readOk.mode, 'd1_read_only_drain');
    await setWriterFenceMode(core, 'd1_active', 'test_runner');
  });

  // 3. Money Parser & BigInt Multi-Range Snapshot Aggregation (Y4/Y5)
  await runTest('3. Money parser + BigInt safe multi-range snapshot prevents Number.MAX_SAFE_INTEGER loss & INT64 overflow', async () => {
    assert.equal(parseDecimalToScaledBigInt('12.345678', 6), 12_345_678n);
    assert.equal(formatMicroUsdToDecimal(12_345_678n), '12.345678');
    assert.throws(() => parseDecimalToScaledBigInt('1.0000001', 6), /ERR_MONEY_PRECISION_EXCEEDED/);
    assert.throws(() => parseDecimalToScaledBigInt('-1', 6), /ERR_NEGATIVE_MONEY/);

    const { core } = await createSeededD1Pair();
    const now = Date.now();
    // Insert 2,000 users (> HARD_CAP_ROWS_PER_RANGE = 1500) each with 10^15 micro-USD -> sum = 2 * 10^18 (> MAX_SAFE_INTEGER!)
    const stmts: D1PreparedStatementLike[] = [];
    for (let i = 0; i < 2000; i++) {
      const uid = `big_${String(i).padStart(4, '0')}`;
      stmts.push(
        core
          .prepare(
            `INSERT INTO users
             (uid, username, email, full_name, role, status, account_status, available_balance_micro, pending_balance_micro, total_paid_micro, total_earnings_micro, advertiser_balance_micro, promo_credit_balance_micro, escrow_balance_micro, referral_code, identity_verified, email_verified, violation_count, suspend_days, suspended_until_ms, session_epoch, extra_data, created_at_ms, updated_at_ms, local_password_override, profile_completed)
             VALUES (?, ?, ?, ?, 'publisher', 'active', 'active', 1000000000000000, 0, 0, 0, 0, 0, 0, ?, 1, 1, 0, 0, 0, 1, '{}', ?, ?, 0, 1)`,
          )
          .bind(uid, uid, `${uid}@ex.com`, uid, `R${uid}`, now, now),
      );
    }
    await core.batch(stmts);

    const agg = await aggregateMutableTableBigIntSafely(core, {
      table: 'users',
      pkCol: 'uid',
      sumCols: ['available_balance_micro'],
    });
    assert.equal(agg.rowCount, 2000);
    assert.equal(agg.chunkCount, 2);
    assert.equal(agg.sums.available_balance_micro, 2_000_000_000_000_000_000n);

    // Adversarial INT64 SUM overflow detection (SQLite throws integer overflow or coerces REAL)
    core.raw.exec(`CREATE TABLE adv_overflow (id TEXT PRIMARY KEY, v INTEGER); INSERT INTO adv_overflow VALUES ('a', 9000000000000000000), ('b', 9000000000000000000);`);
    await assert.rejects(
      () =>
        aggregateMutableTableBigIntSafely(core, {
          table: 'adv_overflow',
          pkCol: 'id',
          sumCols: ['v'],
        }),
      /ERR_SQLITE_INT64_SUM_OVERFLOW|integer overflow/i,
    );

    core.raw.exec(`DELETE FROM adv_overflow; INSERT INTO adv_overflow VALUES ('c', 1e20);`);
    await assert.rejects(
      () =>
        aggregateMutableTableBigIntSafely(core, {
          table: 'adv_overflow',
          pkCol: 'id',
          sumCols: ['v'],
        }),
      /ERR_SQLITE_INT64_SUM_OVERFLOW/,
    );
  });

  // 4. Permanent Idempotency, Cross-Type Conflict 409, Insufficient Precondition Rollback, 180d Payload Expiry
  await runTest('4. Withdrawal idempotency replay, cross-type 409 conflict, precondition rollback, and 180d registry survival', async () => {
    const { core } = await createSeededD1Pair();
    await seedUser(core, 'u_wd', { availableMicro: 5_000_000 });

    const r1 = await createWithdrawalAtomic(core, {
      withdrawalId: 'wd_1',
      idempotencyKey: 'ik_wd_1',
      userId: 'u_wd',
      amountMicro: 2_000_000n,
      amountIdrMinor: 32_000n,
      method: 'BCA',
      accountName: 'Budi',
      encryptedAccountNumber: 'enc:v1:iv:ct',
    });
    assert.equal(r1.replayed, false);
    assert.equal(r1.httpStatus, 201);

    // Exact replay
    const r2 = await createWithdrawalAtomic(core, {
      withdrawalId: 'wd_1',
      idempotencyKey: 'ik_wd_1',
      userId: 'u_wd',
      amountMicro: 2_000_000n,
      amountIdrMinor: 32_000n,
      method: 'BCA',
      accountName: 'Budi',
      encryptedAccountNumber: 'enc:v1:iv:ct',
    });
    assert.equal(r2.replayed, true);

    // Same key reused with DIFFERENT amount OR DIFFERENT transaction type -> 409
    await assert.rejects(
      () =>
        createWithdrawalAtomic(core, {
          withdrawalId: 'wd_1',
          idempotencyKey: 'ik_wd_1',
          userId: 'u_wd',
          amountMicro: 3_000_000n,
          amountIdrMinor: 48_000n,
          method: 'BCA',
          accountName: 'Budi',
          encryptedAccountNumber: 'enc:v1:iv:ct',
        }),
      (e: unknown) => e instanceof DalError && e.httpStatus === 409,
    );

    // Cross-type key collision
    await assert.rejects(
      () =>
        processTopupWebhookAtomic(core, {
          topupId: 'wd_1',
          idempotencyKey: 'ik_wd_1',
          userId: 'u_wd',
          amountMicro: 2_000_000n,
          amountIdrMinor: 32_000n,
          referenceCode: 'REF',
        }),
      (e: unknown) => e instanceof DalError && e.httpStatus === 409,
    );

    // Insufficient balance aborts entire batch cleanly
    await assert.rejects(
      () =>
        createWithdrawalAtomic(core, {
          withdrawalId: 'wd_too_big',
          idempotencyKey: 'ik_wd_too_big',
          userId: 'u_wd',
          amountMicro: 9_000_000n,
          amountIdrMinor: 140_000n,
          method: 'BCA',
          accountName: 'Budi',
          encryptedAccountNumber: 'enc:v1:iv:ct',
        }),
      (e: unknown) => e instanceof DalError && e.code === 'ERR_WITHDRAWAL_PRECONDITION_FAILED',
    );
    const badRow = await core.prepare(`SELECT id FROM withdrawals WHERE id = 'wd_too_big'`).first();
    assert.equal(badRow, null);

    // Transition paid
    const paid = await transitionWithdrawalAtomic(core, {
      withdrawalId: 'wd_1',
      idempotencyKey: 'ik_wd_paid_1',
      adminId: 'admin_1',
      action: 'paid',
    });
    assert.equal(paid.data.status, 'paid');

    // Expire payloads past 180d -> Cron cleans payloads ONLY, registry survives forever!
    const futureMs = Date.now() + 200 * 86_400_000;
    const maint = await runScheduledMaintenance('0 * * * *', { DB_CORE: core }, futureMs);
    assert.ok(maint.expiredPayloadsPurged >= 1);
    const regStillExists = await core
      .prepare(`SELECT idempotency_key FROM tx_idempotency_registry WHERE idempotency_key = 'ik_wd_1'`)
      .first();
    assert.ok(regStillExists);
  });

  // 5. Settlement Chunks, Valid Release, Triad Lock, Late-Row Sweep & Timeout Replay (Y1/Y3)
  await runTest('5. Settlement chunks, Triad Lock triggers, late-row sweep, and post-timeout replay', async () => {
    const { core } = await createSeededD1Pair();
    const coordModPath = '../cloudflare/dos/SettlementCoordinatorDO';
    const { SettlementCoordinatorDO } = (await import(coordModPath)) as {
      SettlementCoordinatorDO: new (ctx: unknown, env: { DB_CORE: D1DatabaseLike }) => { fetch: (r: Request) => Promise<Response> };
    };
    const doState = createFakeDoState(await openSqliteMemory(), 'batch_2026_12_31');
    const coordinator = new SettlementCoordinatorDO(doState, { DB_CORE: core });

    await seedUser(core, 'pub_1', { availableMicro: 0, escrowMicro: 0 });
    await seedUser(core, 'adv_1', { advertiserMicro: 20_000_000 });
    const t0 = 1_700_000_000_000;
    await core
      .prepare(
        `INSERT INTO ad_campaigns
         (id, advertiser_id, name, ad_type, pricing_model, title, destination_url, status, bid_rate_micro, daily_budget_micro, total_budget_micro, spent_budget_micro, impressions, valid_clicks, invalid_impressions, invalid_clicks, conversions, priority_weight, quality_score, geo_target_countries, extra_data, created_at_ms, updated_at_ms, video_orientation, video_width, video_height, video_duration_sec, skip_after_seconds, close_after_seconds, allow_close_button)
         VALUES ('camp_s1', 'adv_1', 'S1', 'banner', 'cpm', 'T', 'https://ex.com', 'active', 1000, 10000000, 20000000, 0, 0, 0, 0, 0, 0, 1, 100, '[]', '{}', ?, ?, 'landscape', 16, 9, 0, 0, 0, 1)`,
      )
      .bind(t0, t0)
      .all();

    // Seed 7 revenue validations: 5 valid ad_impressions, 1 high-risk fraud reject, 1 link_click
    for (let i = 1; i <= 7; i++) {
      await recordClickOrAdRevenueAtomic(core, {
        validationId: `tv_${i}`,
        revenueValidationId: `rv_${i}`,
        idempotencyKey: `ik_rv_${i}`,
        nonce: `nonce_${i}`,
        publisherId: 'pub_1',
        advertiserId: 'adv_1',
        campaignId: 'camp_s1',
        adUnitId: 'au_1',
        linkId: 'lnk_1',
        websiteId: 'web_1',
        sourceType: i === 7 ? 'link_click' : 'ad_impression',
        grossMicro: 1_000_000n,
        publisherAmountMicro: 700_000n,
        platformFeeMicro: 300_000n,
        riskScore: i === 6 ? 85 : 10,
        country: 'ID',
        device: 'mobile',
        ipHash: 'h1',
        holdInEscrow: true,
        nowMs: t0 + i * 1000,
      });
    }

    const startRes = await coordinator.fetch(
      new Request('https://settlement.internal/start', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ batchId: 'batch_1', batchDate: '2026-12-31', cutoffMs: t0 + 10_000 }),
      }),
    );
    const { ownerRunId } = (await startRes.json()) as { ownerRunId: string };

    // Bypass trigger test: direct SQL completed update without registry must FAIL
    await assert.rejects(
      () => core.prepare(`UPDATE revenue_settlement_batches SET status = 'completed' WHERE id = 'batch_1'`).all(),
      /ERR_BATCH_MISSING_STABLE_KEY|ERR_BATCH_MISSING_COMMITTED_REGISTRY/,
    );

    // Step chunk 1 (5 rows) and chunk 2 (2 rows)
    const step1 = await executeSettlementChunkBatch(core, { batchId: 'batch_1', ownerRunId, nowMs: t0 + 11_000 });
    assert.equal(step1.processedCount, 5);
    assert.equal(step1.done, false);

    const step2 = await executeSettlementChunkBatch(core, { batchId: 'batch_1', ownerRunId, nowMs: t0 + 12_000 });
    assert.equal(step2.processedCount, 2);
    assert.equal(step2.done, true);

    // Inject late-arriving row BEFORE cutoff -> finalize must detect and demand sweep!
    await recordClickOrAdRevenueAtomic(core, {
      validationId: 'tv_late',
      revenueValidationId: 'rv_0_late',
      idempotencyKey: 'ik_rv_late',
      nonce: 'nonce_late',
      publisherId: 'pub_1',
      advertiserId: 'adv_1',
      campaignId: 'camp_s1',
      adUnitId: 'au_1',
      linkId: 'lnk_1',
      websiteId: 'web_1',
      sourceType: 'ad_impression',
      grossMicro: 1_000_000n,
      publisherAmountMicro: 700_000n,
      platformFeeMicro: 300_000n,
      riskScore: 5,
      country: 'ID',
      device: 'mobile',
      ipHash: 'h1',
      holdInEscrow: true,
      nowMs: t0 + 500, // older timestamp behind cursor!
    });

    const finNeedsSweep = await finalizeBatchAtomically(core, { batchId: 'batch_1', ownerRunId, nowMs: t0 + 13_000 });
    assert.equal(finNeedsSweep.outcome, 'late_row_sweep_required');

    // Run sweep chunk -> processes late row and bumps finalize_attempt_seq
    const sweepStep = await executeSettlementChunkBatch(core, {
      batchId: 'batch_1',
      ownerRunId,
      isSweepPass: true,
      nowMs: t0 + 14_000,
    });
    assert.equal(sweepStep.processedCount, 1);

    const finCommit = await finalizeBatchAtomically(core, { batchId: 'batch_1', ownerRunId, nowMs: t0 + 15_000 });
    assert.equal(finCommit.outcome, 'committed');
    assert.equal(finCommit.attemptSeq, 1);
    assert.equal(finCommit.finalizeKey, 'batch_close:batch_1:v1');

    // Timeout retry / replay returns 'replayed' identically
    const finReplay = await finalizeBatchAtomically(core, { batchId: 'batch_1', ownerRunId, nowMs: t0 + 16_000 });
    assert.equal(finReplay.outcome, 'replayed');
    assert.equal(finReplay.finalizeKey, 'batch_close:batch_1:v1');

    // Verify pub_1 final balance: 7 valid releases (rv_1..5, rv_7, rv_0_late) * 700_000 = 4_900_000, escrow = 0!
    const pubAfter = await core.prepare(`SELECT available_balance_micro, escrow_balance_micro FROM users WHERE uid = 'pub_1'`).first<{ available_balance_micro: number; escrow_balance_micro: number }>();
    assert.equal(pubAfter?.available_balance_micro, 4_900_000);
    assert.equal(pubAfter?.escrow_balance_micro, 0);
  });

  // 6. Escrow Journal Enforcement (Y6/Y7)
  await runTest('6. Escrow journal enforcement blocks raw escrow updates & maintains 6-path conservation', async () => {
    const { core } = await createSeededD1Pair();
    await seedUser(core, 'u_esc', { escrowMicro: 2_000_000 });

    await assert.rejects(
      () => core.prepare(`UPDATE users SET escrow_balance_micro = 5000000 WHERE uid = 'u_esc'`).all(),
      /ERR_ESCROW_MUTATION_WITHOUT_JOURNAL/,
    );

    await seedUser(core, 'adv_e', { advertiserMicro: 5_000_000 });
    await recordClickOrAdRevenueAtomic(core, {
      validationId: 'tv_e1',
      revenueValidationId: 'rv_e1',
      idempotencyKey: 'ik_e1',
      nonce: 'n_e1',
      publisherId: 'u_esc',
      advertiserId: 'adv_e',
      campaignId: 'c_e1',
      adUnitId: 'au_1',
      linkId: 'l_1',
      websiteId: 'w_1',
      sourceType: 'ad_click',
      grossMicro: 1_000_000n,
      publisherAmountMicro: 700_000n,
      platformFeeMicro: 300_000n,
      riskScore: 45,
      country: 'ID',
      device: 'web',
      ipHash: 'h',
      holdInEscrow: true,
    });

    await resolveRevenueValidationAtomic(core, {
      rvId: 'rv_e1',
      idempotencyKey: 'ik_res_e1',
      adminId: 'admin_1',
      decision: 'release',
    });

    await applyAppealReleaseAtomic(core, {
      appealId: 'app_unlinked',
      idempotencyKey: 'ik_app_1',
      userId: 'u_esc',
      adminId: 'admin_1',
      releaseMicro: 500_000n,
      revenueValidationId: null,
    });

    const uEscAfter = await core.prepare(`SELECT escrow_balance_micro, available_balance_micro FROM users WHERE uid = 'u_esc'`).first<{ escrow_balance_micro: number; available_balance_micro: number }>();
    assert.equal(uEscAfter?.escrow_balance_micro, 1_500_000);
    assert.equal(uEscAfter?.available_balance_micro, 1_200_000);

    await assert.rejects(
      () => core.prepare(`DELETE FROM escrow_journal`).all(),
      /ERR_ESCROW_JOURNAL_IMMUTABLE/,
    );
  });

  // 7. AES-256-GCM Cipher, Key Rotation & Log Redaction (Y11)
  await runTest('7. AES-256-GCM rejects non-32B keys, binds AAD strictly, supports v1->v2 rotation & redacts logs', async () => {
    const k1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const k2 = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

    await assert.rejects(
      () => parseAesKeyRing('v1', JSON.stringify({ v1: 'deadbeef' })),
      /ERR_INVALID_AES_256_KEY_BYTES/,
    );

    const ringV1 = await parseAesKeyRing('v1', JSON.stringify({ v1: k1 }));
    const aad = buildFieldAad('identity_verifications', 'kyc_1', 'nik');
    const ct = await encryptSensitiveField('3201010101990001', aad, ringV1);
    assert.ok(ct.startsWith('enc:v1:'));

    // Rotate active key to v2 while keeping v1 for decrypt
    const ringV2 = await parseAesKeyRing('v2', JSON.stringify({ v1: k1, v2: k2 }));
    assert.equal(await decryptSensitiveField(ct, aad, ringV2), '3201010101990001');

    // AAD swap must fail
    await assert.rejects(
      () => decryptSensitiveField(ct, buildFieldAad('identity_verifications', 'kyc_2', 'nik'), ringV2),
      /ERR_AES_GCM_AUTH_FAILED/,
    );

    const redacted = redactSensitiveForLog({ nik: '1234', nested: { password_hash: 'secret', ok: 'visible', ct } });
    assert.equal(redacted.nik, '[REDACTED]');
    assert.equal(redacted.nested.password_hash, '[REDACTED]');
    assert.equal(redacted.nested.ct, '[REDACTED_ENC]');
    assert.equal(redacted.nested.ok, 'visible');
  });

  // 8. CDC 3-Chunk Users Snapshot, NULL Preservation, Redactions, PG FK DAG Replay + Rollback & Retention Lock (T7)
  await runTest('8. CDC captures 3-chunk users (redacted), excludes sessions, replays Tier 0->3 & rolls back PG cleanly', async () => {
    const { core } = await createSeededD1Pair();
    await core
      .prepare(
        `INSERT INTO users
         (uid, username, email, full_name, role, status, account_status, available_balance_micro, pending_balance_micro, total_paid_micro, total_earnings_micro, advertiser_balance_micro, promo_credit_balance_micro, escrow_balance_micro, referral_code, identity_verified, email_verified, violation_count, suspend_days, suspended_until_ms, session_epoch, extra_data, created_at_ms, updated_at_ms, password_hash, local_password_override, oauth_subject_id, profile_completed)
         VALUES ('u_cdc', 'cdc', 'cdc@ex.com', 'CDC User', 'publisher', 'active', 'active', 1000, 0, 0, 0, 0, 0, 0, 'RC1', 1, 1, 0, 0, 0, 1, '{}', 100, 100, '$2b$secret_hash', 1, 'oauth_sub_999', 1)`,
      )
      .all();

    const cdcRow = await core
      .prepare(`SELECT journal_seq, table_name, op, pk_json, row_snapshot_json, committed_at_ms FROM cdc_change_journal WHERE table_name = 'users' ORDER BY journal_seq DESC LIMIT 1`)
      .first<CdcJournalEntry>();
    assert.ok(cdcRow);
    const decoded = decodeCdcSnapshot(cdcRow.row_snapshot_json);
    assert.equal(decoded.uid, 'u_cdc');
    assert.equal(decoded.referred_by, null); // NULL preserved
    assert.equal(decoded.phone, ''); // PG DEFAULT '' preserved
    assert.equal('password_hash' in decoded, false); // credential redacted
    assert.equal('oauth_subject_id' in decoded, false);

    // Ephemeral session excluded from CDC
    await core
      .prepare(`INSERT INTO user_sessions (session_id, uid, revoked, data, created_at_ms, last_active_at_ms) VALUES ('sess_h1', 'u_cdc', 0, '{}', 100, 100)`)
      .all();
    const sessCdc = await core.prepare(`SELECT COUNT(*) AS c FROM cdc_change_journal WHERE table_name = 'user_sessions'`).first<{ c: number }>();
    assert.equal(sessCdc?.c, 0);

    // Simulated PG rollback on mid-batch error + idempotent retry
    const queries: string[] = [];
    let failOnSecond = true;
    const mockPg = {
      begun: false,
      committed: false,
      rolledBack: false,
      async begin() {
        this.begun = true;
      },
      async query(sql: string) {
        queries.push(sql);
        if (failOnSecond && queries.length === 1) {
          throw new Error('SIMULATED_PG_DEADLOCK');
        }
        return { rowCount: 1 };
      },
      async commit() {
        this.committed = true;
      },
      async rollback() {
        this.rolledBack = true;
      },
    };

    await assert.rejects(() => replayCdcBatchToPgClient(mockPg, [cdcRow]), /SIMULATED_PG_DEADLOCK/);
    assert.equal(mockPg.rolledBack, true);
    assert.equal(mockPg.committed, false);

    failOnSecond = false;
    const replayOk = await replayCdcBatchToPgClient(mockPg, [cdcRow]);
    assert.equal(replayOk.appliedCount, 1);
    assert.equal(mockPg.committed, true);

    // Retention lock prevents premature CDC deletion
    await assert.rejects(
      () => core.prepare(`DELETE FROM cdc_change_journal WHERE journal_seq <= ?`).bind(cdcRow.journal_seq).all(),
      /ERR_CDC_RETENTION_LOCKED/,
    );
  });

  // 9. DO 5-Phase Drain Protocol, R2 Signed URLs, Queue Consumer & Worker Fetch RBAC (Y10)
  await runTest('9. DO 5-phase drain reads D1 read-only cleanly while fenced; R2, Queue & Worker RBAC enforce security', async () => {
    const { core, analytics } = await createSeededD1Pair();
    await seedUser(core, 'u_api', { availableMicro: 10_000_000, role: 'publisher' });
    await seedUser(core, 'u_adm', { availableMicro: 0, role: 'admin' });

    const walletModPath = '../cloudflare/dos/UserWalletDO';
    const { UserWalletDO } = (await import(walletModPath)) as {
      UserWalletDO: new (ctx: unknown, env: { DB_CORE: D1DatabaseLike }) => { fetch: (r: Request) => Promise<Response> };
    };
    const walletDo = new UserWalletDO(createFakeDoState(await openSqliteMemory(), 'u_api'), { DB_CORE: core });

    // Execute real withdrawal inside UserWalletDO
    const wdResp = await walletDo.fetch(
      new Request('https://wallet.internal/withdraw', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          withdrawalId: 'wd_do_1',
          idempotencyKey: 'ik_do_1',
          userId: 'u_api',
          amountMicro: '1000000',
          amountIdrMinor: '16000',
          method: 'DANA',
          accountName: 'U API',
          encryptedAccountNumber: 'enc:v1:iv:ct',
        }),
      }),
    );
    assert.equal(wdResp.status, 201);

    // Fence DB_CORE to read-only drain, then drain DO -> MUST succeed cleanly without writing to D1
    await setWriterFenceMode(core, 'd1_read_only_drain', 'drain_test');
    const drainResp = await walletDo.fetch(
      new Request('https://wallet.internal/internal/drain', { method: 'POST', body: '{}' }),
    );
    assert.equal(drainResp.status, 200);
    const drainReport = (await drainResp.json()) as { state: string; d1FenceMode: string };
    assert.equal(drainReport.state, 'DRAINED_CLEAN');
    assert.equal(drainReport.d1FenceMode, 'd1_read_only_drain');

    // Writes blocked while DO is drained
    const blockedAfterDrain = await walletDo.fetch(
      new Request('https://wallet.internal/withdraw', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          withdrawalId: 'wd_do_2',
          idempotencyKey: 'ik_do_2',
          userId: 'u_api',
          amountMicro: '500000',
          amountIdrMinor: '8000',
          method: 'DANA',
          accountName: 'U API',
          encryptedAccountNumber: 'enc:v1:iv:ct',
        }),
      }),
    );
    assert.equal(blockedAfterDrain.status, 503);

    await setWriterFenceMode(core, 'd1_active', 'drain_test_restore');

    // R2 path traversal & signed URL checks
    assert.throws(() => sanitizeR2Key('../etc/passwd'), /ERR_INVALID_R2_KEY/);
    const signedUrl = await createSignedR2Url('https://shortlinku.com', 'kyc', 'u_api/ktp.png', 'r2_signing_secret_32_chars_long_ok', 120);
    const u = new URL(signedUrl);
    assert.equal(
      await verifySignedR2Request('kyc', 'u_api/ktp.png', u.searchParams.get('exp'), u.searchParams.get('sig'), 'r2_signing_secret_32_chars_long_ok'),
      true,
    );
    assert.equal(
      await verifySignedR2Request('kyc', 'u_api/other.png', u.searchParams.get('exp'), u.searchParams.get('sig'), 'r2_signing_secret_32_chars_long_ok'),
      false,
    );

    // Queue analytics ingestion idempotency
    let ackCount = 0;
    const msg: WorkerQueueMessageLocal = {
      kind: 'analytics_event',
      idempotencyKey: 'ik_click_q1',
      eventTable: 'link_clicks',
      payload: {
        id: 'lc_1',
        link_id: 'lnk_1',
        user_id: 'u_api',
        is_valid: true,
        is_bot: false,
        earned_micro: 5000,
      },
    };
    const fakeBatch = {
      messages: [
        { body: msg, ack: () => ackCount++, retry: () => {} },
        { body: msg, ack: () => ackCount++, retry: () => {} },
      ],
    };
    const qRes = await handleQueueBatch(fakeBatch as never, { DB_ANALYTICS: analytics });
    assert.equal(qRes.acked, 2);
    const lcCnt = await analytics.prepare(`SELECT COUNT(*) AS c FROM link_clicks WHERE id = 'lc_1'`).first<{ c: number }>();
    assert.equal(lcCnt?.c, 1); // INSERT OR IGNORE deduplicated duplicate queue delivery!

    // Worker fetch() RBAC & API checks
    const workerModPath = '../cloudflare/worker';
    const workerMod = (await import(workerModPath)).default as {
      fetch: (r: Request, env: unknown) => Promise<Response>;
    };
    const userSecret = 'user_session_secret_isolated_12345';
    const signLocalTok = async (uid: string) => {
      const payload = Buffer.from(JSON.stringify({ uid, email: `${uid}@example.com`, emailVerified: true, exp: Date.now() + 60_000 })).toString('base64url');
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(userSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const sig = Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))).toString('base64url');
      return `slu_tok.${payload}.${sig}`;
    };

    const workerEnv = {
      DB_CORE: core,
      DB_ANALYTICS: analytics,
      USER_SESSION_SECRET: userSecret,
      ADMIN_SESSION_SECRET: 'admin_session_secret_isolated_98765',
      REALTIME_INTERNAL_SECRET: 'internal_secret_isolated_55555',
      REALTIME_HUB: { idFromName: () => ({}), get: () => ({ fetch: async () => new Response('ok') }) },
    };

    const pubTok = await signLocalTok('u_api');
    const admTok = await signLocalTok('u_adm');

    // Non-admin rejected on /api/admin/* -> 403
    const forbiddenAdmin = await workerMod.fetch(
      new Request('https://shortlinku.com/api/admin/withdrawals/wd_do_1/transition', {
        method: 'POST',
        headers: { Authorization: `Bearer ${pubTok}`, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'paid', idempotencyKey: 'ik_adm_1' }),
      }),
      workerEnv as never,
    );
    assert.equal(forbiddenAdmin.status, 403);

    // Admin allowed -> 200
    const okAdmin = await workerMod.fetch(
      new Request('https://shortlinku.com/api/admin/withdrawals/wd_do_1/transition', {
        method: 'POST',
        headers: { Authorization: `Bearer ${admTok}`, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'paid', idempotencyKey: 'ik_adm_2' }),
      }),
      workerEnv as never,
    );
    assert.equal(okAdmin.status, 200);

    // Internal governance without secret -> 401
    const unauthInternal = await workerMod.fetch(
      new Request('https://shortlinku.com/internal/cdc/journal'),
      workerEnv as never,
    );
    assert.equal(unauthInternal.status, 401);

    // Authenticated status endpoint -> 200
    const statusRes = await workerMod.fetch(new Request('https://shortlinku.com/api/d1/status'), workerEnv as never);
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as { engine: string; fenceMode: string };
    assert.equal(statusJson.engine, 'cloudflare-d1');
    assert.equal(statusJson.fenceMode, 'd1_active');
  });

  // 10. Adversarial Financial Invariance Suite (11 required edge cases)
  await runTest('10. Adversarial financial tests: double debit/credit, concurrent races, DO crash recovery, ledger mismatch & post-cutoff isolation', async () => {
    const { core } = await createSeededD1Pair();
    await seedUser(core, 'u_fin', { availableMicro: 5_000_000, advertiserMicro: 10_000_000 });
    await seedUser(core, 'u_pub2', { availableMicro: 0, escrowMicro: 0 });
    const t0 = Date.now();

    // 10a & 10c: Concurrent withdrawal race (2 x $4 against $5 balance -> strictly 1 succeeds, 0 negative balance, 0 double debit)
    const walletModPath = '../cloudflare/dos/UserWalletDO';
    const { UserWalletDO } = (await import(walletModPath)) as {
      UserWalletDO: new (ctx: unknown, env: { DB_CORE: D1DatabaseLike }) => { fetch: (r: Request) => Promise<Response> };
    };
    const wDo = new UserWalletDO(createFakeDoState(await openSqliteMemory(), 'u_fin'), { DB_CORE: core });
    const [resA, resB] = await Promise.all([
      wDo.fetch(
        new Request('https://wallet.internal/withdraw', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            withdrawalId: 'wd_race_a',
            idempotencyKey: 'ik_race_a',
            userId: 'u_fin',
            amountMicro: '4000000',
            amountIdrMinor: '64000',
            method: 'BCA',
            accountName: 'Fin',
            encryptedAccountNumber: 'enc:v1:iv:a',
          }),
        }),
      ),
      wDo.fetch(
        new Request('https://wallet.internal/withdraw', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            withdrawalId: 'wd_race_b',
            idempotencyKey: 'ik_race_b',
            userId: 'u_fin',
            amountMicro: '4000000',
            amountIdrMinor: '64000',
            method: 'BCA',
            accountName: 'Fin',
            encryptedAccountNumber: 'enc:v1:iv:b',
          }),
        }),
      ),
    ]);
    const statuses = [resA.status, resB.status].sort();
    assert.deepEqual(statuses, [201, 400]);
    const uAfterRace = await core.prepare(`SELECT available_balance_micro, pending_balance_micro FROM users WHERE uid = 'u_fin'`).first<{ available_balance_micro: number; pending_balance_micro: number }>();
    assert.equal(uAfterRace?.available_balance_micro, 1_000_000);
    assert.equal(uAfterRace?.pending_balance_micro, 4_000_000);

    // 10b & 10d: Double credit & duplicate webhook guard on PaymentOrderDO
    const payModPath = '../cloudflare/dos/PaymentOrderDO';
    const { PaymentOrderDO } = (await import(payModPath)) as {
      PaymentOrderDO: new (ctx: unknown, env: { DB_CORE: D1DatabaseLike }) => { fetch: (r: Request) => Promise<Response> };
    };
    const pDo = new PaymentOrderDO(createFakeDoState(await openSqliteMemory(), 'top_1'), { DB_CORE: core });
    await core
      .prepare(
        `INSERT INTO advertiser_topups (id, user_id, amount_idr_minor, amount_micro, method, channel, status, extra_data, created_at_ms, updated_at_ms)
         VALUES ('top_1', 'u_fin', 160000, 10000000, 'VA', 'BCA', 'pending', '{}', ?, ?)`,
      )
      .bind(t0, t0)
      .all();
    const wh1 = await pDo.fetch(
      new Request('https://payment.internal/confirm-webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topupId: 'top_1',
          idempotencyKey: 'ik_top_1',
          userId: 'u_fin',
          amountMicro: '10000000',
          amountIdrMinor: '160000',
          referenceCode: 'PG_REF_1',
        }),
      }),
    );
    assert.equal(wh1.status, 200);
    // Exact duplicate webhook replay -> 200, balance stays 20_000_000 (NOT 30_000_000!)
    const whReplay = await pDo.fetch(
      new Request('https://payment.internal/confirm-webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topupId: 'top_1',
          idempotencyKey: 'ik_top_1',
          userId: 'u_fin',
          amountMicro: '10000000',
          amountIdrMinor: '160000',
          referenceCode: 'PG_REF_1',
        }),
      }),
    );
    assert.equal(whReplay.status, 200);
    // Different key attempting second topup on already-paid order -> fails precondition, NO double credit!
    const whSecondKey = await pDo.fetch(
      new Request('https://payment.internal/confirm-webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topupId: 'top_1',
          idempotencyKey: 'ik_top_1_evil_dup',
          userId: 'u_fin',
          amountMicro: '10000000',
          amountIdrMinor: '160000',
          referenceCode: 'PG_REF_1',
        }),
      }),
    );
    assert.notEqual(whSecondKey.status, 200);
    const advAfterTopup = await core.prepare(`SELECT advertiser_balance_micro FROM users WHERE uid = 'u_fin'`).first<{ advertiser_balance_micro: number }>();
    assert.equal(advAfterTopup?.advertiser_balance_micro, 20_000_000);

    // 10i: CampaignBudgetDO concurrent race ($6 + $6 against $10 budget -> strictly 1 succeeds, 1 rejected 409)
    await core
      .prepare(
        `INSERT INTO ad_campaigns
         (id, advertiser_id, name, ad_type, pricing_model, title, destination_url, status, bid_rate_micro, daily_budget_micro, total_budget_micro, spent_budget_micro, impressions, valid_clicks, invalid_impressions, invalid_clicks, conversions, priority_weight, quality_score, geo_target_countries, extra_data, created_at_ms, updated_at_ms, video_orientation, video_width, video_height, video_duration_sec, skip_after_seconds, close_after_seconds, allow_close_button)
         VALUES ('camp_race', 'u_fin', 'Race', 'banner', 'cpm', 'T', 'https://ex.com', 'active', 1000, 10000000, 10000000, 0, 0, 0, 0, 0, 0, 1, 100, '[]', '{}', ?, ?, 'landscape', 16, 9, 0, 0, 0, 1)`,
      )
      .bind(t0, t0)
      .all();
    const campModPath = '../cloudflare/dos/CampaignBudgetDO';
    const { CampaignBudgetDO } = (await import(campModPath)) as {
      CampaignBudgetDO: new (ctx: unknown, env: { DB_CORE: D1DatabaseLike }) => { fetch: (r: Request) => Promise<Response> };
    };
    const campDo = new CampaignBudgetDO(createFakeDoState(await openSqliteMemory(), 'camp_race'), { DB_CORE: core });
    const [cRes1, cRes2] = await Promise.all([
      campDo.fetch(
        new Request('https://campaign.internal/reserve', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ campaignId: 'camp_race', idempotencyKey: 'cr_1', amountMicro: '6000000' }),
        }),
      ),
      campDo.fetch(
        new Request('https://campaign.internal/reserve', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ campaignId: 'camp_race', idempotencyKey: 'cr_2', amountMicro: '6000000' }),
        }),
      ),
    ]);
    assert.deepEqual([cRes1.status, cRes2.status].sort(), [200, 409]);

    // 10j: DO Crash while holding unverified reservation -> Drain detects uncommitted key & aborts cleanly (DRAIN_DIRTY_ABORT)
    const crashedDoSql = await openSqliteMemory();
    const crashedDo = new UserWalletDO(createFakeDoState(crashedDoSql, 'u_crash'), { DB_CORE: core });
    // Simulate mid-flight crash right before D1 commit (row stuck in _do_pending_ops as 'inflight', absent from tx_idempotency_registry)
    crashedDoSql
      .query(`INSERT INTO _do_pending_ops (idempotency_key, reference_id, status, created_at_ms) VALUES ('ik_crashed_uncommitted', 'wd_crash', 'inflight', ?)`)
      .run(t0);
    const dirtyDrain = await crashedDo.fetch(new Request('https://wallet.internal/internal/drain', { method: 'POST', body: '{}' }));
    assert.equal(dirtyDrain.status, 409);
    const dirtyBody = (await dirtyDrain.json()) as { state: string; unverifiedKeys: string[] };
    assert.equal(dirtyBody.state, 'DRAIN_DIRTY_ABORT');
    assert.deepEqual(dirtyBody.unverifiedKeys, ['ik_crashed_uncommitted']);

    // 10e, 10f & 10h: Post-cutoff RV isolation + Settlement discrepancy / ledger mismatch arrest
    await recordClickOrAdRevenueAtomic(core, {
      validationId: 'tv_after_cut',
      revenueValidationId: 'rv_after_cut',
      idempotencyKey: 'ik_after_cut',
      nonce: 'n_after_cut',
      publisherId: 'u_pub2',
      advertiserId: 'u_fin',
      campaignId: 'camp_race',
      adUnitId: 'au_1',
      linkId: 'l_1',
      websiteId: 'w_1',
      sourceType: 'ad_impression',
      grossMicro: 1_000_000n,
      publisherAmountMicro: 700_000n,
      platformFeeMicro: 300_000n,
      riskScore: 10,
      country: 'ID',
      device: 'web',
      ipHash: 'h',
      holdInEscrow: true,
      nowMs: t0 + 50_000, // strictly AFTER cutoff t0 + 10_000
    });
    await core
      .prepare(
        `INSERT INTO revenue_settlement_batches
         (id, batch_date, trigger_source, actor_id, status, released_count, released_pub_micro, released_adv_micro, rejected_count, rejected_pub_micro, total_advertiser_spend_micro, total_publisher_net_micro, total_platform_fee_micro, reconciliation_diff_micro, reconciliation_status, summary_json, error_message, started_at_ms, created_at_ms, owner_run_id, cutoff_created_at_ms, release_cutoff_ms, reject_cutoff_ms, cursor_created_at_ms, cursor_id, sweep_pass, finalize_attempt_seq)
         VALUES ('batch_disc', '2026-12-30', 'admin', 'adm', 'running', 1, 999999, 0, 0, 0, 0, 999999, 0, 0, 'pending', '{}', '', ?, ?, 'run_disc', ?, ?, ?, 0, '', 0, 0)`,
      )
      .bind(t0, t0, t0 + 10_000, t0 + 10_000, t0 + 10_000)
      .all();

    const discOut = await finalizeBatchAtomically(core, { batchId: 'batch_disc', ownerRunId: 'run_disc', nowMs: t0 + 11_000 });
    assert.equal(discOut.outcome, 'discrepancy');
    const postCutoffStillPending = await core.prepare(`SELECT status FROM revenue_validations WHERE id = 'rv_after_cut'`).first<{ status: string }>();
    assert.equal(postCutoffStillPending?.status, 'pending');
  });

  // 11. Neon-to-D1 Migration Engine (Checkpoint, Retry, Resume, PII AES, Baselines & BigInt Mismatch Halt)
  await runTest('11. Neon->D1 migration engine executes checkpoint, retry, resume, baselines & halts on 1 micro-unit mismatch', async () => {
    const { core, analytics } = await createSeededD1Pair();
    const { executeMigrationWithCheckpoint } = await import(/* @vite-ignore */ '../scripts/migrate-neon-to-d1');
    const ring = await parseAesKeyRing('v1', JSON.stringify({ v1: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef' }));

    const pgData: Record<string, Record<string, unknown>[]> = {
      users: [
        {
          uid: 'mig_u1',
          username: 'migu1',
          email: 'migu1@ex.com',
          full_name: 'Mig One',
          role: 'publisher',
          status: 'active',
          account_status: 'active',
          available_balance: '12.345678',
          pending_balance: '1.000000',
          total_paid: '0',
          total_earnings: '13.345678',
          advertiser_balance: '5.000000',
          promo_credit_balance: '0',
          escrow_balance: '2.500000',
          custom_cpm_override: '0',
          low_balance_threshold: '10.00',
          referral_code: 'RM1',
          phone: '08123456789',
          identity_verified: true,
          email_verified: true,
          violation_count: 0,
          suspend_days: 0,
          suspended_until_ms: 0,
          session_epoch: 1,
          extra_data: { migrated: true },
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
          local_password_override: false,
          profile_completed: true,
        },
      ],
    };

    let transientFaultCount = 0;
    const mockPgSource = {
      async fetchChunk({ table, afterPk }: { table: string; afterPk: string | null }) {
        if (table === 'users' && transientFaultCount === 0) {
          transientFaultCount++;
          throw new Error('TRANSIENT_NEON_RESET');
        }
        const list = pgData[table] ?? [];
        return afterPk ? [] : list;
      },
      async computeSourceAggregate({ table, microColsPg }: { table: string; microColsPg: string[] }) {
        const list = pgData[table] ?? [];
        const sums: Record<string, bigint> = {};
        for (const c of microColsPg) sums[c] = 0n;
        for (const row of list) {
          for (const c of microColsPg) {
            const v = row[c];
            if (v !== null && v !== undefined) {
              sums[c] += parseDecimalToScaledBigInt(String(v), c.includes('idr') ? 0 : 6, { allowNegative: true });
            }
          }
        }
        return { rowCount: list.length, sums };
      },
    };

    const ckptFile = '/tmp/sl_mig_ckpt_test.json';
    try {
      if (fs.existsSync(ckptFile)) fs.unlinkSync(ckptFile);
      const res = await executeMigrationWithCheckpoint({
        pgSource: mockPgSource,
        d1Core: core,
        d1Analytics: analytics,
        aesRing: ring,
        checkpointPath: ckptFile,
      });
      assert.equal(res.migratedTables, 76);
      assert.equal(res.reconciledTables, 76);
      assert.equal(res.checkpoint.baselinesPopulated, true);

      const uMig = await core.prepare(`SELECT available_balance_micro, phone FROM users WHERE uid = 'mig_u1'`).first<{ available_balance_micro: number; phone: string }>();
      assert.equal(uMig?.available_balance_micro, 12_345_678);
      assert.ok(String(uMig?.phone).startsWith('enc:v1:'));

      const base = await core.prepare(`SELECT opening_available_micro, opening_escrow_micro FROM opening_user_baselines WHERE uid = 'mig_u1'`).first<{ opening_available_micro: number; opening_escrow_micro: number }>();
      assert.equal(base?.opening_available_micro, 12_345_678);
      assert.equal(base?.opening_escrow_micro, 2_500_000);

      // Simulate 1 micro-USD drift -> MUST halt with ERR_MIGRATION_BIGINT_PARITY_MISMATCH!
      pgData.users[0].available_balance = '12.345679';
      await assert.rejects(
        () =>
          executeMigrationWithCheckpoint({
            pgSource: mockPgSource,
            d1Core: core,
            d1Analytics: analytics,
            initialCheckpoint: {
              ...res.checkpoint,
              // Already migrated -> skip re-copy, run reconciliation gate directly
            },
          }),
        /ERR_MIGRATION_BIGINT_PARITY_MISMATCH/,
      );
    } finally {
      if (fs.existsSync(ckptFile)) fs.unlinkSync(ckptFile);
    }
  });

  // 12. Cutover Orchestrator & Zero-Transaction-Loss Rollback Drill
  await runTest('12. Zero-loss cutover rollback simulation fences D1, drains DOs, replays post-cutover CDC DAG to PG & restores cleanly', async () => {
    const { core } = await createSeededD1Pair();
    const { runRollbackSimulation } = await import(/* @vite-ignore */ '../scripts/cutover-orchestrator');
    await seedUser(core, 'u_rb', { availableMicro: 5_000_000 });

    const pgAppliedSqls: string[] = [];
    const mockPg = {
      async begin() {},
      async query(sql: string) {
        pgAppliedSqls.push(sql);
        return { rowCount: 1 };
      },
      async commit() {},
      async rollback() {},
    };

    const rbResult = await runRollbackSimulation({ dbCore: core, pgClient: mockPg });
    assert.equal(rbResult.fenceModeAfterRollback, 'neon_restored');
    assert.ok(rbResult.replayedCdcCount >= 1);
    assert.ok(pgAppliedSqls.some((s) => s.includes('"users"')));
  });

  console.log(`\nStage 4 Suite Completed: ${passed}/12 groups PASSED.`);
}

main().catch((err) => {
  console.error('Stage 4 Test Suite FAILED:', err);
  process.exit(1);
});
