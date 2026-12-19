/**
 * Automated Verification Suite for Publisher Appeal Approval, Held Funds Refund & Traffic Quality Score Recovery
 * Covers BOTH Shortlink Monetization & Website Monetization across Tests A – G,
 * plus optional non-destructive live Vercel Preview checks when PREVIEW_BASE_URL is supplied.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import express, { type Request } from 'express';
import {
  clearAntiFraudEngineCachesForTest,
  ensureAntiFraudStoreState,
} from '../server/antiFraudEngine.ts';
import { attachAdNetworkExtension } from '../server/adNetworkExtension.ts';
import { attachAntiFraudExtension } from '../server/antiFraudExtension.ts';

interface InMemoryTables {
  users: Map<string, any>;
  fraud_alerts: Map<string, any>;
  traffic_appeals: Map<string, any>;
  revenue_validations: Map<string, any>;
  wallet_ledger: Map<string, any>;
  publisher_traffic_quality: Map<string, any>;
  fraud_audit_logs: any[];
  fraud_events: Map<string, any>;
  notifications: Map<string, any>;
  traffic_validations: any[];
  impression_validations: any[];
  click_validations: any[];
}

function cloneState(s: InMemoryTables): InMemoryTables {
  return {
    users: new Map(Array.from(s.users.entries()).map(([k, v]) => [k, structuredClone(v)])),
    fraud_alerts: new Map(Array.from(s.fraud_alerts.entries()).map(([k, v]) => [k, structuredClone(v)])),
    traffic_appeals: new Map(Array.from(s.traffic_appeals.entries()).map(([k, v]) => [k, structuredClone(v)])),
    revenue_validations: new Map(Array.from(s.revenue_validations.entries()).map(([k, v]) => [k, structuredClone(v)])),
    wallet_ledger: new Map(Array.from(s.wallet_ledger.entries()).map(([k, v]) => [k, structuredClone(v)])),
    publisher_traffic_quality: new Map(
      Array.from(s.publisher_traffic_quality.entries()).map(([k, v]) => [k, structuredClone(v)])
    ),
    fraud_audit_logs: structuredClone(s.fraud_audit_logs),
    fraud_events: new Map(Array.from(s.fraud_events.entries()).map(([k, v]) => [k, structuredClone(v)])),
    notifications: new Map(Array.from(s.notifications.entries()).map(([k, v]) => [k, structuredClone(v)])),
    traffic_validations: structuredClone(s.traffic_validations),
    impression_validations: structuredClone(s.impression_validations),
    click_validations: structuredClone(s.click_validations),
  };
}

function createAcidTestPgDb(dbState: InMemoryTables) {
  let injectFailureOnOperation: string | null = null;
  let txChain = Promise.resolve();

  const runSqlAgainst = async (target: InMemoryTables, sql: string, params: any[] = []): Promise<{ rows: any[]; rowCount: number }> => {
    const q = sql.replace(/\s+/g, ' ').trim();
    const qLow = q.toLowerCase();

    if (injectFailureOnOperation && qLow.includes(injectFailureOnOperation.toLowerCase())) {
      const err: any = new Error(`Simulated DB write failure on ${injectFailureOnOperation}`);
      err.code = '40001';
      throw err;
    }

    // 1. traffic_appeals queries
    if (qLow.includes('from traffic_appeals') && qLow.includes("where status = 'approved'")) {
      const rows = Array.from(target.traffic_appeals.values()).filter((a) => a.status === 'approved');
      return { rows, rowCount: rows.length };
    }
    if (qLow.startsWith('select id, user_id, status, fraud_alert_id, monetization_source')) {
      const row = target.traffic_appeals.get(String(params[0]));
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (qLow.includes('from traffic_appeals') && qLow.includes("status in ('pending', 'approved')")) {
      const alertId = String(params[0]);
      const rows = Array.from(target.traffic_appeals.values()).filter(
        (a) => (a.fraud_alert_id === alertId || a.data?.fraudAlertId === alertId) && (a.status === 'pending' || a.status === 'approved')
      );
      return { rows, rowCount: rows.length };
    }
    if (qLow.includes('from traffic_appeals ta')) {
      const rows = Array.from(target.traffic_appeals.values()).map((a) => {
        const u = target.users.get(a.user_id);
        return { ...a, db_username: u?.username, db_full_name: u?.full_name };
      });
      return { rows, rowCount: rows.length };
    }
    if (qLow.includes("from traffic_appeals where user_id = $1 and status = 'approved' and id <> $2")) {
      const uid = String(params[0]);
      const excludeId = String(params[1]);
      const rows = Array.from(target.traffic_appeals.values()).filter(
        (a) => a.user_id === uid && a.status === 'approved' && a.id !== excludeId
      );
      return { rows, rowCount: rows.length };
    }
    if (qLow.includes('from traffic_appeals where user_id = $1')) {
      const uid = String(params[0]);
      const rows = Array.from(target.traffic_appeals.values()).filter((a) => a.user_id === uid);
      return { rows, rowCount: rows.length };
    }
    if (qLow.startsWith('insert into traffic_appeals')) {
      const rec = {
        id: String(params[0]),
        user_id: String(params[1]),
        status: String(params[2]),
        fraud_alert_id: String(params[3] || ''),
        idempotency_key: String(params[4] || ''),
        monetization_source: String(params[5] || 'website'),
        revenue_validation_id: String(params[6] || ''),
        refunded_usd: 0,
        score_before: null,
        score_after: null,
        score_delta: 0,
        data: JSON.parse(String(params[7])),
        created_at: params[8],
        updated_at: params[9],
      };
      target.traffic_appeals.set(rec.id, rec);
      return { rows: [rec], rowCount: 1 };
    }
    if (qLow.startsWith('update traffic_appeals set status = \'approved\'')) {
      const row = target.traffic_appeals.get(String(params[0]));
      if (!row) return { rows: [], rowCount: 0 };
      row.status = 'approved';
      row.monetization_source = String(params[1]);
      row.revenue_validation_id = String(params[2] || '');
      row.refunded_usd = Number(params[3]);
      row.score_before = params[4];
      row.score_after = params[5];
      row.score_delta = Number(params[6]);
      row.data = JSON.parse(String(params[7]));
      row.updated_at = params[8];
      return { rows: [row], rowCount: 1 };
    }
    if (qLow.startsWith('update traffic_appeals set status = \'rejected\'')) {
      const row = target.traffic_appeals.get(String(params[0]));
      if (!row) return { rows: [], rowCount: 0 };
      row.status = 'rejected';
      row.monetization_source = String(params[1]);
      row.revenue_validation_id = String(params[2] || '');
      row.refunded_usd = 0;
      row.score_before = params[3];
      row.score_after = params[3];
      row.score_delta = 0;
      row.data = JSON.parse(String(params[4]));
      row.updated_at = params[5];
      return { rows: [row], rowCount: 1 };
    }

    // 2. fraud_alerts queries
    if (qLow.includes('from fraud_alerts where id = $1')) {
      const row = target.fraud_alerts.get(String(params[0]));
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (qLow.includes('from fraud_alerts where revenue_validation_id = $1 and target_user_id = $2')) {
      const revId = String(params[0]);
      const uid = String(params[1]);
      const rows = Array.from(target.fraud_alerts.values()).filter(
        (f) => String(f.revenue_validation_id || f.data?.revenueValidationId || '') === revId && f.target_user_id === uid
      );
      return { rows: rows.slice(0, 1), rowCount: Math.min(1, rows.length) };
    }
    if (qLow.includes('from fraud_alerts where target_user_id = $1')) {
      const uid = String(params[0]);
      const rows = Array.from(target.fraud_alerts.values()).filter((f) => f.target_user_id === uid);
      return { rows, rowCount: rows.length };
    }
    if (qLow.includes('from fraud_alerts order by created_at desc')) {
      const rows = Array.from(target.fraud_alerts.values());
      return { rows, rowCount: rows.length };
    }
    if (qLow.startsWith('update fraud_alerts set status =')) {
      const row = target.fraud_alerts.get(String(params[0]));
      if (!row) return { rows: [], rowCount: 0 };
      if (qLow.includes('set status = $2')) {
        row.status = String(params[1]);
        row.monetization_source = String(params[2]);
        row.revenue_validation_id = String(params[3] || '');
        row.held_amount_usd = Number(params[4]);
        row.data = JSON.parse(String(params[5]));
        row.updated_at = params[6];
      } else {
        const statusMatch = qLow.match(/set status = '([a-z_]+)'/);
        row.status = statusMatch ? statusMatch[1] : row.status;
        row.monetization_source = String(params[1]);
        row.revenue_validation_id = String(params[2] || '');
        row.held_amount_usd = Number(params[3]);
        row.data = JSON.parse(String(params[4]));
        row.updated_at = params[5];
      }
      return { rows: [row], rowCount: 1 };
    }

    // 3. users queries
    if (qLow.startsWith('select * from users where uid = $1')) {
      const u = target.users.get(String(params[0]));
      return { rows: u ? [u] : [], rowCount: u ? 1 : 0 };
    }
    if (qLow.startsWith('select available_balance, escrow_balance from users where uid = $1')) {
      const u = target.users.get(String(params[0]));
      return { rows: u ? [{ available_balance: u.available_balance, escrow_balance: u.escrow_balance }] : [], rowCount: u ? 1 : 0 };
    }
    if (qLow.startsWith('select username, full_name from users where uid = $1')) {
      const u = target.users.get(String(params[0]));
      return { rows: u ? [{ username: u.username, full_name: u.full_name }] : [], rowCount: u ? 1 : 0 };
    }
    if (qLow.startsWith('update users set available_balance =')) {
      const u = target.users.get(String(params[0]));
      if (!u) return { rows: [], rowCount: 0 };
      u.available_balance = Number((Number(u.available_balance) + Number(params[1])).toFixed(6));
      u.total_earnings = Number((Number(u.total_earnings) + Number(params[1])).toFixed(6));
      u.escrow_balance = Number(Number(params[2]).toFixed(6));
      u.updated_at = params[3];
      return { rows: [u], rowCount: 1 };
    }
    if (qLow.startsWith('update users set advertiser_balance =')) {
      const u = target.users.get(String(params[0]));
      if (!u) return { rows: [], rowCount: 0 };
      u.advertiser_balance = Number(Number(params[1]).toFixed(6));
      u.promo_credit_balance = Number(Number(params[2]).toFixed(6));
      u.updated_at = params[3];
      return { rows: [u], rowCount: 1 };
    }
    if (qLow.startsWith('update users set escrow_balance =')) {
      const u = target.users.get(String(params[0]));
      if (!u) return { rows: [], rowCount: 0 };
      u.escrow_balance = Number(Number(params[1]).toFixed(6));
      u.updated_at = params[2];
      return { rows: [u], rowCount: 1 };
    }

    // 4. revenue_validations queries
    if (qLow.includes('from revenue_validations where id = $1 and publisher_id = $2')) {
      const rv = target.revenue_validations.get(String(params[0]));
      return { rows: rv && rv.publisher_id === String(params[1]) ? [rv] : [], rowCount: rv && rv.publisher_id === String(params[1]) ? 1 : 0 };
    }
    if (qLow.includes('select coalesce(sum(publisher_amount_usd), 0) as pending_sum from revenue_validations')) {
      const uid = String(params[0]);
      const sum = Array.from(target.revenue_validations.values())
        .filter((r) => r.publisher_id === uid && (r.status === 'pending_validation' || r.status === 'under_review'))
        .reduce((s, r) => s + Number(r.publisher_amount_usd || 0), 0);
      return { rows: [{ pending_sum: Number(sum.toFixed(6)) }], rowCount: 1 };
    }
    if (qLow.includes('from revenue_validations where publisher_id = $1 and status in')) {
      const uid = String(params[0]);
      const srcTypes: string[] = Array.isArray(params[1]) ? params[1] : [];
      const rows = Array.from(target.revenue_validations.values()).filter(
        (r) =>
          r.publisher_id === uid &&
          (r.status === 'pending_validation' || r.status === 'under_review') &&
          (srcTypes.length === 0 || srcTypes.includes(r.source_type))
      );
      return { rows, rowCount: rows.length };
    }
    if (qLow.includes('from revenue_validations where publisher_id = $1 order by created_at desc')) {
      const uid = String(params[0]);
      const rows = Array.from(target.revenue_validations.values()).filter((r) => r.publisher_id === uid);
      return { rows, rowCount: rows.length };
    }
    if (qLow.startsWith('update revenue_validations set status = \'validated\'')) {
      const rv = target.revenue_validations.get(String(params[0]));
      if (!rv) return { rows: [], rowCount: 0 };
      rv.status = 'validated';
      rv.reviewed_by = String(params[1]);
      rv.review_note = String(params[2]);
      rv.released_at = params[3];
      rv.updated_at = params[3];
      return { rows: [rv], rowCount: 1 };
    }
    if (qLow.startsWith('update revenue_validations set publisher_amount_usd =')) {
      const rv = target.revenue_validations.get(String(params[0]));
      if (!rv) return { rows: [], rowCount: 0 };
      rv.publisher_amount_usd = Number(params[1]);
      rv.gross_advertiser_usd = Number(params[2]);
      rv.platform_fee_usd = Number(params[3]);
      rv.reviewed_by = String(params[4]);
      rv.review_note = String(params[5]);
      rv.updated_at = params[6];
      return { rows: [rv], rowCount: 1 };
    }

    // 5. wallet_ledger queries
    if (qLow.includes('from wallet_ledger where idempotency_key = $1')) {
      const idemKey = String(params[0]);
      const appealId = String(params[1]);
      const rows = Array.from(target.wallet_ledger.values()).filter(
        (l) => l.idempotency_key === idemKey || (l.reference_id === appealId && l.extra_data?.isAppealRefund === true)
      );
      return { rows, rowCount: rows.length };
    }
    if (qLow.includes('from wallet_ledger where user_id = $1')) {
      const uid = String(params[0]);
      const rows = Array.from(target.wallet_ledger.values()).filter(
        (l) => l.user_id === uid && (String(l.idempotency_key || '').startsWith('appeal_refund:') || l.extra_data?.isAppealRefund === true)
      );
      return { rows, rowCount: rows.length };
    }

    // 6. publisher_traffic_quality & fraud_events & audit_logs
    if (qLow.includes('from publisher_traffic_quality where publisher_id = $1')) {
      const row = target.publisher_traffic_quality.get(String(params[0]));
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (qLow.startsWith('insert into publisher_traffic_quality')) {
      const row = {
        publisher_id: String(params[0]),
        quality_score: Number(params[1]),
        shortlink_score: Number(params[2]),
        website_score: Number(params[3]),
        combined_score: Number(params[4]),
        pending_revenue_usd: Number(params[5]),
        validated_revenue_usd: Number(params[6]),
        restored_points: Number(params[7]),
        last_score_before: params[8],
        last_score_after: params[9],
        last_recovery_reason: String(params[10] || ''),
        last_recovery_admin: String(params[11] || ''),
        last_recovery_at: params[12],
        recovery_history_json: JSON.parse(String(params[13] || '[]')),
        updated_at: params[14],
      };
      target.publisher_traffic_quality.set(row.publisher_id, row);
      return { rows: [row], rowCount: 1 };
    }
    if (qLow.startsWith('update fraud_events set review_status =')) {
      const valId = String(params[0]);
      let cnt = 0;
      for (const fe of target.fraud_events.values()) {
        if (fe.validation_id === valId) {
          fe.review_status = 'cleared_by_appeal';
          cnt += 1;
        }
      }
      return { rows: [], rowCount: cnt };
    }
    if (qLow.startsWith('insert into fraud_audit_logs')) {
      const action = qLow.includes("'appeal_approved'")
        ? 'APPEAL_APPROVED'
        : qLow.includes("'appeal_rejected'")
          ? 'APPEAL_REJECTED'
          : String(params[3] || '');
      target.fraud_audit_logs.unshift({
        id: params[0],
        actor_id: params[1],
        actor_role: params[2],
        action,
        target_type: 'traffic_appeal',
        target_id: params[3],
        publisher_id: params[4],
        campaign_id: params[5],
        reason: params[6],
        amount_usd: action === 'APPEAL_APPROVED' ? Number(params[7] || 0) : 0,
        created_at: params[params.length - 1],
      });
      return { rows: [], rowCount: 1 };
    }
    if (qLow.includes('from traffic_validations where publisher_id = $1')) {
      const rows = target.traffic_validations.filter((v) => v.publisher_id === String(params[0]));
      return { rows, rowCount: rows.length };
    }
    if (qLow.includes('from impression_validations where publisher_id = $1')) {
      const rows = target.impression_validations.filter((v) => v.publisher_id === String(params[0]));
      return { rows, rowCount: rows.length };
    }
    if (qLow.includes('from click_validations where publisher_id = $1')) {
      const rows = target.click_validations.filter((v) => v.publisher_id === String(params[0]));
      return { rows, rowCount: rows.length };
    }

    return { rows: [], rowCount: 0 };
  };

  const mapUserRow = (u: any) => ({
    uid: u.uid,
    username: u.username,
    fullName: u.full_name,
    email: u.email,
    role: u.role,
    status: u.status,
    availableBalance: Number(u.available_balance || 0),
    escrowBalance: Number(u.escrow_balance || 0),
    totalEarnings: Number(u.total_earnings || 0),
    advertiserBalance: Number(u.advertiser_balance || 0),
    promoCreditBalance: Number(u.promo_credit_balance || 0),
    updatedAt: u.updated_at,
  });

  const mapLedgerRow = (r: any) => ({
    id: r.id,
    userId: r.user_id,
    roleContext: r.role_context,
    type: r.type,
    amountUsd: Number(r.amount_usd || 0),
    platformFeeUsd: Number(r.platform_fee_usd || 0),
    balanceAfterUsd: Number(r.balance_after_usd || 0),
    referenceId: r.reference_id,
    idempotencyKey: r.idempotency_key,
    ...(r.extra_data || {}),
    description: r.description,
    status: r.status,
    createdAt: r.created_at,
  });

  let activeTxTarget: InMemoryTables | null = null;

  const pgDb = {
    isTransactionalTestHarness: true,
    setInjectFailure(pattern: string | null) {
      injectFailureOnOperation = pattern;
    },
    query: async (sql: string, params?: any[]) => runSqlAgainst(activeTxTarget || dbState, sql, params || []),
    withTransaction: async <T>(fn: (client: any) => Promise<T>): Promise<T> => {
      // Serialize concurrent transactions cleanly (emulating PostgreSQL FOR UPDATE row locks)
      const prev = txChain;
      let release!: () => void;
      txChain = new Promise<void>((r) => {
        release = r;
      });
      await prev;

      const snapshot = cloneState(dbState);
      activeTxTarget = snapshot;
      const client = {
        query: (sql: string, params?: any[]) => runSqlAgainst(snapshot, sql, params || []),
      };
      try {
        const result = await fn(client);
        // COMMIT: atomically swap snapshot into dbState
        dbState.users = snapshot.users;
        dbState.fraud_alerts = snapshot.fraud_alerts;
        dbState.traffic_appeals = snapshot.traffic_appeals;
        dbState.revenue_validations = snapshot.revenue_validations;
        dbState.wallet_ledger = snapshot.wallet_ledger;
        dbState.publisher_traffic_quality = snapshot.publisher_traffic_quality;
        dbState.fraud_audit_logs = snapshot.fraud_audit_logs;
        dbState.fraud_events = snapshot.fraud_events;
        dbState.notifications = snapshot.notifications;
        return result;
      } catch (err) {
        // ROLLBACK: discard snapshot, dbState remains untouched
        throw err;
      } finally {
        activeTxTarget = null;
        release();
      }
    },
    mapUserRow,
    mapCampaignRow: (r: any) => r,
    mapAdUnitRow: (r: any) => r,
    mapLedgerRow,
    pgUpsertAdUnit: async () => {},
    pgUpsertCampaign: async () => {},
    pgUpsertUser: async () => {},
    pgInsertLedger: async (entry: any, runner?: any) => {
      const target = activeTxTarget || dbState;
      const idemKey = String(entry.idempotencyKey || '');
      if (idemKey && Array.from(target.wallet_ledger.values()).some((l) => l.idempotency_key === idemKey)) {
        const dupErr: any = new Error('duplicate key value violates unique constraint wallet_ledger_idempotency');
        dupErr.code = '23505';
        throw dupErr;
      }
      const row = {
        id: entry.id,
        user_id: entry.userId,
        role_context: entry.roleContext,
        type: entry.type,
        amount_usd: Number(entry.amountUsd),
        platform_fee_usd: Number(entry.platformFeeUsd || 0),
        balance_after_usd: Number(entry.balanceAfterUsd || 0),
        reference_id: String(entry.referenceId || ''),
        idempotency_key: idemKey,
        extra_data: {
          appealId: entry.appealId,
          fraudAlertId: entry.fraudAlertId,
          monetizationSource: entry.monetizationSource,
          revenueValidationId: entry.revenueValidationId,
          heldAmountUsd: entry.heldAmountUsd,
          remainingHeldUsd: entry.remainingHeldUsd,
          escrowDeductedUsd: entry.escrowDeductedUsd,
          isAppealRefund: Boolean(entry.isAppealRefund),
        },
        description: entry.description,
        status: entry.status || 'completed',
        created_at: entry.createdAt || new Date().toISOString(),
      };
      target.wallet_ledger.set(row.id, row);
      void runner;
      return mapLedgerRow(row);
    },
    pgInsertAuditLog: async () => {},
    pgUpsertNotification: async (item: any) => {
      const target = activeTxTarget || dbState;
      target.notifications.set(String(item.id), item);
    },
    pgSyncPublisherTrafficQualityTx: async (client: any, p: any) => {
      const cur = await client.query(`SELECT pending_revenue_usd, validated_revenue_usd, restored_points, recovery_history_json FROM publisher_traffic_quality WHERE publisher_id = $1 FOR UPDATE`, [p.publisherId]);
      const ex = cur.rows[0] || null;
      const prevHist = Array.isArray(ex?.recovery_history_json) ? ex.recovery_history_json : [];
      const entryAppealId = p.recoveryEntry?.appealId ? String(p.recoveryEntry.appealId) : '';
      const alreadyRecorded = entryAppealId
        ? prevHist.some((item: any) => String(item?.appealId || '') === entryAppealId)
        : false;
      const nextHist =
        p.recoveryEntry && !alreadyRecorded
          ? [p.recoveryEntry, ...prevHist].slice(0, 50)
          : prevHist;
      const nextPending = p.pendingRevenueUsd !== undefined ? Number(p.pendingRevenueUsd) : Math.max(0, Number(ex?.pending_revenue_usd || 0) - Number(p.validatedRevenueDeltaUsd || 0));
      const nextVal = Number(ex?.validated_revenue_usd || 0) + Number(p.validatedRevenueDeltaUsd || 0);
      const nextRestored = Number(ex?.restored_points || 0) + Number(p.restoredPointsDelta || 0);
      await client.query(
        `INSERT INTO publisher_traffic_quality (publisher_id, quality_score, shortlink_score, website_score, combined_score, pending_revenue_usd, validated_revenue_usd, restored_points, last_score_before, last_score_after, last_recovery_reason, last_recovery_admin, last_recovery_at, recovery_history_json, updated_at) VALUES`,
        [
          p.publisherId,
          p.combinedScore,
          p.shortlinkScore,
          p.websiteScore,
          p.combinedScore,
          nextPending,
          nextVal,
          nextRestored,
          p.scoreBefore ?? null,
          p.scoreAfter ?? null,
          p.recoveryReason || '',
          p.recoveryAdmin || '',
          p.recoveryEntry ? p.nowIso : null,
          JSON.stringify(nextHist),
          p.nowIso,
        ]
      );
    },
    pgGetKv: async () => null,
    pgUpsertKv: async () => {},
    pgLogAdServerDecision: async () => {},
    pgGetCampaignTodaySpendMap: async () => new Map<string, number>(),
    pgGetAdvertiserDeliveryBreakdown: async () => ({ websites: [], recentEvents: [] }),
    pgGetPublisherDeliveryBreakdown: async () => ({ slots: [] }),
    txProcessAdExchangeSettlement: async () => ({ ledgerEntries: [] }),
    txProcessMonetizedGateSpend: async () => ({}),
  };

  return pgDb;
}

async function runTests() {
  delete process.env.DATABASE_URL;
  delete process.env.DATABASE_URL_PREVIEW;
  clearAntiFraudEngineCachesForTest();

  const now = new Date().toISOString();
  const dbState: InMemoryTables = {
    users: new Map([
      [
        'pub_1',
        {
          uid: 'pub_1',
          username: 'pub_tester',
          full_name: 'Publisher Tester',
          email: 'pub@test.local',
          role: 'publisher',
          status: 'active',
          available_balance: 10.0,
          escrow_balance: 0.9,
          total_earnings: 10.0,
          advertiser_balance: 0,
          promo_credit_balance: 0,
          updated_at: now,
        },
      ],
      [
        'pub_2',
        {
          uid: 'pub_2',
          username: 'pub_partial_reject',
          full_name: 'Publisher Two',
          email: 'pub2@test.local',
          role: 'publisher',
          status: 'active',
          available_balance: 5.0,
          escrow_balance: 1.5,
          total_earnings: 5.0,
          advertiser_balance: 0,
          promo_credit_balance: 0,
          updated_at: now,
        },
      ],
      [
        'adv_zero',
        {
          uid: 'adv_zero',
          username: 'adv_zero_bal',
          full_name: 'Advertiser Zero',
          email: 'adv0@test.local',
          role: 'advertiser',
          status: 'active',
          available_balance: 0,
          escrow_balance: 0,
          total_earnings: 0,
          advertiser_balance: 0,
          promo_credit_balance: 0,
          updated_at: now,
        },
      ],
    ]),
    fraud_alerts: new Map([
      // Shortlink escrow alert for pub_1 ($0.40 held, penalty 12)
      [
        'frd_short_1',
        {
          id: 'frd_short_1',
          target_user_id: 'pub_1',
          severity: 'high',
          status: 'open',
          monetization_source: 'shortlink',
          revenue_validation_id: 'rev_short_1',
          held_amount_usd: 0.4,
          data: {
            id: 'frd_short_1',
            targetUserId: 'pub_1',
            monetizationSource: 'shortlink',
            linkId: 'lnk_1',
            linkType: 'short',
            revenueValidationId: 'rev_short_1',
            validationId: 'val_short_1',
            severity: 'high',
            reason: 'suspicious_shortlink_escrow',
            penaltyWeight: 12,
            scoreRestored: false,
            heldAmountUsd: 0.4,
            refundedAmountUsd: 0,
            remainingHeldUsd: 0.4,
            status: 'open',
            createdAt: now,
            updatedAt: now,
          },
          created_at: now,
          updated_at: now,
        },
      ],
      // Website escrow alert for pub_1 ($0.50 held, penalty 10)
      [
        'frd_web_1',
        {
          id: 'frd_web_1',
          target_user_id: 'pub_1',
          severity: 'medium',
          status: 'open',
          monetization_source: 'website',
          revenue_validation_id: 'rev_web_1',
          held_amount_usd: 0.5,
          data: {
            id: 'frd_web_1',
            targetUserId: 'pub_1',
            monetizationSource: 'website',
            websiteDomain: 'blog-pub1.example',
            adUnitId: 'unit_web_1',
            campaignId: 'cmp_web_1',
            revenueValidationId: 'rev_web_1',
            validationId: 'val_web_1',
            severity: 'medium',
            reason: 'suspicious_website_impression',
            penaltyWeight: 10,
            scoreRestored: false,
            heldAmountUsd: 0.5,
            refundedAmountUsd: 0,
            remainingHeldUsd: 0.5,
            status: 'open',
            createdAt: now,
            updatedAt: now,
          },
          created_at: now,
          updated_at: now,
        },
      ],
      // Partial & Reject & Rollback alerts for pub_2 ($1.00 + $0.50 = $1.50)
      [
        'frd_pub2_partial',
        {
          id: 'frd_pub2_partial',
          target_user_id: 'pub_2',
          severity: 'high',
          status: 'open',
          monetization_source: 'website',
          revenue_validation_id: 'rev_pub2_1',
          held_amount_usd: 1.0,
          data: {
            id: 'frd_pub2_partial',
            targetUserId: 'pub_2',
            monetizationSource: 'website',
            revenueValidationId: 'rev_pub2_1',
            severity: 'high',
            reason: 'suspicious_traffic',
            penaltyWeight: 15,
            scoreRestored: false,
            heldAmountUsd: 1.0,
            refundedAmountUsd: 0,
            remainingHeldUsd: 1.0,
            status: 'open',
            createdAt: now,
            updatedAt: now,
          },
          created_at: now,
          updated_at: now,
        },
      ],
      [
        'frd_pub2_reject',
        {
          id: 'frd_pub2_reject',
          target_user_id: 'pub_2',
          severity: 'medium',
          status: 'open',
          monetization_source: 'shortlink',
          revenue_validation_id: 'rev_pub2_2',
          held_amount_usd: 0.5,
          data: {
            id: 'frd_pub2_reject',
            targetUserId: 'pub_2',
            monetizationSource: 'shortlink',
            linkId: 'lnk_2',
            linkType: 'direct',
            revenueValidationId: 'rev_pub2_2',
            severity: 'medium',
            reason: 'bot_pattern_suspected',
            penaltyWeight: 10,
            scoreRestored: false,
            heldAmountUsd: 0.5,
            refundedAmountUsd: 0,
            remainingHeldUsd: 0.5,
            status: 'open',
            createdAt: now,
            updatedAt: now,
          },
          created_at: now,
          updated_at: now,
        },
      ],
    ]),
    traffic_appeals: new Map(),
    revenue_validations: new Map([
      [
        'rev_short_1',
        {
          id: 'rev_short_1',
          validation_id: 'val_short_1',
          publisher_id: 'pub_1',
          advertiser_id: '',
          campaign_id: '',
          ad_unit_id: '',
          link_id: 'lnk_1',
          source_type: 'link_click',
          gross_advertiser_usd: 0,
          publisher_amount_usd: 0.4,
          platform_fee_usd: 0,
          risk_score: 58,
          status: 'pending_validation',
          reason: 'suspicious_shortlink_escrow',
          created_at: now,
          updated_at: now,
        },
      ],
      [
        'rev_web_1',
        {
          id: 'rev_web_1',
          validation_id: 'val_web_1',
          publisher_id: 'pub_1',
          advertiser_id: 'adv_zero',
          campaign_id: 'cmp_web_1',
          ad_unit_id: 'unit_web_1',
          link_id: '',
          source_type: 'ad_impression',
          gross_advertiser_usd: 0.71,
          publisher_amount_usd: 0.5,
          platform_fee_usd: 0.21,
          risk_score: 52,
          status: 'pending_validation',
          reason: 'suspicious_website_impression',
          created_at: now,
          updated_at: now,
        },
      ],
      [
        'rev_pub2_1',
        {
          id: 'rev_pub2_1',
          validation_id: 'val_pub2_1',
          publisher_id: 'pub_2',
          advertiser_id: 'adv_zero',
          campaign_id: 'cmp_web_1',
          ad_unit_id: 'unit_web_1',
          link_id: '',
          source_type: 'ad_click',
          gross_advertiser_usd: 1.4,
          publisher_amount_usd: 1.0,
          platform_fee_usd: 0.4,
          risk_score: 60,
          status: 'pending_validation',
          reason: 'suspicious_traffic',
          created_at: now,
          updated_at: now,
        },
      ],
      [
        'rev_pub2_2',
        {
          id: 'rev_pub2_2',
          validation_id: 'val_pub2_2',
          publisher_id: 'pub_2',
          advertiser_id: '',
          campaign_id: '',
          ad_unit_id: '',
          link_id: 'lnk_2',
          source_type: 'link_click',
          gross_advertiser_usd: 0,
          publisher_amount_usd: 0.5,
          platform_fee_usd: 0,
          risk_score: 65,
          status: 'pending_validation',
          reason: 'bot_pattern_suspected',
          created_at: now,
          updated_at: now,
        },
      ],
    ]),
    wallet_ledger: new Map(),
    publisher_traffic_quality: new Map(),
    fraud_audit_logs: [],
    fraud_events: new Map([
      [
        'fev_short_1',
        { id: 'fev_short_1', validation_id: 'val_short_1', review_status: 'open' },
      ],
      [
        'fev_web_1',
        { id: 'fev_web_1', validation_id: 'val_web_1', review_status: 'open' },
      ],
    ]),
    notifications: new Map(),
    traffic_validations: [
      { id: 'val_short_1', publisher_id: 'pub_1', event_scope: 'short_link', traffic_source: 'short_link', risk_score: 58, risk_category: 'suspicious', validation_status: 'pending_validation', detection_reasons: ['proxy_vpn_risk'], created_at: now },
      { id: 'val_web_1', publisher_id: 'pub_1', event_scope: 'ad_impression', traffic_source: 'ad_unit', risk_score: 52, risk_category: 'suspicious', validation_status: 'pending_validation', detection_reasons: ['datacenter_traffic'], created_at: now },
    ],
    impression_validations: [{ id: 'iv_1', publisher_id: 'pub_1', status: 'validated' }],
    click_validations: [{ id: 'cv_1', publisher_id: 'pub_1', status: 'validated' }],
  };

  const platformStore: Record<string, any> = {
    users: {
      pub_1: { uid: 'pub_1', username: 'pub_tester', role: 'publisher', availableBalance: 10.0, escrowBalance: 0.9, totalEarnings: 10.0 },
      pub_2: { uid: 'pub_2', username: 'pub_partial_reject', role: 'publisher', availableBalance: 5.0, escrowBalance: 1.5, totalEarnings: 5.0 },
    },
    websites: {},
    publisherAdUnits: {},
    campaigns: {},
    walletTransactions: [],
    fraudAlerts: [],
    trafficAppeals: [],
    notifications: {},
    platformSettings: { publisherRevenueSharePct: 70 },
  };
  ensureAntiFraudStoreState(platformStore);

  const pgDb = createAcidTestPgDb(dbState);
  const app = express();
  app.use(express.json());

  const verifyFirebaseTokenDetails = async (token: string) => {
    if (token === 'token_pub_1') return { uid: 'pub_1', email: 'pub@test.local', emailVerified: true };
    if (token === 'token_pub_2') return { uid: 'pub_2', email: 'pub2@test.local', emailVerified: true };
    if (token === 'token_pub_legacy') return { uid: 'pub_legacy', email: 'legacy@test.local', emailVerified: true };
    if (token === 'token_pub_recovery_cap') return { uid: 'pub_recovery_cap', email: 'recoverycap@test.local', emailVerified: true };
    return null;
  };
  const resolveAdminActor = async (req: Request) => {
    if (req.headers['x-test-admin'] === '1') {
      return { authorized: true, actorRole: 'super_admin' as const, isSuperAdmin: true, uid: 'admin_1', email: 'admin@test.local', username: 'admin_verifier' };
    }
    if (req.headers['x-test-admin'] === '2') {
      return { authorized: true, actorRole: 'admin' as const, isSuperAdmin: false, uid: 'admin_2', email: 'admin2@test.local', username: 'admin_second' };
    }
    return null;
  };

  const server = http.createServer(app);

  attachAdNetworkExtension({
    app,
    httpServer: server,
    platformStore,
    scheduleSaveStore: () => {},
    saveStoreNow: () => {},
    pgDb: pgDb as any,
    verifyFirebaseTokenDetails,
    verifyAdminToken: () => null,
    resolveAdminActor,
    analyzeVisitor: () => ({ country: 'ID', device: 'desktop', isValid: true, isBot: false, fraudReason: '', ipHash: 'ip', browser: 'Chrome', os: 'Windows', referrer: '' }),
    detectCountry: () => 'ID',
    getClientIp: () => '127.0.0.1',
    getLivePlatformSettings: async () => platformStore.platformSettings,
    computeEarnedAmount: async () => ({ cpmRate: 1, earnedAmount: 0.001 }),
    v1Auth: async (_req: any, _res: any, next: any) => next(),
    isUrlSafe: () => ({ safe: true }),
    isOutboundUrlSafe: async () => ({ safe: true }),
    adminTokenSecret: 'test_secret',
    generateSlug: () => 'slug12',
  });

  attachAntiFraudExtension({
    app,
    platformStore,
    scheduleSaveStore: () => {},
    pgDb: pgDb as any,
    verifyFirebaseTokenDetails,
    resolveAdminActor,
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  let passed = 0;
  const runCase = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`[PASS] ${name}`);
  };

  try {
    let shortAppealId = '';
    let webAppealId = '';
    let pub2PartialAppealId = '';
    let pub2RejectAppealId = '';

    // TEST A: Shortlink Monetization Appeal Approval
    await runCase('Test A: Shortlink Monetization Appeal Approved -> Held Released, Balance+, Shortlink & Combined Scores Restored', async () => {
      // Submit appeal as pub_1 for Shortlink alert
      const subResp = await fetch(`${baseUrl}/api/publisher/appeals`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer token_pub_1' },
        body: JSON.stringify({
          fraudAlertId: 'frd_short_1',
          message: 'Ini trafik shortlink organik valid dari grup komunitas kami.',
        }),
      });
      const subJson: any = await subResp.json();
      assert.equal(subResp.status, 201);
      assert.equal(subJson.appeal.monetizationSource, 'shortlink');
      assert.equal(subJson.appeal.heldAmountUsd, 0.4);
      shortAppealId = subJson.appeal.id;

      // Admin approves Full Refund
      const revResp = await fetch(`${baseUrl}/api/admin/appeals/${shortAppealId}/review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({
          decision: 'approved',
          adminNote: 'Trafik shortlink terbukti sah oleh Admin.',
        }),
      });
      const revJson: any = await revResp.json();
      assert.equal(revResp.status, 200);
      assert.equal(revJson.monetizationSource, 'shortlink');
      assert.equal(revJson.refundedUsd, 0.4);
      assert.equal(revJson.remainingHeldUsd, 0);
      assert.equal(revJson.availableBalance, 10.4);
      assert.equal(revJson.escrowBalance, 0.5); // 0.90 - 0.40 = 0.50 (website still held)
      // Score check: before = 78 (shortlink 88, website 90); after shortlink +12 restored = 90 (shortlink 100, website 90)
      assert.equal(revJson.scoreBefore, 78);
      assert.equal(revJson.scoreAfter, 90);
      assert.equal(revJson.scoreDelta, 12);
      assert.equal(revJson.shortlinkScore, 100);
      assert.equal(revJson.websiteScore, 90);

      assert.equal(dbState.users.get('pub_1')?.total_earnings, 10.4);
      assert.equal(dbState.revenue_validations.get('rev_short_1')?.status, 'validated');
      assert.equal(dbState.fraud_events.get('fev_short_1')?.review_status, 'cleared_by_appeal');
      assert.equal(dbState.publisher_traffic_quality.get('pub_1')?.shortlink_score, 100);
      assert.equal(dbState.publisher_traffic_quality.get('pub_1')?.website_score, 90);
      assert.equal(dbState.publisher_traffic_quality.get('pub_1')?.combined_score, 90);
    });

    // TEST B: Website Monetization Appeal Approved (Zero-balance Advertiser must NOT block refund)
    await runCase('Test B: Website Monetization Appeal Approved (Advertiser Balance=0) -> Held Released Cleanly, Website & Combined Scores Restored', async () => {
      const subResp = await fetch(`${baseUrl}/api/publisher/appeals`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer token_pub_1' },
        body: JSON.stringify({
          fraudAlertId: 'frd_web_1',
          message: 'Tayangan iklan blog kami berasal dari pembaca artikel aktif.',
        }),
      });
      const subJson: any = await subResp.json();
      assert.equal(subResp.status, 201);
      assert.equal(subJson.appeal.monetizationSource, 'website');
      webAppealId = subJson.appeal.id;

      const revResp = await fetch(`${baseUrl}/api/admin/appeals/${webAppealId}/review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({
          decision: 'approved',
          adminNote: 'Tayangan iklan website valid, lepaskan escrow.',
        }),
      });
      const revJson: any = await revResp.json();
      assert.equal(revResp.status, 200);
      assert.equal(revJson.monetizationSource, 'website');
      assert.equal(revJson.refundedUsd, 0.5);
      assert.equal(revJson.availableBalance, 10.9);
      assert.equal(revJson.escrowBalance, 0);
      assert.equal(revJson.shortlinkScore, 100);
      assert.equal(revJson.websiteScore, 100);
      assert.equal(revJson.combinedScore, 100);
      assert.equal(revJson.scoreDelta, 10);
      assert.equal(dbState.users.get('pub_1')?.total_earnings, 10.9);
      assert.equal(dbState.revenue_validations.get('rev_web_1')?.status, 'validated');
      assert.equal(dbState.users.get('adv_zero')?.advertiser_balance, 0);
    });

    // TEST C: Partial Approval (Proportional Penalty + Follow-Up Appeal on Remaining Held Funds)
    await runCase('Test C: Partial Approval -> Proportional Penalty Only, Remainder Held & Follow-Up Appeal Allowed', async () => {
      const subResp = await fetch(`${baseUrl}/api/publisher/appeals`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer token_pub_2' },
        body: JSON.stringify({
          fraudAlertId: 'frd_pub2_partial',
          message: 'Sebagian besar klik iklan website berasal dari pengunjung valid.',
        }),
      });
      const subJson: any = await subResp.json();
      assert.equal(subResp.status, 201);
      pub2PartialAppealId = subJson.appeal.id;

      // Partial #1: release $0.40 of $1.00 held (40% -> restores floor(15 * 0.4) = 6 points; 9 remain active!)
      const revResp = await fetch(`${baseUrl}/api/admin/appeals/${pub2PartialAppealId}/review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({
          decision: 'approved',
          releaseUsd: 0.4,
          adminNote: 'Setujui pengembalian sebagian $0.40 dari $1.00 ditahan.',
        }),
      });
      const revJson: any = await revResp.json();
      assert.equal(revResp.status, 200);
      assert.equal(revJson.refundedUsd, 0.4);
      assert.equal(revJson.remainingHeldUsd, 0.6);
      assert.equal(revJson.availableBalance, 5.4);
      assert.equal(revJson.escrowBalance, 1.1); // 1.50 - 0.40 = 1.10 (0.60 partial remainder + 0.50 other shortlink hold)
      assert.equal(dbState.users.get('pub_2')?.total_earnings, 5.4);
      assert.equal(dbState.revenue_validations.get('rev_pub2_1')?.status, 'pending_validation');
      assert.equal(dbState.revenue_validations.get('rev_pub2_1')?.publisher_amount_usd, 0.6);
      // Proportional recovery: website 85 -> 91 (+6), shortlink stays 90, combined 75 -> 81 (+6)
      assert.equal(revJson.websiteScore, 91);
      assert.equal(revJson.shortlinkScore, 90);
      assert.equal(revJson.combinedScore, 81);
      assert.equal(revJson.scoreDelta, 6);
      assert.equal(dbState.fraud_alerts.get('frd_pub2_partial')?.status, 'partially_approved');
      assert.equal(dbState.fraud_alerts.get('frd_pub2_partial')?.held_amount_usd, 0.6);
      assert.equal(dbState.fraud_alerts.get('frd_pub2_partial')?.data?.remainingPenaltyWeight, 9);

      // Follow-up Appeal #2 for remaining $0.60 MUST succeed
      const followUpSub = await fetch(`${baseUrl}/api/publisher/appeals`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer token_pub_2' },
        body: JSON.stringify({
          fraudAlertId: 'frd_pub2_partial',
          message: 'Melanjutkan bukti analitik untuk pelepasan sisa dana $0.60 yang masih ditahan.',
        }),
      });
      const followUpJson: any = await followUpSub.json();
      assert.equal(followUpSub.status, 201);
      assert.equal(followUpJson.appeal.heldAmountUsd, 0.6);
      assert.equal(followUpJson.appeal.penaltyWeight, 9);

      // Approve remaining $0.60 -> releases final held funds & remaining 9 penalty points
      const followUpRev = await fetch(`${baseUrl}/api/admin/appeals/${followUpJson.appeal.id}/review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({
          decision: 'approved',
          adminNote: 'Bukti lanjutan valid, lepaskan sisa $0.60 dan pulihkan sisa penalti.',
        }),
      });
      const followUpRevJson: any = await followUpRev.json();
      assert.equal(followUpRev.status, 200);
      assert.equal(followUpRevJson.refundedUsd, 0.6);
      assert.equal(followUpRevJson.remainingHeldUsd, 0);
      assert.equal(followUpRevJson.availableBalance, 6.0);
      assert.equal(followUpRevJson.escrowBalance, 0.5);
      assert.equal(dbState.users.get('pub_2')?.total_earnings, 6.0);
      assert.equal(followUpRevJson.websiteScore, 100);
      assert.equal(followUpRevJson.shortlinkScore, 90);
      assert.equal(followUpRevJson.combinedScore, 90);
      assert.equal(followUpRevJson.scoreDelta, 9);
      assert.equal(dbState.fraud_alerts.get('frd_pub2_partial')?.status, 'approved');
      assert.equal(dbState.revenue_validations.get('rev_pub2_1')?.status, 'validated');

      // Third appeal attempt after 100% full settlement MUST fail with 409
      const thirdAttempt = await fetch(`${baseUrl}/api/publisher/appeals`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer token_pub_2' },
        body: JSON.stringify({
          fraudAlertId: 'frd_pub2_partial',
          message: 'Mencoba banding ulang setelah disetujui 100%.',
        }),
      });
      assert.equal(thirdAttempt.status, 409);
    });

    // TEST D: Rejected Appeal
    await runCase('Test D: Rejected Appeal -> Zero Refund, Zero Score Gain, Funds Stay Held & Audit Log Recorded', async () => {
      const subResp = await fetch(`${baseUrl}/api/publisher/appeals`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer token_pub_2' },
        body: JSON.stringify({
          fraudAlertId: 'frd_pub2_reject',
          message: 'Mohon tinjau ulang klik direct link saya.',
        }),
      });
      const subJson: any = await subResp.json();
      assert.equal(subResp.status, 201);
      pub2RejectAppealId = subJson.appeal.id;

      const revResp = await fetch(`${baseUrl}/api/admin/appeals/${pub2RejectAppealId}/review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({
          decision: 'rejected',
          adminNote: 'Log IP dan pola klik menunjukkan bot otomatis berulang.',
        }),
      });
      const revJson: any = await revResp.json();
      assert.equal(revResp.status, 200);
      assert.equal(revJson.appeal.status, 'rejected');
      assert.equal(revJson.refundedUsd, 0);
      assert.equal(revJson.remainingHeldUsd, 0.5);
      assert.equal(revJson.scoreDelta, 0);
      assert.equal(dbState.users.get('pub_2')?.available_balance, 6.0);
      assert.equal(dbState.users.get('pub_2')?.total_earnings, 6.0);
      assert.equal(dbState.users.get('pub_2')?.escrow_balance, 0.5);
      assert.equal(dbState.revenue_validations.get('rev_pub2_2')?.status, 'pending_validation');
      assert.ok(dbState.fraud_audit_logs.some((l) => l.action === 'APPEAL_REJECTED' && l.target_id === pub2RejectAppealId));
    });

    // TEST E: Concurrent Duplicate Approval Blocked with 409 & Single Payout
    await runCase('Test E: Concurrent Two-Admin Approval Blocked Atomically (One 200, Second 409, No Double Refund)', async () => {
      dbState.fraud_alerts.set('frd_conc_1', {
        id: 'frd_conc_1',
        target_user_id: 'pub_2',
        severity: 'low',
        status: 'open',
        monetization_source: 'shortlink',
        revenue_validation_id: 'rev_conc_1',
        held_amount_usd: 0.25,
        data: {
          id: 'frd_conc_1',
          targetUserId: 'pub_2',
          monetizationSource: 'shortlink',
          revenueValidationId: 'rev_conc_1',
          severity: 'low',
          reason: 'concurrent_test',
          penaltyWeight: 5,
          scoreRestored: false,
          heldAmountUsd: 0.25,
          remainingHeldUsd: 0.25,
          status: 'open',
          createdAt: now,
          updatedAt: now,
        },
        created_at: now,
        updated_at: now,
      });
      dbState.revenue_validations.set('rev_conc_1', {
        id: 'rev_conc_1',
        publisher_id: 'pub_2',
        advertiser_id: '',
        campaign_id: '',
        ad_unit_id: '',
        link_id: 'lnk_conc',
        source_type: 'link_click',
        gross_advertiser_usd: 0,
        publisher_amount_usd: 0.25,
        platform_fee_usd: 0,
        risk_score: 40,
        status: 'pending_validation',
        reason: 'concurrent_test',
        created_at: now,
        updated_at: now,
      });
      const u2 = dbState.users.get('pub_2');
      u2.escrow_balance = Number((u2.escrow_balance + 0.25).toFixed(6));

      const subResp = await fetch(`${baseUrl}/api/publisher/appeals`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer token_pub_2' },
        body: JSON.stringify({
          fraudAlertId: 'frd_conc_1',
          message: 'Pengujian proses persetujuan serentak oleh dua Admin.',
        }),
      });
      const subJson: any = await subResp.json();
      assert.equal(subResp.status, 201);
      const concAppealId = subJson.appeal.id;

      const [r1, r2] = await Promise.all([
        fetch(`${baseUrl}/api/admin/appeals/${concAppealId}/review`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-test-admin': '1' },
          body: JSON.stringify({ decision: 'approved', adminNote: 'Admin 1 approve' }),
        }),
        fetch(`${baseUrl}/api/admin/appeals/${concAppealId}/review`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-test-admin': '2' },
          body: JSON.stringify({ decision: 'approved', adminNote: 'Admin 2 concurrent approve' }),
        }),
      ]);

      const statuses = [r1.status, r2.status].sort();
      assert.deepEqual(statuses, [200, 409]);
      const matchingLedgers = Array.from(dbState.wallet_ledger.values()).filter(
        (l) => l.idempotency_key === `appeal_refund:${concAppealId}`
      );
      assert.equal(matchingLedgers.length, 1);
      assert.equal(dbState.users.get('pub_2')?.available_balance, 6.25);
      assert.equal(dbState.users.get('pub_2')?.total_earnings, 6.25);
    });

    // TEST F: Simulated DB Error Mid-Transaction -> Full Atomic Rollback
    await runCase('Test F: Simulated DB Failure Mid-Transaction Rolls Back Balance, Escrow, Status, Ledger & Score', async () => {
      dbState.fraud_alerts.set('frd_fail_1', {
        id: 'frd_fail_1',
        target_user_id: 'pub_2',
        severity: 'high',
        status: 'open',
        monetization_source: 'website',
        revenue_validation_id: 'rev_fail_1',
        held_amount_usd: 0.75,
        data: {
          id: 'frd_fail_1',
          targetUserId: 'pub_2',
          monetizationSource: 'website',
          revenueValidationId: 'rev_fail_1',
          severity: 'high',
          reason: 'rollback_test',
          penaltyWeight: 15,
          scoreRestored: false,
          heldAmountUsd: 0.75,
          remainingHeldUsd: 0.75,
          status: 'open',
          createdAt: now,
          updatedAt: now,
        },
        created_at: now,
        updated_at: now,
      });
      dbState.revenue_validations.set('rev_fail_1', {
        id: 'rev_fail_1',
        publisher_id: 'pub_2',
        advertiser_id: 'adv_zero',
        campaign_id: 'cmp_fail',
        ad_unit_id: 'unit_fail',
        link_id: '',
        source_type: 'ad_click',
        gross_advertiser_usd: 1.0,
        publisher_amount_usd: 0.75,
        platform_fee_usd: 0.25,
        risk_score: 55,
        status: 'pending_validation',
        reason: 'rollback_test',
        created_at: now,
        updated_at: now,
      });
      const u2 = dbState.users.get('pub_2');
      u2.escrow_balance = Number((u2.escrow_balance + 0.75).toFixed(6));

      const subResp = await fetch(`${baseUrl}/api/publisher/appeals`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer token_pub_2' },
        body: JSON.stringify({
          fraudAlertId: 'frd_fail_1',
          message: 'Pengujian rollback penuh bila transaksi database gagal di tengah jalan.',
        }),
      });
      const subJson: any = await subResp.json();
      assert.equal(subResp.status, 201);
      const failAppealId = subJson.appeal.id;

      const ledgerCountBefore = dbState.wallet_ledger.size;
      const availBefore = dbState.users.get('pub_2')!.available_balance;
      const escrowBefore = dbState.users.get('pub_2')!.escrow_balance;

      // Inject failure on fraud_audit_logs (happens AFTER balance update, revenue_validations settle & wallet_ledger insert)
      pgDb.setInjectFailure('insert into fraud_audit_logs');
      const failResp = await fetch(`${baseUrl}/api/admin/appeals/${failAppealId}/review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({ decision: 'approved', adminNote: 'Harus rollback saat gagal audit log' }),
      });
      pgDb.setInjectFailure(null);

      assert.equal(failResp.status, 500);
      assert.equal(dbState.users.get('pub_2')?.available_balance, availBefore);
      assert.equal(dbState.users.get('pub_2')?.escrow_balance, escrowBefore);
      assert.equal(dbState.traffic_appeals.get(failAppealId)?.status, 'pending');
      assert.equal(dbState.fraud_alerts.get('frd_fail_1')?.status, 'appealed');
      assert.equal(dbState.revenue_validations.get('rev_fail_1')?.status, 'pending_validation');
      assert.equal(dbState.wallet_ledger.size, ledgerCountBefore);
    });

    // TEST G: Publisher & Admin Dashboard API Synchronization (Neon live no-store)
    await runCase('Test G: Publisher & Admin Dashboard APIs Return Synchronized Scores, Balances & Recovery History', async () => {
      const [appealsRes, tqRes, adminRes] = await Promise.all([
        fetch(`${baseUrl}/api/publisher/fraud-appeals`, {
          headers: { authorization: 'Bearer token_pub_1' },
        }),
        fetch(`${baseUrl}/api/publisher/traffic-quality`, {
          headers: { authorization: 'Bearer token_pub_1' },
        }),
        fetch(`${baseUrl}/api/admin/network-overview`, {
          headers: { 'x-test-admin': '1' },
        }),
      ]);

      assert.equal(appealsRes.status, 200);
      assert.equal(appealsRes.headers.get('cache-control'), 'no-store');
      const appealsJson: any = await appealsRes.json();
      assert.equal(appealsJson.combinedScore, 100);
      assert.equal(appealsJson.shortlinkScore, 100);
      assert.equal(appealsJson.websiteScore, 100);
      assert.equal(appealsJson.availableBalanceUsd, 10.9);
      assert.equal(appealsJson.totalHeldUsd, 0);
      assert.equal(appealsJson.totalRefundedUsd, 0.9);
      assert.ok(appealsJson.scoreRecoveryHistory.length === 2);

      assert.equal(tqRes.status, 200);
      assert.equal(tqRes.headers.get('cache-control'), 'no-store');
      const tqJson: any = await tqRes.json();
      assert.equal(tqJson.summary.shortlinkScore, 100);
      assert.equal(tqJson.summary.websiteScore, 100);
      assert.equal(tqJson.summary.combinedScore, 100);
      assert.equal(tqJson.earnings.availableBalanceUsd, 10.9);
      assert.equal(tqJson.earnings.escrowPendingUsd, 0);
      assert.ok(tqJson.recoveryHistory.length === 2);

      assert.equal(adminRes.status, 200);
      assert.equal(adminRes.headers.get('cache-control'), 'no-store');
      const adminJson: any = await adminRes.json();
      const shortAppealRow = adminJson.appeals.find((a: any) => a.id === shortAppealId);
      const webAppealRow = adminJson.appeals.find((a: any) => a.id === webAppealId);
      assert.equal(shortAppealRow?.monetizationSource, 'shortlink');
      assert.equal(shortAppealRow?.refundedUsd, 0.4);
      assert.equal(webAppealRow?.monetizationSource, 'website');
      assert.equal(webAppealRow?.refundedUsd, 0.5);
    });

    // TEST H: Blocked-Bot Zero-Escrow Refund Safeguard & Recovery History Deduplication
    await runCase('Test H: Zero-Escrow Blocked Alert Safeguard & Recovery History Deduplication', async () => {
      // Create an unbacked blocked-bot alert (heldAmountUsd: 0)
      dbState.fraud_alerts.set('frd_bot_zero', {
        id: 'frd_bot_zero',
        target_user_id: 'pub_2',
        severity: 'medium',
        status: 'open',
        monetization_source: 'website',
        revenue_validation_id: '',
        held_amount_usd: 0,
        data: {
          id: 'frd_bot_zero',
          targetUserId: 'pub_2',
          monetizationSource: 'website',
          revenueValidationId: '',
          severity: 'medium',
          reason: 'bot_blocked_no_escrow',
          penaltyWeight: 10,
          remainingPenaltyWeight: 10,
          scoreRestored: false,
          heldAmountUsd: 0,
          unbilledPotentialUsd: 0.3,
          remainingHeldUsd: 0,
          status: 'open',
          createdAt: now,
          updatedAt: now,
        },
        created_at: now,
        updated_at: now,
      });

      const botAppealRes = await fetch(`${baseUrl}/api/publisher/appeals`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer token_pub_2' },
        body: JSON.stringify({
          fraudAlertId: 'frd_bot_zero',
          message: 'Pengajuan peninjauan skor untuk deteksi bot yang tidak menghasilkan tagihan.',
        }),
      });
      const botAppealJson: any = await botAppealRes.json();
      assert.equal(botAppealRes.status, 201);
      assert.equal(botAppealJson.appeal.heldAmountUsd, 0);

      // Attempt phantom monetary release of $0.30 on a $0 held alert -> MUST reject 400
      const phantomRes = await fetch(`${baseUrl}/api/admin/appeals/${botAppealJson.appeal.id}/review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({
          decision: 'approved',
          releaseUsd: 0.3,
          adminNote: 'Coba rilis dana fiktif',
        }),
      });
      assert.equal(phantomRes.status, 400);

      // Approve score-only ($0 release) -> restores 10 points cleanly, $0 balance change
      const availBefore = dbState.users.get('pub_2')!.available_balance;
      const totalBefore = dbState.users.get('pub_2')!.total_earnings;
      const scoreOnlyRes = await fetch(`${baseUrl}/api/admin/appeals/${botAppealJson.appeal.id}/review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({
          decision: 'approved',
          adminNote: 'Setujui pemulihan skor tanpa pengembalian dana.',
        }),
      });
      const scoreOnlyJson: any = await scoreOnlyRes.json();
      assert.equal(scoreOnlyRes.status, 200);
      assert.equal(scoreOnlyJson.refundedUsd, 0);
      assert.equal(dbState.users.get('pub_2')?.available_balance, availBefore);
      assert.equal(dbState.users.get('pub_2')?.total_earnings, totalBefore);

      // Recovery History Deduplication: calling pgSyncPublisherTrafficQualityTx twice for same appealId must NOT duplicate
      const histCountBefore = (dbState.publisher_traffic_quality.get('pub_1')?.recovery_history_json || []).length;
      await pgDb.withTransaction(async (client: any) => {
        await pgDb.pgSyncPublisherTrafficQualityTx(client, {
          publisherId: 'pub_1',
          shortlinkScore: 100,
          websiteScore: 100,
          combinedScore: 100,
          recoveryEntry: {
            appealId: shortAppealId,
            fraudAlertId: 'frd_short_1',
            monetizationSource: 'shortlink',
            scoreDelta: 12,
            refundedUsd: 0.4,
            at: now,
          },
          nowIso: now,
        });
      });
      const histCountAfter = (dbState.publisher_traffic_quality.get('pub_1')?.recovery_history_json || []).length;
      assert.equal(histCountAfter, histCountBefore);
    });

    await runCase('Test I: Legacy Approved Appeal Read Parity, Dry-Run/Execute Reconciliation, Sub-Cent Refund & Unlinked Alert Match', async () => {
      const legNow = new Date().toISOString();
      const legUid = 'pub_legacy';
      dbState.users.set(legUid, {
        uid: legUid,
        username: 'legacypub',
        full_name: 'Legacy Publisher',
        email: 'legacy@test.local',
        role: 'publisher',
        status: 'active',
        available_balance: 1.0,
        escrow_balance: 0.0045,
        total_earnings: 1.0,
        advertiser_balance: 0,
        promo_credit_balance: 0,
        created_at: legNow,
        updated_at: legNow,
      });
      // Legacy stuck revenue_validation using alternative source_type 'short_link'
      dbState.revenue_validations.set('rv_leg_1', {
        id: 'rv_leg_1',
        publisher_id: legUid,
        advertiser_id: '',
        campaign_id: '',
        source_type: 'short_link',
        ad_unit_id: '',
        link_id: 'lnk_leg_1',
        gross_advertiser_usd: 0.0045,
        publisher_amount_usd: 0.0045,
        platform_fee_usd: 0,
        risk_score: 50,
        status: 'pending_validation',
        reason: 'legacy_hold',
        created_at: legNow,
        updated_at: legNow,
      });
      // Legacy fraud_alert NEVER transitioned out of 'appealed'
      dbState.fraud_alerts.set('frd_leg_1', {
        id: 'frd_leg_1',
        target_user_id: legUid,
        ad_unit_id: '',
        campaign_id: '',
        severity: 'high',
        status: 'appealed',
        monetization_source: 'shortlink',
        revenue_validation_id: 'rv_leg_1',
        held_amount_usd: 0.0045,
        data: {
          id: 'frd_leg_1',
          targetUserId: legUid,
          monetizationSource: 'shortlink',
          revenueValidationId: 'rv_leg_1',
          severity: 'high',
          status: 'appealed',
          penaltyWeight: 15,
          remainingPenaltyWeight: 15,
          scoreRestored: false,
          heldAmountUsd: 0.0045,
          remainingHeldUsd: 0.0045,
          refundedAmountUsd: 0,
        },
        created_at: legNow,
        updated_at: legNow,
      });
      // Legacy approved appeal WITHOUT fraudAlertId (linked only by revenueValidationId)
      dbState.traffic_appeals.set('apl_leg_1', {
        id: 'apl_leg_1',
        user_id: legUid,
        status: 'approved',
        fraud_alert_id: '',
        monetization_source: 'shortlink',
        revenue_validation_id: 'rv_leg_1',
        refunded_usd: 0.0045,
        score_before: 85,
        score_after: 100,
        score_delta: 15,
        data: {
          id: 'apl_leg_1',
          userId: legUid,
          status: 'approved',
          monetizationSource: 'shortlink',
          revenueValidationId: 'rv_leg_1',
          refundedUsd: 0.0045,
          remainingHeldUsd: 0,
          scoreBefore: 85,
          scoreAfter: 100,
          scoreDelta: 15,
        },
        created_at: legNow,
        updated_at: legNow,
      });
      dbState.wallet_ledger.set('tx_leg_refund', {
        id: 'tx_leg_refund',
        user_id: legUid,
        role_context: 'publisher',
        type: 'publisher_earning',
        amount_usd: 0.0045,
        reference_id: 'apl_leg_1',
        idempotency_key: 'appeal_refund:apl_leg_1',
        extra_data: { isAppealRefund: true },
        status: 'completed',
        created_at: legNow,
      });
      dbState.publisher_traffic_quality.set(legUid, {
        publisher_id: legUid,
        quality_score: 85,
        shortlink_score: 85,
        website_score: 100,
        combined_score: 85,
        pending_revenue_usd: 0.0045,
        validated_revenue_usd: 0,
        restored_points: 0,
        recovery_history_json: [],
        updated_at: legNow,
      });

      // 1) Read-time cross-check: BOTH Publisher endpoints immediately reflect 100/100 score!
      const faLegacy = await fetch(`${baseUrl}/api/publisher/fraud-appeals`, {
        headers: { Authorization: 'Bearer token_pub_legacy' },
      });
      const faJson: any = await faLegacy.json();
      const tqLegacy = await fetch(`${baseUrl}/api/publisher/traffic-quality`, {
        headers: { Authorization: 'Bearer token_pub_legacy' },
      });
      const tqJson: any = await tqLegacy.json();
      assert.equal(faJson.combinedScore, 100);
      assert.equal(tqJson.summary.combinedScore, 100);
      assert.equal(tqJson.summary.qualityScorePct, 100);
      assert.equal(faJson.shortlinkScore, tqJson.summary.shortlinkScore);
      assert.equal(faJson.websiteScore, tqJson.summary.websiteScore);
      assert.equal(faJson.totalHeldUsd, tqJson.earnings.escrowPendingUsd);

      // 2) Dry-run reconciliation reports stale rows WITHOUT mutating anything
      const dryRes = await fetch(`${baseUrl}/api/admin/appeals/reconcile-legacy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({ dryRun: true }),
      });
      const dryJson: any = await dryRes.json();
      assert.equal(dryRes.status, 200);
      assert.equal(dryJson.dryRun, true);
      assert.equal(dryJson.staleAlertsCount, 1);
      assert.equal(dryJson.staleRevenueValidationsCount, 1);
      assert.equal(dryJson.stalePublisherScoresCount, 1);
      assert.equal(dbState.fraud_alerts.get('frd_leg_1')?.status, 'appealed');
      assert.equal(dbState.revenue_validations.get('rv_leg_1')?.status, 'pending_validation');

      // 3) Execute reconciliation repairs DB cleanly WITHOUT double-refunding available_balance
      const execRes = await fetch(`${baseUrl}/api/admin/appeals/reconcile-legacy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({ dryRun: false }),
      });
      const execJson: any = await execRes.json();
      assert.equal(execRes.status, 200);
      assert.equal(execJson.staleAlertsCount, 1);
      assert.equal(dbState.fraud_alerts.get('frd_leg_1')?.status, 'approved');
      assert.equal(dbState.fraud_alerts.get('frd_leg_1')?.held_amount_usd, 0);
      assert.equal(dbState.revenue_validations.get('rv_leg_1')?.status, 'validated');
      assert.equal(dbState.users.get(legUid)?.escrow_balance, 0);
      assert.equal(dbState.users.get(legUid)?.available_balance, 1.0); // Zero double-refund!
      assert.equal(dbState.publisher_traffic_quality.get(legUid)?.combined_score, 100);

      // 4) Second dry-run confirms 100% idempotent (0 stale items remaining)
      const secondDryRes = await fetch(`${baseUrl}/api/admin/appeals/reconcile-legacy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({ dryRun: true }),
      });
      const secondDryJson: any = await secondDryRes.json();
      assert.equal(secondDryJson.staleAlertsCount, 0);
      assert.equal(secondDryJson.staleRevenueValidationsCount, 0);
      assert.equal(secondDryJson.stalePublisherScoresCount, 0);

      // 5) Sub-cent ($0.0045) NEW approval with source_type='short_link' & unlinked fraudAlertId
      dbState.users.get(legUid)!.escrow_balance = 0.0045;
      dbState.revenue_validations.set('rv_leg_new', {
        id: 'rv_leg_new',
        publisher_id: legUid,
        advertiser_id: '',
        campaign_id: '',
        source_type: 'short_link',
        ad_unit_id: '',
        link_id: 'lnk_leg_2',
        gross_advertiser_usd: 0.0045,
        publisher_amount_usd: 0.0045,
        platform_fee_usd: 0,
        risk_score: 40,
        status: 'pending_validation',
        reason: 'suspicious',
        created_at: legNow,
        updated_at: legNow,
      });
      dbState.fraud_alerts.set('frd_leg_new', {
        id: 'frd_leg_new',
        target_user_id: legUid,
        ad_unit_id: '',
        campaign_id: '',
        severity: 'medium',
        status: 'appealed',
        monetization_source: 'shortlink',
        revenue_validation_id: 'rv_leg_new',
        held_amount_usd: 0.0045,
        data: {
          id: 'frd_leg_new',
          targetUserId: legUid,
          monetizationSource: 'shortlink',
          revenueValidationId: 'rv_leg_new',
          severity: 'medium',
          status: 'appealed',
          penaltyWeight: 10,
          remainingPenaltyWeight: 10,
          scoreRestored: false,
          heldAmountUsd: 0.0045,
          remainingHeldUsd: 0.0045,
          refundedAmountUsd: 0,
        },
        created_at: legNow,
        updated_at: legNow,
      });
      dbState.traffic_appeals.set('apl_leg_new', {
        id: 'apl_leg_new',
        user_id: legUid,
        status: 'pending',
        fraud_alert_id: '',
        monetization_source: 'shortlink',
        revenue_validation_id: 'rv_leg_new',
        refunded_usd: 0,
        score_before: null,
        score_after: null,
        score_delta: 0,
        data: {
          id: 'apl_leg_new',
          userId: legUid,
          status: 'pending',
          monetizationSource: 'shortlink',
          revenueValidationId: 'rv_leg_new',
          heldAmountUsd: 0.0045,
          remainingHeldUsd: 0.0045,
        },
        created_at: legNow,
        updated_at: legNow,
      });

      const subCentRes = await fetch(`${baseUrl}/api/admin/appeals/apl_leg_new/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({ decision: 'approved', adminNote: 'Sub-cent shortlink approved', releaseUsd: 0.0045 }),
      });
      const subCentJson: any = await subCentRes.json();
      assert.equal(subCentRes.status, 200);
      assert.equal(subCentJson.refundedUsd, 0.0045);
      assert.equal(subCentJson.remainingHeldUsd, 0);
      assert.equal(subCentJson.scoreDelta, 10);
      assert.equal(subCentJson.combinedScore, 100);
      assert.equal(dbState.users.get(legUid)?.escrow_balance, 0);
      assert.equal(dbState.users.get(legUid)?.available_balance, 1.0045);
      assert.equal(dbState.revenue_validations.get('rv_leg_new')?.status, 'validated');

      // Cross-endpoint parity after sub-cent approval
      const faAfter = await (await fetch(`${baseUrl}/api/publisher/fraud-appeals`, { headers: { Authorization: 'Bearer token_pub_legacy' } })).json() as any;
      const tqAfter = await (await fetch(`${baseUrl}/api/publisher/traffic-quality`, { headers: { Authorization: 'Bearer token_pub_legacy' } })).json() as any;
      assert.equal(faAfter.combinedScore, 100);
      assert.equal(tqAfter.summary.combinedScore, 100);
      assert.equal(faAfter.totalHeldUsd, 0);
      assert.equal(tqAfter.earnings.escrowPendingUsd, 0);
    });

    // Test J: Recovery-Adjusted Capped 0-100 Score, Green Pulih/Aman Status, Single-Credit $1.80 Refund & Fresh Post-Approval Alert
    await runCase('Test J: Live Recovery Cap (>100 old Website penalty, +130 restored, $1.80 refund, fresh alert & partial)', async () => {
      const uid = 'pub_recovery_cap';
      const tOld = '2026-12-01T08:00:00.000Z';
      const tApproved = '2026-12-10T10:00:00.000Z';
      const tFresh = '2026-12-15T12:00:00.000Z';

      dbState.users.set(uid, {
        uid,
        username: 'recovery_cap_pub',
        email: 'recoverycap@test.local',
        role: 'publisher',
        available_balance: 21.56,
        escrow_balance: 1.8,
        total_earnings: 21.56,
        advertiser_balance: 0,
        promo_credit_balance: 0,
        created_at: tOld,
        updated_at: tOld,
      });

      // Seed 25 historical Website bot alerts x 20 penalty = 500 total penalty points
      for (let i = 1; i <= 25; i++) {
        const aid = `frd_hist_${i}`;
        const isAppealed = i <= 6; // 6 x 20 = 120; plus 1 partial of 10 = 130 restored total
        const isPartial = i === 7;
        const held = i === 1 ? 1.8 : 0;
        dbState.fraud_alerts.set(aid, {
          id: aid,
          target_user_id: uid,
          ad_unit_id: 'adu_web_1',
          campaign_id: 'cmp_web_1',
          severity: 'critical',
          status: i === 1 ? 'appealed' : isAppealed ? 'approved' : isPartial ? 'partially_approved' : 'open',
          monetization_source: 'website',
          revenue_validation_id: i === 1 ? 'rv_cap_1' : '',
          held_amount_usd: held,
          data: {
            id: aid,
            targetUserId: uid,
            monetizationSource: 'website',
            revenueValidationId: i === 1 ? 'rv_cap_1' : '',
            severity: 'critical',
            status: i === 1 ? 'appealed' : isAppealed ? 'approved' : isPartial ? 'partially_approved' : 'open',
            penaltyWeight: 20,
            remainingPenaltyWeight: i === 1 ? 20 : isAppealed ? 0 : isPartial ? 10 : 20,
            scoreRestored: i >= 2 && i <= 6,
            heldAmountUsd: held,
            remainingHeldUsd: held,
            refundedAmountUsd: 0,
            createdAt: tOld,
            updatedAt: tOld,
          },
          created_at: tOld,
          updated_at: tOld,
        });
      }

      dbState.revenue_validations.set('rv_cap_1', {
        id: 'rv_cap_1',
        publisher_id: uid,
        advertiser_id: '',
        campaign_id: 'cmp_web_1',
        source_type: 'ad_impression',
        ad_unit_id: 'adu_web_1',
        link_id: '',
        gross_advertiser_usd: 1.8,
        publisher_amount_usd: 1.8,
        platform_fee_usd: 0,
        risk_score: 75,
        status: 'pending_validation',
        reason: 'bot_spike',
        created_at: tOld,
        updated_at: tOld,
      });

      // Earlier approved appeal restoring 110 points (6 alerts 2..6 = 100 + alert 7 partial = 10 -> 110)
      dbState.traffic_appeals.set('apl_cap_prior', {
        id: 'apl_cap_prior',
        user_id: uid,
        status: 'approved',
        fraud_alert_id: 'frd_hist_2',
        monetization_source: 'website',
        revenue_validation_id: '',
        refunded_usd: 0,
        score_before: 0,
        score_after: 100,
        score_delta: 100,
        data: {
          id: 'apl_cap_prior',
          userId: uid,
          status: 'approved',
          monetizationSource: 'website',
          fraudAlertId: 'frd_hist_2',
          scoreBefore: 0,
          scoreAfter: 100,
          scoreDelta: 100,
          reviewedAt: '2026-12-09T10:00:00.000Z',
        },
        created_at: tOld,
        updated_at: '2026-12-09T10:00:00.000Z',
      });

      // Pending appeal on frd_hist_1 holding $1.80 (20 points -> total restored = 130)
      dbState.traffic_appeals.set('apl_cap_final', {
        id: 'apl_cap_final',
        user_id: uid,
        status: 'pending',
        fraud_alert_id: 'frd_hist_1',
        monetization_source: 'website',
        revenue_validation_id: 'rv_cap_1',
        refunded_usd: 0,
        score_before: null,
        score_after: null,
        score_delta: 0,
        data: {
          id: 'apl_cap_final',
          userId: uid,
          status: 'pending',
          monetizationSource: 'website',
          fraudAlertId: 'frd_hist_1',
          revenueValidationId: 'rv_cap_1',
          heldAmountUsd: 1.8,
          remainingHeldUsd: 1.8,
        },
        created_at: tOld,
        updated_at: tOld,
      });

      // Admin approves $1.80 refund on apl_cap_final
      const approveRes = await fetch(`${baseUrl}/api/admin/appeals/apl_cap_final/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({ decision: 'approved', adminNote: 'Traffic valid, release $1.80', releaseUsd: 1.8 }),
      });
      const approveJson: any = await approveRes.json();
      assert.equal(approveRes.status, 200);
      assert.equal(approveJson.refundedUsd, 1.8);
      assert.equal(approveJson.remainingHeldUsd, 0);
      assert.equal(approveJson.combinedScore, 100);
      assert.equal(approveJson.shortlinkScore, 100);
      assert.equal(approveJson.websiteScore, 100);
      assert.equal(dbState.users.get(uid)?.escrow_balance, 0);
      assert.equal(dbState.users.get(uid)?.available_balance, 23.36); // Increased exactly once by $1.80

      // Both Publisher endpoints MUST match 100/100, Pulih, Aman, scoreSaturated=false, held=0, refunded=1.8
      const faRes = await (await fetch(`${baseUrl}/api/publisher/fraud-appeals`, { headers: { Authorization: 'Bearer token_pub_recovery_cap' } })).json() as any;
      const tqRes = await (await fetch(`${baseUrl}/api/publisher/traffic-quality`, { headers: { Authorization: 'Bearer token_pub_recovery_cap' } })).json() as any;
      assert.equal(faRes.combinedScore, 100);
      assert.equal(faRes.shortlinkScore, 100);
      assert.equal(faRes.websiteScore, 100);
      assert.equal(faRes.restoredPointsTotal, 130);
      assert.equal(faRes.scoreStatus, 'Pulih');
      assert.equal(faRes.trafficStatus, 'Aman');
      assert.equal(faRes.scoreSaturated, false);
      assert.equal(faRes.totalHeldUsd, 0);
      assert.equal(faRes.totalRefundedUsd, 1.8);
      assert.equal(faRes.availableBalanceUsd, 23.36);

      assert.equal(tqRes.summary.combinedScore, 100);
      assert.equal(tqRes.summary.qualityScorePct, 100);
      assert.equal(tqRes.summary.shortlinkScore, 100);
      assert.equal(tqRes.summary.websiteScore, 100);
      assert.equal(tqRes.summary.scoreStatus, 'Pulih');
      assert.equal(tqRes.summary.trafficStatus, 'Aman');
      assert.equal(tqRes.summary.scoreSaturated, false);
      assert.equal(tqRes.earnings.escrowPendingUsd, 0);
      assert.equal(tqRes.earnings.totalRefundedUsd, 1.8);
      assert.equal(tqRes.earnings.availableBalanceUsd, 23.36);

      // Fresh post-approval high-risk alert (-15) MUST reduce recovered score to 85/100 and flag Perlu Perhatian
      const futureIso = new Date(Date.now() + 60_000).toISOString();
      dbState.fraud_alerts.set('frd_fresh_after', {
        id: 'frd_fresh_after',
        target_user_id: uid,
        ad_unit_id: 'adu_web_1',
        campaign_id: 'cmp_web_1',
        severity: 'high',
        status: 'open',
        monetization_source: 'website',
        revenue_validation_id: '',
        held_amount_usd: 0,
        data: {
          id: 'frd_fresh_after',
          targetUserId: uid,
          monetizationSource: 'website',
          severity: 'high',
          status: 'open',
          penaltyWeight: 15,
          remainingPenaltyWeight: 15,
          scoreRestored: false,
          createdAt: futureIso,
          updatedAt: futureIso,
        },
        created_at: futureIso,
        updated_at: futureIso,
      });

      const faFresh = await (await fetch(`${baseUrl}/api/publisher/fraud-appeals`, { headers: { Authorization: 'Bearer token_pub_recovery_cap' } })).json() as any;
      const tqFresh = await (await fetch(`${baseUrl}/api/publisher/traffic-quality`, { headers: { Authorization: 'Bearer token_pub_recovery_cap' } })).json() as any;
      assert.equal(faFresh.websiteScore, 85);
      assert.equal(faFresh.combinedScore, 85);
      assert.equal(faFresh.scoreStatus, 'Stabil');
      assert.equal(faFresh.trafficStatus, 'Perlu Perhatian');
      assert.equal(tqFresh.summary.combinedScore, 85);
      assert.equal(tqFresh.summary.trafficStatus, 'Perlu Perhatian');

      // Direct unit check: partial 50% approval (15 weight -> 7 restored, 8 remaining) = 92/100 & Meningkat
      const { computeUnifiedTrafficScores } = await import('../server/appealScoreEngine.ts');
      const partialRes = computeUnifiedTrafficScores(
        [
          {
            id: 'al_part',
            monetizationSource: 'website',
            severity: 'high',
            status: 'partially_approved',
            penaltyWeight: 15,
            remainingPenaltyWeight: 8,
            scoreRestored: false,
            createdAt: tOld,
            updatedAt: tApproved,
          },
        ],
        [
          {
            id: 'ap_part',
            fraudAlertId: 'al_part',
            status: 'approved',
            monetizationSource: 'website',
            refundedUsd: 0.5,
            remainingHeldUsd: 0.5,
            scoreDelta: 7,
            reviewedAt: tApproved,
          },
        ]
      );
      assert.equal(partialRes.combinedScore, 92);
      assert.equal(partialRes.scoreStatus, 'Meningkat');
      assert.equal(partialRes.trafficStatus, 'Aman');
      assert.equal(partialRes.scoreSaturated, false);

      // Direct unit check: no appeals + 1 open high-risk alert (15) = 85/100, Stabil / Perlu Perhatian
      const noAppealRes = computeUnifiedTrafficScores(
        [
          {
            id: 'al_open',
            monetizationSource: 'website',
            severity: 'high',
            status: 'open',
            penaltyWeight: 15,
            remainingPenaltyWeight: 15,
            createdAt: tFresh,
          },
        ],
        []
      );
      assert.equal(noAppealRes.combinedScore, 85);
      assert.equal(noAppealRes.scoreStatus, 'Stabil');
      assert.equal(noAppealRes.trafficStatus, 'Perlu Perhatian');
    });

    // Optional live Vercel Preview read-only verification if PREVIEW_BASE_URL is provided
    const previewUrl = String(process.env.PREVIEW_BASE_URL || '').trim().replace(/\/+$/, '');
    if (previewUrl) {
      await runCase(`Live Preview Healthz & Schema Check (${previewUrl})`, async () => {
        const hz = await fetch(`${previewUrl}/api/healthz`);
        const json: any = await hz.json();
        assert.equal(hz.status, 200);
        assert.equal(json.ok, true);
        assert.equal(json.schemaReady, true);
      });
    }

    console.log(`\nALL ${passed}/${passed} APPEAL RECOVERY & ESCROW SETTLEMENT SUITES PASSED.`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

runTests().catch((err) => {
  console.error('APPEAL RECOVERY TEST FAILURE:', err);
  process.exit(1);
});
